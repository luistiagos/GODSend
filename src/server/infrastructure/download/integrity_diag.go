package download

import (
	"crypto/sha1"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"strconv"
	"strings"
	"testing"
	"time"
)

var (
	iaMetadataBaseURL = "https://archive.org/metadata/"
	iaMetadataClient  = &http.Client{Timeout: 5 * time.Second}
	hfMetadataClient  = &http.Client{
		Timeout: 5 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
)

// ArchiveIntegrityDiagnostic holds size, hash, download-mode/resume metadata
// and source hash comparison for an archive that failed integrity validation.
type ArchiveIntegrityDiagnostic struct {
	URL                  string
	Size                 int64
	ExpectedSize         int64
	CurrentSHA256        string
	CurrentSHA1          string
	DownloadSHA256       string
	MutatedAfterDownload bool
	SourceHashAlgo       string // "sha256" (HuggingFace) or "sha1" (Internet Archive)
	SourceHash           string
	SourceSize           int64
	MatchesSource        *bool
	Mode                 string
	Resumed              bool
	ResumedBytes         int64
	ResumeAttempts       int
	Workers              int
	Splits               int
	Steals               int
	Retries              int
	SlowCuts             int
}

func isValidHexHash(s string, wantLen int) bool {
	if len(s) != wantLen {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
			return false
		}
	}
	return true
}

func isLoopbackHost(host string) bool {
	h := strings.ToLower(strings.TrimSpace(host))
	if h == "localhost" {
		return true
	}
	if ip := net.ParseIP(h); ip != nil && ip.IsLoopback() {
		return true
	}
	return false
}

func isHuggingFaceHashHost(host string) bool {
	h := strings.ToLower(strings.TrimSpace(host))
	if h == "huggingface.co" || strings.HasSuffix(h, ".huggingface.co") || h == "hf.co" {
		return true
	}
	return isLoopbackHost(h)
}

// parseHuggingFaceSHA256Header extracts the authoritative 64-hex SHA-256 from
// HuggingFace's X-Linked-ETag header (ignoring weak ETags or non-SHA256 values).
func parseHuggingFaceSHA256Header(host, raw string) string {
	if !isHuggingFaceHashHost(host) {
		return ""
	}
	v := strings.TrimSpace(raw)
	if v == "" || strings.HasPrefix(v, "W/") || strings.HasPrefix(v, "w/") {
		return ""
	}
	v = strings.Trim(v, "\"'")
	if !isValidHexHash(v, 64) {
		return ""
	}
	return strings.ToLower(v)
}

// captureRedirectSHA256Client returns a shallow copy of base whose CheckRedirect
// inspects each 3xx redirect hop (where HuggingFace emits X-Linked-ETag before
// redirecting to the signed CDN URL) without mutating the shared http.Client.
func captureRedirectSHA256Client(base *http.Client, onSHA256 func(string)) *http.Client {
	if base == nil {
		base = http.DefaultClient
	}
	copyClient := *base
	origCheck := base.CheckRedirect
	copyClient.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		if req != nil && req.Response != nil && req.Response.Request != nil && req.Response.Request.URL != nil {
			if h := parseHuggingFaceSHA256Header(req.Response.Request.URL.Hostname(), req.Response.Header.Get("X-Linked-ETag")); h != "" && onSHA256 != nil {
				onSHA256(h)
			}
		}
		if origCheck != nil {
			return origCheck(req, via)
		}
		if len(via) >= 10 {
			return fmt.Errorf("stopped after 10 redirects")
		}
		return nil
	}
	return &copyClient
}

type cancellableReader struct {
	r           io.Reader
	isCancelled func() bool
}

func (cr cancellableReader) Read(p []byte) (int, error) {
	if cr.isCancelled != nil && cr.isCancelled() {
		return 0, io.ErrUnexpectedEOF
	}
	return cr.r.Read(p)
}

func sha256FileCancellable(filePath string, isCancelled func() bool) (string, bool, error) {
	f, err := os.Open(filePath)
	if err != nil {
		return "", false, err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.CopyBuffer(h, cancellableReader{r: f, isCancelled: isCancelled}, make([]byte, 256*1024)); err != nil {
		if isCancelled != nil && isCancelled() {
			return "", true, nil
		}
		return "", false, err
	}
	return fmt.Sprintf("%x", h.Sum(nil)), false, nil
}

func hashFileSHA256AndSHA1(filePath string) (int64, string, string, error) {
	n, h256, h1, _, err := hashFileSHA256AndSHA1Cancellable(filePath, nil)
	return n, h256, h1, err
}

func hashFileSHA256AndSHA1Cancellable(filePath string, isCancelled func() bool) (int64, string, string, bool, error) {
	f, err := os.Open(filePath)
	if err != nil {
		return 0, "", "", false, err
	}
	defer f.Close()
	h256 := sha256.New()
	h1 := sha1.New()
	n, err := io.CopyBuffer(io.MultiWriter(h256, h1), cancellableReader{r: f, isCancelled: isCancelled}, make([]byte, 256*1024))
	if err != nil {
		if isCancelled != nil && isCancelled() {
			return n, "", "", true, nil
		}
		return n, "", "", false, err
	}
	return n, fmt.Sprintf("%x", h256.Sum(nil)), fmt.Sprintf("%x", h1.Sum(nil)), false, nil
}

// fetchHuggingFaceFileMetadata issues a non-redirecting HEAD request against a
// HuggingFace hub URL to read X-Linked-ETag (SHA-256) and X-Linked-Size when a
// cached file predates storing RemoteSHA256 in its completion marker.
func fetchHuggingFaceFileMetadata(rawURL string) (string, int64, bool) {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || !isHuggingFaceHashHost(u.Hostname()) {
		return "", 0, false
	}
	if testing.Testing() && !isLoopbackHost(u.Hostname()) {
		return "", 0, false
	}
	req, err := http.NewRequest("HEAD", rawURL, nil)
	if err != nil {
		return "", 0, false
	}
	req.Header.Set("User-Agent", "Mozilla/5.0")
	resp, err := hfMetadataClient.Do(req)
	if err != nil {
		return "", 0, false
	}
	defer resp.Body.Close()
	sha256Hex := parseHuggingFaceSHA256Header(u.Hostname(), resp.Header.Get("X-Linked-ETag"))
	sz, _ := strconv.ParseInt(strings.TrimSpace(resp.Header.Get("X-Linked-Size")), 10, 64)
	if sha256Hex != "" || sz > 0 {
		return sha256Hex, sz, true
	}
	return "", 0, false
}

// parseArchiveOrgDownloadURL extracts (collection, fileName) from an
// https://archive.org/download/<collection>/<fileName> URL.
func parseArchiveOrgDownloadURL(rawURL string) (string, string, bool) {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil {
		return "", "", false
	}
	host := strings.ToLower(u.Hostname())
	if host != "archive.org" && !strings.HasSuffix(host, ".archive.org") {
		return "", "", false
	}
	p := strings.TrimPrefix(u.EscapedPath(), "/")
	if !strings.HasPrefix(p, "download/") {
		return "", "", false
	}
	rest := strings.TrimPrefix(p, "download/")
	slash := strings.IndexByte(rest, '/')
	if slash <= 0 || slash >= len(rest)-1 {
		return "", "", false
	}
	collection, err1 := url.PathUnescape(rest[:slash])
	fileName, err2 := url.PathUnescape(rest[slash+1:])
	if err1 != nil || err2 != nil || collection == "" || fileName == "" {
		return "", "", false
	}
	return collection, fileName, true
}

func fetchArchiveOrgFileMetadata(collection, fileName string) (string, int64, bool) {
	if collection == "" || fileName == "" {
		return "", 0, false
	}
	// Never perform external archive.org calls during `go test` unless a test
	// explicitly pointed iaMetadataBaseURL to a local mock server.
	if testing.Testing() && iaMetadataBaseURL == "https://archive.org/metadata/" {
		return "", 0, false
	}
	metaURL := strings.TrimRight(iaMetadataBaseURL, "/") + "/" + url.PathEscape(collection) + "/files"
	req, err := http.NewRequest("GET", metaURL, nil)
	if err != nil {
		return "", 0, false
	}
	req.Header.Set("User-Agent", "Mozilla/5.0")
	resp, err := iaMetadataClient.Do(req)
	if err != nil {
		return "", 0, false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", 0, false
	}
	var payload struct {
		Result []struct {
			Name string `json:"name"`
			Size string `json:"size"`
			SHA1 string `json:"sha1"`
		} `json:"result"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 16*1024*1024)).Decode(&payload); err != nil {
		return "", 0, false
	}
	baseWant := path.Base(fileName)
	for _, pass := range []int{0, 1} {
		for _, item := range payload.Result {
			matched := false
			if pass == 0 {
				matched = item.Name == fileName
			} else {
				matched = strings.EqualFold(item.Name, fileName) || strings.EqualFold(path.Base(item.Name), baseWant)
			}
			if !matched {
				continue
			}
			sha1Hex := strings.ToLower(strings.TrimSpace(item.SHA1))
			if !isValidHexHash(sha1Hex, 40) {
				sha1Hex = ""
			}
			sz, _ := strconv.ParseInt(strings.TrimSpace(item.Size), 10, 64)
			if sha1Hex != "" || sz > 0 {
				return sha1Hex, sz, true
			}
		}
	}
	return "", 0, false
}

func boolPtBR(v bool) string {
	if v {
		return "sim"
	}
	return "nao"
}

// InspectArchiveIntegrity collects size, SHA-256/SHA-1, download/resume metadata
// and compares the local archive against the source's published hash (HuggingFace
// X-Linked-ETag SHA-256 or Internet Archive metadata SHA-1) before the corrupt
// archive is deleted.
func (s *Service) InspectArchiveIntegrity(dest string) *ArchiveIntegrityDiagnostic {
	return s.InspectArchiveIntegrityWithCancel(dest, nil)
}

// InspectArchiveIntegrityWithCancel behaves like InspectArchiveIntegrity while
// aborting the file read promptly if isCancelled reports true.
func (s *Service) InspectArchiveIntegrityWithCancel(dest string, isCancelled func() bool) *ArchiveIntegrityDiagnostic {
	if strings.TrimSpace(dest) == "" {
		return nil
	}
	diag := &ArchiveIntegrityDiagnostic{}

	if data, err := os.ReadFile(completedMarkerPath(dest)); err == nil {
		var marker completedDownloadMarker
		if json.Unmarshal(data, &marker) == nil {
			diag.URL = marker.URL
			diag.ExpectedSize = marker.ExpectedSize
			if diag.ExpectedSize <= 0 {
				diag.ExpectedSize = marker.Size
			}
			diag.DownloadSHA256 = marker.SHA256
			diag.Mode = marker.Mode
			diag.Resumed = marker.Resumed
			diag.ResumedBytes = marker.ResumedBytes
			diag.ResumeAttempts = marker.ResumeAttempts
			diag.Workers = marker.Workers
			diag.Splits = marker.Splits
			diag.Steals = marker.Steals
			diag.Retries = marker.Retries
			diag.SlowCuts = marker.SlowCuts
			if isValidHexHash(marker.RemoteSHA256, 64) {
				diag.SourceHashAlgo = "sha256"
				diag.SourceHash = strings.ToLower(marker.RemoteSHA256)
				diag.SourceSize = diag.ExpectedSize
			}
		}
	} else if data, rErr := os.ReadFile(resumeMarkerPath(dest)); rErr == nil {
		var rMarker downloadResumeMarker
		if json.Unmarshal(data, &rMarker) == nil {
			diag.URL = rMarker.URL
			diag.ExpectedSize = rMarker.TotalSize
			diag.Mode = rMarker.Mode
			if isValidHexHash(rMarker.RemoteSHA256, 64) {
				diag.SourceHashAlgo = "sha256"
				diag.SourceHash = strings.ToLower(rMarker.RemoteSHA256)
				diag.SourceSize = rMarker.TotalSize
			}
		}
	}

	if size, sha256Hex, sha1Hex, cancelled, err := hashFileSHA256AndSHA1Cancellable(dest, isCancelled); err == nil && !cancelled {
		diag.Size = size
		diag.CurrentSHA256 = sha256Hex
		diag.CurrentSHA1 = sha1Hex
	} else if st, statErr := os.Stat(dest); statErr == nil {
		diag.Size = st.Size()
	}

	if diag.DownloadSHA256 != "" && diag.CurrentSHA256 != "" && diag.CurrentSHA256 != diag.DownloadSHA256 {
		diag.MutatedAfterDownload = true
	}

	if isCancelled != nil && isCancelled() {
		return diag
	}

	if diag.SourceHashAlgo == "sha256" && diag.SourceHash != "" && diag.CurrentSHA256 != "" {
		m := strings.EqualFold(diag.CurrentSHA256, diag.SourceHash)
		diag.MatchesSource = &m
	} else if diag.SourceHash == "" && diag.CurrentSHA256 != "" && diag.URL != "" {
		if col, fname, ok := parseArchiveOrgDownloadURL(diag.URL); ok && diag.CurrentSHA1 != "" {
			if srcSHA1, srcSize, found := fetchArchiveOrgFileMetadata(col, fname); found {
				diag.SourceSize = srcSize
				if srcSHA1 != "" {
					diag.SourceHashAlgo = "sha1"
					diag.SourceHash = srcSHA1
					m := strings.EqualFold(diag.CurrentSHA1, srcSHA1)
					diag.MatchesSource = &m
				}
			}
		} else if srcSHA256, srcSize, found := fetchHuggingFaceFileMetadata(diag.URL); found {
			if srcSize > 0 {
				diag.SourceSize = srcSize
			}
			if srcSHA256 != "" {
				diag.SourceHashAlgo = "sha256"
				diag.SourceHash = srcSHA256
				m := strings.EqualFold(diag.CurrentSHA256, srcSHA256)
				diag.MatchesSource = &m
			}
		}
	}

	return diag
}

// FormatSummary returns a compact, PII-free key=value diagnostic string for
// backend logs and telemetry attachments.
func (d *ArchiveIntegrityDiagnostic) FormatSummary() string {
	if d == nil {
		return ""
	}
	var parts []string
	parts = append(parts, fmt.Sprintf("size=%d", d.Size))
	if d.ExpectedSize > 0 {
		parts = append(parts, fmt.Sprintf("expected=%d", d.ExpectedSize))
	}
	if d.CurrentSHA256 != "" {
		parts = append(parts, "sha256="+d.CurrentSHA256)
	}
	if d.DownloadSHA256 != "" {
		parts = append(parts, "dl_sha256="+d.DownloadSHA256)
		parts = append(parts, "mutated_after_dl="+boolPtBR(d.MutatedAfterDownload))
	}
	if d.SourceHashAlgo != "" && d.SourceHash != "" {
		parts = append(parts, fmt.Sprintf("source_%s=%s", d.SourceHashAlgo, d.SourceHash))
		if d.SourceHashAlgo == "sha1" && d.CurrentSHA1 != "" {
			parts = append(parts, "local_sha1="+d.CurrentSHA1)
		}
	}
	if d.SourceSize > 0 {
		parts = append(parts, fmt.Sprintf("source_size=%d", d.SourceSize))
	}
	if d.MatchesSource != nil {
		parts = append(parts, "matches_source="+boolPtBR(*d.MatchesSource))
	} else {
		parts = append(parts, "matches_source=desconhecido")
	}
	if d.Mode != "" {
		parts = append(parts, "mode="+d.Mode)
	}
	if d.Resumed || d.ResumeAttempts > 0 || d.ResumedBytes > 0 {
		parts = append(parts, fmt.Sprintf("resumed=sim(tentativas=%d,prev_bytes=%d)", d.ResumeAttempts, d.ResumedBytes))
	} else {
		parts = append(parts, "resumed=nao")
	}
	if d.Workers > 0 {
		parts = append(parts, fmt.Sprintf("workers=%d splits=%d steals=%d retries=%d slow_cuts=%d",
			d.Workers, d.Splits, d.Steals, d.Retries, d.SlowCuts))
	}
	return strings.Join(parts, " ")
}
