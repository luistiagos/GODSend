package telemetry

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}

// setVersion bypasses initOnce: tests set the package state directly.
func setVersion(t *testing.T, v string) {
	t.Helper()
	prev := version
	version = v
	t.Cleanup(func() { version = prev })
}

func TestBuildReportCarriesVersionInUserAgent(t *testing.T) {
	setVersion(t, "9.9.9")
	r := buildReport("pipeline", "f.go", "m", "msg", "", nil)
	if r.UserAgent != "pipeline v9.9.9" {
		t.Fatalf("user_agent = %q, want %q", r.UserAgent, "pipeline v9.9.9")
	}
	if r.Project != "xbox-360-companion/pipeline" {
		t.Fatalf("project = %q", r.Project)
	}
}

func TestBuildReportWithoutVersionKeepsComponent(t *testing.T) {
	setVersion(t, "")
	if ua := buildReport("pipeline", "f.go", "m", "msg", "", nil).UserAgent; ua != "pipeline" {
		t.Fatalf("user_agent = %q, want %q", ua, "pipeline")
	}
}

func TestBuildReportCapsMessageAndLogs(t *testing.T) {
	setVersion(t, "9.9.9")
	logs := make([]string, 25)
	r := buildReport("pipeline", "f.go", "m", strings.Repeat("x", 5000), "", logs)
	if len(r.Message) != 4000 {
		t.Fatalf("message len = %d, want 4000", len(r.Message))
	}
	if len(r.Logs) != 20 {
		t.Fatalf("logs = %d, want 20", len(r.Logs))
	}
}

func TestReportPostsVersionedUserAgent(t *testing.T) {
	var got ErrorReport
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost {
			_ = json.NewDecoder(r.Body).Decode(&got)
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	prevEnabled, prevEndpoint := enabled, endpoint
	enabled, endpoint = true, srv.URL
	t.Cleanup(func() { enabled, endpoint = prevEnabled, prevEndpoint })
	setVersion(t, "9.9.9")

	Report("pipeline", "f.go", "m", "TestReportPostsVersionedUserAgent", "", nil, true)

	if got.UserAgent != "pipeline v9.9.9" || got.Project != "xbox-360-companion/pipeline" {
		t.Fatalf("received user_agent=%q project=%q", got.UserAgent, got.Project)
	}
}

func TestReportDoesNotSendToDefaultEndpointDuringGoTest(t *testing.T) {
	if !testing.Testing() {
		t.Fatal("expected testing.Testing() to be true under go test")
	}

	var calls atomic.Int32
	prevEnabled, prevEndpoint, prevClient := enabled, endpoint, httpClient
	enabled = true
	endpoint = defaultEndpoint
	httpClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			calls.Add(1)
			return nil, errors.New("unexpected network request in go test: " + r.URL.String())
		}),
	}
	t.Cleanup(func() {
		enabled, endpoint, httpClient = prevEnabled, prevEndpoint, prevClient
	})

	Report("pipeline", "fallback.go", "ProcessGameWithFallback", "TestReportDoesNotSendToDefaultEndpointDuringGoTest-sync", "", nil, true)
	Report("pipeline", "fallback.go", "ProcessGameWithFallback", "TestReportDoesNotSendToDefaultEndpointDuringGoTest-async", "", nil, false)

	if got := calls.Load(); got != 0 {
		t.Fatalf("expected 0 HTTP requests to default endpoint during go test, got %d", got)
	}
}

func TestReportDoesNotSendToRemoteEndpointDuringGoTest(t *testing.T) {
	var calls atomic.Int32
	prevEnabled, prevEndpoint, prevClient := enabled, endpoint, httpClient
	enabled = true
	httpClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			calls.Add(1)
			return nil, errors.New("unexpected network request: " + r.URL.String())
		}),
	}
	t.Cleanup(func() {
		enabled, endpoint, httpClient = prevEnabled, prevEndpoint, prevClient
	})

	blockedEndpoints := []string{
		defaultEndpoint,
		"https://example.com/logErr",
		"http://127.0.0.1.evil.test/logErr",
		"http://localhost.evil.test/logErr",
		"http://0.0.0.0:8080/logErr",
		"",
		"://bad-url",
	}
	for i, ep := range blockedEndpoints {
		endpoint = ep
		Report("pipeline", "f.go", "m", "blocked-"+string(rune('a'+i)), "", nil, true)
	}

	if got := calls.Load(); got != 0 {
		t.Fatalf("expected 0 HTTP requests for non-loopback endpoints during go test, got %d", got)
	}
}

func TestReportSendsToDefaultEndpointOutsideGoTest(t *testing.T) {
	var calls atomic.Int32
	var gotURL string
	prevEnabled, prevEndpoint, prevClient, prevIsTesting := enabled, endpoint, httpClient, isTesting
	enabled = true
	endpoint = defaultEndpoint
	isTesting = func() bool { return false }
	httpClient = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			calls.Add(1)
			gotURL = r.URL.String()
			return &http.Response{
				StatusCode: http.StatusOK,
				Body:       io.NopCloser(strings.NewReader("ok")),
				Header:     make(http.Header),
			}, nil
		}),
	}
	t.Cleanup(func() {
		enabled, endpoint, httpClient, isTesting = prevEnabled, prevEndpoint, prevClient, prevIsTesting
	})

	Report("pipeline", "f.go", "m", "TestReportSendsToDefaultEndpointOutsideGoTest", "", nil, true)

	if got := calls.Load(); got != 1 {
		t.Fatalf("expected 1 HTTP request outside go test, got %d", got)
	}
	if gotURL != defaultEndpoint {
		t.Fatalf("request URL = %q, want %q", gotURL, defaultEndpoint)
	}
}

func TestBuildReportCarriesInstallIDInScreenAndLogs(t *testing.T) {
	prevID := getInstallID()
	SetInstallID("0123456789ABCDEF")
	t.Cleanup(func() { SetInstallID(prevID) })

	r := buildReport("pipeline", "fallback.go", "ProcessGameWithFallback", "msg", "", []string{"provider: err"})
	if r.Screen != "install:0123456789abcdef" {
		t.Fatalf("screen = %q, want %q", r.Screen, "install:0123456789abcdef")
	}
	if len(r.Logs) != 2 || r.Logs[1] != "install_id=0123456789abcdef" {
		t.Fatalf("logs = %#v, want install_id appended", r.Logs)
	}

	// Never exceed the 20-log cap when 20 logs are already present.
	fullLogs := make([]string, 25)
	rFull := buildReport("pipeline", "fallback.go", "ProcessGameWithFallback", "msg", "", fullLogs)
	if len(rFull.Logs) != 20 {
		t.Fatalf("capped logs = %d, want 20", len(rFull.Logs))
	}
	if rFull.Screen != "install:0123456789abcdef" {
		t.Fatalf("screen should still carry install ID when logs are full: %q", rFull.Screen)
	}
}
