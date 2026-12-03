// iso_root_content_test.go — a disc extracted from an ISO for the XEX path lands outside the
// archive's extraction (or, for a local ISO, there is no archive at all). The Content tree beside
// its default.xex is kept out of the game copy (utils.NonGameFolders), so it has to be found and
// written as a payload there too; otherwise it reaches neither the game folder nor Content/.
package pipeline

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"testing"

	"godsend/app"
)

const halo3TitleID = 0x4D5307E6

// buildXEXDiscWithContentISO lays out a disc with default.xex (titleID, disc N of M) at the
// root, beside content/0000000000000000/<pkgTitle>/00000002/<pkgTitle>PACK, an STFS package
// whose header names pkgTitle.
func buildXEXDiscWithContentISO(t *testing.T, titleID uint32, disc, discCount byte, pkgTitle string) string {
	t.Helper()
	const sectorSz = 2048
	const rootSector = 0x21
	pkg := installPackageBytes(t, pkgTitle, 0x2000)
	pkgSectors := uint32((len(pkg) + sectorSz - 1) / sectorSz)
	const pkgSector = 0x28
	dataSector := pkgSector + pkgSectors
	image := make([]byte, int(dataSector+1)*sectorSz)
	descriptor := image[0x20*sectorSz:]
	copy(descriptor, "MICROSOFT*XBOX*MEDIA")
	binary.LittleEndian.PutUint32(descriptor[20:], rootSector)
	binary.LittleEndian.PutUint32(descriptor[24:], sectorSz)

	writeTestDirEntries(image, rootSector,
		testISODirEntry{name: "default.xex", sector: 0x22, size: 0x200},
		testISODirEntry{name: "game.bin", sector: dataSector, size: 4},
		testISODirEntry{name: "content", sector: 0x23, size: sectorSz, directory: true},
	)
	writeTestXEX2(image, 0x22, titleID, disc, discCount)
	copy(image[dataSector*sectorSz:], "jogo")
	writeTestDirEntry(image, 0x23, 0x24, "0000000000000000", true, sectorSz)
	writeTestDirEntry(image, 0x24, 0x25, pkgTitle, true, sectorSz)
	writeTestDirEntry(image, 0x25, 0x26, "00000002", true, sectorSz)
	writeTestDirEntry(image, 0x26, pkgSector, pkgTitle+"PACK", false, uint32(len(pkg)))
	copy(image[pkgSector*sectorSz:], pkg)

	path := filepath.Join(t.TempDir(), "disc.iso")
	if err := os.WriteFile(path, image, 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

// The mitigation the T8 risk 2 relied on does not hold: a disc the compatibility table calls
// "xex" stays "xex" even with an install tree at its root.
func TestResolveISOInstallTypeKeepsATableXEXDiscWithContentAsXEX(t *testing.T) {
	service := &Service{App: app.NewApp()}
	isoPath := buildXEXDiscWithContentISO(t, 0x555308C2, 2, 2, "555308C2")

	resolved, err := service.resolveISOInstallType("Assassins Creed IV Black Flag [RF][DVD2]", isoPath, "god")
	if err != nil {
		t.Fatalf("resolve: %v", err)
	}
	if resolved != "xex" {
		t.Fatalf("esperava xex (a tabela vence a arvore), veio %q", resolved)
	}
}

// TestLocalISOAsXEXWritesTheContentBesideItsDefaultXexAsPayload: a local ISO with no install
// type asked goes the XEX way without resolveISOInstallType. Its content/ tree goes to the
// console's Content/ and not inside the game folder.
func TestLocalISOAsXEXWritesTheContentBesideItsDefaultXexAsPayload(t *testing.T) {
	s := newInstallContentService(t)
	s.App.ReadyDir = t.TempDir()
	game := "Halo 3"
	isoPath := buildXEXDiscWithContentISO(t, halo3TitleID, 1, 1, "4D5307E6")
	root := t.TempDir()
	s.App.XboxConnections.Store(game, *localDestination(root))
	fakeDestinationFree(t, 1<<30)

	s.ProcessLocalISO(game, isoPath)

	pkg := filepath.Join(root, "Content", "0000000000000000", "4D5307E6", "00000002", "4D5307E6PACK")
	if _, err := os.Stat(pkg); err != nil {
		t.Fatalf("o content/ da ISO nao foi gravado em Content/: %v (status %v)", err, jobStatusOf(s, game))
	}
	games, err := os.ReadDir(filepath.Join(root, "Games"))
	if err != nil || len(games) != 1 {
		t.Fatalf("esperava uma pasta em Games/: %v %v", games, err)
	}
	gameDir := filepath.Join(root, "Games", games[0].Name())
	if _, err := os.Stat(filepath.Join(gameDir, "default.xex")); err != nil {
		t.Fatalf("default.xex fora do destino: %v", err)
	}
	if _, err := os.Stat(filepath.Join(gameDir, "game.bin")); err != nil {
		t.Fatalf("dado do jogo fora do destino: %v", err)
	}
	for _, name := range []string{"content", "Content"} {
		if _, err := os.Stat(filepath.Join(gameDir, name)); !os.IsNotExist(err) {
			t.Errorf("o content/ foi gravado dentro da pasta do jogo (%s): %v", name, err)
		}
	}
}

// TestCompanionContentBesideAnISODiscOutsideTheExtraction: the four archive paths extract the
// ISO's XEX layout beside extDir, never inside it.
func TestCompanionContentBesideAnISODiscOutsideTheExtraction(t *testing.T) {
	s := newInstallContentService(t)
	extDir := t.TempDir()
	isoXexDir := t.TempDir()
	writeXEXDisc(t, isoXexDir, halo3TitleID, 1)
	writeInstallPackage(t, filepath.Join(isoXexDir, "content", "0000000000000000", "4D5307E6", "00000002"), "4D5307E6PACK", "4D5307E6")
	root := t.TempDir()
	fakeDestinationFree(t, 1<<30)

	if err := s.installCompanionDiscContent("Halo 3", extDir, isoXexDir, "Halo 3 - 4D5307E6", localDestination(root)); err != nil {
		t.Fatalf("installCompanionDiscContent: %v", err)
	}
	pkg := filepath.Join(root, "Content", "0000000000000000", "4D5307E6", "00000002", "4D5307E6PACK")
	if _, err := os.Stat(pkg); err != nil {
		t.Fatalf("o content/ ao lado do default.xex da ISO nao foi gravado: %v", err)
	}
}

// TestNoPayloadFromAFolderWithoutDefaultXexOutsideTheExtraction: a GOD package or an install
// disc's package folder outside extDir is not a game folder, and nothing inside it is searched.
func TestNoPayloadFromAFolderWithoutDefaultXexOutsideTheExtraction(t *testing.T) {
	s := newInstallContentService(t)
	extDir := t.TempDir()
	godDir := t.TempDir()
	writeInstallPackage(t, filepath.Join(godDir, "Content", "0000000000000000", "4D5307E6", "00000002"), "4D5307E6PACK", "4D5307E6")
	root := t.TempDir()

	if err := s.installCompanionDiscContent("Halo 3", extDir, godDir, "", localDestination(root)); err != nil {
		t.Fatalf("installCompanionDiscContent: %v", err)
	}
	if _, err := os.Stat(filepath.Join(root, "Content")); !os.IsNotExist(err) {
		t.Fatalf("pasta sem default.xex virou payload: %v", err)
	}
}

func jobStatusOf(s *Service, game string) any {
	gs, _ := s.App.JobQueue.Load(game)
	return gs
}
