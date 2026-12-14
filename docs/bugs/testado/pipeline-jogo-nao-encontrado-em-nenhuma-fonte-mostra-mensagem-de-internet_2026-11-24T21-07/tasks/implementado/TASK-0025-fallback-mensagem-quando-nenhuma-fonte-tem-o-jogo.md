---
tipo: implementacao
demandas: [pipeline-jogo-nao-encontrado-em-nenhuma-fonte-mostra-mensagem-de-internet_2026-11-24T21-07]
depende_de: []
integrado_em: edc2efc0ed0e6cc0e911fca1c9bd890351b67fbe
---
# Fallback: mensagem da fila escolhe o erro que explica a falha, e diz "nenhuma fonte tem o jogo" quando todas só não o têm

Demanda: `docs/bugs/aberto/pipeline-jogo-nao-encontrado-em-nenhuma-fonte-mostra-mensagem-de-internet_2026-11-24T21-07` (item 2 da Resolução proposta).

## Objetivo

Em `src/server/services/pipeline/fallback.go::ProcessGameWithFallback`, a mensagem da fila (`userMsg`, linha
~274-282) vem de `FormatErrorForUser(reportedErr)`, e `reportedErr` é o **primeiro** erro que não é
`isCatalogMissError`. Isso serve à telemetria, mas para o usuário escolhe mal:

- caso #437 (erros 14764/14765, Original Xbox): HF `plataforma xbox nao suportada no HuggingFace` + IA
  `not found in Internet Archive` + Minerva `sem fontes ativas (seeders: 0)` — nenhuma fonte tem o jogo, e a tela
  falou de internet/VPN/antivírus;
- se o IA não acha o título e o Minerva falha por rede (estagnado, timeout), o usuário deveria ver a mensagem de
  rede (o erro do Minerva), não a de catálogo do IA. Só a task de `user_error.go` faria essa combinação piorar.

Regra nova, **só para `userMsg`**:
1. erro de "indisponibilidade da fonte" = `isCatalogMissError(err)`, ou `not found in Internet Archive` SEM
   `coleção IA indisponível` (esse sufixo vem de `services/cache/ia.go::FindEntry` quando todas as coleções
   falharam, inclusive por rede — conta como falha real), ou `Minerva sem fontes ativas`;
2. `userMsg` = `FormatErrorForUser` do **primeiro erro que NÃO é de indisponibilidade** (ordem dos provedores);
3. se todos os erros registrados foram de indisponibilidade (e houve ao menos um), `userMsg` = frase nova, por
   exemplo: *"Este jogo não foi encontrado em nenhuma das fontes de download agora (nenhuma delas tem o arquivo
   disponível). Escolha outra versão do jogo na lista ou tente novamente mais tarde."*
4. sem nenhum erro registrado: mantém o texto atual.

## O que mudar

- `src/server/services/pipeline/fallback.go`:
  - helper novo (ex.: `isSourceUnavailableError(err error) bool`) ao lado de `isCatalogMissError`;
  - a escolha de `userMsg` extraída numa função pura testável (ex.: `fallbackUserMessage(errs []error) string`,
    ou um `userErr` guardado em `recordError` — o `recordError` já é chamado também no retry irrestrito);
  - **intocados:** `reportable`, `reportedErr`, `reportedProvider`, `isCatalogMissError` e o
    `telemetry.Report` (o erro `not found in Internet Archive` continua indo à telemetria; CHANGELOG 2.12.132);
    o caminho `haltOnLocalStorageFailure` (retorna antes e tem mensagem própria).
  - comentário citando `[[pipeline-jogo-nao-encontrado-em-nenhuma-fonte-mostra-mensagem-de-internet_2026-11-24T21-07]]`.
- A frase nova precisa sobreviver a DOIS passes sem mudar: `app.go::LogStatus` (state "Error") roda
  `FormatErrorForUser` de novo, e `renderer/components/QueuePage.tsx` roda
  `infrastructure/userFriendlyError.ts::formatErrorForUser(area: "queue")`. Evitar na frase: `download:` /
  `download failed`, dígitos como 401/403/530, `extract`, `corromp`, `estagnado`, `4 GB` e palavras em inglês do
  `TECHNICAL_LEAK_PATTERN` (`failed`, `not found`, `catalog`, `server`, `timeout`...). A frase acima passa (conferir
  com os testes).
- `src/electron-app/tests/unit/userFriendlyError.test.cjs`: um caso "a frase leiga do Go para nenhuma fonte chega
  intacta na Fila" (padrão do teste de "release incompleta", linha ~108), literal espelhando o Go.
- `CHANGELOG.md`, `## [Unreleased]` / `### Fixed`.

## Teste que prova

- `src/server/services/pipeline/fallback_test.go` (função pura):
  1. HF `plataforma xbox nao suportada no HuggingFace` + IA `IA search failed: not found in Internet Archive:
     Crash Nitro Kart (USA)` + Minerva `Minerva torrent failed: Minerva sem fontes ativas (peers: 52, seeders: 0)
     por 45s` → frase de "nenhuma das fontes"; sem "internet", "VPN", "antivírus";
  2. IA not found + Minerva `... estagnado ...` (ou `dial tcp ... i/o timeout`) → mensagem de internet (erro do
     Minerva);
  3. IA `not found in Internet Archive: X (coleção IA indisponível: ...)` + Minerva catálogo ausente → mensagem de
     internet;
  4. só catálogo ausente (HF + Minerva `jogo nao encontrado no catalogo`) → frase de "nenhuma das fontes";
  5. `FormatErrorForUser(frase nova) == frase nova` (idempotência do `LogStatus`).
- Telemetria: se for viável sem rede, um teste de `ProcessGameWithFallback` que confira o `reportedErr` do caso 1
  continua sendo o do IA; senão, a revisão do diff mostra que `reportable/reportedErr/telemetry.Report` não mudaram.
- Estragar de propósito (voltar `userMsg` a `FormatErrorForUser(summaryErr)`) deve reprovar os casos 1 e 4.

## Plano de teste da task

- Offline: `go test -count=1 ./services/pipeline/ ./app/` em `src/server` verde; `go test -count=1 ./...` sem
  `fail` novo; `node --test tests/unit/userFriendlyError.test.cjs` (depois do `tsc` do build do helper) verde.
- E2E: no roteiro da Aceitação da demanda (a frase nova na Fila para um título que nenhuma fonte tem).

## Correção (pipeline 20261214-1244, rodada 1)

- `src/server/services/pipeline/fallback.go`:
  - `isSourceUnavailableError` (novo): `isCatalogMissError`, ou `not found in internet archive` sem `coleção ia indisponível`
    (comparação em minúsculas), ou `minerva sem fontes ativas` (texto de `infrastructure/torrent/torrent.go:590`).
  - `noSourceHasGameMessage` (const) e `fallbackUserMessage(errs []error) string` (pura): sem erro → texto antigo; senão
    `FormatErrorForUser` do 1º erro que não é indisponibilidade; todos indisponíveis → frase nova.
  - `ProcessGameWithFallback`: `recordError` acumula `attemptErrs` (também no retry irrestrito); `userMsg =
    fallbackUserMessage(attemptErrs)`. `lastErr`/`summaryErr` saíram (só alimentavam `userMsg`; o Go recusaria `lastErr` não
    lido). **Intocados:** `reportable`, `reportedErr`, `reportedProvider`, `isCatalogMissError`, `telemetry.Report`,
    `haltOnLocalStorageFailure` (o diff só muda um comentário que citava `lastErr`).
- `src/server/services/pipeline/fallback_test.go::TestFallbackUserMessage`: os 5 casos do plano (o 2 em duas variantes:
  Minerva `sem resposta`+`ErrDownloadStalled` e `dial tcp ... i/o timeout`), frase sem internet/VPN/antivírus, idempotência
  do `FormatErrorForUser`, e lista vazia mantém o texto antigo.
- `src/electron-app/tests/unit/userFriendlyError.test.cjs`: frase nova intacta em `formatErrorForUser(area: "queue")` e sem
  `hasTechnicalErrorLeak`.
- `CHANGELOG.md` `[Unreleased]/### Fixed`.
- Telemetria: sem teste de `ProcessGameWithFallback` (precisa de `Service` com provedores reais/rede); a prova é o diff (acima).

## Validacao

- `go test -count=1 ./services/pipeline/ ./app/` (em `src/server`) → `ok godsend/services/pipeline`, `ok godsend/app`.
- Mutação: `fallbackUserMessage` com a regra antiga (1º erro não `isCatalogMissError`, senão o último, via
  `FormatErrorForUser`) → `TestFallbackUserMessage` FAIL nos casos "todas indisponiveis (chamado #437)" (veio a mensagem de
  internet) e "so catalogo ausente"; restaurado → ok.
- `go test -count=1 ./...` (em `src/server`) → rc 0, 12 pacotes `ok`, nenhum FAIL.
- `npm --prefix src/electron-app run test:safety` → rc 0, 557 pass / 0 fail (inclui "a frase leiga do Go para 'nenhuma
  fonte tem o jogo' chega intacta na Fila").
- `git diff` de `fallback.go`: nenhuma linha de `reportable`, `reportedErr`, `reportedProvider`, `isCatalogMissError` ou
  `telemetry.Report` alterada (só o comentário que citava `lastErr`).

## Estado

Feito: correção, testes, CHANGELOG e validação individual. Falta: `entregar --bug TASK-0025` (integração) e o E2E da
Aceitação da demanda (frase nova na Fila para um título que nenhuma fonte tem).
