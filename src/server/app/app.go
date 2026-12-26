// app.go — central App struct holding all shared server state.
package app

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"godsend/models"
)

// App holds all shared state for the GODsend backend.
// Services and handlers receive a pointer to App instead of accessing globals.
type App struct {
	// ── Paths & config (set once at startup) ──────────────────────────
	ToolsDir          string
	homeLockFile      *os.File
	homeLockMu        sync.Mutex
	GodsendExeDir     string // directory containing the godsend binary
	TempDir           string // per-game processing scratch (default ToolsDir/Temp; auto-relocated to roomiest fixed drive)
	TorrentTempDir    string // aria2c Minerva download staging (default TempDir/torrent-dl)
	ReadyDir          string // staging for completed web installs and local retained archives (default ToolsDir/Ready; auto-relocated with TempDir to roomiest fixed drive)
	TransferDir       string // local ISO folder
	SaveBackupDir     string // save-game backup folder
	PendingFTPDir     string
	QueueDir          string // durable download-queue records (survive an app restart)
	ServerIP          string
	ServerPort        string
	FTPUsername       string
	FTPPassword       string
	DefaultXboxDrive  string // GODSEND_DEFAULT_DRIVE
	CustomGodPath     string // GODSEND_CUSTOM_GOD_PATH (optional override for GOD install dir)
	CustomXexPath     string // GODSEND_CUSTOM_XEX_PATH (optional override for XEX install dir)
	Aria2ListenPort   string // GODSEND_ARIA2_LISTEN_PORT
	Aria2DhtPort      string // GODSEND_ARIA2_DHT_PORT
	ROMRootPath       string // drive-relative path for ROM installs on Xbox
	TelemetryEnabled  bool
	TelemetryEndpoint string
	InstallID         string

	// Per-game integrity diagnostics (hash/size/resume/source comparison)
	// collected on download/extract/GOD integrity failures and attached to
	// pipeline telemetry logs.
	integrityDiagMu sync.Mutex
	integrityDiags  map[string][]string

	// ── Download speed & fallback settings ────────────────────────────
	MinDownloadSpeedThreshold int64
	speedBypassGames          sync.Map

	// ── IA auth & download settings ───────────────────────────────────
	IACookieHeader         string
	IAAuthorizationHeader  string
	IADownloadMaxParallel  int
	IAHTTPClient           *http.Client
	DownloadHTTPClient     *http.Client
	EdgeEmuHTTPClient      *http.Client
	iaAutoLoginMu             sync.RWMutex
	iaAutoLoginLastAttempt    time.Time
	iaAutoLoginLastErr        error
	// iaAutoLoginLastWasRefresh records whether the last completed login round
	// was a multi-attempt RefreshIAAuthSession rather than a single-shot Ensure.
	iaAutoLoginLastWasRefresh bool
	// iaLoginInFlight is non-nil while a shared-account login round is executing;
	// concurrent callers wait on <-call.done without holding iaAutoLoginMu across I/O.
	iaLoginInFlight   *iaLoginCall
	iaLoginInProgress atomic.Bool
	// iaAuthDiagMu guards short-lived snapshots of the last completed login
	// result and recent non-secret auth events so IAAuthDiagnostic and telemetry
	// logs can inspect them without blocking on an in-progress login.
	iaAuthDiagMu       sync.Mutex
	iaDiagLastAttempt  time.Time
	iaDiagLastErr      error
	iaDiagLastRefresh  bool
	iaAuthRecentEvents []string
	// iaLoginGen counts shared-account login rounds, so callers that queued behind
	// the mutex can tell that someone else already tried while they waited.
	iaLoginGen atomic.Uint64
	// iaUserCredsRejected: the user's own cookie/Authorization (Settings) drew a
	// 401/403, so the shared account is used instead for the rest of the run.
	iaUserCredsRejected atomic.Bool
	// LoginSharedFn replaces the real archive.org login in tests.
	LoginSharedFn func() error

	// ── Shared buffers ────────────────────────────────────────────────
	CopyBuffer []byte

	// ── IA cache state ────────────────────────────────────────────────
	IAGameCache   map[string][]string
	IAGameCacheMu sync.RWMutex

	GameEntryMap      map[string]models.IAGameEntry
	IAPlatformEntries map[string]map[string]models.IAGameEntry
	GameEntryMapMu    sync.RWMutex

	BuildStates   map[string]*models.BuildState
	BuildStatesMu sync.Mutex

	IACacheBuilding map[string]bool
	IACacheBuildMu  sync.Mutex

	// IAEffectiveCollections is the collection list each IA cache was last
	// built from (discovered on archive.org, see services/cache/ia.go). It
	// overrides IACollections, which stays the fallback; never mutate
	// IACollections at runtime, it is read without a lock.
	IAEffectiveCollections   map[string][]string
	IAEffectiveCollectionsMu sync.RWMutex

	// ── Minerva cache state ───────────────────────────────────────────
	MinervaGameCache   map[string][]string
	MinervaGameCacheMu sync.RWMutex

	MinervaEntryMap   map[string]models.MinervaEntry
	MinervaEntryMapMu sync.RWMutex

	MinervaBuildStates   map[string]*models.BuildState
	MinervaBuildStatesMu sync.Mutex

	MinervaCacheBuilding map[string]bool
	MinervaCacheBuildMu  sync.Mutex

	// ── ROM cache state ───────────────────────────────────────────────
	ROMGameCache   map[string][]string
	ROMGameCacheMu sync.RWMutex

	ROMURLMap   map[string]string
	ROMURLMapMu sync.RWMutex

	// ── sync.Map state (concurrent without external mutex) ────────────
	JobQueue        sync.Map
	SuppressedJobs  sync.Map // games removed via /queue/remove
	GamePartsMap    sync.Map
	XboxConnections sync.Map
	InstallTypeMap  sync.Map
	// IncompleteRelease carries, per game, why the release this disc belongs to could not be
	// assembled in full. LogStatus appends it to the delivery message so no pipeline can
	// report a half release as simply done.
	IncompleteRelease sync.Map

	// installDiscWaits: playable disc -> the install disc's job it was delivered ahead of
	// (AwaitInstallDisc). installDiscWaitMu also spans LogStatus's "Ready" branch, so settling
	// cannot slip between a playable disc's state being read and its delivery being stored.
	installDiscWaits  map[string]installDiscWait
	installDiscWaitMu sync.Mutex

	gameProcessingMu sync.Mutex
	gameJobSequence  atomic.Uint64
	gameJobTokens    sync.Map
	activeGameJobs   sync.Map

	localDeviceNotifyMu sync.Mutex
	localDeviceNotifyCh chan struct{}
}

// NewApp creates an App with initialised maps.
func NewApp() *App {
	return &App{
		IAGameCache:          make(map[string][]string),
		GameEntryMap:         make(map[string]models.IAGameEntry),
		IAPlatformEntries:    make(map[string]map[string]models.IAGameEntry),
		BuildStates:          make(map[string]*models.BuildState),
		IACacheBuilding:      make(map[string]bool),
		MinervaGameCache:     make(map[string][]string),
		MinervaEntryMap:      make(map[string]models.MinervaEntry),
		MinervaBuildStates:   make(map[string]*models.BuildState),
		MinervaCacheBuilding: make(map[string]bool),
		ROMGameCache:         make(map[string][]string),
		ROMURLMap:            make(map[string]string),
		DownloadHTTPClient:   NewDownloadHTTPClient(nil),
		EdgeEmuHTTPClient:    NewDownloadHTTPClient(nil),
	}
}

// ── Logging helpers ───────────────────────────────────────────────────

// Logf prints a timestamped log line to stdout (feeds Electron terminal).
func (a *App) Logf(format string, args ...interface{}) {
	fmt.Printf("[%s] "+format+"\n", append([]interface{}{time.Now().Format("15:04:05")}, args...)...)
}

// LogStatus updates the job queue entry for a game (feeds Lua progress polling).
func (a *App) LogStatus(game, state, msg string) {
	if _, suppressed := a.SuppressedJobs.Load(game); suppressed {
		return
	}
	if state == "Ready" {
		// Held until the state is stored: see installDiscWaits.
		a.installDiscWaitMu.Lock()
		defer a.installDiscWaitMu.Unlock()
		if wait, ok := a.installDiscWaits[game]; ok && wait.failed {
			// The install disc's job ended without writing the content while this disc was
			// still on its way (e.g. "Pending FTP"); the delivery cannot read as done.
			delete(a.installDiscWaits, game)
			state, msg = "Error", wait.incompleteRelease(game)
		}
	}
	if state == "Error" {
		// Always preserve the exact technical error in the backend log before
		// translating the message shown to the layman user in the queue UI.
		a.Logf("[JOB ERROR] %s: %s", game, msg)
		msg = FormatErrorForUser(msg)
	}
	// A disc whose release could not be assembled in full must never read as simply done.
	// Every pipeline funnels its delivery through here, so attaching the warning at this one
	// point covers all of them — GOD, XEX, content, FTP and local alike.
	if state == "Ready" {
		if warning, ok := a.IncompleteRelease.Load(game); ok {
			if text, _ := warning.(string); text != "" && !strings.Contains(msg, text) {
				msg = msg + " — " + text
			}
		}
	}
	a.JobQueue.Store(game, models.GameStatus{State: state, Message: msg})
	// Every state transition of every pipeline funnels through here, so this is
	// the one place that can keep the durable queue honest without a pipeline
	// forgetting to report. Progress messages reuse the same state and are
	// filtered out by persistJobState, which only writes on a real transition.
	a.persistJobState(game, state, msg)
}

// LogFTPComplete marks a game FTP transfer as complete and emits a structured
// event line so that the Electron main process can trigger Aurora asset upload
// and Xbox Library cache sync automatically.
func (a *App) LogFTPComplete(gameName, titleID, xboxIP string) {
	a.LogStatus(gameName, "Ready", "FTP Transfer Complete!")
	data, _ := json.Marshal(map[string]string{
		"game_name": gameName,
		"title_id":  titleID,
		"xbox_ip":   xboxIP,
	})
	fmt.Printf("GODSEND_FTP_COMPLETE:%s\n", data)
}

// LogLocalComplete marks a local game installation as complete and emits a structured
// event line so that the Electron main process can save Aurora cover and artwork to the USB drive.
func (a *App) LogLocalComplete(gameName, titleID, localRoot string) {
	a.LogStatus(gameName, "Ready", "Gravado no dispositivo!")
	data, _ := json.Marshal(map[string]string{
		"game_name":  gameName,
		"title_id":   titleID,
		"local_root": localRoot,
	})
	fmt.Printf("GODSEND_LOCAL_COMPLETE:%s\n", data)
}

// RegisterGameJob puts a heavyweight game pipeline in the single processing
// lane. Serial execution prevents concurrent multi-GB archives from exhausting
// the shared scratch volume before any one game can finish.
func (a *App) RegisterGameJob(gameName string) uint64 {
	token := a.gameJobSequence.Add(1)
	a.gameJobTokens.Store(gameName, token)
	// A new run of a playable disc decides again whether it waits for its install disc.
	a.ForgetInstallDiscWait(gameName)
	a.LogStatus(gameName, "Queued", "Aguardando a tarefa anterior liberar o armazenamento temporario...")
	return token
}

// GetReadyDir returns the directory where prepared games and retained local
// source archives live. If not explicitly initialized, it defaults to
// ToolsDir/Ready (or exe/system temp as fallback).
func (a *App) GetReadyDir() string {
	if a.ReadyDir != "" {
		return a.ReadyDir
	}
	if a.ToolsDir != "" {
		return filepath.Join(a.ToolsDir, "Ready")
	}
	if a.GodsendExeDir != "" {
		return filepath.Join(a.GodsendExeDir, "Ready")
	}
	return filepath.Join(os.TempDir(), "godsend-ready")
}

// EnsureWorkingVolume validates that TempDir exists and is writable.
// If TempDir was placed on an auto-selected or external volume that is no longer
// accessible (e.g. disconnected, asleep, or read-only), it reverts TempDir (and
// TorrentTempDir and ReadyDir if on the same volume) to ToolsDir/Temp and returns the path
// of the failed volume. If no reversion was needed, it returns "".
func (a *App) EnsureWorkingVolume() string {
	defaultTemp := filepath.Join(a.ToolsDir, "Temp")
	defaultReady := filepath.Join(a.ToolsDir, "Ready")
	if a.ToolsDir == "" {
		if a.GodsendExeDir != "" {
			defaultTemp = filepath.Join(a.GodsendExeDir, "Temp")
			defaultReady = filepath.Join(a.GodsendExeDir, "Ready")
		} else {
			defaultTemp = filepath.Join(os.TempDir(), "godsend-temp")
			defaultReady = filepath.Join(os.TempDir(), "godsend-ready")
		}
	}
	defaultTorrentTemp := filepath.Join(defaultTemp, "torrent-dl")

	if err := validateDirWritable(a.TempDir); err != nil {
		if strings.EqualFold(filepath.Clean(a.TempDir), filepath.Clean(defaultTemp)) {
			a.Logf("[ERROR] Default temp directory %s is unavailable: %v", a.TempDir, err)
			return ""
		}
		failedDir := a.TempDir
		failedVolume := filepath.VolumeName(failedDir)
		a.Logf("[WARN] Working scratch volume %s is unavailable (%v); reverting to default %s", failedDir, err, defaultTemp)
		_ = os.MkdirAll(defaultTemp, 0755)
		a.TempDir = defaultTemp
		_ = markScratchOwner(a.TempDir)

		if strings.EqualFold(filepath.VolumeName(a.TorrentTempDir), failedVolume) {
			a.Logf("[WARN] Torrent temp directory %s also resided on unavailable volume %s; reverting to %s", a.TorrentTempDir, failedVolume, defaultTorrentTemp)
			_ = os.MkdirAll(defaultTorrentTemp, 0755)
			a.TorrentTempDir = defaultTorrentTemp
			_ = markScratchOwner(a.TorrentTempDir)
		}
		if a.ReadyDir != "" && strings.EqualFold(filepath.VolumeName(a.ReadyDir), failedVolume) {
			a.Logf("[WARN] Ready staging directory %s also resided on unavailable volume %s; reverting to %s", a.ReadyDir, failedVolume, defaultReady)
			_ = os.MkdirAll(defaultReady, 0755)
			a.ReadyDir = defaultReady
		}
		return failedDir
	}

	if err := validateDirWritable(a.TorrentTempDir); err != nil {
		if !strings.EqualFold(filepath.Clean(a.TorrentTempDir), filepath.Clean(defaultTorrentTemp)) {
			a.Logf("[WARN] Torrent temp directory %s unavailable (%v); reverting to %s", a.TorrentTempDir, err, defaultTorrentTemp)
			_ = os.MkdirAll(defaultTorrentTemp, 0755)
			a.TorrentTempDir = defaultTorrentTemp
			_ = markScratchOwner(a.TorrentTempDir)
		}
	}
	if a.ReadyDir != "" && !strings.EqualFold(filepath.Clean(a.ReadyDir), filepath.Clean(defaultReady)) {
		if err := validateDirWritable(a.ReadyDir); err != nil {
			a.Logf("[WARN] Ready directory %s unavailable (%v); reverting to %s", a.ReadyDir, err, defaultReady)
			_ = os.MkdirAll(defaultReady, 0755)
			a.ReadyDir = defaultReady
		}
	}
	return ""
}

// AcquireGameJob waits for the processing lane and verifies that this exact
// queued launch was not cancelled or replaced while it waited.
func (a *App) AcquireGameJob(gameName string, token uint64) bool {
	a.gameProcessingMu.Lock()
	current, ok := a.gameJobTokens.Load(gameName)
	if !ok || current.(uint64) != token {
		a.gameProcessingMu.Unlock()
		return false
	}
	a.activeGameJobs.Store(gameName, token)
	if failed := a.EnsureWorkingVolume(); failed != "" {
		a.Logf("[WARN] Working volume %s was unavailable; reverted to %s for game '%s'", failed, a.TempDir, gameName)
	}
	return true
}

// ReleaseGameJob releases the processing lane after a pipeline completes.
func (a *App) ReleaseGameJob(gameName string, token uint64) {
	// The whole pipeline, fallback chain included, has returned: this is the job's real end.
	// Still inside the lane, so no playable disc's pipeline runs while its wait is settled.
	a.SettleInstallDiscWaits(gameName)
	a.ClearIntegrityDiags(gameName)
	a.activeGameJobs.CompareAndDelete(gameName, token)
	a.gameJobTokens.CompareAndDelete(gameName, token)
	a.gameProcessingMu.Unlock()
}

// installDiscWait is a playable disc delivered ahead of the job that is due to write its
// release's install content. [[pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40]]
type installDiscWait struct {
	installJob string
	discNumber byte
	where      string
	failed     bool // the install job ended without the content before the playable disc was Ready
}

// incompleteRelease is the raw error for playable. "release incompleta" and "do Disco N em
// Content/" are what FormatErrorForUser turns into "Baixe tambem o Disco N".
func (w installDiscWait) incompleteRelease(playable string) string {
	return fmt.Sprintf("release incompleta: %s exige o conteudo de instalacao do Disco %d em %s, e a tarefa %q que ia grava-lo terminou sem grava-lo",
		playable, w.discNumber, w.where, w.installJob)
}

// AwaitInstallDisc records that playable was delivered with the warning that installJob will
// still write the install content of Disco discNumber at where. When installJob ends without
// reaching "Ready", the playable disc turns into an incomplete-release error instead of
// staying "Pronto" (chamado #586). The link lives in memory only: after an app restart the
// playable disc's "Ready" is not restored either, so nothing is left to correct.
func (a *App) AwaitInstallDisc(playable, installJob string, discNumber byte, where string) {
	a.installDiscWaitMu.Lock()
	defer a.installDiscWaitMu.Unlock()
	if a.installDiscWaits == nil {
		a.installDiscWaits = make(map[string]installDiscWait)
	}
	a.installDiscWaits[playable] = installDiscWait{installJob: installJob, discNumber: discNumber, where: where}
}

// ForgetInstallDiscWait drops playable's link: its install content is accounted for, or a new
// run decides again.
func (a *App) ForgetInstallDiscWait(playable string) {
	a.installDiscWaitMu.Lock()
	defer a.installDiscWaitMu.Unlock()
	delete(a.installDiscWaits, playable)
}

// SettleInstallDiscWaits runs when installJob's pipeline has returned. Ready keeps the
// promise; Error, a missing entry or a removal (suppressed) break it; any other state
// ("Queued" for a relaunch, "Pending FTP") means the job is still due to write the content.
// Never on each "Error" LogStatus sees: providers log one mid-fallback and the next provider
// may still write the content.
func (a *App) SettleInstallDiscWaits(installJob string) {
	a.installDiscWaitMu.Lock()
	defer a.installDiscWaitMu.Unlock()
	if len(a.installDiscWaits) == 0 {
		return
	}
	kept := false
	if _, removed := a.SuppressedJobs.Load(installJob); !removed {
		if value, ok := a.JobQueue.Load(installJob); ok {
			status, _ := value.(models.GameStatus)
			switch status.State {
			case "Ready":
				kept = true
			case "Error":
			default:
				return
			}
		}
	}
	for playable, wait := range a.installDiscWaits {
		if wait.installJob != installJob {
			continue
		}
		value, queued := a.JobQueue.Load(playable)
		status, _ := value.(models.GameStatus)
		_, removed := a.SuppressedJobs.Load(playable)
		switch {
		case kept, removed, !queued:
			delete(a.installDiscWaits, playable)
		case status.State == "Ready":
			delete(a.installDiscWaits, playable)
			// Error never takes installDiscWaitMu in LogStatus.
			a.LogStatus(playable, "Error", wait.incompleteRelease(playable))
		case status.State == "Error":
			// Already not "Pronto"; nothing to take back.
			delete(a.installDiscWaits, playable)
		default:
			// Still on its way (e.g. "Pending FTP"): its "Ready" turns into the error.
			wait.failed = true
			a.installDiscWaits[playable] = wait
		}
	}
}

// LocalDeviceWaitCh returns a channel closed whenever a local destination is
// adopted or a queued/paused job is cancelled, allowing paused pipelines to
// wake immediately instead of waiting for the next poll tick.
func (a *App) LocalDeviceWaitCh() <-chan struct{} {
	a.localDeviceNotifyMu.Lock()
	defer a.localDeviceNotifyMu.Unlock()
	if a.localDeviceNotifyCh == nil {
		a.localDeviceNotifyCh = make(chan struct{})
	}
	return a.localDeviceNotifyCh
}

// NotifyLocalDeviceChange wakes every goroutine waiting on a local destination.
func (a *App) NotifyLocalDeviceChange() {
	a.localDeviceNotifyMu.Lock()
	ch := a.localDeviceNotifyCh
	a.localDeviceNotifyCh = make(chan struct{})
	a.localDeviceNotifyMu.Unlock()
	if ch != nil {
		close(ch)
	}
}

// CancelGameJob invalidates a queued or running launch. The pipeline keeps its
// token so requeueing the same title cannot revive the older launch.
func (a *App) CancelGameJob(gameName string) {
	a.gameJobTokens.Delete(gameName)
	a.NotifyLocalDeviceChange()
}

// IsGameJobCancelled remains true for the active launch even if the same title
// is queued again with a newer token.
func (a *App) IsGameJobCancelled(gameName string) bool {
	active, running := a.activeGameJobs.Load(gameName)
	if !running {
		_, suppressed := a.SuppressedJobs.Load(gameName)
		return suppressed
	}
	current, queued := a.gameJobTokens.Load(gameName)
	return !queued || current.(uint64) != active.(uint64)
}

// LookupInstallType returns the install type for a game: "xex", "god", or "content".
// Defaults to "xex" for ISO and archive conversions unless specified otherwise.
func (a *App) LookupInstallType(gameName string) string {
	it := "xex"
	if v, ok := a.InstallTypeMap.Load(gameName); ok {
		it = strings.ToLower(strings.TrimSpace(v.(string)))
	}
	if it != "god" && it != "content" && it != "xex" {
		return "xex"
	}
	return it
}

// SetSpeedCheckBypass enables or disables speed threshold aborts for a specific game.
func (a *App) SetSpeedCheckBypass(gameName string, bypass bool) {
	if bypass {
		a.speedBypassGames.Store(gameName, true)
	} else {
		a.speedBypassGames.Delete(gameName)
	}
}

// IsSpeedCheckBypassed returns true if speed threshold checking is bypassed for the game.
func (a *App) IsSpeedCheckBypassed(gameName string) bool {
	v, ok := a.speedBypassGames.Load(gameName)
	return ok && v.(bool)
}

// FmtDuration formats a duration in seconds as "1m23s" (or "45s" for < 60s).
func FmtDuration(secs float64) string {
	if secs < 0 {
		secs = 0
	}
	s := int(secs)
	if s < 60 {
		return fmt.Sprintf("%ds", s)
	}
	return fmt.Sprintf("%dm%02ds", s/60, s%60)
}

// ClearIntegrityDiags resets any buffered integrity diagnostics for gameName.
func (a *App) ClearIntegrityDiags(gameName string) {
	if a == nil || gameName == "" {
		return
	}
	a.integrityDiagMu.Lock()
	delete(a.integrityDiags, gameName)
	a.integrityDiagMu.Unlock()
}

// RecordIntegrityDiag buffers a structured non-secret integrity diagnostic line
// for gameName so fallback telemetry attaches it alongside provider errors.
func (a *App) RecordIntegrityDiag(gameName, line string) {
	if a == nil || gameName == "" {
		return
	}
	line = strings.TrimSpace(line)
	if line == "" {
		return
	}
	a.integrityDiagMu.Lock()
	defer a.integrityDiagMu.Unlock()
	if a.integrityDiags == nil {
		a.integrityDiags = make(map[string][]string)
	}
	const maxPerGame = 8
	entries := a.integrityDiags[gameName]
	if len(entries) >= maxPerGame {
		entries = append(entries[len(entries)-(maxPerGame-1):], line)
	} else {
		entries = append(entries, line)
	}
	a.integrityDiags[gameName] = entries
}

// TakeIntegrityDiags returns and clears the buffered integrity diagnostics for gameName.
func (a *App) TakeIntegrityDiags(gameName string) []string {
	if a == nil || gameName == "" {
		return nil
	}
	a.integrityDiagMu.Lock()
	defer a.integrityDiagMu.Unlock()
	entries := a.integrityDiags[gameName]
	delete(a.integrityDiags, gameName)
	if len(entries) == 0 {
		return nil
	}
	out := make([]string, len(entries))
	copy(out, entries)
	return out
}
