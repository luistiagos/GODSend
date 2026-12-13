---
movido_por: Luis Tiago - 2026-12-11 - "Migrar + init"
---
# Bug: no preparo de pendrive/HD acima de 32 GB o Windows abre o modal "Formate o disco na unidade D:", e o clique em "Formatar disco" reformata o dispositivo por fora do app (exFAT/NTFS) e desfaz o preparo

- **Detectado em:** 2026-11-28 23:20 (chamado #464 do painel, sessão `5511987980719`, `XBOX360_AGENT`)
- **Origem:** conversa de suporte + telemetria (erro **15067**) + leitura de
  `src/electron-app/infrastructure/fat32Format.ts::buildGuardedWindowsFat32Script` (ramo `> 32 GB`, linhas 429-500)
- **Classe:** falha funcional (o preparo dá certo, e o modal do próprio Windows, aberto durante ele, o desfaz)
- **Severidade:** P1. Nos **2 de 2** preparos com formatação desta cliente o modal apareceu, e nos dois o clique
  em "Formatar disco" destruiu o FAT32 recém-gravado. A cliente terminou a noite com o pendrive em **NTFS**,
  sem Aurora/BadAvatar, e ~1h30 de suporte.
- **Complexidade:** média. O modal é efeito do estado RAW, que o ramo `> 32 GB` cria **de propósito** (ver
  Causa raiz). Suprimir o modal sem devolver o NTFS que bloqueia o `fat32format` pede teste em hardware.
- **Reincidência:** o modal era conhecido e foi aceito como "ruído" na correção do acesso negado do `fat32format`
  (CHANGELOG, "Ressalva assumida"). Este é o primeiro caso de campo em que ele causou dano.

## Status

- **Corrigido em 2026-11-29**, versão **2.12.138**, commit `dbade1f`.
- **Onde:** `src/electron-app/infrastructure/fat32Format.ts`:
  - `buildGuardedWindowsFat32Script`, ramo `> 32 GB`: `$script:formatPromptPossible = $true` e `Suspend-ShellHardwareDetection`
    antes do `$rawPartitionCmds`; o `finally` chama `Resume-ShellHardwareDetection` e `Close-FormatPrompt`.
  - `Suspend-ShellHardwareDetection` / `Resume-ShellHardwareDetection`: param e religam `ShellHWDetection`, adotando a sobra
    parada com início automático.
  - `$formatPromptSource` (C#, `GodsendFormatPrompt`) + `Close-FormatPrompt`: acham o `#32770` com o texto shell32 4097 (letra
    trocada) ou o botão 4126 e mandam `WM_COMMAND IDCANCEL`. Também rodam em `Invoke-Fat32FormatTool`, depois de cada tentativa.
  - `formatWindowsFat32`: o status vira *"Formatando para FAT32… Se o Windows pedir para formatar o disco, clique em Cancelar."*
- **Testes que rodaram:**
  - `node --test tests/unit/*.test.cjs`: **504/504**. Em `fat32FormatGuard.test.cjs` entram 4 casos novos, um deles real: uma
    `MessageBox` aberta por outro processo com o texto 4097 para `Q:` é fechada por `IDCANCEL`, e a busca por `R:` não a toca.
  - `Close-FormatPrompt` executado sem diálogo aberto, duas vezes: nenhuma linha de erro no log, e o `Add-Type` só compila na
    primeira.
  - `go test -run Version .` (backend): ok com 2.12.138.
- **Não rodou:** a bateria VHD elevada (`run-elevated.ps1`). Esta sessão não tem elevação. O `--verify` agora exige
  `ShellHWDetection` em `Running` depois de cada cenário e a linha de suspensão em S4/S5. Em S4/S5 o dono confere também, a
  olho, se o modal aparece na tela.
- **O que falta para `closed/`:**
  1. bateria VHD elevada: `npx tsc; node scripts/vhd-format-test/generate.cjs <dir>`, depois (admin)
     `powershell -File scripts/vhd-format-test/run-elevated.ps1 -WorkDir <dir>`, depois `generate.cjs --verify <dir>`;
  2. versão 2.12.138 publicada (`build-and-upload.ps1`, do dono);
  3. preparo com "Formatar antes" num pendrive > 32 GB real sem modal aberto ao fim, e nenhum novo caso como o #464.
- **Tarefas:** T1 feita, hipótese (a), com a (b) descartada (ver Análise). T2 feita: fechamento do modal + aviso no status.
  **T3 não feita**: sem o modal, a formatação concorrente perde o gatilho no preparo. Reabrir como tarefa própria se aparecer
  `lstat UNKNOWN` em `D:\apps\` com o volume fora de FAT32 na 2.12.138+.

## Sintoma, na ordem em que a cliente viveu

Pendrive de **117,2 GB** (D:), Windows 10 19045, Companion **2.12.134**. Horários em UTC (Brasil = UTC-3).

1. **00:43** — primeiro preparo com "Formatar antes" (modo RGH). O app mostra "Formatando para FAT32..."
   **[206589]** e 38 s depois aparece o modal do Windows *"Formate o disco na unidade D: para poder usá-lo.
   Deseja formatar?"* **[206591]**. A cliente não clica em nada, e o app conclui: "Pronto! O pendrive está
   preparado" **[206594]**. **O modal continua aberto na tela.**
2. **02:01** — a cliente reabre o app para preparar de novo (agora LT) e manda print do **mesmo modal**, que
   continuava aberto **[206706]**. O agente responde *"Clique em Formatar disco nessa janela do Windows"*
   **[206707]**. O Windows formata no padrão dele: às **02:05** o app já mostra o pendrive como **exFAT**
   **[206714]**, e o FAT32 preparado às 00:45 foi apagado.
3. **02:10–02:11** — novo preparo com "Formatar antes": confirmação do app **[206725]**, UAC **[206727]**,
   "Formatando para FAT32..." **[206729]**, e de novo o modal **[206731]**. O agente manda clicar em "Formatar
   disco" **[206732]**. Abre a janela de formatação do Windows: *"Formatar BADAVATAR (D:)"*, *"exFAT (Padrão)"*,
   128 KB **[206733]**. O rótulo `BADAVATAR` mostra que o `fat32format` do app já tinha terminado.
4. **02:12–02:13** — o agente manda trocar para FAT32 **[206734]**. Acima de 32 GB a janela do Windows não
   oferece FAT32, e a cliente escolhe **NTFS**, 4096 bytes, e clica em Iniciar. Enquanto isso o app copiava a
   Aurora. Às **02:12:40** a telemetria registra o erro **15067**, e a tela do app mostra *"Não foi possível
   gravar no seu pendrive ou HD (D:) porque ele desconectou ou falhou no meio da cópia..."* **[206735]**.
5. **02:15** — *"Formatação Concluída."* em **NTFS** **[206738]**. O dispositivo fica em NTFS, sem nada.

## Evidência

| id | o que prova |
|---|---|
| `Wpp_proccess` 206589 → 206591 | o modal aparece **durante** o "Formatando para FAT32..." do app, 38 s depois |
| 206594 | o preparo termina certo mesmo com o modal aberto: o modal não é erro do preparo, é armadilha posterior |
| 206706 / 206707 → 206714 | o modal antigo continuava aberto 1h18 depois; um clique em "Formatar disco" trocou o FAT32 por exFAT |
| 206729 → 206731 | o modal se repete no segundo preparo com formatação (2 de 2) |
| 206733 | janela do Windows com rótulo `BADAVATAR`: o volume já era o FAT32 do app quando o Windows o reformatou |
| 206735 / 206738 | formatação NTFS do Windows em paralelo com a cópia do app; o resultado final é NTFS |
| telemetria **15067** | `2026-11-29 02:12:40`, `xbox-360-companion/electron-main`, `badAvatarHandlers.ts`, `tools:badavatar-prepare`, `ElectronApp v2.12.134`, `win32/x64/10.0.19045`: `UNKNOWN: unknown error, lstat 'D:\apps\Aurora\Media\Locales\ES-ES.xzp'`. É a cópia da Aurora perdendo o volume no meio da formatação do Windows. Sem `account_id`. |

Consultas (via `/diag/query`):

```sql
SELECT id, project, time, status, LEFT(message,220) FROM errors
 WHERE time BETWEEN '2026-11-29 00:30:00' AND '2026-11-29 02:30:00' AND project LIKE '%xbox%';
-- 1 linha: 15067 (acima)
```

## Causa raiz (provada no código e no CHANGELOG)

`fat32Format.ts::buildGuardedWindowsFat32Script`, ramo `else` (`$targetBytes > 32 GB`, linhas 429-500):

- `$rawPartitionCmds` faz `clean` → `convert mbr` → `create partition primary` → `active` →
  **`assign letter=X`, sem `format`** (linhas 443-450). A partição recebe letra **sem sistema de arquivos**
  (RAW), e o Shell do Windows reage a volume RAW montado abrindo o modal *"Formate o disco na unidade X:"*.
- O comentário das linhas 435-441 diz que isso é deliberado: a pré-formatação NTFS que suprimia o modal
  (2.12.62) bloqueava a escrita bruta do `fat32format` com `GetLastError()=5`. O texto termina com *"O modal
  volta a ser possivel por alguns segundos; formatar e o que o usuario pediu, o modal e so ruido."*
- `CHANGELOG.md:693` repete: *"Ressalva assumida: o modal ... volta a ser possivel por alguns segundos ... E
  ruido"*.

Este chamado desmente a premissa de que o modal é só ruído:

1. **O modal não some quando o `fat32format` termina.** Ele fica aberto na tela depois do "Pronto" (passos 1→2,
   1h18 aberto).
2. **Clicar em "Formatar disco" depois do preparo reformata o volume já preparado**, no padrão do Windows: exFAT
   acima de 32 GB, ou NTFS se o usuário escolher, porque FAT32 não aparece nessa janela acima de 32 GB.
3. **Clicar durante o preparo faz duas formatações concorrerem**, e o app reporta a falha como "desconectou"
   (passo 4), o que manda o usuário trocar porta, cabo ou pendrive sem motivo.

O ramo `<= 32 GB` não passa por aqui no caminho comum (`Format-Volume` direto). Os dois `diskpart` de
recurso dele já incluem `format fs=...` antes do `assign`.

## Escopo — o que NÃO é este bug

- **O agente mandando clicar em "Formatar disco" e escolher FAT32** é bug do agente/KB, registrado à parte na
  dsg: `digitalstoregamesproject/docs/modules/chatbot-whatsapp/areas/prompt-kb/bugs/2026-11-28-agente-xbox360-manda-clicar-formatar-disco-no-modal-do-windows-durante-o-preparo.md`.
  Cada doc vale sozinho: sem o modal, o agente não teria o que mandar clicar; com o modal, um usuário sem
  agente clica do mesmo jeito.
- `badavatar-dispositivo-preparado-aparece-como-nao-formatado-no-xbox-360_2026-10-08T17-09.md` (`retest/`)
  cita o modal só como histórico. Aquele defeito é o console ler "Não formatado" um pendrive FAT32 válido.
  Aqui o pendrive deixa de ser FAT32 no PC.
- A mensagem "desconectou ou falhou no meio da cópia" está certa para a falha real de USB. Aqui o diagnóstico
  ficou errado porque a causa foi a formatação concorrente. Isso entra como tarefa T3, não como doc separado.

## Análise para a correção (2026-11-28)

Símbolos abertos:

- `fat32Format.ts::buildGuardedWindowsFat32Script`: script elevado único; `try` → `catch` (log + `exit 1`) →
  `finally` (`Restore-Fat32RawWriteProtection`), e o `finally` roda também no caminho do `exit 1`. O ramo
  `> 32 GB` cria a partição crua (`$rawPartitionCmds`) antes do `Invoke-Fat32FormatTool` e, na falha, devolve
  NTFS. A conferência final (FAT32, MBR, partição única) roda **antes** do `finally`.
- `fat32Format.ts::Invoke-Fat32FormatTool` (PowerShell): até 5 tentativas `"Y" | & $fatExe "X:"`, cada uma
  depois de `Close-ExplorerWindows`, que fecha só janelas de pasta (`Shell.Application.Windows()`), **não** o
  modal.
- `fat32Format.ts::formatWindowsFat32`: emite `"Formatando para FAT32…"` (percent 8) antes do script elevado. O
  status chega sem tradução à tela por `badAvatarUsbService.ts:679` e `fixedBadAvatarPreparationService.ts:690`
  (`onProgress({ status: progress.status, ... })`). Nenhum teste fixa o texto.
- `scripts/vhd-format-test/run-elevated.ps1` + `generate.cjs --verify`: S4/S5 são os cenários `> 32 GB`; o harness
  roda elevado (UAC), e esta sessão **não** é elevada (`net session` falha), então a bateria fica para o dono.

Comandos que provaram algo:

- `LoadString(shell32.dll, id)` com `LoadLibraryEx(..., 0x22)` neste Windows pt-BR (script em scratchpad):
  **4097** = `Formate o disco na unidade %c: para poder usá-lo.`, **4124** = `Deseja formatar?`, **4126** =
  `Formatar disco`. É o texto do print [206591]; dá para achar o modal pelo texto do próprio Windows, em
  qualquer idioma, trocando `%c` pela letra.
- `sc query ShellHWDetection` → `RUNNING`, `STOPPABLE`.

Hipóteses:

- (a) parar `ShellHWDetection`: padrão comum em script de disco, mas há relato de Windows em que o modal
  apareceu mesmo assim (Microsoft Tech Community, "Unable to suppress confirmation popups in PowerShell for
  Format-Volume"). **Sozinha não basta.** Mantida como primeira defesa.
- (b) volume sem letra para o `fat32format`: **descartada**. O utilitário recebe `X:` e abre `\\.\X:`; mudar isso é
  trocar o caminho de escrita que acabou de ser estabilizado (acesso negado, 2.12.62).
- Voltar ao NTFS prévio: **descartada**, é o `GetLastError()=5` documentado no próprio script.

O que fazer:

1. **T1**: no ramo `> 32 GB`, `Suspend-ShellHardwareDetection` antes da partição crua e
   `Resume-ShellHardwareDetection` no `finally`, adotando sobra de execução morta (serviço parado com início
   automático), como a liberação do Defender. Teste: unidade que confere a ordem (suspende antes de
   `$rawPartitionCmds` e religa no `finally`) e a adoção da sobra.
2. **T2a**: `Close-FormatPrompt X`: helper C# (`Add-Type`, uma vez) que acha diálogo `#32770` com o texto 4097
   (letra trocada) ou botão 4126 e manda `WM_COMMAND IDCANCEL`. Chamado depois de cada tentativa do
   `fat32format` e no `finally`, depois de religar o serviço. Teste: executa o helper contra uma `MessageBox`
   real aberta por outro processo com o texto do modal e confere que fecha. Sem elevação, roda neste PC.
3. **T2b**: status `"Formatando para FAT32…"` ganha *"Se o Windows pedir para formatar o disco, clique em
   Cancelar."*, para o intervalo em que o modal ainda pode estar aberto durante o `fat32format`.
4. Bateria VHD: `run-elevated.ps1` grava o estado do `ShellHWDetection` depois de cada cenário; o `--verify`
   exige `Running` em todos e a linha de suspensão no log de S4/S5. Roda o dono, elevado.
5. **T3 fica fora desta correção**: com o modal suprimido ou fechado, a formatação concorrente deixa de ter
   gatilho no preparo; só sobra o usuário formatar por conta própria no meio da cópia.

## Tarefas propostas / Próximos passos

- **T1 — suprimir o modal sem voltar ao NTFS prévio** (`fat32Format.ts`, ramo `> 32 GB`). Hipóteses, **nenhuma
  verificada**:
  - (a) parar o serviço `ShellHWDetection` durante o `clean`…`fat32format` e religar no `finally` (o script já é
    elevado e já usa `finally` para desfazer a liberação do Defender);
  - (b) entregar o volume ao `fat32format` sem letra montada no Shell, se o utilitário aceitar caminho de volume
    (`\\?\Volume{GUID}`). É preciso abrir o fonte ou a ajuda do `fat32format` antes.
  - Teste: bateria em VHD com elevação (`src/electron-app/scripts/vhd-format-test/run-elevated.ps1`) em disco > 32 GB, conferindo
    que o modal não aparece (ou que `ShellHWDetection` volta a `Running` também quando o formatador falha).
- **T2 — se o modal ainda puder aparecer, fechá-lo ao fim do preparo e avisar na UI**: texto no "Formatando
  para FAT32..." do tipo *"Se o Windows pedir para formatar o disco, clique em Cancelar: o programa já está
  formatando."* Teste: snapshot do texto da tela de preparo.
- **T3 — detectar a reformatação externa**: quando a cópia falha com `UNKNOWN`/`ENOENT` em `D:\apps\...` e
  `Get-Volume` mostra sistema de arquivos ≠ FAT32, dizer "o disco foi formatado por fora do programa" em vez de
  "desconectou". Teste: unidade do mapeamento de erro com `lstat UNKNOWN` + volume NTFS.
- Corrigir a "Ressalva assumida" no CHANGELOG/AGENTS quando T1 ou T2 entrar.

## Evidência — chamado #473 (2026-12-01): cliente na 2.12.134, antes do fix; compatível, não provada

O cliente usa uma versão **anterior** ao fix (2.12.134 < 2.12.138), então este doc fica em `retest/`. Esta evidência
não conta contra o critério 3 ("nenhum novo caso").

- **Cliente:** chamado **#473**, sessão `26311540142175@lid`. Notebook Windows 10 19045, Companion **2.12.134**, HD
  externo de **500 GB** "JMicron Generic" (D:), bem acima de 32 GB.
- **Preparo 1** (`2026-11-29 16:49-16:51` UTC, RGH, "Formatar antes"): deu certo. `verificacao fisica pos-gravacao
  concluida em D:\: 2/2` e `recibo do preparo gravado: modo rgh, pacote 1.3, layout ok`.
- **Preparo 2** (`22:55:53` → `22:56:50`, `modo=rgh; formatar=true`): falhou aos 80% da cópia da Aurora, com
  `ENOENT: no such file or directory, rename 'D:\.xbox-downloader\staging\...\Aurora\Plugins\WebRoot\js\vendor.js.partial'
  -> '...vendor.js'` (telemetria **15144**, `prepareFixedBadAvatarDevice` →
  `simulatedTransactionalWriter.js::copyAndVerify`).
- **Preparo 3** (`22:58:23` → `22:58:38`, `formatar=true`): falhou aos 22%, em "Verificando arquivos conflitantes na
  raiz", com `ENOENT: no such file or directory, scandir 'D:\'` (telemetria **15145**,
  `rootBootConflicts.js::quarantineConflictingRootBootEntries`).
- **O HD não caiu:** nos dois preparos, o log `APP_USB` mostra `D:\:permitida` a cada 5 s, e `enumeracao fisica
  encontrou 1 unidade(s): D:\` aparece segundos antes e depois de cada falha. Arquivo e raiz sumiram com o volume
  presente. É a assinatura da formatação concorrente descrita em T3 (a 15067 do #464 era `lstat UNKNOWN` no meio da
  cópia da Aurora).
- **Não provado:** não há print nem mensagem do cliente entre 22:33 e 00:33, então não se sabe se o modal apareceu ou
  se ele clicou em "Formatar disco". Fica como hipótese compatível.
- **Consequência que importa ao suporte:** depois de 22:58 o estado da raiz do HD é desconhecido. Pode ter ficado sem
  Aurora/`launch.ini`, porque o preparo 2 formatou e parou aos 80% da cópia. No dia seguinte o console abriu o painel
  oficial e listou o jogo em Armazenamento, mas a Aurora não abriu **[209488-209564]**.
- **Atualização (2026-12-01, telemetria 15210-15224, mesmo `hostname`, 2.12.134):** o HD foi apagado e depois formatado
  **por fora do app**, várias vezes.
  - **Até 02:23 UTC de 30/11:** a varredura `APP_BROWSE` achava 4 jogos (`GTA V - 545408A7`,
    `Battlefield - Bad Co. 2 - 454108A8`...).
  - **13:17 UTC:** o console ainda listava `gtav 7,7 GB` **[209564]**.
  - **14:10 UTC:** de volta ao PC, a varredura acha **0 jogos**. O app ficou parado entre 02:29 e 14:09, então o
    apagamento aconteceu fora dele.
  - **14:15:** o layout chega `tipo 4, offset 0, SUPERFLOPPY, 500107862016 bytes`, formato que o app não grava.
  - **Entre 14:16 e 15:07:** 8 preparos RGH seguidos falham. Mensagens: `ENOENT` no `rename` (90%),
    `detectado: NTFS`, `lstat UNKNOWN` no staging e nas transactions, *"voltou a aparecer, mas ainda não está em
    FAT32"*, `detectado: exFAT`. A partição passa a ter **250057064448 bytes** (metade do disco).
  - O volume troca de sistema de arquivos **durante** os preparos: é a formatação concorrente de T3, agora com NTFS,
    exFAT e repartição. A cliente do #464 fez o mesmo pelo modal.
  - **Último estado visto:** exFAT, 250 GB. O Xbox não lê.
  - No WhatsApp, 01/12 18:24 UTC: *"Baixei outros jogos tbm e nem aparecem no hd"* **[213207]**.
  - Continua sem prova de quem formatou (o modal do Windows, o Gerenciamento de Disco ou o próprio Xbox em
    Armazenamento).
- **Por que o cliente refez o preparo:** a Fila mostrou "confira a conexão USB" para uma release incompleta. Bug à
  parte em
  [../open/electron-renderer-fila-mostra-erro-de-usb-para-release-incompleta-porque-eio-casa-com-veio_2026-12-01T14-33.md](../../aberto/electron-renderer-fila-mostra-erro-de-usb-para-release-incompleta-porque_2026-12-01T14-33/electron-renderer-fila-mostra-erro-de-usb-para-release-incompleta-porque_2026-12-01T14-33.md).

## Evidência de campo — chamado #585 (2026-12-13): falha no preparo na 2.12.149, defeito diferente (não reabre)

**Não reabre (revisão da sessão principal, 2026-12-13):** no #585 o volume ficou em FAT32 depois da formatação (`[235236]`), que é o que o fix `dbade1f` promete, e a condição de reabertura deste doc (`lstat UNKNOWN` com o volume **fora** de FAT32) não aparece. A parada a 22% com `ENOENT: scandir 'D:\'` virou bug novo: [[badavatar-preparo-com-formatar-para-em-22-scandir-da-raiz-enoent-depois-do-fat32_2026-12-13T13-50]]. A evidência abaixo fica como histórico.

- **Chamado:** #585 (Problema: #45), sessão `182205548634238@lid`, `XBOX360_AGENT`. App do cliente na **2.12.149** (print `[235107]`: "Xbox 360 Companion 2.12.149"), o app anterior era provavelmente a 2.12.143 (telemetria 16424, 12/12 19:28 UTC, "O Windows ainda está reconhecendo seu pendrive ou HD"; atribuição por horário, não provada).
- **Hardware:** HD externo de 500 GB (`D:\ — Mass Storage Device (465.8 GB)`), igual ao do #473 (500 GB, `D:`).
- **Sintoma:** com "Formatar antes" marcada, o app formata (print `[235236]`: `FAT32 / 465.6 GB livres`), mas o preparo para: *"A formatação já apagou o seu pendrive ou HD (D:), mas o preparo parou antes de terminar ... Não foi possível gravar no seu pendrive ou HD (D:) porque ele desconectou ou falhou no meio da cópia"* **[235237]**, **[235240]**. Citação do cliente: *"Já tentei transferir para o Hd umas 10 vezes mas não vai"* **[235064]**, *"Travou de novo"* **[235237]**. Em 12/13 12:48 ainda sem solução **[236213]**.
- **Telemetria da conta (2d):** a conta do cliente (2151) não tem erros; o erro dele não chegou na telemetria, ou chegou sem `account_id`. **Não há log do aparelho dele.**
- **Mesma assinatura em outros clientes na 2.12.149 (telemetria, sem relação provada com o #585):**
  - `16427` (12/12 20:20:48 UTC, `ElectronApp v2.12.149`): `falha no preparo: modo=badavatar; formatar=true; unidade=D:\; fase=Verificando arquivos conflitantes na raiz do dispositivo… (22%); ENOENT: no such file or directory, scandir 'D:\'`, com `enumeracao fisica encontrou 1 unidade(s): D:\` 0,3 s antes e `layout do disco: MBR ... tipo 12 ... FAT32, 500105740288 bytes -> o Xbox 360 le` logo antes. É literalmente a assinatura do preparo 3 do #473 (telemetria 15145): o `D:\` está listado e o `scandir` falha.
  - `16499` (12/13 06:03:56 UTC, 2.12.149): mesma linha, `unidade=D:\`, 22%.
  - `16540` (12/13 15:08:41 UTC, 2.12.149): mesma fase, `unidade=G:\`, depois de uma formatação cancelada por falta de elevação (15:07:30); pode ser outro caso, listado por completo.
- **O que este doc afirmava e o campo desmente:** "sem o modal, a formatação concorrente perde o gatilho no preparo" (Status, T3 não feita). Na 2.12.149 o `scandir` de `D:\` ainda falha logo depois da formatação, com o volume enumerado; **a causa dessas ocorrências não foi provada** (não se sabe se o modal do Windows apareceu nem se algo religou o volume). Hipóteses nenhuma verificada; o que falta medir é o `ShellHWDetection` e o estado do volume no instante do `scandir`, com o log `APP_BADAVATAR` completo de um cliente real.
- **Pendente:** (1) ~~reabrir este doc~~ descartado, ver o bug novo acima; (2) o T3 deste doc (detectar a reformatação externa e dizer "o disco foi formatado por fora") não cobre este caso, porque o volume está em FAT32; (3) o texto "desconectou ou falhou no meio da cópia" é impreciso quando o HD continua listado.
- **Lado do agente (não é bug deste doc):** o agente tratou o 1º aviso como "falha conhecida já corrigida nas versões novas" **[235066]** — verdadeiro para o 2.12.143 → 2.12.144 — e, depois do erro na 2.12.149, escalou corretamente **[235239]**, **[235242]**. Sem caso candidato.
