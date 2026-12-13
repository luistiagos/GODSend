---
resultado: reprovou
base: 1bccefc3a37810979ae119c0c82876a8bbed61a5
---
# Aceitacao de testes-e2e-electron-estouram-o-goto-de-15s-com-o-vite-sem-cache_2026-12-10T13-37

Lote 1 de Aceitacao, execucao 20261212-2225. Base da execucao (controle positivo): `0293cc84f83a5e12d3dfe1538ab824acf5dc13eb`
em `C:\projects\.pg-xbox360\lanes\cache-0293cc84f83a` (compilada pelo `deploy --at-base`; `page.goto(url)` sem opcao nos 5
scripts). Ramo principal do lote: `1bccefc3a3` na lane wt-3. A lane contem TASK-0007 (`db40a232ef`) e TASK-0008
(`219b21219d`) e tem `page.goto(url, { timeout: 180_000 })` nos 5 arquivos.

Evidencia: `C:\projects\.pg-xbox360\evidencia\20261212-aceitacao-TASK-0013\` (`base-*.log`, `lane-*.log`, `*-resumo.txt`,
`lane-unit.log`, `config.json.bak`, conferido igual no fim).

## Motivo da reprovacao: controle positivo nao reproduziu

**Esperado (Roteiro E2E):** na base, `env -u ELECTRON_RUN_AS_NODE node tests/electron/badavatar-prepare-e2e.cjs` sai != 0
com `page.goto: Timeout 15000ms exceeded`.
**Observado:** na base, exit 0 em 63 s e `E2E BadAvatar prepare flow verified across all 5 scenarios.`. Nenhum dos 10
logs (5 da base, 5 da lane) tem mensagem de `page.goto` ou de timeout no goto. O cache do Vite estava frio: cada script cria
pasta `mkdtemp` nova, igual na deteccao. A maquina estava ociosa (`env-wait`: AMBIENTE LIVRE).

Assim o roteiro nao detecta o defeito nesta maquina hoje: o `goto` com 15 s nao estoura na base, e o "passou" na lane
nao prova a correcao. O codigo das tasks esta correto (o grep confirma o prazo proprio no `goto`, `setDefaultTimeout(15_000)`
continua nas outras esperas e nao ha regressao), mas a demanda ficou sem prova. Sugestao para a correcao/planning: o
sintoma depende da carga da maquina, entao a prova precisa de um gatilho reprodutivel. Exemplo: medir o tempo do `goto`
na base e mostrar a margem, ou forcar o frio de verdade (cache de disco do SO / `node_modules/.vite` limpo, ou
`optimizeDeps.force`). Outra saida e aceitar a prova estatica (grep + `node --check`) como `fecha_por`.

## Resultados por item

| Script | Base 0293cc84 (sem fix) | Lane 1bccefc3 (com fix) |
|---|---|---|
| `badavatar-prepare-e2e.cjs` | rc 0, 63 s, 5/5 cenarios | rc 0, 56 s, 5/5 cenarios |
| `browse-errors-smoke.cjs` | rc 0, 27 s, 5 PASS | rc 0, 30 s, 5 PASS |
| `browse-queue-dialog-smoke.cjs` | rc 0, 30 s, 3 PASS | rc 0, 34 s, 3 PASS |
| `browse-sort-smoke.cjs` | rc 0, 17 s, 1 PASS | rc 0, 16 s, 1 PASS |
| `home-initial-flow-smoke.cjs` | rc 1, 31 s (*) | rc 1, 29 s (*) |

(*) Nos dois, o `goto` passou e o cenario 1 deu PASS. O cenario 2 falha em
`locator.waitFor: Timeout 15000ms exceeded` esperando o heading `Pendrive com o desbloqueio BadAvatar detectado!`
(L146 na base, L147 na lane). A falha e identica sem as tasks, entao nao e desta demanda: foi registrada como achado
lateral `electron-smoke-home-initial-flow-falha-no-cenario-do-pendrive-preparado_2026-12-12T23-10`. Mesmo assim, o
criterio "os 5 saem com exit 0" do Roteiro E2E nao e atingivel enquanto esse smoke estiver quebrado.

## Regressao direcionada (T3)

- `grep -n "page.goto(url\|setDefaultTimeout(15_000)"` nos 5 arquivos da lane: `{ timeout: 180_000 }` nos 5 e
  `setDefaultTimeout(15_000)` intacto nos 5 (badavatar L164/L168, browse-errors L111/L114, browse-queue-dialog L129/L132,
  browse-sort L120/L123, home-initial-flow L122/L125).
- `node --test tests/unit/*.test.cjs` na lane: 552 tests, 552 pass, 0 fail. Rodei so a parte `node --test` do
  `test:safety`: o script comeca com `npm run tsc`, que o prompt da sessao proibe fora do helper; os `.js` da lane ja
  estavam compilados.
- `git diff --stat 1bccefc HEAD -- . ':!docs'` vazio: a lane nao difere do ramo do lote fora de `docs/`.
- `config.json` do userData dev igual ao backup no fim; nenhum `electron.exe` deixado aberto.
