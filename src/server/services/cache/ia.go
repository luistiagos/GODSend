// ia.go — Internet Archive cache persistence, build, and lookup.
package cache

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync/atomic"
	"time"

	"godsend/app"
	"godsend/infrastructure/telemetry"
	"godsend/models"
)

// reportTelemetry is telemetry.Report; tests swap it so nothing reaches the
// production endpoint.
var reportTelemetry = telemetry.Report

// errIACollectionGone marks a collection id archive.org no longer serves:
// /metadata/<id> answers 404, or 200 with `{}` (no "files"). Retrying it is
// pointless and it is a configuration problem worth its own telemetry error.
var errIACollectionGone = errors.New("HTTP 404")

// iaMetadataBaseURL is overridden in tests.
var iaMetadataBaseURL = "https://archive.org/metadata/"

// IAService manages the Internet Archive game cache.
type IAService struct {
	App *app.App

	// FetchCollectionEntriesFn is an optional test hook for cache rebuilds.
	FetchCollectionEntriesFn func(string) ([]models.IAGameEntry, error)
}

// ==========================================
// CACHE — DISK PERSISTENCE
// ==========================================

func (s *IAService) cacheFilePath(platform string) string {
	return filepath.Join(s.App.ToolsDir, "cache", platform+".json")
}

func (s *IAService) SaveCacheToDisk(platform string, games []string, entries map[string]models.IAGameEntry) {
	s.saveCacheToDisk(platform, games, entries, nil, nil)
}

// saveCacheToDisk also records the collection list the cache was built from,
// so the next start knows it without asking archive.org, and which of those
// were discovered empty (see models.PlatformCache.EmptyCollections).
func (s *IAService) saveCacheToDisk(platform string, games []string, entries map[string]models.IAGameEntry, collections, empty []string) {
	pc := models.PlatformCache{
		Games:            games,
		GameEntries:      entries,
		BuildTime:        time.Now(),
		Collections:      collections,
		EmptyCollections: empty,
	}
	data, err := json.MarshalIndent(pc, "", "  ")
	if err != nil {
		s.App.Logf("CACHE SAVE ERROR %s: %v", platform, err)
		return
	}
	if err := os.WriteFile(s.cacheFilePath(platform), data, 0644); err != nil {
		s.App.Logf("CACHE SAVE ERROR %s: %v", platform, err)
		return
	}
	s.App.Logf("CACHE: Saved %s (%d games) to disk", platform, len(games))
}

// LoadCacheFromDisk returns true if a usable cache was loaded and still matches
// the platform's collection list (the discovered one saved with the cache, or
// app.IACollections). When the IA renames collections, entries of the retired
// ones are dropped (their URLs 404), the rest is loaded so the catalog is not
// empty, and false is returned so the caller rebuilds — unless a rebuild over
// the same list already failed less than IARebuildRetryInterval ago, so a
// collection that stays down does not cost a full rebuild on every start.
func (s *IAService) LoadCacheFromDisk(platform string) bool {
	data, err := os.ReadFile(s.cacheFilePath(platform))
	if err != nil {
		return false
	}
	var pc models.PlatformCache
	if err := json.Unmarshal(data, &pc); err != nil {
		return false
	}
	if len(pc.Games) == 0 {
		return false
	}
	if strings.HasPrefix(platform, "hf_") {
		var removed int
		pc.Games, pc.GameEntries, removed = sanitizeHuggingFaceCache(platform, pc.Games, pc.GameEntries)
		if len(pc.Games) == 0 {
			return false
		}
		if removed > 0 {
			s.App.Logf("HUGGINGFACE CACHE: removed %d invalid packaged item(s)", removed)
		}
	}

	current := true
	if configured, ok := app.IACollections[platform]; ok && !strings.HasPrefix(platform, "hf_") {
		colls := configured
		if _, discovers := iaDiscoveryPrefixes[platform]; discovers && len(pc.Collections) > 0 {
			colls = pc.Collections
			s.setCollections(platform, colls)
		}
		covered := make(map[string]bool, len(colls))
		for _, c := range colls {
			covered[c] = false
		}
		for _, c := range pc.EmptyCollections {
			if _, inList := covered[c]; inList && !isConfiguredCollection(platform, c) {
				covered[c] = true
			}
		}
		retired := 0
		for key, e := range pc.GameEntries {
			if _, configured := covered[e.CollectionID]; !configured {
				delete(pc.GameEntries, key)
				retired++
				continue
			}
			covered[e.CollectionID] = true
		}
		if retired > 0 {
			games := pc.Games[:0]
			for _, g := range pc.Games {
				if _, ok := pc.GameEntries[strings.ToLower(g)]; ok {
					games = append(games, g)
				}
			}
			pc.Games = games
		}
		var missing []string
		for _, c := range colls {
			if !covered[c] {
				missing = append(missing, c)
			}
		}
		if retired > 0 || len(missing) > 0 {
			if attempt, recent := s.recentIncompleteBuild(platform); recent && sameCollections(attempt.Collections, colls) {
				s.App.Logf("CACHE [%s]: disk cache is incomplete (%d retired entries dropped, %d collection(s) missing: %s); the rebuild at %s failed on the same list, next attempt after %s",
					platform, retired, len(missing), strings.Join(missing, ", "),
					attempt.At.Format(time.RFC3339), attempt.At.Add(IARebuildRetryInterval).Format(time.RFC3339))
			} else {
				current = false
				s.App.Logf("CACHE [%s]: disk cache is stale (%d entries from retired collections dropped, %d configured collection(s) missing: %s); rebuilding",
					platform, retired, len(missing), strings.Join(missing, ", "))
			}
		}
		if len(pc.Games) == 0 {
			return false
		}
	}

	s.replaceMemoryCache(platform, pc.Games, pc.GameEntries)

	s.SetBuildState(platform, "ready", int32(len(pc.Games)), int32(len(pc.Games)))
	return current
}

func (s *IAService) replaceMemoryCache(platform string, games []string, entries map[string]models.IAGameEntry) {
	s.App.IAGameCacheMu.Lock()
	s.App.IAGameCache[platform] = games
	s.App.IAGameCacheMu.Unlock()

	s.App.GameEntryMapMu.Lock()
	if strings.HasPrefix(platform, "hf_") {
		prefix := platform + "\x00"
		for key := range s.App.GameEntryMap {
			if strings.HasPrefix(key, prefix) {
				delete(s.App.GameEntryMap, key)
			}
		}
	} else {
		if s.App.IAPlatformEntries == nil {
			s.App.IAPlatformEntries = make(map[string]map[string]models.IAGameEntry)
		}
		platEntries := make(map[string]models.IAGameEntry, len(entries))
		for key, entry := range entries {
			platEntries[key] = entry
		}
		s.App.IAPlatformEntries[platform] = platEntries

		// Ownership covers the configured list, the list in use before this
		// call and the platform's Redump pattern: when a collection is renamed
		// the entries of the retired id must go too.
		collections := make(map[string]struct{})
		for _, collectionID := range app.IACollections[platform] {
			collections[collectionID] = struct{}{}
		}
		if inUse, ok := s.CollectionsFor(platform); ok {
			for _, collectionID := range inUse {
				collections[collectionID] = struct{}{}
			}
		}
		prefix := iaDiscoveryPrefixes[platform]
		for key, entry := range s.App.GameEntryMap {
			_, owned := collections[entry.CollectionID]
			if !owned && prefix != "" {
				_, owned = iaCollectionLetter(prefix, entry.CollectionID)
			}
			if owned {
				delete(s.App.GameEntryMap, key)
			}
		}
	}
	for key, entry := range entries {
		s.App.GameEntryMap[key] = entry
	}
	s.App.GameEntryMapMu.Unlock()
}

func (s *IAService) preserveExistingCache(platform, provider string, cause error) {
	s.App.IAGameCacheMu.RLock()
	existing := len(s.App.IAGameCache[platform])
	s.App.IAGameCacheMu.RUnlock()
	if existing > 0 {
		s.App.Logf("%s CACHE ERROR [%s]: %v; preserving %d cached games", provider, platform, cause, existing)
		s.SetBuildState(platform, "ready", int32(existing), int32(existing))
		return
	}
	s.App.Logf("%s CACHE ERROR [%s]: %v; no previous cache is available", provider, platform, cause)
	s.SetBuildState(platform, "error", 0, 1)
}

// ==========================================
// CACHE — BUILD PROGRESS
// ==========================================

func (s *IAService) GetBuildState(platform string) *models.BuildState {
	s.App.BuildStatesMu.Lock()
	st, ok := s.App.BuildStates[platform]
	if !ok {
		st = &models.BuildState{State: "idle"}
		s.App.BuildStates[platform] = st
	}
	s.App.BuildStatesMu.Unlock()
	return st
}

func (s *IAService) SetBuildState(platform, state string, loaded, total int32) {
	st := s.GetBuildState(platform)
	atomic.StoreInt32(&st.Loaded, loaded)
	atomic.StoreInt32(&st.Total, total)
	s.App.BuildStatesMu.Lock()
	st.State = state
	s.App.BuildStatesMu.Unlock()
}

// ==========================================
// CACHE — BUILD (PARALLEL FETCH)
// ==========================================

// iaMetaResponse is the top-level shape of https://archive.org/metadata/<id>
type iaMetaResponse struct {
	Files []struct {
		Name   string `json:"name"`
		Source string `json:"source"`
		Format string `json:"format"`
	} `json:"files"`
}

// archiveExts lists the file extensions we treat as downloadable game archives.
var archiveExts = map[string]bool{".zip": true, ".rar": true, ".7z": true}

// IAFetchSem is a global semaphore capping simultaneous archive.org metadata
// requests across ALL platform cache builds.
var IAFetchSem = make(chan struct{}, 6)

const (
	MaxIARetries  = 4
	IABaseTimeout = 60 * time.Second
)

// IARetryBackoff is the wait before each retry attempt (index 0 = first retry).
var IARetryBackoff = []time.Duration{3 * time.Second, 8 * time.Second, 20 * time.Second, 40 * time.Second}

// DoIAMetaFetch performs one HTTP GET of the IA metadata API and returns parsed entries.
func (s *IAService) DoIAMetaFetch(collectionID string) ([]models.IAGameEntry, error) {
	IAFetchSem <- struct{}{} // acquire slot
	defer func() { <-IAFetchSem }()

	apiURL := iaMetadataBaseURL + collectionID
	client := &http.Client{Timeout: IABaseTimeout}
	req, _ := http.NewRequest("GET", apiURL, nil)
	s.App.ApplyArchiveOrgHeaders(req)

	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", collectionID, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return nil, fmt.Errorf("%s: %w", collectionID, errIACollectionGone)
	}
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("%s: HTTP %d", collectionID, resp.StatusCode)
	}

	var meta iaMetaResponse
	if err := json.NewDecoder(resp.Body).Decode(&meta); err != nil {
		return nil, fmt.Errorf("%s: JSON decode: %w", collectionID, err)
	}
	if len(meta.Files) == 0 {
		// archive.org answers 200 `{}` for an id that does not exist.
		return nil, fmt.Errorf("%s: metadata sem files (200 {}): %w", collectionID, errIACollectionGone)
	}

	var entries []models.IAGameEntry
	for _, f := range meta.Files {
		if f.Source != "original" {
			continue
		}
		ext := strings.ToLower(filepath.Ext(f.Name))
		if !archiveExts[ext] {
			continue
		}
		entries = append(entries, models.IAGameEntry{
			CollectionID: collectionID,
			FileName:     f.Name,
		})
	}
	return entries, nil
}

// FetchIACollectionEntries wraps DoIAMetaFetch with exponential-backoff retries.
func (s *IAService) FetchIACollectionEntries(collectionID string) ([]models.IAGameEntry, error) {
	if s.FetchCollectionEntriesFn != nil {
		return s.FetchCollectionEntriesFn(collectionID)
	}
	entries, err := s.DoIAMetaFetch(collectionID)
	if err == nil || errors.Is(err, errIACollectionGone) {
		return entries, err
	}
	for attempt := 0; attempt < len(IARetryBackoff); attempt++ {
		wait := IARetryBackoff[attempt]
		s.App.Logf("CACHE RETRY [%s] attempt %d/%d in %v: %v",
			collectionID, attempt+1, MaxIARetries-1, wait, err)
		time.Sleep(wait)
		entries, err = s.DoIAMetaFetch(collectionID)
		if err == nil {
			return entries, nil
		}
	}
	return nil, fmt.Errorf("%s: gave up after %d attempts: %w", collectionID, MaxIARetries, err)
}

// Build fetches all collections for a platform in parallel (capped by the
// global semaphore) so archive.org isn't overwhelmed. Redump-style platforms
// first ask archive.org which collections exist (discoverIACollections).
//
// The rebuild is partial, not all-or-nothing: collections that answered are
// published; one that failed with a transient error keeps its previous entries;
// one that is gone (404, `{}`, no archives) loses them, since their URLs no
// longer download. An incomplete rebuild is recorded so startup does not
// repeat it before IARebuildRetryInterval.
func (s *IAService) Build(platform string) {
	s.build(platform, nil)
}

// build uses colls when given (RebuildIfCollectionsChanged already discovered
// them), otherwise collectionsToBuild.
func (s *IAService) build(platform string, colls []string) {
	s.App.IACacheBuildMu.Lock()
	if s.App.IACacheBuilding[platform] {
		s.App.IACacheBuildMu.Unlock()
		return
	}
	s.App.IACacheBuilding[platform] = true
	s.App.IACacheBuildMu.Unlock()

	defer func() {
		s.App.IACacheBuildMu.Lock()
		s.App.IACacheBuilding[platform] = false
		s.App.IACacheBuildMu.Unlock()
	}()

	if _, ok := app.IACollections[platform]; !ok {
		return
	}
	if colls == nil {
		colls = s.collectionsToBuild(platform)
	}

	total := int32(len(colls))
	s.SetBuildState(platform, "building", 0, total)
	s.App.Logf("CACHE: Building %s — %d collections...", platform, total)

	type result struct {
		entries      []models.IAGameEntry
		collectionID string
		err          error
	}
	ch := make(chan result, len(colls))

	for _, coll := range colls {
		go func(c string) {
			entries, err := s.FetchIACollectionEntries(c)
			ch <- result{entries, c, err}
		}(coll)
	}

	var loaded int32
	results := make([]result, 0, len(colls))
	for range colls {
		r := <-ch
		loaded++
		s.SetBuildState(platform, "building", loaded, total)
		results = append(results, r)
	}
	// Deterministic order, with "_x_partN" before "_x": while the IA splits a
	// letter both ids exist with the same titles, and the part is the one that
	// stays.
	sort.Slice(results, func(i, j int) bool { return results[i].collectionID > results[j].collectionID })

	newEntries := map[string]models.IAGameEntry{}
	var allGames []string
	var failedCollections, transientCollections, emptyCollections []string

	for _, r := range results {
		if r.err != nil {
			s.App.Logf("CACHE WARN [%s]: %v", platform, r.err)
			failedCollections = append(failedCollections, r.collectionID)
			if errors.Is(r.err, errIACollectionGone) {
				s.reportGoneCollection(platform, r.collectionID, r.err.Error())
			} else {
				transientCollections = append(transientCollections, r.collectionID)
			}
			continue
		}
		if len(r.entries) == 0 {
			// Only discovery brought it (e.g. microsoft_xbox360_r_part1, whose
			// one .zip the IA deleted): nothing was lost, so no failure and no
			// alert; the letter still comes from the configured collection.
			if !isConfiguredCollection(platform, r.collectionID) {
				s.App.Logf("CACHE [%s]: %s (discovered) has no downloadable archives; skipped", platform, r.collectionID)
				emptyCollections = append(emptyCollections, r.collectionID)
				continue
			}
			s.App.Logf("CACHE WARN [%s]: %s returned no downloadable archives", platform, r.collectionID)
			failedCollections = append(failedCollections, r.collectionID)
			s.reportGoneCollection(platform, r.collectionID, "no downloadable archives")
			continue
		}
		for _, e := range r.entries {
			ext := filepath.Ext(e.FileName)
			name := strings.TrimSuffix(e.FileName, ext)
			if models.IsDemoTitle(name) {
				continue
			}
			lower := strings.ToLower(name)
			if _, dup := newEntries[lower]; dup {
				continue
			}
			newEntries[lower] = e
			allGames = append(allGames, name)
		}
		s.App.Logf("CACHE [%s]: %s (%d files)", platform, r.collectionID, len(r.entries))
	}

	// A collection that failed transiently keeps what the cache had for it.
	kept := 0
	if len(transientCollections) > 0 {
		keep := make(map[string]struct{}, len(transientCollections))
		for _, c := range transientCollections {
			keep[c] = struct{}{}
		}
		s.App.GameEntryMapMu.RLock()
		prevEntries := s.App.IAPlatformEntries[platform]
		if len(prevEntries) == 0 {
			prevEntries = s.App.GameEntryMap
		}
		for key, e := range prevEntries {
			if _, ok := keep[e.CollectionID]; !ok {
				continue
			}
			if _, dup := newEntries[key]; dup {
				continue
			}
			newEntries[key] = e
			allGames = append(allGames, strings.TrimSuffix(e.FileName, filepath.Ext(e.FileName)))
			kept++
		}
		s.App.GameEntryMapMu.RUnlock()
	}

	if len(allGames) == 0 {
		s.recordIncompleteBuild(platform, colls, failedCollections)
		cause := fmt.Errorf("rebuild returned no games")
		if len(failedCollections) > 0 {
			cause = fmt.Errorf("rebuild failed: %d/%d collection(s) failed (%s)", len(failedCollections), len(colls), strings.Join(failedCollections, ", "))
		}
		s.preserveExistingCache(platform, "INTERNET ARCHIVE", cause)
		return
	}

	sort.Strings(allGames)
	s.replaceMemoryCache(platform, allGames, newEntries) // before setCollections: ownership needs the old list
	var persisted, persistedEmpty []string
	if _, discovers := iaDiscoveryPrefixes[platform]; discovers {
		persisted = colls
		sort.Strings(emptyCollections)
		persistedEmpty = emptyCollections
		s.setCollections(platform, colls)
	}
	s.saveCacheToDisk(platform, allGames, newEntries, persisted, persistedEmpty)
	s.SetBuildState(platform, "ready", total, total)

	if len(failedCollections) > 0 {
		s.recordIncompleteBuild(platform, colls, failedCollections)
		s.App.Logf("CACHE: %s published partially — %d games; %d/%d collection(s) failed (%s), %d entries kept from the previous cache",
			platform, len(allGames), len(failedCollections), len(colls), strings.Join(failedCollections, ", "), kept)
		return
	}
	s.clearIncompleteBuild(platform)
	s.App.Logf("CACHE: %s complete — %d games", platform, len(allGames))
}

// isConfiguredCollection reports whether collectionID is in the shipped
// app.IACollections list (as opposed to one only discovery found).
func isConfiguredCollection(platform, collectionID string) bool {
	for _, c := range app.IACollections[platform] {
		if c == collectionID {
			return true
		}
	}
	return false
}

// reportGoneCollection sends one telemetry error per dead collection. The
// message is stable per collection so the session dedup in telemetry.Report
// and the panel group it, instead of one "not found" per title.
func (s *IAService) reportGoneCollection(platform, collectionID, reason string) {
	reportTelemetry("cache", "ia.go", "Build",
		fmt.Sprintf("Coleção IA sumiu: %s (%s): %s", collectionID, platform, reason),
		"", nil, false)
}

// ==========================================
// CACHE — LOOKUP
// ==========================================

var iaPlatformCheckOrder = []string{"xbox360", "xbox", "digital", "xbla", "dlc", "xblig", "games"}

// PlatformForCollection derives the IA platform key that owns collectionID
// ("xbox360", "xbox", "digital", "xbla", "dlc", "xblig", "games"), or "" when
// collectionID does not belong to any known collection (e.g. synthetic test ids).
func PlatformForCollection(collectionID string) string {
	return (*IAService)(nil).PlatformForCollection(collectionID)
}

// PlatformForCollection derives the IA platform key that owns collectionID,
// consulting both discovered effective collections and app.IACollections.
func (s *IAService) PlatformForCollection(collectionID string) string {
	collectionID = strings.TrimSpace(collectionID)
	if collectionID == "" {
		return ""
	}
	if _, ok := iaCollectionLetter(iaDiscoveryPrefixes["xbox360"], collectionID); ok {
		return "xbox360"
	}
	if _, ok := iaCollectionLetter(iaDiscoveryPrefixes["xbox"], collectionID); ok {
		return "xbox"
	}
	if strings.HasPrefix(collectionID, "microsoft_xbox360_digital_") {
		return "digital"
	}
	if s != nil && s.App != nil {
		s.App.IAEffectiveCollectionsMu.RLock()
		for _, plat := range iaPlatformCheckOrder {
			for _, c := range s.App.IAEffectiveCollections[plat] {
				if c == collectionID {
					s.App.IAEffectiveCollectionsMu.RUnlock()
					return plat
				}
			}
		}
		for plat, colls := range s.App.IAEffectiveCollections {
			for _, c := range colls {
				if c == collectionID {
					s.App.IAEffectiveCollectionsMu.RUnlock()
					return plat
				}
			}
		}
		s.App.IAEffectiveCollectionsMu.RUnlock()
	}
	seen := make(map[string]struct{}, len(iaPlatformCheckOrder))
	for _, plat := range iaPlatformCheckOrder {
		seen[plat] = struct{}{}
		for _, c := range app.IACollections[plat] {
			if c == collectionID {
				return plat
			}
		}
	}
	var extra []string
	for plat := range app.IACollections {
		if _, ok := seen[plat]; !ok {
			extra = append(extra, plat)
		}
	}
	sort.Strings(extra)
	for _, plat := range extra {
		for _, c := range app.IACollections[plat] {
			if c == collectionID {
				return plat
			}
		}
	}
	return ""
}

// PlatformForEntry returns the platform key that owns entry, derived from its
// CollectionID.
func (s *IAService) PlatformForEntry(entry models.IAGameEntry) string {
	return s.PlatformForCollection(entry.CollectionID)
}

func extractFilenameTagGroups(fileName string) []string {
	var groups []string
	runes := []rune(fileName)
	for i := 0; i < len(runes); i++ {
		open := runes[i]
		if open != '(' && open != '[' {
			continue
		}
		closeCh := ')'
		if open == '[' {
			closeCh = ']'
		}
		for j := i + 1; j < len(runes); j++ {
			if runes[j] == closeCh {
				g := strings.ToLower(strings.TrimSpace(string(runes[i+1 : j])))
				if g != "" {
					groups = append(groups, g)
				}
				i = j
				break
			}
		}
	}
	return groups
}

// isDigitalAddonOrTUFile reports whether a filename inside the mixed No-Intro
// "digital" collection is an add-on, DLC, or Title Update rather than a game.
func isDigitalAddonOrTUFile(fileName string) bool {
	for _, g := range extractFilenameTagGroups(fileName) {
		switch g {
		case "addon", "addon for xbla", "dlc", "title update":
			return true
		}
		if strings.HasPrefix(g, "title update") {
			return true
		}
	}
	return false
}

// isDigitalNonGameFile reports whether a filename inside the mixed No-Intro
// "digital" collection is not a standalone playable game (DLC, addon, title
// update, video trailer, theme, avatar item, app, demo/beta).
func isDigitalNonGameFile(fileName string) bool {
	if isDigitalAddonOrTUFile(fileName) {
		return true
	}
	for _, g := range extractFilenameTagGroups(fileName) {
		switch g {
		case "video", "video trailer", "theme", "gamer picture", "avatar", "app", "demo", "trial", "beta", "pre-beta", "multiplayer pre-beta", "dev kit dump":
			return true
		}
	}
	return false
}

type iaSearchTier struct {
	platforms     []string
	allowUntyped  bool
	filterDigital string // "": any, "playable": !isDigitalNonGameFile, "addon": isDigitalAddonOrTUFile
}

// iaSearchTiers defines the ordered platform lookup tiers for an IA request.
// The requested platform always comes first. Playable Xbox 360 game requests
// may fall back to "games" and playable digital titles (XBLA/GOD/XBLIG), but
// NEVER to "dlc" or Original Xbox ("xbox"), which cannot satisfy a 360 game.
func iaSearchTiers(platform string) []iaSearchTier {
	switch platform {
	case "xbox360":
		return []iaSearchTier{
			{platforms: []string{"xbox360"}, allowUntyped: true},
			{platforms: []string{"games"}},
			{platforms: []string{"digital", "xbla", "xblig"}, filterDigital: "playable"},
		}
	case "xbox":
		return []iaSearchTier{
			{platforms: []string{"xbox"}, allowUntyped: true},
		}
	case "games":
		return []iaSearchTier{
			{platforms: []string{"games"}, allowUntyped: true},
			{platforms: []string{"xbox360"}},
			{platforms: []string{"digital", "xbla", "xblig"}, filterDigital: "playable"},
		}
	case "xbla":
		return []iaSearchTier{
			{platforms: []string{"xbla"}, allowUntyped: true},
			{platforms: []string{"digital"}, filterDigital: "playable"},
		}
	case "xblig":
		return []iaSearchTier{
			{platforms: []string{"xblig"}, allowUntyped: true},
			{platforms: []string{"digital"}, filterDigital: "playable"},
		}
	case "digital":
		return []iaSearchTier{
			{platforms: []string{"digital"}, allowUntyped: true},
			{platforms: []string{"xbla", "xblig", "dlc"}},
		}
	case "dlc":
		return []iaSearchTier{
			{platforms: []string{"dlc"}, allowUntyped: true},
			{platforms: []string{"digital"}, filterDigital: "addon"},
		}
	default:
		if platform == "" {
			return []iaSearchTier{{allowUntyped: true}}
		}
		return []iaSearchTier{{platforms: []string{platform}, allowUntyped: true}}
	}
}

func (s *IAService) searchTierInMemory(gameName, lower string, tier iaSearchTier) (models.IAGameEntry, bool) {
	tierRank := make(map[string]int, len(tier.platforms))
	for idx, p := range tier.platforms {
		tierRank[p] = idx
	}
	accept := func(entryPlatform string, e models.IAGameEntry) (int, bool) {
		if entryPlatform == "" {
			if !tier.allowUntyped {
				return 0, false
			}
			return len(tier.platforms), true
		}
		rank, ok := tierRank[entryPlatform]
		if !ok {
			return 0, false
		}
		if entryPlatform == "digital" {
			switch tier.filterDigital {
			case "playable":
				if isDigitalNonGameFile(e.FileName) {
					return 0, false
				}
			case "addon":
				if !isDigitalAddonOrTUFile(e.FileName) {
					return 0, false
				}
			}
		}
		return rank, true
	}

	s.App.GameEntryMapMu.RLock()
	defer s.App.GameEntryMapMu.RUnlock()

	collPlat := make(map[string]string, 64)
	platformOf := func(collectionID string) string {
		if p, ok := collPlat[collectionID]; ok {
			return p
		}
		p := s.PlatformForCollection(collectionID)
		collPlat[collectionID] = p
		return p
	}

	// 1. Exact key match inside the tier's per-platform caches first (no cross-platform collision).
	for _, p := range tier.platforms {
		if platMap, ok := s.App.IAPlatformEntries[p]; ok {
			if e, hit := platMap[lower]; hit {
				if _, ok := accept(p, e); ok {
					return e, true
				}
			}
		}
	}
	// 2. Exact key match in flat GameEntryMap (covers callers/tests seeding GameEntryMap directly).
	if e, hit := s.App.GameEntryMap[lower]; hit {
		if _, ok := accept(platformOf(e.CollectionID), e); ok {
			return e, true
		}
	}

	// 3. Fuzzy matching inside the tier.
	var bestEntry models.IAGameEntry
	bestKey := ""
	bestScore := -1
	bestRank := 1 << 30
	consider := func(k string, e models.IAGameEntry, entryPlatform string) {
		rank, ok := accept(entryPlatform, e)
		if !ok {
			return
		}
		score := titleMatchScore(k, gameName)
		if score < 0 {
			return
		}
		if score > bestScore ||
			(score == bestScore && (rank < bestRank || (rank == bestRank && k < bestKey))) {
			bestEntry = e
			bestKey = k
			bestScore = score
			bestRank = rank
		}
	}

	for _, p := range tier.platforms {
		if platMap, ok := s.App.IAPlatformEntries[p]; ok {
			for k, e := range platMap {
				consider(k, e, p)
			}
		}
	}
	for k, e := range s.App.GameEntryMap {
		if strings.Contains(k, "\x00") {
			continue
		}
		ep := platformOf(e.CollectionID)
		if ep != "" {
			if platMap, ok := s.App.IAPlatformEntries[ep]; ok {
				if existing, hit := platMap[k]; hit && existing == e {
					continue
				}
			}
		}
		consider(k, e, ep)
	}

	return bestEntry, bestScore >= 0
}

// FindEntry returns the IAGameEntry for a game, searching cached data with
// platform preference (requested platform first, then compatible fallback
// platforms without crossing into incompatible consoles or DLC-only sets).
// Falls back to a live per-letter search if no cached match is found.
func (s *IAService) FindEntry(gameName, platform string) (models.IAGameEntry, error) {
	lower := strings.ToLower(gameName)

	for _, tier := range iaSearchTiers(platform) {
		if entry, ok := s.searchTierInMemory(gameName, lower, tier); ok {
			return entry, nil
		}
	}

	// Live fetch from the relevant collection page(s)
	entry, err := s.LiveSearchIA(gameName, platform)
	if errors.Is(err, errIACollectionUnavailable) {
		return models.IAGameEntry{}, fmt.Errorf("not found in Internet Archive: %s (%w)", gameName, err)
	}
	if err != nil {
		return models.IAGameEntry{}, fmt.Errorf("not found in Internet Archive: %s", gameName)
	}
	return entry, nil
}

// errIACollectionUnavailable: every candidate collection failed or came back
// empty, so "no match" would hide that the title was never searched.
var errIACollectionUnavailable = errors.New("coleção IA indisponível")

// LiveSearchIA searches IA collections via the Metadata API when the cache is cold.
func (s *IAService) LiveSearchIA(gameName, platform string) (models.IAGameEntry, error) {
	colls, ok := s.CollectionsFor(platform)
	if !ok {
		return models.IAGameEntry{}, fmt.Errorf("unknown platform: %s", platform)
	}

	// Narrow by first letter for Redump-style collections
	candidates := colls
	if len(gameName) > 0 {
		firstLetter := strings.ToLower(string([]rune(gameName)[0]))
		var narrowed []string
		for _, c := range colls {
			lc := strings.ToLower(c)
			if strings.HasSuffix(lc, "_"+firstLetter) ||
				strings.Contains(lc, "_"+firstLetter+"_part") ||
				((firstLetter >= "0" && firstLetter <= "9") && strings.HasSuffix(lc, "_numberssymbols")) {
				narrowed = append(narrowed, c)
			}
		}
		if len(narrowed) > 0 {
			candidates = narrowed
		}
	}

	var bestEntry models.IAGameEntry
	bestName := ""
	bestScore := -1
	var unavailable []string
	for _, coll := range candidates {
		entries, err := s.DoIAMetaFetch(coll)
		if err != nil || len(entries) == 0 {
			unavailable = append(unavailable, coll)
			continue
		}
		for _, e := range entries {
			name := strings.TrimSuffix(filepath.Base(e.FileName), filepath.Ext(e.FileName))
			score := titleMatchScore(name, gameName)
			if score > bestScore || (score == bestScore && score >= 0 && name < bestName) {
				bestEntry = e
				bestName = name
				bestScore = score
			}
		}
	}
	if bestScore >= 0 {
		return bestEntry, nil
	}
	if len(candidates) > 0 && len(unavailable) == len(candidates) {
		return models.IAGameEntry{}, fmt.Errorf("%w: %s", errIACollectionUnavailable, strings.Join(unavailable, ", "))
	}
	return models.IAGameEntry{}, fmt.Errorf("no match for '%s'", gameName)
}
