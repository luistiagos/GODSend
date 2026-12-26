package ftp

import (
	"bufio"
	"encoding/json"
	"fmt"
	"net"
	"strings"
	"testing"

	"godsend/app"
)

type fakeFTPConfig struct {
	banner      string
	acceptUser  string
	acceptPass  string
	rootFolders []string
	failList    bool
}

func startFakeFTPServer(t *testing.T, cfg fakeFTPConfig) (int, func()) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen fake ftp: %v", err)
	}
	if cfg.banner == "" {
		cfg.banner = "220 Aurora FTP Server ready"
	}

	done := make(chan struct{})
	go func() {
		defer close(done)
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go handleFakeFTPConn(conn, cfg)
		}
	}()

	port := ln.Addr().(*net.TCPAddr).Port
	return port, func() {
		ln.Close()
		<-done
	}
}

func handleFakeFTPConn(conn net.Conn, cfg fakeFTPConfig) {
	defer conn.Close()
	writeLine := func(line string) {
		_, _ = fmt.Fprintf(conn, "%s\r\n", line)
	}
	writeLine(cfg.banner)

	reader := bufio.NewReader(conn)
	var user string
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
			user = arg
			writeLine("331 Password required")
		case "PASS":
			if user == cfg.acceptUser && arg == cfg.acceptPass {
				writeLine("230 Login successful")
			} else {
				writeLine("530 Login incorrect")
			}
		case "FEAT":
			writeLine("211-Features:")
			writeLine("211 End")
		case "TYPE":
			writeLine("200 Type set")
		case "PWD":
			writeLine(`257 "/" is current directory`)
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
		case "LIST":
			if cfg.failList {
				writeLine("550 Permission denied")
				continue
			}
			if dataLn == nil {
				writeLine("425 Use PASV first")
				continue
			}
			writeLine("150 Opening ASCII mode data connection for file list")
			dataConn, acceptErr := dataLn.Accept()
			dataLn.Close()
			dataLn = nil
			if acceptErr != nil {
				writeLine("426 Connection closed")
				continue
			}
			for _, dir := range cfg.rootFolders {
				_, _ = fmt.Fprintf(dataConn, "drwxr-xr-x 1 xbox xbox 0 Jan 01 00:00 %s\r\n", dir)
			}
			dataConn.Close()
			writeLine("226 Transfer complete")
		case "QUIT":
			writeLine("221 Goodbye")
			return
		default:
			writeLine("502 Command not implemented")
		}
	}
}

func newTestManager() *Manager {
	a := &app.App{
		FTPUsername: "xboxftp",
		FTPPassword: "xboxftp",
	}
	svc := &Service{App: a}
	return NewManager(a, svc)
}

func TestManagerTestDistinguishesDialLoginNotXboxAndXbox(t *testing.T) {
	m := newTestManager()

	t.Run("dial failure on closed port", func(t *testing.T) {
		ln, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatalf("get closed port: %v", err)
		}
		closedPort := ln.Addr().(*net.TCPAddr).Port
		ln.Close()

		res := m.testWithPort("127.0.0.1", closedPort, "xboxftp", "xboxftp")
		if res.OK {
			t.Fatalf("expected OK=false on closed port")
		}
		if res.FailureStage != "dial" {
			t.Fatalf("expected FailureStage=dial, got %q (log=%v)", res.FailureStage, res.Log)
		}
		if res.Error == "" {
			t.Fatalf("expected non-empty Error for dial failure")
		}
	})

	t.Run("login failure returns stage login", func(t *testing.T) {
		port, cleanup := startFakeFTPServer(t, fakeFTPConfig{
			banner:      "220 Aurora FTP Server ready",
			acceptUser:  "xboxftp",
			acceptPass:  "custompass",
			rootFolders: []string{"Hdd1", "Usb0"},
		})
		defer cleanup()

		res := m.testWithPort("127.0.0.1", port, "xboxftp", "xboxftp")
		if res.OK {
			t.Fatalf("expected OK=false on bad password")
		}
		if res.FailureStage != "login" {
			t.Fatalf("expected FailureStage=login, got %q (log=%v)", res.FailureStage, res.Log)
		}
		if !strings.Contains(res.Error, "530") {
			t.Fatalf("expected 530 in Error, got %q", res.Error)
		}
	})

	t.Run("non-Xbox FTP server without Hdd1/Usb0 returns not_xbox", func(t *testing.T) {
		port, cleanup := startFakeFTPServer(t, fakeFTPConfig{
			banner:      "220 FTP Ready",
			acceptUser:  "xboxftp",
			acceptPass:  "xboxftp",
			rootFolders: []string{"pub", "share", "sda1"},
		})
		defer cleanup()

		res := m.testWithPort("127.0.0.1", port, "xboxftp", "xboxftp")
		if res.OK {
			t.Fatalf("expected OK=false for non-Xbox FTP server")
		}
		if res.FailureStage != "not_xbox" {
			t.Fatalf("expected FailureStage=not_xbox, got %q (log=%v)", res.FailureStage, res.Log)
		}
		if res.IsXbox {
			t.Fatalf("expected IsXbox=false")
		}
		if len(res.Drives) != 0 {
			t.Fatalf("expected no Xbox drives, got %v", res.Drives)
		}
	})

	t.Run("Xbox FTP server with Hdd1 and Usb0 succeeds and confirms IsXbox", func(t *testing.T) {
		port, cleanup := startFakeFTPServer(t, fakeFTPConfig{
			banner:      "220 Aurora FTP Server ready",
			acceptUser:  "xboxftp",
			acceptPass:  "xboxftp",
			rootFolders: []string{"Flash", "Hdd1", "Usb0", "Game"},
		})
		defer cleanup()

		res := m.testWithPort("127.0.0.1", port, "xboxftp", "xboxftp")
		if !res.OK {
			t.Fatalf("expected OK=true, got failureStage=%q err=%q log=%v", res.FailureStage, res.Error, res.Log)
		}
		if res.FailureStage != "" {
			t.Fatalf("expected empty FailureStage, got %q", res.FailureStage)
		}
		if !res.IsXbox {
			t.Fatalf("expected IsXbox=true")
		}
		if len(res.Drives) != 2 || res.Drives[0] != "Hdd1" || res.Drives[1] != "Usb0" {
			t.Fatalf("expected Drives=[Hdd1 Usb0], got %v", res.Drives)
		}
	})

	t.Run("LIST failure keeps OK=true, sets ListError, and explicitly serializes isXbox=false", func(t *testing.T) {
		port, cleanup := startFakeFTPServer(t, fakeFTPConfig{
			banner:     "220 FTP Ready",
			acceptUser: "xboxftp",
			acceptPass: "xboxftp",
			failList:   true,
		})
		defer cleanup()

		res := m.testWithPort("127.0.0.1", port, "xboxftp", "xboxftp")
		if !res.OK {
			t.Fatalf("expected OK=true when login passed and LIST errored, got %+v", res)
		}
		if res.IsXbox {
			t.Fatalf("expected IsXbox=false when LIST failed")
		}
		if !strings.Contains(res.ListError, "550") {
			t.Fatalf("expected ListError to contain 550, got %q", res.ListError)
		}
		rawJSON, err := json.Marshal(res)
		if err != nil {
			t.Fatalf("marshal TestResult: %v", err)
		}
		if !strings.Contains(string(rawJSON), `"isXbox":false`) {
			t.Fatalf("expected explicit isXbox:false in JSON, got %s", string(rawJSON))
		}
		if !strings.Contains(string(rawJSON), `"listError":`) {
			t.Fatalf("expected listError in JSON, got %s", string(rawJSON))
		}
	})

	t.Run("explicit empty password is honored instead of falling back to default", func(t *testing.T) {
		port, cleanup := startFakeFTPServer(t, fakeFTPConfig{
			banner:      "220 FtpDll Ready",
			acceptUser:  "xboxftp",
			acceptPass:  "",
			rootFolders: []string{"Hdd1"},
		})
		defer cleanup()

		res := m.testWithPort("127.0.0.1", port, "xboxftp", "")
		if !res.OK || !res.IsXbox {
			t.Fatalf("expected blank password to succeed against server accepting empty pass, got %+v", res)
		}
	})
}
