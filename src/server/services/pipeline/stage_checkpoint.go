package pipeline

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"godsend/app"
	"godsend/infrastructure/helpers"
	"godsend/models"
	"godsend/utils"
)

const stageCheckpointVersion = 2

type stageCheckpointFile struct {
	Path   string `json:"path"`
	Size   int64  `json:"size"`
	SHA256 string `json:"sha256"`
}

type stageCheckpoint struct {
	Version         int                   `json:"version"`
	Phase           string                `json:"phase"`
	SourceSize      int64                 `json:"source_size"`
	SourceModTimeNS int64                 `json:"source_mod_time_ns"`
	Files           []stageCheckpointFile `json:"files"`
}

type stageSourceMarker struct {
	Version         int    `json:"version"`
	Phase           string `json:"phase"`
	SourceSize      int64  `json:"source_size"`
	SourceModTimeNS int64  `json:"source_mod_time_ns"`
}

func stageCheckpointPath(destDir string) string {
	return destDir + ".xbox-stage-complete.json"
}

func stageSourceMarkerPath(destDir string) string {
	return destDir + ".xbox-stage-source.json"
}

func currentStageSource(phase, sourcePath string) (*stageSourceMarker, error) {
	st, err := os.Stat(sourcePath)
	if err != nil {
		return nil, err
	}
	return &stageSourceMarker{
		Version: stageCheckpointVersion, Phase: phase,
		SourceSize: st.Size(), SourceModTimeNS: st.ModTime().UnixNano(),
	}, nil
}

func stageSourceMatches(destDir string, current *stageSourceMarker) bool {
	data, err := os.ReadFile(stageSourceMarkerPath(destDir))
	if err != nil {
		return false
	}
	var saved stageSourceMarker
	return json.Unmarshal(data, &saved) == nil && saved == *current
}

func writeStageSourceMarker(destDir string, marker *stageSourceMarker) error {
	data, err := json.Marshal(marker)
	if err != nil {
		return err
	}
	return writeStageMetadata(stageSourceMarkerPath(destDir), data)
}

type cancelContextReader struct {
	ctx context.Context
	r   io.Reader
}

func (r cancelContextReader) Read(b []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	return r.r.Read(b)
}

func hashStageFile(path string, onBytes func(int)) (string, error) {
	return hashStageFileWithContext(context.Background(), path, onBytes)
}

func hashStageFileWithContext(ctx context.Context, path string, onBytes func(int)) (string, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	var writer io.Writer = h
	if onBytes != nil {
		writer = io.MultiWriter(h, stageProgressWriter(onBytes))
	}
	if _, err := io.CopyBuffer(writer, cancelContextReader{ctx: ctx, r: f}, make([]byte, 256*1024)); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func buildStageCheckpoint(phase, sourcePath, destDir string, onBytes func(int)) (*stageCheckpoint, error) {
	return buildStageCheckpointWithContext(context.Background(), phase, sourcePath, destDir, onBytes)
}

func buildStageCheckpointWithContext(ctx context.Context, phase, sourcePath, destDir string, onBytes func(int)) (*stageCheckpoint, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	source, err := os.Stat(sourcePath)
	if err != nil {
		return nil, err
	}
	checkpoint := &stageCheckpoint{
		Version: stageCheckpointVersion, Phase: phase,
		SourceSize: source.Size(), SourceModTimeNS: source.ModTime().UnixNano(),
	}
	err = filepath.Walk(destDir, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		if ctxErr := ctx.Err(); ctxErr != nil {
			return ctxErr
		}
		if info.IsDir() {
			return nil
		}
		if strings.HasSuffix(info.Name(), ".xbox-companion-part") {
			return fmt.Errorf("fase %s deixou arquivo parcial: %s", phase, path)
		}
		rel, err := filepath.Rel(destDir, path)
		if err != nil {
			return err
		}
		hash, err := hashStageFileWithContext(ctx, path, onBytes)
		if err != nil {
			return err
		}
		checkpoint.Files = append(checkpoint.Files, stageCheckpointFile{
			Path: filepath.ToSlash(rel), Size: info.Size(), SHA256: hash,
		})
		return nil
	})
	if err != nil {
		return nil, err
	}
	if len(checkpoint.Files) == 0 {
		return nil, fmt.Errorf("fase %s nao gerou arquivos", phase)
	}
	sort.Slice(checkpoint.Files, func(i, j int) bool { return checkpoint.Files[i].Path < checkpoint.Files[j].Path })
	return checkpoint, nil
}

func writeStageCheckpoint(destDir string, checkpoint *stageCheckpoint) error {
	data, err := json.Marshal(checkpoint)
	if err != nil {
		return err
	}
	return writeStageMetadata(stageCheckpointPath(destDir), data)
}

func writeStageMetadata(path string, data []byte) error {
	tmp := path + ".new"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
	if err != nil {
		return err
	}
	if _, err := f.Write(append(data, '\n')); err != nil {
		_ = f.Close()
		_ = os.Remove(tmp)
		return err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		_ = os.Remove(tmp)
		return err
	}
	if err := f.Close(); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	_ = os.Remove(path)
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

func validStageCheckpoint(phase, sourcePath, destDir string, onBytes func(int)) bool {
	return validStageCheckpointWithContext(context.Background(), phase, sourcePath, destDir, onBytes)
}

func validStageCheckpointWithContext(ctx context.Context, phase, sourcePath, destDir string, onBytes func(int)) bool {
	if ctx == nil {
		ctx = context.Background()
	}
	if ctx.Err() != nil {
		return false
	}
	data, err := os.ReadFile(stageCheckpointPath(destDir))
	if err != nil {
		return false
	}
	var checkpoint stageCheckpoint
	if json.Unmarshal(data, &checkpoint) != nil || checkpoint.Version != stageCheckpointVersion || checkpoint.Phase != phase || len(checkpoint.Files) == 0 {
		return false
	}
	source, err := os.Stat(sourcePath)
	if err != nil || source.Size() != checkpoint.SourceSize || source.ModTime().UnixNano() != checkpoint.SourceModTimeNS {
		return false
	}
	expectedPaths := make(map[string]bool, len(checkpoint.Files))
	for _, file := range checkpoint.Files {
		if ctx.Err() != nil {
			return false
		}
		clean := filepath.Clean(filepath.FromSlash(file.Path))
		if clean == "." || filepath.IsAbs(clean) || clean == ".." || strings.HasPrefix(clean, ".."+string(filepath.Separator)) {
			return false
		}
		expectedPaths[filepath.ToSlash(clean)] = true
		path := filepath.Join(destDir, filepath.FromSlash(file.Path))
		st, err := os.Stat(path)
		if err != nil || !st.Mode().IsRegular() || st.Size() != file.Size {
			return false
		}
		hash, err := hashStageFileWithContext(ctx, path, onBytes)
		if err != nil || hash != file.SHA256 {
			return false
		}
	}
	actualCount := 0
	if filepath.Walk(destDir, func(path string, info os.FileInfo, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if ctxErr := ctx.Err(); ctxErr != nil {
			return ctxErr
		}
		if info.IsDir() {
			return nil
		}
		rel, relErr := filepath.Rel(destDir, path)
		if relErr != nil || strings.HasSuffix(info.Name(), ".xbox-companion-part") || !expectedPaths[filepath.ToSlash(rel)] {
			return fmt.Errorf("arquivo inesperado no checkpoint")
		}
		actualCount++
		return nil
	}) != nil || actualCount != len(checkpoint.Files) {
		return false
	}
	return true
}

func (s *Service) isStageCancelled(gameName string, err error) bool {
	if errors.Is(err, app.ErrJobCancelled) || errors.Is(err, context.Canceled) {
		return true
	}
	return s != nil && s.App != nil && gameName != "" && s.App.IsGameJobCancelled(gameName)
}

// jobCancelContext derives a context that cancels promptly once gameName is
// removed or suppressed from the queue so running extractions abort quickly.
func (s *Service) jobCancelContext(gameName string) (context.Context, context.CancelFunc) {
	ctx, cancel := context.WithCancel(context.Background())
	if s == nil || s.App == nil || gameName == "" {
		return ctx, cancel
	}
	if s.App.IsGameJobCancelled(gameName) {
		cancel()
		return ctx, cancel
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(15 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if s.App.IsGameJobCancelled(gameName) {
					cancel()
					return
				}
			}
		}
	}()
	return ctx, func() {
		cancel()
		<-done
	}
}

func (s *Service) runDirectoryStage(gameName, phase, sourcePath, destDir string, resetOnRetry bool, action func() error) error {
	return s.runDirectoryStageWithContext(gameName, phase, sourcePath, destDir, resetOnRetry, func(context.Context) error {
		return action()
	})
}

func (s *Service) runDirectoryStageWithContext(gameName, phase, sourcePath, destDir string, resetOnRetry bool, action func(context.Context) error) error {
	if s.isStageCancelled(gameName, nil) {
		return app.ErrJobCancelled
	}
	verifyCtx, verifyCancel := s.jobCancelContext(gameName)
	cached := validStageCheckpointWithContext(verifyCtx, phase, sourcePath, destDir, s.stageVerificationProgress(gameName))
	verifyCancel()
	if s.isStageCancelled(gameName, nil) {
		return app.ErrJobCancelled
	}
	if cached {
		s.App.Logf("STAGE CACHE [%s]: reutilizando fase validada %s", gameName, phase)
		s.App.LogStatus(gameName, "Processing", "Retomando: fase "+phase+" ja estava concluida e foi verificada...")
		return nil
	}
	_ = os.Remove(stageCheckpointPath(destDir))
	var connection *models.XboxConnection
	if value, ok := s.App.XboxConnections.Load(gameName); ok {
		copy := value.(models.XboxConnection)
		connection = &copy
	}
	currentSource, sourceErr := currentStageSource(phase, sourcePath)
	if sourceErr != nil && connection != nil && connection.Mode == "local" && connection.LocalDeviceID != "" &&
		!localDeviceMatches(connection.LocalRoot, connection.LocalDeviceID) {
		if waitErr := s.waitForLocalDevice(connection.LocalRoot, connection.LocalDeviceID, gameName); waitErr != nil {
			return waitErr
		}
		currentSource, sourceErr = currentStageSource(phase, sourcePath)
	}
	if sourceErr != nil {
		if s.isStageCancelled(gameName, sourceErr) {
			return app.ErrJobCancelled
		}
		if connection != nil && connection.Mode == "local" {
			return fmt.Errorf("%w: %w: fonte da fase %s: %v", ErrLocalDelivery, ErrLocalSourceLost, phase, sourceErr)
		}
		return sourceErr
	}
	if !stageSourceMatches(destDir, currentSource) {
		if err := os.RemoveAll(destDir); err != nil {
			return classifyLocalStorageFailure(connection, phase, err)
		}
		if err := writeStageSourceMarker(destDir, currentSource); err != nil {
			return classifyLocalStorageFailure(connection, phase, err)
		}
	}
	for attempt := 0; attempt < 4; attempt++ {
		if s.isStageCancelled(gameName, nil) {
			return app.ErrJobCancelled
		}
		if resetOnRetry {
			if err := os.RemoveAll(destDir); err != nil {
				return classifyLocalStorageFailure(connection, phase, err)
			}
		}
		if err := os.MkdirAll(destDir, 0755); err != nil {
			return classifyLocalStorageFailure(connection, phase, err)
		}
		attemptCtx, attemptCancel := s.jobCancelContext(gameName)
		err := action(attemptCtx)
		if err == nil && attemptCtx.Err() == nil {
			s.App.LogStatus(gameName, "Processing", "Verificando arquivos processados...")
			checkpoint, checkpointErr := buildStageCheckpointWithContext(attemptCtx, phase, sourcePath, destDir, s.stageVerificationProgress(gameName))
			if checkpointErr == nil {
				checkpointErr = writeStageCheckpoint(destDir, checkpoint)
			}
			if checkpointErr == nil && !s.isStageCancelled(gameName, nil) {
				attemptCancel()
				return nil
			}
			if checkpointErr != nil {
				err = fmt.Errorf("checkpoint %s: %w", phase, checkpointErr)
			} else {
				err = app.ErrJobCancelled
			}
		} else if err == nil {
			err = attemptCtx.Err()
		}
		attemptCancel()
		if s.isStageCancelled(gameName, err) {
			return app.ErrJobCancelled
		}

		if connection != nil && connection.Mode == "local" && connection.LocalDeviceID != "" {
			if !localDeviceMatches(connection.LocalRoot, connection.LocalDeviceID) {
				if waitErr := s.waitForLocalDevice(connection.LocalRoot, connection.LocalDeviceID, gameName); waitErr != nil {
					return waitErr
				}
			} else if !isLikelyLocalDeviceError(err) {
				return classifyLocalStorageFailure(connection, phase, err)
			}
			s.App.Logf("STAGE RETRY [%s]: refazendo %s sem novo download (tentativa %d/4): %v", gameName, phase, attempt+2, err)
			time.Sleep(time.Second)
			continue
		}
		if isLikelyLocalDeviceError(err) && attempt < 3 {
			time.Sleep(time.Second)
			continue
		}
		// Both exits go through the classifier: a disk-full os.MkdirAll above
		// and the identical failure coming out of action() used to take
		// different paths and get different labels.
		return classifyLocalStorageFailure(connection, phase, err)
	}
	return fmt.Errorf("fase %s falhou apos tentativas locais", phase)
}

func (s *Service) extractArchiveResilient(gameName, archivePath, destDir string) error {
	err := s.runDirectoryStageWithContext(gameName, "extract-archive", archivePath, destDir, false, func(ctx context.Context) error {
		if err := s.ensureScratchSpace(archivePath, destDir, ""); err != nil {
			return err
		}
		monCtx, tracker := utils.ContextWithExtractionTracker(ctx)
		return s.runMonitoredExtraction(gameName, "extract-archive", archivePath, destDir, tracker.Snapshot, func() error {
			return utils.ExtractArchiveWithContext(monCtx, archivePath, destDir, s.archiveExtractionProgressForDir(gameName, destDir))
		})
	})
	if err == nil {
		s.App.LogStatus(gameName, "Processing", "Extracao verificada (100%)")
	}
	return err
}

// extractISOResilient returns the ISO to install and the directory the archive was expanded
// into. The caller needs that directory as well: a multi-disc release packed in one archive
// carries the install disc beside the ISO, and it is discarded with the scratch unless
// something installs it.
func (s *Service) extractISOResilient(gameName, safeName, archivePath, tempRoot string) (string, string, error) {
	destDir := filepath.Join(tempRoot, safeName+"_extracted")
	err := s.runDirectoryStageWithContext(gameName, "extract-iso", archivePath, destDir, false, func(ctx context.Context) error {
		if err := s.ensureScratchSpace(archivePath, destDir, ".iso"); err != nil {
			return err
		}
		monCtx, tracker := utils.ContextWithExtractionTracker(ctx)
		return s.runMonitoredExtraction(gameName, "extract-iso", archivePath, destDir, tracker.Snapshot, func() error {
			_, err := utils.ExtractISOWithContext(monCtx, archivePath, safeName, tempRoot, s.archiveExtractionProgressForDir(gameName, destDir))
			return err
		})
	})
	if err != nil {
		return "", destDir, err
	}
	isoPath := helpers.FindFileByExt(destDir, ".iso")
	if isoPath == "" {
		return "", destDir, fmt.Errorf("checkpoint de extracao sem ISO")
	}
	s.App.LogStatus(gameName, "Processing", "Extracao verificada (100%)")
	return isoPath, destDir, nil
}

func (s *Service) extractXEXResilient(gameName, isoPath, destDir string) error {
	return s.runDirectoryStageWithContext(gameName, "extract-xex", isoPath, destDir, false, func(ctx context.Context) error {
		return utils.ExtractXEXFolderFromISOWithContext(ctx, isoPath, destDir)
	})
}

func (s *Service) extractContentResilient(gameName, isoPath, destDir string, info *utils.TitleExecInfo) error {
	return s.runDirectoryStageWithContext(gameName, "extract-content", isoPath, destDir, false, func(ctx context.Context) error {
		return utils.ExtractXDVDFSContentToDirWithContext(ctx, isoPath, destDir, info)
	})
}

var godPartIndexRE = regexp.MustCompile(`Data(\d{4})`)

func (s *Service) convertGODResilient(gameName, isoPath, godDir string) error {
	return s.runDirectoryStageWithContext(gameName, "convert-god", isoPath, godDir, true, func(ctx context.Context) error {
		if err := utils.RunIso2GodNativeWithContext(ctx, isoPath, godDir, Iso2GodResolveDisplayTitle); err != nil {
			return err
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		// Needs proper testing on physical Xbox 360 storage too; this semantic
		// validation prevents a filename-complete but hash-invalid GOD from being
		// checkpointed and reported as ready.
		_, _, err := helpers.ValidateGodStructure(godDir)
		if err != nil && ctx.Err() == nil {
			lower := strings.ToLower(err.Error())
			if strings.Contains(lower, "hash sht") || strings.Contains(lower, "hash mht") {
				var secondErr error
				if m := godPartIndexRE.FindStringSubmatch(err.Error()); m != nil {
					if partIdx, parseErr := strconv.ParseUint(m[1], 10, 64); parseErr == nil {
						secondErr = helpers.RevalidateGodPart(godDir, partIdx)
					}
				} else {
					_, _, secondErr = helpers.ValidateGodStructure(godDir)
				}
				secondText := "ok"
				unstable := secondErr == nil
				if secondErr != nil {
					secondText = secondErr.Error()
					unstable = secondErr.Error() != err.Error()
				}
				unstableLabel := "nao"
				if unstable {
					unstableLabel = "sim"
				}
				diag := fmt.Sprintf("god_validate: 1a_falha=%q 2a_leitura=%q instabilidade_leitura_local=%s", err.Error(), secondText, unstableLabel)
				s.App.Logf("GOD INTEGRITY DIAG [%s]: %s", gameName, diag)
				s.App.RecordIntegrityDiag(gameName, diag)
			}
		}
		return err
	})
}

func (s *Service) convertAndFinalizeGODResilient(gameName, safeName, gameDir, isoPath, godDir string, connection *models.XboxConnection) error {
	if err := s.requireInstallContentForISO(gameName, isoPath, connection); err != nil {
		return err
	}
	for rebuild := 0; rebuild < 4; rebuild++ {
		s.App.LogStatus(gameName, "Processing", "Convertendo/verificando GOD...")
		if err := s.convertGODResilient(gameName, isoPath, godDir); err != nil {
			return fmt.Errorf("conversao GOD: %w", err)
		}
		titleID, mediaID, err := helpers.DetectGodStructure(godDir)
		if err != nil {
			_ = os.Remove(stageCheckpointPath(godDir))
			_ = os.RemoveAll(godDir)
			if rebuild < 3 {
				continue
			}
			return fmt.Errorf("estrutura GOD invalida apos reconstrucoes: %w", err)
		}
		err = s.finalizeGOD(gameName, safeName, gameDir, godDir, titleID, mediaID, connection)
		if errors.Is(err, ErrLocalSourceLost) {
			_ = os.Remove(stageCheckpointPath(godDir))
			s.App.Logf("STAGE RETRY [%s]: reconstruindo GOD da ISO preservada apos perda do staging", gameName)
			continue
		}
		if err == nil {
			_ = os.Remove(isoPath)
			_ = os.Remove(stageCheckpointPath(godDir))
		}
		return err
	}
	return fmt.Errorf("%w: staging GOD perdido repetidamente; ISO preservada", ErrLocalDelivery)
}
