---
fecha_por: dono
versao_minima: 2.12.164
motivo: "Coleta na 2.12.151 (b63e0bcb) endurecida na 2.12.161 e publicada a partir de publicado/2.12.164 (ate publicado/2.12.171); falta receber o primeiro xbox-360-companion/badavatar-console-crash com method = reportConsoleCrashesOnConnectedDevice em errors (ou testar no PC um pendrive preparado com crashlog.txt) para mover para concluido/."
movido_por: agente - 2026-12-31 - "publicado/2.12.164 contem o endurecimento da 2.12.161 (e2e passou); falta confirmar o primeiro reporte de campo"
---
# O `crashlog.txt` do console so e coletado quando o dispositivo e PREPARADO de novo; ligar o pendrive/HD no PC e abrir "Jogos Instalados" nunca o envia

## Status

- **Corrigido e endurecido em:** 2026-12-14 (`b63e0bcb`, `v2.12.151`) e 2026-12-21 (`v2.12.161`, publicado em `publicado/2.12.164` a `publicado/2.12.171`).
- **Onde:** `src/electron-app/infrastructure/consoleCrashArtifacts.ts::isConsoleCrashRecord` / `collectConsoleCrashArtifacts`, `src/electron-app/infrastructure/telemetry.ts::reportErrorWithResult`, `src/electron-app/services/fixedBadAvatarPreparationService.ts::reportConsoleCrashesOnConnectedDevice`, `src/electron-app/services/localGameScannerService.ts::scanUsbAndLocalGames`, `src/electron-app/ipc/browseHandlers.ts`, `src/electron-app/renderer/components/UsbGamesPage.tsx`.
- **Evidência:** seção "Verificacao (`v2.12.161`)" abaixo (`telemetry.test.cjs`, `consoleCrashArtifacts.test.cjs`, `consoleCrashReportOnConnect.test.cjs` 33/33 verdes; E2E `tests/electron/console-crashlog-on-connect-e2e.cjs` PASS com 4 cenários; `test:safety` + `go test`).
- **Falta para `concluido/`:** confirmar o primeiro `xbox-360-companion/badavatar-console-crash` com `method = reportConsoleCrashesOnConnectedDevice` na telemetria de produção (`>= 2.12.161`) ou validar em PC com pendrive preparado contendo `crashlog.txt`.

- **Origem:** achado lateral do pipeline em badavatar-fatal-crash-intercepted-em-jogos-pesados-hd-externo_2026-11-17T22-26 (execução 20261214-1244)

## O que foi visto

- `src/electron-app/infrastructure/consoleCrashArtifacts.ts::collectConsoleCrashArtifacts` (le `crashlog.txt` da raiz e
  `Aurora/Data/Logs` de um dispositivo preparado por este app; so leitura, nunca lanca para o chamador) tem UM unico
  call-site: `src/electron-app/services/fixedBadAvatarPreparationService.ts::reportConsoleCrashArtifacts` (linha ~292),
  chamado dentro de `prepareFixedBadAvatarDevice`. Prova:
  `grep -rn "collectConsoleCrashArtifacts" src/electron-app --include=*.ts` -> so a definicao e esse call-site.
- A tela "Jogos Instalados" (`renderer/components/UsbGamesPage.tsx`, rota `usb-games` em `renderer/App.tsx`) le o
  dispositivo para listar os jogos, mas nao recolhe os registros de falha do console.

Cenario: Chamado `#254` (sessao `268796283584649@lid`, bug
`badavatar-fatal-crash-intercepted-em-jogos-pesados-hd-externo_2026-11-17T22-26`): o cliente teve
`Fatal Crash Intercepted` no GTA V e no Red Dead Redemption com o HD externo; depois ligou o HD no PC com o Companion
aberto e mandou o print da tela "Jogos Instalados" listando os 8 jogos do HD (`[156115]`, 2026-10-27). O `launch.ini`
grava `Dumpfile = Usb:\crashlog.txt`, mas como ele nao preparou o HD de novo, nenhum `badavatar-console-crash` chegou a
telemetria `errors`, e o bug ficou sem causa raiz (bloqueado esperando o cliente achar e mandar o arquivo a mao). O mesmo
buraco ja custou o bug `badavatar-fatal-crash-no-meio-do-jogo-deixa-o-pendrive-ilegivel-e-leva_2026-10-20T13-28`
(tarefa 1 "pedir o crashlog.txt ao cliente" nunca cumprida).

Correcao provavel: chamar a mesma coleta (com dedupe por caminho+mtime para nao reenviar o mesmo dump) quando um
dispositivo preparado e detectado/aberto em "Jogos Instalados". Teste: `node --test` com uma pasta temporaria que
simula o dispositivo preparado com `crashlog.txt`, provando que a abertura da lista dispara um unico reporte.

Por que nao aqui: O bug de origem e o crash no console (so reproduz no Xbox, sem console de teste; veredito `bloqueado`). Esta e uma
lacuna de diagnostico do app, com outro conserto e outro teste; ela destrava o diagnostico deste e de outros crashes,
mas nao corrige o crash, entao nao cabe como task do bug de origem (que seria movido como "corrigido" sem estar).

## Correcao (sessao manual, 2026-12-14)

**Veredito:** corrigir. **Severidade:** P3 — Baixo (o cliente nao ve nada; o que falta e o dump para o diagnostico
de crashes no console). **Complexidade:** media — logica nova num servico do Electron; toca
`fixedBadAvatarPreparationService.ts` so na parte de diagnostico (leitura do dispositivo), nunca na formatacao/gravacao.

### Simbolos abertos (o que fazem; em erro)

- `infrastructure/consoleCrashArtifacts.ts::collectConsoleCrashArtifacts(root, bundledFiles)` — sem o marcador
  `.xbox-downloader/ready-to-play-v<N>.marker` devolve vazio; le `crashlog.txt` e `Aurora/Data/Logs/*`, descarta copia
  identica ao manifesto (tamanho + SHA-256), 64 KB por arquivo, 512 KB no total, 12 artefatos. Erro de leitura de um
  arquivo vai para `unreadable`; so lanca com raiz relativa. `TAIL_FILE_PATTERN` (`debug.log`, `debug.log.last`) e
  privado.
- `services/fixedBadAvatarPreparationService.ts::reportConsoleCrashArtifacts` — unico chamador, dentro de
  `runFixedPreparation` (antes de formatar), com `manifest.files`; reporta `badavatar-console-crash` se houver
  QUALQUER artefato; nunca lanca (catch -> `appendAppEvent` + 0). `loadPackageIndex`/`loadManifest` sao privados e
  releem e reconferem o manifesto a cada chamada; `exploitProfileFiles()` ja memoriza um derivado dele pelo mesmo
  motivo (polling).
- `infrastructure/telemetry.ts::reportError` — fire-and-forget; dedupe so em memoria por `component|message`; sai
  calado com `errorReporting` desligado. Reabrir o app reenviaria o mesmo dump.
- `services/localGameScannerService.ts::scanUsbAndLocalGames` — passo 1 percorre `listFat32UsbDrives()` (os USB) e
  chama `scanDriveRoot` em cada `drive.rootPath`; cache de 15 s e promessa unica em voo. Chamado por
  `ipc/browseHandlers.ts` (`browse:get-installed-games`), que o renderer chama em `UsbGamesPage.tsx::refreshAll`
  ("Jogos Instalados"), `HomePage`, `BrowsePage` e `App.tsx::refreshUsbGamesCount` — este a cada 7 s em qualquer tela
  (contador do menu). Ou seja: com o app aberto e o dispositivo ligado, a varredura roda ~a cada 21 s.
- `infrastructure/foreignConsoleState.ts` — `aurora/data/logs/` e estado alheio: o preparo atual nao grava os dumps
  do pacote no dispositivo. O manifesto (`badavatar-1.3`, unico na historia do git) traz 9 `*.crash.log` + `.callstack`
  e `debug.log`/`debug.log.last`; devices preparados antes da 2.12.74 ainda podem ter essas copias.

### Provas (comando -> resultado)

- `grep -rn "collectConsoleCrashArtifacts\|reportConsoleCrashArtifacts" src/electron-app --include=*.ts` -> so a
  definicao, `fixedBadAvatarPreparationService.ts:6,287,292,712` e o teste.
- Medicao ja gravada em `badavatar-fatal-crash-no-meio-do-jogo-deixa-o-pendrive-ilegivel-e-leva_2026-10-20T13-28`
  (`errors`, `method='prepareFixedBadAvatarDevice'`): 18 reportes em um mes, **16 so com `debug.log`/`debug.log.last`**,
  2 com `*.crash.log`, nenhum com `crashlog.txt`. O `debug.log` muda a cada boot do Aurora: reportar so por ele, na
  varredura passiva, mandaria um "crash" por cliente a cada vez que ele liga o pendrive depois de jogar.
- `git log --all -- 'src/electron-app/assets/badavatar-*.manifest.json'` -> so `d4db121b` e `900e9394`: um manifesto so.

### Hipoteses descartadas

- **Gatilho = qualquer artefato (igual ao preparo):** inundaria a telemetria (16 de 18 reportes do preparo eram so
  `debug.log`). O gatilho passivo e um registro de falha de verdade: `crashlog.txt` ou `*.crash.log[.callstack]`
  (lista positiva, para um log rotineiro novo do Aurora nunca virar "crash"). Quando ha registro novo, o reporte leva
  todos os artefatos (o fim do `debug.log` da contexto).
- **Dedupe so em memoria (o do `reportError`):** cada abertura do app reenviaria o dump que fica para sempre no
  pendrive. Registro persistente em `<userData>/console-crash-reports.json` (chave `caminho|tamanho|mtime`, 200 mais
  recentes).
- **Gancho no `tools:badavatar-list-drives` / `listFat32UsbDrives`:** cobre o mesmo (o contador do `App.tsx` ja varre
  a cada 7 s) e roda tambem durante o preparo; o pedido e a varredura de jogos instalados.
- **Chamar com `bundledFiles = []`:** um dispositivo preparado antes da 2.12.74 tem as copias do pacote em
  `Aurora/Data/Logs` e elas seriam reportadas como falha do cliente (o erro do bug `2026-09-05-fatal-crash-...`).
  A varredura passiva usa o manifesto, memorizado como `exploitProfileFiles()`.
- **Portao barato antes de ler (so `stat`), para nao reler os logs a cada varredura:** exigiria mudar a API do coletor
  para um ganho pequeno (<= 512 KB lidos do cache do SO a cada ~21 s, so em dispositivo preparado e ja usado). Fica
  fora; reavaliar se aparecer custo medido.
- **Esperar a coleta dentro da varredura:** atrasaria a lista de jogos por telemetria; a chamada e fire-and-forget e
  nunca lanca.

### Tarefas

- [x] **T1** — `infrastructure/consoleCrashArtifacts.ts`: exportar `isConsoleCrashRecord(path)` (`crashlog.txt`,
  `*.crash.log`, `*.crash.log.callstack`).
- [x] **T2** — `services/fixedBadAvatarPreparationService.ts`: `reportConsoleCrashesOnConnectedDevice(driveRoot)`
  (exportada; manifesto memorizado; so reporta registro de falha ainda nao enviado; grava o registro; nunca lanca, e
  uma falha repetida vai ao log uma vez) e `reportConsoleCrashArtifacts` (preparo) passa a gravar no mesmo registro o
  que enviou, para a varredura nao reenviar o `crashlog.txt` que o preparo sem formatar deixa no dispositivo.
- [x] **T3** — `services/localGameScannerService.ts::scanUsbAndLocalGames`: chamar a coleta para cada USB do passo 1.
- Prova: `tests/unit/consoleCrashReportOnConnect.test.cjs` (dispositivo temporario com marcador + `crashlog.txt`:
  1 reporte na primeira varredura, 0 na segunda e 0 depois de "reabrir o app"; `debug.log` sozinho e copia do pacote
  -> 0; dump novo -> reporta; a varredura chama a coleta para o USB) + `test:safety` sem `fail` novo.
- Fica para quem tiver um pendrive preparado: ligar no PC um dispositivo com `crashlog.txt` e ver a linha
  `BADAVATAR_CRASH` "Dispositivo ligado ao PC trouxe registros de falha" no log e o erro
  `xbox-360-companion/badavatar-console-crash` com `method = reportConsoleCrashesOnConnectedDevice` em `errors`.

### Resultado (2.12.151)

- `node --test tests/unit/consoleCrashReportOnConnect.test.cjs tests/unit/consoleCrashArtifacts.test.cjs` -> 19/19.
- Mutacoes no JS compilado, cada uma derruba o teste que a cobre: M1 sem o gancho na varredura (`a varredura
  ... pede a coleta`), M2 registro so em memoria (`... nem o app reaberto o reenviam`), M3 qualquer artefato dispara
  (`debug.log sozinho ...` e o primeiro), M4 coleta com `[]` no lugar do manifesto (`copia do pacote ...`), M5 preparo
  sem gravar o registro (`o preparo grava o que enviou ...`). Na base a funcao nem existe.
- `npm --prefix src/electron-app run test:safety` -> `tsc` e `renderer:typecheck` limpos; unit 563/1 na primeira
  rodada (`Close-FormatPrompt ... (MessageBox real)` em `fat32FormatGuard.test.cjs`, que este fix nao toca: passa
  sozinho, 27/0) e **564/0** na segunda (`node --test tests/unit/*.test.cjs`).
- Falta para fechar: a prova de campo acima (sem pendrive preparado nem console nesta sessao) e o primeiro
  `badavatar-console-crash` com `method = reportConsoleCrashesOnConnectedDevice` em `errors` depois da 2.12.151 no ar.
- Commit `b63e0bcb` (push em 2026-12-14); publicado na **2.12.151** (`version.json` x64 e ia32, 2026-12-14 23:13).
- **Bloqueado (2026-12-15, pedido do dono):** fora do pipeline ate a prova de campo, para o planning nao o pegar.
  `fecha_por: dono` porque o projeto nao tem reporter de `medida` (o `evento` exigiria codigo novo) e o
  `casador` do motor so reabre, nunca fecha. Quem fecha: a triagem da telemetria (`triagem-bugs-prod`) ao ver
  o primeiro `badavatar-console-crash` com `method = reportConsoleCrashesOnConnectedDevice` (versao >= 2.12.151)
  move esta pasta para `docs/bugs/concluido/` com `movido_por` e anota o id do erro aqui; o conteudo do dump vai
  para o bug de origem (`badavatar-fatal-crash-intercepted-em-jogos-pesados-hd-externo_2026-11-17T22-26`).
- Ressalva aceita: o coletor relê os logs (ate 512 KB, do cache do SO) a cada varredura em dispositivo preparado e ja
  usado; ver "Portao barato" nas hipoteses descartadas.

## Endurecimento da coleta e entrega garantida (2026-12-21, `v2.12.161`)

Auditoria do fluxo completo da 2.12.151 encontrou lacunas reais que podiam impedir o `crashlog.txt` de chegar a
telemetria em campo mesmo com o gancho ativo na varredura:

1. **Perda silenciosa permanente em offline/timeout/5xx ou `errorReporting` desligado (`services/fixedBadAvatarPreparationService.ts` + `infrastructure/telemetry.ts`):**
   - `reportConsoleCrashesOnConnectedDevice` (e `reportConsoleCrashArtifacts` no preparo) chamavam `reportError(...)`
     (fire-and-forget) e gravavam **imediatamente** em `<userData>/console-crash-reports.json` antes de o POST terminar.
   - Se o cliente ligasse o pendrive sem internet, com o Wi-Fi reconectando, erro 5xx ou estourando o timeout curto de
     `5 s` ao subir um payload grande (`256 KB` do log da sessao + ate `512 KB` de dumps), o `crashlog.txt` ficava
     marcado em disco como "ja enviado" para sempre; alem disso, o fallback `GET` de `telemetry.ts` descartava `logs`
     (justamente o conteudo do `crashlog.txt`), e `seenErrors` em memoria bloqueava novas tentativas na mesma sessao.
   - **Correcao:** `telemetry.ts` exporta `reportErrorWithResult()` (retorna `Promise<boolean>` apenas em `HTTP 2xx`, com
     `timeoutMs` configuravel — `15 s` na varredura passiva e `4 s` no preparo —, `clearTimeout` em `finally`,
     `allowGetFallback: false` para nunca perder `logs`, e limpeza de `seenErrors` quando falha).
     `fixedBadAvatarPreparationService.ts` so grava em `console-crash-reports.json` apos `delivered === true`; em falha,
     aplica backoff exponencial (`60 s` ate `5 min`, sem spam no log e furado imediatamente por dump novo) e tenta de
     novo quando a rede volta ou na proxima abertura.
2. **Logs rotineiros podendo expulsar `crashlog.txt` das cotas (`infrastructure/consoleCrashArtifacts.ts`):**
   - A ordenacao pura por `mtime` antes de `MAX_ARTIFACTS = 12` / `MAX_TOTAL_BYTES = 512 KB` permitia que logs
     rotineiros mais novos em `Aurora/Data/Logs/` expulsassem o `crashlog.txt` antes de ele ser lido.
   - **Correcao:** registros de falha reais (`isConsoleCrashRecord`) sao selecionados primeiro na cota, mantendo a
     ordenacao cronologica decrescente no retorno.
3. **Pendrives de zip movel anterior a v10 sem `.xbox-downloader/` (`infrastructure/consoleCrashArtifacts.ts`):**
   - `preparedByThisApp` aceitava apenas marcadores em `.xbox-downloader/` e `Aurora/User/`. Pendrives de zips moveis
     anteriores a v10 em que o extrator Android omitiu `.xbox-downloader/` (como no chamado `#611`) eram ignorados ao
     serem ligados no PC.
   - **Correcao:** reconhece tambem `Aurora/User/Scripts/Content/Filters/XboxCompanionReady.lua` (arquivo exclusivo
     deste app) com a mesma protecao anti-junction/symlink em toda a cadeia de diretorios.
4. **Concorrencia por dispositivo, `unreadable` silenciado e refresh manual com cache (`services/fixedBadAvatarPreparationService.ts`, `ipc/browseHandlers.ts`, `preload.ts`, `renderer/components/UsbGamesPage.tsx`):**
   - Adicionada guarda `inFlightConnectedDeviceCrashReports` por raiz normalizada para evitar envios duplicados em
     chamadas concorrentes; `collection.unreadable` agora vai ao log uma vez; e o botao **Atualizar** de **Jogos
     Instalados** passa `{ fresh: manual }` para `browse:get-installed-games` -> `scanUsbAndLocalGames(forceRefresh)`,
     furando o cache de 15 s quando o usuario conecta o pendrive e clica em atualizar.

### Verificacao (`v2.12.161`)

- `tests/unit/telemetry.test.cjs` (novo) + novos cenarios em `tests/unit/consoleCrashArtifacts.test.cjs` e
  `tests/unit/consoleCrashReportOnConnect.test.cjs`: **33/33** verdes.
- **E2E real em Electron 42 + Chromium + servidor HTTP `/logErr` local** (`tests/electron/console-crashlog-on-connect-e2e.cjs`):
  **PASS** (4 cenarios em 3 sessoes Electron reais, `posts=4`, `gets=0`, `pageErrors=0`), exercitando
  `UsbGamesPage.tsx` -> `preload.js` -> `browseHandlers.js` -> `localGameScannerService.js` ->
  `fixedBadAvatarPreparationService.js` -> `consoleCrashArtifacts.js` -> `telemetry.js` -> HTTP POST real:
  1. Servidor `503`: `POST /logErr` com `crashlog.txt` (sem cair em `GET` sem logs e sem gravar `console-crash-reports.json`).
  2. Recuperacao (`200`) ao reabrir o Electron: `POST /logErr` confirmado com `crashlog.txt` + `debug.log` (mesmo com 15 logs rotineiros mais novos de 60 KB), gravacao em `console-crash-reports.json`, linha `BADAVATAR_CRASH` no log real em `userData/logs/` e zero reenvio no botao **Atualizar** ou na 3a abertura do app.
  3. Hot-plug na janela do cache de 15 s de pendrive do zip movel antigo (sem `.xbox-downloader/`, so `XboxCompanionReady.lua`) + pendrive estrangeiro: clicar **Atualizar** (`fresh: true`) exibe o novo jogo imediatamente, envia o `crashlog.txt` do zip movel e nunca vaza o pendrive estrangeiro.
  4. Nova queda no mesmo pendrive: clicar **Atualizar** envia o novo `crashlog.txt`.
- `npm --prefix src/electron-app run test:safety` (`tsc` + `renderer:typecheck` + todos os unit tests) + `go test ./src/server/...`.
- Para fechar em `concluido/`: publicar `>= 2.12.161` e confirmar o primeiro `xbox-360-companion/badavatar-console-crash`
  com `method = reportConsoleCrashesOnConnectedDevice` em `errors` (ou ligar no PC um pendrive preparado com `crashlog.txt`).
