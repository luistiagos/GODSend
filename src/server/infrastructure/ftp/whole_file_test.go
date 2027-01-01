package ftp

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// SavesConsole exposes the fake console to package ftp_test: services/saves imports this package,
// so its tests against that console cannot live in package ftp.
type SavesConsole struct{ s *auroraConsole }

func StartSavesConsole(t *testing.T, files map[string][]byte) (*Manager, SavesConsole) {
	s := &auroraConsole{}
	m := startAuroraConsole(t, s)
	s.files = files
	return m, SavesConsole{s}
}

// Fail sets what goes wrong from now on: the file sent by half, the folder that drops the
// connection, and whether the drive keeps only half of what it receives.
func (c SavesConsole) Fail(cutPath, dropPath string, storeHalf bool) {
	c.s.mu.Lock()
	defer c.s.mu.Unlock()
	c.s.cutPath, c.s.dropPath, c.s.storeHalf = cutPath, dropPath, storeHalf
}

func (c SavesConsole) Put(path string, body []byte) {
	c.s.mu.Lock()
	defer c.s.mu.Unlock()
	c.s.files[path] = body
}

func (c SavesConsole) Get(path string) []byte {
	c.s.mu.Lock()
	defer c.s.mu.Unlock()
	return c.s.files[path]
}

// [[ftp-backup-de-saves-e-envio-de-arquivos-dizem-pronto-com-copia-cortada_2026-12-31T12-06]]
func TestUploadSucceedsOnlyWhenTheConsoleKeptEveryByte(t *testing.T) {
	folder := filepath.Join(t.TempDir(), "Pasta")
	file := filepath.Join(folder, "sub", "a.bin")
	body := bytes.Repeat([]byte("a"), 1000)
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, body, 0o644); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name      string
		storeHalf bool
		storReply string
		wantFail  bool
	}{
		{name: "drive full (226)", storeHalf: true, wantFail: true},
		{name: "connection interrupted (426)", storReply: "426 Connection interrupted", wantFail: true},
		{name: "whole", wantFail: false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := &auroraConsole{storeHalf: tc.storeHalf, storReply: tc.storReply}
			m := startAuroraConsole(t, s)
			job := func(local, remote string) string {
				j := runJob(t, func(j *ManagerJob) { m.doUpload("127.0.0.1", local, remote, j) })
				if (j.State == JobError) != (j.Error != "") {
					t.Errorf("state = %s, error = %q", j.State, j.Error)
				}
				return j.Error
			}
			got := map[string]string{
				"/Hdd1/a.bin":           job(file, "/Hdd1/a.bin"),
				"/Hdd1/Pasta/sub/a.bin": job(folder, "/Hdd1/Pasta"),
				"/Hdd1/b.bin":           "",
			}
			if err := m.UploadSingleFile("127.0.0.1", file, "/Hdd1/b.bin"); err != nil {
				got["/Hdd1/b.bin"] = err.Error()
			}
			for remote, message := range got {
				if tc.wantFail && !strings.Contains(message, "não chegou inteir") {
					t.Errorf("%s, %s: error = %q; the console kept %d of 1000 bytes", tc.name, remote, message, len(s.files[remote]))
				}
				if !tc.wantFail && (message != "" || !bytes.Equal(s.files[remote], body)) {
					t.Errorf("%s: error = %q, %d of 1000 bytes stored", remote, message, len(s.files[remote]))
				}
			}
		})
	}
}

func TestDownloadFileNeverLeavesACutFile(t *testing.T) {
	const remote = moveSrc + "/default.xex"
	for name, s := range map[string]*auroraConsole{
		"cut, console answers 226":                  {sendHalf: true},
		"cut, console answers 426":                  {sendHalf: true, retrReply: "426 Connection interrupted"},
		"whole, console answers 550":                {retrReply: "550 Connection interrupted"},
		"zero bytes, console answers 226 and drops": {sendEmpty: true, dropAfterRetr: true},
	} {
		t.Run(name, func(t *testing.T) {
			m := startAuroraConsole(t, s)
			dir := t.TempDir()
			local := filepath.Join(dir, "save")
			for _, previous := range []string{"", "previous backup"} {
				if previous != "" {
					if err := os.WriteFile(local, []byte(previous), 0o644); err != nil {
						t.Fatal(err)
					}
				}
				err := m.DownloadFile("127.0.0.1", remote, local)
				if err == nil || !strings.Contains(err.Error(), "não entregou o arquivo inteiro") {
					t.Errorf("error = %v", err)
				}
				if got, _ := os.ReadFile(local); string(got) != previous {
					t.Errorf("local file has %d bytes; want the previous copy %q", len(got), previous)
				}
			}
			s.mu.Lock()
			s.sendHalf, s.sendEmpty, s.dropAfterRetr, s.retrReply = false, false, false, ""
			s.mu.Unlock()
			if err := m.DownloadFile("127.0.0.1", remote, local); err != nil {
				t.Fatal(err)
			}
			if got, _ := os.ReadFile(local); !bytes.Equal(got, gameFiles(moveSrc)[remote]) {
				t.Errorf("second try left %d bytes", len(got))
			}
			if left, _ := os.ReadDir(dir); len(left) != 1 {
				t.Errorf("leftovers in the folder: %v", left)
			}
		})
	}
}

func TestDownloadFileFallsBackToListWhenSizeIsUnsupported(t *testing.T) {
	const remote = moveSrc + "/default.xex"
	s := &auroraConsole{noSize: true, sendHalf: true}
	m := startAuroraConsole(t, s)
	local := filepath.Join(t.TempDir(), "save")
	if err := m.DownloadFile("127.0.0.1", remote, local); err == nil || !strings.Contains(err.Error(), "não entregou o arquivo inteiro") {
		t.Fatalf("cut without SIZE: err = %v", err)
	}
	s.mu.Lock()
	s.sendHalf = false
	s.mu.Unlock()
	if err := m.DownloadFile("127.0.0.1", remote, local); err != nil {
		t.Fatalf("whole without SIZE: err = %v", err)
	}
	if got, _ := os.ReadFile(local); !bytes.Equal(got, gameFiles(moveSrc)[remote]) {
		t.Errorf("got %d bytes, want %d", len(got), len(gameFiles(moveSrc)[remote]))
	}
}
