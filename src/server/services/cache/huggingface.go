// huggingface.go — HuggingFace rom list fetching and caching.
package cache

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"godsend/app"
	"godsend/models"
)

// HuggingFaceService manages the HuggingFace game cache.
type HuggingFaceService struct {
	App        *app.App
	IA         *IAService
	CatalogURL string
}

type HFAPIItem struct {
	Console string `json:"console"`
	Link    string `json:"link"`
	Path    string `json:"path"`
	Size    string `json:"size"`
}

// Build fetches the game list from emuladores.pythonanywhere.com API and caches it.
func (s *HuggingFaceService) Build(platform string) {
	s.App.IACacheBuildMu.Lock()
	if s.App.IACacheBuilding["hf_"+platform] {
		s.App.IACacheBuildMu.Unlock()
		return
	}
	s.App.IACacheBuilding["hf_"+platform] = true
	s.App.IACacheBuildMu.Unlock()
	defer func() {
		s.App.IACacheBuildMu.Lock()
		s.App.IACacheBuilding["hf_"+platform] = false
		s.App.IACacheBuildMu.Unlock()
	}()

	s.IA.SetBuildState("hf_"+platform, "building", 0, 1)
	s.App.Logf("HUGGINGFACE CACHE: Building %s...", platform)

	client := &http.Client{Timeout: 30 * time.Second}
	catalogURL := s.CatalogURL
	if catalogURL == "" {
		catalogURL = "https://emuladores.pythonanywhere.com/api/rom/list?system=xbox360rgh&source_id=1"
	}
	resp, err := client.Get(catalogURL)
	if err != nil {
		s.IA.SetBuildState("hf_"+platform, "error", 0, 1)
		s.App.Logf("HUGGINGFACE CACHE ERROR: %v", err)
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode != 200 {
		s.IA.SetBuildState("hf_"+platform, "error", 0, 1)
		s.App.Logf("HUGGINGFACE CACHE ERROR: HTTP %d", resp.StatusCode)
		return
	}

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		s.IA.SetBuildState("hf_"+platform, "error", 0, 1)
		s.App.Logf("HUGGINGFACE CACHE ERROR: %v", err)
		return
	}

	var items []HFAPIItem
	if err := json.Unmarshal(body, &items); err != nil {
		s.IA.SetBuildState("hf_"+platform, "error", 0, 1)
		s.App.Logf("HUGGINGFACE CACHE ERROR: %v", err)
		return
	}

	var games []string
	entries := make(map[string]models.IAGameEntry)
	seen := make(map[string]bool)

	for _, item := range items {
		link := NormalizeHuggingFaceDownloadURL(item.Link)
		if !validHuggingFaceDownloadURL(link) {
			s.App.Logf("HUGGINGFACE CACHE: ignoring invalid item path=%q link=%q", item.Path, link)
			continue
		}
		if isKnownIncompleteHuggingFaceURL(link) {
			s.App.Logf("HUGGINGFACE CACHE: ignoring known incomplete release path=%q link=%q", item.Path, link)
			continue
		}
		name := item.Path
		for _, suffix := range []string{".7z", ".zip", ".rar", " 7z", " zip", " rar"} {
			if strings.HasSuffix(strings.ToLower(name), suffix) {
				name = name[:len(name)-len(suffix)]
				break
			}
		}
		name = strings.TrimSpace(name)
		if name == "" || models.IsDemoTitle(name) {
			continue
		}

		lower := strings.ToLower(name)
		seenKey := NormalizeTitleForMatching(name)
		if seenKey == "" {
			seenKey = lower
		}
		if !seen[seenKey] {
			seen[seenKey] = true
			games = append(games, name)
			entries["hf_"+platform+"\x00"+lower] = models.IAGameEntry{
				CollectionID: item.Size,
				FileName:     link,
			}
		}
	}
	// If grand theft auto 5 is available in full, ensure gta 5 points to it
	if fullGTA, ok := entries["hf_"+platform+"\x00grand theft auto 5"]; ok {
		if _, exists := entries["hf_"+platform+"\x00gta 5"]; !exists {
			entries["hf_"+platform+"\x00gta 5"] = fullGTA
			games = append(games, "GTA 5")
		}
	}
	if len(games) == 0 {
		s.IA.preserveExistingCache("hf_"+platform, "HUGGINGFACE", fmt.Errorf("rebuild returned no valid downloadable games"))
		return
	}

	sort.Strings(games)
	s.IA.replaceMemoryCache("hf_"+platform, games, entries)
	s.IA.SaveCacheToDisk("hf_"+platform, games, entries)
	s.IA.SetBuildState("hf_"+platform, "ready", 1, 1)
	s.App.Logf("HUGGINGFACE CACHE: Complete — %d games", len(games))
}

// knownBadHuggingFaceFiles are catalog releases, by lowercased file name, that cannot deliver
// the game they are listed as. Each was opened header by header (see the GTA V bug of 2026-10-15).
var knownBadHuggingFaceFiles = map[string]bool{
	// Only the playable Disc 2: the install packages it needs to boot are missing.
	"gta 5 (7.61).7z": true,
	// A Sleeping Dogs PT-BR rar with no Grand Theft Auto V file in it.
	"grand theft auto v™ og online + dlc full ( xbox 360 rgh ).zip": true,
	// Sleeping Dogs' default.xex sits at the root, so the XEX path installs Sleeping Dogs as GTA V.
	"gta 5 pt-br + dlc + tu + save 100 % .god ( xbox 360 rgh ).zip": true,
	// A Sleeping Dogs PT-BR rar nested inside sdfasdasdfas.rar: does not deliver Bomba Patch.
	"bomba patch 2023 para o pes 17 - att.agosto ( xbox 360 rgh ).zip": true,
	// A Sleeping Dogs PT-BR rar nested inside sdfasdasdfas.rar: does not deliver PES 2018.
	"pes 2018™ patch atualização dezembro 2023 ( xbox 360 rgh ).zip": true,
	// Same nested sdfasdasdfas.rar payload (4.98 GiB) that does not deliver FIFA/PES.
	"fifa 23_24 att.setembro ( xbox 360 rgh ).zip":                                true,
	"pro evolution soccer 2023™ patch atualização outubro 2023 ( xbox 360 rgh ).zip": true,
	// Save/squad CON files only (7.26 MiB) with no executable or base game.
	"fifa 19 + atualização elenco 2023_2024 ( xbox 360 rgh ).zip": true,
	// Patch-only Content/CPK/Trainer/Save packages without a playable base game (no default.xex / GOD 00007000).
	"bomba patch 2025 ( xbox 360 rgh ).zip":                                                true,
	"onfire 5.3 att. fevereiro ( xbox 360 rgh _ xploit ).zip":                              true,
	"onfire 5.4 att. maio.zip":                                                             true,
	"pes 2018_2023 _ atualização patch onfire v4.2 março 2023.zip":                         true,
	"pes 2026 - the joker patch setembro 2025 (xbox 360 rgh).zip":                          true,
	"pes 2026 janeiro - super bomba patch.zip":                                             true,
	"pro evolution soccer 2018™ fl patch março 2025( xbox 360 rgh ).zip":                   true,
	"pro evolution soccer 2024™ att.fevereiro _ março 24 ( xbox 360 rgh ).zip":             true,
	"pro evolution soccer 2024™ patch onfire 4.8 outubro 2024 ( xbox 360 rgh ).zip":        true,
	"pro evolution soccer 2025™ patch arrow patch 10.1 fevereiro 25 ( xbox 360 rgh ).zip":  true,
	"pro evolution soccer 2025™ patch att. janeiro 2025 ( xbox 360 rgh ).zip":              true,
	"pro evolution soccer 2025™ patch the joker v16 fevereiro 25 ( xbox 360 rgh ).zip":     true,
	// XeLL ELF homebrew (xenon.elf / "Método Shell"): no Xbox 360 dashboard executable (.xex).
	"emulador nintendo ¨n64 mupen &quot; método shell&quot; ( xbox 360 rgh ).zip": true,
	"emulador nintendo ¨n64 mupen \" método shell\" ( xbox 360 rgh ).zip":         true,
	"emulador nintendo ¨n64 mupen &quot; metodo shell&quot; ( xbox 360 rgh ).zip": true,
	"emulador nintendo ¨n64 mupen \" metodo shell\" ( xbox 360 rgh ).zip":         true,
	// Truncated GOD archive: only Data0013..Data0042 under 494707EE/00007000/6A242E391341CE1AA669.data/,
	// missing the GOD header file and Data0000..Data0012 (complete ZTM XEX release remains in catalog).
	"riddick - assault on dark athena ( xbox 360 rgh _ xploit ).zip": true,
}

// IsKnownIncompleteHuggingFaceURL reports whether raw points to a known corrupt or incompatible archive.
func IsKnownIncompleteHuggingFaceURL(raw string) bool {
	return isKnownIncompleteHuggingFaceURL(raw)
}

func isKnownIncompleteHuggingFaceURL(raw string) bool {
	name := raw[strings.LastIndex(raw, "/")+1:]
	if unescaped, err := url.PathUnescape(name); err == nil {
		name = unescaped
	}
	return knownBadHuggingFaceFiles[strings.ToLower(name)]
}

func validHuggingFaceDownloadURL(raw string) bool {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return false
	}
	switch strings.ToLower(filepath.Ext(parsed.Path)) {
	case ".zip", ".rar", ".7z":
		return true
	default:
		return false
	}
}

func sanitizeHuggingFaceCache(platform string, games []string, entries map[string]models.IAGameEntry) ([]string, map[string]models.IAGameEntry, int) {
	prefix := platform + "\x00"
	cleanEntries := make(map[string]models.IAGameEntry, len(entries))
	for key, entry := range entries {
		fileName := NormalizeHuggingFaceDownloadURL(entry.FileName)
		if strings.HasPrefix(key, prefix) && validHuggingFaceDownloadURL(fileName) && !isKnownIncompleteHuggingFaceURL(fileName) {
			cleanEntries[key] = models.IAGameEntry{CollectionID: entry.CollectionID, FileName: fileName}
		}
	}
	if fullGTA, ok := cleanEntries[prefix+"grand theft auto 5"]; ok {
		if _, exists := cleanEntries[prefix+"gta 5"]; !exists {
			cleanEntries[prefix+"gta 5"] = fullGTA
		}
	}
	cleanGames := make([]string, 0, len(games))
	seen := make(map[string]struct{}, len(games))
	for _, game := range games {
		key := prefix + strings.ToLower(strings.TrimSpace(game))
		if _, ok := cleanEntries[key]; !ok {
			continue
		}
		normalized := NormalizeTitleForMatching(game)
		if _, duplicate := seen[normalized]; duplicate {
			continue
		}
		seen[normalized] = struct{}{}
		cleanGames = append(cleanGames, game)
	}
	return cleanGames, cleanEntries, len(games) - len(cleanGames)
}

func HasHuggingFaceCatalog(a *app.App, platform string) bool {
	prefix := "hf_" + platform + "\x00"
	a.GameEntryMapMu.RLock()
	defer a.GameEntryMapMu.RUnlock()
	for k := range a.GameEntryMap {
		if strings.HasPrefix(k, prefix) {
			return true
		}
	}
	return false
}

func FindHuggingFaceEntry(a *app.App, gameName, platform string) (models.IAGameEntry, bool) {
	prefix := "hf_" + platform + "\x00"
	exactKey := prefix + strings.ToLower(strings.TrimSpace(gameName))

	a.GameEntryMapMu.RLock()
	defer a.GameEntryMapMu.RUnlock()

	if entry, ok := a.GameEntryMap[exactKey]; ok {
		entry.FileName = NormalizeHuggingFaceDownloadURL(entry.FileName)
		return entry, true
	}
	var bestEntry models.IAGameEntry
	bestKey := ""
	bestScore := -1
	for k, entry := range a.GameEntryMap {
		if !strings.HasPrefix(k, prefix) {
			continue
		}
		name := k[len(prefix):]
		score := titleMatchScore(name, gameName)
		if score > bestScore || (score == bestScore && score >= 0 && name < bestKey) {
			bestEntry = entry
			bestKey = name
			bestScore = score
		}
	}
	if bestScore >= 0 {
		bestEntry.FileName = NormalizeHuggingFaceDownloadURL(bestEntry.FileName)
		return bestEntry, true
	}
	return models.IAGameEntry{}, false
}
