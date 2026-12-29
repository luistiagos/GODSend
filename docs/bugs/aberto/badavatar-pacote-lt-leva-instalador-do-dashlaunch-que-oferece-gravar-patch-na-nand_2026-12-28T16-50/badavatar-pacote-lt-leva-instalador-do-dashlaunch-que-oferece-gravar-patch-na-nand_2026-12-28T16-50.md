---
fecha_por: dono
---
# Bug: o pendrive para Xbox bloqueado/LT leva o instalador do DashLaunch, que oferece atualizar patches do kernel e pode inutilizar o console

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
