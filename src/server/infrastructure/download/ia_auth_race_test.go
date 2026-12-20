package download

import (
	"bytes"
	"errors"
	"fmt"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"godsend/app"
)

func setTestSessionCookie(t *testing.T, jar http.CookieJar, serverURL, value string) {
	t.Helper()
	archiveURL, err := url.Parse("https://archive.org/")
	if err != nil {
		t.Fatal(err)
	}
	jar.SetCookies(archiveURL, []*http.Cookie{
		{Name: "logged-in-sig", Value: value, Path: "/", Domain: ".archive.org", Secure: true},
	})
	srvURL, err := url.Parse(serverURL)
	if err != nil {
		t.Fatal(err)
	}
	jar.SetCookies(srvURL, []*http.Cookie{
		{Name: "logged-in-sig", Value: value, Path: "/"},
	})
}

func newIAAuthTestEnv(t *testing.T) (*app.App, http.CookieJar) {
	t.Helper()
	oldDelay := app.ArchiveAutoLoginRetryDelay
	app.ArchiveAutoLoginRetryDelay = 15 * time.Millisecond
	t.Cleanup(func() { app.ArchiveAutoLoginRetryDelay = oldDelay })

	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	a := app.NewApp()
	a.IAHTTPClient = app.NewDownloadHTTPClient(jar)
	a.IADownloadMaxParallel = 4
	return a, jar
}

func serveRangePayload(w http.ResponseWriter, r *http.Request, payload []byte) {
	var start, end int
	if _, err := fmt.Sscanf(r.Header.Get("Range"), "bytes=%d-%d", &start, &end); err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	w.Header().Set("Content-Length", fmt.Sprint(end-start+1))
	w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, len(payload)))
	w.WriteHeader(http.StatusPartialContent)
	_, _ = w.Write(payload[start : end+1])
}

// Repro/regression test for the reopened 2026-12-20 401 bug:
// N parallel segments hit 401 simultaneously while the shared-account login is
// still running. Before the fix, the first segment won authRefreshed and began
// RefreshIAAuthSession (wiping the stale cookie and holding iaAutoLoginMu), and
// every other segment hit 401, skipped the refresh, and killed the download
// with [sessao_no_jar=nao login_compartilhado=em_andamento].
func TestDynamicParallel401WaitsForInFlightSharedLoginAndCompletes(t *testing.T) {
	payload := makeDeterministicPayload(512 * 1024)
	var rejected401 atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie("logged-in-sig")
		if err != nil || c.Value != "fresh-session" {
			rejected401.Add(1)
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		serveRangePayload(w, r, payload)
	}))
	defer server.Close()

	a, jar := newIAAuthTestEnv(t)
	// Seed a stale session cookie so all 4 parallel workers pass EnsureIAAuthSession
	// together and hit 401 simultaneously (same condition as an expired session).
	setTestSessionCookie(t, jar, server.URL, "expired-session")

	var loginCalls atomic.Int32
	a.LoginSharedFn = func() error {
		loginCalls.Add(1)
		// Hold iaAutoLoginMu long enough for sibling workers to collide on 401.
		time.Sleep(150 * time.Millisecond)
		setTestSessionCookie(t, jar, server.URL, "fresh-session")
		return nil
	}

	prevSeg := iaSegmentSize
	iaSegmentSize = 64 * 1024
	defer func() { iaSegmentSize = prevSeg }()

	svc := &Service{App: a}
	urlStr := server.URL + "/archive.org/download/microsoft_xbox360_c_part1/game.zip"
	dest := filepath.Join(t.TempDir(), "game.zip")

	if err := svc.IADownloadChunkedParallel(urlStr, dest, "COD-AW", urlStr, int64(len(payload))); err != nil {
		t.Fatalf("download paralelo nao deveria falhar quando N segmentos tomam 401 durante o refresh: %v", err)
	}
	if got := loginCalls.Load(); got != 1 {
		t.Fatalf("esperava 1 login compartilhado para todos os segmentos, houve %d", got)
	}
	if rejected401.Load() < 2 {
		t.Fatalf("o teste nao exercitou colisao paralela de 401 (rejeicoes=%d)", rejected401.Load())
	}
	got, err := os.ReadFile(dest)
	if err != nil || !bytes.Equal(got, payload) {
		t.Fatalf("arquivo baixado divergente apos refresh de sessao (len=%d err=%v)", len(got), err)
	}
}

// When the initial EnsureIAAuthSession failed right before the download, all
// workers start with no session in the jar, hit 401 together, wait for the
// shared refresh retry, and complete the file.
func TestDynamicParallel401AfterInitialEnsureFailureRecoversWithOneRefresh(t *testing.T) {
	payload := makeDeterministicPayload(256 * 1024)
	var rejected401 atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie("logged-in-sig")
		if err != nil || c.Value != "fresh-after-ensure" {
			rejected401.Add(1)
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		serveRangePayload(w, r, payload)
	}))
	defer server.Close()

	a, jar := newIAAuthTestEnv(t)
	// Keep retry delay well above local file setup on Windows so all 4 workers
	// hit Ensure's cooldown, go out anonymous, collide on 401, and recover via Refresh.
	app.ArchiveAutoLoginRetryDelay = 400 * time.Millisecond
	var loginCalls atomic.Int32
	a.LoginSharedFn = func() error {
		call := loginCalls.Add(1)
		if call == 1 {
			return errors.New("fetch shared credentials: transient timeout")
		}
		time.Sleep(120 * time.Millisecond)
		setTestSessionCookie(t, jar, server.URL, "fresh-after-ensure")
		return nil
	}

	// Simulate an initial EnsureIAAuthSession failing immediately before the download.
	if err := a.EnsureIAAuthSession(); err == nil {
		t.Fatal("esperava falha do login inicial")
	}

	prevSeg := iaSegmentSize
	iaSegmentSize = 64 * 1024
	defer func() { iaSegmentSize = prevSeg }()

	svc := &Service{App: a}
	urlStr := server.URL + "/archive.org/download/microsoft_xbox360_digital_part7/game.zip"
	dest := filepath.Join(t.TempDir(), "game.zip")

	if err := svc.IADownloadChunkedParallel(urlStr, dest, "Sonic", urlStr, int64(len(payload))); err != nil {
		t.Fatalf("download deveria se recuperar apos falha do login inicial: %v", err)
	}
	if got := loginCalls.Load(); got != 2 {
		t.Fatalf("esperava 2 logins (1 ensure falho + 1 refresh), houve %d", got)
	}
	if rejected401.Load() < 2 {
		t.Fatalf("esperava colisao paralela de 401 apos falha do login inicial (rejeicoes=%d)", rejected401.Load())
	}
	got, err := os.ReadFile(dest)
	if err != nil || !bytes.Equal(got, payload) {
		t.Fatalf("arquivo baixado divergente (len=%d err=%v)", len(got), err)
	}
}

// A straggler segment whose HTTP 401 arrives AFTER another worker already
// completed RefreshIAAuthSession must still retry once using the new session
// (without starting a second login).
func TestDynamicParallel401StragglerArrivingAfterRefreshStillRetriesOnce(t *testing.T) {
	payload := makeDeterministicPayload(128 * 1024)
	var reqNum atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie("logged-in-sig")
		if err != nil || c.Value != "fresh-straggler" {
			if reqNum.Add(1) == 2 {
				// Delay the second worker's 401 so it returns AFTER worker 1's refresh finishes.
				time.Sleep(200 * time.Millisecond)
			}
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		serveRangePayload(w, r, payload)
	}))
	defer server.Close()

	a, jar := newIAAuthTestEnv(t)
	a.IADownloadMaxParallel = 2
	setTestSessionCookie(t, jar, server.URL, "stale-session")

	var loginCalls atomic.Int32
	a.LoginSharedFn = func() error {
		loginCalls.Add(1)
		time.Sleep(30 * time.Millisecond)
		setTestSessionCookie(t, jar, server.URL, "fresh-straggler")
		return nil
	}

	prevSeg := iaSegmentSize
	iaSegmentSize = 64 * 1024
	defer func() { iaSegmentSize = prevSeg }()

	svc := &Service{App: a}
	urlStr := server.URL + "/archive.org/download/item/straggler.zip"
	dest := filepath.Join(t.TempDir(), "straggler.zip")

	if err := svc.IADownloadChunkedParallel(urlStr, dest, "Straggler", urlStr, int64(len(payload))); err != nil {
		t.Fatalf("segmento atrasado apos refresh nao deveria falhar: %v", err)
	}
	if got := loginCalls.Load(); got != 1 {
		t.Fatalf("esperava 1 login, houve %d", got)
	}
	got, err := os.ReadFile(dest)
	if err != nil || !bytes.Equal(got, payload) {
		t.Fatalf("arquivo baixado divergente (len=%d err=%v)", len(got), err)
	}
}

// A genuinely forbidden item (401 even after a fresh login) must retry once
// with the fresh session and then fail fast without looping or re-logging in.
func TestDynamicParallel401PermanentRejectionFailsFastWithoutLooping(t *testing.T) {
	var hits atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer server.Close()

	a, jar := newIAAuthTestEnv(t)
	setTestSessionCookie(t, jar, server.URL, "expired-session")

	var loginCalls atomic.Int32
	a.LoginSharedFn = func() error {
		loginCalls.Add(1)
		time.Sleep(40 * time.Millisecond)
		setTestSessionCookie(t, jar, server.URL, "fresh-session")
		return nil
	}

	prevSeg := iaSegmentSize
	iaSegmentSize = 64 * 1024
	defer func() { iaSegmentSize = prevSeg }()

	svc := &Service{App: a}
	urlStr := server.URL + "/archive.org/download/item/forbidden.zip"
	dest := filepath.Join(t.TempDir(), "forbidden.zip")

	started := time.Now()
	err := svc.IADownloadChunkedParallel(urlStr, dest, "Forbidden", urlStr, 256*1024)
	if err == nil {
		t.Fatal("esperava falha 401 em item permanentemente recusado")
	}
	if time.Since(started) > 15*time.Second {
		t.Fatalf("falha permanente demorou demais (%s): %v", time.Since(started), err)
	}
	if got := hits.Load(); got > 12 {
		t.Fatalf("esperava no maximo 2 rodadas de requests (<=12), houve %d (loop de retry?)", got)
	}
	if got := loginCalls.Load(); got != 1 {
		t.Fatalf("esperava exatamente 1 login compartilhado, houve %d", got)
	}
	msg := err.Error()
	if !strings.Contains(msg, "HTTP 401 from archive.org") || !strings.Contains(msg, "sessao_no_jar=sim") || !strings.Contains(msg, "login_compartilhado=ok_ha_") {
		t.Fatalf("diagnostico inesperado para recusa com sessao valida: %s", msg)
	}
	if strings.Contains(msg, "em_andamento") {
		t.Fatalf("nao deveria reportar em_andamento apos login concluido: %s", msg)
	}
}

// When RefreshIAAuthSession fails across all attempts, sibling workers must
// wait for that single refresh round (no duplicate rounds) and report the real
// login failure reason instead of login_compartilhado=em_andamento.
func TestDynamicParallel401FailedRefreshReportsRealLoginErrorNotInProgress(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer server.Close()

	a, jar := newIAAuthTestEnv(t)
	setTestSessionCookie(t, jar, server.URL, "expired-session")

	var loginCalls atomic.Int32
	a.LoginSharedFn = func() error {
		loginCalls.Add(1)
		time.Sleep(40 * time.Millisecond)
		return errors.New("fetch shared credentials: HTTP 503")
	}

	prevSeg := iaSegmentSize
	iaSegmentSize = 64 * 1024
	defer func() { iaSegmentSize = prevSeg }()

	svc := &Service{App: a}
	originalURL := server.URL + "/archive.org/download/item/fail.zip"
	resolvedURL := server.URL + "/dn720705.ca.archive.org/0/items/item/fail.zip"
	dest := filepath.Join(t.TempDir(), "fail.zip")

	err := svc.downloadDynamicParallel(originalURL, downloadProbeInfo{
		size:        256 * 1024,
		rangeOK:     true,
		resolvedURL: resolvedURL,
	}, dest, "FailRefresh", originalURL, 4)
	if err == nil {
		t.Fatal("esperava falha quando o login compartilhado falha")
	}
	if got := loginCalls.Load(); got != 2 {
		t.Fatalf("esperava 1 rodada de refresh (2 tentativas), houve %d chamadas de login", got)
	}
	msg := err.Error()
	if !strings.Contains(msg, "falhou_ha_") || !strings.Contains(msg, "fetch shared credentials: HTTP 503") {
		t.Fatalf("erro deveria trazer a causa real do login falho: %s", msg)
	}
	if strings.Contains(msg, "em_andamento") {
		t.Fatalf("erro nao deveria reportar em_andamento: %s", msg)
	}
	events := strings.Join(a.IAAuthRecentEvents(), "\n")
	if !strings.Contains(events, "refresh_attempt_1_failed") || !strings.Contains(events, "refresh_attempt_2_failed") {
		t.Fatalf("eventos de autenticacao nao registraram as falhas do refresh: %q", events)
	}
}

// Even when workers start on a redirected edge node URL (targetURL != originalURL),
// concurrent 401s wait for the shared-account refresh, reset back to originalURL,
// and finish cleanly with a single login.
func TestDynamicParallel401OnResolvedNodeWaitsForRefreshAndResetsURL(t *testing.T) {
	payload := makeDeterministicPayload(512 * 1024)
	var hitOriginalWithFresh atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie("logged-in-sig")
		if err != nil || c.Value != "fresh-node" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if strings.Contains(r.URL.Path, "/archive.org/download/") {
			hitOriginalWithFresh.Add(1)
		}
		serveRangePayload(w, r, payload)
	}))
	defer server.Close()

	a, jar := newIAAuthTestEnv(t)
	setTestSessionCookie(t, jar, server.URL, "expired-node")

	var loginCalls atomic.Int32
	a.LoginSharedFn = func() error {
		loginCalls.Add(1)
		time.Sleep(120 * time.Millisecond)
		setTestSessionCookie(t, jar, server.URL, "fresh-node")
		return nil
	}

	prevSeg := iaSegmentSize
	iaSegmentSize = 64 * 1024
	defer func() { iaSegmentSize = prevSeg }()

	svc := &Service{App: a}
	originalURL := server.URL + "/archive.org/download/item/node.zip"
	resolvedURL := server.URL + "/dn720705.ca.archive.org/0/items/item/node.zip"
	dest := filepath.Join(t.TempDir(), "node.zip")

	err := svc.downloadDynamicParallel(originalURL, downloadProbeInfo{
		size:        int64(len(payload)),
		rangeOK:     true,
		resolvedURL: resolvedURL,
	}, dest, "NodeRedirect", originalURL, 4)
	if err != nil {
		t.Fatalf("download no no resolvido deveria sobreviver ao 401 paralelo: %v", err)
	}
	if got := loginCalls.Load(); got != 1 {
		t.Fatalf("esperava 1 login, houve %d", got)
	}
	if hitOriginalWithFresh.Load() == 0 {
		t.Fatal("esperava resetActiveURL para originalURL apos o refresh")
	}
	got, err := os.ReadFile(dest)
	if err != nil || !bytes.Equal(got, payload) {
		t.Fatalf("arquivo baixado divergente (len=%d err=%v)", len(got), err)
	}
}

// probeDownload must apply auth headers (EnsureIAAuthSession) BEFORE starting
// probeTimeout and measuring TTFB, so a slow initial login cannot time out the
// probe request or distort stealPendingAfter.
func TestProbeDownloadDoesNotCountSharedLoginTowardProbeTimeout(t *testing.T) {
	payload := makeDeterministicPayload(1024)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie("logged-in-sig")
		if err != nil || c.Value != "probe-session" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		serveRangePayload(w, r, payload)
	}))
	defer server.Close()

	a, jar := newIAAuthTestEnv(t)
	a.LoginSharedFn = func() error {
		time.Sleep(200 * time.Millisecond)
		setTestSessionCookie(t, jar, server.URL, "probe-session")
		return nil
	}

	prevProbeTimeout := probeTimeout
	probeTimeout = 120 * time.Millisecond
	defer func() { probeTimeout = prevProbeTimeout }()

	svc := &Service{App: a}
	urlStr := server.URL + "/archive.org/download/item/probe.zip"
	info, err := svc.probeDownload(urlStr, urlStr)
	if err != nil {
		t.Fatalf("login lento nao deveria estourar probeTimeout: %v", err)
	}
	if !info.rangeOK || info.size != int64(len(payload)) {
		t.Fatalf("probe inesperado: %+v", info)
	}
	if info.ttfb >= 120*time.Millisecond {
		t.Fatalf("TTFB do probe incluiu o tempo do login: %s", info.ttfb)
	}
}

// A slow shared-account login refresh (> DownloadStallTimeout) must not trip
// the global stall watchdog while IsIALoginInProgress() is true.
func TestDynamicParallelSlowLoginDoesNotTripGlobalStallTimeout(t *testing.T) {
	payload := makeDeterministicPayload(256 * 1024)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie("logged-in-sig")
		if err != nil || c.Value != "slow-login-session" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		serveRangePayload(w, r, payload)
	}))
	defer server.Close()

	a, jar := newIAAuthTestEnv(t)
	setTestSessionCookie(t, jar, server.URL, "expired-session")

	prevStall := app.DownloadStallTimeout
	app.DownloadStallTimeout = 200 * time.Millisecond
	defer func() { app.DownloadStallTimeout = prevStall }()

	a.LoginSharedFn = func() error {
		// Longer than DownloadStallTimeout, simulating a slow 2-attempt login.
		time.Sleep(350 * time.Millisecond)
		setTestSessionCookie(t, jar, server.URL, "slow-login-session")
		return nil
	}

	prevSeg := iaSegmentSize
	iaSegmentSize = 64 * 1024
	defer func() { iaSegmentSize = prevSeg }()

	svc := &Service{App: a}
	urlStr := server.URL + "/archive.org/download/item/slowlogin.zip"
	dest := filepath.Join(t.TempDir(), "slowlogin.zip")

	if err := svc.IADownloadChunkedParallel(urlStr, dest, "SlowLogin", urlStr, int64(len(payload))); err != nil {
		t.Fatalf("login lento nao deveria disparar ErrDownloadStalled: %v", err)
	}
	got, err := os.ReadFile(dest)
	if err != nil || !bytes.Equal(got, payload) {
		t.Fatalf("arquivo baixado divergente apos login lento (len=%d err=%v)", len(got), err)
	}
}
