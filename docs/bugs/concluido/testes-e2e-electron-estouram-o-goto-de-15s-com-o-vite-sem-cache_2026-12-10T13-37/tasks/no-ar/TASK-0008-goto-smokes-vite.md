---
tipo: implementacao
demandas: [testes-e2e-electron-estouram-o-goto-de-15s-com-o-vite-sem-cache_2026-12-10T13-37]
depende_de: []
integrado_em: 219b21219dc468dd3dd756fd7edd58aaba3eebe4
---
# Smokes Electron com Vite: page.goto com prazo próprio de 180 s (ampliação)

## Objetivo
Ampliação do bug `testes-e2e-electron-estouram-o-goto-de-15s-com-o-vite-sem-cache_2026-12-10T13-37`: os 4 smokes
abaixo têm o MESMO mecanismo do `badavatar-prepare-e2e.cjs` — `fs.mkdtempSync` + Vite com
`cacheDir: path.join(tempDir, "vite-cache")` (cache frio em toda rodada) + `page.setDefaultTimeout(15_000)` +
`await page.goto(url)` sem opção. Conferido na planning:

| arquivo | mkdtemp | cacheDir | setDefaultTimeout | goto |
|---|---|---|---|---|
| `browse-errors-smoke.cjs` | L51 | L61 | L111 | L113 |
| `browse-queue-dialog-smoke.cjs` | L70 | L79 | L129 | L131 |
| `browse-sort-smoke.cjs` | L61 | L70 | L120 | L122 |
| `home-initial-flow-smoke.cjs` | L63 | L72 | L122 | L124 |

## O que mudar
- Em cada um, `tests/electron/<arquivo>::main`: `await page.goto(url);` -> `await page.goto(url, { timeout: 180_000 });`
  com o mesmo comentário curto citando `[[testes-e2e-electron-estouram-o-goto-de-15s-com-o-vite-sem-cache_2026-12-10T13-37]]`.
- **Não** mexer nos `setDefaultTimeout(15_000)`.
- `CHANGELOG.md` `## [Unreleased]` / `### Fixed`: uma linha (ou acrescentar à da outra task, se já integrada).
- Commit: `fix(e2e): page.goto com prazo próprio nos smokes com Vite (bug: <id>)` (prefixo `TASK-NNNN:` antes).

## Teste que prova / validação
- `node --check` nos 4 arquivos -> exit 0.
- `grep -n "page.goto(url" tests/electron/*-smoke.cjs` -> `{ timeout: 180_000 }` nos 4; `setDefaultTimeout(15_000)`
  intacto.
- Se houver ambiente Electron: `env -u ELECTRON_RUN_AS_NODE node tests/electron/<arquivo>.cjs` em `src/electron-app`
  -> exit 0 em cada. Sem slot, a execução real fica para a Aceitação.

## Plano de teste da task
- Controle positivo: os 4 não foram rodados na detecção; na base podem ou não estourar (depende de quão quente está a
  máquina). Se passarem na base, registrar "sem controle positivo"; o mecanismo é o mesmo do arquivo do bug.
- Regressão: `test:safety` sem `fail` novo.

## Observacoes
- Os 5 arquivos duplicam o mesmo bloco de subida do Vite; um helper comum seria mais limpo, mas está fora do escopo.

## Validacao
- `node --check` nos 4 `tests/electron/{browse-errors,browse-queue-dialog,browse-sort,home-initial-flow}-smoke.cjs` -> exit 0 nos 4.
- `grep -n "page.goto(url\|setDefaultTimeout" src/electron-app/tests/electron/*-smoke.cjs` -> `page.goto(url, { timeout: 180_000 })` nos 4 (L114, L132, L123, L125); `setDefaultTimeout(15_000)` intacto nos 4.
- `node --test tests/unit/*.test.cjs` (parte do `test:safety` sem `tsc`, proibido fora do helper): falhas so por `Cannot find module '../../*.js'` (JS nao compilado na lane), nenhuma ligada a esta mudanca (so .cjs de smoke e CHANGELOG). O `test:safety` completo roda no `entregar` (build + testes).
- Smokes Electron nao rodados: sem slot no modo lote; ficam para a Aceitacao. Sem controle positivo.

## Estado
- Feito: goto com 180 s nos 4 smokes + linha no CHANGELOG `### Fixed`. Proximo: `entregar --bug TASK-0008`.
