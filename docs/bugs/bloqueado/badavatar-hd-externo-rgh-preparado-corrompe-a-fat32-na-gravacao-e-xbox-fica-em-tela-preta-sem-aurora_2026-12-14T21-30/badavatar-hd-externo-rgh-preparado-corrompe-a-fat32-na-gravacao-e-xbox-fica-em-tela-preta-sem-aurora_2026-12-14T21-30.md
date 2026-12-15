---
fecha_por: dono
motivo: "Nenhuma das 4 hipoteses (FAT32 danificada no HD grande, falta do AuroraCrashPatcher no launch.ini RGH, conflito com o DashLaunch do HD interno, varredura inicial) tem prova; destrava com o launch.ini, o .xbox-downloader/preparo.json e o CHKDSK do HD do cliente, o launch.ini do pacote manual xbox360rgh, ou bancada com console RGH e HD externo > 400 GB (esta maquina nao tem HD externo nem console)."
---
# Bug: HD externo de 465 GB preparado em modo RGH tem a FAT32 corrompida durante a gravação dos jogos no PC, e o Xbox RGH fica em tela preta onde a Aurora devia abrir

- **Detectado em:** 2026-12-14 21:30 (chamado #592 do painel, sessão `196052472877101@lid`)
- **Problema:** #62
- **Origem:** conversa de suporte + telemetria (`errors` 16510, 16513) + leitura de
  `src/electron-app/services/fixedBadAvatarPreparationService.ts` (ramo `isRghOnly`) e
  `src/electron-app/infrastructure/readyToPlayConfiguration.ts::generateReadyToPlayLaunchIni`
- **Classe:** falha funcional (o console não chega à Aurora) + dano ao sistema de arquivos do dispositivo
- **Severidade:** P1 provisório (matriz de `docs/agents/skills/bug-triage.md`): bloqueio total para o cliente, 4 dias
  sem jogar, e **pedido de reembolso** (`[238424]`, `[239596]`)
- **Complexidade:** desconhecida — a causa não foi provada (ver Hipóteses)
- **Reincidência:** primeira vez registrada. Parecido, mas não igual:
  [[badavatar-fatal-crash-no-meio-do-jogo-deixa-o-pendrive-ilegivel-e-leva_2026-10-20T13-28]] (lá a FAT32 se corrompe
  depois de um crash **no console**; aqui ela se corrompe no PC, horas depois de um preparo com formatação, antes de o
  HD ir ao Xbox). Também perto dos problemas #45 e #58 (preparo acima de 32 GB que falha logo depois da formatação,
  2.12.149): aqui o preparo terminou e a falha veio na gravação dos jogos

## Sintoma, na ordem que o cliente viveu

Horários em UTC (cliente em UTC-3).

1. **12/12**: console **RGH** com **FreeStyle instalado no HD interno**; HD externo USB "Generic External" de
   465,8 GB, que já tinha uma pasta `Content` e jogos antigos. Tentou primeiro o pacote manual da planilha (`xbox360rgh`
   de 9,45 GB, extraído na raiz): a Aurora **abriu** (`[235830]`, 13/12 02:40, carrossel "21 of 145"), mas nenhum jogo
   abria ao apertar A (`[235892]`, `[235908]`).
2. **13/12 09:42–09:53**: o agente mandou usar o Companion. O app pediu formatação (`[236022]`) e terminou o preparo em
   modo RGH: *"Prepare seu pendrive ou HD ... E:\ — Generic External (465.8 GB)"*, barra completa (`[236027]`).
3. **13/12 11:33**: 26 jogos na fila, *EA FC 26 Legacy Edition* processando (`[236113]`).
4. **13/12 12:21 e 12:55**: o pipeline falha ao gravar o EA FC 26 no mesmo `E:` com a FAT32 corrompida (telemetria
   abaixo).
5. **14/12 01:29–01:38**: *"Coloquei 23 jogos no hd"* (`[237574]`), todos "Pronto" na fila, e no Xbox:
   *"a luz do botão acende, a luz do hd fica acesa, o xbox liga aparecendo a logo, mas quando é para aparecer a logo da
   Aurora fica tudo preto"* (`[237584]`).
6. **01:51**: ligado pela bandeja abre o **XeLL** ("TFTP: no answer from server", `[237600]`): o RGH funciona.
7. **01:54**: raiz do HD no PC: `.xbox-downloader`, `Aurora`, `Content`, `Games`, `launch` (`[237603]`). Não há
   `crashlog.txt` na raiz.
8. **01:56–02:03**: sem o HD externo, o console abre o **FreeStyle** do HD interno (`[237605]`, `[237618]`); com o HD,
   *"Continua do mesmo jeito. Não aparece o Aurora quando coloco o hd. Fica tudo escuro"* (`[237622]`, `[237628]`).
9. **14/12 15:54 e 22:07**: pede o cancelamento e o reembolso (`[238424]`, `[239596]`).

## Evidência

- **Telemetria do mesmo HD, pipeline `v2.12.149`** (`errors`, `project = xbox-360-companion/pipeline`,
  `fallback.go::ProcessGameWithFallback`, sem `account_id`):
  - **16510** (13/12 12:21:59): *"Gravação local: falha no dispositivo local: gravar beds_large_gen.sbr: a estrutura do
    arquivo ou disco está corrompida e ilegível (erro 1392/1393) ... (detalhe: open E:\Games\EA FC 26 Legacy Edition -
    454109F4\audiodata\crowd\beds_large_gen.sbr: O arquivo ou pasta está corrompido e ilegível.)"*
  - **16513** (13/12 12:55:54): a mesma falha, mesmo jogo.
  - Ligação com o cliente: mesma letra `E:`, o mesmo jogo que o print `[236113]` mostra processando às 11:33, e a
    janela entre o preparo (09:53) e o relato da fila. Não há id de conta (pipeline não manda): a ligação é por
    circunstância, não por chave.
- **A mensagem do app culpa o console** (*"comum após travamentos no console"*), mas nesse momento o HD ainda não
  tinha voltado ao Xbox desde a formatação feita pelo próprio Companion.
- **O modo RGH grava só a Aurora e um `launch.ini` gerado** (`fixedBadAvatarPreparationService.ts`, ramo
  `request.isRghOnly`: `entries.filter((entry) => entry.relativePath.startsWith("Aurora/"))`, depois
  `replaceGeneratedEntry(..., "launch.ini", generateReadyToPlayLaunchIni())`). O `launch.ini` gerado tem
  `Default = Usb:\Aurora\default.xex`, `Dumpfile = Usb:\crashlog.txt`, `liveblock = true` e **nenhum `plugin`**.
- **O pacote manual que abriu a Aurora no mesmo console trazia `AuroraCrashPatcher.xex` na raiz** (`[233825]`:
  `Aurora 0.7b.1`, `dash_launch_v3.21`, `Emuladores`, `PS1`, `XBOX`, `AuroraCrashPatcher.xex`, `launch`, `name`). O
  manifesto do Companion não tem esse arquivo:
  `grep -i -c crashpatch src/electron-app/assets/badavatar-1.3.manifest.json` -> `0`.

## Hipóteses — nenhuma verificada

1. **A FAT32 do HD já estava danificada quando ele foi ao Xbox**, e a Aurora (ou o DashLaunch ao montar `Usb:`) trava
   lendo o volume. Os erros 16510/16513 provam o dano no PC; falta saber se o preparo/formatação de um HD de 465 GB
   (cluster, layout, "Generic External" em ponte USB) deixa o volume frágil, e se o app ofereceu o "Reparar (CHKDSK)"
   e o cliente usou. Medir: recibo do preparo (`.xbox-downloader/`) e o log do app deste cliente, se chegarem.
2. **Falta o `AuroraCrashPatcher` no `launch.ini` do modo RGH.** A Aurora abriu com o pacote manual que tinha o
   patcher e não abriu com o do Companion, no mesmo console. Contra a hipótese: `liveblock = true` e nenhum
   `crashlog.txt` na raiz (o `Dumpfile` só grava se o DashLaunch interceptar um crash; travamento sem crash não grava).
   Medir: abrir o `launch.ini` do pacote manual `xbox360rgh` e comparar; testar num RGH com rede ligada e desligada.
3. **O DashLaunch do HD interno (o que sobe o FreeStyle) conflita com o `launch.ini` do HD externo.** O console tem
   DashLaunch e FreeStyle no `Hdd1`; o Companion nunca viu esse cenário no modo RGH. Medir: o `launch.ini` do HD
   interno do cliente e a ordem de busca do DashLaunch 3.21.
4. **Primeira varredura da Aurora com tela preta** (parente de
   [[badavatar-primeiro-boot-da-aurora-fica-mais-de-2-horas-varrendo-title_2026-10-30T21-43]]): lá a tela de carga
   mostra o progresso; aqui o cliente descreve tela preta logo após o logo do Xbox, e esperou 2 minutos
   (`[237586]`). Menos provável, não descartada.

## Escopo — o que NÃO é este bug

- O pacote manual da planilha em que a Aurora abriu e os jogos não abriam (`[235892]`–`[235908]`) é o caminho antigo,
  fora do Companion; não entra aqui.
- As linhas verticais na TV (`[235830]`) sumiram com o ajuste de cabo (`[235886]`): lado do cliente.
- A condução do agente (inventou a causa "os jogos ficaram num formato que a Aurora não executa", `[236023]`, e chamou
  o FreeStyle de "Aurora com tema", `[237606]`) é do digitalstoregamesproject, registrada como caso candidato em
  `docs/modules/chatbot-whatsapp/casos-candidatos-pos-venda.md` daquele repositório.

## Tarefas propostas / Próximos passos

1. Pedir ao cliente (pelo operador) o conteúdo de `E:\launch.ini`, da pasta `.xbox-downloader` e o resultado do
   "Reparar (CHKDSK)" no HD; com isso, H1 se confirma ou cai.
2. Comparar o `launch.ini` do pacote manual `xbox360rgh` com o gerado (H2).
3. Reproduzir em bancada: RGH com DashLaunch + FreeStyle no HD interno e HD externo > 400 GB preparado em modo RGH
   (H1, H3).

## Planejamento (pipeline 20261215-0214, 2026-12-15)

**Veredito:** bloqueado — zero tasks. Nenhuma das 4 hipóteses tem prova, e cada uma só se decide com o que esta
máquina não tem: o HD do cliente (ou os arquivos dele), um HD externo de teste (o manual: "HD externo não há") ou um
console RGH com DashLaunch/FreeStyle no HD interno (o manual: "não há console de teste").
**Complexidade:** desconhecida — se a causa for H1 (formatação/volume de HD grande), é `alta` (preparo de disco,
`fat32Format.ts`); se for H2 (plugin no `launch.ini`), `baixa`/`media` (`readyToPlayConfiguration.ts` com
`READY_TO_PLAY_CONFIGURATION_VERSION` subindo). Não dá para escolher sem a causa.
**Severidade:** alto — o fluxo principal (preparar HD em modo RGH e jogar) fica inutilizável para esse cliente sem
contorno conhecido; atinge um subconjunto (RGH + HD externo grande, possivelmente com DashLaunch no HD interno), não
todo usuário.
**Arquivos a alterar (reserva da onda):** nenhum (sem task).
**fecha_por:** `dono` (já estava no frontmatter; mantido): só o console do cliente prova a Aurora abrindo.

### O que destrava (em ordem de custo)

1. **Do cliente, pelo operador** (tarefa 1 acima): `E:\launch.ini`, `E:\.xbox-downloader\` (o recibo do preparo,
   `.xbox-downloader/preparo.json` — `preparationReceipt.ts::PREPARATION_RECEIPT_PATH` —, traz `allocationUnitBytes`, `logicalSectorSize`, `partitionStyle`, `mbrType`, modelo e se
   houve formatação — `fixedBadAvatarPreparationService.ts::runFixedPreparation`, bloco `buildPreparationReceipt`) e o
   resultado do "Reparar (CHKDSK)" do HD. O CHKDSK com erros confirma o volume danificado (H1); limpo, H1 cai e sobram
   H2/H3.
2. **O `launch.ini` do pacote manual `xbox360rgh`** (tarefa 2): se ele carrega `AuroraCrashPatcher.xex` como `plugin`
   e o nosso não, H2 vira uma task `baixa` deste projeto (acrescentar o plugin ao modo RGH), mas a prova continua no
   console.
3. **Bancada** (tarefa 3): console RGH + HD externo > 400 GB. Sem isso, nenhuma correção de formatação pode ser
   provada aqui; o pendrive de teste (14,5 GB) não exercita o ramo do HD grande nem o console.

### Causa raiz (símbolos abertos)

Não provada. O que o código mostra, para quem retomar:

- `src/electron-app/services/fixedBadAvatarPreparationService.ts::runFixedPreparation` (linhas ~789–1060) — no modo
  RGH (`request.isRghOnly`) filtra as entradas para `Aurora/` (l. ~910), gera o filtro Lua, o marcador e o `launch.ini`
  (`replaceGeneratedEntry`, l. ~921–938), confere layout (`requireXboxReadableLayout`, que recusa setor lógico ≠ 512)
  e grava pela transação; no fim relê os arquivos de boot sem cache (`verifyWrittenBootFilesOnPhysicalFlash`) e grava
  o recibo. Em erro depois da formatação, o erro sai marcado (`markErasedByFormat`). Ou seja: o preparo deste cliente
  terminou e passou pela releitura física dos arquivos de boot — o volume estava legível no fim do preparo.
- `src/electron-app/infrastructure/readyToPlayConfiguration.ts::generateReadyToPlayLaunchIni` — `Default =
  Usb:\Aurora\default.xex`, `Dumpfile = Usb:\crashlog.txt`, `noupdater`/`liveblock`/`contpatch`/`xblapatch`/`licpatch`
  `= true`, `livestrong = false`, **nenhum `plugin`** (confirmado; versão da configuração `7`).
- `src/server/services/pipeline/fat_directory.go::localWriteErrorText` / `isFATCorruptionError` — o 1392/1393 vem do
  Windows (fastfat) ao abrir/criar o arquivo no `E:`; o app só traduz o texto. Não há escrita bruta no volume pelo
  pipeline: o dano no FAT32 aparece para o Windows, não é produzido por um caminho de escrita próprio do backend que eu
  tenha achado.
- `src/electron-app/infrastructure/fat32Format.ts` — acima de 32 GB formata com `fat32format.exe` sem tamanho de
  cluster explícito (o padrão do formatador); o 2.12.138 já tratou o modal "Formate o disco" que reformatava o volume
  em paralelo com a cópia.

### Provas (comando literal -> resultado)

- `grep -n -i "cluster\|allocation" src/electron-app/infrastructure/fat32Format.ts` -> nenhuma linha: o cluster não é
  escolhido pelo app.
- `grep -n "logicalSectorSize !== 512" src/electron-app/infrastructure/xboxDiskLayoutPolicy.ts` -> l. 82: setor
  lógico diferente de 512 é recusado antes da gravação (descarta "HD 4Kn" como causa, se o preparo passou).
- `grep -n "comum após travamentos" src/server/services/pipeline/fat_directory.go` -> l. 112 (ver Observações).
- `grep -i -c crashpatch src/electron-app/assets/badavatar-1.3.manifest.json` -> `0` (da 1a passada; o pacote não tem
  o patcher).

### Hipóteses descartadas (e por quê)

- **HD com setor lógico 4096 (ponte USB 4Kn):** `xboxDiskLayoutPolicy.ts` l. 82 recusa ≠ 512, e o preparo deste
  cliente terminou; se o recibo vier com outro valor, a hipótese volta.
- **Volume ilegível já no fim do preparo:** `verifyWrittenBootFilesOnPhysicalFlash` relê `launch.ini` e
  `Aurora/default.xex` sem cache antes do "Pronto"; o dano surgiu depois (gravação dos jogos, ~2h30 mais tarde).
- **Modal do Windows reformatando o volume (chamado #464):** corrigido em 2.12.138; reformatar trocaria o sistema de
  arquivos para exFAT/NTFS, e o pipeline teria recusado o destino, não visto FAT32 corrompida.

### Tarefas

Nenhuma (bloqueado). Quando o item 1 ou 2 de "O que destrava" chegar, reabrir o planejamento com a hipótese que
sobrou.

### Plano de teste

- **Offline (sem slot):** nada a provar enquanto a causa não existir.
- **T2 reprodução como o usuário:** HD externo > 400 GB → BadAvatar USB → "Xbox Desbloqueado RGH" → "Formatar antes"
  → Preparar; depois ~26 jogos na fila com destino no HD; sinal: erro 1392/1393 na fila/telemetria; e, no console RGH
  com DashLaunch no HD interno, tela preta no lugar da Aurora. Impossível aqui: sem HD externo e sem console.
- **Controle positivo:** não há (o sintoma não reproduz nesta máquina).
- **T3 regressão direcionada:** n/a.

### Sessões seguintes

- dev: n/a (sem task).
- teste: n/a.

### Observações

- **Texto do erro 1392/1393 culpa o console** (`fat_directory.go::localWriteErrorText`, l. 112: "comum após
  travamentos no console"). Neste caso o HD ainda não tinha ido ao console desde a formatação feita pelo Companion, e a
  frase empurrou cliente e agente para a causa errada. A orientação (Reparar/CHKDSK) está certa; só o parêntese
  induz. Fica registrado aqui, não como bug à parte: é redação, e a frase certa depende da causa deste bug (se H1 se
  confirmar, ela muda junto com a correção).
- **Ideia para encurtar a próxima ocorrência (não é task):** o erro de 1392/1393 do pipeline poderia anexar o recibo
  do preparo do dispositivo (`.xbox-downloader/`) à telemetria; hoje ele chega sem `account_id` e sem nada do volume,
  e a ligação com o cliente foi só por circunstância.
