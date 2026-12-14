---
tipo: implementacao
demandas: [pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40]
depende_de: []
integrado_em: 47e09ae6bbec94a322b03f8b5d2d8b9dac15caf6
---
# Disco jogavel entregue "com aviso" vira erro quando a tarefa do Disco 1 termina sem gravar

Bug: `pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40` (Causa raiz item 2; T2 da
tabela "Correcao planejada"; secao "Planejamento (pipeline 20261214-1244)").

## Objetivo

Hoje, quando o disco jogavel de um titulo de `mandatoryInstallDiscs` (GTA V, `545408A7`) roda ANTES da tarefa do
Disco 1 (instalador), `requireInstallContent` o entrega com o aviso "o conteudo de instalacao do Disco 1 ainda sera
gravado pela tarefa X" e ele fica `Ready` ("Pronto"). Se a tarefa X depois termina em erro, nada reavalia o disco
jogavel: a Fila continua dizendo "Pronto" com uma promessa que nao se cumpriu (chamado #586: Disco 2 `Pronto` com o
aviso, Disco 1 vermelho). Objetivo: quando a tarefa do Disco 1 TERMINA (nao a cada erro intermediario) sem ficar
`Ready`, o disco jogavel que esperava por ela deixa de ser `Ready` e passa a `Error`, com a mensagem de release
incompleta.

## O que mudar

1. `src/server/app/app.go` — estado novo no `App`: o vinculo "disco jogavel entregue -> tarefa do disco de
   instalacao que ainda vai grava-lo" (ex.: `sync.Map` playable -> struct{installJob string; discNumber byte; where
   string}), com metodos exportados para registrar, esquecer e "assentar" o vinculo (nomes a criterio do dev;
   comentario citando `[[pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40]]`).
   - **Assentar** (`settle(installJob)`): le o estado final de `installJob` em `JobQueue` (e `SuppressedJobs`):
     - `Ready` -> apaga os vinculos que apontam para ele (a promessa se cumpriu);
     - `Error`, entrada ausente ou suprimida -> para cada disco jogavel P vinculado a ele: se P esta `Ready` e nao
       suprimido, `a.LogStatus(P, "Error", fmt.Sprintf("release incompleta: %s exige o conteudo de instalacao do Disco
       %d em %s, e a tarefa %q que ia grava-lo terminou sem grava-lo", P, n, where, installJob))`; se P ainda nao esta
       `Ready` (ex.: `Pending FTP`), marca o vinculo como falho para o passo 3; apaga o vinculo nos dois casos;
     - `Queued`/`Processing`/`Pending FTP` -> nao faz nada (a tarefa ainda vai rodar ou retentar).
   - **Onde assentar:** em `App::ReleaseGameJob` (apos o pipeline inteiro do job retornar: `handlers.go:604`,
     `handlers.go:833`, `queue_resume.go:88` usam `defer ReleaseGameJob`). **NAO** em `LogStatus` a cada `"Error"`:
     o `Error` sai tambem no meio da cadeia de fallback — `digital.go::processContentInstallFromISO` (L77) loga
     `Error` "Content extract" quando o provedor IA falha e o `ProcessGameWithFallback` ainda tenta o minerva. Virar o
     P nesse ponto seria falso se o minerva gravar o Disco 1 depois.
   - O texto precisa conter `release incompleta` e `do Disco N em Content/`: e o que `app/user_error.go::
     FormatErrorForUser` (ramo 1, `installDiscNumberRE`) traduz para "Esta versao do jogo so funciona com o conteudo
     de instalacao do Disco N ... Baixe tambem o Disco N deste jogo ... e tente novamente". Nao mexer em
     `user_error.go` nem no renderer.
2. `src/server/services/pipeline/companion_content.go::requireInstallContent` — no ramo `case sibling != ""` (onde
   grava o aviso "ainda sera gravado pela tarefa"), registrar o vinculo `gameName -> sibling` com `spec.DiscNumber` e
   `where`. Nos dois ramos de sucesso (`containsInstallSet` e `checked && problem == ""`), esquecer o vinculo de
   `gameName` (junto do `IncompleteRelease.Delete` que ja existe). Nao mudar a decisao de entregar ou falhar.
3. `src/server/app/app.go::LogStatus`, ramo `state == "Ready"` — se P tem vinculo marcado como falho (o Disco 1
   terminou mal enquanto P estava em `Pending FTP`), trocar a entrega por `Error` com o mesmo texto do item 1, em vez
   de anexar o aviso velho de `IncompleteRelease`.

Cuidados: `LogStatus` ja ignora jogo suprimido (removido da Fila): manter o `LogStatus` como unico caminho da troca de
estado (`persistJobState` vem junto; o registro duravel de P ja foi apagado no `Ready`, entao a troca e so em
memoria — nao ressuscita o job no proximo boot). Nao chamar nada que trave `gameProcessingMu` de dentro do settle.
Limitacao aceita (escrever no comentario): apos reiniciar o app o vinculo se perde (o P `Ready` nao e duravel).

Doc-sync: atualizar em `AGENTS.md` (bloco `pipeline/`, frase "Destino ilegivel, pacote manual e tarefa do Disco 1
da mesma release ainda na fila (`pendingInstallDiscJob`) entregam com aviso em `IncompleteRelease`") o que acontece
quando essa tarefa termina sem gravar; e a frase do `app.go`/`LogStatus` no bloco `app/`. `CHANGELOG.md`
`[Unreleased]` `### Fixed` (sem subir versao).

## Teste que prova (falha contra o codigo atual)

- `src/server/services/pipeline/install_content_test.go` (ao lado de `TestPlayableDiscDefersToAQueuedInstallDisc`):
  Disco 2 `requireInstallContent` com o Disco 1 `Queued` -> `LogStatus(play, "Ready", ...)`; depois o Disco 1 vai a
  `Error` e o lane dele e liberado (`RegisterGameJob`/`AcquireGameJob`/`ReleaseGameJob` reais, ou o metodo de
  assentar) -> `JobQueue[play].State == "Error"` e a mensagem cita o Disco 1. Contra o codigo atual fica `Ready`.
- Mesma bateria: (a) Disco 1 `Error` intermediario seguido de `Ready` antes do release do lane -> P continua `Ready`
  (prova que nao vira no erro do meio do fallback); (b) Disco 1 `Ready` -> P continua `Ready` e o vinculo some;
  (c) P em `Pending FTP` quando o Disco 1 falha -> o `LogStatus(P, "Ready", ...)` seguinte vira `Error`; (d) P
  suprimido (removido) -> nada e recriado em `JobQueue`.
- Mutacao: assentar em `LogStatus` a cada `Error` deve reprovar o caso (a).

## Plano de teste da task

- Offline: `go test -count=1 ./app ./services/pipeline ./interfaces/http` em `src/server` (verde, com os casos novos)
  e o build do helper.
- E2E: fica para a Aceitacao (roteiro E2E do doc da demanda).

## Analise do dev (2026-12-14, antes da primeira edicao)

Simbolos abertos nesta sessao (confirmam o Planejamento):

- `app/app.go::LogStatus` — suprimido sai cedo; `Error` loga `[JOB ERROR]` e traduz; `Ready` anexa `IncompleteRelease`;
  grava `JobQueue` e `persistJobState`. Unico escritor de `JobQueue` fora de `queue_resume.go:201` (restauracao no boot).
- `app/app.go::AcquireGameJob`/`ReleaseGameJob` — `gameProcessingMu` e o lane; `ReleaseGameJob` faz `Unlock`. Launchers
  (`handlers.go:599-604`, `:828-833`, `queue_resume.go:83-88`): `defer ReleaseGameJob` registrado ANTES do `defer recover`,
  entao o `LogStatus(.., "Error")` do panico roda antes do release (LIFO): o settle ve o estado final.
- `app/queue_store.go::persistJobState` — `Ready`/`Pending FTP` apagam o registro duravel; `Error` depois disso nao acha
  registro e nao grava: a troca Ready->Error do disco jogavel fica so em memoria (nao ressuscita no boot).
- `services/pipeline/companion_content.go::requireInstallContent` — ramo `sibling != ""` grava o aviso e entrega;
  `::pendingInstallDiscJob` so casa `Queued`/`Processing`/`Pending FTP`, ignora suprimido.
- `app/user_error.go::FormatErrorForUser` ramo 1 — `release incompleta` + `do Disco (\d+) em Content/` -> texto leigo do Disco N.
- `infrastructure/ftp/client.go:620,639` — `Pending FTP` e o reenvio rodam FORA do lane: o `LogStatus(P, "Ready")` do
  reenvio pode correr junto com o settle de outro job.
- Estados de job usados (`grep LogStatus(..., "<estado>"`): Error 51, Processing 87, Ready 25, Queued 3, Pending FTP 3.

Decisoes de desenho (desvios do texto do Planejamento, com o porque):

1. Vinculo em `map[string]installDiscWait` + `installDiscWaitMu` (nao `sync.Map`): o settle precisa ler o estado do
   disco jogavel e marcar/virar ATOMICAMENTE contra o `LogStatus(P, "Ready")` do reenvio FTP (fora do lane). Com `sync.Map`
   sobra a janela "settle le P=Pending FTP; LogStatus le vinculo nao-falho e grava Ready; settle marca falho" -> P fica
   Ready para sempre. O ramo `Ready` do `LogStatus` segura o mesmo mutex ate o `Store`. Ordem de locks:
   `installDiscWaitMu` -> `queueStoreMu` (persistJobState); nada que segura `queueStoreMu` chama `LogStatus`.
2. `requireInstallContent` esquece o vinculo no INICIO (todo ramo) e so o ramo `sibling` registra de novo — cobre os dois
   ramos de sucesso do plano e tambem os ramos `pacote manual`/`ilegivel`/erro, onde um vinculo de uma entrega anterior
   ficaria velho. Nao muda a decisao de entregar ou falhar.
3. `RegisterGameJob` esquece o vinculo do jogo: uma nova execucao do disco jogavel decide de novo; sem isso um vinculo
   marcado falho viraria o `Ready` de uma reexecucao que nem passa pelo ramo `sibling` (ex.:
   `requireInstallContentForISO` com `ProbeISODiscInfo` falho retorna `nil` sem tocar no vinculo).
4. Settle de X: suprimido ou ausente em `JobQueue` ou `Error` -> falhou; `Ready` -> cumpriu (apaga); qualquer outro
   (`Queued`/`Processing`/`Pending FTP`) -> nada. Para cada P vinculado a X que falhou: P suprimido ou `Error` -> so apaga o
   vinculo (nada a reavaliar; `Error` ja nao diz "Pronto"); P `Ready` -> `LogStatus(P, "Error", <release incompleta>)`;
   outro estado -> marca falho (o `Ready` seguinte vira `Error`, item 3 do plano).
5. Settle chamado em `ReleaseGameJob` ANTES do `Unlock`: o pipeline de P (que registra o vinculo) roda no lane, entao
   nao corre com o settle; nada no settle trava `gameProcessingMu`.

Limitacoes (vao no comentario e em Observacoes): vinculo some ao reiniciar o app; X que termina em `Pending FTP` nao
passa de novo por `ReleaseGameJob` quando o reenvio acaba (o settle nao roda para ele).

Testes (falham contra a base): `src/server/app/install_disc_wait_test.go` (settle/LogStatus com lane real:
Register/Acquire/Release) e um caso de ponta a ponta em `install_content_test.go` (`requireInstallContent` registra ->
Disco 1 falha -> Disco 2 `Error`). Mutacao: settle em `LogStatus` a cada `Error` deve reprovar o caso do erro
intermediario.

## Correcao (pipeline 20261214-1244, rodada 1)

- `src/server/app/app.go`:
  - `installDiscWait` + `App.installDiscWaits`/`installDiscWaitMu` — vinculo disco jogavel -> tarefa do Disco N.
  - `AwaitInstallDisc` / `ForgetInstallDiscWait` / `SettleInstallDiscWaits(installJob)` (exportados).
  - `SettleInstallDiscWaits` chamado em `ReleaseGameJob` antes do `Unlock` (regras na Analise, item 4). Para a TASK-0023:
    `handleQueueRemove` chama `d.App.SettleInstallDiscWaits(game)` depois de `SuppressedJobs.Store(game)`; removido conta
    como falha. Pode ser chamado fora do lane (so trava `installDiscWaitMu`; nunca de dentro de um `LogStatus`).
  - `LogStatus` ramo `Ready`: segura o mutex ate o `Store`; vinculo falho -> `state, msg = "Error", <release incompleta>`
    e segue pelo ramo `Error` (`[JOB ERROR]` + `FormatErrorForUser`).
  - `RegisterGameJob`: esquece o vinculo do jogo (Analise, item 3).
- `src/server/services/pipeline/companion_content.go::requireInstallContent`: esquece no inicio, registra no ramo `sibling`.
- `AGENTS.md`: blocos `app.go` (linha do `LogStatus`) e `pipeline/` (frase do `pendingInstallDiscJob`).
- `CHANGELOG.md` `[Unreleased]` `### Fixed`.
- Testes: `install_content_test.go` (5 casos novos de ponta a ponta com o lane real) e `app/install_disc_wait_test.go` (5).


## Validacao

- **Contra a base** (testes novos de `install_content_test.go` commitados antes do codigo, so com API existente):
  `go test -count=1 -run 'TestPlayableDiscTurnsError|TestProviderErrorMid|TestInstallDiscReadyKeeps|TestPlayableDiscPendingFTP|TestRemovedPlayableDisc|TestPlayableDiscDefers' ./services/pipeline`
  -> FAIL em `TestPlayableDiscTurnsErrorWhenTheInstallDiscJobFails` e `TestPlayableDiscPendingFTPTurnsErrorOnItsDelivery`
  com `{State:Ready Message:Gravado no dispositivo! — ATENCAO: o conteudo de instalacao do Disco 1 ainda sera gravado pela
  tarefa "Grand Theft Auto V (World) (Disc 1) (Install)"; ...}` (a Fila do chamado #586); os 3 guardas passam (esperado).
- **Com o fix**, em `src/server`: `go test -count=1 ./app ./services/pipeline ./interfaces/http` -> `ok` x3;
  `go test -count=1 ./...` -> 12 pacotes `ok`, nenhum FAIL.
- **Mutacoes** (copia do `app.go`, restaurada e conferida com `cmp`; `go test -count=1 -timeout 120s ./app ./services/pipeline`):
  - M1 settle a cada `Error` no `LogStatus` em vez do `ReleaseGameJob` -> FAIL `TestProviderErrorMidFallbackDoesNotTurnThePlayableDisc`,
    `TestInstallDiscReadyKeepsThePlayableDiscReady`, `TestInstallDiscRemovedWhileRunningTurnsThePlayableDisc`.
  - M2 sem settle no `ReleaseGameJob` -> FAIL casos 1 e Pending FTP (pipeline) + 3 de `app`.
  - M3 sem `ForgetInstallDiscWait` no `RegisterGameJob` -> FAIL `TestRelaunchedPlayableDiscDecidesAgain`.
  - M4 sem o vinculo falho no `Ready` -> FAIL `TestPlayableDiscPendingFTPTurnsErrorOnItsDelivery`.
  - M5 Disco 1 removido (suprimido) contado como "ainda vai gravar" -> FAIL `TestInstallDiscRemovedWhileRunningTurnsThePlayableDisc`.
  - (Uma 1a versao da M1, com settle sincrono reentrante, travou por deadlock da propria mutacao: processo parado pelo id,
    `app.go` restaurado.)
- **Build do helper:** `python pipeline.py --projeto ... build --bug TASK-0022` -> rc 0 (godsend x64/ia32, `tsc`,
  `renderer:typecheck`).

## Observacoes

- Tarefa do Disco 1 que termina em `Pending FTP` nao passa de novo por `ReleaseGameJob` quando o reenvio FTP acaba
  (`infrastructure/ftp/client.go`): o vinculo fica sem assentar e, se o reenvio falhar de vez, o disco jogavel segue
  "Pronto" com o aviso (comportamento anterior, nao piorado). Sem cenario observado em campo; so anotado.
- Vinculo so em memoria: some ao reiniciar o app (limitacao aceita no Planejamento).
- (revisao, rodada 1) Quando o job do Disco 1 termina `Ready`, o disco jogavel segue com o texto "ATENCAO: o conteudo de
  instalacao do Disco 1 ainda sera gravado pela tarefa ...; o jogo so inicia depois que ela terminar" (o
  `IncompleteRelease` nao e limpo). Verdade depois do fato e comportamento anterior; nao e deste item.

## Estado

- Feito: analise, codigo, testes, AGENTS.md, CHANGELOG, validacao (acima), build rc 0.
- Falta: `entregar --bug TASK-0022` (abre a revisao xhigh).
- Proximo passo: se a revisao reprovar, ler `## Revisao (rodada N)` neste arquivo.

## Revisao (rodada 1)

**Resultado:** aprovada — o disco jogavel entregue "Pronto" a espera do Disco 1 vira `Error` traduzido quando o job do
Disco 1 termina sem gravar (fallback real, panico, remocao durante o job, `Pending FTP`); o `Error` intermediario do
fallback nao vira; as mesmas sondas contra a base reproduzem a Fila do chamado #586.

### Achados
- **menor** `src/server/app/app.go:392` — `SettleInstallDiscWaits` conta o `installJob` ausente de `JobQueue` como
  "terminou sem gravar". `relaunchGame` (`src/server/interfaces/http/queue_resume.go:79`) apaga o jogo de `JobQueue` antes do
  `RegisterGameJob`. Se o usuario clicar "Tentar novamente" no Disco 1 entre o `LogStatus(.., "Error")` final do run velho e
  o `ReleaseGameJob` dele (no `ProcessGameWithFallback`, microssegundos: so o `telemetry.Report` assincrono fica no meio), e
  se o settle cair entre o `Delete` e o `Queued`, o disco jogavel vira `Error` mesmo que o run novo grave o Disco 1. E
  hipotese, sem cenario observado. O efeito seria "Baixe tambem o Disco 1 ... e tente novamente", que se resolve repetindo
  o Disco 2. Fora dessa janela a sonda `TestProbeRetryBetweenErrorAndRelease` mostra o certo: o run velho ve `Queued` e
  nao assenta; quem decide e o run novo. Nao reprova.

### O que rodou
- `go test -count=1 ./app ./services/pipeline ./interfaces/http` (em `src/server`, na lane) -> `ok` x3 (a validacao da
  task). Saida: `C:\projects\.pg-xbox360\reports\TASK-0022-revisao\validacao-3pkgs.txt`.
- `go test -count=1 ./...` (em `src/server`, na lane) -> 12 pacotes `ok`, nenhum FAIL (`...\go-test-all.txt`).
- `python pipeline.py --projeto C:\projects\Downloader-XBOX360-XEX-HDD-Games build --bug TASK-0022` -> rc 0 (godsend
  x64/ia32 + `tsc` + `renderer:typecheck`) (`...\build.txt`).
- `go vet ./app ./services/pipeline` -> rc 0. `gofmt -l` nos 4 `.go`: o blob commitado esta limpo (`git show HEAD:` tem 0
  CR); a copia de trabalho de `install_content_test.go` tem CRLF da conversao do checkout, nada a corrigir. `-race` nao
  roda nesta maquina (sem gcc/cgo); a sonda de concorrencia abaixo cobre a corrida.
- **Base** (`...\base-src`: copia da lane com `app.go` e `companion_content.go` de `git show origin/main:`, sem
  `install_disc_wait_test.go`):
  `go test -count=1 -v -run 'TestPlayableDiscTurnsError|TestProviderErrorMid|TestInstallDiscReadyKeeps|TestPlayableDiscPendingFTP|TestRemovedPlayableDisc|TestPlayableDiscDefers' ./services/pipeline`
  -> FAIL em `TestPlayableDiscTurnsErrorWhenTheInstallDiscJobFails` e `TestPlayableDiscPendingFTPTurnsErrorOnItsDelivery`
  com `{State:Ready Message:Gravado no dispositivo! — ATENCAO: o conteudo de instalacao do Disco 1 ainda sera gravado pela
  tarefa "Grand Theft Auto V (World) (Disc 1) (Install)"; ...}`; os guardas passam, como esperado (`...\base-run.txt`).
- **Sonda de fluxo** `C:\projects\.pg-xbox360\reports\TASK-0022-revisao\lane-src\server\services\pipeline\zz_revisao_probe_test.go`.
  O launcher e igual ao de `handlers.go:599-620` (Register; go { Acquire; defer Release; defer recover->Error; fn }). O
  Disco 2 pega o lane e chama o `requireInstallContent` real com o Disco 1 `Queued`, depois o `LogLocalComplete` real;
  `QueueDir` ligado:
  - lane, `TestProbeRealFallbackFailureTurnsPlayable`: `ProcessGameWithFallback` real com provedores que falham -> Disco 1
    `Error: provedor desconhecido`; Disco 2 `Error: "Esta versão do jogo só funciona com o conteúdo de instalação do Disco 1
    ... Baixe também o Disco 1 ..."`, sem registro duravel (nao volta no boot) -> PASS;
  - lane, `TestProbePanicInInstallDiscTurnsPlayable`: panico no job do Disco 1. O recover loga `Error` antes do Release
    deferido, e o resultado e o mesmo -> PASS;
  - lane, `TestProbeRetryBetweenErrorAndRelease`: "Tentar novamente" no Disco 1 antes do Release do run velho. O run velho
    nao assenta; se o run novo fica `Ready`, o Disco 2 continua `Ready`; se o run novo da `Error`, o Disco 2 vira `Error`
    -> PASS (`...\probe-run.txt`);
  - base (mesma sonda em `base-src`): as 3 FAIL com o Disco 2 `Ready` + "ainda sera gravado pela tarefa ..."
    (`...\probe-base-run.txt`).
- **Sonda de concorrencia** `C:\projects\.pg-xbox360\reports\TASK-0022-revisao\lane-src\server\app\zz_revisao_concurrency_test.go`:
  - `TestProbeSettleRacesFTPReady`: 3000 voltas de `SettleInstallDiscWaits` em paralelo com `LogStatus(Processing)` +
    `LogFTPComplete` do reenvio FTP, com o Disco 2 em `Pending FTP` -> o Disco 2 termina sempre `Error`, o vinculo nunca
    sobra e nada trava;
  - `TestProbeLockOrderStress`: 4 s misturando o lane real (Register/Acquire/Release com settle), `Ready`/`Pending FTP`
    fora do lane, `RegisterGameJob` e `SaveQueueJob`/`LoadQueueJobs` com `QueueDir` -> sem deadlock. PASS.
- **Mutacao M1** (`...\mut-src`: settle a cada `Error` no `LogStatus` e nenhum no `ReleaseGameJob`) ->
  `go test -count=1 -timeout 120s ./app ./services/pipeline` da FAIL em `TestProviderErrorMidFallbackDoesNotTurnThePlayableDisc`,
  `TestInstallDiscReadyKeepsThePlayableDiscReady` e `TestInstallDiscRemovedWhileRunningTurnsThePlayableDisc`. Confere a M1
  do dev (`...\mut-m1-run.txt`).

### Regressao conferida
- Ordem de locks `gameProcessingMu -> installDiscWaitMu -> queueStoreMu`: as funcoes de `app/queue_store.go` que travam
  `queueStoreMu` (`SaveQueueJob`, `SetQueueJobDownload`, `DeleteQueueJob`, `LoadQueueJobs`, `persistJobState`) nao chamam
  `LogStatus` nem travam outro mutex. O settle so chama `LogStatus(.., "Error")`, que nao trava `installDiscWaitMu`, e
  nada nele trava `gameProcessingMu`. Na sonda de estresse, sem deadlock.
- Os 3 launchers (`handlers.go:599-604`, `:828-833`, `queue_resume.go:83-88`) registram `defer ReleaseGameJob` antes do
  `defer recover`, entao o `Error` do panico sai antes do settle (sonda de panico). Fora desses launchers nao ha chamada
  `Pipeline.Process*` (grep sem ocorrencia fora de `launcher(func`/`cLauncher(func`).
- Estado do Disco 1 no Release:
  - `ProcessGameWithFallback` termina em `Ready`/`Pending FTP` (sucesso) ou em `Error` (todas as fontes falharam, ou
    `haltOnLocalStorageFailure`). So retorna sem status em `ErrJobCancelled`, e isso exige jogo suprimido (todo
    `CancelGameJob` dos handlers vem com `SuppressedJobs.Store`) ou relancado (`Queued`).
  - `infrastructure/ftp/client.go` nunca grava `Error`, so `Processing`/`Pending FTP`: o Disco 1 que cai no reenvio FTP
    chega ao Release em `Processing`/`Pending FTP`, o settle nao faz nada e o Disco 2 nao vira por engano.
- `app/queue_store.go::persistJobState` nunca cria registro. O `Error` do Disco 2 depois de `Ready`/`Pending FTP` fica so
  em memoria: a sonda confere `LoadQueueJobs` sem o Disco 2.
- O ramo 1 de `app/user_error.go::FormatErrorForUser` traduz o texto novo
  (`TestIncompleteReleaseTextReachesTheInstallDiscBranch` e as sondas mostram o texto leigo).
- Disco 2 sem destino (`xboxConn == nil`) cai no ramo "pacote manual", antes do ramo `sibling`, e nunca registra vinculo.
  O `Ready to Install` de `handleTrigger`/`IsGameReadyLocally` so existe nesse caso.
- `go test ./...` (a T3 do plano) verde; `TestPlayableDiscDefersToAQueuedInstallDisc` e os vizinhos de
  `install_content_test.go` verdes.
- Escopo do diff (`git diff origin/main...HEAD --stat`): os 5 arquivos reservados, `CHANGELOG.md` (fora da reserva pela
  regra do manual) e o corpo da task. Versao nao subiu; os comentarios citam `[[...]]`; nenhuma `## Correções incidentais`.
