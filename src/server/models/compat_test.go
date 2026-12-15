package models

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func loadEmbeddedTitleNames(t *testing.T) map[uint32]string {
	t.Helper()
	path := filepath.Join("..", "data", "iso2god_titles.jsonl")
	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	names := make(map[uint32]string)
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		var row struct {
			TitleID string `json:"TitleID"`
			Name    string `json:"Name"`
		}
		if json.Unmarshal(scanner.Bytes(), &row) != nil {
			continue
		}
		var id uint32
		if _, err := fmtSscanfHex(row.TitleID, &id); err == nil {
			names[id] = row.Name
		}
	}
	if err := scanner.Err(); err != nil {
		t.Fatal(err)
	}
	return names
}

func fmtSscanfHex(value string, target *uint32) (int, error) {
	return fmt.Sscanf(value, "%08X", target)
}

func TestDiscCompatTableUsesRealCatalogTitleIDs(t *testing.T) {
	names := loadEmbeddedTitleNames(t)
	expectedTitleToken := map[uint32]string{
		0x5345085E: "alien", 0x555308C2: "assassin", 0x57520802: "arkham city", 0x57520828: "arkham origins",
		0x454109BA: "battlefield 4", 0x545407D8: "bioshock", 0x54540861: "bioshock 2", 0x5454085D: "bioshock infinite",
		0x41560914: "advanced warfare", 0x415608FC: "ghosts", 0x465307E4: "dark souls ii", 0x425307E3: "dishonored",
		0x43430814: "dark arisen", 0x425307D1: "oblivion", 0x425307E6: "skyrim", 0x425307D5: "fallout 3",
		0x425307E0: "new vegas", 0x4D5307EA: "forza motorsport 2", 0x4D53084D: "forza motorsport 3",
		0x4D530910: "forza motorsport 4", 0x545408A7: "gta v", 0x545407E6: "mafia ii", 0x4D5307E8: "mass effect",
		0x4B4E085E: "phantom pain", 0x5451086D: "saints row: the third", 0x4B4D07F6: "saints row iv", 0x555308B6: "splinter cell blacklist",
	}
	if len(DiscCompatTable) < 25 {
		t.Fatalf("compatibility table unexpectedly small: %d", len(DiscCompatTable))
	}
	for key, rec := range DiscCompatTable {
		name := names[key.TitleID]
		if name == "" {
			t.Errorf("TitleID %08X disc %d is absent from embedded title catalog", key.TitleID, key.DiscNumber)
		} else if token := expectedTitleToken[key.TitleID]; token == "" || !strings.Contains(strings.ToLower(name), token) {
			t.Errorf("TitleID %08X resolves to unrelated title %q; expected token %q", key.TitleID, name, token)
		}
		if key.DiscNumber == 0 || (rec.InstallType != "god" && rec.InstallType != "content" && rec.InstallType != "xex") {
			t.Errorf("invalid compatibility row %08X disc %d: %+v", key.TitleID, key.DiscNumber, rec)
		}
	}
	for _, hint := range titleNameHints {
		if names[hint.titleID] == "" {
			t.Errorf("name hint uses unknown TitleID %08X", hint.titleID)
		}
	}
}

func TestKnownInstallDiscs(t *testing.T) {
	tests := []struct {
		id   uint32
		disc byte
		want string
	}{
		{0x5345085E, 1, "content"}, // Alien: Isolation install disc comes first.
		{0x454109BA, 1, "content"}, // Battlefield 4 install disc comes first.
		{0x545408A7, 1, "content"}, // GTA V install disc comes first.
		{0x4B4E085E, 1, "content"}, // MGSV install disc comes first.
		{0x4D5307EA, 2, "content"},
		{0x4D53084D, 2, "content"},
		{0x4D530910, 2, "content"},
		{0x555308C2, 2, "xex"}, // AC IV multiplayer disc is explicitly No GOD.
		{0x555308B6, 2, "god"}, // Mixed disc remains playable as GOD.
	}
	for _, test := range tests {
		if got := DiscCompat(test.id, test.disc).InstallType; got != test.want {
			t.Errorf("%08X disc %d: got %q, want %q", test.id, test.disc, got, test.want)
		}
	}
}

func TestUnknownContinuationDiscDefaultsToGOD(t *testing.T) {
	if got := DiscCompat(0, 2).InstallType; got != "god" {
		t.Fatalf("unknown Disc 2 defaulted to %q; want safe GOD continuation", got)
	}
}

func TestCatalogMultiDiscNamesAlwaysProduceSafeRecommendation(t *testing.T) {
	repoRoot := filepath.Join("..", "..", "..")
	total := 0
	for _, fileName := range []string{"xbox360.json", "hf_xbox360.json", "minerva_xbox360.json"} {
		data, err := os.ReadFile(filepath.Join(repoRoot, "cache", fileName))
		if err != nil {
			t.Fatal(err)
		}
		var catalog struct {
			Games []string `json:"games"`
		}
		if err := json.Unmarshal(data, &catalog); err != nil {
			t.Fatal(err)
		}
		for _, game := range catalog.Games {
			disc := DiscNumberFromName(game)
			if disc < 2 {
				continue
			}
			total++
			rec := DiscCompat(GuessTitleIDFromMultiDiscName(game), disc)
			if rec.InstallType != "god" && rec.InstallType != "content" && rec.InstallType != "xex" {
				t.Errorf("%s: invalid recommendation %q", game, rec.InstallType)
			}
		}
	}
	if total < 250 {
		t.Fatalf("audited only %d multi-disc catalog rows; expected at least 250", total)
	}
	t.Logf("audited %d Disc 2+ rows across the packaged Xbox 360 catalogs", total)
}

func TestUnsupportedCustomLayoutsAreBlocked(t *testing.T) {
	if reason := UnsupportedMultiDiscReason("Watch_Dogs (USA, Europe) (Disc 2)"); reason == "" {
		t.Fatal("Watch Dogs custom two-disc layout was not blocked")
	}
	if reason := UnsupportedMultiDiscReason("Watch Dogs (Disc 1)"); reason != "" {
		t.Fatalf("Disc 1 catalog name should not be treated as a Disc 2+ selection: %s", reason)
	}
}

func TestGuessTitleIDFromCatalogNames(t *testing.T) {
	tests := map[string]uint32{
		"Forza Motorsport 3 (USA) (Disc 2) (Content Install Disc)":    0x4D53084D,
		"Forza Motorsport 4 (Europe) (Disc 2) (Content Install Disc)": 0x4D530910,
		"Batman - Arkham City - Game of the Year Edition (Disc 2)":    0x57520802,
		"Fallout - New Vegas - Ultimate Edition (Disc 2)":             0x425307E0,
		"Borderlands - The Pre-Sequel (Disc 2)":                       0,
	}
	for name, want := range tests {
		if got := GuessTitleIDFromMultiDiscName(name); got != want {
			t.Errorf("%q: got %08X, want %08X", name, got, want)
		}
	}
}

func TestDiscNumberFromName(t *testing.T) {
	for name, want := range map[string]byte{
		"Game (Disc 2)":    2,
		"Game [DVD3]":      3,
		"Game CD 4":        4,
		"Game Disc 1":      1,
		"Game (Disc 1)":    1,
		"Game Disque 3":    3,
		"Single Disc Game": 0,
	} {
		if got := DiscNumberFromName(name); got != want {
			t.Errorf("%q: got %d, want %d", name, got, want)
		}
	}
}

func TestExtractDiscInfoAndReleaseTitle(t *testing.T) {
	tests := []struct {
		name      string
		wantRel   string
		wantDisc  byte
		wantCount byte
		wantSub   string
		wantMulti bool
	}{
		{
			name:      "Alien - Isolation (USA, Europe) (En,Fr,De,Es,It,Pt,Pl,Ru) (Disc 1) (Installation Disc)",
			wantRel:   "Alien - Isolation (USA, Europe) (En,Fr,De,Es,It,Pt,Pl,Ru)",
			wantDisc:  1,
			wantSub:   "Installation Disc",
			wantMulti: true,
		},
		{
			name:      "Alien - Isolation (USA, Europe) (En,Fr,De,Es,It,Pt,Pl,Ru) (Disc 2) (Game Disc)",
			wantRel:   "Alien - Isolation (USA, Europe) (En,Fr,De,Es,It,Pt,Pl,Ru)",
			wantDisc:  2,
			wantSub:   "Game Disc",
			wantMulti: true,
		},
		{
			name:      "Dead Space 2 (USA, Europe) (En,Fr,Es) (Disc 1)",
			wantRel:   "Dead Space 2 (USA, Europe) (En,Fr,Es)",
			wantDisc:  1,
			wantMulti: true,
		},
		{
			name:      "Dead Space 2 (USA, Europe) (En,Fr,Es) (Disc 2)",
			wantRel:   "Dead Space 2 (USA, Europe) (En,Fr,Es)",
			wantDisc:  2,
			wantMulti: true,
		},
		{
			name:      "Lost Odyssey (USA) (Disc 4 of 4)",
			wantRel:   "Lost Odyssey (USA)",
			wantDisc:  4,
			wantCount: 4,
			wantMulti: true,
		},
		{
			name:      "Batman - Arkham Origins (Brazil) (En,Es,Pt) (Disco 2)",
			wantRel:   "Batman - Arkham Origins (Brazil) (En,Es,Pt)",
			wantDisc:  2,
			wantMulti: true,
		},
		{
			name:      "Batman - Arkham Origins (Brazil) (En,Es,Pt) (Disco 1 de 2)",
			wantRel:   "Batman - Arkham Origins (Brazil) (En,Es,Pt)",
			wantDisc:  1,
			wantCount: 2,
			wantMulti: true,
		},
		// French "(Disque N)" marks the disc number like "(Disc N)" and "(Disco N)" do
		// [[multidisco-release-com-disque-n-frances-nao-agrupa-os-discos_2026-12-14T13-10]].
		{
			name:      "Mass Effect 2 (Canada) (Disque 1)",
			wantRel:   "Mass Effect 2 (Canada)",
			wantDisc:  1,
			wantMulti: true,
		},
		{
			name:      "Dragon Age - Inquisition (France) (En,Fr,De,Es,It,Pl,Ru) (Disque 2)",
			wantRel:   "Dragon Age - Inquisition (France) (En,Fr,De,Es,It,Pl,Ru)",
			wantDisc:  2,
			wantMulti: true,
		},
		{
			name:      "Call of Duty - Ghosts (France) (Disc 1) (Disque de Jeu)",
			wantRel:   "Call of Duty - Ghosts (France)",
			wantDisc:  1,
			wantSub:   "Disque de Jeu",
			wantMulti: true,
		},
		{
			// "(Disque de Jeu)" carries no number: it stays a role subtitle, not a disc.
			name:      "Call of Duty - Advanced Warfare (France) (Disque de Jeu)",
			wantRel:   "Call of Duty - Advanced Warfare (France)",
			wantDisc:  0,
			wantMulti: false,
		},
		{
			name:      "Halo 3 (USA)",
			wantRel:   "Halo 3 (USA)",
			wantDisc:  0,
			wantMulti: false,
		},
	}

	for _, tt := range tests {
		info := ExtractDiscInfo(tt.name)
		if info.ReleaseTitle != tt.wantRel {
			t.Errorf("%q: ReleaseTitle got %q, want %q", tt.name, info.ReleaseTitle, tt.wantRel)
		}
		if info.DiscNumber != tt.wantDisc {
			t.Errorf("%q: DiscNumber got %d, want %d", tt.name, info.DiscNumber, tt.wantDisc)
		}
		if tt.wantCount > 0 && info.DiscCount != tt.wantCount {
			t.Errorf("%q: DiscCount got %d, want %d", tt.name, info.DiscCount, tt.wantCount)
		}
		if tt.wantSub != "" && info.Subtitle != tt.wantSub {
			t.Errorf("%q: Subtitle got %q, want %q", tt.name, info.Subtitle, tt.wantSub)
		}
		if info.IsMultiDisc != tt.wantMulti {
			t.Errorf("%q: IsMultiDisc got %v, want %v", tt.name, info.IsMultiDisc, tt.wantMulti)
		}
	}
}

func TestFindCompanionDiscs(t *testing.T) {
	catalog := []string{
		"Batman - Arkham Origins (Brazil) (En,Es,Pt) (Disco 1)",
		"Batman - Arkham Origins (Brazil) (En,Es,Pt) (Disco 2)",
		"Dead Space 2 (Germany) (En,De) (Disc 1)",
		"Dead Space 2 (Germany) (En,De) (Disc 2)",
		"Dead Space 2 (USA, Europe) (En,Fr,Es) (Disc 1)",
		"Dead Space 2 (USA, Europe) (En,Fr,Es) (Disc 2)",
		"Halo 3 (USA)",
		"Lost Odyssey (USA) (Disc 1)",
		"Lost Odyssey (USA) (Disc 2)",
		"Lost Odyssey (USA) (Disc 3)",
		"Lost Odyssey (USA) (Disc 4)",
	}

	companionsBatman := FindCompanionDiscs("Batman - Arkham Origins (Brazil) (En,Es,Pt) (Disco 2)", catalog)
	if len(companionsBatman) != 2 {
		t.Fatalf("Batman Arkham Origins Brazil: expected 2 discs, got %d: %v", len(companionsBatman), companionsBatman)
	}
	if companionsBatman[0] != "Batman - Arkham Origins (Brazil) (En,Es,Pt) (Disco 1)" || companionsBatman[1] != "Batman - Arkham Origins (Brazil) (En,Es,Pt) (Disco 2)" {
		t.Errorf("Batman Arkham Origins Brazil: unexpected discs %v", companionsBatman)
	}

	companionsDS2 := FindCompanionDiscs("Dead Space 2 (USA, Europe) (En,Fr,Es) (Disc 1)", catalog)
	if len(companionsDS2) != 2 {
		t.Fatalf("Dead Space 2 USA: expected 2 discs, got %d: %v", len(companionsDS2), companionsDS2)
	}
	if companionsDS2[0] != "Dead Space 2 (USA, Europe) (En,Fr,Es) (Disc 1)" || companionsDS2[1] != "Dead Space 2 (USA, Europe) (En,Fr,Es) (Disc 2)" {
		t.Errorf("Dead Space 2 USA: unexpected discs %v", companionsDS2)
	}

	companionsLO := FindCompanionDiscs("Lost Odyssey (USA) (Disc 3)", catalog)
	if len(companionsLO) != 4 {
		t.Fatalf("Lost Odyssey: expected 4 discs, got %d: %v", len(companionsLO), companionsLO)
	}
	if companionsLO[0] != "Lost Odyssey (USA) (Disc 1)" || companionsLO[3] != "Lost Odyssey (USA) (Disc 4)" {
		t.Errorf("Lost Odyssey: unexpected discs %v", companionsLO)
	}

	single := FindCompanionDiscs("Halo 3 (USA)", catalog)
	if len(single) != 1 || single[0] != "Halo 3 (USA)" {
		t.Errorf("Halo 3: unexpected companions %v", single)
	}
}

// TestFindCompanionDiscsGroupsFrenchDisqueN pins the French "(Disque N)" release of the
// catalog: both discs group under one release and a lone "(Disque 2)" reports disc 1 missing
// [[multidisco-release-com-disque-n-frances-nao-agrupa-os-discos_2026-12-14T13-10]].
func TestFindCompanionDiscsGroupsFrenchDisqueN(t *testing.T) {
	catalog := []string{
		"Halo 3 (USA)",
		"Mass Effect 2 (Canada) (Disque 2)",
		"Mass Effect 2 (Canada) (Disque 1)",
	}
	got := FindCompanionDiscs("Mass Effect 2 (Canada) (Disque 2)", catalog)
	if len(got) != 2 || got[0] != "Mass Effect 2 (Canada) (Disque 1)" || got[1] != "Mass Effect 2 (Canada) (Disque 2)" {
		t.Errorf("Mass Effect 2 (Canada): companions = %v; esperado Disque 1 e Disque 2", got)
	}
	lone := "Fallout - New Vegas - Ultimate Edition (France) (Disque 2)"
	if missing := MissingDiscNumbers(lone, []string{lone}); len(missing) != 1 || missing[0] != 1 {
		t.Errorf("MissingDiscNumbers(%q) = %v; esperado [1]", lone, missing)
	}
}

// TestFindCompanionDiscsKeepsOneDumpPerDisc pins the four releases the catalogs carry twice,
// under two spellings of the disc tag: each disc number must come back once, or
// enqueueCompanions downloads and writes the same disc twice. The clicked disc is kept as is,
// and the other discs follow its spelling
// [[multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21]].
func TestFindCompanionDiscsKeepsOneDumpPerDisc(t *testing.T) {
	const (
		me3      = "Mass Effect 3 (Italy) (En,Ja,Fr,De,Es,It,Pl,Ru) "
		so       = "Star Ocean - The Last Hope (Japan) "
		obl      = "Elder Scrolls IV, The - Oblivion - Edition Jeu de L'Annee (France) "
		ghosts   = "Call of Duty - Ghosts (Japan) "
		gta      = "Grand Theft Auto V (World) (En,Fr,De,Es,It,Pt,Zh,Ko,Pl,Ru) "
		aw       = "Call of Duty - Advanced Warfare (USA, Europe) (En,Fr,De,Es,It,Pl,Ru) "
		ghostsD1 = ghosts + "(Disc 1) (Game Disc) "
		ghostsD2 = ghosts + "(Disc 2) (Install Disc)"
	)
	// Every dump of each release, as the three catalogs list them, plus releases that have no
	// repeated disc number and must come back exactly as before.
	catalog := []string{
		me3 + "(Disc 1)", me3 + "(Disc 2)", me3 + "(Disco 1)", me3 + "(Disco 2)",
		me3 + "(Disc 1) (Rev 1)", me3 + "(Disc 2) (Rev 1)",
		so + "(Disc 01)", so + "(Disc 02)", so + "(Disc 03)", so + "(Disc 1)", so + "(Disc 2)", so + "(Disc 3)",
		obl + "(Disc 1)", obl + "(Disc 2)", obl + "(Disque 2)",
		ghostsD1 + "(Fukikaeban)", ghostsD1 + "(Jimakuban)", ghostsD2, ghostsD2 + " (Fukikaeban)",
		gta + "(Disc 1) (Install)", gta + "(Disc 2) (Play)",
		aw + "(Game Disc)", aw + "(Install Disc)",
		"Halo 3 (USA)",
	}
	cases := []struct {
		primary string
		want    []string
	}{
		{me3 + "(Disc 1)", []string{me3 + "(Disc 1)", me3 + "(Disc 2)"}},
		{me3 + "(Disco 1)", []string{me3 + "(Disco 1)", me3 + "(Disco 2)"}},
		{me3 + "(Disco 2)", []string{me3 + "(Disco 1)", me3 + "(Disco 2)"}},
		{so + "(Disc 1)", []string{so + "(Disc 1)", so + "(Disc 2)", so + "(Disc 3)"}},
		{so + "(Disc 01)", []string{so + "(Disc 01)", so + "(Disc 02)", so + "(Disc 03)"}},
		{obl + "(Disc 1)", []string{obl + "(Disc 1)", obl + "(Disc 2)"}},
		// The clicked disc is never swapped for the closer-spelled one.
		{obl + "(Disque 2)", []string{obl + "(Disc 1)", obl + "(Disque 2)"}},
		// Fukikaeban (dubbed) and Jimakuban (subtitled) are different editions: each keeps its own
		// install disc when the catalog has one, the plain one otherwise.
		{ghostsD1 + "(Fukikaeban)", []string{ghostsD1 + "(Fukikaeban)", ghostsD2 + " (Fukikaeban)"}},
		{ghostsD1 + "(Jimakuban)", []string{ghostsD1 + "(Jimakuban)", ghostsD2}},
		// Both Disc 1 dumps score the same against the plain install disc: the smaller name wins.
		{ghostsD2, []string{ghostsD1 + "(Fukikaeban)", ghostsD2}},
		{ghostsD2 + " (Fukikaeban)", []string{ghostsD1 + "(Fukikaeban)", ghostsD2 + " (Fukikaeban)"}},
		// Control: no repeated disc number, same answer as before the deduplication.
		{gta + "(Disc 2) (Play)", []string{gta + "(Disc 1) (Install)", gta + "(Disc 2) (Play)"}},
		{aw + "(Install Disc)", []string{aw + "(Game Disc)", aw + "(Install Disc)"}},
		{me3 + "(Disc 2) (Rev 1)", []string{me3 + "(Disc 1) (Rev 1)", me3 + "(Disc 2) (Rev 1)"}},
		{"Halo 3 (USA)", []string{"Halo 3 (USA)"}},
	}
	reversed := make([]string, len(catalog))
	for i, name := range catalog {
		reversed[len(catalog)-1-i] = name
	}
	for _, tc := range cases {
		// The choice must not depend on the order the catalogs happen to list the dumps in.
		for _, cat := range [][]string{catalog, reversed} {
			got := FindCompanionDiscs(tc.primary, cat)
			if strings.Join(got, "|") != strings.Join(tc.want, "|") {
				t.Errorf("FindCompanionDiscs(%q):\n  got  %q\n  want %q", tc.primary, got, tc.want)
			}
		}
	}
}

func TestNameHintsDoNotMatchSequelsAccidentally(t *testing.T) {
	for _, name := range []string{"Mass Effect 2 (Disc 2)", "Mass Effect 3 (Disc 2)", "BioShock 2 Infinite"} {
		if got := GuessTitleIDFromMultiDiscName(name); got != 0 {
			t.Errorf("%q matched unrelated TitleID %08X", name, got)
		}
	}
}

// TestReleaseTitleGroupsDiscsThatCarryARoleLabel locks in the grouping the disc-role pattern
// exists for. Every pair below is two discs of ONE release that used to produce two different
// release titles, so FindCompanionDiscs saw no sibling and only the queued disc was installed.
func TestReleaseTitleGroupsDiscsThatCarryARoleLabel(t *testing.T) {
	pairs := [][2]string{
		{
			"Battlefield 3 (USA, Europe) (En,Ja,Fr,De,Es,It,Zh,Ko,Pl,Ru) (Disc 1)",
			"Battlefield 3 (USA, Europe) (En,Ja,Fr,De,Es,It,Zh,Ko,Pl,Ru) (Disc 2) (Single-Player Campaign)",
		},
		{
			"Battlefield Hardline (USA, Europe) (En,Ja,Fr,De,Es,It,Pt,Pl,Ru) (Disc 1) (Install-Multiplayer)",
			"Battlefield Hardline (USA, Europe) (En,Ja,Fr,De,Es,It,Pt,Pl,Ru) (Disc 2)",
		},
		{
			"Borderlands 2 GOTY [RF][DVD1]",
			"Borderlands 2 GOTY [RF][DVD2][DLC]",
		},
		{
			"Battlefield 3 (Japan, Korea) (En,Ja,Zh,Ko) (Disc 1) (Multiplay-COOP)",
			"Battlefield 3 (Japan, Korea) (En,Ja,Zh,Ko) (Disc 2) (Single-Play)",
		},
		{
			"Forza Motorsport 3 (Europe, Australia) (En,Ja,Fr,De,Es,It) (Disc 1) (Play Disc)",
			"Forza Motorsport 3 (Europe, Australia) (En,Ja,Fr,De,Es,It) (Disc 2) (Content Install Disc)",
		},
		{
			"Grand Theft Auto 5 [RF][DVD1]",
			"Grand Theft Auto 5 [RF][DVD2]",
		},
		// The role word standing alone as the whole group. Redump names Grand Theft Auto V's two
		// halves "(Install)" and "(Play)": the keyword branch strips the first and left the
		// second, so the release split in two and only the clicked disc was downloaded.
		{
			"Grand Theft Auto V (World) (En,Fr,De,Es,It,Pt,Zh,Ko,Pl,Ru) (Disc 1) (Install)",
			"Grand Theft Auto V (World) (En,Fr,De,Es,It,Pt,Zh,Ko,Pl,Ru) (Disc 2) (Play)",
		},
		{
			"Grand Theft Auto V (Japan) (En,Ja) (Disc 1) (Install)",
			"Grand Theft Auto V (Japan) (En,Ja) (Disc 2) (Play)",
		},
		{
			"Resident Evil 6 (World) (En,Ja,Fr,De,Es,It,Pt,Pl,Ru) (Disc 1) (Game)",
			"Resident Evil 6 (World) (En,Ja,Fr,De,Es,It,Pt,Pl,Ru) (Disc 2)",
		},
	}
	for _, p := range pairs {
		a, b := ExtractReleaseTitle(p[0]), ExtractReleaseTitle(p[1])
		if a != b {
			t.Errorf("os dois discos do mesmo lançamento não agruparam:\n  %q -> %q\n  %q -> %q", p[0], a, p[1], b)
		}
		if companions := FindCompanionDiscs(p[0], []string{p[0], p[1]}); len(companions) != 2 {
			t.Errorf("FindCompanionDiscs(%q) devolveu %v; esperados os dois discos", p[0], companions)
		}
	}
}

// TestReleaseTitleKeepsWhatTellsReleasesApart is the other half of the pattern's job: region,
// language and edition groups distinguish one release from another and must survive, or two
// different products would be queued as discs of each other.
func TestReleaseTitleKeepsWhatTellsReleasesApart(t *testing.T) {
	distinct := [][2]string{
		{
			"Battlefield 3 (USA, Europe) (En,Fr,De,Es,It,Pl,Ru,Cs) (Disc 1)",
			"Battlefield 3 (USA, Europe) (En,Ja,Fr,De,Es,It,Zh,Ko,Pl,Ru) (Disc 1)",
		},
		{
			"Alien - Isolation (USA) (En,Fr,De,Es,It,Pt,Pl,Ru) (Disc 2)",
			"Alien - Isolation (USA, Europe) (En,Fr,De,Es,It,Pt,Pl,Ru) (Disc 2)",
		},
		{
			"Some Game (USA) (Triple Pack) (Disc 1)",
			"Some Game (USA) (Volume 1) (Disc 1)",
		},
		// "play" and "game" name a disc role only when they are the whole group. These rows
		// merely contain the words inside a product name, and merging them would queue two
		// unrelated games as discs of each other.
		{
			"Sonic (Japan) (Sega Game Toshokan) (Disc 1)",
			"Sonic (Japan) (Disc 1)",
		},
		{
			"Kanzume (Japan) (Game no Kanzume Vol. 1) (Disc 1)",
			"Kanzume (Japan) (Game no Kanzume Vol. 2) (Disc 1)",
		},
		{
			"Shadow of Mordor - Game Data (Required For Play) (World) (Disc 1)",
			"Shadow of Mordor - Game Data (World) (Disc 1)",
		},
	}
	for _, p := range distinct {
		if a, b := ExtractReleaseTitle(p[0]), ExtractReleaseTitle(p[1]); a == b {
			t.Errorf("lançamentos diferentes foram fundidos em %q:\n  %q\n  %q", a, p[0], p[1])
		}
	}
	// An edition group carries no disc-role keyword, so it has to stay in the release title.
	if got := ExtractReleaseTitle("Some Game (USA) (Triple Pack) (Disc 1)"); got != "Some Game (USA) (Triple Pack)" {
		t.Errorf("edição foi removida do título: %q", got)
	}
}

// TestExtractDiscInfoSubtitleIsTheRoleNotTheNumber guards the order the subtitle is read in:
// "(Disc 1)" is itself a group naming a disc role, so reading the role off the raw name would
// report the disc number as the role.
func TestExtractDiscInfoSubtitleIsTheRoleNotTheNumber(t *testing.T) {
	info := ExtractDiscInfo("Forza Motorsport 3 (Europe) (Disc 2) (Content Install Disc)")
	if info.Subtitle != "Content Install Disc" {
		t.Errorf("Subtitle: esperado %q, obtido %q", "Content Install Disc", info.Subtitle)
	}
	if info.DiscNumber != 2 {
		t.Errorf("DiscNumber: esperado 2, obtido %d", info.DiscNumber)
	}
}

// TestMissingDiscNumbersDoesNotDependOnWhichDiscIsPrimary is the invariant the browse view
// relies on: it has to say "this release is incomplete" before the user picks a disc, so the
// verdict cannot change depending on which half of the release is passed as the primary.
// Redump declares the "of N" on some rows and omits it on others, which is exactly how that
// used to happen.
func TestMissingDiscNumbersDoesNotDependOnWhichDiscIsPrimary(t *testing.T) {
	set := []string{
		"Some Game (USA) (Disc 1 of 3)",
		"Some Game (USA) (Disc 2)",
	}
	for _, primary := range set {
		missing := MissingDiscNumbers(primary, set)
		if len(missing) != 1 || missing[0] != 3 {
			t.Errorf("MissingDiscNumbers(%q) = %v; esperado [3] para os dois discos", primary, missing)
		}
	}
	if got := DeclaredDiscCount(set); got != 3 {
		t.Errorf("DeclaredDiscCount = %d; esperado 3 (declarado em uma linha so)", got)
	}
}

// TestMissingDiscNumbersOnCompleteAndLoneReleases pins the two ends of the range: a release
// whose discs form 1..N is complete, and a single row labelled "Disc 1" is not a one-disc
// release — a catalog never labels a lone disc.
func TestMissingDiscNumbersOnCompleteAndLoneReleases(t *testing.T) {
	complete := []string{
		"Grand Theft Auto V (World) (En,Fr) (Disc 1) (Install)",
		"Grand Theft Auto V (World) (En,Fr) (Disc 2) (Play)",
	}
	if missing := MissingDiscNumbers(complete[1], FindCompanionDiscs(complete[1], complete)); len(missing) != 0 {
		t.Errorf("lançamento completo reportado incompleto: faltando=%v", missing)
	}
	lone1 := "Halo 3 - Essentials (Spain) (Disc 1)"
	if missing := MissingDiscNumbers(lone1, []string{lone1}); len(missing) != 1 || missing[0] != 2 {
		t.Errorf("MissingDiscNumbers(%q) = %v; esperado [2]", lone1, missing)
	}
	lone2 := "Dishonored - Game of the Year Edition (Japan) (Disc 2)"
	if missing := MissingDiscNumbers(lone2, []string{lone2}); len(missing) != 1 || missing[0] != 1 {
		t.Errorf("MissingDiscNumbers(%q) = %v; esperado [1]", lone2, missing)
	}
	if missing := MissingDiscNumbers("Halo 4 (World) (En,Ja)", nil); missing != nil {
		t.Errorf("jogo de um disco so não pode reportar disco faltando: %v", missing)
	}
}

// TestDemoMediaIsNotACompanionDisc pins the reason demos stopped being auto-downloaded:
// discSubtitlePattern matches a role keyword ANYWHERE inside a group, so "(Multiplayer Demo)"
// was stripped like a disc role and the demo row collapsed onto the retail release title. That
// was enough for FindCompanionDiscs to call it a sibling disc and for enqueueCompanions to
// download and install it unasked.
func TestDemoMediaIsNotACompanionDisc(t *testing.T) {
	for _, name := range []string{
		"NBA 2K (USA) (Multiplayer Demo)",
		"Halo 3 (USA) (Multiplayer Beta)",
		"Some Game (USA) (Single Player Demo)",
		"Some Game (USA) (Campaign Trial)",
	} {
		info := ExtractDiscInfo(name)
		if info.ReleaseTitle != name {
			t.Errorf("%q: midia nao-retail perdeu o grupo que a distingue; ReleaseTitle=%q", name, info.ReleaseTitle)
		}
	}

	// The whole point: the retail row must not drag the demo along.
	catalog := []string{"NBA 2K (USA)", "NBA 2K (USA) (Multiplayer Demo)"}
	if got := FindCompanionDiscs("NBA 2K (USA)", catalog); len(got) != 1 || got[0] != "NBA 2K (USA)" {
		t.Errorf("o demo voltou a ser enfileirado como disco companion: %v", got)
	}
}

// TestDiscRolesStillStrippedAlongsideDemoGuard is the other half: the demo guard must not blunt
// the role stripping that real multi-disc releases depend on.
func TestDiscRolesStillStrippedAlongsideDemoGuard(t *testing.T) {
	cases := map[string]string{
		"Grand Theft Auto V (USA) (Disc 1) (Install)": "Grand Theft Auto V (USA)",
		"Grand Theft Auto V (USA) (Disc 2) (Play)":    "Grand Theft Auto V (USA)",
		"Forza Motorsport 3 (Europe) (Disc 2) (Content Install Disc)": "Forza Motorsport 3 (Europe)",
		// Edition groups keep surviving — they tell two releases apart, like a demo does.
		"Some Game (USA) (Triple Pack) (Disc 1)": "Some Game (USA) (Triple Pack)",
	}
	for name, want := range cases {
		if got := ExtractReleaseTitle(name); got != want {
			t.Errorf("%q: ReleaseTitle got %q, want %q", name, got, want)
		}
	}
}

func TestIsDemoTitle(t *testing.T) {
	demos := []string{
		"All-Pro Football 2K8 (USA) (Demo)",
		"Banjo-Kazooie - Nuts & Bolts (USA) (Demo)",
		"Call of Duty - Modern Warfare 2 (France) (Demo)",
		"Call of Duty - Modern Warfare 2 (USA, Europe) (Demo)",
		"Conan (USA) (Demo)",
		"DJ Hero (USA) (En,Fr,De,Es,It) (Demo)",
		"Disney Mickey 2 (World) (Demo) (XBLA)",
		"Destiny Demo",
		"Kinect Demo v1.3 (Europe) (Es,It,Pl,Ru)",
		"Xbox 360 - Das Offizielle Xbox-Magazin - Demo Disk 01-2007 (Germany)",
		"Xbox Demo Disc (USA)",
		"Xbox Demo Disk Version 1.0 (USA)",
		"Xbox 360 Wireless Racing Wheel Demo Disc (USA, Asia)",
		"Tenpo-you Demo Disc for Xbox 360 - July 2006 Issue (Japan)",
		"DSP1 Tech Demo (USA) (Tech Demo)",
		"Sonic The Hedgehog 2 (World) (Auto Demo)",
		"Mega Bomberman - Special 8-Player-Demo (Europe) (Proto)",
	}

	for _, d := range demos {
		if !IsDemoTitle(d) {
			t.Errorf("expected %q to be recognized as a demo, but was not", d)
		}
	}

	nonDemos := []string{
		"Demo Durb",
		"Demo Durb (World) (XBLIG)",
		"DemonStone",
		"Hunted Demon's Forge",
		"Minecraft - Xbox 360 Edition (World) (En,Ja,Fr,De,Es,It,Pt,Zh,Ko)",
		"Minecraft - Xbox 360 Edition (World)",
		"Minecraft [RF]",
		"Minecraft Xbox 360 Edition",
		"Grand Theft Auto V (USA) (Disc 1) (Install)",
		"Demolition Racer",
	}

	for _, nd := range nonDemos {
		if IsDemoTitle(nd) {
			t.Errorf("expected %q NOT to be recognized as a demo, but was marked as demo", nd)
		}
	}
}

// TestMandatoryInstallDiscNamesEveryGTAVPackage pins the install set to the four packages GTA
// V's Disc 1 writes. A set that could be satisfied by any one file is what let a stray file
// stand in for the whole install disc.
func TestMandatoryInstallDiscNamesEveryGTAVPackage(t *testing.T) {
	mand, ok := RequiresMandatoryInstallDisc(0x545408A7)
	if !ok {
		t.Fatal("GTA V (545408A7) tem de exigir o conteudo de instalacao do Disco 1")
	}
	if mand.DiscNumber != 1 || mand.TitleIDHex() != "545408A7" || mand.TypeDir() != "00000002" {
		t.Errorf("destino inesperado: disco %d, %s/%s", mand.DiscNumber, mand.TitleIDHex(), mand.TypeDir())
	}
	want := []string{"545408A700000000", "545408A700000001", "545408A700000002", "545408A700000003"}
	if strings.Join(mand.Packages, ",") != strings.Join(want, ",") {
		t.Errorf("pacotes = %v, esperado %v", mand.Packages, want)
	}
	if _, ok := RequiresMandatoryInstallDisc(0x545407F2); ok { // GTA IV
		t.Error("GTA IV nao pode herdar o requisito de instalacao do GTA V")
	}
}

// TestMandatoryInstallDiscNamesEveryAlienIsolationPackage pins Alien: Isolation's install set to
// the four packages measured in the PT-BR and ZTM releases: without the entry the playable Disc
// 2 went "Pronto" with nothing checked and the console asked for the disc.
// [[pipeline-alien-isolation-disco-2-sem-conteudo-do-disco-1-pede-disco_2026-12-14T13-00]]
func TestMandatoryInstallDiscNamesEveryAlienIsolationPackage(t *testing.T) {
	mand, ok := RequiresMandatoryInstallDisc(0x5345085E)
	if !ok {
		t.Fatal("Alien: Isolation (5345085E) tem de exigir o conteudo de instalacao do Disco 1")
	}
	if mand.DiscNumber != 1 || mand.TitleIDHex() != "5345085E" || mand.TypeDir() != "00000002" {
		t.Errorf("destino inesperado: disco %d, %s/%s", mand.DiscNumber, mand.TitleIDHex(), mand.TypeDir())
	}
	want := []string{"5345085E00000101", "5345085E00000102", "5345085E00000103", "5345085E00000104"}
	if strings.Join(mand.Packages, ",") != strings.Join(want, ",") {
		t.Errorf("pacotes = %v, esperado %v", mand.Packages, want)
	}
	wantTitles := []string{
		"Alien: Isolation Disk Package 1", "Alien: Isolation Disk Package 2",
		"Alien: Isolation Disk Package 3", "Alien: Isolation Disk Package 4",
	}
	if strings.Join(mand.Titles, "|") != strings.Join(wantTitles, "|") {
		t.Errorf("titulos STFS = %v, esperado %v", mand.Titles, wantTitles)
	}
}

// TestGTAVNameHintMatchesWholeWordsOnly covers the rows in the packaged catalogs that the
// substring match filed under GTA V: the "v" of "IV", "Rev 1" and "DVD1", and a bare "GTA".
func TestGTAVNameHintMatchesWholeWordsOnly(t *testing.T) {
	for _, name := range []string{
		"GTA 5", "GTA V", "GTA_V", "Grand Theft Auto 5", "Grand Theft Auto V",
		"Grand Theft Auto 5 [RF][DVD2]",
		"Grand Theft Auto V (World) (En,Fr,De,Es,It,Pt,Zh,Ko,Pl,Ru) (Disc 2) (Play)",
		"Grand Theft Auto V (Japan) (Disc 1) (Install)",
	} {
		if got := GuessTitleIDFromMultiDiscName(name); got != 0x545408A7 {
			t.Errorf("%q = %08X, esperado 545408A7", name, got)
		}
	}
	for _, name := range []string{
		"Grand Theft Auto IV (USA) (En,Fr,De,Es,It)",
		"Grand Theft Auto IV Complete Edition [NTSCJ][DVD1]",
		"GTA_IV",
		"Grand Theft Auto - San Andreas (USA) (En,Es) (Rev 1)",
		"Advance GTA (Japan) (En)",
	} {
		if got := GuessTitleIDFromMultiDiscName(name); got == 0x545408A7 {
			t.Errorf("%q resolveu para o GTA V", name)
		}
	}
}
