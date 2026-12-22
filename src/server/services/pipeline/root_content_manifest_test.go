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

// writeTypedInstallPackage creates a synthetic STFS package with the requested contentType.
func writeTypedInstallPackage(t *testing.T, dir, name, titleID string, contentType uint32) {
	t.Helper()
	buf := installPackageBytes(t, titleID, 0x2000)
	buf[0x344] = byte(contentType >> 24)
	buf[0x345] = byte(contentType >> 16)
	buf[0x346] = byte(contentType >> 8)
	buf[0x347] = byte(contentType)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, name), buf, 0o644); err != nil {
		t.Fatal(err)
	}
}

// TestRootRipDefinitiveLayoutSkipsForeignSaveAndKeepsInstallAndTU exercises the exact layout
// of "Grand Theft Auto V + MOD Definitive Edition 1.5.1 ( COPIA E COLA ).zip": root default.xex,
// game subdirectories (sfx/), Disc 1 (00000002), avatar items (00009000), TU 9 (000B0000) and
// the third-party save (00000001/SGTA50001). The save must not land in Content/ or Games/.
func TestRootRipDefinitiveLayoutSkipsForeignSaveAndKeepsInstallAndTU(t *testing.T) {
	s := newInstallContentService(t)
	extDir := t.TempDir()
	writeXEXDisc(t, extDir, gtaVTitleID, 2)
	if err := os.MkdirAll(filepath.Join(extDir, "sfx"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(extDir, "sfx", "resident.rpf"), []byte("audio"), 0o644); err != nil {
		t.Fatal(err)
	}
	writeGTAVInstallSet(t, installContentDir(extDir))
	writeTypedInstallPackage(t,
		filepath.Join(extDir, "Content", "0000000000000000", "545408A7", "00000001"),
		"SGTA50001", "545408A7", 0x00000001)
	writeTypedInstallPackage(t,
		filepath.Join(extDir, "Content", "0000000000000000", "545408A7", "00009000"),
		"AVATAR01", "545408A7", 0x00009000)
	writeTypedInstallPackage(t,
		filepath.Join(extDir, "Content", "0000000000000000", "545408A7", "000B0000"),
		"tu00000009_00000000", "545408A7", 0x000B0000)

	root := t.TempDir()
	fakeDestinationFree(t, 1<<30)
	folder := "Grand Theft Auto V - 545408A7"

	if err := s.installCompanionDiscContent("GTA 5 Definitive", extDir, extDir, folder, localDestination(root)); err != nil {
		t.Fatalf("installCompanionDiscContent: %v", err)
	}
	if err := s.InstallXEXLocal(extDir, folder, root, "GTA 5 Definitive"); err != nil {
		t.Fatalf("InstallXEXLocal: %v", err)
	}

	for _, name := range gtaVPackages {
		if _, err := os.Stat(filepath.Join(installContentDir(root), name)); err != nil {
			t.Errorf("Disco 1 %s ausente: %v", name, err)
		}
	}
	if _, err := os.Stat(filepath.Join(root, "Content", "0000000000000000", "545408A7", "00009000", "AVATAR01")); err != nil {
		t.Errorf("item de avatar (00009000) ausente: %v", err)
	}
	if _, err := os.Stat(filepath.Join(root, "Content", "0000000000000000", "545408A7", "000B0000", "tu00000009_00000000")); err != nil {
		t.Errorf("TU 9 (000B0000) ausente: %v", err)
	}
	if _, err := os.Stat(filepath.Join(root, "Content", "0000000000000000", "545408A7", "00000001")); !os.IsNotExist(err) {
		t.Errorf("save de terceiro (00000001) foi gravado no perfil zero: %v", err)
	}
	if _, err := os.Stat(filepath.Join(root, "Games", folder, "sfx", "resident.rpf")); err != nil {
		t.Errorf("subpasta do jogo (sfx/resident.rpf) ausente: %v", err)
	}
	if _, err := os.Stat(filepath.Join(root, "Games", folder, "Content")); !os.IsNotExist(err) {
		t.Errorf("Content/ foi duplicado dentro da pasta do jogo: %v", err)
	}
}

// TestGODWithCompanionInstallDiscChecksCombinedSpaceBeforeWriting verifies that a GOD package
// delivered alongside a companion install disc counts both trees up front, refusing before
// writing the install disc when the destination cannot hold the whole release.
func TestGODWithCompanionInstallDiscChecksCombinedSpaceBeforeWriting(t *testing.T) {
	s := newInstallContentService(t)
	extDir := t.TempDir()
	godDir := filepath.Join(extDir, "GOD")
	godContentDir := filepath.Join(godDir, "545408A7")
	godDataDir := filepath.Join(godContentDir, "00007000", "MEDIA001.data")
	if err := os.MkdirAll(godDataDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(godDataDir, "Data0000"), make([]byte, 16384), 0o644); err != nil {
		t.Fatal(err)
	}
	writeGTAVInstallSet(t, filepath.Join(extDir, "Disc1", "Content", "0000000000000000", "545408A7", "00000002"))

	godBytes := treeBytes(t, godContentDir)
	payloadBytes := treeBytes(t, filepath.Join(extDir, "Disc1", "Content"))

	rootTooSmall := t.TempDir()
	fakeDestinationFree(t, payloadBytes+godBytes-1)
	godTrees := map[string]string{
		godContentDir: s.localGODDir(rootTooSmall, "545408A7", "Grand Theft Auto V"),
	}
	err := s.installCompanionDiscContentWithExtraLocalTrees("GTA 5 GOD", extDir, godDir, "", godTrees, localDestination(rootTooSmall))
	if !errors.Is(err, ErrLocalDelivery) {
		t.Fatalf("payload + GOD não cabem; quer ErrLocalDelivery, veio %v", err)
	}
	if _, statErr := os.Stat(filepath.Join(rootTooSmall, "Content")); !os.IsNotExist(statErr) {
		t.Errorf("disco de instalação gravado sem espaço para o GOD: %v", statErr)
	}

	rootFits := t.TempDir()
	fakeDestinationFree(t, payloadBytes+godBytes)
	godTreesFits := map[string]string{
		godContentDir: s.localGODDir(rootFits, "545408A7", "Grand Theft Auto V"),
	}
	if err := s.installCompanionDiscContentWithExtraLocalTrees("GTA 5 GOD", extDir, godDir, "", godTreesFits, localDestination(rootFits)); err != nil {
		t.Fatalf("payload + GOD cabem, mas falhou: %v", err)
	}
	for _, name := range gtaVPackages {
		if _, statErr := os.Stat(filepath.Join(installContentDir(rootFits), name)); statErr != nil {
			t.Errorf("pacote %s ausente após gravação: %v", name, statErr)
		}
	}
}
