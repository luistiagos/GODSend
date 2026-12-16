---
resultado: passou
base: 4bdca834f3bb6aa2617caddd2facda6ce707d178
---
# Aceitacao de electron-renderer-tela-branca-travada-na-abertura_2026-12-14T23-29

Lote 1 de Aceitacao (execucao 20261215-0214), 2026-12-15 ~16:30-16:46Z. Tasks integradas: TASK-0035 (`ad0ebb5f3d`),
TASK-0036 (`6b57b99c17`). Controle positivo na base da execucao `f295f84692` (`deploy --at-base`, pasta
`C:\projects\.pg-xbox360\lanes\cache-f295f84692d7`); ramo principal do lote `4bdca834` = a lane `wt-3` (sem `sync`;
o HEAD `3a59a3f5` so acrescenta docs de criacao de tasks de prova), com `npm run renderer:build` + `npm run tsc`
(as etapas do `npm start`) antes do launch.

**Evidencia:** `C:\projects\.pg-xbox360\evidencia\20261215-aceitacao-TASK-0041\` — `harness.cjs` (Playwright
`_electron.launch` sobre o `main.js` de cada arvore; descartavel), `run-<modo>.txt` (o que o harness observou, com
tempos), `applog-<modo>.txt` (o log do app dev da janela de cada rodada), prints so da janela (`page.screenshot` /
`BrowserWindow.capturePage`), `go-test.txt`, `test-safety.txt`, `config.json.orig`. `rodada1-*`/`rodada2-*`/`rodada3-*`
sao rodadas anteriores da T2 descartadas por defeito do HARNESS (filtro de pid do log, linha `unresponsive` antiga
casada, `page` do Playwright morto apos a recarga, print logo antes da 1a pintura) — o app se comportou igual em todas.

**Ambiente:** `config.json` do userData dev copiado antes e devolvido identico no fim de cada rodada; durante o teste,
`errorReportingEndpoint` apontou para um sumidouro HTTP local do harness (127.0.0.1:18999): **nenhum report foi para a
telemetria de producao** (o backend tambem recebeu `GODSEND_ERROR_REPORTING_ENDPOINT` local). Binario em execucao
conferido por `Get-Process godsend-windows-x64` (Path na cache na base, na `wt-3` na lane). Todos os processos
abertos fecharam; nenhum `electron`/`godsend` ficou rodando.

**Como a trava foi provocada:** pelo processo principal, `webContents.executeJavaScript('while(true){}')` +
`sendInputEvent` (mouse/teclado) a cada 500 ms. O hang monitor do Chromium **nao** disparou o `unresponsive` real em
30 s em nenhuma rodada (como no E2E de 2026-10-12); em todas, o `unresponsive` foi **EMITIDO**
(`webContents.emit('unresponsive')`) com o renderer realmente travado (laco JS rodando: `cpuSec` ~30 em 35 s). A
`executeJavaScript('1')` nao resolve com o laco ativo (confirmado na base).

## Controle positivo (base f295f84692, sem as tasks) — o sintoma APARECE

`run-base.txt`, `applog-base.txt`, `base-01-home.png`:
- Abertura: nenhuma linha `RENDERER stage`.
- Trava + `unresponsive`: log so `APP_RENDERER	unresponsive` (sem `stage=` nem metricas); telemetria (stub)
  `renderer unresponsive` com `extra=[]`.
- 20 s depois: `__hangDialogs = []` (nenhum aviso); `executeJavaScript('1')` nao resolve em 5 s (janela travada).
- X: `isVisible=false`, log `window hidden to tray (close)` (o app nao fecha).
- Segundo `electron .`: log `second-instance event received; ... visible=false crashed=false loading=false` (sem
  `unresponsive=`), a janela volta (`isVisible=true`) **ainda travada** e sem aviso.
=> e o caminho do cliente do caso 16836: janela travada, o X so esconde, reabrir devolve a mesma janela travada, e o
log nao diz em que ponto parou.

## T2 — ramo principal (lane wt-3) — sintoma AUSENTE, comportamento certo PRESENTE

`run-lane.txt`, `applog-lane.txt`, `lane-01-home.png`, `lane-03-apos-recarregar-20s.png`:
1. **Diagnostico (TASK-0035):** na abertura `RENDERER stage did-start-loading +54 ms | dom-ready +569 ms |
   did-finish-load +571 ms | ready-to-show +574 ms`. Na trava: `RENDERER unresponsive stage=ready-to-show +574 ms
   renderer cpuSec=30.5 ageSec=35.1 memKB=89948 gpu cpuSec=1.1 ageSec=35.2 memKB=140256` (cpuSec do renderer ~ tempo
   travado = JS em laco, como o roteiro preve). Report (stub): `renderer unresponsive stage=ready-to-show` com
   extraLogs `["stage=ready-to-show +574 ms","renderer cpuSec=30.5 ...","gpu cpuSec=1.1 ..."]`.
2. **Aviso (TASK-0036):** 10,0 s depois do `unresponsive`, 1 entrada em `__hangDialogs`: `type warning`, message
   `O Xbox 360 Companion parou de responder`, detail em portugues (downloads continuam; Esperar se o PC estiver lento;
   se voltar a travar, fechar e conferir o antivirus), botoes `["Recarregar a janela","Esperar","Fechar o app"]`.
3/4. **Esperar (resposta 1):** log `hang dialog choice=wait`; ainda travado, o aviso volta 10,0 s depois (2a entrada)
   e de novo 10,0 s depois (3a). **Recarregar (resposta 0, na 3a):** `hang dialog choice=reload` ->
   `render-process-gone reason=crashed exitCode=2 (hang recovery requested by the user)` -> `reloading after hang
   recovery`; renderer pid 624 -> 30352 (mudou); a Home volta (`#root` "Bem-vindo ao Xbox 360 Companion...",
   `typeof window.godsendApi = "object"`, print 20 s depois com a Home pintada); backend no MESMO PID antes e depois
   (23756, Path na lane); **nenhum** report `renderer gone`; 0 avisos novos nos 20 s seguintes (o laco parou com o
   crash pedido pelo usuario).
5. **Segundo `electron .` com o renderer travado:** log `second-instance event received; ... unresponsive=true` e o
   aviso na hora (`hang dialog choice=quit` 3 ms depois do `second-instance`, sem esperar os 10 s).
6. **Fechar o app (resposta 2):** `application before-quit (waiting for backend stop)` -> `stop requested (kill)`;
   o Electron saiu e nenhum `godsend-windows-x64` ficou rodando.
7. Prints so da janela do app; o aviso nativo real nao foi fotografado (o roteiro usa o stub do
   `dialog.showMessageBox`; o print do dialogo real era opcional, "se der").

## T3 — regressao direcionada

- Lane (`run-t3.txt`, `t3-t3-apos-crash.png`): `forcefullyCrashRenderer()` SEM trava -> `render-process-gone
  reason=crashed exitCode=2`, `reloading after render-process-gone`, report `renderer gone: reason=crashed
  exitCode=2`, UI de volta com `godsendApi=object`, 0 avisos; X -> `isVisible=false` + `window hidden to tray (close)
  notified=false`; segundo `electron .` com renderer saudavel -> `second-instance ... unresponsive=false`, so foca
  (`isVisible=true`, 0 avisos); "Sair" (`setIsQuitting(true)` + `app.quit()`, o que o item Sair da bandeja chama; o
  menu nativo da bandeja nao e clicavel pelo Playwright) -> `before-quit`, Electron saiu, backend parado.
- Base (`base-t3/run-t3.txt`): mesmo roteiro, mesmas linhas (inclusive `notified=false` no X): comportamento da
  lane igual ao da base, sem regressao.
- `go test -count=1 ./...` em `src/server` (lane): rc 0, 12 pacotes `ok` (`go-test.txt`).
- `npm --prefix src/electron-app run test:safety` (lane): rc 0, tests 601, pass 601, fail 0 (`test-safety.txt`).

## T4 — logs da janela de teste

Unico erro nos logs do app dev da lane: `console error ... sandboxed_renderer.bundle.js script failed to run` /
`Cannot destructure property 'preloadScripts' of 'binding.startupData' as it is null`, logo apos cada recarga de
renderer depois de crash. Aparece igual na base (`base-t3/applog-t3.txt`, recarga automatica pos-crash que as tasks
nao mudaram) e nao tem efeito visivel (`window.godsendApi` presente e a Home funciona depois): nao e atribuivel as
tasks. Registrado em `## Observacoes` da TASK-0041. Nenhum outro erro.

## Falta para fechar (fecha_por: dono)

O proximo caso real de cliente com a versao nova: o report `renderer unresponsive stage=...` com a CPU do renderer e
da GPU separa antivirus / PC lento / GPU (a causa da trava do caso 16836 segue nao provada e nao reproduz nesta
maquina).
