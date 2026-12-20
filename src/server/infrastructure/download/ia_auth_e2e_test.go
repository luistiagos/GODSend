package download

import (
	"archive/zip"
	"crypto/md5"
	"encoding/hex"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"godsend/app"
)

const (
	// Restricted (collection "loggedin") archive.org item just above IAParallelThreshold (32 MiB)
	// so both IADownloadChunkedParallel and DownloadWithProgress exercise the parallel range engine.
	liveRestrictedIAURL  = "https://archive.org/download/microsoft_xbox360_digital_part7/Sensible%20World%20of%20Soccer%20%28World%29%20%28XBLA%29.zip"
	liveRestrictedIASize = int64(33778841)
	liveRestrictedIAMD5  = "55f25e6536e054e51625a"
)

func verifyDownloadedZIP(t *testing.T, path string, wantSize int64, wantMD5Prefix string) {
	t.Helper()
	st, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat %s: %v", path, err)
	}
	if st.Size() != wantSize {
		t.Fatalf("tamanho divergente: obtido %d, esperado %d", st.Size(), wantSize)
	}
	f, err := os.Open(path)
	if err != nil {
		t.Fatalf("open %s: %v", path, err)
	}
	h := md5.New()
	_, copyErr := io.Copy(h, f)
	_ = f.Close()
	if copyErr != nil {
		t.Fatalf("md5 %s: %v", path, copyErr)
	}
	gotMD5 := hex.EncodeToString(h.Sum(nil))
	if wantMD5Prefix != "" && !strings.HasPrefix(gotMD5, wantMD5Prefix) {
		t.Fatalf("MD5 divergente: obtido %s, esperado prefixo %s", gotMD5, wantMD5Prefix)
	}
	zr, err := zip.OpenReader(path)
	if err != nil {
		t.Fatalf("zip invalido em %s: %v", path, err)
	}
	if len(zr.File) == 0 {
		_ = zr.Close()
		t.Fatalf("zip vazio em %s", path)
	}
	_ = zr.Close()
}

// TestLiveArchiveOrgParallel401CollisionRecoversAndDownloads verifies end-to-end
// against real archive.org that:
//  1. The target item genuinely requires login (HTTP 401 when anonymous).
//  2. Starting IADownloadChunkedParallel with 4 parallel workers and an expired
//     session cookie causes concurrent 401s against real archive.org, which
//     coalesce into a single shared-account login, retry, and download all
//     32.2 MiB with verified MD5 and valid ZIP structure.
//  3. Starting DownloadWithProgress with an expired user cookie rejects the
//     user credential, logs in with the shared account, probes, downloads in
//     parallel via real archive.org redirects, and finishes intact.
//
// Opt-in via GODSEND_LIVE_IA_E2E=1 so offline `go test ./...` stays deterministic.
func TestLiveArchiveOrgParallel401CollisionRecoversAndDownloads(t *testing.T) {
	if os.Getenv("GODSEND_LIVE_IA_E2E") != "1" {
		t.Skip("set GODSEND_LIVE_IA_E2E=1 to run the live archive.org E2E test")
	}

	// Step 1: confirm the item really returns HTTP 401 anonymously right now.
	anonClient := &http.Client{Timeout: 30 * time.Second}
	anonReq, err := http.NewRequest("GET", liveRestrictedIAURL, nil)
	if err != nil {
		t.Fatal(err)
	}
	anonReq.Header.Set("Range", "bytes=0-0")
	anonResp, err := anonClient.Do(anonReq)
	if err != nil {
		t.Fatalf("requisicao anonima ao archive.org falhou: %v", err)
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(anonResp.Body, 4096))
	_ = anonResp.Body.Close()
	if anonResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("item esperado como restrito (401 anonimo), recebeu HTTP %d", anonResp.StatusCode)
	}

	// Step 2: parallel workers collide on real 401 with a stale session cookie in the jar.
	t.Run("parallel_401_collision_expired_session", func(t *testing.T) {
		jar, err := cookiejar.New(nil)
		if err != nil {
			t.Fatal(err)
		}
		archiveURL, _ := url.Parse("https://archive.org/")
		jar.SetCookies(archiveURL, []*http.Cookie{
			{Name: "logged-in-sig", Value: "expired-e2e-session-token", Path: "/", Domain: ".archive.org", Secure: true},
		})

		a := app.NewApp()
		a.IAHTTPClient = app.NewDownloadHTTPClient(jar)
		a.IADownloadMaxParallel = 4

		svc := &Service{App: a}
		dest := filepath.Join(t.TempDir(), "swos-parallel.zip")
		if err := svc.IADownloadChunkedParallel(liveRestrictedIAURL, dest, "SWOS-Parallel-E2E", app.IADownloadBase, liveRestrictedIASize); err != nil {
			t.Fatalf("download paralelo real no archive.org falhou durante refresh de 401: %v", err)
		}
		verifyDownloadedZIP(t, dest, liveRestrictedIASize, liveRestrictedIAMD5)

		diag := a.IAAuthDiagnostic()
		if !strings.Contains(diag, "sessao_no_jar=sim") || !strings.Contains(diag, "login_compartilhado=ok_ha_") {
			t.Fatalf("diagnostico inesperado apos refresh real: %s", diag)
		}
		events := strings.Join(a.IAAuthRecentEvents(), "\n")
		if !strings.Contains(events, "refresh_login_ok") {
			t.Fatalf("eventos IA nao registraram refresh_login_ok: %q", events)
		}
	})

	// Step 3: full DownloadWithProgress with an expired personal cookie (probe -> parallel -> finalize).
	t.Run("full_download_with_expired_user_cookie", func(t *testing.T) {
		t.Setenv("GODSEND_IA_COOKIE", "logged-in-sig=cookie-pessoal-vencido-e2e")
		t.Setenv("GODSEND_IA_AUTHORIZATION", "")
		t.Setenv("GODSEND_IA_MAX_CONNECTIONS", "4")

		a := app.NewApp()
		a.LoadIAAuthFromEnv()

		svc := &Service{App: a}
		dest := filepath.Join(t.TempDir(), "swos-full.zip")
		if err := svc.DownloadWithProgress(liveRestrictedIAURL, dest, "SWOS-Full-E2E", app.IADownloadBase); err != nil {
			t.Fatalf("DownloadWithProgress real no archive.org falhou com cookie vencido: %v", err)
		}
		verifyDownloadedZIP(t, dest, liveRestrictedIASize, liveRestrictedIAMD5)

		diag := a.IAAuthDiagnostic()
		if !strings.Contains(diag, "cookie_do_usuario=rejeitado") || !strings.Contains(diag, "sessao_no_jar=sim") {
			t.Fatalf("diagnostico inesperado apos rejeitar cookie do usuario: %s", diag)
		}
		events := strings.Join(a.IAAuthRecentEvents(), "\n")
		if !strings.Contains(events, "user_creds_rejected") || !strings.Contains(events, "refresh_login_ok") {
			t.Fatalf("eventos IA nao registraram user_creds_rejected + refresh_login_ok: %q", events)
		}
	})
}
