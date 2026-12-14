// queue_remove_install_disc_test.go — removing from the queue the install disc's job that a
// playable disc was delivered ahead of takes the "Pronto" back. A job removed while still
// queued never reaches ReleaseGameJob, so the handler has to settle the wait itself.
// [[pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40]]
package http

import (
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"godsend/app"
	"godsend/infrastructure/ftp"
	"godsend/models"
)

const (
	removePlay    = "Grand Theft Auto V (World) (Disc 2) (Play)"
	removeInstall = "Grand Theft Auto V (World) (Disc 1) (Install)"
)

// newRemoveDeps leaves the playable disc "Ready" with the warning that the queued install
// disc's job will still write its content.
func newRemoveDeps(t *testing.T) *Deps {
	t.Helper()
	a := &app.App{ToolsDir: t.TempDir(), TempDir: t.TempDir()}
	if err := a.SetupPaths(); err != nil {
		t.Fatalf("SetupPaths: %v", err)
	}
	t.Cleanup(func() { a.ReleaseHomeLock() })

	a.RegisterGameJob(removeInstall)
	a.AwaitInstallDisc(removePlay, removeInstall, 1, "Content/0000000000000000/545408A7/00000002")
	a.LogStatus(removePlay, "Ready", "Gravado no dispositivo! — o conteudo de instalacao do Disco 1 ainda sera gravado pela tarefa")
	return &Deps{App: a, FTP: &ftp.Service{App: a}}
}

func queueRemove(t *testing.T, d *Deps, game string) {
	t.Helper()
	target := "/queue/remove"
	if game != "" {
		target += "?game=" + url.QueryEscape(game)
	}
	rec := httptest.NewRecorder()
	d.handleQueueRemove(rec, httptest.NewRequest("GET", target, nil))
	if rec.Code != 200 {
		t.Fatalf("/queue/remove respondeu %d: %s", rec.Code, rec.Body.String())
	}
}

func TestRemovingQueuedInstallDiscTurnsThePlayableDiscIntoError(t *testing.T) {
	d := newRemoveDeps(t)

	queueRemove(t, d, removeInstall)

	value, ok := d.App.JobQueue.Load(removePlay)
	if !ok {
		t.Fatal("disco jogável sumiu da Fila ao remover o Disco 1")
	}
	got, _ := value.(models.GameStatus)
	// The raw "release incompleta ... do Disco 1 em Content/" as FormatErrorForUser shows it.
	if got.State != "Error" || !strings.Contains(got.Message, "Baixe também o Disco 1") {
		t.Fatalf("disco jogável deveria virar Error de release incompleta do Disco 1, obtido %+v", got)
	}
	if _, ok := d.App.JobQueue.Load(removeInstall); ok {
		t.Fatal("tarefa do Disco 1 continua na Fila depois de removida")
	}
}

func TestClearingTheQueueResurrectsNothing(t *testing.T) {
	d := newRemoveDeps(t)

	queueRemove(t, d, "")

	d.App.JobQueue.Range(func(k, v interface{}) bool {
		t.Errorf("Fila deveria ficar vazia, sobrou %v = %+v", k, v)
		return true
	})
	if jobs := d.App.LoadQueueJobs(); len(jobs) != 0 {
		t.Errorf("fila durável deveria ficar vazia, sobrou %+v", jobs)
	}
}
