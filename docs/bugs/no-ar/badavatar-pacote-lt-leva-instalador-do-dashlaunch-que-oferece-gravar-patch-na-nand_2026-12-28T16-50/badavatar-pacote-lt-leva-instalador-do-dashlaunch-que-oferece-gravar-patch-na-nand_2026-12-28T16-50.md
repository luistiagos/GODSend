---
fecha_por: dono
movido_por: agente - 2026-12-31 - "publicado/2.12.168 contem o fix (e4126c05); falta confirmar em console LT real"
versao_minima: 2.12.168
---
# Bug: o pendrive para Xbox bloqueado/LT leva o instalador do DashLaunch, que oferece atualizar patches do kernel e pode inutilizar o console

## Status

- **Corrigido em:** 2026-12-28 (`v2.12.168`, commit `e4126c05`; verificação adicional sem console em `9e83718a`; publicado em `publicado/2.12.168`, `publicado/2.12.170` e `publicado/2.12.171`, além do ZIP móvel `badavatar-1.3.zip` e pacotes Xploid limpos em 2026-12-29).
- **Onde:** `src/electron-app/assets/badavatar-1.3.manifest.json`, `src/electron-app/infrastructure/bundledDashLaunch.ts::removeBundledDashLaunch`, `src/electron-app/services/fixedBadAvatarPreparationService.ts`, `src/electron-app/services/localGameScannerService.ts`, `src/electron-app/scripts/update-fixed-payload.js::isDashLaunchInstallerPath`.
- **Evidência:** registrada nas seções "Implementado 2026-12-28", "App 2.12.168 publicado em 2026-12-29" e "Prova sem console de que os retirados nao fazem falta (2026-12-29)" abaixo (`bundledDashLaunch.test.cjs`, `fixedPayloadUpdate.test.cjs`, `foreignConsoleState.test.cjs`, `localGameScannerService.test.cjs` e suíte completa).
- **Falta para `concluido/`:** confirmação do dono em console LT real com o pendrive novo (boot até a Aurora, abertura de jogos e ausência do DashLaunch).

- **Detectado em:** 2026-12-28 16:50 (chamado #683, sessao `67045043515417@lid`)
- **Origem:** conversa de suporte + `src/electron-app/services/fixedBadAvatarPreparationService.ts` + readme do pacote
- **Problema:** #113
- **Classe:** risco de dano ao console
- **Severidade:** P0 (crash de console / travamento no boot)
- **Complexidade:** baixa para tirar do pacote; media para limpar as midias ja preparadas
- **Reincidencia:** primeira vez

## Sintoma, na ordem que o cliente viveu
Xbox 360 LT funcionando com a Aurora (FIFA 18 aberto). O cliente atualizou "a patch" pela Aurora, a tela ficou preta e o console
nao deu mais imagem: liga verde e, uns 27 segundos depois, fica vermelho. Codigo informado por ele: 0022.

## Evidencia
- `[259608]` "Atualizei a patch agora game tá com a luz vermelha"; `[259665]` "Foi da aurora mesmo"
- `[259673]` "Estava funcionando certinho aí fui atualizar essa patch pela autora lasco tudo"; `[259674]` foto do FIFA 18
- `[260013]` "E LT"; `[260015]` "Ela fica verde quando liga é uns 27 segundos fica vermelha"; `[260025]` "0022"
- `[260029]` "Atualizou e depois fico tela preta e não deu mais imagem"
- `[260019]` "Não lembro", ao ser perguntado sobre o nome da patch.

## Causa no pacote (provada)
- `assets/badavatar-1.3.manifest.json:966` lista `apps/dash_launch_v3.21/Installer/default.xex`.
- `fixedBadAvatarPreparationService.ts:1092`: so `isRghOnly` filtra a copia para `Aurora/`; o modo bloqueado/LT copia todo o `manifest.files`, menos estado de outro console.
- Readme do proprio DashLaunch, secao Installation: exige "the required hacked kernel version installed on the console" e avisa que
  "The installer will prompt you if it needs to update the kernel/hv patches". Console LT com BadAvatar nao tem kernel modificado na NAND.
- A Aurora mostra o app no carrossel (`auroraLibraryService.ts:251`; guia do agente `xbox360_badavatar.md:83`).
- A regra do projeto ja proibia: `docs/PLANEJAMENTO.md:80` e `docs/IMPLEMENTACAO-E-PENDENCIAS.md:101-103`.

## Ligacao com o caso #683 — hipotese forte, nao provada
O cliente nao disse que abriu o DashLaunch. Falta ele reconhecer o nome ou a tela, e confirmar que usou o nosso pendrive.
Resumo de busca na web (paginas nao abertas, deram 403): a ConsoleMods diz que Install/Uninstall inutiliza consoles com NAND original
via BadUpdate, e que 0022 e falha de comunicacao da CPU na partida, sem apontar a NAND como causa unica.
Fork lido: https://github.com/951261/dashLaunch-for-BadUpdate removeu a escrita na NAND "to prevent bricking the console".

Outro caso a conferir: `87926620835991@lid`, `[191802]`, 2026-11-20, "O Xbox deu luz vermelha depois que eu entrei no aurora".
Nao cita patch nem DashLaunch.

## Escopo — o que NAO e este bug
- O guia do agente trata o DashLaunch no carrossel como normal e nao avisa do risco: correcao no `digitalstoregamesproject`.
- Os pacotes antigos do Drive tambem trazem DashLaunch: conferir a parte.

## Tarefas propostas
1. Tirar `apps/dash_launch_v3.21/` do pacote e do manifesto (e do `badavatar-1.3.zip` publicado). Antes, confirmar que nenhum fluxo o usa.
   Teste: nenhum arquivo do manifesto casa com `dash_launch`.
2. No preparo ou ao detectar midia ja preparada, remover a pasta antiga. Teste: midia com a pasta sai sem ela, com jogos e saves intactos.
3. Avisar quem ja preparou pendrive em modo bloqueado/LT para nao abrir o DashLaunch (decisao do dono).

## Evidencia 2026-12-28 - chamado #679: o agente mandou um cliente LT abrir o DashLaunch
Sessao `182029454962895@lid`, conta 3355, Xbox 360 LT com o pendrive preparado no PC em 2026-12-26. Para testar uma tela de senha, o robo
pediu "abrir o XeXMenu ou o DashLaunch" (`[258581]`) e insistiu duas vezes: "Aperta A pra abrir o DashLaunch" (`[258584]`, `[258587]`). O
print seguinte mostra o DashLaunch V3.21 (601) aberto, com o item "Programa de Configuracao" na lista (`[258588]`). O cliente apertou B e
voltou para a Aurora: **nao houve dano**, o console seguiu funcionando.

Desde a mensagem 225000, e a unica sessao em que o robo manda abrir o programa; em outras 5 ele so o descreve como item do pacote. A
retirada do pacote elimina o risco nos pendrives novos; para os que ja estao na rua, falta o guia do agente dizer para nao abri-lo. Virou
linha em `casos-candidatos-pos-venda.md` do `digitalstoregamesproject`.

## Adendo 2026-12-28 (2a medicao): ha DUAS copias, e a que o cliente ve e a de Content

- `Content/0000000000000000/10102001/00007000/DashLaunch 3.21` (pacote LIVE, 3.321.856 bytes, titulo "DashLaunch 3.21")
  contem o instalador inteiro: 415 de 415 blocos de 4 KB de `apps/dash_launch_v3.21/Installer/default.xex` estao nele.
- A Aurora do pendrive varre `\Content\0000000000000000` (`infrastructure/readyToPlayConfiguration.ts:58-61`). Por isso
  o DashLaunch aparece no carrossel ao lado dos jogos, e tambem em Meus Jogos. `\apps` nao e varrida.
- `foreignConsoleState.ts::FOREIGN_CONSOLE_STATE_PATTERNS` nao cobre nenhuma das duas copias.
- O zip publicado (`XBOX360Companion/badavatar-1.3.zip`, Last-Modified 2026-12-21) tem as duas, listado por HTTP Range.
- **Correcao precisa tirar as duas copias**, do pacote de PC, do zip e dos pendrives ja preparados.
- Agente: em 26/12 o bot mandou um cliente abrir o DashLaunch como teste (`Wpp_proccess` 258581, 258584, 258587; a tela
  abriu em 258588 e ele foi orientado a sair com B). Em 23/09 e 07/10 disse para nao apagar, "fazem parte da ativacao"
  (119579, 119582, 134173).
- Guia do site: nenhuma mencao a DashLaunch em `emuladores.github.io` nem nas 8 legendas .srt de `guias/xbox360/videos`.
  7 videos nao tem legenda e nao foram assistidos.
- Continua sem prova que foi isto no chamado #683: o cliente nao disse o nome do programa.

## Analise da correcao 2026-12-28 (antes de editar o codigo; pedida pelo dono)

### Simbolos abertos
- `services/fixedBadAvatarPreparationService.ts::runFixedPreparation`: exige que os arquivos do pacote sejam exatamente os do
  manifesto; copia tudo no modo bloqueado/LT; `quarantineForeignConsoleState` so olha arquivos que ainda estao no manifesto.
  O id da transacao deriva de `bundleSha256`: manifesto novo = transacao nova.
- `infrastructure/foreignConsoleState.ts::matchesBundle` (tamanho + SHA-256; ENOENT = `false`; link = erro) e `checkedPath`.
- `services/localGameScannerService.ts::scanUsbAndLocalGames`: roda com o pendrive ligado e pula a unidade em preparo. E o
  ponto que alcanca quem nao prepara de novo.
- `scripts/build-badavatar-mobile-zip.js`: monta o zip do celular pelo manifesto; limpar o manifesto limpa o zip.
- `scripts/update-fixed-payload.js::validateSourceStructure`: entrada de pacote novo; hoje aceitaria o instalador de volta.

### Medicoes
- Manifestos 1.1 (`d4db121b`) e 1.3 (`900e9394`): os 11 arquivos do DashLaunch tem o mesmo tamanho e SHA-256 nos dois. Uma
  lista fixa reconhece qualquer pendrive ja feito pelo app.
- Todos os XEX do pacote foram descriptografados e descomprimidos, inclusive os de dentro dos pacotes STFS (excecao: 4 `.xexp`
  da atualizacao da Netflix, que sao deltas, e o jogo SVOD da Netflix). Busca por textos de instalar/patch/NAND:
  - so `apps/dash_launch_v3.21/Installer/default.xex` (e a copia em `Content/.../10102001`) tem instalar/desinstalar e aplicar
    patches ("Do you want to update?", `Game:\%d\patches_%s.bin`, `\Device\Flash\launch.xex`);
  - `XellLaunch/default.xex` (mesma pasta) e o unico que cita `xell-2f.bin`.

### O que NAO pode sair
- `BadUpdatePayload/default.xex` (XeUnshackle) carrega o nucleo `launch.xex` **em memoria** e usa `lhelper.xex` na raiz; esse
  nucleo le o `launch.ini` e abre a Aurora. Tirar `lhelper.xex`/`launch.ini` quebra o pendrive. Nao sao o instalador.

### Hipoteses descartadas
- Usar `FOREIGN_CONSOLE_STATE_PATTERNS`: so moveria para `.xbox-downloader/quarantine`, deixando o instalador no pendrive, e
  dependeria de ele continuar no manifesto. Descartada: os arquivos sao apagados.
- Apagar por nome de pasta: poderia levar um DashLaunch do proprio cliente. Descartada: so sai copia byte a byte.
- Limpar pendrive so de RGH: o app nunca gravou o DashLaunch nesse modo, e em RGH ele e ferramenta legitima. Fica fora.

### Tasks
1. Tirar os 11 arquivos de `assets/badavatar-1.3` e regerar manifesto/indice. Teste: nenhum caminho do manifesto e do instalador.
2. `infrastructure/bundledDashLaunch.ts`: apaga as copias byte a byte, so em pendrive com `BadUpdatePayload/default.xex`. Chamado
   no preparo bloqueado/LT e na varredura do pendrive ligado. Teste: some o instalador, ficam jogos, saves, `launch.ini`,
   `lhelper.xex` e um DashLaunch diferente do nosso.
3. `update-fixed-payload.js` recusa pacote novo com o instalador. Teste: origem com qualquer das duas copias e recusada.
4. Regerar `dist/badavatar-1.3.zip` e conferir o conteudo. Publicar e decisao do dono.

## Implementado 2026-12-28 (2.12.168; sem commit e sem publicacao)
- Task 1: pacote 644 -> 633 arquivos; so os 11 do instalador sairam, nenhum outro mudou.
- Task 2: `infrastructure/bundledDashLaunch.ts`, chamado no preparo bloqueado/LT e em `scanUsbAndLocalGames`. Com os 11 arquivos
  reais numa pasta simulando o pendrive, a varredura apagou os 11 e manteve o jogo, `lhelper.xex` e `BadUpdatePayload`.
- Task 3: `update-fixed-payload.js::isDashLaunchInstallerPath`.
- Task 4: `dist/badavatar-1.3.zip` regerado: 615 -> 604 entradas, 359.717.282 bytes, SHA-256
  `29c55fda94d5c4713b051eb6694f90ee444c59600e5ffadfe209dbd96b88dd90`; nenhuma entrada contem os 415 blocos do instalador.
- Testes: suite unitaria 728 ok + `autoUpdate.test.cjs` rodado a parte (28 ok; na suite ele foi cortado pelo limite de 115 s);
  `tsc`, `renderer:typecheck`, `go vet`, `go test` do pacote raiz e de `services/local` ok.

### Falta
- **Console LT real:** pendrive novo abre a Aurora, os jogos abrem e o DashLaunch nao aparece. Nao testado.
- Pendrive fisico no app real (a limpeza foi testada em pasta).
- Publicar o app e o zip. O zip publicado ainda e o de 2026-12-21, com o instalador.
- Pendrive feito pelo celular so e limpo se for ligado a um PC com o app; do contrario, refazer com o zip novo.

### Risco residual (nao retirado)
- Aurora, FreeStyle e XeXMenu tem gerenciador de arquivos e citam `Flash:`/`\Device\Flash`. Nenhum tem funcao de instalar ou
  aplicar patch, mas nao foi provado que um usuario nao consiga apagar arquivo da memoria interna por eles.
- FreeStyle: retirado do pacote depois, com aprovacao do dono (secao no fim). Pendrives ja preparados continuam com ele.
- `BadUpdatePayload/xell-2f.bin`: nenhum outro programa legivel do pacote o cita. Os `.bin` do exploit nao tem texto legivel, entao
  nao da para afirmar que e inutil. Mantido.

## FreeStyle: analise antes de retirar (2026-12-28; aprovado pelo dono)

- Onde esta no pacote: `apps/FreeStyle/` (194 arquivos, 86 MB) e o atalho `Content/0000000000000000/C0DE9999/00007000/Freestyle`
  (aponta para `\Freestyle\default.xex`). O atalho `Aurora` e o XeXMenu (`00080000/C0DE99990F586558`), na mesma pasta, ficam.
- Nada da inicializacao depende dele: `readyToPlayConfiguration.ts::generateReadyToPlayLaunchIni` abre `Usb:\Aurora\default.xex`;
  `lhelper.xex`, `UsbdSecPatch.xex` e `BadUpdatePayload` nao o citam.
- `badAvatarUsbService.ts` tem um pacote opcional "freestyle" em `createBadAvatarUsb`, sem nenhum chamador em `.ts`/`.tsx`. Codigo morto; fora desta tarefa.
- `foreignConsoleState.ts` mantem os padroes do FreeStyle: valem para um pacote futuro que o traga de volta.
- Pendrives ja preparados NAO sao limpos: a aprovacao foi para o pacote, e a pasta guarda dados que o cliente pode ter criado.
- Tasks: (5) mover os arquivos para fora do pacote e regerar manifesto/indice; teste: o pacote ativo nao tem FreeStyle e mantem Aurora e
  XeXMenu. (6) regerar o zip e comparar com o anterior: so os arquivos do FreeStyle podem sair.

### FreeStyle: feito em 2026-12-28 (2.12.168; sem commit e sem publicacao)
- Task 5: pacote 633 -> 438 arquivos (661.749.259 bytes, bundle `e75edd6d`); sairam so os 195 do FreeStyle, nenhum outro mudou.
- Task 6: `dist/badavatar-1.3.zip` 604 -> 413 entradas, 301.039.163 bytes, SHA-256
  `3cd9f75bd931a43bd4c449a57799e1433f4f3068f7649d427987a2ca7de6f1cd` (substitui o zip citado na Task 4). Integridade ok; Aurora,
  `launch.ini`, `lhelper.xex`, `UsbdSecPatch.xex` e `BadUpdatePayload` presentes.
- `foreignConsoleState.test.cjs`: contagem de estado alheio 33 -> 29 (os 4 eram logs e bancos do FreeStyle) e teste novo do pacote sem FreeStyle.
- Falta: o mesmo teste em console LT real.

### Zip do celular publicado em 2026-12-29 (a pedido do dono; app do PC ainda nao publicado)
- `versions.digitalstoregames.com/XBOX360Companion/badavatar-1.3.zip` e `.sha256` trocados as 04:19 UTC. Baixado do link publico: SHA-256
  `3cd9f75bd931a43bd4c449a57799e1433f4f3068f7649d427987a2ca7de6f1cd`, 413 entradas, sem DashLaunch nem FreeStyle. O zip anterior era `fefa1895...` (615 entradas).
- A borda da Cloudflare ainda entregou o zip antigo por ate 5 min depois da troca (sem `CF_API_TOKEN` para purgar).
- `aurora-rgh.zip` (223 entradas, para RGH): sem instalador do DashLaunch e sem FreeStyle.
- **Pendente, Xploid** (`huggingface.co/datasets/luistiagos/rms`, `XBOX360-XPLOID/XBOX360-DESBLOQUEIO-XPLOID.rar`, 12,2 GB, plano B que o agente
  manda, `xbox360_fisico_fluxo.md`): pelo indice do RAR, leva `dash_launch_v3.21/Installer/default.xex`, a copia em `Content/.../10102001`, FreeStyle e
  `Simple 360 NAND Flasher/Default.xex` (gravador da memoria interna). Nao alterado.

### Xploid limpo publicado em 2026-12-29 (aprovado pelo dono; resolve o pendente acima)
- `XBOX360-DESBLOQUEIO-XPLOID.rar` no mesmo link: 12.204.558.581 -> 12.129.816.152 bytes. Sairam 208 entradas (`dash_launch_v3.21/`, a copia em
  `Content/.../10102001`, `Freestyle/` e o atalho, `Simple 360 NAND Flasher/`); as outras 2.798 tem tamanho, CRC e data iguais. `7z t`: Everything is Ok.
- Dependencias: nenhum dos programas que ficam cita os removidos. O "Y para backup" e do proprio `BadUpdatePayload/default.xex` (XeUnshackle:
  "Dump 1BL to file", grava `<serial>-1bl.bin`). A mesma tela recomenda copiar a NAND; o pacote nao leva mais programa para isso.
- Volta atras: revisao anterior do dataset, `c1d550b0b9b1d0600f8562e31b58594f857406c3`.
- Nao testado em console.
- Pendente: `XBOX360-DESBLOQUEIO-XPLOID-SYSTEM.rar` (1 GB, mesma pasta) tem os mesmos tres programas; nenhum link para ele nos 5 repositorios buscados.

### App 2.12.168 publicado em 2026-12-29 (a pedido do dono; tag `publicado/2.12.168` em `e4126c05`)
- Antes de enviar: os 2 executaveis abertos por dentro (438 arquivos do pacote iguais ao manifesto, nada de DashLaunch/FreeStyle, limpeza
  presente) e o x64 iniciado de verdade (janela e backend no ar).
- No R2, baixados do link publico: x64 `5e16d892...` (526.323.117 bytes), ia32 `4018227a...` (509.317.128 bytes). `version.json` anuncia 2.12.168.
- Publicado com `-SkipHF`: o Hugging Face `luisluis123/versions` recusou por falta de espaco. Falta a copia de historico; o `hfUrl` do
  `version.json` aponta para arquivo inexistente (o app nao usa esse campo).
- Falta: confirmar em console LT real.

### Prova sem console de que os retirados nao fazem falta (2026-12-29; pedido do dono, que nao tem Xbox para testar)
- Pacote: 644 -> 438 arquivos; os 206 retirados sao todos DashLaunch/FreeStyle, 0 dos restantes alterado (SHA-256 contra o manifesto antigo).
- Exploit: os 7 arquivos do `BadUpdatePayload` e o perfil `E0002FF78DFBDE7B` sao byte a byte os do ABadAvatar 1.3 oficial
  (`bibarub/Xbox360BadUpdate`, `avatar-v1.3-beta`), cujo zip so tem esses 8 arquivos.
- Lancador: `BadUpdatePayload/default.xex` traz embutidos os mesmos `launch-*.xex` e `lhelper-*.xex` do codigo oficial
  (`Byrom90/XeUnshackle/Media`); `Dashlaunch.cpp` carrega o nucleo da memoria. A versao oficial 1.03 nao traz instalador nem FreeStyle.
- Nucleo embutido aberto: usa `\launch.ini`, `lhelper.xex` e `dash.xex`; nenhum caminho dos retirados.
- Busca em todos os arquivos e nos executaveis descompactados (ASCII e UTF-16): nenhuma referencia de caminho aos retirados. As mencoes sao nomes de
  tela da Aurora, logs do console doador, `FreeStyleDashPlugin.xex` (nome solto na Aurora; o arquivo retirado era `FreeStylePlugin.xex`, em outra
  pasta) e o `ContentCache.pkg` do doador, que nem o app nem o zip gravam.
- Nao lidos: 4 `.xexp` de atualizacao da Netflix (deltas).
- Xploid publicado: 40 arquivos de sistema extraidos do link. `launch.ini` so carrega `AuroraCrashPatcher.xex` (presente); os bancos da Aurora nao citam os
  retirados; o nucleo embutido e o mesmo do pacote. O `ContentCache.pkg` dele ainda lista os dois itens; efeito na tela do console nao medido.

### Historico no Hugging Face mudou para `luistiagoss/roms` (2026-12-29; decisao do dono, `luisluis123` sem espaco)
- Enviados e conferidos por SHA-256 e tamanho: `XBOX360Companion/xbox-360-companion-Portable-2.12.168.exe` e `...-ia32.exe`.
- `version.json` publico (pasta e raiz): trocado so o `hfUrl` (x64 e ia32), que apontava para arquivo inexistente. Versao, hash e tamanho iguais.
- `build-and-upload.ps1`, `upload-hf.ps1` e `build.properties.example` passam a usar `luistiagoss/roms`. O token fica so no `build.properties` local.
- Nao apagar `luisluis123/versions`: tem as versoes antigas e o `rgs/<edicao>/latest.json` que os apps RGS instalados consultam.

### `XBOX360-DESBLOQUEIO-XPLOID-SYSTEM` limpo em 2026-12-29 (pedido do dono)
- Original: 580 arquivos. Retirados 178: `dash_launch_v3.21`, `Freestyle`, `Simple 360 NAND Flasher` e atalhos. Os 402 restantes tem o mesmo CRC do
  original e sao iguais aos do Xploid principal ja limpo.
- Novo: `luistiagoss/roms/XBOX360-XPLOID/XBOX360-DESBLOQUEIO-XPLOID-SYSTEM.zip`, 1.002.161.489 bytes, SHA-256 `2b303e15...5369a`.
- Link do antigo: nenhum uso achado em arquivos versionados dos projetos, tabelas `ROM`/`SOURCE`/`Item` do romsrepository, `Product`/`Package`/`Item` da
  loja, mensagens de WhatsApp, `wpp_learned_knowledge` e 9 Google Docs citados no backend. Google Drive nao buscado (sem conexao).
- Pendente: o `.rar` antigo continua publico em `luistiagos/rms` (sem token dessa conta).

### Guia do robo de WhatsApp (2026-12-29)
- Bug e correcao no projeto `digitalstoregamesproject`:
  `docs/modules/chatbot-whatsapp/areas/prompt-kb/bugs/2026-12-29-guia-xbox360-diz-que-o-pendrive-traz-dashlaunch-e-freestyle-e-nao-avisa-para-nao-abrir-em-lt.md`.
