package ftp_test

import (
	"bytes"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"godsend/infrastructure/ftp"
	"godsend/services/saves"
)

const (
	saveProfile = "E000000000000001"
	saveTitle   = "4D5307E6"
	savesFolder = "/Hdd1/Content/" + saveProfile + "/" + saveTitle + "/00000001"
	profilePack = "/Hdd1/Content/" + saveProfile + "/FFFE07D1/00010000/" + saveProfile
)

func startSaves(t *testing.T) (*saves.Service, ftp.SavesConsole, string) {
	t.Helper()
	m, console := ftp.StartSavesConsole(t, map[string][]byte{
		savesFolder + "/one": bytes.Repeat([]byte("1"), 1000),
		savesFolder + "/two": bytes.Repeat([]byte("2"), 1000),
		profilePack:          bytes.Repeat([]byte("p"), 1000),
		// A title with DLC and no saves is not a failure.
		"/Hdd1/Content/" + saveProfile + "/41560855/00000002/dlc": []byte("dlc"),
	})
	return &saves.Service{App: m.App, FTPMgr: m}, console, t.TempDir()
}

// backedUp returns every file under dir by its base name.
func backedUp(t *testing.T, dir string) map[string]string {
	t.Helper()
	out := map[string]string{}
	filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			body, _ := os.ReadFile(p)
			out[d.Name()] = string(body)
		}
		return nil
	})
	return out
}

// [[ftp-backup-de-saves-e-envio-de-arquivos-dizem-pronto-com-copia-cortada_2026-12-31T12-06]]
func TestBackupOfAllSavesReportsWhatWasNotCopied(t *testing.T) {
	first := map[string]string{
		"one": strings.Repeat("1", 1000), "two": strings.Repeat("2", 1000), saveProfile: strings.Repeat("p", 1000),
	}
	for _, c := range []struct {
		name, cut, drop      string
		errors, saves, files int
		kept                 []string // files that must still be the first backup
	}{
		{name: "whole", saves: 1, files: 3},
		{name: "one save cut", cut: savesFolder + "/two", errors: 1, files: 2, kept: []string{"two"}},
		{name: "profile package cut", cut: profilePack, errors: 1, saves: 1, files: 2, kept: []string{saveProfile}},
		{name: "connection lost", drop: savesFolder, errors: 1, files: 1, kept: []string{"one", "two"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			svc, console, dir := startSaves(t)
			res, err := svc.BackupAllProfiles("127.0.0.1", "Hdd1", dir)
			if err != nil || len(res.Errors) != 0 || res.SavesBackedUp != 1 || res.FilesBackedUp != 3 {
				t.Fatalf("first backup: %+v, %v", res, err)
			}
			want := map[string]string{"one": strings.Repeat("x", 1200), "two": strings.Repeat("y", 1200), saveProfile: strings.Repeat("z", 1200)}
			console.Put(savesFolder+"/one", []byte(want["one"]))
			console.Put(savesFolder+"/two", []byte(want["two"]))
			console.Put(profilePack, []byte(want[saveProfile]))
			for _, name := range c.kept {
				want[name] = first[name]
			}
			console.Fail(c.cut, c.drop, false)

			res, err = svc.BackupAllProfiles("127.0.0.1", "Hdd1", dir)
			if err != nil {
				t.Fatal(err)
			}
			if len(res.Errors) != c.errors || res.SavesBackedUp != c.saves || res.FilesBackedUp != c.files {
				t.Errorf("errors %q, saves %d, files %d; want %d errors, %d saves, %d files",
					res.Errors, res.SavesBackedUp, res.FilesBackedUp, c.errors, c.saves, c.files)
			}
			got := backedUp(t, dir)
			for name, body := range want {
				if got[name] != body {
					t.Errorf("%s: %d bytes in the backup; want %d", name, len(got[name]), len(body))
				}
			}
			if len(got) != len(want) {
				t.Errorf("backup has %d files; want %d", len(got), len(want))
			}
		})
	}
}

// The package can be on another drive; that must not make every backup look incomplete.
func TestBackupWithoutProfilePackageIsNotAFailure(t *testing.T) {
	m, _ := ftp.StartSavesConsole(t, map[string][]byte{savesFolder + "/one": []byte("save")})
	res, err := (&saves.Service{App: m.App, FTPMgr: m}).BackupAllProfiles("127.0.0.1", "Hdd1", t.TempDir())
	if err != nil || len(res.Errors) != 0 || res.ProfilesBackedUp != 0 || res.FilesBackedUp != 1 {
		t.Errorf("%+v, %v", res, err)
	}
}

func TestSaveDownloadAndCopyFailWhenAFileIsCut(t *testing.T) {
	const target = "E000000000000002"
	targetFile := "/Hdd1/Content/" + target + "/" + saveTitle + "/00000001/two"
	svc, console, dir := startSaves(t)
	download := func() error {
		return svc.DownloadSave("127.0.0.1", "Hdd1", saveTitle, saveProfile, dir, "Halo 3")
	}
	copySave := func() error {
		_, err := svc.CopySaveToProfile("127.0.0.1", "Hdd1", saveTitle, saveProfile, target, dir, nil)
		return err
	}

	console.Fail(savesFolder+"/two", "", false)
	if err := download(); err == nil {
		t.Error("download of a cut save succeeded")
	}
	if got, ok := backedUp(t, dir)["two"]; ok {
		t.Errorf("cut save left in the backup folder with %d bytes", len(got))
	}
	if err := copySave(); err == nil {
		t.Error("copy of a cut save succeeded")
	}
	if got := console.Get(targetFile); got != nil {
		t.Errorf("cut save written to the other profile with %d bytes", len(got))
	}
	console.Fail("", "", true)
	if err := copySave(); err == nil {
		t.Error("copy to a full drive succeeded")
	}

	console.Fail("", "", false)
	if err := download(); err != nil {
		t.Error(err)
	}
	if err := copySave(); err != nil {
		t.Error(err)
	}
	if got := backedUp(t, dir)["two"]; len(got) != 1000 {
		t.Errorf("backup has %d bytes", len(got))
	}
	if got := console.Get(targetFile); len(got) != 1000 {
		t.Errorf("other profile has %d bytes", len(got))
	}
}
