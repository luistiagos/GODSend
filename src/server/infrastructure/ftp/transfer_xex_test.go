package ftp

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"fmt"
	"io"
	"net"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"

	"godsend/app"
	"godsend/models"
	"godsend/utils"
)

// strictUploadFTPServer is a local fake FTP server that enforces MKD before STOR
// into any subdirectory, mirroring Aurora's FTP behavior, and records every
// created directory and stored file.
type strictUploadFTPServer struct {
	mu    sync.Mutex
	dirs  map[string]bool
	files map[string][]byte
	ln    net.Listener
	done  chan struct{}

	received  map[string]int64           // bytes of each stored file
	stores    int                        // completed STOR transfers
	sizeReply func(received int64) int64 // when set, SIZE answers this and contents are discarded
}

func startStrictUploadFTPServer(t *testing.T) (*strictUploadFTPServer, int, func()) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen fake ftp: %v", err)
	}
	srv := &strictUploadFTPServer{
		dirs:  map[string]bool{"/": true},
		files: make(map[string][]byte),
		ln:    ln,
		done:  make(chan struct{}),

		received: make(map[string]int64),
	}
	go func() {
		defer close(srv.done)
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go srv.handleConn(conn)
		}
	}()
	port := ln.Addr().(*net.TCPAddr).Port
	return srv, port, func() {
		ln.Close()
		<-srv.done
	}
}

func (s *strictUploadFTPServer) handleConn(conn net.Conn) {
	defer conn.Close()
	writeLine := func(line string) {
		_, _ = fmt.Fprintf(conn, "%s\r\n", line)
	}
	writeLine("220 Aurora FTP Server ready")

	reader := bufio.NewReader(conn)
	var dataLn net.Listener
	defer func() {
		if dataLn != nil {
			dataLn.Close()
		}
	}()

	for {
		line, err := reader.ReadString('\n')
		if err != nil {
			return
		}
		line = strings.TrimSpace(line)
		parts := strings.SplitN(line, " ", 2)
		cmd := strings.ToUpper(parts[0])
		arg := ""
		if len(parts) > 1 {
			arg = parts[1]
		}

		switch cmd {
		case "USER":
			writeLine("331 Password required")
		case "PASS":
			writeLine("230 Login successful")
		case "FEAT":
			writeLine("211-Features:")
			writeLine(" SIZE")
			writeLine("211 End")
		case "TYPE":
			writeLine("200 Type set")
		case "PWD":
			writeLine(`257 "/" is current directory`)
		case "MKD":
			clean := path.Clean("/" + arg)
			parent := path.Dir(clean)
			s.mu.Lock()
			if !s.dirs[parent] {
				s.mu.Unlock()
				writeLine("550 Parent directory does not exist")
				continue
			}
			s.dirs[clean] = true
			s.mu.Unlock()
			writeLine(fmt.Sprintf(`257 "%s" created`, clean))
		case "PASV":
			if dataLn != nil {
				dataLn.Close()
			}
			var listenErr error
			dataLn, listenErr = net.Listen("tcp", "127.0.0.1:0")
			if listenErr != nil {
				writeLine("425 Can't open data connection")
				continue
			}
			p := dataLn.Addr().(*net.TCPAddr).Port
			writeLine(fmt.Sprintf("227 Entering Passive Mode (127,0,0,1,%d,%d)", p/256, p%256))
		case "STOR":
			clean := path.Clean("/" + arg)
			parent := path.Dir(clean)
			s.mu.Lock()
			parentExists := s.dirs[parent]
			s.mu.Unlock()
			if !parentExists {
				writeLine("550 Directory does not exist: " + parent)
				continue
			}
			if dataLn == nil {
				writeLine("425 Use PASV first")
				continue
			}
			writeLine("150 Opening binary mode data connection")
			dataConn, acceptErr := dataLn.Accept()
			dataLn.Close()
			dataLn = nil
			if acceptErr != nil {
				writeLine("426 Connection closed")
				continue
			}
			var payload bytes.Buffer
			var sink io.Writer = &payload
			if s.sizeReply != nil {
				sink = io.Discard
			}
			received, readErr := io.Copy(sink, dataConn)
			dataConn.Close()
			if readErr != nil {
				writeLine("426 Transfer aborted")
				continue
			}
			s.mu.Lock()
			s.files[clean] = payload.Bytes()
			s.received[clean] = received
			s.stores++
			s.mu.Unlock()
			writeLine("226 Transfer complete")
		case "SIZE":
			clean := path.Clean("/" + arg)
			s.mu.Lock()
			size, ok := s.received[clean]
			s.mu.Unlock()
			if !ok {
				writeLine("550 File not found")
				continue
			}
			if s.sizeReply != nil {
				size = s.sizeReply(size)
			}
			writeLine(fmt.Sprintf("213 %d", size))
		case "QUIT":
			writeLine("221 Goodbye")
			return
		default:
			writeLine("502 Command not implemented")
		}
	}
}

func writeTestDiscXEX(t *testing.T, dir string, titleID uint32, disc byte) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	xex := make([]byte, 64)
	copy(xex, "XEX2")
	binary.BigEndian.PutUint32(xex[20:], 1)
	binary.BigEndian.PutUint32(xex[24:], 0x00040006)
	binary.BigEndian.PutUint32(xex[28:], 32)
	binary.BigEndian.PutUint32(xex[32+12:], titleID)
	xex[32+18] = disc
	xex[32+19] = 2
	if err := os.WriteFile(filepath.Join(dir, "default.xex"), xex, 0o644); err != nil {
		t.Fatal(err)
	}
}

// TestTransferXEXCreatesSubdirsAndSkipsRootContentAndNestedDisc verifies both parts of
// TransferXEX on a root-XEX release shaped like GTA V Definitive Edition 1.5.1:
//   - real game subdirectories (sfx/, sfx/nested/) are created via MKD before STOR;
//   - Content/0000000000000000/... beside default.xex and nested companion discs (Disc2/)
//     are neither created nor uploaded inside Games/<folder>/.
func TestTransferXEXCreatesSubdirsAndSkipsRootContentAndNestedDisc(t *testing.T) {
	srv, port, cleanup := startStrictUploadFTPServer(t)
	defer cleanup()

	prevPort := ftpDialPort
	ftpDialPort = port
	t.Cleanup(func() { ftpDialPort = prevPort })

	root := t.TempDir()
	writeTestDiscXEX(t, root, 0x545408A7, 2)
	if err := os.WriteFile(filepath.Join(root, "xbox360a.rpf"), []byte("game-data"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(root, "sfx", "nested"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "sfx", "resident.rpf"), []byte("audio-data"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "sfx", "nested", "voice.rpf"), []byte("voice-data"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Non-game trees that must be skipped by utils.NonGameFolders:
	contentPkg := filepath.Join(root, "Content", utils.ProfileFolderName, "545408A7", "00000002", "545408A700000000")
	if err := os.MkdirAll(filepath.Dir(contentPkg), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(contentPkg, []byte("PIRS-install-disc"), 0o644); err != nil {
		t.Fatal(err)
	}
	writeTestDiscXEX(t, filepath.Join(root, "Disc2"), 0x545408A7, 1)

	a := app.NewApp()
	a.FTPUsername = "xboxftp"
	a.FTPPassword = "xboxftp"
	svc := &Service{App: a}
	conn := &models.XboxConnection{IP: "127.0.0.1", Drive: "Hdd1:", Mode: "ftp"}

	if err := svc.TransferXEX(root, "Grand Theft Auto V - 545408A7", conn, "GTA 5"); err != nil {
		t.Fatalf("TransferXEX failed: %v", err)
	}

	const base = "/Hdd1/Games/Grand Theft Auto V - 545408A7"
	wantFiles := map[string]string{
		base + "/default.xex":          "", // checked by length (64 bytes)
		base + "/xbox360a.rpf":         "game-data",
		base + "/sfx/resident.rpf":     "audio-data",
		base + "/sfx/nested/voice.rpf": "voice-data",
	}

	srv.mu.Lock()
	defer srv.mu.Unlock()

	var gotPaths []string
	for p := range srv.files {
		gotPaths = append(gotPaths, p)
	}
	sort.Strings(gotPaths)

	if len(srv.files) != len(wantFiles) {
		t.Fatalf("uploaded files mismatch: got %v (want %d files)", gotPaths, len(wantFiles))
	}
	for p, wantBody := range wantFiles {
		got, ok := srv.files[p]
		if !ok {
			t.Errorf("expected uploaded file %s missing (got %v)", p, gotPaths)
			continue
		}
		if wantBody != "" && string(got) != wantBody {
			t.Errorf("file %s content = %q, want %q", p, string(got), wantBody)
		}
		if wantBody == "" && len(got) != 64 {
			t.Errorf("file %s len = %d, want 64", p, len(got))
		}
	}

	for dir := range srv.dirs {
		lower := strings.ToLower(dir)
		if strings.Contains(lower, "/content") {
			t.Errorf("TransferXEX created Content directory inside game folder: %s", dir)
		}
		if strings.Contains(lower, "/disc2") {
			t.Errorf("TransferXEX created nested Disc2 directory inside game folder: %s", dir)
		}
	}
	if !srv.dirs[base+"/sfx"] || !srv.dirs[base+"/sfx/nested"] {
		t.Errorf("expected sfx subdirectories created on FTP server, got dirs=%v", srv.dirs)
	}
}
