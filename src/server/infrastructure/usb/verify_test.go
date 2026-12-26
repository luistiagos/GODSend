package usb

import (
	"path/filepath"
	"testing"
)

func TestNormalizeVolumeDeviceLetter(t *testing.T) {
	cases := []struct {
		in   string
		want byte
	}{
		{`\\.\E:`, 'E'},
		{`\\.\d:`, 'D'},
		{`  \\.\Z:  `, 'Z'},
		{`E:\`, 0},
		{`\\.\PhysicalDrive1`, 0},
		{``, 0},
	}
	for _, tc := range cases {
		if got := normalizeVolumeDeviceLetter(tc.in); got != tc.want {
			t.Errorf("normalizeVolumeDeviceLetter(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestResolveVerifyFilePath(t *testing.T) {
	if got := resolveVerifyFilePath(`D:\`, VerifyFileExpectation{FullPath: `D:\launch.ini`, RelativePath: "launch.ini"}); got != `D:\launch.ini` {
		t.Fatalf("got %q, want FullPath", got)
	}
	want := filepath.Join(`D:\`, "Aurora", "default.xex")
	if got := resolveVerifyFilePath(`D:\`, VerifyFileExpectation{RelativePath: "Aurora/default.xex"}); got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
	// Traversal outside RootPath must be rejected.
	if got := resolveVerifyFilePath(`D:\`, VerifyFileExpectation{FullPath: `C:\Windows\win.ini`, RelativePath: "win.ini"}); got != "" {
		t.Fatalf("expected empty path for FullPath outside root, got %q", got)
	}
	if got := resolveVerifyFilePath(`D:\usb`, VerifyFileExpectation{RelativePath: `..\secret.txt`}); got != "" {
		t.Fatalf("expected empty path for RelativePath traversal, got %q", got)
	}
}

func TestIsPathInsideRoot(t *testing.T) {
	root := t.TempDir()
	child := filepath.Join(root, "Content", "profile.bin")
	sibling := root + "-other"
	if !isPathInsideRoot(root, root) {
		t.Fatalf("root should be inside itself")
	}
	if !isPathInsideRoot(root, child) {
		t.Fatalf("child should be inside root")
	}
	if isPathInsideRoot(root, sibling) {
		t.Fatalf("sibling %q must not be inside %q", sibling, root)
	}
	if isPathInsideRoot(root, filepath.Join(root, "..", "escape.txt")) {
		t.Fatalf("parent traversal must not be inside root")
	}
	if isPathInsideRoot("", child) || isPathInsideRoot(root, "") {
		t.Fatalf("empty root or candidate must be rejected")
	}
}

func TestIsDriveRootForLetter(t *testing.T) {
	if !isDriveRootForLetter(`C:\`, 'C') || !isDriveRootForLetter(`c:/`, 'C') {
		t.Fatalf("expected C:\\ and c:/ to match C")
	}
	if isDriveRootForLetter(`C:\Temp\usb`, 'C') {
		t.Fatalf("subdirectory on C: must not be treated as drive root")
	}
	if isDriveRootForLetter(`E:\`, 'C') {
		t.Fatalf("E:\\ must not match C")
	}
}
