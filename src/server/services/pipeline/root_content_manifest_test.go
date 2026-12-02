package pipeline

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"sort"
	"testing"
)

func writeRootXEX(t *testing.T, dir string, titleID uint32, disc byte) {
	t.Helper()
	xex := make([]byte, 64)
	copy(xex, "XEX2")
	binary.BigEndian.PutUint32(xex[20:], 1)
	binary.BigEndian.PutUint32(xex[24:], 0x00040006)
	binary.BigEndian.PutUint32(xex[28:], 32)
	binary.BigEndian.PutUint32(xex[32+12:], titleID)
	xex[32+18] = disc
	xex[32+19] = 2
	if err := os.WriteFile(filepath.Join(dir, "default.xex"), xex, 0o644); err != nil {
		t.Fatal(err)
	}
}

func manifestNames(t *testing.T, src string) ([]string, int64) {
	t.Helper()
	entries, total, err := buildLocalCopyManifest(src)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, e := range entries {
		names = append(names, filepath.ToSlash(e.relativePath))
	}
	sort.Strings(names)
	return names, total
}

// TestLocalCopyManifestLeavesTheRootContentToItsPayload: the Content tree beside the root
// default.xex is written once, as a payload, and never again inside the game folder.
func TestLocalCopyManifestLeavesTheRootContentToItsPayload(t *testing.T) {
	src := t.TempDir()
	writeRootXEX(t, src, 0x545408A7, 2)
	if err := os.WriteFile(filepath.Join(src, "xbox360a.rpf"), []byte("jogo"), 0o644); err != nil {
		t.Fatal(err)
	}
	pkgDir := filepath.Join(src, "Content", "0000000000000000", "545408A7", "00000002")
	if err := os.MkdirAll(pkgDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(pkgDir, "545408A700000000"), make([]byte, 1000), 0o644); err != nil {
		t.Fatal(err)
	}

	names, total := manifestNames(t, src)

	if len(names) != 2 || names[0] != "default.xex" || names[1] != "xbox360a.rpf" {
		t.Fatalf("a cópia do jogo não leva o Content: %v", names)
	}
	if total != 64+4 {
		t.Fatalf("a contagem de bytes não conta o Content: %d", total)
	}
}

// TestLocalCopyManifestOfAPlainXEXIsUnchanged: no Content beside default.xex, no change in
// the list or in the byte count; a disc nested in "Disc2" stays out as before.
func TestLocalCopyManifestOfAPlainXEXIsUnchanged(t *testing.T) {
	src := t.TempDir()
	writeRootXEX(t, src, 0x545408A7, 2)
	if err := os.MkdirAll(filepath.Join(src, "sfx"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(src, "sfx", "a.bin"), []byte("123"), 0o644); err != nil {
		t.Fatal(err)
	}
	disc2 := filepath.Join(src, "Disc2")
	if err := os.MkdirAll(disc2, 0o755); err != nil {
		t.Fatal(err)
	}
	writeRootXEX(t, disc2, 0x545408A7, 1)

	names, total := manifestNames(t, src)

	if len(names) != 2 || names[0] != "default.xex" || names[1] != "sfx/a.bin" || total != 64+3 {
		t.Fatalf("lista ou bytes mudaram: %v total=%d", names, total)
	}
}
