package pipeline

import (
	"errors"
	"fmt"
	"strings"
	"testing"

	"godsend/app"
)

func TestIsFAT32LimitErrorNilSafe(t *testing.T) {
	if isFAT32LimitError(nil) {
		t.Fatal("expected nil error to return false for isFAT32LimitError")
	}
	if !isFAT32LimitError(ErrFAT32FileSizeLimit) {
		t.Fatal("expected ErrFAT32FileSizeLimit to return true")
	}
	wrapped := fmt.Errorf("wrap: %w", ErrFAT32FileSizeLimit)
	if !isFAT32LimitError(wrapped) {
		t.Fatal("expected wrapped ErrFAT32FileSizeLimit to return true")
	}
	customStr := errors.New("arquivo excede o limite maximo de 4 GB para particao")
	if !isFAT32LimitError(customStr) {
		t.Fatal("expected message containing 4 GB limit to return true")
	}
	otherErr := errors.New("network timeout")
	if isFAT32LimitError(otherErr) {
		t.Fatal("expected unrelated error to return false")
	}
}

func TestIsDownloadTooSlowErrorNilSafe(t *testing.T) {
	if isDownloadTooSlowError(nil) {
		t.Fatal("expected nil error to return false for isDownloadTooSlowError")
	}
	if !isDownloadTooSlowError(app.ErrDownloadTooSlow) {
		t.Fatal("expected ErrDownloadTooSlow to return true")
	}
	wrapped := fmt.Errorf("download: %w", app.ErrDownloadTooSlow)
	if !isDownloadTooSlowError(wrapped) {
		t.Fatal("expected wrapped ErrDownloadTooSlow to return true")
	}
	customStr := errors.New("download muito lento cancelado")
	if !isDownloadTooSlowError(customStr) {
		t.Fatal("expected message containing muito lento to return true")
	}
	otherErr := errors.New("checksum mismatch")
	if isDownloadTooSlowError(otherErr) {
		t.Fatal("expected unrelated error to return false")
	}
	if isDownloadTooSlowError(app.ErrDownloadStalled) {
		t.Fatal("expected ErrDownloadStalled not to be treated as retryable slow download")
	}
	if !isDownloadStalledError(app.ErrDownloadStalled) {
		t.Fatal("expected ErrDownloadStalled to match isDownloadStalledError")
	}
}

// [[pipeline-jogo-nao-encontrado-em-nenhuma-fonte-mostra-mensagem-de-internet_2026-11-24T21-07]]
func TestFallbackUserMessage(t *testing.T) {
	const internetMsg = "Não foi possível baixar o jogo pela internet agora. Verifique se sua internet está funcionando, pause VPN ou antivírus se estiver usando, e clique em tentar novamente."
	hfUnsupported := errors.New("plataforma xbox nao suportada no HuggingFace")
	iaNotFound := errors.New("IA search failed: not found in Internet Archive: Crash Nitro Kart (USA)")
	minervaNoSeeders := fmt.Errorf("Minerva torrent failed: Minerva sem fontes ativas (peers: 52, seeders: 0) por 45s: %w", app.ErrDownloadStalled)
	minervaMiss := errors.New("jogo nao encontrado no catalogo")

	cases := []struct {
		name string
		errs []error
		want string
	}{
		{"todas indisponiveis (chamado #437)", []error{hfUnsupported, iaNotFound, minervaNoSeeders}, noSourceHasGameMessage},
		{"IA nao achou + Minerva sem resposta", []error{iaNotFound, fmt.Errorf("Minerva torrent failed: Minerva torrent sem resposta por 45s: %w", app.ErrDownloadStalled)}, internetMsg},
		{"IA nao achou + Minerva dial tcp", []error{iaNotFound, errors.New("Minerva torrent failed: dial tcp 1.2.3.4:443: i/o timeout")}, internetMsg},
		{"colecao IA indisponivel + Minerva catalogo", []error{errors.New("IA search failed: not found in Internet Archive: X (coleção IA indisponível: microsoft_xbox_c)"), minervaMiss}, internetMsg},
		{"so catalogo ausente", []error{hfUnsupported, minervaMiss}, noSourceHasGameMessage},
	}
	for _, c := range cases {
		got := fallbackUserMessage(c.errs)
		if got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}

	for _, banned := range []string{"internet", "VPN", "antivírus"} {
		if strings.Contains(noSourceHasGameMessage, banned) {
			t.Errorf("frase de nenhuma fonte cita %q", banned)
		}
	}
	// LogStatus("Error") passa a mensagem por FormatErrorForUser de novo.
	if got := app.FormatErrorForUser(noSourceHasGameMessage); got != noSourceHasGameMessage {
		t.Errorf("FormatErrorForUser nao e idempotente na frase nova: %q", got)
	}
	if got := fallbackUserMessage(nil); got == noSourceHasGameMessage {
		t.Errorf("sem erro registrado deve manter o texto antigo, veio %q", got)
	}
}

// [[electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]]
func TestLocalStagingMessageForSystemResources(t *testing.T) {
	const internetMsg = "Não foi possível baixar o jogo pela internet agora. Verifique se sua internet está funcionando, pause VPN ou antivírus se estiver usando, e clique em tentar novamente."
	for _, raw := range systemResourcesMessages {
		err := classifyLocalStorageFailure(nil, "convert-god", errors.New(raw))
		msg := localStagingMessage(err, `C:\godsend-data\runtime\Temp`)
		if !strings.Contains(msg, "sem memória") {
			t.Errorf("%q: frase sem a causa de memoria: %q", raw, msg)
		}
		if msg == internetMsg || strings.Contains(msg, "internet") {
			t.Errorf("%q: falta de memoria do PC virou mensagem de internet: %q", raw, msg)
		}
		if strings.Contains(msg, `C:\`) || strings.Contains(msg, "Data0039") {
			t.Errorf("%q: frase vaza o erro cru: %q", raw, msg)
		}
		// LogStatus("Error") passa a mensagem por FormatErrorForUser de novo.
		if got := app.FormatErrorForUser(msg); got != msg {
			t.Errorf("FormatErrorForUser muda a frase de memoria: %q", got)
		}
	}
}

func TestAppendIAAuthTelemetryLogsOnlyOnIAFailures(t *testing.T) {
	events := []string{"[18:00:01] ensure_login_failed: fetch shared credentials: timeout"}

	iaErrs := []string{
		"huggingface: jogo nao encontrado no catalogo",
		"ia: Download failed: HTTP 401 from archive.org: acesso recusado",
	}
	gotIA := appendIAAuthTelemetryLogs(iaErrs, events)
	if len(gotIA) != len(iaErrs)+1 || gotIA[len(gotIA)-1] != "ia_auth: "+events[0] {
		t.Fatalf("esperava evento IA anexado aos logs da telemetria, veio: %#v", gotIA)
	}

	otherErrs := []string{
		"huggingface: extract failed: archive corrupt",
		"minerva: jogo nao encontrado no catalogo",
	}
	gotOther := appendIAAuthTelemetryLogs(otherErrs, events)
	if len(gotOther) != len(otherErrs) {
		t.Fatalf("falha sem IA/401/403 nao deveria anexar eventos IA, veio: %#v", gotOther)
	}
}
