---
tipo: implementacao
demandas: [electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]
depende_de: []
---
# Falta de memória/recursos do Windows na preparação do jogo para a cadeia com mensagem de PC, não de internet

## Objetivo

No caso real (erro 18112), a conversão GOD falhou com `write ...\Data0039: Não existem recursos de sistema
suficientes para concluir o serviço solicitado.` (Win32 1450; 0,6 s depois o Go morreu com `errno=1455`, arquivo de
paginação pequeno). O texto não está em `isLikelyLocalStorageError`, a cadeia seguiu e
`fallback.go::fallbackUserMessage` mostrou o primeiro erro ("Download failed: ... muito lento" do `ia`) →
"Não foi possível baixar o jogo pela internet agora". Outra fonte não resolve falta de memória do PC: a cadeia tem de
parar como para com disco cheio (`ErrLocalStaging`), com uma frase que mande fechar programas.

## O que mudar

- `src/server/services/pipeline/local_resilient.go`: um predicado novo (ex. `isSystemResourcesError`) com os textos,
  em minúsculas e comparados como os outros, em português e inglês:
  - `insufficient system resources exist to complete the requested service` (1450, en) e
    `não existem recursos de sistema suficientes` / `nao existem recursos de sistema suficientes` (pt-BR);
  - `the paging file is too small for this operation to complete` (1455, en) e
    `o arquivo de paginação é muito pequeno` / `o arquivo de paginacao e muito pequeno` (pt-BR);
  - `not enough memory resources are available` / `não há recursos de memória suficientes` (8/14, en/pt).
  Chamado de dentro de `isLikelyLocalStorageError` (l. 322). Com isso, `classifyLocalStorageFailure` embrulha a fase
  `convert-god` (e `extract-*`/`download-*`, pelo `hostStagedPhase`) em `ErrLocalStaging` e a cadeia para em
  `fallback.go::haltOnLocalStorageFailure`.
- `src/server/services/pipeline/fallback.go::localStagingMessage` (l. 31): ramo antes do fim genérico, para o novo
  predicado: "O computador ficou sem memória enquanto preparava o jogo. Feche outros programas abertos (navegador,
  jogos) e clique em tentar novamente; o download já concluído é reaproveitado." — a frase é lida duas vezes
  (`LogStatus` chama `app.FormatErrorForUser` de novo): ela precisa sair **igual** dessa segunda passada (não pode
  conter `download:`, `download failed`, caminho, nem as palavras das outras seções de `app/user_error.go`). A Fila
  ainda passa o texto por `src/electron-app/infrastructure/userFriendlyError.ts::formatErrorForUser(area: "queue")`
  (`renderer/components/QueuePage.tsx` l. 124-126); a frase acima foi conferida pela revisão do plano e sai **igual**
  dele (sonda `node` sobre uma cópia do `.ts`). Se mudar a frase, confira de novo do mesmo jeito (o arquivo não entra
  nesta task).
- `CHANGELOG.md` `[Unreleased]` / `### Fixed`, com o id do bug `[[electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]]`.

Não mexer em `fallbackUserMessage` (escolha do primeiro erro é decisão registrada:
`[[pipeline-jogo-nao-encontrado-em-nenhuma-fonte-mostra-mensagem-de-internet_2026-11-24T21-07]]`).

## Teste que prova

- `src/server/services/pipeline/local_resilient_test.go`: em `TestLikelyLocalStorageError` (ou teste novo) as
  mensagens acima, inclusive a literal do log (`iso2god: part 39: write data: write C:\x\Data0039: Não existem recursos
  de sistema suficientes para concluir o serviço solicitado.`), são reconhecidas; em
  `TestExtractionErrorClassificationsDoNotOverlap` nenhuma delas é `isArchiveIntegrityError`;
  `classifyLocalStorageFailure(nil, "convert-god", err)` dá `errors.Is(_, ErrLocalStaging)`.
- `src/server/services/pipeline/fallback_test.go`: `localStagingMessage` dessa falha tem "sem memória" e não é a
  mensagem de internet (`internetMsg`, l. 62); `app.FormatErrorForUser(msg) == msg`.

## Plano de teste da task (validação do dev, modo lote)

`go test -count=1 ./services/pipeline/ ./app/` em `src/server` verde, e `build` do helper (compila o Go). Os testes
novos falham sem o predicado. A falta de memória real não se reproduz pela UI nesta máquina: a prova é o teste.

## Correcao (pipeline 20270101-2216, rodada 1)

- `src/server/services/pipeline/local_resilient.go::isSystemResourcesError` (novo): textos do Windows 1450, 1455 e 8/14
  em en e pt-BR (com e sem acento), em minusculas, por `strings.Contains`, como `isDiskFullError`. Chamado em
  `isLikelyLocalStorageError` logo apos `isDiskFullError`; com isso `classifyLocalStorageFailure` embrulha as fases
  `download-*`/`extract-*`/`convert-*` em `ErrLocalStaging` e `haltOnLocalStorageFailure` para a cadeia.
- `src/server/services/pipeline/fallback.go::localStagingMessage`: ramo `isSystemResourcesError` antes do texto generico,
  devolvendo a constante `systemResourcesMessage` (a frase do plano, sem mudanca; a sonda do renderer da revisao do
  plano continua valendo). `fallbackUserMessage` nao foi tocada.
- Testes: `local_resilient_test.go::TestSystemResourcesErrorHaltsChainAsLocalStaging` (as 9 mensagens, inclusive a
  literal do log 18112: storage sim, integridade nao, `ErrLocalStaging` em convert-god/extract/download; disco cheio nao
  e memoria), `TestExtractionErrorClassificationsDoNotOverlap` ganhou as 9 mensagens;
  `fallback_test.go::TestLocalStagingMessageForSystemResources` (frase tem "sem memória", nao e `internetMsg`, nao
  vaza caminho, `app.FormatErrorForUser(msg) == msg`).
- `CHANGELOG.md` `[Unreleased]` / `### Fixed`.

## Estado

- Feito: codigo, testes, CHANGELOG (commit `86fdec80`), validacao (abaixo).
- Falta: `entregar --bug TASK-0065` (abre a revisao do codigo).

## Validacao

- `go test -count=1 ./services/pipeline/ ./app/` em `src/server`: `ok godsend/services/pipeline 18.608s`,
  `ok godsend/app 1.482s`. Com `-run 'SystemResources|LikelyLocalStorage|DoNotOverlap|LocalStaging|FallbackUserMessage' -v`:
  PASS em `TestSystemResourcesErrorHaltsChainAsLocalStaging`, `TestLocalStagingMessageForSystemResources`,
  `TestExtractionErrorClassificationsDoNotOverlap`, `TestLikelyLocalStorageError`, `TestLocalStagingMessageHidesRawDiskFullText`,
  `TestFallbackUserMessage`.
- Contraprova: `isSystemResourcesError` forcado a `false` (copia restaurada depois, `git diff` so com o fix): FAIL em
  `TestLocalStagingMessageForSystemResources`, `TestSystemResourcesErrorHaltsChainAsLocalStaging` e
  `TestExtractionErrorClassificationsDoNotOverlap` (72 linhas de assercao falhando).
- `python pipeline.py ... build --bug TASK-0065`: rc=0 (build:server + tsc + renderer:typecheck).
