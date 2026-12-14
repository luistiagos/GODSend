// install_set_names_test.go — "GTA V MOD DARK V25" ships the four packages of Disc 1 under
// 42-digit hash names beside its GOD. The set used to be looked up by file name, so the job
// failed with "release incompleta ... faltam 545408A700000000" after a 16 GB download.
package pipeline

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf16"
)

// darkHashNames are the file names the DARK V25 zip uses for "gtav - part0".."part3" (T4).
var darkHashNames = []string{
	"2EFC46BF02E0B126A64A81D0C915514661A2D5CD54",
	"03C98730D46C8F9CE6A79F6BA75802AC3C6DA21E54",
	"96CC1A6939BCD6EF4F0522A1E039EEBC294E354454",
	"85C21A6E9328BAB01B957E8FBD1C6A3B64E83FBA54",
}

// namedPackageBytes is installPackageBytes with the magic and the STFS display name set.
func namedPackageBytes(t *testing.T, magic, title string) []byte {
	t.Helper()
	buf := installPackageBytes(t, "545408A7", 0x2000)
	copy(buf, magic)
	for i, u := range utf16.Encode([]rune(title)) {
		binary.BigEndian.PutUint16(buf[0x411+2*i:], u)
	}
	return buf
}

func TestInstallSetUnderHashNamesIsWrittenUnderTheInstallerNames(t *testing.T) {
	s := newInstallContentService(t)
	extDir := t.TempDir()
	title := filepath.Join(extDir, "Content", "0000000000000000", "545408A7")
	// The GOD the HF path hands over as the playable folder (godDir).
	godDir := filepath.Join(extDir, "_god_prepared")
	writeFile(t, filepath.Join(godDir, "545408A7", "00007000", "3A5B47C1"), []byte("god"))
	packages := filepath.Join(title, "00000002")
	for i, name := range darkHashNames {
		writeFile(t, filepath.Join(packages, name), namedPackageBytes(t, "PIRS", "gtav - part"+string(rune('0'+i))))
	}
	const dlc = "0A1B2C3D4E5F60718293A4B5C6D7E8F90A1B2C3D54"
	writeFile(t, filepath.Join(packages, dlc), namedPackageBytes(t, "LIVE", "Heists Pack"))
	root := t.TempDir()

	if err := s.installCompanionDiscContent("GTA V MOD DARK V25", extDir, godDir, "", localDestination(root)); err != nil {
		t.Fatalf("release com o Disco 1 sob nomes de hash recusada: %v", err)
	}
	for _, name := range append(append([]string{}, gtaVPackages...), dlc) {
		if _, err := os.Stat(filepath.Join(installContentDir(root), name)); err != nil {
			t.Errorf("%s não gravado no destino: %v", name, err)
		}
	}
	for _, name := range darkHashNames {
		if _, err := os.Stat(filepath.Join(installContentDir(root), name)); !os.IsNotExist(err) {
			t.Errorf("pacote gravado também com o nome de hash %s (stat: %v)", name, err)
		}
	}
}

// TestTwoCandidatesForOnePartAreNotGuessed: with two files claiming "gtav - part0", neither is
// picked, and the set is reported short as before.
func TestTwoCandidatesForOnePartAreNotGuessed(t *testing.T) {
	s := newInstallContentService(t)
	extDir := t.TempDir()
	playable := writePlayableDisc(t, filepath.Join(extDir, "GTA5"), gtaVTitleID)
	packages := filepath.Join(extDir, "Content", "0000000000000000", "545408A7", "00000002")
	writeGTAVInstallSet(t, packages, gtaVPackages[1:]...)
	writeFile(t, filepath.Join(packages, "A"), namedPackageBytes(t, "PIRS", "gtav - part0"))
	writeFile(t, filepath.Join(packages, "B"), namedPackageBytes(t, "PIRS", "gtav - part0"))

	err := s.installCompanionDiscContent("GTA 5", extDir, playable, "", localDestination(t.TempDir()))

	if err == nil || !strings.Contains(err.Error(), "faltam 545408A700000000") {
		t.Fatalf("parte ambígua escolhida: %v", err)
	}
}
