---
fecha_por: prova
tasks: [TASK-0055, TASK-0056, TASK-0057, TASK-0059]
versao_minima: 2.12.156
---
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

## Planejamento (pipeline 20261218-1325, 2026-12-18)

**Veredito:** corrigir — 3 tasks `implementacao`, so em `src/server/infrastructure/torrent/torrent_test.go`: o limite de
parede dos testes do watchdog conta a partida do processo do aria2c falso, que fica ANTES do relogio do watchdog; o
codigo de producao esta certo.
**Complexidade:** baixa — troca de constante e uma assercao de mensagem num arquivo de teste; nada de producao muda.
**Severidade:** baixo — nenhum cliente afetado; custa sessoes do pipeline (T3/`entregar` vermelho sem defeito).
**Arquivos a alterar (reserva da onda):**
- `src/server/infrastructure/torrent/torrent_test.go` — limite de parede vira guarda de travamento
  (`stallTestWallLimit`); a precisao passa a ser provada pela mensagem do erro (`por 500ms`/`por 150ms`).
- (`CHANGELOG.md` entra no fix, fora da reserva pelo manual.)

Ampliado para incluir `TestDownloadViaTorrentStallsWhenAria2cSilent` (limite 3 s) e
`TestDownloadViaTorrentCancelsWhileAria2cSilent` (limite 2 s): mesmo mecanismo, mesmo arquivo.

### Causa raiz (simbolos abertos)

- `src/server/infrastructure/torrent/torrent.go::DownloadViaTorrent` (L356-756) — loga `aria2c downloading` (L414),
  monta args, chama `commandContextFn` (L503) e `cmd.Start()` (L510); SO DEPOIS fixa `startTime`/`lastDataActivity`
  (L539-541). O watchdog (L561-604, tick = `DownloadStallTimeout/4` quando < 250 ms) aborta quando
  `now - lastDataActivity > app.DownloadStallTimeout`; a mensagem e `Minerva sem fontes ativas (peers: N, seeders: N)
  por <timeout>` se ja viu linha de resumo (`sawSummaryFlag`), senao `Minerva torrent sem resposta por <timeout>`
  (L585-597). Em erro: `abortWith` cancela o ctx (mata o processo), o leitor drena o pipe e a funcao devolve o erro do
  abort (L702-715). Partida lenta do aria2c NAO conta para o stall: comportamento correto em producao.
- `torrent_test.go::newTestTorrentService` (L63-104) — `commandContextFn` reexecuta o proprio binario de teste
  (`os.Args[0] -test.run=TestAria2cHelperProcess`). Unico uso de `os.Args[0]` em `src/server` (grep).
- `torrent_test.go::TestAria2cHelperProcess` (L107-164) — `zero-speed-no-eta`: 200 linhas `DL:0B` a cada 25 ms (~5 s) e
  sai com exit 1; `silent-hang`: dorme 10 s e sai com exit 1. Logo, se o watchdog/cancel nao agir, o erro vira
  `aria2c: exit ...`, nunca `ErrDownloadStalled`/`ErrJobCancelled`.
- `torrent_test.go::TestDownloadViaTorrentStallsWhenAria2cOmitsETA` (L254-290) — `start := time.Now()` antes do
  `DownloadViaTorrent` e `elapsed > 3*time.Second` falha (L266-277): mede tambem o `CreateProcess` do binario de teste.
- Irmaos: `TestDownloadViaTorrentStallsWhenAria2cSilent` (L306-322, limite 3 s, L319) e
  `TestDownloadViaTorrentCancelsWhileAria2cSilent` (L340-369, limite 2 s, L366): mesma medicao.
- `src/server/app/config.go:59` — `DownloadStallTimeout = 45 * time.Second` (os testes baixam para 500/150 ms/5 s).

### Provas (comando literal -> resultado)

- Log da falha no ramo principal (`C:\projects\.pg-xbox360\evidencia\20261215-aceitacao-TASK-0053\22-lane-go-test-all.log`,
  L8-L11): `[22:17:35] ... aria2c downloading` (L414, antes do Start) -> `[22:17:39] ... 0% @ 0B/s (peers: 50 ...)`
  (1a linha do aria2c falso) -> `[22:17:39] WARN ... estagnado (peers: 50, seeders: 0 ...)` -> `--- FAIL (4.02s)`. A
  mensagem `estagnado (peers: 50)` so sai se a 1a linha chegou antes de 500 ms do `startTime`; portanto os ~4 s foram
  gastos ANTES do `startTime`, na criacao do processo. Na base (`12-base-go-test-all.log`): mesmo padrao, 3,61 s.
- Isolado (`23-lane-torrent-stall-isolado.log`, `go test -count=10 -run ...OmitsETA$ -v`): 1a rodada 2,30 s
  (`downloading` 22:19:34 -> 1a linha 22:19:35), demais 0,81-0,85 s (= 500 ms de stall + tick + kill). A diferenca
  (~1,5 s frio; ~3,5 s sob carga) e partida de processo.
- `grep -rn "os\.Args\[0\]" src/server` -> so `torrent_test.go:93`: nao ha outro pacote com o mesmo mecanismo.

### Hipoteses descartadas (e por que)

- **Watchdog lento/defeituoso em producao:** descartado — o tick e o relogio estao corretos e o abort veio com a
  mensagem de "viu resumo"; nas rodadas quentes o teste leva 0,81 s (500 ms + tick).
- **Pipe que nao fecha apos o kill (Wait travado):** descartado — no log, o abort e a linha `--- FAIL` estao no mesmo
  segundo da 1a linha do processo; o tempo perdido esta antes, entre `downloading` e a 1a linha.
- **So subir o limite para 5-6 s:** descartado — sob carga ja passou de 4 s; e nao ha janela entre o ruido da partida
  (ate ~4 s) e a vida do aria2c falso (~5 s) que separe "watchdog funcionou" de "nao funcionou". A prova disso passa a
  ser o tipo do erro (o aria2c falso sai com exit 1 se ninguem abortar) mais o timeout na mensagem (`por 500ms`).
- **Aquecer o binario antes do teste (rodada descartavel):** descartado — esconde o frio do Defender, mas nao a carga de
  `go test ./...` em paralelo (TASK-0046 viu 3,9 s com duas suites); e codigo a mais no teste.

### Tarefas

- [ ] `stall-sem-eta-limite-de-parede` (implementacao) — `torrent_test.go::TestDownloadViaTorrentStallsWhenAria2cOmitsETA`:
  constante `stallTestWallLimit = 15s` (guarda de travamento, comentario citando este bug) no lugar de `3*time.Second`
  + assercao `por 500ms` na mensagem — prova: sonda com `commandContextFn` dormindo 3,5 s falha antes e passa depois;
  `-count=20` 20/20; mutacao do timeout para 4 s faz o teste falhar.
- [ ] `stall-silencioso-limite-de-parede` (implementacao, ampliado para incluir `TestDownloadViaTorrentStallsWhenAria2cSilent`)
  — `stallTestWallLimit` no lugar de `3*time.Second` + assercao `sem resposta por 150ms` — mesmas provas.
- [ ] `cancelamento-silencioso-limite-de-parede` (implementacao, ampliado para incluir
  `TestDownloadViaTorrentCancelsWhileAria2cSilent`) — `stallTestWallLimit` no lugar de `2*time.Second` — sonda com 2,5 s
  falha antes e passa depois.

As tres tocam o mesmo arquivo: encadeadas por `depende_de` (a 1a cria a constante).

### Plano de teste

- **Offline (sem slot):** tudo. As sondas deterministicas de cada task (embrulhar `commandContextFn` com sleep antes
  de devolver o `*exec.Cmd`, simulando a partida lenta que fica antes do `startTime`) provam o sintoma antes e a
  ausencia depois; `go test -count=20 -run '<teste>$' ./infrastructure/torrent/` e `go test -count=1 ./...` em
  `src/server`.
- **T2 reproducao como o usuario (E2E, no slot):** dispensada a UI — o "usuario" deste bug e o pipeline rodando
  `go test -count=1 ./...` (T3 e `testes` do helper); nao ha caminho no app. A reproducao e esse comando na lane,
  sob carga (duas suites ao mesmo tempo, como viu a TASK-0046).
- **Controle positivo:** na base (`deploy --at-base`), `go test -count=1 ./...` em `src/server` com uma segunda suite
  em paralelo falha com `stall took too long` (probabilistico: 3 de 3 na execucao 20261215-1901 sob carga; pode passar).
  O controle deterministico e a sonda das tasks, registrada na evidencia do dev.
- **T3 regressao direcionada:** os demais testes do pacote `torrent` (`Rounded99PercentStillStalls`,
  `StallsEvenWithSpeedCheckBypass`, `FindsDownloadedFileWithHTMLEntity...`, `SlowSpeedAndBypass`) e
  `go test -count=1 ./...` inteiro sem falha nova.

### Sessoes seguintes

- dev: effort low, ultrathink nao — troca mecanica num arquivo de teste, com receita e sondas prontas.
- teste: em lote (sem sessao de teste); a Aceitacao roda o roteiro E2E.

## Roteiro E2E

Bug de harness (sem caminho na UI): o "usuario" e o pipeline rodando `go test -count=1 ./...` em `src/server` (T3, `testes` do helper). A UI fica dispensada por isso.

1. **Controle positivo (base, `deploy --at-base`):** na pasta da base, em `src/server`, rode `go test -count=1 ./...` duas vezes AO MESMO TEMPO (duas janelas/processos, a carga que a TASK-0046 viu). Sinal do sintoma: `--- FAIL: TestDownloadViaTorrentStallsWhenAria2cOmitsETA` com `torrent_test.go:276: stall took too long: ~3-4s` e `FAIL godsend/infrastructure/torrent`. E probabilistico (3/3 sob carga na execucao 20261215-1901); se nao aparecer, registre e use como controle as sondas deterministicas registradas pelo dev nas tasks (sleep no `commandContextFn` antes do Start: falha na base).
2. **Ramo principal (lane):** o mesmo comando, duas suites em paralelo, 3 vezes: pacote `godsend/infrastructure/torrent` `ok` em todas; nenhuma linha `took too long`.
3. `go test -count=1 -run 'TestDownloadViaTorrent(StallsWhenAria2cOmitsETA|StallsWhenAria2cSilent|CancelsWhileAria2cSilent)$' -v ./infrastructure/torrent/` em `src/server` (frio, logo apos o build): 3 PASS; os de stall com a mensagem `por 500ms`/`por 150ms` no log `WARN`.
4. **Regressao direcionada:** `go test -count=1 -v ./infrastructure/torrent/` todos PASS (`Rounded99PercentStillStalls`, `StallsEvenWithSpeedCheckBypass`, `FindsDownloadedFileWithHTMLEntityAndReusesCache`, `SlowSpeedAndBypass`, `ParseAria2cSummary`); `go test -count=1 ./...` sem falha nova em relacao a base (falha do `app/scratch_test.go` com unidade Z: montada e outro bug).

## Concluída pela prova em 2026-12-20

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.156 (tag `publicado/2.12.156`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Sem `casador`: nada a reabre sozinha; um erro novo vira bug novo na triagem.
