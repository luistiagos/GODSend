package cache

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"godsend/models"
)

// The versioned hf_*.json files are the seed a fresh install reads and what anyone
// opening the JSON sees. sanitizeHuggingFaceCache cleans them on load, but the three
// GTA V rows of the catalog (docs/modules/area-membros/bugs/2026-12-02-catalogo-xbox360-rgh-...)
// must not be in the files at all, and `gta 5` must point at the complete ZTM release.
const hfGTA5OnlyDisc2 = "https://huggingface.co/datasets/luistiagos/xbx/resolve/main/GTA%205%20%287.61%29.7z"

func TestShippedHuggingFaceCachesCarryNoBrokenGTA5Rows(t *testing.T) {
	files := []string{
		filepath.Join("..", "..", "..", "..", "cache", "hf_xbox360.json"),
		filepath.Join("..", "..", "..", "..", "cache", "hf_.json"),
		filepath.Join("..", "..", "..", "..", "cache", "hf_games.json"),
		filepath.Join("..", "..", "cache", "hf_xbox360.json"),
	}
	broken := []string{hfGTA5OnlyDisc2, hfGTA5OGOnlineSleepingDogs, hfGTA5PTBRSleepingDogsRoot}

	for _, file := range files {
		data, err := os.ReadFile(file)
		if err != nil {
			t.Fatalf("%s: %v", file, err)
		}
		var pc models.PlatformCache
		if err := json.Unmarshal(data, &pc); err != nil {
			t.Fatalf("%s: %v", file, err)
		}

		for key, entry := range pc.GameEntries {
			for _, url := range broken {
				if entry.FileName == url {
					t.Errorf("%s: row %q still serves %s", file, key, url)
				}
			}
			if isKnownIncompleteHuggingFaceURL(entry.FileName) && strings.Contains(strings.ToLower(key), "gta") {
				t.Errorf("%s: row %q points at a known incomplete GTA file %s", file, key, entry.FileName)
			}
		}

		for key, entry := range pc.GameEntries {
			if !strings.HasSuffix(key, "\x00gta 5") {
				continue
			}
			if !strings.Contains(entry.FileName, "Grand.Theft.Auto.5.EUR.X360-ZTM.rar") {
				t.Errorf("%s: %q must resolve to the complete ZTM release, got %s", file, key, entry.FileName)
			}
		}
	}
}
