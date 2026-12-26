package pipeline

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"godsend/app"
	"godsend/infrastructure/download"
	"godsend/models"
	cacheService "godsend/services/cache"
)

func setupSpyPipeline(t *testing.T, gameNames ...string) (*app.App, *Service, *atomic.Int32) {
	t.Helper()
	var requests atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		w.WriteHeader(http.StatusNotFound)
	}))
	t.Cleanup(srv.Close)

	a := app.NewApp()
	a.ToolsDir = t.TempDir()
	a.TempDir = t.TempDir()
	a.ReadyDir = t.TempDir()
	a.QueueDir = t.TempDir()
	a.DownloadHTTPClient = srv.Client()

	for _, name := range gameNames {
		a.IAGameCache["hf_xbox360"] = append(a.IAGameCache["hf_xbox360"], name)
		a.GameEntryMap["hf_xbox360\x00"+strings.ToLower(name)] = models.IAGameEntry{
			CollectionID: "huggingface",
			FileName:     srv.URL + "/" + strings.ReplaceAll(name, " ", "_") + ".7z",
		}
	}

	svc := &Service{
		App:         a,
		Download:    &download.Service{App: a},
		HuggingFace: &cacheService.HuggingFaceService{App: a},
	}
	return a, svc, &requests
}

func waitForJobState(t *testing.T, a *app.App, game, wantState string, timeout time.Duration) models.GameStatus {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if v, ok := a.JobQueue.Load(game); ok {
			gs := v.(models.GameStatus)
			if gs.State == wantState {
				return gs
			}
		}
		time.Sleep(5 * time.Millisecond)
	}
	var got models.GameStatus
	if v, ok := a.JobQueue.Load(game); ok {
		got = v.(models.GameStatus)
	}
	t.Fatalf("timeout aguardando estado %q para %q (atual: %+v)", wantState, game, got)
	return got
}

// [[pipeline-fila-baixa-o-jogo-inteiro-sem-conferir-se-o-destino-esta-ligado_2026-12-23T13-36]]
// Destino local desconectado antes do download pausa a tarefa sem fazer nenhuma
// requisicao aos provedores e retoma automaticamente quando o original volta.
func TestFallbackPausesWhenLocalDestinationDisconnectedWithoutProviderRequests(t *testing.T) {
	prevInterval := localDevicePollInterval
	localDevicePollInterval = 10 * time.Millisecond
	defer func() { localDevicePollInterval = prevInterval }()

	game := "Far Cry 4"
	a, svc, requests := setupSpyPipeline(t, game)

	parent := t.TempDir()
	usbRoot := filepath.Join(parent, "usb")
	parked := filepath.Join(parent, "usb-parked")
	if err := os.MkdirAll(usbRoot, 0755); err != nil {
		t.Fatal(err)
	}
	deviceID, err := PrepareLocalDevice(usbRoot)
	if err != nil {
		t.Fatal(err)
	}
	// Simula pendrive desconectado antes de o jogo comecar.
	if err := os.Rename(usbRoot, parked); err != nil {
		t.Fatal(err)
	}

	a.XboxConnections.Store(game, models.XboxConnection{
		GameName:      game,
		Platform:      "xbox360",
		Mode:          "local",
		LocalRoot:     usbRoot,
		LocalDeviceID: deviceID,
	})

	done := make(chan struct{})
	go func() {
		defer close(done)
		svc.ProcessGameWithFallback(game, "xbox360", []string{"huggingface"})
	}()

	gs := waitForJobState(t, a, game, "Paused", 2*time.Second)
	if !strings.Contains(gs.Message, "Conecte o pendrive/HD escolhido") {
		t.Fatalf("mensagem de pausa inesperada: %q", gs.Message)
	}

	// Espera varios ciclos de polling para garantir que nenhum download disparou.
	time.Sleep(80 * time.Millisecond)
	if n := requests.Load(); n != 0 {
		t.Fatalf("esperava 0 requisicoes ao provedor com destino desconectado, houve %d", n)
	}

	// Reconecta o mesmo dispositivo: o pipeline deve sair da pausa sozinho.
	if err := os.Rename(parked, usbRoot); err != nil {
		t.Fatal(err)
	}

	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("pipeline nao retomou apos reconectar o dispositivo original")
	}

	if n := requests.Load(); n == 0 {
		t.Fatal("esperava que o download iniciasse apos reconectar o dispositivo original")
	}
}

// [[pipeline-fila-baixa-o-jogo-inteiro-sem-conferir-se-o-destino-esta-ligado_2026-12-23T13-36]]
// Destino trocado ou formatado (pasta existe, mas sem o identificador esperado)
// pausa antes do download sem chamar provedores e retoma ao adotar o dispositivo.
func TestFallbackPausesWhenLocalDestinationMismatchedAndResumesOnAdopt(t *testing.T) {
	prevInterval := localDevicePollInterval
	localDevicePollInterval = 10 * time.Millisecond
	defer func() { localDevicePollInterval = prevInterval }()

	game := "Halo Combat Evolved Anniversary"
	a, svc, requests := setupSpyPipeline(t, game)

	usbRoot := t.TempDir()
	// Simula pendrive formatado ou outro pendrive na mesma letra (sem marcador esperado).
	if _, err := PrepareLocalDevice(usbRoot); err != nil {
		t.Fatal(err)
	}

	a.XboxConnections.Store(game, models.XboxConnection{
		GameName:      game,
		Platform:      "xbox360",
		Mode:          "local",
		LocalRoot:     usbRoot,
		LocalDeviceID: "id-do-pendrive-antigo-antes-da-troca",
	})

	done := make(chan struct{})
	go func() {
		defer close(done)
		svc.ProcessGameWithFallback(game, "xbox360", []string{"huggingface"})
	}()

	gs := waitForJobState(t, a, game, "Paused", 2*time.Second)
	if !strings.Contains(gs.Message, "Usar este dispositivo") {
		t.Fatalf("mensagem de dispositivo divergente deveria orientar a usar o dispositivo: %q", gs.Message)
	}
	if state := InspectLocalDestination(usbRoot, "id-do-pendrive-antigo-antes-da-troca"); state != LocalDestinationMismatch {
		t.Fatalf("esperava LocalDestinationMismatch, obteve %q", state)
	}

	time.Sleep(80 * time.Millisecond)
	if n := requests.Load(); n != 0 {
		t.Fatalf("esperava 0 requisicoes ao provedor com dispositivo trocado, houve %d", n)
	}

	// Adota o dispositivo atual (como faz /queue/adopt-device).
	newID, err := PrepareLocalDevice(usbRoot)
	if err != nil {
		t.Fatal(err)
	}
	a.XboxConnections.Store(game, models.XboxConnection{
		GameName:      game,
		Platform:      "xbox360",
		Mode:          "local",
		LocalRoot:     usbRoot,
		LocalDeviceID: newID,
	})
	a.NotifyLocalDeviceChange()

	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("pipeline nao retomou apos adocao do dispositivo atual")
	}

	if n := requests.Load(); n == 0 {
		t.Fatal("esperava que o download iniciasse apos adocao do dispositivo atual")
	}
}

// [[pipeline-fila-baixa-o-jogo-inteiro-sem-conferir-se-o-destino-esta-ligado_2026-12-23T13-36]]
// Com varios jogos na fila e o pendrive desligado, nem o primeiro nem o proximo
// jogo baixam — mesmo se o primeiro for removido enquanto pausado.
func TestQueuedNextGameDoesNotDownloadWhenPendriveDisconnected(t *testing.T) {
	prevInterval := localDevicePollInterval
	localDevicePollInterval = 10 * time.Millisecond
	defer func() { localDevicePollInterval = prevInterval }()

	game1 := "Kingdoms of Amalur"
	game2 := "Marvel Ultimate Alliance 2"
	a, svc, requests := setupSpyPipeline(t, game1, game2)

	missingRoot := filepath.Join(t.TempDir(), "pendrive-desligado")
	for _, g := range []string{game1, game2} {
		a.XboxConnections.Store(g, models.XboxConnection{
			GameName:      g,
			Platform:      "xbox360",
			Mode:          "local",
			LocalRoot:     missingRoot,
			LocalDeviceID: "id-esperado",
		})
	}

	done1 := make(chan struct{})
	done2 := make(chan struct{})

	tok1 := a.RegisterGameJob(game1)
	go func() {
		defer close(done1)
		if !a.AcquireGameJob(game1, tok1) {
			return
		}
		defer a.ReleaseGameJob(game1, tok1)
		svc.ProcessGameWithFallback(game1, "xbox360", []string{"huggingface"})
	}()

	// Garante que game1 entrou na pista e pausou antes de game2 adquirir.
	waitForJobState(t, a, game1, "Paused", 2*time.Second)

	tok2 := a.RegisterGameJob(game2)
	go func() {
		defer close(done2)
		if !a.AcquireGameJob(game2, tok2) {
			return
		}
		defer a.ReleaseGameJob(game2, tok2)
		svc.ProcessGameWithFallback(game2, "xbox360", []string{"huggingface"})
	}()

	time.Sleep(80 * time.Millisecond)
	if n := requests.Load(); n != 0 {
		t.Fatalf("esperava 0 requisicoes com fila pausada, houve %d", n)
	}
	if v, ok := a.JobQueue.Load(game2); !ok || v.(models.GameStatus).State != "Queued" {
		t.Fatalf("esperava %q ainda em Queued enquanto %q esta pausado, obteve %+v", game2, game1, v)
	}

	// Remove game1: game2 assume a pista, mas tambem pausa sem baixar nada.
	a.CancelGameJob(game1)
	a.SuppressedJobs.Store(game1, struct{}{})
	select {
	case <-done1:
	case <-time.After(2 * time.Second):
		t.Fatal("game1 nao encerrou imediatamente ao ser cancelado")
	}

	waitForJobState(t, a, game2, "Paused", 2*time.Second)
	time.Sleep(80 * time.Millisecond)
	if n := requests.Load(); n != 0 {
		t.Fatalf("esperava 0 requisicoes para o proximo jogo com pendrive desligado, houve %d", n)
	}

	a.CancelGameJob(game2)
	a.SuppressedJobs.Store(game2, struct{}{})
	select {
	case <-done2:
	case <-time.After(2 * time.Second):
		t.Fatal("game2 nao encerrou imediatamente ao ser cancelado")
	}
}

// Pipelines diretos (fora do fallback) tambem conferem o destino antes de baixar.
func TestDirectPipelinesPauseBeforeDownloadWhenDestinationMissing(t *testing.T) {
	prevInterval := localDevicePollInterval
	localDevicePollInterval = 10 * time.Millisecond
	defer func() { localDevicePollInterval = prevInterval }()

	game := "Direct HF Game"
	a, svc, requests := setupSpyPipeline(t, game)
	missingRoot := filepath.Join(t.TempDir(), "absent")
	a.XboxConnections.Store(game, models.XboxConnection{
		GameName:      game,
		Platform:      "xbox360",
		Mode:          "local",
		LocalRoot:     missingRoot,
		LocalDeviceID: "id-esperado",
	})

	errCh := make(chan error, 1)
	go func() {
		errCh <- svc.ProcessHuggingFaceGameWithErr(game, a.GameEntryMap["hf_xbox360\x00"+strings.ToLower(game)].FileName)
	}()

	waitForJobState(t, a, game, "Paused", 2*time.Second)
	time.Sleep(50 * time.Millisecond)
	if n := requests.Load(); n != 0 {
		t.Fatalf("pipeline direto disparou %d requisicoes com destino ausente", n)
	}

	a.CancelGameJob(game)
	a.SuppressedJobs.Store(game, struct{}{})
	select {
	case err := <-errCh:
		if !errors.Is(err, app.ErrJobCancelled) {
			t.Fatalf("esperava ErrJobCancelled ao cancelar pausado, obteve %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("pipeline direto nao respondeu ao cancelamento")
	}
}

func TestLocalDestinationPausedMessagesAreLaymanFriendly(t *testing.T) {
	roots := []string{`D:\`, `E:\Jogos`, `/mnt/usb`}
	states := []LocalDestinationState{LocalDestinationDisconnected, LocalDestinationMismatch}
	for _, root := range roots {
		for _, st := range states {
			msg := localDestinationPausedMessage(root, st)
			if strings.Contains(msg, `\`) || strings.Contains(msg, "/mnt/") {
				t.Fatalf("mensagem de pausa vazou caminho cru (%q): %q", root, msg)
			}
			if got := app.FormatErrorForUser(msg); got != msg {
				t.Fatalf("FormatErrorForUser alterou mensagem de pausa (%s, %s):\norig: %q\n got: %q", root, st, msg, got)
			}
		}
	}
}
