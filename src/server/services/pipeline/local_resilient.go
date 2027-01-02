package pipeline

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"godsend/app"
	"godsend/infrastructure/helpers"
	"godsend/models"
	"godsend/utils"
)

var (
	// ErrLocalDelivery identifies destination failures. Download-provider
	// fallback must not handle these as a failed source download.
	ErrLocalDelivery = errors.New("falha no dispositivo local")
	// ErrLocalSourceLost requests regeneration from the retained ISO.
	ErrLocalSourceLost = errors.New("arquivos temporarios locais foram perdidos")
	// ErrLocalStaging marks a storage failure on the PC's own working volume
	// (the download/extract/GOD scratch), not on the destination device. In
	// those phases nothing has touched the target drive yet, so blaming "o
	// dispositivo local" sends the user to check the wrong hardware — and in FTP
	// mode there is no local device to blame at all. It halts the provider chain
	// on its own (see isLocalStorageHalt); it is deliberately NOT wrapped in
	// ErrLocalDelivery, whose text would be a lie outside pendrive mode.
	ErrLocalStaging = errors.New("falha no armazenamento de trabalho do PC")
	// ErrFAT32FileSizeLimit indicates a single file exceeds FAT32's 4 GB limit.
	// Provider fallback should switch to an ISO/GOD provider rather than halting as a hardware fault.
	ErrFAT32FileSizeLimit = errors.New("arquivo excede o limite de 4 GB do FAT32")
	// ErrFAT32DirectoryLimit indicates a destination folder whose final names
	// need more than FAT32's 65,536 directory entries. Like the 4 GB limit, it
	// makes the fallback switch to an ISO/GOD provider: a GOD container never
	// creates folders that large.
	ErrFAT32DirectoryLimit = errors.New("pasta excede o limite de 65.536 entradas do FAT32")
)

const localDeviceIdentityFile = ".xbox-downloader/xbox-companion-device-id"

var localDevicePollInterval = 2 * time.Second
var localDeviceWaitTimeout = 60 * time.Second

type localCopyEntry struct {
	sourcePath   string
	relativePath string
	size         int64
	sha256       string
	// direct writes the file at its final name, without the staging round trip.
	// Only orderEntryPointsLast sets it, for files the console cannot reach
	// before their entry point; the zero value keeps the staging path.
	direct bool
}

func newLocalDeviceID() (string, error) {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// ensureLocalDeviceIdentity writes a durable identity on first use. If a
// different device later receives the same drive letter, its marker will not
// match and the job remains paused instead of writing to the wrong disk.
func ensureLocalDeviceIdentity(root, expectedID string) (string, error) {
	if st, err := os.Stat(root); err != nil || !st.IsDir() {
		if err == nil {
			err = fmt.Errorf("destino nao e uma pasta")
		}
		return "", err
	}
	marker := filepath.Join(root, filepath.FromSlash(localDeviceIdentityFile))
	if data, err := os.ReadFile(marker); err == nil {
		id := strings.TrimSpace(string(data))
		if id != "" {
			if expectedID != "" && id != expectedID {
				return "", fmt.Errorf("outro dispositivo esta montado em %s", root)
			}
			return id, nil
		}
	}
	if expectedID != "" {
		return "", fmt.Errorf("o dispositivo esperado nao esta montado em %s", root)
	}
	id, err := newLocalDeviceID()
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(filepath.Dir(marker), 0755); err != nil {
		return "", err
	}
	tmp := marker + ".new"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
	if err != nil {
		return "", err
	}
	if _, err := f.Write([]byte(id + "\n")); err != nil {
		_ = f.Close()
		_ = os.Remove(tmp)
		return "", err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		_ = os.Remove(tmp)
		return "", err
	}
	if err := f.Close(); err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	_ = os.Remove(marker)
	if err := os.Rename(tmp, marker); err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	return id, nil
}

// PrepareLocalDevice creates/reads the identity marker while the user-selected
// drive is known to be connected. The returned ID is retained with the job.
func PrepareLocalDevice(root string) (string, error) {
	return ensureLocalDeviceIdentity(root, "")
}

// VerifyLocalDevice is PrepareLocalDevice for a destination that was already
// stamped: it fails instead of adopting whatever device now answers for that
// path. Relaunching a job must not write a game to a different stick that
// inherited the drive letter. An empty expectedID falls back to preparing.
func VerifyLocalDevice(root, expectedID string) (string, error) {
	return ensureLocalDeviceIdentity(root, expectedID)
}

func localDeviceMatches(root, expectedID string) bool {
	data, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(localDeviceIdentityFile)))
	return err == nil && strings.TrimSpace(string(data)) == expectedID
}

// LocalDestinationState describes whether a registered local destination
// (USB drive or folder) is mounted and matches its recorded device identity.
type LocalDestinationState string

const (
	LocalDestinationReady        LocalDestinationState = "ready"
	LocalDestinationDisconnected LocalDestinationState = "disconnected"
	LocalDestinationMismatch     LocalDestinationState = "device_mismatch"
)

// InspectLocalDestination checks without modifying the device whether root is
// currently mounted and matches expectedID.
func InspectLocalDestination(root, expectedID string) LocalDestinationState {
	if strings.TrimSpace(root) == "" {
		return LocalDestinationDisconnected
	}
	st, err := os.Stat(root)
	if err != nil || !st.IsDir() {
		return LocalDestinationDisconnected
	}
	if expectedID == "" {
		return LocalDestinationReady
	}
	if localDeviceMatches(root, expectedID) {
		return LocalDestinationReady
	}
	return LocalDestinationMismatch
}

func localDestinationPausedMessage(root string, state LocalDestinationState) string {
	vol := strings.TrimSpace(filepath.VolumeName(root))
	switch state {
	case LocalDestinationMismatch:
		if vol != "" {
			return fmt.Sprintf("O pendrive/HD conectado em %s é outro dispositivo ou foi formatado. Reconecte o original ou clique em “Usar este dispositivo” para continuar a fila.", vol)
		}
		return "O dispositivo conectado não corresponde ao escolhido (outro dispositivo ou formatado). Reconecte o original ou clique em “Usar este dispositivo” para continuar a fila."
	default:
		if vol != "" {
			return fmt.Sprintf("Conecte o pendrive/HD escolhido (%s) para continuar. A fila está pausada e retomará sozinha assim que ele for conectado.", vol)
		}
		return "Conecte o pendrive/HD escolhido para continuar. A fila está pausada e retomará sozinha assim que ele for conectado."
	}
}

func (s *Service) currentLocalDeviceID(gameName, fallbackID string) string {
	if value, ok := s.App.XboxConnections.Load(gameName); ok {
		if id := value.(models.XboxConnection).LocalDeviceID; id != "" {
			return id
		}
	}
	return fallbackID
}

// waitForLocalDestinationReady verifies that a local-mode destination is
// connected and matches its recorded identity BEFORE any provider lookup or
// download begins. If the device is absent or has been swapped/formatted, the
// task pauses the serial queue lane (State: "Paused") instead of downloading
// gigabytes and failing game after game.
// [[pipeline-fila-baixa-o-jogo-inteiro-sem-conferir-se-o-destino-esta-ligado_2026-12-23T13-36]]
func (s *Service) waitForLocalDestinationReady(gameName string) error {
	loggedPause := false
	var lastState LocalDestinationState
	for {
		waitCh := s.App.LocalDeviceWaitCh()
		if s.App.IsGameJobCancelled(gameName) {
			return app.ErrJobCancelled
		}
		rawConn, ok := s.App.XboxConnections.Load(gameName)
		if !ok {
			return nil
		}
		conn := rawConn.(models.XboxConnection)
		if conn.Mode != "local" || strings.TrimSpace(conn.LocalRoot) == "" {
			return nil
		}

		state := InspectLocalDestination(conn.LocalRoot, conn.LocalDeviceID)
		if state == LocalDestinationReady && conn.LocalDeviceID == "" {
			id, err := PrepareLocalDevice(conn.LocalRoot)
			if err != nil {
				if !isLikelyLocalDeviceError(err) {
					return fmt.Errorf("%w: preparar identidade do destino: %v", ErrLocalDelivery, err)
				}
				state = LocalDestinationDisconnected
			} else {
				conn.LocalDeviceID = id
				s.App.XboxConnections.Store(gameName, conn)
				s.App.UpdateQueueJobConnection(gameName, conn)
			}
		}
		if state == LocalDestinationReady {
			if loggedPause {
				s.App.Logf("LOCAL RESUMED [%s]: destino %s pronto; retomando tarefa antes do download", gameName, conn.LocalRoot)
				s.App.LogStatus(gameName, "Processing", "Pendrive/HD conectado. Retomando...")
			}
			return nil
		}

		if !loggedPause {
			s.App.Logf("LOCAL PAUSED [%s]: destino %s nao disponivel antes do download (%s); pausando a fila ate reconexao ou adocao do dispositivo", gameName, conn.LocalRoot, state)
			loggedPause = true
		}
		if state != lastState {
			s.App.LogStatus(gameName, "Paused", localDestinationPausedMessage(conn.LocalRoot, state))
			lastState = state
		}

		timer := time.NewTimer(localDevicePollInterval)
		select {
		case <-waitCh:
			if !timer.Stop() {
				select {
				case <-timer.C:
				default:
				}
			}
		case <-timer.C:
		}
	}
}

func isLikelyLocalDeviceError(err error) bool {
	if err == nil {
		return false
	}
	message := strings.ToLower(err.Error())
	for _, fragment := range []string{
		"device which does not exist",
		"device is not connected",
		"device not connected",
		"device is not ready",
		"the device is not ready",
		"i/o device error",
		"input/output error",
		"specified path does not exist",
		"system cannot find the path",
		"network name is no longer available",
	} {
		if strings.Contains(message, fragment) {
			return true
		}
	}
	return false
}

// isDiskFullError reports a volume out of space, either from the OS write or
// from a check made before writing (ensureFreeSpace, ensureScratchSpace).
func isDiskFullError(err error) bool {
	if err == nil {
		return false
	}
	message := strings.ToLower(err.Error())
	for _, fragment := range []string{
		"no space left on device",
		"not enough space on the disk",
		"there is not enough space on the disk",
		"not enough disk space available",
		"disk full",
		"espaco insuficiente",
		"espaço insuficiente",
		"disco cheio",
	} {
		if strings.Contains(message, fragment) {
			return true
		}
	}
	return false
}

// isSystemResourcesError reports Windows running out of memory or kernel
// resources mid-write (Win32 1450, 1455, 8/14), in English and pt-BR. Another
// provider would hit the same PC, so it halts the chain like a full disk; before
// this it fell through and the queue blamed the internet
// ([[electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]]).
func isSystemResourcesError(err error) bool {
	if err == nil {
		return false
	}
	message := strings.ToLower(err.Error())
	for _, fragment := range []string{
		"insufficient system resources exist to complete the requested service",
		"não existem recursos de sistema suficientes",
		"nao existem recursos de sistema suficientes",
		"the paging file is too small for this operation to complete",
		"o arquivo de paginação é muito pequeno",
		"o arquivo de paginacao e muito pequeno",
		"not enough memory resources are available",
		// 8 e 14 como o Windows pt-BR os escreve (FormatMessage 0x0416).
		"recursos de memória disponíveis suficientes",
		"recursos de memoria disponiveis suficientes",
		"recursos de memória insuficientes",
		"recursos de memoria insuficientes",
	} {
		if strings.Contains(message, fragment) {
			return true
		}
	}
	return false
}

// isLikelyLocalStorageError separates destination/storage failures from bad
// provider data. Retrying another provider cannot fix a full, read-only or
// unavailable processing volume, so the downloaded source must be retained.
func isLikelyLocalStorageError(err error) bool {
	if err == nil {
		return false
	}
	if isLikelyLocalDeviceError(err) {
		return true
	}
	if isDiskFullError(err) {
		return true
	}
	if isSystemResourcesError(err) {
		return true
	}
	message := strings.ToLower(err.Error())
	for _, fragment := range []string{
		"write protected",
		"write-protected",
		"read-only file system",
		"somente leitura",
		"access is denied",
		"access denied",
		"acesso negado",
		"permission denied",
		"data error (cyclic redundancy check)",
		"cyclic redundancy check",
		"the semaphore timeout period has expired",
	} {
		if strings.Contains(message, fragment) {
			return true
		}
	}
	return false
}

// isNetworkError reports whether err came from the network stack. The storage
// fragment lists match on text alone, and a Windows socket abort surfaces as
// "wsarecv: The specified network name is no longer available." — which reads
// exactly like a lost drive. A dead socket is never a storage fault: the next
// provider can still succeed, so it must fall through instead of halting the
// whole fallback chain.
//
// The test MUST be against these concrete types, never against the net.Error
// interface: on Windows syscall.Errno declares Timeout/Temporary, so a disk-full
// *os.PathError also satisfies net.Error and would be waved through as "network".
func isNetworkError(err error) bool {
	if err == nil {
		return false
	}
	var opErr *net.OpError
	var dnsErr *net.DNSError
	var urlErr *url.Error
	return errors.As(err, &opErr) || errors.As(err, &dnsErr) || errors.As(err, &urlErr)
}

// hostStagedPhase reports whether the phase works on the PC's own volume rather
// than on the destination device. outputRoot returns s.App.TempDir
// unconditionally (workspace.go), so extraction and GOD conversion stage there
// just like the download does — and GOD conversion is the hungriest of the
// three. None of them has written a byte to the pendrive yet.
func hostStagedPhase(phase string) bool {
	return strings.HasPrefix(phase, "download-") ||
		strings.HasPrefix(phase, "extract-") ||
		strings.HasPrefix(phase, "convert-")
}

// classifyLocalStorageFailure names the disk that actually failed. Every branch
// wraps err with %w, never %v: flattening it to text made errors.Is blind to
// any sentinel underneath, so a cancellation or a FAT32 limit that happened to
// carry a storage word would have been swallowed as a disk fault.
func classifyLocalStorageFailure(connection *models.XboxConnection, phase string, err error) error {
	if err == nil || !isLikelyLocalStorageError(err) {
		return err
	}
	if isNetworkError(err) {
		return err
	}
	// A full, read-only or unreachable working volume on the PC breaks every
	// provider identically, so the chain has to stop in ALL modes. Letting FTP
	// mode walk on was not a decision: it just filled the same disk two more
	// times before failing anyway.
	if hostStagedPhase(phase) {
		return fmt.Errorf("%w: fase %s: %w", ErrLocalStaging, phase, err)
	}
	// Only a delivery phase touches the user's device, and only local mode has
	// one to touch. Every phase that reaches this function today is host-staged
	// (godDir and extDir all come from outputRoot), so this branch guards
	// runDirectoryStage against a future stage that writes straight to the
	// pendrive — the hand-written ErrLocalDelivery wraps in copyTreeLocal do not
	// pass through here.
	if connection == nil || connection.Mode != "local" {
		return err
	}
	return fmt.Errorf("%w: fase %s: %w", ErrLocalDelivery, phase, err)
}

func (s *Service) waitForLocalDevice(root, expectedID, gameName string) error {
	s.App.Logf("LOCAL: dispositivo %s desconectado ou com identificador divergente; aguardando reconexao", root)
	start := time.Now()
	lastLog := time.Time{}
	for {
		waitCh := s.App.LocalDeviceWaitCh()
		if s.App.IsGameJobCancelled(gameName) {
			return app.ErrJobCancelled
		}
		currentID := s.currentLocalDeviceID(gameName, expectedID)
		if localDeviceMatches(root, currentID) {
			s.App.Logf("LOCAL: dispositivo %s reconectado; retomando gravacao", root)
			s.App.LogStatus(gameName, "Processing", "Dispositivo reconectado. Retomando e verificando arquivos...")
			return nil
		}
		if localDeviceWaitTimeout > 0 && time.Since(start) >= localDeviceWaitTimeout {
			st, err := os.Stat(root)
			if err != nil || !st.IsDir() {
				return fmt.Errorf("%w: tempo esgotado aguardando reconexao do dispositivo em %s", ErrLocalDelivery, root)
			}
			return fmt.Errorf("%w: o dispositivo montado em %s nao possui o identificador esperado (outro pendrive ou formatado)", ErrLocalDelivery, root)
		}
		if lastLog.IsZero() || time.Since(lastLog) >= 15*time.Second {
			st, err := os.Stat(root)
			if err != nil || !st.IsDir() {
				s.App.LogStatus(gameName, "Processing", "Pendrive/HD desconectado. Reconecte o mesmo dispositivo para retomar automaticamente...")
			} else {
				s.App.LogStatus(gameName, "Processing", fmt.Sprintf("Dispositivo em %s não corresponde ao esperado (outro pendrive ou formatado). Reconecte o original ou tente novamente.", root))
			}
			lastLog = time.Now()
		}
		timer := time.NewTimer(localDevicePollInterval)
		select {
		case <-waitCh:
			if !timer.Stop() {
				select {
				case <-timer.C:
				default:
				}
			}
		case <-timer.C:
		}
	}
}

type progressWriter struct {
	onWrite func(n int64)
}

func (pw *progressWriter) Write(p []byte) (int, error) {
	n := len(p)
	if n > 0 && pw.onWrite != nil {
		pw.onWrite(int64(n))
	}
	return n, nil
}

func hashLocalFile(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	buf := make([]byte, app.CopyBufferSize)
	if _, err := io.CopyBuffer(h, f, buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func localFileMatches(path string, entry *localCopyEntry) (bool, error) {
	st, err := os.Stat(path)
	if os.IsNotExist(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if !st.Mode().IsRegular() || st.Size() != entry.size {
		return false, nil
	}
	if entry.sha256 == "" {
		srcHash, srcErr := hashLocalFile(entry.sourcePath)
		if srcErr != nil {
			return false, srcErr
		}
		entry.sha256 = srcHash
	}
	hash, err := hashLocalFile(path)
	return err == nil && hash == entry.sha256, err
}

func buildLocalCopyManifest(srcDir string) ([]localCopyEntry, int64, error) {
	entries := make([]localCopyEntry, 0, 64)
	var totalSize int64
	// Another disc of the same title nested in the game folder, and the Content tree beside its
	// default.xex, are not part of the game (utils.NonGameFolders).
	nestedDiscs := utils.NonGameFolders(srcDir)
	err := filepath.Walk(srcDir, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		if info.IsDir() {
			if utils.WithinAnyDir(path, nestedDiscs) {
				return filepath.SkipDir
			}
			return nil
		}
		rel, err := filepath.Rel(srcDir, path)
		if err != nil {
			return err
		}
		entries = append(entries, localCopyEntry{
			sourcePath: path, relativePath: rel, size: info.Size(), sha256: "",
		})
		totalSize += info.Size()
		return nil
	})
	return entries, totalSize, err
}

// localStagingDir holds the file being written, on the destination device but
// outside the game folder. A temporary next to the destination
// (<name>.xbox-companion-part, the old scheme) fragments a FAT32 directory: the
// driver prefers never-used space to holes, the rename to the final name needs
// a different number of 32-byte entries than the temporary, and the holes it
// leaves are too small for the next names. A folder with ~13 thousand files
// (EA FC 26 data/sceneassets/faces) then hits fastfat's 65,536-entry cap and
// the rename fails with ERROR_CANNOT_MAKE although the final names fit.
// Renaming across folders creates entries only in the target, so the game
// folder receives nothing but final names.
const localStagingDir = ".xbox-downloader/copy-staging"

// legacyLocalPartSuffix is the pre-2.12.110 temporary next to the destination.
// Leftovers are deleted so they release their entries in the game folder.
const legacyLocalPartSuffix = ".xbox-companion-part"

// localStagingPath names the temporary for dst. An upper-case 8.3 name takes a
// single directory entry; a CRC32 collision only costs a recopy, because a
// staged file is promoted only after its size and SHA-256 match the entry.
func localStagingPath(root, dst string) string {
	rel, err := filepath.Rel(root, dst)
	if err != nil {
		rel = dst
	}
	sum := crc32.ChecksumIEEE([]byte(filepath.ToSlash(rel)))
	return filepath.Join(root, filepath.FromSlash(localStagingDir), fmt.Sprintf("%08X.TMP", sum))
}

// copyLocalEntry commits only a fully written and verified file. A valid
// staged file left between copy and rename can be committed on resume.
//
// A direct entry is written at its final name instead. Per file, the staging
// costs an entry created in another folder, the destination removed and a
// rename across folders: metadata writes that a cheap USB 2.0 pendrive serves
// at 40-100 per second, hours for a game with 145 thousand files. A direct file
// sits behind an entry point that is still staged and written last, so the
// console never reaches it half written; copyTreeLocal reuses a file only when
// size and SHA-256 match, so a file cut short is rewritten in place on resume.
// On error it is kept: deleting it only opens a hole in the FAT folder.
// [[pipeline-jogo-xex-com-145-mil-arquivos-leva-mais-de-10-horas-para-gravar-em-pendrive-fat32_2026-10-09T19-40]]
func copyLocalEntry(entry *localCopyEntry, root, dst string, onProgress func(bytesCopied int64)) error {
	_ = os.Remove(dst + legacyLocalPartSuffix)
	partial := localStagingPath(root, dst)
	if !entry.direct {
		if st, err := os.Stat(partial); err == nil && st.Mode().IsRegular() && st.Size() == entry.size {
			if matches, matchErr := localFileMatches(partial, entry); matchErr == nil && matches {
				_ = os.Remove(dst)
				return os.Rename(partial, dst)
			}
		}
	}
	_ = os.Remove(partial)
	target, discard := partial, func() { _ = os.Remove(partial) }
	if entry.direct {
		target, discard = dst, func() {}
	}
	if entry.size >= 4294967295 && helpers.IsFATVolume(dst) {
		return fmt.Errorf("%w: o arquivo '%s' possui %.2f GB e excede o limite maximo de 4 GB do sistema FAT32 (jogos com arquivos grandes devem ser instalados no formato GOD)",
			ErrFAT32FileSizeLimit, filepath.Base(dst), float64(entry.size)/(1024*1024*1024))
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0755); err != nil {
		return err
	}
	if !entry.direct {
		if err := os.MkdirAll(filepath.Dir(partial), 0755); err != nil {
			return err
		}
	}
	in, err := os.Open(entry.sourcePath)
	if err != nil {
		return err
	}
	defer in.Close()

	out, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
	if err != nil && entry.direct {
		// A read-only destination (left by another tool) refuses OpenFile;
		// os.Remove clears the attribute, as the remove before the rename did.
		_ = os.Remove(dst)
		out, err = os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
	}
	if err != nil {
		return err
	}

	hasher := sha256.New()
	var writer io.Writer = out
	if onProgress != nil {
		writer = io.MultiWriter(out, hasher, &progressWriter{onWrite: onProgress})
	} else {
		writer = io.MultiWriter(out, hasher)
	}

	buf := make([]byte, app.CopyBufferSize)
	copied, copyErr := io.CopyBuffer(writer, in, buf)
	syncErr := out.Sync()
	closeOutErr := out.Close()

	if copyErr != nil {
		discard()
		return copyErr
	}
	if syncErr != nil {
		discard()
		return syncErr
	}
	if closeOutErr != nil {
		discard()
		return closeOutErr
	}
	if copied != entry.size {
		discard()
		return fmt.Errorf("tamanho gravado divergente para %s: esperado %d, gravado %d bytes", filepath.Base(dst), entry.size, copied)
	}

	entry.sha256 = hex.EncodeToString(hasher.Sum(nil))

	if os.Getenv("GODSEND_FULL_VERIFY") == "1" || os.Getenv("GODSEND_FULL_VERIFY") == "true" {
		partHash, hashErr := hashLocalFile(target)
		if hashErr != nil || partHash != entry.sha256 {
			discard()
			if hashErr != nil {
				return hashErr
			}
			return fmt.Errorf("verificacao SHA-256 falhou para %s", filepath.Base(dst))
		}
	} else {
		partStat, statErr := os.Stat(target)
		if statErr != nil {
			discard()
			return statErr
		}
		if partStat.Size() != entry.size {
			discard()
			return fmt.Errorf("tamanho do arquivo no disco divergente para %s: esperado %d, encontrado %d", filepath.Base(dst), entry.size, partStat.Size())
		}
	}
	if entry.direct {
		return nil
	}

	var renameErr error
	for attempt := 0; attempt < 5; attempt++ {
		_ = os.Remove(dst)
		renameErr = os.Rename(partial, dst)
		if renameErr == nil {
			return nil
		}
		time.Sleep(100 * time.Millisecond)
	}
	_ = os.Remove(partial)
	return renameErr
}

// Seams for the FAT directory-cap recovery tests: a temp dir is NTFS, and a
// real 82 needs a directory with 65,536 entries.
var (
	localIsFATVolume   = helpers.IsFATVolume
	copyLocalEntryFunc = copyLocalEntry
	// writeInstallInProgressMarkerFunc lets a test drop the device exactly when
	// the game folder is created.
	writeInstallInProgressMarkerFunc = writeInstallInProgressMarker
)

// rebuildSaturatedFATFolder frees a FAT folder that hit the entry cap with holes
// too small for the names still to come — what the pre-2.12.110 temporary next
// to the destination left behind. It deletes the regular files the copy itself
// writes there (and old .xbox-companion-part leftovers); with every entry free,
// the driver refills the folder from the start without holes. Anything else in
// the folder is kept and counted. It reports false, deleting nothing, when the
// final names and the kept entries would not fit even compacted.
func rebuildSaturatedFATFolder(folder string, manifestNames map[string]string) (bool, error) {
	existing, err := os.ReadDir(folder)
	if err != nil {
		return false, err
	}
	names := make(map[string]string, len(manifestNames))
	for lower, name := range manifestNames {
		names[lower] = name
	}
	var ours []string
	for _, item := range existing {
		lower := strings.ToLower(item.Name())
		_, inManifest := manifestNames[lower]
		if item.Type().IsRegular() && (inManifest || strings.HasSuffix(lower, legacyLocalPartSuffix)) {
			ours = append(ours, filepath.Join(folder, item.Name()))
			continue
		}
		names[lower] = item.Name()
	}
	if fatFolderEntriesNeeded(names) > fatMaxDirectoryEntries {
		return false, nil
	}
	for _, path := range ours {
		if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
			return true, err
		}
	}
	return true, nil
}

// fat32FileSizeLimit is the first file size FAT32 cannot hold. A variable so tests do not
// need a 4 GB file.
var fat32FileSizeLimit int64 = 4294967295

// fat32SizeError names the first entry too large for a FAT32 destination, or is nil.
func fat32SizeError(entries []localCopyEntry) error {
	for _, entry := range entries {
		if entry.size >= fat32FileSizeLimit {
			return fmt.Errorf("%w: o arquivo '%s' possui %.2f GB e excede o limite maximo de 4 GB do sistema FAT32 do pendrive (jogos com arquivos individuais maiores que 4 GB devem ser instalados no formato GOD)",
				ErrFAT32FileSizeLimit, filepath.Base(entry.sourcePath), float64(entry.size)/(1024*1024*1024))
		}
	}
	return nil
}

// localPendingBytes is how much of entries still has to be written under dstDir: a file
// already there with its size is reused by the copy (resume).
func localPendingBytes(entries []localCopyEntry, totalSize int64, dstDir string) int64 {
	remaining := totalSize
	for i := range entries {
		dst := filepath.Join(dstDir, entries[i].relativePath)
		if st, err := os.Stat(dst); err == nil && st.Mode().IsRegular() && st.Size() == entries[i].size {
			remaining -= entries[i].size
		}
	}
	return remaining
}

// copyTreeLocal resumes at file granularity. Completed files are hash checked
// and reused; an interrupted file is copied again from local staging only.
func (s *Service) copyTreeLocal(srcDir, dstDir, root, gameName, label string) error {
	expectedID := ""
	if value, ok := s.App.XboxConnections.Load(gameName); ok {
		connection := value.(models.XboxConnection)
		expectedID = connection.LocalDeviceID
	}
	deviceID, err := ensureLocalDeviceIdentity(root, expectedID)
	if err != nil {
		if expectedID == "" {
			return fmt.Errorf("%w: preparar identidade do destino: %v", ErrLocalDelivery, err)
		}
		if waitErr := s.waitForLocalDevice(root, expectedID, gameName); waitErr != nil {
			return waitErr
		}
		deviceID = s.currentLocalDeviceID(gameName, expectedID)
	}
	expectedID = deviceID
	entries, totalSize, err := buildLocalCopyManifest(srcDir)
	if err != nil {
		if !localDeviceMatches(root, expectedID) {
			if waitErr := s.waitForLocalDevice(root, expectedID, gameName); waitErr != nil {
				return waitErr
			}
			expectedID = s.currentLocalDeviceID(gameName, expectedID)
			entries, totalSize, err = buildLocalCopyManifest(srcDir)
		}
		if err != nil {
			return fmt.Errorf("%w: %w: %v", ErrLocalDelivery, ErrLocalSourceLost, err)
		}
	}
	if len(entries) == 0 {
		return fmt.Errorf("%w: nenhum arquivo para gravar em %s", ErrLocalDelivery, srcDir)
	}
	isFAT := localIsFATVolume(root)
	if isFAT {
		if err := fat32SizeError(entries); err != nil {
			return err
		}
	}
	var manifestChildren map[string]map[string]string
	if isFAT {
		manifestChildren = localManifestChildren(dstDir, entries)
		if err := checkFATDirectoryLimits(dstDir, manifestChildren); err != nil {
			return err
		}
	}
	if err := s.ensureFreeSpace(root, localPendingBytes(entries, totalSize, dstDir)); err != nil {
		return fmt.Errorf("%w: %v", ErrLocalDelivery, err)
	}
	orderEntryPointsLast(entries)
	// Creating the marker is what creates the game folder. Same rule as the
	// file loop: a device that went away waits for reconnection; with the
	// device present the failure is final and explained (no blind retries:
	// the old loop retried 3 times and the error persisted in every report).
	// [[pipeline-mkdir-da-pasta-do-jogo-falha-com-caminho-nao-encontrado-e-o-dispositivo-presente_2026-10-04T23-28]]
	for {
		markerErr := writeInstallInProgressMarkerFunc(dstDir, gameName)
		if markerErr == nil {
			break
		}
		if localDeviceMatches(root, expectedID) {
			return fmt.Errorf("%w: criar a pasta do jogo em %s: %s", ErrLocalDelivery, dstDir, localWriteErrorText(markerErr))
		}
		if waitErr := s.waitForLocalDevice(root, expectedID, gameName); waitErr != nil {
			return waitErr
		}
		expectedID = s.currentLocalDeviceID(gameName, expectedID)
	}
	s.App.Logf("LOCAL %s: %d arquivos (%.2f GB) -> %s", label, len(entries), float64(totalSize)/1073741824, dstDir)

	var doneBytes int64
	lastLog := time.Time{}

	updateProgress := func(addedBytes int64, currentFileIndex int) {
		doneBytes += addedBytes
		if lastLog.IsZero() || time.Since(lastLog) >= 500*time.Millisecond || doneBytes >= totalSize {
			pct := float64(0)
			if totalSize > 0 {
				pct = float64(doneBytes) / float64(totalSize) * 100
			}
			if pct > 100 {
				pct = 100
			}
			s.App.LogStatus(gameName, "Processing",
				fmt.Sprintf("Gravando e verificando... %.0f%% (%d/%d)", pct, currentFileIndex+1, len(entries)))
			lastLog = time.Now()
		}
	}

	rebuiltFolders := make(map[string]bool)
entryLoop:
	for index := 0; index < len(entries); index++ {
		entry := &entries[index]
		dst := filepath.Join(dstDir, entry.relativePath)
		transientRetries := 0
		var fileCopiedBytes int64
		for {
			if s.App.IsGameJobCancelled(gameName) {
				return app.ErrJobCancelled
			}
			matches, copyErr := localFileMatches(dst, entry)
			if copyErr == nil && matches {
				_ = os.Remove(dst + legacyLocalPartSuffix)
				_ = os.Remove(localStagingPath(root, dst))
				updateProgress(entry.size-fileCopiedBytes, index)
				break
			}
			fileCopiedBytes = 0
			if copyErr == nil {
				copyErr = copyLocalEntryFunc(entry, root, dst, func(n int64) {
					fileCopiedBytes += n
					updateProgress(n, index)
				})
			}
			if copyErr == nil {
				break
			}
			doneBytes -= fileCopiedBytes
			fileCopiedBytes = 0
			if errors.Is(copyErr, ErrFAT32FileSizeLimit) {
				return copyErr
			}
			if isFAT && isFATDirectoryFull(copyErr) {
				// Retrying the same file cannot help: the folder has no run of
				// free entries long enough, and it never will without a rewrite.
				folder := filepath.Dir(dst)
				if rebuiltFolders[folder] {
					s.App.Logf("LOCAL [%s]: pasta %s reorganizada e ainda sem entradas livres: %v", gameName, folder, copyErr)
					return fmt.Errorf("%w: gravar %s: a pasta %s continua sem espaco para nomes depois de reorganizada (%s)", ErrLocalDelivery, filepath.Base(entry.sourcePath), folder, localWriteErrorText(copyErr))
				}
				rebuiltFolders[folder] = true
				fits, rebuildErr := rebuildSaturatedFATFolder(folder, manifestChildren[folder])
				if rebuildErr != nil {
					return fmt.Errorf("%w: reorganizar a pasta %s: %v", ErrLocalDelivery, folder, rebuildErr)
				}
				if !fits {
					// Files that are not the game's still occupy the folder.
					return fmt.Errorf("%w: a pasta %s, somada aos arquivos que ja estavam nela, nao cabe no FAT32 do pendrive (jogos assim devem ser instalados no formato GOD)", ErrFAT32DirectoryLimit, folder)
				}
				restart := index
				for i := 0; i < index; i++ {
					if filepath.Dir(filepath.Join(dstDir, entries[i].relativePath)) == folder {
						restart = i
						break
					}
				}
				doneBytes = 0
				for i := 0; i < restart; i++ {
					doneBytes += entries[i].size
				}
				s.App.Logf("LOCAL [%s]: pasta FAT32 %s esgotou as entradas com espacos fragmentados; regravando a pasta a partir do arquivo %d/%d", gameName, folder, restart+1, len(entries))
				s.App.LogStatus(gameName, "Processing", "Reorganizando uma pasta grande do jogo no pendrive. Regravando os arquivos dela...")
				index = restart - 1
				continue entryLoop
			}
			if !localDeviceMatches(root, expectedID) {
				if waitErr := s.waitForLocalDevice(root, expectedID, gameName); waitErr != nil {
					return waitErr
				}
				expectedID = s.currentLocalDeviceID(gameName, expectedID)
				if _, srcErr := os.Stat(entry.sourcePath); srcErr != nil {
					return fmt.Errorf("%w: %w: %v", ErrLocalDelivery, ErrLocalSourceLost, srcErr)
				}
				transientRetries = 0
				continue
			}
			sourceHash, sourceErr := hashLocalFile(entry.sourcePath)
			if sourceErr != nil || (entry.sha256 != "" && sourceHash != entry.sha256) {
				if sourceErr == nil {
					sourceErr = fmt.Errorf("SHA-256 da origem mudou")
				}
				return fmt.Errorf("%w: %w: %v", ErrLocalDelivery, ErrLocalSourceLost, sourceErr)
			}
			if transientRetries < 3 {
				transientRetries++
				s.App.Logf("LOCAL [%s]: erro transitorio ao gravar %s (tentativa %d/3): %v", gameName, filepath.Base(entry.sourcePath), transientRetries, copyErr)
				s.App.LogStatus(gameName, "Processing", "Dispositivo respondeu novamente. Repetindo somente o arquivo interrompido...")
				time.Sleep(time.Second)
				continue
			}
			return fmt.Errorf("%w: gravar %s: %s", ErrLocalDelivery, filepath.Base(entry.sourcePath), localWriteErrorText(copyErr))
		}
	}
	_ = helpers.FlushVolumeBuffers(root)
	if err := os.Remove(filepath.Join(dstDir, installInProgressMarker)); err != nil && !os.IsNotExist(err) {
		return fmt.Errorf("%w: concluir a instalacao em %s: %v", ErrLocalDelivery, dstDir, err)
	}
	return nil
}

// installInProgressMarker sits in the destination folder from before the first
// file until the last one is flushed. Every return in between leaves it, so a
// copy that failed or was cancelled stays marked: the Electron scanner
// (localGameScannerService.ts, INSTALL_IN_PROGRESS_MARKER) does not list such a
// folder as installed nor the game as downloaded. Without it a half-written
// "<game> - <TitleID>" folder looked like a finished game by its name alone.
// The FAT rebuild keeps it: rebuildSaturatedFATFolder removes manifest files only.
const installInProgressMarker = ".xbox-companion-installing"

func writeInstallInProgressMarker(dstDir, gameName string) error {
	if err := os.MkdirAll(dstDir, 0755); err != nil {
		return err
	}
	content := fmt.Sprintf("%s\n%s\n", gameName, time.Now().Format(time.RFC3339))
	return os.WriteFile(filepath.Join(dstDir, installInProgressMarker), []byte(content), 0644)
}

// orderEntryPointsLast moves to the end the files the console uses to find a
// game: default.xex at the top of the folder (XEX) and each GOD header, the
// file next to its "<header>.data" folder. Lexical order wrote them early
// (data/ < default.xex, header < header.data), so a copy that stopped midway
// left the console a game it lists and cannot start.
//
// It also marks as direct the files behind an entry point: everything but
// default.xex when it is at the top, and the files of a "<header>.data" folder
// whose header is in the manifest. A loose content package (DLC, title update)
// has no entry point, the console sees it by its own name, so it stays staged.
// [[pipeline-jogo-xex-com-145-mil-arquivos-leva-mais-de-10-horas-para-gravar-em-pendrive-fat32_2026-10-09T19-40]]
func orderEntryPointsLast(entries []localCopyEntry) {
	dataOwners := make(map[string]bool)
	for _, entry := range entries {
		dir := strings.ToLower(filepath.Dir(entry.relativePath))
		if strings.HasSuffix(dir, ".data") {
			dataOwners[strings.TrimSuffix(dir, ".data")] = true
		}
	}
	entryPoint := make(map[string]bool, 2)
	headers := make(map[string]bool)
	xexAtTop := false
	for _, entry := range entries {
		rel := strings.ToLower(entry.relativePath)
		if rel == "default.xex" || dataOwners[rel] {
			entryPoint[entry.relativePath] = true
			headers[rel] = true
			xexAtTop = xexAtTop || rel == "default.xex"
		}
	}
	if len(entryPoint) == 0 {
		return
	}
	for i := range entries {
		dir := strings.ToLower(filepath.Dir(entries[i].relativePath))
		behindHeader := strings.HasSuffix(dir, ".data") && headers[strings.TrimSuffix(dir, ".data")]
		entries[i].direct = !entryPoint[entries[i].relativePath] && (xexAtTop || behindHeader)
	}
	sort.SliceStable(entries, func(i, j int) bool {
		return !entryPoint[entries[i].relativePath] && entryPoint[entries[j].relativePath]
	})
}

func (s *Service) copyFileLocal(src, dst, root, gameName, message string) error {
	expectedID := ""
	if value, ok := s.App.XboxConnections.Load(gameName); ok {
		expectedID = value.(models.XboxConnection).LocalDeviceID
	}
	deviceID, err := ensureLocalDeviceIdentity(root, expectedID)
	if err != nil {
		if expectedID == "" {
			return fmt.Errorf("%w: preparar identidade do destino: %v", ErrLocalDelivery, err)
		}
		if waitErr := s.waitForLocalDevice(root, expectedID, gameName); waitErr != nil {
			return waitErr
		}
		deviceID = s.currentLocalDeviceID(gameName, expectedID)
	}
	expectedID = deviceID
	st, err := os.Stat(src)
	if err != nil {
		return fmt.Errorf("%w: origem indisponivel: %v", ErrLocalDelivery, err)
	}
	entry := localCopyEntry{sourcePath: src, relativePath: filepath.Base(dst), size: st.Size(), sha256: ""}
	if err := s.ensureFreeSpace(root, entry.size); err != nil {
		return fmt.Errorf("%w: %v", ErrLocalDelivery, err)
	}
	s.App.LogStatus(gameName, "Processing", message)
	transientRetries := 0
	for {
		if s.App.IsGameJobCancelled(gameName) {
			return app.ErrJobCancelled
		}
		if matches, matchErr := localFileMatches(dst, &entry); matchErr == nil && matches {
			_ = os.Remove(dst + legacyLocalPartSuffix)
			_ = os.Remove(localStagingPath(root, dst))
			_ = helpers.FlushVolumeBuffers(root)
			return nil
		}
		if err := copyLocalEntry(&entry, root, dst, nil); err == nil {
			_ = helpers.FlushVolumeBuffers(root)
			return nil
		} else if localDeviceMatches(root, expectedID) {
			if transientRetries < 3 {
				transientRetries++
				s.App.Logf("LOCAL [%s]: erro transitorio ao gravar %s (tentativa %d/3): %v", gameName, filepath.Base(src), transientRetries, err)
				time.Sleep(time.Second)
				continue
			}
			return fmt.Errorf("%w: gravar %s: %s", ErrLocalDelivery, filepath.Base(src), localWriteErrorText(err))
		}
		if err := s.waitForLocalDevice(root, expectedID, gameName); err != nil {
			return err
		}
		expectedID = s.currentLocalDeviceID(gameName, expectedID)
		transientRetries = 0
	}
}
