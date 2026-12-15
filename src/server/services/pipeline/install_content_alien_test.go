// install_content_alien_test.go — Alien: Isolation's playable Disc 2 must not be delivered
// without the four packages its Disc 1 installs. The title was outside mandatoryInstallDiscs,
// so requireInstallContent checked nothing: the Redump "(USA) (Disc 2)", which has no Disc 1 of
// the same region in the catalog, went "Pronto" and the console asked for the disc.
// [[pipeline-alien-isolation-disco-2-sem-conteudo-do-disco-1-pede-disco_2026-12-14T13-00]]
package pipeline

import (
	"encoding/binary"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf16"

	"godsend/app"
	"godsend/infrastructure/helpers"
	"godsend/models"
)

const alienTitleID = 0x5345085E

// alienPackages and alienPackageTitles are the Disc 1 set measured in the PT-BR zip (STFS
// headers) and the ZTM rar (same names and sizes).
var (
	alienPackages      = []string{"5345085E00000101", "5345085E00000102", "5345085E00000103", "5345085E00000104"}
	alienPackageTitles = []string{
		"Alien: Isolation Disk Package 1", "Alien: Isolation Disk Package 2",
		"Alien: Isolation Disk Package 3", "Alien: Isolation Disk Package 4",
	}
)

const (
	alienDisc2USA       = "Alien - Isolation (USA) (En,Fr,De,Es,It,Pt,Pl,Ru) (Disc 2)"
	alienDisc1USAEurope = "Alien - Isolation (USA, Europe) (En,Fr,De,Es,It,Pt,Pl,Ru) (Disc 1) (Installation Disc)"
	alienDisc2USAEurope = "Alien - Isolation (USA, Europe) (En,Fr,De,Es,It,Pt,Pl,Ru) (Disc 2)"
	alienPTBR           = "ALIEN ISOLATION + DUBLAGEM PT BR + DLC ( XBOX 360 RGH )"
)

func alienContentDir(root string) string {
	return filepath.Join(root, "Content", "0000000000000000", "5345085E", "00000002")
}

// alienPackageBytes is a retail-shaped Alien: Isolation package with magic and STFS display name.
func alienPackageBytes(t *testing.T, magic, title string) []byte {
	t.Helper()
	buf := installPackageBytes(t, "5345085E", 0x2000)
	copy(buf, magic)
	for i, u := range utf16.Encode([]rune(title)) {
		binary.BigEndian.PutUint16(buf[0x411+2*i:], u)
	}
	return buf
}

// writeAlienInstallSet writes the four Disc 1 packages into dir under the installer's names.
func writeAlienInstallSet(t *testing.T, dir string) {
	t.Helper()
	for i, name := range alienPackages {
		writeFile(t, filepath.Join(dir, name), alienPackageBytes(t, "PIRS", alienPackageTitles[i]))
	}
}

func requireAlienIncompleteRelease(t *testing.T, err error) {
	t.Helper()
	if err == nil {
		t.Fatal("Disco 2 do Alien entregue sem o conteúdo do Disco 1")
	}
	for _, want := range []string{
		"release incompleta",
		"do Disco 1 em Content/0000000000000000/5345085E/00000002",
		"faltam 5345085E00000101, 5345085E00000102, 5345085E00000103, 5345085E00000104",
	} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("erro sem %q: %v", want, err)
		}
	}
	if msg := app.FormatErrorForUser(err.Error()); !strings.Contains(msg, "Baixe também o Disco 1") {
		t.Errorf("mensagem ao usuário sem o conselho do Disco 1: %q", msg)
	}
}

// TestPlayableAlienDisc2WithoutInstallDiscIsRejected: the XEX path with only the playable disc in
// the archive and nothing on the destination.
func TestPlayableAlienDisc2WithoutInstallDiscIsRejected(t *testing.T) {
	s := newInstallContentService(t)
	extDir := t.TempDir()
	playable := filepath.Join(extDir, "Alien Isolation Disc 2")
	writeXEXDisc(t, playable, alienTitleID, 2)
	root := t.TempDir()

	err := s.installCompanionDiscContent(alienDisc2USA, extDir, playable, "", localDestination(root))

	requireAlienIncompleteRelease(t, err)
}

// alienDisc2ISO is a playable-disc ISO whose default.xex carries Alien: Isolation's Title ID.
func alienDisc2ISO(t *testing.T) string {
	t.Helper()
	iso := buildAc4Disc2XexISO(t)
	image, err := os.ReadFile(iso)
	if err != nil {
		t.Fatal(err)
	}
	// buildAc4Disc2XexISO places default.xex at sector 0x22 with its execution info at +32.
	binary.BigEndian.PutUint32(image[0x22*2048+32+12:], alienTitleID)
	if err := os.WriteFile(iso, image, 0o644); err != nil {
		t.Fatal(err)
	}
	return iso
}

// TestPlayableAlienISORequiresInstallContent: the client's path — the Redump "(USA) (Disc 2)" ISO
// converted to GOD — fails before the GOD loop on an empty destination and goes through once the
// destination holds the Disc 1 set.
func TestPlayableAlienISORequiresInstallContent(t *testing.T) {
	iso := alienDisc2ISO(t)
	s := newInstallContentService(t)
	root := t.TempDir()

	requireAlienIncompleteRelease(t, s.requireInstallContentForISO(alienDisc2USA, iso, localDestination(root)))

	writeAlienInstallSet(t, alienContentDir(root))
	if err := s.requireInstallContentForISO(alienDisc2USA, iso, localDestination(root)); err != nil {
		t.Fatalf("ISO jogável recusada com o Disco 1 no destino: %v", err)
	}
}

// TestAlienIncompleteReleaseFallsThroughToTheNextSource: the refusal of the Redump ISO is a failure
// of that source only. ProcessGameWithFallback must go on to the next provider (the HF release
// carries Disc 1), so the error may not halt the chain; and when every source fails, the queue
// must give the Disc 1 advice, not "no source has the game". The acceptance route (Internet
// Archive first in the source priority) reads exactly this in the lane.
func TestAlienIncompleteReleaseFallsThroughToTheNextSource(t *testing.T) {
	s := newInstallContentService(t)

	err := s.requireInstallContentForISO(alienDisc2USA, alienDisc2ISO(t), localDestination(t.TempDir()))

	requireAlienIncompleteRelease(t, err)
	if isLocalStorageHalt(err) || errors.Is(err, app.ErrJobCancelled) {
		t.Fatalf("a recusa encerraria a cadeia de fontes em vez de tentar a próxima: %v", err)
	}
	if isSourceUnavailableError(err) {
		t.Fatalf("a recusa seria lida como fonte sem o jogo: %v", err)
	}
	catalogMiss := errors.New("jogo nao encontrado no catalogo")
	if msg := fallbackUserMessage([]error{err, catalogMiss, catalogMiss}); !strings.Contains(msg, "Baixe também o Disco 1") {
		t.Errorf("fontes esgotadas sem o conselho do Disco 1: %q", msg)
	}
}

// TestAlienDestinationMustHoldTheWholeSet: three packages, or the DLC alone, are not the install.
func TestAlienDestinationMustHoldTheWholeSet(t *testing.T) {
	s := newInstallContentService(t)
	root := t.TempDir()
	dir := alienContentDir(root)
	for i, name := range alienPackages[:3] {
		writeFile(t, filepath.Join(dir, name), alienPackageBytes(t, "PIRS", alienPackageTitles[i]))
	}
	writeFile(t, filepath.Join(dir, "0A1B2C3D4E5F60718293A4B5C6D7E8F90A1B2C3D54"), alienPackageBytes(t, "LIVE", "Season Pass"))

	err := s.requireInstallContent(alienDisc2USA, alienTitleID, localDestination(root), nil)

	if err == nil || !strings.Contains(err.Error(), "faltam 5345085E00000104") {
		t.Fatalf("conjunto parcial do Alien aceito no destino: %v", err)
	}
}

// TestAlienPTBRReleaseWritesTheInstallDiscInTheSameJob mirrors the HuggingFace PT-BR zip:
// DEFAULT.XEX (disc 2/2) at the root and the whole Disc 1 under Content/ beside it, next to
// eight optional DLC packages with 42-digit hash names. The release is complete and must stay
// "Pronto": the four packages are written and the DLC go along.
func TestAlienPTBRReleaseWritesTheInstallDiscInTheSameJob(t *testing.T) {
	s := newInstallContentService(t)
	extDir := t.TempDir()
	writeXEXDisc(t, extDir, alienTitleID, 2)
	if err := os.Rename(filepath.Join(extDir, "default.xex"), filepath.Join(extDir, "DEFAULT.XEX")); err != nil {
		t.Fatal(err)
	}
	packages := alienContentDir(extDir)
	writeAlienInstallSet(t, packages)
	const dlc = "0A1B2C3D4E5F60718293A4B5C6D7E8F90A1B2C3D54"
	writeFile(t, filepath.Join(packages, dlc), alienPackageBytes(t, "LIVE", "Season Pass"))
	writeFile(t, filepath.Join(extDir, "TUTORIAL.txt"), []byte("tutorial"))
	root := t.TempDir()
	s.App.IncompleteRelease.Store(alienPTBR, "aviso anterior")

	playable := helpers.FindXEXFolder(extDir)
	if playable != extDir {
		t.Fatalf("pasta jogável = %q, esperado a raiz do arquivo %q", playable, extDir)
	}
	if err := s.installCompanionDiscContent(alienPTBR, extDir, playable, "Alien Isolation - 5345085E", localDestination(root)); err != nil {
		t.Fatalf("release PT-BR com o Disco 1 recusada: %v", err)
	}
	for _, name := range append(append([]string{}, alienPackages...), dlc) {
		if _, err := os.Stat(filepath.Join(alienContentDir(root), name)); err != nil {
			t.Errorf("%s não gravado em Content/: %v", name, err)
		}
	}
	if w := warningOf(s, alienPTBR); w != "" {
		t.Errorf("aviso mantido depois de gravar o Disco 1 no mesmo job: %q", w)
	}
}

// TestAlienPackageUnderAHashNameIsRenamedByItsTitle: a release that ships Disk Package 3 under a
// hash name still installs it as 5345085E00000103, picked by its STFS header (NameInstallSet).
func TestAlienPackageUnderAHashNameIsRenamedByItsTitle(t *testing.T) {
	s := newInstallContentService(t)
	extDir := t.TempDir()
	playable := filepath.Join(extDir, "Alien Isolation Disc 2")
	writeXEXDisc(t, playable, alienTitleID, 2)
	packages := alienContentDir(extDir)
	const hashName = "96CC1A6939BCD6EF4F0522A1E039EEBC294E354454"
	for i, name := range alienPackages {
		if i == 2 {
			name = hashName
		}
		writeFile(t, filepath.Join(packages, name), alienPackageBytes(t, "PIRS", alienPackageTitles[i]))
	}
	root := t.TempDir()

	if err := s.installCompanionDiscContent(alienDisc2USA, extDir, playable, "", localDestination(root)); err != nil {
		t.Fatalf("Disk Package 3 sob nome de hash não foi reconhecido: %v", err)
	}
	if _, err := os.Stat(filepath.Join(alienContentDir(root), "5345085E00000103")); err != nil {
		t.Errorf("Disk Package 3 não gravado com o nome do instalador: %v", err)
	}
	if _, err := os.Stat(filepath.Join(alienContentDir(root), hashName)); !os.IsNotExist(err) {
		t.Errorf("Disk Package 3 gravado também com o nome de hash (stat: %v)", err)
	}
}

// TestAlienInstallDiscIsNotHeldToItsOwnContent: the Disc 1 ISO is checked before its role is known
// (no playable folder yet), and the content path passes the install disc's own package folder.
// Demanding the install content in either would make the delivery that provides it impossible.
func TestAlienInstallDiscIsNotHeldToItsOwnContent(t *testing.T) {
	s := newInstallContentService(t)

	isoExtDir := t.TempDir()
	writeFile(t, filepath.Join(isoExtDir, "disc1.iso"), []byte("iso"))
	if err := s.installCompanionDiscContent(alienDisc1USAEurope, isoExtDir, "", "", localDestination(t.TempDir())); err != nil {
		t.Errorf("ISO do Disco 1 bloqueada antes de ser identificada: %v", err)
	}

	contentExt := t.TempDir()
	packages := alienContentDir(contentExt)
	writeAlienInstallSet(t, packages)
	root := t.TempDir()
	if err := s.installCompanionDiscContent(alienDisc1USAEurope, contentExt, packages, "", localDestination(root)); err != nil {
		t.Fatalf("pacotes do Disco 1 bloqueados pelo próprio conteúdo: %v", err)
	}
	for _, name := range alienPackages {
		if _, err := os.Stat(filepath.Join(alienContentDir(root), name)); err != nil {
			t.Errorf("%s não gravado pelo Disco 1: %v", name, err)
		}
	}
}

// TestAlienDisc2DefersToTheQueuedDisc1OfTheSameRelease: the Redump "(USA, Europe)" pair runs as
// two jobs in any order. With "(Disc 1) (Installation Disc)" still queued, the playable Disc 2 is
// delivered with the warning that names it, not failed.
func TestAlienDisc2DefersToTheQueuedDisc1OfTheSameRelease(t *testing.T) {
	s := newInstallContentService(t)
	root := t.TempDir()
	s.App.JobQueue.Store(alienDisc1USAEurope, models.GameStatus{State: "Queued"})

	if err := s.requireInstallContent(alienDisc2USAEurope, alienTitleID, localDestination(root), nil); err != nil {
		t.Fatalf("Disco 2 recusado com o Disco 1 da mesma release na fila: %v", err)
	}
	if w := warningOf(s, alienDisc2USAEurope); !strings.Contains(w, alienDisc1USAEurope) {
		t.Errorf("aviso deve citar a tarefa do Disco 1, obtido %q", w)
	}
}
