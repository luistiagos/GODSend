---
tipo: implementacao
demandas: [torrent-teste-stall-sem-eta-estoura-3s-no-go-test-all_2026-12-15T22-20]
depende_de: [TASK-0055]
integrado_em: da6fd59df183bcd93c8fcbcc72b393877fa3b53c
---
# Teste StallsWhenAria2cSilent: mesmo limite de parede de 3 s que conta a partida do processo

Bug: `docs/bugs/aberto/torrent-teste-stall-sem-eta-estoura-3s-no-go-test-all_2026-12-15T22-20/` (secao
`## Planejamento`). Ampliacao: variante irma do teste `StallsWhenAria2cOmitsETA` (mesmo mecanismo, outro teste).
Depende da task `stall-sem-eta-limite-de-parede` (ela cria a constante `stallTestWallLimit`).

## Objetivo

`src/server/infrastructure/torrent/torrent_test.go::TestDownloadViaTorrentStallsWhenAria2cSilent` (L306-322) mede
`time.Since(start) > 3*time.Second` (L319-320) a partir de antes do `DownloadViaTorrent`, logo conta o `CreateProcess`
do aria2c falso (`os.Args[0]`, 2-4 s frio/sob carga), que fica antes do relogio do watchdog (`torrent.go` L539). Hoje
passa porque roda depois do `StallsWhenAria2cOmitsETA`, que absorve a partida fria; rodado sozinho, primeiro ou com
carga, falha igual.

## O que mudar (so `torrent_test.go`)

1. L319-320: trocar `3*time.Second` por `stallTestWallLimit` (a constante da task anterior).
2. Acrescentar a assercao de que a mensagem contem `sem resposta por 150ms` (`torrent.go` L595 formata
   `app.DownloadStallTimeout`): junto com o `errors.Is(err, app.ErrDownloadStalled)`, prova que o watchdog disparou
   pelo timeout configurado antes do fim do aria2c falso (modo `silent-hang`: dorme 10 s e sai com exit 1; sem o
   watchdog o erro seria `aria2c: exit ...`).

`CHANGELOG.md`: estender a entrada `### Fixed` da task anterior (ou uma linha nova) citando este teste.

## Validacao (o dev roda sozinho)

- Sonda deterministica (NAO commitar): copia do teste com `svc.commandContextFn` embrulhado num `time.Sleep(3500 *
  time.Millisecond)` antes de devolver o `*exec.Cmd`. Antes: falha `silent watchdog took too long`; depois: passa.
- `go test -count=20 -run 'TestDownloadViaTorrentStallsWhenAria2cSilent$' -v ./infrastructure/torrent/` em `src/server`:
  20/20 PASS (rodar SOZINHO e o caso que expunha a partida fria).
- Mutacao: `app.DownloadStallTimeout` do teste para 4 s sem mudar a assercao `150ms`: tem de FALHAR. Desfazer.
- `go test -count=1 ./...` em `src/server`: rc 0. Build do helper verde.

## Correcao (pipeline 20261218-1325, rodada 1)

- `src/server/infrastructure/torrent/torrent_test.go::TestDownloadViaTorrentStallsWhenAria2cSilent`: `elapsed` medido
  uma vez; limite `3*time.Second` -> `stallTestWallLimit` (15 s, guarda de travamento criada na TASK-0055); nova
  assercao `strings.Contains(err.Error(), "sem resposta por 150ms")`, que prova o disparo pelo timeout configurado
  (`torrent.go` L595). Producao nao muda.
- `CHANGELOG.md`: a entrada `### Fixed` da TASK-0055 cita tambem este teste.

## Validacao

Em `src/server`:
- Sonda (nao commitada, `zz_probe_test.go`, copia do teste com `commandContextFn` dormindo 3,5 s):
  antes `--- FAIL (4.11s) silent watchdog took too long: 4.1010672s`; depois `ok` (5.295s).
- `go test -count=20 -run 'TestDownloadViaTorrentStallsWhenAria2cSilent$' -v ./infrastructure/torrent/` -> 20 `--- PASS`.
- Mutacao (`DownloadStallTimeout` do teste = 4 s): FAIL `expected the configured 150ms ... got: Minerva torrent sem
  resposta por 4s ...`; desfeita.
- `go test -count=1 ./...` -> rc 0.
- `pipeline.py build --bug TASK-0056` -> rc 0 (build:server + tsc + renderer:typecheck).

## Estado

Feito: fix, validacao. Falta: `entregar --bug TASK-0056`.
