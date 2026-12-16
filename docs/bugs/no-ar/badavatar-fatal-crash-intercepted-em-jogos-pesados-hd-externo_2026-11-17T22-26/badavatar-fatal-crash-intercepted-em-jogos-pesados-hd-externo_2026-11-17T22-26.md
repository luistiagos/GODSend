---
fecha_por: dono
movido_por: Luis Tiago - 2026-12-16 - "sobre estes bloqueados vamos colocar como corrigido, pois todas dependem de testes do cliente"
---
# Bug: Jogos pesados (`GTA V`, `Red Dead Redemption`) fecham com `"fatal interceptor crash"` em HD externo preparado no BadAvatar (jogos leves abrem)

> **2026-12-16 — em `no-ar/` por decisão do dono** (problema #72 marcado como `corrigido`; só o cliente consegue testar). Só o diagnóstico mudou: desde a 2.12.151 o app envia o crashlog.txt. A causa não está provada. Reabrir com o crashlog.txt ou com relato na versão atual.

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
