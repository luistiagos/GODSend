package pipeline

import (
	"bytes"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"godsend/app"
	"godsend/infrastructure/download"
	"godsend/models"
	cacheService "godsend/services/cache"
	"godsend/utils"
)

func withFakeIADownloadServer(t *testing.T, routes map[string][]byte) {
	t.Helper()
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		data, ok := routes[r.URL.Path]
		if !ok {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/zip")
		http.ServeContent(w, r, filepath.Base(r.URL.Path), time.Time{}, bytes.NewReader(data))
	}))
	t.Cleanup(ts.Close)
	prev := iaDownloadBase
	iaDownloadBase = ts.URL + "/"
	t.Cleanup(func() { iaDownloadBase = prev })
}

func newTestIAPipeline(t *testing.T) (*app.App, *Service) {
	t.Helper()
	a := app.NewApp()
	a.TempDir = t.TempDir()
	a.ToolsDir = t.TempDir()
	a.IAAuthorizationHeader = "test"
	iaSvc := &cacheService.IAService{App: a}
	dlSvc := &download.Service{App: a}
	svc := &Service{
		App:      a,
		IA:       iaSvc,
		Download: dlSvc,
	}
	return a, svc
}

func TestIAPipelineRoutesXbox360MinecraftXBLAToDigitalInstall(t *testing.T) {
	xblaZip := buildZipArchive(t, map[string][]byte{
		"Content/0000000000000000/584111F7/000D0000/584111F7000D0001": buildSTFSPackage(t, "LIVE", "584111F7", 0x000D0000, 1024),
	})
	withFakeIADownloadServer(t, map[string][]byte{
		"/microsoft_xbox360_digital_part5/Minecraft - Xbox 360 Edition (World) (XBLA).zip": xblaZip,
	})

	runCase := func(t *testing.T, viaFallback bool) {
		a, svc := newTestIAPipeline(t)
		a.GameEntryMap["minecraft - xbox 360 edition (world) (xbla)"] = models.IAGameEntry{
			CollectionID: "microsoft_xbox360_digital_part5",
			FileName:     "Minecraft - Xbox 360 Edition (World) (XBLA).zip",
		}

		usbRoot := t.TempDir()
		gameName := "Minecraft - Xbox 360 Edition (World)"
		a.XboxConnections.Store(gameName, models.XboxConnection{
			Mode:      "local",
			LocalRoot: usbRoot,
		})
		a.InstallTypeMap.Store(gameName, "god")

		if viaFallback {
			svc.ProcessGameWithFallback(gameName, "xbox360", []string{"ia"})
			gsVal, ok := a.JobQueue.Load(gameName)
			if !ok {
				t.Fatalf("expected queue status for %q", gameName)
			}
			gs := gsVal.(models.GameStatus)
			if gs.State != "Ready" {
				t.Fatalf("fallback state = %q (%s), want Ready", gs.State, gs.Message)
			}
		} else {
			if err := svc.ProcessGameWithErr(gameName, "xbox360"); err != nil {
				t.Fatalf("ProcessGameWithErr failed: %v", err)
			}
		}

		wantFile := filepath.Join(usbRoot, "Content", "0000000000000000", "584111F7", "000D0000", "584111F7000D0001")
		if info, err := os.Stat(wantFile); err != nil || info.Size() < 0x400 {
			t.Fatalf("expected XBLA package installed at %s, err=%v", wantFile, err)
		}
	}

	t.Run("via ProcessGameWithFallback (priority=ia)", func(t *testing.T) {
		runCase(t, true)
	})
	t.Run("via ProcessGameWithErr (source=ia)", func(t *testing.T) {
		runCase(t, false)
	})
}

func TestIAPipelineInstallsLooseXEXFolderWhenArchiveHasNoISO(t *testing.T) {
	xexZip := buildZipArchive(t, map[string][]byte{
		"Max Payne 3/default.xex":     createMinimalXEX2(0x5454086B),
		"Max Payne 3/data/level1.bin": []byte("GAME_LEVEL_DATA"),
	})
	withFakeIADownloadServer(t, map[string][]byte{
		"/microsoft_xbox360_m_part1/Max Payne 3.zip": xexZip,
		"/XBOX_360_4/Max Payne 3 [RF].zip":           xexZip,
	})

	t.Run("ProcessGameWithErr falls back from ErrNoISOInArchive to XEX", func(t *testing.T) {
		a, svc := newTestIAPipeline(t)
		a.GameEntryMap["max payne 3"] = models.IAGameEntry{
			CollectionID: "microsoft_xbox360_m_part1",
			FileName:     "Max Payne 3.zip",
		}

		usbRoot := t.TempDir()
		gameName := "Max Payne 3"
		a.XboxConnections.Store(gameName, models.XboxConnection{
			Mode:      "local",
			LocalRoot: usbRoot,
		})
		a.InstallTypeMap.Store(gameName, "god")

		if err := svc.ProcessGameWithErr(gameName, "xbox360"); err != nil {
			t.Fatalf("expected loose XEX folder to install without 'no .iso found in archive', got: %v", err)
		}

		entries, err := os.ReadDir(filepath.Join(usbRoot, "Games"))
		if err != nil || len(entries) == 0 {
			t.Fatalf("expected installed XEX game folder under Games/, err=%v entries=%v", err, entries)
		}
		installed := filepath.Join(usbRoot, "Games", entries[0].Name())
		if _, err := os.Stat(filepath.Join(installed, "default.xex")); err != nil {
			t.Fatalf("default.xex missing from %s: %v", installed, err)
		}
		if data, err := os.ReadFile(filepath.Join(installed, "data", "level1.bin")); err != nil || string(data) != "GAME_LEVEL_DATA" {
			t.Fatalf("game asset missing or corrupted: err=%v data=%q", err, string(data))
		}
	})

	t.Run("ProcessGenericGameWithErr installs loose XEX folder under default GOD installType", func(t *testing.T) {
		a, svc := newTestIAPipeline(t)
		a.GameEntryMap["max payne 3 [rf]"] = models.IAGameEntry{
			CollectionID: "XBOX_360_4",
			FileName:     "Max Payne 3 [RF].zip",
		}

		usbRoot := t.TempDir()
		gameName := "Max Payne 3"
		a.XboxConnections.Store(gameName, models.XboxConnection{
			Mode:      "local",
			LocalRoot: usbRoot,
		})
		a.InstallTypeMap.Store(gameName, "god")

		if err := svc.ProcessGenericGameWithErr(gameName); err != nil {
			t.Fatalf("ProcessGenericGameWithErr failed on loose XEX folder: %v", err)
		}
		entries, err := os.ReadDir(filepath.Join(usbRoot, "Games"))
		if err != nil || len(entries) == 0 {
			t.Fatalf("expected installed XEX game folder under Games/, err=%v", err)
		}
	})
}

func TestIAPipelineNonISOFallbackRejectsDLCOnlyArchiveForBaseGame(t *testing.T) {
	dlcOnlyZip := buildZipArchive(t, map[string][]byte{
		"Content/0000000000000000/434D083D/00000002/434D083D00000001": buildSTFSPackage(t, "LIVE", "434D083D", 0x00000002, 512),
	})
	withFakeIADownloadServer(t, map[string][]byte{
		"/microsoft_xbox360_d_part1/DiRT 3.zip": dlcOnlyZip,
	})

	a, svc := newTestIAPipeline(t)
	a.GameEntryMap["dirt 3"] = models.IAGameEntry{
		CollectionID: "microsoft_xbox360_d_part1",
		FileName:     "DiRT 3.zip",
	}

	usbRoot := t.TempDir()
	gameName := "DiRT 3"
	a.XboxConnections.Store(gameName, models.XboxConnection{
		Mode:      "local",
		LocalRoot: usbRoot,
	})
	a.InstallTypeMap.Store(gameName, "god")

	err := svc.ProcessGameWithErr(gameName, "xbox360")
	if err == nil || !errors.Is(err, utils.ErrNoISOInArchive) {
		t.Fatalf("expected ErrNoISOInArchive for DLC-only archive on base-game request, got: %v", err)
	}
	if _, statErr := os.Stat(filepath.Join(usbRoot, "Content")); !os.IsNotExist(statErr) {
		t.Fatalf("DLC-only archive must not be installed as a base game (stat=%v)", statErr)
	}
	if _, statErr := os.Stat(filepath.Join(a.TempDir, "DiRT 3_ext")); !os.IsNotExist(statErr) {
		t.Fatalf("unusable extracted directory must be cleaned up, not preserved (stat=%v)", statErr)
	}
}

func TestIAPipelineNonISOFallbackInstallsPlayableXBLAContainerInsideXbox360Collection(t *testing.T) {
	xblaZip := buildZipArchive(t, map[string][]byte{
		"58410995000D0001": buildSTFSPackage(t, "LIVE", "58410995", 0x000D0000, 1024),
	})
	withFakeIADownloadServer(t, map[string][]byte{
		"/microsoft_xbox360_l/Limbo.zip": xblaZip,
	})

	for _, installType := range []string{"god", "xex"} {
		t.Run("installType="+installType, func(t *testing.T) {
			a, svc := newTestIAPipeline(t)
			a.GameEntryMap["limbo"] = models.IAGameEntry{
				CollectionID: "microsoft_xbox360_l",
				FileName:     "Limbo.zip",
			}

			usbRoot := t.TempDir()
			gameName := "Limbo"
			a.XboxConnections.Store(gameName, models.XboxConnection{
				Mode:      "local",
				LocalRoot: usbRoot,
			})
			a.InstallTypeMap.Store(gameName, installType)

			if err := svc.ProcessGameWithErr(gameName, "xbox360"); err != nil {
				t.Fatalf("expected playable XBLA container in xbox360 archive to install (installType=%s), got: %v", installType, err)
			}
			wantFile := filepath.Join(usbRoot, "Content", "0000000000000000", "58410995", "000D0000", "58410995000D0001")
			if info, err := os.Stat(wantFile); err != nil || info.Size() < 0x400 {
				t.Fatalf("expected XBLA container installed at %s, err=%v", wantFile, err)
			}
			if gsVal, ok := a.JobQueue.Load(gameName); !ok || !strings.EqualFold(gsVal.(models.GameStatus).State, "Ready") {
				t.Fatalf("expected Ready state for Limbo, got %#v (ok=%v)", gsVal, ok)
			}
		})
	}
}

func TestIAPipelineNonISOFallbackInstallsPrebuiltGODPackage(t *testing.T) {
	godZip := buildZipArchive(t, map[string][]byte{
		"45410950/00007000/1A2B3C4D":               buildSTFSPackage(t, "LIVE", "45410950", 0x00007000, 1024),
		"45410950/00007000/1A2B3C4D.data/Data0000": []byte("GOD_DATA_PART_0"),
	})
	withFakeIADownloadServer(t, map[string][]byte{
		"/microsoft_xbox360_f_part1/Prebuilt GOD.zip": godZip,
	})

	for _, installType := range []string{"god", "xex"} {
		t.Run("installType="+installType, func(t *testing.T) {
			a, svc := newTestIAPipeline(t)
			a.GameEntryMap["prebuilt god"] = models.IAGameEntry{
				CollectionID: "microsoft_xbox360_f_part1",
				FileName:     "Prebuilt GOD.zip",
			}

			usbRoot := t.TempDir()
			gameName := "Prebuilt GOD"
			a.XboxConnections.Store(gameName, models.XboxConnection{
				Mode:      "local",
				LocalRoot: usbRoot,
			})
			a.InstallTypeMap.Store(gameName, installType)

			if err := svc.ProcessGameWithErr(gameName, "xbox360"); err != nil {
				t.Fatalf("expected prebuilt GOD package to install (installType=%s), got: %v", installType, err)
			}
			gamesEntries, err := os.ReadDir(filepath.Join(usbRoot, "Games"))
			if err != nil || len(gamesEntries) == 0 {
				t.Fatalf("expected GOD folder installed under Games/, err=%v entries=%v", err, gamesEntries)
			}
			installedGOD := filepath.Join(usbRoot, "Games", gamesEntries[0].Name(), "00007000", "1A2B3C4D")
			if _, err := os.Stat(installedGOD); err != nil {
				t.Fatalf("expected GOD header at %s, err=%v", installedGOD, err)
			}
		})
	}
}

func TestIAPipelineFallbackSkipsDLCOnlyMatchWithoutDownloading(t *testing.T) {
	downloads := 0
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		downloads++
		http.NotFound(w, r)
	}))
	t.Cleanup(ts.Close)
	prev := iaDownloadBase
	iaDownloadBase = ts.URL + "/"
	t.Cleanup(func() { iaDownloadBase = prev })

	a, svc := newTestIAPipeline(t)
	// Seed only a DLC entry (as in production for DiRT 3 / Max Payne 3).
	a.GameEntryMap["dirt_3"] = models.IAGameEntry{
		CollectionID: "XBOX_360_DLC_1",
		FileName:     "DiRT_3.rar",
	}
	// Disable live archive.org lookups for xbox360 in this offline unit test so
	// we prove the DLC entry is ignored and zero downloads are attempted.
	prevColls := app.IACollections["xbox360"]
	app.IACollections["xbox360"] = nil
	t.Cleanup(func() { app.IACollections["xbox360"] = prevColls })

	usbRoot := t.TempDir()
	gameName := "DiRT 3"
	a.XboxConnections.Store(gameName, models.XboxConnection{
		Mode:      "local",
		LocalRoot: usbRoot,
	})
	a.InstallTypeMap.Store(gameName, "god")

	svc.ProcessGameWithFallback(gameName, "xbox360", []string{"ia"})

	if downloads != 0 {
		t.Fatalf("expected 0 downloads when only DLC matches, got %d", downloads)
	}
	gsVal, ok := a.JobQueue.Load(gameName)
	if !ok {
		t.Fatalf("expected queue status for %q", gameName)
	}
	gs := gsVal.(models.GameStatus)
	if gs.State != "Error" || gs.Message != noSourceHasGameMessage {
		t.Fatalf("got status %+v, want Error with noSourceHasGameMessage", gs)
	}
}
