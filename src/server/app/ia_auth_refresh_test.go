package app

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func setSharedSessionCookie(a *App) {
	a.IAHTTPClient.Jar.SetCookies(archiveBaseParsedURL(), []*http.Cookie{
		{Name: "logged-in-sig", Value: "shared", Path: "/", Domain: ".archive.org", Secure: true},
	})
}

// newAuthTestApp builds an App whose shared-account login is login(call number):
// no network, and a short retry delay.
func newAuthTestApp(t *testing.T, login func(a *App, call int) error) (*App, *atomic.Int32) {
	t.Helper()
	old := ArchiveAutoLoginRetryDelay
	ArchiveAutoLoginRetryDelay = 10 * time.Millisecond
	t.Cleanup(func() { ArchiveAutoLoginRetryDelay = old })

	a := NewApp()
	a.IAHTTPClient = NewDownloadHTTPClient(newIACookieJar())
	var calls atomic.Int32
	a.LoginSharedFn = func() error { return login(a, int(calls.Add(1))) }
	return a, &calls
}

// A failed login used to lock every later request out for 2 minutes and make
// RefreshIAAuthSession return the old error without trying again (chamado #541).
func TestRefreshRetriesAfterAFailedLoginInsteadOfReturningTheStaleError(t *testing.T) {
	a, calls := newAuthTestApp(t, func(a *App, call int) error {
		if call == 1 {
			return errors.New("fetch shared credentials: timeout")
		}
		setSharedSessionCookie(a)
		return nil
	})

	if err := a.EnsureIAAuthSession(); err == nil {
		t.Fatal("o primeiro login deveria falhar")
	}
	// A request went out anonymous and drew a 401: the refresh must log in again.
	if err := a.RefreshIAAuthSession(); err != nil {
		t.Fatalf("Refresh devolveu o erro antigo em vez de tentar de novo: %v", err)
	}
	if !a.hasArchiveSessionCookie() || calls.Load() != 2 {
		t.Fatalf("esperava sessao e 2 logins, houve sessao=%v logins=%d", a.hasArchiveSessionCookie(), calls.Load())
	}
}

func TestEnsureTriesAgainAfterTheShortRetryDelay(t *testing.T) {
	a, calls := newAuthTestApp(t, func(a *App, call int) error {
		if call == 1 {
			return errors.New("archive login request: timeout")
		}
		setSharedSessionCookie(a)
		return nil
	})
	if err := a.EnsureIAAuthSession(); err == nil {
		t.Fatal("o primeiro login deveria falhar")
	}
	time.Sleep(ArchiveAutoLoginRetryDelay + 20*time.Millisecond)
	if err := a.EnsureIAAuthSession(); err != nil {
		t.Fatalf("passada a espera curta, o login deveria ser refeito: %v", err)
	}
	if calls.Load() != 2 {
		t.Fatalf("esperava 2 logins, houve %d", calls.Load())
	}
}

func TestRefreshGivesUpAfterTheConfiguredAttempts(t *testing.T) {
	a, calls := newAuthTestApp(t, func(a *App, call int) error { return errors.New("sempre falha") })
	if err := a.RefreshIAAuthSession(); err == nil {
		t.Fatal("esperava erro quando todas as tentativas falham")
	}
	if calls.Load() != archiveAutoLoginAttempts {
		t.Fatalf("esperava %d tentativas, houve %d", archiveAutoLoginAttempts, calls.Load())
	}
}

// A saved cookie/Authorization used to be trusted forever: Refresh was a no-op, so
// an expired personal cookie meant 401 for good and the shared account never ran.
func TestRefreshDropsARejectedUserCredentialAndUsesTheSharedAccount(t *testing.T) {
	a, calls := newAuthTestApp(t, func(a *App, call int) error {
		setSharedSessionCookie(a)
		return nil
	})
	a.IAAuthorizationHeader = "LOW chave:segredo"
	a.IACookieHeader = "logged-in-sig=vencido"
	a.seedIACookieJar(a.IACookieHeader)

	before, _ := http.NewRequest("GET", "https://archive.org/download/x/y.zip", nil)
	a.ApplyArchiveOrgHeaders(before)
	if before.Header.Get("Authorization") == "" || calls.Load() != 0 {
		t.Fatalf("antes do 401 o app usa a credencial do usuario (Authorization=%q, logins=%d)", before.Header.Get("Authorization"), calls.Load())
	}

	if err := a.RefreshIAAuthSession(); err != nil {
		t.Fatalf("Refresh: %v", err)
	}
	if calls.Load() != 1 || !a.iaUserCredsRejected.Load() {
		t.Fatalf("esperava 1 login compartilhado e a credencial marcada como rejeitada (logins=%d)", calls.Load())
	}
	after, _ := http.NewRequest("GET", "https://archive.org/download/x/y.zip", nil)
	a.ApplyArchiveOrgHeaders(after)
	if after.Header.Get("Authorization") != "" {
		t.Fatalf("a credencial rejeitada continuou sendo enviada: %q", after.Header.Get("Authorization"))
	}
	if got := a.IAAuthDiagnostic(); !strings.Contains(got, "cookie_do_usuario=rejeitado") || !strings.Contains(got, "authorization_do_usuario=rejeitado") {
		t.Fatalf("o diagnostico deveria mostrar a credencial rejeitada: %q", got)
	}
	if a.IACookieHeader == "" || a.IAAuthorizationHeader == "" {
		t.Fatal("o valor salvo nao pode ser apagado, so deixa de ser usado")
	}
}

// Eight range workers get a 401 together: one login, not eight.
func TestParallelRefreshesShareASingleLogin(t *testing.T) {
	a, calls := newAuthTestApp(t, func(a *App, call int) error {
		time.Sleep(40 * time.Millisecond)
		setSharedSessionCookie(a)
		return nil
	})
	setSharedSessionCookie(a) // stale session, still in the jar

	var wg sync.WaitGroup
	errs := make([]error, 8)
	for i := range errs {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			errs[i] = a.RefreshIAAuthSession()
		}(i)
	}
	wg.Wait()
	for i, err := range errs {
		if err != nil {
			t.Fatalf("worker %d: %v", i, err)
		}
	}
	if calls.Load() != 1 {
		t.Fatalf("esperava 1 login para 8 refreshes paralelos, houve %d", calls.Load())
	}
}

// A sibling worker whose 401 arrives right AFTER another worker's failed
// refresh already unlocked iaAutoLoginMu must receive that failed outcome
// without kicking off a second login round.
func TestRefreshSinceSharesFailedRefreshOutcomeWithLateSibling(t *testing.T) {
	a, calls := newAuthTestApp(t, func(a *App, call int) error {
		return errors.New("archive login returned HTTP 503")
	})

	seenGen := a.IALoginGeneration()
	gen1, err1 := a.RefreshIAAuthSessionSince(seenGen)
	if err1 == nil || gen1 <= seenGen {
		t.Fatalf("esperava erro e avanco de geracao, veio gen=%d err=%v", gen1, err1)
	}
	if calls.Load() != archiveAutoLoginAttempts {
		t.Fatalf("esperava %d tentativas na 1a rodada, houve %d", archiveAutoLoginAttempts, calls.Load())
	}

	// Late sibling with the same pre-refresh generation must reuse the failed round.
	gen2, err2 := a.RefreshIAAuthSessionSince(seenGen)
	if err2 == nil || gen2 != gen1 {
		t.Fatalf("esperava reuso da rodada falhada (gen=%d err=%v), veio gen=%d err=%v", gen1, err1, gen2, err2)
	}
	if calls.Load() != archiveAutoLoginAttempts {
		t.Fatalf("irmao atrasado disparou nova rodada de login: calls=%d", calls.Load())
	}
}

// If a background single-shot EnsureIAAuthSession failed while a download
// request was in flight, RefreshIAAuthSessionSince must still run its retry
// round instead of stopping at the single-shot failure.
func TestRefreshSinceStillRetriesAfterSingleShotEnsureFailure(t *testing.T) {
	a, calls := newAuthTestApp(t, func(a *App, call int) error {
		if call == 1 {
			return errors.New("ensure timeout")
		}
		setSharedSessionCookie(a)
		return nil
	})

	seenGen := a.IALoginGeneration()
	if err := a.EnsureIAAuthSession(); err == nil {
		t.Fatal("esperava falha do Ensure")
	}
	newGen, err := a.RefreshIAAuthSessionSince(seenGen)
	if err != nil {
		t.Fatalf("Refresh deveria tentar novamente apos falha do Ensure: %v", err)
	}
	if newGen <= seenGen || calls.Load() != 2 || !a.hasArchiveSessionCookie() {
		t.Fatalf("estado inesperado apos Refresh: newGen=%d calls=%d cookie=%v", newGen, calls.Load(), a.hasArchiveSessionCookie())
	}
}

// Immediately after a full refresh fails, a sibling worker that read the new
// generation after waking from Ensure must reuse that recent failure during
// ArchiveAutoLoginRetryDelay instead of launching a second refresh round.
// Once ArchiveAutoLoginRetryDelay passes, a new refresh round is allowed.
func TestRefreshSinceRespectsCooldownImmediatelyAfterFailedFullRefresh(t *testing.T) {
	a, calls := newAuthTestApp(t, func(a *App, call int) error {
		if call <= archiveAutoLoginAttempts {
			return errors.New("archive login HTTP 503")
		}
		setSharedSessionCookie(a)
		return nil
	})
	ArchiveAutoLoginRetryDelay = 80 * time.Millisecond

	gen1, err1 := a.RefreshIAAuthSessionSince(a.IALoginGeneration())
	if err1 == nil {
		t.Fatal("esperava falha na primeira rodada de refresh")
	}
	if calls.Load() != archiveAutoLoginAttempts {
		t.Fatalf("esperava %d tentativas, houve %d", archiveAutoLoginAttempts, calls.Load())
	}

	// Same generation immediately after the failed full refresh: must NOT re-login.
	gen2, err2 := a.RefreshIAAuthSessionSince(gen1)
	if err2 == nil || gen2 != gen1 {
		t.Fatalf("esperava reuso imediato do erro durante o cooldown (gen=%d), veio gen=%d err=%v", gen1, gen2, err2)
	}
	if calls.Load() != archiveAutoLoginAttempts {
		t.Fatalf("disparou segunda rodada dentro do cooldown: calls=%d", calls.Load())
	}

	// Once the retry delay passes, a fresh refresh succeeds.
	time.Sleep(ArchiveAutoLoginRetryDelay + 25*time.Millisecond)
	gen3, err3 := a.RefreshIAAuthSessionSince(gen1)
	if err3 != nil || gen3 <= gen1 || !a.hasArchiveSessionCookie() {
		t.Fatalf("apos o cooldown, o refresh deveria ter sucesso: gen=%d err=%v cookie=%v", gen3, err3, a.hasArchiveSessionCookie())
	}
}

func TestRefreshSinceContextReturnsPromptlyOnCancellation(t *testing.T) {
	loginDone := make(chan struct{})
	a, _ := newAuthTestApp(t, func(a *App, call int) error {
		defer close(loginDone)
		time.Sleep(250 * time.Millisecond)
		setSharedSessionCookie(a)
		return nil
	})

	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Millisecond)
	defer cancel()

	started := time.Now()
	_, err := a.RefreshIAAuthSessionSinceContext(ctx, a.IALoginGeneration())
	elapsed := time.Since(started)
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("esperava context.DeadlineExceeded, veio %v", err)
	}
	if elapsed > 180*time.Millisecond {
		t.Fatalf("RefreshIAAuthSessionSinceContext demorou demais apos cancelamento: %s", elapsed)
	}
	// Wait for the detached singleflight goroutine to finish before test cleanup.
	<-loginDone
}

func TestDownloadHTTPClientRedirectDoesNotDuplicateJarCookies(t *testing.T) {
	var hop2Cookies []string
	var hop2Range string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/start" {
			http.Redirect(w, r, "/final", http.StatusFound)
			return
		}
		hop2Cookies = append([]string(nil), r.Header.Values("Cookie")...)
		hop2Range = r.Header.Get("Range")
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	jar := newIACookieJar()
	u, _ := url.Parse(server.URL)
	jar.SetCookies(u, []*http.Cookie{{Name: "logged-in-sig", Value: "sig123", Path: "/"}})
	client := NewDownloadHTTPClient(jar)

	req, _ := http.NewRequest("GET", server.URL+"/start", nil)
	req.Header.Set("Range", "bytes=0-10")
	resp, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()

	joined := strings.Join(hop2Cookies, "; ")
	if got := strings.Count(joined, "logged-in-sig=sig123"); got != 1 {
		t.Fatalf("esperava exatamente 1 cookie logged-in-sig no redirect, veio %d (%q)", got, joined)
	}
	if hop2Range != "bytes=0-10" {
		t.Fatalf("Range nao foi preservado no redirect: %q", hop2Range)
	}
}
