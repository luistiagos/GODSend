package content

import (
	"bytes"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"

	"godsend/app"
)

func TestContentDownloadURLToFileAuthenticatesAndRefreshesArchiveOrg(t *testing.T) {
	payload := []byte("STFS-DLC-PAYLOAD-DATA")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie("logged-in-sig")
		if err != nil || c.Value != "fresh-dlc-session" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		_, _ = w.Write(payload)
	}))
	defer server.Close()

	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	archiveURL, _ := url.Parse("https://archive.org/")
	srvURL, _ := url.Parse(server.URL)
	jar.SetCookies(archiveURL, []*http.Cookie{{Name: "logged-in-sig", Value: "expired", Path: "/", Domain: ".archive.org", Secure: true}})
	jar.SetCookies(srvURL, []*http.Cookie{{Name: "logged-in-sig", Value: "expired", Path: "/"}})

	a := app.NewApp()
	a.IAHTTPClient = app.NewDownloadHTTPClient(jar)
	var logins atomic.Int32
	a.LoginSharedFn = func() error {
		logins.Add(1)
		jar.SetCookies(archiveURL, []*http.Cookie{{Name: "logged-in-sig", Value: "fresh-dlc-session", Path: "/", Domain: ".archive.org", Secure: true}})
		jar.SetCookies(srvURL, []*http.Cookie{{Name: "logged-in-sig", Value: "fresh-dlc-session", Path: "/"}})
		return nil
	}

	svc := &Service{App: a}
	dest := filepath.Join(t.TempDir(), "dlc.bin")
	if err := svc.downloadURLToFile(server.URL+"/archive.org/download/microsoft_xbox360_digital_part7/dlc.bin", dest); err != nil {
		t.Fatalf("downloadURLToFile em item restrito do archive.org falhou: %v", err)
	}
	if logins.Load() != 1 {
		t.Fatalf("esperava 1 refresh compartilhado, houve %d", logins.Load())
	}
	got, err := os.ReadFile(dest)
	if err != nil || !bytes.Equal(got, payload) {
		t.Fatalf("conteudo gravado divergente: %q err=%v", got, err)
	}
}
