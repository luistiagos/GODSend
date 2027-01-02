package ftp

import (
	"strings"
	"testing"
)

// When the console refuses a script, the job error keeps the raw 550 and says whether the destination
// folder exists and which drives the console showed before the upload
// [[ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40]].

const (
	scriptsHddDest = "/Hdd1/Aurora/User/Scripts/Utility/GODSend"
	scriptsUsbDest = "/Usb0/Aurora/User/Scripts/Utility/GODSend"
	// What Aurora sends, and how net/textproto prints it (%q) in j.Error and in the clients' logs.
	couldNotCreate = "550 Could not create file"
	refusedText    = `550 "Could not create file"`
)

func scriptsJob(t *testing.T, m *Manager, dir, remote string) *ManagerJob {
	t.Helper()
	return runJob(t, func(j *ManagerJob) { m.doUploadScripts("127.0.0.1", dir, remote, "1.2.3.4", "8080", j) })
}

func TestScriptsRefusedFileSaysTheFolderIsMissing(t *testing.T) {
	const suffix = " [destino: pasta nao existe; unidades: Usb0]"
	for name, want := range map[string]string{
		"GODSend.ini": `upload GODSend.ini: 550 "Could not create file"` + suffix,
		"state.lua":   `patch state.lua: 550 "Could not create file"` + suffix,
		"sub/a.lua":   `upload sub: 550 "Could not create file"` + suffix,
	} {
		t.Run(name, func(t *testing.T) {
			s := &auroraConsole{strictDirs: true}
			m := startAuroraConsole(t, s)
			j := scriptsJob(t, m, writeScripts(t, map[string]string{name: "x\n"}), scriptsHddDest)
			if j.State != JobError || j.Error != want {
				t.Fatalf("state = %s, error = %q; want Error with %q", j.State, j.Error, want)
			}
			s.mu.Lock()
			defer s.mu.Unlock()
			// The drives are read before the upload: a LIST after the refused STOR could get the data
			// connection Aurora never accepted and hang with the console's FTP lock held.
			if s.lists != 1 || s.listsRefused != 0 {
				t.Fatalf("console got %d LIST, %d after the refused STOR; want 1, before the upload", s.lists, s.listsRefused)
			}
		})
	}
}

func TestScriptsRefusedFileSaysTheFolderExists(t *testing.T) {
	s := &auroraConsole{storRefuse: couldNotCreate}
	m := startAuroraConsole(t, s)
	s.mu.Lock()
	s.files[scriptsUsbDest+"/main.lua"] = []byte("old")
	s.mu.Unlock()
	j := scriptsJob(t, m, writeScripts(t, map[string]string{"GODSend.ini": "[x]\n"}), scriptsUsbDest)
	want := `upload GODSend.ini: 550 "Could not create file" [destino: pasta existe; unidades: Usb0]`
	if j.State != JobError || j.Error != want {
		t.Fatalf("state = %s, error = %q; want Error with %q", j.State, j.Error, want)
	}
}

func TestScriptsWholeUploadIsReadyWithoutDiagnosis(t *testing.T) {
	s := &auroraConsole{}
	m := startAuroraConsole(t, s)
	j := scriptsJob(t, m, writeScripts(t, map[string]string{"GODSend.ini": "[x]\n", "sub/a.lua": "a"}), scriptsHddDest)
	if j.State != JobReady || j.Error != "" {
		t.Fatalf("state = %s, error = %q; want Ready", j.State, j.Error)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if string(s.files[scriptsHddDest+"/GODSend.ini"]) != "[x]\n" || string(s.files[scriptsHddDest+"/sub/a.lua"]) != "a" {
		t.Fatal("console did not keep the scripts")
	}
}

func TestScriptsErrorThatIsNotA550HasNoDiagnosis(t *testing.T) {
	for name, c := range map[string]struct {
		s    *auroraConsole
		want string
	}{
		"STOR answers 451":        {&auroraConsole{storRefuse: "451 Local error"}, `upload GODSend.ini: 451 "Local error"`},
		"console keeps half":      {&auroraConsole{storeHalf: true}, "upload GODSend.ini: " + errFileNotStored.Error()},
		"connection drops on CWD": {&auroraConsole{strictDirs: true, dropPath: scriptsHddDest}, "upload GODSend.ini: " + refusedText},
	} {
		t.Run(name, func(t *testing.T) {
			m := startAuroraConsole(t, c.s)
			j := scriptsJob(t, m, writeScripts(t, map[string]string{"GODSend.ini": strings.Repeat("x", 100)}), scriptsHddDest)
			if j.State != JobError || j.Error != c.want {
				t.Fatalf("state = %s, error = %q; want Error with %q", j.State, j.Error, c.want)
			}
		})
	}
}
