package main

import (
	"encoding/json"
	"os"
	"testing"
)

// appVersion must follow the version bump in package.json: it is what the
// telemetry reports carry ([[pipeline-report-de-telemetria-do-backend-nao-carrega-versao-do-app_2026-10-10T23-30]]).
func TestAppVersionMatchesPackageJSON(t *testing.T) {
	data, err := os.ReadFile("../../package.json")
	if err != nil {
		t.Fatal(err)
	}
	var pkg struct {
		Version string `json:"version"`
	}
	if err := json.Unmarshal(data, &pkg); err != nil {
		t.Fatal(err)
	}
	if appVersion != pkg.Version {
		t.Fatalf("appVersion = %q, package.json version = %q", appVersion, pkg.Version)
	}
}

func TestHandleOneShotCLICommandIgnoredWhenNoFlag(t *testing.T) {
	handled, code := handleOneShotCLICommand([]string{"godsend.exe"})
	if handled || code != 0 {
		t.Fatalf("expected (false, 0), got (%v, %d)", handled, code)
	}
}

func TestHandleOneShotCLICommandEnumerateWindowsUSB(t *testing.T) {
	oldStdout := os.Stdout
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	os.Stdout = w
	handled, code := handleOneShotCLICommand([]string{"godsend.exe", "--enumerate-windows-usb", "--timeout-ms=2000"})
	w.Close()
	os.Stdout = oldStdout

	if !handled || code != 0 {
		t.Fatalf("expected (true, 0), got (%v, %d)", handled, code)
	}
	var payload struct {
		OK      bool          `json:"ok"`
		Devices []interface{} `json:"devices"`
	}
	if err := json.NewDecoder(r).Decode(&payload); err != nil {
		t.Fatalf("failed to decode CLI JSON output: %v", err)
	}
	r.Close()
	if !payload.OK || payload.Devices == nil {
		t.Fatalf("unexpected CLI payload: %+v", payload)
	}
}

func TestHandleOneShotCLICommandEjectWindowsUSBRefusesSystemDrive(t *testing.T) {
	oldStdout := os.Stdout
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	os.Stdout = w
	handled, code := handleOneShotCLICommand([]string{"godsend.exe", "--eject-windows-usb", "--root=C:\\"})
	w.Close()
	os.Stdout = oldStdout

	if !handled || code == 0 {
		t.Fatalf("expected (true, non-zero) for C:\\, got (%v, %d)", handled, code)
	}
	var payload struct {
		OK    bool   `json:"ok"`
		Error string `json:"error"`
	}
	if err := json.NewDecoder(r).Decode(&payload); err != nil {
		t.Fatalf("failed to decode CLI eject JSON output: %v", err)
	}
	r.Close()
	if payload.OK || payload.Error == "" {
		t.Fatalf("expected ok=false with error, got %+v", payload)
	}
}
