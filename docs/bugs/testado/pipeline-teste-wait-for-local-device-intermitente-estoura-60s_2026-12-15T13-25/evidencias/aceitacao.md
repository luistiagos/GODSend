---
resultado: passou
base: 97b216bff8d08d565a1a26e67f5d1fd3c294bc9a
---
# Aceitacao de pipeline-teste-wait-for-local-device-intermitente-estoura-60s_2026-12-15T13-25

Execucao 20261215-1901, lote 1, 2026-12-15 22:03-22:20 (Windows 11, `go1.26.6 windows/amd64`). Task integrada:
TASK-0047 (`ec4ebcb0e1`, ancestral da base testada). Lane `wt-3` em `d3bf9176` = base `97b216bf` + so commits de
`docs/` (nenhum arquivo de codigo entre os dois). Roteiro: `## Roteiro E2E` do doc da demanda (so `go test`; T2 pela UI
dispensada pelo planning: o defeito e do harness de teste, nenhum cliente executa o teste).

Evidencia: `C:\projects\.pg-xbox360\evidencia\20261215-aceitacao-TASK-0053\`.

## 1. Controle positivo (base da execucao, `deploy --at-base`)

`deploy --at-base --bug TASK-0053` -> rc 0, base `d81c22343a` compilada em
`C:\projects\.pg-xbox360\lanes\cache-d81c22343aa1` (`git rev-parse HEAD` = `d81c2234...`; o teste la ainda tem a troca
unica `_ = os.RemoveAll(root)` depois de 40 ms, L426-427). Em `src/server` da cache:

- `go test -count=40 -timeout 50m -run 'TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice$' -v ./services/pipeline/`
  -> rc 0, 40/40 PASS (`10-base-go-test-count40.log`). Intermitente, como o roteiro previa; para nao depender da sorte,
  repeti com mais rodadas:
- o mesmo com `-count=300` -> **rc 1, 9 `--- FAIL` / 291 PASS** (`11-base-go-test-count300.log`): as 9 falhas em
  60,03-60,14 s, todas com `local_resilient_test.go:433: falha no dispositivo local: o dispositivo montado em
  ...\001\usb nao possui o identificador esperado (outro pendrive ou formatado)`. **O sinal do sintoma apareceu na base**
  (taxa ~3%; `FAIL godsend/services/pipeline 577.592s`).
- `go test -count=1 -timeout 30m ./...` na cache (rodando junto com a bateria acima) -> rc 1 so por
  `TestDownloadViaTorrentStallsWhenAria2cOmitsETA` (`12-base-go-test-all.log`; ver Achado lateral). `services/pipeline`
  `ok` nessa rodada (intermitente).

Nenhum app aberto (roteiro sem UI): nada a fechar.

## 2. Ramo principal (lane `wt-3`)

Em `src/server` da lane:

- `go test -count=50 -timeout 50m -run 'TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice$' -v ./services/pipeline/`
  -> **rc 0, 50/50 `--- PASS`, 0 FAIL**, cada rodada entre 0,27 s e 0,40 s (nenhuma perto de 10 s ou 60 s);
  `ok godsend/services/pipeline 14.740s` (`20-lane-go-test-count50.log`).
- Mesma quantidade do controle positivo, `-count=300` -> **rc 0, 300/300 PASS, 0 FAIL**, 0,27-0,52 s cada;
  `ok godsend/services/pipeline 92.518s` (`21-lane-go-test-count300.log`). Na base, as mesmas 300 rodadas deram 9 estouros
  de 60 s.

O caminho que antes estourava agora conclui: no Windows o teste segura o handle do marcador do substituto e a 1a
tentativa da troca falha de proposito; ele so passa pela repeticao (a mutacao 1 da TASK-0047 provou isso: troca unica ->
3/3 FAIL em ~10 s com "a troca de pendrive do teste falhou").

## 3. Regressao direcionada (T3)

- `go test -count=1 -timeout 30m ./...` na lane -> **rc 1**, 11 pacotes `ok` (`services/pipeline` `ok` em 66,6 s, sem
  estouro; `godsend/app` `ok`) e 1 `FAIL`: `godsend/infrastructure/torrent`,
  `TestDownloadViaTorrentStallsWhenAria2cOmitsETA` (`torrent_test.go:276: stall took too long: 3.9694907s`)
  (`22-lane-go-test-all.log`). **Nao pertinente:** falha igual na base da execucao (item 1, `12-base-go-test-all.log`),
  em outro pacote que nenhuma task desta demanda toca; isolado na lane passa 10/10 (`23-lane-torrent-stall-isolado.log`,
  0,81-2,30 s). Virou achado C `torrent-teste-stall-sem-eta-estoura-3s-no-go-test-all_2026-12-15T22-20`.
- `npm --prefix src/electron-app run test:safety` na lane -> **rc 0, 610 pass / 0 fail** (`30-lane-test-safety.log`;
  mesma contagem da validacao da TASK-0050, nada no Electron mudou nesta demanda).

## 4. T4

Sem app aberto; nada a conferir em log do app.

## Achado lateral

- C: `docs/bugs/aberto/torrent-teste-stall-sem-eta-estoura-3s-no-go-test-all_2026-12-15T22-20/` — o teste de stall do
  torrent sem ETA passa de 3 s sob carga e deixa o `go test ./...` vermelho na base e no ramo principal.
- O `godsend/app` (falha de ambiente com `Z:` montado, achado C da TASK-0047) passou nas duas rodadas `./...` desta
  Aceitacao.
