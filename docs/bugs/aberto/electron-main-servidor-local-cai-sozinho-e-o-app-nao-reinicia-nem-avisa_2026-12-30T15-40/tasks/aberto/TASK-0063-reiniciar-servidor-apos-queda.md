---
tipo: implementacao
demandas: [electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]
depende_de: []
---
# Religar o servidor local quando ele cai sozinho depois de aberto, e reportar a queda

## Objetivo

Hoje, se o `godsend-backend.exe` morre sozinho depois de abrir a porta (no caso real: `fatal error: out of memory`,
exit code 2), o app fica sem servidor até o cliente fechar e abrir: fila, FTP e catálogo dão `ECONNREFUSED` (586 vezes
em 2 h 30 min no log do erro 18112) e nada chega à telemetria como queda. Depois desta task, a queda não pedida é
relatada e o servidor sobe de novo sozinho, com limite de tentativas; a fila continua porque a subida já roda
`QUEUE RESUME` (`src/server/interfaces/http/queue_resume.go::ResumeQueuedJobs`).

## O que mudar

`src/electron-app/services/backendClient.ts`:

- `startGodsend` → closure `finishProcessLifecycle` (l. 350-393). Novo ramo, **depois** do `restartPending` e do retry
  de trava, antes do `markBackendStopped()` final: `!stopRequested && heardListenPort` (o processo tinha aberto a
  porta e ninguém pediu para parar) = queda.
  - `reportError("electron-main", "backendClient.ts", "startGodsend", "backend exited unexpectedly after listening
    (code=<code> signal=<signal>)", "", extraLogs)`. Mensagem **sem caminho** (o padrão do arquivo: `reportSpawnFailure`
    não leva caminho). `extraLogs` tem **exatamente duas entradas, nesta ordem** (revisão do plano, rodada 1):
    1. `mem total=<MB> free=<MB>` de `os.totalmem()`/`os.freemem()` (import `os` do Node);
    2. **uma** string (linhas unidas por `\n`) com o trecho do `stderr` deste processo que explica a queda: a partir
       da primeira linha que começa com `panic:` ou `fatal error:` (incluindo a linha `runtime:` logo antes dela, se
       houver), até ~30 linhas; sem esse cabeçalho, as últimas ~30 linhas `[ERR]`. Guarde as linhas do `stderr` do
       próprio processo (closure, limitado), não o `outputBuffer` global.
    Por quê: `infrastructure/telemetry.ts::buildPayload` só aceita **19** entradas de `extraLogs` depois da cauda do
    log (`if (logs.length >= 20) break`): 30 linhas soltas com a memória no fim perdem a linha `mem total=`. E um
    `fatal error` do runtime Go despeja o stack de todas as goroutines: no log do 18112, `fatal error: out of memory`
    está na l. 524 e o `BACKEND_END` na l. 833 (~300 linhas de dump entre eles), então "as últimas 30 linhas" seriam
    só frames de goroutine, sem a causa.
  - `appendAppEvent("BACKEND", "unexpected exit code=... ; restarting (n/MAX)")` e uma linha na Home
    (`addOutputLine("[INFO] ...")`) em português simples: o programa interno parou e está sendo religado.
  - Nova subida: `markBackendStarting()` **na hora** (as requisições esperam a porta em vez de levar `ECONNREFUSED`)
    e `startGodsendSafely()` num `setTimeout` curto (~2 s; guarde o timer como o `homeLockRetryTimer` e limpe-o em
    `stopGodsend`, `stopGodsendAndWait` e `startGodsend`, para que uma parada pedida durante a espera não religue).
  - **Limite:** no máximo 3 novas subidas por queda numa janela (ex.: 10 min contados da primeira queda da série;
    zera quando o processo novo fica aberto além da janela). Esgotado o limite: `markBackendStopped()` e nada mais —
    o aviso ao cliente é a task `avisar-quando-o-servidor-nao-volta` (deixe um ponto único, ex. uma função
    `onCrashRestartsExhausted()`, para ela preencher), com um `appendAppEvent("BACKEND", "crash restarts exhausted
    ...")` nesse ponto (é o que o teste observa).
  - **A nova subida que morre antes de abrir a porta encerra a série** (revisão do plano, rodada 1): se o processo
    que saiu foi aberto por esta nova subida (série de quedas ativa), não abriu a porta, não caiu no retry de trava e
    ninguém pediu para parar, vá ao mesmo ponto `onCrashRestartsExhausted()` (+ `markBackendStopped()`), sem nova
    subida. Cenário: PC ainda sem memória, o processo novo morre na subida; sem isto o app ficaria calado (nem
    religa, nem avisa), que é o sintoma do bug de novo.
- `src/electron-app/ipc/configHandlers.ts`, handler `config:set-app-data-dir` (l. 213-217): troque
  `const proc = getProcess(); if (proc) proc.kill();` por `stopGodsend()` (importe de `../services/backendClient`).
  Hoje é o **único** lugar que mata o servidor sem `stopRequested = true` (`git grep -n "getProcess()"
  src/electron-app`: os outros chamadores só testam se há processo). Com o ramo novo, essa parada pedida pareceria
  queda: relato falso `backend exited unexpectedly` à telemetria, linha "está sendo religado" na Home e nova subida
  ~2 s depois, com a pasta de dados sendo migrada (o handler migra em seguida e relança o app em 250 ms).
- Não mexer: queda **antes** de abrir a porta sem conflito de trava (falha de subida: porta, pasta, binário) fora de
  uma série de quedas continua como hoje; `restartPending` e o retry de trava continuam como estão.
- `AGENTS.md`: no bullet de `backendClient.ts` (linha que já descreve o retry de trava), uma frase: queda não pedida
  depois de aberto religa até 3 vezes, reporta `backend exited unexpectedly` e mantém o gate de readiness fechado.
- `CHANGELOG.md` `[Unreleased]` / `### Fixed` (regra do manual: sem subir versão), citando
  `[[electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]]`; comentário no código
  cita o mesmo id.

## Teste que prova

`src/electron-app/tests/unit/backendLifecycle.test.cjs`, com o `loadBackendClientHarness` que já existe (mock de
`spawn`, `reportError` em `reports`, `appendAppEvent` em `appEvents`; acrescente `os` aos mocks se precisar de números
fixos):

1. sobe, emite `GODSEND_LISTEN_PORT=8080`, emite `close` com `(2, null)` → `reports.length === 1`, mensagem
   `backend exited unexpectedly after listening (code=2 signal=none)`, sem `fake` na mensagem;
   `readiness.isBackendStarting() === true` logo após o close; depois do atraso, `spawned.length === 2`. Com o
   `stderr` do processo falso emitindo ~50 linhas de "goroutine" **depois** de `runtime: VirtualAlloc ... errno=1455`
   e `fatal error: out of memory`: `reports[0][5].length === 2`, `reports[0][5][0]` começa com `mem total=` e
   `reports[0][5][1]` contém `fatal error: out of memory`.
2. parada pedida: sobe, abre a porta, `stopGodsendAndWait()` (ou `stopGodsend()` + `close`) → nenhum spawn novo e
   nenhum relato (cobre o `before-quit` e o botão de parar).
3. `stopGodsend()` chamado **durante** a espera da nova subida → o timer não dispara spawn.
4. quatro quedas seguidas, cada processo abrindo a porta antes → exatamente 3 novos spawns (4 no total) e, na 4ª
   queda, `isBackendStarting() === false`.
5. queda depois de abrir a porta → nova subida → o 2º processo emite `close` **sem** `GODSEND_LISTEN_PORT` e sem
   conflito de trava → nenhum 3º spawn, `isBackendStarting() === false` e um evento `crash restarts exhausted`.
6. os testes existentes (trava, `stopGodsendAndWait`, processo real) continuam verdes.
7. `git grep -n "getProcess()" src/electron-app` depois da mudança: nenhum chamador fora de `backendClient.ts` faz
   `.kill()` no processo do servidor (o `config:set-app-data-dir` usa `stopGodsend()`).

Use atraso injetável ou curto (o teste do retry de trava espera ~1 s com `setTimeout`; siga o mesmo estilo).

## Plano de teste da task (validação do dev, modo lote)

`npm --prefix src/electron-app run test:safety` (inclui `tsc`, `renderer:typecheck` e todos os `tests/unit`) verde; os
testes novos falham se o ramo novo for removido (confira revertendo o ramo localmente uma vez). O E2E (matar o
servidor com `taskkill /F /PID <pid>`, que o Node vê como `code=1`; `Stop-Process -Force` chega como
`code=4294967295`, medido, e ver a Home religar) fica para a Aceitação.

## Correcao (pipeline 20270101-2216, rodada 1)

Commit `a79e3198`.

- `src/electron-app/services/backendClient.ts::startGodsend(afterCrash = false)` / `startGodsendSafely(afterCrash = false)`:
  o parâmetro diz que a subida é a nova subida depois de uma queda (todos os chamadores de fora chamam sem argumento, por
  lambda: `bootstrap.ts` l. 109/115/222, `configHandlers.ts` l. 112). O retry de trava repassa `afterCrash`, para a série
  não se perder se a nova subida cair na trava.
- closure `recordStderrLine`: guarda o stderr do próprio processo. Até achar `panic:`/`fatal error:` mantém as últimas 30
  linhas; ao achar, congela um trecho com a linha `runtime:` anterior (se houver), o cabeçalho e as linhas seguintes, até 30
  no total.
- `finishProcessLifecycle(exit)`: recebe `{code, signal}` do `close` (`null` no `error` do spawn). Dois ramos novos, depois do
  `restartPending` e do retry de trava:
  1. `exit && !stopRequested && heardListenPort` = queda: `reportError(..., "backend exited unexpectedly after listening
     (code=<c> signal=<s>)", "", ["mem total=<n>MB free=<n>MB", <trecho>])`; a série recomeça se o processo não veio de
     uma nova subida ou se a primeira queda da série tem mais de 10 min (`CRASH_RESTART_WINDOW_MS`). Com 3 novas subidas
     já usadas (`MAX_CRASH_RESTARTS`): `onCrashRestartsExhausted()` + `markBackendStopped()`. Senão, `appendAppEvent("BACKEND",
     "unexpected exit code=..; restarting (n/3)")`, linha `[INFO]` em português na Home, `markBackendStarting()` e
     `crashRestartTimer` (2 s, `CRASH_RESTART_DELAY_MS`) que chama `startGodsendSafely(true)` se não houve parada pedida.
  2. `afterCrash && !stopRequested && !heardListenPort` = a nova subida morreu antes da porta: `onCrashRestartsExhausted()`.
  O ramo de queda só vale no `close`: um `error` do processo não religa (o processo pode continuar vivo).
- `onCrashRestartsExhausted(reason)`: o ponto único da task TASK-0064; hoje zera a contagem e grava o evento `crash restarts
  exhausted (...)`.
- `clearCrashRestart()` em `startGodsend`, `stopGodsend` e `stopGodsendAndWait`.
- `src/electron-app/ipc/configHandlers.ts`, `config:set-app-data-dir`: `stopGodsend()` no lugar de `getProcess()` +
  `proc.kill()`.
- `AGENTS.md` (bullet do `backendClient.ts`) e `CHANGELOG.md` (`[Unreleased]` / `### Fixed`).
- Testes de `backendLifecycle.test.cjs` com os timers falsos do `node:test` (`t.mock.timers`, sem gancho de teste no código
  de produção): queda com `fatal error` (relato, 2 entradas, trecho que começa no `runtime:`, gate fechado, 2º spawn depois
  de 2 s), queda sem `fatal error` (últimas 30 linhas), parada pedida, `stopGodsend` durante a espera, 4 quedas, nova subida
  que morre antes da porta, e falha de subida fora de série (continua como antes).

Fica de fora, como o plano manda: uma nova subida que falha **antes** do spawn (binário ou pasta ausentes, `spawn` que
lança) segue o caminho próprio dela, com a mensagem `[ERROR]` e o relato que já tinha, sem passar por
`onCrashRestartsExhausted`.

## Validacao

- `npm --prefix src/electron-app run test:safety` (depois do `build --bug TASK-0063` do helper, rc 0) -> `tests 802`,
  `pass 802`, `fail 0`, rc 0. A 1ª rodada, antes do build, deu `801 pass / 1 fail`: era
  `verifyGoBinaries.test.cjs` "expand('windows-all')", que precisa de `dist/godsend*.exe`, e a lane ainda não tinha o build.
  Passou depois do build.
- Ramo revertido (patch só no `services/backendClient.js` compilado, gitignored; as duas condições novas trocadas por
  `if (false)`): `node --test tests/unit/backendLifecycle.test.cjs` -> `pass 11`, `fail 5`. Falham os testes de queda com
  `fatal error`, de queda sem `fatal error`, de `stopGodsend` durante a espera, das 4 quedas e da nova subida que morre
  antes da porta. Passam os 2 de guarda (parada pedida e falha fora de série), que devem passar também sem o ramo. Só o
  ramo 2 revertido -> `fail 1`, o da nova subida que morre antes da porta.
- `git grep -n "getProcess()" src/electron-app` -> `bootstrap.ts:112` e `:246`, `configHandlers.ts:112`, que só testam
  se há processo. O Grep de `.kill(` nos `.ts` mostra que fora de `backendClient.ts` só se matam outros filhos
  (diskpart, verificadores, WMI do auto-update).
- Desvio do roteiro: para regenerar o `.js` depois do patch de reversão, rodei `npx tsc` direto 2 vezes, fora do helper.
  Isso só reescreve os `.js` gitignored, e a validação final acima recompilou pelo `test:safety`.

## Estado

- Feito: código, testes, AGENTS.md, CHANGELOG (commit `a79e3198`); validação verde (acima).
- Falta: `entregar --bug TASK-0063` (revisão do código). O E2E (`taskkill /F /PID`) fica para a Aceitação.
- TASK-0064 entra em `backendClient.ts::onCrashRestartsExhausted`.
