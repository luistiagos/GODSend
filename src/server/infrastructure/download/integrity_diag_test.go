package download

import (
	"bytes"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"godsend/app"
)

func TestParseHuggingFaceSHA256Header(t *testing.T) {
	valid := strings.Repeat("ab", 32)
	if got := parseHuggingFaceSHA256Header("huggingface.co", `"`+strings.ToUpper(valid)+`"`); got != valid {
		t.Fatalf("got %q, want %q", got, valid)
	}
	if got := parseHuggingFaceSHA256Header("huggingface.co", `W/"`+valid+`"`); got != "" {
		t.Fatalf("weak ETag must be ignored, got %q", got)
	}
	if got := parseHuggingFaceSHA256Header("example.com", `"`+valid+`"`); got != "" {
		t.Fatalf("non-HF host must be ignored, got %q", got)
	}
	if got := parseHuggingFaceSHA256Header("us.aws.cdn.hf.co", `"`+valid+`"`); got != "" {
		t.Fatalf("CDN host must be ignored (ETag is X-Xet-Hash, not SHA-256), got %q", got)
	}
	if got := parseHuggingFaceSHA256Header("huggingface.co", `"not-a-sha256"`); got != "" {
		t.Fatalf("short ETag must be ignored, got %q", got)
	}
}

func TestDownloadCapturesRedirectSHA256AndVerifiesMatch(t *testing.T) {
	payload := bytes.Repeat([]byte("XBOX360-INTEGRITY-OK-"), 4096)
	wantHash := fmt.Sprintf("%x", sha256.Sum256(payload))

	var cdnServer *httptest.Server
	cdnServer = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if rng := r.Header.Get("Range"); rng != "" {
			var start, end int
			if _, err := fmt.Sscanf(rng, "bytes=%d-%d", &start, &end); err == nil {
				w.Header().Set("Content-Length", fmt.Sprint(end-start+1))
				w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, len(payload)))
				w.WriteHeader(http.StatusPartialContent)
				_, _ = w.Write(payload[start : end+1])
				return
			}
		}
		w.Header().Set("Content-Length", fmt.Sprint(len(payload)))
		_, _ = w.Write(payload)
	}))
	defer cdnServer.Close()

	hubServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Linked-ETag", `"`+wantHash+`"`)
		w.Header().Set("Location", cdnServer.URL+"/blob")
		w.WriteHeader(http.StatusFound)
	}))
	defer hubServer.Close()

	a := app.NewApp()
	a.IAHTTPClient = hubServer.Client()
	a.IADownloadMaxParallel = 4
	svc := &Service{App: a}

	dest := filepath.Join(t.TempDir(), "game.7z")
	if err := svc.DownloadWithProgress(hubServer.URL+"/resolve/main/game.7z", dest, "GameOK", "huggingface.co"); err != nil {
		t.Fatalf("DownloadWithProgress failed: %v", err)
	}

	diag := svc.InspectArchiveIntegrity(dest)
	if diag == nil {
		t.Fatal("expected diagnostic")
	}
	if diag.SourceHash != wantHash || diag.CurrentSHA256 != wantHash {
		t.Fatalf("hash mismatch: source=%q current=%q want=%q", diag.SourceHash, diag.CurrentSHA256, wantHash)
	}
	if diag.MatchesSource == nil || !*diag.MatchesSource {
		t.Fatalf("expected MatchesSource=true, got %v", diag.MatchesSource)
	}
	if diag.MutatedAfterDownload {
		t.Fatal("expected MutatedAfterDownload=false")
	}
}

func TestFinalizeDownloadRejectsRemoteSHA256MismatchAndRecordsDiag(t *testing.T) {
	payload := bytes.Repeat([]byte("BAD-PAYLOAD-"), 4096)
	wrongHash := strings.Repeat("0", 64)

	hubServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Linked-ETag", `"`+wrongHash+`"`)
		w.Header().Set("Content-Length", fmt.Sprint(len(payload)))
		_, _ = w.Write(payload)
	}))
	defer hubServer.Close()

	a := app.NewApp()
	a.IAHTTPClient = hubServer.Client()
	a.IADownloadMaxParallel = 1
	svc := &Service{App: a}

	dest := filepath.Join(t.TempDir(), "corrupt.7z")
	err := svc.DownloadWithProgress(hubServer.URL+"/resolve/main/corrupt.7z", dest, "GameBad", "huggingface.co")
	if err == nil || !strings.Contains(err.Error(), "download corrompido: hash SHA-256 divergente") {
		t.Fatalf("expected download corrompido error, got: %v", err)
	}
	if _, statErr := os.Stat(dest); !os.IsNotExist(statErr) {
		t.Fatalf("corrupt file should have been removed, statErr=%v", statErr)
	}
	if _, statErr := os.Stat(completedMarkerPath(dest)); !os.IsNotExist(statErr) {
		t.Fatalf("completion marker must not exist on hash mismatch, statErr=%v", statErr)
	}
	diags := a.TakeIntegrityDiags("GameBad")
	if len(diags) != 1 || !strings.Contains(diags[0], "matches_source=nao") || !strings.Contains(diags[0], "read_unstable=nao") {
		t.Fatalf("unexpected integrity diags: %#v", diags)
	}
}

func TestInspectArchiveIntegrityDetectsMutationAfterDownload(t *testing.T) {
	payload := []byte("original-archive-bytes-for-mutation-check")
	wantHash := fmt.Sprintf("%x", sha256.Sum256(payload))
	dest := filepath.Join(t.TempDir(), "mutated.7z")
	if err := os.WriteFile(dest, payload, 0644); err != nil {
		t.Fatal(err)
	}
	if _, err := markDownloadCompletedWithMeta(dest, "https://huggingface.co/datasets/x/y/resolve/main/a.7z", downloadCompletionMeta{
		ExpectedSize:   int64(len(payload)),
		RemoteSHA256:   wantHash,
		Mode:           "dynamic",
		Resumed:        true,
		ResumedBytes:   12,
		ResumeAttempts: 1,
		Workers:        4,
		Splits:         3,
		Steals:         1,
		Retries:        2,
		SlowCuts:       5,
	}); err != nil {
		t.Fatal(err)
	}

	// Simulate bit-flip on local disk after download completed.
	mutated := append([]byte(nil), payload...)
	mutated[10] ^= 0x01
	if err := os.WriteFile(dest, mutated, 0644); err != nil {
		t.Fatal(err)
	}

	svc := &Service{App: app.NewApp()}
	diag := svc.InspectArchiveIntegrity(dest)
	if !diag.MutatedAfterDownload {
		t.Fatal("expected MutatedAfterDownload=true")
	}
	if diag.MatchesSource == nil || *diag.MatchesSource {
		t.Fatalf("expected MatchesSource=false after mutation, got %v", diag.MatchesSource)
	}
	summary := diag.FormatSummary()
	for _, want := range []string{
		"mutated_after_dl=sim",
		"matches_source=nao",
		"mode=dynamic",
		"resumed=sim(tentativas=1,prev_bytes=12)",
		"workers=4 splits=3 steals=1 retries=2 slow_cuts=5",
	} {
		if !strings.Contains(summary, want) {
			t.Fatalf("summary missing %q: %s", want, summary)
		}
	}
}

func TestInspectArchiveIntegrityComparesArchiveOrgMetadataSHA1(t *testing.T) {
	payload := []byte("archive-org-redump-zip-content")
	wantSHA1 := fmt.Sprintf("%x", sha1.Sum(payload))

	metaSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/mx360gcpt4-x360-ztm/files" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"result": []map[string]string{
				{
					"name": "Need.For.Speed.Carbon.USA.X360-ZTM.rar",
					"size": fmt.Sprint(len(payload)),
					"sha1": wantSHA1,
				},
			},
		})
	}))
	defer metaSrv.Close()

	prevMetaBase := iaMetadataBaseURL
	iaMetadataBaseURL = metaSrv.URL + "/"
	t.Cleanup(func() { iaMetadataBaseURL = prevMetaBase })

	dest := filepath.Join(t.TempDir(), "carbon.rar")
	if err := os.WriteFile(dest, payload, 0644); err != nil {
		t.Fatal(err)
	}
	urlStr := "https://archive.org/download/mx360gcpt4-x360-ztm/Need.For.Speed.Carbon.USA.X360-ZTM.rar"
	if err := markDownloadCompleted(dest, urlStr); err != nil {
		t.Fatal(err)
	}

	svc := &Service{App: app.NewApp()}
	diagOK := svc.InspectArchiveIntegrity(dest)
	if diagOK.SourceHashAlgo != "sha1" || diagOK.SourceHash != wantSHA1 {
		t.Fatalf("unexpected source hash: algo=%q hash=%q", diagOK.SourceHashAlgo, diagOK.SourceHash)
	}
	if diagOK.MatchesSource == nil || !*diagOK.MatchesSource {
		t.Fatalf("expected MatchesSource=true for intact IA file, got %v", diagOK.MatchesSource)
	}

	// Corrupt one byte and verify MatchesSource flips to false.
	bad := append([]byte(nil), payload...)
	bad[0] ^= 0xFF
	if err := os.WriteFile(dest, bad, 0644); err != nil {
		t.Fatal(err)
	}
	diagBad := svc.InspectArchiveIntegrity(dest)
	if diagBad.MatchesSource == nil || *diagBad.MatchesSource {
		t.Fatalf("expected MatchesSource=false for corrupted IA file, got %v", diagBad.MatchesSource)
	}
	if !strings.Contains(diagBad.FormatSummary(), "source_sha1="+wantSHA1) {
		t.Fatalf("summary missing source_sha1: %s", diagBad.FormatSummary())
	}
}

func TestDynamicParallelIntegrityStressWithSplitsAndDrops(t *testing.T) {
	// 2 MiB deterministic pseudo-random payload to catch any offset/overlap bug.
	const total = 2 * 1024 * 1024
	payload := make([]byte, total)
	for i := range payload {
		payload[i] = byte((i*31 + (i >> 8)*17 + (i >> 16)*13) & 0xFF)
	}
	wantHash := fmt.Sprintf("%x", sha256.Sum256(payload))

	var reqCount atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := reqCount.Add(1)
		var start, end int
		if _, err := fmt.Sscanf(r.Header.Get("Range"), "bytes=%d-%d", &start, &end); err != nil {
			w.Header().Set("Content-Length", fmt.Sprint(len(payload)))
			_, _ = w.Write(payload)
			return
		}
		if start == 0 && end == 0 {
			w.Header().Set("X-Linked-ETag", `"`+wantHash+`"`)
			w.Header().Set("Content-Length", "1")
			w.Header().Set("Content-Range", fmt.Sprintf("bytes 0-0/%d", len(payload)))
			w.WriteHeader(http.StatusPartialContent)
			_, _ = w.Write(payload[:1])
			return
		}
		length := end - start + 1
		w.Header().Set("Content-Length", fmt.Sprint(length))
		w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, len(payload)))
		w.WriteHeader(http.StatusPartialContent)
		// Drop every 3rd range request partway through to force retries + resume from cursor.
		if n%3 == 0 && length > 64*1024 {
			_, _ = w.Write(payload[start : start+32*1024])
			return
		}
		_, _ = w.Write(payload[start : end+1])
	}))
	defer srv.Close()

	prevSeg := iaSegmentSize
	iaSegmentSize = 256 * 1024
	t.Cleanup(func() { iaSegmentSize = prevSeg })

	a := app.NewApp()
	a.IAHTTPClient = srv.Client()
	a.IADownloadMaxParallel = 4
	svc := &Service{App: a}

	dest := filepath.Join(t.TempDir(), "stress.bin")
	if err := svc.IADownloadChunkedParallel(srv.URL+"/stress.bin", dest, "Stress", srv.URL, total); err != nil {
		t.Fatalf("IADownloadChunkedParallel failed: %v", err)
	}
	gotHash, err := sha256File(dest)
	if err != nil {
		t.Fatal(err)
	}
	if gotHash != wantHash {
		t.Fatalf("stress download hash mismatch: got %s want %s", gotHash, wantHash)
	}
}

func TestInspectArchiveIntegrityFallsBackToHuggingFaceHEADOnLegacyCache(t *testing.T) {
	payload := []byte("legacy-hf-cached-file-payload")
	wantHash := fmt.Sprintf("%x", sha256.Sum256(payload))

	var headCalls atomic.Int32
	hubSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodHead {
			headCalls.Add(1)
		}
		w.Header().Set("X-Linked-ETag", `"`+wantHash+`"`)
		w.Header().Set("X-Linked-Size", fmt.Sprint(len(payload)))
		w.Header().Set("Location", "https://us.aws.cdn.hf.co/should-not-follow")
		w.WriteHeader(http.StatusFound)
	}))
	defer hubSrv.Close()

	dest := filepath.Join(t.TempDir(), "legacy.7z")
	if err := os.WriteFile(dest, payload, 0644); err != nil {
		t.Fatal(err)
	}
	// Legacy marker written without remote_sha256.
	if err := markDownloadCompleted(dest, hubSrv.URL+"/resolve/main/legacy.7z"); err != nil {
		t.Fatal(err)
	}

	svc := &Service{App: app.NewApp()}
	diag := svc.InspectArchiveIntegrity(dest)
	if headCalls.Load() != 1 {
		t.Fatalf("expected 1 HEAD fallback call, got %d", headCalls.Load())
	}
	if diag.SourceHashAlgo != "sha256" || diag.SourceHash != wantHash {
		t.Fatalf("unexpected source hash: algo=%q hash=%q", diag.SourceHashAlgo, diag.SourceHash)
	}
	if diag.MatchesSource == nil || !*diag.MatchesSource {
		t.Fatalf("expected MatchesSource=true via HEAD fallback, got %v", diag.MatchesSource)
	}

	// Cancel check aborts hashing cleanly without panic.
	cancelledDiag := svc.InspectArchiveIntegrityWithCancel(dest, func() bool { return true })
	if cancelledDiag.CurrentSHA256 != "" {
		t.Fatalf("expected empty hash when cancelled, got %q", cancelledDiag.CurrentSHA256)
	}
}
