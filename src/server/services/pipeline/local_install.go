// local_install.go — write processed games directly to a mounted drive on this PC
// (e.g. a prepared BadAvatar pendrive), mirroring the on-drive layout the FTP path
// produces on the console. This is the primary delivery path; FTP is the secondary.
package pipeline

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"godsend/infrastructure/helpers"
	"godsend/utils"
)

// joinSub joins a "/" or "\"-delimited sub-path (e.g. a custom GOD/XEX path) under
// root using OS-native separators, ignoring any leading/trailing slashes.
func joinSub(root, sub string) string {
	parts := strings.FieldsFunc(sub, func(r rune) bool { return r == '/' || r == '\\' })
	return filepath.Join(append([]string{root}, parts...)...)
}

// localSpaceMargin is headroom kept free on the target for filesystem metadata
// and FAT cluster slack, so the device never fills to the very last byte.
const localSpaceMargin = 64 * 1024 * 1024 // 64 MB

// ensureFreeSpace fails (before any write) when the destination volume cannot
// hold needBytes. If free space cannot be measured it logs and allows the write,
// so a measurement failure never blocks an otherwise-valid install.
func (s *Service) ensureFreeSpace(root string, needBytes int64) error {
	query := root
	if vol := filepath.VolumeName(root); vol != "" {
		query = vol + string(filepath.Separator) // e.g. "F:/" → "F:\"
	}
	free, err := destinationFreeSpaceBytes(query)
	if err != nil {
		s.App.Logf("LOCAL: não foi possível medir espaço livre em %s: %v (seguindo)", query, err)
		return nil
	}
	if uint64(needBytes)+localSpaceMargin > free {
		return fmt.Errorf("espaço insuficiente no destino: o jogo precisa de %.2f GB, mas há apenas %.2f GB livres. Libere espaço ou use outro dispositivo",
			float64(needBytes)/1073741824, float64(free)/1073741824)
	}
	return nil
}

// freeSpaceBytes is a variable so tests can fake a full working volume.
var freeSpaceBytes = helpers.FreeSpaceBytes

// destinationFreeSpaceBytes is a variable so tests can fake a full destination device.
var destinationFreeSpaceBytes = helpers.FreeSpaceBytes

// scratchSpaceError is the PC's working volume being too small for the
// extracted game, found before the first byte is written. The text carries
// "espaço insuficiente" so classifyLocalStorageFailure files it as
// ErrLocalStaging like a real disk-full write.
type scratchSpaceError struct {
	Volume     string
	Need, Free uint64
}

func (e *scratchSpaceError) Error() string {
	return fmt.Sprintf("espaço insuficiente no disco do PC (%s): o jogo extraído precisa de %.2f GB, mas há apenas %.2f GB livres",
		e.Volume, float64(e.Need)/1073741824, float64(e.Free)/1073741824)
}

// ensureScratchSpace checks that extracting archivePath into destDir fits the
// PC's working volume ([[pipeline-extracao-enche-o-disco-do-pc-no-meio-sem-conferir-espaco-antes]]):
// without it the disk filled up only after the whole download, halfway through
// the extraction. Like ensureFreeSpace, it lets the extraction run when the
// size or the free space cannot be measured.
func (s *Service) ensureScratchSpace(archivePath, destDir, wantExt string) error {
	need, err := utils.ArchiveSpaceNeeded(archivePath, destDir, wantExt)
	if err != nil {
		s.App.Logf("EXTRACT: tamanho extraido de %s desconhecido: %v (seguindo)", filepath.Base(archivePath), err)
		return nil
	}
	volume := filepath.VolumeName(destDir)
	query := destDir
	if volume != "" {
		query = volume + string(filepath.Separator)
	} else {
		volume = destDir
	}
	free, err := freeSpaceBytes(query)
	if err != nil {
		s.App.Logf("EXTRACT: não foi possível medir espaço livre em %s: %v (seguindo)", query, err)
		return nil
	}
	if uint64(need)+localSpaceMargin > free {
		return &scratchSpaceError{Volume: volume, Need: uint64(need) + localSpaceMargin, Free: free}
	}
	return nil
}

// detectExistingGamesDir scans the root for folders that look like JTAG/RGH game directories.
// Returns the relative folder name (e.g. "Games", "jogos", "Xbox360") or "" if none found.
func detectExistingGamesDir(root string) string {
	// 1. Common names check (fast case)
	commonNames := []string{"Games", "games", "Jogos", "jogos", "Xbox360", "xbox360", "Xbox 360", "xbox 360", "RGH", "rgh"}
	for _, name := range commonNames {
		p := filepath.Join(root, name)
		if st, err := os.Stat(p); err == nil && st.IsDir() {
			return name
		}
	}

	// 2. Scan first-level directories for game indicators
	entries, err := os.ReadDir(root)
	if err != nil {
		return ""
	}
	for _, entry := range entries {
		if !entry.IsDir() || strings.HasPrefix(entry.Name(), ".") {
			continue
		}
		nameLower := strings.ToLower(entry.Name())
		if nameLower == "content" || nameLower == "aurora" || nameLower == "fsd" || nameLower == "freestyle" || nameLower == "badupdatepayload" || nameLower == "apps" {
			continue
		}

		dirPath := filepath.Join(root, entry.Name())
		subEntries, err := os.ReadDir(dirPath)
		if err != nil {
			continue
		}
		for _, sub := range subEntries {
			if !sub.IsDir() {
				continue
			}
			if len(sub.Name()) == 8 && helpers.IsHexString(sub.Name()) {
				return entry.Name()
			}
			subDirPath := filepath.Join(dirPath, sub.Name())
			if _, err := os.Stat(filepath.Join(subDirPath, "default.xex")); err == nil {
				return entry.Name()
			}
			if _, err := os.Stat(filepath.Join(subDirPath, "00007000")); err == nil {
				return entry.Name()
			}
		}
	}
	return ""
}

// InstallGameLocal writes a GOD game to <root>/<godSubPath>/<name> - <titleID>/,
// mirroring FTP TransferGame.
func (s *Service) InstallGameLocal(godDir, root, gameName, titleID, resolvedName string) error {
	contentDir := filepath.Join(godDir, titleID)
	return s.copyTreeLocal(contentDir, s.localGODDir(root, titleID, resolvedName), root, gameName, "GOD")
}

// localGODDir is the folder InstallGameLocal writes a GOD title to.
func (s *Service) localGODDir(root, titleID, resolvedName string) string {
	folderID := resolvedName
	if folderID == "" {
		folderID = "Title"
	}
	folderID = helpers.SanitizeFilename(folderID)

	godSub := "Games"
	if s.App.CustomGodPath != "" {
		godSub = s.App.CustomGodPath
	} else if detected := detectExistingGamesDir(root); detected != "" {
		godSub = detected
	}
	return filepath.Join(joinSub(root, godSub), fmt.Sprintf("%s - %s", folderID, titleID))
}

// InstallContentLocal writes extracted content to
// <root>/Content/0000000000000000/<titleID>/<typeDir>/, mirroring FTP TransferContent. An
// empty typeDir means the 00000002 that secondary-disc installs use. The payload's own
// subtree is preserved, so a GOD-shaped package keeps its "<package>.data" folder.
func (s *Service) InstallContentLocal(contentDir, root, gameName, titleID, typeDir string) error {
	return s.copyTreeLocal(contentDir, localContentDir(root, titleID, typeDir), root, gameName, "Content")
}

// localContentDir is the folder InstallContentLocal writes a package directory to.
func localContentDir(root, titleID, typeDir string) string {
	if typeDir == "" {
		typeDir = "00000002"
	}
	return filepath.Join(root, "Content", "0000000000000000", titleID, typeDir)
}

// InstallXEXLocal writes a XEX folder to <root>/<xexSubPath>/<folderName>/,
// mirroring FTP TransferXEX.
func (s *Service) InstallXEXLocal(xexFolder, folderName, root, gameName string) error {
	return s.copyTreeLocal(xexFolder, s.localXEXDir(root, folderName), root, gameName, "XEX")
}

// localXEXDir is the folder InstallXEXLocal writes folderName to.
func (s *Service) localXEXDir(root, folderName string) string {
	xexSub := "Games"
	if s.App.CustomXexPath != "" {
		xexSub = s.App.CustomXexPath
	} else if detected := detectExistingGamesDir(root); detected != "" {
		xexSub = detected
	}
	return filepath.Join(joinSub(root, xexSub), folderName)
}

// InstallContentFileLocal copies a single digital/DLC content package to
// <root>/Content/0000000000000000/<titleID>/<typeDir>/<name>.
func (s *Service) InstallContentFileLocal(srcFile, root, gameName, titleID, typeDir string) error {
	base := filepath.Join(root, "Content", "0000000000000000", titleID, typeDir)
	dst := filepath.Join(base, filepath.Base(srcFile))
	s.App.LogStatus(gameName, "Processing", "Gravando no dispositivo…")
	return s.copyFileLocal(srcFile, dst, root, gameName, "Gravando e verificando no dispositivo...")
}

// InstallROMLocal copies a ROM file to <root>/<xboxROMPath>/<name>, where xboxROMPath
// is the same "RomRoot\System\" relative path the FTP path uses on the console.
func (s *Service) InstallROMLocal(romFile, root, xboxROMPath, gameName string) error {
	base := joinSub(root, xboxROMPath)
	dst := filepath.Join(base, filepath.Base(romFile))
	s.App.LogStatus(gameName, "Processing", "Gravando ROM no dispositivo…")
	return s.copyFileLocal(romFile, dst, root, gameName, "Gravando e verificando ROM no dispositivo...")
}
