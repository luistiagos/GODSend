package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"godsend/app"
	"godsend/infrastructure/download"
	"godsend/infrastructure/ftp"
	"godsend/infrastructure/telemetry"
	"godsend/infrastructure/torrent"
	"godsend/infrastructure/usb"
	httpintf "godsend/interfaces/http"
	"godsend/models"
	"godsend/services/cache"
	"godsend/services/local"
	"godsend/services/pipeline"
)

// appVersion is the single source of the backend version: both banners and the
// telemetry user_agent use it ([[pipeline-report-de-telemetria-do-backend-nao-carrega-versao-do-app_2026-10-10T23-30]]).
// main_test.go keeps it equal to package.json.
const appVersion = "2.12.178"

func handleOneShotCLICommand(args []string) (handled bool, exitCode int) {
	if len(args) < 2 {
		return false, 0
	}
	switch args[1] {
	case "--enumerate-windows-usb":
		opts := usb.EnumerateOptions{}
		for _, arg := range args[2:] {
			switch {
			case arg == "--health":
				opts.IncludeHealth = true
			case strings.HasPrefix(arg, "--root="):
				opts.TargetRoot = strings.TrimSpace(strings.TrimPrefix(arg, "--root="))
			case strings.HasPrefix(arg, "--timeout-ms="):
				if ms, err := strconv.Atoi(strings.TrimSpace(strings.TrimPrefix(arg, "--timeout-ms="))); err == nil && ms >= 500 && ms <= 30000 {
					opts.PerDriveTimeout = time.Duration(ms) * time.Millisecond
				}
			}
		}
		res := usb.EnumerateWindowsUSB(opts)
		enc := json.NewEncoder(os.Stdout)
		if err := enc.Encode(res); err != nil {
			fmt.Fprintf(os.Stderr, "encode error: %v\n", err)
			return true, 1
		}
		return true, 0
	case "--eject-windows-usb":
		root := ""
		for _, arg := range args[2:] {
			if strings.HasPrefix(arg, "--root=") {
				root = strings.TrimSpace(strings.TrimPrefix(arg, "--root="))
			}
		}
		res := usb.EjectWindowsUSB(root)
		enc := json.NewEncoder(os.Stdout)
		if err := enc.Encode(res); err != nil {
			fmt.Fprintf(os.Stderr, "encode error: %v\n", err)
			return true, 1
		}
		if !res.OK {
			return true, 1
		}
		return true, 0
	case "--verify-windows-usb":
		specPath := ""
		for _, arg := range args[2:] {
			if strings.HasPrefix(arg, "--spec=") {
				specPath = strings.TrimSpace(strings.TrimPrefix(arg, "--spec="))
			}
		}
		if specPath == "" {
			enc := json.NewEncoder(os.Stdout)
			_ = enc.Encode(usb.VerifyResult{OK: false, Error: "missing --spec=<path>"})
			return true, 1
		}
		raw, err := os.ReadFile(specPath)
		if err != nil {
			enc := json.NewEncoder(os.Stdout)
			_ = enc.Encode(usb.VerifyResult{OK: false, Error: fmt.Sprintf("read spec failed: %v", err)})
			return true, 1
		}
		var req usb.VerifyRequest
		if err := json.Unmarshal(raw, &req); err != nil {
			enc := json.NewEncoder(os.Stdout)
			_ = enc.Encode(usb.VerifyResult{OK: false, Error: fmt.Sprintf("decode spec failed: %v", err)})
			return true, 1
		}
		res := usb.VerifyWindowsUSBFiles(req)
		enc := json.NewEncoder(os.Stdout)
		if err := enc.Encode(res); err != nil {
			fmt.Fprintf(os.Stderr, "encode error: %v\n", err)
			return true, 1
		}
		return true, 0
	default:
		return false, 0
	}
}

func main() {
	if handled, code := handleOneShotCLICommand(os.Args); handled {
		os.Exit(code)
	}
	fmt.Printf("[INFO] Xbox 360 Companion Backend Server v%s\n", appVersion)
	a := app.NewApp()
	defer a.ReleaseHomeLock()
	if err := a.SetupPaths(); err != nil {
		fmt.Printf("[FATAL] Setup failed: %v\n", err)
		// We fallback to standard endpoint since paths are not set up yet
		telemetry.Initialize(true, "", appVersion)
		telemetry.Report("backend", "main.go", "main", fmt.Sprintf("SetupPaths failed: %v", err), "", nil, true)
		os.Exit(1)
	}

	telemetry.Initialize(a.TelemetryEnabled, a.TelemetryEndpoint, appVersion)
	telemetry.SetInstallID(a.InstallID)

	a.CopyBuffer = make([]byte, app.CopyBufferSize)
	a.LoadIAAuthFromEnv()
	a.ServerIP = app.GetOutboundIP()
	if a.ServerIP == "" {
		a.ServerIP = "0.0.0.0"
	}

	// ── Infrastructure services ─────────────────────────────────────
	dlSvc := &download.Service{App: a}
	ftpSvc := &ftp.Service{App: a}
	ftpMgr := ftp.NewManager(a, ftpSvc)
	torrentSvc := &torrent.Service{
		App:                a,
		DarwinCandidatesFn: darwinAria2cExtraCandidates,
	}

	// macOS aria2c bootstrap (no-op on other platforms)
	if err := ensureAria2cDarwinAtStartup(a, torrentSvc); err != nil {
		a.Logf("[WARN] Could not ensure aria2c on macOS: %v — Minerva torrents need aria2 (install Homebrew + brew install aria2, or set GODSEND_SKIP_ARIA2_BOOTSTRAP=1 if you use IA only)", err)
	}

	// ── Service layer ───────────────────────────────────────────────
	iaSvc := &cache.IAService{App: a}
	minervaSvc := &cache.MinervaService{App: a, Torrent: torrentSvc}
	romSvc := &cache.ROMService{App: a, IA: iaSvc}
	hfSvc := &cache.HuggingFaceService{App: a, IA: iaSvc}
	localSvc := &local.Service{App: a}
	pipelineSvc := &pipeline.Service{
		App:         a,
		IA:          iaSvc,
		Minerva:     minervaSvc,
		ROM:         romSvc,
		HuggingFace: hfSvc,
		Download:    dlSvc,
		FTP:         ftpSvc,
		Torrent:     torrentSvc,
	}

	// ── Banner ──────────────────────────────────────────────────────
	fmt.Println("╔══════════════════════════════════════════╗")
	fmt.Printf("║   Xbox 360 Companion Server v%-12s║\n", appVersion)
	fmt.Println("╚══════════════════════════════════════════╝")
	fmt.Printf("[INFO] Copy Buffer: %d MB | Serve Buffer: %d KB | FTP Buffer: %d MB\n",
		app.CopyBufferSize/1024/1024, app.ServeBufferSize/1024, app.FTPBufferSize/1024/1024)
	fmt.Printf("[INFO] Transfer folder (local ISOs): %s\n", a.TransferDir)
	fmt.Printf("[INFO] ROM install path (on Xbox): [Drive]\\%s\\[System]\\\n", a.ROMRootPath)

	// ── Initialise build-state trackers ─────────────────────────────
	a.BuildStatesMu.Lock()
	for p := range app.IACollections {
		a.BuildStates[p] = &models.BuildState{State: "idle"}
	}
	a.BuildStatesMu.Unlock()

	// ── Load persisted caches from disk ─────────────────────────────
	platformOrder := []string{"xbox360", "digital", "xbla", "dlc", "xblig", "games", "xbox"}
	var delay time.Duration
	for _, platform := range platformOrder {
		loaded := iaSvc.LoadCacheFromDisk(platform)
		if loaded {
			a.Logf("CACHE: Loaded %s from disk", platform)
			// One archive.org search: rebuilds only if the IA renamed or split
			// a collection since this cache was built (xbox and xbox360 only).
			go iaSvc.RebuildIfCollectionsChanged(platform)
		} else {
			go func(p string, d time.Duration) {
				if d > 0 {
					time.Sleep(d)
				}
				iaSvc.Build(p)
			}(platform, delay)
			delay += 800 * time.Millisecond
		}
	}

	// Minerva caches
	minervaPlatforms := []string{"xbox360", "xbox", "digital", "xbla", "dlc", "xblig", "games"}
	var minervaDelay time.Duration
	for _, mp := range minervaPlatforms {
		if minervaSvc.LoadCacheFromDisk(mp) {
			a.Logf("MINERVA CACHE: Loaded %s from disk", mp)
		} else {
			go func(p string, d time.Duration) {
				if d > 0 {
					time.Sleep(d)
				}
				minervaSvc.Build(p)
			}(mp, minervaDelay)
			minervaDelay += 1200 * time.Millisecond
		}
	}

	// ROM caches (lazy — won't block startup)
	go func() {
		for sysid := range app.ROMSystems {
			if romSvc.LoadFromDisk(sysid) {
				a.Logf("ROM CACHE: Loaded %s from disk", sysid)
			}
		}
	}()

	// HuggingFace cache (lazy — won't block startup)
	go func() {
		if iaSvc.LoadCacheFromDisk("hf_xbox360") {
			a.Logf("HUGGINGFACE CACHE: Loaded xbox360 from disk")
		} else {
			hfSvc.Build("xbox360")
		}
	}()

	// ── HTTP routes ─────────────────────────────────────────────────
	deps := &httpintf.Deps{
		App:         a,
		IA:          iaSvc,
		Minerva:     minervaSvc,
		ROM:         romSvc,
		HuggingFace: hfSvc,
		Local:       localSvc,
		Pipeline:    pipelineSvc,
		FTP:         ftpSvc,
		FTPMgr:      ftpMgr,
	}
	mux := deps.NewRouter()

	// ── Resume pending FTP jobs from previous sessions ──────────────
	go func() {
		if !a.HasHomeLock() {
			a.Logf("FTP PENDING: skipping restore because GODSEND_HOME is not locked by this instance")
			return
		}
		for _, job := range ftpSvc.LoadAllPendingFTPJobs() {
			a.Logf("FTP PENDING: Resuming job for %s (from previous session)", job.GameName)
			a.LogStatus(job.GameName, "Pending FTP", "Resumed from previous session — waiting for Xbox FTP...")
			go ftpSvc.RetryFTPJobForever(job)
		}
	}()

	// ── Restore the download queue from the previous session ────────
	// Runs after the pending-FTP restore: a job that already reached the FTP
	// stage has no queue record left, so the two never resume the same game.
	go deps.ResumeQueuedJobs()

	// ── Listen & serve ──────────────────────────────────────────────
	requestedPort, err := strconv.Atoi(a.ServerPort)
	if err != nil {
		fmt.Printf("[FATAL] invalid server port %q\n", a.ServerPort)
		os.Exit(1)
	}
	listenHost := os.Getenv("GODSEND_BIND_HOST")
	if listenHost == "" {
		listenHost = "127.0.0.1"
	}
	listener, chosenPort, err := a.ListenOnAvailablePortAt(listenHost, requestedPort)
	if err != nil {
		fmt.Printf("[FATAL] %v\n", err)
		telemetry.Report("backend", "main.go", "main", fmt.Sprintf("Listen failed on host %s port %d: %v", listenHost, requestedPort, err), "", nil, true)
		os.Exit(1)
	}
	if chosenPort != requestedPort {
		a.Logf("[INFO] Port %d was in use; listening on %d instead", requestedPort, chosenPort)
	}
	a.ServerPort = strconv.Itoa(chosenPort)
	fmt.Printf("\n[INFO] Server bind: %s:%s\n", listenHost, a.ServerPort)
	a.Logf("[INFO] GODSEND_LISTEN_PORT=%s", a.ServerPort)

	server := &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       0,
		WriteTimeout:      0,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    1 << 20,
		ConnState: func(conn net.Conn, state http.ConnState) {
			if state == http.StateNew {
				if tc, ok := conn.(*net.TCPConn); ok {
					tc.SetNoDelay(true)
					tc.SetKeepAlive(true)
					tc.SetKeepAlivePeriod(app.TCPKeepAlive)
					tc.SetWriteBuffer(app.TCPSendBuffer)
					tc.SetReadBuffer(app.TCPSendBuffer)
				}
			}
		},
	}
	a.Logf("Starting server on port %s... Server started. Please start the script on the xbox", a.ServerPort)
	if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
		fmt.Printf("[FATAL] %v\n", err)
		telemetry.Report("backend", "main.go", "main", fmt.Sprintf("Serve failed: %v", err), "", nil, true)
		os.Exit(1)
	}
}
