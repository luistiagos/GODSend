package telemetry

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
)

const defaultEndpoint = "https://digitalstoregames.pythonanywhere.com/logErr"

var (
	enabled     = true
	endpoint    = defaultEndpoint
	version     string
	installIDMu sync.RWMutex
	installID   string
	seenCache   sync.Map
	initOnce    sync.Once
	isTesting   = testing.Testing
	httpClient  = &http.Client{Timeout: 5 * time.Second}
)

type ErrorReport struct {
	Project   string   `json:"project"`
	File      string   `json:"file"`
	Method    string   `json:"method"`
	Message   string   `json:"message"`
	UserAgent string   `json:"user_agent"`
	Platform  string   `json:"platform"`
	Screen    string   `json:"screen"`
	PageURL   string   `json:"page_url"`
	Logs      []string `json:"logs"`
}

// Initialize sets the telemetry enabled flag, optional custom endpoint and the
// app version carried in every report's user_agent ([[pipeline-report-de-telemetria-do-backend-nao-carrega-versao-do-app_2026-10-10T23-30]]).
func Initialize(telemetryEnabled bool, telemetryEndpoint, appVersion string) {
	initOnce.Do(func() {
		enabled = telemetryEnabled
		version = appVersion
		if telemetryEndpoint != "" {
			endpoint = telemetryEndpoint
		}
	})
}

// SetInstallID sets the anonymous per-installation identifier attached to
// backend/pipeline telemetry reports so recurring failures can be grouped by
// installation without collecting any user or hardware PII.
func SetInstallID(id string) {
	id = strings.ToLower(strings.TrimSpace(id))
	installIDMu.Lock()
	installID = id
	installIDMu.Unlock()
}

func getInstallID() string {
	installIDMu.RLock()
	id := installID
	installIDMu.RUnlock()
	return id
}

// Report reports an error to the telemetry endpoint.
// It is fully guarded by recovers to ensure it never crashes or blocks the app.
func Report(component, file, method, message, pageURL string, logs []string, terminal bool) {
	defer func() { recover() }() // Guard against any panics in formatting/checking

	targetEndpoint := endpoint
	if shouldSuppress(enabled, targetEndpoint) {
		return
	}

	// Dedup check to avoid flooding the service with the same error in the same session
	key := fmt.Sprintf("%s|%s", component, message)
	if _, loaded := seenCache.LoadOrStore(key, true); loaded {
		return
	}

	report := buildReport(component, file, method, message, pageURL, logs)
	client := httpClient

	if terminal {
		send(report, targetEndpoint, client)
	} else {
		go send(report, targetEndpoint, client)
	}
}

// shouldSuppress skips telemetry when disabled or during `go test` against any
// non-loopback endpoint so tests never pollute production telemetry
// ([[backend-testes-go-enviam-erros-falsos-para-a-telemetria-de-producao_2026-12-23T13-36]]).
func shouldSuppress(isEnabled bool, targetEndpoint string) bool {
	if !isEnabled {
		return true
	}
	if isTesting() && !isLoopbackEndpoint(targetEndpoint) {
		return true
	}
	return false
}

func isLoopbackEndpoint(rawURL string) bool {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return false
	}
	host := u.Hostname()
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// buildReport assembles the report sent to /logErr. The server only keeps the
// known columns, so the version travels in user_agent ("<component> v<version>",
// the same shape as the Electron side's "ElectronApp v<version>").
func buildReport(component, file, method, message, pageURL string, logs []string) ErrorReport {
	// Cap message length to 4000 characters
	if len(message) > 4000 {
		message = message[:4000]
	}

	// Cap log entries to max 20, and max 256KB per log entry (retaining the end/tail)
	cappedLogs := make([]string, 0, len(logs)+1)
	for i, log := range logs {
		if i >= 20 {
			break
		}
		cappedLogs = append(cappedLogs, capLog(log))
	}

	id := getInstallID()
	screen := ""
	if id != "" {
		screen = "install:" + id
		if len(cappedLogs) < 20 {
			cappedLogs = append(cappedLogs, "install_id="+id)
		}
	}

	userAgent := component
	if version != "" {
		userAgent = component + " v" + version
	}

	return ErrorReport{
		Project:   "xbox-360-companion/" + component,
		File:      file,
		Method:    method,
		Message:   message,
		UserAgent: userAgent,
		Platform:  fmt.Sprintf("%s/%s", runtime.GOOS, runtime.GOARCH),
		Screen:    screen,
		PageURL:   pageURL,
		Logs:      cappedLogs,
	}
}

func capLog(log string) string {
	const maxLogBytes = 256 * 1024
	if len(log) > maxLogBytes {
		return log[len(log)-maxLogBytes:]
	}
	return log
}

func send(report ErrorReport, targetEndpoint string, client *http.Client) {
	if client == nil {
		client = &http.Client{Timeout: 5 * time.Second}
	}
	// Try POST first
	success := sendPost(report, targetEndpoint, client)
	if !success {
		// Fallback to GET
		sendGet(report, targetEndpoint, client)
	}
}

func sendPost(report ErrorReport, targetEndpoint string, client *http.Client) bool {
	defer func() { recover() }() // Best-effort: ignore all panics

	data, err := json.Marshal(report)
	if err != nil {
		return false
	}

	req, err := http.NewRequest("POST", targetEndpoint, bytes.NewBuffer(data))
	if err != nil {
		return false
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()

	return resp.StatusCode == http.StatusOK
}

func sendGet(report ErrorReport, targetEndpoint string, client *http.Client) {
	defer func() { recover() }() // Best-effort: ignore all panics

	u, err := url.Parse(targetEndpoint)
	if err != nil {
		return
	}

	q := u.Query()
	q.Set("project", report.Project)
	q.Set("file", report.File)
	q.Set("method", report.Method)
	q.Set("message", report.Message)
	q.Set("user_agent", report.UserAgent)
	q.Set("platform", report.Platform)
	q.Set("screen", report.Screen)
	q.Set("page_url", report.PageURL)
	u.RawQuery = q.Encode()

	resp, err := client.Get(u.String())
	if err == nil {
		resp.Body.Close()
	}
}
