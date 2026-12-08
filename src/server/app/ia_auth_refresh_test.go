package app

import (
	"errors"
	"net/http"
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
	old := archiveAutoLoginRetryDelay
	archiveAutoLoginRetryDelay = 10 * time.Millisecond
	t.Cleanup(func() { archiveAutoLoginRetryDelay = old })

	a := NewApp()
	a.IAHTTPClient = NewDownloadHTTPClient(newIACookieJar())
	var calls atomic.Int32
	a.loginSharedFn = func() error { return login(a, int(calls.Add(1))) }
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
	time.Sleep(archiveAutoLoginRetryDelay + 20*time.Millisecond)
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
