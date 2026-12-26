package pipeline

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"godsend/app"
	"godsend/infrastructure/download"
)

func TestIsArchiveIntegrityErrorCoversLZMA2AndRarAndZip(t *testing.T) {
	mustMatch := []string{
		"sevenzip: read error: lzma2: error reading: writeMatch: distance out of range",
		"rardecode: bad file checksum",
		"rardecode: corrupt archive header",
		"zip: checksum error",
		"flate: corrupt input before offset 1174117567",
		"CRC32 invalido ao extrair a7x.webm",
		"arquivo extraido incompleto: game.iso (100/200 bytes)",
		"unexpected EOF",
	}
	for _, msg := range mustMatch {
		if !isArchiveIntegrityError(errors.New(msg)) {
			t.Errorf("expected isArchiveIntegrityError(%q) = true", msg)
		}
	}

	mustNotMatch := []string{
		"no space left on device",
		"access is denied",
		"dispositivo desconectado",
	}
	for _, msg := range mustNotMatch {
		if isArchiveIntegrityError(errors.New(msg)) {
			t.Errorf("expected isArchiveIntegrityError(%q) = false", msg)
		}
	}
}

func TestInvalidateDownloadedArchiveRecordsIntegrityDiagBeforeDeleting(t *testing.T) {
	a := app.NewApp()
	dlSvc := &download.Service{App: a}
	svc := &Service{App: a, Download: dlSvc}

	dir := t.TempDir()
	archivePath := filepath.Join(dir, "game.7z")
	payload := []byte("corrupt-7z-payload")
	if err := os.WriteFile(archivePath, payload, 0644); err != nil {
		t.Fatal(err)
	}
	wantHash := fmt.Sprintf("%x", sha256.Sum256(payload))

	err := svc.invalidateDownloadedArchiveOnCorruptExtract(
		"Call Of Duty Black Ops 2",
		archivePath,
		"huggingface",
		errors.New("sevenzip: read error: lzma2: error reading: writeMatch: distance out of range"),
	)
	if err == nil || !strings.Contains(err.Error(), "arquivo baixado removido") {
		t.Fatalf("expected invalidation message for LZMA2 corruption, got: %v", err)
	}
	if _, statErr := os.Stat(archivePath); !os.IsNotExist(statErr) {
		t.Fatalf("expected corrupt 7z archive to be deleted, statErr=%v", statErr)
	}

	diags := a.TakeIntegrityDiags("Call Of Duty Black Ops 2")
	if len(diags) != 1 {
		t.Fatalf("expected 1 recorded integrity diag, got %#v", diags)
	}
	for _, want := range []string{
		"extract_integrity(huggingface):",
		fmt.Sprintf("size=%d", len(payload)),
		"sha256=" + wantHash,
		"resumed=nao",
	} {
		if !strings.Contains(diags[0], want) {
			t.Fatalf("diag missing %q: %s", want, diags[0])
		}
	}
}

func TestAppendIntegrityDiagTelemetryLogs(t *testing.T) {
	base := []string{"huggingface: Extract failed: lzma2: error reading"}
	got := appendIntegrityDiagTelemetryLogs(base, []string{"extract_integrity(huggingface): size=123"})
	if len(got) != 2 || got[1] != "integrity_diag: extract_integrity(huggingface): size=123" {
		t.Fatalf("unexpected telemetry logs: %#v", got)
	}
	if unchanged := appendIntegrityDiagTelemetryLogs(base, nil); len(unchanged) != 1 {
		t.Fatalf("expected unchanged logs when no diags, got %#v", unchanged)
	}
}
