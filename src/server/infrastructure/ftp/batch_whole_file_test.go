package ftp

import (
	"bytes"
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// [[ftp-operacoes-em-lote-dizem-ok-com-arquivo-cortado_2026-12-31T14-00]]
func TestBatchDownloadSucceedsOnlyWithTheWholeFile(t *testing.T) {
	const remote = moveSrc + "/default.xex"
	want := gameFiles(moveSrc)[remote]
	for _, tc := range []struct {
		name    string
		console *auroraConsole
		wantErr string // empty means the whole file arrives
	}{
		{"whole", &auroraConsole{}, ""},
		{"whole, console without SIZE", &auroraConsole{noSize: true}, ""},
		{"cut, console answers 226", &auroraConsole{sendHalf: true}, "não entregou o arquivo inteiro"},
		{"cut, console answers 426", &auroraConsole{sendHalf: true, retrReply: "426 Connection interrupted"}, "não entregou o arquivo inteiro"},
		{"cut, console without SIZE", &auroraConsole{sendHalf: true, noSize: true}, "não entregou o arquivo inteiro"},
		{"whole, console answers 550", &auroraConsole{retrReply: "550 Connection interrupted"}, "não entregou o arquivo inteiro"},
		{"not on the console", &auroraConsole{missingPath: remote}, "550"},
		{"zero bytes, console answers 226 and drops", &auroraConsole{sendEmpty: true, dropAfterRetr: true}, "não entregou o arquivo inteiro"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			m := startAuroraConsole(t, tc.console)
			dir := t.TempDir()
			local := filepath.Join(dir, "content.db")
			if err := os.WriteFile(local, []byte("previous copy"), 0o644); err != nil {
				t.Fatal(err)
			}

			file := m.Batch("127.0.0.1", []BatchOp{{Op: "download", Path: remote, LocalPath: local}})[0]
			data := m.Batch("127.0.0.1", []BatchOp{{Op: "download_base64", Path: remote}})[0]

			wantLocal := want
			if tc.wantErr != "" {
				wantLocal = []byte("previous copy")
			}
			if got, _ := os.ReadFile(local); !bytes.Equal(got, wantLocal) {
				t.Errorf("local file has %d bytes; want %d", len(got), len(wantLocal))
			}
			if left, _ := os.ReadDir(dir); len(left) != 1 {
				t.Errorf("leftovers in the folder: %v", left)
			}
			for op, r := range map[string]BatchResult{"download": file, "download_base64": data} {
				if r.OK != (tc.wantErr == "") || !strings.Contains(r.Error, tc.wantErr) {
					t.Errorf("%s: ok = %v, error = %q; want error %q", op, r.OK, r.Error, tc.wantErr)
				}
			}
			if tc.wantErr == "" && data.Data != base64.StdEncoding.EncodeToString(want) {
				t.Error("download_base64 changed the content")
			} else if tc.wantErr != "" && data.Data != nil {
				t.Error("download_base64 returned part of the file")
			}
		})
	}
}

func TestBatchUploadSucceedsOnlyWhenTheConsoleKeptEveryByte(t *testing.T) {
	body := bytes.Repeat([]byte("a"), 1000)
	local := filepath.Join(t.TempDir(), "a.bin")
	if err := os.WriteFile(local, body, 0o644); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name    string
		console *auroraConsole
		wantErr string
	}{
		{"whole", &auroraConsole{}, ""},
		{"drive full, console answers 226", &auroraConsole{storeHalf: true}, "não chegou inteiro"},
		{"console answers 426", &auroraConsole{storReply: "426 Connection interrupted"}, "não chegou inteiro"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			m := startAuroraConsole(t, tc.console)
			ops := []BatchOp{
				{Op: "upload", Path: "/Hdd1/a.bin", LocalPath: local},
				{Op: "upload_base64", Path: "/Hdd1/b.bin", Data: base64.StdEncoding.EncodeToString(body)},
			}
			for i, r := range m.Batch("127.0.0.1", ops) {
				if r.OK != (tc.wantErr == "") || !strings.Contains(r.Error, tc.wantErr) {
					t.Errorf("%s: ok = %v, error = %q; the console kept %d of 1000 bytes", ops[i].Op, r.OK, r.Error, len(tc.console.files[ops[i].Path]))
				}
				if tc.wantErr == "" && !bytes.Equal(tc.console.files[ops[i].Path], body) {
					t.Errorf("%s: the console kept %d of 1000 bytes", ops[i].Op, len(tc.console.files[ops[i].Path]))
				}
			}
		})
	}
}

// One bad file must not spoil the others of the same batch: covers and images go many at a time.
func TestBatchGoesOnAfterAFileThatFails(t *testing.T) {
	cut, missing, whole := moveSrc+"/default.xex", moveSrc+"/missing.bin", moveSrc+"/maps/a.map"
	m := startAuroraConsole(t, &auroraConsole{cutPath: cut, missingPath: missing})
	res := m.Batch("127.0.0.1", []BatchOp{
		{Op: "download_base64", Path: cut},
		{Op: "download_base64", Path: missing},
		{Op: "download_base64", Path: whole},
		{Op: "download_base64", Path: moveSrc + "/maps/zero.bin"},
	})
	if res[0].OK || res[1].OK {
		t.Errorf("cut: %+v; missing: %+v", res[0], res[1])
	}
	if want := base64.StdEncoding.EncodeToString(gameFiles(moveSrc)[whole]); !res[2].OK || res[2].Data != want {
		t.Errorf("whole file after the failures: ok = %v, error = %q", res[2].OK, res[2].Error)
	}
	if !res[3].OK || res[3].Data != "" {
		t.Errorf("empty file: %+v", res[3])
	}
}
