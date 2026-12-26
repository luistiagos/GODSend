// huggingface.go — HuggingFace XEX game download and install pipeline.
package pipeline

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"godsend/app"
	"godsend/infrastructure/ftp"
	"godsend/infrastructure/helpers"
	"godsend/models"
	"godsend/services"
	cacheService "godsend/services/cache"
	"godsend/utils"
)

// ProcessHuggingFaceGame downloads and processes an XEX game folder from HuggingFace.
func (s *Service) ProcessHuggingFaceGame(gameName string, downloadURL string) {
	if err := s.ProcessHuggingFaceGameWithErr(gameName, downloadURL); err != nil && !errors.Is(err, app.ErrJobCancelled) {
		s.App.LogStatus(gameName, "Error", err.Error())
	}
}

// ProcessHuggingFaceGameWithErr downloads and processes an XEX game folder, returning any error.
func (s *Service) ProcessHuggingFaceGameWithErr(gameName string, downloadURL string) error {
	downloadURL = cacheService.NormalizeHuggingFaceDownloadURL(downloadURL)
	s.App.Logf("=== HuggingFace: %s ===", gameName)
	safeName := helpers.SanitizeFilename(gameName)
	if safeName == "" {
		return fmt.Errorf("Invalid game name")
	}
	if cacheService.IsKnownIncompleteHuggingFaceURL(downloadURL) {
		return fmt.Errorf("pacote HuggingFace corrompido ou incompativel com o console (lancamento nao instalavel)")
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

	ext := strings.ToLower(filepath.Ext(downloadURL))
	if ext == "" || (ext != ".zip" && ext != ".rar" && ext != ".7z") {
		ext = ".7z"
	}
	archivePath := filepath.Join(s.App.TempDir, safeName+"_hf"+ext)
	if xboxConn != nil && xboxConn.Mode == "local" {
		archivePath = s.resolveLocalSourceArchive(gameDir, safeName, ".source_hf"+ext)
	}
	s.App.LogStatus(gameName, "Processing", "Downloading from HuggingFace...")
	if err := s.Download.DownloadWithProgress(downloadURL, archivePath, gameName, "huggingface.co"); err != nil {
		s.App.Logf("ERROR [%s]: HuggingFace download failed: %v", gameName, err)
		return fmt.Errorf("HuggingFace download failed: %w", classifyLocalStorageFailure(xboxConn, "download-http", err))
	}
	if xboxConn == nil || xboxConn.Mode != "local" {
		defer os.Remove(archivePath)
	}

	s.App.LogStatus(gameName, "Processing", "Extracting HuggingFace archive...")
	extDir := filepath.Join(s.outputRoot(gameName), safeName+"_hf_ext")
	defer s.cleanupStageAfterRun(gameName, extDir, xboxConn)
	if err := s.extractArchiveResilient(gameName, archivePath, extDir); err != nil {
		return fmt.Errorf("Extract failed: %w", s.invalidateDownloadedArchiveOnCorruptExtract(gameName, archivePath, "huggingface", err))
	}
	clearCorruptArchiveRedownloadMarker(archivePath)

	xexFolder := helpers.FindXEXFolder(extDir)
	folderName := ""
	if xexFolder != "" {
		folderName = xexDestinationName(xexFolder, ripFolderName(xexFolder, extDir), gameName)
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
			largeFile, largeSize := findFileExceedingFAT32Limit(xexFolder)
			if largeFile != "" && helpers.IsFATVolume(xboxConn.LocalRoot) {
				s.App.Logf("HUGGINGFACE [%s]: XEX contains file >= 4 GB (%s: %.2f GB) incompatible with FAT32 — switching provider for ISO/GOD",
					gameName, filepath.Base(largeFile), float64(largeSize)/(1024*1024*1024))
				return fmt.Errorf("%w: formato XEX possui arquivo de %.2f GB (%s) incompativel com pendrive FAT32 (limite 4 GB)",
					ErrFAT32FileSizeLimit, float64(largeSize)/(1024*1024*1024), filepath.Base(largeFile))
			}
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
		s.App.Logf("=== Complete (HuggingFace XEX): %s ===", gameName)
		return nil
	}

	if isoInArchive := helpers.FindFileByExt(extDir, ".iso"); isoInArchive != "" {
		isoXexDir := filepath.Join(s.outputRoot(gameName), safeName+"_xex")
		s.App.LogStatus(gameName, "Processing", "Extracting XEX layout from ISO...")
		if err := s.extractXEXResilient(gameName, isoInArchive, isoXexDir); err != nil {
			return fmt.Errorf("XEX from ISO: %w", err)
		}
		defer s.cleanupStageAfterRun(gameName, isoXexDir, xboxConn)
		xexFolder = isoXexDir
		folderName = helpers.XEXFolderName(xexFolder, safeName)

		s.App.LogStatus(gameName, "Processing", fmt.Sprintf("XEX folder: %s", folderName))
		if err := s.installCompanionDiscContent(gameName, extDir, xexFolder, folderName, xboxConn); err != nil {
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
			largeFile, largeSize := findFileExceedingFAT32Limit(xexFolder)
			if largeFile != "" && helpers.IsFATVolume(xboxConn.LocalRoot) {
				s.App.Logf("HUGGINGFACE [%s]: XEX contains file >= 4 GB (%s: %.2f GB) incompatible with FAT32 — switching provider for ISO/GOD",
					gameName, filepath.Base(largeFile), float64(largeSize)/(1024*1024*1024))
				return fmt.Errorf("%w: formato XEX possui arquivo de %.2f GB (%s) incompativel com pendrive FAT32 (limite 4 GB)",
					ErrFAT32FileSizeLimit, float64(largeSize)/(1024*1024*1024), filepath.Base(largeFile))
			}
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
		s.App.Logf("=== Complete (HuggingFace XEX from ISO): %s ===", gameName)
		return nil
	}

	if godDir, titleID, mediaID, err := helpers.FindGODPackage(extDir); err == nil && godDir != "" {
		s.App.LogStatus(gameName, "Processing", fmt.Sprintf("GOD package detected: %s (TitleID: %s)", mediaID, titleID))
		resolvedName := services.LookupTitleName(titleID)
		if resolvedName == "" {
			resolvedName = gameName
		}
		// After FindGODPackage the package itself lives under godDir, so excluding godDir
		// leaves only the other discs of the release for the companion install.
		// Include the GOD tree in the upfront local space check so the install disc is not
		// written alone when the destination cannot hold both.
		var godTrees map[string]string
		if xboxConn != nil && xboxConn.Mode == "local" {
			godTrees = map[string]string{
				filepath.Join(godDir, titleID): s.localGODDir(xboxConn.LocalRoot, titleID, resolvedName),
			}
		}
		if err := s.installCompanionDiscContentWithExtraLocalTrees(gameName, extDir, godDir, "", godTrees, xboxConn); err != nil {
			return err
		}
		if xboxConn != nil && xboxConn.Mode == "ftp" {
			if err := s.FTP.TransferGame(godDir, xboxConn, gameName, titleID, mediaID, resolvedName); err != nil {
				s.App.Logf("FTP: initial GOD transfer failed for %s: %v — scheduling for retry", gameName, err)
				job := ftp.PendingFTPJob{
					ID:           helpers.SanitizeFilename(gameName) + "_" + strconv.FormatInt(time.Now().UnixNano(), 36),
					GameName:     gameName,
					Type:         "god",
					SourceDir:    godDir,
					GameDir:      gameDir,
					XboxIP:       xboxConn.IP,
					Drive:        xboxConn.Drive,
					TitleID:      titleID,
					MediaID:      mediaID,
					ResolvedName: resolvedName,
					CreatedAt:    time.Now(),
				}
				s.FTP.SchedulePendingFTP(job)
			} else {
				os.RemoveAll(gameDir)
				s.App.LogFTPComplete(gameName, titleID, xboxConn.IP)
			}
		} else if xboxConn != nil && xboxConn.Mode == "local" {
			if err := s.InstallGameLocal(godDir, xboxConn.LocalRoot, gameName, titleID, resolvedName); err != nil {
				return fmt.Errorf("Gravação local GOD: %w", err)
			}
			os.RemoveAll(gameDir)
			s.App.LogLocalComplete(gameName, titleID, xboxConn.LocalRoot)
		} else {
			titleID, mediaID, err := helpers.BucketAndZip(s.App, godDir, gameDir, gameName, safeName)
			if err != nil {
				return fmt.Errorf("Archive GOD: %w", err)
			}
			s.updateGameINI_Parts(gameDir, gameName, titleID, mediaID, resolvedName, nil)
			s.App.LogStatus(gameName, "Ready", "Ready to Install")
		}
		s.App.Logf("=== Complete (HuggingFace GOD): %s ===", gameName)
		return nil
	}

	if contentFile, titleID, typeDir, err := helpers.FindContentPackage(extDir); err == nil && contentFile != "" {
		s.App.LogStatus(gameName, "Processing", fmt.Sprintf("Content package detected (TitleID: %s, Type: %s)", titleID, typeDir))
		if err := s.installCompanionDiscContent(gameName, extDir, filepath.Dir(contentFile), "", xboxConn); err != nil {
			return err
		}
		if xboxConn != nil && xboxConn.Mode == "ftp" {
			if err := s.FTP.TransferContent(filepath.Dir(contentFile), xboxConn, gameName, titleID, typeDir); err != nil {
				s.App.Logf("FTP: initial Content transfer failed for %s: %v", gameName, err)
				return fmt.Errorf("FTP Content transfer failed: %w", err)
			}
			os.RemoveAll(gameDir)
			s.App.LogFTPComplete(gameName, titleID, xboxConn.IP)
		} else if xboxConn != nil && xboxConn.Mode == "local" {
			if err := s.InstallContentFileLocal(contentFile, xboxConn.LocalRoot, gameName, titleID, typeDir); err != nil {
				return fmt.Errorf("Gravação local Content: %w", err)
			}
			os.RemoveAll(gameDir)
			s.App.LogLocalComplete(gameName, titleID, xboxConn.LocalRoot)
		} else {
			s.App.LogStatus(gameName, "Ready", "Ready to Install")
		}
		s.App.Logf("=== Complete (HuggingFace Content): %s ===", gameName)
		return nil
	}

	if elf := helpers.FindFileByExt(extDir, ".elf"); elf != "" {
		return fmt.Errorf("pacote HuggingFace contem apenas binario XeLL ELF (%s) para boot via Eject/XeLL, sem executavel compativel com a dashboard (.xex)", filepath.Base(elf))
	}
	if nested := helpers.FindFileByExt(extDir, ".rar"); nested != "" {
		return fmt.Errorf("pacote HuggingFace corrompido: contem arquivo compactado aninhado (%s) sem executavel extraido", filepath.Base(nested))
	}
	if orphanGOD := findOrphanGODDataDir(extDir); orphanGOD != "" {
		return fmt.Errorf("pacote HuggingFace corrompido ou incompleto: pasta GOD (%s) sem arquivo de cabecalho", orphanGOD)
	}

	return fmt.Errorf("No default.xex, .iso, GOD, or Content package found in HuggingFace archive")
}

// findOrphanGODDataDir detects a GOD *.data directory containing Data00xx chunks
// whose companion header file is missing, so incomplete GOD uploads fail with a
// clear diagnostic instead of a generic "No default.xex" error.
func findOrphanGODDataDir(dir string) string {
	var found string
	_ = filepath.Walk(dir, func(p string, info os.FileInfo, err error) error {
		if err != nil || info == nil || !info.IsDir() {
			return nil
		}
		if !strings.HasSuffix(strings.ToLower(info.Name()), ".data") {
			return nil
		}
		headerPath := strings.TrimSuffix(p, filepath.Ext(p))
		if st, statErr := os.Stat(headerPath); statErr == nil && !st.IsDir() {
			return nil
		}
		entries, readErr := os.ReadDir(p)
		if readErr != nil {
			return nil
		}
		for _, e := range entries {
			if e.IsDir() {
				continue
			}
			lower := strings.ToLower(e.Name())
			if strings.HasPrefix(lower, "data") && len(lower) >= 8 {
				allDigits := true
				for i := 4; i < len(lower); i++ {
					if lower[i] < '0' || lower[i] > '9' {
						allDigits = false
						break
					}
				}
				if allDigits {
					found = info.Name()
					return filepath.SkipAll
				}
			}
		}
		return nil
	})
	return found
}

func findFileExceedingFAT32Limit(dir string) (string, int64) {
	var foundName string
	var foundSize int64
	// Another disc of the same title nested in the game folder, and the Content tree beside its
	// default.xex, are not copied with the game (utils.NonGameFolders).
	nestedDiscs := utils.NonGameFolders(dir)
	_ = filepath.Walk(dir, func(p string, info os.FileInfo, err error) error {
		if err == nil && info != nil && info.IsDir() && utils.WithinAnyDir(p, nestedDiscs) {
			return filepath.SkipDir
		}
		if err != nil || info == nil || info.IsDir() {
			return nil
		}
		if info.Size() >= 4294967295 {
			foundName = p
			foundSize = info.Size()
			return filepath.SkipAll
		}
		return nil
	})
	return foundName, foundSize
}
