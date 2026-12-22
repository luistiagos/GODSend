// root_content_test.go — a rip that keeps the playable disc at its root and the install disc as
// the Content tree beside it ("Grand Theft Auto V + MOD Definitive Edition": default.xex disc 2/2
// plus Content/0000000000000000/545408A7/00000002/545408A70000000[0-3]). The walk used to skip
// the whole root, so the install disc was never found: chamado #473.
package helpers

import (
	"os"
	"path/filepath"
	"testing"
)

func writeRootGameWithInstallDisc(t *testing.T, root string) {
	t.Helper()
	writeDiscXEX(t, root, 0x545408A7, 2)
	for _, name := range []string{"545408A700000000", "545408A700000001", "545408A700000002", "545408A700000003"} {
		writeStfsContentPackage(t,
			filepath.Join(root, "Content", "0000000000000000", "545408A7", "00000002", name),
			"545408A7", 0x00000002)
	}
}

func TestFindCompanionContentPayloadsFindsTheContentBesideTheRootGame(t *testing.T) {
	root := t.TempDir()
	writeRootGameWithInstallDisc(t, root)

	payloads := FindCompanionContentPayloads(root, root)

	if len(payloads) != 1 {
		t.Fatalf("esperava 1 payload (o Disco 1 ao lado do default.xex), veio %+v", payloads)
	}
	want := filepath.Join(root, "Content", "0000000000000000", "545408A7", "00000002")
	if payloads[0].Dir != want || payloads[0].TitleID != "545408A7" || payloads[0].TypeDir != "00000002" {
		t.Fatalf("payload errado: %+v", payloads[0])
	}
}

func TestFindCompanionContentPayloadsRootGameStillIgnoresOtherFolders(t *testing.T) {
	// Só o Content da raiz do jogo é payload: um "Content/0000000000000000" enterrado em outra
	// pasta do jogo continua sendo dado do jogo, e um XEX raiz sem Content não acha nada.
	root := t.TempDir()
	writeDiscXEX(t, root, 0x545408A7, 2)
	writeStfsContentPackage(t,
		filepath.Join(root, "sfx", "Content", "0000000000000000", "545408A7", "00000002", "PKG"),
		"545408A7", 0x00000002)
	if payloads := FindCompanionContentPayloads(root, root); len(payloads) != 0 {
		t.Fatalf("Content fora da raiz do jogo não é payload: %+v", payloads)
	}
	if err := os.RemoveAll(filepath.Join(root, "sfx")); err != nil {
		t.Fatal(err)
	}
	if payloads := FindCompanionContentPayloads(root, root); len(payloads) != 0 {
		t.Fatalf("XEX raiz sem Content não tem payload: %+v", payloads)
	}
}

// TestFindCompanionContentPayloadsFindsTheContentBesideAGameInASubfolder: the rule is "the
// Content tree beside default.xex", not "the root of the archive". A game in its own folder with
// the install disc beside its default.xex gets the same treatment.
func TestFindCompanionContentPayloadsFindsTheContentBesideAGameInASubfolder(t *testing.T) {
	extDir := t.TempDir()
	game := filepath.Join(extDir, "Grand Theft Auto V")
	writeRootGameWithInstallDisc(t, game)

	payloads := FindCompanionContentPayloads(extDir, game)

	want := filepath.Join(game, "Content", "0000000000000000", "545408A7", "00000002")
	if len(payloads) != 1 || payloads[0].Dir != want {
		t.Fatalf("esperava 1 payload em %s, veio %+v", want, payloads)
	}
}

// TestFindCompanionContentPayloadsSkipsSavedGamesInProfileZero mirrors GTA V Definitive 1.5.1:
// alongside the real shared payloads (00000002 Disc 1 + DLC, 00009000 avatar items, 000B0000 TU),
// the zip includes a third-party save in 00000001/SGTA50001. SavedGame (0x00000001) is profile-bound
// and must never be copied into the console's shared 0000000000000000 profile folder.
func TestFindCompanionContentPayloadsSkipsSavedGamesInProfileZero(t *testing.T) {
	root := t.TempDir()
	writeRootGameWithInstallDisc(t, root)
	writeStfsContentPackage(t,
		filepath.Join(root, "Content", "0000000000000000", "545408A7", "00000001", "SGTA50001"),
		"545408A7", 0x00000001)
	writeStfsContentPackage(t,
		filepath.Join(root, "Content", "0000000000000000", "545408A7", "00009000", "AVATAR01"),
		"545408A7", 0x00009000)
	writeStfsContentPackage(t,
		filepath.Join(root, "Content", "0000000000000000", "545408A7", "000B0000", "tu00000009_00000000"),
		"545408A7", 0x000B0000)
	// Also cover a SavedGame dropped directly under <TitleID>/ without a type subfolder.
	writeStfsContentPackage(t,
		filepath.Join(root, "Content", "0000000000000000", "4D5307E6", "HALO3SAVE"),
		"4D5307E6", 0x00000001)

	payloads := FindCompanionContentPayloads(root, root)

	gotTypes := make(map[string]bool, len(payloads))
	for _, p := range payloads {
		if p.TypeDir == "00000001" {
			t.Fatalf("save de terceiro (00000001) não pode virar payload compartilhado: %+v", p)
		}
		gotTypes[p.TitleID+"/"+p.TypeDir] = true
	}
	for _, want := range []string{"545408A7/00000002", "545408A7/00009000", "545408A7/000B0000"} {
		if !gotTypes[want] {
			t.Errorf("payload compartilhado esperado %s ausente; veio %+v", want, payloads)
		}
	}
	if len(payloads) != 3 {
		t.Fatalf("esperava exatamente 3 payloads compartilhados, veio %+v", payloads)
	}
}
