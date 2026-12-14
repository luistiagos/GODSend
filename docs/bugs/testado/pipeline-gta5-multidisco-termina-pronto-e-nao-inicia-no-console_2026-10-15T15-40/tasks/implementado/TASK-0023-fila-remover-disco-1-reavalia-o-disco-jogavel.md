---
tipo: implementacao
demandas: [pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40]
depende_de: [TASK-0022]
integrado_em: 06e6c4f40ce556ec856bbdb9c825a3b04c064a1d
---
# Remover da Fila a tarefa do Disco 1 reavalia o disco jogavel que esperava por ela

Bug: `pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40` (T2, ramo "cancelada";
secao "Planejamento (pipeline 20261214-1244)"). Depende da task `fila-disco-jogavel-vira-erro-se-o-disco-1-falha`,
que cria no `App` o vinculo "disco jogavel -> tarefa do Disco 1" e o metodo de assentar.

## Objetivo

O usuario remove da Fila (botao de remover / limpar tudo, rota `/queue/remove`) a tarefa do Disco 1 que um disco
jogavel ja entregue "com aviso" esperava. Hoje o disco jogavel fica "Pronto" com a promessa "o conteudo de instalacao
do Disco 1 ainda sera gravado pela tarefa X" e X nem existe mais. Depois desta task ele vira `Error` com a mensagem
de release incompleta, igual a falha.

Por que o handler e nao so o `ReleaseGameJob`: a tarefa removida enquanto ainda `Queued` nunca chega a
`ReleaseGameJob` (`AcquireGameJob` devolve `false` pelo token cancelado e o launcher retorna antes do `defer`), e a
removida durante o processamento so liberaria o lane quando o pipeline perceber o cancelamento.

## O que mudar

- `src/server/interfaces/http/handlers.go::handleQueueRemove` — nos dois ramos (um jogo e "limpar tudo"), depois de
  `SuppressedJobs.Store(game)` do jogo removido, chamar o metodo de assentar do `App` para esse jogo (como tarefa de
  instalacao). No "limpar tudo" o disco jogavel tambem e suprimido, e o `LogStatus` ignora jogo suprimido: conferir no
  teste que nada volta para `JobQueue`. Comentario citando
  `[[pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40]]`.
- `CHANGELOG.md` `[Unreleased]` (pode ser a mesma entrada da task anterior, complementada).

## Teste que prova (falha contra o codigo sem esta task)

- Novo `src/server/interfaces/http/queue_remove_install_disc_test.go`: disco jogavel `Ready` vinculado a um Disco 1
  `Queued` -> `GET /queue/remove?game=<Disco 1>` pelo handler -> `JobQueue[<Disco 2>].State == "Error"` com
  `release incompleta` e `do Disco 1 em Content/` na mensagem bruta do log (ou o texto traduzido de
  `FormatErrorForUser` na Fila). Segundo caso: `/queue/remove` sem `game` (limpar tudo) -> `JobQueue` vazio, nada
  ressuscitado.

## Plano de teste da task

- Offline: `go test -count=1 ./interfaces/http ./app ./services/pipeline` em `src/server` e o build do helper.
- E2E: fica para a Aceitacao (roteiro E2E do doc da demanda, caminho "sem pendrive").

## Estado

Analise (dev, 2026-12-14), antes do codigo:
- `src/server/interfaces/http/handlers.go::handleQueueRemove` — ramo de um jogo: `CancelGameJob`, `JobQueue.Delete`,
  `DeleteQueueJob`, `IncompleteRelease.Delete`, `SuppressedJobs.Store`, apaga `Ready/<jogo>` e os FTP pendentes. Ramo
  "limpar tudo": o mesmo para cada chave de `JobQueue` + fila duravel. Nenhum dos dois toca o vinculo da TASK-0022.
- `src/server/app/app.go::SettleInstallDiscWaits(installJob)` (TASK-0022) — com `installJob` suprimido trata como
  promessa quebrada: disco jogavel `Ready` e nao suprimido -> `LogStatus(Error, incompleteRelease)`; suprimido, ausente
  ou ja `Error` -> so descarta o vinculo; a caminho (`Pending FTP`) -> `failed`, o `Ready` seguinte vira Error. Nao
  precisa de metodo novo: o handler chama este depois do `SuppressedJobs.Store`.
- "Limpar tudo": assentar DEPOIS do laco (todas as chaves ja suprimidas). Assentar dentro do laco, com o Disco 1 antes
  do Disco 2 na ordem do `Range`, faria `LogStatus` gravar o Disco 2 como Error em `JobQueue`/fila duravel antes de ele
  ser removido; depois do laco o Disco 2 esta suprimido e o vinculo so e descartado.
- `ftp.Service.LoadAllPendingFTPJobs` le `App.PendingFTPDir`: o teste monta `&ftp.Service{App: a}` com `SetupPaths`.

Fazer: chamar `d.App.SettleInstallDiscWaits` nos dois ramos; teste novo
`src/server/interfaces/http/queue_remove_install_disc_test.go` (os 2 casos da task) vermelho sem a chamada.

Nota (2026-12-14, depois da mutacao M3): o risco de "ressuscitar" no limpar tudo com o assentamento dentro do laco nao
existe: o disco jogavel tambem esta em `keys` e e apagado de `JobQueue`/fila duravel na sua vez (e, se vier antes, ja
esta suprimido). Assentar depois do laco ficou por clareza (so descarta vinculos), nao por necessidade; o caso 2 do
teste e guarda de regressao, nao reprova a base.

Feito: codigo + teste + CHANGELOG (commit `TASK-0023: fix(fila): ...`). Falta: build do helper, `## Validacao`, `entregar`.

## Correcao (pipeline 20261214-1244, rodada 1)

- `src/server/interfaces/http/handlers.go::handleQueueRemove` — ramo de um jogo: `d.App.SettleInstallDiscWaits(game)`
  logo depois do `SuppressedJobs.Store`; limpar tudo: `SettleInstallDiscWaits(k)` para cada chave depois do laco. Por
  que: a tarefa do Disco 1 removida ainda `Queued` nunca chega a `ReleaseGameJob` (onde a TASK-0022 assenta), e o disco
  jogavel ficava "Pronto" prometendo uma tarefa inexistente.
- Teste: `src/server/interfaces/http/queue_remove_install_disc_test.go` (2 casos da task).
- `CHANGELOG.md`: a entrada da TASK-0022 complementada.

## Observacoes

- `src/server/interfaces/http/handlers_test.go::TestHandleQueueRetry` falhou 1 vez em `go test ./interfaces/http`
  com `TempDir RemoveAll cleanup: ... pending_queue: The directory is not empty` (escrita assincrona depois do fim do
  teste); 0/10 isolado na base e com o fix, 5/5 verdes no pacote com o fix. Intermitente e anterior a esta task.
- `src/server/services/pipeline::TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice` estourou 60 s uma
  vez, rodando em paralelo com o build do helper; sozinho, o pacote passa (18 s). Pacote nao tocado por esta task.

## Validacao

Em `src/server` (commit 85d68513):
- `go test -count=1 ./interfaces/http ./app ./services/pipeline` -> `ok` nos 3 pacotes (http 1.5 s, app 2.7 s,
  pipeline 18.3 s na execucao sem build concorrente).
- `go test -count=1 -run 'TestRemovingQueuedInstallDisc|TestClearingTheQueue' -v ./interfaces/http` -> 2 PASS.
- Mutacao M1 (sem `d.App.SettleInstallDiscWaits(game)` no ramo de um jogo, = base) -> `TestRemovingQueuedInstallDisc...`
  FAIL: `obtido {State:Ready Message:Gravado no dispositivo! — o conteudo de instalacao do Disco 1 ainda sera gravado
  pela tarefa}`.
- Mutacoes M2/M3 (assentar dentro do laco do limpar tudo, antes/depois de suprimir) -> caso 2 segue verde (20x): ver a
  nota no `## Estado`; o caso 2 e guarda, nao reprova a base.
- `python pipeline.py ... build --bug TASK-0023` -> rc 0 (`build:server` + `tsc` + `renderer:typecheck`).

Estado: validacao concluida; proximo passo `entregar --bug TASK-0023`.
