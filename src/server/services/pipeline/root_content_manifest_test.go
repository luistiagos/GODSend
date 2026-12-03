package pipeline

import (
	"errors"
	"os"
	"path/filepath"
	"sort"
	"testing"
)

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
	writeXEXDisc(t, src, 0x545408A7, 2)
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
	writeXEXDisc(t, src, 0x545408A7, 2)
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
	writeXEXDisc(t, disc2, 0x545408A7, 1)

	names, total := manifestNames(t, src)

	if len(names) != 2 || names[0] != "default.xex" || names[1] != "sfx/a.bin" || total != 64+3 {
		t.Fatalf("lista ou bytes mudaram: %v total=%d", names, total)
	}
}

func treeBytes(t *testing.T, dir string) uint64 {
	t.Helper()
	var total uint64
	_ = filepath.Walk(dir, func(_ string, info os.FileInfo, err error) error {
		if err == nil && !info.IsDir() {
			total += uint64(info.Size())
		}
		return nil
	})
	return total
}

// writeRootRipWithInstallDisc mirrors "Grand Theft Auto V + MOD Definitive Edition": the
// playable disc at the root of the archive and the install disc as the Content tree beside it.
func writeRootRipWithInstallDisc(t *testing.T) (extDir string, payloadBytes, gameBytes uint64) {
	t.Helper()
	extDir = t.TempDir()
	writePlayableDisc(t, extDir, gtaVTitleID)
	if err := os.WriteFile(filepath.Join(extDir, "xbox360a.rpf"), make([]byte, 4096), 0o644); err != nil {
		t.Fatal(err)
	}
	gameBytes = treeBytes(t, extDir)
	writeGTAVInstallSet(t, installContentDir(extDir))
	payloadBytes = treeBytes(t, filepath.Join(extDir, "Content"))
	return extDir, payloadBytes, gameBytes
}

// TestRootRipInstallDiscIsRefusedBeforeWritingWhenTheGameDoesNotFitToo: the payload alone fits,
// payload + game does not. Nothing may be written: before, ~8 GB of install disc stayed on the
// device and the game failed afterwards.
func TestRootRipInstallDiscIsRefusedBeforeWritingWhenTheGameDoesNotFitToo(t *testing.T) {
	s := newInstallContentService(t)
	extDir, payloadBytes, gameBytes := writeRootRipWithInstallDisc(t)
	root := t.TempDir()
	fakeDestinationFree(t, payloadBytes+gameBytes-1)

	err := s.installCompanionDiscContent("GTA 5", extDir, extDir, "Grand Theft Auto V - 545408A7", localDestination(root))

	if !errors.Is(err, ErrLocalDelivery) {
		t.Fatalf("payload + jogo não cabem; quer ErrLocalDelivery, veio %v", err)
	}
	if _, statErr := os.Stat(filepath.Join(root, "Content")); !os.IsNotExist(statErr) {
		t.Errorf("o disco de instalação foi gravado sem espaço para o jogo: %v", statErr)
	}
}

// TestRootRipWritesTheInstallDiscOnceAndTheGameWithoutIt: with room for both, the install disc
// goes to Content/ and the game folder carries no Content of its own.
func TestRootRipWritesTheInstallDiscOnceAndTheGameWithoutIt(t *testing.T) {
	s := newInstallContentService(t)
	extDir, payloadBytes, gameBytes := writeRootRipWithInstallDisc(t)
	root := t.TempDir()
	fakeDestinationFree(t, payloadBytes+gameBytes)
	folder := "Grand Theft Auto V - 545408A7"

	if err := s.installCompanionDiscContent("GTA 5", extDir, extDir, folder, localDestination(root)); err != nil {
		t.Fatalf("payload não gravado: %v", err)
	}
	for _, name := range gtaVPackages {
		if _, err := os.Stat(filepath.Join(installContentDir(root), name)); err != nil {
			t.Errorf("%s fora de Content/: %v", name, err)
		}
	}
	if err := s.InstallXEXLocal(extDir, folder, root, "GTA 5"); err != nil {
		t.Fatalf("jogo não gravado: %v", err)
	}
	if _, err := os.Stat(filepath.Join(root, "Games", folder, "default.xex")); err != nil {
		t.Fatalf("default.xex fora do destino: %v", err)
	}
	if _, err := os.Stat(filepath.Join(root, "Games", folder, "Content")); !os.IsNotExist(err) {
		t.Errorf("o Content foi gravado de novo dentro da pasta do jogo: %v", err)
	}
}

// TestRepeatedPayloadCopyIsCountedOnceForSpace: a title outside the mandatory list carries its
// package folder twice (the game's own Content and an "hdd1" copy). Both go to the same place
// on the device, and the second finds the first's files already there, so room for one copy
// and the game is enough. Before, the sum counted both copies and refused the delivery.
func TestRepeatedPayloadCopyIsCountedOnceForSpace(t *testing.T) {
	s := newInstallContentService(t)
	extDir := t.TempDir()
	game := filepath.Join(extDir, "Halo 3")
	writeXEXDisc(t, game, 0x4D5307E6, 1)
	gameBytes := treeBytes(t, game)
	own := filepath.Join(game, "Content", "0000000000000000", "4D5307E6", "00000002")
	copyDir := filepath.Join(extDir, "hdd1", "Content", "0000000000000000", "4D5307E6", "00000002")
	writeInstallPackage(t, own, "4D5307E6PACK", "4D5307E6")
	writeInstallPackage(t, copyDir, "4D5307E6PACK", "4D5307E6")
	payloadBytes := treeBytes(t, own)
	root := t.TempDir()
	fakeDestinationFree(t, payloadBytes+gameBytes)

	if err := s.installCompanionDiscContent("Halo 3", extDir, game, "Halo 3 - 4D5307E6", localDestination(root)); err != nil {
		t.Fatalf("uma cópia + jogo cabem; a cópia repetida foi contada de novo: %v", err)
	}
	pkg := filepath.Join(root, "Content", "0000000000000000", "4D5307E6", "00000002", "4D5307E6PACK")
	if _, err := os.Stat(pkg); err != nil {
		t.Fatalf("pacote fora de Content/: %v", err)
	}
}

// TestDistinctPayloadsForTheSameDestinationStillAddUp: two folders of the same title and type
// with different packages are two writes, and the check counts both.
func TestDistinctPayloadsForTheSameDestinationStillAddUp(t *testing.T) {
	s := newInstallContentService(t)
	extDir := t.TempDir()
	game := filepath.Join(extDir, "Halo 3")
	writeXEXDisc(t, game, 0x4D5307E6, 1)
	gameBytes := treeBytes(t, game)
	own := filepath.Join(game, "Content", "0000000000000000", "4D5307E6", "00000002")
	other := filepath.Join(extDir, "hdd1", "Content", "0000000000000000", "4D5307E6", "00000002")
	writeInstallPackage(t, own, "4D5307E6PACKA", "4D5307E6")
	writeInstallPackage(t, other, "4D5307E6PACKB", "4D5307E6")
	root := t.TempDir()
	fakeDestinationFree(t, treeBytes(t, own)+treeBytes(t, other)+gameBytes-1)

	err := s.installCompanionDiscContent("Halo 3", extDir, game, "Halo 3 - 4D5307E6", localDestination(root))

	if !errors.Is(err, ErrLocalDelivery) {
		t.Fatalf("dois pacotes diferentes + jogo não cabem; quer ErrLocalDelivery, veio %v", err)
	}
}
