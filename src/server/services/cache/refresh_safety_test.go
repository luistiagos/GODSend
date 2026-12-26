package cache

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"godsend/app"
	"godsend/models"
)

// Until 2.12.135 one failing collection in 34 discarded the other 33. Now the
// rebuild is partial, and the guarantee this test protects is the one that
// matters: a new partial build never erases the good old entries of the
// collection that failed.
func TestIABuildKeepsOldEntriesOfTransientlyFailedCollection(t *testing.T) {
	const platform = "test-ia-preserve"
	withIACollections(t, platform, []string{"collection-ok", "collection-failed"})

	a := app.NewApp()
	a.ToolsDir = t.TempDir()
	if err := os.MkdirAll(filepath.Join(a.ToolsDir, "cache"), 0755); err != nil {
		t.Fatal(err)
	}
	a.IAGameCache[platform] = []string{"Old Failed", "Old Ok"}
	a.GameEntryMap["old ok"] = models.IAGameEntry{CollectionID: "collection-ok", FileName: "Old Ok.zip"}
	a.GameEntryMap["old failed"] = models.IAGameEntry{CollectionID: "collection-failed", FileName: "Old Failed.zip"}

	service := &IAService{App: a, FetchCollectionEntriesFn: func(collectionID string) ([]models.IAGameEntry, error) {
		if collectionID == "collection-failed" {
			return nil, errors.New("provider unavailable")
		}
		return []models.IAGameEntry{{CollectionID: collectionID, FileName: "Replacement Game.zip"}}, nil
	}}
	service.Build(platform)

	if games := strings.Join(a.IAGameCache[platform], "|"); games != "Old Failed|Replacement Game" {
		t.Fatalf("want the fresh collection published and the failed one kept, got %q", games)
	}
	if e, ok := a.GameEntryMap["old failed"]; !ok || e.CollectionID != "collection-failed" {
		t.Fatalf("entry of the transiently failed collection was erased: %#v", e)
	}
	if _, ok := a.GameEntryMap["old ok"]; ok {
		t.Fatal("stale entry of the collection that answered survived its rebuild")
	}
	attempt, recent := service.recentIncompleteBuild(platform)
	if !recent || strings.Join(attempt.Failed, ",") != "collection-failed" {
		t.Fatalf("incomplete rebuild not recorded: %#v (recent=%v)", attempt, recent)
	}
	reloaded := &IAService{App: app.NewApp()}
	reloaded.App.ToolsDir = a.ToolsDir
	if !reloaded.LoadCacheFromDisk(platform) {
		t.Fatal("partial cache that still covers both collections must load as current")
	}
	if len(reloaded.App.IAGameCache[platform]) != 2 {
		t.Fatalf("partial cache not persisted: %#v", reloaded.App.IAGameCache[platform])
	}
}

func TestIABuildDropsEntriesOfGoneCollectionAndPublishesTheRest(t *testing.T) {
	const platform = "test-ia-gone-partial"
	withIACollections(t, platform, []string{"collection-ok", "collection-gone"})
	captureTelemetry(t)

	a := newIATestApp(t)
	a.IAGameCache[platform] = []string{"Old Gone"}
	a.GameEntryMap["old gone"] = models.IAGameEntry{CollectionID: "collection-gone", FileName: "Old Gone.zip"}

	service := &IAService{App: a, FetchCollectionEntriesFn: func(collectionID string) ([]models.IAGameEntry, error) {
		if collectionID == "collection-gone" {
			return nil, fmt.Errorf("%s: %w", collectionID, errIACollectionGone)
		}
		return []models.IAGameEntry{{CollectionID: collectionID, FileName: "Fresh Game.zip"}}, nil
	}}
	service.Build(platform)

	if games := strings.Join(a.IAGameCache[platform], "|"); games != "Fresh Game" {
		t.Fatalf("gone collection must lose its entries (URLs are 404) and the rest be published, got %q", games)
	}
	if _, ok := a.GameEntryMap["old gone"]; ok {
		t.Fatal("entry of a gone collection kept in the catalog")
	}
}

// While the IA splits a letter, "_r" and "_r_part1" exist together with the
// same files: the title must be listed once, pointing at the part.
func TestIABuildListsTitleOnceWhileALetterIsBeingSplit(t *testing.T) {
	const platform = "test-ia-split"
	withIACollections(t, platform, []string{"coll_r", "coll_r_part1"})

	a := newIATestApp(t)
	service := &IAService{App: a, FetchCollectionEntriesFn: func(collectionID string) ([]models.IAGameEntry, error) {
		return []models.IAGameEntry{{CollectionID: collectionID, FileName: "Same Game.zip"}}, nil
	}}
	for i := 0; i < 5; i++ { // results arrive in random order; the winner must not
		service.Build(platform)
		if games := a.IAGameCache[platform]; len(games) != 1 {
			t.Fatalf("title listed %d times: %#v", len(games), games)
		}
		if got := a.GameEntryMap["same game"].CollectionID; got != "coll_r_part1" {
			t.Fatalf("run %d: entry points at %q, want the part", i, got)
		}
	}
	if _, recent := service.recentIncompleteBuild(platform); recent {
		t.Fatal("complete rebuild left an incomplete-rebuild record")
	}
}

func TestIABuildCompleteClearsIncompleteRecord(t *testing.T) {
	const platform = "test-ia-clear"
	withIACollections(t, platform, []string{"coll_a"})
	a := newIATestApp(t)
	service := &IAService{App: a, FetchCollectionEntriesFn: func(collectionID string) ([]models.IAGameEntry, error) {
		return []models.IAGameEntry{{CollectionID: collectionID, FileName: "Alpha.zip"}}, nil
	}}
	service.recordIncompleteBuild(platform, []string{"coll_a"}, []string{"coll_a"})
	service.Build(platform)
	if _, err := os.Stat(service.attemptFilePath(platform)); !os.IsNotExist(err) {
		t.Fatalf("record should be gone after a complete rebuild, stat err=%v", err)
	}
}

func TestIABuildPublishesCompleteCacheAndRemovesStaleEntries(t *testing.T) {
	const platform = "test-ia-publish"
	previous, existed := app.IACollections[platform]
	app.IACollections[platform] = []string{"collection-one", "collection-two"}
	t.Cleanup(func() {
		if existed {
			app.IACollections[platform] = previous
		} else {
			delete(app.IACollections, platform)
		}
	})

	a := app.NewApp()
	a.ToolsDir = t.TempDir()
	if err := os.MkdirAll(filepath.Join(a.ToolsDir, "cache"), 0755); err != nil {
		t.Fatal(err)
	}
	a.IAGameCache[platform] = []string{"Stale Game"}
	a.GameEntryMap["stale game"] = models.IAGameEntry{CollectionID: "collection-one", FileName: "Stale Game.zip"}

	service := &IAService{App: a, FetchCollectionEntriesFn: func(collectionID string) ([]models.IAGameEntry, error) {
		return []models.IAGameEntry{{CollectionID: collectionID, FileName: collectionID + ".zip"}}, nil
	}}
	service.Build(platform)

	if games := a.IAGameCache[platform]; len(games) != 2 {
		t.Fatalf("expected complete replacement, got %#v", games)
	}
	if _, ok := a.GameEntryMap["stale game"]; ok {
		t.Fatal("successful rebuild retained a stale platform entry")
	}
}

func TestHuggingFaceBuildPreservesCacheOnEmptyResponse(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`[]`))
	}))
	defer server.Close()

	a := app.NewApp()
	a.ToolsDir = t.TempDir()
	if err := os.MkdirAll(filepath.Join(a.ToolsDir, "cache"), 0755); err != nil {
		t.Fatal(err)
	}
	a.IAGameCache["hf_xbox360"] = []string{"Existing Game"}
	a.GameEntryMap["hf_xbox360\x00existing game"] = models.IAGameEntry{CollectionID: "1 GiB", FileName: "https://example.com/Existing%20Game.7z"}
	ia := &IAService{App: a}
	service := &HuggingFaceService{App: a, IA: ia, CatalogURL: server.URL}

	service.Build("xbox360")

	if games := a.IAGameCache["hf_xbox360"]; len(games) != 1 || games[0] != "Existing Game" {
		t.Fatalf("empty response replaced HuggingFace cache: %#v", games)
	}
}

func TestHuggingFaceBuildPublishesFreshCacheInMemory(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`[{
  "console":"xbox360rgh",
  "link":"https://example.com/Fresh%20Game.7z",
  "path":"Fresh Game.7z",
  "size":"2 GiB"
}]`))
	}))
	defer server.Close()

	a := app.NewApp()
	a.ToolsDir = t.TempDir()
	if err := os.MkdirAll(filepath.Join(a.ToolsDir, "cache"), 0755); err != nil {
		t.Fatal(err)
	}
	a.IAGameCache["hf_xbox360"] = []string{"Stale Game"}
	a.GameEntryMap["hf_xbox360\x00stale game"] = models.IAGameEntry{CollectionID: "1 GiB", FileName: "https://example.com/Stale%20Game.7z"}
	ia := &IAService{App: a}
	service := &HuggingFaceService{App: a, IA: ia, CatalogURL: server.URL}

	service.Build("xbox360")

	if games := a.IAGameCache["hf_xbox360"]; len(games) != 1 || games[0] != "Fresh Game" {
		t.Fatalf("fresh response was not published in memory: %#v", games)
	}
	if _, ok := a.GameEntryMap["hf_xbox360\x00stale game"]; ok {
		t.Fatal("fresh response retained stale HuggingFace entry")
	}
	if _, ok := a.GameEntryMap["hf_xbox360\x00fresh game"]; !ok {
		t.Fatal("fresh HuggingFace entry missing from live map")
	}
}

func TestHuggingFaceBuildRejectsIncompleteGTA5(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`[
{
  "console":"xbox360rgh",
  "link":"https://huggingface.co/datasets/luistiagos/xbx/resolve/main/GTA%205%20%287.61%29.7z",
  "path":"GTA 5 (7.61).7z",
  "size":"6758.12MB"
},
{
  "console":"xbox360rgh",
  "link":"https://archive.org/download/mx360gcpt3-x360-ztm/Grand.Theft.Auto.5.EUR.X360-ZTM.rar",
  "path":"Grand Theft Auto 5.rar",
  "size":"14.36 GiB"
}
]`))
	}))
	defer server.Close()

	a := app.NewApp()
	a.ToolsDir = t.TempDir()
	if err := os.MkdirAll(filepath.Join(a.ToolsDir, "cache"), 0755); err != nil {
		t.Fatal(err)
	}
	ia := &IAService{App: a}
	service := &HuggingFaceService{App: a, IA: ia, CatalogURL: server.URL}

	service.Build("xbox360")

	// The incomplete 7.61 GB URL must not be in the entry map
	for k, v := range a.GameEntryMap {
		if strings.Contains(v.FileName, "GTA%205%20%287.61%29.7z") {
			t.Fatalf("entry %s has incomplete GTA 5 URL: %s", k, v.FileName)
		}
	}
	// GTA 5 should point to the complete Grand Theft Auto 5 release
	entry, ok := a.GameEntryMap["hf_xbox360\x00gta 5"]
	if !ok {
		t.Fatal("expected hf_xbox360\x00gta 5 to be aliased to the full release")
	}
	if !strings.Contains(entry.FileName, "Grand.Theft.Auto.5") {
		t.Fatalf("expected full ZTM release, got %s", entry.FileName)
	}
}

// Both releases are listed as Grand Theft Auto V and deliver Sleeping Dogs: "OG ONLINE" is a
// Sleeping Dogs rar, and the PT-BR one keeps Sleeping Dogs' default.xex at the root of the zip,
// which the XEX path installs as the game. The links are the API's own, encoding included.
const (
	hfGTA5OGOnlineSleepingDogs = "https://huggingface.co/datasets/luisluis123/xboxrghgames/resolve/main/Grand%20Theft%20Auto%20V%E2%84%A2%20OG%20ONLINE%20%2B%20DLC%20FULL%20%28%20XBOX%20360%20RGH%20%29.zip"
	hfGTA5PTBRSleepingDogsRoot = "https://huggingface.co/datasets/luisluis123/xboxrghgames/resolve/main/GTA%205%20PT-BR%20%2B%20DLC%20%2B%20TU%20%2B%20SAVE%20100%20%25%20.GOD%20%28%20XBOX%20360%20RGH%20%29.zip"
)

func TestHuggingFaceBuildRejectsGTA5ReleasesThatShipSleepingDogs(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`[
{"console":"Xbox 360 RGH","link":"` + hfGTA5OGOnlineSleepingDogs + `","path":"Grand Theft Auto V OG ONLINE + DLC FULL ( XBOX 360 RGH ).zip","size":"4.98 GiB"},
{"console":"Xbox 360 RGH","link":"` + hfGTA5PTBRSleepingDogsRoot + `","path":"GTA 5 PT-BR + DLC + TU + SAVE 100 % .GOD ( XBOX 360 RGH ).zip","size":"21.96 GiB"},
{"console":"Xbox 360 RGH","link":"https://archive.org/download/mx360gcpt3-x360-ztm/Grand.Theft.Auto.5.EUR.X360-ZTM.rar","path":"Grand Theft Auto 5.rar","size":"14.36 GiB"}
]`))
	}))
	defer server.Close()

	a := app.NewApp()
	a.ToolsDir = t.TempDir()
	if err := os.MkdirAll(filepath.Join(a.ToolsDir, "cache"), 0755); err != nil {
		t.Fatal(err)
	}
	service := &HuggingFaceService{App: a, IA: &IAService{App: a}, CatalogURL: server.URL}

	service.Build("xbox360")

	for k, v := range a.GameEntryMap {
		if v.FileName == hfGTA5OGOnlineSleepingDogs || v.FileName == hfGTA5PTBRSleepingDogsRoot {
			t.Fatalf("entry %q points to a release that ships Sleeping Dogs: %s", k, v.FileName)
		}
	}
	if games := a.IAGameCache["hf_xbox360"]; strings.Join(games, ",") != "GTA 5,Grand Theft Auto 5" {
		t.Fatalf("expected only the ZTM release and its alias, got %v", games)
	}
}

func TestSanitizeHuggingFaceCacheRemovesGTA5ReleasesThatShipSleepingDogs(t *testing.T) {
	games := []string{"GTA 5 PT-BR + DLC + TU + SAVE 100 % .GOD ( XBOX 360 RGH )", "Grand Theft Auto V OG ONLINE + DLC FULL ( XBOX 360 RGH )"}
	entries := map[string]models.IAGameEntry{
		"xbox360\x00gta 5 pt-br + dlc + tu + save 100 % .god ( xbox 360 rgh )": {CollectionID: "21.96 GiB", FileName: hfGTA5PTBRSleepingDogsRoot},
		"xbox360\x00grand theft auto v og online + dlc full ( xbox 360 rgh )":   {CollectionID: "4.98 GiB", FileName: hfGTA5OGOnlineSleepingDogs},
	}

	cleanGames, cleanEntries, _ := sanitizeHuggingFaceCache("xbox360", games, entries)
	if len(cleanGames) != 0 || len(cleanEntries) != 0 {
		t.Fatalf("a cache saved before the filter kept them: games=%v entries=%v", cleanGames, cleanEntries)
	}
}

func TestSanitizeHuggingFaceCacheRemovesIncompleteGTA5(t *testing.T) {
	games := []string{"GTA 5", "Grand Theft Auto 5"}
	entries := map[string]models.IAGameEntry{
		"xbox360\x00gta 5": {
			CollectionID: "6758.12MB",
			FileName:     "https://huggingface.co/datasets/luistiagos/xbx/resolve/main/GTA%205%20%287.61%29.7z",
		},
		"xbox360\x00grand theft auto 5": {
			CollectionID: "14.36 GiB",
			FileName:     "https://archive.org/download/mx360gcpt3-x360-ztm/Grand.Theft.Auto.5.EUR.X360-ZTM.rar",
		},
	}

	cleanGames, cleanEntries, _ := sanitizeHuggingFaceCache("xbox360", games, entries)
	gtaEntry, ok := cleanEntries["xbox360\x00gta 5"]
	if !ok {
		t.Fatal("gta 5 entry missing from clean entries")
	}
	if strings.Contains(gtaEntry.FileName, "7.61") {
		t.Fatalf("incomplete GTA 5 URL was not sanitized: %s", gtaEntry.FileName)
	}
	if !strings.Contains(gtaEntry.FileName, "Grand.Theft.Auto.5") {
		t.Fatalf("gta 5 should alias to full release: %s", gtaEntry.FileName)
	}
	// A queued job named "GTA 5" is relaunched by that name, so the row has to stay listed.
	if strings.Join(cleanGames, ",") != "GTA 5,Grand Theft Auto 5" {
		t.Fatalf("expected both rows to stay listed, got %v", cleanGames)
	}
}

func TestSanitizeHuggingFaceCacheRemovesCorruptAndIncompatibleReleases(t *testing.T) {
	bombaURL := "https://huggingface.co/datasets/luisluis123/xboxrghgames/resolve/main/BOMBA%20PATCH%202023%20PARA%20O%20PES%2017%20-%20ATT.AGOSTO%20%28%20XBOX%20360%20RGH%20%29.zip"
	pesURL := "https://huggingface.co/datasets/luisluis123/xboxrghgames/resolve/main/PES%202018%E2%84%A2%20Patch%20Atualiza%C3%A7%C3%A3o%20DEZEMBRO%202023%20%28%20XBOX%20360%20RGH%20%29.zip"
	n64URL := "https://huggingface.co/datasets/luisluis123/xboxrghgames/resolve/main/Emulador%20Nintendo%20%C2%A8N64%20MUPEN%20%26quot%3B%20M%C3%A9todo%20Shell%26quot%3B%20%28%20XBOX%20360%20RGH%20%29.zip"
	snesURL := "https://huggingface.co/datasets/luisluis123/xboxrghgames/resolve/main/Emulador%20Super%20Nintendo%20%2B%203247%20ROMS%20%28%20XBOX%20360%20RGH%20%29.zip"

	if !IsKnownIncompleteHuggingFaceURL(bombaURL) {
		t.Errorf("expected Bomba Patch to be recognized as known bad release")
	}
	if !IsKnownIncompleteHuggingFaceURL(pesURL) {
		t.Errorf("expected PES 2018 Patch to be recognized as known bad release")
	}
	if !IsKnownIncompleteHuggingFaceURL(n64URL) {
		t.Errorf("expected N64 Mupen (XeLL ELF) to be recognized as known bad release")
	}
	if IsKnownIncompleteHuggingFaceURL(snesURL) {
		t.Errorf("SNES emulator should NOT be recognized as bad release")
	}

	games := []string{
		"BOMBA PATCH 2023 PARA O PES 17 - ATT.AGOSTO ( XBOX 360 RGH )",
		"PES 2018™ Patch Atualização DEZEMBRO 2023 ( XBOX 360 RGH )",
		"Emulador Nintendo ¨N64 MUPEN &quot; Método Shell&quot; ( XBOX 360 RGH )",
		"Emulador Super Nintendo + 3247 ROMS ( XBOX 360 RGH )",
	}
	entries := map[string]models.IAGameEntry{
		"xbox360\x00bomba patch 2023 para o pes 17 - att.agosto ( xbox 360 rgh )": {CollectionID: "4.98 GiB", FileName: bombaURL},
		"xbox360\x00pes 2018™ patch atualização dezembro 2023 ( xbox 360 rgh )": {CollectionID: "4.98 GiB", FileName: pesURL},
		"xbox360\x00emulador nintendo ¨n64 mupen &quot; método shell&quot; ( xbox 360 rgh )": {CollectionID: "929.27 MiB", FileName: n64URL},
		"xbox360\x00emulador super nintendo + 3247 roms ( xbox 360 rgh )": {CollectionID: "2.81 GiB", FileName: snesURL},
	}

	cleanGames, cleanEntries, removed := sanitizeHuggingFaceCache("xbox360", games, entries)
	if removed != 3 {
		t.Errorf("expected 3 removed, got %d", removed)
	}
	if len(cleanGames) != 1 || cleanGames[0] != "Emulador Super Nintendo + 3247 ROMS ( XBOX 360 RGH )" {
		t.Errorf("expected only SNES to remain in cleanGames, got %v", cleanGames)
	}
	if len(cleanEntries) != 1 {
		t.Errorf("expected only 1 cleanEntry, got %d", len(cleanEntries))
	}
}

func TestSanitizeHuggingFaceCacheRemovesBrokenSoccerAndPatchOnlyReleases(t *testing.T) {
	const base = "https://huggingface.co/datasets/luisluis123/xboxrghgames/resolve/main/"
	badCases := []struct {
		title string
		file  string
	}{
		{"FIFA 23_24 ATT.SETEMBRO ( XBOX 360 RGH )", base + "FIFA%2023_24%20ATT.SETEMBRO%20%28%20XBOX%20360%20RGH%20%29.zip"},
		{"Pro Evolution Soccer 2023™ Patch Atualização Outubro 2023 ( XBOX 360 RGH )", base + "Pro%20Evolution%20Soccer%202023%E2%84%A2%20Patch%20Atualiza%C3%A7%C3%A3o%20Outubro%202023%20%28%20XBOX%20360%20RGH%20%29.zip"},
		{"FIFA 19 + ATUALIZAÇÃO ELENCO 2023_2024 ( XBOX 360 RGH )", base + "FIFA%2019%20%2B%20ATUALIZA%C3%87%C3%83O%20ELENCO%202023_2024%20%28%20XBOX%20360%20RGH%20%29.zip"},
		{"BOMBA PATCH 2025 ( XBOX 360 RGH )", base + "BOMBA%20PATCH%202025%20%28%20XBOX%20360%20RGH%20%29.zip"},
		{"ONFIRE 5.3 ATT. FEVEREIRO ( XBOX 360 RGH _ XPLOIT )", base + "ONFIRE%205.3%20ATT.%20FEVEREIRO%20%28%20XBOX%20360%20RGH%20_%20XPLOIT%20%29.zip"},
		{"Onfire 5.4 ATT. MAIO", base + "Onfire%205.4%20ATT.%20MAIO.zip"},
		{"PES 2018_2023 _ ATUALIZAÇÃO PATCH ONFIRE V4.2 MARÇO 2023", base + "PES%202018_2023%20_%20ATUALIZA%C3%87%C3%83O%20PATCH%20ONFIRE%20V4.2%20MAR%C3%87O%202023.zip"},
		{"PES 2026 - THE JOKER PATCH SETEMBRO 2025 (Xbox 360 RGH)", base + "PES%202026%20-%20THE%20JOKER%20PATCH%20SETEMBRO%202025%20%28Xbox%20360%20RGH%29.zip"},
		{"PES 2026 JANEIRO - SUPER BOMBA PATCH", base + "PES%202026%20JANEIRO%20-%20SUPER%20BOMBA%20PATCH.zip"},
		{"Pro Evolution Soccer 2018™ FL PATCH MARÇO 2025( XBOX 360 RGH )", base + "Pro%20Evolution%20Soccer%202018%E2%84%A2%20FL%20PATCH%20MAR%C3%87O%202025%28%20XBOX%20360%20RGH%20%29.zip"},
		{"Pro Evolution Soccer 2024™ ATT.FEVEREIRO _ MARÇO 24 ( XBOX 360 RGH )", base + "Pro%20Evolution%20Soccer%202024%E2%84%A2%20ATT.FEVEREIRO%20_%20MAR%C3%87O%2024%20%28%20XBOX%20360%20RGH%20%29.zip"},
		{"Pro Evolution Soccer 2024™ PATCH ONFIRE 4.8 OUTUBRO 2024 ( XBOX 360 RGH )", base + "Pro%20Evolution%20Soccer%202024%E2%84%A2%20PATCH%20ONFIRE%204.8%20OUTUBRO%202024%20%28%20XBOX%20360%20RGH%20%29.zip"},
		{"Pro Evolution Soccer 2025™ PATCH ARROW PATCH 10.1 FEVEREIRO 25 ( XBOX 360 RGH )", base + "Pro%20Evolution%20Soccer%202025%E2%84%A2%20PATCH%20ARROW%20PATCH%2010.1%20FEVEREIRO%2025%20%28%20XBOX%20360%20RGH%20%29.zip"},
		{"Pro Evolution Soccer 2025™ PATCH ATT. JANEIRO 2025 ( XBOX 360 RGH )", base + "Pro%20Evolution%20Soccer%202025%E2%84%A2%20PATCH%20ATT.%20JANEIRO%202025%20%28%20XBOX%20360%20RGH%20%29.zip"},
		{"Pro Evolution Soccer 2025™ PATCH THE JOKER V16 FEVEREIRO 25 ( XBOX 360 RGH )", base + "Pro%20Evolution%20Soccer%202025%E2%84%A2%20PATCH%20THE%20JOKER%20V16%20FEVEREIRO%2025%20%28%20XBOX%20360%20RGH%20%29.zip"},
	}

	validTitle := "FIFA 19 PT-BR"
	validURL := base + "FIFA%2019%20PT-BR.zip"
	if IsKnownIncompleteHuggingFaceURL(validURL) {
		t.Fatalf("playable soccer release %q should NOT be blocked", validURL)
	}

	games := make([]string, 0, len(badCases)+1)
	entries := make(map[string]models.IAGameEntry, len(badCases)+1)
	for _, tc := range badCases {
		if !IsKnownIncompleteHuggingFaceURL(tc.file) {
			t.Errorf("expected broken/patch-only release to be recognized as known bad: %s", tc.file)
		}
		games = append(games, tc.title)
		entries["xbox360\x00"+strings.ToLower(tc.title)] = models.IAGameEntry{
			CollectionID: "10.00 GiB",
			FileName:     tc.file,
		}
	}
	games = append(games, validTitle)
	entries["xbox360\x00"+strings.ToLower(validTitle)] = models.IAGameEntry{
		CollectionID: "7.10 GiB",
		FileName:     validURL,
	}

	cleanGames, cleanEntries, removed := sanitizeHuggingFaceCache("xbox360", games, entries)
	if removed != len(badCases) {
		t.Errorf("expected %d removed, got %d", len(badCases), removed)
	}
	if len(cleanGames) != 1 || cleanGames[0] != validTitle {
		t.Errorf("expected only %q to remain, got %v", validTitle, cleanGames)
	}
	if len(cleanEntries) != 1 {
		t.Errorf("expected only 1 cleanEntry, got %d", len(cleanEntries))
	}
}

func TestSanitizeAndBuildRejectIncompleteRiddickGODAndKeepZTM(t *testing.T) {
	const (
		brokenRiddickURL = "https://huggingface.co/datasets/luisluis123/xboxrghgames/resolve/main/Riddick%20-%20Assault%20on%20Dark%20Athena%20%28%20XBOX%20360%20RGH%20_%20XPLOIT%20%29.zip"
		ztmRiddickURL    = "https://archive.org/download/mx360gcxpt1-x360-ztm/Chronicles.of.Riddick.Assault.On.Dark.Athena.USA.X360-ZTM.rar"
	)

	if !IsKnownIncompleteHuggingFaceURL(brokenRiddickURL) {
		t.Fatalf("expected truncated Riddick GOD archive to be rejected as known bad")
	}
	if IsKnownIncompleteHuggingFaceURL(ztmRiddickURL) {
		t.Fatalf("complete ZTM Riddick XEX release must NOT be rejected")
	}

	games := []string{
		"Chronicles of Riddick Assault On Dark Athena",
		"Riddick - Assault on Dark Athena ( XBOX 360 RGH _ XPLOIT )",
	}
	entries := map[string]models.IAGameEntry{
		"xbox360\x00chronicles of riddick assault on dark athena":                {CollectionID: "6.18 GiB", FileName: ztmRiddickURL},
		"xbox360\x00riddick - assault on dark athena ( xbox 360 rgh _ xploit )": {CollectionID: "4.46 GiB", FileName: brokenRiddickURL},
	}

	cleanGames, cleanEntries, removed := sanitizeHuggingFaceCache("xbox360", games, entries)
	if removed != 1 {
		t.Fatalf("expected 1 removed, got %d", removed)
	}
	if len(cleanGames) != 1 || cleanGames[0] != "Chronicles of Riddick Assault On Dark Athena" {
		t.Fatalf("expected only ZTM Riddick to remain, got %v", cleanGames)
	}
	if len(cleanEntries) != 1 || cleanEntries["xbox360\x00chronicles of riddick assault on dark athena"].FileName != ztmRiddickURL {
		t.Fatalf("unexpected cleanEntries: %#v", cleanEntries)
	}

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`[
{"console":"Xbox 360 RGH","link":"` + brokenRiddickURL + `","path":"Riddick - Assault on Dark Athena ( XBOX 360 RGH _ XPLOIT ).zip","size":"4.46 GiB"},
{"console":"Xbox 360 RGH","link":"` + ztmRiddickURL + `","path":"Chronicles of Riddick Assault On Dark Athena.rar","size":"6.18 GiB"}
]`))
	}))
	defer server.Close()

	a := app.NewApp()
	a.ToolsDir = t.TempDir()
	if err := os.MkdirAll(filepath.Join(a.ToolsDir, "cache"), 0755); err != nil {
		t.Fatal(err)
	}
	service := &HuggingFaceService{App: a, IA: &IAService{App: a}, CatalogURL: server.URL}
	service.Build("xbox360")

	if got := a.IAGameCache["hf_xbox360"]; len(got) != 1 || got[0] != "Chronicles of Riddick Assault On Dark Athena" {
		t.Fatalf("Build kept broken Riddick release: %v", got)
	}
	for k, v := range a.GameEntryMap {
		if v.FileName == brokenRiddickURL {
			t.Fatalf("Build stored broken Riddick URL under %q", k)
		}
	}
}
