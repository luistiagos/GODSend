// pipeline.go — ISO processing pipelines (local and online Redump).
package pipeline

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"godsend/app"
	"godsend/infrastructure/download"
	"godsend/infrastructure/ftp"
	"godsend/infrastructure/helpers"
	"godsend/infrastructure/torrent"
	"godsend/models"
	"godsend/services"
	"godsend/services/cache"
	"godsend/utils"
)

// iaDownloadBase is overridden in tests to serve IA archives from httptest.
var iaDownloadBase = app.IADownloadBase

func isDigitalPlatform(platform string) bool {
	return platform == "digital" || platform == "xbla" || platform == "dlc" || platform == "xblig"
}

func isPlayableDigitalTypeDir(typeDir string) bool {
	switch typeDir {
	case "000D0000", "00007000", "00005000", "00004000", "00002000":
		return true
	default:
		return false
	}
}

func hasPlayableDigitalPackage(packages []digitalContentPackage) bool {
	for _, pkg := range packages {
		if isPlayableDigitalTypeDir(pkg.typeDir) {
			return true
		}
	}
	return false
}

// Service orchestrates all game processing pipelines.
type Service struct {
	App         *app.App
	IA          *cache.IAService
	Minerva     *cache.MinervaService
	ROM         *cache.ROMService
	HuggingFace *cache.HuggingFaceService
	Download    *download.Service
	FTP         *ftp.Service
	Torrent     *torrent.Service
}

// ==========================================
// LOCAL ISO PROCESSING
// ==========================================

func (s *Service) ProcessLocalISO(gameName, isoPath string) {
	s.App.Logf("=== Local ISO: %s ===", gameName)
	if failed := s.App.EnsureWorkingVolume(); failed != "" {
		s.App.Logf("[WARN] Working scratch volume %s was unavailable; reverted to %s for local ISO of %s", failed, s.App.TempDir, gameName)
	}
	safeName := helpers.SanitizeFilename(gameName)
	if safeName == "" {
		s.App.LogStatus(gameName, "Error", "Invalid game name")
		return
	}
	if err := s.waitForLocalDestinationReady(gameName); err != nil {
		if !errors.Is(err, app.ErrJobCancelled) {
			s.App.LogStatus(gameName, "Error", err.Error())
		}
		return
	}
	var xboxConn *models.XboxConnection
	if c, ok := s.App.XboxConnections.Load(gameName); ok {
		cc := c.(models.XboxConnection)
		xboxConn = &cc
	}

	installType := s.App.LookupInstallType(gameName)
	if installType != "xex" {
		resolved, err := s.resolveISOInstallType(gameName, isoPath, installType)
		if err != nil {
			s.App.LogStatus(gameName, "Error", err.Error())
			return
		}
		installType = resolved
	}
	if installType == "xex" {
		xexDir := filepath.Join(s.outputRoot(gameName), safeName+"_xex")
		s.App.LogStatus(gameName, "Processing", "Extracting XEX layout from ISO...")
		if err := s.extractXEXResilient(gameName, isoPath, xexDir); err != nil {
			s.App.LogStatus(gameName, "Error", fmt.Sprintf("XEX from ISO: %v", err))
			return
		}
		defer s.cleanupStageAfterRun(gameName, xexDir, xboxConn)
		folderName := helpers.XEXFolderName(xexDir, safeName)
		// No archive here (extDir ""): the content/ tree beside the ISO's default.xex is the only
		// install payload, and it is kept out of the game copy (utils.NonGameFolders).
		if err := s.installCompanionDiscContent(gameName, "", xexDir, folderName, xboxConn); err != nil {
			s.App.LogStatus(gameName, "Error", err.Error())
			return
		}

		gameDir := filepath.Join(s.App.GetReadyDir(), safeName)
		os.MkdirAll(gameDir, 0755)
		if xboxConn != nil && xboxConn.Mode == "ftp" {
			if err := s.FTP.TransferXEX(xexDir, folderName, xboxConn, gameName); err != nil {
				s.App.Logf("FTP: initial XEX transfer failed for %s: %v — scheduling for retry", gameName, err)
				job := ftp.PendingFTPJob{
					ID:         helpers.SanitizeFilename(gameName) + "_" + strconv.FormatInt(time.Now().UnixNano(), 36),
					GameName:   gameName,
					Type:       "xex",
					SourceDir:  xexDir,
					GameDir:    gameDir,
					XboxIP:     xboxConn.IP,
					Drive:      xboxConn.Drive,
					FolderName: folderName,
					CreatedAt:  time.Now(),
				}
				s.FTP.SchedulePendingFTP(job)
				return
			}
			os.RemoveAll(gameDir)
			s.App.LogFTPComplete(gameName, "", xboxConn.IP)
		} else if xboxConn != nil && xboxConn.Mode == "local" {
			if err := s.InstallXEXLocal(xexDir, folderName, xboxConn.LocalRoot, gameName); err != nil {
				s.App.LogStatus(gameName, "Error", fmt.Sprintf("Gravação local: %v", err))
				return
			}
			os.RemoveAll(gameDir)
			tid := helpers.FindTitleIDInDir(xexDir)
			s.App.LogLocalComplete(gameName, tid, xboxConn.LocalRoot)
		} else {
			partName := fmt.Sprintf("%s_Part1.7z", safeName)
			if err := utils.CreateZipFromDir(xexDir, filepath.Join(gameDir, partName)); err != nil {
				s.App.LogStatus(gameName, "Error", fmt.Sprintf("Archive XEX: %v", err))
				return
			}
			s.App.GamePartsMap.Store(gameName, []string{partName})
			s.updateGameINI_XEX(gameDir, gameName, folderName, partName)
			s.App.LogStatus(gameName, "Ready", "Ready to Install")
		}
		if gs, ok := s.App.JobQueue.Load(gameName); ok && gs.(models.GameStatus).State == "Ready" {
			if err := os.Remove(isoPath); err == nil {
				s.App.Logf("Cleanup: deleted source ISO: %s", filepath.Base(isoPath))
			}
			s.cleanupCompletedLocalScratch(gameName)
		}
		s.App.Logf("=== Complete (local XEX from ISO): %s ===", gameName)
		return
	}
	if installType == "content" {
		if err := s.processContentInstallFromISO(gameName, safeName, isoPath, xboxConn); err != nil {
			s.App.LogStatus(gameName, "Error", err.Error())
			return
		}
		if gs, ok := s.App.JobQueue.Load(gameName); ok && gs.(models.GameStatus).State == "Ready" {
			if err := os.Remove(isoPath); err == nil {
				s.App.Logf("Cleanup: deleted source ISO: %s", filepath.Base(isoPath))
			}
			s.cleanupCompletedLocalScratch(gameName)
		}
		return
	}

	gameDir := filepath.Join(s.App.GetReadyDir(), safeName)
	os.MkdirAll(gameDir, 0755)

	godDir := filepath.Join(s.outputRoot(gameName), safeName+"_GOD")
	if err := s.convertAndFinalizeGODResilient(gameName, safeName, gameDir, isoPath, godDir, xboxConn); err != nil {
		s.App.LogStatus(gameName, "Error", err.Error())
		return
	}
	s.cleanupCompletedLocalScratch(gameName)
}

// ==========================================
// ONLINE ISO PROCESSING (Redump)
// ==========================================

func (s *Service) ProcessGame(gameName, platform string) {
	if err := s.ProcessGameWithErr(gameName, platform); err != nil && !errors.Is(err, app.ErrJobCancelled) {
		s.App.LogStatus(gameName, "Error", err.Error())
	}
}

// ProcessGameWithErr runs the online game pipeline and returns any error.
func (s *Service) ProcessGameWithErr(gameName, platform string) error {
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
		s.App.Logf("ERROR [%s]: IA search failed: %v", gameName, err)
		return fmt.Errorf("IA search failed: %w", err)
	}
	if entryPlatform := s.IA.PlatformForEntry(entry); entryPlatform != "" && entryPlatform != platform {
		if isDigitalPlatform(entryPlatform) {
			s.App.Logf("IA [%s]: entrada encontrada na coleção digital (%s → %s); seguindo pelo pipeline digital", gameName, entry.CollectionID, entry.FileName)
			return s.processDigitalEntryWithErr(gameName, entryPlatform, entry)
		}
		if entryPlatform == "games" {
			s.App.Logf("IA [%s]: entrada encontrada na coleção games (%s → %s); seguindo pelo pipeline genérico", gameName, entry.CollectionID, entry.FileName)
			return s.processGenericEntryWithErr(gameName, entry)
		}
	}
	return s.processGameEntryWithErr(gameName, platform, entry)
}

func (s *Service) processGameEntryWithErr(gameName, platform string, entry models.IAGameEntry) error {
	s.App.Logf("=== Online ISO: %s (%s) ===", gameName, platform)
	if failed := s.App.EnsureWorkingVolume(); failed != "" {
		s.App.Logf("[WARN] Working scratch volume %s was unavailable; reverted to %s for online game %s", failed, s.App.TempDir, gameName)
	}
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
		// Keep a completed source archive outside transient scratch. If the app is
		// restarted after a USB failure, DownloadWithProgress reuses this file.
		archivePath = s.resolveLocalSourceArchive(gameDir, safeName, ".source"+filepath.Ext(entry.FileName))
	}
	s.App.LogStatus(gameName, "Processing", "Downloading from Internet Archive...")
	if err := s.Download.DownloadWithProgress(downloadURL, archivePath, gameName, iaDownloadBase); err != nil {
		s.App.Logf("ERROR [%s]: IA download failed: %v", gameName, err)
		return fmt.Errorf("Download failed: %w", classifyLocalStorageFailure(xboxConn, "download-http", err))
	}

	installType := s.App.LookupInstallType(gameName)

	if installType == "xex" {
		extDir := filepath.Join(s.App.TempDir, safeName+"_ext")
		s.App.LogStatus(gameName, "Processing", "Extracting archive for XEX...")
		if err := s.extractArchiveResilient(gameName, archivePath, extDir); err != nil {
			err = s.invalidateDownloadedArchiveOnCorruptExtract(gameName, archivePath, "internet archive", err)
			if xboxConn == nil || xboxConn.Mode != "local" {
				os.Remove(archivePath)
			}
			s.App.Logf("ERROR [%s]: XEX extract failed: %v", gameName, err)
			return fmt.Errorf("Extract failed: %w", err)
		}
		clearCorruptArchiveRedownloadMarker(archivePath)
		if xboxConn == nil || xboxConn.Mode != "local" {
			os.Remove(archivePath)
		}
		defer s.cleanupStageAfterRun(gameName, extDir, xboxConn)

		xexFolder := helpers.FindXEXFolder(extDir)
		folderName := ""
		if xexFolder != "" {
			folderName = ripFolderName(xexFolder, extDir)
		} else if isoInArchive := helpers.FindFileByExt(extDir, ".iso"); isoInArchive != "" {
			isoXexDir := filepath.Join(s.outputRoot(gameName), safeName+"_xex")
			s.App.LogStatus(gameName, "Processing", "Extracting XEX layout from ISO...")
			if err := s.extractXEXResilient(gameName, isoInArchive, isoXexDir); err != nil {
				return fmt.Errorf("XEX from ISO: %w", err)
			}
			defer s.cleanupStageAfterRun(gameName, isoXexDir, xboxConn)
			xexFolder = isoXexDir
			folderName = safeName
		} else if handled, err := s.deliverExtractedNonISOArchive(gameName, safeName, gameDir, extDir, xboxConn, "IA"); handled {
			return err
		} else {
			return fmt.Errorf("No default.xex in archive — XEX needs a loose folder rip. Use GOD or DLC for ISO-only Redump releases.")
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
		s.App.Logf("=== Complete (Redump XEX): %s ===", gameName)
		return nil
	}

	s.App.LogStatus(gameName, "Processing", "Extracting ISO...")
	isoPath, isoExtDir, err := s.extractISOResilient(gameName, safeName, archivePath, filepath.Join(s.App.TempDir))
	if err != nil && errors.Is(err, utils.ErrNoISOInArchive) && installType != "content" {
		_ = os.RemoveAll(isoExtDir)
		_ = os.Remove(stageCheckpointPath(isoExtDir))
		_ = os.Remove(stageSourceMarkerPath(isoExtDir))

		s.App.Logf("IA [%s]: arquivo %s nao contem .iso; extraindo pacote completo para detectar XEX/GOD/XBLA", gameName, entry.FileName)
		extDir := filepath.Join(s.App.TempDir, safeName+"_ext")
		s.App.LogStatus(gameName, "Processing", "Extraindo pacote do jogo...")
		extErr := s.extractArchiveResilient(gameName, archivePath, extDir)
		if extErr != nil {
			extErr = s.invalidateDownloadedArchiveOnCorruptExtract(gameName, archivePath, "internet archive", extErr)
		}
		if xboxConn == nil || xboxConn.Mode != "local" {
			os.Remove(archivePath)
		}
		if extErr != nil {
			s.App.Logf("ERROR [%s]: Full extract fallback failed: %v", gameName, extErr)
			return fmt.Errorf("Extract failed: %w", extErr)
		}
		clearCorruptArchiveRedownloadMarker(archivePath)

		handled, delivErr := s.deliverExtractedNonISOArchive(gameName, safeName, gameDir, extDir, xboxConn, "IA")
		if handled {
			s.cleanupStageAfterRun(gameName, extDir, xboxConn)
			return delivErr
		}
		_ = os.RemoveAll(extDir)
		_ = os.Remove(stageCheckpointPath(extDir))
		_ = os.Remove(stageSourceMarkerPath(extDir))
		s.App.Logf("ERROR [%s]: Extract failed: %v", gameName, err)
		return fmt.Errorf("Extract failed: %w", err)
	}
	if err != nil {
		err = s.invalidateDownloadedArchiveOnCorruptExtract(gameName, archivePath, "internet archive", err)
	}
	if xboxConn == nil || xboxConn.Mode != "local" {
		os.Remove(archivePath)
	}
	if err != nil {
		s.App.Logf("ERROR [%s]: Extract failed: %v", gameName, err)
		return fmt.Errorf("Extract failed: %w", err)
	}
	clearCorruptArchiveRedownloadMarker(archivePath)
	// The archive may carry the rest of the release beside the ISO; nothing below installs it.
	if err := s.installCompanionDiscContent(gameName, isoExtDir, "", "", xboxConn); err != nil {
		return err
	}
	installType, err = s.resolveISOInstallType(gameName, isoPath, installType)
	if err != nil {
		return err
	}

	if installType == "content" {
		if err := s.processContentInstallFromISO(gameName, safeName, isoPath, xboxConn); err != nil {
			return err
		}
		os.Remove(isoPath)
		return nil
	}
	if err := s.requireInstallContentForISO(gameName, isoPath, xboxConn); err != nil {
		return err
	}

	localRebuilds := 0
	for {
		s.App.LogStatus(gameName, "Processing", "Converting to GOD...")
		godDir := filepath.Join(s.outputRoot(gameName), safeName+"_GOD")
		if err := s.convertGODResilient(gameName, isoPath, godDir); err != nil {
			if xboxConn != nil && xboxConn.Mode == "local" && xboxConn.LocalDeviceID != "" && (!localDeviceMatches(xboxConn.LocalRoot, xboxConn.LocalDeviceID) || isLikelyLocalDeviceError(err)) {
				if !localDeviceMatches(xboxConn.LocalRoot, xboxConn.LocalDeviceID) {
					if waitErr := s.waitForLocalDevice(xboxConn.LocalRoot, xboxConn.LocalDeviceID, gameName); waitErr != nil {
						return waitErr
					}
				}
				localRebuilds++
				if localRebuilds > 3 {
					return fmt.Errorf("%w: nao foi possivel reconstruir GOD apos repetidas desconexoes: %v", ErrLocalDelivery, err)
				}
				s.App.Logf("LOCAL [%s]: dispositivo caiu durante a conversao; refazendo GOD a partir da ISO preservada", gameName)
				continue
			}
			s.App.Logf("ERROR [%s]: iso2god failed: %v", gameName, err)
			if xboxConn == nil || xboxConn.Mode != "local" {
				os.Remove(isoPath)
			}
			os.RemoveAll(godDir)
			return fmt.Errorf("GOD convert failed: %w", err)
		}

		titleID, mediaID, err := helpers.DetectGodStructure(godDir)
		if err != nil {
			if xboxConn != nil && xboxConn.Mode == "local" {
				if xboxConn.LocalDeviceID != "" && !localDeviceMatches(xboxConn.LocalRoot, xboxConn.LocalDeviceID) {
					if waitErr := s.waitForLocalDevice(xboxConn.LocalRoot, xboxConn.LocalDeviceID, gameName); waitErr != nil {
						return waitErr
					}
				}
				localRebuilds++
				if localRebuilds <= 3 {
					s.App.Logf("LOCAL [%s]: GOD temporario incompleto; reconstruindo da ISO preservada: %v", gameName, err)
					continue
				}
				return fmt.Errorf("%w: GOD temporario permaneceu invalido apos reconstrucoes: %v", ErrLocalDelivery, err)
			}
			os.RemoveAll(godDir)
			return fmt.Errorf("GOD structure detect failed: %w", err)
		}
		s.App.Logf("Online ISO: TitleID=%s MediaID=%s", titleID, mediaID)
		err = s.finalizeGOD(gameName, safeName, gameDir, godDir, titleID, mediaID, xboxConn)
		if errors.Is(err, ErrLocalSourceLost) {
			localRebuilds++
			if localRebuilds > 3 {
				return fmt.Errorf("%w: staging GOD foi perdido repetidamente; ISO e download foram preservados: %v", ErrLocalDelivery, err)
			}
			s.App.Logf("LOCAL [%s]: staging perdido; reconstruindo GOD a partir da ISO preservada", gameName)
			continue
		}
		if err == nil {
			os.Remove(isoPath)
		}
		return err
	}
}

// finalizeGOD handles the FTP vs HTTP packaging step shared by local and online ISO flows.
func (s *Service) finalizeGOD(gameName, safeName, gameDir, godDir, titleID, mediaID string, xboxConn *models.XboxConnection) error {
	s.App.LogStatus(gameName, "Processing", "Looking up title name...")
	resolvedName := services.LookupTitleName(titleID)

	if xboxConn != nil && xboxConn.Mode == "ftp" {
		s.App.LogStatus(gameName, "Processing", "FTP Transfer starting...")
		if err := s.FTP.TransferGame(godDir, xboxConn, gameName, titleID, mediaID, resolvedName); err != nil {
			s.App.Logf("FTP: initial transfer failed for %s: %v — scheduling for retry", gameName, err)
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
			return nil
		}
		os.RemoveAll(godDir)
		os.RemoveAll(gameDir)
		s.App.LogFTPComplete(gameName, titleID, xboxConn.IP)
	} else if xboxConn != nil && xboxConn.Mode == "local" {
		s.App.LogStatus(gameName, "Processing", "Gravando no dispositivo...")
		if err := s.InstallGameLocal(godDir, xboxConn.LocalRoot, gameName, titleID, resolvedName); err != nil {
			return fmt.Errorf("gravacao local: %w", err)
		}
		os.RemoveAll(godDir)
		os.RemoveAll(gameDir)
		s.App.LogLocalComplete(gameName, titleID, xboxConn.LocalRoot)
	} else {
		s.App.LogStatus(gameName, "Processing", "Archiving for HTTP transfer...")
		titleID, mediaID, err := helpers.BucketAndZip(s.App, godDir, gameDir, gameName, safeName)
		if err != nil {
			os.RemoveAll(godDir)
			return fmt.Errorf("archive: %w", err)
		}
		os.RemoveAll(godDir)
		s.updateGameINI_Parts(gameDir, gameName, titleID, mediaID, resolvedName, nil)
		s.App.LogStatus(gameName, "Ready", "Ready to Install")
	}
	s.App.Logf("=== Complete: %s ===", gameName)
	return nil
}

// deliverXEXFolder installs an already-extracted XEX game folder (including
// FAT32 4 GB check on local FAT volumes, companion install discs, and sibling
// discs) via FTP, local storage, or HTTP packaging.
func (s *Service) deliverXEXFolder(gameName, safeName, gameDir, extDir, xexFolder string, xboxConn *models.XboxConnection, sourceLabel string) error {
	folderName := xexDestinationName(xexFolder, ripFolderName(xexFolder, extDir), gameName)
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
			s.App.Logf("%s [%s]: XEX contains file >= 4 GB (%s: %.2f GB) incompatible with FAT32 — switching provider for ISO/GOD",
				sourceLabel, gameName, filepath.Base(largeFile), float64(largeSize)/(1024*1024*1024))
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
	s.App.Logf("=== Complete (%s XEX): %s ===", sourceLabel, gameName)
	return nil
}

// deliverGODPackage installs a pre-built GOD tree extracted from an archive.
func (s *Service) deliverGODPackage(gameName, safeName, gameDir, extDir, godDir, titleID, mediaID string, xboxConn *models.XboxConnection, sourceLabel string) error {
	s.App.LogStatus(gameName, "Processing", fmt.Sprintf("GOD package detected: %s (TitleID: %s)", mediaID, titleID))
	resolvedName := services.LookupTitleName(titleID)
	if resolvedName == "" {
		resolvedName = gameName
	}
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
			return fmt.Errorf("Gravação local: %w", err)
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
	s.App.Logf("=== Complete (%s GOD): %s ===", sourceLabel, gameName)
	return nil
}

// deliverExtractedNonISOArchive installs a playable game extracted from an
// archive that contains no .iso: loose XEX folder, pre-built GOD package, or
// playable digital STFS container (XBLA/GOD/XBLIG). DLC-only or non-game
// archives return handled=false so a base-game request never reports success
// after installing only an add-on.
func (s *Service) deliverExtractedNonISOArchive(gameName, safeName, gameDir, extDir string, xboxConn *models.XboxConnection, sourceLabel string) (bool, error) {
	if xexFolder := helpers.FindXEXFolder(extDir); xexFolder != "" {
		return true, s.deliverXEXFolder(gameName, safeName, gameDir, extDir, xexFolder, xboxConn, sourceLabel)
	}
	if godDir, titleID, mediaID, err := helpers.FindGODPackage(extDir); err == nil && godDir != "" {
		return true, s.deliverGODPackage(gameName, safeName, gameDir, extDir, godDir, titleID, mediaID, xboxConn, sourceLabel)
	}
	if packages := collectDigitalContentPackages(extDir); hasPlayableDigitalPackage(packages) {
		return true, s.deliverDigitalContent(gameName, safeName, gameDir, extDir, xboxConn, sourceLabel+" Digital", "No valid Xbox content found in archive")
	}
	return false, nil
}
