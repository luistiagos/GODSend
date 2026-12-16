---
resultado: passou
base: 97b216bff8d08d565a1a26e67f5d1fd3c294bc9a
---
# Aceitacao de multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21

Lote 1 de Aceitacao (pipeline 20261215-1901), task `prova` TASK-0052. Ramo principal do lote = HEAD da lane
`97b216bf` com TASK-0048 (`2e4fc370`), TASK-0049 (`5e408e84`) e TASK-0050 (`97b216bf`). Sem `sync`.

Evidencia: `C:\projects\.pg-xbox360\evidencia\20261215-aceitacao-TASK-0052\` (driver Playwright `driver.cjs`,
cenarios `cen-*.json`, `<rotulo>-run.log`, `<rotulo>-resumo.json`, prints so da janela do app por
`page.screenshot`, texto dos dialogos, `/queue`, recorte do log do backend por janela de tempo).

Como rodou: Playwright `_electron.launch` sobre o `main.js` da arvore (manual, secao Teste (E2E)), Catalogo
Online (unified), Xbox 360, prioridade de provedores padrao, destino **Pasta no PC** (uma pasta local vazia por
cenario, no scratchpad; o dialogo nativo de pasta e substituido so para devolver essa pasta). Cada cenario:
buscar -> card -> versao -> dialogo de fila -> Pasta no PC -> baixar; observar `GET /queue` por 25 s (uniao dos
nomes novos), print da tela Fila, e remover SO os jobs novos por `/queue/remove` (sem baixar GBs). O job
`Grand Theft Auto V + MOD ... ( COPIA E COLA )` em Error que aparece na fila vem do `pending_queue/` rastreado
(gerado) e foi ignorado/intocado.

## Controle positivo (base d81c2234, `deploy --at-base`)

App da pasta `C:\projects\.pg-xbox360\lanes\cache-d81c22343aa1`; backend em execucao
`...\cache-d81c22343aa1\dist\godsend-windows-x64.exe` (pid 39796, porta 8080) — `base-run.log`.

- **Mass Effect 3 (Italy)**: dialogo de versoes `Mass Effect 3 (Italy) (En,Ja,Fr,De,Es,It,Pl,Ru) 2 Discos incluidos`;
  dialogo de fila lista `(Disco 1)` e `(Disco 2)`; **4 jobs**: `(Disco 1)`, `(Disco 2)`, `(Disc 1)`, `(Disc 2)`;
  log do backend com 2 linhas `TRIGGER MULTI-DISC: Auto-enqueuing companion disc '... (Disc 1)'`/`'... (Disc 2)'
  for '... (Disco 1)'` (`base-backend-log.txt`, linhas 114 e 116). **Sintoma presente.**
- **Oblivion France** (o lancamento e um card proprio, sem dialogo de versoes): card `3 Discos Elder Scrolls IV,
  The - Oblivion - Edition Jeu de L'Annee`; dialogo de fila `Jogo Multidisco (3 Discos)` com `(Disc 1)`, `(Disc 2)`
  e `(Disque 2)`; botao `Escolher pasta e baixar todos os 3 discos`; **3 jobs** (`(Disc 1)`, `(Disc 2)`,
  `(Disque 2)`). **Sintoma presente.**
- Prints: `base-me3-*.png`, `base-oblivion-*.png`; textos `base-*-fila-dialogo.txt`, `base-*-tela-fila.txt`,
  `base-*-queue.json`, `base-resumo.json`. App fechado (so o pid aberto), sobras em `Ready/`/`Temp/` da cache removidas.

## T2 — ramo principal (lane wt-2, 97b216bf)

App da lane (`lane-build.txt`: `build --bug TASK-0052` rc 0; `lane-renderer-build.txt`: `renderer:build` rc 0);
backend `C:\projects\.pg-xbox360\lanes\wt-2\dist\godsend-windows-x64.exe` (pid 29100, porta 8080) — `lane-run.log`.

- **Mass Effect 3 (Italy)**: mesma versao (`2 Discos incluidos`); dialogo de fila `(Disco 1)` + `(Disco 2)`;
  **2 jobs**, os dois `(Disco N)` (a familia do disco clicado); **nenhuma** linha `TRIGGER MULTI-DISC` com
  `(Disc N)` (`lane-backend-log.txt`: a unica linha TRIGGER da janela e a do COD AW). Esperado: 2 jobs `(Disco N)` —
  **passou**.
- **Oblivion France**: card `2 Discos Elder Scrolls IV, The - Oblivion - Edition Jeu de L'Annee`; dialogo de fila
  `Jogo Multidisco (2 Discos)` com `(Disc 1)` e `(Disc 2)` (0 ocorrencias de `Disque` no dialogo); botao
  `Escolher pasta e baixar todos os 2 discos`; **2 jobs** (`(Disc 1)`, `(Disc 2)`); o `(Disque 2)` nao aparece como
  card/versao avulsa (lista de cards igual a da base, so com `2 Discos` no lugar de `3 Discos`). Esperado: "2 Discos",
  2 jobs — **passou**.
- Prints: `lane-me3-*.png`, `lane-oblivion-*.png`; textos e `/queue` como na base; `lane-resumo.json`.

## T3 — regressao direcionada

Rodada na base (`basereg-*`) e na lane (`lanereg-*`; a 1a tentativa da lane caiu em timeout do `page.screenshot`
inicial antes de qualquer acao, `lanereg-tentativa1/`, e foi repetida inteira):

| caso | base | lane |
|---|---|---|
| GTA V (World) `(Disc 1) (Install)` + `(Disc 2) (Play)` | `2 Discos incluidos`, botao "baixar todos os 2 discos", 2 jobs | identico |
| COD Advanced Warfare (USA, Europe) `(Game Disc)` + `(Install Disc)` sem numero | versao sem selo, botao "Salvar em uma pasta…", 2 jobs (o `(Install Disc)` via `TRIGGER MULTI-DISC`) | identico |
| Alien - Isolation (USA) `(Disc 2)` sozinho | "Incompleto — falta o disco 1" | identico |

- `go test -count=1 ./...` em `src/server` (lane): rc 0, 12 pacotes `ok`, nenhum FAIL (`T3-go-test.txt`).
- `npm --prefix src/electron-app run test:safety` (lane): rc 0, `tests 610, pass 610, fail 0` (`T3-test-safety.txt`).

## T4 — logs

Recortes do log do backend/app (`%APPDATA%\Electron\logs\godsend-server-2026-12-16.log`, userData do Electron sob
Playwright) por janela de cada execucao: `base-backend-log.txt`, `lane-backend-log.txt`, `basereg-backend-log.txt`,
`lanereg-backend-log.txt`. Erros so os esperados (`FALLBACK ERROR: huggingface ... nao encontrado` e `tarefa
cancelada pelo usuario` da remocao), iguais na base. Na 1a abertura da lane apareceu `APP_RENDERER console error ...
sandboxed_renderer.bundle.js ... Cannot destructure property 'preloadScripts'`: o mesmo erro ja aparece em execucoes
de 2026-12-14 e 2026-12-15 (antes das tasks desta demanda) e nao voltou nas aberturas seguintes; nao e atribuivel
ao fix (as tasks tocam `compat.go`, `handlers.go` e o agrupamento do `BrowsePage`).

## Estado do ambiente depois

`config.json` de `%APPDATA%\xbox-360-companion-electron` intacto (cmp com `config.json.orig`); o de
`%APPDATA%\Electron` igual antes/depois das rodadas da lane. Sobras de runtime (`Ready/`, `Temp/`, `Transfer/`) da
cache e da lane removidas; `.godsend.lock` da lane restaurado; nenhum `godsend-windows-x64`/`electron` aberto por
este teste ficou rodando. Pendrive nao usado (destino sempre Pasta no PC).
