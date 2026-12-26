package http

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	stdhttp "net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"godsend/app"
	"godsend/infrastructure/usb"
)

func TestHandleToolsWindowsUSBDrives(t *testing.T) {
	deps := &Deps{App: app.NewApp()}
	mux := deps.NewRouter()

	// POST must be rejected with 405.
	postRec := httptest.NewRecorder()
	mux.ServeHTTP(postRec, httptest.NewRequest(stdhttp.MethodPost, "/tools/windows-usb-drives", nil))
	if postRec.Code != stdhttp.StatusMethodNotAllowed {
		t.Fatalf("POST status = %d, want 405", postRec.Code)
	}

	// GET must return 200 with valid JSON payload.
	getRec := httptest.NewRecorder()
	mux.ServeHTTP(getRec, httptest.NewRequest(stdhttp.MethodGet, "/tools/windows-usb-drives?health=1&timeoutMs=2000", nil))
	if getRec.Code != stdhttp.StatusOK {
		t.Fatalf("GET status = %d, want 200 (body=%s)", getRec.Code, getRec.Body.String())
	}
	var payload usb.WindowsUSBEnumerationResult
	if err := json.Unmarshal(getRec.Body.Bytes(), &payload); err != nil {
		t.Fatalf("invalid JSON: %v (body=%s)", err, getRec.Body.String())
	}
	if !payload.OK {
		t.Fatalf("expected ok=true, got %+v", payload)
	}
	if payload.Devices == nil {
		t.Fatalf("expected non-nil Devices slice, got %+v", payload)
	}
}

func TestHandleToolsWindowsUSBEjectAndFlushGuardrails(t *testing.T) {
	deps := &Deps{App: app.NewApp()}
	mux := deps.NewRouter()

	for _, path := range []string{"/tools/windows-usb-eject", "/tools/windows-usb-flush"} {
		// GET must be rejected with 405.
		getRec := httptest.NewRecorder()
		mux.ServeHTTP(getRec, httptest.NewRequest(stdhttp.MethodGet, path, nil))
		if getRec.Code != stdhttp.StatusMethodNotAllowed {
			t.Fatalf("%s GET status = %d, want 405", path, getRec.Code)
		}

		// POST without root must return 400.
		badRec := httptest.NewRecorder()
		mux.ServeHTTP(badRec, httptest.NewRequest(stdhttp.MethodPost, path, nil))
		if badRec.Code != stdhttp.StatusBadRequest {
			t.Fatalf("%s empty POST status = %d, want 400", path, badRec.Code)
		}

		// POST for system drive C:\ must refuse (ok=false).
		sysRec := httptest.NewRecorder()
		mux.ServeHTTP(sysRec, httptest.NewRequest(stdhttp.MethodPost, path+"?root=C:\\", nil))
		if sysRec.Code != stdhttp.StatusOK {
			t.Fatalf("%s system drive POST status = %d, want 200", path, sysRec.Code)
		}
		var res struct {
			OK    bool   `json:"ok"`
			Error string `json:"error"`
		}
		if err := json.Unmarshal(sysRec.Body.Bytes(), &res); err != nil {
			t.Fatalf("%s invalid JSON: %v", path, err)
		}
		if res.OK || res.Error == "" {
			t.Fatalf("%s expected ok=false with error for C:\\, got %+v", path, res)
		}
	}
}

func TestHandleToolsWindowsUSBVerify(t *testing.T) {
	deps := &Deps{App: app.NewApp()}
	mux := deps.NewRouter()

	// GET must be rejected with 405.
	getRec := httptest.NewRecorder()
	mux.ServeHTTP(getRec, httptest.NewRequest(stdhttp.MethodGet, "/tools/windows-usb-verify", nil))
	if getRec.Code != stdhttp.StatusMethodNotAllowed {
		t.Fatalf("GET status = %d, want 405", getRec.Code)
	}

	// Empty payload must return 400.
	badRec := httptest.NewRecorder()
	mux.ServeHTTP(badRec, httptest.NewRequest(stdhttp.MethodPost, "/tools/windows-usb-verify", strings.NewReader("{}")))
	if badRec.Code != stdhttp.StatusBadRequest {
		t.Fatalf("empty POST status = %d, want 400", badRec.Code)
	}

	// Payload with files but missing rootPath must return 400 (root containment required).
	noRootRec := httptest.NewRecorder()
	mux.ServeHTTP(noRootRec, httptest.NewRequest(stdhttp.MethodPost, "/tools/windows-usb-verify", strings.NewReader(`{"files":[{"relativePath":"a.bin","fullPath":"C:\\Windows\\win.ini","sizeBytes":1}]}`)))
	if noRootRec.Code != stdhttp.StatusBadRequest {
		t.Fatalf("missing rootPath POST status = %d, want 400", noRootRec.Code)
	}

	// Valid file verification must return 200 with bypassedCache=true.
	dir := t.TempDir()
	sample := []byte("xbox360-verify-http-test")
	fp := filepath.Join(dir, "launch.ini")
	if err := os.WriteFile(fp, sample, 0644); err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(sample)
	body, _ := json.Marshal(usb.VerifyRequest{
		RootPath:      dir,
		FlushDirPaths: []string{dir},
		Files: []usb.VerifyFileExpectation{
			{RelativePath: "launch.ini", FullPath: fp, SizeBytes: int64(len(sample)), SHA256: hex.EncodeToString(sum[:])},
		},
	})
	okRec := httptest.NewRecorder()
	mux.ServeHTTP(okRec, httptest.NewRequest(stdhttp.MethodPost, "/tools/windows-usb-verify", bytes.NewReader(body)))
	if okRec.Code != stdhttp.StatusOK {
		t.Fatalf("POST status = %d, want 200 (body=%s)", okRec.Code, okRec.Body.String())
	}
	var res usb.VerifyResult
	if err := json.Unmarshal(okRec.Body.Bytes(), &res); err != nil {
		t.Fatalf("invalid JSON: %v", err)
	}
	if !res.OK || !res.BypassedCache || res.CheckedCount != 1 {
		t.Fatalf("unexpected verify response: %+v", res)
	}
}
