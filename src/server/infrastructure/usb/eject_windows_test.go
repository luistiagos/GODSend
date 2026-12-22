//go:build windows

package usb

import (
	"strings"
	"testing"
	"unsafe"
)

func TestSetupApiStructABISizes(t *testing.T) {
	ptrSize := unsafe.Sizeof(uintptr(0))
	wantStruct := uintptr(28)
	wantDetail := uint32(6)
	if ptrSize == 8 {
		wantStruct = 32
		wantDetail = 8
	}
	if got := unsafe.Sizeof(spDeviceInterfaceData{}); got != wantStruct {
		t.Fatalf("sizeof(spDeviceInterfaceData) = %d, want %d (ptrSize=%d)", got, wantStruct, ptrSize)
	}
	if got := unsafe.Sizeof(spDevInfoData{}); got != wantStruct {
		t.Fatalf("sizeof(spDevInfoData) = %d, want %d (ptrSize=%d)", got, wantStruct, ptrSize)
	}
	if got := detailDataCbSize(); got != wantDetail {
		t.Fatalf("detailDataCbSize() = %d, want %d (ptrSize=%d)", got, wantDetail, ptrSize)
	}
}

func TestEjectAndFlushRefuseSystemAndInvalidDrives(t *testing.T) {
	sys := string(detectSystemDriveLetter()) + `:\`

	if res := EjectWindowsUSB(sys); res.OK {
		t.Fatalf("expected system drive eject refusal, got %+v", res)
	}
	if res := FlushWindowsUSBVolume(sys); res.OK {
		t.Fatalf("expected system drive flush refusal, got %+v", res)
	}
	if _, err := ResolveWindowsUSBEjectTarget(sys); err == nil {
		t.Fatalf("expected ResolveWindowsUSBEjectTarget(%q) to refuse system drive", sys)
	}
	if res := EjectWindowsUSB("invalid"); res.OK {
		t.Fatalf("expected invalid root eject failure, got %+v", res)
	}
	// An unmounted drive letter must never falsely report OK ("already-ejected").
	for letter := byte('Z'); letter >= 'D'; letter-- {
		if !isDriveLetterPresent(letter) {
			unmounted := string(letter) + `:\`
			if res := EjectWindowsUSB(unmounted); res.OK {
				t.Fatalf("expected unmounted drive %s to return ok=false, got %+v", unmounted, res)
			}
			break
		}
	}
}

func TestResolveWindowsUSBEjectTargetForConnectedUSBDrives(t *testing.T) {
	// Non-destructive read-only test: verifies PnP resolution on every currently
	// connected USB drive (both USBSTOR pendrives and UASP external USB HDDs)
	// without ejecting or altering any device.
	enumRes := EnumerateWindowsUSB(EnumerateOptions{})
	for _, dev := range enumRes.Devices {
		info, err := ResolveWindowsUSBEjectTarget(dev.RootPath)
		if err != nil {
			t.Fatalf("ResolveWindowsUSBEjectTarget(%s) failed: %v", dev.RootPath, err)
		}
		if info.DiskNumber != dev.DiskNumber && dev.DiskNumber >= 0 {
			t.Fatalf("disk number mismatch for %s: got %d, want %d", dev.RootPath, info.DiskNumber, dev.DiskNumber)
		}
		if info.EjectInstanceID == "" {
			t.Fatalf("expected non-empty EjectInstanceID for %s, got %+v", dev.RootPath, info)
		}
		if !info.RemovableParent {
			t.Fatalf("expected RemovableParent=true for USB drive %s (%+v)", dev.RootPath, info)
		}
		if !strings.HasPrefix(strings.ToUpper(info.EjectInstanceID), "USB\\") &&
			!strings.HasPrefix(strings.ToUpper(info.EjectInstanceID), "USBSTOR\\") {
			t.Logf("note: non-standard removable parent for %s: %s", dev.RootPath, info.EjectInstanceID)
		}
		t.Logf("resolved %s (disk %d, %s) -> disk=%s -> eject=%s (removable=%v)",
			info.RootPath, info.DiskNumber, info.DriveType, info.DiskInstanceID, info.EjectInstanceID, info.RemovableParent)
	}
}
