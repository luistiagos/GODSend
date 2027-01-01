package ftp

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"godsend/app"
)

// Error 17988: the console answered SIZE with the 32-bit size printed as signed.
const (
	signedSizeBytes = int64(3032883200)
	signedSizeReply = int64(-1262084096)
)

func startSignedSizeConsole(t *testing.T, sizeReply func(int64) int64) (*strictUploadFTPServer, *Service) {
	t.Helper()
	srv, port, cleanup := startStrictUploadFTPServer(t)
	t.Cleanup(cleanup)
	srv.sizeReply = sizeReply
	prevPort := ftpDialPort
	ftpDialPort = port
	t.Cleanup(func() { ftpDialPort = prevPort })
	a := app.NewApp()
	a.FTPUsername = "xboxftp"
	a.FTPPassword = "xboxftp"
	return srv, &Service{App: a}
}

func TestUploadOver2GiBIsAcceptedOnTheFirstTryWhenSizeComesBackSigned(t *testing.T) {
	if testing.Short() {
		t.Skip("envia 3 GB pela interface local")
	}
	srv, svc := startSignedSizeConsole(t, func(received int64) int64 { return int64(int32(received)) })

	local := filepath.Join(t.TempDir(), "EE6AD050")
	f, err := os.Create(local)
	if err != nil {
		t.Fatal(err)
	}
	err = f.Truncate(signedSizeBytes)
	f.Close()
	if err != nil {
		t.Skipf("sem espaço para o arquivo de 3 GB: %v", err)
	}

	conn, err := svc.ConnectToXboxFTP("127.0.0.1")
	if err != nil {
		t.Fatal(err)
	}
	defer svc.QuitConn(conn)
	var transferred int64
	if err := svc.UploadWithRetry(conn, "127.0.0.1", local, "/EE6AD050", "Blacklist", &transferred, signedSizeBytes, 1, 1, time.Now()); err != nil {
		t.Fatalf("complete upload refused: %v", err)
	}
	srv.mu.Lock()
	defer srv.mu.Unlock()
	if srv.stores != 1 || srv.received["/EE6AD050"] != signedSizeBytes {
		t.Fatalf("sent %d times, console has %d bytes; want 1 and %d", srv.stores, srv.received["/EE6AD050"], signedSizeBytes)
	}
}

func TestUploadStillRefusesASizeThatDoesNotMatch(t *testing.T) {
	local := filepath.Join(t.TempDir(), "default.xex")
	if err := os.WriteFile(local, []byte("0123456789"), 0o644); err != nil {
		t.Fatal(err)
	}
	for reply, shown := range map[int64]string{
		signedSizeReply: "destino tem 3032883200 bytes; esperado 10",
		-1:              "destino tem -1 bytes; esperado 10",
		0:               "destino tem 0 bytes; esperado 10",
		9:               "destino tem 9 bytes; esperado 10",
	} {
		_, svc := startSignedSizeConsole(t, func(int64) int64 { return reply })
		conn, err := svc.ConnectToXboxFTP("127.0.0.1")
		if err != nil {
			t.Fatal(err)
		}
		var transferred int64
		err = svc.UploadFile(conn, local, "/default.xex", "Blacklist", &transferred, 10, 1, 1, time.Now(), new(float64))
		svc.QuitConn(conn)
		if err == nil || !strings.Contains(err.Error(), shown) {
			t.Errorf("SIZE %d: err = %v, want %q", reply, err, shown)
		}
	}
}

func TestManagerReportsSignedSizesAsPositiveAndKeepsMinusOne(t *testing.T) {
	const remote = "/Hdd1/Games/big.bin"
	for reply, want := range map[int64]int64{
		signedSizeReply: signedSizeBytes,
		-2147483648:     2147483648, // exactly 2 GiB
		2147483647:      2147483647,
		0:               0,
		-1:              -1, // GetFileSize failure, not a 4 GiB file
	} {
		srv, svc := startSignedSizeConsole(t, func(int64) int64 { return reply })
		srv.received[remote] = 0
		m := NewManager(svc.App, svc)

		if got, err := m.Size("127.0.0.1", remote); err != nil || got != want {
			t.Errorf("SIZE %d: Size = %d, %v; want %d", reply, got, err, want)
		}
		if got := m.Batch("127.0.0.1", []BatchOp{{Op: "size", Path: remote}})[0]; !got.OK || got.Data != want {
			t.Errorf("SIZE %d: batch size = %+v; want %d", reply, got, want)
		}
		conn, err := svc.ConnectToXboxFTP("127.0.0.1")
		if err != nil {
			t.Fatal(err)
		}
		if got := m.remoteFileSize(conn, remote); got != want {
			t.Errorf("SIZE %d: remoteFileSize = %d; want %d", reply, got, want)
		}
		svc.QuitConn(conn)
	}
}
