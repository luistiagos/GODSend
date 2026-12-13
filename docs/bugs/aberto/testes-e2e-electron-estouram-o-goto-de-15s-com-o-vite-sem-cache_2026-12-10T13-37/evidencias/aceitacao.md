---
resultado: passou
base: 6db9cb0d5498cb87e3f3bf6fcefff9c3a7860779
---
# Aceitacao de testes-e2e-electron-estouram-o-goto-de-15s-com-o-vite-sem-cache_2026-12-10T13-37

Lote 2 de Aceitacao (TASK-0015), execucao 20261212-2225. Esta Aceitacao substitui a da TASK-0013 (lote 1), que reprovou
porque o controle positivo nao reproduzia sem um gatilho; a TASK-0014 entregou o gatilho `goto-lento.cjs` e revisou o
Roteiro E2E.

- **Base da execucao (controle positivo):** `0293cc84f83a5e12d3dfe1538ab824acf5dc13eb`, em
  `C:\projects\.pg-xbox360\lanes\cache-0293cc84f83a` (compilada pelo `deploy --at-base --bug TASK-0015`; `git rev-parse HEAD`
  confere; `page.goto(url)` sem opcao nos 5 scripts).
- **Ramo principal do lote (testado):** `6db9cb0d54` na lane wt-1, com TASK-0007 (`db40a232ef`), TASK-0008 (`219b21219d`) e
  TASK-0014 (`6db9cb0d54`). `page.goto(url, { timeout: 180_000 })` nos 5 arquivos.
- Os scripts lancam o Electron por `require("electron")`, resolvido no `node_modules` da propria arvore: na base roda o
  binario da base; na lane, o da lane.
- **Evidencia:** `C:\projects\.pg-xbox360\evidencia\20261212-aceitacao-TASK-0015\` (`base-gatilho-*.log`,
  `lane-gatilho-*.log`, `lane-sem-gatilho-*.log`, `*-resumo.txt`, `lane-unit.log`, `config.json.bak`).
- Ambiente: `slot-request` concedido, `env-wait` AMBIENTE LIVRE.

## Controle positivo (base, com o gatilho)

Em `cache-0293cc84f83a\src\electron-app`, um por vez:
`env -u ELECTRON_RUN_AS_NODE node -r <lane>/src/electron-app/tests/electron/goto-lento.cjs tests/electron/<script>.cjs`.

| Script | rc | tempo | `page.goto: Timeout 15000ms exceeded` | linhas `[goto-lento]` |
|---|---|---|---|---|
| `badavatar-prepare-e2e.cjs` | 1 | 41 s | sim | 2 |
| `browse-errors-smoke.cjs` | 1 | 47 s | sim | 2 |
| `browse-queue-dialog-smoke.cjs` | 1 | 41 s | sim | 2 |
| `browse-sort-smoke.cjs` | 1 | 41 s | sim | 2 |
| `home-initial-flow-smoke.cjs` | 1 | 41 s | sim | 2 |

O sintoma aparece nos 5: o roteiro detecta o defeito.

## T2: ramo principal (lane), com o gatilho

Mesmo comando em `src/electron-app` da lane.

| Script | rc | tempo | `page.goto: Timeout` | resultado |
|---|---|---|---|---|
| `badavatar-prepare-e2e.cjs` | 0 | 91 s | nao | `E2E BadAvatar prepare flow verified across all 5 scenarios.` |
| `browse-errors-smoke.cjs` | 0 | 62 s | nao | 5 PASS |
| `browse-queue-dialog-smoke.cjs` | 0 | 65 s | nao | 3 PASS |
| `browse-sort-smoke.cjs` | 0 | 52 s | nao | 1 PASS |
| `home-initial-flow-smoke.cjs` | 1 | 66 s | nao | `goto` ok, cenario 1 PASS; cenario 2 falha em L147 (`locator.waitFor` no heading `Pendrive com o desbloqueio BadAvatar detectado!`) |

Os 10 logs com gatilho tem 2 linhas `[goto-lento]` cada (o `loadURL` do main e o `goto`): o gatilho estava ativo. A falha
do `home-initial-flow` no cenario 2 e a prevista pelo Roteiro revisado: e o achado
`electron-smoke-home-initial-flow-falha-no-cenario-do-pendrive-preparado_2026-12-12T23-10` (ja em `docs/bugs/aberto/`),
igual na base no lote 1 e independente desta demanda. O `goto`, que e o objeto desta demanda, passou.

## Regressao

- **Rodada sem `-r` na lane:** badavatar rc 0 (51 s, 5 cenarios), browse-errors rc 0 (28 s), browse-queue-dialog rc 0
  (32 s), browse-sort rc 0 (18 s), home-initial-flow rc 1 (30 s, a mesma falha do cenario 2 em L147). Nenhum log tem
  `page.goto: Timeout`.
- `setDefaultTimeout(15_000)` continua nos 5 arquivos (badavatar L164, browse-errors L111, browse-queue-dialog L129,
  browse-sort L120, home-initial-flow L122): as outras esperas nao foram afrouxadas.
- `node --test tests/unit/*.test.cjs` na lane: 552 tests, 552 pass, 0 fail (`lane-unit.log`). Foi so a parte `node --test`
  do `test:safety`, cujo `npm run tsc` e proibido fora do helper; os `.js` da lane ja estavam compilados.
- `git diff --stat 6db9cb0 HEAD -- . ':!docs'` vazio: a lane nao difere do ramo do lote fora de `docs/`.
- `config.json` do userData dev com o mesmo md5 do backup no fim; nenhum `electron.exe` ficou aberto.
