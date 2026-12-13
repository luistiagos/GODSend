---
tipo: implementacao
demandas: [testes-e2e-electron-estouram-o-goto-de-15s-com-o-vite-sem-cache_2026-12-10T13-37]
depende_de: []
integrado_em: 6db9cb0d5498cb87e3f3bf6fcefff9c3a7860779
---
# Correção: a Aceitação de testes-e2e-electron-estouram-o-goto-de-15s-com-o-vite-sem-cache_2026-12-10T13-37 reprovou

Criada pelo motor do pipeline (execução 20261212-2225) porque a Aceitação (TASK-0013) reprovou no ramo principal `1bccefc3a3`, com TASK-0007, TASK-0008 integradas. Corrija o que ela viu e prove pelo mesmo caminho; a próxima Aceitação roda quando esta task integrar.

## O que a Aceitação registrou (`evidencias/aceitacao.md`)

> # Aceitacao de testes-e2e-electron-estouram-o-goto-de-15s-com-o-vite-sem-cache_2026-12-10T13-37
>
> Lote 1 de Aceitacao, execucao 20261212-2225. Base da execucao (controle positivo): `0293cc84f83a5e12d3dfe1538ab824acf5dc13eb`
> em `C:\projects\.pg-xbox360\lanes\cache-0293cc84f83a` (compilada pelo `deploy --at-base`; `page.goto(url)` sem opcao nos 5
> scripts). Ramo principal do lote: `1bccefc3a3` na lane wt-3. A lane contem TASK-0007 (`db40a232ef`) e TASK-0008
> (`219b21219d`) e tem `page.goto(url, { timeout: 180_000 })` nos 5 arquivos.
>
> Evidencia: `C:\projects\.pg-xbox360\evidencia\20261212-aceitacao-TASK-0013\` (`base-*.log`, `lane-*.log`, `*-resumo.txt`,
> `lane-unit.log`, `config.json.bak`, conferido igual no fim).
>
> ## Motivo da reprovacao: controle positivo nao reproduziu
>
> **Esperado (Roteiro E2E):** na base, `env -u ELECTRON_RUN_AS_NODE node tests/electron/badavatar-prepare-e2e.cjs` sai != 0
> com `page.goto: Timeout 15000ms exceeded`.
> **Observado:** na base, exit 0 em 63 s e `E2E BadAvatar prepare flow verified across all 5 scenarios.`. Nenhum dos 10
> logs (5 da base, 5 da lane) tem mensagem de `page.goto` ou de timeout no goto. O cache do Vite estava frio: cada script cria
> pasta `mkdtemp` nova, igual na deteccao. A maquina estava ociosa (`env-wait`: AMBIENTE LIVRE).
>
> Assim o roteiro nao detecta o defeito nesta maquina hoje: o `goto` com 15 s nao estoura na base, e o "passou" na lane
> nao prova a correcao. O codigo das tasks esta correto (o grep confirma o prazo proprio no `goto`, `setDefaultTimeout(15_000)`
> continua nas outras esperas e nao ha regressao), mas a demanda ficou sem prova. Sugestao para a correcao/planning: o
> sintoma depende da carga da maquina, entao a prova precisa de um gatilho reprodutivel. Exemplo: medir o tempo do `goto`
> na base e mostrar a margem, ou forcar o frio de verdade (cache de disco do SO / `node_modules/.vite` limpo, ou
> `optimizeDeps.force`). Outra saida e aceitar a prova estatica (grep + `node --check`) como `fecha_por`.
>
> ## Resultados por item
>
> | Script | Base 0293cc84 (sem fix) | Lane 1bccefc3 (com fix) |
> |---|---|---|
> | `badavatar-prepare-e2e.cjs` | rc 0, 63 s, 5/5 cenarios | rc 0, 56 s, 5/5 cenarios |
> | `browse-errors-smoke.cjs` | rc 0, 27 s, 5 PASS | rc 0, 30 s, 5 PASS |
> | `browse-queue-dialog-smoke.cjs` | rc 0, 30 s, 3 PASS | rc 0, 34 s, 3 PASS |
> | `browse-sort-smoke.cjs` | rc 0, 17 s, 1 PASS | rc 0, 16 s, 1 PASS |
> | `home-initial-flow-smoke.cjs` | rc 1, 31 s (*) | rc 1, 29 s (*) |
>
> (*) Nos dois, o `goto` passou e o cenario 1 deu PASS. O cenario 2 falha em
> `locator.waitFor: Timeout 15000ms exceeded` esperando o heading `Pendrive com o desbloqueio BadAvatar detectado!`
> (L146 na base, L147 na lane). A falha e identica sem as tasks, entao nao e desta demanda: foi registrada como achado
> lateral `electron-smoke-home-initial-flow-falha-no-cenario-do-pendrive-preparado_2026-12-12T23-10`. Mesmo assim, o
> criterio "os 5 saem com exit 0" do Roteiro E2E nao e atingivel enquanto esse smoke estiver quebrado.
>
> ## Regressao direcionada (T3)
>
> - `grep -n "page.goto(url\|setDefaultTimeout(15_000)"` nos 5 arquivos da lane: `{ timeout: 180_000 }` nos 5 e
>   `setDefaultTimeout(15_000)` intacto nos 5 (badavatar L164/L168, browse-errors L111/L114, browse-queue-dialog L129/L132,
>   browse-sort L120/L123, home-initial-flow L122/L125).
> - `node --test tests/unit/*.test.cjs` na lane: 552 tests, 552 pass, 0 fail. Rodei so a parte `node --test` do
>   `test:safety`: o script comeca com `npm run tsc`, que o prompt da sessao proibe fora do helper; os `.js` da lane ja
>   estavam compilados.
> - `git diff --stat 1bccefc HEAD -- . ':!docs'` vazio: a lane nao difere do ramo do lote fora de `docs/`.
> - `config.json` do userData dev igual ao backup no fim; nenhum `electron.exe` deixado aberto.

## Modo lote

Esta task vai ao dev nesta mesma execução e a demanda volta ao próximo lote de Aceitação. Investigue antes de corrigir: a causa pode estar no commit de OUTRA demanda da execução (`git log --oneline 0293cc84f8..HEAD`). Se estiver, não corrija aqui: abra um `achado` com a evidência e feche com `blocked --note` dizendo qual commit e de qual demanda.

## Análise (dev, 2026-12-12)

**A reprovação não é de código.** O grep da Aceitação confirma `page.goto(url, { timeout: 180_000 })` e
`setDefaultTimeout(15_000)` nos 5 scripts. O que faltou foi um gatilho do controle positivo que não dependa da carga da
máquina. Nenhum commit de outra demanda está envolvido: `git log --oneline 0293cc84f8..HEAD -- src/electron-app/tests/electron
src/electron-app/package.json src/electron-app/vite.config.*` lista só `6394afa` (TASK-0007) e `43e2012` (TASK-0008).

### Símbolos abertos
- `tests/electron/badavatar-prepare-e2e.cjs::main`: em L35-66, `createServer` do `vite` com `cacheDir` em `mkdtemp`. O middleware
  responde `req.url === "/"` com o HTML do harness, e depois vêm `server.listen()` e `url = http://127.0.0.1:<porta>`. Em
  L136-152, o main do Electron faz `win.loadURL(url)` no `whenReady`. Em L163-168, `setDefaultTimeout(15_000)` e depois
  `page.goto(url, { timeout: 180_000 })`, o único `goto` (não há `reload`). Em erro, `main().catch` faz `process.exit(1)`.
- Os 4 smokes seguem o mesmo padrão: middleware `req.url !== "/"`, `server.listen`, `loadURL` no main e um único `goto`
  (browse-errors L82/89/104/114, browse-queue-dialog L100/107/121/132, browse-sort L91/98/112/123, home-initial-flow
  L93/100/114/125).
- Vite 6.4.3, `node_modules/vite/dist/node/chunks/dep-Dm0c1Wj2.js:25075`: `resolveHttpServer` usa `await
  import('node:http')` e `createServer(app)`, então o servidor do harness é um `http.Server`. O Node despacha cada requisição
  por `server.emit('request', req, res)`, e `http.Server.prototype` não tem `emit` próprio (`Object.hasOwn` dá `false`, herda do
  EventEmitter). Por isso, um `emit` definido no protótipo pega o servidor do Vite. Versões: Playwright 1.59.1, Electron 42.4.1.
- A base `C:\projects\.pg-xbox360\lanes\cache-0293cc84f83a` (do `deploy --at-base` da Aceitação) tem `page.goto(url)` sem
  opção nos 5, `preload.js` compilado e `node_modules`.

### Hipóteses descartadas
- **Forçar o Vite frio** (`optimizeDeps.force`, limpar `node_modules/.vite`): o cache já nasce frio em toda rodada (`cacheDir`
  em `mkdtemp`), e mesmo assim a base passou em 63 s na Aceitação. O que faltou foi lentidão da máquina, não cache frio.
- **Esvaziar o cache de disco do SO**: precisa de admin (RAMMap/EmptyStandbyList) e o efeito varia de uma rodada para outra.
- **Medir o tempo do `goto` e mostrar a margem**: mostra a margem, mas não prova o fix, porque numa máquina ociosa o `goto`
  nunca passa de 15 s e o caminho com o prazo próprio nunca é exercido.
- **Atraso por variável de ambiente dentro dos scripts**: a base não tem esse código, então o controle positivo na base
  continuaria impossível.
- **Prova estática como `fecha_por`**: perde a prova de comportamento, e o `fecha_por` é decisão do planning.

### O que fazer
- T1: criar `src/electron-app/tests/electron/goto-lento.cjs`, um preload `node -r` que atrasa 20 s o `GET /` de todo `http.Server` do
  processo de teste, igual a um Vite frio numa máquina carregada. Fica fora dos scripts, então vale igual na base e na lane.
  Prova: na base, os 5 saem != 0 com `page.goto: Timeout 15000ms exceeded`; na lane, o `goto` passa nos 5.
- T2: no Roteiro E2E da demanda, usar o gatilho no controle positivo e no T2, e ajustar o critério do `home-initial-flow`
  ao achado `electron-smoke-home-initial-flow-falha-no-cenario-do-pendrive-preparado_2026-12-12T23-10` (o cenário 2 falha
  igual na base e na lane).

## Correção (pipeline 20261212-2225, rodada 1)

- `src/electron-app/tests/electron/goto-lento.cjs` (novo; reservado por `claim`; na 1a versao ficava em `evidencias/` da demanda, e o `entregar` recusou: "nenhum commit de codigo no branch"): preload `node -r` que sobrescreve
  `http.Server.prototype.emit` e adia em 20 s o `request` de `GET /`, escrevendo
  `[goto-lento] GET / atrasado 20000 ms` no stderr a cada atraso. O timer usa `unref()`, para não prender o processo. Não
  muda nenhum script nem código do produto.
- Na demanda, a seção `### Revisão do Roteiro (dev TASK-0014, 2026-12-12)` em `## Roteiro E2E` traz o controle positivo e
  o T2 com o gatilho, e o critério do `home-initial-flow-smoke` ajustado ao achado
  `electron-smoke-home-initial-flow-falha-no-cenario-do-pendrive-preparado_2026-12-12T23-10`.
- O CHANGELOG não muda: a entrada da demanda já existe (TASK-0007) e esta task não toca código.

## Validacao

Evidência: `C:\projects\.pg-xbox360\evidencia\20261212-dev-TASK-0014\` (`base-gatilho-*.log`, `lane-gatilho-*.log`,
`*-resumo.txt`).

- **Compile-check:** `python pipeline.py --projeto ... build --bug TASK-0014` saiu com rc 0 (build-server x64/ia32, `tsc`,
  `renderer:typecheck`).
- **Controle positivo na base** `cache-0293cc84f83a` (`page.goto(url)` sem opção), com
  `env -u ELECTRON_RUN_AS_NODE node -r <lane>/src/electron-app/tests/electron/goto-lento.cjs tests/electron/<script>.cjs`:

  | Script | Base com gatilho | Lane com gatilho (fix) |
  |---|---|---|
  | `badavatar-prepare-e2e.cjs` | rc 1, 39 s, `page.goto: Timeout 15000ms exceeded` | rc 0, 86 s, `verified across all 5 scenarios` |
  | `browse-errors-smoke.cjs` | rc 1, 45 s, idem | rc 0, 61 s, 5 PASS |
  | `browse-queue-dialog-smoke.cjs` | rc 1, 41 s, idem | rc 0, 66 s, 3 PASS |
  | `browse-sort-smoke.cjs` | rc 1, 41 s, idem | rc 0, 51 s, 1 PASS |
  | `home-initial-flow-smoke.cjs` | rc 1, 39 s, idem | rc 1, 70 s: `goto` ok, cenário 1 PASS, cenário 2 em L147 (achado à parte) |

  Os 10 logs têm 2 linhas `[goto-lento]` cada (o `loadURL` do main e o `goto`). Nenhum log da lane tem `page.goto: Timeout`.
- **Regressão:** em `src/electron-app`, `node --test tests/unit/*.test.cjs` deu 552 pass / 0 fail. Rodei só a parte
  `node --test` do `test:safety`, porque o `npm run tsc` dele é proibido fora do helper; o `tsc` foi feito pelo `build`.
- **Depois de mover o gatilho para `src/electron-app/tests/electron/goto-lento.cjs`:** `node --check` ok, e o
  badavatar-prepare rodou de novo pelo caminho novo. Na base saiu com rc 1 (`page.goto: Timeout 15000ms exceeded`) e na
  lane com rc 0 (`verified across all 5 scenarios`). Logs: `*-gatilho2-badavatar.log`.

## Estado

- Feito: a análise, o gatilho, o Roteiro revisado e a validação (acima).
- 1o `entregar` recusado (rc 2, "nenhum commit de codigo no branch"): gatilho movido para `tests/electron/` (`claim` rc 0).
- Falta: nada nesta task. O próximo passo é o `entregar --bug TASK-0014`, e depois a próxima Aceitação roda o Roteiro revisado.

## Observacoes

- O `test:safety` começa com `npm run tsc`. Nas sessões do pipeline isso obriga a rodar só a parte `node --test`, como a
  Aceitação também fez.
