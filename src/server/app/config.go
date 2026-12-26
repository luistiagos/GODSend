// config.go — configuration constants, collection maps, ROM systems, and setup/init helpers.
package app

import (
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"godsend/models"
)

// ── Constants ─────────────────────────────────────────────────────────

const (
	Port            = "8080"
	MaxPartSize     = 1800000000
	MaxDLCSizeBytes = 349 * 1024 * 1024
	CopyBufferSize  = 4 * 1024 * 1024
	ServeBufferSize = 128 * 1024
	FTPPort         = 21
	FTPTimeout      = 30 * time.Second
	FTPBufferSize   = 1 * 1024 * 1024
	FTPMaxRetries   = 3
	FTPRetryDelay   = 2 * time.Second
	TCPSendBuffer   = 512 * 1024
	TCPKeepAlive    = 30 * time.Second

	IADownloadBase = "https://archive.org/download/"

	// Minerva Archive browse base
	MinervaBrowseBase = "https://minerva-archive.org/browse/"

	// Internet Archive / HTTP range downloads
	IAChunkRetries          = 5
	IAChunkRetryBase        = 6 * time.Second
	IAParallelThreshold     = 32 * 1024 * 1024 // below this size, use a single HTTP stream
	IASegmentSize           = 4 * 1024 * 1024  // minimum dynamic split size / legacy v1 segment size
	IAParallelMaxDefault    = 8                // default concurrent range GETs for archive.org (HTTP/1.1 per worker)
	DefaultHostMaxParallel  = 4                // default concurrent range GETs for non-IA hosts (HuggingFace, EdgeEmu, etc.)
	IAParallelMaxCap        = 32               // upper bound for env-tuned parallelism

	// Download speed monitoring & fallback thresholds
	MinDownloadSpeedThreshold        = 512 * 1024       // 512 KB/s default fallback threshold
	MinDownloadSpeedThresholdDefault = 512 * 1024       // 512 KB/s default fallback threshold
	LowSpeedGracePeriod              = 45 * time.Second // Grace period before enforcing speed limit (allows TLS & CDN startup)
	LowSpeedSustainedDuration        = 20 * time.Second // Duration speed must remain under threshold
)

// DownloadStallTimeout is the duration of zero byte transfer before classifying connection as stalled.
var DownloadStallTimeout = 45 * time.Second

// ErrDownloadTooSlow is returned when download speed stays under MinDownloadSpeedThreshold.
var ErrDownloadTooSlow = fmt.Errorf("download muito lento, alternando para o próximo provedor")

// ErrDownloadStalled is returned when a download connection stops receiving data.
var ErrDownloadStalled = fmt.Errorf("download estagnado sem dados, alternando para o próximo provedor")

// ErrJobCancelled is returned when the user removes a running queue item.
var ErrJobCancelled = fmt.Errorf("tarefa cancelada pelo usuario")

// NewDownloadHTTPTransport builds an HTTP/1.1 transport tuned for parallel
// range downloads (MDM-style): one independent TCP socket per worker (disabling
// HTTP/2 ALPN multiplexing so a single throttled socket or stream reset cannot
// drag down all workers), generous per-host keep-alive pooling, and compression
// disabled so byte ranges and Content-Length stay exact.
func NewDownloadHTTPTransport() *http.Transport {
	dialer := &net.Dialer{
		Timeout:   30 * time.Second,
		KeepAlive: TCPKeepAlive,
	}
	return &http.Transport{
		Proxy:                 http.ProxyFromEnvironment,
		DialContext:           dialer.DialContext,
		ForceAttemptHTTP2:     false,
		TLSNextProto:          make(map[string]func(authority string, c *tls.Conn) http.RoundTripper),
		MaxIdleConns:          64,
		MaxIdleConnsPerHost:   32,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   20 * time.Second,
		ResponseHeaderTimeout: 30 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
		DisableCompression:    true,
	}
}

// NewDownloadHTTPClient creates a download client backed by NewDownloadHTTPTransport.
func NewDownloadHTTPClient(jar http.CookieJar) *http.Client {
	return &http.Client{
		Transport: NewDownloadHTTPTransport(),
		Jar:       jar,
		Timeout:   0,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 10 {
				return fmt.Errorf("too many redirects")
			}
			if len(via) > 0 {
				for key, vals := range via[0].Header {
					// When a CookieJar is attached, let net/http populate cookies
					// from the jar on each redirect hop instead of duplicating or
					// carrying stale pre-redirect Cookie headers across hops.
					if jar != nil && strings.EqualFold(key, "Cookie") {
						continue
					}
					if _, set := req.Header[key]; !set {
						req.Header[key] = vals
					}
				}
			}
			return nil
		},
	}
}

// ClampIAParallel clamps an IA parallel download count to valid range.
func ClampIAParallel(c int) int {
	if c < 1 {
		return 1
	}
	if c > IAParallelMaxCap {
		return IAParallelMaxCap
	}
	return c
}

// ── Internet Archive Collection Map ───────────────────────────────────

// IACollections maps platform key → list of IA collection identifiers.
var IACollections = map[string][]string{
	"xbox360": {
		"microsoft_xbox360_numberssymbols",
		"microsoft_xbox360_a_part1", "microsoft_xbox360_a_part2",
		"microsoft_xbox360_b_part1", "microsoft_xbox360_b_part2",
		"microsoft_xbox360_c_part1", "microsoft_xbox360_c_part2",
		"microsoft_xbox360_d_part1", "microsoft_xbox360_d_part2", "microsoft_xbox360_d_part3",
		"microsoft_xbox360_e",
		"microsoft_xbox360_f_part1", "microsoft_xbox360_f_part2",
		"microsoft_xbox360_g",
		"microsoft_xbox360_h",
		"microsoft_xbox360_i",
		"microsoft_xbox360_j",
		"microsoft_xbox360_k",
		"microsoft_xbox360_l",
		"microsoft_xbox360_m_part1", "microsoft_xbox360_m_part2",
		"microsoft_xbox360_n_part1", "microsoft_xbox360_n_part2",
		"microsoft_xbox360_o",
		"microsoft_xbox360_p",
		"microsoft_xbox360_q",
		"microsoft_xbox360_r",
		"microsoft_xbox360_s_part1", "microsoft_xbox360_s_part2",
		"microsoft_xbox360_t_part1", "microsoft_xbox360_t_part2",
		"microsoft_xbox360_u",
		"microsoft_xbox360_v",
		"microsoft_xbox360_w",
		"microsoft_xbox360_x_part1", "microsoft_xbox360_x_part2",
		"microsoft_xbox360_y",
		"microsoft_xbox360_z",
	},
	"xbox": {
		"microsoft_xbox_numberssymbols",
		"microsoft_xbox_a", "microsoft_xbox_b",
		"microsoft_xbox_c_part1", "microsoft_xbox_c_part2",
		"microsoft_xbox_d_part1", "microsoft_xbox_d_part2",
		"microsoft_xbox_e", "microsoft_xbox_f",
		"microsoft_xbox_g", "microsoft_xbox_h", "microsoft_xbox_i",
		"microsoft_xbox_j", "microsoft_xbox_k", "microsoft_xbox_l",
		"microsoft_xbox_m_part1", "microsoft_xbox_m_part2",
		"microsoft_xbox_n_part1", "microsoft_xbox_n_part2",
		"microsoft_xbox_o_part1", "microsoft_xbox_o_part2",
		"microsoft_xbox_p", "microsoft_xbox_q", "microsoft_xbox_r",
		"microsoft_xbox_s_part1", "microsoft_xbox_s_part2",
		"microsoft_xbox_t_part1", "microsoft_xbox_t_part2",
		"microsoft_xbox_u",
		"microsoft_xbox_v", "microsoft_xbox_w", "microsoft_xbox_x",
		"microsoft_xbox_y", "microsoft_xbox_z",
	},
	"digital": {
		"microsoft_xbox360_digital_part1",
		"microsoft_xbox360_digital_part2",
		"microsoft_xbox360_digital_part3",
		"microsoft_xbox360_digital_part4",
		"microsoft_xbox360_digital_part5",
		"microsoft_xbox360_digital_part6",
		"microsoft_xbox360_digital_part7",
	},
	"xbla": {
		"XBOX_360_XBLA",
	},
	"dlc": {
		"XBOX_360_DLC_1", "XBOX_360_DLC_2", "XBOX_360_DLC_3",
		"XBOX_360_DLC_4", "XBOX_360_DLC_5", "XBOX_360_DLC_6",
		"XBOX_360_XBLA_DLC",
	},
	"xblig": {
		"XBOX_360_XBLIG_1", "XBOX_360_XBLIG_2",
		"XBOX_360_XBLIG_3", "XBOX_360_XBLIG_4",
	},
	"games": {
		"XBOX_360_1", "XBOX_360_1_OTHER",
		"XBOX_360_2", "XBOX_360_3", "XBOX_360_4",
		"XBOX_360_5", "XBOX_360_6",
	},
}

// ── Minerva Archive Collection Map ────────────────────────────────────

// MinervaPageURLs maps platform key → single browse-page URL to scrape.
var MinervaPageURLs = map[string]string{
	"xbox360": MinervaBrowseBase + "Redump/Microsoft%20-%20Xbox%20360/",
	"xbox":    MinervaBrowseBase + "Redump/Microsoft%20-%20Xbox/",
	"digital": MinervaBrowseBase + "No-Intro/Microsoft%20-%20Xbox%20360%20(Digital)/",
	"xbla":    MinervaBrowseBase + "No-Intro/Microsoft%20-%20Xbox%20360%20(Digital)/",
	"dlc":     MinervaBrowseBase + "No-Intro/Microsoft%20-%20Xbox%20360%20(Digital)/",
	"xblig":   MinervaBrowseBase + "No-Intro/Microsoft%20-%20Xbox%20360%20(Digital)/",
	"games":   MinervaBrowseBase + "No-Intro/Non-Redump%20-%20Microsoft%20-%20Xbox%20360/",
}

// MinervaTagFilters: if non-empty, only filenames containing one of these
// substrings are kept. No-Intro mixes Xbox 360 (Digital) titles together in
// one collection; we partition them by filename tag.
//
// `dlc` accepts both `(Addon)` (the bulk No-Intro tag) and `(DLC)` (the
// newer alternative) so DLCs published under the `(DLC)` convention — about
// 4,690 entries as of the v0.3 dataset — show up in the Store's DLC tab.
// `(Addon for XBLA)` is a rare variant for XBLA-bound add-ons.
var MinervaTagFilters = map[string][]string{
	"xbla":  {"(XBLA)"},
	"dlc":   {"(Addon)", "(DLC)", "(Addon for XBLA)"},
	"xblig": {"(XBLIG)"},
}

// MinervaCacheSchema is the cache-file schema version. Bump this whenever the
// shape of MinervaPlatformCache changes or the filtering rules change in a
// way that invalidates older caches — on-disk caches with a different schema
// are rejected at load time and a rebuild is triggered.
const MinervaCacheSchema = 3

// MinervaTorrentURLs: the collection-level .torrent file for each platform.
var MinervaTorrentURLs = map[string]string{
	"xbox360": "https://minerva-archive.org/assets/Minerva_Myrient_v0.3/Minerva_Myrient%20-%20Redump%20-%20Microsoft%20-%20Xbox%20360.torrent",
	"xbox":    "https://minerva-archive.org/assets/Minerva_Myrient_v0.3/Minerva_Myrient%20-%20Redump%20-%20Microsoft%20-%20Xbox.torrent",
	"digital": "https://minerva-archive.org/assets/Minerva_Myrient_v0.3/Minerva_Myrient%20-%20No-Intro%20-%20Microsoft%20-%20Xbox%20360%20(Digital).torrent",
	"xbla":    "https://minerva-archive.org/assets/Minerva_Myrient_v0.3/Minerva_Myrient%20-%20No-Intro%20-%20Microsoft%20-%20Xbox%20360%20(Digital).torrent",
	"dlc":     "https://minerva-archive.org/assets/Minerva_Myrient_v0.3/Minerva_Myrient%20-%20No-Intro%20-%20Microsoft%20-%20Xbox%20360%20(Digital).torrent",
	"xblig":   "https://minerva-archive.org/assets/Minerva_Myrient_v0.3/Minerva_Myrient%20-%20No-Intro%20-%20Microsoft%20-%20Xbox%20360%20(Digital).torrent",
	"games":   "https://minerva-archive.org/assets/Minerva_Myrient_v0.3/Minerva_Myrient%20-%20No-Intro%20-%20Non-Redump%20-%20Microsoft%20-%20Xbox%20360.torrent",
}

// MinervaROMAnchorRe accepts both the legacy name-based links and the current
// id-based links while capturing the filename rendered by the browse page.
var MinervaROMAnchorRe = regexp.MustCompile(`(?is)<a[^>]+href="(/rom\?(?:name|id)=[^"]+)"[^>]*>([^<]+)</a>`)

// ── ROM Systems (EdgeEmu) ─────────────────────────────────────────────

// ROMSystems maps sysid → ROMSystem metadata.
var ROMSystems = map[string]models.ROMSystem{
	// Atari
	"a2600":    {Name: "Atari - 2600", BrowseURL: "https://edgeemu.net/browse/atari-2600", Folder: "A2600"},
	"a5200":    {Name: "Atari - 5200", BrowseURL: "https://edgeemu.net/browse/atari-5200", Folder: "A5200"},
	"a7800":    {Name: "Atari - 7800", BrowseURL: "https://edgeemu.net/browse/atari-7800", Folder: "A7800"},
	"jaguar":   {Name: "Atari - Jaguar", BrowseURL: "https://edgeemu.net/browse/atari-jaguar", Folder: "JAG"},
	"jaguarcd": {Name: "Atari - Jaguar CD", BrowseURL: "https://edgeemu.net/browse/atari-jaguar-cd", Folder: "JAGCD"},
	"lynx":     {Name: "Atari - Lynx", BrowseURL: "https://edgeemu.net/browse/atari-lynx", Folder: "LYNX"},
	"st":       {Name: "Atari - ST", BrowseURL: "https://edgeemu.net/browse/atari-st", Folder: "ST"},
	// Bandai
	"ws": {Name: "Bandai - WonderSwan", BrowseURL: "https://edgeemu.net/browse/bandai-wonderswan", Folder: "WS"},
	// Coleco
	"coleco": {Name: "Coleco - ColecoVision", BrowseURL: "https://edgeemu.net/browse/colecovision", Folder: "COLECO"},
	// Commodore
	"c64":       {Name: "Commodore - 64", BrowseURL: "https://edgeemu.net/browse/commodore-64", Folder: "C64"},
	"amiga":     {Name: "Commodore - Amiga", BrowseURL: "https://edgeemu.net/browse/commodore-amiga", Folder: "AMIGA"},
	"amigacd":   {Name: "Commodore - Amiga CD", BrowseURL: "https://edgeemu.net/browse/commodore-amiga-cd", Folder: "AMIGACD"},
	"amigacd32": {Name: "Commodore - Amiga CD32", BrowseURL: "https://edgeemu.net/browse/commodore-amiga-cd32", Folder: "AMIGACD32"},
	"plus4":     {Name: "Commodore - Plus/4", BrowseURL: "https://edgeemu.net/browse/commodore-plus-4", Folder: "PLUS4"},
	"vic20":     {Name: "Commodore - VIC-20", BrowseURL: "https://edgeemu.net/browse/commodore-vic-20", Folder: "VIC20"},
	// Fairchild
	"channelf": {Name: "Fairchild - Channel F", BrowseURL: "https://edgeemu.net/browse/fairchild-channel-f", Folder: "CHANNELF"},
	// GCE
	"vectrex": {Name: "GCE - Vectrex", BrowseURL: "https://edgeemu.net/browse/gce-vectrex", Folder: "VECTREX"},
	// Microsoft
	"msx": {Name: "Microsoft - MSX / MSX2", BrowseURL: "https://edgeemu.net/browse/microsoft-msx", Folder: "MSX"},
	// NEC
	"pcecd": {Name: "NEC - PC Engine CD / TurboGrafx CD", BrowseURL: "https://edgeemu.net/browse/nec-pc-engine-cd-turbografx-cd", Folder: "PCECD"},
	"sgx":   {Name: "NEC - PC Engine SuperGrafx", BrowseURL: "https://edgeemu.net/browse/nec-pc-engine-supergrafx", Folder: "SGX"},
	"pce":   {Name: "NEC - PC Engine / TurboGrafx 16", BrowseURL: "https://edgeemu.net/browse/nec-pc-engine-turbografx-16", Folder: "PCE"},
	// Nintendo
	"nds":  {Name: "Nintendo - DS", BrowseURL: "https://edgeemu.net/browse/nintendo-ds", Folder: "NDS"},
	"fds":  {Name: "Nintendo - Famicom Disk System", BrowseURL: "https://edgeemu.net/browse/nintendo-fds", Folder: "FDS"},
	"gb":   {Name: "Nintendo - Game Boy", BrowseURL: "https://edgeemu.net/browse/nintendo-gameboy", Folder: "GB"},
	"gba":  {Name: "Nintendo - Game Boy Advance", BrowseURL: "https://edgeemu.net/browse/nintendo-gameboy-advance", Folder: "GBA"},
	"gbc":  {Name: "Nintendo - Game Boy Color", BrowseURL: "https://edgeemu.net/browse/nintendo-gameboy-color", Folder: "GBC"},
	"gc":   {Name: "Nintendo - GameCube", BrowseURL: "https://edgeemu.net/browse/nintendo-gamecube", Folder: "GC"},
	"n64":  {Name: "Nintendo - 64", BrowseURL: "https://edgeemu.net/browse/nintendo-64", Folder: "N64"},
	"nes":  {Name: "Nintendo - NES", BrowseURL: "https://edgeemu.net/browse/nintendo-nes", Folder: "NES"},
	"sat":  {Name: "Nintendo - Satellaview", BrowseURL: "https://edgeemu.net/browse/nintendo-satellaview", Folder: "SAT"},
	"vb":   {Name: "Nintendo - Virtual Boy", BrowseURL: "https://edgeemu.net/browse/nintendo-virtualboy", Folder: "VB"},
	"snes": {Name: "Nintendo - SNES", BrowseURL: "https://edgeemu.net/browse/nintendo-snes", Folder: "SNES"},
	// Panasonic
	"3do": {Name: "Panasonic - 3DO", BrowseURL: "https://edgeemu.net/browse/panasonic-3do", Folder: "3DO"},
	// Philips
	"cdi": {Name: "Philips - CDi", BrowseURL: "https://edgeemu.net/browse/philips-cdi", Folder: "CDI"},
	// RCA
	"studioii": {Name: "RCA - Studio II", BrowseURL: "https://edgeemu.net/browse/rca-studioii", Folder: "STUDIOII"},
	// Sega
	"32x":     {Name: "Sega - 32X", BrowseURL: "https://edgeemu.net/browse/sega-32x", Folder: "32X"},
	"dc":      {Name: "Sega - Dreamcast", BrowseURL: "https://edgeemu.net/browse/sega-dreamcast", Folder: "DC"},
	"gg":      {Name: "Sega - Game Gear", BrowseURL: "https://edgeemu.net/browse/sega-gamegear", Folder: "GG"},
	"sms":     {Name: "Sega - Master System / Mark III", BrowseURL: "https://edgeemu.net/browse/sega-sms", Folder: "SMS"},
	"scd":     {Name: "Sega - Mega-CD / Sega CD", BrowseURL: "https://edgeemu.net/browse/sega-cd", Folder: "SCD"},
	"genesis": {Name: "Sega - Mega Drive / Genesis", BrowseURL: "https://edgeemu.net/browse/sega-genesis", Folder: "MD"},
	"pico":    {Name: "Sega - PICO", BrowseURL: "https://edgeemu.net/browse/sega-pico", Folder: "PICO"},
	"saturn":  {Name: "Sega - Saturn", BrowseURL: "https://edgeemu.net/browse/sega-saturn", Folder: "SATURN"},
	"sg1000":  {Name: "Sega - SG-1000", BrowseURL: "https://edgeemu.net/browse/sega-sg1000", Folder: "SG1000"},
	// Sinclair
	"zx": {Name: "Sinclair - ZX Spectrum +3", BrowseURL: "https://edgeemu.net/browse/sinclair-zx-spectrum-3", Folder: "ZX"},
	// SNK
	"ngcd": {Name: "SNK - Neo Geo CD", BrowseURL: "https://edgeemu.net/browse/snk-neo-geo-cd", Folder: "NGCD"},
	"ngpc": {Name: "SNK - Neo Geo Pocket Color", BrowseURL: "https://edgeemu.net/browse/snk-ngpc", Folder: "NGPC"},
	// Watara
	"supervision": {Name: "Watara - Supervision", BrowseURL: "https://edgeemu.net/browse/watara-supervision", Folder: "SUPERVISION"},
}

// ── Setup helpers (methods on App) ────────────────────────────────────

const scratchOwnerFile = ".godsend-owner.pid"

func scratchDirSize(dir string) (int64, int) {
	var total int64
	var files int
	_ = filepath.Walk(dir, func(_ string, info os.FileInfo, err error) error {
		if err == nil && !info.IsDir() {
			total += info.Size()
			files++
		}
		return nil
	})
	return total, files
}

// cleanupStaleScratchDir removes processing data left by a backend that is no
// longer running. A live owner marker protects another local backend instance.
func protectedScratchPaths(toolsDir string) []string {
	type pendingJob struct {
		SourceDir string `json:"source_dir"`
	}
	var protected []string
	add := func(path string) {
		if path == "" {
			return
		}
		if abs, absErr := filepath.Abs(path); absErr == nil {
			protected = append(protected, filepath.Clean(abs))
		}
	}
	if entries, err := os.ReadDir(filepath.Join(toolsDir, "pending_ftp")); err == nil {
		for _, entry := range entries {
			if entry.IsDir() || !strings.EqualFold(filepath.Ext(entry.Name()), ".json") {
				continue
			}
			data, readErr := os.ReadFile(filepath.Join(toolsDir, "pending_ftp", entry.Name()))
			if readErr != nil {
				continue
			}
			var job pendingJob
			if json.Unmarshal(data, &job) == nil {
				add(job.SourceDir)
			}
		}
	}
	// A download still in the queue keeps its partial file and both resume
	// markers. Wiping them here is what forced a restarted transfer to start
	// over from zero bytes.
	for _, job := range queueJobsIn(filepath.Join(toolsDir, "pending_queue")) {
		// Only a job that can still resume earns the space. A delivered or
		// failed job keeps no claim, so its leftovers are reclaimed normally.
		if job.Scratch == "" || job.State == "Ready" || job.State == "Error" {
			continue
		}
		add(job.Scratch)
		add(job.Scratch + DownloadResumeSuffix)
		add(job.Scratch + DownloadCompleteSuffix)
	}
	return protected
}

func containsProtectedScratch(candidate string, protected []string) bool {
	candidateAbs, err := filepath.Abs(candidate)
	if err != nil {
		return false
	}
	candidateAbs = filepath.Clean(candidateAbs)
	for _, path := range protected {
		if strings.EqualFold(candidateAbs, path) {
			return true
		}
		rel, relErr := filepath.Rel(candidateAbs, path)
		if relErr == nil && rel != "." && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
			return true
		}
	}
	return false
}

func (a *App) cleanupStaleScratchDir(dir string, protected []string) {
	ownerPath := filepath.Join(dir, scratchOwnerFile)
	if data, err := os.ReadFile(ownerPath); err == nil {
		if pid, parseErr := strconv.Atoi(strings.TrimSpace(string(data))); parseErr == nil && processIsRunning(pid) {
			a.Logf("[INFO] Scratch directory is owned by active process %d; preserving %s", pid, dir)
			return
		}
	}
	if _, err := os.Stat(dir); os.IsNotExist(err) {
		return
	}
	var reclaimed int64
	var files int
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	// This runs before the server listens: tens of thousands of leftover files
	// kept the port closed for 78 s, and the log said nothing until the end.
	start := time.Now()
	announced := false
	for _, entry := range entries {
		path := filepath.Join(dir, entry.Name())
		if containsProtectedScratch(path, protected) {
			a.Logf("[INFO] Preserving scratch required by a pending job: %s", path)
			continue
		}
		if !announced {
			a.Logf("[INFO] Cleaning stale processing data in %s (the server listens after this)...", dir)
			announced = true
		}
		size, count := scratchDirSize(path)
		reclaimed += size
		files += count
		if removeErr := os.RemoveAll(path); removeErr != nil {
			a.Logf("[WARN] Could not clean stale scratch entry %s: %v", path, removeErr)
		}
	}
	if announced {
		a.Logf("[INFO] Removed %.2f GB of stale processing data from %s (%d files in %s)",
			float64(reclaimed)/1073741824, dir, files, time.Since(start).Round(100*time.Millisecond))
	}
}

func markScratchOwner(dir string) error {
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}
	ownerPath := filepath.Join(dir, scratchOwnerFile)
	if data, err := os.ReadFile(ownerPath); err == nil {
		if pid, parseErr := strconv.Atoi(strings.TrimSpace(string(data))); parseErr == nil && pid > 0 && pid != os.Getpid() && processIsRunning(pid) {
			// Preserved: scratch directory is already owned by an active process
			return nil
		}
	}
	return os.WriteFile(ownerPath, []byte(strconv.Itoa(os.Getpid())), 0644)
}

func validateDirWritable(dir string) error {
	if strings.TrimSpace(dir) == "" {
		return errors.New("empty directory")
	}
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}
	probePath := filepath.Join(dir, fmt.Sprintf(".probe_%d_%d.tmp", os.Getpid(), time.Now().UnixNano()))
	if err := os.WriteFile(probePath, []byte("1"), 0644); err != nil {
		return err
	}
	_ = os.Remove(probePath)
	return nil
}

// SetupPaths resolves filesystem paths and environment config into App fields.
func (a *App) SetupPaths() error {
	ex, err := os.Executable()
	if err != nil {
		return fmt.Errorf("executable path: %w", err)
	}
	exDir := filepath.Dir(ex)
	a.GodsendExeDir = exDir
	if v := strings.TrimSpace(os.Getenv("GODSEND_HOME")); v != "" {
		abs, err := filepath.Abs(v)
		if err != nil {
			return fmt.Errorf("GODSEND_HOME: %w", err)
		}
		a.ToolsDir = abs
		a.Logf("[INFO] Data directory (GODSEND_HOME): %s", a.ToolsDir)
		a.Logf("[INFO] Executable: %s", ex)
	} else if a.ToolsDir == "" {
		a.ToolsDir = exDir
	}
	if err := a.AcquireHomeLock(); err != nil {
		return err
	}
	for _, dir := range []string{"Ready", "Temp", "cache"} {
		if err := os.MkdirAll(filepath.Join(a.ToolsDir, dir), 0755); err != nil {
			return err
		}
	}
	// Per-game processing scratch (download → extract → GOD) and the aria2c
	// download staging default to ToolsDir/Temp.
	// Clear scratch left by an interrupted run before comparing free space.
	// Otherwise a preallocated partial archive can make the roomiest drive look
	// full and send the next run to a smaller system partition.
	protectedScratch := protectedScratchPaths(a.ToolsDir)
	a.cleanupStaleScratchDir(filepath.Join(a.ToolsDir, "Temp"), protectedScratch)
	for _, volume := range fixedLargeFileVolumes() {
		a.cleanupStaleScratchDir(filepath.Join(volume.root, "godsend-temp", "proc"), protectedScratch)
		a.cleanupStaleScratchDir(filepath.Join(volume.root, "godsend-temp", "torrent-dl"), protectedScratch)
	}

	a.TempDir = filepath.Join(a.ToolsDir, "Temp")
	a.TorrentTempDir = filepath.Join(a.TempDir, "torrent-dl")
	a.ReadyDir = filepath.Join(a.ToolsDir, "Ready")

	// When a *different* fixed NTFS/exFAT drive has more free space than the app
	// drive, move the whole per-game working set there so multi-GB downloads and
	// extraction/GOD conversion don't fill a cramped app/system partition.
	// Removable and FAT32 volumes are skipped (see bestFixedVolume).
	autoSelectedTemp := false
	if best := bestFixedVolume(); best != "" &&
		!strings.EqualFold(filepath.VolumeName(best), filepath.VolumeName(a.ToolsDir)) {
		base := filepath.Join(best, "godsend-temp")
		a.TempDir = filepath.Join(base, "proc")
		a.TorrentTempDir = filepath.Join(base, "torrent-dl")
		a.ReadyDir = filepath.Join(base, "ready")
		_ = os.MkdirAll(a.ReadyDir, 0755)
		a.Logf("[INFO] Processing/torrent temp auto-selected roomiest drive: %s", base)
		autoSelectedTemp = true
	}

	// An explicit GODSEND_TORRENT_TEMP still wins for the download staging.
	hasExplicitTorrentTemp := false
	if v := strings.TrimSpace(os.Getenv("GODSEND_TORRENT_TEMP")); v != "" {
		abs, err := filepath.Abs(v)
		if err != nil {
			return fmt.Errorf("GODSEND_TORRENT_TEMP: %w", err)
		}
		a.TorrentTempDir = abs
		a.cleanupStaleScratchDir(a.TorrentTempDir, protectedScratch)
		a.Logf("[INFO] Torrent download temp (GODSEND_TORRENT_TEMP): %s", a.TorrentTempDir)
		hasExplicitTorrentTemp = true
	}

	fallbackToDefaultTemp := func(failedPath string, reason error) error {
		defaultTemp := filepath.Join(a.ToolsDir, "Temp")
		defaultReady := filepath.Join(a.ToolsDir, "Ready")
		a.Logf("[WARN] Auto-selected temp directory %s failed (%v); falling back to default %s", failedPath, reason, defaultTemp)
		a.TempDir = defaultTemp
		a.ReadyDir = defaultReady
		_ = os.MkdirAll(defaultReady, 0755)
		if !hasExplicitTorrentTemp {
			a.TorrentTempDir = filepath.Join(a.TempDir, "torrent-dl")
		}
		autoSelectedTemp = false
		if err := markScratchOwner(a.TempDir); err != nil {
			return fmt.Errorf("processing temp dir: %w", err)
		}
		if !hasExplicitTorrentTemp {
			if err := markScratchOwner(a.TorrentTempDir); err != nil {
				return fmt.Errorf("torrent temp dir: %w", err)
			}
		}
		return nil
	}

	if err := markScratchOwner(a.TempDir); err != nil {
		if autoSelectedTemp {
			if fbErr := fallbackToDefaultTemp(a.TempDir, err); fbErr != nil {
				return fbErr
			}
		} else {
			return fmt.Errorf("processing temp dir: %w", err)
		}
	}
	if err := markScratchOwner(a.TorrentTempDir); err != nil {
		if autoSelectedTemp && !hasExplicitTorrentTemp {
			if fbErr := fallbackToDefaultTemp(a.TorrentTempDir, err); fbErr != nil {
				return fbErr
			}
		} else {
			return fmt.Errorf("torrent temp dir: %w", err)
		}
	}
	// ROM install path (drive-relative, no drive letter, no trailing slash)
	a.ROMRootPath = "Emulators\\RetroArch\\roms"
	if v := strings.TrimSpace(os.Getenv("GODSEND_ROM_PATH")); v != "" {
		v = strings.ReplaceAll(v, "/", "\\")
		a.ROMRootPath = strings.TrimRight(v, "\\")
	}

	a.TransferDir = filepath.Join(a.ToolsDir, "Transfer")
	if v := strings.TrimSpace(os.Getenv("GODSEND_TRANSFER")); v != "" {
		abs, err := filepath.Abs(v)
		if err != nil {
			return fmt.Errorf("GODSEND_TRANSFER: %w", err)
		}
		a.TransferDir = abs
		a.Logf("[INFO] Local Transfer folder (GODSEND_TRANSFER): %s", a.TransferDir)
	}
	if err := os.MkdirAll(a.TransferDir, 0755); err != nil {
		return err
	}

	a.SaveBackupDir = a.TransferDir // default: same as transfer folder
	if v := strings.TrimSpace(os.Getenv("GODSEND_SAVE_BACKUP")); v != "" {
		abs, err := filepath.Abs(v)
		if err != nil {
			return fmt.Errorf("GODSEND_SAVE_BACKUP: %w", err)
		}
		a.SaveBackupDir = abs
		a.Logf("[INFO] Save backup folder (GODSEND_SAVE_BACKUP): %s", a.SaveBackupDir)
	}
	a.ServerPort = Port
	if v := strings.TrimSpace(os.Getenv("GODSEND_PORT")); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 65535 {
			return fmt.Errorf("GODSEND_PORT must be an integer between 1 and 65535")
		}
		a.ServerPort = strconv.Itoa(n)
		a.Logf("[INFO] Server port (GODSEND_PORT): %s", a.ServerPort)
	}
	a.FTPUsername = "xboxftp"
	a.FTPPassword = "xboxftp"
	if v := strings.TrimSpace(os.Getenv("GODSEND_FTP_USER")); v != "" {
		a.FTPUsername = v
	}
	if v := os.Getenv("GODSEND_FTP_PASS"); v != "" {
		a.FTPPassword = v
	}
	a.PendingFTPDir = filepath.Join(a.ToolsDir, "pending_ftp")
	os.MkdirAll(a.PendingFTPDir, 0755)
	a.QueueDir = filepath.Join(a.ToolsDir, "pending_queue")
	os.MkdirAll(a.QueueDir, 0755)

	a.DefaultXboxDrive = strings.TrimSpace(os.Getenv("GODSEND_DEFAULT_DRIVE"))
	a.CustomGodPath = strings.TrimSpace(os.Getenv("GODSEND_CUSTOM_GOD_PATH"))
	a.CustomXexPath = strings.TrimSpace(os.Getenv("GODSEND_CUSTOM_XEX_PATH"))
	a.Aria2ListenPort = strings.TrimSpace(os.Getenv("GODSEND_ARIA2_LISTEN_PORT"))
	a.Aria2DhtPort = strings.TrimSpace(os.Getenv("GODSEND_ARIA2_DHT_PORT"))

	a.TelemetryEnabled = true
	if v := strings.TrimSpace(os.Getenv("GODSEND_ERROR_REPORTING")); v != "" {
		a.TelemetryEnabled = v == "1" || strings.ToLower(v) == "true" || strings.ToLower(v) == "yes"
	}
	// The Electron app sends this when config.json has errorReportingEndpoint; it was never read.
	a.TelemetryEndpoint = strings.TrimSpace(os.Getenv("GODSEND_ERROR_REPORTING_ENDPOINT"))
	a.InstallID = loadOrCreateInstallID(a.ToolsDir)
	a.MinDownloadSpeedThreshold = MinDownloadSpeedThresholdDefault
	if v := strings.TrimSpace(os.Getenv("GODSEND_MIN_DOWNLOAD_SPEED")); v != "" {
		if parsed, err := ParseSpeedBytes(v); err == nil {
			a.MinDownloadSpeedThreshold = parsed
		} else if num, err := strconv.ParseInt(v, 10, 64); err == nil {
			a.MinDownloadSpeedThreshold = num
		}
	}
	if a.MinDownloadSpeedThreshold <= 0 {
		a.Logf("[INFO] Download speed threshold monitoring: disabled")
	} else {
		a.Logf("[INFO] Download speed threshold monitoring: %d B/s (%.2f MB/s, grace period %s)",
			a.MinDownloadSpeedThreshold, float64(a.MinDownloadSpeedThreshold)/1048576, LowSpeedGracePeriod)
	}

	a.CleanupEmptyReadyDirs()
	return nil
}

const installIDFileName = "install-id"

// normalizeInstallID validates an anonymous hexadecimal installation identifier
// (16 to 64 hex chars, zero PII) and returns it lowercased, or "" if invalid.
func normalizeInstallID(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	if len(s) < 16 || len(s) > 64 {
		return ""
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')) {
			return ""
		}
	}
	return s
}

// loadOrCreateInstallID resolves a persistent anonymous installation ID shared
// across Electron and Go backend telemetry. Prefers GODSEND_INSTALL_ID from the
// Electron parent, falling back to ToolsDir/install-id or a new random 64-bit hex ID.
func loadOrCreateInstallID(toolsDir string) string {
	if id := normalizeInstallID(os.Getenv("GODSEND_INSTALL_ID")); id != "" {
		return id
	}
	path := ""
	if strings.TrimSpace(toolsDir) != "" {
		path = filepath.Join(toolsDir, installIDFileName)
		if data, err := os.ReadFile(path); err == nil {
			if id := normalizeInstallID(string(data)); id != "" {
				return id
			}
		}
	}
	var buf [8]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return ""
	}
	id := hex.EncodeToString(buf[:])
	if path != "" {
		_ = os.WriteFile(path, []byte(id+"\n"), 0644)
	}
	return id
}

// LoadIAAuthFromEnv reads optional Internet Archive credentials and download settings.
func (a *App) LoadIAAuthFromEnv() {
	v := strings.TrimSpace(os.Getenv("GODSEND_IA_COOKIE"))
	if len(v) > 7 && strings.EqualFold(v[:7], "cookie:") {
		v = strings.TrimSpace(v[7:])
	}
	v = strings.ReplaceAll(strings.ReplaceAll(v, "\r", ""), "\n", "")
	a.IACookieHeader = strings.TrimSpace(v)

	aa := strings.TrimSpace(os.Getenv("GODSEND_IA_AUTHORIZATION"))
	if len(aa) > 14 && strings.EqualFold(aa[:14], "authorization:") {
		aa = strings.TrimSpace(aa[14:])
	}
	a.IAAuthorizationHeader = strings.TrimSpace(aa)

	a.IADownloadMaxParallel = IAParallelMaxDefault
	if v := strings.TrimSpace(os.Getenv("GODSEND_IA_MAX_CONNECTIONS")); v != "" {
		if c, err := strconv.Atoi(v); err == nil {
			a.IADownloadMaxParallel = ClampIAParallel(c)
		}
	} else if v := strings.TrimSpace(os.Getenv("GODSEND_IA_CONCURRENCY")); v != "" {
		if c, err := strconv.Atoi(v); err == nil {
			a.IADownloadMaxParallel = ClampIAParallel(c)
		}
	}

	// Shared IA HTTP client: dedicated HTTP/1.1 transport + forwards auth headers across redirects.
	jar := newIACookieJar()
	a.IAHTTPClient = NewDownloadHTTPClient(jar)
	a.seedIACookieJar(a.IACookieHeader)

	if a.IACookieHeader != "" {
		a.Logf("[INFO] Internet Archive: Cookie header set (%d chars)", len(a.IACookieHeader))
	} else if a.IAAuthorizationHeader == "" {
		a.Logf("[INFO] Internet Archive: no stored session found; automatic shared-account login is enabled")
	}
	if a.IAAuthorizationHeader != "" {
		a.Logf("[INFO] Internet Archive: Authorization header set (%d chars)", len(a.IAAuthorizationHeader))
	}
	a.Logf("[INFO] Internet Archive: chunked HTTP downloads (max %d parallel range requests)", a.IADownloadMaxParallel)
}

// ApplyArchiveOrgHeaders adds session/auth headers for archive.org HTTP requests.
func (a *App) ApplyArchiveOrgHeaders(req *http.Request) {
	if req == nil {
		return
	}
	_ = a.EnsureIAAuthSession()
	if a.hasUserAuthorization() {
		req.Header.Set("Authorization", a.IAAuthorizationHeader)
	}
	if req.Header.Get("Accept") == "" {
		req.Header.Set("Accept", archiveAcceptHeader)
	}
	if req.Header.Get("Accept-Language") == "" {
		req.Header.Set("Accept-Language", archiveAcceptLanguage)
	}
	if req.Header.Get("Cache-Control") == "" {
		req.Header.Set("Cache-Control", "no-cache")
	}
	if req.Header.Get("Pragma") == "" {
		req.Header.Set("Pragma", "no-cache")
	}
	req.Header.Set("User-Agent", archiveUserAgent)
}

// CleanupEmptyReadyDirs removes any subdirectory under Ready/ that contains no files.
func (a *App) CleanupEmptyReadyDirs() {
	readyDirs := []string{a.GetReadyDir()}
	if a.ToolsDir != "" {
		legacy := filepath.Join(a.ToolsDir, "Ready")
		if !strings.EqualFold(filepath.Clean(legacy), filepath.Clean(a.GetReadyDir())) {
			readyDirs = append(readyDirs, legacy)
		}
	}
	for _, readyDir := range readyDirs {
		entries, err := os.ReadDir(readyDir)
		if err != nil {
			continue
		}
		for _, e := range entries {
			if !e.IsDir() {
				continue
			}
			subDir := filepath.Join(readyDir, e.Name())
			hasFiles := false
			filepath.Walk(subDir, func(_ string, info os.FileInfo, err error) error {
				if err == nil && !info.IsDir() {
					hasFiles = true
					return filepath.SkipAll
				}
				return nil
			})
			if !hasFiles {
				a.Logf("Cleanup: removing empty Ready dir: %s", e.Name())
				os.RemoveAll(subDir)
			}
		}
	}
}

// ParseSpeedBytes parses speed strings like "500K", "1.5M", "1024", "0" into bytes/sec.
func ParseSpeedBytes(s string) (int64, error) {
	s = strings.TrimSpace(strings.ToUpper(s))
	if s == "" || s == "0" || s == "NONE" || s == "OFF" || s == "DISABLE" || s == "DISABLED" {
		return 0, nil
	}
	var val float64
	var unit string
	n, _ := fmt.Sscanf(s, "%f%s", &val, &unit)
	if n < 1 || val < 0 {
		return 0, fmt.Errorf("invalid speed value: %q", s)
	}
	switch {
	case strings.HasPrefix(unit, "GIB") || strings.HasPrefix(unit, "GB") || strings.HasPrefix(unit, "G"):
		return int64(val * 1024 * 1024 * 1024), nil
	case strings.HasPrefix(unit, "MIB") || strings.HasPrefix(unit, "MB") || strings.HasPrefix(unit, "M"):
		return int64(val * 1024 * 1024), nil
	case strings.HasPrefix(unit, "KIB") || strings.HasPrefix(unit, "KB") || strings.HasPrefix(unit, "K"):
		return int64(val * 1024), nil
	case unit == "" || strings.HasPrefix(unit, "B"):
		return int64(val), nil
	default:
		return int64(val), nil
	}
}

