package http

import (
	"encoding/json"
	stdhttp "net/http"
	"net/http/httptest"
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
