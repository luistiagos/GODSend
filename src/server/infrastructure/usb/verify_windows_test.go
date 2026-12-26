//go:build windows

package usb

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"unsafe"
)

func sha256Hex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

func TestVerifyWindowsUSBFilesNoCacheAndAttributeCleanup(t *testing.T) {
	root := t.TempDir()
	profileDir := filepath.Join(root, "Content", "E0002FF78DFBDE7B", "FFFE07D1", "00010000")
	if err := os.MkdirAll(profileDir, 0755); err != nil {
		t.Fatal(err)
	}
	profileData := make([]byte, 335872)
	for i := 0; i < len(profileData); i += 4096 {
		profileData[i] = byte((i / 4096) ^ 0x5a)
	}
	profilePath := filepath.Join(profileDir, "E0002FF78DFBDE7B")
	if err := os.WriteFile(profilePath, profileData, 0644); err != nil {
		t.Fatal(err)
	}

	// Non-sector-multiple size + 0-byte file
	launchData := []byte("[Paths]\r\nDefault = Usb:\\Aurora\\default.xex\r\n")
	launchPath := filepath.Join(root, "launch.ini")
	if err := os.WriteFile(launchPath, launchData, 0644); err != nil {
		t.Fatal(err)
	}
	emptyPath := filepath.Join(root, "empty.marker")
	if err := os.WriteFile(emptyPath, nil, 0644); err != nil {
		t.Fatal(err)
	}

	// Set +H +S +R on Content dir and profile file
	contentDir := filepath.Join(root, "Content")
	if out, err := exec.Command("attrib.exe", "+H", "+S", "+R", contentDir).CombinedOutput(); err != nil {
		t.Fatalf("attrib Content failed: %v (%s)", err, string(out))
	}
	if out, err := exec.Command("attrib.exe", "+H", "+S", "+R", profilePath).CombinedOutput(); err != nil {
		t.Fatalf("attrib profile failed: %v (%s)", err, string(out))
	}

	req := VerifyRequest{
		RootPath:         root,
		VolumeDevicePath: `\\.\C:`, // must be ignored safely because C: is SystemDrive
		ClearAttrPaths:   []string{contentDir, profilePath},
		FlushDirPaths:    []string{root, contentDir},
		Files: []VerifyFileExpectation{
			{RelativePath: "Content/E0002FF78DFBDE7B/FFFE07D1/00010000/E0002FF78DFBDE7B", FullPath: profilePath, SizeBytes: int64(len(profileData)), SHA256: sha256Hex(profileData)},
			{RelativePath: "launch.ini", FullPath: launchPath, SizeBytes: int64(len(launchData)), SHA256: sha256Hex(launchData)},
			{RelativePath: "empty.marker", FullPath: emptyPath, SizeBytes: 0, SHA256: sha256Hex(nil)},
		},
	}

	res := VerifyWindowsUSBFiles(req)
	if !res.OK || !res.BypassedCache || res.CheckedCount != 3 || !res.VolumeFlushed || res.ClearedAttributeCount < 2 {
		t.Fatalf("unexpected ok result: %+v", res)
	}
	if res.VolumeTotalBytes <= 0 {
		t.Fatalf("expected VolumeTotalBytes > 0, got %+v", res)
	}

	// Confirm DOS attributes are cleared.
	attrOut, _ := exec.Command("attrib.exe", profilePath).CombinedOutput()
	prefix := string(attrOut)
	if len(prefix) > 12 {
		prefix = prefix[:12]
	}
	if strings.ContainsAny(prefix, "HSR") {
		t.Fatalf("expected H/S/R attributes cleared on profile, got %q", prefix)
	}

	// Silent 1-byte corruption must fail with hash-mismatch.
	corrupted := append([]byte(nil), profileData...)
	corrupted[131072] ^= 0xff
	if err := os.WriteFile(profilePath, corrupted, 0644); err != nil {
		t.Fatal(err)
	}
	failRes := VerifyWindowsUSBFiles(req)
	if failRes.OK || !failRes.BypassedCache || len(failRes.Failures) != 1 || failRes.Failures[0].Reason != "hash-mismatch" || failRes.Failures[0].AllZeros {
		t.Fatalf("expected hash-mismatch (allZeros=false), got %+v", failRes)
	}

	// All-zero controller readback must set AllZeros=true.
	zeros := make([]byte, len(profileData))
	if err := os.WriteFile(profilePath, zeros, 0644); err != nil {
		t.Fatal(err)
	}
	zeroRes := VerifyWindowsUSBFiles(req)
	if zeroRes.OK || len(zeroRes.Failures) != 1 || zeroRes.Failures[0].Reason != "hash-mismatch" || !zeroRes.Failures[0].AllZeros {
		t.Fatalf("expected hash-mismatch with AllZeros=true, got %+v", zeroRes)
	}

	// Missing file must fail with missing.
	_ = os.Remove(profilePath)
	missRes := VerifyWindowsUSBFiles(req)
	if missRes.OK || len(missRes.Failures) != 1 || missRes.Failures[0].Reason != "missing" {
		t.Fatalf("expected missing failure, got %+v", missRes)
	}
}

func TestAllocSectorAlignedBufferAlignment(t *testing.T) {
	for i := 0; i < 16; i++ {
		raw, aligned := allocSectorAlignedBuffer(verifyReadBufferBytes)
		if len(aligned) != verifyReadBufferBytes {
			t.Fatalf("len(aligned) = %d, want %d", len(aligned), verifyReadBufferBytes)
		}
		addr := uintptr(unsafe.Pointer(&aligned[0]))
		if addr%verifySectorAlignment != 0 {
			t.Fatalf("buffer address 0x%x is not %d-byte aligned (raw len=%d)", addr, verifySectorAlignment, len(raw))
		}
	}
}

func TestVerifyWindowsUSBFilesSecurityBoundariesAndSkipFlush(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()

	// File larger than 64 KiB with non-sector-aligned tail (65536 + 37 bytes).
	oddData := make([]byte, 65536+37)
	for i := range oddData {
		oddData[i] = byte((i*31 + 7) & 0xff)
	}
	oddPath := filepath.Join(root, "odd_tail.bin")
	if err := os.WriteFile(oddPath, oddData, 0644); err != nil {
		t.Fatal(err)
	}

	// Create a hidden file outside root; ClearAttrPaths & Files referencing it must be blocked.
	outsideFile := filepath.Join(outside, "secret.txt")
	if err := os.WriteFile(outsideFile, []byte("outside"), 0644); err != nil {
		t.Fatal(err)
	}
	if out, err := exec.Command("attrib.exe", "+H", outsideFile).CombinedOutput(); err != nil {
		t.Fatalf("attrib +H failed: %v (%s)", err, string(out))
	}

	// SkipFlush=true must not flush volume, and odd-tail file must still pass no-cache readback.
	res := VerifyWindowsUSBFiles(VerifyRequest{
		RootPath:       root,
		SkipFlush:      true,
		ClearAttrPaths: []string{outsideFile},
		Files: []VerifyFileExpectation{
			{RelativePath: "odd_tail.bin", FullPath: oddPath, SizeBytes: int64(len(oddData)), SHA256: sha256Hex(oddData)},
		},
	})
	if !res.OK || !res.BypassedCache || res.CheckedCount != 1 || res.VolumeFlushed || res.ClearedAttributeCount != 0 {
		t.Fatalf("unexpected SkipFlush/containment result: %+v", res)
	}

	// Verify outsideFile kept its +H attribute (was not touched).
	attrOut, _ := exec.Command("attrib.exe", outsideFile).CombinedOutput()
	if !strings.Contains(string(attrOut[:min(12, len(attrOut))]), "H") {
		t.Fatalf("expected outside file to remain hidden, got %q", string(attrOut))
	}

	// Empty RootPath must also never clear attributes.
	emptyRootRes := VerifyWindowsUSBFiles(VerifyRequest{
		RootPath:       "",
		ClearAttrPaths: []string{outsideFile},
		Files: []VerifyFileExpectation{
			{RelativePath: "odd_tail.bin", FullPath: oddPath, SizeBytes: int64(len(oddData)), SHA256: sha256Hex(oddData)},
		},
	})
	if emptyRootRes.ClearedAttributeCount != 0 {
		t.Fatalf("expected 0 cleared attributes with empty RootPath, got %+v", emptyRootRes)
	}

	// File path escaping RootPath must be rejected as missing.
	escapeRes := VerifyWindowsUSBFiles(VerifyRequest{
		RootPath: root,
		Files: []VerifyFileExpectation{
			{RelativePath: "secret.txt", FullPath: outsideFile, SizeBytes: 7, SHA256: sha256Hex([]byte("outside"))},
		},
	})
	if escapeRes.OK || len(escapeRes.Failures) != 1 || escapeRes.Failures[0].Reason != "missing" {
		t.Fatalf("expected escaped path to fail as missing, got %+v", escapeRes)
	}
}
