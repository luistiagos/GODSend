package ftp

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"godsend/app"
)

// auroraConsole answers like Aurora's FtpDll.xex: LIST prints sizes unsigned, SIZE signed, a rename
// across drives fails, and RETR/STOR end in 226 even when the drive gave or kept only part of the file
// [[ftp-mover-jogo-apaga-a-origem-quando-a-copia-chega-incompleta_2026-12-31T01-55]].
type auroraConsole struct {
	mu     sync.Mutex
	files  map[string][]byte
	lists  int
	logins int

	sendHalf      bool   // RETR sends half of the file
	sendEmpty     bool   // RETR sends 0 bytes
	dropAfterRetr bool   // close control conn right after RETR 226
	retrReply     string // final RETR reply; empty means 226
	storeHalf     bool   // STOR keeps half of what arrives
	storReply     string // final STOR reply; empty means 226
	noSize        bool   // SIZE answers 502 Command not implemented
	shortList     int    // this LIST (counting from 1) leaves one entry out
	clearTemp     string // folder on the PC deleted at the second login, when a move is about to upload
	cutPath       string // RETR sends half of this file only
	dropPath      string // CWD to this folder drops the connection
	missingPath   string // RETR of this file answers 550, as for a file that is not there
	strictDirs    bool   // STOR into a folder with no file in it answers 550 before 150, like Aurora
	storRefuse    string // every STOR answers this before 150, without accepting the data connection
	refused       int    // STOR refused before 150 so far
	listsRefused  int    // LIST after a refused STOR: on Aurora it could get the data connection never accepted
}

// storRefusal is the reply of a STOR that Aurora refuses before 150: it never accepts the data
// connection the client already opened. Empty means the STOR goes on.
func (s *auroraConsole) storRefusal(target string) string {
	if s.storRefuse != "" {
		return s.storRefuse
	}
	if s.strictDirs {
		for name := range s.files {
			if strings.HasPrefix(name, path.Dir(target)+"/") {
				return ""
			}
		}
		return "550 Could not create file"
	}
	return ""
}

func (s *auroraConsole) serve(conn net.Conn) {
	defer conn.Close()
	say := func(line string) { fmt.Fprintf(conn, "%s\r\n", line) }
	say("220 FtpDll Ready")
	cwd := "/"
	var dataLn net.Listener
	reader := bufio.NewReader(conn)
	for {
		line, err := reader.ReadString('\n')
		if err != nil {
			return
		}
		cmd, arg, _ := strings.Cut(strings.TrimSpace(line), " ")
		target := path.Join(cwd, arg)
		if strings.HasPrefix(arg, "/") {
			target = path.Clean(arg)
		}
		s.mu.Lock()
		switch strings.ToUpper(cmd) {
		case "USER":
			say("331 Password required")
		case "PASS":
			s.logins++
			if s.logins == 2 && s.clearTemp != "" {
				os.RemoveAll(s.clearTemp)
			}
			say("230 User logged in")
		case "FEAT":
			say("211-Extensions supported:\r\n XCRC filename\r\n CDUP\r\n UTF8\r\n211 END")
		case "TYPE":
			say("200 Type set")
		case "CWD":
			if target == s.dropPath {
				s.mu.Unlock()
				return
			}
			found := false
			for name := range s.files {
				found = found || strings.HasPrefix(name, strings.TrimSuffix(target, "/")+"/")
			}
			if found {
				cwd = target
				say("250 CWD command successful")
			} else {
				say("550 No such directory")
			}
		case "PASV":
			dataLn, _ = net.Listen("tcp", "127.0.0.1:0")
			port := dataLn.Addr().(*net.TCPAddr).Port
			say(fmt.Sprintf("227 Entering Passive Mode (127,0,0,1,%d,%d)", port>>8, port&255))
		case "LIST":
			s.lists++
			if s.refused > 0 {
				s.listsRefused++
			}
			var rows []string
			seen := map[string]bool{}
			for name, body := range s.files {
				rest, inside := strings.CutPrefix(name, strings.TrimSuffix(cwd, "/")+"/")
				if !inside {
					continue
				}
				if dir, _, nested := strings.Cut(rest, "/"); !nested {
					rows = append(rows, fmt.Sprintf("-rwxrwxrwx   1 root root %13d Dec 30 15:40 %s", len(body), rest))
				} else if !seen[dir] {
					seen[dir] = true
					rows = append(rows, fmt.Sprintf("drwxrwxrwx   1 root root %13d Dec 30 15:40 %s", 0, dir))
				}
			}
			if s.lists == s.shortList {
				rows = rows[:len(rows)-1]
			}
			say("150 Opening connection")
			data, _ := dataLn.Accept()
			io.WriteString(data, strings.Join(rows, "\r\n")+"\r\n")
			data.Close()
			dataLn.Close()
			say("226 Transfer complete")
		case "RETR":
			if target == s.missingPath {
				dataLn.Close()
				say("550 File not found")
				break
			}
			body := s.files[target]
			if s.sendEmpty {
				body = nil
			} else if s.sendHalf || target == s.cutPath {
				body = body[:len(body)/2]
			}
			say("150 Opening connection")
			data, _ := dataLn.Accept()
			data.Write(body)
			data.Close()
			dataLn.Close()
			if s.retrReply != "" {
				say(s.retrReply)
			} else {
				say("226 File transferred")
			}
			if s.dropAfterRetr {
				s.mu.Unlock()
				return
			}
		case "STOR":
			if reply := s.storRefusal(target); reply != "" {
				s.refused++
				dataLn.Close()
				say(reply)
				break
			}
			say("150 Opening connection")
			data, _ := dataLn.Accept()
			body, _ := io.ReadAll(data)
			data.Close()
			dataLn.Close()
			if s.storeHalf {
				body = body[:len(body)/2]
			}
			s.files[target] = body
			if s.storReply != "" {
				say(s.storReply)
			} else {
				say("226 File transferred")
			}
		case "SIZE":
			if s.noSize {
				say("502 Command not implemented")
				break
			}
			if body, ok := s.files[target]; ok {
				say(fmt.Sprintf("213 %d", int32(len(body))))
			} else {
				say("550 File not found")
			}
		case "DELE":
			delete(s.files, target)
			say("250 File deleted")
		case "RMD":
			say("250 Directory removed")
		case "MKD":
			say("257 Directory created")
		case "RNFR":
			say("550 Cannot rename file")
		case "QUIT":
			say("221 Goodbye")
			s.mu.Unlock()
			return
		default:
			say("502 Command not implemented")
		}
		s.mu.Unlock()
	}
}

const (
	moveSrc = "/Usb0/Games/Halo 3"
	moveDst = "/Hdd1/Games/Halo 3"
)

func gameFiles(dir string) map[string][]byte {
	return map[string][]byte{
		dir + "/default.xex":   bytes.Repeat([]byte("x"), 1000),
		dir + "/maps/a.map":    bytes.Repeat([]byte("a"), 3000),
		dir + "/maps/zero.bin": {},
	}
}

func startAuroraConsole(t *testing.T, s *auroraConsole) *Manager {
	t.Helper()
	s.files = gameFiles(moveSrc)
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go s.serve(conn)
		}
	}()
	prevPort := ftpDialPort
	ftpDialPort = ln.Addr().(*net.TCPAddr).Port
	t.Cleanup(func() { ftpDialPort = prevPort })
	a := app.NewApp()
	a.ToolsDir = t.TempDir()
	a.FTPUsername, a.FTPPassword = "xboxftp", "xboxftp"
	return NewManager(a, &Service{App: a})
}

// has reports whether the console holds every game file, whole, inside dir.
func (s *auroraConsole) has(dir string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for name, want := range gameFiles(dir) {
		if got, ok := s.files[name]; !ok || !bytes.Equal(got, want) {
			return false
		}
	}
	return true
}

func (s *auroraConsole) count(dir string) (n int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for name := range s.files {
		if strings.HasPrefix(name, dir+"/") {
			n++
		}
	}
	return n
}

// runJob fails instead of hanging when a previous job kept the console's FTP lock.
func runJob(t *testing.T, run func(j *ManagerJob)) *ManagerJob {
	t.Helper()
	j := &ManagerJob{CreatedAt: time.Now()}
	done := make(chan struct{})
	go func() { run(j); close(done) }()
	select {
	case <-done:
	case <-time.After(20 * time.Second):
		t.Fatal("job is stuck: the FTP lock of this console was never released")
	}
	return j
}

func TestMoveGameKeepsTheSourceUnlessEveryByteArrived(t *testing.T) {
	const clearTemp = "Temp"
	for name, c := range map[string]*auroraConsole{
		"download cut, console answers 426":        {sendHalf: true, retrReply: "426 Connection interrupted"},
		"download cut, console answers 226":        {sendHalf: true},
		"whole download, console answers 550":      {retrReply: "550 Connection interrupted"},
		"destination full, console answers 226":    {storeHalf: true},
		"Temp cleared between download and upload": {clearTemp: clearTemp},
		"one entry missing when downloading":       {shortList: 3}, // lists 1 and 2 only add up the size
	} {
		t.Run(name, func(t *testing.T) {
			m := startAuroraConsole(t, c)
			if c.clearTemp != "" {
				c.clearTemp = filepath.Join(m.App.ToolsDir, clearTemp)
			}
			move := func(j *ManagerJob) { m.doMoveGame("127.0.0.1", "Halo 3", moveSrc, moveDst, j) }

			j := runJob(t, move)
			if j.State != JobError || !strings.Contains(j.Error, "tudo continua na unidade original") {
				t.Errorf("state = %s, error = %q; want an error saying the game is still there", j.State, j.Error)
			}
			if !c.has(moveSrc) {
				t.Fatalf("source lost files: %d left there, %d at the destination", c.count(moveSrc), c.count(moveDst))
			}

			// The message tells the user to try again, so trying again has to work.
			c.mu.Lock()
			c.sendHalf, c.retrReply, c.storeHalf, c.shortList, c.clearTemp = false, "", false, 0, ""
			c.mu.Unlock()
			j = runJob(t, move)
			if j.State != JobReady || !c.has(moveDst) || c.count(moveSrc) != 0 {
				t.Errorf("second try: state = %s, error = %q, whole at destination = %v, left at source = %d",
					j.State, j.Error, c.has(moveDst), c.count(moveSrc))
			}
		})
	}
}

func TestCopyReportsAnIncompleteCopy(t *testing.T) {
	const srcFile, dstFile = moveSrc + "/default.xex", "/Hdd1/default.xex"
	for name, s := range map[string]*auroraConsole{
		"whole":            {},
		"download cut":     {sendHalf: true},
		"destination full": {storeHalf: true},
	} {
		t.Run(name, func(t *testing.T) {
			m := startAuroraConsole(t, s)
			want, wantText := JobError, "tudo continua na unidade original"
			if name == "whole" {
				want, wantText = JobReady, ""
			}
			for kind, j := range map[string]*ManagerJob{
				"folder": runJob(t, func(j *ManagerJob) { m.doCopy("127.0.0.1", moveSrc, moveDst, true, j) }),
				"file":   runJob(t, func(j *ManagerJob) { m.doCopy("127.0.0.1", srcFile, dstFile, false, j) }),
			} {
				if j.State != want || !strings.Contains(j.Error, wantText) {
					t.Errorf("%s: state = %s, error = %q; want %s", kind, j.State, j.Error, want)
				}
			}
			if !s.has(moveSrc) {
				t.Error("copy changed the source")
			}
		})
	}
}

func TestSizeMinusOneOnlyMatchesTheLargestFAT32File(t *testing.T) {
	const largest = int64(1<<32 - 1)
	for _, c := range []struct {
		reported, actual int64
		want             bool
	}{{10, 10, true}, {9, 10, false}, {largest, largest, true}, {-1, largest, true}, {-1, largest - 1, false}, {-1, 0, false}} {
		if got := ftpSizeMatches(c.reported, c.actual); got != c.want {
			t.Errorf("ftpSizeMatches(%d, %d) = %v, want %v", c.reported, c.actual, got, c.want)
		}
	}
}

// userFriendlyError.ts already explains a full PC disk; the generic text would hide that.
func TestTransferErrorKeepsTheReasonWhenThePCFailed(t *testing.T) {
	full := fmt.Errorf("RETR x: 530 de 1000 bytes: %w", &os.PathError{Op: "write", Path: "Temp", Err: errors.New("There is not enough space on the disk.")})
	// "530" on screen would be read as a refused FTP login.
	if got := transferError("download: ", full, downloadIncompleteMsg); !strings.Contains(got, "not enough space") || strings.Contains(got, "530") {
		t.Errorf("PC disk full became %q", got)
	}
	if got := transferError("upload: ", errors.New("550 Could not create file"), uploadIncompleteMsg); got != uploadIncompleteMsg {
		t.Errorf("console failure became %q", got)
	}
}
