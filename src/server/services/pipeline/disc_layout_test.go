package pipeline

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"godsend/app"
)

type testISODirEntry struct {
	name      string
	sector    uint32
	size      uint32
	directory bool
}

// writeTestDirEntries writes the entries of one directory table, 4-byte aligned, then the
// 0xFFFF end marker.
func writeTestDirEntries(image []byte, tableSector uint32, entries ...testISODirEntry) {
	const sectorSz = 2048
	table := image[tableSector*sectorSz:]
	pos := 0
	for _, e := range entries {
		binary.LittleEndian.PutUint16(table[pos:], 0)
		binary.LittleEndian.PutUint16(table[pos+2:], 0)
		binary.LittleEndian.PutUint32(table[pos+4:], e.sector)
		binary.LittleEndian.PutUint32(table[pos+8:], e.size)
		if e.directory {
			table[pos+12] = 0x10 // XDVDFS directory attribute flag
		}
		table[pos+13] = byte(len(e.name))
		copy(table[pos+14:], e.name)
		pos = (pos + 14 + len(e.name) + 3) &^ 3
	}
	binary.LittleEndian.PutUint16(table[pos:], 0xffff)
	binary.LittleEndian.PutUint16(table[pos+2:], 0xffff)
}

func writeTestDirEntry(image []byte, tableSector, targetSector uint32, name string, directory bool, size uint32) {
	writeTestDirEntries(image, tableSector, testISODirEntry{name: name, sector: targetSector, size: size, directory: directory})
}

// writeTestXEX2 writes a minimal XEX2 whose execution-info header carries the TitleID and
// disc N of M.
func writeTestXEX2(image []byte, sector uint32, titleID uint32, disc, discCount byte) {
	const sectorSz = 2048
	xex := image[sector*sectorSz:]
	copy(xex[:4], "XEX2")
	binary.BigEndian.PutUint32(xex[20:], 1)          // fieldCount = 1
	binary.BigEndian.PutUint32(xex[24:], 0x00040006) // key = xex2ExecInfoKey
	binary.BigEndian.PutUint32(xex[28:], 32)         // val = offset 32
	// Execution-info at offset 32:
	// MediaID (0), Version (4), BaseVersion (8), TitleID (12), Platform (16), ExecType (17), DiscNum (18), DiscCount (19)
	binary.BigEndian.PutUint32(xex[32+12:], titleID)
	xex[32+18] = disc
	xex[32+19] = discCount
}

func buildBatmanContentTestISO(t *testing.T) string {
	t.Helper()
	const sectorSz = 2048
	const rootSector = 0x21
	image := make([]byte, 0x42*sectorSz)
	descriptor := image[0x20*sectorSz:]
	copy(descriptor, "MICROSOFT*XBOX*MEDIA")
	binary.LittleEndian.PutUint32(descriptor[20:], rootSector)
	binary.LittleEndian.PutUint32(descriptor[24:], sectorSz)

	// Content tree: content/0000000000000000/57520828/00000002/CONTENT_PACKAGE
	// Root has NO default.xex or default.xbe
	writeTestDirEntry(image, rootSector, 0x22, "content", true, sectorSz)
	writeTestDirEntry(image, 0x22, 0x23, "0000000000000000", true, sectorSz)
	writeTestDirEntry(image, 0x23, 0x24, "57520828", true, sectorSz)
	writeTestDirEntry(image, 0x24, 0x25, "00000002", true, sectorSz)
	writeTestDirEntry(image, 0x25, 0x26, "CONTENT_PACKAGE", false, 0x400)

	packageHeader := image[0x26*sectorSz:]
	copy(packageHeader, "LIVE")
	binary.BigEndian.PutUint32(packageHeader[0x0360:], 0x57520828)

	path := filepath.Join(t.TempDir(), "batman_origins_disc2.iso")
	if err := os.WriteFile(path, image, 0644); err != nil {
		t.Fatal(err)
	}
	return path
}

func buildNoExecutableNoContentISO(t *testing.T) string {
	t.Helper()
	const sectorSz = 2048
	const rootSector = 0x21
	image := make([]byte, 0x30*sectorSz)
	descriptor := image[0x20*sectorSz:]
	copy(descriptor, "MICROSOFT*XBOX*MEDIA")
	binary.LittleEndian.PutUint32(descriptor[20:], rootSector)
	binary.LittleEndian.PutUint32(descriptor[24:], sectorSz)

	// Root has only an unrelated folder: no default.xex and no content/
	writeTestDirEntry(image, rootSector, 0x22, "other", true, sectorSz)

	path := filepath.Join(t.TempDir(), "empty.iso")
	if err := os.WriteFile(path, image, 0644); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestResolveISOInstallTypeContentDiscWithoutDefaultXex(t *testing.T) {
	service := &Service{App: app.NewApp()}
	isoPath := buildBatmanContentTestISO(t)
	gameName := "Batman - Arkham Origins (Brazil) (En,Es,Pt) (Disco 2)"

	resolved, err := service.resolveISOInstallType(gameName, isoPath, "god")
	if err != nil {
		t.Fatalf("expected content disc to resolve without error, got: %v", err)
	}
	if resolved != "content" {
		t.Fatalf("expected resolved type 'content', got %q", resolved)
	}
}

func TestResolveISOInstallTypeRejectsNoExecutableNoContentDisc(t *testing.T) {
	service := &Service{App: app.NewApp()}
	isoPath := buildNoExecutableNoContentISO(t)
	gameName := "Unknown Game (Disc 2)"

	resolved, err := service.resolveISOInstallType(gameName, isoPath, "god")
	if err == nil {
		t.Fatalf("expected error for disc without executable and without content, got resolved=%q", resolved)
	}
	if !strings.Contains(err.Error(), "no game executable") {
		t.Fatalf("expected error message to mention 'no game executable', got: %v", err)
	}
}

func TestResolveISOInstallTypeRejectsCorruptISO(t *testing.T) {
	service := &Service{App: app.NewApp()}
	corruptPath := filepath.Join(t.TempDir(), "corrupt.iso")
	if err := os.WriteFile(corruptPath, []byte("this is not a valid xgd or xdvdfs iso"), 0644); err != nil {
		t.Fatal(err)
	}

	_, err := service.resolveISOInstallType("Batman - Arkham Origins (Brazil) (En,Es,Pt) (Disco 2)", corruptPath, "god")
	if err == nil {
		t.Fatal("expected corrupt ISO to fail validation")
	}
	if !strings.Contains(err.Error(), "validar tipo do disco:") {
		t.Fatalf("expected error to start with 'validar tipo do disco:', got: %v", err)
	}
}

func TestResolveISOInstallTypeRejectsXexWhenNoExecutable(t *testing.T) {
	service := &Service{App: app.NewApp()}
	isoPath := buildBatmanContentTestISO(t)
	gameName := "Batman - Arkham Origins (Brazil) (En,Es,Pt) (Disco 2)"

	_, err := service.resolveISOInstallType(gameName, isoPath, "xex")
	if err == nil {
		t.Fatal("expected requested xex on disc without default.xex to fail")
	}
	if !strings.Contains(err.Error(), "no game executable") {
		t.Fatalf("expected error to mention 'no game executable', got: %v", err)
	}
}

func TestProcessContentInstallFromISOWithoutDefaultXex(t *testing.T) {
	myApp := app.NewApp()
	tempDir := t.TempDir()
	myApp.ToolsDir = tempDir
	myApp.TempDir = filepath.Join(tempDir, "temp")
	myApp.ReadyDir = filepath.Join(tempDir, "ready")
	os.MkdirAll(myApp.TempDir, 0755)
	os.MkdirAll(myApp.ReadyDir, 0755)
	service := &Service{App: myApp}

	isoPath := buildBatmanContentTestISO(t)
	gameName := "Batman - Arkham Origins (Brazil) (En,Es,Pt) (Disco 2)"
	safeName := "Batman_Origins_Disc2"

	err := service.processContentInstallFromISO(gameName, safeName, isoPath, nil)
	if err != nil {
		t.Fatalf("processContentInstallFromISO failed: %v", err)
	}

	gameDir := filepath.Join(myApp.GetReadyDir(), safeName)
	part1 := filepath.Join(gameDir, safeName+"_Part1.7z")
	if _, err := os.Stat(part1); err != nil {
		t.Fatalf("expected packaged 7z at %s: %v", part1, err)
	}
}

func buildAc4Disc2XexISO(t *testing.T) string {
	t.Helper()
	const sectorSz = 2048
	const rootSector = 0x21
	image := make([]byte, 0x30*sectorSz)
	descriptor := image[0x20*sectorSz:]
	copy(descriptor, "MICROSOFT*XBOX*MEDIA")
	binary.LittleEndian.PutUint32(descriptor[20:], rootSector)
	binary.LittleEndian.PutUint32(descriptor[24:], sectorSz)

	// Root directory with default.xex pointing to sector 0x22
	writeTestDirEntry(image, rootSector, 0x22, "default.xex", false, 0x200)

	// Mock XEX2 binary at sector 0x22: TitleID AC IV, disc 2 of 2
	writeTestXEX2(image, 0x22, 0x555308C2, 2, 2)

	path := filepath.Join(t.TempDir(), "ac4_disc2.iso")
	if err := os.WriteFile(path, image, 0644); err != nil {
		t.Fatal(err)
	}
	return path
}

// buildGTA5InstallDiscISO lays out a GTA V Disc 1 (default.xex 545408A7, disc 1 of 2) with
// the root order of the Redump disc. withTree adds content/0000000000000000/545408A7/00000001/,
// a type folder ProbeISOInstallLayout does not call installable but the extraction accepts.
func buildGTA5InstallDiscISO(t *testing.T, withTree bool) string {
	t.Helper()
	const sectorSz = 2048
	const rootSector = 0x21
	image := make([]byte, 0x30*sectorSz)
	descriptor := image[0x20*sectorSz:]
	copy(descriptor, "MICROSOFT*XBOX*MEDIA")
	binary.LittleEndian.PutUint32(descriptor[20:], rootSector)
	binary.LittleEndian.PutUint32(descriptor[24:], sectorSz)

	root := []testISODirEntry{
		{name: "disc1.rsn", sector: 0x22, size: 0},
		{name: "default.xex", sector: 0x22, size: 0x200},
		{name: "common.rpf", sector: 0x23, size: 5},
		{name: "$SystemUpdate", sector: 0x24, size: sectorSz, directory: true},
	}
	writeTestXEX2(image, 0x22, 0x545408A7, 1, 2)
	copy(image[0x23*sectorSz:], "rpf!!")
	writeTestDirEntries(image, 0x24)
	if withTree {
		root = append(root, testISODirEntry{name: "content", sector: 0x25, size: sectorSz, directory: true})
		writeTestDirEntry(image, 0x25, 0x26, "0000000000000000", true, sectorSz)
		writeTestDirEntry(image, 0x26, 0x27, "545408A7", true, sectorSz)
		writeTestDirEntry(image, 0x27, 0x28, "00000001", true, sectorSz)
		writeTestDirEntry(image, 0x28, 0x29, "pacote", false, 4)
		copy(image[0x29*sectorSz:], "PIRS")
	}
	writeTestDirEntries(image, rootSector, root...)

	path := filepath.Join(t.TempDir(), "gta5_disc1.iso")
	if err := os.WriteFile(path, image, 0644); err != nil {
		t.Fatal(err)
	}
	return path
}

// T3 of [[pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console-reincidencia_2026-10-15T15-40]]:
// the table says GTA V Disc 1 is an install disc, the ISO has no content tree. The job must fail
// here, naming what the root does have, instead of failing later as "no content/ dir in ISO".
func TestResolveISOInstallTypeFailsEarlyNamingTheRootWhenTheTableSaysContentAndTheISOHasNoTree(t *testing.T) {
	service := &Service{App: app.NewApp()}
	isoPath := buildGTA5InstallDiscISO(t, false)
	gameName := "Grand Theft Auto V (World) (En,Fr,De,Es,It,Pt,Zh,Ko,Pl,Ru) (Disc 1) (Install)"

	resolved, err := service.resolveISOInstallType(gameName, isoPath, "god")
	if err == nil {
		t.Fatalf("disco de instalacao sem content/ resolvido como %q sem erro", resolved)
	}
	msg := err.Error()
	for _, want := range []string{"545408A7", "no content/ dir in ISO", "disc1.rsn (0 B)", "default.xex (512 B)", "common.rpf (5 B)", "$SystemUpdate/"} {
		if !strings.Contains(msg, want) {
			t.Fatalf("erro sem %q: %v", want, err)
		}
	}
}

func TestResolveISOInstallTypeKeepsTableContentWhenTheExtractionFindsATree(t *testing.T) {
	service := &Service{App: app.NewApp()}
	isoPath := buildGTA5InstallDiscISO(t, true)
	gameName := "Grand Theft Auto V (World) (En,Fr,De,Es,It,Pt,Zh,Ko,Pl,Ru) (Disc 1) (Install)"

	resolved, err := service.resolveISOInstallType(gameName, isoPath, "god")
	if err != nil {
		t.Fatalf("arvore que a extracao aceita foi recusada: %v", err)
	}
	if resolved != "content" {
		t.Fatalf("esperava content, veio %q", resolved)
	}
}

// buildMGSVPlayDiscISO lays out the root measured on the Metal Gear Solid V (Disc 2) ISO
// (telemetria 16400): the playable disc, whose Default.xex declares 4B4E085E disc 1 of 2, and
// no content/ tree.
func buildMGSVPlayDiscISO(t *testing.T) string {
	t.Helper()
	const sectorSz = 2048
	const rootSector = 0x21
	image := make([]byte, 0x30*sectorSz)
	descriptor := image[0x20*sectorSz:]
	copy(descriptor, "MICROSOFT*XBOX*MEDIA")
	binary.LittleEndian.PutUint32(descriptor[20:], rootSector)
	binary.LittleEndian.PutUint32(descriptor[24:], sectorSz)

	writeTestDirEntries(image, rootSector,
		testISODirEntry{name: "master", sector: 0x22, size: sectorSz, directory: true},
		testISODirEntry{name: "AvatarAssetPack", sector: 0x23, size: 4},
		testISODirEntry{name: "$SystemUpdate", sector: 0x24, size: sectorSz, directory: true},
		testISODirEntry{name: "Default.xex", sector: 0x25, size: 0x200},
		testISODirEntry{name: "nxeart", sector: 0x26, size: 4},
		testISODirEntry{name: "mgo_x360.xex", sector: 0x27, size: 0x200},
	)
	writeTestDirEntries(image, 0x22)
	writeTestDirEntries(image, 0x24)
	writeTestXEX2(image, 0x25, 0x4B4E085E, 1, 2)
	writeTestXEX2(image, 0x27, 0x4B4E085E, 1, 2)

	path := filepath.Join(t.TempDir(), "mgsv_disc2.iso")
	if err := os.WriteFile(path, image, 0644); err != nil {
		t.Fatal(err)
	}
	return path
}

// [[pipeline-disc-layout-forca-content-em-disco-jogavel-mgsv-disc-2_2026-11-17T22-26]]: the
// XEX of the playable MGSV disc says disc 1, the table calls disc 1 an install disc, the ISO
// has no content/. The disc in the name (2) decides: GOD.
func TestResolveISOInstallTypeMGSVPlayDiscWhoseXEXSaysDisc1GoesGODByTheNameDisc(t *testing.T) {
	service := &Service{App: app.NewApp()}
	isoPath := buildMGSVPlayDiscISO(t)
	gameName := "Metal Gear Solid V - The Phantom Pain (USA, Europe) (En,Ja,Fr,De,Es,It,Pt,Ru) (Disc 2)"

	resolved, err := service.resolveISOInstallType(gameName, isoPath, "god")
	if err != nil {
		t.Fatalf("disco jogavel do MGSV recusado: %v", err)
	}
	if resolved != "god" {
		t.Fatalf("esperava god, veio %q", resolved)
	}
}

// Without a name that contradicts the XEX (Disc 1, or no disc marker), nothing measured says
// the XEX is wrong: the early failure stays.
func TestResolveISOInstallTypeMGSVWithoutConflictingNameDiscStillFailsEarly(t *testing.T) {
	service := &Service{App: app.NewApp()}
	isoPath := buildMGSVPlayDiscISO(t)
	for _, gameName := range []string{
		"Metal Gear Solid V - The Phantom Pain (USA, Europe) (En,Ja,Fr,De,Es,It,Pt,Ru) (Disc 1)",
		"Metal Gear Solid V The Phantom Pain",
	} {
		resolved, err := service.resolveISOInstallType(gameName, isoPath, "god")
		if err == nil {
			t.Fatalf("%s: esperava falha cedo, veio %q sem erro", gameName, resolved)
		}
		msg := err.Error()
		for _, want := range []string{"disco de instalacao sem o conteudo", "4B4E085E", "no content/ dir in ISO", "Default.xex (512 B)", "master/"} {
			if !strings.Contains(msg, want) {
				t.Fatalf("%s: erro sem %q: %v", gameName, want, err)
			}
		}
	}
}

func TestResolveISOInstallTypePromotesNoGodDiscToXex(t *testing.T) {
	service := &Service{App: app.NewApp()}
	isoPath := buildAc4Disc2XexISO(t)
	gameName := "Assassins Creed IV Black Flag [RF][DVD2]"

	// When user or UI requested "god", it must automatically promote to "xex" without error
	resolved, err := service.resolveISOInstallType(gameName, isoPath, "god")
	if err != nil {
		t.Fatalf("expected No-GOD disc requiring XEX to resolve without error, got: %v", err)
	}
	if resolved != "xex" {
		t.Fatalf("expected resolved type 'xex', got %q", resolved)
	}
}

