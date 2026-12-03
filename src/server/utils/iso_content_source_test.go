package utils

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Tests for T3 of [[pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console-reincidencia_2026-10-15T15-40]]:
// ProbeISOContentSource answers "would the content extraction find its tree?" with the
// extraction's own navigation, and names the root of the ISO when the answer is no.

// writeContentSourceTestISO lays out a root table and, for each extra table, its sector.
func writeContentSourceTestISO(t *testing.T, name string, root []testDirEntry, tables map[uint32][]testDirEntry, files map[uint32]string, sectors uint32) string {
	t.Helper()
	const rootSector = 0x21
	image := make([]byte, sectors*xdvdfsSectorSz)
	descriptor := image[0x20*xdvdfsSectorSz:]
	copy(descriptor, xdvdfsMagic)
	binary.LittleEndian.PutUint32(descriptor[20:], rootSector)
	binary.LittleEndian.PutUint32(descriptor[24:], xdvdfsSectorSz)
	writeTestDirTable(image[rootSector*xdvdfsSectorSz:], root)
	for sector, entries := range tables {
		writeTestDirTable(image[sector*xdvdfsSectorSz:], entries)
	}
	for sector, data := range files {
		copy(image[sector*xdvdfsSectorSz:], data)
	}
	path := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(path, image, 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

// The root of a GTA V Disc 1 rip without its content/ tree, in the order the Redump disc
// lists it (T1 of the reincidence doc): a zero-byte file first, then the executable.
func TestProbeISOContentSourceNamesTheRootWhenTheContentTreeIsMissing(t *testing.T) {
	iso := writeContentSourceTestISO(t, "gta5-disc1-sem-content.iso",
		[]testDirEntry{
			{name: "disc1.rsn", sector: 0x23, size: 0},
			{name: "default.xex", sector: 0x23, size: 64},
			{name: "common.rpf", sector: 0x24, size: 5},
			{name: "$SystemUpdate", sector: 0x22, size: xdvdfsSectorSz, dir: true},
		},
		map[uint32][]testDirEntry{0x22: nil},
		map[uint32]string{0x24: "rpf!!"},
		0x25)

	err := ProbeISOContentSource(iso, &TitleExecInfo{TitleID: 0x545408A7, DiscNumber: 1})
	if err == nil {
		t.Fatal("ISO sem content/ aceita como fonte de conteudo")
	}
	msg := err.Error()
	for _, want := range []string{"no content/ dir in ISO", "disc1.rsn (0 B)", "default.xex (64 B)", "common.rpf (5 B)", "$SystemUpdate/"} {
		if !strings.Contains(msg, want) {
			t.Fatalf("erro sem %q: %v", want, err)
		}
	}
}

// A content tree whose type folder is not 00000002/FFFFFFFF: ProbeISOInstallLayout does not
// call it installable, but the extraction falls back to the first folder and installs it.
// The early check must accept exactly what the extraction accepts.
func TestProbeISOContentSourceAcceptsWhatTheExtractionAccepts(t *testing.T) {
	iso := writeContentSourceTestISO(t, "content-tipo-00000001.iso",
		[]testDirEntry{{name: "content", sector: 0x22, size: xdvdfsSectorSz, dir: true}},
		map[uint32][]testDirEntry{
			0x22: {{name: "0000000000000000", sector: 0x23, size: xdvdfsSectorSz, dir: true}},
			0x23: {{name: "545408A7", sector: 0x24, size: xdvdfsSectorSz, dir: true}},
			0x24: {{name: "00000001", sector: 0x25, size: xdvdfsSectorSz, dir: true}},
			0x25: {{name: "pacote", sector: 0x26, size: 4}},
		},
		map[uint32]string{0x26: "PIRS"},
		0x27)
	info := &TitleExecInfo{TitleID: 0x545408A7, DiscNumber: 1}

	layout, err := ProbeISOInstallLayout(iso, info)
	if err != nil {
		t.Fatal(err)
	}
	if layout.HasInstallableContent {
		t.Fatal("premissa do teste: a sonda de layout nao deveria reconhecer a pasta 00000001")
	}
	if err := ProbeISOContentSource(iso, info); err != nil {
		t.Fatalf("checagem cedo recusou uma arvore que a extracao aceita: %v", err)
	}
	dest := t.TempDir()
	if err := ExtractXDVDFSContentToDir(iso, dest, info); err != nil {
		t.Fatalf("extracao: %v", err)
	}
	if data, err := os.ReadFile(filepath.Join(dest, "pacote")); err != nil || string(data) != "PIRS" {
		t.Fatalf("pacote extraido = %q, %v", data, err)
	}
}
