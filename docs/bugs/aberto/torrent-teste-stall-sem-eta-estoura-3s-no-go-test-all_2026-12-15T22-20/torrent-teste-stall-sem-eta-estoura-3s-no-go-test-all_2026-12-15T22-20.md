# Teste Go TestDownloadViaTorrentStallsWhenAria2cOmitsETA estoura o limite de 3 s sob carga e deixa o go test ./... vermelho

- **Origem:** achado lateral do pipeline em TASK-0053 (execução 20261215-1901)

- **Classe:** teste intermitente (flaky) no pacote `src/server/infrastructure/torrent`
- **Severidade provisoria:** P3 (nenhum cliente afetado; custa sessoes do pipeline: T3/`entregar` vermelho sem defeito)

## O que se viu

Na Aceitacao TASK-0053 (execucao 20261215-1901, 2026-12-15 ~22:05 e ~22:17 local), `go test -count=1 ./...` em
`src/server` saiu rc 1 com uma unica falha, IGUAL na base da execucao e no ramo principal:

```
--- FAIL: TestDownloadViaTorrentStallsWhenAria2cOmitsETA (4.02s)
    torrent_test.go:276: stall took too long: 3.9694907s
FAIL	godsend/infrastructure/torrent	13.445s
```

- Base da execucao (`C:\projects\.pg-xbox360\lanes\cache-d81c22343aa1`, d81c2234): mesma falha (3,61 s no teste).
- Ramo principal (lane `wt-3`, HEAD d3bf9176): falha acima.
- Isolado na lane (`go test -count=10 -run 'TestDownloadViaTorrentStallsWhenAria2cOmitsETA$' -v ./infrastructure/torrent/`):
  10/10 PASS, a 1a em 2,30 s (perto do limite) e as demais em ~0,81 s.
- Ja visto em outras sessoes da mesma execucao: TASK-0048 (`stall took too long: 4.13s`, sob carga) e TASK-0046
  (3,9 s, com duas suites rodando ao mesmo tempo); nenhuma demanda propria.

Leitura do teste (nao medida): `torrent_test.go::TestDownloadViaTorrentStallsWhenAria2cOmitsETA` (L254-277) baixa
`app.DownloadStallTimeout` para 500 ms e exige `elapsed <= 3*time.Second` para o `DownloadViaTorrent` devolver
`ErrDownloadStalled`. O tempo inclui subir o processo falso do aria2c (`newTestTorrentService`, modo
`zero-speed-no-eta`); a 1a rodada fria ja leva ~2,3 s isolada, e com `go test ./...` compilando/rodando varios pacotes em
paralelo passa de 3 s. O limite de parede parece apertado demais para o custo de partida do processo no Windows.

Evidencia: `C:\projects\.pg-xbox360\evidencia\20261215-aceitacao-TASK-0053\12-base-go-test-all.log`,
`22-lane-go-test-all.log`, `23-lane-torrent-stall-isolado.log`.

Cenario: maquina Windows rodando `go test -count=1 ./...` em `src/server` (T3 de qualquer teste/Aceitacao, `testes` do
helper no `entregar`/`publish`) -> a partida do aria2c falso no `TestDownloadViaTorrentStallsWhenAria2cOmitsETA` demora
com os outros pacotes em paralelo -> `stall took too long: ~4s` -> `go test ./...` rc 1 sem defeito no codigo.

Por que nao aqui: a Aceitacao TASK-0053 prova a demanda do teste `TestWaitForLocalDevice...` (pacote
`services/pipeline`); este falha igual na base da execucao, em outro pacote, e a Aceitacao nao corrige codigo.
