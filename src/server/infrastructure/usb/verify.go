package usb

import (
	"path/filepath"
	"strings"
)

// VerifyFileExpectation describes a single file that must exist on physical flash
// with the exact size and SHA-256 digest after flushing OS write buffers.
type VerifyFileExpectation struct {
	RelativePath string `json:"relativePath"`
	FullPath     string `json:"fullPath"`
	SizeBytes    int64  `json:"sizeBytes"`
	SHA256       string `json:"sha256"`
}

// VerifyFileFailure records a per-file failure detected during physical readback.
type VerifyFileFailure struct {
	Path           string `json:"path"`
	Reason         string `json:"reason"` // missing | size-mismatch | hash-mismatch | open-failed | read-error
	ExpectedSize   *int64 `json:"expectedSize,omitempty"`
	ActualSize     *int64 `json:"actualSize,omitempty"`
	ExpectedSHA256 string `json:"expectedSha256,omitempty"`
	ActualSHA256   string `json:"actualSha256,omitempty"`
	AllZeros       bool   `json:"allZeros,omitempty"`
	Win32Error     uint32 `json:"win32Error,omitempty"`
}

// VerifyRequest configures a native Win32 no-cache physical verification pass.
type VerifyRequest struct {
	RootPath         string                  `json:"rootPath"`
	VolumeDevicePath string                  `json:"volumeDevicePath,omitempty"`
	ClearAttrPaths   []string                `json:"clearAttrPaths,omitempty"`
	FlushDirPaths    []string                `json:"flushDirPaths,omitempty"`
	SkipFlush        bool                    `json:"skipFlush,omitempty"`
	Files            []VerifyFileExpectation `json:"files"`
}

// VerifyResult is returned by POST /tools/windows-usb-verify and --verify-windows-usb.
type VerifyResult struct {
	OK                    bool                `json:"ok"`
	BypassedCache         bool                `json:"bypassedCache"`
	CheckedCount          int                 `json:"checkedCount"`
	ClearedAttributeCount int                 `json:"clearedAttributeCount"`
	VolumeFlushed         bool                `json:"volumeFlushed"`
	VolumeTotalBytes      int64               `json:"volumeTotalBytes,omitempty"`
	VolumeFreeBytes       int64               `json:"volumeFreeBytes,omitempty"`
	ElapsedMs             int64               `json:"elapsedMs"`
	Failures              []VerifyFileFailure `json:"failures"`
	Error                 string              `json:"error,omitempty"`
}

// normalizeVolumeDeviceLetter extracts the uppercase drive letter from `\\.\X:` or returns 0.
func normalizeVolumeDeviceLetter(devPath string) byte {
	s := strings.TrimSpace(devPath)
	if len(s) != 6 || !strings.HasPrefix(s, `\\.\`) || s[5] != ':' {
		return 0
	}
	ch := s[4]
	if ch >= 'a' && ch <= 'z' {
		ch -= 'a' - 'A'
	}
	if ch < 'A' || ch > 'Z' {
		return 0
	}
	return ch
}

// isPathInsideRoot reports whether candidate is equal to or strictly nested under rootPath.
// Used to ensure an HTTP request to /tools/windows-usb-verify cannot mutate attributes or
// read arbitrary paths outside the declared verification root.
func isPathInsideRoot(rootPath, candidate string) bool {
	rootTrim := strings.TrimSpace(rootPath)
	candTrim := strings.TrimSpace(candidate)
	if rootTrim == "" || candTrim == "" {
		return false
	}
	absRoot, err1 := filepath.Abs(rootTrim)
	absCand, err2 := filepath.Abs(candTrim)
	if err1 != nil || err2 != nil {
		return false
	}
	rel, err := filepath.Rel(absRoot, absCand)
	if err != nil {
		return false
	}
	if rel == "." {
		return true
	}
	if rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel) {
		return false
	}
	return true
}

// isDriveRootForLetter reports whether pathStr refers directly to `<letter>:\` (e.g. `C:\`).
func isDriveRootForLetter(pathStr string, letter byte) bool {
	if letter == 0 {
		return false
	}
	cleaned := filepath.Clean(strings.TrimSpace(pathStr))
	if len(cleaned) == 3 && cleaned[1] == ':' && (cleaned[2] == '\\' || cleaned[2] == '/') {
		ch := cleaned[0]
		if ch >= 'a' && ch <= 'z' {
			ch -= 'a' - 'A'
		}
		return ch == letter
	}
	return false
}

// resolveVerifyFilePath resolves the target path for a file expectation safely inside RootPath.
// Returns "" if the path escapes RootPath when RootPath is specified.
func resolveVerifyFilePath(rootPath string, item VerifyFileExpectation) string {
	var candidate string
	if strings.TrimSpace(item.FullPath) != "" {
		candidate = item.FullPath
	} else if strings.TrimSpace(rootPath) != "" {
		rel := filepath.FromSlash(strings.TrimLeft(strings.TrimSpace(item.RelativePath), `/\`))
		candidate = filepath.Join(rootPath, rel)
	}
	if candidate == "" {
		return ""
	}
	if strings.TrimSpace(rootPath) != "" && !isPathInsideRoot(rootPath, candidate) {
		return ""
	}
	return candidate
}
