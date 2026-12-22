---
fecha_por: dono
movido_por: Luis Tiago - 2026-12-21 - "envie o bug para implementado . caso o erro volte reabriremos ele"
motivo: "o crash acontece no console (DashLaunch exchandler) com release de GTA V fora do catalogo copiada sem o Companion; so o crashlog.txt do cliente do #611 ou um teste num console real isolam a causa, e esta maquina nao tem console"
---
# Bug: Jogos pesados (`GTA V`, `Red Dead Redemption`) fecham com `"fatal interceptor crash"` em HD externo preparado no BadAvatar (jogos leves abrem)

> **REABERTO em 2026-12-16 (21:45, UTC-3):** o cliente do #605 (agora #611) repetiu o "fatal crash intercepted" no GTA V com os 4 pacotes do Disco 1 no lugar certo, painel 17559 e o pacote atual. Ver "Reaberto 2026-12-16" no fim.
>
> **2026-12-16 — esteve em `no-ar/` por decisão do dono** (problema #72 marcado como `corrigido`; só o cliente consegue testar). Só o diagnóstico mudou: desde a 2.12.151 o app envia o crashlog.txt. A causa não está provada. Reabrir com o crashlog.txt ou com relato na versão atual.

- **Detectado em:** 2026-11-17 22:26 (triagem do chamado `#254` do painel, sessao `268796283584649@lid`, `guilhermeportoexpress@gmail.com`)
- **Origem:** conversa de suporte + leitura de `src/electron-app/infrastructure/readyToPlayConfiguration.ts::generateReadyToPlayLaunchIni` e `src/electron-app/infrastructure/consoleCrashArtifacts.ts`
- **Errors (serviço):** N/A para o crash em jogo (`crashlog.txt` nao chegou a telemetria `errors`; versao do cliente provada na `v2.12.110` em `2026-10-23T01:02:32` pelo erro `11367`, `Users\PNA-USER`)
- **Classe:** crash (excecao fatal no console durante execucao de jogos pesados)
- **Severidade:** **P1 — Alto** (provisoria — bloqueia os principais titulos do cliente em HD externo onde jogos leves funcionam)
- **Complexidade:** alta (crash em runtime no console sem dump `crashlog.txt` capturado)
- **Versões:** `v2.12.110` comprovada em `2026-10-23` (anterior ao pacote `badavatar-1.3` e anterior aos fixes de CHKDSK/backup da `v2.12.128`)
- **Reincidência:** distinto de [[2026-09-05-fatal-crash-intercepted-pendrive-preparado]] (fechado — crash no **boot/insercao** do pendrive, mitigado ate a `v2.12.96`, ja presente na `v2.12.110`) e distinto de [[badavatar-fatal-crash-no-meio-do-jogo-deixa-o-pendrive-ilegivel-e-leva-perfil-e-saves_2026-10-20T13-28]] (em `retest/` — corrupcao que deixa o dispositivo **ilegivel** no Xbox e PC).

## Sintoma, na ordem que o cliente viveu (UTC)

1. **2026-10-17:** cliente (`Xbox 360 LT`) atualizou para dashboard `17559` e ativou BadAvatar com sucesso em pendrive (`[145419]`).
2. **2026-10-22–23:** comprou HD externo, enfrentou falha de avatares cinzas ao trocar do pendrive para o HD (caso ja registrado em [[badavatar-hd-preparado-nao-dispara-com-avatares-cinzas-no-console-onde-o-pendrive-funcionou_2026-10-22T23-00]]), e em **23/10 18:16 (`[152869]`)** o HD funcionou e entrou na Aurora.
3. **2026-10-23 18:17 (`[152871]`, `[152873]`):** logo apos funcionar, relatou: *"Mas alguns jogos fecham com a mensagem: fatal interceptor crash"* — *"GTA V"*.
4. **2026-10-23 23:53–24/10 03:34 (`[153233]`–`[153560]`):** baixou a versao em 2 discos; travou na fila (`[153235]` *"Aguardando a tarefa anterior liberar o armazenamento temporário..."* com 168 GB livres no C:) e deu *"Não foi possível iniciar o jogo"* (`[153560]`) enquanto o Disc 2 ainda estava em 0% (`[155781]`).
5. **2026-10-27 02:29–03:03 (`[156115]`–`[156138]`):**
   - Print de `Jogos Instalados` (`[156115]`): lista 8 jogos no HD, incluindo **duas versoes de GTA V** (`Assassin's Creed IV Black Flag PT`, `Batman Arkham City PT BR`, 2x `GTA V`, `Harry Potter & The Deathly Hall`, `LEGO Harry Potter`, `Minecraft (0.2)`, `Toy Story 3`).
   - Prints do Explorador de Arquivos (`[156129]`, `[156132]`, `[156134]`): `BADAVATAR (D:)\games\GTA V - 545408A7\00007000\79E465C5` (+ `.data`) e `BADAVATAR (D:)\Content\0000000000000000\545408A7\00000002\` com os 4 arquivos `545408A700000000` a `545408A700000003`.
   - Mesmo com os arquivos presentes no HD, o cliente informou em audio (`[156136]`): *"Jogos... Leves estão abrindo, mas pesados não. Red Dead Redemption eu instalei, não funcionou, eu tive que desinstalar e tentar de novo... nao está funcionando"* e confirmou a mensagem (`[156138]`): *"fatal interceptor crash"*.

## Evidência

- **Conversa (`Wpp_proccess`, sessao `268796283584649@lid`):** `[152871]`, `[152873]`, `[156115]`, `[156129]`, `[156132]`, `[156134]`, `[156136]`, `[156138]`.
- **Telemetria (`errors`):** `11367` (`2026-10-23T01:02:32`, `ElectronApp v2.12.110`, `Users\PNA-USER`). Nao ha captura de `crashlog.txt` desse cliente em `errors` (`badavatar-console-crash` so envia na proxima preparacao do dispositivo no Companion).
- **Codigo lido:**
  - `src/electron-app/infrastructure/readyToPlayConfiguration.ts::generateReadyToPlayLaunchIni`: o `launch.ini` gravado pela `v2.12.110` ja inclui `Dumpfile = Usb:\crashlog.txt` (desde `v2.12.68`), que registra excecoes interceptadas pelo `exchandler` do DashLaunch (`Fatal Crash Intercepted!`).
  - `src/electron-app/infrastructure/consoleCrashArtifacts.ts`: recolhe `crashlog.txt` da raiz e logs da Aurora apenas no inicio de um novo preparo em `prepareFixedBadAvatarDevice`.

## Hipóteses — nenhuma verificada

Sem o `crashlog.txt` da raiz do HD externo do cliente (ou logs da Aurora na epoca do crash), nao ha como provar a causa raiz:

1. **H1 — Corrupcao silenciosa/parcial no FAT32 do HD ou gravacao incompleta na `v2.12.110`:** o cliente ja havia enfrentado falhas na fila (`[153235]`) e possuia duas versoes de GTA V instaladas simultaneamente (`[156115]`); a `v2.12.110` era anterior a verificacao de volume sujo / `CHKDSK` da `v2.12.128` (`badavatar-fatal-crash-no-meio-do-jogo...`).
2. **H2 — Instabilidade de I/O ou do payload `badavatar-1.1` em HD externo mecanico durante streaming pesado:** jogos pesados (`GTA V`, `Red Dead Redemption`) fazem leitura continua intensa via USB, onde o payload `badavatar-1.1` / `UsbdSecPatch` ou alimentacao USB do HD externo pode falhar e disparar excecao interceptada pelo DashLaunch.
3. **H3 — Conflito de instalacao/versao no GTA V (`[156115]`):** presenca de duas entradas de GTA V no HD (`Jogos Instalados`), embora isso sozinho nao explique o mesmo `fatal interceptor crash` no `Red Dead Redemption` (`[156136]`).

## Escopo — o que NAO e este bug

- A falha de avatares cinzas ao trocar pendrive pelo HD na mesma sessao `#254`: ja registrada em `docs/bugs/no-ar/badavatar-hd-preparado-nao-dispara-com-avatares-cinzas-no-console-onde-o_2026-10-22T23-00/badavatar-hd-preparado-nao-dispara-com-avatares-cinzas-no-console-onde-o_2026-10-22T23-00.md` e tratada pela atualizacao `badavatar-1.3` (`badavatar-atualizar-pacote-para-versao-estavel-com-suporte-otimizado-a-hd-externo_2026-11-06T18-10.md`).
- A falha de `Set-Partition -MbrType 12` de 17/10 na mesma sessao `#254`: ja anexada a `docs/bugs/no-ar/badavatar-dispositivo-preparado-aparece-como-nao-formatado-no-xbox-360_2026-10-08T17-09/badavatar-dispositivo-preparado-aparece-como-nao-formatado-no-xbox-360_2026-10-08T17-09.md`.

## Tarefas propostas / Próximos passos

1. **Suporte (com o cliente):** pedir o arquivo `crashlog.txt` da raiz do HD externo (e o print de `Aurora/Data/Logs/`), alem de verificar se o problema persiste apos atualizar o Companion para `>= 2.12.128` (com `badavatar-1.3` + diagnostico `CHKDSK`).
2. Com o `crashlog.txt` em maos, identificar modulo/endereco da excecao e atualizar este doc com a causa raiz.

## Critérios para fechar

- [ ] `crashlog.txt` coletado ou reproducao obtida em versao `>= 2.12.128` (`badavatar-1.3`)
- [ ] Causa raiz isolada e corrigida (se defeito do app/payload) ou descartada com prova

## Planejamento (pipeline 20261214-1244, 2026-12-14)

**Veredito:** bloqueado — zero tasks: o crash acontece no console (DashLaunch `exchandler` durante o jogo), so o console ou o `crashlog.txt` do HD do cliente provam a causa, e nao ha console de teste nem o dump; destrava com o `crashlog.txt` da raiz do HD (ou reproducao do cliente numa versao `>= 2.12.128` com `badavatar-1.3`).
**Complexidade:** alta — crash em runtime no console, causa nao isolada (criterio de `docs/bugs/aberto/README.md`: nenhuma faixa cobre "so o console reproduz"; manual: isso e `bloqueado`).
**Severidade:** alto — jogos pesados (GTA V, Red Dead Redemption) nao abrem no HD externo do cliente; jogos leves abrem (subconjunto, sem contorno conhecido).
**fecha_por:** `dono` — nem esta maquina (sem console) nem uma medida do app (o crash nao passa pelo Companion) provam a correcao.
**Arquivos a alterar (reserva da onda):** nenhum.

### Causa raiz (simbolos abertos)

Nao isolada. O que o codigo do app faz, aberto nesta sessao (worktree em `3f8c9e0e`):

- `src/electron-app/infrastructure/readyToPlayConfiguration.ts::generateReadyToPlayLaunchIni` — escreve o `launch.ini` com `Default = Usb:\Aurora\default.xex`, `Dumpfile = Usb:\crashlog.txt`, `noupdater`, `liveblock`, `livestrong = false`, `contpatch`, `xblapatch`, `licpatch`. **Nao carrega nenhum `plugin1..5`**: a causa classica de "fatal crash" em jogo pesado no RGH (plugin residente comendo memoria, ex. xbdm/JRPC) nao vem do app. Nada no `launch.ini` muda por tamanho de jogo.
- `src/electron-app/infrastructure/consoleCrashArtifacts.ts::collectConsoleCrashArtifacts` — le `crashlog.txt` da raiz e `Aurora/Data/Logs` so de dispositivo preparado por este app; em erro de leitura poe o caminho em `unreadable` e segue (nunca lanca ao chamador).
- Unico call-site: `src/electron-app/services/fixedBadAvatarPreparationService.ts::reportConsoleCrashArtifacts` (linha ~292), dentro de `prepareFixedBadAvatarDevice`; envia `badavatar-console-crash` a telemetria; em erro so registra `BADAVATAR_CRASH` no log e devolve 0. Ou seja: o dump so chega quando o cliente PREPARA o dispositivo de novo — o cliente do `#254` so abriu "Jogos Instalados" (`[156115]`), entao o dump (se existiu) nunca chegou. Registrado como achado lateral (abaixo).

### Provas (comando literal -> resultado)

- `grep -n "plugin\|Plugin\|exchandler\|Dumpfile" src/electron-app/infrastructure/readyToPlayConfiguration.ts` -> so a linha `Dumpfile = Usb:\\crashlog.txt` (nenhum plugin, nenhum ajuste de `exchandler`).
- `grep -rn "consoleCrashArtifacts\|collectConsoleCrash\|badavatar-console-crash" src/electron-app --include=*.ts` (fora do proprio arquivo) -> so `services/fixedBadAvatarPreparationService.ts:6,8,292,300` e um comentario em `services/preparedDeviceState.ts:25`.
- O doc ja registra: nenhum `badavatar-console-crash` deste cliente na telemetria `errors`; versao provada `v2.12.110` (erro `11367`).

### Hipoteses descartadas (e por que)

- **Plugin do `launch.ini` gerado pelo app consumindo memoria em jogo pesado** — descartada: `generateReadyToPlayLaunchIni` nao escreve `plugin*` (prova acima).
- **H3 (duas entradas de GTA V)** — nao explica sozinha: o Red Dead Redemption (jogo de 1 disco) tem o mesmo sintoma (`[156136]`).
- H1 (FAT32 sujo/gravacao parcial na `v2.12.110`) e H2 (I/O/alimentacao do HD mecanico ou payload `badavatar-1.1` sob leitura pesada) **seguem abertas**: as duas so se distinguem pelo `crashlog.txt` (modulo/endereco da excecao) ou pelo `chkdsk` do HD do cliente; nenhuma reproduz nesta maquina (sem console, sem o HD).

### Tarefas

Nenhuma (`bloqueado`). O que destrava, e quem faz:
1. **Suporte/dono (com o cliente do `#254`):** pedir o `crashlog.txt` da raiz do HD e o print de `Aurora/Data/Logs/`, ANTES de qualquer novo preparo/reparo; e confirmar se o crash persiste apos atualizar para `>= 2.12.128` (`badavatar-1.3`, diagnostico `CHKDSK`). Se o cliente preparar o HD de novo numa versao atual, o `crashlog.txt` sobe sozinho como `badavatar-console-crash` (procurar pela conta/maquina dele em `errors`).
2. Com o dump: identificar modulo/endereco, reabrir este bug para planning com a causa e o teste.

Achado lateral registrado (fora desta execucao): `docs/bugs/aberto/badavatar-crashlog-do-console-so-e-coletado-no-proximo-preparo_2026-12-14T13-00/` — coletar o `crashlog.txt` tambem quando o dispositivo preparado e aberto em "Jogos Instalados", o que teria trazido o dump deste caso sem depender do cliente.

### Plano de teste

- **Offline (sem slot):** nada a provar: nao ha codigo a mudar.
- **T2 reproducao como o usuario:** so no console Xbox 360 com HD externo preparado, abrindo GTA V / Red Dead Redemption pela Aurora; sinal: banner `Fatal Crash Intercepted!` e `crashlog.txt` na raiz do HD. Sem console de teste (manual, secao Teste) -> fica para o cliente.
- **Controle positivo:** nao ha (sem console).
- **T3 regressao direcionada:** nao se aplica (nenhuma mudanca).

### Sessoes seguintes

- Nenhuma nesta execucao (zero tasks).

## Evidencia adicional — chamado #605 (triagem 2026-12-15, sessao `168956245577937@lid`): inconclusiva, mas o cliente pode mandar o `crashlog.txt`

Problema: #72

- **Cenario:** Xbox 360 LT, BadAvatar `badavatar-1.3.zip` preparado **so pelo celular** (sem Companion; conta 3545 sem
  erro de telemetria), jogos no **pendrive** (nao HD externo) copiados pelo cabo OTG.
- `[240430]` 2026-12-15 01:53 UTC: *"O que quer dizer fatal crush intercepted ?Entrei no jogo mas ele sempre sai
  sozinho"*; `[240440]`: *"GTA v"*; `[240448]`: *"Pendrive"*.
- **Por que nao prova nada para este doc:** o print `[240917]`/`[241399]` mostra a pasta da ZTM completa
  (`Grand.Theft.Auto.5...`) copiada inteira para `games`: `common`, `Disc2`, `sfx`, `audio_rel.rpf`, `common.rpf`,
  `default.xex`, `nxeart`, `xbox360a.rpf`, `xbox360b.rpf`. Pelo layout medido em
  `docs/bugs/no-ar/catalogo-gta5-hf-incompleto-sem-disco-instalacao-trava-boot_2026-09-26T01-05/` (secao "O que o
  arquivo real contem"), os 4 pacotes do Disco 1 estao em `Disc2/content/0000000000000000/545408A7/00000002/`, e nao em
  `Content/` da raiz. Havia outra falha ativa (instalacao obrigatoria fora do lugar): pela regra de nao validar hipotese
  com outra falha ativa, o caso fica **inconclusivo** e o doc fica onde esta.
- **O que destrava:** o mesmo cliente tem um segundo jogo pesado que fecha (Far Cry 4, doc novo
  [[badavatar-far-cry-4-abre-fica-em-tela-preta-e-volta-a-aurora-com-impossivel-ler-o-jogo-no-pendrive-lt_2026-12-15T12-30]])
  e o `launch.ini` do pacote grava `Usb:\crashlog.txt`. Pedir a ele o `crashlog.txt` da raiz do pendrive pelo
  ZArchiver; depois de mover os pacotes do GTA V para `Content/`, um "fatal crash" que continue vale como evidencia aqui.

## Reaberto 2026-12-16 — chamado #611 (sessão `168956245577937@lid`): o Disco 1 está certo e o GTA V continua fechando

Cumpre o critério escrito no topo ("reabrir com relato na versão atual") e o da evidência do #605 ("depois de mover os
pacotes para `Content/`, um fatal crash que continue vale como evidência aqui"). Horários em UTC; as fotos foram abertas
uma a uma (a descrição automática de `[243298]` e `[243299]` veio vazia, então o agente não as viu).

| Conferido | Prova |
|---|---|
| Os 4 pacotes estão em `Usb0\Content\0000000000000000\545408A7\00000002\`: `545408A700000000` a `...03`, com 2.0, 2.0, 2.0 e 1.7 GB | `[243297]`, `[243298]`, `[243299]` (2026-12-17 00:21); tamanhos compatíveis com os medidos (2.146.643.968, 2.147.262.464, 2.146.807.808 e 1.817.518.080 B) no arredondamento da tela |
| O painel é `2.0.17559.0` | `[243265]` (legível na foto); o agente disse o contrário, ver "Escopo" |
| Pacote atual: o `launch.ini` tem `contpatch`, `xblapatch`, `licpatch` = true e `Dumpfile = Usb:\crashlog.txt` | `badavatar-1.3.zip` publicado (Last-Modified 2026-12-04, marcador `ready-to-play-v7`), lido por HTTP Range; o cliente baixou em 2026-12-13 |
| O crash continua | `[243324]` 00:25: *"Acontece a mesma coisa, fatal crash intercepted"* |

Mudou também a release: depois do #605 ele baixou **fora do nosso catálogo** a `GTA V XEX PTBR - TokyoGames`
(`[240924]`, `[241808]`, `[241820]`), com as pastas `disc2` e `GTA V DISCO 1 INSTALAÇÃO`. O crash de agora pode ser dela,
e não da ZTM. O conteúdo dessa release nunca foi medido.

### Hipóteses descartadas

- **Disco 1 ausente ou no lugar errado:** descartada pelas fotos acima. Era a outra falha ativa que deixava o #605 inconclusivo.
- **Painel fora da 17559:** descartada pela foto `[243265]`.
- **`launch.ini` sem `contpatch`/`licpatch` no pacote do celular:** descartada pela leitura do `.zip`.

### Hipóteses em aberto, nenhuma verificada (na ordem em que custa menos testar)

1. **H4 — Disco 2 incompleto ou corrompido no pendrive.** É a única parte que nunca foi fotografada: só há o *"Tá sim"* de
   `[243316]`. Os dois discos somam ~16,4 GB (Disco 1 = 8.258.232.320 B; jogável da ZTM = 8,15 GB), logo **não cabem** num
   pendrive de 16 GB, capacidade que o cliente citou em `[236152]`; a capacidade real não foi confirmada. A cópia foi por
   FTP e OTG, sem conferência. A favor: no mesmo pendrive, o Far Cry 4 fecha com a caixa do console "Impossível ler o disco"
   (ver [[badavatar-far-cry-4-abre-fica-em-tela-preta-e-volta-a-aurora-com-impossivel-ler-o-jogo-no-pendrive-lt_2026-12-15T12-30]]).
2. **H5 — a Aurora abre a cópia errada.** Pode haver mais de um GTA V na lista: a ZTM antiga, com o instalador em `Disc2/`
   (tem `default.xex` próprio), a release TokyoGames e, talvez, uma cópia parcial em `Hdd1` (`[242799]`).
3. **H1/H2** (FAT32 sujo; leitura USB sob carga) seguem como estavam. H2 ganha um caso em **pendrive**: deixa de ser só HD externo.

### O que pedir ao cliente (uma mensagem só)

1. `crashlog.txt` da raiz do pendrive. É o que identifica o módulo e o endereço da exceção.
2. Foto, no gerenciador da Aurora, da pasta do GTA V em `games` com os tamanhos. Referência da ZTM (print `[240917]`):
   `default.xex` 25,39 MB, `common.rpf` 12,31 MB, `audio_rel.rpf` 2,96 MB, `xbox360a.rpf` 678,87 MB, `xbox360b.rpf` 1,33 GB;
   em `sfx/`, 4 itens, entre eles `audio_misc.rpf` 2,76 GB, `audio_radio.rpf` 1,39 GB e `audio_music.rpf` 1,14 GB. A release TokyoGames pode
   ter outros tamanhos.
3. Capacidade do pendrive, espaço livre, e quantos GTA V aparecem na Aurora.

### Recorrência geral do GTA V

`Wpp_proccess`, mensagens de cliente com "gta v/5" (256 mensagens, 110 clientes, todos os produtos): **nenhuma** confirma o
jogo rodando em console com BadAvatar. Ausência de relato não prova que não roda, mas o boot no console, pendente desde
28/09 em [[catalogo-gta5-hf-incompleto-sem-disco-instalacao-trava-boot_2026-09-26T01-05]], nunca foi provado. Um teste num
console real com a saída do Companion separa "arquivo do cliente" de "GTA V não roda nesse ambiente".

### Escopo

O agente afirmou que o painel estava errado (`[243262]`, `[243327]`) e mandou atualizar o console. Isso é do DSG:
`docs/modules/chatbot-whatsapp/areas/prompt-kb/bugs/2026-11-22-agente-xbox360-conclui-dashboard-fora-da-17559-sem-ler-o-numero-e-manda-formatar-o-pendrive-com-os-jogos.md`.

## Planejamento (pipeline 20261218-1325, 2026-12-18)

**Veredito:** bloqueado — zero tasks: a reabertura do #611 trouxe um caso novo, mas a causa continua sem prova e nada nesta maquina reproduz o crash (falta console e o `crashlog.txt`). Destrava com o `crashlog.txt` da raiz do pendrive do cliente do #611 (ou de qualquer cliente com GTA V), ou com um teste do GTA V num console real.
**Complexidade:** alta — crash em runtime no console, causa nao isolada; o manual classifica "so reproduz no console" como `bloqueado`.
**Severidade:** alto — GTA V (e, no #254, Red Dead Redemption) fecha no meio do jogo, sem contorno conhecido; jogos leves abrem.
**fecha_por:** `dono` (mantido; o roteiro nao troca um `fecha_por` existente).
**Arquivos a alterar (reserva da onda):** nenhum.

### Causa raiz (simbolos abertos nesta sessao, worktree em `22baf7f9`)

Nao isolada. O que mudou desde o planning de 2026-12-14:

- `src/electron-app/services/fixedBadAvatarPreparationService.ts::reportConsoleCrashesOnConnectedDevice` — novo desde a 2.12.151 (achado lateral `badavatar-crashlog-do-console-so-e-coletado-no-proximo-preparo_2026-12-14T13-00`, hoje em `bloqueado/`): le o dispositivo com `collectConsoleCrashArtifacts` e reporta `badavatar-console-crash` so com registro de falha ainda nao enviado; em erro registra uma vez no log e devolve sem lancar. Call-site provado: `src/electron-app/services/localGameScannerService.ts::scanUsbAndLocalGames` (linha ~801, `void reportConsoleCrashesOnConnectedDevice(drive.rootPath)`), que roda a cada varredura de jogos instalados.
- Consequencia para o #611: o dump so chega se o cliente ligar o pendrive num PC com o Companion aberto. O cliente do #611 preparou tudo **pelo celular, sem Companion** (secao "Evidencia adicional — chamado #605"), entao nenhum caminho do app traz o dump dele: so o suporte pode pedir o arquivo.
- `src/electron-app/infrastructure/readyToPlayConfiguration.ts::generateReadyToPlayLaunchIni` (versao `8`) — continua sem `plugin*`, com `Dumpfile = Usb:\crashlog.txt` (linha 21). O pacote publicado que o cliente usou ja foi lido na reabertura (`contpatch`/`xblapatch`/`licpatch` = true).
- O jogo que crasha no #611 e uma release **fora do catalogo** (`GTA V XEX PTBR - TokyoGames`), copiada por FTP/OTG, sem o Companion: nenhum codigo deste repo gravou os arquivos.

### Provas (comando literal -> resultado)

- `grep -rn "consoleCrashArtifacts\|collectConsoleCrash\|badavatar-console-crash\|crashlog" src/electron-app --include=*.ts` -> chamadores `fixedBadAvatarPreparationService.ts:294` (preparo) e `:386` (dispositivo ligado), este chamado por `localGameScannerService.ts:801`.
- `grep -n "plugin\|Dumpfile\|exchandler" src/electron-app/infrastructure/readyToPlayConfiguration.ts` -> so `Dumpfile = Usb:\\crashlog.txt` (linha 21); nenhum plugin.
- `grep -n crashlog CHANGELOG.md` -> linha 43: a coleta ao ligar o dispositivo entrou na 2.12.151.

### Hipoteses descartadas (e por que)

- **Codigo do app gravou os arquivos do GTA V do #611:** descartada — release de fora do catalogo, copiada a mao pelo celular.
- **`launch.ini` gerado pelo app carrega plugin que come memoria em jogo pesado:** descartada de novo (grep acima).
- **"O dump existe mas o app nao o coleta":** resolvido para quem usa o Companion (2.12.151); nao se aplica ao #611 (sem Companion).
- H1, H2, H4 e H5 (secao "Reaberto 2026-12-16") seguem abertas: so o `crashlog.txt`, fotos do pendrive ou um console real as separam; nenhuma tem cenario que esta maquina reproduza.

### Tarefas

Nenhuma (`bloqueado`). O que destrava, e quem faz:
1. **Suporte/dono:** mandar ao cliente do #611 a mensagem unica da secao "O que pedir ao cliente" (`crashlog.txt` pelo ZArchiver, foto da pasta do GTA V com os tamanhos, capacidade/espaco livre e quantos GTA V a Aurora lista).
2. **Dono:** procurar `badavatar-console-crash` em `errors` desde a 2.12.151 com GTA V/Red Dead; qualquer dump de jogo pesado serve de evidencia aqui.
3. **Dono (opcional, decisivo):** teste do GTA V da saida do Companion num console real com BadAvatar (pendente desde [[catalogo-gta5-hf-incompleto-sem-disco-instalacao-trava-boot_2026-09-26T01-05]]).
4. Com o dump ou o teste: reabrir para planning com modulo/endereco da excecao.

### Plano de teste

- **Offline (sem slot):** nada a provar: nao ha codigo a mudar.
- **T2 reproducao como o usuario:** so no console Xbox 360 com BadAvatar, abrindo GTA V pela Aurora; sinal: banner `Fatal Crash Intercepted!` e `crashlog.txt` na raiz. Sem console de teste (manual, secao Teste).
- **Controle positivo:** nao ha (sem console).
- **T3 regressao direcionada:** nao se aplica.

### Sessoes seguintes

- Nenhuma nesta execucao (zero tasks).

## Análise binária e mitigação preventiva aplicada — 2026-12-21 (`v2.12.159`, `ready-to-play-v9`)

**Status:** mitigação preventiva + reforço de coleta implementados e testados offline; movido para `implementado/` a pedido do dono em 2026-12-21 (`v2.12.159`, `ready-to-play-v9`) — caso o erro volte em versão `>= 2.12.159` (ou chegue `crashlog.txt`), reabrir com a evidência.

### Novo achado comprovado no binário da Aurora (`Aurora/default.xex` 0.7b Rev1655)

Os dois planejamentos anteriores (2026-12-14 e 2026-12-18) descartaram conflito de plugin residente checando apenas `plugin1..5` no `launch.ini`. A decifração e inspeção direta de `src/electron-app/assets/badavatar-1.3/Aurora/default.xex` (base `0x82000000`) provou que **a própria Aurora carrega um plugin de sistema residente em todo boot**:

- **`0x823B7B48` (`r25 = 0x8213E1E4 = "1"`) → `0x823B9074`:** `PluginLoadAtBoot` é registrado em `Config.SystemSettings` com valor padrão **`"1"`** (assim como `PluginLiNK` em `0x823B90D0`, `PluginHUDRSS` em `0x823B912C` e `PluginScreenCapture` em `0x823B9188`).
- **`0x8238045C` → `0x822C2258` → `0x82388B50` → `0x8238A5D4`:** no boot (`r4 = 1`), a Aurora consulta `PluginLoadAtBoot` e, quando igual a `1`, carrega **`game:\Plugins\Nova.xex`** (`245.760 B`, `ImageBase = 0x91A00000`, `EntryPoint = 0x91A70170`) como DLL de sistema residente — confirmado também no `Aurora/Data/Logs/debug.log` empacotado (`Module Loaded: Nova.xex`).
- **Independência de recursos essenciais:** quando `PluginLoadAtBoot == "0"` e `r27 == 1` (boot), `0x822C2330` (`bne cr6, 0x822C2340`) pula `LoadNova` (`0x82388B50`). O servidor FTP (`FtpDll.xex`, módulo `2` em `0x8238048C`), o carregamento de capas, os bancos SQLite, os scripts Lua do Companion e o carregamento manual do Nova em **Settings > Modules > Nova** (`r27 == 0`) permanecem intactos.
- **Relevância (H6):** o `Nova.xex` permanece residente em `0x91A00000` durante a execução de todos os jogos (HUD/MiniBlades, captura de tela, LiNK, WebUI) e é causa conhecida de `Fatal Crash Intercepted` em jogos pesados (`GTA V`, `Red Dead Redemption`, `Assassin's Creed`). Continua classificada como hipótese (H6) até haver confirmação em console real ou `crashlog.txt`.

### Alterações aplicadas (`v2.12.159`)

1. **`src/electron-app/infrastructure/readyToPlayConfiguration.ts` (`READY_TO_PLAY_CONFIGURATION_VERSION` `"8"` → `"9"`):**
   - Adicionada `ensureNovaPluginAutoLoadDisabled()` no hook `XboxCompanionReady.lua`: lê `PluginLoadAtBoot` em `SystemSettings`; se já estiver em `'0'`, não altera nada; se estiver diferente de `'0'`, executa `UPDATE SystemSettings SET Value = '0' WHERE Name = 'PluginLoadAtBoot';` (preservando `Id`); se a linha não existir (banco virgem, onde o padrão binário é `'1'`), executa `INSERT OR REPLACE INTO SystemSettings (Name, Value) VALUES ('PluginLoadAtBoot', '0');`.
   - Usa o mesmo `restartOnce` protegido por `.xbox-downloader/ready-to-play-v9.restart` (zero laço se a escrita não persistir; no 1º boot combina com o cadastro de caminhos em um único reinício, antes do carregamento do `Nova.xex`).
2. **`src/electron-app/services/preparedDeviceCopy.ts` (`OUTDATED_CONFIGURATION_NOTICE`):**
   - Aviso de configuração antiga atualizado em linguagem leiga (sem jargão técnico) para mencionar também jogos pesados que fecham sozinhos, orientando a atualização sem formatar.
3. **`src/electron-app/services/localGameScannerService.ts` (`scanUsbAndLocalGames`, passo 2):**
   - Passa a chamar `reportConsoleCrashesOnConnectedDevice(r)` (fire-and-forget, guardado pelo marcador `.xbox-downloader/ready-to-play-v*.marker` e recusa de links/junctions) também nos volumes com pastas Xbox descobertos pelo fallback de letras do Windows (`D:\`–`Z:\`), fechando a lacuna caso um HD externo escape da enumeração USB do passo 1.
4. **Testes e documentação:**
   - `src/electron-app/tests/unit/readyToPlayConfiguration.test.cjs`: execução real em Lua (`fengari` + `sql.js`) + verificação de sintaxe Lua 5.1 (`luaparse`) cobrindo banco virgem, atualização de `'1'` → `'0'` preservando `Id`, proteção anti-laço, falhas SQL e pendrive não identificado.
   - `src/electron-app/tests/unit/preparedDeviceCopy.test.cjs`: validação do aviso sem jargão técnico.
   - `src/electron-app/tests/unit/consoleCrashReportOnConnect.test.cjs`: validação da coleta de `crashlog.txt` no passo 2 de fallback.
   - Atualizados `docs/READY-TO-PLAY-AURORA.md`, `AGENTS.md`, `CHANGELOG.md` e versão `2.12.159` nos 4 locais obrigatórios.

### O que ainda falta para fechar (`concluido/`)

- [ ] Publicar `v2.12.159` e (para o caminho do celular, #611) remontar e republicar o `badavatar-1.3.zip` com `ready-to-play-v9`.
- [ ] Testar `GTA V` / `Red Dead Redemption` em console Xbox 360 físico com pendrive/HD preparado na `v2.12.159` (`ready-to-play-v9`), ou analisar o `crashlog.txt` real caso o crash ainda aconteça (separando H1, H2, H4, H5 e H6).
