---
fecha_por: dono
tasks: [TASK-0046, TASK-0051]
versao_minima: 2.12.152
---
# Bug: no Xbox 360 LT com BadAvatar, o jogo enviado por FTP vai para `Hdd1\Games`, mas a Aurora do pendrive só varre os caminhos do USB, e o jogo "Pronto" não aparece

- **Detectado em:** 2026-12-15 11:40 (chamado #607 do painel, sessão `108551741648896@lid`)
- **Problema:** #70
- **Origem:** conversa de suporte + leitura de `src/server/infrastructure/ftp/client.go` (destino GOD/XEX do FTP) e
  `src/electron-app/infrastructure/readyToPlayConfiguration.ts::READY_TO_PLAY_PATHS` / `ensureScanPath`
- **Classe:** falha funcional (o jogo transferido com sucesso não fica jogável sem configuração manual)
- **Severidade:** P2 provisório (matriz de `docs/agents/skills/bug-triage.md`): o caminho documentado no guia
  `?fluxo=lt-ftp` termina em "Pronto" sem jogo na tela. O cliente só viu o primeiro jogo depois de **55 min** e de
  instruções manuais de Manage Paths. Dois dias depois, ainda sem os outros jogos na lista, ele abriu o chamado.
- **Complexidade:** baixa/média: cadastrar `Hdd1\Games` como caminho de varredura (depth 3) no fim do envio por FTP,
  ou no `XboxCompanionReady.lua` quando houver `Hdd1`. É preciso decidir onde, porque no LT o `settings.db` vive
  no pendrive.
- **Reincidência:** primeira vez registrada. Perto de
  [[aurora-jogos-novos-nao-aparecem-autoscan-desmarcado-e-fila-trava_2026-11-20T02-25]] (`no-ar`), mas lá os jogos
  estavam em `Usb0\games`, que já é caminho cadastrado, e a causa era o AutoScan/profundidade. Aqui o caminho
  nem existe.

## Sintoma, na ordem que o cliente viveu

Horários em UTC (cliente em UTC-3). Xbox 360 Slim **travado (LT)**, dashboard 17559, BadAvatar num pendrive de
3,7 GB preparado pelo Companion em 2026-12-13 (`[236508]` "Pronto! O pendrive está preparado"). Como o pendrive era
pequeno, o agente levou o cliente ao envio por rede para o HD interno (fluxo `lt-ftp` do guia, `[236690]`).

1. **13/12 17:02–17:56:** FTP ligado na Aurora (`[236645]`), IP `192.168.1.94` (`[236684]`), Companion enviando para
   o HD (`[236769]`). O primeiro jogo ficou **Pronto** (`[236774]`, print da fila `[236796]`).
2. **18:13–18:38:** na Aurora, só os itens do pendrive (Street Fighter II' HF, XEX-MENU, NO COVER, `[236861]`).
   O cliente: *"Ah eu quero ver o jogo que eu baixei que eu mandei para cá para o Xbox ... Battlefield o Forza
   futebol tudo que eu mandei para cá cadê"* (`[236952]`), *"Meu amigo eu sei cadê os jogos que eu mandei para cá
   meu amigo cadê"* (`[236964]`).
3. **18:43:** o agente mandou adicionar `Hdd1\Games` no Manage Paths (`[236967]`, `[236968]`). **18:51:** o Forza
   apareceu (`[236973]`). Foi o primeiro jogo enviado a aparecer, 55 min depois do "Pronto".
4. **18:53–20:02:** os 4 envios estavam concluídos no Companion (`[236988]`). O Manage Paths mostrava
   `Usb0\games`, `Usb0\Content\0000000000000000` e os dois caminhos adicionados à mão, `Hdd1\Games` e
   `Hdd1\Games\Brazukas Prem` (`[237013]`). A pasta `Hdd1\Games` tinha `Battlefield 4 (6.30) - 454109BA`,
   `Brazukas Premium 2026 Atualizad - 4B4E084C`, `Forza.Horizon.2.Presents.Fast.& - 4D530AB5` e
   `Skate 3 (5.41) - 454108E6` (`[237244]`). Mesmo assim, só o Forza listava (`[237017]`, `[237235]` "1 de 7").
   Durante esse tempo, a Aurora recarregou fazendo *"Fazendo backup Karaoke Title Update..."* (`[237212]`).
5. **20:07:** ao abrir o Forza, *"Não abriu pede para insia"* (`[237255]`), presumivelmente "inserir disco". O
   agente pediu o texto exato (`[237258]`) e o cliente não mandou. Não está provado (ver Escopo).
6. **15/12 12:33–13:14:** o cliente diz que refez o pendrive no PC (`[241232]`). A Aurora mostra *"Nenhum título
   encontrado / 0 de 0 / Inativo"* (`[241225]`, `[241290]`, `[241307]`), sem nem os itens do USB. `Hdd1\Games`
   agora tem 7 jogos (`[241302]`: ACE COMBAT 6, Battlefield 4, Blur, Brazukas, EA FC 26, FIFA 17, Forza). O
   agente repetiu Manage Paths/Scan Now ~7 vezes e escalou (`[241334]`). O cliente: *"Eu acho que o Aurora tá com
   defeito"* (`[241316]`).

## Evidência

- `Wpp_proccess` do chamado #607: `[236690]`, `[236769]`–`[236796]`, `[236952]`–`[236973]`, `[236988]`,
  `[237013]`, `[237017]`, `[237133]`, `[237212]`, `[237235]`, `[237244]`, `[237255]`, `[241225]`, `[241232]`,
  `[241240]`, `[241256]`, `[241290]`, `[241302]`, `[241307]`, `[241316]`.
- **Destino do FTP**: `src/server/infrastructure/ftp/client.go`, GOD
  (`base := fmt.Sprintf("/%s/%s/%s - %s", drive, godSubPath, folderID, titleID)`, com `godSubPath := "Games"`), e
  XEX (`xexSubPath := "Games"`). O destino padrão é o `Hdd1:` (guia dos agentes, `xbox360_companion.md`: "o destino
  fica **Console (FTP): Hdd1:**"). O comentário do código diz *"lands in the single folder Aurora scans by
  default"*. **A Aurora não varre essa pasta por padrão.**
- **Caminhos que o preparo cadastra**: `readyToPlayConfiguration.ts::READY_TO_PLAY_PATHS` =
  `{ "\games", depth 3 }` e `{ "\Content\0000000000000000", depth 2 }`, relativos ao `driveRoot(mountPoint)` da
  mídia onde roda o `XboxCompanionReady.lua`, ou seja, o **USB** do BadAvatar (`Usb0`). Nenhum `Hdd1`.
- **Ninguém mais grava `scanpaths`**: `grep -rniE "scanpaths|insert into scan|Sql\.Execute"` em `src/` (Go, Lua, TS,
  sem testes) só acha o `readyToPlayConfiguration.ts` e a leitura em `auroraLibraryService.ts`. O
  `ftp/manager.go::doUploadScripts` só sobe os scripts do GODSend, sem SQL.
- Versão do Companion do cliente: **não determinada** pelos prints. O `.exe` foi baixado em 2026-12-13
  (`[236308]`), e o HEAD do repo é a 2.12.151. A lacuna existe no HEAD, então a versão não muda o veredito.

## Causa raiz (provada pela leitura do código)

Para console LT com BadAvatar, a Aurora roda do pendrive e usa o `settings.db` do pendrive. O preparo cadastra só
`Usb0\games` e `Usb0\Content\0000000000000000`. O envio por FTP grava em `Hdd1\Games\<nome> - <TitleID>` e nunca
cadastra esse caminho. Por isso todo jogo enviado pela rede a um LT termina "Pronto" e não aparece na Aurora até
alguém adicionar `Hdd1\Games` à mão no Manage Paths. No RGH com Aurora no HD interno, o caminho depende da
instalação do cliente, e o mesmo vale.

## Hipóteses — nenhuma verificada

- **H1, os outros 3 jogos de 13/12 não listaram mesmo com `Hdd1\Games` cadastrado:** a fila de varredura pode ter
  ficado ocupada pelo backup de Title Updates do primeiro boot (`[237212]`, o mesmo mecanismo de
  [[badavatar-primeiro-boot-da-aurora-fica-mais-de-2-horas-varrendo-title_2026-10-30T21-43]]), ou a profundidade
  digitada à mão (o cliente pôs 7 em `[237133]` e criou um caminho por jogo). Falta o `debug.log` da Aurora.
- **H2, "0 de 0" em 15/12, inclusive sem os itens do USB:** a lista some por inteiro, até XeXMenu, DashLaunch e
  Street Fighter, que estão no USB. Isso aponta para **filtro de exibição (Quick View)** e não para varredura. Em
  13/12 o agente mandou mexer no filtro de categoria (`[236869]`). É a classe do problema #66 (lado do agente, no
  `digitalstoregamesproject`). Outra possibilidade: banco da Aurora recriado no repreparo do pendrive. As fotos não
  mostram o nome do filtro no canto, então isso não foi provado.

## Escopo — o que NÃO é este bug

- O "pede para inserir disco" do Forza (`[237255]`): sem o texto exato, não há como separar jogo multidisco,
  pacote GOD incompleto ou outra coisa. Fica pendente até o cliente mandar a mensagem.
- A lista vazia de 15/12 e a orientação do agente (Manage Paths/Scan Now em laço, profundidade 5, caminho por jogo):
  lado do agente, evidência anexada a
  `digitalstoregamesproject/docs/modules/chatbot-whatsapp/areas/prompt-kb/bugs/2026-12-15-agente-xbox360-fixa-quick-view-homebrew-esconde-todos-os-jogos-e-nao-sabe-desfazer.md`.
  Este doc sobrevive sozinho: mesmo com o agente perfeito, o jogo "Pronto" não aparece sem configuração manual.

## Tarefas propostas / Próximos passos

1. No fim de uma transferência FTP para `HddN`, garantir o caminho de varredura `\Xbox360\System\HddN\Games`
   (depth 3) no `settings.db` da Aurora que está rodando. Uma opção é subir pelo FTP um script Lua do mesmo molde do
   `ensureScanPath`. A alternativa é gravar `Hdd1\Games` no `XboxCompanionReady.lua` quando o `Hdd1` existir. É
   preciso decidir qual dos dois, porque o Lua do preparo roda no boot e o FTP roda com a Aurora já aberta.
2. Corrigir o comentário de `client.go` ("the single folder Aurora scans by default").
3. Teste: com `settings.db` sem `Hdd1`, um envio FTP deixa `scanpaths` com `\Xbox360\System\Hdd1\Games`, sem
   duplicar se já existir.
4. Validação em console LT real: enviar um jogo por FTP e vê-lo na Aurora sem tocar no Manage Paths.

## Planejamento (pipeline 20261215-1901, 2026-12-15)

**Veredito:** corrigir — 1 task `implementacao` (`hook-cadastra-hdd-games`): o hook `XboxCompanionReady.lua` que o
preparo grava no pendrive passa a cadastrar `\Games` (depth 3) em cada HD interno `HddN:` montado, com o serial do
HD como `deviceid`, pelo mesmo `ensureScanPath`/`restartOnce` de hoje. A configuracao sobe para v8 (o pendrive v7
recebe o aviso "configuracao antiga" e se atualiza sem formatar). O comentario/doc que dizem que `Games` e
"a pasta que a Aurora varre por padrao" sao corrigidos.
**Complexidade:** media — logica nova no hook Lua do preparo (boot do console com reinicio protegido), sem mexer em
formatacao nem no pipeline de gravacao; o resto e texto e doc.
**Severidade:** medio — todo jogo enviado por FTP ao HD de um LT termina "Pronto" e nao aparece; ha contorno
(cadastrar `Hdd1\Games` a mao no Manage Paths), e so atinge o subconjunto que usa o envio pela rede.
**Arquivos a alterar (reserva da onda):** por task, no plan.json:
- `src/electron-app/infrastructure/readyToPlayConfiguration.ts` — Lua gerado cadastra `\Games` nos `HddN:`; versao 7 -> 8
- `src/electron-app/tests/unit/readyToPlayConfiguration.test.cjs` — v7 -> v8 e cenarios com `Hdd1:` no console falso
- `src/electron-app/services/preparedDeviceCopy.ts` — `OUTDATED_CONFIGURATION_NOTICE.detail` deixa de falar so de DLC/Arcade
- `src/electron-app/tests/unit/preparedDeviceCopy.test.cjs` — assercao do texto novo
- `src/server/infrastructure/ftp/client.go` — comentario de `TransferGame`/`TransferXEX` ("the single folder Aurora scans by default")
- `AGENTS.md`, `docs/READY-TO-PLAY-AURORA.md`, `docs/features.md` — doc-sync do hook e da afirmacao falsa

### Causa raiz (simbolos abertos)
- `src/server/infrastructure/ftp/client.go::TransferGame` — grava GOD em `/<drive>/Games/<nome> - <TitleID>/00007000/...`
  (`contentDir = godDir/<TitleID>`, `rel` a partir dele); `::TransferXEX` grava em `/<drive>/Games/<pasta>/`. Drive padrao
  `Hdd1:`. Nenhum dos dois (nem `ExecutePendingFTPJob`, que os chama) toca em `scanpaths`. Em erro, devolvem o erro do
  upload; nada de Aurora.
- `src/electron-app/infrastructure/readyToPlayConfiguration.ts::generateAuroraReadyToPlayFilterLua` — Lua carregado como
  Content Filter no boot da Aurora do pendrive. `findCompanionDrive()` acha o pendrive (marcador + serial do `Game:`);
  `READY_TO_PLAY_PATHS` = `\games` (3) e `\Content\0000000000000000` (2), cadastrados SO com o `deviceId` do pendrive.
  `ensureScanPath(path, deviceId, depth)` compara path em minusculas e `normalizedSerial(deviceid)`; existe com outra
  depth -> `UPDATE` e devolve true; existe igual -> false; nao existe -> `insertScanPath` (true se gravou).
  `configureReadyToPlay()` reinicia uma vez (`restartOnce`, marca `.restart` no pendrive) quando algo mudou. Tudo dentro
  de `pcall`: erro vira so um `print`.
- Usado so por `src/electron-app/services/fixedBadAvatarPreparationService.ts` (linhas 884/924: preparo BadAvatar e
  RGH-only), que grava o hook em `Aurora/User/Scripts/Content/Filters/XboxCompanionReady.lua`.
- `src/electron-app/services/preparedDeviceState.ts::hasOutdatedReadyToPlayConfiguration` — marcador `ready-to-play-v<N>`
  sem o atual = configuracao antiga; a Home/BadAvatar mostram `preparedDeviceCopy.ts::OUTDATED_CONFIGURATION_NOTICE` e
  levam ao preparo sem formatar. Subir `READY_TO_PLAY_CONFIGURATION_VERSION` e o que faz o pendrive v7 do cliente receber o
  hook novo; o texto atual ("DLCs e jogos Arcade podem nao funcionar") ficaria falso para quem ja tem v7.
- Conclusao: a Aurora do pendrive (LT, e RGH com pendrive do Companion) so conhece os caminhos do USB; o FTP grava no HD
  e ninguem cadastra o HD.

### Provas (comando literal -> resultado)
- `grep -rn "generateAuroraReadyToPlayFilterLua\|READY_TO_PLAY_CONFIGURATION_VERSION" src --include=*.ts --include=*.go`
  -> so `readyToPlayConfiguration.ts` e `fixedBadAvatarPreparationService.ts` (o hook e do preparo, nao do FTP).
- `sed -n 360,545p src/server/infrastructure/ftp/client.go` -> `godSubPath := "Games"`, `xexSubPath := "Games"`, sem SQL.
- `grep -rn "TransferContent(" src/server` -> so `ExecutePendingFTPJob` (`case "content"`): conteudo de instalacao/DLC
  em `Content/0000000000000000/<TID>/<tipo>`, lido pelo proprio jogo, nao listado pela Aurora como jogo: nao e variante.
- `docs/READY-TO-PLAY-AURORA.md` linha 93: o `settings.db` do FreeStyle tinha "cinco seriais de dispositivo de um HD
  interno (`Hdd1:`)" e linha 233: o `FixClonedDrive` oficial le `scanpaths.DeviceId` e corrige pelo serial de
  `FileSystem.GetDrives(false)` em HD clonado -> o `deviceid` de um caminho no HD e o serial que o `GetDrives(false)` da
  para o `Hdd1:`, o mesmo mecanismo do pendrive.
- `src/electron-app/assets/badavatar-1.3/Aurora/Data/Logs/debug.log` linhas 13-16: mounts `Usb0:`, `Flash:`, `System:`,
  `Game:` com serial (console sem HD); `HddX:`/`System:` sao particoes de sistema: o filtro tem de ser `^hdd%d+:`.
- Profundidade: GOD do FTP fica em `Games\<nome> - <TID>\00007000\<MediaID>` (nivel 2) e XEX em `Games\<pasta>\default.xex`
  (nivel 1): `depth = 3`, a mesma do `\games` do USB (AGENTS.md: nao subir), cobre os dois e o multidisco.

### Hipoteses descartadas (e por que)
- **Cadastrar pelo FTP, no fim do envio** (opcao 1 do doc): o Go so tem FTP. Baixar/editar/subir o `settings.db` com a
  Aurora rodando disputa o arquivo aberto por ela (ela regrava da memoria); e um script Lua subido pelo FTP so roda no
  proximo boot, que e exatamente quando o hook do pendrive ja roda. Sem ganho e com risco de corromper o banco.
- **Cadastrar so se `Hdd1:\Games\` existir:** exigiria mais um boot (o FTP cria a pasta depois do boot) e nao evita nada:
  caminho cadastrado sem pasta e varredura vazia. Cadastrar sempre que o HD estiver montado.
- **Variante `Hdd1\Content\0000000000000000`:** o FTP de `content` grava pacote de instalacao/DLC (00000002), que o jogo
  le sozinho; nao ha jogo listavel ali vindo do app.
- **Variante "RGH com Aurora no HD do cliente":** o app nunca grava hook nessa Aurora (so no pendrive que prepara); nao
  ha conserto previsivel aqui (ver Observacoes da task).
- **H1/H2 do doc (3 jogos sem listar com o caminho a mao; "0 de 0")**: nao sao este defeito e nao se provam sem o
  `debug.log` da Aurora; ficam como estao no doc. O fix nao promete que jogo enviado com a Aurora ja aberta aparece sem
  Scan/reinicio (a Aurora so varre no boot com AutoScan ou no Scan Now).

### Tarefas
- [ ] `hook-cadastra-hdd-games` (implementacao) — `readyToPlayConfiguration.ts::generateAuroraReadyToPlayFilterLua`
  cadastra `\Games` depth 3 em cada `HddN:` com serial; versao 8; aviso de configuracao antiga generico; comentario do
  `client.go` e docs — prova: cenarios novos no harness fengari+sql.js de `readyToPlayConfiguration.test.cjs`.

### Plano de teste
- **Offline (sem slot):** `node --test tests/unit/readyToPlayConfiguration.test.cjs tests/unit/preparedDeviceCopy.test.cjs
  tests/unit/preparedDeviceState.test.cjs` com os cenarios da task (console falso com `Hdd1:`): HD presente -> 3 linhas e
  1 reinicio, boot seguinte sem reinicio; sem HD -> exatamente as 2 linhas de hoje; `HddX:`/serial vazio ignorados;
  linha manual `\Games` depth 7 do HD -> vira 3 sem duplicar; pendrive nao identificado -> nada no HD.
- **T2 reproducao como o usuario (E2E, no slot):** ver `## Roteiro E2E` (preparo do pendrive de teste pela tela
  BadAvatar USB e o hook gravado nele executado no console falso). O envio FTP ao console e a Aurora listando o jogo so
  o console prova: falta para close (fecha_por dono).
- **Controle positivo:** na base (`deploy --at-base`), o hook gravado no pendrive tem `ready-to-play-v7` e, executado com
  `Hdd1:` no console falso, deixa `scanpaths` sem linha do HD.
- **T3 regressao direcionada:** `go test -count=1 ./...` (src/server) e `npm --prefix src/electron-app run test:safety`;
  todos os cenarios antigos do hook (TUScan, ScanAutoStart, laco de reinicio) verdes; pendrive v7 mostra o aviso de
  configuracao antiga e o preparo sem formatar nao apaga `games/`.

### Sessoes seguintes
- dev: effort high, ultrathink sim — logica de boot com reinicio unico e varios caminhos (HD ausente, serial vazio, linha
  manual, cadastro que nao persiste); erro vira laco de reinicio no console do cliente, que aqui nao se testa.
- teste: (modo lote) Aceitacao pelo roteiro E2E.

## Roteiro E2E

Sem console de teste: o envio FTP e a Aurora listando o jogo ficam para o dono (`fecha_por: dono`). O que esta maquina prova e o hook que o PRODUTO grava no pendrive do cliente, pelo caminho do usuario (tela BadAvatar USB), e o aviso que leva o pendrive antigo a se atualizar.

**Disco:** so o pendrive de teste `USB DISK 2.0`, serial `247700023090` (lock `C:\projects\.pendrive-teste-247700023090.lock`). Ausente/ocupado: faca so os passos 4 e 5 com o Lua gerado pelo modulo compilado da lane/base (`generateAuroraReadyToPlayFilterLua()`) e registre o preparo como falta para close.

1. **Controle positivo (base, `deploy --at-base`):** `npm start` na pasta da base. Tela **BadAvatar USB**, escolher o pendrive de teste (confirmado pelo serial), **Formatar antes** desmarcado, preparar ate "Pronto". No pendrive: `.xbox-downloader\ready-to-play-v7.marker` e `Aurora\User\Scripts\Content\Filters\XboxCompanionReady.lua` sem nenhum cadastro de HD (`hdd` nao aparece no Lua).
2. Executar esse `XboxCompanionReady.lua` do pendrive no console falso do teste (`tests/unit/readyToPlayConfiguration.test.cjs`: fengari + sql.js; spec descartavel na evidencia) com `GetDrives` = `Game:` (`_SERIAL`), `Usb0:` (`SERIAL`) e `Hdd1:` (`HDD999`): **sinal do sintoma** = `scanpaths` com so `\games` e `\Content\0000000000000000` do pendrive, nenhuma linha com `DeviceId = HDD999`. Fechar o app da base (so o PID aberto).
3. **Lane:** `npm start` na lane com o pendrive v7 do passo 1 conectado. Home e tela BadAvatar USB mostram o aviso "A configuracao deste pendrive e de uma versao antiga do app" com o texto novo (cita jogos enviados pela rede para o HD); print da janela.
4. Clicar **Atualizar a configuracao do pendrive**, **Formatar antes** desmarcado, ate "Pronto". No pendrive: `ready-to-play-v8.marker` presente; a pasta `games\` (Street Fighter do pacote) intacta; o `XboxCompanionReady.lua` regravado.
5. Executar o Lua do passo 4 no mesmo console falso: **correto** = 3 linhas, a terceira `\Games` depth 3 com `DeviceId = HDD999`; 1 reinicio no 1o boot; 2o boot sem reinicio e sem linha duplicada. Com `GetDrives` sem `Hdd1:`, exatamente as 2 linhas do pendrive.

**Regressao direcionada:** `go test -count=1 ./...` em `src/server` rc 0; `npm --prefix src/electron-app run test:safety` sem `fail` novo (inclui os cenarios antigos do hook: TUScanAtBoot, ScanAutoStart, laco de reinicio); o aviso de configuracao antiga NAO aparece depois do passo 4 (pendrive v8); logs do app dev sem erro novo do preparo.

**Falta para close (dono/cliente):** num LT com BadAvatar v8, enviar um jogo por FTP para `Hdd1:` e, apos reiniciar a Aurora, ve-lo na lista sem tocar no Manage Paths.
