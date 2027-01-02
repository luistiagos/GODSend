package ftp

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The Aurora scripts upload must not end in Ready when the console kept only part of a file
// [[ftp-envio-dos-scripts-da-aurora-diz-pronto-com-arquivo-cortado_2026-12-31T20-31]].
// Each case holds only the file of the path under test: ReadDir is alphabetical and the first
// error stops the job.

func writeScripts(t *testing.T, files map[string]string) string {
	t.Helper()
	dir := t.TempDir()
	for name, body := range files {
		p := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func uploadScripts(t *testing.T, s *auroraConsole, dir string) *ManagerJob {
	t.Helper()
	m := startAuroraConsole(t, s)
	return runJob(t, func(j *ManagerJob) { m.doUploadScripts("127.0.0.1", dir, "/Hdd1/S", "1.2.3.4", "8080", j) })
}

func TestUploadScriptsFailsWhenTheConsoleKeepsHalf(t *testing.T) {
	body := strings.Repeat("x", 1000)
	for _, name := range []string{"main.lua", "state.lua", "sub/a.lua"} {
		t.Run(name, func(t *testing.T) {
			s := &auroraConsole{storeHalf: true}
			j := uploadScripts(t, s, writeScripts(t, map[string]string{name: body}))
			if j.State != JobError {
				t.Fatalf("state = %s, error = %q; want Error (console kept %d of 1000 bytes)", j.State, j.Error, len(s.files["/Hdd1/S/"+name]))
			}
			if !strings.Contains(j.Error, errFileNotStored.Error()) {
				t.Fatalf("error = %q; want the errFileNotStored text", j.Error)
			}
		})
	}
}

func TestUploadScriptsWholeIsReady(t *testing.T) {
	files := map[string]string{
		"main.lua":  strings.Repeat("m", 1000),
		"state.lua": "-- state\nBRAIN_IP = \"x\"\nPORT = \"y\"\nPORT_X = 1\n",
		"sub/a.lua": strings.Repeat("a", 3000),
	}
	s := &auroraConsole{}
	j := uploadScripts(t, s, writeScripts(t, files))
	if j.State != JobReady || j.Error != "" {
		t.Fatalf("state = %s, error = %q; want Ready", j.State, j.Error)
	}
	for _, name := range []string{"main.lua", "sub/a.lua"} {
		if got := s.files["/Hdd1/S/"+name]; !bytes.Equal(got, []byte(files[name])) {
			t.Fatalf("%s stored %d bytes; want the %d local bytes", name, len(got), len(files[name]))
		}
	}
	state := string(s.files["/Hdd1/S/state.lua"])
	if want := "-- state\nBRAIN_IP = \"1.2.3.4\"\nPORT = \"8080\"\nPORT_X = 1\n"; state != want {
		t.Fatalf("state.lua stored %q; want %q", state, want)
	}
}

func TestUploadScriptsKeepsTheRawStorError(t *testing.T) {
	s := &auroraConsole{storReply: `550 "Could not create file"`}
	j := uploadScripts(t, s, writeScripts(t, map[string]string{"GODSend.ini": "[x]\n"}))
	if j.State != JobError {
		t.Fatalf("state = %s; want Error", j.State)
	}
	if !strings.HasPrefix(j.Error, "upload GODSend.ini: ") || !strings.Contains(j.Error, "550") {
		t.Fatalf("error = %q; want the raw 550 after 'upload GODSend.ini: '", j.Error)
	}
	if strings.Contains(j.Error, errFileNotStored.Error()) {
		t.Fatalf("error = %q; the 550 must not become errFileNotStored", j.Error)
	}
}

func TestUploadScriptsDirReportsWalkError(t *testing.T) {
	m := startAuroraConsole(t, &auroraConsole{})
	c, err := m.connect("127.0.0.1")
	if err != nil {
		t.Fatal(err)
	}
	defer m.FTP.QuitConn(c)
	if err := m.uploadDirSimple(c, filepath.Join(t.TempDir(), "missing"), "/Hdd1/S/sub"); err == nil {
		t.Fatal("uploadDirSimple on a missing local folder returned nil; want the Walk error")
	}
}
