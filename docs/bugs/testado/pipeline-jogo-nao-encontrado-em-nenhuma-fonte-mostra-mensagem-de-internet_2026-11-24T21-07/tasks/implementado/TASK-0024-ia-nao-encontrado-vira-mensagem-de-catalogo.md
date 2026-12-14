---
tipo: implementacao
demandas: [pipeline-jogo-nao-encontrado-em-nenhuma-fonte-mostra-mensagem-de-internet_2026-11-24T21-07]
depende_de: []
integrado_em: 1601c07da088f0fc5a399d34718620b7f2b39032
---
# FormatErrorForUser: "not found in Internet Archive" vira mensagem de catálogo, não de internet

Demanda: `docs/bugs/aberto/pipeline-jogo-nao-encontrado-em-nenhuma-fonte-mostra-mensagem-de-internet_2026-11-24T21-07` (item 1 da Resolução proposta).

## Objetivo

`app.FormatErrorForUser("IA search failed: not found in Internet Archive: <título>")` hoje devolve
"Não foi possível baixar o jogo pela internet agora. Verifique se sua internet está funcionando, pause VPN ou
antivírus..." (provado em 2026-12-14, programa descartável chamando a função da base `3f8c9e0e`). O título
simplesmente não existe no IA; internet, VPN e antivírus não são a causa. Deve devolver a frase de catálogo
que já existe (a mesma de `not found in minerva`):
"Este jogo não está disponível para download neste catálogo no momento. Tente escolher outra versão do jogo na lista ou tente novamente mais tarde."

Este ramo vale para TODO caminho que grava o erro do IA na fila, não só o fallback: `ProcessGame`,
`ProcessGenericGame` e `ProcessDigital` (`interfaces/http/handlers.go` ~750-754 e ~867) chamam
`App.LogStatus(game, "Error", err.Error())`, e `app.go::LogStatus` passa por `FormatErrorForUser`.

## O que mudar — `src/server/app/user_error.go::FormatErrorForUser`

- No bloco "1. Missing local ISO or game unavailable in online catalog" (antes do bloco "5. Network",
  onde `ia search failed` casa e leva à mensagem de rede), acrescentar a condição:
  `strings.Contains(lower, "not found in internet archive") && !strings.Contains(lower, "coleção ia indisponível")`
  → a frase de catálogo acima.
- **A exceção `coleção ia indisponível` é obrigatória.** `services/cache/ia.go::FindEntry` monta
  `not found in Internet Archive: <título> (coleção IA indisponível: <ids>)` quando TODAS as coleções
  candidatas falharam no `DoIAMetaFetch` (`LiveSearchIA`, ia.go:633) — isso inclui falha de rede, e aí a
  mensagem de internet continua sendo a certa. Esse texto segue caindo no bloco 5 como hoje.
- Comentário citando `[[pipeline-jogo-nao-encontrado-em-nenhuma-fonte-mostra-mensagem-de-internet_2026-11-24T21-07]]`.
- **Não mexer** em `services/pipeline/fallback.go::isCatalogMissError` nem na telemetria: o erro
  `not found in Internet Archive` continua reportável (foi ele que revelou as coleções `_part1/_part2` sumidas,
  CHANGELOG 2.12.132). A mudança é só no texto ao usuário.
- `CHANGELOG.md`, `## [Unreleased]` / `### Fixed` (manual do projeto; sem subir versão).

## Teste que prova — `src/server/app/user_error_test.go`

Casos novos em `TestFormatErrorForUserTranslatesTechnicalErrors` (ou teste próprio):
1. `IA search failed: not found in Internet Archive: Crash Nitro Kart (USA)` → contém "não está disponível para
   download neste catálogo"; proibido "internet", "VPN", "antivírus", "Internet Archive".
2. `IA search failed: not found in Internet Archive: X (coleção IA indisponível: microsoft_xbox_c_part1)` →
   continua a mensagem de internet (contém "internet").
3. `IA search failed: dial tcp: lookup archive.org: no such host` → continua a mensagem de internet.
4. Idempotência: `FormatErrorForUser(FormatErrorForUser(caso 1)) == FormatErrorForUser(caso 1)` (o `LogStatus`
   traduz de novo).

Estragar de propósito (tirar a condição nova) deve reprovar o caso 1.

## Plano de teste da task

- Offline: `go test -count=1 ./app/` em `src/server` verde com os casos acima; `go test -count=1 ./...` sem
  `fail` novo (linha de base: rc 0).
- A frase de catálogo já passa intacta pelo `formatErrorForUser(area: "queue")` do renderer (já é a frase do
  Minerva em produção): nada a mudar no Electron.
- E2E: no roteiro da Aceitação da demanda.

## Correção (pipeline 20261214-1244, rodada 1)

- `src/server/app/user_error.go::FormatErrorForUser`: bloco "1. ... online catalog" ganhou `not found in internet archive` && !`coleção ia indisponível` → frase de catálogo. Sem a exceção, cai no bloco 5 (internet) como antes.
- `src/server/app/user_error_test.go::TestFormatErrorForUserIANotFoundIsCatalogMessage`: casos 1-4 do plano.
- `CHANGELOG.md` `[Unreleased]/### Fixed`.

## Validacao

- `go test -count=1 ./app/` (src/server): `ok godsend/app`.
- Mutação (condição nova trocada por `false`): `--- FAIL: TestFormatErrorForUserIANotFoundIsCatalogMessage`; restaurado.
- `go test -count=1 ./... | grep -E "^(FAIL|---)"`: vazio (sem fail).

## Estado

Feito e validado; próximo: `entregar --bug TASK-0024`.
