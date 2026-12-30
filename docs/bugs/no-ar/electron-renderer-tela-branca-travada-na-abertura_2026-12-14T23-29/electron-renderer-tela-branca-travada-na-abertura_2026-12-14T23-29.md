---
fecha_por: dono
tasks: [TASK-0035, TASK-0036, TASK-0041]
versao_minima: 2.12.152
---

# Bug: a janela do app abre branca e trava logo depois de iniciar (2.12.151, Windows 10) - passada 1, causa não provada

- **Detectado em:** 2026-12-14 23:29 (UTC-3)
- **Origem:** conversa de WhatsApp (`Wpp_proccess` 239532 a 240709, sem chamado no painel) + telemetria `16836`
- **Classe:** falha funcional / diagnóstico
- **Severidade:** P2 - um cliente sem conseguir usar o app; uma única ocorrência registrada na 2.12.151
- **Complexidade:** desconhecida (sem causa)
- **Versão:** 2.12.151 portátil x64, Windows 10 `10.0.19045`, host `DESKTOP-GT5ABFU`
- **Reincidência:** defeito diferente de [[electron-main-janela-branca-ao-reabrir-com-o-app-ja-aberto-sem-telemetria_2026-10-07T21-48]]. Aquele fix registra queda e travamento do renderer e recarrega na queda; aqui o registro funcionou e o caso é travamento na primeira abertura.

## Sintoma, na ordem que o cliente viveu (UTC-3)

1. 22:37 [240349]: *"o site fala que o app foi descontinuado e so abre o app oficial"* (é o Xbox Console Companion da Microsoft, ver o doc do DSG abaixo).
2. 23:11 [240580]: recebe `https://versions.digitalstoregames.com/xboxcompanion.exe`.
3. 23:34 [240663]: foto da janela "Xbox 360 Companion" inteira branca: *"Depois da barra de progresso fica apenas essa tela branca"*.
4. 23:38 [240681]: foto do app da Microsoft; no canto, notificação cortada *"…abamos de impedir uma ameaça"* com botão *"Ver detalhes"* (antivírus, fabricante não identificado).
5. 23:47 [240709], áudio: *"antes de aparecer essa imagem aí, última, fica aquela tela branca. Quando eu fecho a tela branca (...) volta para essa aí"*.

## Evidência

- Telemetria `16836`, 2026-12-15T02:29:43Z: `renderer unresponsive`, `window.ts`, `ElectronApp v2.12.151`, sem conta. A ligação com o cliente é por horário, versão e Windows 10; não há identificador que prove.
- Log anexo: `app ready` 02:29:20Z, backend escutando em `127.0.0.1:8080` às 02:29:29Z, `APP_RENDERER unresponsive` às 02:29:42Z. Portátil executado de `Downloads`.
- `SELECT ... FROM errors WHERE project LIKE 'xbox-360-companion%' AND user_agent LIKE '%2.12.151%'` -> 1 linha (a `16836`), consultado às ~23:45.
- `window.ts:156-160`: o X chama `preventDefault()` + `hide()`; o processo continua. `electronTray.ts:35-36`: itens "Abrir" e "Sair". Reabrir o arquivo devolve a mesma instância travada.

## Hipóteses - nenhuma verificada

1. Antivírus interferindo no processo do renderer (o aviso das 23:38).
2. PC lento: renderer preso na carga inicial.
3. GPU/composição. Não há evento `gpu process gone` deste host.

## Descartado

- **Pacote publicado sem os arquivos da interface:** `asar.listPackage` de `dist/win-unpacked` e `dist/win-ia32-unpacked` (2.12.151) tem os 4 arquivos que o `index.html` referencia; o sha256 do portátil x64 local é igual ao do `version.json` publicado.
- **Backend caído:** o log mostra o servidor no ar antes do travamento.

## Tarefas propostas

| # | task | prova |
|---|---|---|
| T1 | obter o *"Ver detalhes"* do antivírus e saber se reiniciar o PC resolve | foto do cliente; nova telemetria do host |
| T2 | se repetir sem antivírus envolvido, registrar no log em que ponto o renderer para (carga, montagem, primeira consulta) | linha no log de um caso reproduzido |

## Cruzado

`digitalstoregamesproject`: `docs/modules/chatbot-whatsapp/areas/prompt-kb/bugs/2026-12-14-agente-xbox360-nao-reconhece-o-xbox-console-companion-da-microsoft.md`

## Planejamento (pipeline 20261215-0214, 2026-12-15)

**Veredito:** corrigir — 2 tasks `implementacao`: `renderer-trava-registra-etapa-e-cpu` (o próximo caso diz em que
etapa da carga o renderer parou e se estava calculando ou bloqueado: separa as hipóteses 1-3) e
`renderer-trava-aviso-recarregar-ou-fechar` (com o renderer travado, o app avisa em português e oferece Recarregar /
Esperar / Fechar o app, em vez de uma janela branca cujo X só esconde na bandeja). A causa da trava **segue não
provada** e não é provável nesta máquina (só no PC do cliente); o que é deste repo e testável na lane é o diagnóstico e
a saída para o usuário.
**Complexidade:** media — lógica nova no processo principal do Electron (`watchRendererHealth` + `second-instance`),
sem IPC, rota nem tela React.
**Severidade:** medio — um cliente sem usar o app, uma ocorrência na 2.12.151; há contorno (Sair pela bandeja e abrir
de novo), mas o leigo não o acha sozinho.
**Arquivos a alterar (reserva da onda):**
- `src/electron-app/app/window.ts` — as duas tasks (em sequência: a 2 depende da 1)
- `src/electron-app/tests/unit/rendererHealth.test.cjs` — as duas tasks
- `src/electron-app/app/bootstrap.ts` — task 2 (`second-instance` com renderer travado abre o aviso)
- `docs/features.md` — task 2 (parágrafo da janela/bandeja, linha ~20: o aviso de "parou de responder")

### Causa raiz (simbolos abertos: `arquivo::simbolo` — faz X; em erro, Y)

Causa da trava: **não provada** (hipóteses 1-3 do doc seguem abertas). O que está provado é por que o log não a
distingue e por que o cliente ficou preso:

- `src/electron-app/app/window.ts::watchRendererHealth` (l. 80-135) — no `unresponsive` só grava `RENDERER
  unresponsive` e reporta a mensagem fixa `renderer unresponsive` (l. 112-116); no `responsive` grava a duração, sem
  reportar. **Não registra em que etapa da carga a página estava** (nenhum handler de `did-start-loading`,
  `dom-ready`, `did-finish-load` nem `ready-to-show`) **nem o uso de CPU do renderer/GPU**: "travou carregando",
  "travou executando JS" e "bloqueado de fora (antivírus/GPU)" dão a mesma linha. E não faz nada pelo usuário: a janela
  fica branca indefinidamente.
- `src/electron-app/app/window.ts::attachCloseToTray` (l. 149-168) — o X chama `preventDefault()` + `hide()`: fechar a
  janela travada não fecha o app (o cliente: *"quando eu fecho a tela branca volta para essa aí"*).
- `src/electron-app/app/bootstrap.ts::bootstrapApp`, handler `second-instance` (l. 161-170) — loga o estado e chama
  `window.ts::focusMainWindow` (l. 40-49: `restore`/`show`/`focus`), que não olha se o renderer responde: reabrir o
  `xboxcompanion.exe` devolve a mesma janela travada.
- `src/electron-app/app/window.ts::createMainWindow` (l. 171-232) — cria a janela, chama `watchRendererHealth`,
  `maximize()`+`show()` antes do `loadFile`; o único listener de carga é `did-finish-load` (limpa o cache). É aqui que
  as etapas precisam ser marcadas (ou dentro de `watchRendererHealth`, que recebe a `win`).
- `src/electron-app/infrastructure/telemetry.ts::reportError` (l. 125-) — aceita `extraLogs` (até 20 entradas) além da
  mensagem e deduplica por `component|message` na sessão; anexa o fim do log (`readLogTail`) **no instante do
  report**: por isso o log da `16836` termina na linha `unresponsive` e não diz se o renderer voltou depois.
- API do Electron 42.4.1 conferida em `node_modules/electron/electron.d.ts`: `app.getAppMetrics(): ProcessMetric[]`
  (l. 1153; `ProcessMetric` tem `pid`, `type`, `creationTime`, `cpu`), `CPUUsage.cumulativeCPUUsage` = segundos de CPU
  desde o início do processo (l. 7355; `percentCPUUsage` é "desde a última chamada", 0 na primeira: não serve sem
  amostra anterior), `webContents.getOSProcessId()` (l. 17945), `forcefullyCrashRenderer()` (l. 17908), eventos
  `ready-to-show` (BrowserWindow, l. 4639), `did-start-loading` (l. 16826), `dom-ready` (l. 16950),
  `MessageBoxOptions.signal` (AbortSignal fecha o diálogo, l. 21987), `WebFrameMain.collectJavaScriptCallStack()`
  (l. 18831, `@experimental`).

### Provas (comando literal -> resultado)

- `sed -n 1,72p C:/Windows/Temp/triagem/err16836_seq0.log` (log da telemetria `16836`, baixado pela triagem): `app
  ready` 02:29:20.109; `[INFO] Starting: ...godsend-backend.exe` 02:29:23.843 (3,7 s entre `app ready` e
  `startGodsendSafely`, que no `bootstrapApp` vem logo depois de `createMainWindow` + `createTray`); `spawned pid=8128`
  02:29:26.390 (mais 2,5 s); servidor ouvindo 02:29:29.930; `APP_RENDERER unresponsive` 02:29:42.419 (~19-22 s depois
  de criar a janela). Nenhuma linha `did-fail-load`, `console error`, `render-process-gone` nem `gpu-process-gone`
  antes dela. Leitura: PC lento ou com o disco/processos sendo inspecionados (3,7 s para criar janela + bandeja), e
  renderer parado desde a abertura. Não separa as hipóteses: é o que a task 1 resolve.
- `grep -rn "sendSync\|invokeSync" --include=*.ts --include=*.tsx src/electron-app` (fora de `node_modules`) -> nada:
  o renderer não faz IPC síncrono que pudesse bloqueá-lo esperando o processo principal.
- `renderer/main.tsx` e `renderer/App.tsx` (efeito de startup, l. 113-180): só chamadas `godsendApi` assíncronas,
  `setTimeout`/`setInterval`; nada síncrono pesado antes da primeira pintura.
- `tests/unit/rendererNoRemoteCss.test.cjs`: a CSS não carrega nada remoto, então a ausência de `console error` no log
  é normal (não indica que a página não carregou).
- `python -c "...projeto.json..."` -> `telemetria: {prefixo: None}`: o adaptador não tem telemetria configurada, por
  isso o frontmatter não leva `casador`.

### Hipoteses descartadas (e por que)

- **Pacote sem os arquivos da interface / backend caído:** já descartados na passada 1 (acima).
- **IPC síncrono do renderer esperando o processo principal:** não existe `sendSync` no código.
- **Rotina pesada da UI na abertura (como a hipótese 2 do bug de 2026-10-07):** o startup do `App.tsx` é todo
  assíncrono (sem laço nem parse grande antes da primeira pintura); uma trava de ~20 s aí exigiria CPU presa, o que a
  task 1 passa a medir.
- **Recarregar sozinho ao travar (como no crash):** descartado como comportamento automático: num PC lento a trava
  pode ser só demora, e recarregar recomeça a carga (laço). Por isso a task 2 pergunta ao usuário.
- **Pilha JS da trava com `collectJavaScriptCallStack()`:** fora do plano: é `@experimental` e exige o cabeçalho
  `Document-Policy: include-js-call-stacks-in-crash-reports` na página, que um `loadFile` (`file://`) não envia;
  etapa + CPU já separam "JS em laço" de "bloqueado".

### Tarefas

- [ ] `renderer-trava-registra-etapa-e-cpu` (implementacao) — `window.ts::watchRendererHealth` marca as etapas
  (`did-start-loading`, `dom-ready`, `did-finish-load`, `ready-to-show`) com ms desde a criação da janela; no
  `unresponsive` loga e reporta `renderer unresponsive stage=<etapa>` com CPU acumulada/memória do renderer e da GPU
  (`app.getAppMetrics`) nos `extraLogs`; no `responsive` depois de um report, reporta `renderer responsive again` com
  a duração. Teste: `rendererHealth.test.cjs` com `webContents` e métricas falsos.
- [ ] `renderer-trava-aviso-recarregar-ou-fechar` (implementacao, depende da anterior) — com o renderer ainda travado
  10 s depois do `unresponsive` (ou no `second-instance` com ele travado), `dialog.showMessageBox` em português:
  Recarregar a janela / Esperar / Fechar o app; `responsive` fecha o aviso (`signal`). Teste: `rendererHealth.test.cjs`
  com diálogo falso e relógio injetado.

### Plano de teste

- **Offline (sem slot):** `node --test tests/unit/rendererHealth.test.cjs tests/unit/singleInstance.test.cjs
  tests/unit/windowTray.test.cjs` + `test:safety` + build do helper.
- **T2 reproducao como o usuario (E2E, no slot):** a trava do cliente (antivírus/PC lento na primeira abertura) não
  reproduz nesta máquina e o hang monitor do Chromium não disparou com laço + `sendInputEvent` no E2E de 2026-10-12.
  Reprodução possível: app da lane aberto na Home, renderer travado de verdade por um laço JS (`executeJavaScript`
  pelo processo principal via Playwright), `unresponsive` real (clique do Playwright com timeout) ou, se não vier em
  30 s, emitido no `webContents` pelo processo principal (registrar qual dos dois). Ver `## Roteiro E2E`.
- **Controle positivo:** `deploy --at-base` + mesma injeção: só `RENDERER unresponsive` sem etapa nem CPU, nenhum
  aviso, a janela fica travada; o X esconde e o segundo `electron .` devolve a mesma janela travada.
- **T3 regressao direcionada:** crash do renderer sem trava segue recarregando 1x (`render-process-gone`), X esconde
  na bandeja, Sair da bandeja fecha, `second-instance` com renderer saudável só foca (sem aviso); `go test` e
  `test:safety` sem `fail` novo.

### Sessoes seguintes

- dev task 1: effort medium, ultrathink não — handlers e formatação de linha num módulo que já tem o padrão e o teste.
- dev task 2: effort high, ultrathink sim — máquina de estados com timer, diálogo assíncrono abortável e a interação
  com a recarga pós-crash (trava de 60 s) e com o Quit.
- teste (Aceitação em lote): o roteiro abaixo; classificar se o `unresponsive` foi real ou emitido exige atenção.

## Roteiro E2E

Caminho do cliente (caso 16836): abrir o app -> janela fica branca/travada -> fechar no X (so esconde) -> abrir o exe de novo (volta a mesma janela travada). A trava do cliente (antivirus/PC lento na 1a abertura) nao reproduz nesta maquina; reproduzimos a TRAVA do renderer no app da lane e provamos o diagnostico e a saida.

**Preparo (slot):** Playwright `_electron.launch` sobre o `main.js` da lane (`src/electron-app/playwright.config.ts`); copiar o `config.json` do userData dev para a evidencia antes. Esperar a Home (ou o onboarding) renderizada. Stub do aviso pelo processo principal: `electronApp.evaluate(({ dialog }) => { globalThis.__hangDialogs = []; dialog.showMessageBox = async (w, o) => { globalThis.__hangDialogs.push({ ...o, signal: undefined }); return { response: globalThis.__hangAnswer ?? 1 }; }; })`.

**Trava:** pelo processo principal, `webContents.executeJavaScript('while(true){}')` (nao aguardar a promise). Tentar o `unresponsive` REAL: `page.mouse.click(10,10)` sem await/ com timeout, esperar ate 30 s pela linha `RENDERER unresponsive` no log do app dev (`%APPDATA%\xbox-360-companion-electron\logs\`). Se nao vier (o hang monitor nao disparou no E2E de 2026-10-12), emitir `webContents.emit('unresponsive')` pelo processo principal e REGISTRAR na evidencia que foi emitido.

**Controle positivo (`deploy --at-base`, `npm start`/Playwright na pasta cache-<sha12>):** mesma trava -> log so `RENDERER unresponsive` (sem `stage=` nem metricas); `__hangDialogs` vazio 20 s depois; `executeJavaScript('1')` nao resolve (janela travada); fechar no X esconde (`isVisible()=false`); segundo `electron .` -> log `second-instance ...` e a mesma janela volta travada, sem aviso.

**T2 com o fix (lane):**
1. Diagnostico (task renderer-trava-registra-etapa-e-cpu): linha `RENDERER stage ...` para cada etapa na abertura; na trava, `RENDERER unresponsive stage=ready-to-show +<ms> ms` (ou did-finish-load) com `cpuSec` do renderer perto do tempo travado (laco JS) e da GPU; com stub de telemetria ou conferindo a chamada, o report `renderer unresponsive stage=...`. NUNCA mandar report de teste para a telemetria de producao (desligar `errorReporting` no config da lane ou usar stub; o arnes de 2026-10-11 vazou um).
2. Aviso (task renderer-trava-aviso-recarregar-ou-fechar): ~10 s depois do unresponsive, `__hangDialogs` tem 1 entrada com message 'O Xbox 360 Companion parou de responder', detail em portugues e botoes ['Recarregar a janela','Esperar','Fechar o app'].
3. Resposta 0 (`__hangAnswer=0` antes da trava): log `hang dialog choice=reload`; `getOSProcessId()` do renderer muda; a Home renderiza de novo (`#root` com texto, `window.godsendApi` presente); `Get-Process godsend-windows-x64` com o MESMO PID (backend nao reiniciou); nenhum report `renderer gone`.
4. Resposta 1 (Esperar), renderer ainda travado: o aviso volta depois de ~10 s (2a entrada). Depois, parar o laco (crash forcado pelo teste) e conferir que nao ha mais aviso.
5. Segundo `electron .` com o renderer travado: log `second-instance ... unresponsive=true` e aviso na hora (sem esperar 10 s).
6. Resposta 2 (Fechar o app): log `before-quit`, o Electron sai e o `godsend-windows-x64` da lane para.
7. Prints so da janela do app (e do aviso real uma vez, se der por PrintWindow do hwnd do dialogo, sem stub).

**T3 regressao direcionada:** `forcefullyCrashRenderer()` SEM trava -> `render-process-gone reason=...`, `reloading after render-process-gone`, report `renderer gone` (comportamento de 2026-10-12 inalterado); fechar no X esconde e mostra o balao 1x; Sair da bandeja fecha; segundo `electron .` com renderer saudavel so foca (sem aviso, `unresponsive=false`); `go test -count=1 ./...` em src/server e `npm --prefix src/electron-app run test:safety` sem fail novo. T4: logs do app dev sem erro novo atribuivel ao fix. Devolver o `config.json` original no fim.

**Falta para fechar (fecha_por: dono):** o proximo caso real de cliente com a versao nova, cujo report trara a etapa e a CPU da trava (separa antivirus/PC lento/GPU).

## Evidência nova (triagem de 2026-12-23): travamentos e quedas com o diagnóstico da 2.12.152

**Errors (serviço):** 15928, 17194, 17213, 17316, 17467, 17476, 17503, 17524, 17565, 17822, 17823, 17830 (12 abertos). A causa segue não provada; o doc fica em `no-ar/`.

O diagnóstico da 2.12.152 funcionou e mostra que estes casos **não** são a trava na primeira abertura: todos os
`unresponsive` vieram depois de `ready-to-show`.

| Erro | Versão | Máquina | Evento | CPU do renderer / idade do processo | Memória |
|---|---|---|---|---|---|
| 17194 | 2.12.152 | A | unresponsive | 15.387,9 s / 12.237,6 s | 2,1 GB |
| 17565 | 2.12.152 | A | unresponsive | 7.377,8 s / 9.980,2 s | 1,06 GB |
| 17213 | 2.12.152 | A | crashed, exitCode=2 | - | - |
| 17467 | 2.12.152 | A | crashed, exitCode=-2147483645 | - | - |
| 15928 | 2.12.143 | A | oom | - | - |
| 17524 | 2.12.152 | B | unresponsive | 118,7 s / 486,3 s | 454 MB |
| 17830 | 2.12.166 | desconhecida | unresponsive | 250,8 s / 6.839,6 s | 52 MB |
| 17822, 17823 | 2.12.166 | C | renderer e GPU caíram juntos | - | - |
| 17316 | 2.12.152 | desconhecida | crashed, exitCode=-1073741819 | - | - |
| 17503, 17476 | 2.12.152, 2.12.155 | desconhecida | unresponsive; GPU caiu | - | - |

- O consumo alto só apareceu na máquina A, que também tem downloads corrompidos em série
  ([[pipeline-downloads-corrompidos-em-serie-em-fontes-diferentes-investigacao_2026-12-23T13-36]]). Defeito no PC é hipótese forte, não provada.
- **Descartado como causa principal:** o painel de log. `renderer/App.tsx` guarda as linhas sem limite
  (`setOutputLines(prev => [...prev, line])`), enquanto `backendClient.ts` corta em 3.000. Mas o log do 17565 tem 1.570
  linhas em 1 h 44 min, pouco para explicar 1 GB. Vale limitar, sem esperar que resolva isto.
- **Falta:** um perfil de CPU do renderer com fila longa em andamento.

## Evidência nova (triagem de 2026-12-30): mais um caso de consumo alto, agora na 2.12.166

**Errors (serviço):** 18215, 18216, 18359, 18502, 18503, 18626, 18627, 18768, 18769 (abertos). A causa segue não provada; o doc fica em
`no-ar/`. Nenhum caso em versão igual ou posterior à 2.12.168 até 2026-12-30.

| Erro | Versão | Evento | CPU do renderer / idade do processo | Memória |
|---|---|---|---|---|
| 18502, 18503 | 2.12.166 | unresponsive e, 2 s depois, `oom` | 1.250,2 s / 1.794,5 s | 1,26 GB |
| 18215, 18216 | 2.12.129 | `oom`, recarregou e travou de novo | sem diagnóstico nessa versão | - |
| 18359 | 2.12.152 | unresponsive | 9,9 s / 255,4 s | 277 MB |
| 18768, 18769 | 2.12.166 | unresponsive | 141,8 s / 8.782,2 s | 132 MB |
| 18626, 18627 | 2.12.150 | GPU e renderer caíram juntos | - | - |

- 18502/18503 repete o padrão da máquina A (CPU perto de 70% da vida do processo e mais de 1 GB). Se é a mesma máquina, não foi conferido.
- Nos dois `oom`, o cliente trocava de aba no catálogo durante um download. O 18215 abriu "digital" (14.303 jogos) e "dlc" (11.730) no
  minuto e meio antes da queda; o 18503 abriu as mesmas abas. **Hipótese, não provada:** a lista inteira na tela consome a memória. Falta medir
  o renderer nessas abas.
- 18359 é outro quadro: CPU quase parada, e a busca de USB do Windows estourando o prazo. O PC inteiro parecia lento.
