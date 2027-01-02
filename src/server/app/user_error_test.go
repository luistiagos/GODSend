package app

import (
	"strings"
	"testing"

	"godsend/models"
)

func TestFormatErrorForUserTranslatesTechnicalErrors(t *testing.T) {
	cases := []struct {
		name      string
		raw       string
		wantMatch string
		forbidden []string
	}{
		{
			name:      "download network error",
			raw:       `Download failed: Get "https://archive.org/download/x.zip": dial tcp: lookup archive.org: no such host`,
			wantMatch: "internet",
			forbidden: []string{"dial tcp", "https://", "Download failed"},
		},
		{
			name:      "archive.org 401 never asks the customer for an account",
			raw:       "HTTP 401 from archive.org: acesso recusado mesmo com a sessao da conta compartilhada (item restrito ou sessao nao autenticada)",
			wantMatch: "Não precisa criar conta",
			forbidden: []string{"conta gratuita", "Internet Archive", "archive.org", "Configurações", "HTTP 401"},
		},
		{
			name:      "ftp connect error",
			raw:       "FTP connect: dial tcp 192.168.1.50:21: i/o timeout",
			wantMatch: "Aurora",
			forbidden: []string{"dial tcp", "i/o timeout", "FTP connect"},
		},
		{
			name:      "missing local ISO",
			raw:       `No ISO in Transfer folder for "Halo 3"`,
			wantMatch: "Transfer",
			forbidden: []string{"No ISO in Transfer folder"},
		},
		{
			name:      "catalog miss",
			raw:       "Not found in Minerva Archive",
			wantMatch: "catálogo",
			forbidden: []string{"Not found in Minerva"},
		},
		{
			name:      "corrupt archive extract",
			raw:       "Extract failed: 7z unexpected EOF",
			wantMatch: "baixado veio incompleto ou danificado",
			forbidden: []string{"Extract failed", "unexpected EOF"},
		},
		{
			name:      "FAT32 4GB limit",
			raw:       "formato XEX possui arquivo de 5.10 GB incompativel com pendrive FAT32 (limite 4 GB)",
			wantMatch: "GOD",
			forbidden: []string{"FAT32"},
		},
		{
			name:      "panic recovery",
			raw:       "Erro interno ao processar: runtime error: invalid memory address",
			wantMatch: "tentar novamente",
			forbidden: []string{"invalid memory"},
		},
		{
			name:      "minerva zero seeders stall",
			raw:       "Minerva torrent failed: Minerva sem fontes ativas (peers: 50, seeders: 0) por 45s: download estagnado sem dados, alternando para o próximo provedor",
			wantMatch: "sem seeders ativos",
			forbidden: []string{"Minerva torrent failed", "Download failed"},
		},
		{
			// [[electron-renderer-fila-mostra-erro-de-usb-para-release-incompleta-porque_2026-12-01T14-33]]: telemetria 15109.
			name:      "release incompleta becomes layman install-disc guidance",
			raw:       releaseIncompleta15109,
			wantMatch: "Baixe também o Disco 1",
			forbidden: []string{"release incompleta", "release", "Content/", "545408A7", "faltam", "USB"},
		},
		{
			name:      "release incompleta without disc number",
			raw:       "release incompleta: Jogo X exige o conteudo de instalacao em Content/0000000000000000/545408A7/00000002",
			wantMatch: "outro disco",
			forbidden: []string{"release incompleta", "Content/", "545408A7", "Disco "},
		},
		{
			name:      "preserves layman Portuguese message",
			raw:       "Não há espaço no disco do PC (C:) para extrair o jogo: são necessários 7.00 GB e há 2.00 GB livres. Libere espaço e tente novamente; o download já concluído é reaproveitado.",
			wantMatch: "Libere espaço",
		},
		{
			name:      "local device identity mismatch becomes layman guidance without raw drive path",
			raw:       `falha no dispositivo local: o dispositivo montado em D:\ nao possui o identificador esperado (outro pendrive ou formatado)`,
			wantMatch: "trocado ou formatado",
			forbidden: []string{`D:\`, "identificador esperado"},
		},
		{
			name:      "local device reconnect timeout becomes layman guidance without raw drive path",
			raw:       `falha no dispositivo local: tempo esgotado aguardando reconexao do dispositivo em D:\`,
			wantMatch: "desconectou",
			forbidden: []string{`D:\`, "tempo esgotado aguardando reconexao"},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := FormatErrorForUser(tc.raw)
			if !strings.Contains(strings.ToLower(got), strings.ToLower(tc.wantMatch)) {
				t.Fatalf("FormatErrorForUser(%q) = %q, want substring %q", tc.raw, got, tc.wantMatch)
			}
			for _, bad := range tc.forbidden {
				if strings.Contains(got, bad) {
					t.Fatalf("FormatErrorForUser(%q) leaked technical text %q in %q", tc.raw, bad, got)
				}
			}
		})
	}
}

// Literal da telemetria 15109; o mesmo texto esta em src/electron-app/tests/unit/userFriendlyError.test.cjs.
const releaseIncompleta15109 = "release incompleta: Grand Theft Auto V + MOD Definitive Edition 1.5.1 ( COPIA E COLA ) exige o conteudo de instalacao do Disco 1 em Content/0000000000000000/545408A7/00000002, que nao veio no arquivo baixado nem esta no destino (faltam 545408A700000000, 545408A700000001, 545408A700000002, 545408A700000003)"

// fallback.go::ProcessGameWithFallback traduz e app.go::LogStatus traduz de novo: a frase
// leiga de "release incompleta" tem de sobreviver a segunda passada sem virar outra.
func TestFormatErrorForUserReleaseIncompletaIsIdempotent(t *testing.T) {
	once := FormatErrorForUser(releaseIncompleta15109)
	if twice := FormatErrorForUser(once); twice != once {
		t.Fatalf("second translation changed the message:\n once: %q\ntwice: %q", once, twice)
	}
	a := NewApp()
	a.LogStatus("GTA V", "Error", once)
	v, _ := a.JobQueue.Load("GTA V")
	if got := v.(models.GameStatus).Message; got != once {
		t.Fatalf("LogStatus changed the translated message: %q", got)
	}
}

func TestLogStatusTranslatesErrorForQueue(t *testing.T) {
	a := NewApp()
	a.LogStatus("Halo 3", "Error", `Download failed: Get "https://example.com/a.7z": dial tcp 1.2.3.4:443: i/o timeout`)
	v, ok := a.JobQueue.Load("Halo 3")
	if !ok {
		t.Fatal("expected Halo 3 in JobQueue")
	}
	gs := v.(models.GameStatus)
	if gs.State != "Error" {
		t.Fatalf("expected state Error, got %q", gs.State)
	}
	if strings.Contains(gs.Message, "dial tcp") || strings.Contains(gs.Message, "https://") {
		t.Fatalf("LogStatus leaked technical detail to JobQueue: %q", gs.Message)
	}
	if !strings.Contains(gs.Message, "internet") {
		t.Fatalf("expected friendly internet guidance in JobQueue, got %q", gs.Message)
	}
}

func TestFormatErrorForUserIANotFoundIsCatalogMessage(t *testing.T) {
	notFound := "IA search failed: not found in Internet Archive: Crash Nitro Kart (USA)"
	got := FormatErrorForUser(notFound)
	if !strings.Contains(got, "não está disponível para download neste catálogo") {
		t.Fatalf("IA not found: got %q", got)
	}
	for _, f := range []string{"internet", "VPN", "antivírus", "Internet Archive"} {
		if strings.Contains(got, f) {
			t.Fatalf("IA not found: %q contains %q", got, f)
		}
	}
	if again := FormatErrorForUser(got); again != got {
		t.Fatalf("not idempotent: %q -> %q", got, again)
	}
	for _, raw := range []string{
		"IA search failed: not found in Internet Archive: X (coleção IA indisponível: microsoft_xbox_c_part1)",
		"IA search failed: dial tcp: lookup archive.org: no such host",
	} {
		if got := FormatErrorForUser(raw); !strings.Contains(got, "internet") {
			t.Fatalf("%q: want internet message, got %q", raw, got)
		}
	}
}

func TestFormatErrorForUserDownloadIntegrityMismatch(t *testing.T) {
	raw := "Download failed: persistir conclusao do download: download corrompido: hash SHA-256 divergente da fonte (local=aaaa fonte=bbbb instabilidade_leitura=sim)"
	got := FormatErrorForUser(raw)
	if !strings.Contains(strings.ToLower(got), "baixado veio incompleto ou danificado") {
		t.Fatalf("expected corrupt download layman message, got %q", got)
	}
	for _, bad := range []string{"SHA-256", "local=", "fonte=", "instabilidade_leitura", "Download failed"} {
		if strings.Contains(got, bad) {
			t.Fatalf("leaked technical token %q in %q", bad, got)
		}
	}
}

func TestLoadOrCreateInstallID(t *testing.T) {
	t.Setenv("GODSEND_INSTALL_ID", "")
	dir := t.TempDir()
	first := loadOrCreateInstallID(dir)
	if len(first) != 16 {
		t.Fatalf("expected 16-char hex install ID, got %q", first)
	}
	second := loadOrCreateInstallID(dir)
	if second != first {
		t.Fatalf("expected persisted install ID %q, got %q", first, second)
	}

	t.Setenv("GODSEND_INSTALL_ID", "ABCDEF0123456789")
	if envID := loadOrCreateInstallID(dir); envID != "abcdef0123456789" {
		t.Fatalf("expected env override install ID, got %q", envID)
	}
}

// Auth status codes count only as a standalone number, never inside a hex file name or Title ID.
// [[xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55]]
func TestFormatErrorForUserAuthCodesOnlyAsWholeNumber(t *testing.T) {
	const senha = "recusou o usuário ou a senha"
	const recusado = "recusou o download"
	cases := []struct {
		raw       string
		want      string
		forbidden []string
	}{
		{"FTP upload: STOR F2A1B5309C: 426 Connection interrupted", "Não foi possível enviar o jogo para o seu Xbox 360", []string{senha}},
		{"530 Login incorrect", senha, nil},
		{"ftp: 530 not logged in", senha, nil},
		{"Title 555308B6 falhou: arquivo ausente", "", []string{senha, recusado}},
		{"arquivo 14013 ausente", "", []string{recusado}},
		{"HTTP 401", recusado, nil},
		{"status 403", recusado, nil},
	}
	for _, tc := range cases {
		got := FormatErrorForUser(tc.raw)
		if tc.want != "" && !strings.Contains(got, tc.want) {
			t.Errorf("%q: want %q in %q", tc.raw, tc.want, got)
		}
		for _, f := range tc.forbidden {
			if strings.Contains(got, f) {
				t.Errorf("%q: must not contain %q, got %q", tc.raw, f, got)
			}
		}
	}
}
