// handlers_tools.go — ISO conversion and probing tool HTTP handlers.
package http

import (
	"encoding/json"
	"fmt"
	stdhttp "net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"godsend/infrastructure/usb"
	"godsend/services"
	"godsend/utils"
)

// toolsCleanISOFileName derives a human-readable title from an ISO filename
// by stripping the extension and removing trailing region/format tags in
// parentheses or brackets, e.g. "Cloudy with a Chance of Meatballs (USA).iso"
// → "Cloudy with a Chance of Meatballs".
var reTrailingTags = regexp.MustCompile(`\s*[\(\[][^\)\]]*[\)\]]\s*$`)

func toolsCleanISOFileName(isoPath string) string {
	base := strings.TrimSuffix(filepath.Base(isoPath), filepath.Ext(isoPath))
	for reTrailingTags.MatchString(base) {
		base = reTrailingTags.ReplaceAllString(base, "")
	}
	return strings.TrimSpace(base)
}

// toolsResolveTitleName returns the best available display name for a title ID,
// falling back to a cleaned ISO filename when the online/embedded lookup yields
// a truncated result (e.g. "Cloudy with a..." → prefer filename).
func toolsResolveTitleName(titleID, isoPath string) string {
	looked := services.LookupTitleName(titleID)
	if looked != "" && !services.IsTruncatedName(looked) {
		return looked
	}
	// Lookup was empty or truncated — use the ISO filename as a better source.
	fromFile := toolsCleanISOFileName(isoPath)
	if fromFile != "" {
		return fromFile
	}
	// Last resort: return the (possibly truncated) lookup.
	return looked
}

// POST /tools/probe-iso  { "isoPath": "C:\\...\\game.iso" }
// Returns title info from the ISO without converting.
func (d *Deps) handleToolsProbeISO(w stdhttp.ResponseWriter, r *stdhttp.Request) {
	if r.Method != "POST" {
		jsonError(w, 405, "POST required")
		return
	}
	var req struct {
		ISOPath string `json:"isoPath"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.ISOPath == "" {
		jsonError(w, 400, "Missing isoPath")
		return
	}
	info, err := utils.ProbeISODiscInfo(req.ISOPath)
	if err != nil {
		jsonError(w, 500, fmt.Sprintf("Probe failed: %v", err))
		return
	}
	titleIDStr := fmt.Sprintf("%08X", info.TitleID)
	displayName := toolsResolveTitleName(titleIDStr, req.ISOPath)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"titleId":        titleIDStr,
		"mediaId":        fmt.Sprintf("%08X", info.MediaID),
		"discNumber":     info.DiscNumber,
		"discCount":      info.DiscCount,
		"isOriginalXbox": info.IsOriginalXbox,
		"displayName":    displayName,
	})
}

// POST /tools/iso2god  { "isoPath": "...", "outDir": "..." }
// Converts an ISO to GOD format. Output goes into outDir/{DisplayName} - {TitleID}/
func (d *Deps) handleToolsISO2GOD(w stdhttp.ResponseWriter, r *stdhttp.Request) {
	if r.Method != "POST" {
		jsonError(w, 405, "POST required")
		return
	}
	var req struct {
		ISOPath string `json:"isoPath"`
		OutDir  string `json:"outDir"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.ISOPath == "" || req.OutDir == "" {
		jsonError(w, 400, "Missing isoPath or outDir")
		return
	}

	info, err := utils.ProbeISODiscInfo(req.ISOPath)
	if err != nil {
		jsonError(w, 500, fmt.Sprintf("Probe failed: %v", err))
		return
	}
	titleIDStr := fmt.Sprintf("%08X", info.TitleID)
	displayName := toolsResolveTitleName(titleIDStr, req.ISOPath)

	safeName := toolsSanitizeFileName(displayName)
	folderName := fmt.Sprintf("%s - %s", safeName, titleIDStr)
	godOutDir := filepath.Join(req.OutDir, folderName)
	if err := os.MkdirAll(godOutDir, 0755); err != nil {
		jsonError(w, 500, fmt.Sprintf("mkdir: %v", err))
		return
	}

	d.App.Logf("[TOOLS] ISO2GOD: %s → %s", filepath.Base(req.ISOPath), godOutDir)
	resolveTitle := func(tid uint32) string {
		return toolsResolveTitleName(fmt.Sprintf("%08X", tid), req.ISOPath)
	}
	if err := utils.RunIso2GodNative(req.ISOPath, godOutDir, resolveTitle); err != nil {
		jsonError(w, 500, fmt.Sprintf("ISO2GOD failed: %v", err))
		return
	}
	d.App.Logf("[TOOLS] ISO2GOD: Conversion complete — %s", folderName)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"ok":          true,
		"titleId":     titleIDStr,
		"displayName": displayName,
		"outputDir":   godOutDir,
	})
}

// POST /tools/iso2xex  { "isoPath": "...", "outDir": "..." }
// Extracts XEX folder from ISO. Output goes into outDir/{DisplayName} - {TitleID}/
func (d *Deps) handleToolsISO2XEX(w stdhttp.ResponseWriter, r *stdhttp.Request) {
	if r.Method != "POST" {
		jsonError(w, 405, "POST required")
		return
	}
	var req struct {
		ISOPath string `json:"isoPath"`
		OutDir  string `json:"outDir"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.ISOPath == "" || req.OutDir == "" {
		jsonError(w, 400, "Missing isoPath or outDir")
		return
	}

	info, err := utils.ProbeISODiscInfo(req.ISOPath)
	if err != nil {
		jsonError(w, 500, fmt.Sprintf("Probe failed: %v", err))
		return
	}
	titleIDStr := fmt.Sprintf("%08X", info.TitleID)
	displayName := toolsResolveTitleName(titleIDStr, req.ISOPath)

	safeName := toolsSanitizeFileName(displayName)
	folderName := fmt.Sprintf("%s - %s", safeName, titleIDStr)
	xexOutDir := filepath.Join(req.OutDir, folderName)

	d.App.Logf("[TOOLS] ISO2XEX: %s → %s", filepath.Base(req.ISOPath), xexOutDir)
	if err := utils.ExtractXEXFolderFromISO(req.ISOPath, xexOutDir); err != nil {
		jsonError(w, 500, fmt.Sprintf("ISO2XEX failed: %v", err))
		return
	}
	d.App.Logf("[TOOLS] ISO2XEX: Extraction complete — %s", folderName)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"ok":          true,
		"titleId":     titleIDStr,
		"displayName": displayName,
		"outputDir":   xexOutDir,
	})
}

// toolsSanitizeFileName removes characters not allowed in file/folder names.
func toolsSanitizeFileName(name string) string {
	replacer := strings.NewReplacer(
		"/", "_", "\\", "_", ":", "_", "*", "_",
		"?", "_", "\"", "_", "<", "_", ">", "_", "|", "_",
	)
	s := replacer.Replace(name)
	for strings.Contains(s, "__") {
		s = strings.ReplaceAll(s, "__", "_")
	}
	return strings.TrimSpace(strings.Trim(s, "_. "))
}

// StorageDrive represents a mounted USB drive, SD card, or storage volume.
type StorageDrive struct {
	Path     string `json:"path"`
	Label    string `json:"label"`
	Type     string `json:"type"`
	Writable bool   `json:"writable"`
}

// GET /tools/storage-drives
// Scans mounted drives (e.g. /storage, /mnt, or drive letters on Windows) for USB pendrives and SD cards.
func (d *Deps) handleToolsStorageDrives(w stdhttp.ResponseWriter, r *stdhttp.Request) {
	var drives []StorageDrive

	// Check Android/Linux storage paths under /storage
	if _, err := os.Stat("/storage"); err == nil {
		if entries, err := os.ReadDir("/storage"); err == nil {
			for _, e := range entries {
				name := e.Name()
				if name == "self" || name == "knox-emulated" {
					continue
				}
				fullPath := filepath.Join("/storage", name)
				label := fmt.Sprintf("Pendrive USB / Cartão SD (%s)", name)
				driveType := "usb_sd"
				if name == "emulated" {
					fullPath = "/storage/emulated/0"
					label = "Armazenamento Interno (/storage/emulated/0)"
					driveType = "internal"
				}

				testFile := filepath.Join(fullPath, ".godsend_write_test")
				writable := false
				if err := os.WriteFile(testFile, []byte("ok"), 0666); err == nil {
					writable = true
					os.Remove(testFile)
				}

				drives = append(drives, StorageDrive{
					Path:     fullPath,
					Label:    label,
					Type:     driveType,
					Writable: writable,
				})
			}
		}
	}

	// Also check /mnt or /sdcard fallback
	if len(drives) == 0 {
		for _, altPath := range []string{"/sdcard", "/mnt/media_rw"} {
			if _, err := os.Stat(altPath); err == nil {
				testFile := filepath.Join(altPath, ".godsend_write_test")
				writable := false
				if err := os.WriteFile(testFile, []byte("ok"), 0666); err == nil {
					writable = true
					os.Remove(testFile)
				}
				drives = append(drives, StorageDrive{
					Path:     altPath,
					Label:    fmt.Sprintf("Armazenamento Armazenado (%s)", altPath),
					Type:     "usb_sd",
					Writable: writable,
				})
			}
		}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"ok":     true,
		"drives": drives,
	})
}

// GET /tools/windows-usb-drives?health=0|1&root=E:\&timeoutMs=6000
// Enumerates mounted Windows USB storage devices directly via Win32 kernel32.dll
// IOCTLs without spawning PowerShell, mountvol.exe, or querying Storage Management.
func (d *Deps) handleToolsWindowsUSBDrives(w stdhttp.ResponseWriter, r *stdhttp.Request) {
	if r.Method != stdhttp.MethodGet {
		jsonError(w, 405, "GET required")
		return
	}
	q := r.URL.Query()
	opts := usb.EnumerateOptions{
		IncludeHealth: q.Get("health") == "1" || strings.EqualFold(q.Get("health"), "true"),
		TargetRoot:    strings.TrimSpace(q.Get("root")),
	}
	if rawTimeout := strings.TrimSpace(q.Get("timeoutMs")); rawTimeout != "" {
		if ms, err := strconv.Atoi(rawTimeout); err == nil && ms >= 500 && ms <= 30000 {
			opts.PerDriveTimeout = time.Duration(ms) * time.Millisecond
		}
	}
	res := usb.EnumerateWindowsUSB(opts)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(res)
}

// POST /tools/windows-usb-eject  (body JSON {"root":"E:\\"} or query ?root=E:\)
// Safely flushes, dismounts, and ejects a USB flash drive or external USB HDD
// via Win32 PnP (CM_Request_Device_EjectW), independent of Windows display language.
func (d *Deps) handleToolsWindowsUSBEject(w stdhttp.ResponseWriter, r *stdhttp.Request) {
	if r.Method != stdhttp.MethodPost {
		jsonError(w, 405, "POST required")
		return
	}
	root := strings.TrimSpace(r.URL.Query().Get("root"))
	if root == "" && r.Body != nil {
		var body struct {
			Root string `json:"root"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err == nil {
			root = strings.TrimSpace(body.Root)
		}
	}
	if root == "" {
		jsonError(w, 400, "missing root parameter")
		return
	}
	res := usb.EjectWindowsUSB(root)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(res)
}

// POST /tools/windows-usb-flush  (body JSON {"root":"E:\\"} or query ?root=E:\)
// Flushes cached volume buffers (FAT32 directories, FAT table, FSInfo) for a safe USB drive.
func (d *Deps) handleToolsWindowsUSBFlush(w stdhttp.ResponseWriter, r *stdhttp.Request) {
	if r.Method != stdhttp.MethodPost {
		jsonError(w, 405, "POST required")
		return
	}
	root := strings.TrimSpace(r.URL.Query().Get("root"))
	if root == "" && r.Body != nil {
		var body struct {
			Root string `json:"root"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err == nil {
			root = strings.TrimSpace(body.Root)
		}
	}
	if root == "" {
		jsonError(w, 400, "missing root parameter")
		return
	}
	res := usb.FlushWindowsUSBVolume(root)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(res)
}

// POST /tools/windows-usb-verify  (body JSON usb.VerifyRequest)
// Normalizes DOS attributes (+H/+S/+R), flushes file/volume/directory buffers,
// and reads back every expected file with FILE_FLAG_NO_BUFFERING (4 KiB
// sector-aligned buffer) to verify physical storage without PowerShell.
func (d *Deps) handleToolsWindowsUSBVerify(w stdhttp.ResponseWriter, r *stdhttp.Request) {
	if r.Method != stdhttp.MethodPost {
		jsonError(w, 405, "POST required")
		return
	}
	var req usb.VerifyRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		jsonError(w, 400, "invalid verify request payload")
		return
	}
	if strings.TrimSpace(req.RootPath) == "" {
		jsonError(w, 400, "missing rootPath")
		return
	}
	res := usb.VerifyWindowsUSBFiles(req)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(res)
}
