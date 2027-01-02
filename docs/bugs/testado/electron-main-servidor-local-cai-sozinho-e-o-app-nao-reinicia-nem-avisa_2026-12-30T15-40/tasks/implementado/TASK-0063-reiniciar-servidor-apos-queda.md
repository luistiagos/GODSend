---
tipo: implementacao
demandas: [electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]
depende_de: []
integrado_em: 2babf2609569650e3b4b19b53e37a8cd787b5195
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

## Revisao (rodada 1)

**Resultado:** aprovada — o diff cobre tudo o que a task pede (relato sem caminho com `mem total=` e o trecho do
`fatal error`, gate fechado e nova subida em 2 s, limite de 3 na janela de 10 min, série encerrada pela nova subida que
morre antes da porta, `config:set-app-data-dir` por `stopGodsend()`), a bateria nova falha na base pelo motivo certo e
nenhum fluxo vizinho quebrou (sondas com processo real inclusive).

### Achados

- **menor** `src/electron-app/tests/unit/backendLifecycle.test.cjs:446` — nenhum teste da bateria prende a janela de
  10 min (`backendClient.ts:457-461`, "zera quando o processo novo fica aberto além da janela"). O comportamento está
  certo (sonda A1/A2), mas a mutação M8 (`now - crashSeriesStartedAt > CRASH_RESTART_WINDOW_MS` → `false`) passa a
  bateria com 16/0; só a sonda A1 a pega. Não reprova: a lista "Teste que prova" da task não pede esse teste.
- **menor** `src/electron-app/tests/unit/backendLifecycle.test.cjs:430` — o teste "stopGodsend durante a espera" passa
  com qualquer uma das duas guardas (`clearCrashRestart()` em `stopGodsend`, l. 526, ou o `if (!stopRequested)` do
  timer, l. 477): M6 e M7 sozinhas = 16/0, as duas juntas = 1 falha. Guarda dupla, não é defeito; só não prende o
  `clearCrashRestart`.

### O que rodou

- `python pipeline.py --projeto ... build --bug TASK-0063` -> rc 0 (3 binários Go verificados, `tsc`,
  `renderer:typecheck`); log em `C:\projects\.pg-xbox360\reports\TASK-0063-revisao\build.log`.
- `npm --prefix src/electron-app run test:safety` (validação da task) -> `tests 802`, `pass 802`, `fail 0`, rc 0
  (`reports\TASK-0063-revisao\test-safety.log`).
- `git grep -n "getProcess()" src/electron-app` -> fora de `backendClient.ts` e dos testes só `bootstrap.ts:112`,
  `bootstrap.ts:246` e `configHandlers.ts:112`, que só testam se há processo. `git grep` de `.kill(`/`taskkill` nos
  `.ts` do main: fora de `backendClient.ts` só há `.kill()` em filhos próprios de outros serviços (`ntfsAclVerifier`, `physicalFlashVerifier`,
  `windowsUsbDeviceService`, `driveRepairService`, `xboxOneSeriesUsbService`, `autoUpdateService`).
- Base x HEAD (`reports\TASK-0063-revisao\make-trees.cjs`: `git show <sha>:` de `backendClient.ts`,
  `backendReadiness.ts`, `windowsSystemExecutables.ts` e `quitLifecycle.ts`, transpilados para a pasta da sonda com o
  `typescript` do `node_modules` da lane usado como biblioteca; a bateria do HEAD roda nas duas árvores):
  - base `1c946772` -> `node --test base\tests\unit\backendLifecycle.test.cjs`: `tests 16`, `pass 11`, `fail 5`. Caem
    os 5 testes de queda, pelo sintoma: `reports.length` `0 !== 1` (sem relato), `isBackendStarting` `false !== true`
    (gate aberto) e `spawned.length` `1 !== 2` (nenhuma nova subida). Passam os 2 de guarda e os 9 antigos.
  - HEAD -> `tests 16`, `pass 16`, `fail 0`. `backendClient.ts` é igual entre `1c946772` e `origin/main` `499a7b29`.
- Sondas extras, `reports\TASK-0063-revisao\probe-extra.test.cjs` (`TREE=head node --test probe-extra.test.cjs`) ->
  `tests 11`, `pass 11`, `fail 0`:
  - A1: 2ª queda 11 min depois da 1ª -> eventos `(1/3)`, `(1/3)` (a série zera). A2: 5 min depois -> `(1/3)`, `(2/3)`.
  - B: a nova subida cai na trava, o retry de trava sobe o 3º processo, que abre a porta e cai -> `(1/3)`, `(2/3)`, sem
    `crash restarts exhausted` no meio (o `afterCrash` passa pelo retry de trava).
  - C: `restartGodsendIfRunning` + `close` -> 1 spawn novo, 0 relato, 0 evento `restarting`.
  - D: `stopGodsend` + `close` (o caminho novo do `config:set-app-data-dir`) -> 0 spawn, 0 relato, gate aberto.
  - E: `fatal error` partido entre dois chunks do stderr, com `\r\n` e 300 linhas de goroutine -> trecho com 30 linhas
    que começa em `runtime: VirtualAlloc...` e `fatal error: out of memory`.
  - F: última linha do stderr sem `\n` entra no trecho pelo flush do `close`.
  - G: evento `error` depois de aberto -> só o relato `backend process error EPERM ...`, sem nova subida.
  - H: depois de esgotar (4 processos), subida manual e nova queda -> `(1/3)` de novo, 6 spawns.
  - I: nova subida sem o binário -> 1 spawn, `[ERROR] Backend binary not found at:`, gate aberto, sem
    `crash restarts exhausted` (o caso que a Correção deixa de fora; ver Observações).
  - J (processos `node` reais no lugar do backend): o 1º escreve `GODSEND_LISTEN_PORT`, o trecho do `fatal error` e 300
    goroutines no stderr e sai com 2 -> relato `(code=2 signal=none)` com o trecho certo e um 2º processo;
    `taskkill /F /PID` no 2º -> relato `(code=1 signal=none)` e 3º processo; `stopGodsendAndWait` no 3º -> nenhum 4º e
    nenhum processo vivo. Na base (`TREE=base ... --test-name-pattern="^J "`) -> `fail 1`: `2o processo sobe e abre a
    porta` (o sintoma do bug com processo real).
- Mutações no `backendClient.js` da cópia (`mutate.cjs`, `mutate-m6.cjs`, `mutate-m8.cjs`; bateria da task): M1 sem o
  limite de 3 -> falha "quatro quedas"; M2 sem o ramo da nova subida que morre antes da porta -> falha "nova subida que
  fecha sem abrir a porta"; M3 trecho sempre da cauda -> falha "queda depois de abrir a porta"; M4 timer com
  `startGodsendSafely(false)` -> falham "quatro quedas" e "nova subida..."; M5 sem `markBackendStarting` no ramo ->
  falham "queda depois..." e "stopGodsend durante a espera"; M6, M7 e M8 -> 16/0 (achados menores acima).

### Regressao conferida

- Parada pedida (botão `godsend:stop`, `before-quit` por `stopGodsendAndWait`/`stopGodsend`) — teste "parada pedida"
  e sonda D verdes; os 2 testes antigos de `before-quit` e os 3 de `stopGodsendAndWait` (inclusive o de processo real)
  verdes no `test:safety`; `quitLifecycle.ts::createBeforeQuitHandler` lido: sem backend vivo chama `stopSync` =
  `stopGodsend`, que limpa o timer novo.
- Reinício pedido (`restartGodsendIfRunning`, 14 chamadas em `configHandlers.ts` e o `godsend:restart`) — sonda C: uma
  subida só, sem relato; o ramo `restartPending` vem antes do ramo novo e não mudou.
- Retry de trava — teste antigo "reabertura imediata..." verde; sonda B (trava dentro de uma série).
- Falha de subida fora de série (porta, pasta, binário) — teste "falha de subida fora de uma série" verde; testes
  antigos de pasta ausente e de erro do spawn verdes.
- Chamadores de `startGodsendSafely` (assinatura nova com `afterCrash = false`): `bootstrap.ts:109`, `:115`, `:222` e
  `configHandlers.ts:113` chamam sem argumento, por lambda ou direto; nenhum passa a função como callback (que
  poderia receber um `event` verdadeiro como `afterCrash`).
- Saída voluntária do Go depois de abrir a porta, que o ramo novo religaria por engano — `src/server/main.go` lido
  (`os.Exit` em l. 113, 123, 275, 285, 317): depois do `GODSEND_LISTEN_PORT` só `server.Serve` falhando (`os.Exit(1)`),
  que é queda de verdade; `git grep` sem `.Shutdown(` no Go e sem `.Close()` no `main.go`. `PANIC:` recuperado vai ao stdout por
  `App.Logf` (`middleware.go:48`, `handlers.go:638`, `queue_resume.go:146`), então não congela o trecho do stderr.
- Telemetria — `telemetry.ts::buildPayload` lido: cauda do log + até 19 `extraLogs`; as 2 entradas sempre cabem;
  `reportError` nunca lança (try/catch) e deduplica por `component|message`.

## Observacoes

- (revisão, rodada 1) Desligar ou sair do Windows: o app não trata `session-end` (`git grep` de `will-quit`,
  `session-end` e `powerMonitor` no main: nada), e, pela documentação do Electron (não conferida nesta sessão), o `before-quit` não dispara nesse caso no Windows. Se o
  Windows encerrar o backend antes do Electron, o ramo novo mandaria um relato `backend exited unexpectedly` e marcaria
  uma nova subida. Não medido; se esse relato aparecer na telemetria com um código de encerramento do Windows, tratar
  `session-end` com `stopGodsend()`.
- (revisão, rodada 1) A nova subida que falha antes do spawn (binário posto em quarentena pelo antivírus entre a queda
  e a nova subida, sonda I) encerra a série sem `onCrashRestartsExhausted`: a Home mostra o `[ERROR] Backend binary not
  found` de sempre, em inglês, e o aviso da TASK-0064 não aparece. É o recorte da Correção ("Fica de fora"), e a
  TASK-0064 só pede os dois casos que chamam o ponto único.
- (revisão, rodada 1) Crash do Windows em código externo ao Go (`Exception 0xc0000005 ...`, sem `panic:` nem
  `fatal error:`) cai nas últimas 30 linhas do stderr, sem o cabeçalho. O backend é Go puro; não medido.
- (revisão, rodada 1) A telemetria deduplica por mensagem na sessão: a 2ª, 3ª e 4ª queda com o mesmo código não geram
  relato novo. A contagem fica nos eventos `APP_BACKEND ... restarting (n/3)` do `app.log` que vai anexo.
- (revisão, rodada 1) A Validação do dev registra `npx tsc` rodado direto, fora do helper, 2 vezes; só reescreveu os
  `.js` gitignored, e esta revisão recompilou pelo `build` do helper e pelo `test:safety`.
