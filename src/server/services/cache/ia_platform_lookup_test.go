package cache

import (
	"path/filepath"
	"strings"
	"testing"

	"godsend/app"
	"godsend/models"
)

func TestPlatformForCollection(t *testing.T) {
	cases := []struct {
		coll string
		want string
	}{
		{"microsoft_xbox360_m_part1", "xbox360"},
		{"microsoft_xbox360_numberssymbols", "xbox360"},
		{"microsoft_xbox360_r_part9", "xbox360"},
		{"microsoft_xbox_b", "xbox"},
		{"microsoft_xbox_c_part2", "xbox"},
		{"microsoft_xbox360_digital_part5", "digital"},
		{"microsoft_xbox360_digital_part9", "digital"},
		{"XBOX_360_XBLA", "xbla"},
		{"XBOX_360_DLC_1", "dlc"},
		{"XBOX_360_XBLA_DLC", "dlc"},
		{"XBOX_360_XBLIG_2", "xblig"},
		{"XBOX_360_4", "games"},
		{"ia", ""},
		{"", ""},
	}
	for _, tc := range cases {
		if got := PlatformForCollection(tc.coll); got != tc.want {
			t.Errorf("PlatformForCollection(%q) = %q, want %q", tc.coll, got, tc.want)
		}
	}
}

func TestFindEntryPrefersRequestedPlatformOverOthers(t *testing.T) {
	a := newIATestApp(t)
	svc := &IAService{App: a}

	// Load caches in the same order as main.go (xbox360 first, xbox and dlc later),
	// verifying that colliding titles do not overwrite each other across platforms.
	writeIADiskCache(t, a, "xbox360",
		[]string{"Call of Duty 3 (USA, Europe)"},
		map[string]models.IAGameEntry{
			"call of duty 3 (usa, europe)": {
				CollectionID: "microsoft_xbox360_c_part1",
				FileName:     "Call of Duty 3 (USA, Europe).zip",
			},
		})
	writeIADiskCache(t, a, "xbox",
		[]string{"Call of Duty 3 (USA, Europe)"},
		map[string]models.IAGameEntry{
			"call of duty 3 (usa, europe)": {
				CollectionID: "microsoft_xbox_c_part1",
				FileName:     "Call of Duty 3 (USA, Europe).zip",
			},
		})
	writeIADiskCache(t, a, "xbla",
		[]string{"MEGA MAN 9"},
		map[string]models.IAGameEntry{
			"mega man 9": {
				CollectionID: "XBOX_360_XBLA",
				FileName:     "MEGA MAN 9.rar",
			},
		})
	writeIADiskCache(t, a, "dlc",
		[]string{"MEGA MAN 9"},
		map[string]models.IAGameEntry{
			"mega man 9": {
				CollectionID: "XBOX_360_XBLA_DLC",
				FileName:     "MEGA MAN 9.rar",
			},
		})
	writeIADiskCache(t, a, "digital",
		[]string{"Call of Duty 3 (USA, Europe) (XBLA)"},
		map[string]models.IAGameEntry{
			"call of duty 3 (usa, europe) (xbla)": {
				CollectionID: "microsoft_xbox360_digital_part1",
				FileName:     "Call of Duty 3 (USA, Europe) (XBLA).zip",
			},
		})

	for _, plat := range []string{"xbox360", "digital", "xbla", "dlc", "xbox"} {
		svc.LoadCacheFromDisk(plat)
	}

	got360, err := svc.FindEntry("Call of Duty 3 (USA, Europe)", "xbox360")
	if err != nil || got360.CollectionID != "microsoft_xbox360_c_part1" {
		t.Fatalf("xbox360 lookup returned %#v, err=%v; want microsoft_xbox360_c_part1", got360, err)
	}

	gotXbox, err := svc.FindEntry("Call of Duty 3 (USA, Europe)", "xbox")
	if err != nil || gotXbox.CollectionID != "microsoft_xbox_c_part1" {
		t.Fatalf("xbox lookup returned %#v, err=%v; want microsoft_xbox_c_part1", gotXbox, err)
	}

	gotXBLA, err := svc.FindEntry("MEGA MAN 9", "xbla")
	if err != nil || gotXBLA.CollectionID != "XBOX_360_XBLA" {
		t.Fatalf("xbla lookup returned %#v, err=%v; want XBOX_360_XBLA", gotXBLA, err)
	}

	gotDLC, err := svc.FindEntry("MEGA MAN 9", "dlc")
	if err != nil || gotDLC.CollectionID != "XBOX_360_XBLA_DLC" {
		t.Fatalf("dlc lookup returned %#v, err=%v; want XBOX_360_XBLA_DLC", gotDLC, err)
	}
}

func TestFindEntryXbox360FallsBackToPlayableXBLAWhenOnlyDigitalExists(t *testing.T) {
	a := newIATestApp(t)
	svc := &IAService{App: a}

	a.GameEntryMap["minecraft - xbox 360 edition (world) (v59) (title update)"] = models.IAGameEntry{
		CollectionID: "microsoft_xbox360_digital_part5",
		FileName:     "Minecraft - Xbox 360 Edition (World) (v59) (Title Update).zip",
	}
	want := models.IAGameEntry{
		CollectionID: "microsoft_xbox360_digital_part5",
		FileName:     "Minecraft - Xbox 360 Edition (World) (XBLA).zip",
	}
	a.GameEntryMap["minecraft - xbox 360 edition (world) (xbla)"] = want

	got, err := svc.FindEntry("Minecraft - Xbox 360 Edition (World)", "xbox360")
	if err != nil {
		t.Fatalf("expected XBLA fallback for Minecraft, got err=%v", err)
	}
	if got != want {
		t.Fatalf("got %#v, want %#v", got, want)
	}
	if plat := svc.PlatformForEntry(got); plat != "digital" {
		t.Fatalf("PlatformForEntry(%#v) = %q, want digital", got, plat)
	}
}

func TestFindEntryXbox360NeverMatchesDLCOrOriginalXbox(t *testing.T) {
	fakeIAMetadata(t)
	a := newIATestApp(t)
	svc := &IAService{App: a}

	// Reproduces the exact production failures for DiRT 3 (17719) and Max Payne 3 (16755):
	// XBOX_360_DLC_* packs have bare game names ("DiRT_3.rar", "Max_Payne_3.rar"), and
	// digital has Addon packs. None of them is a playable Xbox 360 base game.
	a.GameEntryMap["dirt_3"] = models.IAGameEntry{
		CollectionID: "XBOX_360_DLC_1",
		FileName:     "DiRT_3.rar",
	}
	a.GameEntryMap["max_payne_3"] = models.IAGameEntry{
		CollectionID: "XBOX_360_DLC_2",
		FileName:     "Max_Payne_3.rar",
	}
	a.GameEntryMap["max payne 3 (world) (5454086b) (addon)"] = models.IAGameEntry{
		CollectionID: "microsoft_xbox360_digital_part5",
		FileName:     "Max Payne 3 (World) (5454086B) (Addon).zip",
	}
	a.GameEntryMap["max payne (usa)"] = models.IAGameEntry{
		CollectionID: "microsoft_xbox_m_part1",
		FileName:     "Max Payne (USA).zip",
	}

	for _, title := range []string{"DiRT 3", "Max Payne 3", "Max Payne (USA)"} {
		got, err := svc.FindEntry(title, "xbox360")
		if err == nil {
			t.Errorf("FindEntry(%q, xbox360) unexpectedly matched %#v (platform=%q); must not match DLC/addon/xbox",
				title, got, svc.PlatformForEntry(got))
		}
	}

	// Explicitly asking for DLC must still resolve the DLC entries.
	gotDLC, err := svc.FindEntry("DiRT 3", "dlc")
	if err != nil || gotDLC.CollectionID != "XBOX_360_DLC_1" {
		t.Fatalf("FindEntry(DiRT 3, dlc) = %#v, %v; want XBOX_360_DLC_1", gotDLC, err)
	}
}

func TestFindEntryAgainstPackagedCatalogs(t *testing.T) {
	fakeIAMetadata(t)
	repoRoot, err := filepath.Abs(filepath.Join("..", "..", "..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	a := app.NewApp()
	a.ToolsDir = repoRoot
	a.IAAuthorizationHeader = "test"
	svc := &IAService{App: a}

	// Exact load order from main.go.
	for _, plat := range []string{"xbox360", "digital", "xbla", "dlc", "xblig", "games", "xbox"} {
		if !svc.LoadCacheFromDisk(plat) {
			t.Fatalf("packaged IA cache %q did not load cleanly", plat)
		}
	}

	// 1. Minecraft (World) only exists in digital/XBLA on IA -> must return playable XBLA.
	mc, err := svc.FindEntry("Minecraft - Xbox 360 Edition (World)", "xbox360")
	if err != nil {
		t.Fatalf("Minecraft lookup failed: %v", err)
	}
	if svc.PlatformForEntry(mc) != "digital" || !strings.Contains(mc.FileName, "(XBLA)") {
		t.Fatalf("Minecraft resolved to unexpected entry: %#v (platform=%q)", mc, svc.PlatformForEntry(mc))
	}

	// 2. XBLA-only titles requested on xbox360 resolve to playable XBLA, never DLC.
	for _, title := range []string{"LIMBO", "Braid", "MEGA MAN 9"} {
		e, err := svc.FindEntry(title, "xbox360")
		if err != nil {
			t.Fatalf("%s lookup failed: %v", title, err)
		}
		plat := svc.PlatformForEntry(e)
		if plat != "digital" && plat != "xbla" {
			t.Fatalf("%s resolved to unexpected platform %q (%#v)", title, plat, e)
		}
	}

	// 3. Colliding title between xbla and dlc stays isolated per platform.
	mmXBLA, err := svc.FindEntry("MEGA MAN 9", "xbla")
	if err != nil || mmXBLA.CollectionID != "XBOX_360_XBLA" {
		t.Fatalf("MEGA MAN 9 (xbla) = %#v, %v; want XBOX_360_XBLA", mmXBLA, err)
	}

	// 4. Colliding title between xbox360 and xbox stays isolated per platform.
	cod360, err := svc.FindEntry("Call of Duty 3 (USA, Europe)", "xbox360")
	if err != nil || svc.PlatformForEntry(cod360) != "xbox360" {
		t.Fatalf("Call of Duty 3 (xbox360) = %#v (platform=%q), err=%v", cod360, svc.PlatformForEntry(cod360), err)
	}
	codXbox, err := svc.FindEntry("Call of Duty 3 (USA, Europe)", "xbox")
	if err != nil || svc.PlatformForEntry(codXbox) != "xbox" {
		t.Fatalf("Call of Duty 3 (xbox) = %#v (platform=%q), err=%v", codXbox, svc.PlatformForEntry(codXbox), err)
	}

	// 5. Bare titles from HuggingFace ("DiRT 3", "Max Payne 3") must NEVER match
	// untagged DLC packs in XBOX_360_DLC_* or Addon packs in digital.
	for _, title := range []string{"DiRT 3", "Max Payne 3"} {
		got, err := svc.FindEntry(title, "xbox360")
		if err == nil {
			t.Fatalf("%s unexpectedly matched %#v (platform=%q) on packaged catalogs",
				title, got, svc.PlatformForEntry(got))
		}
	}
}
