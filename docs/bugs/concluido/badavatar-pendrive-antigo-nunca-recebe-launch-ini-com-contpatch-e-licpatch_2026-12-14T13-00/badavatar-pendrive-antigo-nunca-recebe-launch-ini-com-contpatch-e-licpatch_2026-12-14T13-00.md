---
fecha_por: prova
tasks: [TASK-0033, TASK-0034, TASK-0039]
versao_minima: 2.12.152
---
# Pendrive preparado por versao antiga e declarado "desbloqueio detectado" e nunca recebe o launch.ini atual (sem contpatch/licpatch/xblapatch)

- **Origem:** achado lateral do pipeline em badavatar-jogos-xex-pedem-senha-do-xbox-live-ao-abrir-pela-aurora-e-god_2026-12-10T13-50 (execução 20261214-1244)

- **Origem:** achado lateral do pipeline em `badavatar-jogos-xex-pedem-senha-do-xbox-live-ao-abrir-pela-aurora-e-god_2026-12-10T13-50` (planning, execucao 20261214-1244)
- **Classe:** falha funcional (correcao publicada que nao chega a quem ja tinha o pendrive)
- **Severidade provisoria:** P2

## O que se viu

O cliente do chamado #546 preparou o pendrive em 2026-09-06 (layout sem `launch.ini`). Em 2026-12-07 baixou o
`xboxcompanion.exe` do dia, recebeu *"Pendrive com o desbloqueio BadAvatar detectado!"* e manteve o pendrive
antigo (`[225349]`, `[225351]`). Nada no app regrava a configuracao do console nesse caminho.

## Evidencia no codigo (HEAD da execucao 20261214-1244, 3f8c9e0e)

- `src/electron-app/services/preparedDeviceState.ts` (L23-27): *"Qualquer versao do marcador conta"*
  (`MARKER_PATTERN = /^ready-to-play-v\d+\.marker$/i`); `preparado-bloqueado-lt` depende so do perfil do exploit +
  `BadUpdatePayload/default.xex`. Um pendrive com o marcador v5 (ou sem `launch.ini`) e tratado como pronto e a UI
  oferece pular a preparacao (`canSkipPreparation()`).
- `generateReadyToPlayLaunchIni` (`infrastructure/readyToPlayConfiguration.ts`) so e chamada por
  `services/fixedBadAvatarPreparationService.ts` (L836, preparo) e `infrastructure/cleanDeviceImage.ts` (L62):
  `grep -rn "generateReadyToPlayLaunchIni" src --include=*.ts` (fora de tests) -> so esses dois call-sites. Nenhum
  caminho de download/gravacao de jogo atualiza o `launch.ini` de um pendrive ja preparado.
- A correcao de DLC da v2.12.131 (`docs/bugs/no-ar/badavatar-launch-ini-sem-contpatch-e-pipeline-dlc-expoe-0-1-mb-sem-ativar_2026-11-18T10-00/`)
  acrescentou `contpatch`/`xblapatch`/`licpatch = true` ao `launch.ini` (v6; hoje v7). Pelo `info_launch.ini` do
  DashLaunch embarcado (`assets/badavatar-1.3/apps/dash_launch_v3.21/info_launch.ini` L105-115), os tres tem padrao
  FALSE quando ausentes.

## Cenario

Cenario: pendrive preparado em versao <= 2.12.130 -> app atual diz "desbloqueio detectado", cliente pula a preparacao -> DLC/XBLA instalados seguem sem ativar porque o `launch.ini` do pendrive nao tem `contpatch`/`xblapatch`/`licpatch`, sem nenhum aviso.

Por que nao aqui: o bug de origem so se prova no console e nao tem causa medida (o `licpatch` e so hipotese para ele); este e outro defeito, provado no codigo, com conserto proprio.

Pendrive preparado em versao <= 2.12.130 (launch.ini v5 sem `contpatch`, ou sem `launch.ini`); cliente atualiza o
app, a Home diz "desbloqueio detectado" e ele pula a preparacao; instala DLC `00000002` pela aba DLC; no console a
DLC continua sem ativar, porque o `launch.ini` do pendrive segue sem `contpatch`/`licpatch`. O mesmo vale para XBLA
(`000D0000`, `xblapatch`). O cliente nao recebe nenhum aviso de que o pendrive esta com a configuracao antiga.

## Por que nao aqui

O bug de origem (jogos XEX pedem a senha do Xbox Live) so se prova no console e nao tem causa medida; ligar o
`licpatch` ao sintoma e hipotese. Este achado e outro defeito (configuracao desatualizada em pendrive ja
preparado), provado no codigo e com conserto proprio (avisar/oferecer atualizar a configuracao, ou regravar o
`launch.ini` quando o marcador e de versao anterior).

## Planejamento (pipeline 20261215-0214, 2026-12-15)

**Veredito:** corrigir — 2 tasks `implementacao`: (1) `detectar-configuracao-antiga-no-pendrive` marca o
dispositivo preparado cujo marcador e de versao anterior; (2) `avisar-e-atualizar-configuracao-antiga-na-ui` mostra o
aviso na Home e na tela BadAvatar USB e leva ao preparo SEM formatar, que ja regrava `launch.ini` + marcador + hook Lua
pelo escritor transacional, sem apagar os jogos.
**Complexidade:** media — tela React com estado novo (Home/BadAvatar USB) + campo novo na lista de dispositivos; nao
mexe em formatacao nem no escritor transacional (o preparo sem formatar e reaproveitado como esta).
**Severidade:** medio — atinge so quem preparou em versao <= 2.12.130 e pula a preparacao; ha contorno (preparar de novo
sem formatar), mas o cliente nao sabe que precisa: DLC/XBLA ficam sem ativar sem nenhum aviso.
**Arquivos a alterar (reserva da onda):** por task, no plan.json —
- `src/electron-app/services/preparedDeviceState.ts` — nova `hasOutdatedReadyToPlayConfiguration()`
- `src/electron-app/services/badAvatarUsbService.ts` — `UsbDriveInfo.readyToPlayOutdated` preenchido em `listFat32UsbDrives`
- `src/electron-app/tests/unit/preparedDeviceState.test.cjs` — casos do marcador antigo/atual
- `src/electron-app/services/preparedDeviceCopy.ts` — texto do aviso (um lugar so, como os demais)
- `src/electron-app/tests/unit/preparedDeviceCopy.test.cjs` — o texto nao afirma desbloqueio e diz que nao apaga jogos
- `src/electron-app/renderer/components/HomePage.tsx` — aviso + botao "Atualizar a configuracao" no `prepared-detected`
- `src/electron-app/renderer/components/BadAvatarUsbPage.tsx` — aviso no passo `detect` e abaixo do selo do dispositivo
- `AGENTS.md` — uma frase no item `preparedDeviceState.ts` sobre o campo novo (o aviso nao muda o estado)

### Causa raiz (simbolos abertos: `arquivo::simbolo` — faz X; em erro, Y)

- `services/preparedDeviceState.ts::preparedByThisApp` (L120-127) — `readdir` de `.xbox-downloader` e aceita QUALQUER
  `MARKER_PATTERN = /^ready-to-play-v\d+\.marker$/i` (L27); em erro devolve `false`. A versao do marcador nunca e lida.
- `services/preparedDeviceState.ts::detectPreparedDeviceState` (L162-216) — devolve so a string do estado
  (`sem-preparo | jogos-apenas | preparado-rgh | preparado-bloqueado-lt`); `preparado-bloqueado-lt` depende so do perfil
  STFS + `BadUpdatePayload/default.xex` (L199-205). Nenhum campo diz "configuracao de versao anterior".
- `services/badAvatarUsbService.ts::listFat32UsbDrives` (L498-543) — unico lugar que preenche `drive.preparedState`
  (L523) para a UI (Home a cada 5 s, BadAvatar USB); e onde o novo campo entra.
- `services/preparedUsbDetection.ts::canSkipPreparation` (L83-89) — `preparado-bloqueado-lt` sempre pode pular; e a
  "unica porta" do pular (AGENTS.md). Nao muda: decide se ha exploit, nao se a config e atual.
- `services/preparedDeviceCopy.ts` — `PREPARED_DEVICE_TITLE["preparado-bloqueado-lt"]` = "Pendrive com o desbloqueio
  BadAvatar detectado!" (L26), o texto que o cliente do #546 viu; nada fala da configuracao.
- `renderer/components/HomePage.tsx` passo `prepared-detected` (L926-1000) — botoes "Ver Jogos Instalados", "Ir para o
  catalogo", "Preparar outro pendrive/HD" e "Voltar"; nenhum aviso nem acao de atualizar.
- `renderer/components/BadAvatarUsbPage.tsx` passo `detect` (L421-460) e selo `DEVICE_STATE_BADGE` (L679-695) — idem.
- `infrastructure/readyToPlayConfiguration.ts` — `READY_TO_PLAY_CONFIGURATION_VERSION = "7"` (L1),
  `READY_TO_PLAY_MARKER_PATH` (L4-5), `generateReadyToPlayLaunchIni` (L15-34, com `contpatch/xblapatch/licpatch = true`
  so desde a v6). O hook Lua (`generateAuroraReadyToPlayFilterLua`, L86-91) so age no drive que tem o marcador DA SUA
  versao: por isso `launch.ini`, marcador e Lua precisam ser regravados juntos.
- `services/fixedBadAvatarPreparationService.ts::runFixedPreparation` (L789-1076) — com `formatDrive: false` faz o mesmo
  plano transacional (`replaceGeneratedEntry` do Lua L921-926, marcador L927-932 e `launch.ini` L933-938); o escopo da
  transacao leva a versao (L883-885), entao um pendrive v5 recebe plano novo. `infrastructure/simulatedTransactionalWriter.ts::executeTransactionalWriteToDevice`
  (L534+) reaproveita arquivo que confere (`fileMatches`, `reusedFiles`) e so escreve entradas do plano: jogos em
  `Games/`/`Content/0000000000000000` nao sao tocados. **Ou seja, o conserto ja existe (preparar sem formatar); falta o
  app dizer ao cliente que precisa e levar ate ele.**

### Provas (comando literal -> resultado)

- `grep -rn "generateReadyToPlayLaunchIni\|READY_TO_PLAY_MARKER_PATH" --include=*.ts src/electron-app` (fora de tests e
  node_modules) -> so `cleanDeviceImage.ts:62` e `fixedBadAvatarPreparationService.ts:930,937`: nenhum caminho fora do
  preparo grava `launch.ini`/marcador.
- `for c in $(git log --format=%h -- src/electron-app/infrastructure/readyToPlayConfiguration.ts); do git show $c:... | grep -m1 "READY_TO_PLAY_CONFIGURATION_VERSION ="; done`
  -> v2 (978e128e, 2026-08-18), v3/v4 (2026-09-05/11), v5 (a35dae74/e8b0cfab, 2026-10-31), v6 (bec12453, 2026-11-19,
  entra `contpatch/xblapatch/licpatch`), v7 (b13caddf, 2026-11-22, depth 3/2 + `ScanAutoStart`). O cliente do #546
  (preparo 2026-09-06) tem marcador v3 ou v4: `launch.ini` sem os tres patches e hook com depth 6/5.
- `grep -n "contpatch\|licpatch\|xblapatch" -A2 src/electron-app/assets/badavatar-1.3/apps/dash_launch_v3.21/info_launch.ini`
  -> `contpatch = false` (L107), `xblapatch = false` (L111), `licpatch = false` (L115), "if not present default is FALSE".
- `grep -n "MARKER_PATTERN" src/electron-app/services/preparedDeviceState.ts` -> L27 (regex `v\d+`) e L124 (uso).

### Hipoteses descartadas (e por que)

- **Regravar o `launch.ini` sozinho, em segundo plano, na varredura** (como `reportConsoleCrashesOnConnectedDevice`):
  descartado. Escreveria no pendrive do cliente sem acao dele, a cada varredura, fora do escritor transacional e sem a
  conferencia fisica (`verifyWrittenBootFilesOnPhysicalFlash`) — e ha bug aberto de FAT32 corrompida na gravacao
  (`badavatar-hd-externo-rgh-preparado-corrompe-a-fat32-...`). Regravar so o `launch.ini` tambem deixaria o hook Lua
  antigo (depth 6/5, que prende o scanner) e o marcador antigo.
- **Fazer `canSkipPreparation` devolver `false` para marcador antigo:** descartado. Mandaria o cliente para a tela
  "unlock" sem explicar o motivo, onde ele pode marcar "Formatar antes" e perder os jogos; e quebra o sentido da "unica
  porta" (presenca do exploit), da qual dependem `nextStepAfterPreparedUsbScan` e as telas.
- **Novo estado em `PreparedDeviceState`:** descartado. O estado ordena dispositivos por rank
  (`strongestPreparedDeviceState`) e e lido por `catalogConsolePolicy.ts`, `BrowsePage`, `UsbGamesPage`; a
  desatualizacao e ortogonal ao estado (vale para LT e RGH). Campo booleano separado nao mexe nesses leitores.
- **Canal IPC/servico novo so para regravar os 3 arquivos gerados:** descartado (YAGNI). O preparo sem formatar ja faz
  isso de forma transacional e reaproveita o que confere; seria um segundo caminho de escrita em disco (complexidade alta).

### Tarefas

- [ ] `detectar-configuracao-antiga-no-pendrive` (implementacao) — `preparedDeviceState.ts::hasOutdatedReadyToPlayConfiguration`
  + `badAvatarUsbService.ts::listFat32UsbDrives` preenche `readyToPlayOutdated` — teste em `preparedDeviceState.test.cjs`.
- [ ] `avisar-e-atualizar-configuracao-antiga-na-ui` (implementacao, depende da anterior) — `preparedDeviceCopy.ts`
  (texto), `HomePage.tsx` (aviso + botao que leva ao preparo sem formatar), `BadAvatarUsbPage.tsx` (aviso) — teste em
  `preparedDeviceCopy.test.cjs` + E2E.

### Plano de teste

- **Offline (sem slot):** `npm --prefix src/electron-app run test:safety` com os casos novos: so `ready-to-play-v5.marker`
  -> desatualizado; `v5` + `v7` -> atual; so `v7` -> atual; sem marcador -> nao desatualizado; texto do aviso sem
  "desbloqueio" e com "nao apaga".
- **T2 reproducao como o usuario (E2E, no slot):** pendrive de teste (serial `247700023090`) preparado e rebaixado a mao
  para a configuracao v5 (marcador `ready-to-play-v5.marker`, `launch.ini` sem os tres patches); app da lane: Home ->
  Xbox 360 -> tela "Pendrive com o desbloqueio BadAvatar detectado!" mostra o aviso ambar e o botao "Atualizar a
  configuracao"; clicar -> preparo com "Formatar antes" desmarcado -> concluido -> `launch.ini` com `contpatch = true`,
  `xblapatch = true`, `licpatch = true`, `.xbox-downloader\ready-to-play-v7.marker` presente, arquivo de jogo de teste
  preservado; a Home deixa de mostrar o aviso. Receita completa no `## Roteiro E2E`.
- **Controle positivo:** `deploy --at-base` + `npm start` na pasta da base com o mesmo pendrive rebaixado: Home mostra
  "desbloqueio detectado" SEM aviso e sem botao de atualizar; `launch.ini` segue sem `contpatch`.
- **T3 regressao direcionada:** pendrive com marcador v7 nao mostra aviso; declaracao RGH (`preparado-rgh` + "Xbox
  Desbloqueado RGH") com marcador antigo mostra o aviso e o preparo vai em modo RGH; fluxo Xbox One/Series (Xenia) sem
  aviso; `go test -count=1 ./...` em `src/server` e `test:safety` sem falha nova.
- **Falta para close (so o console prova):** a DLC/XBLA ativar de fato no console com o `launch.ini` regravado.

### Sessoes seguintes

- dev `detectar-configuracao-antiga-no-pendrive`: effort medium, ultrathink nao — leitura de diretorio + campo novo,
  localizado e coberto por teste de unidade.
- dev `avisar-e-atualizar-configuracao-antiga-na-ui`: effort medium, ultrathink sim — fluxo do assistente da Home
  (`selectedUnlockMode`, `wizardStep`, `startAtPreparation`) tem varios caminhos e nao pode empurrar para "Formatar antes".
- teste: modo lote (E2E unico na Aceitacao).

### Observacoes

- Pendrive com o perfil do exploit e SEM nenhum marcador (pacote de terceiros) fica fora: nao ha como saber que o
  `launch.ini` e nosso, e sobrescreve-lo sem cenario concreto seria mudar o pendrive de outra ferramenta.
- O botao novo so leva ao "Preparar" sem formatar que ja existe: o que esse preparo regrava alem dos 3 arquivos gerados
  (entradas do pacote cujo hash nao confere, `fileMatches`) e o comportamento de hoje e nao muda aqui.

## Roteiro E2E

**Ambiente:** pendrive de teste `USB DISK 2.0`, serial `247700023090` (unico disco permitido). Confirme por
`Get-Disk | Where-Object SerialNumber -eq '247700023090'` (numero e letra; a letra muda) e crie o lock
`C:\projects\.pendrive-teste-247700023090.lock` (projeto, sessao, hora); apague-o no fim, inclusive em erro. Copie o
`%APPDATA%\xbox-360-companion-electron\config.json` para a evidencia e devolva-o no fim.

**Preparo do estado de partida (pendrive "antigo", v5):**
1. No app da lane (`npm start`), tela BadAvatar USB -> "Xbox Bloqueado ou LT" -> selecione SO o pendrive de teste ->
   aceite os requisitos -> "Preparar pendrive/HD" (marque "Formatar antes" so se o pendrive nao estiver em FAT32
   saudavel). Espere "Pendrive pronto". Feche o app (so o PID que voce abriu).
2. Na raiz do pendrive (`X:` = a letra conferida pelo serial):
   - renomeie `X:\.xbox-downloader\ready-to-play-v7.marker` para `ready-to-play-v5.marker` (apague outros
     `ready-to-play-v7.*` se houver);
   - sobrescreva `X:\launch.ini` com o conteudo da v5 (CRLF), sem as linhas `contpatch`/`xblapatch`/`licpatch`:
     `[Paths]` / `Default = Usb:\Aurora\default.xex` / `Dumpfile = Usb:\crashlog.txt` / linha vazia / `[Settings]` /
     `noupdater = true` / `liveblock = true` / `livestrong = false`;
   - crie `X:\Games\TesteE2E-preservar\leia.txt` (qualquer texto) para provar que o jogo nao e apagado.
   - Guarde na evidencia `dir X:\.xbox-downloader` e o `launch.ini`.

**Controle positivo (base, sem o fix):** `deploy --at-base` -> `npm start` na pasta `cache-<sha12>` impressa. Home ->
escolher Xbox 360 / "Preparar Pendrive / HD" ate a deteccao: a tela "Pendrive com o desbloqueio BadAvatar detectado!"
aparece **sem** nenhum aviso de configuracao antiga e **sem** botao de atualizar (screenshot da janela). Tela BadAvatar
USB: selo verde "Desbloqueio BadAvatar encontrado", sem aviso. `X:\launch.ini` segue sem `contpatch`. Feche so o que
abriu.

**T2 com o fix (lane):** `npm start` na lane, mesmo pendrive no estado v5.
1. Home -> mesmo caminho: a tela "desbloqueio detectado" mostra o aviso ambar "A configuracao deste pendrive e de uma
   versao antiga do app" (ou o texto final de `preparedDeviceCopy.ts`) e o botao "Atualizar a configuracao do pendrive".
   Screenshot.
2. Clique no botao: abre o passo de preparo do BadAvatar USB com o pendrive de teste, modo Bloqueado/LT, **"Formatar
   antes" desmarcado**; o aviso tambem aparece abaixo do selo do dispositivo. Aceite os requisitos -> "Preparar
   pendrive/HD" -> "Pendrive pronto".
3. Sinais de verde: `X:\launch.ini` contem `contpatch = true`, `xblapatch = true` e `licpatch = true`;
   `X:\.xbox-downloader\ready-to-play-v7.marker` existe; `X:\Games\TesteE2E-preservar\leia.txt` continua la com o mesmo
   conteudo; voltando a Home (ou "Verificar novamente"), o aviso **some** e o "desbloqueio detectado" continua.
   Guarde `dir`, `launch.ini` e screenshots.

**T3 regressao direcionada:**
- Pendrive ja no estado v7 (depois do passo 2): nenhum aviso na Home nem no BadAvatar USB.
- RGH: com o pendrive de volta ao estado v5 (repita o rebaixamento) e o perfil do exploit ausente ou com "Xbox
  Desbloqueado RGH" declarado, a tela de pular mostra o aviso e o botao leva ao preparo em modo RGH (sem formatar).
- Fluxo Xbox One / Series (Xenia): nenhum aviso novo.
- `go test -count=1 ./...` em `src/server` e `npm --prefix src/electron-app run test:safety`: sem falha nova.
- Logs do app dev (`%APPDATA%\xbox-360-companion-electron\logs\`) e console do backend: sem erro novo.

**Falta para close (so o console prova):** a DLC/XBLA ativar no console com o `launch.ini` regravado.

**Limpeza:** apague `X:\Games\TesteE2E-preservar`, devolva o `config.json`, apague o lock do pendrive.

## Concluída pela prova em 2026-12-16

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.152 (tag `publicado/2.12.152`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Sem `casador`: nada a reabre sozinha; um erro novo vira bug novo na triagem.
