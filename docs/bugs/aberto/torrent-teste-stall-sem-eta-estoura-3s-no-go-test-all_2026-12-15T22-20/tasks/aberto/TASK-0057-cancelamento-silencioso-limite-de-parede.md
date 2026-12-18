---
tipo: implementacao
demandas: [torrent-teste-stall-sem-eta-estoura-3s-no-go-test-all_2026-12-15T22-20]
depende_de: [TASK-0056]
---
# Teste CancelsWhileAria2cSilent: limite de parede de 2 s conta a partida do processo (ja estoura frio, isolado)

Bug: `docs/bugs/aberto/torrent-teste-stall-sem-eta-estoura-3s-no-go-test-all_2026-12-15T22-20/` (secao
`## Planejamento`). Ampliacao: variante irma do teste `StallsWhenAria2cOmitsETA` (mesmo mecanismo, outro teste).
Depende da task `stall-silencioso-limite-de-parede` (mesmo arquivo; usa a constante `stallTestWallLimit`).

## Objetivo

`src/server/infrastructure/torrent/torrent_test.go::TestDownloadViaTorrentCancelsWhileAria2cSilent` (L340-369) exige
`time.Since(start) <= 2*time.Second` (L366-367). O tempo inclui o `CreateProcess` do aria2c falso (`os.Args[0]`), que
sozinho ja levou 2,30 s frio isolado (evidencia `23-lane-torrent-stall-isolado.log`, 1a rodada do teste irmao) e ~4 s
sob carga. Hoje so passa por rodar depois de outros testes que aquecem o binario.

## O que mudar (so `torrent_test.go`)

1. L366-367: trocar `2*time.Second` por `stallTestWallLimit`.
2. Nada mais: `errors.Is(err, app.ErrJobCancelled)` ja prova que o cancelamento foi honrado antes do fim do aria2c
   falso (modo `silent-hang`: dorme 10 s e sai com exit 1; sem honrar o cancel, o erro seria `aria2c: exit ...`).
   Com `app.DownloadStallTimeout = 5 * time.Second` no teste, o stall tambem nao pode ser confundido com o cancel
   (seria `ErrDownloadStalled`).

`CHANGELOG.md`: estender a mesma entrada `### Fixed` citando este teste.

## Validacao (o dev roda sozinho)

- Sonda deterministica (NAO commitar): copia do teste com `svc.commandContextFn` embrulhado num `time.Sleep(2500 *
  time.Millisecond)` antes de devolver o `*exec.Cmd`. Antes: falha `cancel while silent took too long`; depois: passa
  com `ErrJobCancelled`.
- `go test -count=20 -run 'TestDownloadViaTorrentCancelsWhileAria2cSilent$' -v ./infrastructure/torrent/` em
  `src/server`: 20/20 PASS.
- `go test -count=1 ./...` em `src/server`: rc 0. Build do helper verde.
