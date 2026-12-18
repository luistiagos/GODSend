---
resultado: passou
base: fb42ea91b8cf47a056b039e08a23a971813b729a
---
# Aceitacao de torrent-teste-stall-sem-eta-estoura-3s-no-go-test-all_2026-12-15T22-20

Execucao 20261218-1325, lote 1, 2026-12-18 13:49-13:53 (local). Roteiro: `## Roteiro E2E` da demanda (bug de harness, sem
caminho na UI: o "usuario" e o `go test -count=1 ./...` em `src/server`). Tasks integradas: TASK-0055 (3b6604d2de),
TASK-0056 (da6fd59df1), TASK-0057 (fb42ea91b8). A lane (HEAD a5da1e78) difere da base testada fb42ea91 so em `docs/`
(`git diff --stat fb42ea91 HEAD`: 4 arquivos .md).

Evidencia: `C:\projects\.pg-xbox360\evidencia\20261218-aceitacao-TASK-0059\`.

## 1. Controle positivo (base da execucao 22baf7f9, `deploy --at-base`)

- Pasta: `C:\projects\.pg-xbox360\lanes\cache-22baf7f9efa9` (`git rev-parse HEAD` = 22baf7f9efa9...; o
  `torrent_test.go` dela tem os limites antigos `3*time.Second` L275/L319 e `2*time.Second` L366).
- Em `src/server`, duas `go test -count=1 ./...` ao mesmo tempo: `rcA=1 rcB=0`. Suite A:
  `--- FAIL: TestDownloadViaTorrentStallsWhenAria2cOmitsETA (3.94s)` /
  `torrent_test.go:276: stall took too long: 3.7161328s` / `FAIL godsend/infrastructure/torrent 11.771s` (unica falha;
  os outros pacotes `ok`). O sintoma APARECEU. Logs `10-base-par1-A.log`, `10-base-par1-B.log`, `10-base-par1-rc.txt`.
- Nada ficou aberto (o "app" e o `go test`, que sai sozinho).

## 2. Ramo principal (lane), duas suites em paralelo, 3 vezes

- `torrent_test.go` da lane com `stallTestWallLimit` (L259, 15 s) nos tres testes (L282, L330, L377).
- Rodadas 13:50:53, 13:51:35, 13:52:13: `rcA=0 rcB=0` nas tres; `ok godsend/infrastructure/torrent` nas 6 suites
  (8,47-8,98 s); nenhuma linha `took too long` nem `FAIL`. Cada suite com 12 pacotes `ok`. Logs `20-lane-par{1,2,3}-*.log`.

## 3. Os tres testes, frio, `-v`

`go test -count=1 -run 'TestDownloadViaTorrent(StallsWhenAria2cOmitsETA|StallsWhenAria2cSilent|CancelsWhileAria2cSilent)$' -v ./infrastructure/torrent/`:
rc 0, 3 PASS (`OmitsETA` 1,58 s; `Silent` 0,22 s; `CancelsWhileSilent` 0,29 s). WARN com o timeout configurado:
`estagnado (peers: 50, seeders: 0, nenhum dado recebido por 500ms)` e `sem resposta (nenhum dado recebido por 150ms)`.
Log `30-lane-tres-testes-v.log`.

## 4. Regressao direcionada

`go test -count=1 -v ./infrastructure/torrent/`: rc 0, 10 PASS (`TorrentBasenameMatchesMinervaRepresentations`,
`Aria2cHelperProcess`, `ParseAria2cSummary`, `StallsWhenAria2cOmitsETA`, `Rounded99PercentStillStalls`,
`StallsWhenAria2cSilent`, `StallsEvenWithSpeedCheckBypass`, `CancelsWhileAria2cSilent`,
`FindsDownloadedFileWithHTMLEntityAndReusesCache`, `SlowSpeedAndBypass`). Log `40-lane-torrent-v.log`.
`go test -count=1 ./...` inteiro: as 6 suites do item 2 rc 0, nenhuma falha nova em relacao a base (na base a unica
falha foi a deste bug).
