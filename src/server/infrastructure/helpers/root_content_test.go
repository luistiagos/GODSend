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
