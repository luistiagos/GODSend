package pipeline

import (
	"errors"
	"fmt"
	"regexp"

	"godsend/models"
	"godsend/utils"
)

// resolveISOInstallType makes the downloaded ISO authoritative. Catalog names
// and compatibility rows are useful before download, but cannot safely decide
// whether a retail disc is playable or is an STFS content installer.
func (s *Service) resolveISOInstallType(gameName, isoPath, requested string) (string, error) {
	info, execErr := utils.ProbeISODiscInfo(isoPath)
	if execErr != nil && !errors.Is(execErr, utils.ErrNoExecutable) {
		return "", fmt.Errorf("validar tipo do disco: %w", execErr)
	}
	if info == nil {
		info = &utils.TitleExecInfo{}
	}
	layout, err := utils.ProbeISOInstallLayout(isoPath, info)
	if err != nil {
		return "", fmt.Errorf("validar conteudo do disco: %w", err)
	}
	compatTitleID := info.TitleID
	if guessed := models.GuessTitleIDFromMultiDiscName(gameName); (compatTitleID == 0 || models.IsContentDiscPlaceholderTitleID(compatTitleID)) && guessed != 0 {
		compatTitleID = guessed
	}
	if compatTitleID == 0 && layout.ContentTitleID != 0 {
		compatTitleID = layout.ContentTitleID
	}
	compatDiscNumber := info.DiscNumber
	if compatDiscNumber == 0 {
		compatDiscNumber = models.DiscNumberFromName(gameName)
	}
	rec := models.DiscCompat(compatTitleID, compatDiscNumber)
	resolved := "god"
	if rec.InstallType == "xex" {
		if execErr != nil {
			return "", fmt.Errorf("validar tipo do disco: %w", execErr)
		}
		resolved = "xex"
	} else if requested == "xex" {
		if execErr != nil {
			return "", fmt.Errorf("validar tipo do disco: %w", execErr)
		}
		resolved = "xex"
	} else if rec.InstallType == "content" || layout.HasInstallableContent {
		resolved = "content"
	}
	// Blacklist Disc 2 is a documented mixed disc. Keep the playable GOD path;
	// embedded content still needs a separate extraction workflow.
	if compatTitleID == 0x555308B6 && compatDiscNumber == 2 {
		resolved = "god"
	}
	// The table alone called it an install disc: check now, with the extraction's own
	// navigation and the TitleID processContentInstallFromISO will use, that the content
	// tree is there. Otherwise the job only failed after the extraction, as
	// "no content/ dir in ISO", without saying what the disc holds.
	if resolved == "content" && !layout.HasInstallableContent {
		probeInfo := *info
		probeInfo.TitleID = compatTitleID
		if err := utils.ProbeISOContentSource(isoPath, &probeInfo); err != nil {
			nameDisc := models.DiscNumberFromName(gameName)
			switch {
			case execErr != nil:
				return "", fmt.Errorf("disco de instalacao sem o conteudo que a tabela de compatibilidade espera (TitleID=%08X disco=%d): %w", compatTitleID, compatDiscNumber, err)
			// The playable MGSV Disc 2 ships a Default.xex that declares disc 1, so the row
			// for the install disc matched. When the disc in the name contradicts the XEX and
			// the table does not call that disc an install disc, the name decides: a disc with
			// an executable and no content tree is playable
			// ([[pipeline-disc-layout-forca-content-em-disco-jogavel-mgsv-disc-2_2026-11-17T22-26]]).
			case nameDisc != 0 && nameDisc != compatDiscNumber && models.DiscCompat(compatTitleID, nameDisc).InstallType != "content":
				s.App.Logf("DISC LAYOUT [%s]: TitleID=%08X XEX declara disco=%d, nome diz disco=%d, a ISO nao tem content/ -> god",
					gameName, compatTitleID, compatDiscNumber, nameDisc)
			// The one-disc editions of Saints Row The Third and Saints Row IV share the TitleID
			// of the Disc 1 install row of another edition (Full Package, National Treasure),
			// and their XEX also says disc 1. In the catalog every install disc names itself —
			// a disc number, a disc role, or an install word — so a name with none of them is a
			// one-disc edition, and a disc with an executable and no content tree is playable
			// ([[pipeline-saints-row-de-disco-unico-e-recusado-como-disco-de-instalacao_2026-12-30T15-40]]).
			case isSingleDiscEditionName(gameName):
				s.App.Logf("DISC LAYOUT [%s]: TitleID=%08X disco=%d pela tabela, nome sem numero nem papel de disco, a ISO nao tem content/ -> god",
					gameName, compatTitleID, compatDiscNumber)
			default:
				return "", fmt.Errorf("disco de instalacao sem o conteudo que a tabela de compatibilidade espera (TitleID=%08X disco=%d): %w", compatTitleID, compatDiscNumber, err)
			}
			resolved = "god"
		}
	}
	if execErr != nil && resolved != "content" {
		return "", fmt.Errorf("validar tipo do disco: %w", execErr)
	}
	if requested != resolved {
		s.App.Logf("DISC LAYOUT [%s]: pedido=%s corrigido=%s TitleID=%08X disco=%d/%d conteudo=%t",
			gameName, requested, resolved, info.TitleID, info.DiscNumber, info.DiscCount, layout.HasInstallableContent)
	}
	return resolved, nil
}

// installDiscWordPattern names an install disc anywhere in a catalog name, whole words only:
// discSubtitlePattern only sees roles inside parentheses, and the catalog also has
// "BioShock Infinite - The Complete Edition - Bonus Content Disc (USA)",
// "Borderlands 2 - Add-On Installation Disc (USA)" and the French and Spanish Fallout 3 DLC
// discs ("Extension de Jeu", "Pack de Expansion del Juego").
var installDiscWordPattern = regexp.MustCompile(`(?i)\b(?:install(?:er|ation)?|content|bonus|dlc|add-?on|expansion|extension)\b`)

// isSingleDiscEditionName reports whether a catalog name has no disc number, no disc role and
// no install word: in the catalog that is a one-disc edition, never an install disc.
func isSingleDiscEditionName(name string) bool {
	disc := models.ExtractDiscInfo(name)
	return disc.DiscNumber == 0 && disc.Subtitle == "" && !installDiscWordPattern.MatchString(name)
}
