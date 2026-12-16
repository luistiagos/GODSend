---
tipo: implementacao
demandas: [testes-e2e-electron-estouram-o-goto-de-15s-com-o-vite-sem-cache_2026-12-10T13-37]
depende_de: []
integrado_em: db40a232ef321bbd2f87f09839cabd951fd50ebc
---
# E2E badavatar-prepare: page.goto com prazo próprio de 180 s (Vite com cache frio)

## Objetivo
`src/electron-app/tests/electron/badavatar-prepare-e2e.cjs` deve passar sem cópia modificada nesta máquina. Hoje o
`page.goto(url)` (L166) herda o `page.setDefaultTimeout(15_000)` (L164) e estoura, porque o Vite sobe com
`cacheDir` numa pasta temporária nova a cada rodada (L29/L38) e otimiza as dependências do zero na 1ª requisição.

## O que mudar
- `tests/electron/badavatar-prepare-e2e.cjs::main` L166: `await page.goto(url);` ->
  `await page.goto(url, { timeout: 180_000 });` com um comentário curto acima: o Vite otimiza as dependências do zero
  (cache temporário) e isso passa dos 15 s; cite `[[testes-e2e-electron-estouram-o-goto-de-15s-com-o-vite-sem-cache_2026-12-10T13-37]]`.
- **Não** mexer no `setDefaultTimeout(15_000)`: as outras esperas continuam com 15 s.
- `CHANGELOG.md` `## [Unreleased]` / `### Fixed`: uma linha (teste E2E, não produto) com o link do doc do bug.
- Commit: `fix(e2e): page.goto com prazo próprio no badavatar-prepare-e2e (bug: <id>)` (prefixo `TASK-NNNN:` antes).

## Teste que prova / validação
- `node --check tests/electron/badavatar-prepare-e2e.cjs` -> exit 0.
- `grep -n "page.goto(url" tests/electron/badavatar-prepare-e2e.cjs` -> `{ timeout: 180_000 }`;
  `grep -n "setDefaultTimeout(15_000)"` continua presente.
- Se o dev tiver o slot/ambiente para Electron: em `src/electron-app` da lane,
  `env -u ELECTRON_RUN_AS_NODE node tests/electron/badavatar-prepare-e2e.cjs` -> exit 0, 5 cenários.
  Sem slot, a execução real fica para a Aceitação.

## Plano de teste da task
- Controle positivo: na base, o mesmo comando falha com `page.goto: Timeout 15000ms exceeded` (2/2 na detecção).
- Com o fix: exit 0, sem a mensagem de timeout.
- Regressão: `npm --prefix src/electron-app run test:safety` sem `fail` novo (base 258/0).

## Estado
Feito: fix em d4604d4 (`badavatar-prepare-e2e.cjs::main` L168 `page.goto(url, { timeout: 180_000 })` + CHANGELOG `### Fixed`). Validação abaixo. Próximo: `entregar --bug TASK-0007`.

## Validacao
- `node --check tests/electron/badavatar-prepare-e2e.cjs` -> exit 0.
- `grep -n "page.goto(url\|setDefaultTimeout(15_000)"` -> L164 `page.setDefaultTimeout(15_000);` intacto; L168 `await page.goto(url, { timeout: 180_000 });`.
- `env -u ELECTRON_RUN_AS_NODE node tests/electron/badavatar-prepare-e2e.cjs` (em `src/electron-app` da lane) -> `E2E BadAvatar prepare flow verified across all 5 scenarios.`, exit 0, sem `Timeout 15000ms`.
- `npm run test:safety` -> 550 testes, 549 pass, 1 fail: `verify-go-binaries expand('windows-all') expands to all present windows targets`. Fora desta mudança (o arquivo alterado não está em `tests/unit/*.test.cjs`). O teste depende dos binários Go presentes na lane, que não tem build do servidor. A contagem difere da base citada (258/0) porque a suíte cresceu.

## Observacoes
- `verify-go-binaries expand('windows-all')` falha numa lane sem os binários Go compilados (depende do ambiente). Fica para conferir na integração, que faz build.
