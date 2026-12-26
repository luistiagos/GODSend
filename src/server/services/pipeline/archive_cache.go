package pipeline

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"

	"godsend/app"
)

func corruptArchiveRedownloadMarkerPath(archivePath string) string {
	return archivePath + ".corrupt-redownloaded"
}

func isArchiveIntegrityError(err error) bool {
	if err == nil || errors.Is(err, app.ErrJobCancelled) || errors.Is(err, context.Canceled) {
		return false
	}
	message := strings.ToLower(err.Error())
	for _, fragment := range []string{
		"bad file checksum",
		"bad block checksum",
		"checksum error",
		"checksum mismatch",
		"invalid checksum",
		"crc32 invalido",
		"crc32 inv",
		"crc error",
		"crc check failed",
		"crc failed",
		"not a valid 7-zip file",
		"not a valid zip file",
		"zip: not a valid zip file",
		"compressed data is corrupt",
		"flate: corrupt input",
		"lzma2:",
		"lzma:",
		"writematch",
		"distance out of range",
		"sevenzip: read error",
		"rardecode: corrupt",
		"rardecode: bad",
		"gzip: invalid checksum",
		"zlib: invalid checksum",
		"arquivo extraido incompleto",
		"unexpected eof",
	} {
		if strings.Contains(message, fragment) {
			return true
		}
	}
	return false
}

func (s *Service) invalidateDownloadedArchiveOnCorruptExtract(gameName, archivePath, provider string, err error) error {
	if errors.Is(err, app.ErrJobCancelled) || errors.Is(err, context.Canceled) {
		return app.ErrJobCancelled
	}
	if !isArchiveIntegrityError(err) {
		return err
	}
	cancelledDuringDiag := false
	if s.Download != nil {
		s.App.LogStatus(gameName, "Processing", "Analisando integridade do arquivo...")
		if diag := s.Download.InspectArchiveIntegrityWithCancel(archivePath, func() bool {
			return s.App.IsGameJobCancelled(gameName)
		}); diag != nil {
			summary := diag.FormatSummary()
			if summary != "" {
				s.App.Logf("ARCHIVE INTEGRITY DIAG [%s/%s]: %s", gameName, provider, summary)
				s.App.RecordIntegrityDiag(gameName, fmt.Sprintf("extract_integrity(%s): %s", provider, summary))
			}
		}
		cancelledDuringDiag = s.App.IsGameJobCancelled(gameName)
	}
	marker := corruptArchiveRedownloadMarkerPath(archivePath)
	if _, statErr := os.Stat(marker); statErr == nil {
		s.Download.InvalidateCompletedDownload(archivePath, gameName, "extracao corrompida repetida")
		if cancelledDuringDiag {
			return app.ErrJobCancelled
		}
		return fmt.Errorf("%w; arquivo baixado novamente de %s continua invalido. A origem pode estar corrompida no catalogo", err, provider)
	}
	_ = os.WriteFile(marker, []byte("download invalidado apos erro de integridade na extracao\n"), 0644)
	s.Download.InvalidateCompletedDownload(archivePath, gameName, "erro de integridade na extracao")
	if cancelledDuringDiag {
		return app.ErrJobCancelled
	}
	return fmt.Errorf("%w; arquivo baixado removido para baixar novamente na proxima tentativa", err)
}

func clearCorruptArchiveRedownloadMarker(archivePath string) {
	_ = os.Remove(corruptArchiveRedownloadMarkerPath(archivePath))
}
