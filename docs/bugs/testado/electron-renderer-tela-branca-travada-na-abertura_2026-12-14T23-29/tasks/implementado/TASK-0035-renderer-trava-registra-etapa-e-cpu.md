---
tipo: implementacao
demandas: [electron-renderer-tela-branca-travada-na-abertura_2026-12-14T23-29]
depende_de: []
integrado_em: ad0ebb5f3d6da969c188573bd0751a26fa670183
---
# Renderer travado: registrar em que etapa da carga ele parou e se estava calculando ou bloqueado

## Objetivo

Hoje a trava do renderer gera só `RENDERER unresponsive` no log e `renderer unresponsive` na telemetria (caso `16836`,
2.12.151): não dá para saber se a página parou carregando, executando JS ou bloqueada de fora (antivírus, GPU). Depois
desta task, o próximo caso de cliente separa as três hipóteses do doc do bug só pelo report.

## O que mudar

`src/electron-app/app/window.ts::watchRendererHealth(win, deps)` (l. 80-135; chamada em `createMainWindow`, l. 191):

1. **Etapas da carga.** Guardar `createdAt = now()` na chamada e registrar, com ms desde `createdAt`, a ÚLTIMA etapa
   alcançada e logar cada uma uma vez por carga (`RENDERER stage <etapa> +<ms> ms`):
   `did-start-loading` (webContents), `dom-ready` (webContents; HTML lido e scripts de módulo executados),
   `did-finish-load` (webContents), `ready-to-show` (evento da `win`, primeira pintura; dispara uma vez). Antes de
   qualquer uma, a etapa é `created`. Numa recarga (`did-start-loading` de novo) a sequência recomeça.
   O teste usa `win` falsa: a `win` precisa ser um `EventEmitter` (ou ter `on`) no teste — ajustar o `setup()` do
   teste, que hoje monta `win` como objeto simples.
2. **`unresponsive`:** a linha de log passa a ser `RENDERER unresponsive stage=<etapa> +<ms> ms <métricas>` e o report
   `report("electron-main", "window.ts", "unresponsive", "renderer unresponsive stage=<etapa>", ...)` — a mensagem
   começa com `renderer unresponsive` (mantém o agrupamento no painel) e só leva a etapa (sem número: a deduplicação
   do `reportError` é por `component|message`). As métricas vão nos `extraLogs` (estender
   `RendererHealthDeps.report` com o 5o parâmetro opcional `extraLogs: string[]`, repassado ao
   `infrastructure/telemetry.ts::reportError(component, file, method, message, pageUrl = "", extraLogs = [])` —
   abra a assinatura: o 5o parâmetro do `reportError` é `pageUrl`, o 6o é `extraLogs`).
3. **Métricas** (nova dep injetável `metrics: () => ProcessMetric[]`, padrão `app.getAppMetrics()`; em erro, a linha
   diz `metrics=unavailable` e nada lança): do processo com `pid === win.webContents.getOSProcessId()` e do `type ===
   "GPU"`: `cpuSec` = `cpu.cumulativeCPUUsage` (segundos de CPU desde o início do processo), `ageSec` = (agora -
   `creationTime`)/1000, e `memory.workingSetSize` (KB). Usar `cumulativeCPUUsage`, NÃO `percentCPUUsage` (este é
   "desde a última chamada" e dá 0 na primeira, conforme `electron.d.ts` l. 7362). Leitura esperada: `cpuSec` perto
   de `ageSec` no renderer = JS em laço/PC lento; `cpuSec` ~0 = bloqueado de fora. `getOSProcessId()` que lança ou
   pid ausente: `renderer=unknown`.
4. **`responsive`** depois de um `unresponsive`: além da linha atual (`responsive after <ms> ms`, mantenha o texto),
   reportar `renderer responsive again stage=<etapa>` com a duração nos `extraLogs`. Assim a telemetria diz se a
   trava passou (PC lento) ou não (nunca chega esse report). O report do `unresponsive` continua imediato (o cliente
   pode sair antes).

Comentário no código cita `[[electron-renderer-tela-branca-travada-na-abertura_2026-12-14T23-29]]`.
`CHANGELOG.md` `[Unreleased]` / `### Fixed` com o porquê, `window.ts::watchRendererHealth` e o link do doc. Sem
subir versão. Sem rota, IPC nem env nova (doc-sync: nada além do CHANGELOG).

## Teste que prova

`src/electron-app/tests/unit/rendererHealth.test.cjs` (ajustar o caso existente `unresponsive loga e reporta;
responsive loga a duracao`, l. 85-92, ao novo texto, e acrescentar):
- etapas: emitir `did-start-loading`, `dom-ready` com o relógio avançando; `unresponsive` loga `stage=dom-ready +<ms>`
  e reporta `renderer unresponsive stage=dom-ready`;
- sem nenhuma etapa: `stage=created`;
- `ready-to-show` na `win` vira a etapa;
- métricas falsas (renderer pid casando com `getOSProcessId`, GPU): a linha e os `extraLogs` trazem `cpuSec`/`ageSec`/
  memória dos dois; `metrics` que lança -> `metrics=unavailable`, sem exceção;
- `responsive` depois de `unresponsive` reporta `renderer responsive again ...`; `responsive` sem `unresponsive` antes
  não reporta;
- os casos de `render-process-gone`/`did-fail-load`/`console-message` seguem verdes sem mudança de texto.

## Validação (modo lote: o dev roda sozinho)

- `node --test src/electron-app/tests/unit/rendererHealth.test.cjs src/electron-app/tests/unit/singleInstance.test.cjs
  src/electron-app/tests/unit/windowTray.test.cjs` -> 0 fail;
- `build` do helper rc 0 (o `tsc` confirma os tipos de `ProcessMetric`/`report`);
- `npm --prefix src/electron-app run test:safety` sem `fail` novo.

## Plano de teste da task

O E2E roda na Aceitação da demanda (`## Roteiro E2E` do doc): renderer travado por laço JS na Home; sinal desta task =
a linha `RENDERER unresponsive stage=ready-to-show ...` (ou `did-finish-load`) com `cpuSec` do renderer crescendo
junto com o tempo travado. Na base: só `RENDERER unresponsive`.

## Correcao (pipeline 20261215-0214, rodada 1)

- `src/electron-app/app/window.ts::RendererHealthDeps`: `report` ganha o 5o parametro opcional `extraLogs`; nova dep
  `metrics: () => Electron.ProcessMetric[]`. O padrao de `report` embrulha `reportError(c, f, m, msg, "", extraLogs)`
  (o 5o do `reportError` e `pageUrl`); o de `metrics` e `() => app.getAppMetrics()` (preguicoso: o teste roda em Node).
- `window.ts::watchRendererHealth`: `createdAt = now()`; `reachStage` registra `did-start-loading`/`dom-ready`/
  `did-finish-load` (webContents) e `ready-to-show` (win), loga `RENDERER stage <etapa> +<ms> ms` uma vez por carga
  (`did-start-loading` zera o conjunto). O `+<ms>` da linha do `unresponsive` e o instante em que a ultima etapa foi
  alcancada (desde `createdAt`), o mesmo numero da linha `stage`.
- `unresponsive`: log `RENDERER unresponsive stage=<etapa> +<ms> ms renderer cpuSec=.. ageSec=.. memKB=.. gpu ...`;
  report `renderer unresponsive stage=<etapa>` com extraLogs `[stage=.. +.. ms, renderer ..., gpu ...]`.
  `cumulativeCPUUsage` ausente vira `cpuSec=?`; `getOSProcessId` que lanca/pid sem processo: `renderer=unknown`; sem GPU:
  `gpu=unknown`; `metrics` que lanca: `metrics=unavailable`.
- `responsive` depois de `unresponsive`: mantem `responsive after <ms> ms` e reporta (method `responsive`)
  `renderer responsive again stage=<etapa>` com `[responsive after <ms> ms]`; sem `unresponsive` antes, so loga.
- `CHANGELOG.md` `[Unreleased]`/`### Fixed`. Sem versao, rota, IPC nem env (doc-sync: nada alem do CHANGELOG).

## Validacao

- `python pipeline.py ... build --bug TASK-0035` -> rc=0 (build-server + `tsc` + `renderer:typecheck`).
- `node --test src/electron-app/tests/unit/rendererHealth.test.cjs src/electron-app/tests/unit/singleInstance.test.cjs src/electron-app/tests/unit/windowTray.test.cjs`
  -> tests 21, pass 21, fail 0 (rendererHealth: casos novos de etapas, recarga, ready-to-show, metricas, metrics que
  lanca, responsive com/sem unresponsive; render-process-gone/did-fail-load/console-message sem mudanca).
- `npm --prefix src/electron-app run test:safety` -> rc=0, tests 570, pass 570, fail 0.

## Estado

Feito: codigo, testes, CHANGELOG, validacao individual verde. Falta: `entregar --bug TASK-0035`.
