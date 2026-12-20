package app

import (
	"errors"
	"strings"
	"testing"
	"time"
)

func TestIAAuthDiagnosticDistinguishesLoginStates(t *testing.T) {
	a := NewApp()
	a.IAHTTPClient = NewDownloadHTTPClient(newIACookieJar())

	if got := a.IAAuthDiagnostic(); !strings.Contains(got, "cookie_do_usuario=nao") ||
		!strings.Contains(got, "sessao_no_jar=nao") || !strings.Contains(got, "nunca_tentado") {
		t.Fatalf("estado inicial: %q", got)
	}

	a.IACookieHeader = "logged-in-sig=SEGREDO123; logged-in-user=alguem"
	a.seedIACookieJar(a.IACookieHeader)
	got := a.IAAuthDiagnostic()
	if !strings.Contains(got, "cookie_do_usuario=sim") || !strings.Contains(got, "sessao_no_jar=sim") {
		t.Fatalf("com cookie do usuario: %q", got)
	}
	if strings.Contains(got, "SEGREDO123") || strings.Contains(got, "alguem") {
		t.Fatalf("o diagnostico vazou o cookie: %q", got)
	}

	a.iaAutoLoginLastAttempt = time.Now().Add(-30 * time.Second)
	a.iaAutoLoginLastErr = errors.New("fetch shared credentials: timeout")
	if got := a.IAAuthDiagnostic(); !strings.Contains(got, "falhou_ha_") || !strings.Contains(got, "fetch shared credentials: timeout") {
		t.Fatalf("login falho: %q", got)
	}

	a.iaAutoLoginLastErr = nil
	if got := a.IAAuthDiagnostic(); !strings.Contains(got, "ok_ha_") {
		t.Fatalf("login ok: %q", got)
	}

	a.iaAutoLoginMu.Lock()
	got = a.IAAuthDiagnostic()
	a.iaAutoLoginMu.Unlock()
	if !strings.Contains(got, "em_andamento") {
		t.Fatalf("login em andamento nao pode bloquear o relato de erro: %q", got)
	}
}

func TestIAAuthDiagnosticShowsPreviousResultWhileInProgressAndLogsRecentEvents(t *testing.T) {
	old := ArchiveAutoLoginRetryDelay
	ArchiveAutoLoginRetryDelay = 10 * time.Millisecond
	t.Cleanup(func() { ArchiveAutoLoginRetryDelay = old })

	a := NewApp()
	a.IAHTTPClient = NewDownloadHTTPClient(newIACookieJar())
	a.IACookieHeader = "logged-in-sig=SEGREDO_XYZ"
	a.seedIACookieJar(a.IACookieHeader)

	// Before any login has completed, holding the mutex reports anterior=nunca_tentado.
	a.iaAutoLoginMu.Lock()
	got := a.IAAuthDiagnostic()
	a.iaAutoLoginMu.Unlock()
	if !strings.Contains(got, "em_andamento") || !strings.Contains(got, "anterior=nunca_tentado") {
		t.Fatalf("em_andamento sem tentativa anterior: %q", got)
	}

	// After a failed login, holding the mutex still exposes the previous failure
	// without blocking or leaking any credential.
	a.LoginSharedFn = func() error { return errors.New("fetch shared credentials: i/o timeout") }
	_ = a.RefreshIAAuthSession()

	a.iaAutoLoginMu.Lock()
	got = a.IAAuthDiagnostic()
	a.iaAutoLoginMu.Unlock()
	if !strings.Contains(got, "em_andamento") || !strings.Contains(got, "anterior=falhou_ha_") || !strings.Contains(got, "i/o timeout") {
		t.Fatalf("em_andamento deveria carregar o resultado anterior: %q", got)
	}
	if strings.Contains(got, "SEGREDO_XYZ") {
		t.Fatalf("diagnostico vazou cookie: %q", got)
	}

	events := strings.Join(a.IAAuthRecentEvents(), "\n")
	if !strings.Contains(events, "user_creds_rejected") || !strings.Contains(events, "refresh_attempt_1_failed") {
		t.Fatalf("eventos recentes ausentes: %q", events)
	}
	if strings.Contains(events, "SEGREDO_XYZ") {
		t.Fatalf("eventos recentes vazaram cookie: %q", events)
	}
}

func TestEnsureAuthEventIsVisibleImmediatelyToWakingWaiters(t *testing.T) {
	old := ArchiveAutoLoginRetryDelay
	ArchiveAutoLoginRetryDelay = 100 * time.Millisecond
	t.Cleanup(func() { ArchiveAutoLoginRetryDelay = old })

	a := NewApp()
	a.IAHTTPClient = NewDownloadHTTPClient(newIACookieJar())
	started := make(chan struct{})
	a.LoginSharedFn = func() error {
		close(started)
		time.Sleep(60 * time.Millisecond)
		return errors.New("ensure network error")
	}

	firstDone := make(chan error, 1)
	go func() { firstDone <- a.EnsureIAAuthSession() }()
	<-started

	// Second caller queues on call.done and checks IAAuthRecentEvents immediately on wake.
	if err := a.EnsureIAAuthSession(); err == nil {
		t.Fatal("esperava erro compartilhado no waiter")
	}
	events := strings.Join(a.IAAuthRecentEvents(), "\n")
	if !strings.Contains(events, "ensure_login_failed: ensure network error") {
		t.Fatalf("waiter acordou antes de ensure_login_failed ser registrado: %q", events)
	}
	<-firstDone
}
