// manager.go — FTP Manager: centralised FTP operations for Electron-side tools.
//
// Provides both synchronous utility operations (list, mkdir, delete, rename, ping,
// drives, batch) and asynchronous trackable jobs (upload, copy, move-game,
// upload-scripts) with progress reporting via ManagerJob.
package ftp

import (
	"bytes"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net/textproto"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"godsend/app"

	goftp "github.com/jlaffaye/ftp"
)

// ── Manager tracks async FTP jobs ─────────────────────────────────────

// Manager provides FTP Manager operations (synchronous + async/tracked).
type Manager struct {
	App    *app.App
	FTP    *Service // underlying game-transfer FTP service (reuse connect helpers)
	nextID int64

	mu   sync.RWMutex
	jobs map[int64]*ManagerJob
}

// ManagerJobState is the state of an async FTP job.
type ManagerJobState string

const (
	JobQueued     ManagerJobState = "Queued"
	JobProcessing ManagerJobState = "Processing"
	JobReady      ManagerJobState = "Ready"
	JobError      ManagerJobState = "Error"
)

// ManagerJob represents an async FTP job tracked by the Manager.
type ManagerJob struct {
	ID         int64           `json:"id"`
	Name       string          `json:"name"`
	RemotePath string          `json:"remotePath"`
	State      ManagerJobState `json:"state"`
	Progress   int             `json:"progress"` // 0-100
	Detail     string          `json:"detail,omitempty"`
	Speed      string          `json:"speed,omitempty"`
	Error      string          `json:"error,omitempty"`
	CreatedAt  time.Time       `json:"createdAt"`
}

// NewManager creates a Manager.
func NewManager(a *app.App, ftpSvc *Service) *Manager {
	return &Manager{
		App:  a,
		FTP:  ftpSvc,
		jobs: make(map[int64]*ManagerJob),
	}
}

func (m *Manager) nextJobID() int64 {
	return atomic.AddInt64(&m.nextID, 1)
}

func (m *Manager) storeJob(j *ManagerJob) {
	m.mu.Lock()
	m.jobs[j.ID] = j
	m.mu.Unlock()
}

// ListJobs returns all tracked async jobs.
func (m *Manager) ListJobs() []*ManagerJob {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := make([]*ManagerJob, 0, len(m.jobs))
	for _, j := range m.jobs {
		out = append(out, j)
	}
	sort.Slice(out, func(i, k int) bool { return out[i].ID < out[k].ID })
	return out
}

// RemoveJob removes a completed/failed job from tracking.
func (m *Manager) RemoveJob(id int64) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.jobs[id]; ok {
		delete(m.jobs, id)
		return true
	}
	return false
}

// ── FTP connection helper (short-lived for utility ops) ───────────────

func (m *Manager) connect(ip string) (*goftp.ServerConn, error) {
	return m.FTP.ConnectToXboxFTP(ip)
}

// ── Synchronous utility operations ────────────────────────────────────

// DirEntry describes one entry in an FTP directory listing.
type DirEntry struct {
	Name string `json:"name"`
	Type string `json:"type"` // "dir" or "file"
	Size int64  `json:"size"`
}

// List returns the contents of a remote directory.
func (m *Manager) List(ip, remotePath string) ([]DirEntry, error) {
	c, err := m.connect(ip)
	if err != nil {
		return nil, err
	}
	defer m.FTP.QuitConn(c)

	if remotePath != "" {
		if err := c.ChangeDir(remotePath); err != nil {
			return nil, fmt.Errorf("CWD %s: %w", remotePath, err)
		}
	}
	entries, err := c.List("")
	if err != nil {
		return nil, fmt.Errorf("LIST %s: %w", remotePath, err)
	}
	out := make([]DirEntry, 0, len(entries))
	for _, e := range entries {
		t := "file"
		if e.Type == goftp.EntryTypeFolder {
			t = "dir"
		}
		out = append(out, DirEntry{Name: e.Name, Type: t, Size: int64(e.Size)})
	}
	return out, nil
}

// Ping tests FTP connectivity to an Xbox.
func (m *Manager) Ping(ip string) error {
	c, err := m.connect(ip)
	if err != nil {
		return err
	}
	m.FTP.QuitConn(c)
	return nil
}

// Mkdir creates a directory (including parents) on the Xbox via FTP.
func (m *Manager) Mkdir(ip, remotePath string) error {
	c, err := m.connect(ip)
	if err != nil {
		return err
	}
	defer m.FTP.QuitConn(c)
	MkdirAll(c, remotePath)
	return nil
}

// Delete removes a remote file or directory (tries file first, then dir).
//
// Aurora's FTP server replies "550 No such directory" to absolute-path
// DELE / RMD, so we CWD to the parent first and delete the leaf relatively
// — same workaround the LIST / RETR paths in ScanInstalledContent use.
func (m *Manager) Delete(ip, remotePath string) error {
	c, err := m.connect(ip)
	if err != nil {
		return err
	}
	defer m.FTP.QuitConn(c)

	parent, leaf := splitFTPPath(remotePath)
	if parent != "" {
		if err := c.ChangeDir(parent); err != nil {
			m.App.Logf("FTP DELETE: CWD %s failed: %v — falling back to absolute DELE", parent, err)
		}
	}
	target := leaf
	if target == "" {
		target = remotePath
	}
	if err := c.Delete(target); err != nil {
		m.App.Logf("FTP DELETE: DELE %s failed (%v) — trying as directory", target, err)
		// Maybe it's a directory; recursion still uses absolute path for safety.
		return m.removeDirRecursive(c, remotePath)
	}
	return nil
}

// splitFTPPath splits an absolute FTP path "/a/b/c" into ("/a/b", "c").
// Returns ("", path) when the path has no slash separator.
func splitFTPPath(p string) (parent, leaf string) {
	idx := strings.LastIndex(p, "/")
	if idx < 0 {
		return "", p
	}
	parent = p[:idx]
	if parent == "" {
		parent = "/"
	}
	leaf = p[idx+1:]
	return parent, leaf
}

// removeDirRecursive removes a directory and all its contents recursively.
func (m *Manager) removeDirRecursive(c *goftp.ServerConn, remotePath string) error {
	if err := c.ChangeDir(remotePath); err != nil {
		return c.RemoveDirRecur(remotePath)
	}
	entries, err := c.List("")
	if err != nil {
		return c.RemoveDirRecur(remotePath)
	}
	for _, e := range entries {
		if e.Name == "." || e.Name == ".." {
			continue
		}
		child := remotePath + "/" + e.Name
		if e.Type == goftp.EntryTypeFolder {
			if err := m.removeDirRecursive(c, child); err != nil {
				return err
			}
		} else {
			if err := c.Delete(child); err != nil {
				return err
			}
		}
	}
	return c.RemoveDir(remotePath)
}

// Rename renames (or moves) a remote file or directory.
// Same Aurora-FTP absolute-path quirk as Delete — CWD to the source's parent
// then rename leaf → (relative or absolute) target.
func (m *Manager) Rename(ip, from, to string) error {
	c, err := m.connect(ip)
	if err != nil {
		return err
	}
	defer m.FTP.QuitConn(c)
	fromParent, fromLeaf := splitFTPPath(from)
	if fromParent != "" {
		if err := c.ChangeDir(fromParent); err != nil {
			m.App.Logf("FTP RENAME: CWD %s failed: %v — falling back to absolute RNFR", fromParent, err)
			return c.Rename(from, to)
		}
	}
	// If src and dst share a parent, rename to bare leaf; otherwise pass
	// absolute target (Aurora handles RNTO with an absolute path).
	toParent, toLeaf := splitFTPPath(to)
	target := to
	if fromParent == toParent && toLeaf != "" {
		target = toLeaf
	}
	src := fromLeaf
	if src == "" {
		src = from
	}
	return c.Rename(src, target)
}

// Size returns the size of a remote file.
func (m *Manager) Size(ip, remotePath string) (int64, error) {
	c, err := m.connect(ip)
	if err != nil {
		return 0, err
	}
	defer m.FTP.QuitConn(c)
	return ftpFileSize(c, remotePath)
}

// Shown on screen as they are; see downloadIncompleteMsg.
var (
	errFileNotDelivered = errors.New("O Xbox 360 não entregou o arquivo inteiro. A cópia incompleta foi descartada e nada foi apagado do console. Confira se o console está ligado na Aurora e tente de novo.")
	errFileNotStored    = errors.New("O arquivo não chegou inteiro ao Xbox 360, e o que ficou lá está incompleto. Confira se há espaço livre na unidade de destino e tente de novo.")
)

// confirmStored is checkStoredSize with an error fit for the screen; the details go to the log.
func (m *Manager) confirmStored(c *goftp.ServerConn, remotePath string, sent int64) error {
	if err := checkStoredSize(c, remotePath, sent); err != nil {
		m.App.Logf("FTP UPLOAD %s: %v", remotePath, err)
		return errFileNotStored
	}
	return nil
}

// storeAndConfirm sends r to remotePath and verifies the stored size on the console.
// Console/network failures are logged in full and mapped to errFileNotStored so raw
// FTP replies (e.g. 426/550) do not reach the UI; local PC I/O errors keep their cause.
func (m *Manager) storeAndConfirm(c *goftp.ServerConn, remotePath string, r io.Reader, sent int64) error {
	if err := c.Stor(remotePath, r); err != nil {
		var local *os.PathError
		if errors.As(err, &local) {
			return err
		}
		m.App.Logf("FTP UPLOAD %s: %v", remotePath, err)
		return errFileNotStored
	}
	return m.confirmStored(c, remotePath, sent)
}

// retrieveAndConfirm copies remotePath into w and verifies that every byte arrived. Console/network
// failures are logged in full and mapped to errFileNotDelivered; local PC I/O errors keep their cause.
func (m *Manager) retrieveAndConfirm(c *goftp.ServerConn, remotePath string, w io.Writer) error {
	resp, err := c.Retr(remotePath)
	if err != nil {
		return fmt.Errorf("RETR %s: %v", remotePath, err)
	}
	n, err := io.Copy(w, resp)
	if closeErr := resp.Close(); err == nil {
		err = closeErr
	}
	var local *os.PathError
	if errors.As(err, &local) {
		return err // the PC failed (disk full, file blocked), not the console
	}
	if err != nil {
		m.App.Logf("FTP DOWNLOAD %s: %d bytes: %v", remotePath, n, err)
		return errFileNotDelivered
	}
	// Aurora answers 226 even when it could not read the rest of the file.
	size, ok := m.lookupRemoteFileSize(c, remotePath)
	if !ok || !ftpSizeMatches(size, n) {
		if !ok {
			m.App.Logf("FTP DOWNLOAD %s: vieram %d bytes; tamanho remoto indisponível", remotePath, n)
		} else {
			m.App.Logf("FTP DOWNLOAD %s: vieram %d bytes; esperado %d", remotePath, n, size)
		}
		return errFileNotDelivered
	}
	return nil
}

// DownloadFile downloads a remote file to a local path; see downloadFile.
func (m *Manager) DownloadFile(ip, remotePath, localPath string) error {
	c, err := m.connect(ip)
	if err != nil {
		return err
	}
	defer m.FTP.QuitConn(c)
	return m.downloadFile(c, remotePath, localPath)
}

// downloadFile downloads over an open connection. localPath only changes when the whole file
// arrived, so a cut download neither passes for a backup nor replaces an older one
// [[ftp-backup-de-saves-e-envio-de-arquivos-dizem-pronto-com-copia-cortada_2026-12-31T12-06]].
func (m *Manager) downloadFile(c *goftp.ServerConn, remotePath, localPath string) error {
	dir := filepath.Dir(localPath)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return fmt.Errorf("create local dir: %w", err)
	}
	partPath := localPath + ".part"
	f, err := os.Create(partPath)
	if err != nil {
		return fmt.Errorf("create local file: %w", err)
	}
	defer os.Remove(partPath) // after the rename there is nothing left to remove
	err = m.retrieveAndConfirm(c, remotePath, f)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return os.Rename(partPath, localPath)
}

// UploadSingleFile uploads a local file to a remote path.
func (m *Manager) UploadSingleFile(ip, localPath, remotePath string) error {
	c, err := m.connect(ip)
	if err != nil {
		return err
	}
	defer m.FTP.QuitConn(c)
	return m.uploadFile(c, localPath, remotePath)
}

// uploadFile sends a local file over an open connection and verifies the size kept by the console.
func (m *Manager) uploadFile(c *goftp.ServerConn, localPath, remotePath string) error {
	f, err := os.Open(localPath)
	if err != nil {
		return fmt.Errorf("open %s: %v", localPath, err)
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return err
	}
	return m.storeAndConfirm(c, remotePath, f, info.Size())
}

// ListDrives returns Xbox storage drives visible via FTP.
func (m *Manager) ListDrives(ip string) ([]string, error) {
	c, err := m.connect(ip)
	if err != nil {
		return nil, err
	}
	defer m.FTP.QuitConn(c)

	entries, err := c.List("/")
	if err != nil {
		return nil, fmt.Errorf("LIST /: %v", err)
	}
	var drives []string
	for _, e := range entries {
		if e.Type != goftp.EntryTypeFolder {
			continue
		}
		d := e.Name + ":"
		// Only include drives matching Hdd<N> or Usb<N> (e.g. Hdd1, Usb0).
		lower := strings.ToLower(e.Name)
		if len(lower) >= 4 && lower[len(lower)-1] >= '0' && lower[len(lower)-1] <= '9' &&
			(strings.HasPrefix(lower, "hdd") || strings.HasPrefix(lower, "usb")) {
			drives = append(drives, d)
		}
	}
	return drives, nil
}

// ── FTP Test (verbose diagnostics) ────────────────────────────────────

// TestResult holds the outcome of a verbose FTP connectivity test.
type TestResult struct {
	OK           bool     `json:"ok"`
	Log          []string `json:"log"`
	FailureStage string   `json:"failureStage,omitempty"` // "dial" | "login" | "not_xbox"
	Error        string   `json:"error,omitempty"`        // raw technical error for local log and telemetry
	IsXbox       bool     `json:"isXbox"`                 // true when root listing contains Xbox 360 storage drives
	ListError    string   `json:"listError,omitempty"`    // non-empty when login succeeded but LIST / failed
	Drives       []string `json:"drives,omitempty"`       // Xbox 360 drives found in root listing (e.g. Hdd1, Usb0)
}

// isXboxRootDrive reports whether an FTP root folder name matches an Xbox 360
// storage mount exposed by Aurora, Freestyle Dash, or XeXMenu (Hdd1, Usb0,
// HddX, IntMu, OnBoardMU, UsbMU0, MemUnit0, MU0, etc.).
func isXboxRootDrive(name string) bool {
	lower := strings.TrimSuffix(strings.ToLower(strings.TrimSpace(name)), ":")
	if lower == "" {
		return false
	}
	switch lower {
	case "hddx", "intmu", "onboardmu":
		return true
	}
	if strings.HasPrefix(lower, "hdd") && len(lower) == 4 && lower[3] >= '0' && lower[3] <= '9' {
		return true
	}
	if strings.HasPrefix(lower, "usb") && len(lower) == 4 && lower[3] >= '0' && lower[3] <= '9' {
		return true
	}
	if strings.HasPrefix(lower, "mu") && len(lower) == 3 && lower[2] >= '0' && lower[2] <= '9' {
		return true
	}
	if strings.HasPrefix(lower, "usbmu") && len(lower) == 6 && lower[5] >= '0' && lower[5] <= '9' {
		return true
	}
	if strings.HasPrefix(lower, "memunit") && len(lower) == 8 && lower[7] >= '0' && lower[7] <= '9' {
		return true
	}
	return false
}

// Test performs a verbose FTP connectivity test and returns a log of steps.
// When password is nil, the configured default FTP password is used; an explicit
// pointer to "" tests a blank password (supported by Aurora).
func (m *Manager) Test(ip, user string, password *string) *TestResult {
	pass := m.App.FTPPassword
	if password != nil {
		pass = *password
	}
	return m.testWithPort(ip, app.FTPPort, user, pass)
}

func (m *Manager) testWithPort(ip string, port int, user, password string) *TestResult {
	r := &TestResult{Log: []string{}}
	logLine := func(s string) { r.Log = append(r.Log, s) }

	if user == "" {
		user = m.App.FTPUsername
	}

	logLine(fmt.Sprintf("[TEST] Connecting to %s:%d as %s...", ip, port, user))
	c, err := goftp.Dial(fmt.Sprintf("%s:%d", ip, port),
		goftp.DialWithTimeout(15*time.Second), goftp.DialWithDisabledEPSV(true), goftp.DialWithDisabledUTF8(true))
	if err != nil {
		r.FailureStage = "dial"
		r.Error = err.Error()
		logLine(fmt.Sprintf("[TEST] FAILED: %v", err))
		return r
	}
	defer m.FTP.QuitConn(c)

	if err := c.Login(user, password); err != nil {
		r.FailureStage = "login"
		r.Error = err.Error()
		logLine(fmt.Sprintf("[TEST] Login FAILED: %v", err))
		return r
	}
	logLine("[TEST] Login successful.")

	logLine("[TEST] Sending PWD...")
	pwd, err := c.CurrentDir()
	if err != nil {
		logLine(fmt.Sprintf("[TEST] PWD failed: %v", err))
	} else {
		logLine(fmt.Sprintf("[TEST] Working directory: %s", pwd))
	}

	logLine("[TEST] Listing root directory...")
	entries, err := c.List("/")
	if err != nil {
		r.ListError = err.Error()
		logLine(fmt.Sprintf("[TEST] LIST failed: %v", err))
	} else {
		var xboxDrives []string
		for _, e := range entries {
			kind := "FILE"
			if e.Type == goftp.EntryTypeFolder {
				kind = "DIR "
				if isXboxRootDrive(e.Name) {
					xboxDrives = append(xboxDrives, e.Name)
				}
			}
			logLine(fmt.Sprintf("  %s %s  (%d bytes)", kind, e.Name, e.Size))
		}
		if len(xboxDrives) > 0 {
			r.IsXbox = true
			r.Drives = xboxDrives
		} else {
			r.FailureStage = "not_xbox"
			r.Error = "FTP root listing has no Xbox 360 drives (Hdd1/Usb0)"
			logLine("[TEST] Not an Xbox 360 FTP server (no Hdd1/Usb0 drives in root directory).")
			return r
		}
	}
	logLine("[TEST] Connection test PASSED.")
	r.OK = true
	return r
}

// ── Batch operation ───────────────────────────────────────────────────

// BatchOp describes one operation in a batch request.
type BatchOp struct {
	Op         string `json:"op"`                    // "list", "size", "download_base64", "upload_base64", "ensure_dir", "remove", "remove_dir", "cd", "pwd"
	Path       string `json:"path,omitempty"`        // remote path
	LocalPath  string `json:"local_path,omitempty"`  // for download/upload to local filesystem
	Data       string `json:"data,omitempty"`        // base64 payload for upload_base64
	RemotePath string `json:"remote_path,omitempty"` // alias for path in some ops
}

// BatchResult holds the result of one batch operation.
type BatchResult struct {
	OK    bool        `json:"ok"`
	Error string      `json:"error,omitempty"`
	Data  interface{} `json:"data,omitempty"`
}

// BatchTry is like Batch but gives up if the per-IP FTP semaphore isn't
// available within lockWait. Used for background polls (Aurora library
// fingerprint check, prefetch) so they don't queue forever behind a
// long-running upload.
func (m *Manager) BatchTry(ip string, ops []BatchOp, lockWait time.Duration) ([]BatchResult, error) {
	c, err := m.FTP.TryConnectToXboxFTP(ip, lockWait)
	if err != nil {
		return nil, err
	}
	defer m.FTP.QuitConn(c)
	return m.runBatchOps(c, ops), nil
}

// Batch executes multiple FTP operations over a single connection.
func (m *Manager) Batch(ip string, ops []BatchOp) []BatchResult {
	results := make([]BatchResult, len(ops))

	c, err := m.connect(ip)
	if err != nil {
		for i := range results {
			results[i] = BatchResult{OK: false, Error: err.Error()}
		}
		return results
	}
	defer m.FTP.QuitConn(c)
	return m.runBatchOps(c, ops)
}

// runBatchOps executes ops on an already-acquired FTP connection.
func (m *Manager) runBatchOps(c *goftp.ServerConn, ops []BatchOp) []BatchResult {
	results := make([]BatchResult, len(ops))
	for i, op := range ops {
		p := op.Path
		if p == "" {
			p = op.RemotePath
		}

		switch op.Op {
		case "list":
			if p != "" {
				if err := c.ChangeDir(p); err != nil {
					results[i] = BatchResult{OK: false, Error: fmt.Sprintf("CWD %s: %v", p, err)}
					continue
				}
			}
			entries, err := c.List("")
			if err != nil {
				results[i] = BatchResult{OK: false, Error: err.Error()}
			} else {
				de := make([]DirEntry, 0, len(entries))
				for _, e := range entries {
					t := "file"
					if e.Type == goftp.EntryTypeFolder {
						t = "dir"
					}
					de = append(de, DirEntry{Name: e.Name, Type: t, Size: int64(e.Size)})
				}
				results[i] = BatchResult{OK: true, Data: de}
			}

		case "size":
			sz, err := ftpFileSize(c, p)
			if err != nil {
				results[i] = BatchResult{OK: false, Error: err.Error()}
			} else {
				results[i] = BatchResult{OK: true, Data: sz}
			}

		case "download":
			// Download to local filesystem path
			if err := m.downloadFile(c, p, op.LocalPath); err != nil {
				results[i] = BatchResult{OK: false, Error: err.Error()}
			} else {
				results[i] = BatchResult{OK: true}
			}

		case "download_base64":
			var buf bytes.Buffer
			if err := m.retrieveAndConfirm(c, p, &buf); err != nil {
				results[i] = BatchResult{OK: false, Error: err.Error()}
			} else {
				results[i] = BatchResult{OK: true, Data: base64.StdEncoding.EncodeToString(buf.Bytes())}
			}

		case "upload":
			if err := m.uploadFile(c, op.LocalPath, p); err != nil {
				results[i] = BatchResult{OK: false, Error: err.Error()}
			} else {
				results[i] = BatchResult{OK: true}
			}

		case "upload_base64":
			data, err := base64.StdEncoding.DecodeString(op.Data)
			if err != nil {
				results[i] = BatchResult{OK: false, Error: "base64 decode: " + err.Error()}
				continue
			}
			if err := m.storeAndConfirm(c, p, bytes.NewReader(data), int64(len(data))); err != nil {
				results[i] = BatchResult{OK: false, Error: err.Error()}
			} else {
				results[i] = BatchResult{OK: true}
			}

		case "ensure_dir":
			MkdirAll(c, p)
			results[i] = BatchResult{OK: true}

		case "remove":
			if err := c.Delete(p); err != nil {
				results[i] = BatchResult{OK: false, Error: err.Error()}
			} else {
				results[i] = BatchResult{OK: true}
			}

		case "remove_dir":
			if err := m.removeDirRecursive(c, p); err != nil {
				results[i] = BatchResult{OK: false, Error: err.Error()}
			} else {
				results[i] = BatchResult{OK: true}
			}

		case "cd":
			if err := c.ChangeDir(p); err != nil {
				results[i] = BatchResult{OK: false, Error: err.Error()}
			} else {
				results[i] = BatchResult{OK: true}
			}

		case "pwd":
			dir, err := c.CurrentDir()
			if err != nil {
				results[i] = BatchResult{OK: false, Error: err.Error()}
			} else {
				results[i] = BatchResult{OK: true, Data: dir}
			}

		default:
			results[i] = BatchResult{OK: false, Error: "unknown batch op: " + op.Op}
		}
	}
	return results
}

// ── Async jobs ────────────────────────────────────────────────────────

// Upload starts an async job that uploads local files/folders to a remote path.
// Returns the job IDs immediately.
func (m *Manager) Upload(ip string, localPaths []string, remotePath string) []*ManagerJob {
	var jobs []*ManagerJob
	for _, lp := range localPaths {
		id := m.nextJobID()
		name := filepath.Base(lp)
		j := &ManagerJob{
			ID:         id,
			Name:       name,
			RemotePath: remotePath + "/" + name,
			State:      JobQueued,
			CreatedAt:  time.Now(),
		}
		m.storeJob(j)
		jobs = append(jobs, j)

		go m.doUpload(ip, lp, remotePath+"/"+name, j)
	}
	return jobs
}

func (m *Manager) doUpload(ip, localPath, remotePath string, j *ManagerJob) {
	j.State = JobProcessing
	c, err := m.connect(ip)
	if err != nil {
		j.State = JobError
		j.Error = err.Error()
		return
	}
	defer m.FTP.QuitConn(c)

	info, err := os.Stat(localPath)
	if err != nil {
		j.State = JobError
		j.Error = err.Error()
		return
	}

	if info.IsDir() {
		if err := m.uploadDirRecursive(c, localPath, remotePath, j); err != nil {
			j.State = JobError
			j.Error = err.Error()
			return
		}
	} else {
		// Single file upload with progress
		f, err := os.Open(localPath)
		if err != nil {
			j.State = JobError
			j.Error = err.Error()
			return
		}
		defer f.Close()

		// Ensure parent dir exists
		if idx := strings.LastIndex(remotePath, "/"); idx > 0 {
			MkdirAll(c, remotePath[:idx])
		}

		pr := &managerProgressReader{
			reader: f,
			total:  info.Size(),
			job:    j,
		}
		if err := m.storeAndConfirm(c, remotePath, pr, info.Size()); err != nil {
			j.State = JobError
			j.Error = err.Error()
			return
		}
	}
	j.State = JobReady
	j.Progress = 100
}

// uploadDirRecursive uploads a local directory tree to a remote path.
func (m *Manager) uploadDirRecursive(c *goftp.ServerConn, localDir, remoteDir string, j *ManagerJob) error {
	MkdirAll(c, remoteDir)

	// First pass: count total size
	var totalSize int64
	filepath.Walk(localDir, func(_ string, info os.FileInfo, err error) error {
		if err == nil && !info.IsDir() {
			totalSize += info.Size()
		}
		return nil
	})

	var uploaded int64
	return filepath.Walk(localDir, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(localDir, path)
		rel = strings.ReplaceAll(rel, "\\", "/")
		remote := remoteDir + "/" + rel
		if info.IsDir() {
			if rel != "." {
				c.MakeDir(remote)
			}
			return nil
		}

		f, err := os.Open(path)
		if err != nil {
			return err
		}
		defer f.Close()

		pr := &managerProgressReader{
			reader:    f,
			total:     info.Size(),
			job:       j,
			baseBytes: uploaded,
			totalAll:  totalSize,
		}
		if err := m.storeAndConfirm(c, remote, pr, info.Size()); err != nil {
			return err
		}
		uploaded += info.Size()
		if totalSize > 0 {
			j.Progress = int(float64(uploaded) / float64(totalSize) * 100)
		}
		return nil
	})
}

// Copy starts an async job that copies a remote file/directory to a new location
// (download to temp + reupload — Xbox FTP has no server-side copy).
func (m *Manager) Copy(ip, src, dst string, isDir bool) *ManagerJob {
	id := m.nextJobID()
	j := &ManagerJob{
		ID:         id,
		Name:       fmt.Sprintf("Copy: %s → %s", filepath.Base(src), dst),
		RemotePath: dst,
		State:      JobQueued,
		CreatedAt:  time.Now(),
	}
	m.storeJob(j)
	go m.doCopy(ip, src, dst, isDir, j)
	return j
}

func (m *Manager) doCopy(ip, src, dst string, isDir bool, j *ManagerJob) {
	j.State = JobProcessing
	j.Detail = "Connecting…"

	tmpDir := filepath.Join(m.App.ToolsDir, "Temp", fmt.Sprintf("godsend-ftp-copy-%d", time.Now().UnixNano()))
	os.MkdirAll(tmpDir, 0755)
	defer os.RemoveAll(tmpDir)

	c, err := m.connect(ip)
	if err != nil {
		j.State = JobError
		j.Error = err.Error()
		return
	}
	defer m.FTP.QuitConn(c)

	if isDir {
		// Measure remote size for accurate progress
		j.Detail = "Scanning size…"
		totalBytes := m.remoteDirSize(c, src)

		// Phase 1: Download (0–50%)
		j.Progress = 0
		j.Detail = "Downloading from Xbox…"
		localDir := filepath.Join(tmpDir, filepath.Base(src))
		var downloaded int64
		if err := m.downloadDirTracked(c, src, localDir, j, 0, 50, &totalBytes, &downloaded); err != nil {
			j.State = JobError
			j.Error = transferError("download: ", err, downloadIncompleteMsg)
			m.App.Logf("FTP COPY %s: download failed: %v", src, err)
			return
		}

		// Phase 2: Upload (50–100%)
		j.Progress = 50
		j.Detail = "Uploading to Xbox…"
		j.Speed = ""
		if err := m.uploadDirTracked(c, localDir, dst, j, 50, 100, totalBytes); err != nil {
			j.State = JobError
			j.Error = transferError("upload: ", err, uploadIncompleteMsg)
			m.App.Logf("FTP COPY %s: upload failed: %v", src, err)
			return
		}
	} else {
		// Single file — measure size for progress
		j.Detail = "Scanning size…"
		fileSize := m.remoteFileSize(c, src)
		totalBytes := fileSize

		// Phase 1: Download (0–50%)
		j.Progress = 0
		j.Detail = "Downloading " + filepath.Base(src)
		localFile := filepath.Join(tmpDir, filepath.Base(src))
		var downloaded int64
		if err := m.downloadSingleFileTracked(c, src, localFile, fileSize, j, 0, 50, &totalBytes, &downloaded); err != nil {
			j.State = JobError
			j.Error = transferError("download: ", err, downloadIncompleteMsg)
			m.App.Logf("FTP COPY %s: download failed: %v", src, err)
			return
		}

		// Phase 2: Upload (50–100%)
		j.Progress = 50
		j.Detail = "Uploading " + filepath.Base(src)
		j.Speed = ""
		f, err := os.Open(localFile)
		if err != nil {
			j.State = JobError
			j.Error = err.Error()
			return
		}
		pr := &managerProgressReader{
			reader:       f,
			total:        fileSize,
			job:          j,
			baseProgress: 50,
			maxProgress:  100,
		}
		err = c.Stor(dst, pr)
		f.Close()
		if err == nil {
			err = checkStoredSize(c, dst, downloaded)
		}
		if err != nil {
			j.State = JobError
			j.Error = transferError("upload: ", err, uploadIncompleteMsg)
			m.App.Logf("FTP COPY %s: upload failed: %v", src, err)
			return
		}
	}
	j.State = JobReady
	j.Progress = 100
	j.Detail = "Done"
	j.Speed = ""
}

// MoveGame starts an async job that moves a game between Xbox drives.
// Tries FTP RENAME first (same-drive); falls back to download+upload+delete (cross-drive).
func (m *Manager) MoveGame(ip, gameName, srcDrive, directory, targetDrive string) *ManagerJob {
	dirNorm := strings.ReplaceAll(directory, "\\", "/")
	dirNorm = strings.TrimLeft(dirNorm, "/")
	srcPath := "/" + srcDrive + "/" + dirNorm
	dstDriveClean := strings.TrimSuffix(targetDrive, ":")
	dstPath := "/" + dstDriveClean + "/" + dirNorm

	id := m.nextJobID()
	j := &ManagerJob{
		ID:         id,
		Name:       fmt.Sprintf("Move: %s → %s", gameName, dstDriveClean),
		RemotePath: dstPath,
		State:      JobQueued,
		CreatedAt:  time.Now(),
	}
	m.storeJob(j)
	go m.doMoveGame(ip, gameName, srcPath, dstPath, j)
	return j
}

func (m *Manager) doMoveGame(ip, gameName, srcPath, dstPath string, j *ManagerJob) {
	j.State = JobProcessing
	j.Detail = "Connecting…"
	m.App.Logf("FTP MOVE %s: connecting to %s", gameName, ip)

	c, err := m.connect(ip)
	if err != nil {
		j.State = JobError
		j.Error = err.Error()
		m.App.Logf("FTP MOVE %s: connect failed: %v", gameName, err)
		return
	}
	// c is replaced before the upload: close the one in use, or this console's FTP lock is never released.
	defer func() { m.FTP.QuitConn(c) }()

	// Ensure destination parent exists
	dstParent := dstPath[:strings.LastIndex(dstPath, "/")]
	if dstParent != "" {
		MkdirAll(c, dstParent)
	}

	// Try FTP RENAME (works for same-drive moves)
	j.Detail = "Attempting same-drive rename…"
	m.App.Logf("FTP MOVE %s: attempting rename %s → %s", gameName, srcPath, dstPath)
	if err := c.Rename(srcPath, dstPath); err == nil {
		j.State = JobReady
		j.Progress = 100
		j.Detail = "Done"
		j.Speed = ""
		m.App.Logf("FTP MOVE %s: rename succeeded — done", gameName)
		return
	}
	m.App.Logf("FTP MOVE %s: rename not supported cross-drive, falling back to download+reupload", gameName)

	// Measure remote directory size for accurate progress
	j.Detail = "Scanning game size…"
	totalBytes := m.remoteDirSize(c, srcPath)
	m.App.Logf("FTP MOVE %s: total size = %d bytes", gameName, totalBytes)

	// Fallback: download → upload → delete source
	tmpDir := filepath.Join(m.App.ToolsDir, "Temp", fmt.Sprintf("godsend-move-%d", time.Now().UnixNano()))
	os.MkdirAll(tmpDir, 0755)
	defer os.RemoveAll(tmpDir)

	// Phase 1: Download (progress 0–45%)
	j.Progress = 0
	j.Detail = "Downloading from Xbox…"
	localDir := filepath.Join(tmpDir, filepath.Base(srcPath))
	m.App.Logf("FTP MOVE %s: downloading from %s to temp", gameName, srcPath)
	var downloaded int64
	if err := m.downloadDirTracked(c, srcPath, localDir, j, 0, 45, &totalBytes, &downloaded); err != nil {
		j.State = JobError
		j.Error = transferError("download: ", err, downloadIncompleteMsg)
		m.App.Logf("FTP MOVE %s: download failed: %v", gameName, err)
		return
	}

	j.Progress = 45
	j.Detail = "Reconnecting for upload…"
	j.Speed = ""
	m.App.Logf("FTP MOVE %s: uploading to %s", gameName, dstPath)

	// Re-connect in case the download took a long time
	m.FTP.QuitConn(c)
	c, err = m.connect(ip)
	if err != nil {
		j.State = JobError
		j.Error = "reconnect for upload: " + err.Error()
		return
	}

	// Phase 2: Upload (progress 45–90%)
	j.Detail = "Uploading to Xbox…"
	if err := m.uploadDirTracked(c, localDir, dstPath, j, 45, 90, totalBytes); err != nil {
		j.State = JobError
		j.Error = transferError("upload: ", err, uploadIncompleteMsg)
		m.App.Logf("FTP MOVE %s: upload failed: %v", gameName, err)
		return
	}

	// Phase 3: Cleanup (progress 90–100%)
	j.Progress = 90
	j.Detail = "Removing source files…"
	j.Speed = ""
	m.App.Logf("FTP MOVE %s: removing source %s", gameName, srcPath)
	if err := m.removeDirRecursive(c, srcPath); err != nil {
		m.App.Logf("FTP MOVE %s: WARNING: could not remove source: %v", gameName, err)
	}

	j.State = JobReady
	j.Progress = 100
	j.Detail = "Done"
	j.Speed = ""
	m.App.Logf("FTP MOVE %s: complete", gameName)
}

// UploadScripts uploads Aurora scripts to the Xbox with state.lua patching.
func (m *Manager) UploadScripts(ip, scriptsDir, remotePath, serverIP, serverPort string) *ManagerJob {
	id := m.nextJobID()
	j := &ManagerJob{
		ID:         id,
		Name:       "Upload Aurora Scripts",
		RemotePath: remotePath,
		State:      JobQueued,
		CreatedAt:  time.Now(),
	}
	m.storeJob(j)
	go m.doUploadScripts(ip, scriptsDir, remotePath, serverIP, serverPort, j)
	return j
}

func (m *Manager) doUploadScripts(ip, scriptsDir, remotePath, serverIP, serverPort string, j *ManagerJob) {
	j.State = JobProcessing
	m.App.Logf("FTP SCRIPTS: uploading from %s to %s:%s", scriptsDir, ip, remotePath)

	c, err := m.connect(ip)
	if err != nil {
		j.State = JobError
		j.Error = err.Error()
		return
	}
	defer m.FTP.QuitConn(c)

	// Read before the upload: after a refused STOR no data channel is opened again in this session
	// (scriptsDestDiagnosis) [[ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40]].
	drives := m.scriptsDrives(c)
	// The whole text goes in before the state: the Electron returns job.error as soon as it sees Error.
	fail := func(text string, err error) {
		j.Error = text + scriptsDestDiagnosis(c, err, remotePath, drives)
		j.State = JobError
	}

	MkdirAll(c, remotePath)

	entries, err := os.ReadDir(scriptsDir)
	if err != nil {
		j.State = JobError
		j.Error = "read scripts dir: " + err.Error()
		return
	}

	total := len(entries)
	for i, entry := range entries {
		localFile := filepath.Join(scriptsDir, entry.Name())

		if entry.IsDir() {
			if err := m.uploadDirSimple(c, localFile, remotePath+"/"+entry.Name()); err != nil {
				fail(fmt.Sprintf("upload %s: %v", entry.Name(), err), err)
				return
			}
		} else {
			// For state.lua, patch BRAIN_IP and PORT before uploading
			if entry.Name() == "state.lua" && serverIP != "" {
				if err := m.uploadPatchedStateLua(c, localFile, remotePath+"/state.lua", serverIP, serverPort); err != nil {
					fail("patch state.lua: "+err.Error(), err)
					return
				}
			} else {
				f, err := os.Open(localFile)
				if err != nil {
					j.State = JobError
					j.Error = fmt.Sprintf("open %s: %v", entry.Name(), err)
					return
				}
				// The 226 does not prove the whole file was kept, so confirm the size; the Stor
				// error stays raw on purpose (the 550 the console gives must reach j.Error)
				// [[ftp-envio-dos-scripts-da-aurora-diz-pronto-com-arquivo-cortado_2026-12-31T20-31]].
				var info os.FileInfo
				info, err = f.Stat()
				if err == nil {
					err = c.Stor(remotePath+"/"+entry.Name(), f)
				}
				f.Close()
				if err == nil {
					err = m.confirmStored(c, remotePath+"/"+entry.Name(), info.Size())
				}
				if err != nil {
					fail(fmt.Sprintf("upload %s: %v", entry.Name(), err), err)
					return
				}
			}
		}
		j.Progress = int(float64(i+1) / float64(total) * 100)
	}

	j.State = JobReady
	j.Progress = 100
	m.App.Logf("FTP SCRIPTS: upload complete to %s:%s", ip, remotePath)
}

// scriptsDrives names the folders at the root, in listing order: after login Aurora is at the root and
// ignores the LIST path. "?" when the LIST fails, which never stops the upload.
func (m *Manager) scriptsDrives(c *goftp.ServerConn) string {
	entries, err := c.List("")
	if err != nil {
		m.App.Logf("FTP SCRIPTS: could not list the drives: %v", err)
		return "?"
	}
	var names []string
	for _, e := range entries {
		if e.Type == goftp.EntryTypeFolder {
			names = append(names, e.Name)
		}
	}
	return strings.Join(names, ", ")
}

// scriptsDestDiagnosis is the suffix of a 550 the console gave to a script: whether remotePath exists
// (CWD; Aurora's MKD answers 550 for a folder that exists too) and the drives listed before the upload.
// Control channel only: Aurora's PASV reuses the session's listening socket, and the STOR it refused left
// the data connection the client had opened queued there, so a LIST now could read a connection Aurora
// never accepts, with no read deadline, holding the console's FTP lock. Any other error, here or in the
// CWD, gives no suffix and the original error goes out as it is [[ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40]].
func scriptsDestDiagnosis(c *goftp.ServerConn, err error, remotePath, drives string) string {
	if !isFTPReply(err, 550) {
		return ""
	}
	dest := "pasta existe"
	if cwdErr := c.ChangeDir(remotePath); cwdErr != nil {
		if !isFTPReply(cwdErr, 550) {
			return ""
		}
		dest = "pasta nao existe"
	}
	return fmt.Sprintf(" [destino: %s; unidades: %s]", dest, drives)
}

// isFTPReply reports whether err is the console answering code; errors.As also unwraps the
// *multierror.Error of a reply that came after the data.
func isFTPReply(err error, code int) bool {
	var reply *textproto.Error
	return errors.As(err, &reply) && reply.Code == code
}

// uploadPatchedStateLua reads state.lua, patches BRAIN_IP and PORT, and uploads.
func (m *Manager) uploadPatchedStateLua(c *goftp.ServerConn, localPath, remotePath, serverIP, serverPort string) error {
	data, err := os.ReadFile(localPath)
	if err != nil {
		return err
	}
	content := string(data)

	// Patch BRAIN_IP = "..."
	if serverIP != "" {
		lines := strings.Split(content, "\n")
		for i, line := range lines {
			trimmed := strings.TrimSpace(line)
			if strings.HasPrefix(trimmed, "BRAIN_IP") && strings.Contains(trimmed, "=") {
				lines[i] = fmt.Sprintf(`BRAIN_IP = "%s"`, serverIP)
			}
			if strings.HasPrefix(trimmed, "PORT") && strings.Contains(trimmed, "=") && !strings.HasPrefix(trimmed, "PORT_") {
				lines[i] = fmt.Sprintf(`PORT = "%s"`, serverPort)
			}
		}
		content = strings.Join(lines, "\n")
	}

	// The patch changes the size: confirm what was sent, not the local file
	// [[ftp-envio-dos-scripts-da-aurora-diz-pronto-com-arquivo-cortado_2026-12-31T20-31]].
	if err := c.Stor(remotePath, strings.NewReader(content)); err != nil {
		return err
	}
	return m.confirmStored(c, remotePath, int64(len(content)))
}

// ── Internal directory helpers ────────────────────────────────────────

// Shown on screen as they are. userFriendlyError.ts replaces any text with technical words or some
// numbers, so file names and sizes go only to the log.
const (
	downloadIncompleteMsg = "O Xbox 360 não entregou todos os arquivos. Nada foi apagado: tudo continua na unidade original. Confira se o console está ligado na Aurora e tente de novo."
	uploadIncompleteMsg   = "A cópia não chegou inteira à unidade de destino. Nada foi apagado: tudo continua na unidade original. Confira se há espaço livre no destino e tente de novo."
)

// transferError picks the text of a failed copy or move. A failure on the PC side (disk full, file
// blocked) keeps its own reason, which userFriendlyError.ts already explains, without the byte counts.
func transferError(step string, err error, incompleteMsg string) string {
	var local *os.PathError
	if errors.As(err, &local) {
		return step + local.Error()
	}
	return incompleteMsg
}

// remoteDirSize walks a remote directory tree and returns total file bytes.
func (m *Manager) remoteDirSize(c *goftp.ServerConn, remotePath string) int64 {
	var total int64
	if err := c.ChangeDir(remotePath); err != nil {
		return 0
	}
	entries, err := c.List("")
	if err != nil {
		return 0
	}
	for _, e := range entries {
		if e.Name == "." || e.Name == ".." {
			continue
		}
		if e.Type == goftp.EntryTypeFolder {
			total += m.remoteDirSize(c, remotePath+"/"+e.Name)
		} else {
			total += int64(e.Size)
		}
	}
	return total
}

// remoteFileSize returns the size of a single remote file via FTP SIZE/LIST,
// or 0 if neither succeeded.
func (m *Manager) remoteFileSize(c *goftp.ServerConn, remotePath string) int64 {
	sz, _ := m.lookupRemoteFileSize(c, remotePath)
	return sz
}

// lookupRemoteFileSize returns the remote file size via FTP SIZE with LIST fallback,
// and reports whether the size could actually be confirmed.
func (m *Manager) lookupRemoteFileSize(c *goftp.ServerConn, remotePath string) (int64, bool) {
	sz, err := ftpFileSize(c, remotePath)
	if err == nil {
		return sz, true
	}
	// Fallback: list parent and find by name
	idx := strings.LastIndex(remotePath, "/")
	parent := "/"
	name := remotePath
	if idx >= 0 {
		if idx > 0 {
			parent = remotePath[:idx]
		}
		name = remotePath[idx+1:]
	}
	if err := c.ChangeDir(parent); err != nil {
		return 0, false
	}
	entries, err := c.List("")
	if err != nil {
		return 0, false
	}
	for _, e := range entries {
		if e.Name == name {
			return int64(e.Size), true
		}
	}
	// Xbox FATX/FAT32 filenames are case-insensitive (e.g. KV.bin vs kv.bin).
	for _, e := range entries {
		if strings.EqualFold(e.Name, name) {
			return int64(e.Size), true
		}
	}
	return 0, false
}

// downloadDirTracked downloads a remote directory tree with streaming progress.
func (m *Manager) downloadDirTracked(c *goftp.ServerConn, remotePath, localDir string, j *ManagerJob, baseProgress, maxProgress int, totalBytes *int64, downloaded *int64) error {
	os.MkdirAll(localDir, 0755)

	if err := c.ChangeDir(remotePath); err != nil {
		return fmt.Errorf("CWD %s: %v", remotePath, err)
	}
	entries, err := c.List("")
	if err != nil {
		return fmt.Errorf("LIST %s: %v", remotePath, err)
	}

	for _, e := range entries {
		if e.Name == "." || e.Name == ".." {
			continue
		}
		remoteChild := remotePath + "/" + e.Name
		localChild := filepath.Join(localDir, e.Name)

		if e.Type == goftp.EntryTypeFolder {
			if err := m.downloadDirTracked(c, remoteChild, localChild, j, baseProgress, maxProgress, totalBytes, downloaded); err != nil {
				return err
			}
		} else {
			j.Detail = "Downloading " + e.Name
			if err := m.downloadSingleFileTracked(c, remoteChild, localChild, int64(e.Size), j, baseProgress, maxProgress, totalBytes, downloaded); err != nil {
				return err
			}
		}
	}
	return nil
}

// downloadSingleFileTracked downloads one file with streaming progress updates. size is what the
// console reported for it; fewer or more bytes than that is an error.
func (m *Manager) downloadSingleFileTracked(c *goftp.ServerConn, remotePath, localPath string, size int64, j *ManagerJob, baseProgress, maxProgress int, totalBytes *int64, downloaded *int64) error {
	dir := filepath.Dir(localPath)
	os.MkdirAll(dir, 0755)

	f, err := os.Create(localPath)
	if err != nil {
		return err
	}
	defer f.Close()
	resp, err := c.Retr(remotePath)
	if err != nil {
		return fmt.Errorf("RETR %s: %v", remotePath, err)
	}

	pw := &progressWriter{
		writer:       f,
		job:          j,
		downloaded:   downloaded,
		totalBytes:   *totalBytes,
		baseProgress: baseProgress,
		maxProgress:  maxProgress,
	}
	n, err := io.Copy(pw, resp)
	if closeErr := resp.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return fmt.Errorf("RETR %s: %d de %d bytes: %w", remotePath, n, size, err)
	}
	// Aurora answers 226 even when it could not read the rest of the file.
	if !ftpSizeMatches(size, n) {
		return fmt.Errorf("download incompleto de %s: vieram %d bytes; esperado %d", remotePath, n, size)
	}
	return nil
}

// progressWriter wraps an io.Writer and updates job progress/speed on writes.
type progressWriter struct {
	writer       io.Writer
	job          *ManagerJob
	downloaded   *int64
	totalBytes   int64
	baseProgress int
	maxProgress  int
	lastUpdate   time.Time
	windowStart  time.Time
	windowBytes  int64
}

func (pw *progressWriter) Write(p []byte) (int, error) {
	n, err := pw.writer.Write(p)
	*pw.downloaded += int64(n)
	pw.windowBytes += int64(n)

	now := time.Now()
	if pw.windowStart.IsZero() {
		pw.windowStart = now
	}

	if now.Sub(pw.lastUpdate) >= 500*time.Millisecond {
		if pw.totalBytes > 0 {
			frac := float64(*pw.downloaded) / float64(pw.totalBytes)
			span := pw.maxProgress - pw.baseProgress
			pw.job.Progress = pw.baseProgress + int(frac*float64(span))
		}
		elapsed := now.Sub(pw.windowStart).Seconds()
		if elapsed > 0.5 {
			bps := float64(pw.windowBytes) / elapsed
			pw.job.Speed = formatSpeed(bps)
			pw.windowBytes = 0
			pw.windowStart = now
		}
		pw.lastUpdate = now
	}
	return n, err
}

// uploadDirTracked uploads a local directory tree with streaming progress. It succeeds only when the
// bytes confirmed on the console add up to wantBytes, the size of the source: a move deletes the source next
// [[ftp-mover-jogo-apaga-a-origem-quando-a-copia-chega-incompleta_2026-12-31T01-55]].
func (m *Manager) uploadDirTracked(c *goftp.ServerConn, localDir, remoteDir string, j *ManagerJob, baseProgress, maxProgress int, wantBytes int64) error {
	MkdirAll(c, remoteDir)

	var totalSize int64
	filepath.Walk(localDir, func(_ string, info os.FileInfo, err error) error {
		if err == nil && !info.IsDir() {
			totalSize += info.Size()
		}
		return nil
	})

	var uploaded int64
	err := filepath.Walk(localDir, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return nil
		}
		rel, _ := filepath.Rel(localDir, path)
		rel = strings.ReplaceAll(rel, "\\", "/")
		remote := remoteDir + "/" + rel
		if info.IsDir() {
			c.MakeDir(remote)
			return nil
		}

		j.Detail = "Uploading " + info.Name()

		f, err := os.Open(path)
		if err != nil {
			return err
		}
		defer f.Close()

		pr := &managerProgressReader{
			reader:       f,
			total:        info.Size(),
			job:          j,
			baseBytes:    uploaded,
			totalAll:     totalSize,
			baseProgress: baseProgress,
			maxProgress:  maxProgress,
		}
		if err := c.Stor(remote, pr); err != nil {
			return err
		}
		if err := checkStoredSize(c, remote, info.Size()); err != nil {
			return err
		}
		uploaded += info.Size()
		return nil
	})
	if err == nil && uploaded != wantBytes {
		err = fmt.Errorf("copia incompleta: %d bytes confirmados no destino; a origem tem %d", uploaded, wantBytes)
	}
	return err
}

func formatSpeed(bytesPerSec float64) string {
	switch {
	case bytesPerSec >= 1024*1024:
		return fmt.Sprintf("%.1f MB/s", bytesPerSec/(1024*1024))
	case bytesPerSec >= 1024:
		return fmt.Sprintf("%.0f KB/s", bytesPerSec/1024)
	default:
		return fmt.Sprintf("%.0f B/s", bytesPerSec)
	}
}

// downloadDirRecursive downloads a remote directory tree to a local path.
func (m *Manager) downloadDirRecursive(c *goftp.ServerConn, remotePath, localDir string) error {
	os.MkdirAll(localDir, 0755)

	if err := c.ChangeDir(remotePath); err != nil {
		return fmt.Errorf("CWD %s: %v", remotePath, err)
	}
	entries, err := c.List("")
	if err != nil {
		return fmt.Errorf("LIST %s: %v", remotePath, err)
	}

	for _, e := range entries {
		if e.Name == "." || e.Name == ".." {
			continue
		}
		remoteChild := remotePath + "/" + e.Name
		localChild := filepath.Join(localDir, e.Name)

		if e.Type == goftp.EntryTypeFolder {
			if err := m.downloadDirRecursive(c, remoteChild, localChild); err != nil {
				return err
			}
		} else {
			if err := m.downloadSingleFile(c, remoteChild, localChild); err != nil {
				return err
			}
		}
	}
	return nil
}

// downloadSingleFile downloads one file from FTP to a local path.
func (m *Manager) downloadSingleFile(c *goftp.ServerConn, remotePath, localPath string) error {
	dir := filepath.Dir(localPath)
	os.MkdirAll(dir, 0755)

	f, err := os.Create(localPath)
	if err != nil {
		return err
	}
	defer f.Close()
	resp, err := c.Retr(remotePath)
	if err != nil {
		return fmt.Errorf("RETR %s: %v", remotePath, err)
	}
	defer resp.Close()
	_, err = io.Copy(f, resp)
	return err
}

// uploadDirSimple uploads a local directory tree without progress tracking.
func (m *Manager) uploadDirSimple(c *goftp.ServerConn, localDir, remoteDir string) error {
	MkdirAll(c, remoteDir)
	return filepath.Walk(localDir, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(localDir, path)
		rel = strings.ReplaceAll(rel, "\\", "/")
		remote := remoteDir + "/" + rel
		if info.IsDir() {
			c.MakeDir(remote)
			return nil
		}
		f, err := os.Open(path)
		if err != nil {
			return err
		}
		defer f.Close()
		// Raw Stor error, then the stored size
		// [[ftp-envio-dos-scripts-da-aurora-diz-pronto-com-arquivo-cortado_2026-12-31T20-31]].
		if err := c.Stor(remote, f); err != nil {
			return err
		}
		return m.confirmStored(c, remote, info.Size())
	})
}

// ── Progress reader for async uploads ─────────────────────────────────

type managerProgressReader struct {
	reader       io.Reader
	total        int64
	written      int64
	job          *ManagerJob
	lastLog      time.Time
	baseBytes    int64 // bytes already counted from prior files in a multi-file upload
	totalAll     int64 // total bytes across all files (0 = single file mode)
	baseProgress int   // progress range start (default 0)
	maxProgress  int   // progress range end (default 100)
	windowStart  time.Time
	windowBytes  int64
}

func (r *managerProgressReader) Read(p []byte) (int, error) {
	n, err := r.reader.Read(p)
	r.written += int64(n)
	r.windowBytes += int64(n)

	now := time.Now()
	if r.windowStart.IsZero() {
		r.windowStart = now
	}

	maxP := r.maxProgress
	if maxP == 0 {
		maxP = 100
	}
	baseP := r.baseProgress

	if now.Sub(r.lastLog) >= 500*time.Millisecond {
		if r.totalAll > 0 {
			overall := r.baseBytes + r.written
			frac := float64(overall) / float64(r.totalAll)
			r.job.Progress = baseP + int(frac*float64(maxP-baseP))
		} else if r.total > 0 {
			frac := float64(r.written) / float64(r.total)
			r.job.Progress = baseP + int(frac*float64(maxP-baseP))
		}
		elapsed := now.Sub(r.windowStart).Seconds()
		if elapsed > 0.5 {
			bps := float64(r.windowBytes) / elapsed
			r.job.Speed = formatSpeed(bps)
			r.windowBytes = 0
			r.windowStart = now
		}
		r.lastLog = now
	}
	return n, err
}
