---
fecha_por: dono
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
