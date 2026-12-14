---
tipo: implementacao
demandas: [pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40]
depende_de: [TASK-0022]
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
