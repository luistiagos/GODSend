---
resultado: passou
base: 4bdca834f3bb6aa2617caddd2facda6ce707d178
---
# Aceitacao de badavatar-pendrive-antigo-nunca-recebe-launch-ini-com-contpatch-e-licpatch_2026-12-14T13-00

Lote 1, execucao 20261215-0214, 2026-12-15 13:09-13:25 (horario local). Ramo principal testado: `4bdca834` (contem
TASK-0033 `e5daadf54a` e TASK-0034 `eaab99c152`, conferido por `git merge-base --is-ancestor`). Base do controle
positivo: `f295f84692` (cache `C:\projects\.pg-xbox360\lanes\cache-f295f84692d7`, `git rev-parse HEAD` = f295f846...,
`services/preparedDeviceState.js` sem `hasOutdatedReadyToPlayConfiguration`).

Evidencia: `C:\projects\.pg-xbox360\evidencia\20261215-1309-aceitacao-TASK-0039\` (prints so da janela do app, por
`page.screenshot` do Playwright `_electron`; `run.log` de cada fase com o PID e o `Path` do backend). Os scripts
(descartaveis) estao em `scripts\` da mesma pasta.

## Ambiente

- Pendrive de teste `USB DISK 2.0`, serial `247700023090` (disco 2, `E:`, FAT32, MBR), conferido por `Get-Disk`; lock
  `C:\projects\.pendrive-teste-247700023090.lock` criado no inicio e apagado no fim. `config.json` do userData dev
  copiado para a evidencia e devolvido no fim (o app tinha regravado `lastUpdateCheck`).
- **Estado de partida:** o pendrive ja estava preparado em Bloqueado/LT com a configuracao v7 nesta mesma manha
  (`.xbox-downloader\preparo.json`: `mode bloqueado-lt`, `appVersion 2.12.151`, `readyToPlayVersion 7`,
  `preparedAt 2026-12-15T16:08Z`): e o resultado do passo 1 do roteiro, entao o preparo inicial nao foi repetido.
- **Rebaixamento para v5** (passo 2 do roteiro): `ready-to-play-v7.marker` -> `ready-to-play-v5.marker`; `launch.ini`
  reescrito com o conteudo v5 (CRLF, sem `contpatch`/`xblapatch`/`licpatch`); `Games\TesteE2E-preservar\leia.txt`
  criado (md5 `d4638fabd884218eebad6fb5d0f2e80b`). Antes/depois em `00-estado-inicial\` e `01-rebaixado-v5\`.
- App aberto pelo Playwright `_electron.launch` sobre a pasta `src/electron-app` (o `electron .` do `npm start`), sem
  `ELECTRON_RUN_AS_NODE`. Na cache, o bundle e o `tsc` ja tinham sido compilados pelo helper; na lane rodei
  `npm run renderer:build` (a etapa de renderer do `npm start`; os `.js` do `tsc` ja estavam mais novos que todos os
  `.ts`).

## Controle positivo (base f295f846, sem as tasks) — sintoma REPRODUZIU

`10-controle-positivo-base\`. Backend em execucao: `C:\projects\.pg-xbox360\lanes\cache-f295f84692d7\dist\godsend-windows-x64.exe`.
Home -> "Preparar Pendrive / HD" -> "Continuar para Xbox 360": titulo **"Pendrive com o desbloqueio BadAvatar
detectado!"**, sem aviso de configuracao antiga e sem botao de atualizar (`02-prepared-detected.png`). Pelo caminho
"Preparar outro pendrive/HD" -> "Xbox Bloqueado ou Desbloqueio LT" -> "Avancar" -> "Gravar em um Pendrive ou HD": selo
verde "Desbloqueio BadAvatar encontrado" e nenhum aviso (`03-preparo.png`). `E:\launch.ini` seguiu sem nenhuma linha
`*patch` (contagem 0). E o que o cliente do #546 via.

## T2 — o cliente de novo, no ramo principal (lane 4bdca834) — PASSOU

`20-t2-lane\`. Backend: `C:\projects\.pg-xbox360\lanes\wt-1\dist\godsend-windows-x64.exe`. Mesmo pendrive v5.
1. Mesmo caminho na Home: o titulo "desbloqueio detectado" continua e, abaixo dele, o aviso ambar **"A configuracao
   deste pendrive e de uma versao antiga do app"** com o botao **"Atualizar a configuracao do pendrive"**
   (`02-prepared-detected.png`).
2. Clique no botao: abre o preparo com `E:\` selecionado (unico dispositivo da lista), modo Bloqueado/LT (requisitos
   LT exibidos), **"Formatar antes" desmarcado** (`aria-checked=false`) e o mesmo aviso abaixo do selo verde
   (`03-preparo.png`). Requisitos aceitos -> "Preparar pendrive/HD" -> em 3 min 52 s, "Pendrive pronto" / "Pronto! O
   pendrive esta preparado para o Xbox 360." (`04-preparo-concluido.png`). Log do app: verificacao fisica 15/15 arquivos
   criticos, recibo `bloqueado-lt`, sem formatacao.
3. Sinais de verde no pendrive (`launch.ini-depois`, `dir-xbox-downloader-depois.txt`, `leia.md5-depois`):
   `launch.ini` com `contpatch = true`, `xblapatch = true`, `licpatch = true`; `.xbox-downloader\ready-to-play-v7.marker`
   presente (o `v5` antigo ficou ao lado, e o caso "v5 + atual -> atual" da TASK-0033); `Games\TesteE2E-preservar\leia.txt`
   com o mesmo md5; `Games\Street Fighter II' HF` intacto.
4. O aviso some: na proxima abertura do app (T3, abaixo), a Home e o preparo nao mostram o aviso.

## T3 — regressao direcionada — PASSOU

- **Pendrive ja em v7** (`30-t3-v7-sem-aviso\`): Home com "desbloqueio detectado" e sem aviso/botao; tela de preparo com
  selo verde e sem aviso.
- **RGH** (`31-t3-rgh-xenia\`): pendrive de volta ao v5 (`v7.marker` renomeado para `.t3`, `launch.ini` v5) e perfil do
  exploit `Content\E0002FF78DFBDE7B` movido para fora -> estado `preparado-rgh`. Home -> Xbox 360 -> tela de modo ->
  "Xbox Desbloqueado RGH" -> "Avancar": **"Pendrive preparado para console RGH!"** com o aviso e o botao
  (`03-rgh-prepared-detected.png`); o botao abre o preparo em **modo RGH** ("Como funciona o Boot RGH", sem os requisitos
  LT), "Formatar antes" desmarcado, aviso abaixo do selo ambar RGH (`04-rgh-preparo.png`). O preparo RGH nao foi
  executado (o roteiro pede a navegacao). A declaracao RGH (`localStorage godsend.declaredRghConsole`) estava `null`
  antes e foi devolvida a `null`. A 1a tentativa (`tentativa1\`) falhou so no seletor do meu script (esperava
  "detectado" no titulo RGH); o print `erro.png` dela ja mostra o aviso na tela RGH.
- **Xbox One / Series (Xenia)** (`31-t3-rgh-xenia\01-xenia.png`): com o pendrive v5, o fluxo Xbox One/Series mostra so o
  aviso de console trocado que ja existia; nenhum aviso de configuracao antiga nem botao.
- **Testes:** `npm --prefix src/electron-app run test:safety` -> rc 0, `tests 601, pass 601, fail 0`
  (`51-test-safety.log`). `go test -count=1 ./...` em `src/server` -> 11 pacotes `ok` e 1 falha:
  `services/pipeline::TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice` estourou 60 s
  (`50-go-test.log`). **Nao pertinente:** isolado com `-count=4`, passa 4/4 na lane e falha igual (60,03 s) na base
  `f295f846` sem as tasks (`52-go-test-flaky-rerun.log`); o pacote `services/pipeline` inteiro, rodado de novo na lane,
  sai `ok` (`53-go-test-pipeline-rerun.log`). As tasks desta demanda nao tocam Go. Ja tinha sido visto como
  intermitente na TASK-0023; registrado como achado C
  `pipeline-teste-wait-for-local-device-intermitente-estoura-60s_2026-12-15T13-25` (demanda nova, fora desta execucao).
  Sem `fail` novo atribuivel a esta demanda.

## T4 — logs da janela de teste — sem erro novo

`60-log-janela-teste.log` (log do app dev de 16:12 a 16:23 UTC). So aparecem: `QUEUE RESUME ... restaurado como Erro`
de um item antigo da fila do userData (tambem no run da base, PID 11836), `[WARN] Internet Archive: automatic
shared-account login failed` (rede) e, uma vez, `sandboxed_renderer.bundle.js ... preloadScripts` no arranque, que ja
aparece nos logs de 2026-12-13 e 2026-12-14 (antes destas tasks). Nada ligado ao aviso ou ao preparo.

## Limpeza

`Games\TesteE2E-preservar` apagado; perfil do exploit devolvido a `Content\`; `ready-to-play-v7.marker` e o `launch.ini`
v7 restaurados (pendrive pronto em Bloqueado/LT v7); `config.json` devolvido; lock do pendrive apagado.

## Falta para close (so o console prova)

A DLC (`00000002`) / XBLA (`000D0000`) ativar de fato no console com o `launch.ini` regravado.
