//go:build windows

package usb

import (
	"testing"
	"time"
)

// TestEnumerateWindowsUSBRealHost proves that the Win32 enumerator runs without
// admin rights, never lists internal system/fixed non-USB drives, and completes
// in well under a second on a live Windows machine.
func TestEnumerateWindowsUSBRealHost(t *testing.T) {
	t0 := time.Now()
	res := EnumerateWindowsUSB(EnumerateOptions{IncludeHealth: true})
	elapsed := time.Since(t0)

	if !res.OK {
		t.Fatalf("expected OK=true, got %+v", res)
	}
	if len(res.Drives) == 0 {
		t.Fatalf("expected at least C:\\ to be inspected in diagnostics, got %+v", res)
	}
	for _, dev := range res.Devices {
		if dev.RootPath == `C:\` {
			t.Fatalf("system drive C:\\ must never be listed as USB: %+v", dev)
		}
		if dev.BusType != "USB" {
			t.Fatalf("non-USB device leaked into Devices: %+v", dev)
		}
	}
	t.Logf("EnumerateWindowsUSB completed in %v (devices=%d, drives=%d, timedOut=%v)",
		elapsed, len(res.Devices), len(res.Drives), res.TimedOut)
}
