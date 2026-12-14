// install_disc_wait_test.go — a playable disc delivered ahead of its install disc's job is taken
// back when that job ends without the content.
// [[pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40]]
package app

import (
	"strings"
	"testing"

	"godsend/models"
)

const (
	waitPlay    = "Grand Theft Auto V (World) (Disc 2) (Play)"
	waitInstall = "Grand Theft Auto V (World) (Disc 1) (Install)"
	waitWhere   = "Content/0000000000000000/545408A7/00000002"
)

func newWaitApp(t *testing.T) *App {
	t.Helper()
	a := NewApp()
	a.TempDir = t.TempDir()
	a.ToolsDir = t.TempDir()
	return a
}

// deliverAhead leaves the playable disc in state, waiting on the install disc's job.
func deliverAhead(a *App, state string) {
	a.AwaitInstallDisc(waitPlay, waitInstall, 1, waitWhere)
	a.LogStatus(waitPlay, state, "Gravado no dispositivo!")
}

// runLane runs game through the real lane: register, acquire, during, release.
func runLane(t *testing.T, a *App, game string, during func()) {
	t.Helper()
	token := a.RegisterGameJob(game)
	if !a.AcquireGameJob(game, token) {
		t.Fatalf("lane recusou %s", game)
	}
	during()
	a.ReleaseGameJob(game, token)
}

func waitStatus(a *App, game string) models.GameStatus {
	value, _ := a.JobQueue.Load(game)
	status, _ := value.(models.GameStatus)
	return status
}

func TestIncompleteReleaseTextReachesTheInstallDiscBranch(t *testing.T) {
	raw := installDiscWait{installJob: waitInstall, discNumber: 1, where: waitWhere}.incompleteRelease(waitPlay)
	for _, want := range []string{"release incompleta", "do Disco 1 em Content/", waitPlay, waitInstall} {
		if !strings.Contains(raw, want) {
			t.Errorf("texto bruto sem %q: %s", want, raw)
		}
	}
	if got := FormatErrorForUser(raw); !strings.Contains(got, "Baixe também o Disco 1") {
		t.Errorf("tradução não caiu no ramo do disco de instalação: %s", got)
	}
}

// TestInstallDiscRemovedWhileRunningTurnsThePlayableDisc: /queue/remove suppresses the job and
// deletes its entry; its pipeline still returns through ReleaseGameJob.
func TestInstallDiscRemovedWhileRunningTurnsThePlayableDisc(t *testing.T) {
	a := newWaitApp(t)
	deliverAhead(a, "Ready")

	runLane(t, a, waitInstall, func() {
		a.LogStatus(waitInstall, "Processing", "Baixando...")
		a.SuppressedJobs.Store(waitInstall, true)
		a.JobQueue.Delete(waitInstall)
	})

	if got := waitStatus(a, waitPlay); got.State != "Error" || !strings.Contains(got.Message, "Disco 1") {
		t.Fatalf("disco jogável deveria virar Error ao remover o Disco 1, obtido %+v", got)
	}
}

// TestInstallDiscStillDueLeavesTheWaitInPlace: an install job ending in "Pending FTP" (console
// away) or relaunched ("Queued") will still write the content.
func TestInstallDiscStillDueLeavesTheWaitInPlace(t *testing.T) {
	for _, state := range []string{"Pending FTP", "Queued"} {
		t.Run(state, func(t *testing.T) {
			a := newWaitApp(t)
			deliverAhead(a, "Ready")

			runLane(t, a, waitInstall, func() { a.LogStatus(waitInstall, state, "...") })
			if got := waitStatus(a, waitPlay); got.State != "Ready" {
				t.Fatalf("disco jogável virou com o Disco 1 em %s, obtido %+v", state, got)
			}

			runLane(t, a, waitInstall, func() { a.LogStatus(waitInstall, "Error", "falhou") })
			if got := waitStatus(a, waitPlay); got.State != "Error" {
				t.Fatalf("vínculo perdido depois de %s, obtido %+v", state, got)
			}
		})
	}
}

// TestRelaunchedPlayableDiscDecidesAgain: a failed wait belongs to the delivery that made it. A
// new run of the playable disc must not inherit it.
func TestRelaunchedPlayableDiscDecidesAgain(t *testing.T) {
	a := newWaitApp(t)
	deliverAhead(a, "Pending FTP")
	runLane(t, a, waitInstall, func() { a.LogStatus(waitInstall, "Error", "falhou") })

	runLane(t, a, waitPlay, func() { a.LogStatus(waitPlay, "Ready", "Gravado no dispositivo!") })

	if got := waitStatus(a, waitPlay); got.State != "Ready" {
		t.Fatalf("nova execução do disco jogável herdou o vínculo falho, obtido %+v", got)
	}
}

// TestPlayableDiscAlreadyInErrorIsLeftAlone: nothing reads "Pronto", so there is nothing to
// take back, and the wait is dropped.
func TestPlayableDiscAlreadyInErrorIsLeftAlone(t *testing.T) {
	a := newWaitApp(t)
	deliverAhead(a, "Error")
	before := waitStatus(a, waitPlay)

	runLane(t, a, waitInstall, func() { a.LogStatus(waitInstall, "Error", "falhou") })

	if got := waitStatus(a, waitPlay); got != before {
		t.Fatalf("disco jogável em Error foi reescrito: antes %+v, depois %+v", before, got)
	}
	if _, ok := a.installDiscWaits[waitPlay]; ok {
		t.Fatal("vínculo de disco jogável em Error ficou guardado")
	}
}
