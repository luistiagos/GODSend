// digital.go — content install, generic game, and digital/XBLA/DLC/XBLIG processing.
package pipeline

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"godsend/app"
	"godsend/infrastructure/ftp"
	"godsend/infrastructure/helpers"
	"godsend/models"
	"godsend/utils"
)

// ==========================================
// CONTENT INSTALL (Disc 2+ DLC path)
// ==========================================

func (s *Service) processContentInstallFromISO(gameName, safeName, isoPath string, xboxConn *models.XboxConnection) error {
	s.App.Logf("=== Content install: %s ===", gameName)

	s.App.LogStatus(gameName, "Processing", "Reading disc info...")
	info, err := utils.ProbeISODiscInfo(isoPath)
	if err != nil && !errors.Is(err, utils.ErrNoExecutable) {
		s.App.LogStatus(gameName, "Error", fmt.Sprintf("Disc probe: %v", err))
		return fmt.Errorf("disc probe: %w", err)
	}
	if info == nil {
		info = &utils.TitleExecInfo{}
	}
	titleID := ""
	if info.TitleID != 0 {
		titleID = fmt.Sprintf("%08X", info.TitleID)
	}
	layout, layoutErr := utils.ProbeISOInstallLayout(isoPath, info)
	if layoutErr != nil {
		return fmt.Errorf("disc layout: %w", layoutErr)
	}
	if layout.ContentTitleID != 0 {
		resolved := fmt.Sprintf("%08X", layout.ContentTitleID)
		if titleID != "" && resolved != titleID {
			s.App.Logf("Content install: XEX TitleID %s resolved to %s from embedded content", titleID, resolved)
		}
		titleID = resolved
		info.TitleID = layout.ContentTitleID
	} else if info.TitleID == 0 || models.IsContentDiscPlaceholderTitleID(info.TitleID) {
		if guessed := models.GuessTitleIDFromMultiDiscName(gameName); guessed != 0 {
			if titleID != "" {
				s.App.Logf("Content install: placeholder TitleID %s overridden to %08X from game name", titleID, guessed)
			} else {
				s.App.Logf("Content install: resolved TitleID %08X from game name", guessed)
			}
			titleID = fmt.Sprintf("%08X", guessed)
			info.TitleID = guessed
		} else {
			return fmt.Errorf("nao foi possivel resolver o Title ID real do disco de conteudo %q", gameName)
		}
	}
	if info.DiscNumber == 0 {
		discInfo := models.ExtractDiscInfo(gameName)
		info.DiscNumber = discInfo.DiscNumber
		if info.DiscCount == 0 {
			info.DiscCount = discInfo.DiscCount
		}
	}
	s.App.Logf("Content install: TitleID=%s disc=%d/%d", titleID, info.DiscNumber, info.DiscCount)

	s.App.LogStatus(gameName, "Processing", "Extracting content files from ISO...")
	contentDir := filepath.Join(s.outputRoot(gameName), safeName+"_content")
	if err := s.extractContentResilient(gameName, isoPath, contentDir, info); err != nil {
		s.App.LogStatus(gameName, "Error", fmt.Sprintf("Content extract: %v", err))
		if xboxConn == nil || xboxConn.Mode != "local" {
			s.cleanupStageAfterRun(gameName, contentDir, xboxConn)
		}
		return fmt.Errorf("content extract: %w", err)
	}

	if xboxConn != nil && xboxConn.Mode == "ftp" {
		s.App.LogStatus(gameName, "Processing", "FTP Transfer starting...")
		if err := s.FTP.TransferContent(contentDir, xboxConn, gameName, titleID, "00000002"); err != nil {
			s.App.Logf("FTP: initial content transfer failed for %s: %v — scheduling for retry", gameName, err)
			gameDir := filepath.Join(s.App.GetReadyDir(), safeName)
			job := ftp.PendingFTPJob{
				ID:        helpers.SanitizeFilename(gameName) + "_" + strconv.FormatInt(time.Now().UnixNano(), 36),
				GameName:  gameName,
				Type:      "content",
				SourceDir: contentDir,
				GameDir:   gameDir,
				XboxIP:    xboxConn.IP,
				Drive:     xboxConn.Drive,
				TitleID:   titleID,
				CreatedAt: time.Now(),
			}
			s.FTP.SchedulePendingFTP(job)
			return nil
		}
		os.RemoveAll(contentDir)
		s.App.LogFTPComplete(gameName, titleID, xboxConn.IP)
	} else if xboxConn != nil && xboxConn.Mode == "local" {
		s.App.LogStatus(gameName, "Processing", "Gravando no dispositivo...")
		if err := s.InstallContentLocal(contentDir, xboxConn.LocalRoot, gameName, titleID, "00000002"); err != nil {
			s.App.LogStatus(gameName, "Error", fmt.Sprintf("Gravação local: %v", err))
			return fmt.Errorf("gravacao local: %w", err)
		}
		os.RemoveAll(contentDir)
		os.RemoveAll(filepath.Join(s.App.GetReadyDir(), safeName))
		s.App.LogLocalComplete(gameName, titleID, xboxConn.LocalRoot)
	} else {
		gameDir := filepath.Join(s.App.GetReadyDir(), safeName)
		os.MkdirAll(gameDir, 0755)

		s.App.LogStatus(gameName, "Processing", "Packaging content for transfer...")
		partName := safeName + "_Part1.7z"
		if err := utils.CreateZipFromDir(contentDir, filepath.Join(gameDir, partName)); err != nil {
			s.App.LogStatus(gameName, "Error", fmt.Sprintf("Archive: %v", err))
			os.RemoveAll(contentDir)
			return fmt.Errorf("archive content: %w", err)
		}
		os.RemoveAll(contentDir)
		s.App.GamePartsMap.Store(gameName, []string{partName})
		relPath := fmt.Sprintf("Content\\0000000000000000\\%s\\00000002\\", titleID)
		s.updateGameINI_Content(gameDir, gameName, titleID, partName, relPath)
		s.App.LogStatus(gameName, "Ready", "Ready to Install")
	}
	s.App.Logf("=== Complete (Content): %s ===", gameName)
	return nil
}

// ==========================================
// GENERIC GAME PROCESSING (XBOX_360_* collections)
// ==========================================

func (s *Service) ProcessGenericGame(gameName string) {
	if err := s.ProcessGenericGameWithErr(gameName); err != nil && !errors.Is(err, app.ErrJobCancelled) {
		s.App.LogStatus(gameName, "Error", err.Error())
	}
}

// ProcessGenericGameWithErr runs the generic game pipeline and returns any error.
func (s *Service) ProcessGenericGameWithErr(gameName string) error {
	safeName := helpers.SanitizeFilename(gameName)
	if safeName == "" {
		return fmt.Errorf("Invalid game name")
	}
	if err := s.waitForLocalDestinationReady(gameName); err != nil {
		return err
	}
	s.App.LogStatus(gameName, "Processing", "Searching Internet Archive (Games)...")
	if s.IA == nil {
		return fmt.Errorf("IA service not initialized")
	}
	entry, err := s.IA.FindEntry(gameName, "games")
	if err != nil {
		s.App.Logf("ERROR [%s]: IA search failed: %v", gameName, err)
		return fmt.Errorf("IA search failed: %w", err)
	}
	if entryPlatform := s.IA.PlatformForEntry(entry); isDigitalPlatform(entryPlatform) {
		s.App.Logf("IA [%s]: entrada encontrada na coleção digital (%s → %s); seguindo pelo pipeline digital", gameName, entry.CollectionID, entry.FileName)
		return s.processDigitalEntryWithErr(gameName, entryPlatform, entry)
	}
	return s.processGenericEntryWithErr(gameName, entry)
}

func (s *Service) processGenericEntryWithErr(gameName string, entry models.IAGameEntry) error {
	s.App.Logf("=== Generic Game: %s ===", gameName)
	safeName := helpers.SanitizeFilename(gameName)
	if safeName == "" {
		return fmt.Errorf("Invalid game name")
	}
	if err := s.waitForLocalDestinationReady(gameName); err != nil {
		return err
	}
	var xboxConn *models.XboxConnection
	if c, ok := s.App.XboxConnections.Load(gameName); ok {
		cc := c.(models.XboxConnection)
		xboxConn = &cc
	}
	gameDir := filepath.Join(s.App.GetReadyDir(), safeName)
	os.MkdirAll(gameDir, 0755)

	downloadURL := iaDownloadBase + entry.CollectionID + "/" + url.PathEscape(entry.FileName)
	s.App.Logf("IA Download: %s → %s", gameName, entry.FileName)

	archivePath := filepath.Join(s.App.TempDir, safeName+filepath.Ext(entry.FileName))
	if xboxConn != nil && xboxConn.Mode == "local" {
		archivePath = s.resolveLocalSourceArchive(gameDir, safeName, ".source"+filepath.Ext(entry.FileName))
	}
	s.App.LogStatus(gameName, "Processing", "Downloading from Internet Archive...")
	if err := s.Download.DownloadWithProgress(downloadURL, archivePath, gameName, iaDownloadBase); err != nil {
		s.App.Logf("ERROR [%s]: IA download failed: %v", gameName, err)
		return fmt.Errorf("Download failed: %w", classifyLocalStorageFailure(xboxConn, "download-http", err))
	}
	if xboxConn == nil || xboxConn.Mode != "local" {
		defer os.Remove(archivePath)
	}

	s.App.LogStatus(gameName, "Processing", "Extracting archive...")
	extDir := filepath.Join(s.App.TempDir, safeName+"_ext")
	defer s.cleanupStageAfterRun(gameName, extDir, xboxConn)
	if err := s.extractArchiveResilient(gameName, archivePath, extDir); err != nil {
		return fmt.Errorf("Extract failed: %w", s.invalidateDownloadedArchiveOnCorruptExtract(gameName, archivePath, "internet archive", err))
	}
	clearCorruptArchiveRedownloadMarker(archivePath)

	installType := s.App.LookupInstallType(gameName)

	isoPath := helpers.FindFileByExt(extDir, ".iso")
	xexFolder := helpers.FindXEXFolder(extDir)
	if isoPath != "" && installType != "xex" {
		resolved, resolveErr := s.resolveISOInstallType(gameName, isoPath, installType)
		if resolveErr != nil {
			return resolveErr
		}
		installType = resolved
	}

	if installType == "xex" {
		folderName := ""
		if xexFolder != "" {
			folderName = ripFolderName(xexFolder, extDir)
		} else if isoPath != "" {
			isoXexDir := filepath.Join(s.outputRoot(gameName), safeName+"_xex")
			s.App.LogStatus(gameName, "Processing", "Extracting XEX layout from ISO...")
			if err := s.extractXEXResilient(gameName, isoPath, isoXexDir); err != nil {
				return fmt.Errorf("XEX extraction from ISO failed: %w", err)
			}
			defer s.cleanupStageAfterRun(gameName, isoXexDir, xboxConn)
			xexFolder = isoXexDir
			folderName = safeName
		} else if handled, err := s.deliverExtractedNonISOArchive(gameName, safeName, gameDir, extDir, xboxConn, "Generic"); handled {
			return err
		} else {
			return fmt.Errorf("XEX install needs a loose game folder in the archive. Try GOD (ISO) or DLC (Disc 2 content ISO).")
		}
		folderName = xexDestinationName(xexFolder, folderName, gameName)
		s.App.LogStatus(gameName, "Processing", fmt.Sprintf("XEX folder: %s", folderName))
		if err := s.installCompanionDiscContent(gameName, extDir, xexFolder, folderName, xboxConn); err != nil {
			return err
		}
		if err := s.installSiblingDiscs(gameName, extDir, xexFolder, folderName, xboxConn); err != nil {
			return err
		}
		if xboxConn != nil && xboxConn.Mode == "ftp" {
			if err := s.FTP.TransferXEX(xexFolder, folderName, xboxConn, gameName); err != nil {
				s.App.Logf("FTP: initial XEX transfer failed for %s: %v — scheduling for retry", gameName, err)
				job := ftp.PendingFTPJob{
					ID:         helpers.SanitizeFilename(gameName) + "_" + strconv.FormatInt(time.Now().UnixNano(), 36),
					GameName:   gameName,
					Type:       "xex",
					SourceDir:  xexFolder,
					GameDir:    gameDir,
					XboxIP:     xboxConn.IP,
					Drive:      xboxConn.Drive,
					FolderName: folderName,
					CreatedAt:  time.Now(),
				}
				s.FTP.SchedulePendingFTP(job)
			} else {
				os.RemoveAll(gameDir)
				s.App.LogFTPComplete(gameName, "", xboxConn.IP)
			}
		} else if xboxConn != nil && xboxConn.Mode == "local" {
			if err := s.InstallXEXLocal(xexFolder, folderName, xboxConn.LocalRoot, gameName); err != nil {
				return fmt.Errorf("Gravação local: %w", err)
			}
			os.RemoveAll(gameDir)
			tid := helpers.FindTitleIDInDir(xexFolder)
			s.App.LogLocalComplete(gameName, tid, xboxConn.LocalRoot)
		} else {
			partName := fmt.Sprintf("%s_Part1.7z", safeName)
			if err := utils.CreateZipFromDir(xexFolder, filepath.Join(gameDir, partName)); err != nil {
				return fmt.Errorf("Archive XEX: %w", err)
			}
			s.App.GamePartsMap.Store(gameName, []string{partName})
			s.updateGameINI_XEX(gameDir, gameName, folderName, partName)
			s.App.LogStatus(gameName, "Ready", "Ready to Install")
		}
		return nil
	}

	if installType == "content" {
		if isoPath == "" {
			return fmt.Errorf("DLC/content install needs an ISO. Pick XEX if this release is a loose-folder rip.")
		}
		return s.processContentInstallFromISO(gameName, safeName, isoPath, xboxConn)
	}

	// GOD (default): ISO → Games on Demand.
	if isoPath != "" {
		// The archive may carry the install disc beside the ISO; the GOD conversion below
		// only ever reads the ISO.
		if err := s.installCompanionDiscContent(gameName, extDir, "", "", xboxConn); err != nil {
			return err
		}
		godDir := filepath.Join(s.outputRoot(gameName), safeName+"_GOD")
		return s.convertAndFinalizeGODResilient(gameName, safeName, gameDir, isoPath, godDir, xboxConn)
	}

	if handled, err := s.deliverExtractedNonISOArchive(gameName, safeName, gameDir, extDir, xboxConn, "Generic"); handled {
		return err
	}
	s.App.Logf("=== Complete (Generic): %s ===", gameName)
	return fmt.Errorf("No ISO or XEX content found in archive")
}

// ==========================================
// DIGITAL / XBLA / DLC / XBLIG PROCESSING
// ==========================================

func (s *Service) ProcessDigital(gameName, platform string) {
	if err := s.ProcessDigitalWithErr(gameName, platform); err != nil && !errors.Is(err, app.ErrJobCancelled) {
		s.App.LogStatus(gameName, "Error", err.Error())
	}
}

// ProcessDigitalWithErr processes XBLA/DLC content and returns any error.
func (s *Service) ProcessDigitalWithErr(gameName, platform string) error {
	safeName := helpers.SanitizeFilename(gameName)
	if safeName == "" {
		return fmt.Errorf("Invalid game name")
	}
	if err := s.waitForLocalDestinationReady(gameName); err != nil {
		return err
	}
	s.App.LogStatus(gameName, "Processing", "Searching Internet Archive...")
	if s.IA == nil {
		return fmt.Errorf("IA service not initialized")
	}
	entry, err := s.IA.FindEntry(gameName, platform)
	if err != nil {
		return fmt.Errorf("IA search failed: %w", err)
	}
	return s.processDigitalEntryWithErr(gameName, platform, entry)
}

func (s *Service) processDigitalEntryWithErr(gameName, platform string, entry models.IAGameEntry) error {
	s.App.Logf("=== Digital: %s (%s) ===", gameName, platform)
	safeName := helpers.SanitizeFilename(gameName)
	if safeName == "" {
		return fmt.Errorf("Invalid game name")
	}
	if err := s.waitForLocalDestinationReady(gameName); err != nil {
		return err
	}
	var xboxConn *models.XboxConnection
	if c, ok := s.App.XboxConnections.Load(gameName); ok {
		cc := c.(models.XboxConnection)
		xboxConn = &cc
	}
	gameDir := filepath.Join(s.App.GetReadyDir(), safeName)
	os.MkdirAll(gameDir, 0755)

	downloadURL := iaDownloadBase + entry.CollectionID + "/" + url.PathEscape(entry.FileName)
	s.App.Logf("IA Download: %s → %s", gameName, entry.FileName)

	archivePath := filepath.Join(s.App.TempDir, safeName+"_digi"+filepath.Ext(entry.FileName))
	if xboxConn != nil && xboxConn.Mode == "local" {
		archivePath = s.resolveLocalSourceArchive(gameDir, safeName, ".source_digi"+filepath.Ext(entry.FileName))
	}
	s.App.LogStatus(gameName, "Processing", "Downloading from Internet Archive...")
	if err := s.Download.DownloadWithProgress(downloadURL, archivePath, gameName, iaDownloadBase); err != nil {
		return fmt.Errorf("Download failed: %w", classifyLocalStorageFailure(xboxConn, "download-http", err))
	}
	if xboxConn == nil || xboxConn.Mode != "local" {
		defer os.Remove(archivePath)
	}

	s.App.LogStatus(gameName, "Processing", "Extracting...")
	extDir := filepath.Join(s.App.TempDir, safeName+"_ext")
	defer s.cleanupStageAfterRun(gameName, extDir, xboxConn)
	if err := s.extractArchiveResilient(gameName, archivePath, extDir); err != nil {
		return fmt.Errorf("Extract failed: %w", s.invalidateDownloadedArchiveOnCorruptExtract(gameName, archivePath, "internet archive", err))
	}
	clearCorruptArchiveRedownloadMarker(archivePath)

	if err := s.deliverDigitalContent(gameName, safeName, gameDir, extDir, xboxConn, "Digital", "No valid Xbox content found in archive"); err != nil {
		return err
	}
	s.App.Logf("=== Complete (Digital): %s ===", gameName)
	return nil
}

type digitalContentPackage struct {
	path    string
	titleID string
	typeDir string
	size    int64
}

// collectDigitalContentPackages walks extDir and collects every valid STFS
// container along with its TitleID and ContentType folder, preserving per-file
// classification (e.g. 00000002 for DLC vs 000B0000 for Title Updates).
func collectDigitalContentPackages(extDir string) []digitalContentPackage {
	var packages []digitalContentPackage
	_ = filepath.Walk(extDir, func(p string, i os.FileInfo, e error) error {
		if e != nil || i == nil || i.IsDir() || i.Size() < 0x368 {
			return nil
		}
		ext := strings.ToLower(filepath.Ext(p))
		if ext == ".txt" || ext == ".nfo" || ext == ".jpg" {
			return nil
		}
		tid, ct := helpers.ParseXboxHeader(p)
		if tid == "" {
			return nil
		}
		typeDir := fmt.Sprintf("%08X", ct)
		if typeDir == "00000000" {
			typeDir = "00000002"
		}
		packages = append(packages, digitalContentPackage{
			path:    p,
			titleID: tid,
			typeDir: typeDir,
			size:    i.Size(),
		})
		return nil
	})
	return packages
}

func (s *Service) ensureDigitalContentFitsLocal(xboxConn *models.XboxConnection, packages []digitalContentPackage) error {
	if len(packages) <= 1 {
		return nil
	}
	root := xboxConn.LocalRoot
	if _, err := os.Stat(root); err != nil {
		return nil
	}
	if xboxConn.LocalDeviceID != "" && !localDeviceMatches(root, xboxConn.LocalDeviceID) {
		return nil
	}
	var pending int64
	for _, pkg := range packages {
		dst := filepath.Join(root, "Content", "0000000000000000", pkg.titleID, pkg.typeDir, filepath.Base(pkg.path))
		if st, err := os.Stat(dst); err == nil && st.Mode().IsRegular() && st.Size() == pkg.size {
			continue
		}
		pending += pkg.size
	}
	if pending == 0 {
		return nil
	}
	if err := s.ensureFreeSpace(root, pending); err != nil {
		return fmt.Errorf("%w: %v", ErrLocalDelivery, err)
	}
	return nil
}

// deliverDigitalContent installs every valid STFS container found under extDir
// to the target (FTP, local device, or manual Ready package).
func (s *Service) deliverDigitalContent(gameName, safeName, gameDir, extDir string, xboxConn *models.XboxConnection, logLabel, emptyErr string) error {
	packages := collectDigitalContentPackages(extDir)
	if len(packages) == 0 {
		return fmt.Errorf("%s", emptyErr)
	}
	primaryTitleID := packages[0].titleID
	if len(packages) == 1 {
		s.App.Logf("%s: TitleID=%s Type=%s", logLabel, packages[0].titleID, packages[0].typeDir)
	} else {
		s.App.Logf("%s: %d pacotes STFS encontrados (TitleID principal=%s)", logLabel, len(packages), primaryTitleID)
		for i, pkg := range packages {
			s.App.Logf("%s [%d/%d]: %s -> TitleID=%s Type=%s", logLabel, i+1, len(packages), filepath.Base(pkg.path), pkg.titleID, pkg.typeDir)
		}
	}

	if xboxConn != nil && xboxConn.Mode == "ftp" {
		drive := strings.TrimSuffix(xboxConn.Drive, ":")
		fc, err := s.FTP.ConnectWithRetry(xboxConn.IP)
		if err != nil {
			return fmt.Errorf("FTP connect failed: %w", err)
		}
		defer s.FTP.QuitConn(fc)

		var totalSize int64
		for _, pkg := range packages {
			totalSize += pkg.size
		}
		createdDirs := make(map[string]bool)
		var xfer int64
		var hwm float64
		overallStart := time.Now()
		for i, pkg := range packages {
			base := fmt.Sprintf("/%s/Content/0000000000000000/%s/%s", drive, pkg.titleID, pkg.typeDir)
			if !createdDirs[base] {
				ftp.MkdirAll(fc, base)
				createdDirs[base] = true
			}
			finalName := filepath.Base(pkg.path)
			if err := s.FTP.UploadFile(fc, pkg.path, base+"/"+finalName, gameName, &xfer, totalSize, i+1, len(packages), overallStart, &hwm); err != nil {
				return fmt.Errorf("FTP upload failed: %w", err)
			}
		}
		os.RemoveAll(gameDir)
		s.App.LogFTPComplete(gameName, primaryTitleID, xboxConn.IP)
	} else if xboxConn != nil && xboxConn.Mode == "local" {
		if err := s.ensureDigitalContentFitsLocal(xboxConn, packages); err != nil {
			return fmt.Errorf("Gravação local: %w", err)
		}
		for i, pkg := range packages {
			if s.App.IsGameJobCancelled(gameName) {
				return app.ErrJobCancelled
			}
			if len(packages) > 1 {
				s.App.LogStatus(gameName, "Processing", fmt.Sprintf("Gravando pacote %d/%d (%s)...", i+1, len(packages), filepath.Base(pkg.path)))
			}
			if err := s.InstallContentFileLocal(pkg.path, xboxConn.LocalRoot, gameName, pkg.titleID, pkg.typeDir); err != nil {
				return fmt.Errorf("Gravação local: %w", err)
			}
		}
		os.RemoveAll(gameDir)
		s.App.LogLocalComplete(gameName, primaryTitleID, xboxConn.LocalRoot)
	} else if len(packages) == 1 {
		pkg := packages[0]
		finalName := filepath.Base(pkg.path)
		relPath := fmt.Sprintf("Content\\0000000000000000\\%s\\%s\\", pkg.titleID, pkg.typeDir)
		if err := helpers.CopyFileBuffered(pkg.path, filepath.Join(gameDir, finalName)); err != nil {
			return fmt.Errorf("Copy failed: %w", err)
		}
		s.updateGameINI_Raw(gameDir, gameName, finalName, relPath, "")
		s.App.LogStatus(gameName, "Ready", "Ready to Install")
	} else {
		stageDir := filepath.Join(s.App.TempDir, safeName+"_content_ready")
		_ = os.RemoveAll(stageDir)
		defer os.RemoveAll(stageDir)
		for _, pkg := range packages {
			dst := filepath.Join(stageDir, pkg.titleID, pkg.typeDir, filepath.Base(pkg.path))
			if err := os.MkdirAll(filepath.Dir(dst), 0755); err != nil {
				return fmt.Errorf("Prepare content dir: %w", err)
			}
			if err := helpers.CopyFileBuffered(pkg.path, dst); err != nil {
				return fmt.Errorf("Copy failed: %w", err)
			}
		}
		partName := safeName + "_Part1.7z"
		if err := utils.CreateZipFromDir(stageDir, filepath.Join(gameDir, partName)); err != nil {
			return fmt.Errorf("Archive content: %w", err)
		}
		s.App.GamePartsMap.Store(gameName, []string{partName})
		s.updateGameINI_Content(gameDir, gameName, primaryTitleID, partName, "Content\\0000000000000000\\")
		s.App.LogStatus(gameName, "Ready", "Ready to Install")
	}
	return nil
}
