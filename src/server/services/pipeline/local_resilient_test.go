package pipeline

import (
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"godsend/app"
	"godsend/infrastructure/download"
	"godsend/models"
)

func TestLikelyLocalDeviceErrorRecognizesWindowsDisconnect(t *testing.T) {
	err := errors.New("write F:\\Games\\Data0021: A device which does not exist was specified.")
	if !isLikelyLocalDeviceError(err) {
		t.Fatalf("erro real de desconexao nao foi reconhecido: %v", err)
	}
	if isLikelyLocalDeviceError(errors.New("ISO header is invalid")) {
		t.Fatal("erro de conversao nao deve ser tratado como desconexao")
	}
}

func TestLikelyLocalStorageError(t *testing.T) {
	for _, message := range []string{
		"write file: There is not enough space on the disk.",
		"open output: access is denied",
		"sync output: data error (cyclic redundancy check)",
	} {
		if !isLikelyLocalStorageError(errors.New(message)) {
			t.Fatalf("erro de armazenamento nao reconhecido: %q", message)
		}
	}
	if isLikelyLocalStorageError(errors.New("invalid ISO header")) {
		t.Fatal("erro de conteudo nao deve ser classificado como armazenamento")
	}
}

// systemResourcesMessages sao os textos do Windows para falta de memoria ou de
// recursos do sistema (1450, 1455, 8/14), em ingles e pt-BR; o primeiro e a
// linha literal do log do erro 18112. Os pt-BR com acento sao os que o Windows
// 11 pt-BR devolve ([ComponentModel.Win32Exception]::new(n).Message); as
// variantes sem acento cobrem texto ja normalizado.
// [[electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]]
var systemResourcesMessages = []string{
	`iso2god: part 39: write data: write C:\x\Data0039: Não existem recursos de sistema suficientes para concluir o serviço solicitado.`,
	`write C:\x\Data0039: Insufficient system resources exist to complete the requested service.`,
	`write C:\x\Data0039: Nao existem recursos de sistema suficientes para concluir o servico solicitado.`,
	`write C:\x\Data0039: The paging file is too small for this operation to complete.`,
	`write C:\x\Data0039: O arquivo de paginação é muito pequeno para que esta operação seja concluída.`,
	`write C:\x\Data0039: O arquivo de paginacao e muito pequeno para que esta operacao seja concluida.`,
	`write C:\x\Data0039: Not enough memory resources are available to process this command.`,
	`write C:\x\Data0039: Not enough memory resources are available to complete this operation.`,
	`write C:\x\Data0039: Não há recursos de memória disponíveis suficientes para processar este comando.`,
	`write C:\x\Data0039: Nao ha recursos de memoria disponiveis suficientes para processar este comando.`,
	`write C:\x\Data0039: Recursos de memória insuficientes disponíveis para concluir a operação.`,
	`write C:\x\Data0039: Recursos de memoria insuficientes disponiveis para concluir a operacao.`,
}

func TestSystemResourcesErrorHaltsChainAsLocalStaging(t *testing.T) {
	for _, message := range systemResourcesMessages {
		err := errors.New(message)
		if !isLikelyLocalStorageError(err) {
			t.Errorf("falta de recursos do PC nao reconhecida como armazenamento: %q", message)
		}
		if isArchiveIntegrityError(err) {
			t.Errorf("falta de recursos do PC apagaria um download integro: %q", message)
		}
		for _, phase := range []string{"convert-god", "extract-archive", "download-ia"} {
			if got := classifyLocalStorageFailure(nil, phase, err); !errors.Is(got, ErrLocalStaging) {
				t.Errorf("fase %s: esperava ErrLocalStaging, veio %v", phase, got)
			}
		}
	}
	if isSystemResourcesError(errors.New("write C:\\x\\Data0039: There is not enough space on the disk.")) {
		t.Error("disco cheio nao e falta de memoria")
	}
}

func TestCopyTreeLocalReusesGoodFilesAndRepairsInterruptedFile(t *testing.T) {
	source := filepath.Join(t.TempDir(), "source")
	rootParent := t.TempDir()
	defer os.RemoveAll(rootParent)
	root := filepath.Join(rootParent, "usb")
	destination := filepath.Join(root, "Games", "Example")
	if err := os.MkdirAll(source, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(source, "Data0000"), []byte("already-complete"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(source, "Data0001"), []byte("must-be-repaired"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(destination, 0755); err != nil {
		t.Fatal(err)
	}
	good := filepath.Join(destination, "Data0000")
	bad := filepath.Join(destination, "Data0001")
	if err := os.WriteFile(good, []byte("already-complete"), 0644); err != nil {
		t.Fatal(err)
	}
	originalTime := time.Unix(1_600_000_000, 0)
	if err := os.Chtimes(good, originalTime, originalTime); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(bad, []byte("truncated"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(bad+".xbox-companion-part", []byte("partial"), 0644); err != nil {
		t.Fatal(err)
	}

	deviceID, err := PrepareLocalDevice(root)
	if err != nil {
		t.Fatal(err)
	}
	a := app.NewApp()
	a.XboxConnections.Store("Example", models.XboxConnection{
		Mode: "local", LocalRoot: root, LocalDeviceID: deviceID,
	})
	service := &Service{App: a}
	if err := service.copyTreeLocal(source, destination, root, "Example", "GOD"); err != nil {
		t.Fatal(err)
	}

	goodStat, err := os.Stat(good)
	if err != nil {
		t.Fatal(err)
	}
	if !goodStat.ModTime().Equal(originalTime) {
		t.Fatalf("arquivo integro foi regravado: modtime=%s", goodStat.ModTime())
	}
	contents, err := os.ReadFile(bad)
	if err != nil {
		t.Fatal(err)
	}
	if string(contents) != "must-be-repaired" {
		t.Fatalf("arquivo interrompido nao foi reparado: %q", contents)
	}
	if _, err := os.Stat(bad + ".xbox-companion-part"); !os.IsNotExist(err) {
		t.Fatalf("arquivo parcial deveria ser removido; err=%v", err)
	}
}

// O temporario ao lado do destino fragmentava a pasta FAT32 ate o teto de
// 65.536 entradas (EA FC 26, pasta faces). Durante a gravacao a pasta do jogo so
// pode conter nomes finais; o temporario mora na staging do mesmo dispositivo.
func TestCopyLocalEntryKeepsTemporaryOutOfDestinationFolder(t *testing.T) {
	root := t.TempDir()
	source := filepath.Join(t.TempDir(), "face_40110_0_0_0_0_0_0_0_0_textures.rx3")
	payload := []byte("textura-com-conteudo")
	if err := os.WriteFile(source, payload, 0644); err != nil {
		t.Fatal(err)
	}
	folder := filepath.Join(root, "Games", "EA FC 26", "data", "sceneassets", "faces")
	dst := filepath.Join(folder, filepath.Base(source))
	legacy := dst + legacyLocalPartSuffix
	if err := os.MkdirAll(folder, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(legacy, []byte("sobra de versao antiga"), 0644); err != nil {
		t.Fatal(err)
	}

	partial := localStagingPath(root, dst)
	if filepath.Dir(partial) != filepath.Join(root, filepath.FromSlash(localStagingDir)) {
		t.Fatalf("temporario fora da staging do dispositivo: %s", partial)
	}
	if name := filepath.Base(partial); len(name) != len("XXXXXXXX.TMP") || name != strings.ToUpper(name) {
		t.Fatalf("temporario deveria ser um nome 8.3 maiusculo (1 entrada no FAT): %s", name)
	}

	var seenDuringWrite []string
	stagedDuringWrite := false
	entry := localCopyEntry{sourcePath: source, relativePath: filepath.Base(source), size: int64(len(payload))}
	err := copyLocalEntry(&entry, root, dst, func(int64) {
		names, readErr := os.ReadDir(folder)
		if readErr != nil {
			t.Fatal(readErr)
		}
		for _, name := range names {
			seenDuringWrite = append(seenDuringWrite, name.Name())
		}
		if _, statErr := os.Stat(partial); statErr == nil {
			stagedDuringWrite = true
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(seenDuringWrite) != 0 {
		t.Fatalf("a pasta do destino recebeu algo alem do nome final durante a gravacao: %v", seenDuringWrite)
	}
	if !stagedDuringWrite {
		t.Fatal("o temporario deveria existir na staging durante a gravacao")
	}
	if got, readErr := os.ReadFile(dst); readErr != nil || string(got) != string(payload) {
		t.Fatalf("destino gravado incorretamente: %q, err=%v", got, readErr)
	}
	names, err := os.ReadDir(folder)
	if err != nil {
		t.Fatal(err)
	}
	if len(names) != 1 || names[0].Name() != filepath.Base(dst) {
		t.Fatalf("a pasta do destino deveria conter so o nome final; sobra antiga nao foi apagada: %v", names)
	}
	if _, statErr := os.Stat(partial); !os.IsNotExist(statErr) {
		t.Fatalf("temporario deveria ter sido promovido por rename; err=%v", statErr)
	}
}

// Um temporario completo e integro deixado entre a copia e o rename (queda de
// energia, pendrive arrancado) e promovido na retomada sem regravar a origem.
func TestCopyLocalEntryPromotesValidStagedFileOnResume(t *testing.T) {
	root := t.TempDir()
	source := filepath.Join(t.TempDir(), "Data0001")
	payload := []byte("arquivo-completo-na-staging")
	if err := os.WriteFile(source, payload, 0644); err != nil {
		t.Fatal(err)
	}
	dst := filepath.Join(root, "Games", "Example", "Data0001")
	partial := localStagingPath(root, dst)
	if err := os.MkdirAll(filepath.Dir(partial), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(partial, payload, 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0755); err != nil {
		t.Fatal(err)
	}

	rewrote := false
	entry := localCopyEntry{sourcePath: source, relativePath: "Data0001", size: int64(len(payload))}
	if err := copyLocalEntry(&entry, root, dst, func(int64) { rewrote = true }); err != nil {
		t.Fatal(err)
	}
	if rewrote {
		t.Fatal("temporario integro deveria ser promovido, nao regravado")
	}
	if got, err := os.ReadFile(dst); err != nil || string(got) != string(payload) {
		t.Fatalf("destino incorreto apos promocao: %q, err=%v", got, err)
	}
	if _, err := os.Stat(partial); !os.IsNotExist(err) {
		t.Fatalf("temporario deveria ter saido da staging; err=%v", err)
	}
}

// Arquivo atras de um ponto de entrada vai direto para o nome final: sem
// entrada criada e apagada na staging, sem rename entre pastas.
// [[pipeline-jogo-xex-com-145-mil-arquivos-leva-mais-de-10-horas-para-gravar-em-pendrive-fat32_2026-10-09T19-40]]
func TestCopyLocalEntryDirectWritesFinalNameWithoutStaging(t *testing.T) {
	root := t.TempDir()
	source := filepath.Join(t.TempDir(), "face_40110_0_0_0_0_0_0_0_0_textures.rx3")
	payload := []byte("textura-com-conteudo")
	if err := os.WriteFile(source, payload, 0644); err != nil {
		t.Fatal(err)
	}
	folder := filepath.Join(root, "Games", "EA FC 26", "data", "sceneassets", "faces")
	dst := filepath.Join(folder, filepath.Base(source))
	partial := localStagingPath(root, dst)
	stagingDir := filepath.Join(root, filepath.FromSlash(localStagingDir))

	copyDirect := func() (wrote bool, problems []string) {
		entry := localCopyEntry{sourcePath: source, relativePath: filepath.Base(source), size: int64(len(payload)), direct: true}
		err := copyLocalEntry(&entry, root, dst, func(int64) {
			wrote = true
			if _, statErr := os.Stat(partial); statErr == nil {
				problems = append(problems, "temporario na staging durante a gravacao")
			}
			names, readErr := os.ReadDir(folder)
			if readErr != nil || len(names) != 1 || names[0].Name() != filepath.Base(dst) {
				problems = append(problems, fmt.Sprintf("pasta do destino durante a gravacao: %v (err=%v)", names, readErr))
			}
		})
		if err != nil {
			t.Fatal(err)
		}
		if entry.sha256 == "" {
			problems = append(problems, "SHA-256 da origem nao registrado para a retomada")
		}
		if got, readErr := os.ReadFile(dst); readErr != nil || string(got) != string(payload) {
			problems = append(problems, fmt.Sprintf("destino gravado incorretamente: %q, err=%v", got, readErr))
		}
		return wrote, problems
	}

	if _, problems := copyDirect(); len(problems) != 0 {
		t.Fatalf("primeira gravacao: %v", problems)
	}
	if _, err := os.Stat(stagingDir); !os.IsNotExist(err) {
		t.Fatalf("gravacao direta nao deveria criar a staging; err=%v", err)
	}

	// Sobra integra de versao anterior na staging: e apagada, nunca promovida
	// (o arquivo vai ser escrito no lugar), e o destino existente e reescrito.
	if err := os.MkdirAll(stagingDir, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(partial, payload, 0644); err != nil {
		t.Fatal(err)
	}
	wrote, problems := copyDirect()
	if len(problems) != 0 {
		t.Fatalf("segunda gravacao: %v", problems)
	}
	if !wrote {
		t.Fatal("gravacao direta deveria copiar a origem, nao promover a sobra da staging")
	}
	if _, err := os.Stat(partial); !os.IsNotExist(err) {
		t.Fatalf("sobra da staging deveria ter sido apagada; err=%v", err)
	}
}

// Destino com o tamanho certo e conteudo errado: o hash da retomada o recusa e o
// caminho direto o reescreve no lugar.
// [[pipeline-jogo-xex-com-145-mil-arquivos-leva-mais-de-10-horas-para-gravar-em-pendrive-fat32_2026-10-09T19-40]]
func TestCopyTreeLocalRewritesWrongDirectFileInPlace(t *testing.T) {
	service, source, root, destination := newMarkerTestCopy(t, map[string]string{
		"data/a.bin":  "certo-1234",
		"default.xex": "xex",
	})
	dst := filepath.Join(destination, "data", "a.bin")
	if err := os.MkdirAll(filepath.Dir(dst), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(dst, []byte("errad-1234"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := service.copyTreeLocal(source, destination, root, "Jogo", "XEX"); err != nil {
		t.Fatal(err)
	}
	if got, err := os.ReadFile(dst); err != nil || string(got) != "certo-1234" {
		t.Fatalf("destino errado do mesmo tamanho nao foi reescrito: %q, err=%v", got, err)
	}
	staged, err := os.ReadDir(filepath.Join(root, filepath.FromSlash(localStagingDir)))
	if err != nil && !os.IsNotExist(err) {
		t.Fatal(err)
	}
	if len(staged) != 0 {
		t.Fatalf("staging deveria terminar vazia, tem %v", staged)
	}
}

// O pendrive sai no meio de um arquivo gravado direto: a metade fica no nome
// final, o default.xex nao foi gravado e a marca continua. Com o mesmo pendrive
// de volta, a nova tentativa reescreve o arquivo no lugar e conclui.
// [[pipeline-jogo-xex-com-145-mil-arquivos-leva-mais-de-10-horas-para-gravar-em-pendrive-fat32_2026-10-09T19-40]]
func TestCopyTreeLocalResumesDirectFileCutShortByRemovedDevice(t *testing.T) {
	payload := strings.Repeat("textura-", 64)
	service, source, root, destination := newMarkerTestCopy(t, map[string]string{
		"data/faces/face_1.rx3": payload,
		"default.xex":           "xex",
	})
	half := filepath.Join(t.TempDir(), "metade")
	if err := os.WriteFile(half, []byte(payload[:len(payload)/2]), 0644); err != nil {
		t.Fatal(err)
	}
	idFile := filepath.Join(root, filepath.FromSlash(localDeviceIdentityFile))
	id, err := os.ReadFile(idFile)
	if err != nil {
		t.Fatal(err)
	}
	previousInterval, previousTimeout, original := localDevicePollInterval, localDeviceWaitTimeout, copyLocalEntryFunc
	defer func() {
		localDevicePollInterval, localDeviceWaitTimeout, copyLocalEntryFunc = previousInterval, previousTimeout, original
	}()
	localDevicePollInterval = 5 * time.Millisecond
	localDeviceWaitTimeout = 30 * time.Millisecond
	copyLocalEntryFunc = func(entry *localCopyEntry, root, dst string, onProgress func(int64)) error {
		if filepath.Base(entry.relativePath) != "face_1.rx3" {
			return original(entry, root, dst, onProgress)
		}
		if !entry.direct {
			t.Errorf("%s deveria ir direto", entry.relativePath)
		}
		cut := *entry
		cut.sourcePath = half
		err := original(&cut, root, dst, onProgress)
		if rmErr := os.Remove(idFile); rmErr != nil {
			t.Fatal(rmErr)
		}
		return err
	}

	if err := service.copyTreeLocal(source, destination, root, "Jogo", "XEX"); !errors.Is(err, ErrLocalDelivery) {
		t.Fatalf("esperava ErrLocalDelivery com o pendrive fora, veio %v", err)
	}
	dst := filepath.Join(destination, "data", "faces", "face_1.rx3")
	if got, err := os.ReadFile(dst); err != nil || string(got) != payload[:len(payload)/2] {
		t.Fatalf("a metade gravada deveria ficar no nome final (apagar so abre buraco na pasta): %d bytes, err=%v", len(got), err)
	}
	if _, err := os.Stat(filepath.Join(destination, "default.xex")); !os.IsNotExist(err) {
		t.Fatalf("default.xex nao pode existir com o jogo incompleto; err=%v", err)
	}
	if _, err := os.Stat(filepath.Join(destination, installInProgressMarker)); err != nil {
		t.Fatalf("copia interrompida tem de manter a marca: %v", err)
	}

	if err := os.WriteFile(idFile, id, 0644); err != nil {
		t.Fatal(err)
	}
	copyLocalEntryFunc = original
	if err := service.copyTreeLocal(source, destination, root, "Jogo", "XEX"); err != nil {
		t.Fatal(err)
	}
	if got, err := os.ReadFile(dst); err != nil || string(got) != payload {
		t.Fatalf("arquivo cortado nao foi reescrito na retomada: %d bytes, err=%v", len(got), err)
	}
	if got, err := os.ReadFile(filepath.Join(destination, "default.xex")); err != nil || string(got) != "xex" {
		t.Fatalf("default.xex incorreto: %q, err=%v", got, err)
	}
	if _, err := os.Stat(filepath.Join(destination, installInProgressMarker)); !os.IsNotExist(err) {
		t.Fatalf("marca deveria sumir quando a retomada conclui; err=%v", err)
	}
}

func TestLocalDeviceIdentityRejectsReplacementAtSamePath(t *testing.T) {
	root := t.TempDir()
	id, err := PrepareLocalDevice(root)
	if err != nil {
		t.Fatal(err)
	}
	marker := filepath.Join(root, filepath.FromSlash(localDeviceIdentityFile))
	if err := os.WriteFile(marker, []byte("different-device\n"), 0644); err != nil {
		t.Fatal(err)
	}
	if _, err := ensureLocalDeviceIdentity(root, id); err == nil {
		t.Fatal("esperava rejeicao do dispositivo substituto")
	}
	if err := os.RemoveAll(filepath.Join(root, ".xbox-downloader")); err != nil {
		t.Fatal(err)
	}
}

func TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice(t *testing.T) {
	parent := t.TempDir()
	root := filepath.Join(parent, "usb")
	parked := filepath.Join(parent, "original-usb")
	if err := os.MkdirAll(root, 0755); err != nil {
		t.Fatal(err)
	}
	id, err := PrepareLocalDevice(root)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(root, parked); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(root, 0755); err != nil {
		t.Fatal(err)
	}
	if _, err := PrepareLocalDevice(root); err != nil {
		t.Fatal(err)
	}

	previousInterval := localDevicePollInterval
	previousTimeout := localDeviceWaitTimeout
	localDevicePollInterval = 10 * time.Millisecond
	localDeviceWaitTimeout = 10 * time.Second
	defer func() {
		localDevicePollInterval = previousInterval
		localDeviceWaitTimeout = previousTimeout
	}()

	// No Windows o os.Open do Go abre sem FILE_SHARE_DELETE: enquanto o polling de
	// waitForLocalDevice le o marcador do substituto, o RemoveAll falha e o Rename
	// tambem. Por isso a troca repete ate concluir, e o handle segurado aqui faz a
	// 1a tentativa falhar sempre no Windows (no Linux ela passa), para que o teste
	// so passe pela repeticao. [[pipeline-teste-wait-for-local-device-intermitente-estoura-60s_2026-12-15T13-25]]
	held, err := os.Open(filepath.Join(root, filepath.FromSlash(localDeviceIdentityFile)))
	if err != nil {
		t.Fatal(err)
	}
	// Criado antes da goroutine, para a troca nao comecar antes do waitForLocalDevice.
	service := &Service{App: app.NewApp()}
	swapResult := make(chan error, 1)
	swapDone := make(chan struct{})
	t.Cleanup(func() { <-swapDone })
	go func() {
		defer close(swapDone)
		// Folga para o waitForLocalDevice ver o substituto antes da troca: com 40 ms uma
		// pausa do processo deixava a mutacao "retoma sem conferir o id" passar as vezes.
		time.Sleep(200 * time.Millisecond)
		swap := func() error {
			if err := os.RemoveAll(root); err != nil {
				return err
			}
			return os.Rename(parked, root)
		}
		swapErr := swap()
		held.Close()
		for deadline := time.Now().Add(5 * time.Second); swapErr != nil && time.Now().Before(deadline); {
			time.Sleep(10 * time.Millisecond)
			swapErr = swap()
		}
		swapResult <- swapErr
	}()

	if err := service.waitForLocalDevice(root, id, "Example"); err != nil {
		if swapErr := <-swapResult; swapErr != nil {
			t.Fatalf("a troca de pendrive do teste falhou: %v", swapErr)
		}
		t.Fatal(err)
	}
	if !localDeviceMatches(root, id) {
		t.Fatal("a retomada ocorreu antes do dispositivo original voltar")
	}
}

func TestWaitForLocalDeviceTimesOutWhenDeviceNotReconnected(t *testing.T) {
	root := filepath.Join(t.TempDir(), "nonexistent-usb")
	previousInterval := localDevicePollInterval
	previousTimeout := localDeviceWaitTimeout
	localDevicePollInterval = 5 * time.Millisecond
	localDeviceWaitTimeout = 30 * time.Millisecond
	defer func() {
		localDevicePollInterval = previousInterval
		localDeviceWaitTimeout = previousTimeout
	}()

	service := &Service{App: app.NewApp()}
	err := service.waitForLocalDevice(root, "some-id", "Example")
	if err == nil {
		t.Fatal("esperava erro por tempo esgotado")
	}
	if !errors.Is(err, ErrLocalDelivery) {
		t.Fatalf("esperava erro envolvido em ErrLocalDelivery, obteve: %v", err)
	}
}

func TestWaitForLocalDeviceTimesOutWhenWrongDeviceConnected(t *testing.T) {
	root := t.TempDir()
	if _, err := PrepareLocalDevice(root); err != nil {
		t.Fatal(err)
	}
	previousInterval := localDevicePollInterval
	previousTimeout := localDeviceWaitTimeout
	localDevicePollInterval = 5 * time.Millisecond
	localDeviceWaitTimeout = 30 * time.Millisecond
	defer func() {
		localDevicePollInterval = previousInterval
		localDeviceWaitTimeout = previousTimeout
	}()

	service := &Service{App: app.NewApp()}
	err := service.waitForLocalDevice(root, "different-expected-id", "Example")
	if err == nil {
		t.Fatal("esperava erro por tempo esgotado com dispositivo divergente")
	}
	if !errors.Is(err, ErrLocalDelivery) {
		t.Fatalf("esperava erro envolvido em ErrLocalDelivery, obteve: %v", err)
	}
}

func TestLocalTorrentScratchIsPreservedUntilInstallReady(t *testing.T) {
	a := app.NewApp()
	a.TempDir = t.TempDir()
	gameName := "Example"
	torrentDir := filepath.Join(a.TempDir, "Example_torrent")
	if err := os.MkdirAll(torrentDir, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(torrentDir, "source.zip"), []byte("complete"), 0644); err != nil {
		t.Fatal(err)
	}
	connection := models.XboxConnection{Mode: "local", LocalRoot: t.TempDir()}
	a.XboxConnections.Store(gameName, connection)
	service := &Service{App: a}

	service.cleanupGameScratch(gameName)
	if _, err := os.Stat(torrentDir); err != nil {
		t.Fatalf("torrent local deveria ser preservado para retomada: %v", err)
	}
	service.cleanupTorrentScratchAfterRun(gameName, torrentDir, &connection)
	if _, err := os.Stat(torrentDir); err != nil {
		t.Fatalf("torrent nao deveria ser removido antes de Ready: %v", err)
	}

	a.JobQueue.Store(gameName, models.GameStatus{State: "Ready"})
	service.cleanupTorrentScratchAfterRun(gameName, torrentDir, &connection)
	if _, err := os.Stat(torrentDir); !os.IsNotExist(err) {
		t.Fatalf("torrent deveria ser removido apos sucesso; err=%v", err)
	}
}

func TestLocalStageScratchIsPreservedUntilInstallReady(t *testing.T) {
	a := app.NewApp()
	service := &Service{App: a}
	gameName := "Stage Example"
	root := t.TempDir()
	stage := filepath.Join(root, "Stage Example_ext")
	if err := os.MkdirAll(stage, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(stage, "file.bin"), []byte("data"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(stageCheckpointPath(stage), []byte("checkpoint"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(stageSourceMarkerPath(stage), []byte("source"), 0644); err != nil {
		t.Fatal(err)
	}
	connection := &models.XboxConnection{Mode: "local", LocalRoot: root}
	a.JobQueue.Store(gameName, models.GameStatus{State: "Error"})
	service.cleanupStageAfterRun(gameName, stage, connection)
	if _, err := os.Stat(stage); err != nil {
		t.Fatalf("stage nao deveria ser removido antes de Ready: %v", err)
	}
	a.JobQueue.Store(gameName, models.GameStatus{State: "Ready"})
	service.cleanupStageAfterRun(gameName, stage, connection)
	for _, path := range []string{stage, stageCheckpointPath(stage), stageSourceMarkerPath(stage)} {
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatalf("artefato deveria ser removido depois de Ready: %s (%v)", path, err)
		}
	}
}

func TestOptimizedStreamingLocalCopyAndManifest(t *testing.T) {
	srcDir := filepath.Join(t.TempDir(), "src_game")
	if err := os.MkdirAll(filepath.Join(srcDir, "sub"), 0755); err != nil {
		t.Fatal(err)
	}
	f1 := filepath.Join(srcDir, "Data0000")
	f2 := filepath.Join(srcDir, "sub", "default.xex")
	if err := os.WriteFile(f1, []byte("large-test-data-block-123456789"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(f2, []byte("xex-header-bytes-987654321"), 0644); err != nil {
		t.Fatal(err)
	}

	entries, totalSize, err := buildLocalCopyManifest(srcDir)
	if err != nil {
		t.Fatalf("buildLocalCopyManifest falhou: %v", err)
	}
	if len(entries) != 2 {
		t.Fatalf("esperava 2 entradas, obteve %d", len(entries))
	}
	if totalSize != int64(len("large-test-data-block-123456789")+len("xex-header-bytes-987654321")) {
		t.Fatalf("totalSize incorreto: %d", totalSize)
	}
	for _, entry := range entries {
		if entry.sha256 != "" {
			t.Fatalf("manifesto deveria conter sha256 lazy (vazio) para evitar pre-leitura: %q", entry.sha256)
		}
	}

	destRoot := t.TempDir()
	deviceID, err := PrepareLocalDevice(destRoot)
	if err != nil {
		t.Fatal(err)
	}
	a := app.NewApp()
	a.XboxConnections.Store("StreamTest", models.XboxConnection{
		Mode: "local", LocalRoot: destRoot, LocalDeviceID: deviceID,
	})
	svc := &Service{App: a}
	targetDir := filepath.Join(destRoot, "Games", "StreamTest")
	if err := svc.copyTreeLocal(srcDir, targetDir, destRoot, "StreamTest", "GOD"); err != nil {
		t.Fatalf("copyTreeLocal falhou: %v", err)
	}

	out1, err := os.ReadFile(filepath.Join(targetDir, "Data0000"))
	if err != nil || string(out1) != "large-test-data-block-123456789" {
		t.Fatalf("arquivo Data0000 gravado incorretamente: %s, err: %v", out1, err)
	}
	out2, err := os.ReadFile(filepath.Join(targetDir, "sub", "default.xex"))
	if err != nil || string(out2) != "xex-header-bytes-987654321" {
		t.Fatalf("arquivo default.xex gravado incorretamente: %s, err: %v", out2, err)
	}

	// Test copyFileLocal
	singleSrc := filepath.Join(srcDir, "single.bin")
	if err := os.WriteFile(singleSrc, []byte("single-file-content"), 0644); err != nil {
		t.Fatal(err)
	}
	singleDst := filepath.Join(destRoot, "Content", "0000000000000000", "12345678", "00000002", "single.bin")
	if err := svc.copyFileLocal(singleSrc, singleDst, destRoot, "StreamTest", "Gravando..."); err != nil {
		t.Fatalf("copyFileLocal falhou: %v", err)
	}
	singleOut, err := os.ReadFile(singleDst)
	if err != nil || string(singleOut) != "single-file-content" {
		t.Fatalf("single.bin gravado incorretamente: %s, err: %v", singleOut, err)
	}
}

// Um socket abortado no Windows produz "The specified network name is no longer
// available.", que casa a lista de fragmentos de armazenamento. Antes disso ser
// filtrado, uma queda de conexao com o provedor virava ErrLocalDelivery e
// abortava a cadeia inteira de fallback em vez de cair no proximo provedor.
// Guarda do proprio discriminador. Testar a interface net.Error em vez destes
// tipos concretos passaria despercebido aqui e desligaria a classificacao de
// armazenamento inteira: no Windows syscall.Errno declara Timeout/Temporary,
// entao um *os.PathError de disco cheio TAMBEM satisfaz net.Error.
func TestIsNetworkErrorSeparatesDiskFromSocket(t *testing.T) {
	diskFull := fmt.Errorf("write at +1024: %w",
		&os.PathError{Op: "write", Path: "X", Err: syscall.Errno(112)})
	if isNetworkError(diskFull) {
		t.Fatalf("erro de disco foi tratado como erro de rede: %v", diskFull)
	}

	socket := fmt.Errorf("read after 512 bytes: %w",
		&net.OpError{Op: "read", Net: "tcp", Err: os.NewSyscallError("wsarecv", syscall.Errno(64))})
	if !isNetworkError(socket) {
		t.Fatalf("erro de socket nao foi reconhecido como rede: %v", socket)
	}
}

// O disco cheio real chega como *os.PathError vindo de out.WriteAt
// (`ia.go`: "write at +%d: %w"), nao como um errors.New de texto solto. Se o
// filtro de rede for largo demais, este erro deixa de interromper o job e a
// cadeia baixa mais gigabytes no mesmo disco cheio, sem telemetria.
func TestClassifyLocalStorageFailureStillHaltsOnRealDiskError(t *testing.T) {
	connection := &models.XboxConnection{Mode: "local"}
	diskFull := fmt.Errorf("write at +1024: %w", &os.PathError{
		Op:   "write",
		Path: "X",
		Err:  errors.New("There is not enough space on the disk."),
	})

	got := classifyLocalStorageFailure(connection, "download-http", diskFull)
	if !isLocalStorageHalt(got) {
		t.Fatalf("disco cheio real deixou de interromper o job: %v", got)
	}
	if !errors.Is(got, ErrLocalStaging) {
		t.Fatalf("disco cheio na fase de download deve apontar o disco do PC: %v", got)
	}
	// %v achatava o erro original em texto e deixava errors.Is cego para
	// qualquer sentinela abaixo — um cancelamento que carregasse uma palavra de
	// disco seria engolido como falha de armazenamento.
	var pathErr *os.PathError
	if !errors.As(got, &pathErr) {
		t.Fatalf("o erro original foi achatado em texto e deixou de ser inspecionavel: %v", got)
	}
}

func TestClassifyLocalStorageFailureIgnoresNetworkErrors(t *testing.T) {
	connection := &models.XboxConnection{Mode: "local"}
	netErr := &net.OpError{
		Op:  "read",
		Net: "tcp",
		Err: os.NewSyscallError("wsarecv", errors.New("The specified network name is no longer available.")),
	}
	wrapped := fmt.Errorf("read after 1024 bytes: %w", netErr)

	if !isLikelyLocalStorageError(wrapped) {
		t.Fatal("premissa do teste mudou: o texto deixou de casar a lista de fragmentos")
	}
	got := classifyLocalStorageFailure(connection, "download-http", wrapped)
	if errors.Is(got, ErrLocalDelivery) {
		t.Fatalf("erro de rede foi classificado como falha de dispositivo local: %v", got)
	}
	if got != wrapped {
		t.Fatalf("erro de rede deve passar intacto para o proximo provedor, veio: %v", got)
	}
}

// Nenhuma das fases de download/extracao/conversao grava no destino: todas
// rodam no TempDir do PC (outputRoot devolve s.App.TempDir para todas elas, e a
// conversao GOD e a que mais consome disco). A cadeia continua parando — outro
// provedor tambem nao cabe no mesmo disco — mas a mensagem tem de apontar o
// disco certo, em vez de mandar conferir o pendrive.
func TestClassifyLocalStorageFailureSeparatesStagingFromDevice(t *testing.T) {
	connection := &models.XboxConnection{Mode: "local"}
	full := errors.New("espaco insuficiente no armazenamento temporario C:\\")

	for _, phase := range []string{"download-http", "extract-archive", "extract-iso", "convert-god"} {
		staging := classifyLocalStorageFailure(connection, phase, full)
		if !isLocalStorageHalt(staging) {
			t.Fatalf("fase %s: falha de armazenamento ainda deve interromper o job", phase)
		}
		if !errors.Is(staging, ErrLocalStaging) {
			t.Fatalf("fase %s roda no disco do PC e deve ser marcada como staging: %v", phase, staging)
		}
		if errors.Is(staging, ErrLocalDelivery) {
			t.Fatalf("fase %s nao tocou o dispositivo do usuario: %v", phase, staging)
		}
	}

	delivery := classifyLocalStorageFailure(connection, "install-local", full)
	if !errors.Is(delivery, ErrLocalDelivery) {
		t.Fatal("falha de gravacao no destino deve continuar sendo ErrLocalDelivery")
	}
	if errors.Is(delivery, ErrLocalStaging) {
		t.Fatalf("falha no destino nao deve ser marcada como staging do PC: %v", delivery)
	}
}

// classifyLocalStorageFailure re-embrulhava com %v, achatando o erro original
// em texto e deixando errors.Is cego para qualquer sentinela abaixo dele. Hoje
// ErrJobCancelled nao casa nenhum fragmento de armazenamento, mas basta uma
// mensagem carregar "acesso negado" para o cancelamento do usuario ser relatado
// como disco cheio — e fallback.go decide pelo errors.Is, nao pelo texto.
func TestClassifyLocalStorageFailureKeepsSentinelsDetectable(t *testing.T) {
	connection := &models.XboxConnection{Mode: "local"}
	cancelled := fmt.Errorf("acesso negado ao encerrar a tarefa: %w", app.ErrJobCancelled)

	got := classifyLocalStorageFailure(connection, "download-http", cancelled)
	if !errors.Is(got, app.ErrJobCancelled) {
		t.Fatalf("sentinela abaixo da classificacao foi achatada em texto: %v", got)
	}
}

// O disco de trabalho e o mesmo nos dois modos. Em modo FTP o disco cheio caia
// no recordError e a cadeia seguia para ia e minerva, enchendo o mesmo disco
// mais duas vezes antes de falhar igual; so o modo local parava. Nenhum dos dois
// comportamentos foi decidido de proposito.
func TestClassifyLocalStorageFailureHaltsInEveryMode(t *testing.T) {
	full := errors.New("there is not enough space on the disk")

	for _, connection := range []*models.XboxConnection{
		{Mode: "ftp"},
		{Mode: "local"},
		nil,
	} {
		mode := "nil"
		if connection != nil {
			mode = connection.Mode
		}
		got := classifyLocalStorageFailure(connection, "download-http", full)
		if !isLocalStorageHalt(got) {
			t.Fatalf("modo %s: disco cheio do PC deve interromper a cadeia, veio: %v", mode, got)
		}
		// Em modo FTP nao existe dispositivo local para culpar.
		if errors.Is(got, ErrLocalDelivery) {
			t.Fatalf("modo %s: falha no disco do PC nao pode virar falha de dispositivo: %v", mode, got)
		}
	}
}

func TestCorruptArchiveExtractionInvalidatesRetainedDownloadOnce(t *testing.T) {
	a := app.NewApp()
	service := &Service{App: a, Download: &download.Service{App: a}}
	archive := filepath.Join(t.TempDir(), ".source_hf.rar")
	for _, path := range []string{archive, archive + app.DownloadCompleteSuffix, archive + app.DownloadResumeSuffix} {
		if err := os.WriteFile(path, []byte("stale"), 0644); err != nil {
			t.Fatal(err)
		}
	}

	err := service.invalidateDownloadedArchiveOnCorruptExtract("Lego Batman 1", archive, "huggingface", errors.New("rardecode: bad file checksum"))
	if err == nil || !strings.Contains(err.Error(), "baixar novamente") {
		t.Fatalf("erro deveria orientar novo download: %v", err)
	}
	for _, path := range []string{archive, archive + app.DownloadCompleteSuffix, archive + app.DownloadResumeSuffix} {
		if _, statErr := os.Stat(path); !os.IsNotExist(statErr) {
			t.Fatalf("artefato invalido deveria ser removido: %s (%v)", path, statErr)
		}
	}
	if _, statErr := os.Stat(corruptArchiveRedownloadMarkerPath(archive)); statErr != nil {
		t.Fatalf("marcador de rebaixada deveria ficar para limitar a uma tentativa: %v", statErr)
	}

	for _, path := range []string{archive, archive + app.DownloadCompleteSuffix, archive + app.DownloadResumeSuffix} {
		if err := os.WriteFile(path, []byte("stale-again"), 0644); err != nil {
			t.Fatal(err)
		}
	}
	err = service.invalidateDownloadedArchiveOnCorruptExtract("Lego Batman 1", archive, "huggingface", errors.New("not a valid 7-zip file"))
	if err == nil || !strings.Contains(err.Error(), "continua invalido") {
		t.Fatalf("segunda corrupcao deveria culpar a origem: %v", err)
	}
	if _, statErr := os.Stat(archive); !os.IsNotExist(statErr) {
		t.Fatalf("arquivo repetidamente invalido tambem deve ser removido; err=%v", statErr)
	}
	clearCorruptArchiveRedownloadMarker(archive)
	if _, statErr := os.Stat(corruptArchiveRedownloadMarkerPath(archive)); !os.IsNotExist(statErr) {
		t.Fatalf("marcador deveria ser limpo apos extracao bem-sucedida; err=%v", statErr)
	}
}

func TestStorageExtractionFailureDoesNotInvalidateRetainedDownload(t *testing.T) {
	a := app.NewApp()
	service := &Service{App: a, Download: &download.Service{App: a}}
	archive := filepath.Join(t.TempDir(), ".source.zip")
	for _, path := range []string{archive, archive + app.DownloadCompleteSuffix, archive + app.DownloadResumeSuffix} {
		if err := os.WriteFile(path, []byte("keep"), 0644); err != nil {
			t.Fatal(err)
		}
	}
	diskErr := errors.New("write file: there is not enough space on the disk")
	if got := service.invalidateDownloadedArchiveOnCorruptExtract("Example", archive, "internet archive", diskErr); got != diskErr {
		t.Fatalf("erro de armazenamento deve passar intacto: %v", got)
	}
	for _, path := range []string{archive, archive + app.DownloadCompleteSuffix, archive + app.DownloadResumeSuffix} {
		if _, statErr := os.Stat(path); statErr != nil {
			t.Fatalf("erro local nao deve invalidar arquivo retido: %s (%v)", path, statErr)
		}
	}
}

func TestResolveLocalSourceArchivePrefersActiveReadyDir(t *testing.T) {
	a := app.NewApp()
	a.ToolsDir = t.TempDir()
	a.ReadyDir = filepath.Join(t.TempDir(), "roomy-ready")
	service := &Service{App: a}

	safeName := "Army_of_Two"
	gameDir := filepath.Join(a.GetReadyDir(), safeName)
	if err := os.MkdirAll(gameDir, 0755); err != nil {
		t.Fatal(err)
	}

	// Case 1: Active gameDir on roomiest volume has the file
	activeFile := filepath.Join(gameDir, ".source_hf.rar")
	if err := os.WriteFile(activeFile, []byte("active-content"), 0644); err != nil {
		t.Fatal(err)
	}
	resolved := service.resolveLocalSourceArchive(gameDir, safeName, ".source_hf.rar")
	if resolved != activeFile {
		t.Fatalf("expected active file %s, got %s", activeFile, resolved)
	}

	// Case 2: Active file absent, legacy file present in ToolsDir/Ready
	legacyDir := filepath.Join(a.ToolsDir, "Ready", safeName)
	if err := os.MkdirAll(legacyDir, 0755); err != nil {
		t.Fatal(err)
	}
	legacyFile := filepath.Join(legacyDir, ".source_hf.rar")
	_ = os.Remove(activeFile)
	if err := os.WriteFile(legacyFile, []byte("legacy-content"), 0644); err != nil {
		t.Fatal(err)
	}
	resolvedLegacy := service.resolveLocalSourceArchive(gameDir, safeName, ".source_hf.rar")
	if resolvedLegacy != legacyFile {
		t.Fatalf("expected legacy file %s, got %s", legacyFile, resolvedLegacy)
	}

	// Case 3: Neither exists -> returns target path in active gameDir
	_ = os.Remove(legacyFile)
	resolvedNew := service.resolveLocalSourceArchive(gameDir, safeName, ".source_hf.rar")
	if resolvedNew != activeFile {
		t.Fatalf("expected new download target %s, got %s", activeFile, resolvedNew)
	}
}

// A correcao do cache corrompido depende de duas classificacoes que nunca podem
// se sobrepor. Um erro de integridade classificado como falha de armazenamento
// vira halt de dispositivo e o arquivo ruim fica no cache para sempre; um erro
// de armazenamento classificado como integridade apaga um download bom de
// varios GB por causa de disco cheio. As mensagens abaixo sao as que a
// telemetria realmente trouxe.
func TestExtractionErrorClassificationsDoNotOverlap(t *testing.T) {
	corrupt := []string{
		"rardecode: bad file checksum",                // Lego Batman 1 / Incredible Hulk
		"not a valid 7-zip file",                      // GTA 5
		"zip: checksum error",                         // archive/zip, caminho do ROM
		"arquivo extraido incompleto: 10 de 20 bytes", // verificacao pos-extracao
	}
	for _, message := range corrupt {
		err := errors.New(message)
		if !isArchiveIntegrityError(err) {
			t.Errorf("deveria pedir novo download: %q", message)
		}
		if isLikelyLocalStorageError(err) {
			t.Errorf("integridade classificada como armazenamento interrompe a cadeia e preserva o arquivo ruim: %q", message)
		}
	}

	storage := []string{
		"write file: there is not enough space on the disk",
		"data error (cyclic redundancy check)",
		"open F:/Games: access is denied",
		"read-only file system",
		"espaco insuficiente no armazenamento temporario",
	}
	storage = append(storage, systemResourcesMessages...)
	for _, message := range storage {
		err := errors.New(message)
		if !isLikelyLocalStorageError(err) {
			t.Errorf("deveria ser tratado como falha de armazenamento: %q", message)
		}
		if isArchiveIntegrityError(err) {
			t.Errorf("erro de armazenamento apagaria um download integro: %q", message)
		}
	}
}
