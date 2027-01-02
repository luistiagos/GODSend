---
fecha_por: prova
tasks: [TASK-0063, TASK-0064, TASK-0065, TASK-0075]
---
# Bug: o servidor local (Go) cai no meio do uso e o app não o reinicia nem reporta a queda

- **Detectado em:** 2026-12-30 15:40 (UTC-3) (telemetria de produção)
- **Origem:** `xbox-360-companion/electron-main` (`src/electron-app/services/backendClient.ts`)
- **Errors (serviço):** 18111, 18112 (a mesma sessão, uma máquina)
- **Classe:** crash (sem recuperação) + diagnóstico
- **Severidade:** P2 - Médio. A fila e o catálogo param até o cliente fechar e abrir o app.
- **Complexidade:** média (ciclo de vida do processo)
- **Versões:** 2.12.166. O trecho continua igual no HEAD `aed1d591`.
- **Reincidência:** primeira vez como causa própria. A mensagem `ECONNREFUSED` em `browse:*` já apareceu antes e foi fechada como "servidor
  local já encerrado" (14577, 14578, 15031, 15037, 16739, 16740). Os logs desses não foram relidos agora: podem ser a mesma queda.

## Sintoma

A telemetria só mostra a consequência: `ECONNREFUSED ao contatar o servidor local em http://127.0.0.1:8080/browse`. O log anexo mostra a
queda, 2 h 30 min antes (UTC, caminhos encurtados):

```
02:17:29.796  ERROR [Call of Duty - Black Ops ...]: iso2god failed: part 39: write data: write ...\Data0039:
              Não existem recursos de sistema suficientes para concluir o serviço solicitado.
02:17:30.388  [ERR] runtime: VirtualAlloc of 8192 bytes failed with errno=1455
02:17:30.394  [ERR] fatal error: out of memory
02:17:31.070  BACKEND_END reason=process_exit exitCode=2 signal=none
02:26 a 04:47 xbox:get-queue error: connect ECONNREFUSED 127.0.0.1:8080   (repetido)
04:47:46      browse:get-games falhou: ECONNREFUSED                        (18112)
```

## Causa raiz

1. **Gatilho, no PC do cliente:** o Windows ficou sem memória virtual (1455 = arquivo de paginação pequeno demais). O Go não sobrevive a isso.
2. **Defeito nosso:** `backendClient.ts`, `proc.on("close")` (l. 415) registra a saída no log e chama `finishProcessLifecycle`, que só
   sobe o servidor de novo em dois casos: reinício pedido (`restartPending`) ou pasta travada por outra instância antes de o servidor
   abrir. Numa queda depois de aberto, só chama `markBackendStopped()`. Não há `reportError`, então a queda não chega à telemetria como tal.
3. **Mensagem errada no mesmo caso:** o erro de escrita "Não existem recursos de sistema suficientes" não está na lista de
   `local_resilient.go::isLikelyLocalStorageError` (l. 322), a cadeia seguiu e o cliente leu "Não foi possível baixar o jogo pela internet
   agora. Verifique se sua internet está funcionando".

**Não medido:** quanto da memória era do nosso servidor. Não há número de memória no log; pode ser outro programa.

## Como reproduzir

Com o app aberto e o servidor respondendo, encerrar `godsend-backend.exe` pelo Gerenciador de Tarefas: o app fica sem servidor.
(Previsto pela leitura do código; não executado nesta triagem.)

## Tarefas propostas

1. Queda não pedida (`!stopRequested`) depois de o servidor abrir: `reportError` com o código de saída e as últimas linhas `[ERR]`, e uma
   nova subida com limite de tentativas. A fila já é retomada na abertura (`QUEUE RESUME`). Teste em `tests/unit/backendLifecycle.test.cjs`.
2. Esgotadas as tentativas, aviso em português simples: o programa parou, feche outros programas e abra de novo.
3. Reconhecer o erro de falta de recursos do Windows como problema do PC, não da internet. Teste com a mensagem em português e em inglês.
4. Registrar a memória do servidor junto do erro, para saber se o consumo é nosso.

## Critérios para fechar

- [ ] Servidor encerrado à força volta sozinho e a fila continua
- [ ] A queda aparece na telemetria com o código de saída
- [ ] Falta de memória não vira mensagem de internet

## Planejamento (pipeline 20270101-2216, 2027-01-01)

**Veredito:** corrigir — 3 tasks `implementacao`: `reiniciar-servidor-apos-queda` (religa o servidor e reporta a queda),
`avisar-quando-o-servidor-nao-volta` (aviso em português depois da última tentativa) e
`falta-de-memoria-do-pc-para-a-cadeia` (falta de memória do Windows vira mensagem de PC, não de internet).
**Complexidade:** média no conjunto (ciclo de vida do processo + classificação no pipeline). A task do Go é `alta`
pelo critério de `docs/bugs/aberto/README.md` (toca `src/server/services/pipeline/`), mas a mudança é pequena.
**Severidade:** medio — fila e catálogo param até o cliente fechar e abrir o app (há contorno); atinge só quem tem
o servidor derrubado (aqui, por falta de memória do Windows).
**Arquivos a alterar (reserva da onda):**
- `src/electron-app/services/backendClient.ts` — nova subida depois de queda não pedida, `reportError`, limite e aviso
- `src/electron-app/ipc/configHandlers.ts` — `config:set-app-data-dir` para o servidor por `stopGodsend()`, não por
  `proc.kill()` (senão a parada pedida vira "queda"; revisão do plano, rodada 1)
- `src/electron-app/tests/unit/backendLifecycle.test.cjs` — testes da queda, do limite e do aviso
- `AGENTS.md` — bullet de `backendClient.ts` (doc-sync: comportamento do serviço muda)
- `docs/features.md` — linha **How** do "Desktop app (Electron) + backend": religa e avisa (doc-sync; task do aviso)
- `src/server/services/pipeline/local_resilient.go` — `isLikelyLocalStorageError` reconhece falta de recursos do Windows
- `src/server/services/pipeline/fallback.go` — `localStagingMessage` ganha a frase de falta de memória
- `src/server/services/pipeline/local_resilient_test.go`, `src/server/services/pipeline/fallback_test.go` — testes

### Causa raiz (símbolos abertos)

- `src/electron-app/services/backendClient.ts::startGodsend` (l. 203-422) — cria o processo; `proc.on("close")`
  (l. 415) grava `BACKEND_END`, escreve `[INFO] Process closed (...)` e chama `finishProcessLifecycle`.
- `backendClient.ts::finishProcessLifecycle` (closure, l. 350-393) — só religa em dois casos: `restartPending`
  (reinício pedido por `restartGodsendIfRunning`) ou `!stopRequested && !heardListenPort && sawHomeLockConflict`
  (pasta travada pela instância que está saindo, até 3 vezes). Qualquer outra saída cai em `markBackendStopped()`:
  **nenhuma nova subida e nenhum `reportError`**. É o defeito.
- `backendClient.ts::stopGodsend`/`stopGodsendAndWait` — põem `stopRequested = true` antes de matar: a parada pedida
  (botão da Home via IPC `godsend:stop`, `before-quit` de `app/bootstrap.ts`) já se distingue da queda.
- `infrastructure/backendReadiness.ts` — `markBackendStarting()` segura as requisições até `GODSEND_LISTEN_PORT`;
  `markBackendStopped()` as solta para falharem com `ECONNREFUSED`.
- `infrastructure/telemetry.ts::reportError(component, file, method, message, pageUrl, extraLogs, terminal)` —
  deduplica por `component|message` na sessão; já anexa a cauda do `app.log`.
- `infrastructure/userFriendlyError.ts` (l. 182-195) — `ECONNREFUSED` na área `browse` vira "perdeu a conexão
  interna... feche e abra o aplicativo": é o que o cliente leu por 2 h 30 min.
- `src/server/app/homelock.go::AcquireHomeLock` — trava por handle do arquivo: morto o processo, o Windows solta a
  trava; a nova subida não cai no conflito. `interfaces/http/queue_resume.go::ResumeQueuedJobs` — ao subir, relança
  os jobs salvos e devolve os com erro como `Error`: a fila continua sozinha depois da nova subida.
- Mensagem errada (Go): `services/pipeline/stage_checkpoint.go::convertGODResilient` roda a conversão pela fase
  `convert-god` de `runDirectoryStageWithContext`, que devolve o erro por `local_resilient.go::classifyLocalStorageFailure`.
  Esta só embrulha em `ErrLocalStaging` (que para a cadeia: `fallback.go::isLocalStorageHalt`) se
  `isLikelyLocalStorageError` reconhecer o texto; "Não existem recursos de sistema suficientes" (Win32 1450) não
  está nas listas (l. 322-350 e `isLikelyLocalDeviceError`, l. 270-292). A cadeia seguiu, e
  `fallback.go::fallbackUserMessage` (l. 114) escolhe o **primeiro** erro que não é "fonte sem o jogo": o `ia` tinha
  falhado antes com "Download failed: ... muito lento", que `app/user_error.go::FormatErrorForUser` (seção 5,
  `download failed`) traduz como "Não foi possível baixar o jogo pela internet agora".
- `fallback.go::localStagingMessage` (l. 31-45) — hoje, para `ErrLocalStaging` que não é disco cheio, devolve
  "Falha no armazenamento de trabalho do PC... " + o erro cru; a nova frase de memória entra antes desse fim.

### Provas (comando literal -> resultado)

- `python -I telemetria.py logs 18111 18112` (cópia do script da triagem, `RETROBAT_ROOT=C:/projects/retrobatnew`)
  -> `err18112_seq0.log` com 1421 linhas. Trechos (usuário do Windows trocado por `<u>`):
  - l. 519: `ERROR [Call of Duty - Black Ops (Japan) (Fukikaeban)]: iso2god failed: iso2god: part 39: write data:
    write C:\Users\<u>\...\Data0039: Não existem recursos de sistema suficientes para concluir o serviço solicitado.`
  - l. 520: `FALLBACK FAILED [...]: huggingface: jogo nao encontrado no catalogo | ia: Download failed: interrupted after
    11.86 MB nesta tentativa: download muito lento, ... | minerva: ... Minerva sem fontes ativas ... | ia (retry): GOD
    convert failed: iso2god: part 39: ... Não existem recursos de sistema suficientes ...`
  - l. 521: `[JOB ERROR] ...: Não foi possível baixar o jogo pela internet agora. ...` (a mensagem errada, provada)
  - l. 522-525: a fila passou ao próximo jogo (`Jimakuban`) e, 0,4 s depois, `VirtualAlloc of 8192 bytes failed with
    errno=1455` / `fatal error: out of memory`.
  - l. 833-835: `BACKEND_END reason=process_exit exitCode=2 signal=none` e `[INFO] Process closed (code=2, signal=none)`;
    nenhuma linha `[INFO] Starting:` depois.
  - `grep -c ECONNREFUSED err18112_seq0.log` -> `586` (02:26 a 04:47, fila, FTP e catálogo).
- Extração antes da queda: `EXTRACT PROGRESS ... vol=C: livre=85.79 GB` — não era disco cheio.

### Hipóteses descartadas (e por quê)

- **Trava `.godsend.lock` impediria a nova subida:** não; a trava é por handle (`homelock.go::lockFileHandle`) e o
  sistema a solta quando o processo morre. O retry de conflito que já existe cobre o caso raro de corrida.
- **Reiniciar em toda saída (inclusive antes de abrir a porta):** não; falha de subida (porta, pasta, binário) já tem
  tratamento e mensagem próprios, e religar sem limite entraria em laço. A nova subida vale só para queda **depois** de
  `GODSEND_LISTEN_PORT` e sem `stopRequested`/`restartPending`.
- **Corrigir `fallbackUserMessage` para usar o último erro:** fora de escopo; a escolha do primeiro erro é decisão
  registrada ([[pipeline-jogo-nao-encontrado-em-nenhuma-fonte-mostra-mensagem-de-internet_2026-11-24T21-07]]). Com
  a falta de recursos como falha do PC, a cadeia para em `haltOnLocalStorageFailure` e essa escolha não roda.
- **Medir a memória do nosso servidor (tarefa 4 da triagem):** o Electron não lê a memória do processo Go depois que
  ele morreu, e medir por amostragem é código novo sem pergunta pendente que o justifique agora. Entra só a memória
  total/livre do PC no relato da queda (`os.totalmem/freemem`, uma linha). **Não medido:** quanto da memória era nosso.
- **Casador de telemetria:** sem `casador`. `ECONNREFUSED` também aparece com o servidor parado pelo cliente, e o
  relato novo da queda continua legítimo na versão corrigida (a queda é do PC do cliente): nenhum texto estável
  prova que o defeito voltou.

### Tarefas

- [ ] `reiniciar-servidor-apos-queda` (implementacao) — `backendClient.ts::finishProcessLifecycle`: queda não pedida
  depois de aberto → `reportError` (memória + trecho do `fatal error`, em 2 entradas) + nova subida com limite; nova
  subida que morre antes da porta encerra a série; `configHandlers.ts::config:set-app-data-dir` para por
  `stopGodsend()` — `backendLifecycle.test.cjs`
- [ ] `avisar-quando-o-servidor-nao-volta` (implementacao, depende da anterior) — aviso em português simples quando a
  série de novas subidas acaba sem servidor (limite ou subida que falhou) + doc-sync (`AGENTS.md`, `docs/features.md`)
  — `backendLifecycle.test.cjs`
- [ ] `falta-de-memoria-do-pc-para-a-cadeia` (implementacao) — `local_resilient.go::isLikelyLocalStorageError` +
  `fallback.go::localStagingMessage` — `local_resilient_test.go`, `fallback_test.go`

### Plano de teste

- **Offline (sem slot):** `node --test tests/unit/backendLifecycle.test.cjs` (queda com porta aberta → 2º spawn e 1
  relato; parada pedida → nenhum spawn; esgotado o limite → nenhum spawn e aviso); `go test -count=1
  ./services/pipeline/ ./app/` em `src/server` (mensagens pt/en reconhecidas, cadeia para, frase sobrevive ao
  `FormatErrorForUser`).
- **T2 reprodução como o usuário (E2E, no slot):** ver `## Roteiro E2E` (o motor grava).
- **Controle positivo:** `deploy --at-base` + `npm start` na pasta da base: matar o servidor (`taskkill /F /PID`) → nenhuma linha
  `[INFO] Starting:`, nenhum `godsend-windows-x64` novo, Catálogo com "perdeu a conexão interna".
- **T3 regressão direcionada:** sair do app não pode religar o servidor nem deixar processo órfão; botão de parar da
  Home não religa; reinício pedido (mudar a pasta de armazenamento/porta em Configurações, `restartGodsendIfRunning`)
  continua subindo uma vez só; reabertura imediata com trava (teste existente); `go test -count=1 ./...` e
  `npm --prefix src/electron-app run test:safety`.

### Sessões seguintes

- dev `reiniciar-servidor-apos-queda`: effort high, ultrathink sim — ciclo de vida com temporizadores e quatro
  caminhos de saída (pedida, reinício, trava, queda) que não podem se cruzar.
- dev `avisar-quando-o-servidor-nao-volta`: effort medium, ultrathink não — ramo único no fim do limite.
- dev `falta-de-memoria-do-pc-para-a-cadeia`: effort high, ultrathink não — lista de textos e uma frase, com os
  testes de não sobreposição que já existem; `high` porque o manual exige esse piso para `src/server/services/pipeline/`
  e o predicado novo passa a parar a cadeia em todas as fases `download-*`/`extract-*`/`convert-*` (revisão do plano,
  rodada 1; era `medium`).

### Observações

- A escolha do primeiro erro em `fallbackUserMessage` mostra mensagem de internet sempre que um provedor anterior
  falhou por rede e o último falhou por outro motivo (ex.: arquivo danificado). É decisão registrada; não reabri.
- O `errno=1455` (arquivo de paginação pequeno) mata o Go sem volta: nenhum código nosso o evita. Se as quedas
  voltarem na telemetria com o relato novo, medir a memória do servidor na conversão GOD (`utils/iso2god.go`).

## Revisao do planejamento (rodada 1)

**Resultado:** corrigida — a causa raiz e as três tasks estão certas; corrigi uma parada pedida que viraria "queda",
o relato que perderia a memória e a causa da queda, uma nova subida que falha calada, a reserva do doc-sync, o effort
da task do Go e o comando de matar o servidor no roteiro.

### Correcoes

- `reiniciar-servidor-apos-queda`, reserva e "O que mudar" — faltava `src/electron-app/ipc/configHandlers.ts`. O handler
  `config:set-app-data-dir` (l. 213-217) para o servidor com `const proc = getProcess(); if (proc) proc.kill();`, sem
  `stopRequested = true`. Cenário: com o ramo novo (`!stopRequested && heardListenPort`), trocar a pasta de dados em
  Configurações manda um relato falso `backend exited unexpectedly` à telemetria, põe "está sendo religado" na Home e
  agenda uma nova subida em ~2 s, no meio da migração da pasta. Prova: `grep -rn "getProcess\|stopGodsend\|...\|\.kill("
  src/electron-app --include=*.ts` → é o único chamador fora de `backendClient.ts` que chama `.kill()` no processo do
  servidor (`bootstrap.ts` e os outros de `configHandlers.ts` usam `stopGodsend`/`restartGodsendIfRunning` ou só testam
  `getProcess()`); `appDataPath.ts::migrateAppData` é síncrono e `prepareWritableRuntime` usa `userData/runtime` no app
  empacotado. Corrigido: a task troca o `proc.kill()` por `stopGodsend()`, a reserva tem o arquivo, e a validação tem o
  `git grep -n "getProcess()" src/electron-app`.
- `reiniciar-servidor-apos-queda`, `extraLogs` do relato — o rascunho pedia "as últimas linhas `[ERR]` (até ~30)" mais a
  linha `mem total=`. Cenário: (a) `infrastructure/telemetry.ts::buildPayload` só leva 19 entradas de `extraLogs`
  depois da cauda do log (`if (logs.length >= 20) break`): 30 linhas soltas com a memória no fim perdem `mem total=`, e
  o T2 do roteiro, que procura essa linha no relato, falharia; (b) o `fatal error` do runtime Go despeja as goroutines:
  no log do 18112 (seção Provas) o `fatal error: out of memory` está na l. 524 e o `BACKEND_END` na l. 833, então as
  últimas 30 linhas seriam só frames, sem a causa. Prova: `buildPayload` e `readLogTail` abertos (`MAX_LOG_BYTES =
  256 KB`, limite de 20 entradas). Corrigido: duas entradas, nesta ordem: `mem total=...`, depois uma string com o
  trecho a partir do primeiro `panic:`/`fatal error:` (com a linha `runtime:` antes), ou as últimas ~30 linhas se não
  houver esse cabeçalho; o teste 1 confere as duas entradas.
- `reiniciar-servidor-apos-queda` e `avisar-quando-o-servidor-nao-volta` — a nova subida que morre **antes** de abrir a
  porta caía no `markBackendStopped()` final: nem religava nem avisava. Cenário: o PC continua sem memória e o processo
  novo morre na subida; o cliente fica como no bug (Catálogo com "perdeu a conexão interna"), só que agora depois de
  ler na Home "está sendo religado". Prova: `finishProcessLifecycle` (l. 350-393) só tem os ramos `restartPending`, o
  retry de trava (`sawHomeLockConflict`) e o fim; o ramo novo do plano exige `heardListenPort`. Corrigido: com uma série
  de quedas ativa, essa saída vai ao mesmo `onCrashRestartsExhausted()` (task 1, teste 5 novo, evento `crash restarts
  exhausted`), e o aviso vale para os dois casos (task 2, teste 3 novo; teste 5 novo: parada pedida não avisa).
- `avisar-quando-o-servidor-nao-volta`, reserva — faltavam `docs/features.md` e `AGENTS.md`. Cenário: o diálogo novo é
  comportamento visível; a regra do repo (`.claude/CLAUDE.md`, doc-sync no mesmo commit) faria o dev tocar arquivo fora
  da reserva. Prova: `docs/features.md` l. 20 já descreve o diálogo "O Xbox 360 Companion parou de responder" (o
  precedente); `doc-sync.md` l. 16 e 19. Corrigido: `files` da task 2 = `backendClient.ts`, o teste, `AGENTS.md` e
  `docs/features.md` (uma frase em cada), e o rascunho diz onde.
- `falta-de-memoria-do-pc-para-a-cadeia`, effort — `effort.dev` era `medium`. O manual (seção Planning, **Effort**) manda
  `high` para `src/server/services/pipeline/`, e o predicado novo passa a parar a cadeia em todas as fases
  `download-*`/`extract-*`/`convert-*` (`local_resilient.go::hostStagedPhase`, chamado por `classifyLocalStorageFailure`
  em `digital.go`, `minerva.go`, `huggingface.go`, `pipeline.go`, `rom.go` e `stage_checkpoint.go`). Corrigido:
  `medium -> high` no JSON e em "Sessões seguintes".
- `## Roteiro E2E` (JSON `roteiro_e2e`), como matar o servidor — usava `Stop-Process -Id <PID> -Force` e esperava
  `Process closed (code=1, ...)` e o relato `(code=1`. Cenário: a Aceitação veria `code=4294967295` e marcaria
  divergência. Prova: sonda `node probe-kill.cjs` (em `reports\<slug>-revisao-plano\`), que abre um processo `node` e o
  mata de fora → `stop-process: code=4294967295 signal=null` e `taskkill: code=1 signal=null`. Corrigido: os três
  passos usam `taskkill /F /PID <PID>`, e o roteiro diz por que não `Stop-Process`. T3 ganhou a linha de que a troca de
  pasta de dados não entra no E2E (migra o `userData` que o dono usa) e a prova dela é o `git grep`.

### O que conferi

- `backendClient.ts::startGodsend`/`finishProcessLifecycle`/`stopGodsend`/`stopGodsendAndWait`/`restartGodsendIfRunning`
  (arquivo inteiro, 594 linhas) → bate com a Causa raiz: fora `restartPending` e o retry de trava, a saída cai em
  `markBackendStopped()` sem `reportError`; `stopRequested` é posto antes de matar nas paradas pedidas; `startGodsend`
  zera `stopRequested` e chama `clearHomeLockRetry()`.
- `app/quitLifecycle.ts::createBeforeQuitHandler` → com o servidor morto (espera da nova subida), chama `stopSync` =
  `stopGodsend`, que terá de limpar o temporizador novo: o rascunho já manda limpar em `stopGodsend`/`stopGodsendAndWait`/
  `startGodsend`.
- `src/server/main.go` (`grep os.Exit|log.Fatal|Shutdown(`) → o Go só sai depois de abrir a porta se `server.Serve`
  falhar (`os.Exit(1)`, já com `telemetry.Report`): nenhuma saída voluntária que a nova subida religaria por engano.
- `app/homelock.go::AcquireHomeLock` → `os.OpenFile` (handle não herdável): a hipótese descartada da trava se sustenta.
- `infrastructure/backendReadiness.ts` → `markBackendStarting` segura as requisições até `GODSEND_LISTEN_PORT` ou 120 s;
  `markBackendStopped` as solta.
- `interfaces/http/queue_resume.go::ResumeQueuedJobs` → relança os jobs salvos e loga `QUEUE RESUME: retomando %q da
  sessao anterior` (bate com o sinal do T2).
- `infrastructure/telemetry.ts::reportError` → deduplica por `component|message`; `errorReportingEndpoint` da config é
  usado por `send` (o ouvinte local do roteiro funciona).
- `tests/unit/backendLifecycle.test.cjs::loadBackendClientHarness` → mock de `electron` só com `BrowserWindow`,
  `reports` guarda os argumentos de `reportError` (o teste 1 lê `reports[0][5]`); `test:safety` roda
  `tests/unit/*.test.cjs`.
- `app/window.ts::watchRendererHealth` l. 147-148 → o padrão de `dialog` resolvido na hora da chamada que a task 2 cita
  existe.
- Go: `local_resilient.go::isLikelyLocalStorageError` (l. 322; único chamador `classifyLocalStorageFailure`, l. 389),
  `isLikelyLocalDeviceError` (l. 271), `classifyLocalStorageFailure` (embrulha `convert-*` em `ErrLocalStaging`, pula
  erro de rede), `pipeline.go` l. 434 (`GOD convert failed: %w`, preserva o sentinela), `fallback.go` l. 367-369 (o
  retry do caso real para em `haltOnLocalStorageFailure`, que usa `localStagingMessage`), `fallbackUserMessage` (l. 114),
  `app/user_error.go::FormatErrorForUser` (sem regra de memória), nomes dos testes `TestLikelyLocalStorageError`,
  `TestExtractionErrorClassificationsDoNotOverlap` e `internetMsg` em `fallback_test.go` l. 62 → como o plano diz.
- Sonda `node probe-renderer.mjs` (cópia de `userFriendlyError.ts` em `reports\<slug>-revisao-plano\`) →
  `memoria IGUAL`, `discoCheio IGUAL`: a frase nova de memória sai igual de `formatErrorForUser(area: "queue")`, que a
  Fila aplica (`QueuePage.tsx` l. 124-126). Nota posta no rascunho da task do Go.
- Não refiz `python -I telemetria.py logs 18111 18112`: o log não está no disco e a chamada é ao serviço de produção;
  usei as linhas que o planner registrou em Provas.

### Observacoes

- Hoje (sem este plano) uma falha de `migrateAppData` em `config:set-app-data-dir` deixa o app sem servidor (o handler
  matou o processo e não relança). Com `stopGodsend()` continua assim; não é desta demanda.
- O servidor que cai deixa vivos os filhos (ex.: `aria2c` de um download Minerva): `taskkill /F` sem `/T` e o
  `fatal error` do Go não os matam (`grep -rln "JobObject|KILL_ON_JOB_CLOSE|CreateJobObject" src/server` → nada).
  Não medido se o `aria2c` órfão atrapalha o download retomado pela nova subida.

## Roteiro E2E

**Preparo (os dois lados):** copie `%APPDATA%\xbox-360-companion-electron\config.json` para a evidência e devolva-o no fim. Para não mandar relato falso à telemetria de produção, ponha `errorReportingEndpoint` num ouvinte HTTP local seu (ex.: um `node -e` que grava cada POST num arquivo da evidência) antes de abrir o app; esse arquivo é a prova do relato. Destino de download: uma pasta local da máquina (não precisa de pendrive).

**Controle positivo (base, `deploy --at-base` + `npm start` na pasta que o helper imprimir):**
1. Abra o app e espere a Home mostrar `Xbox 360 Companion Backend Server` e `GODSEND_LISTEN_PORT`; anote o PID: `Get-Process godsend-windows-x64 | Select Id,Path` (Path dentro da pasta da base).
2. Catálogo: a lista carrega.
3. `taskkill /F /PID <PID>` (mata só o servidor, como a queda real, que foi `fatal error: out of memory`, exit 2). Não use `Stop-Process -Force`: o Node o recebe como `code=4294967295`, não `code=1` (medido na revisão do plano).
4. **Sinal do sintoma:** a Home mostra `[INFO] Process closed (code=1, ...)` e **nenhuma** linha `[INFO] Starting:` depois; `Get-Process godsend-windows-x64` vazio após 15 s; Catálogo → "Tentar de novo" mostra "O programa ainda está terminando de carregar ou perdeu a conexão interna..."; o ouvinte não recebe relato de queda. Feche só o que abriu.

**T2 com a correção (`npm start` na lane):**
1. Mesmo passo 1 (Path dentro da lane). Ponha na Fila um jogo pequeno com destino na pasta local e espere o progresso de download aparecer.
2. `taskkill /F /PID <PID>` durante o download.
3. **Esperado:** em até ~5 s a Home mostra a linha em português de que o programa interno parou e está sendo religado, depois `[INFO] Starting:`, o banner e `GODSEND_LISTEN_PORT`; há um `godsend-windows-x64` com PID novo e Path na lane; o log do backend tem `QUEUE RESUME: retomando "<jogo>"` e o download continua na Fila; o Catálogo carrega sem erro; o `app.log` (`%APPDATA%\xbox-360-companion-electron\logs\`) tem o evento `BACKEND ... unexpected exit ... restarting (1/3)`; o ouvinte local recebeu **um** relato com `backend exited unexpectedly after listening (code=1` e a linha `mem total=`.
4. **Limite e aviso:** repita o `taskkill /F /PID` no PID novo a cada vez que a porta abrir, até a 4ª queda. Esperado: 3 religadas, e na 4ª nenhum processo novo; a Home mostra `[ERROR] O programa interno do Xbox 360 Companion parou várias vezes seguidas...`; aparece **um** aviso na janela com essa frase e botão OK (print da janela do diálogo por PrintWindow, ou Playwright com `dialog.showMessageBox` substituído por `electronApp.evaluate` registrando a chamada).

**Falta de memória vira mensagem de PC:** não se reproduz pela UI nesta máquina (exige esgotar a memória do Windows); a prova é o teste Go da task `falta-de-memoria-do-pc-para-a-cadeia` (`go test -count=1 ./services/pipeline/ ./app/` em `src/server`).

**T3 regressão direcionada (na lane):**
- Botão de parar o servidor na Home (IPC `godsend:stop`): o servidor para e **não** religa; botão de iniciar sobe de novo.
- Sair pelo menu/bandeja: nenhum `godsend-windows-x64` fica vivo (`Get-Process` vazio) e nenhum relato de queda chega ao ouvinte.
- Configurações: trocar algo que reinicia o servidor (porta ou pasta de armazenamento; `restartGodsendIfRunning`): sobe **um** processo só, sem relato de queda.
- Reabrir o app logo depois de fechar: sobe normalmente (retry de trava existente).
- Não exercitado no E2E: trocar a pasta de dados do app (`config:set-app-data-dir`, agora por `stopGodsend()`), porque migra o `userData` que o dono também usa; a prova é o `git grep` da validação da task `reiniciar-servidor-apos-queda`.
- `go test -count=1 ./...` em `src/server` e `npm --prefix src/electron-app run test:safety`: sem `fail` novo.
