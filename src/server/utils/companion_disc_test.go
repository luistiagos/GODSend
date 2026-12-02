package utils

import (
	"archive/zip"
	"encoding/binary"
	"os"
	"path/filepath"
	"sort"
	"testing"
)

// writeDiscXEX writes a default.xex whose execution-info header names titleID and disc.
func writeDiscXEX(t *testing.T, dir string, titleID uint32, disc byte) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	xex := make([]byte, 64)
	copy(xex, "XEX2")
	binary.BigEndian.PutUint32(xex[20:], 1)          // one optional header
	binary.BigEndian.PutUint32(xex[24:], 0x00040006) // execution info
	binary.BigEndian.PutUint32(xex[28:], 32)
	binary.BigEndian.PutUint32(xex[32+12:], titleID)
	xex[32+18] = disc
	xex[32+19] = 2
	if err := os.WriteFile(filepath.Join(dir, "default.xex"), xex, 0o644); err != nil {
		t.Fatal(err)
	}
}

// TestCompanionDiscFoldersFindsTheInstallDiscNestedInTheGame mirrors the ZTM release of GTA V:
// the playable disc (2 of 2) at the top, the install disc (1 of 2) in a folder called "Disc2".
func TestCompanionDiscFoldersFindsTheInstallDiscNestedInTheGame(t *testing.T) {
	game := filepath.Join(t.TempDir(), "Grand.Theft.Auto.5.EUR.X360-ZTM")
	writeDiscXEX(t, game, 0x545408A7, 2)
	installDisc := filepath.Join(game, "Disc2")
	writeDiscXEX(t, installDisc, 0x545408A7, 1)

	got := CompanionDiscFolders(game)
	if len(got) != 1 || got[0] != installDisc {
		t.Fatalf("esperava só %s, veio %v", installDisc, got)
	}
	if !WithinAnyDir(filepath.Join(installDisc, "content", "0000000000000000"), got) {
		t.Error("o conteúdo do disco aninhado deveria estar dentro dele")
	}
	if WithinAnyDir(filepath.Join(game, "sfx"), got) {
		t.Error("uma pasta do próprio jogo não é outro disco")
	}
}

// TestCompanionDiscFoldersIgnoresWhatIsNotAnotherDisc: a nested executable of another title or
// of the same disc stays part of the folder, as it always was.
func TestCompanionDiscFoldersIgnoresWhatIsNotAnotherDisc(t *testing.T) {
	game := filepath.Join(t.TempDir(), "Game")
	writeDiscXEX(t, game, 0x4D5307E6, 1)
	writeDiscXEX(t, filepath.Join(game, "Bonus"), 0x4D530919, 2)  // another title
	writeDiscXEX(t, filepath.Join(game, "Launcher"), 0x4D5307E6, 1) // same disc

	if got := CompanionDiscFolders(game); len(got) != 0 {
		t.Fatalf("nada deveria ser tratado como outro disco: %v", got)
	}
	if got := CompanionDiscFolders(filepath.Join(t.TempDir(), "sem-xex")); len(got) != 0 {
		t.Fatalf("pasta sem default.xex: %v", got)
	}
}

// TestNonGameFoldersAddsTheContentBesideTheRootGame: the install disc of a rip that keeps the
// playable disc at its root is a payload, so no copy of the game may carry it a second time.
func TestNonGameFoldersAddsTheContentBesideTheRootGame(t *testing.T) {
	game := t.TempDir()
	writeDiscXEX(t, game, 0x545408A7, 2)
	content := filepath.Join(game, "Content")
	pkg := filepath.Join(content, ProfileFolderName, "545408A7", "00000002", "545408A700000000")
	if err := os.MkdirAll(filepath.Dir(pkg), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(pkg, []byte("PIRS"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(game, "xbox360a.rpf"), []byte("jogo"), 0o644); err != nil {
		t.Fatal(err)
	}

	if got := NonGameFolders(game); len(got) != 1 || got[0] != content {
		t.Fatalf("esperava só %s fora da cópia do jogo, veio %v", content, got)
	}

	zipPath := filepath.Join(t.TempDir(), "jogo.zip")
	if err := CreateZipFromDir(game, zipPath); err != nil {
		t.Fatal(err)
	}
	r, err := zip.OpenReader(zipPath)
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	var names []string
	for _, f := range r.File {
		names = append(names, f.Name)
	}
	sort.Strings(names)
	if len(names) != 2 || names[0] != "default.xex" || names[1] != "xbox360a.rpf" {
		t.Fatalf("o pacote manual leva só o jogo, sem o Content: %v", names)
	}
}

// TestNonGameFoldersLeavesOrdinaryFoldersAlone: a XEX without Content, and a folder with no
// default.xex (a GOD package, an install disc's own folder) that owns a Content tree, are
// copied whole, exactly as before.
func TestNonGameFoldersLeavesOrdinaryFoldersAlone(t *testing.T) {
	plain := t.TempDir()
	writeDiscXEX(t, plain, 0x545408A7, 2)
	if got := NonGameFolders(plain); len(got) != 0 {
		t.Fatalf("XEX sem Content: nada fica de fora, veio %v", got)
	}

	noXEX := t.TempDir()
	if err := os.MkdirAll(filepath.Join(noXEX, "Content", ProfileFolderName, "545408A7", "00000002"), 0o755); err != nil {
		t.Fatal(err)
	}
	if got := NonGameFolders(noXEX); len(got) != 0 {
		t.Fatalf("pasta sem default.xex nunca perde o Content (é o que ela entrega): %v", got)
	}

	saveOnly := t.TempDir()
	writeDiscXEX(t, saveOnly, 0x545408A7, 2)
	if err := os.MkdirAll(filepath.Join(saveOnly, "Content", "assets"), 0o755); err != nil {
		t.Fatal(err)
	}
	if got := NonGameFolders(saveOnly); len(got) != 0 {
		t.Fatalf("uma pasta chamada Content do próprio jogo, sem a árvore de perfis, é dado do jogo: %v", got)
	}
}
