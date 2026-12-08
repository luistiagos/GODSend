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
