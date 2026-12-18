---
tipo: implementacao
demandas: [torrent-teste-stall-sem-eta-estoura-3s-no-go-test-all_2026-12-15T22-20]
depende_de: []
integrado_em: 3b6604d2de1c6ae785beea9f850e788c45386c6e
---
# Teste StallsWhenAria2cOmitsETA: tirar a partida do processo do limite de parede e provar o timeout pela mensagem

Bug: `docs/bugs/aberto/torrent-teste-stall-sem-eta-estoura-3s-no-go-test-all_2026-12-15T22-20/` (leia a secao
`## Planejamento` do doc: causa raiz e provas).

## Objetivo

`src/server/infrastructure/torrent/torrent_test.go::TestDownloadViaTorrentStallsWhenAria2cOmitsETA` deixa de falhar
com `stall took too long: ~4s` quando o `go test -count=1 ./...` roda sob carga, SEM perder o que o teste prova (o
watchdog aborta pelo `app.DownloadStallTimeout` configurado, 500 ms, e nao pelo fim do aria2c falso).

## Causa (resumo)

`torrent.go::DownloadViaTorrent` comeca o relogio do stall (`startTime`, L539) DEPOIS do `cmd.Start()` (L510). O
`elapsed` do teste (L266-268) conta tambem o `CreateProcess` do binario de teste (`newTestTorrentService` reexecuta
`os.Args[0]`), que leva 2-4 s frio/sob carga no Windows. No log da falha
(`C:\projects\.pg-xbox360\evidencia\20261215-aceitacao-TASK-0053\22-lane-go-test-all.log`, L8-L10): `aria2c
downloading` (log da L414, antes do Start) as 22:17:35, primeira linha do aria2c falso e o abort as 22:17:39, com a
mensagem `estagnado (peers: 50 ...)` — o watchdog viu a saida do processo antes de 500 ms do `startTime`, entao os ~4 s
foram gastos antes dele. O codigo de producao esta certo; o limite do teste mede a coisa errada.

## O que mudar (so `torrent_test.go`)

1. Constante no arquivo, com comentario citando `[[torrent-teste-stall-sem-eta-estoura-3s-no-go-test-all_2026-12-15T22-20]]`:
   `stallTestWallLimit = 15 * time.Second` — so guarda contra travamento; o tempo inclui a partida do processo falso
   (2-4 s medidos sob carga), que fica antes do relogio do watchdog.
2. `TestDownloadViaTorrentStallsWhenAria2cOmitsETA`: trocar `elapsed > 3*time.Second` (L275) por
   `elapsed > stallTestWallLimit`.
3. No mesmo teste, acrescentar a assercao que substitui a precisao perdida: a mensagem do erro contem `por 500ms`
   (o `fmt.Errorf` da L590 de `torrent.go` formata `app.DownloadStallTimeout`). Junto com o `errors.Is(err,
   app.ErrDownloadStalled)` ja existente, isso prova que o watchdog disparou pelo timeout configurado enquanto o aria2c
   falso (modo `zero-speed-no-eta`, ~5 s de vida, sai com exit 1) ainda rodava: se o watchdog nao disparasse, o erro
   seria `aria2c: exit ...`.

Nao mexer em `torrent.go`. `CHANGELOG.md`: entrada em `## [Unreleased]` / `### Fixed` (teste, com o porque e o link do
doc do bug). Versao NAO sobe.

## Validacao (o dev roda sozinho)

- Sonda deterministica do sintoma (NAO commitar): num `_test.go` temporario no pacote, um teste que copia o corpo de
  `TestDownloadViaTorrentStallsWhenAria2cOmitsETA` mas embrulha `svc.commandContextFn` com `time.Sleep(3500 *
  time.Millisecond)` antes de devolver o `*exec.Cmd` (simula a partida lenta, antes do `startTime`). Antes da mudanca:
  falha `stall took too long`; depois: passa. Apague o arquivo e registre as duas saidas no commit/evidencia.
- `go test -count=20 -run 'TestDownloadViaTorrentStallsWhenAria2cOmitsETA$' -v ./infrastructure/torrent/` em
  `src/server`: 20/20 PASS.
- Mutacao: trocar temporariamente `app.DownloadStallTimeout` do teste para 4 s (sem tocar a assercao `por 500ms`): o
  teste tem de FALHAR (prova que a assercao nova pega timeout errado). Desfazer.
- `go test -count=1 ./...` em `src/server`: rc 0 (linha de base: 9+ pacotes `ok`; o `app/scratch_test.go` com unidade Z:
  e outro bug, ver `teste-go-scratch-falha-com-unidade-z-montada_2026-12-15T19-35`).
- Build do helper (`build`) verde.

## Correcao (pipeline 20261218-1325, rodada 1)

- `src/server/infrastructure/torrent/torrent_test.go::stallTestWallLimit` (novo, 15 s, comentario cita o bug):
  guarda de travamento; a partida do aria2c falso fica antes do relogio do watchdog.
- `torrent_test.go::TestDownloadViaTorrentStallsWhenAria2cOmitsETA`: `elapsed > 3*time.Second` -> `elapsed >
  stallTestWallLimit`; a assercao da mensagem passa a exigir `Minerva sem fontes ativas (peers: 50, seeders: 0) por
  500ms`. `torrent.go` intocado. CHANGELOG `[Unreleased]/### Fixed`. Commit f076421a.

## Validacao

- Sonda nao commitada (`zz_probe_test.go`, copia do teste com `commandContextFn` dormindo 3,5 s; apagada):
  antes `zz_probe_test.go:39: stall took too long: 4.8185662s` FAIL; depois (limite `stallTestWallLimit` + `por
  500ms`) `ok godsend/infrastructure/torrent 5.866s`.
- `go test -count=20 -run 'TestDownloadViaTorrentStallsWhenAria2cOmitsETA$' -v ./infrastructure/torrent/`: 20/20
  `--- PASS`; sem -v: `ok ... 16.571s`.
- Mutacao `app.DownloadStallTimeout = 4 * time.Second` no teste: FAIL `expected peer/seeder diagnostic and the
  configured 500ms stall timeout ... got: Minerva sem fontes ativas (peers: 50, seeders: 0) por 4s: ...`. Desfeita.
- `go test -count=1 ./...` em `src/server`: rc 0, 12 pacotes `ok`, nenhum FAIL.
- `pipeline.py build --bug TASK-0055`: rc 0.

## Estado

Feito: fix, validacao. Falta: so o `entregar --bug TASK-0055`.
