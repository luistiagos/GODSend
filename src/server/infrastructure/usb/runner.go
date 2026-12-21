package usb

import (
	"sync"
	"time"
)

type letterProber func(letter byte, driveType uint32, includeHealth bool) letterProbeOutcome

type inFlightProbe struct {
	done      chan struct{}
	startedAt time.Time

	mu       sync.Mutex
	outcome  letterProbeOutcome
	timedOut bool
}

func (p *inFlightProbe) markTimedOut() {
	p.mu.Lock()
	p.timedOut = true
	p.mu.Unlock()
}

func (p *inFlightProbe) wasTimedOut() bool {
	p.mu.Lock()
	v := p.timedOut
	p.mu.Unlock()
	return v
}

func (p *inFlightProbe) setOutcome(out letterProbeOutcome) {
	p.mu.Lock()
	p.outcome = out
	p.mu.Unlock()
}

func (p *inFlightProbe) getOutcome() letterProbeOutcome {
	p.mu.Lock()
	v := p.outcome
	p.mu.Unlock()
	return v
}

type probeTracker struct {
	mu       sync.Mutex
	inFlight map[byte]*inFlightProbe
}

func newProbeTracker() *probeTracker {
	return &probeTracker{inFlight: make(map[byte]*inFlightProbe)}
}

var defaultProbeTracker = newProbeTracker()

func (t *probeTracker) acquire(
	letter byte,
	driveType uint32,
	includeHealth bool,
	prober letterProber,
) (probe *inFlightProbe, alreadyTimedOut bool) {
	t.mu.Lock()
	if existing, ok := t.inFlight[letter]; ok {
		t.mu.Unlock()
		return existing, existing.wasTimedOut()
	}
	probe = &inFlightProbe{
		done:      make(chan struct{}),
		startedAt: time.Now(),
	}
	t.inFlight[letter] = probe
	t.mu.Unlock()

	go func() {
		defer func() {
			t.mu.Lock()
			if t.inFlight[letter] == probe {
				delete(t.inFlight, letter)
			}
			t.mu.Unlock()
			close(probe.done)
		}()
		outcome := prober(letter, driveType, includeHealth)
		probe.setOutcome(outcome)
	}()

	return probe, false
}

func waitForProbe(
	probe *inFlightProbe,
	letter byte,
	driveType uint32,
	deadline time.Time,
	callStart time.Time,
	errTag string,
) letterProbeOutcome {
	remaining := time.Until(deadline)
	if remaining <= 0 {
		select {
		case <-probe.done:
			return probe.getOutcome()
		default:
			probe.markTimedOut()
			return letterProbeOutcome{
				Letter:     letter,
				DriveType:  driveType,
				DurationMs: time.Since(callStart).Milliseconds(),
				Status:     "timeout",
				Error:      errTag,
				DiskNumber: -1,
			}
		}
	}

	timer := time.NewTimer(remaining)
	defer timer.Stop()
	select {
	case <-probe.done:
		return probe.getOutcome()
	case <-timer.C:
		probe.markTimedOut()
		return letterProbeOutcome{
			Letter:     letter,
			DriveType:  driveType,
			DurationMs: time.Since(callStart).Milliseconds(),
			Status:     "timeout",
			Error:      errTag,
			DiskNumber: -1,
		}
	}
}

func enumerateWithProber(
	candidates []letterCandidate,
	opts EnumerateOptions,
	systemDriveLetter byte,
	systemDiskNumber int,
	prober letterProber,
	tracker *probeTracker,
) WindowsUSBEnumerationResult {
	startedAt := time.Now()
	perDriveTimeout := opts.PerDriveTimeout
	if perDriveTimeout <= 0 {
		perDriveTimeout = DefaultPerDriveTimeout
	}
	nonTargetTimeout := opts.NonTargetTimeout
	if nonTargetTimeout <= 0 {
		nonTargetTimeout = DefaultNonTargetTimeout
	}
	stuckRetryWait := opts.StuckRetryWait
	if stuckRetryWait <= 0 {
		stuckRetryWait = DefaultStuckRetryWait
	}
	if tracker == nil {
		tracker = defaultProbeTracker
	}

	targetLetter := normalizeTargetLetter(opts.TargetRoot)

	type startedProbe struct {
		candidate       letterCandidate
		probe           *inFlightProbe
		alreadyTimedOut bool
	}

	started := make([]startedProbe, 0, len(candidates))
	targetIdx := -1
	for _, cand := range candidates {
		probe, alreadyTimedOut := tracker.acquire(cand.Letter, cand.DriveType, opts.IncludeHealth, prober)
		if targetLetter != 0 && cand.Letter == targetLetter {
			targetIdx = len(started)
		}
		started = append(started, startedProbe{
			candidate:       cand,
			probe:           probe,
			alreadyTimedOut: alreadyTimedOut,
		})
	}

	outcomes := make([]letterProbeOutcome, len(started))
	baseDeadline := startedAt.Add(perDriveTimeout)

	// Compute how long to wait on an already-timed-out probe: if the caller passed a
	// larger PerDriveTimeout (e.g. spin-up retry 6s -> 12s) and the probe hasn't spent
	// that budget yet, let it finish up to probe.startedAt + perDriveTimeout; once it
	// has exceeded the budget, bail out quickly after stuckRetryWait.
	stuckDeadlineFor := func(sp startedProbe, fallback time.Time) (time.Time, string) {
		if !sp.alreadyTimedOut {
			return fallback, "per_drive_timeout"
		}
		extended := sp.probe.startedAt.Add(perDriveTimeout)
		if extended.After(startedAt.Add(stuckRetryWait)) {
			if extended.Before(fallback) {
				return extended, "per_drive_timeout"
			}
			return fallback, "per_drive_timeout"
		}
		stuck := startedAt.Add(stuckRetryWait)
		if stuck.Before(fallback) {
			return stuck, "busy_timeout"
		}
		return fallback, "busy_timeout"
	}

	// When revalidating a specific target root, resolve it first so a hung unrelated
	// letter (e.g. a broken card reader) cannot hold up the target for the full budget.
	nonTargetDeadline := baseDeadline
	if targetIdx >= 0 {
		sp := started[targetIdx]
		deadline, errTag := stuckDeadlineFor(sp, baseDeadline)
		outcomes[targetIdx] = waitForProbe(sp.probe, sp.candidate.Letter, sp.candidate.DriveType, deadline, startedAt, errTag)
		capped := startedAt.Add(nonTargetTimeout)
		if capped.Before(nonTargetDeadline) {
			nonTargetDeadline = capped
		}
	}

	var wg sync.WaitGroup
	for i, sp := range started {
		if i == targetIdx {
			continue
		}
		wg.Add(1)
		go func(idx int, item startedProbe) {
			defer wg.Done()
			deadline, errTag := stuckDeadlineFor(item, nonTargetDeadline)
			outcomes[idx] = waitForProbe(item.probe, item.candidate.Letter, item.candidate.DriveType, deadline, startedAt, errTag)
		}(i, sp)
	}
	wg.Wait()

	devices, diags, timedOut := finalizeUSBDevices(outcomes, systemDriveLetter, systemDiskNumber)
	return WindowsUSBEnumerationResult{
		OK:        true,
		ElapsedMs: time.Since(startedAt).Milliseconds(),
		Devices:   devices,
		Drives:    diags,
		TimedOut:  timedOut,
	}
}
