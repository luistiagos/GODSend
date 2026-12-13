---
tipo: implementacao
demandas: [electron-renderer-fila-mostra-erro-de-usb-para-release-incompleta-porque_2026-12-01T14-33]
depende_de: []
integrado_em: 1bccefc3a37810979ae119c0c82876a8bbed61a5
---
# Frase leiga para "release incompleta" no tradutor Go da fila (T2 do bug da Fila/USB)

## Objetivo

Quando a pipeline recusa uma release que não traz o conteúdo de instalação obrigatório (hoje só GTA V, TitleID
`545408A7`, Disco 1), a Fila mostra o texto técnico cru:
`release incompleta: <jogo> exige o conteudo de instalacao do Disco 1 em Content/0000000000000000/545408A7/00000002,
que nao veio no arquivo baixado nem esta no destino (faltam 545408A700000000, ...)`.
Desde a 2.12.139 (T1, `d07b91a`) o renderer não troca mais isso pelo texto de USB, mas o cliente leigo continua sem
saber o que fazer. Esta task faz o tradutor Go devolver uma frase leiga com a ação certa.

## O que mudar

`src/server/app/user_error.go::FormatErrorForUser` — ramo novo, **no grupo 1 (antes de tudo o que testa dígitos)**:
`strings.Contains(lower, "release incompleta")` devolve uma frase em português simples, por exemplo:

> Esta versão do jogo só funciona com o conteúdo de instalação do Disco N, que não veio no arquivo baixado e não está
> no pendrive ou HD. Baixe também o Disco N deste jogo para o mesmo pendrive ou HD, ou escolha outra versão do jogo
> na lista, e tente novamente.

(`N` = o número que vem em `Disco %d` da mensagem crua; se não der para extrair, a frase sem número.)

Por que antes dos dígitos: o ramo 4 testa `strings.Contains(lower, "530")` e o 5 testa `"401"`/`"403"` sem fronteira;
o texto cru traz Title ID e nomes de pacote em hexa, que podem conter esses dígitos.

**Restrições da frase (abra os dois tradutores antes de escrever):**
- Sem caminho `Content/...`, sem Title ID/hexa, sem "release", sem dígitos além do número do disco.
- **Idempotente no Go:** `fallback.go::ProcessGameWithFallback` (L280) traduz e `app.go::LogStatus` (L163) traduz de
  novo. `FormatErrorForUser(FormatErrorForUser(raw))` tem de ser a mesma frase: ela não pode casar nenhum ramo
  (`desconectado`, `nao esta pronto`, `download:`, `archive:`, `corromp`, `530`, `401`...) nem o `goTechnicalLeakRE`.
- **Passa intacta pelo renderer:** `QueuePage.tsx` L114-116 chama `infrastructure/userFriendlyError.ts::formatErrorForUser`
  com `area: "queue"`. A frase não pode casar os passos 6-8 (`530`, `authentication`, `credenciais`, `FTP:`, `4 GB`,
  `corrupt`, `\b(?:7z|rar)\b`, `não está pronto`, `local_root`, errno...) nem o `TECHNICAL_LEAK_PATTERN` (palavras
  inglesas `failed|missing|required|empty|catalog|server`..., `{"`), senão vira outro texto.

`renderer/` **não muda** (decisão T3 no doc da demanda).

## Testes que provam

1. `src/server/app/user_error_test.go::TestFormatErrorForUserTranslatesTechnicalErrors` — caso novo com a mensagem real
   da telemetria 15109 (o literal está em `src/electron-app/tests/unit/userFriendlyError.test.cjs` L91):
   `wantMatch` = trecho da frase nova (ex.: "Disco 1"); `forbidden` = `release incompleta`, `Content/`, `545408A7`,
   `faltam`. Mais uma asserção de idempotência: `FormatErrorForUser(FormatErrorForUser(raw)) == FormatErrorForUser(raw)`.
   Ver o caso **falhar antes** da mudança.
2. `src/electron-app/tests/unit/userFriendlyError.test.cjs` — a frase nova (copiada literal do Go) passa por
   `formatErrorForUser(frase, { area: "queue" })` e volta **igual**. Comentário cita que o literal espelha
   `user_error.go` e o id do bug.
3. Mutação: comentar o ramo novo e ver o teste 1 reprovar (o texto cru volta com `Content/`); restaurar e ver passar.

## Plano de teste da task (validação no modo lote)

- `go test -count=1 ./app/... ./services/pipeline/...` em `src/server`: verde, com o caso novo.
- `npm --prefix src/electron-app run test:safety` (ele mesmo roda `tsc` + `renderer:typecheck` + `node --test
  tests/unit/*.test.cjs`): sem `fail` novo; o caso novo verde.
- E2E fica para a Aceitação (`## Roteiro E2E` do doc da demanda).

## Commit

`TASK-NNNN: fix(fila): ... (bug: electron-renderer-fila-mostra-erro-de-usb-para-release-incompleta-porque_2026-12-01T14-33)`,
comentário no código cita `[[electron-renderer-fila-mostra-erro-de-usb-para-release-incompleta-porque_2026-12-01T14-33]]`;
entrada em `## [Unreleased]` / `### Fixed` do `CHANGELOG.md`; sem subir versão.

## Observações

- Fora desta task, sem cenário concreto hoje: os ramos `530`/`401`/`403` do Go (L94, L108) e `530`/`4 GB` do renderer
  (passos 6 e 8) casam dígitos dentro de números maiores ("1530 MB", "14 GB", Title ID `4D5307E6`). Não se achou
  mensagem real que caia neles; fica registrado.

## Estado

- Feito (2026-12-12): `src/server/app/user_error.go::FormatErrorForUser` ganhou o ramo `release incompleta` como primeiro
  teste do grupo 1 (antes de qualquer ramo de dígitos), com `installDiscNumberRE` (`(?i)\bdo Disco (\d+) em Content/`, o
  formato de `companion_content.go::requireInstallContent` L397) para o número do disco; sem número, frase com "outro disco".
  Testes: `user_error_test.go` (caso 15109, caso sem número, `TestFormatErrorForUserReleaseIncompletaIsIdempotent` com
  dupla tradução e `LogStatus`) e `userFriendlyError.test.cjs` (as duas frases intactas com `area: "queue"`). CHANGELOG em
  `[Unreleased]/Fixed`.
- Antes do ramo, o caso 15109 e o sem número reprovaram (o texto cru voltou com `Content/`).
- Validação feita (ver `## Validacao`). Próximo passo: `entregar --bug TASK-0010`.

## Validacao

- `go test -count=1 ./app/... ./services/pipeline/...` em `src/server` -> `ok godsend/app`, `ok godsend/services/pipeline`
  (rc 0), com os casos novos.
- Antes do ramo: `go test -count=1 -run FormatErrorForUser ./app/` -> FAIL nos casos `release_incompleta_becomes_layman_install-disc_guidance`
  e `release_incompleta_without_disc_number` (texto cru com `Content/` voltou).
- Mutação (`if false && strings.Contains(lower, "release incompleta")`): os mesmos dois casos reprovam; restaurado, `ok`.
- `npm --prefix src/electron-app run test:safety` (tsc + renderer:typecheck + unit) e `node --test tests/unit/*.test.cjs`:
  551 testes, 550 pass, 1 fail. O caso novo `a frase leiga do Go para 'release incompleta' chega intacta na Fila` passa.
  A falha, `verify-go-binaries expand('windows-all') expands to all present windows targets`, é do ambiente e não vem
  desta task: `scripts/verify-go-binaries.js::expand` (L62-66) só inclui `windows-x64` se `dist/godsend-windows-x64.exe`
  existir, e o `dist/` desta lane só tem `tools/` (nada foi buildado aqui). O diff não toca esse script nem o `dist/`.
