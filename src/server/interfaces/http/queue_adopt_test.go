package http

import (
	"encoding/json"
	stdhttp "net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"testing"
	"time"

	"godsend/app"
	"godsend/models"
	"godsend/services/local"
	"godsend/services/pipeline"
)

func TestHandleQueueReportsPausedReasonAndLocalRoot(t *testing.T) {
	a := app.NewApp()
	a.ToolsDir = t.TempDir()
	a.TempDir = t.TempDir()
	a.SetupPaths()
	t.Cleanup(func() { a.ReleaseHomeLock() })

	deps := &Deps{
		App:      a,
		Pipeline: &pipeline.Service{App: a},
		Local:    &local.Service{App: a},
	}

	missingRoot := filepath.Join(t.TempDir(), "usb-ausente")
	mismatchRoot := t.TempDir()
	if _, err := pipeline.PrepareLocalDevice(mismatchRoot); err != nil {
		t.Fatal(err)
	}

	a.XboxConnections.Store("Jogo Desconectado", models.XboxConnection{
		GameName:      "Jogo Desconectado",
		Mode:          "local",
		LocalRoot:     missingRoot,
		LocalDeviceID: "id-esperado",
	})
	a.JobQueue.Store("Jogo Desconectado", models.GameStatus{
		State:   "Paused",
		Message: "Conecte o pendrive/HD escolhido para continuar.",
	})

	a.XboxConnections.Store("Jogo Trocado", models.XboxConnection{
		GameName:      "Jogo Trocado",
		Mode:          "local",
		LocalRoot:     mismatchRoot,
		LocalDeviceID: "id-antigo-diferente",
	})
	a.JobQueue.Store("Jogo Trocado", models.GameStatus{
		State:   "Paused",
		Message: "Outro pendrive conectado.",
	})

	req := httptest.NewRequest(stdhttp.MethodGet, "/queue", nil)
	rr := httptest.NewRecorder()
	deps.wrap(deps.handleQueue).ServeHTTP(rr, req)

	if rr.Code != stdhttp.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rr.Code, rr.Body.String())
	}

	var entries []struct {
		Game         string `json:"game"`
		State        string `json:"state"`
		PausedReason string `json:"paused_reason"`
		LocalRoot    string `json:"local_root"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &entries); err != nil {
		t.Fatal(err)
	}

	byGame := make(map[string]struct{ reason, root string })
	for _, e := range entries {
		byGame[e.Game] = struct{ reason, root string }{e.PausedReason, e.LocalRoot}
	}
	if got := byGame["Jogo Desconectado"]; got.reason != "disconnected" || got.root != missingRoot {
		t.Fatalf("Jogo Desconectado incorreto: %+v", got)
	}
	if got := byGame["Jogo Trocado"]; got.reason != "device_mismatch" || got.root != mismatchRoot {
		t.Fatalf("Jogo Trocado incorreto: %+v", got)
	}
}

func TestHandleQueueAdoptDeviceUpdatesWholeQueueAndWakesPausedJob(t *testing.T) {
	a := app.NewApp()
	a.ToolsDir = t.TempDir()
	a.TempDir = t.TempDir()
	a.SetupPaths()
	t.Cleanup(func() { a.ReleaseHomeLock() })

	deps := &Deps{
		App:      a,
		Pipeline: &pipeline.Service{App: a},
		Local:    &local.Service{App: a},
	}

	targetRoot := t.TempDir()
	otherRoot := t.TempDir()
	otherID, err := pipeline.PrepareLocalDevice(otherRoot)
	if err != nil {
		t.Fatal(err)
	}

	// Dois jogos apontando para targetRoot com ID antigo (formatado), e um terceiro em outro disco.
	for _, game := range []string{"Jogo 1", "Jogo 2"} {
		conn := models.XboxConnection{
			GameName:      game,
			Platform:      "xbox360",
			Mode:          "local",
			LocalRoot:     targetRoot,
			LocalDeviceID: "id-antes-da-formatacao",
		}
		a.XboxConnections.Store(game, conn)
		deps.saveQueueRecord(game, "xbox360", "god", "")
	}
	otherConn := models.XboxConnection{
		GameName:      "Jogo Outro Disco",
		Platform:      "xbox360",
		Mode:          "local",
		LocalRoot:     otherRoot,
		LocalDeviceID: otherID,
	}
	a.XboxConnections.Store("Jogo Outro Disco", otherConn)
	deps.saveQueueRecord("Jogo Outro Disco", "xbox360", "god", "")

	// Captura o canal de notificacao antes da chamada para provar que acorda a fila pausada.
	waitCh := a.LocalDeviceWaitCh()

	req := httptest.NewRequest(stdhttp.MethodPost, "/queue/adopt-device?local_root="+url.QueryEscape(targetRoot), nil)
	rr := httptest.NewRecorder()
	deps.wrap(deps.handleQueueAdoptDevice).ServeHTTP(rr, req)

	if rr.Code != stdhttp.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rr.Code, rr.Body.String())
	}

	var resp map[string]string
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if resp["status"] != "adopted" || resp["updated"] != "2" || resp["device_id"] == "" {
		t.Fatalf("resposta inesperada: %+v", resp)
	}
	newID := resp["device_id"]

	// Canal de notificacao deve ter sido fechado imediatamente.
	select {
	case <-waitCh:
	case <-time.After(500 * time.Millisecond):
		t.Fatal("adopt-device nao acordou goroutines pausadas via NotifyLocalDeviceChange")
	}

	// Todos os jogos do destino adotado devem estar atualizados em memoria e no disco.
	for _, game := range []string{"Jogo 1", "Jogo 2"} {
		v, ok := a.XboxConnections.Load(game)
		if !ok || v.(models.XboxConnection).LocalDeviceID != newID {
			t.Fatalf("%s nao recebeu o novo LocalDeviceID em memoria: %+v", game, v)
		}
	}
	if v, ok := a.XboxConnections.Load("Jogo Outro Disco"); !ok || v.(models.XboxConnection).LocalDeviceID != otherID {
		t.Fatalf("jogo de outro disco teve LocalDeviceID alterado indevidamente: %+v", v)
	}

	persisted := make(map[string]app.PersistedJob)
	for _, job := range a.LoadQueueJobs() {
		persisted[job.Game] = job
	}
	for _, game := range []string{"Jogo 1", "Jogo 2"} {
		if persisted[game].Connection == nil || persisted[game].Connection.LocalDeviceID != newID {
			t.Fatalf("%s nao persistiu o novo LocalDeviceID no registro duravel: %+v", game, persisted[game])
		}
	}
	if persisted["Jogo Outro Disco"].Connection == nil || persisted["Jogo Outro Disco"].Connection.LocalDeviceID != otherID {
		t.Fatalf("registro duravel de outro disco foi alterado: %+v", persisted["Jogo Outro Disco"])
	}
}

func TestHandleQueueAdoptDeviceRejectsMissingRoot(t *testing.T) {
	a := app.NewApp()
	a.ToolsDir = t.TempDir()
	a.TempDir = t.TempDir()
	a.SetupPaths()
	t.Cleanup(func() { a.ReleaseHomeLock() })

	deps := &Deps{
		App:      a,
		Pipeline: &pipeline.Service{App: a},
		Local:    &local.Service{App: a},
	}

	missing := filepath.Join(t.TempDir(), "nao-existe")
	_ = os.RemoveAll(missing)
	req := httptest.NewRequest(stdhttp.MethodPost, "/queue/adopt-device?local_root="+url.QueryEscape(missing), nil)
	rr := httptest.NewRecorder()
	deps.wrap(deps.handleQueueAdoptDevice).ServeHTTP(rr, req)

	if rr.Code != stdhttp.StatusConflict {
		t.Fatalf("esperava 409 para destino ausente, obteve %d: %s", rr.Code, rr.Body.String())
	}
}
