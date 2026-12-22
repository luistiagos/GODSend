// companion_content.go — deliver the whole release when a XEX rip carries more than one disc.
package pipeline

import (
	"errors"
	"fmt"
	"io"
	"net/textproto"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"godsend/infrastructure/helpers"
	"godsend/models"
	"godsend/utils"

	goftp "github.com/jlaffaye/ftp"
)

// xexDestinationName picks the folder an extracted XEX rip is installed under. The rip's own
// top-level folder normally names the game, but a multi-disc rip names it after the disc, so
// Grand Theft Auto V arrived on the console as a game called "Disc2". The release title
// replaces such a placeholder; every other rip keeps the name it shipped with.
//
// An empty archiveFolder means the rip has no folder of its own (default.xex sits at the root
// of the archive, see ripFolderName) and is named after the release the same way.
func xexDestinationName(xexFolder, archiveFolder, gameName string) string {
	return helpers.XEXFolderName(xexFolder, xexReleaseName(archiveFolder, gameName))
}

// xexReleaseName is the name part of xexDestinationName, before the Title ID.
func xexReleaseName(archiveFolder, gameName string) string {
	name := archiveFolder
	if name == "" || helpers.IsGenericDiscFolderName(name) {
		if release := helpers.SanitizeFilename(models.ExtractReleaseTitle(gameName)); release != "" {
			name = release
		} else if name == "" {
			name = helpers.SanitizeFilename(gameName)
		}
	}
	return name
}

// installSiblingDiscs writes the other playable discs that shipped in the same archive as
// xexFolder, each to a folder of its own. "Mass Effect 2 + PT-BR + DLC" carries "DISCO 1" and
// "DISCO 2" side by side; only the first reached the console, which then asked for a disc 2
// the user did not have.
//
// Like installCompanionDiscContent it runs before the main disc and a failure stops the job,
// with no pending-FTP retry: the source lives in the extraction scratch, removed on return.
// A manual package carries one folder (the XEX manifest has a single foldername), so without
// a destination the other discs are only reported as missing.
//
// folderName is where the main disc goes afterwards. On a local device every disc is checked
// before the first is written: a disc that fits alone but not with the main one, or a main
// disc with a file over the FAT32 limit, would otherwise leave half the release on the device.
func (s *Service) installSiblingDiscs(gameName, extDir, xexFolder, folderName string, xboxConn *models.XboxConnection) error {
	discs, err := siblingDiscs(gameName, extDir, xexFolder)
	if err != nil {
		return err
	}
	if len(discs) > 0 && xboxConn != nil && xboxConn.Mode == "local" {
		trees := map[string]string{xexFolder: folderName}
		for _, d := range discs {
			trees[d.dir] = d.folderName
		}
		if err := s.ensureXEXDiscsFitLocal(xboxConn, trees); err != nil {
			return err
		}
	}
	for _, d := range discs {
		s.App.Logf("MULTI-DISC [%s]: Disco %d jogável no mesmo arquivo: %s -> %s", gameName, d.number, d.dir, d.folderName)
		switch {
		case xboxConn != nil && xboxConn.Mode == "ftp":
			s.App.LogStatus(gameName, "Processing", fmt.Sprintf("Transferindo o Disco %d...", d.number))
			if err := s.FTP.TransferXEX(d.dir, d.folderName, xboxConn, gameName); err != nil {
				return fmt.Errorf("transferir o Disco %d: %w", d.number, err)
			}
		case xboxConn != nil && xboxConn.Mode == "local":
			s.App.LogStatus(gameName, "Processing", fmt.Sprintf("Gravando o Disco %d...", d.number))
			if err := s.InstallXEXLocal(d.dir, d.folderName, xboxConn.LocalRoot, gameName); err != nil {
				return fmt.Errorf("Gravação local do Disco %d: %w", d.number, err)
			}
		default:
			warning := fmt.Sprintf("ATENCAO: o arquivo traz tambem o Disco %d, que o pacote manual nao inclui; instale com destino FTP ou dispositivo local para receber os dois discos.", d.number)
			s.App.Logf("MULTI-DISC [%s]: %s", gameName, warning)
			s.App.IncompleteRelease.Store(gameName, warning)
		}
	}
	return nil
}

// ensureXEXDiscsFitLocal applies copyTreeLocal's checks — no file over the FAT32 limit, room
// for what is still to be written — to several XEX trees (source -> folder name) at once.
// With another drive at the destination's letter it checks nothing: copyTreeLocal waits for
// the right one and checks each tree then.
func (s *Service) ensureXEXDiscsFitLocal(xboxConn *models.XboxConnection, trees map[string]string) error {
	destinations := make(map[string]string, len(trees))
	for src, folderName := range trees {
		destinations[src] = s.localXEXDir(xboxConn.LocalRoot, folderName)
	}
	return s.ensureLocalTreesFit(xboxConn, destinations)
}

// ensureLocalTreesFit is ensureXEXDiscsFitLocal for trees given as source -> destination
// directory, so an install-disc payload (written under Content/) is counted with the game.
//
// Trees with the same destination are counted once, file by file (the largest copy of each
// relative path): a rip can carry the same package folder twice, and the second copy finds the
// first one's files already there, so copyTreeLocal writes it for next to nothing.
func (s *Service) ensureLocalTreesFit(xboxConn *models.XboxConnection, trees map[string]string) error {
	root := xboxConn.LocalRoot
	if xboxConn.LocalDeviceID != "" && !localDeviceMatches(root, xboxConn.LocalDeviceID) {
		return nil
	}
	isFAT := localIsFATVolume(root)
	byDestination := make(map[string]map[string]localCopyEntry)
	destinations := make(map[string]string)
	for src, dstDir := range trees {
		entries, _, err := buildLocalCopyManifest(src)
		if err != nil {
			// copyTreeLocal reports a source it cannot read (ErrLocalSourceLost).
			return nil
		}
		if isFAT {
			if err := fat32SizeError(entries); err != nil {
				return err
			}
		}
		// FAT32 and NTFS ignore case: two spellings of one path are one file on the device.
		key := strings.ToLower(filepath.Clean(dstDir))
		destinations[key] = dstDir
		files := byDestination[key]
		if files == nil {
			files = make(map[string]localCopyEntry)
			byDestination[key] = files
		}
		for _, entry := range entries {
			rel := strings.ToLower(entry.relativePath)
			if previous, ok := files[rel]; !ok || entry.size > previous.size {
				files[rel] = entry
			}
		}
	}
	var pending int64
	for key, files := range byDestination {
		entries := make([]localCopyEntry, 0, len(files))
		var totalSize int64
		for _, entry := range files {
			entries = append(entries, entry)
			totalSize += entry.size
		}
		pending += localPendingBytes(entries, totalSize, destinations[key])
	}
	if err := s.ensureFreeSpace(root, pending); err != nil {
		return fmt.Errorf("%w: %v", ErrLocalDelivery, err)
	}
	return nil
}

// siblingDisc is another playable disc of the game that shipped in the same archive, with the
// folder it is installed under.
type siblingDisc struct {
	dir, folderName string
	number          byte
}

// siblingDiscs lists the other playable discs installSiblingDiscs writes beside xexFolder.
func siblingDiscs(gameName, extDir, xexFolder string) ([]siblingDisc, error) {
	var discs []siblingDisc
	for _, sibling := range helpers.SiblingDiscFolders(extDir, xexFolder) {
		info, err := utils.FolderXEXExecInfo(sibling)
		if err != nil {
			return nil, fmt.Errorf("ler o disco em %s: %w", sibling, err)
		}
		discs = append(discs, siblingDisc{sibling, helpers.XEXDiscFolderName(sibling, xexReleaseName(ripFolderName(sibling, extDir), gameName), info.DiscNumber), info.DiscNumber})
	}
	return discs, nil
}

// ripFolderName is the archive's own name for the folder holding default.xex, or "" when
// default.xex sits at the root of the archive: the folder is then the extraction scratch dir,
// and its name ("<game>_hf_ext") went to the device as the game's folder.
// [[pipeline-xex-com-default-xex-na-raiz-do-arquivo-grava-pasta-com-sufixo-hf-ext_2026-10-12T14-56]]
func ripFolderName(xexFolder, extDir string) string {
	if samePath(xexFolder, extDir) {
		return ""
	}
	return filepath.Base(xexFolder)
}

// installCompanionDiscContent writes the install-disc payloads that shipped in the same
// archive as the playable folder. A scene rip of a two-disc release packs the whole release
// together, and the XEX paths install only the folder holding default.xex — so without this
// the install disc that Grand Theft Auto V, Metal Gear Solid V or Forza Motorsport 3 need in
// order to boot went to the scratch cleanup, and the console got a game that cannot start.
//
// The payload is written before the playable folder: a failure here must stop the job while
// the provider fallback can still look for a release that fits the destination, instead of
// leaving a half-installed game reported as ready.
//
// When gameFolder is a playable disc, the title's mandatory install content is then required
// on the destination (requireInstallContent). gameFolder is not always one: the content path
// passes the install disc's own package folder, and demanding the install content from the
// delivery that provides it would make the install disc impossible to install.
//
// folderName is where a XEX gameFolder is written afterwards ("" for anything else). On a local
// device the payloads, that game folder and its sibling discs are checked together before the
// first payload is written (ensureLocalTreesFit): copyTreeLocal checks one tree at a time, and
// ~8 GB of install disc would otherwise stay on a device with no room left for the game.
func (s *Service) installCompanionDiscContent(gameName, extDir, gameFolder, folderName string, xboxConn *models.XboxConnection) error {
	return s.installCompanionDiscContentWithExtraLocalTrees(gameName, extDir, gameFolder, folderName, nil, xboxConn)
}

// installCompanionDiscContentWithExtraLocalTrees is installCompanionDiscContent with additional
// source->destination trees (e.g. an already-extracted GOD folder) included in the upfront local
// free-space check so a multi-gigabyte install disc is never left behind when the main game does
// not fit alongside it.
func (s *Service) installCompanionDiscContentWithExtraLocalTrees(gameName, extDir, gameFolder, folderName string, extraLocalTrees map[string]string, xboxConn *models.XboxConnection) error {
	payloads := helpers.FindCompanionContentPayloads(extDir, gameFolder)
	if gameFolder != "" && (extDir == "" || !utils.WithinAnyDir(gameFolder, []string{extDir})) {
		// A disc extracted from an ISO for the XEX path lands beside extDir (outputRoot), and a
		// local ISO has no archive at all: the Content tree beside that default.xex, which
		// utils.NonGameFolders keeps out of the game copy, is searched where it is. A folder
		// without default.xex (GOD, a package folder) yields nothing here.
		payloads = append(payloads, helpers.FindCompanionContentPayloads(gameFolder, gameFolder)...)
	}
	if len(payloads) > 0 {
		s.App.Logf("MULTI-DISC [%s]: %d payload(s) de disco de instalação encontrados junto da pasta jogável %s",
			gameName, len(payloads), filepath.Base(gameFolder))
	}

	var selected []helpers.CompanionContent
	for _, payload := range payloads {
		s.nameInstallSet(gameName, payload)
		mandatory, problem := mandatoryPayloadProblem(payload)
		if problem != "" {
			// Writing an incomplete set would overwrite an install the destination may already
			// hold in full; requireInstallContent decides whether the game can still go.
			s.App.Logf("MULTI-DISC [%s]: disco de instalação %s/%s ignorado — %s",
				gameName, payload.TitleID, payload.TypeDir, problem)
			continue
		}
		if mandatory && containsInstallSet(selected, payload.TitleID, payload.TypeDir) {
			// A rip can carry the same install tree twice — the disc's own and an "hdd1" copy —
			// and each copy of GTA V's is about 8 GB.
			s.App.Logf("MULTI-DISC [%s]: cópia repetida do disco de instalação %s/%s ignorada (%s)",
				gameName, payload.TitleID, payload.TypeDir, payload.Dir)
			continue
		}
		selected = append(selected, payload)
	}
	if len(selected) > 0 && xboxConn != nil && xboxConn.Mode == "local" {
		trees := make(map[string]string)
		for _, payload := range selected {
			trees[payload.Dir] = localContentDir(xboxConn.LocalRoot, payload.TitleID, payload.TypeDir)
		}
		if folderName != "" && gameFolder != "" {
			trees[gameFolder] = s.localXEXDir(xboxConn.LocalRoot, folderName)
			discs, err := siblingDiscs(gameName, extDir, gameFolder)
			if err != nil {
				return err
			}
			for _, d := range discs {
				trees[d.dir] = s.localXEXDir(xboxConn.LocalRoot, d.folderName)
			}
		}
		for src, dst := range extraLocalTrees {
			if src != "" && dst != "" {
				trees[src] = dst
			}
		}
		if err := s.ensureLocalTreesFit(xboxConn, trees); err != nil {
			return err
		}
	}

	var delivered []helpers.CompanionContent
	for i, payload := range selected {
		s.App.LogStatus(gameName, "Processing", fmt.Sprintf("Gravando disco de instalação %d/%d (TitleID %s)...",
			i+1, len(selected), payload.TitleID))
		s.App.Logf("MULTI-DISC [%s]: %s -> Content/0000000000000000/%s/%s",
			gameName, payload.Dir, payload.TitleID, payload.TypeDir)

		switch {
		case xboxConn != nil && xboxConn.Mode == "ftp":
			// No pending-FTP fallback here: the payload lives inside the extraction scratch,
			// which is removed when this job returns, so a retry would find no source.
			if err := s.FTP.TransferContent(payload.Dir, xboxConn, gameName, payload.TitleID, payload.TypeDir); err != nil {
				return fmt.Errorf("transferir disco de instalação (TitleID %s): %w", payload.TitleID, err)
			}
			delivered = append(delivered, payload)
		case xboxConn != nil && xboxConn.Mode == "local":
			if err := s.InstallContentLocal(payload.Dir, xboxConn.LocalRoot, gameName, payload.TitleID, payload.TypeDir); err != nil {
				return fmt.Errorf("gravar disco de instalação (TitleID %s): %w", payload.TitleID, err)
			}
			delivered = append(delivered, payload)
		default:
			// No destination was registered, so the job only packages the playable folder for
			// a manual install. The manifest carries a single type, and a XEX manifest has
			// nowhere to name a content destination.
			s.App.Logf("MULTI-DISC [%s]: sem destino registrado — o disco de instalação %s/%s não entra no pacote manual",
				gameName, payload.TitleID, payload.TypeDir)
		}
	}
	if titleID := playableTitleID(gameFolder); titleID != 0 {
		return s.requireInstallContent(gameName, titleID, xboxConn, delivered)
	}
	return nil
}

// mandatoryPayloadProblem reports whether a payload is a title's mandatory install set and,
// if so, why it cannot be written — "" for a complete set.
func mandatoryPayloadProblem(payload helpers.CompanionContent) (mandatory bool, problem string) {
	spec, ok := mandatorySpec(payload)
	if !ok {
		return false, ""
	}
	return true, helpers.InstallSetProblem(spec.TitleIDHex(), spec.ContentType, spec.Packages, helpers.LocalPackageProbe(payload.Dir))
}

// mandatorySpec is the mandatory install set payload holds, if any.
func mandatorySpec(payload helpers.CompanionContent) (models.MandatoryInstallDiscInfo, bool) {
	titleID, err := strconv.ParseUint(payload.TitleID, 16, 32)
	if err != nil {
		return models.MandatoryInstallDiscInfo{}, false
	}
	spec, ok := models.RequiresMandatoryInstallDisc(uint32(titleID))
	if !ok || !strings.EqualFold(payload.TypeDir, spec.TypeDir()) {
		return models.MandatoryInstallDiscInfo{}, false
	}
	return spec, true
}

// nameInstallSet renames, in the extraction scratch, the packages of a mandatory install set
// that the release ships under other file names (GTA V MOD DARK V25: 42-digit hash names) to
// the names the console's installer writes, so the set is checked and written as the install
// disc would leave it. payload.Dir is always scratch: every caller passes an extraction.
func (s *Service) nameInstallSet(gameName string, payload helpers.CompanionContent) {
	spec, ok := mandatorySpec(payload)
	if !ok {
		return
	}
	renamed, err := helpers.NameInstallSet(payload.Dir, spec.TitleIDHex(), spec.ContentType, spec.Packages, spec.Titles)
	for _, r := range renamed {
		s.App.Logf("MULTI-DISC [%s]: pacote do disco de instalação renomeado pelo cabeçalho: %s", gameName, r)
	}
	if err != nil {
		s.App.Logf("MULTI-DISC [%s]: não foi possível renomear o pacote do disco de instalação: %v", gameName, err)
	}
}

func containsInstallSet(payloads []helpers.CompanionContent, titleID, typeDir string) bool {
	for _, payload := range payloads {
		if strings.EqualFold(payload.TitleID, titleID) && strings.EqualFold(payload.TypeDir, typeDir) {
			return true
		}
	}
	return false
}

// playableTitleID is the Title ID of the game in dir when dir holds a playable disc — a XEX
// folder or a GOD package — and 0 for anything else, such as an install disc's package folder.
func playableTitleID(dir string) uint32 {
	if dir == "" {
		return 0
	}
	titleID := ""
	if entries, err := os.ReadDir(dir); err == nil {
		for _, entry := range entries {
			if !entry.IsDir() && strings.EqualFold(entry.Name(), "default.xex") {
				titleID, _ = utils.ExtractTitleIDFromFile(filepath.Join(dir, entry.Name()))
				break
			}
		}
	}
	if titleID == "" {
		titleID, _, _ = helpers.DetectGodStructure(dir)
	}
	parsed, err := strconv.ParseUint(titleID, 16, 32)
	if err != nil {
		return 0
	}
	return uint32(parsed)
}

// requireInstallContentForISO applies requireInstallContent to an ISO about to be delivered as
// the playable game. The Title ID comes from the disc's executable, never from the catalog
// name: a name only guesses, and the guess once filed Grand Theft Auto IV under GTA V.
func (s *Service) requireInstallContentForISO(gameName, isoPath string, xboxConn *models.XboxConnection) error {
	info, err := utils.ProbeISODiscInfo(isoPath)
	if err != nil || info == nil {
		return nil
	}
	return s.requireInstallContent(gameName, info.TitleID, xboxConn, nil)
}

// requireInstallContent holds back the playable disc of a title that cannot boot without its
// install disc until the destination holds that disc's whole package set. The console reports
// nothing when the content is missing: Grand Theft Auto V stops on its loading screen for
// good, so a delivery reported as ready was the first sign of the problem the user got.
//
// A set this job has just written (delivered) counts without reading it back: it was checked
// package by package before the write, and the write reported success. Otherwise the
// destination is read. Only a destination that was read and found short fails the job. One
// that cannot be read — no destination, a console that does not answer — says nothing about
// the content, and a sibling job still due to write the install disc will supply it; both
// deliver with a warning.
func (s *Service) requireInstallContent(gameName string, titleID uint32, xboxConn *models.XboxConnection, delivered []helpers.CompanionContent) error {
	spec, ok := models.RequiresMandatoryInstallDisc(titleID)
	if !ok {
		return nil
	}
	where := fmt.Sprintf("Content/0000000000000000/%s/%s", spec.TitleIDHex(), spec.TypeDir())
	// Only the deferral below leaves this disc waiting on another job; every other outcome
	// settles the install content here and now.
	s.App.ForgetInstallDiscWait(gameName)
	if containsInstallSet(delivered, spec.TitleIDHex(), spec.TypeDir()) {
		s.App.Logf("MULTI-DISC [%s]: conteúdo de instalação do Disco %d gravado neste job (%s)", gameName, spec.DiscNumber, where)
		s.App.IncompleteRelease.Delete(gameName)
		return nil
	}
	problem, checked := s.destinationInstallContentProblem(xboxConn, spec)
	if checked && problem == "" {
		s.App.Logf("MULTI-DISC [%s]: conteúdo de instalação do Disco %d conferido no destino (%s)", gameName, spec.DiscNumber, where)
		s.App.IncompleteRelease.Delete(gameName)
		return nil
	}

	warning := ""
	switch sibling := s.pendingInstallDiscJob(gameName, spec.DiscNumber); {
	case xboxConn == nil:
		warning = fmt.Sprintf("ATENCAO: este jogo so inicia com o conteudo de instalacao do Disco %d em %s, que o pacote manual nao inclui.", spec.DiscNumber, where)
	case sibling != "":
		warning = fmt.Sprintf("ATENCAO: o conteudo de instalacao do Disco %d ainda sera gravado pela tarefa %q; o jogo so inicia depois que ela terminar.", spec.DiscNumber, sibling)
		// The promise has to be taken back if that job ends without the content.
		// [[pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40]]
		s.App.AwaitInstallDisc(gameName, sibling, spec.DiscNumber, where)
	case !checked:
		warning = fmt.Sprintf("ATENCAO: nao foi possivel conferir no destino o conteudo de instalacao do Disco %d (%s); sem ele o jogo nao inicia.", spec.DiscNumber, where)
	default:
		return fmt.Errorf("release incompleta: %s exige o conteudo de instalacao do Disco %d em %s, que nao veio no arquivo baixado nem esta no destino (%s)",
			gameName, spec.DiscNumber, where, problem)
	}
	s.App.Logf("MULTI-DISC [%s]: %s", gameName, warning)
	s.App.IncompleteRelease.Store(gameName, warning)
	return nil
}

// destinationInstallContentProblem checks the install set on the destination. checked is
// false when the destination could not be read at all, which is not the same as the content
// being absent.
func (s *Service) destinationInstallContentProblem(xboxConn *models.XboxConnection, spec models.MandatoryInstallDiscInfo) (problem string, checked bool) {
	if xboxConn == nil {
		return "", false
	}
	switch xboxConn.Mode {
	case "local":
		// An unplugged drive has to reach the local-device handling of the delivery, not be
		// reported as a release without its install disc.
		if xboxConn.LocalRoot == "" {
			return "", false
		}
		if _, err := os.Stat(xboxConn.LocalRoot); err != nil {
			return "", false
		}
		// Another drive mounted at the same letter is not the destination; the delivery waits
		// for the right one (waitForLocalDevice), and its content says nothing about this one.
		if xboxConn.LocalDeviceID != "" && !localDeviceMatches(xboxConn.LocalRoot, xboxConn.LocalDeviceID) {
			return "", false
		}
		dir := filepath.Join(xboxConn.LocalRoot, "Content", "0000000000000000", spec.TitleIDHex(), spec.TypeDir())
		return helpers.InstallSetProblem(spec.TitleIDHex(), spec.ContentType, spec.Packages, helpers.LocalPackageProbe(dir)), true
	case "ftp":
		if s.FTP == nil || xboxConn.IP == "" {
			return "", false
		}
		// One attempt: the delivery that follows retries on its own and falls back to the
		// pending-FTP queue, and three timeouts here would only delay that.
		fc, err := s.FTP.ConnectToXboxFTP(xboxConn.IP)
		if err != nil {
			return "", false
		}
		// After a timeout this also unblocks the abandoned check and frees the console for the
		// delivery, the way the callers of listWithTimeout (services/content) recover.
		defer s.FTP.QuitConn(fc)
		dir := fmt.Sprintf("/%s/Content/0000000000000000/%s/%s", strings.TrimSuffix(xboxConn.Drive, ":"), spec.TitleIDHex(), spec.TypeDir())
		return ftpInstallSetProblemWithin(fc, dir, spec, ftpInstallCheckLimit)
	}
	return "", false
}

// Aurora's FTP server needs the handling services/content already learned: it ignores or
// refuses absolute paths in LIST and RETR, and it stalls on data channels opened back to back.
// Variables so tests can shorten them.
var (
	ftpInstallCheckLimit = 30 * time.Second
	ftpDataPause         = 150 * time.Millisecond
	ftpDataTimeout       = 8 * time.Second
)

// ftpInstallSetProblemWithin gives up on a console that stops answering. The check runs while
// the job holds the processing lane and the console's FTP slot, so a stall must not outlast it.
func ftpInstallSetProblemWithin(fc *goftp.ServerConn, dir string, spec models.MandatoryInstallDiscInfo, limit time.Duration) (problem string, checked bool) {
	type result struct {
		problem string
		checked bool
	}
	done := make(chan result, 1)
	go func() {
		problem, checked := ftpInstallSetProblem(fc, dir, spec)
		done <- result{problem, checked}
	}()
	select {
	case r := <-done:
		return r.problem, r.checked
	case <-time.After(limit):
		return "", false
	}
}

// ftpInstallSetProblem checks the install set in a folder on the console. Only what the server
// positively shows is a problem — a folder it says does not exist, a package missing from the
// listing, a header of another title or one declaring more bytes than the file has. A request
// it fails to answer leaves the set unchecked: that is a console in trouble, not a release
// without its install disc.
func ftpInstallSetProblem(fc *goftp.ServerConn, dir string, spec models.MandatoryInstallDiscInfo) (problem string, checked bool) {
	if err := fc.ChangeDir(dir); err != nil {
		var reply *textproto.Error
		if errors.As(err, &reply) && reply.Code == goftp.StatusFileUnavailable {
			return helpers.InstallSetProblem(spec.TitleIDHex(), spec.ContentType, spec.Packages, absentPackage), true
		}
		return "", false
	}
	entries, err := fc.List("")
	if err != nil {
		return "", false
	}
	listed := make(map[string]*goftp.Entry, len(spec.Packages))
	var missing []string
	for _, name := range spec.Packages {
		for _, entry := range entries {
			if entry.Type != goftp.EntryTypeFolder && strings.EqualFold(entry.Name, name) {
				listed[name] = entry
				break
			}
		}
		if listed[name] == nil {
			missing = append(missing, name)
		}
	}
	if len(missing) > 0 {
		return helpers.InstallSetProblem(spec.TitleIDHex(), spec.ContentType, missing, absentPackage), true
	}
	heads := make(map[string][]byte, len(listed))
	for _, name := range spec.Packages {
		time.Sleep(ftpDataPause)
		head := readFTPHead(fc, listed[name].Name, helpers.InstallPackageHeaderLen)
		if head == nil {
			return "", false
		}
		heads[name] = head
	}
	return helpers.InstallSetProblem(spec.TitleIDHex(), spec.ContentType, spec.Packages, func(name string) ([]byte, int64, bool) {
		return heads[name], int64(listed[name].Size), true
	}), true
}

func absentPackage(string) ([]byte, int64, bool) { return nil, 0, false }

// readFTPHead returns the first n bytes of a file in the current folder, or nil when they
// cannot be read in time.
func readFTPHead(fc *goftp.ServerConn, name string, n int) []byte {
	r, err := fc.Retr(name)
	if err != nil {
		return nil
	}
	defer r.Close()
	_ = r.SetDeadline(time.Now().Add(ftpDataTimeout))
	head := make([]byte, n)
	if _, err := io.ReadFull(r, head); err != nil {
		return nil
	}
	return head
}

// pendingInstallDiscJob names a queued job for the install disc of gameName's release. Each
// disc of a Redump release is its own job, and the jobs run in no fixed order, so the playable
// disc can come first; the install disc then still writes its content afterwards.
func (s *Service) pendingInstallDiscJob(gameName string, discNumber byte) string {
	release := models.ExtractReleaseTitle(gameName)
	found := ""
	s.App.JobQueue.Range(func(key, value any) bool {
		name, _ := key.(string)
		status, _ := value.(models.GameStatus)
		if name == gameName {
			return true
		}
		if _, suppressed := s.App.SuppressedJobs.Load(name); suppressed {
			return true
		}
		info := models.ExtractDiscInfo(name)
		if info.DiscNumber != discNumber || !strings.EqualFold(info.ReleaseTitle, release) {
			return true
		}
		switch status.State {
		case "Queued", "Processing", "Pending FTP":
			found = name
			return false
		}
		return true
	})
	return found
}
