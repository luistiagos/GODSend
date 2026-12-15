---
tipo: implementacao
demandas: [electron-renderer-tela-branca-travada-na-abertura_2026-12-14T23-29]
depende_de: [TASK-0035]
integrado_em: 6b57b99c173aee5182269ab3b9256724c3449ffb
---
# Renderer travado: avisar em português e oferecer Recarregar / Esperar / Fechar o app

## Objetivo

O cliente do caso `16836` (2.12.151) ficou com a janela branca travada: o X só esconde na bandeja
(`window.ts::attachCloseToTray`) e abrir o `xboxcompanion.exe` de novo devolve a mesma janela travada
(`bootstrap.ts` `second-instance` -> `window.ts::focusMainWindow`). Depois desta task, com o renderer travado o app
mostra um aviso nativo (o processo principal está livre, só o renderer parou) com saída para o leigo.

## O que mudar

`src/electron-app/app/window.ts::watchRendererHealth` (depois da task `renderer-trava-registra-etapa-e-cpu`, que
mexe na mesma função):

1. No `unresponsive`, armar um timer de `RENDERER_HANG_DIALOG_DELAY_MS = 10_000` (exportar a constante). Se o
   `responsive` chegar antes, cancelar. Se disparar com o renderer ainda travado, a janela não destruída e
   `!isQuitting()`, abrir o aviso (no máximo um aberto por vez).
2. O aviso: nova dep injetável `showDialog(win, options): Promise<{response:number}>`, cujo padrão resolve
   `dialog.showMessageBox` **na hora da chamada** (ex.: `(w, o) => dialog.showMessageBox(w, o)`, com `dialog`
   importado de `electron`), para o E2E poder trocá-la por um stub pelo processo principal. Opções:
   `type: "warning"`, `title: "Xbox 360 Companion"`, `message: "O Xbox 360 Companion parou de responder"`,
   `detail` em português simples dizendo que os downloads continuam ao recarregar e que, se voltar a travar, é para
   fechar o app e conferir se o antivírus bloqueou o Xbox 360 Companion (AGENTS.md item 7: o usuário é leigo),
   `buttons: ["Recarregar a janela", "Esperar", "Fechar o app"]`, `defaultId: 0`, `cancelId: 1`, `noLink: true`, e
   `signal` de um `AbortController`: o `responsive` (e o `render-process-gone`) abortam o aviso aberto
   (`MessageBoxOptions.signal`, `electron.d.ts` l. 21987). Antes de abrir, `focusMainWindow()`-equivalente na `win`
   (se estiver escondida na bandeja, mostrar) para o aviso não sair atrás de nada.
3. Respostas (logar `RENDERER hang dialog choice=<reload|wait|quit|aborted>`):
   - **0 Recarregar:** `wc.forcefullyCrashRenderer()` e depois exatamente UMA recarga. O `render-process-gone`
     resultante NÃO pode reportar `renderer gone` nem cair na trava de laço de 60 s (é ação do usuário: marque um flag
     "recuperação pedida" que o handler de `render-process-gone` consome: loga, não reporta, recarrega
     independentemente do cooldown). O backend não reinicia (o `bootstrapApp` o inicia uma vez, no `whenReady`).
   - **1 Esperar (ou Esc):** rearmar o timer; se ainda travado depois do atraso, o aviso volta.
   - **2 Fechar o app:** o mesmo caminho do "Sair" da bandeja (`bootstrap.ts`: `setIsQuitting(true); app.quit()`),
     como dep injetável `quit` (padrão: `setIsQuitting(true); app.quit()`), para o `before-quit` parar o backend.
   - abortado (`responsive`): nada além do log.
4. **`second-instance` com o renderer travado:** expor de `window.ts` algo como `isMainRendererUnresponsive()` /
   `showHangDialogNow()` (nomes a critério) e, em `src/electron-app/app/bootstrap.ts::bootstrapApp`, handler
   `second-instance` (l. 161-170): o log ganha `unresponsive=<bool>`; se travado, abre o aviso na hora (sem esperar o
   timer) além do `focusMainWindow()`. Renderer saudável: comportamento de hoje (só foca).
5. `docs/features.md` (parágrafo da janela/bandeja, l. ~20): uma frase sobre o aviso "parou de responder" e as três
   opções (doc-sync: comportamento visível ao usuário).

Comentário no código cita `[[electron-renderer-tela-branca-travada-na-abertura_2026-12-14T23-29]]`. `CHANGELOG.md`
`[Unreleased]` / `### Fixed`. Sem subir versão. Sem IPC nem rota nova.

## Teste que prova

`src/electron-app/tests/unit/rendererHealth.test.cjs` (relógio e timers injetáveis — `setTimeout`/`clearTimeout` como
deps, ou `node:test` `mock.timers`; `showDialog`, `quit` e `forcefullyCrashRenderer` falsos):
- `unresponsive` + atraso sem `responsive` -> `showDialog` chamado 1x com os 3 botões e a mensagem em português;
- `responsive` antes do atraso -> nenhum aviso; `responsive` com aviso aberto -> `signal.aborted === true`;
- resposta 0 -> `forcefullyCrashRenderer` 1x e exatamente 1 `reload`, sem report `renderer gone`, mesmo com um crash
  real < 60 s antes;
- resposta 1 -> nenhum crash/quit; o aviso volta depois de novo atraso se continuar travado;
- resposta 2 -> `quit` 1x;
- `isQuitting()` verdadeiro ou janela destruída -> nenhum aviso;
- nunca dois avisos ao mesmo tempo (dois `unresponsive` seguidos);
- `second-instance` com renderer travado abre o aviso na hora; saudável não abre (teste em `singleInstance.test.cjs`
  ou no mesmo arquivo, pela função exportada de `window.ts`).

## Validação (modo lote: o dev roda sozinho)

- `node --test src/electron-app/tests/unit/rendererHealth.test.cjs src/electron-app/tests/unit/singleInstance.test.cjs
  src/electron-app/tests/unit/windowTray.test.cjs` -> 0 fail;
- `build` do helper rc 0;
- `npm --prefix src/electron-app run test:safety` sem `fail` novo.

## Plano de teste da task

Na Aceitação (`## Roteiro E2E` do doc): Home aberta, `showDialog` trocado por stub pelo processo principal
(`electronApp.evaluate(({ dialog }) => { dialog.showMessageBox = ... })`, que grava as opções e devolve a resposta
escolhida), renderer travado por laço JS + `unresponsive`. Sinais: stub chamado ~10 s depois com os textos em
português; resposta 0 -> pid do renderer novo (`getOSProcessId`) e Home renderizada de novo, backend no mesmo PID;
resposta 2 -> `before-quit` no log e o processo sai. Na base: stub nunca chamado e a janela segue travada.

## Estado

**2026-12-15 — análise concluída, implementação a começar.**

Símbolos abertos (base `ad0ebb5f`, com a TASK-0035 já integrada):
- `src/electron-app/app/window.ts::watchRendererHealth` (l. 81-197) — deps `log/report/now/isQuitting/metrics`;
  `unresponsive` grava `unresponsiveSince` e reporta; `responsive` zera e reporta a duração; `render-process-gone`
  reporta `renderer gone` e recarrega com trava de 60 s (`lastReloadAt`). Retorna `void` hoje.
- `window.ts::focusMainWindow` (l. 40-49) — restore/show/focus só da `mainWindow` do módulo.
- `window.ts::setIsQuitting`/`getIsQuitting` — flag do módulo; `bootstrap.ts` (l. 218-222) faz `setIsQuitting(true);
  app.quit()` no "Sair" da bandeja; `quitLifecycle.ts::createBeforeQuitHandler` para o backend no `before-quit`.
- `bootstrap.ts::bootstrapApp` `second-instance` (l. 163-170) — loga o estado e chama `focusMainWindow()`.
- Electron 42.4.1 (`electron.d.ts`): `dialog.showMessageBox(window, options): Promise<MessageBoxReturnValue>`
  (l. 7727); `MessageBoxOptions.signal` — abortado, o diálogo "se comporta como cancelado" (resolve com `cancelId`,
  l. 21983): por isso o código distingue "abortado" de "Esperar" por `signal.aborted`, não pela resposta.
  `forcefullyCrashRenderer()` (l. 17908) emite `render-process-gone` com `killed`/`crashed`.
- Testes rodam `window.js` em Node puro: `require("electron")` ali é uma string, então todo padrão que usa
  `dialog`/`app` tem de resolver na hora da chamada (lambda), nunca na carga do módulo.

Decisões:
- Recarregar = o plano (opção B): flag `recoveryRequested` + `forcefullyCrashRenderer()`; o handler de
  `render-process-gone` consome o flag: loga, não reporta, recarrega 1x sem olhar nem armar a trava de 60 s (a trava é
  das recargas automáticas). Reusa o caminho de recarga pós-crash já provado no E2E de 2026-10-12.
- `render-process-gone` (qualquer motivo) encerra a trava: cancela o timer, aborta o aviso e zera `unresponsiveSince`
  (o renderer travado não existe mais; sem isso o `second-instance` veria `unresponsive=true` depois da recarga).
- Timer: deps `setTimer`/`clearTimer` (padrão `setTimeout`/`clearTimeout`). Segundo `unresponsive` com timer ou
  aviso já ativo não rearma (nunca dois avisos).
- `watchRendererHealth` passa a devolver `{ isUnresponsive, showHangDialogNow }`; `createMainWindow` guarda o da
  janela principal; `window.ts::restoreMainWindowForSecondInstance` leva o corpo do handler de `second-instance`
  (log com `unresponsive=<bool>`, foca e, travado, abre o aviso na hora) para ser testável sem o `bootstrap.ts`.

**2026-12-15 — implementado e validado** (fix `f0caf1c2`, ver `## Correcao` e `## Validacao`). Falta só o `entregar --bug TASK-0036`. Se a integração reprovar: ler o fim do log, corrigir em `window.ts`/testes, refazer a `## Validacao` e rodar `entregar` de novo.

## Correcao (pipeline 20261215-0214, rodada 1)

- `src/electron-app/app/window.ts::watchRendererHealth` — novas deps `setTimer`/`clearTimer`/`showDialog`/`quit`
  (padrões resolvidos na hora da chamada: `dialog.showMessageBox(w, o)`; `setIsQuitting(true); app.quit()`), constante
  exportada `RENDERER_HANG_DIALOG_DELAY_MS = 10_000`. `unresponsive` arma o timer (se não há timer nem aviso);
  `responsive` e `render-process-gone` cancelam o timer e abortam o aviso aberto (`AbortController` em
  `MessageBoxOptions.signal`). O timer, com o renderer ainda travado, janela viva e `!isQuitting()`, mostra a janela
  (`revealWindow`) e abre o aviso (`HANG_DIALOG_OPTIONS`: warning, 3 botões, `defaultId 0`, `cancelId 1`, `noLink`).
  Log `RENDERER hang dialog choice=<reload|wait|quit|aborted>` (abortado é distinguido por `signal.aborted`, porque o
  Electron resolve o aviso abortado como cancelado). 0 = flag `recoveryRequested` + `wc.forcefullyCrashRenderer()`;
  o `render-process-gone` consome o flag: loga `(hang recovery requested by the user)`, não reporta, recarrega 1x
  (`reloading after hang recovery`) sem consultar nem armar a trava de 60 s. 1/Esc = rearma o timer se ainda travado.
  2 = `quit()`. Resposta depois de começar a sair ou com a janela destruída não age. Devolve
  `RendererHealth { isUnresponsive, showHangDialogNow }`.
- `window.ts::revealWindow` (novo, extraído de `focusMainWindow`, comportamento igual);
  `window.ts::restoreMainWindowForSecondInstance` (novo: o corpo do handler `second-instance`, log com
  `unresponsive=<bool>`, foca e, travado, abre o aviso na hora); `createMainWindow` guarda o `RendererHealth` da janela
  principal; `setMainWindowForTesting(win, health?)`.
- `src/electron-app/app/bootstrap.ts::bootstrapApp` — `second-instance` chama `restoreMainWindowForSecondInstance()`.
- `docs/features.md` (Desktop app, How) e `CHANGELOG.md` `[Unreleased]`/`### Fixed`.
- Testes: `tests/unit/rendererHealth.test.cjs` (setup com timers/diálogo/quit falsos; 15 casos novos) e
  `tests/unit/singleInstance.test.cjs` (3 casos de `second-instance`).
- Ajuste ao Plano de teste: nenhum. No E2E, o stub `dialog.showMessageBox` do roteiro funciona porque o padrão resolve
  `dialog.showMessageBox` a cada chamada.

## Validacao

- `python C:/projects/pipeline-global/skill/scripts/pipeline.py --projeto C:/projects/Downloader-XBOX360-XEX-HDD-Games build --bug TASK-0036`
  -> rc 0 (`build:server` + `tsc` + `renderer:typecheck`).
- `node --test tests/unit/rendererHealth.test.cjs tests/unit/singleInstance.test.cjs tests/unit/windowTray.test.cjs`
  (em `src/electron-app`) -> tests 39, pass 39, fail 0.
- Os testes falham sem o fix (mutação no `app/window.js` compilado, depois restaurado; rendererHealth + singleInstance):
  reportar o `render-process-gone` mesmo com `recoveryRequested` -> 2 fail; não armar o timer no `unresponsive` -> 12
  fail; `responsive` sem `endHang()` (não aborta o aviso) -> 2 fail; original -> 36 pass / 0 fail.
- `npm --prefix src/electron-app run test:safety` -> tests 600, pass 600, fail 0 (base anterior: 567/0 na TASK-0031;
  sem `fail` novo).
