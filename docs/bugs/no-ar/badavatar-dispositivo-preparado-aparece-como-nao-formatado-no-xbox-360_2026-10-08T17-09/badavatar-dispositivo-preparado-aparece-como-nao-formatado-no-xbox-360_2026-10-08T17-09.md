---
movido_por: Luis Tiago - 2026-12-11 - "Migrar + init"
---
# Bug: o Xbox 360 mostra como "Não Formatado" um pendrive que o Companion declarou pronto — e o app não confere o layout de disco que o console lê

## Status

- **Status:** Em reteste (movido de volta de `open/` para `retest/` em 2026-11-08).
- **Corrigido em:** release 2.12.117 (commits `46cb81b` e `91a45a3` [T7]).
- **Onde:** `src/electron-app/infrastructure/fat32Format.ts` (`buildGuardedWindowsFat32Script` e `Repair-Fat32MbrType`). Dispositivos que chegam com partição de tipo ≠ 11/12 têm a tabela recriada do zero, e se o comando `Set-Partition -MbrType 12` for recusado pelo Windows (*Not Supported*), o script faz fallback resiliente para `diskpart` com `set id=0C override`.
- **Evidência:** Bateria de testes em VHD com elevação administrativa cobrindo os cenários S1 a S9 (9/9 pass, commit `8f643d3`). Suíte unitária `test:safety` 100% verde (360/360).
- **Falta para `closed/`:** Validação contínua na telemetria de produção (`errors` com falhas de `Set-Partition` zeradas a partir da v2.12.117) ou prova em hardware físico.

**Era: em retest** (pipeline 20261010-2242, teste rodada 1 aprovado em 2026-10-12 01:30). A causa raiz do caso 1
(#153) continua **não provada**: o que foi corrigido é o defeito provado no código e o diagnóstico.

- **Commits do fix:** T1 `a6ac2df` (formatador garante MBR) e T2 `5c08a61` (portão de layout), já em
  `origin/main` antes desta execução; T3 `6169e1d` (2026-10-12 01:14), nesta execução: o recibo do preparo grava
  o layout do disco que o portão conferiu.
- **Onde (T3):**
  - `src/electron-app/infrastructure/preparationReceipt.ts::PreparationDiskLayout` / `buildPreparationReceipt`:
    campo opcional `diskLayout` (12 campos, sem serial). A chave só entra quando vem, e o recibo continua fora
    do plano transacional;
  - `src/electron-app/services/fixedBadAvatarPreparationService.ts::requireXboxReadableLayout`: devolve
    `{ verdict, device }`, com a linha física quando ela foi lida;
  - `prepareFixedBadAvatarDevice` passa isso ao recibo, dentro do `try` que nunca derruba o preparo.
- **Evidência:** `C:\projects\.bugfix-xbox360\evidencia\20261012-0117-badavatar-dispositivo-preparado-aparece-como-nao-formatado-no-xbox-360_2026-10-08T17-09\`
  - **Offline + controle positivo:** `node --test tests/unit/*.test.cjs` depois do `build` do helper deu
    326 pass / 0 fail (`t3-node-unit-fix.txt`). O comportamento da base foi simulado no `.js` compilado: sem
    `diskLayout` e com o portão devolvendo `undefined`, **3 testes novos falham** (os dois do portão e o do
    recibo). Mutações:
    - portão devolvendo a linha recebida → cai o teste do pendrive nativo;
    - recibo sempre com `diskLayout: fields.diskLayout` → **sobrevive**. É mutante equivalente: o
      `undefined` some no `JSON.stringify`, e o arquivo gravado sai idêntico;
    - com a chave presente com valor (`?? null`) → cai o `deepEqual` do teste antigo, que trava o contrato
      do arquivo.

    O `.js` foi restaurado (`cmp` idêntico).
  - **T2 (caminho do cliente, sem disco):** `e2e-badavatar-tela.cjs`, rodado com `electron .` da lane, como no
    `npm start`. Caminho: Modo de Instalação → Xbox Bloqueado ou LT → Avançar → Gravar em um Pendrive ou HD. A tela
    "Prepare seu pendrive ou HD" / "Dispositivo conectado" renderizou (`02-badavatar-usb.png`). O `E:\` conectado
    só foi **listado**: nada foi escolhido nem preparado, e o log não tem nenhum evento `BADAVATAR`. O backend
    em execução era `lanes\wt-1\dist\godsend-windows-x64.exe`, com o banner
    `Xbox 360 Companion Backend Server v2.12.110` no log, e respondeu HTTP na `serverPort`. O sinal do sintoma
    (o layout que não sai da máquina) só aparece num preparo real e foi provado na unidade (controle acima).
  - **T3:** `go test -count=1 ./...` em `src/server` deu rc 0, com 9 pacotes `ok` (`t3-go-test.txt`). A
    `test:safety` equivalente (o `tsc` e o `renderer:typecheck` pelo `build` do helper, mais a bateria node)
    deu 326/0, contra 258/0 na linha de base de 2026-10-09; os testes a mais vieram de bugs posteriores.
  - **T4:** na janela 04:28–04:30Z (`log-janela-teste.txt`) aparecem só o CSP da fonte do Google, no renderer,
    e o `QUEUE RESUME` do `pending_queue` da lane. Os dois existem sem o fix: o renderer e o Go não foram
    tocados. Nenhum erro novo é atribuível ao fix.
- **Falta para `closed/`:**
  - versão publicada: subir a versão e rodar `build-and-upload.ps1` (do dono);
  - prova em pendrive real: `.xbox-downloader/preparo.json` com `diskLayout`, mais o teste GPT → MBR de T2
    ("Teste em hardware — passo 2");
  - T5 no #153, com o cliente;
  - o Xbox listando "Dispositivo USB — N GB livres";
  - decisão do dono sobre T4: canal para evento de sucesso;
  - orientação do suporte no `digitalstoregamesproject` (o resto de T6).

- **Detectado em:** 2026-10-08 17:09 (chamado **#153**, sessão `81325272899783@lid`; prints repassados pelo dono)
- **Origem:** conversa de suporte e prints da cliente + leitura de `infrastructure/fat32Format.ts::buildGuardedWindowsFat32Script`, `services/fixedBadAvatarPreparationService.ts::prepareFixedBadAvatarDevice` / `waitForFormattedDevice`, `infrastructure/windowsUsbDeviceService.ts` (`ENUMERATE_USB_SCRIPT`) e do histórico de `fat32Format.ts` (`git log` / `git show`)
- **Errors (serviço):** N/A — o preparo **terminou com sucesso**, e preparo bem-sucedido não reporta nada
- **Classe:** fail (o console não lê o dispositivo) + diagnóstico (nenhum dado do layout do disco sai da máquina do cliente)
- **Severidade:** **P1 — Alto** (matriz de [`bug-triage.md`](../../../agents/skills/bug-triage.md)): bloqueio total — sem leitura do pendrive não há perfil `ABadAvatar`, nem Aurora, nem jogo. No #153 a cliente já falou em reembolso (`[134109]`)
- **Versões:** a cliente não informou; o preparo foi em 2026-10-08, com a série 2.12.10x no ar. Código lido no HEAD `002d3c8` (2.12.109)
- **Reincidência:** 2 casos confirmados com o mesmo print depois de um preparo concluído (ver "Evidência"). Mesma família de sintoma do bug aberto [`badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20.md`](../../aberto/badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20/badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20.md): lá o console **lê** o pendrive e o perfil não aparece; aqui o console **não lê** o pendrive

## Sintoma

Relato do dono: a cliente preparou o pendrive no Companion (com formatação), ligou o Xbox com o pendrive e
*"nada aparece, apenas o logo do Xbox"* — nem o perfil `ABadAvatar`, nem a Aurora.

Na conversa (horários UTC):

- `[134886]` 18:13 — *"Coloquei de novo tá nessa tela congelada"*, com print do logo de inicialização do Xbox parado;
- `[134890]` 18:16 — *"Tirei sem o pen drive abre normal com pendrive acontece a msm coisa"*;
- `[134903]` 18:39 — *"abriu sem travar mas não aparece aurora nem o nome do pendrive"*;
- `[134905]` 18:41 — *"Apareceu o pendrive escrito Não formatado"*, com o print `[134907]`:
  *Dispositivos de Armazenamento* → *Unidade de Memória 2,3 GB livres* · **Não Formatado** · *Jogos Salvos na Nuvem*.

Dois comportamentos com o mesmo pendrive: em parte das partidas o console **trava no logo**; nas outras,
liga normalmente e lista o pendrive como **Não Formatado**.

## Evidência

### A régua: "o console lê" × "o console não lê"

Na tela *Configurações → Sistema → Armazenamento* do Xbox 360:

- dispositivo **legível** aparece como **"Dispositivo USB — N GB livres"**. Prints de clientes: `[73655]` 15,3 GB,
  `[88967]` 14,4 GB, `[95058]` 7,1 GB, `[96017]` 52,8 GB, `[106887]` 17,9 GB, `[111073]` 58,3 GB,
  `[120674]` 28,7 GB, `[127275]` 222 GB;
- dispositivo **ilegível** aparece como **"Não Formatado"**, sem tamanho;
- a **"Unidade de Memória"** dessa tela é a memória interna do console, não o pendrive: no #153 ela mostra os
  mesmos 2,3 GB livres com o HD conectado (`[133594]`, 07/10) e com o pendrive (`[134907]`, 08/10).

### Caso 1 — chamado #153 (`81325272899783@lid`), 2026-10-08

| Fato | Prova |
|---|---|
| Pendrive genérico: o Gerenciador de Dispositivos o chama **"Mass Storage Device USB Device"**, fabricante **"Mass"**; 30200 MB, removível | prints do dono (abas *Geral* e *Volumes*); `[134977]`, `[134982]` |
| O Windows lê: **FAT32**, rótulo `BADAVATAR`, 733 MB usados de 31.650.201.600 bytes | print *Propriedades de BADAVATAR (G:)*; `[134911]` *"Sim sistema de arquivos FAT32"* |
| **Estilo de partição: MBR**; um único volume, `BADAVATAR (G:)` 30200 MB; **espaço não alocado: 0 MB** | print da aba *Volumes* depois de *Popular* (`[134982]`, repassado pelo dono) |
| Preparo no modo **Bloqueado/LT**, completo: raiz com `.xbox-downloader`, `apps`, `Aurora`, `BadUpdatePayload`, `Content`, `games`, `launch.ini`, `lhelper.xex`, `UsbdSecPatch.xex` | print da raiz (dono). `BadUpdatePayload` e `apps` só são gravados fora do modo RGH ([`fixedBadAvatarPreparationService.ts:480-482`](../../../../src/electron-app/services/fixedBadAvatarPreparationService.ts#L480-L482)) |
| O app confirmou o perfil do exploit no dispositivo: *"Desbloqueio BadAvatar encontrado — O perfil ABadAvatar está gravado neste dispositivo"* | `[134921]`; a frase é a do estado `preparado-bloqueado-lt` ([`preparedDeviceCopy.ts:33`](../../../../src/electron-app/services/preparedDeviceCopy.ts#L33)), que confere o perfil contra o manifesto |
| Avatares coloridos; console sem Wi-Fi e sem cabo | `[133584]`, `[133582]` |
| No Xbox: **Não Formatado**; às vezes trava no logo, só com este pendrive | `[134907]`, `[134967]`; `[134886]`, `[134890]` |

Antes deste pendrive, em 07/10, a cliente tentou um **HD de 465,8 GB**, que o app também listou como
*"Mass Storage Device"* (`[133560]`), com arquivos pessoais que ela queria manter (`[133533]`). Esse preparo
**não terminou** (raiz vazia, `[134233]`), e o Xbox também mostrou "Não Formatado" (`[133594]`). **Esse episódio
não conta como caso:** o HD não chegou a ser preparado.

### Caso 2 — `45367823446171@lid`, 2026-09-10

| Fato | Prova |
|---|---|
| HD de 4 TB; depois do preparo o volume ficou com metade do tamanho (teto de 2 TiB do MBR) | `[103979]` *"O tamanho do drive continua diminuído pela metade"* |
| Formatação acidentada antes de dar certo: NTFS, `fat32format` com acesso negado, acesso controlado a pastas | `[103977]`, `[103988]`, `[104000]`, `[104066]` |
| Preparo concluído; o Windows lê FAT32, 743 MB usados, 1,99 TB livres, rótulo `BADAVATAR (D:)` | `[104182]`–`[104185]`, `[104212]`, `[104214]` |
| No Xbox: **Não Formatado**; avatares coloridos | `[104208]`, `[104249]`; `[104222]` |
| O console era **RGH** (tela do XeLL); no dia seguinte um **pendrive** preparado funcionou, e o HD de 4 TB *"travou. Não estava lendo"* | `[104794]`; `[106430]`–`[106436]`; `[106444]` |

O estilo de partição não foi pedido. O volume cortado em ~2 TB indica MBR: em GPT o Windows mostraria ~3,64 TiB.
**Este lid está na tabela do bug do perfil como "preparado em modo RGH".** O modo estava mesmo errado, mas antes
disso o console nem lia o HD.

### Varredura das conversas

Feita pelo `/diag/query` (cliente `chamado.py` da skill `triagem-chamados`), em 2026-10-08:

1. ```sql
   SELECT id, main_phone, role, dttime, LEFT(message, 400) AS msg FROM Wpp_proccess
   WHERE (message LIKE '%não formatad%' OR message LIKE '%nao formatad%'
          OR message LIKE '%unformatted%' OR message LIKE '%precisa ser formatad%') ORDER BY id
   ```
   → **25 linhas**. Prints do Xbox com "Não Formatado" vêm de 3 lids: os dois casos acima e `243894113562743`.
2. `role='customer'` com `Dispositivo USB`, `Configurar agora`, `Configurar Dispositivo`, `marca 0`,
   `não reconhece o pen/hd`, `xbox não reconhece` → **112 linhas**. Filtradas para telas de armazenamento do console
   e alegações de "não reconhece" desde 2026-08-01, sobraram **24**, lidas na janela de cada conversa.
3. `wpp_support_ticket` de origem Xbox com `formatad`, `reconhec` ou `armazenamento` na abertura ou no resumo → só
   os chamados da cliente do caso 1 (#132, #150, **#153**).

Relatos parecidos que **não** são este bug:

| lid | data | por quê |
|---|---|---|
| `243894113562743` | 2026-08-21 | HD WD de 1 TB mostrado "Não Formatado" **antes** de ser preparado; a formatação seguinte falhou (`[80287]`, erro de `Int32` no `fat32format`). Outro HD, preparado, funcionou (`[81632]`) |
| `149482142482522` | 2026-09-05 | HD em **NTFS** (`[97777]`); preparado com formatação, a Aurora abriu e o jogo rodou (`[98140]`, `[98152]`) |
| `182205548634238` | 2026-09-16 | pendrive de 58,6 GB **lido** pelo console (`[111073]`, "Dispositivo USB 58,3 GB"); o problema era o perfil não aparecer → bug do perfil |
| `4144962261138` | 2026-08-25 | quem não reconhecia era o **app** (*"fica só verificando pen drive"*, `[84052]`) → família da enumeração USB |
| `184301425549488` | 2026-08-08 | pendrive formatado pelo próprio cliente; "o jogo não aparece", sem print do armazenamento — não classificável |
| `157135807738048` | 2026-09-13 | relato único, sem continuação |

## Defeito provado no código — que NÃO é a causa provada dos dois casos

### O preparo não confere o que o console exige

O Xbox 360 lê FAT32 em **MBR** (invariante do projeto, seção `fat32Format.ts` do `AGENTS.md`). O preparo só
confere o **sistema de arquivos**:

- **com "Formatar antes":** o script elevado termina conferindo só `FileSystem = FAT32` e o rótulo
  ([`fat32Format.ts:421-437`](../../../../src/electron-app/infrastructure/fat32Format.ts#L421-L437)). Depois,
  `waitForFormattedDevice` confere reaparecimento, capacidade e FAT32
  ([`fixedBadAvatarPreparationService.ts:346-374`](../../../../src/electron-app/services/fixedBadAvatarPreparationService.ts#L346-L374));
- **sem "Formatar antes":** só FAT32
  ([`fixedBadAvatarPreparationService.ts:449-451`](../../../../src/electron-app/services/fixedBadAvatarPreparationService.ts#L449-L451)).

A enumeração **já lê** o estilo de partição (`PartitionStyle = [string]$disk.PartitionStyle`,
[`windowsUsbDeviceService.ts:295`](../../../../src/electron-app/infrastructure/windowsUsbDeviceService.ts#L295);
campo `partitionStyle` em [`deviceSafetyPolicy.ts:30`](../../../../src/electron-app/infrastructure/deviceSafetyPolicy.ts#L30)),
mas nenhuma decisão o usa. Três coisas nem são lidas:

- quantas partições o disco tem (a enumeração só pega as que têm letra, linha 271);
- o byte de tipo da partição no MBR;
- o tamanho de setor lógico.

Resultado: um pendrive em GPT, ou com uma segunda partição sem letra, sai como "preparado" e o console não o lê.

### Desde a 2.12.64 o formatador deixou de recriar a tabela de partições

**Até a 2.12.63** (ex.: `90a3265`, de 2026-08-20), todo preparo com formatação rodava:

```
diskpart: select disk N → attributes disk clear readonly → clean → create partition primary → assign letter
fat32format X:
```

O `clean` apaga a tabela inteira, e o diskpart inicializa em MBR (o padrão dele) o disco que ficou sem tabela.
Qualquer que fosse o estado de chegada (GPT, várias partições), o pendrive saía MBR com partição única. Essa
garantia era **efeito colateral**: o script nem tinha `convert mbr`, e nada no código, nos comentários ou nos testes
dizia que aquilo era requisito.

**Na 2.12.64** (entrada do CHANGELOG de 2026-09-03; commit `9d82b3f`, de 2026-09-05, mensagem `*`), o formatador
virou uma cascata:

- **até 32 GB** ([`fat32Format.ts:255-348`](../../../../src/electron-app/infrastructure/fat32Format.ts#L255-L348)):
  `Format-Volume` na **partição existente** → se falhar, `fat32format.exe` → `format.com` → só então
  `diskpart clean` + `convert mbr`. Como o `Format-Volume` quase sempre funciona, o passo que garantia o MBR quase
  nunca roda;
- **acima de 32 GB** ([`fat32Format.ts:349-419`](../../../../src/electron-app/infrastructure/fat32Format.ts#L349-L419)):
  `fat32format` na partição existente. O `clean` só roda se não houver volume (linha 373) ou se o `fat32format`
  falhar (linha 386). O commit `b890166` (2026-09-10) mexeu nesse trecho e manteve a condição.

**Por que mudou.** Pelo CHANGELOG 2.12.62–2.12.65, quatro versões no mesmo dia tentaram fazer a formatação parar de
falhar no PC do cliente:

1. depois do `clean`, a partição nova fica sem sistema de arquivos por um instante; o Windows abria o modal
   *"Formate o disco na unidade X:"* e o Explorer/AutoPlay segurava a unidade;
2. com a unidade presa, o `fat32format` falhava com `GetLastError()=32`;
3. o `diskpart` dava "acesso negado" sem dizer por quê.

A saída escolhida foi não recriar a partição: o `Format-Volume` não deixa a unidade sem sistema de arquivos, então
não há modal nem bloqueio. A 2.12.65 acrescentou `convert mbr`, mas **só no último recurso**. Não há bug doc dessas
falhas, nem registro de teste em console depois da mudança.

Outra diferença da mesma versão: até 32 GB, quem escreve o FAT32 passou a ser o formatador do Windows, e não mais o
`fat32format` da Ridgecrop. FAT32 feito pelo Windows é o caminho oficial de pendrive para o Xbox 360. Fica anotado
aqui só para não ser redescoberto.

**Os docs afirmam a garantia que o código perdeu.** O `AGENTS.md` (seção `fat32Format.ts`) e o
[`CAPACIDADE-E-ESPACO.md`](../../../CAPACIDADE-E-ESPACO.md) dizem que *"os quatro caminhos de `diskpart` usam
`convert mbr`"*. É verdade, mas o caminho principal não passa pelo `diskpart`.

## Causa raiz — NÃO provada

O defeito acima é real e precisa ser fechado: é ele que impede o app de garantir o requisito do dono. Mas ele **não
explica o caso 1**, porque o disco da cliente já está em MBR, com partição única.

### Hipóteses descartadas

| Hipótese | Por que caiu |
|---|---|
| Pendrive do #153 em **GPT**, que a 2.12.64 não converte | aba *Volumes* (`[134982]`): **MBR** |
| Segunda partição escondida no pendrive | aba *Volumes*: um volume, 0 MB não alocado |
| Preparo incompleto ou no modo RGH | o app confirmou o perfil gravado (`[134921]`); a raiz tem `BadUpdatePayload` e `apps` |
| A "Unidade de Memória" da tela do Xbox é o pendrive | é a memória interna do console: 2,3 GB livres com qualquer dispositivo; o pendrive é a linha "Não Formatado" |
| Sistema de arquivos errado | o Windows mostra FAT32 (`[134911]` e print das propriedades) |

### Hipóteses em aberto, da mais barata de testar para a mais cara

- **H1 — o pendrive não é compatível com o console.** Nome genérico (*"Mass Storage Device"*, fabricante
  *"Mass"*), layout correto no Windows, e o console **trava no logo só com ele**. Testes:
  (a) o mesmo preparo num pendrive de marca (SanDisk/Kingston, até 32 GB), no mesmo console;
  (b) *Testar Capacidade* (botão verde da aba de jogos do pendrive, [`UsbGamesPage.tsx:434-443`](../../../../src/electron-app/renderer/components/UsbGamesPage.tsx#L434-L443)) do Companion (`fakeDriveProbeService`) neste pendrive.
- **H2 — o byte de tipo da partição no MBR não é FAT32** (`0x0B`/`0x0C`). O `Format-Volume` reformata a partição
  existente, e **não verifiquei** se ele reescreve esse byte (nem o `fat32format`). Teste no PC, sem formatar nada:
  `Get-Partition -DriveLetter G | Format-List MbrType,Offset,Size` (12 = FAT32 LBA; 7 = NTFS/exFAT).
  *(2026-10-08, VHD: partindo de tipo 7, `Format-Volume` e `fat32format` gravaram o tipo 12 sozinhos. Isso
  enfraquece H2, mas não a descarta: falta pendrive real e `format.com`. Ver "Teste em VHD".)*
- **H3 — setor lógico diferente de 512 bytes.** Teste:
  `Get-Disk -Number <n> | Format-List LogicalSectorSize,PhysicalSectorSize,Model,FirmwareVersion`.
- **H4 (caso 2) — FAT32 de ~2 TB.** HD de 222 GB em FAT32 é lido (`[127275]`), mas não há caso lido acima disso. O
  console do caso 2 era RGH, e o pendrive dele funcionou.

Sobre o travamento no logo: se o console tivesse lido o pendrive e o exploit travasse, a mesma mídia não apareceria
como "Não Formatado" na partida seguinte. Os dois sintomas juntos apontam para a leitura do dispositivo, não para o
exploit. Isso é inferência, não prova.

## Correção planejada — "preparado" passa a significar "o console lê"

O requisito do dono: depois do preparo, o pendrive/HD tem de funcionar no Xbox 360 sem mais nada. O app **pode
garantir** o layout do disco. Ele **não pode garantir** o hardware, mas pode detectar, registrar e avisar.

- **T1 — Portão de layout antes de declarar "pronto"**, nos dois caminhos (com e sem formatar), em
  `prepareFixedBadAvatarDevice`, antes do plano de escrita. Exige:
  - `partitionStyle = MBR`;
  - **uma** partição no disco;
  - tipo da partição FAT32 (`MbrType` 11 ou 12);
  - setor lógico de 512 bytes;
  - FAT32;
  - volume ≤ 2 TiB.

  Sem formatar, a reprovação manda marcar "Formatar antes". Formatando, a reprovação é bug do formatador e tem de
  chegar à telemetria. Os dados vêm do `ENUMERATE_USB_SCRIPT`, sem nenhum script novo:
  - `PartitionCount`, da chamada `Get-Partition -DiskNumber` que já existe (antes do filtro por letra);
  - `MbrType`, `LogicalSectorSize` e `PhysicalSectorSize`, propriedades dos objetos que o script já lê.

  **Corrigido na implementação:** num pendrive o preparo não roda o `ENUMERATE_USB_SCRIPT` (a enumeração nativa
  responde primeiro e não tem estilo de partição), então o portão roda esse script **uma vez** para ler o layout.
  Ver "Análise antes de implementar T1 e T2".

  Regra pura `assessXboxLayout(device)`, com teste unitário por caso: GPT, 2 partições, `MbrType` 7, setor 4096 e
  layout certo.
- **T2 — O formatador volta a garantir MBR e partição única**, sem trazer de volta os problemas de 03/09:
  - disco fora de MBR, ou com mais de uma partição: ir direto ao caminho `diskpart clean` + `convert mbr`;
  - disco já em MBR com partição única: manter `Format-Volume` / `fat32format`;
  - depois de formatar, o próprio script elevado confere `Get-Disk` (MBR), a contagem de partições (1) e o
    `MbrType`. Se H2 se confirmar, acerta o tipo com `Set-Partition -MbrType 12`.

  Teste em `fat32FormatGuard.test.cjs` (o script gerado contém a decisão e a conferência) e teste em hardware com um
  pendrive convertido para GPT.
- **T3 — Registro do layout no dispositivo.** Gravar em `.xbox-downloader/` um arquivo **separado do marcador**:
  versão do app, modo, data, caminho de formatação usado, estilo de partição, partições, tipo, setor, unidade de
  alocação, sistema de arquivos e modelo/fabricante do disco. O marcador
  ([`readyToPlayConfiguration.ts:27-29`](../../../../src/electron-app/infrastructure/readyToPlayConfiguration.ts#L27-L29))
  é lido pelo hook do Aurora e pela coleta de crash, então não mexer nele. O arquivo novo entra no plano
  transacional como o marcador (`replaceGeneratedEntry`). Serve ao suporte (um print da pasta responde) e à
  telemetria.
- **T4 — Telemetria do preparo concluído**, com os mesmos campos e sem dados pessoais. Depende do bug
  [`electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28.md`](../electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28/electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28.md).
  Sem ela, não sabemos quantos dispositivos saem do app em GPT, com tipo errado ou com setor de 4 KB.
- **T5 — Decidir H1–H3 no #153.** Não depende de código:
  - pedir à cliente as duas linhas de PowerShell de H2 e H3;
  - testar um pendrive de marca no mesmo console;
  - rodar *Testar Capacidade* (botão verde da aba de jogos do pendrive, [`UsbGamesPage.tsx:434-443`](../../../../src/electron-app/renderer/components/UsbGamesPage.tsx#L434-L443)) no pendrive dela.

  Registrar o resultado aqui.
- **T6 — Docs e suporte.**
  - Corrigir a frase sobre `convert mbr` no `AGENTS.md` e no `CAPACIDADE-E-ESPACO.md`, registrando a nova
    invariante depois de T2.
  - Ensinar ao suporte e ao agente que "Não Formatado" = o console não lê, e o que pedir nesse caso: tela de
    Armazenamento, estilo de partição e modelo do pendrive. A KB do agente vive no `digitalstoregamesproject`.

## Análise antes de implementar T1 e T2 (2026-10-08)

### O que o código faz (aberto, não inferido)

- `windowsUsbDeviceService.ts::enumerateSafeWindowsUsbDevices` roda primeiro o `ENUMERATE_REMOVABLE_SCRIPT` e
  devolve as linhas dele sempre que existe alguma unidade `Removable`. O `ENUMERATE_USB_SCRIPT` só roda quando não
  há removível (HD USB, que o Windows chama de `Fixed`), quando o nativo falha, ou na revalidação cruzada
  (`planRevalidationRetry`). A linha nativa traz `PartitionStyle = ''` e `DiskNumber = -1`.
  **Num pendrive (o caso 1) o preparo não tem estilo de partição nenhum.** O script nativo não pode ganhar
  `Get-Disk`: ele existe para quando o Storage Management trava (comentário acima de `ENUMERATE_REMOVABLE_SCRIPT`).
- `ENUMERATE_USB_SCRIPT` filtra `Get-Partition -DiskNumber` por letra, e o fallback `Win32_DiskDrive` também
  devolve `PartitionStyle = ''`.
- `fixedBadAvatarPreparationService.ts::waitForFormattedDevice(root, expectedVolumeBytes)` recebe o tamanho da
  partição de **antes** da formatação e reprova se a que volta diferir mais que max(16 MiB, 1 %).
  **Recriar a tabela muda esse tamanho:**
  - GPT → MBR ganha ~17 MB (a MSR de 16 MB mais o alinhamento), o que estoura a tolerância num pendrive de 1 GB;
  - um disco GPT acima de 2 TiB cai para 2 TiB;
  - um disco com uma segunda partição oculta cresce.

  Sem ajuste, T2 só trocaria "pronto em GPT" por *"A capacidade mudou após a formatação"*.
- `fat32Format.ts::buildGuardedWindowsFat32Script` escolhe o ramo por `$partition.Size` (a partição montada). Com
  a tabela recriada, a partição final ocupa o disco inteiro. Num disco > 32 GB com partição ≤ 32 GB, o ramo
  ≤ 32 GB cairia no `format fs=fat32` do diskpart, que recusa volume > 32 GB, e depois no NTFS + `fat32format`,
  que é o `GetLastError()=5` documentado no `AGENTS.md`.
- `formatWindowsFat32`: do script elevado só voltam o código de saída e o log, que o `finally` apaga.
- `deviceSafetyPolicy.ts::createDeviceFingerprint`: não pode receber campo novo, porque o fingerprint alimenta
  `deterministicTransactionId` e mudar a identidade quebraria a retomada de preparos interrompidos.
- `telemetry.ts::reportError(component, file, method, message, pageUrl, extraLogs)` deduplica por
  `component|message` na sessão e anexa a cauda do log do app.

### Comandos que provaram algo

Nesta máquina, sem elevação e só com leitura:

- `Get-Disk | Select Number,BusType,PartitionStyle,LogicalSectorSize,PhysicalSectorSize` → disco USB: MBR,
  512/512; os NVMe: GPT, 512/4096.
- `Get-Partition | Select DiskNumber,PartitionNumber,DriveLetter,Type,MbrType,GptType,Size` → o pendrive FAT32
  tem `MbrType 12` (`FAT32 XINT13`). Em GPT o `MbrType` é nulo, e todo disco de dados GPT criado pelo Windows tem
  uma partição `Reserved` (MSR) sem letra, então a contagem dá 2.
- `(Get-Command Set-Partition).Parameters['MbrType']` → `System.UInt16`. `Update-Disk` aceita `-Number`.
- Baseline antes da mudança: `npx tsc` + `node --test tests/unit/*.test.cjs` → **258/258**.
- O shell não é administrador (`IsInRole(Administrator)` = False), então o script elevado **não** foi rodado
  num VHD.

### Hipóteses descartadas nesta etapa

| Ideia | Por que caiu |
|---|---|
| Ler o layout no script nativo | ele não pode chamar Storage Management |
| Ler o layout por `DeviceIoControl` (`IOCTL_DISK_GET_PARTITION_INFO_EX` abre o volume sem privilégio) | exigiria `Add-Type`, tirado na 2.12.108 por custo, ou módulo nativo, que o projeto não carrega |
| Reprovar quando o layout **não puder ser lido** | numa máquina onde o `Get-Disk` não responde, o preparo sem formatar pararia de funcionar para sempre (e formatar também depende do Storage Management). Fica assim: layout desconhecido passa e vai para o log; layout lido e errado reprova |
| Pôr o layout em `assessDeviceSafety` | os códigos de lá tratam de segurança e todos bloqueiam a formatação; GPT se resolve formatando |

### Plano corrigido

**T1**
- `ENUMERATE_USB_SCRIPT` ganha `PartitionCount` (todas as partições, antes do filtro por letra), `MbrType`,
  `LogicalSectorSize` e `PhysicalSectorSize`. `parsePhysicalDevice` os lê, e 0 significa desconhecido.
- `windowsUsbDeviceService.ts::readWindowsUsbDiskLayout(root)` (novo) roda o `ENUMERATE_USB_SCRIPT` uma vez, com
  o prazo adaptativo de sempre, e devolve a linha da letra ou `null`, com o motivo no log. **É um PowerShell a
  mais no preparo de pendrive.** No HD a linha já é física e nada novo roda. Nenhum script novo, nenhum prazo
  novo, e nada de polling chama essa função.
- `infrastructure/xboxDiskLayoutPolicy.ts::assessXboxLayout` (função pura) devolve `ok | rejected | unknown`, com
  os códigos `NOT_MBR`, `PARTITION_COUNT`, `MBR_TYPE`, `SECTOR_SIZE`, `NOT_FAT32` e `VOLUME_TOO_LARGE`.
  `fixableByFormat` é falso quando há `SECTOR_SIZE`, que formatar não muda.
- O portão em `prepareFixedBadAvatarDevice` fica depois da conferência de FAT32 e antes do plano:
  - sem formatar: pede para marcar "Formatar antes";
  - setor diferente de 512: diz que o dispositivo não serve ao Xbox 360;
  - depois de formatar: `reportError("badavatar-layout", …)` e mensagem de falha do formatador. Esse report não
    espera o bug de telemetria do preparo.
- Prova: `tests/unit/xboxDiskLayoutPolicy.test.cjs`, com GPT, 2 partições, `MbrType` 7, setor 4096, > 2 TiB,
  não FAT32, layout certo e desconhecido.

**T2**
- Antes de formatar, o script elevado calcula `Get-XboxLayoutProblem $disk $partitions` → `$needsNewTable`.
  - No ramo ≤ 32 GB, `$needsNewTable` pula os três formatadores que trabalham na partição existente e vai direto
    ao `diskpart clean` + `convert mbr`.
  - No ramo > 32 GB, entra no `$rawPartitionCmds` antes do `fat32format`.
  - Com a tabela recriada, o ramo é escolhido por `min(tamanho do disco, 2 TiB)`.
- Depois de formatar, o próprio script confere o layout (`Update-Disk`, `Get-Disk`, `Get-Partition -DiskNumber`):
  - se não for MBR com 1 partição: `throw`;
  - tipo fora de 11/12: `Set-Partition -MbrType 12` uma vez, e confere de novo. **Isso é deliberado:** sem a
    correção, se H2 for verdadeira, todo preparo desses pendrives pararia na conferência sem ter saída;
  - grava `Particao final: <bytes> bytes` no log.
- `formatWindowsFat32` lê essa linha antes de apagar o log, `formatVolumeFat32` devolve `{ partitionBytes }`, e o
  preparo passa esse tamanho a `waitForFormattedDevice`.
- Prova: `fat32FormatGuard.test.cjs`.
  - As funções de decisão e de conferência rodam no PowerShell com objetos falsos: GPT, MBR com 2 partições, MBR
    com 1, tipo 7 e tipo 12.
  - O script tem a decisão nos dois ramos e a conferência dentro do `try`.
  - A linha `Particao final` é lida.
  - O teste com pendrive GPT de verdade continua no critério de fechamento.

## Coordenação com os bugs abertos que mexem no mesmo código

Conferido em 2026-10-08: `git status` sem mudança pendente em `fat32Format.ts`,
`fixedBadAvatarPreparationService.ts`, `windowsUsbDeviceService.ts`, `deviceSafetyPolicy.ts` ou
`badAvatarHandlers.ts`.

| Bug aberto | O que toca | Risco para T1–T4 |
|---|---|---|
| [`electron-main-powershell-lento-…_2026-10-07T20-40`](../electron-main-powershell-lento-estoura-prazo-fixo-da-enumeracao-usb-e_2026-10-07T20-40/electron-main-powershell-lento-estoura-prazo-fixo-da-enumeracao-usb-e_2026-10-07T20-40.md) — correção aplicada na **2.12.108** (`1ea25b6`), aguardando campo | prazos do `runPowerShell`, `ENUMERATE_REMOVABLE_SCRIPT` sem `Add-Type`, enumeração suspensa durante o preparo, mensagens de `requireSafeWindowsUsbTarget` / `waitForFormattedDevice` | **mesmos arquivos.** T1 acrescenta propriedades às chamadas que já existem e, no pendrive, roda o `ENUMERATE_USB_SCRIPT` uma vez no portão — **nenhum script novo, nenhum prazo alterado**. T2 roda dentro do script elevado que já existe. Rodar os testes desse bug depois de T1 e T2 |
| [`electron-main-falha-no-preparo-…-telemetria_2026-10-04T23-28`](../electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28/electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28.md) — **não implementado** | `reportError` no `catch` de `tools:badavatar-prepare` (`badAvatarHandlers.ts`) | T4 depende dele: implementá-lo primeiro (é pequeno). **Depois de T1:** a reprovação do portão **depois de formatar** já reporta sozinha (`badavatar-layout`). Quando o handler passar a reportar todo erro, essa falha vai sair duas vezes, com componentes diferentes; decidir ali se isso é aceitável. A reprovação **sem formatar** e a falha da conferência do script elevado (T2) só chegam à telemetria por este bug |
| [`electron-main-varredura-sincrona-…_2026-10-05T17-25`](../electron-main-varredura-sincrona-de-jogos-instalados-congela-a-janela-e_2026-10-05T17-25/electron-main-varredura-sincrona-de-jogos-instalados-congela-a-janela-e_2026-10-05T17-25.md) — T1 commitada (`9258bfe`) | `setLoopAwareTimeout` em `windowsUsbDeviceService.ts` | nenhum: não tocar nessa função |
| [`release-companion-32-bits-…_2026-10-07T23-30`](../release-companion-32-bits-nao-publicado-e-atualizador-trocaria-pelo-x64_2026-10-07T23-30/release-companion-32-bits-nao-publicado-e-atualizador-trocaria-pelo-x64_2026-10-07T23-30.md) | empacotamento (`fat32format.exe` ia32) | sem conflito de código; testar T2 também no build 32 bits (PowerShell em WOW64) |
| [`badavatar-perfil-do-exploit-nao-aparece-…_2026-09-23T15-20`](../../aberto/badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20/badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20.md) | sem código pendente (correção na 2.12.99) | mesma família de sintoma. A hipótese "Unidade de Memória × Dispositivo USB" de lá deve ser lida com a régua da seção "Evidência" daqui, e o lid `45367823446171` da tabela de lá é o caso 2 |

## Como reproduzir

- **Defeito do formatador (T2):** pendrive real de até 32 GB (o guarda recusa disco que não seja `BusType = USB`,
  [`fat32Format.ts:238`](../../../../src/electron-app/infrastructure/fat32Format.ts#L238), então VHD não serve). No
  *Gerenciamento de Disco*: excluir o volume → *Converter em disco GPT* → novo volume. Preparar no Companion com
  "Formatar antes". Esperado hoje: `Get-Disk` continua **GPT**. Esperado depois de T2: **MBR**, uma partição.
- **Caso 1:** não reproduz sem o pendrive da cliente; depende de T5.

## Critérios para fechar

- [ ] H1–H3 decididas no #153 e registradas aqui
- [x] T1 e T2 com teste unitário (`a6ac2df`, `5c08a61`; ver "Testes executados")
- [ ] Hardware: pendrive GPT preparado sai MBR, com partição única, e o Xbox o lista como "Dispositivo USB — N GB livres"
- [ ] T3 e T4 no ar: o layout do dispositivo chega à telemetria em todo preparo
- [ ] T6: docs e orientação do suporte atualizados

## Tasks

| # | task | commit | estado | modelo | revisao |
|---|---|---|---|---|---|
| T1 | portão de layout (MBR, 1 partição, tipo FAT32, setor 512, ≤ 2 TiB) nos dois caminhos do preparo | `a6ac2df` | commitado, sem release | claude-opus-5-5 | -- |
| T2 | formatador volta a garantir MBR e partição única, com conferência no script | `5c08a61` | commitado, sem release; VHD verde (7 cenários); falta o teste em hardware | claude-opus-5-5 | -- |
| T3 | layout do disco no recibo `.xbox-downloader/preparo.json` (campo `diskLayout`; ver "Planejamento") | commit do fix (pipeline 20261010-2242) | commitado, sem release; falta a prova em pendrive real | claude-opus-5-5 | -- |
| T4 | telemetria do preparo concluído com o layout (depende do bug de telemetria do preparo) | -- | fora do pipeline: decisão do dono (canal de evento de sucesso; ver "Hipoteses descartadas" do Planejamento) | -- | -- |
| T5 | decidir H1–H3 no chamado #153 | -- | -- | -- | -- |
| T6 | docs (`AGENTS.md`, `CAPACIDADE-E-ESPACO.md`) e orientação do suporte | `8e458ef` | docs do repo commitados; falta a orientação do suporte (fora deste repo) | claude-opus-5-5 | -- |
| T7 | tipo ≠ 11/12 na chegada recria a tabela; `Set-Partition` com recurso pelo `diskpart set id=0C` (ver "Análise antes de implementar T7") | `46cb81b` | **publicado na 2.12.117** (`version.json` de 2026-10-23, conferido); VHD S1–S9 verde em 2026-10-23; falta a prova em hardware/telemetria (`errors` com `Set-Partition` zerado a partir de `ElectronApp v2.12.117`) | claude-opus-5-5 | -- |

## Correção aplicada (T1 e T2, 2026-10-08, sem release)

**T1 — portão de layout** (`a6ac2df`)

- `infrastructure/xboxDiskLayoutPolicy.ts::assessXboxLayout` é a regra, numa função pura. Exige MBR, 1 partição,
  tipo 11/12, setor lógico de 512 bytes, FAT32 e volume ≤ 2 TiB. Linha sem layout físico dá `unknown`.
- `windowsUsbDeviceService.ts`:
  - o `ENUMERATE_USB_SCRIPT` conta todas as partições antes do filtro por letra e devolve `PartitionCount`,
    `MbrType`, `LogicalSectorSize` e `PhysicalSectorSize`;
  - `readWindowsUsbDiskLayout(root)` roda esse script uma vez para a letra.
- `fixedBadAvatarPreparationService.ts::requireXboxReadableLayout` roda depois da conferência de FAT32 e antes
  do plano:
  - linha nativa (pendrive): lê o layout físico. O HD já chega com ele;
  - layout desconhecido: passa, e o log ganha a linha `layout do disco … nao conferido`;
  - sem formatar: *"O Xbox 360 não vai ler este dispositivo como está. <motivos> Marque “Formatar antes” e tente
    novamente."*;
  - setor diferente de 512, com ou sem formatar: *"Este dispositivo não funciona no Xbox 360. <motivos> Use outro
    pendrive ou HD."*;
  - depois de formatar: `reportError("badavatar-layout", …)` com os códigos, o layout e o modelo (sem o
    serial), e mensagem de falha do formatador;
  - toda decisão com layout conhecido deixa no log do app a linha `layout do disco: <resumo> -> …`. Esse log vai
    anexo a qualquer report.
- `PhysicalUsbDevice` ganhou os quatro campos. `createDeviceFingerprint` não mudou.

**T2 — formatador** (`5c08a61`)

- Em `buildGuardedWindowsFat32Script`:
  - antes de qualquer formatador, `Get-XboxLayoutProblem` (estilo diferente de MBR, ou contagem diferente de 1)
    decide `$needsNewTable`, e o log ganha `Layout de chegada: …`;
  - o ramo é escolhido por `$targetBytes`: `min(disco, 2 TiB)` quando a tabela vai ser recriada; senão, o tamanho
    da partição;
  - ≤ 32 GB: `Format-Volume`, `fat32format` e `format.com` só rodam sem `$needsNewTable`. Com ele, o script vai
    direto ao `diskpart clean` + `convert mbr` + `format fs=fat32`;
  - > 32 GB: `if ($needsNewTable -or -not $vol)` recria a partição, sem sistema de arquivos, antes do
    `fat32format`;
  - depois de formatar: `Update-Disk`, `Get-Disk` e `Get-Partition -DiskNumber`. Se o disco não for MBR com 1
    partição, `throw`. Tipo fora de 11/12: `Set-Partition -MbrType 12`, e confere de novo. Por fim, grava
    `Particao final: <bytes> bytes`.
- `readFormattedPartitionBytes` lê essa linha, `formatVolumeFat32` devolve `{ partitionBytes }`, e o preparo
  passa esse tamanho a `waitForFormattedDevice`.
- Disco MBR com partição única, o caso comum, segue o caminho de antes. A mudança de 03/09, que evitou o modal e
  o bloqueio da unidade, continua valendo para ele.

## Testes executados (2026-10-08)

| Prova | Resultado |
|---|---|
| `npx tsc` e `npm run renderer:typecheck` | sem erro |
| `node --test tests/unit/*.test.cjs` | **277/277**: os 258 de antes, 14 de `xboxDiskLayoutPolicy.test.cjs` e 5 novos em `fat32FormatGuard.test.cjs` |
| Mutação no JS compilado, uma de cada vez | as 6 reprovaram: sem a checagem de MBR (4 falhas); portão que ignora a formatação (1); ramo ≤ 32 GB sem o teste de `$needsNewTable` (1); contagem que aceita 2 (1); sem o teste de `$null` (1); sem a conferência final (1) |
| `readWindowsUsbDiskLayout("E:\\")` no pendrive desta máquina, só leitura | a enumeração normal devolve a linha nativa, com `partitionStyle ""`. A leitura física devolve MBR, 1 partição, tipo 12, 512/512, FAT32 → `ok`, em **2,6 s**. Letra inexistente → `null`, com a linha no log |
| `Get-XboxLayoutProblem` e `Get-Fat32MbrTypeProblem` sobre os `Get-Disk`/`Get-Partition` reais, só leitura | `PartitionStyle` chega como `String`. NVMe GPT → `disco GPT, nao MBR`. USB MBR com 1 partição tipo 12 → sem problema |

**Ainda não provado:**

- o script elevado não rodou em disco nenhum, porque o shell não é administrador. Falta ver o caminho com a
  tabela recriada, a conferência final, o `Set-Partition -MbrType` num volume montado e se o `Update-Disk` é
  necessário;
- a linha de `prepareFixedBadAvatarDevice` que passa `partitionBytes` a `waitForFormattedDevice` só foi conferida
  por leitura e por `tsc`, porque o preparo não roda fora do Electron;
- custo: o portão soma um PowerShell ao preparo de pendrive (~2,6 s nesta máquina).

**Próximo passo para fechar T2:** com um build, preparar com "Formatar antes":

- um pendrive real de até 32 GB convertido para GPT (ver "Como reproduzir");
- um pendrive acima de 32 GB;
- os mesmos testes no build 32 bits (WOW64).

Em cada um, conferir no log do formatador `Layout de chegada: GPT` → `Layout final: MBR, 1 particao, tipo 12`,
e no Xbox a linha *"Dispositivo USB — N GB livres"*.

### Teste em VHD — passo 1 da passagem de bastão (2026-10-08, 2 rodadas elevadas)

**Ferramenta** (versionada): [`src/electron-app/scripts/vhd-format-test/`](../../../../src/electron-app/scripts/vhd-format-test/).

- `generate.cjs` gera um script por cenário com o `buildGuardedWindowsFat32Script` **compilado**. Usa o
  `fat32format.exe` de `dist/win-unpacked` (mesmo SHA-256 de `dist/tools` e `dist/win-ia32-unpacked`). GUID e
  capacidade saem com valores de mentira.
- `run-elevated.ps1`, elevado:
  - cria um VHDX dinâmico (`diskpart create vdisk` + `attach`) e confere que o disco é `File Backed Virtual` e um
    número novo;
  - monta o layout de chegada e troca GUID e capacidade pelos reais;
  - **só na cópia de teste**, troca `$disk.BusType -ne 'USB'` por
    `($disk.BusType -ne 'File Backed Virtual' -or $diskNo -ne <n do VHD>)`. Cada troca precisa casar exatamente
    uma vez, senão aborta;
  - roda o script no `System32\WindowsPowerShell\v1.0\powershell.exe`, confere o disco por fora (`Get-Disk`,
    `Get-Partition`, `Get-Volume`) e desmonta e apaga o VHD.
- `generate.cjs --verify` cobra, por cenário: exit 0, MBR, 1 partição, tipo 11/12, FAT32,
  `readFormattedPartitionBytes(log) == Get-Partition.Size`, se a tabela foi recriada ou não, e a linha esperada
  no log.

Comandos: `npx tsc`; `node scripts/vhd-format-test/generate.cjs <dir>`; elevado
`powershell -File scripts/vhd-format-test/run-elevated.ps1 -WorkDir <dir>`; `node scripts/vhd-format-test/generate.cjs --verify <dir>`.

**Resultado da 2ª rodada (7 cenários, `verify` com exit 0; a 1ª rodada, S1–S5, deu o mesmo resultado):**

| | Chegada (lida pelo harness) | Caminho no log | Final | `Particao final` |
|---|---|---|---|---|
| S1 | 8 GB, **GPT**, 2 partições (MSR 16 MB + FAT32) | `disco GPT, nao MBR` → `diskpart clean` + `convert mbr` + `format fs=fat32` | MBR, 1, tipo 12, FAT32 `BADAVATAR` | 8 587 837 440 = `Get-Partition` |
| S2 | 8 GB, MBR, **2 partições** (FAT32 4 GB com letra + NTFS 2 GB sem letra) | `2 particoes no disco` → mesmo `diskpart` | MBR, 1, tipo 12; a partição cresceu de 4 GB para o disco inteiro | 8 587 837 440 = `Get-Partition` |
| S3 | 8 GB, MBR, 1 partição NTFS **tipo 7** | sem recriar: `Format-Volume FAT32` | MBR, 1, **tipo 12** | = `Get-Partition` |
| S4 | 40 GB, **GPT**, MSR + NTFS | ramo > 32 GB: `Recriando a tabela…` (partição crua) → `fat32format` | MBR, 1, tipo 12, FAT32, cluster de 32 KB | 42 947 575 808 = `Get-Partition` |
| S5 | 40 GB, MBR, 1 partição NTFS tipo 7, **montada** | sem recriar: `fat32format` direto no volume montado | MBR, 1, **tipo 12** | = `Get-Partition` |
| S6 | igual a S3; a cópia de teste remarca a partição como **tipo 7 depois de formatar**, logo antes da conferência final | `Particao marcada com tipo 7, nao FAT32; corrigindo para 12` | MBR, 1, tipo 12, volume FAT32 continua montado com a letra | = `Get-Partition` |
| S7 | igual a S1; a cópia de teste **tira o `Update-Disk`** antes da conferência final | igual a S1 | MBR, 1, tipo 12 | = `Get-Partition` |

Cada cenário levou de 5 a 9 s. Os discos ficaram `1, 0, 2` antes e depois, e todos os VHDs foram apagados.

**O que isto prova:**

- o caminho que nunca tinha rodado funciona elevado nos dois ramos. A tabela é recriada para GPT (S1, S4) e para
  contagem ≠ 1 (S2). A conferência final passa, e `Particao final` bate com o disco. `readFormattedPartitionBytes`
  lê a linha, e em S2 o tamanho novo difere do medido antes (4 GB → 8 GB), justamente o caso que o
  `waitForFormattedDevice` precisava receber;
- `Set-Partition -MbrType 12` funciona **com o volume FAT32 montado**: não desmonta nem perde a letra (S6);
- **H2 enfraquecida** (não descartada): partindo de tipo 7, `Format-Volume` (S3) e `fat32format` (S5) gravaram o
  tipo 12 sozinhos. O `format.com` não foi exercitado, porque só roda quando os dois falham. Em pendrive real
  nada mudou: lá H2 continua não testada;
- `Update-Disk` **não foi necessário** no VHD (S7): o `Get-Disk` do mesmo processo já viu o `diskpart`. Fica no
  script, porque é barato e o pendrive real pode ter cache diferente;
- no VHD, `fat32format` gravou no volume NTFS montado sem `GetLastError()=5` (S5). O acesso negado descrito no
  comentário de `fat32Format.ts:405-411` é de pendrive real; o VHD não serve de prova contra ele.

**Continua sem prova:** pendrive USB real (o guarda `BusType = USB` de produção, cache de mídia removível, o
modal "Formate o disco"); o build 32 bits (WOW64); a leitura no Xbox. São o passo 2 (hardware), critério de
fechamento de T2.

**Achado fora do escopo, registrado à parte:** o script elevado é gravado em UTF-8 sem BOM, e o PowerShell 5.1 o
lê como ANSI. Nos logs dos 7 cenários, `Formatação FAT32 concluída` saiu como `FormataÃ§Ã£o FAT32 concluÃ­da`.
As mensagens de `throw` com acento chegam ao usuário do mesmo jeito. Ver
[`electron-main-mensagens-do-formatador-elevado-chegam-com-acentos-corrompidos_2026-10-08T21-40.md`](../electron-main-mensagens-do-formatador-elevado-chegam-com-acentos_2026-10-08T21-40/electron-main-mensagens-do-formatador-elevado-chegam-com-acentos_2026-10-08T21-40.md).

### Teste em hardware — passo 2 da passagem de bastão (2026-10-09)

**Combinado com o dono:** pode apagar o pendrive `USB DISK 2.0` de 14,5 GB (disco 2, serial `247700023090`, E:,
que estava BADAVATAR de 07/10); o dono liga um segundo pendrive acima de 32 GB; builds x64 e ia32.

**Análise antes de rodar (símbolos abertos):**

- `fat32Format.ts::formatWindowsFat32` apaga o `.ps1` e o `.ps1.log` no `finally` (linha 674). No sucesso, só
  `Particao final` é lido do log, então `Layout de chegada` não chega ao log do app. A prova do caminho vem de
  um vigia externo, com `Get-Disk`/`Get-Partition` por fora;
- `windowsSystemExecutables.ts::powerShellExe` → `C:\Windows\System32\…\powershell.exe`. No build ia32 o WOW64
  redireciona para `SysWOW64`, então o script elevado roda no **PowerShell 32 bits**. O
  `Join-Path $env:SystemRoot 'System32\diskpart.exe'` do script vira `SysWOW64\diskpart.exe`, que existe. O
  WOW64 exercita `Get-Disk`/`Set-Partition`/`diskpart` nesse interpretador;
- `fixedBadAvatarPreparationService.ts::requireXboxReadableLayout` grava `layout do disco: … -> …` no log do app
  (`serverLog.ts`: `%APPDATA%\Xbox 360 Companion\logs\godsend-server-<data UTC>.log`);
- `main.ts` tem trava de instância única por userData. O app dev aberto por outra sessão usa
  `xbox-360-companion-electron`, e o empacotado usa `Xbox 360 Companion`, então os dois rodam juntos;
- o build em `dist/` era de 08/10 12:18, anterior a T1/T2. O build novo roda sem o `clean:compiled-js`, porque
  o app dev da outra sessão roda sobre os `.js` compilados de `src/electron-app`. Esses `.js` estão no
  `.gitignore`.

**Ferramentas (scratchpad da sessão):**

- `make-gpt.ps1`, elevado: confere número + serial + `BusType USB`, depois `diskpart clean` +
  `convert gpt` + `create partition primary` + `format` + `assign` e grava o layout resultante;
- `watch-fmt-log.ps1`: abre `godsend_fat32_*` do TEMP com `FileShare ReadWrite|Delete` e espelha o conteúdo até
  o app apagar. Testado com um log falso apagado logo depois da última linha: as duas linhas foram copiadas.

**Roteiro, por rodada:** pendrive → GPT (UAC 1) → controle positivo de T1: preparar **sem** "Formatar antes" deve
recusar com *"O Xbox 360 não vai ler…"* → preparar **com** "Formatar antes" (UAC 2) → conferir log do formatador,
`Get-Disk`/`Get-Partition` e a linha `layout do disco` → o dono liga no Xbox. Rodadas: x64 ≤ 32 GB, ia32
≤ 32 GB, e o pendrive > 32 GB nos dois builds.

## Passagem de bastão (2026-10-08, atualizada no fim da sessão de T6)

- **Feito:** T1 `a6ac2df` (+ `5cb88f5`), T2 `5c08a61`, T6 (docs do repo) `8e458ef`, docs do bug
  `3af68d6`/`667fc3c`/`9700a29`. Árvore sem mudança pendente destas sessões (o `pending_queue/…json` modificado é
  de outra). `main` está 11 commits à frente do `origin` (alguns de outras sessões); **push não feito**, é do dono.
- **Recomendado para a próxima sessão:** passo 1 (VHD) — é a prova mais barata do caminho que nunca rodou (script
  elevado com tabela recriada) e só pede um UAC ao dono; o passo 2 (hardware) continua sendo o critério de
  fechamento de T2. Resto de T6 (orientação do suporte) é fora deste repo e não bloqueia nada.
- **Decisões abertas para o dono:** (a) layout desconhecido passa (só log) — trocar para reprovar está em
  `requireXboxReadableLayout`, no `if (layout.verdict === "unknown")`; (b) `Set-Partition -MbrType 12` incluído
  antes de H2 ser decidida.
- **Próximo passo exato, escolher um:**
  1. ~~**Teste em VHD**~~ **feito em 2026-10-08, 7/7 verdes** (ver "Teste em VHD", acima): script de teste que cria um VHD, converte para GPT, roda o
     `buildGuardedWindowsFat32Script` gerado com o guarda de `BusType = USB` relaxado **só na cópia de teste**
     e confere `Get-Disk` (MBR), `Get-Partition` (1, tipo 12) e a linha `Particao final`. Prova o caminho
     recriado, a conferência, o `Set-Partition` e o `Update-Disk`.
  2. **Hardware** (critério de fechamento): "Próximo passo para fechar T2", acima.
  3. ~~**T6** (docs)~~ **feito em `8e458ef`** (ver adendo abaixo): `AGENTS.md` seção `fat32Format.ts` — trocar "Acima de 32 GB o caminho principal formata a
     partição existente…" e a frase dos "quatro caminhos de `diskpart`" pela invariante nova (GPT/2 partições →
     `clean` + `convert mbr`; conferência no script; portão `xboxDiskLayoutPolicy.ts`); idem
     `docs/CAPACIDADE-E-ESPACO.md`; registrar o portão na seção de `windowsUsbDeviceService.ts`
     (`readWindowsUsbDiskLayout` nunca em polling).
  4. **T4** depende do bug `electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria`; T3 e T5 seguem
     como na seção "Correção planejada".
- **Prova de que nada regrediu:** `cd src/electron-app && npx tsc && node --test tests/unit/*.test.cjs` → 277/277.

**Adendo (2026-10-08, sessão de T6):** `AGENTS.md` — a entrada de `fat32Format.ts` passou a enunciar a
invariante (sucesso só com MBR, 1 partição, tipo 11/12; GPT ou contagem ≠ 1 → `clean` + `convert mbr`
antes de qualquer formatador; ramo por `$targetBytes`; conferência final e `Particao final`); a de
`windowsUsbDeviceService.ts` ganhou os campos novos do `ENUMERATE_USB_SCRIPT` e a regra
"`readWindowsUsbDiskLayout` nunca em polling"; entrada nova para `xboxDiskLayoutPolicy.ts` com o portão
`requireXboxReadableLayout` e a decisão aberta (a). `docs/CAPACIDADE-E-ESPACO.md`: o parágrafo "acima de
32 GB não reparticiona" foi trocado pela escolha por tabela de chegada. Texto conferido contra
`fat32Format.ts` (linhas 123–135, 280–515), `xboxDiskLayoutPolicy.ts` e
`fixedBadAvatarPreparationService.ts::requireXboxReadableLayout`; `readWindowsUsbDiskLayout` tem um único
chamador (`grep`). **Resta de T6:** a orientação do suporte (agente de WhatsApp/manual), fora deste repo.
Próximos passos seguem 1, 2 e 4 acima.

**Adendo (2026-10-08, sessão do teste em VHD):** passo 1 feito. Foram duas rodadas elevadas: 5 cenários e
depois 7, porque na 1ª o `Set-Partition` nunca rodou e o `Update-Disk` não foi isolado. As duas deram verde. O
detalhe está em "Teste em VHD". A ferramenta ficou versionada em `src/electron-app/scripts/vhd-format-test/`
e pode ser rodada de novo em qualquer mudança do formatador. O código de produção não mudou. **Próximo passo:**
o 2 (hardware, critério de fechamento de T2), depois T4/T3/T5. Novo bug fora do escopo: acentos corrompidos nas
mensagens do formatador elevado.

## Planejamento (pipeline 20261010-2242, 2026-10-10)

**Veredito:** corrigir — falta T3: gravar o layout do disco no recibo `.xbox-downloader/preparo.json`, que já existe e já fica fora da escrita transacional. T1, T2 e T6 (docs do repo) estão em `origin/main`. T4 fica fora deste plano (ver "Hipóteses descartadas"). T5, o teste em hardware e a orientação do suporte dependem do cliente, de disco real ou de outro projeto.
**Complexidade:** alta — pelo critério de `docs/bugs/aberto/README.md` (toca `fixedBadAvatarPreparationService.ts`, preparo de disco). Na prática a mudança é aditiva: entra depois da escrita e num `try/catch` que nunca derruba o preparo.
**Severidade:** alto — P1 no doc: o console não lê o dispositivo, e o cliente fica sem perfil, sem Aurora e sem jogo. Este plano não remove o sintoma do caso 1, cuja causa continua sem prova. Ele faz o próximo caso trazer o layout no próprio pendrive.
**Arquivos a alterar (reserva da onda):**
- `src/electron-app/infrastructure/preparationReceipt.ts` — tipo `PreparationDiskLayout`, campo opcional `diskLayout` no recibo e parâmetro opcional em `buildPreparationReceipt`
- `src/electron-app/services/fixedBadAvatarPreparationService.ts` — `requireXboxReadableLayout` devolve o veredito e a linha de onde leu o layout; `prepareFixedBadAvatarDevice` passa isso ao recibo
- `src/electron-app/tests/unit/preparationReceipt.test.cjs` — recibo com e sem `diskLayout`
- `src/electron-app/tests/unit/xboxDiskLayoutPolicy.test.cjs` — o portão devolve `ok` com a linha física e `unknown` com a linha recebida
- `AGENTS.md` — linha 99 (`preparationReceipt.ts`): campos novos do recibo (doc-sync)
- `docs/features.md` — linha 142: "mode, date, app version, package release" ganha o layout do disco (doc-sync)

### Causa raiz (simbolos abertos: `arquivo::simbolo` — faz X; em erro, Y)

Continua **não provada** para o caso 1 (seção "Causa raiz — NÃO provada"). O defeito provado no código (o formatador sem garantia de MBR e a falta de portão) foi corrigido em T1 (`a6ac2df`) e T2 (`5c08a61`). `git merge-base --is-ancestor` confirma os dois em `HEAD = origin/main = d7bd9ad`. Este plano cobre o que falta **neste repo** para o próximo caso não depender de pedir PowerShell ao cliente.

Símbolos abertos nesta sessão:
- `infrastructure/preparationReceipt.ts::buildPreparationReceipt` / `writePreparationReceipt` — monta e grava `.xbox-downloader/preparo.json` com `schemaVersion: 1`, `mode`, `preparedAt`, `appVersion`, `release` e `readyToPlayVersion`. Em erro, `writeFile` lança e o chamador captura. O comentário do arquivo explica por que ele fica **fora** do plano transacional: um byte volátil no plano muda o `planHash`, e a retomada falha em `verifyTransactionJournalAgainstPlan`. Ninguém no app lê o recibo: o `grep` de `preparationReceipt`/`PREPARATION_RECEIPT` acha só o serviço e o teste.
- `services/fixedBadAvatarPreparationService.ts::prepareFixedBadAvatarDevice` (linhas 485–667):
  - na linha 537, `await requireXboxReadableLayout(request.driveRoot, device, request.formatDrive)`, que devolve `void`;
  - na linha 607, `device = await requireSafeWindowsUsbTarget(...)` recebe a linha que vai para a conta de capacidade;
  - nas linhas 641–652, o recibo é gravado num `try/catch` cujo `catch` só faz `appendAppEvent("BADAVATAR", "falha ao gravar o recibo…")`. O preparo nunca cai por causa do recibo.
- `services/fixedBadAvatarPreparationService.ts::requireXboxReadableLayout` (linhas 402–455):
  - calcula `source`, a linha física lida por `readLayout` quando a recebida é `unknown`, e `layout = assessXboxLayout(source)`;
  - com `unknown`: registra no log e faz `return`;
  - com `ok`: registra no log e faz `return`;
  - com `rejected`: lança. Depois de formatar, lança e antes chama `report("badavatar-layout", …)`.

  O layout lido morre aqui: nada o leva ao recibo nem ao chamador.
- `services/fixedBadAvatarPreparationService.ts::describeDiskLayout` — resumo de uma linha, usado no log e no report. Inclui `friendlyName`; o serial fica de fora (o teste da linha 168 trava isso).
- `infrastructure/deviceSafetyPolicy.ts::PhysicalUsbDevice` — tem os campos `partitionStyle`, `partitionCount`, `mbrType`, `logicalSectorSize`, `physicalSectorSize`, `fileSystem`, `partitionSizeBytes`, `allocationUnitBytes`, `friendlyName` e `manufacturer`. O `serialNumber` **não** vai para o recibo.
- `infrastructure/windowsUsbDeviceService.ts::fillAllocationUnits` (linha 441) — preenche `allocationUnitBytes` por `fs.statfs` quando a linha veio com 0 (linha nativa). Por isso a linha da 607 tem a unidade de alocação mesmo num pendrive, e a linha física do portão também a tem (`ENUMERATE_USB_SCRIPT`, linha 301).
- `infrastructure/telemetry.ts::reportError` — `POST` no `/logErr` (o painel de **erros** do digitalstoregames), deduplicado por `component|message` dentro da sessão, com a cauda do log anexa. Não existe canal para evento de sucesso.

### Provas (comando literal -> resultado)

- `git merge-base --is-ancestor a6ac2df HEAD && echo T1in; git merge-base --is-ancestor 5c08a61 HEAD && echo T2in` → `T1in`, `T2in`.
- `git log --oneline origin/main -1` → `d7bd9ad`, igual ao `HEAD` da lane.
- `grep -rn "preparationReceipt\|PREPARATION_RECEIPT" src/electron-app --include=*.ts --include=*.tsx --include=*.cjs` → só `fixedBadAvatarPreparationService.ts:16`/`:639` e `tests/unit/preparationReceipt.test.cjs`. O recibo não tem leitor no app, então o campo novo não quebra nada.
- `grep -n "preparo.json\|preparationReceipt" AGENTS.md docs/*.md` → `AGENTS.md:99` e `docs/features.md:142` descrevem os campos do recibo e precisam acompanhar.
- O `grep` de `n[ãa]o formatad` nos `*.md` do `digitalstoregamesproject` não achou nada: a orientação de suporte de T6 ainda não existe lá.

### Hipoteses descartadas (e por que)

| Ideia | Por que caiu |
|---|---|
| T3 como arquivo novo **dentro do plano transacional**, via `replaceGeneratedEntry`, como diz a "Correção planejada" | O arquivo traria data e versão do app, que são bytes voláteis no plano. O `planHash` mudaria a cada preparo com o mesmo `transactionId`, e **toda retomada de preparo interrompido falharia** com "O diário transacional não pertence ao plano de escrita informado". O próprio `preparationReceipt.ts` documenta isso e o `preparationReceipt.test.cjs` o trava. A "Correção planejada" é anterior ao recibo, ou não o viu. |
| T3 como arquivo separado ao lado do recibo | O recibo já é o "como este pendrive foi preparado" para o suporte, no mesmo diretório, escrito no mesmo ponto e sem risco para a transação. Um segundo arquivo duplicaria a escrita e o `try/catch` sem ganho. |
| Mexer no marcador `ready-to-play-v<N>.marker` | É lido pelo hook do Aurora e pela coleta de crash. Proibido no `AGENTS.md`. |
| **T4 (telemetria de todo preparo concluído) neste plano** | O único canal é `reportError` → `/logErr`, o painel de **erros** que a `triagem-bugs-prod` tria e fecha. Mandar cada preparo bem-sucedido para lá faria cada um aparecer como erro aberto. É decisão de produto (endpoint novo ou aceitar o ruído), e o dono não está nesta execução. O objetivo declarado de T4 (*"quantos dispositivos saem do app em GPT, com tipo errado ou com setor de 4 KB"*) ficou coberto de outro jeito: depois de T1 nenhum desses sai como "pronto". Reprovado depois de formatar, já reporta `badavatar-layout`. Reprovado sem formatar, só lança, e chega à telemetria pelo bug `electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28` (item 8 desta execução). Fica para o dono decidir se quer o layout dos preparos **bem-sucedidos** na telemetria. |
| Acrescentar o caminho de formatação usado (`Layout de chegada`, tabela recriada ou não) ao recibo | `fat32Format.ts::formatWindowsFat32` só devolve `partitionBytes` e apaga o log no `finally`. Trazer mais linhas exigiria mexer no formatador (`fat32Format.ts`, que o item 10 desta execução também toca) por um dado que o estado final (MBR, 1 partição, tipo) já resume. Fica `formatted: boolean`. |
| Subir `schemaVersion` do recibo para 2 | Não há leitor e o campo é aditivo e opcional no tipo. O preparo sempre o grava, com `verdict: "unknown"` quando o layout não pôde ser lido. Subir a versão não protege ninguém. Fica 1. |

### Tarefas
- [ ] `src/electron-app/infrastructure/preparationReceipt.ts`:
  - exportar `interface PreparationDiskLayout { verdict: "ok" | "unknown"; formatted: boolean; partitionStyle: string; partitionCount: number; mbrType: number; logicalSectorSize: number; physicalSectorSize: number; fileSystem: string; partitionSizeBytes: number; allocationUnitBytes: number; model: string; manufacturer: string }`;
  - `PreparationReceipt` ganha `diskLayout?: PreparationDiskLayout`;
  - `buildPreparationReceipt` aceita `diskLayout?` e só põe a chave quando ela vem, para o recibo de hoje continuar idêntico;
  - comentário com `[[badavatar-dispositivo-preparado-aparece-como-nao-formatado-no-xbox-360_2026-10-08T17-09]]`.

  Teste em `preparationReceipt.test.cjs`: o recibo com `diskLayout` grava os 12 campos no JSON e não tem `serialNumber`. O teste existente (sem `diskLayout`) continua com o `deepEqual` exato, sem chave nova.
- [ ] `src/electron-app/services/fixedBadAvatarPreparationService.ts::requireXboxReadableLayout`:
  - passa a devolver `Promise<{ verdict: "ok" | "unknown"; device: PhysicalUsbDevice }>`, em que `device` é o `source` (a linha física quando foi lida; senão, a recebida);
  - os dois `return` atuais (`unknown` e `ok`) passam a devolver isso, e os `throw` não mudam.

  Teste em `xboxDiskLayoutPolicy.test.cjs`:
  - no teste da linha 142 (pendrive nativo + leitura física), `(await run.promise)` deve ter `verdict "ok"` e `device.partitionStyle "MBR"`, `device.partitionCount 1` e `device.mbrType 12`, vindos da linha **física**, não da nativa;
  - no teste da linha 189 (leitura `null`), `verdict "unknown"`;
  - os testes de rejeição não mudam.
- [ ] `src/electron-app/services/fixedBadAvatarPreparationService.ts::prepareFixedBadAvatarDevice`:
  - guardar o retorno da linha 537 (`const layoutCheck = await requireXboxReadableLayout(...)`);
  - no bloco do recibo (linhas 641–652), passar `diskLayout`:
    - campos de layout de `layoutCheck.device`;
    - `formatted: request.formatDrive`;
    - `model: friendlyName`;
    - `allocationUnitBytes` de `device.allocationUnitBytes`, a linha reatribuída na 607, que passou por `fillAllocationUnits`; se for 0, usar o da `layoutCheck.device`;
  - o `appendAppEvent` do recibo acrescenta `, layout <verdict>`;
  - **tudo dentro do `try` que já existe**: erro no layout não pode derrubar o preparo.

  Prova: `tsc` do helper (`build`) e o teste acima. A linha só roda dentro do Electron, como já registrado em "Ainda não provado".
- [ ] `AGENTS.md:99` e `docs/features.md:142` — acrescentar ao "modo, data, versão do app e release do pacote" o **layout do disco que o portão conferiu** (estilo, partições, tipo, setor, sistema de arquivos, tamanho, unidade de alocação, modelo; sem serial) e o veredito `ok`/`unknown`. Manter o aviso "fora da transação".
- [ ] `CHANGELOG.md` `[Unreleased]` → `### Fixed`, com o porquê, `preparationReceipt.ts::buildPreparationReceipt` + `requireXboxReadableLayout` e o link deste doc. Versão não sobe (manual, Dev).
- [ ] Neste doc: tabela de Tasks, T3 → commit; T4 → "fora do pipeline: decisão do dono (canal de evento de sucesso)".

### Plano de teste
- **Offline (sem slot):**
  - `npm --prefix src/electron-app run test:safety` na lane: os testes novos de `preparationReceipt.test.cjs` e `xboxDiskLayoutPolicy.test.cjs` passam, e nenhum `fail` novo em relação à linha de base do manual (258 pass na medição de 2026-10-09; hoje há mais testes, entre eles os 19 de T1/T2). Comparar com a mesma bateria rodada `--at-base`, ou no `HEAD` da base antes do fix;
  - mutação: com `requireXboxReadableLayout` devolvendo a linha **recebida** em vez da física, o teste do pendrive nativo tem de falhar (`partitionStyle ""`);
  - com `buildPreparationReceipt` sempre pondo a chave `diskLayout`, o `deepEqual` do teste antigo tem de falhar.
- **T2 reproducao como o usuario (E2E, no slot):** o caminho do usuário (aba BadAvatar USB → escolher o pendrive → Preparar → abrir `.xbox-downloader/preparo.json` no pendrive) **exige gravar num dispositivo real, e nenhum disco está liberado** (manual, Teste: "nunca escolha um disco na tela BadAvatar USB"). O portão e o recibo só rodam dentro de `prepareFixedBadAvatarDevice`, que exige `requireSafeWindowsUsbTarget` com `BusType USB`, então um destino local não substitui o pendrive.

  No slot, roda só a parte que não grava:
  1. `npm start` na lane;
  2. abrir a tela BadAvatar USB **sem selecionar disco**;
  3. conferir que ela carrega sem erro e que o console do backend na Home mostra o banner `Xbox 360 Companion Backend Server`, com `Get-Process godsend-windows-x64 | Select Id,Path` apontando para a lane.

  Sinal: tela renderizada e nenhum erro novo em `%APPDATA%\xbox-360-companion-electron\logs\`. A prova do recibo com layout num pendrive real vai para **"falta para close"**.
- **Controle positivo:** os dois testes novos, rodados contra o código da base (`deploy --at-base` não existe neste projeto, saída 2), **falham**:
  - `preparationReceipt.test.cjs`: não há `diskLayout` no recibo;
  - `xboxDiskLayoutPolicy.test.cjs`: o portão devolve `undefined`.

  É o sintoma "o layout do disco não sai da máquina do cliente" medido pela unidade. O sintoma do cliente (Xbox mostra "Não Formatado") não tem controle positivo aqui: precisa do console.
- **T3 regressao direcionada:**
  - o preparo **sem** formatar e **com** formatar continua passando pelos mesmos `throw` do portão (testes das linhas 149–199 de `xboxDiskLayoutPolicy.test.cjs`, sem mudança);
  - o teste "data dentro do plano transacional muda o planHash" de `preparationReceipt.test.cjs` continua verde: o recibo não entrou no plano;
  - `go test -count=1 ./...` em `src/server`: o fix não toca Go, então rc 0 como na linha de base.
- **Falta para close** (não é reprovação):
  - prova em pendrive real: recibo com layout, mais o teste GPT → MBR de T2 ("Teste em hardware — passo 2", ainda sem resultado registrado);
  - T5 no #153 (cliente);
  - Xbox listando "Dispositivo USB — N GB livres";
  - decisão do dono sobre T4;
  - orientação do suporte no `digitalstoregamesproject` (resto de T6);
  - versão publicada.

### Sessoes seguintes
- dev: effort high, ultrathink nao — o manual pede `high` para `fixedBadAvatarPreparationService.ts`. A mudança é aditiva e mecânica, mas o recibo precisa continuar fora da transação e incapaz de derrubar o preparo. Não há raciocínio aberto.
- teste: effort medium, ultrathink nao — bateria de unidade, duas mutações e um E2E que só abre a tela. Não há classificação sutil de falha.

## Correcao (pipeline 20261010-2242, rodada 1)

O que mudou (T3 do Planejamento, sem desvio do plano):
- `src/electron-app/infrastructure/preparationReceipt.ts`:
  - `PreparationDiskLayout` (novo, exportado): os 12 campos do plano (`verdict`, `formatted`, `partitionStyle`, `partitionCount`, `mbrType`, `logicalSectorSize`, `physicalSectorSize`, `fileSystem`, `partitionSizeBytes`, `allocationUnitBytes`, `model`, `manufacturer`). Sem serial.
  - `PreparationReceipt.diskLayout?` e `buildPreparationReceipt({ ..., diskLayout? })`: a chave só entra quando vem (`...(fields.diskLayout ? { diskLayout } : {})`), e o recibo antigo continua idêntico. `schemaVersion` fica 1.
- `src/electron-app/services/fixedBadAvatarPreparationService.ts`:
  - `requireXboxReadableLayout` agora devolve `Promise<{ verdict: "ok" | "unknown"; device: PhysicalUsbDevice }>`, com `device = source` (a linha física quando `readLayout` respondeu; senão, a recebida). Os `throw` de reprovação não mudaram.
  - `prepareFixedBadAvatarDevice` guarda `layoutCheck` e, **dentro do `try` do recibo que já existia**, monta `diskLayout` de `layoutCheck.device`, com `formatted: request.formatDrive === true`, `model: friendlyName` e `allocationUnitBytes: device.allocationUnitBytes || layoutRow.allocationUnitBytes`. `device` aqui é a linha relida pela `requireSafeWindowsUsbTarget` antes da escrita; `enumerateSafeWindowsUsbDevices` a passa por `fillAllocationUnits` (`windowsUsbDeviceService.ts:564`). A linha do log passou a ser `recibo do preparo gravado: modo X, pacote Y, layout <verdict>`. Um erro ali continua só no `appendAppEvent` e não derruba o preparo.
- Testes:
  - `tests/unit/preparationReceipt.test.cjs` ganhou um teste novo: o recibo com `diskLayout` grava os 12 campos e não tem `serial`. O `deepEqual` do teste antigo continua exato.
  - `tests/unit/xboxDiskLayoutPolicy.test.cjs`:
    - pendrive nativo + leitura física → `verdict "ok"` e `device` com `MBR`/1/12/modelo da linha **física**;
    - leitura `null` → `verdict "unknown"` e `device === nativeRow`.
- Docs (doc-sync): `AGENTS.md` (entrada `preparationReceipt.ts`) e `docs/features.md` (o parágrafo do recibo) descrevem `diskLayout`, sem serial e ainda fora da transação. `CHANGELOG.md` `[Unreleased]` → `### Fixed`. A versão não sobe (manual, Dev). `CHANGELOG.md` foi reservado com `claim`.

Ajustes ao Plano de teste: nenhum. As duas mutações do plano valem como escritas:
- `requireXboxReadableLayout` devolvendo a linha recebida → o teste do pendrive nativo cai em `partitionStyle ""`;
- `buildPreparationReceipt` sempre com a chave → o `deepEqual` do teste antigo cai.


## Confirmação de campo — NEGATIVA: o `Set-Partition -MbrType 12` da T2 falha em pendrive e HD reais e o preparo morre sem saída (chamado #254, triagem de 2026-10-22)

**Resultado limpo, não inconclusivo:** nenhuma outra falha estava ativa nas medições abaixo. O preparo falha
**no próprio passo que esta correção acrescentou**. A decisão aberta "(b) `Set-Partition -MbrType 12` incluído
antes de H2 ser decidida" (Passagem de bastão) teve resposta em campo, e ela foi contra. Pela regra de
[`../retest/README.md`](../README.md), o doc deve **voltar para `open/`**. Voltou em 2026-10-23, a pedido do dono.

### O que o cliente viveu (chamado #254, sessão `268796283584649@lid`, Xbox LT, horários UTC)

- `[145373]` 17/10 00:25: print do preparo com *"Format-Volume FAT32 realizado com sucesso"* seguido de
  *"Set-Partition : Not Supported … StorageWMI 1,Set-Partition"*;
- `[145375]` *"Mesma mensagem"* e `[145377]` *"Mesma coisa"* (trocou de porta e reiniciou o PC);
- `[145379]`: formatou em FAT32 pelo Windows e preparou **sem** "Formatar antes". O portão respondeu: *"A partição
  está marcada com o tipo 4, e não como FAT32 (11 ou 12). Marque 'Formatar antes' e tente novamente"*. É um beco
  sem saída: o caminho "com formatar" é justamente o que falha;
- `[145383]`: com "Formatar antes", o mesmo `Set-Partition` falhou;
- `[145405]` 00:57: *"consegui, formatei em outro app"*. O preparo **sem formatar** passou pelo portão, e
  portanto o tipo já era 11/12. `[145419]` 01:01: *"Funcionou"*. **O console leu esse pendrive.** O cliente só
  saiu do beco com uma ferramenta de terceiros.

### Telemetria (`errors`, `xbox-360-companion/electron-main`, `tools:badavatar-prepare`, todas `ElectronApp v2.12.110`)

`SELECT id, time, … FROM errors WHERE message LIKE '%Set-Partition%'`: **17 falhas, 4 clientes, 6 dispositivos,
de 13/10 a 23/10**. Todas ainda com `status = open`, ou seja, nenhuma triagem de telemetria as viu.

| ids | quando (UTC) | máquina (`Users\…`) | dispositivo | erro |
|---|---|---|---|---|
| 9936, 9937, 9940, 9956 | 13/10 | `ronni.bassoli` / `Ronni Cesar Ba…` | SanDisk Cruzer Fit, Cruzer Blade | `Not Supported` |
| 10019, 10020 | 14/10 | `USER` | **TOSHIBA MK3265GSX** (HD de 320 GB, ramo `> 32 GB` com `fat32format`) | `Not Supported` |
| 10527, 10529–10531, 10533, 10534 | 17/10 | `PNA-USER` (**este cliente**) | Kingston DataTraveler SE9, VendorCo ProductCode | `Not Supported` |
| 10722, 10723, 10727, 10732 | 19/10 | `jhsil` | USB DISK 2.0 | **`Invalid Parameter`** (`StorageWMI 5`) |
| 11367 | 23/10 01:02 | `PNA-USER` | Kingston DataTraveler SE9 (outro, disco 2) | `Not Supported` |

Mais o portão (`… marcada com o tipo …`): 9 rejeições entre 13/10 e 20/10, entre elas `10526` e `10532`, que são deste cliente.

### Reincidencia em campo (v2.12.123) — Caso 3: chamado #343 (sessao `194291435589732@lid`, 2026-11-07 a 2026-11-08)

O cliente conectou um HD externo USB que ja continha jogos de Xbox 360 e rodava no console, pretendendo mantê-los.
Instruído pelo suporte a desmarcar "Formatar antes" para preservar os dados, o preparo foi sumariamente bloqueado pelo portão:
- `[170536]` 07/11 14:29: print da tela do Companion exibindo o bloqueio do portão: *"O Xbox 360 não vai ler este dispositivo como está. A partição está marcada com o tipo 4, e não como FAT32 (11 ou 12). Marque 'Formatar antes' e tente novamente."*.
- Telemetria de producao confirmada na tabela `errors` (`project = xbox-360-companion/electron-main`, `method = tools:badavatar-prepare`, `user_agent = ElectronApp v2.12.123`):
  - ID `12849` (2026-11-07 14:19:55)
  - ID `12926` (2026-11-08 12:34:24)
  - ID `12929` (2026-11-08 12:39:21)
O portao protege contra leitura incorreta no console, mas forcar "Formatar antes" deixa o comprador que possui biblioteca previa sem nenhuma opcao in-place (sem formatacao destrutiva), gerando atrito e pedido de estorno.


O log é o mesmo em todas as linhas (exemplo: `10527`):

```
Disco USB validado: 1 (Kingston DataTraveler SE9)
Layout de chegada: MBR, 1 particao(oes), tipo 4, setor 512
Formatando unidade (<= 32 GB) diretamente...
Format-Volume FAT32 realizado com sucesso.
Particao marcada com tipo 4, nao FAT32; corrigindo para 12 (FAT32 LBA)...
Set-Partition : Not Supported
```

### O que isto prova no código (aberto em `HEAD`, 2.12.116, sem mudança desde a 2.12.110 neste trecho)

- `infrastructure/fat32Format.ts::buildGuardedWindowsFat32Script`: `Get-XboxLayoutProblem` (linhas 128–134) olha
  só o estilo e a contagem de partições. Por isso `MBR, 1 partição, tipo 4` **não** dispara `$needsNewTable`, e
  o ramo `<= 32 GB` formata no lugar com `Format-Volume` (linha 308). Esse ramo é o único que este cliente viu;
  o HD de 320 GB entrou no ramo do `fat32format`.
- A conferência final (linhas 501–511) chama `Set-Partition … -MbrType 12 -ErrorAction Stop` **sem nenhum
  plano B**. A exceção cai no `catch` (linhas 516–519), que grava o erro no log e faz `exit 1`. O preparo falha,
  e o dispositivo fica formatado em FAT32 com o tipo 4.
- **H2 confirmada em hardware real:** `Format-Volume` (e o `fat32format`, no caso do Toshiba) **mantém** o byte de
  tipo que chegou. No VHD (S3/S5) eles tinham gravado 12; em pendrive real, não gravaram.
- **O portão estava certo:** o pendrive que outro aplicativo deixou com tipo 11/12 passou pelo portão e foi lido
  pelo console (`[145419]`). Isso reforça a H2 como causa provável do "Não Formatado" do caso 1.

### Hipóteses — nenhuma verificada — sobre por que o `Set-Partition` recusa

- **HA — o disco é "superfloppy"** (volume FAT direto no setor 0, sem tabela MBR de verdade). Nesse caso o
  Windows sintetiza `MBR, 1 partição`, o `MbrType` reportado não corresponde a byte nenhum, e não há tabela para o
  `Set-Partition` alterar (daí o *Not Supported*). A favor: **todos** os 6 dispositivos, inclusive o HD, chegaram
  com o mesmo tipo 4. Byte `0x04` de verdade (FAT16 < 32 MB) em pendrive de vários GB seria raro. Teste: ler o
  setor 0 de um desses dispositivos (assinatura `55AA` + tabela em `0x1BE`, ou boot sector FAT em `0x0`).
- **HB — o provedor de armazenamento não aceita trocar o `MbrType` de disco removível.** Teste: `Set-Partition
  -MbrType 12` num pendrive com MBR real e tipo 4 gravado de propósito.

### Correção sugerida (não implementada; vale para HA e para HB)

- `Get-XboxLayoutProblem` passa a tratar **tipo fora de 11/12 na chegada** como layout que o Xbox não lê. Isso
  manda o dispositivo para o `diskpart clean` + `convert mbr`, o caminho que o teste em VHD provou que sai com tipo
  12 (S1, S2, S4). Com isso, o `Set-Partition` só roda depois do caminho limpo, se é que ainda precisa rodar.
- Se o tipo final continuar errado depois de formatar no lugar, o script **recria a tabela** pelo mesmo caminho
  limpo, em vez de `throw` (ou, no mínimo, tenta `diskpart … set id=0C override` antes de desistir).
- O texto do portão "Marque 'Formatar antes'" não pode ser a única saída enquanto "Formatar antes" falhar no
  mesmo dispositivo.
- Prova: reproduzir com um pendrive em superfloppy (HA) ou com tipo 4 gravado (HB) em `scripts/vhd-format-test/`.
  O teste precisa falhar no código de hoje com `Set-Partition`. Depois do fix, precisa terminar em `MBR, 1, tipo 12`.

### Cliente

O pendrive de 17/10 o cliente resolveu sozinho. A falha `11367` (23/10 01:02) é um preparo BadAvatar novo
(`tools:badavatar-prepare`) num segundo Kingston (disco 2), na mesma noite em que o HD preparado não disparava o
exploit. A conversa não diz para que era esse pendrive (ver
[`badavatar-hd-preparado-nao-dispara-com-avatares-cinzas-no-console-onde-o-pendrive-funcionou_2026-10-22T23-00.md`](../open/badavatar-hd-preparado-nao-dispara-com-avatares-cinzas-no-console-onde-o-pendrive-funcionou_2026-10-22T23-00.md)).

## Passagem de bastão — T7 (2026-10-23): tipo errado vira "recriar a tabela", e o `Set-Partition` deixa de ser beco sem saída

**Objetivo testável:** um dispositivo que chega `MBR, 1 partição, tipo ≠ 11/12` termina o preparo com "Formatar
antes" em `MBR, 1, tipo 12`, **sem** depender do `Set-Partition`. Se o tipo final ainda vier errado, o preparo não
morre no `Set-Partition`: recria a tabela uma vez antes de desistir.

**Símbolos já abertos nesta análise** (`src/electron-app/infrastructure/fat32Format.ts::buildGuardedWindowsFat32Script`, HEAD `4fb09d8`):

- `Get-XboxLayoutProblem` (linhas 128–134): devolve problema só para estilo ≠ MBR ou contagem ≠ 1. **Não olha o
  tipo**, e é por isso que o tipo 4 cai no formatar-no-lugar.
- `Get-Fat32MbrTypeProblem` (linhas 136–140): devolve problema para tipo ≠ 11/12. Hoje só é usada na conferência
  final.
- Linhas 286–295: `$arrivalProblem = Get-XboxLayoutProblem …` → `$needsNewTable`. `$targetBytes` passa a ser o
  disco inteiro quando `$needsNewTable` é verdadeiro.
- Ramo `<= 32 GB` (linhas 301–398): sem `$needsNewTable`, roda `Format-Volume`, depois `fat32format`, depois
  `format.com` no lugar. Com `$needsNewTable` (ou se os três falharem), roda `diskpart clean`, `convert mbr`,
  `create partition primary` e `format fs=fat32` (linhas 339–360), com recurso a NTFS + `fat32format` (362–393).
- Ramo `> 32 GB` (linhas 399–470): `$needsNewTable` → partição crua via diskpart (413–434) → `fat32format`.
- Conferência final (linhas 489–511): `Set-Partition … -MbrType 12 -ErrorAction Stop` (linha 505). Em erro, cai
  no `catch` (516–519), que grava o log e faz `exit 1`. **Não há recurso.**
- Portão do app `infrastructure/xboxDiskLayoutPolicy.ts` (linha 65–66): reprova `MBR_TYPE` com *"A partição está
  marcada com o tipo N…"*. O texto que chega ao cliente manda "Marque 'Formatar antes'". O portão está **certo**
  (o pendrive com tipo 11/12 foi lido pelo console no #254) e não deve mudar.

**Tarefas:**

1. **T7a — tipo na chegada.** Incluir o tipo na decisão de `$needsNewTable`, chamando
   `Get-Fat32MbrTypeProblem $partition` junto com `Get-XboxLayoutProblem`. **Só quando "Formatar antes" está
   marcado**, porque o script inteiro só roda nesse caso. O log passa a dizer o motivo.
2. **T7b — recurso no fim.** Se a conferência final achar tipo errado, tentar `Set-Partition` em `try/catch`. Na
   falha, recriar a tabela pelo caminho do diskpart do ramo correspondente, uma vez, e conferir de novo. Só então
   fazer `throw`, com mensagem que **não** mande "marcar Formatar antes".
3. **Prova:**
   - unidade: teste sobre o **texto gerado** pelo `buildGuardedWindowsFat32Script`, no padrão de
     `tests/unit/fat32FormatGuard.test.cjs`, provando que o tipo entra na decisão de recriar e que o
     `Set-Partition` não está mais solto com `-ErrorAction Stop`. **Ele precisa falhar no código de hoje.**
   - VHD: cenário novo em `scripts/vhd-format-test/generate.cjs`, com MBR de 1 partição remarcada com **tipo 4**
     antes do preparo. Deve sair `Recriando a tabela…` e `Layout final: MBR, 1 particao, tipo 12`. Atenção: no VHD
     o `Set-Partition` **funciona** (S6), então o VHD não reproduz o *Not Supported*. O que o VHD prova é o caminho
     novo; a falha original só se reproduz em pendrive real.
   - hardware (critério para fechar): um pendrive real que chegue com tipo 4. Também vale reaproveitar a
     telemetria: depois de publicar, `SELECT … FROM errors WHERE message LIKE '%Set-Partition%'` deve zerar nas
     versões novas.
4. **Doc-sync e versão** (regras do repo): `AGENTS.md`, na entrada de `fat32Format.ts` (a invariante ganha "tipo ≠
   11/12 → recriar"); `docs/CAPACIDADE-E-ESPACO.md`, se citar a regra; versão nos 4 lugares e `CHANGELOG.md`
   `[Unreleased]`.

**Hipóteses abertas** (não bloqueiam T7, que resolve as duas): HA (superfloppy) e HB (provedor recusa em
removível), em "Confirmação de campo — NEGATIVA", acima.

**Frase de abertura da próxima sessão:**
`/bug docs/bugs/open/badavatar-dispositivo-preparado-aparece-como-nao-formatado-no-xbox-360_2026-10-08T17-09.md — ler "Status", "Confirmação de campo — NEGATIVA" e "Passagem de bastão — T7" (no fim) e implementar a T7.`

## Análise antes de implementar T7 (2026-10-23, HEAD `3c635df`)

### Símbolos abertos

- `src/electron-app/infrastructure/fat32Format.ts::buildGuardedWindowsFat32Script`: conferido o que a passagem de
  bastão descreve (linhas 128–140, 286–295, 301–470 e 489–519). Um detalhe a mais: o `$partition` da chegada é a
  partição com letra (`Get-Partition -DriveLetter`). Quando `Get-XboxLayoutProblem` passa (MBR, 1 partição), ela
  é a única do disco, então olhar o tipo dela é olhar o tipo do disco.
- `fat32Format.ts::formatWindowsFat32` (linhas 637–689): em `code !== 0`, o erro que chega ao cliente é o
  `readLogTail(logPath)`, o fim do log do script. Logo, a mensagem do `throw` final é o que o cliente lê. Nenhum
  texto do script manda marcar "Formatar antes"; esse texto só sai do portão do app.
- `services/fixedBadAvatarPreparationService.ts::requireXboxReadableLayout` (linhas 431–480): sem formatar, o
  layout reprovado pede "Marque “Formatar antes”". Com a T7a, "Formatar antes" passa a corrigir o tipo 4, e essa
  orientação deixa de ser um beco sem saída. **O portão não muda.**
- `tests/unit/fat32FormatGuard.test.cjs`: o padrão é executar funções do script de verdade no PowerShell
  (`psFunction` + `runPowerShellCode`, linhas 278–315), mais a ordem do texto gerado (linhas 383–403). O teste das
  linhas 383–403 crava a linha `Set-Partition … -ErrorAction Stop` e o `throw … $typeProblem.`. Os dois mudam.
- `scripts/vhd-format-test/generate.cjs`: S3, S5 e S6 chegam com **tipo 7** e `expectRecreate: false/null`. Com
  a T7a os três passam a recriar a tabela. Isso muda a expectativa, não o objetivo: S6 continua exercitando a
  correção do tipo no fim, porque a remarcação para 7 é aplicada depois da formatação.

### Decisões

- **T7a:** `if (-not $arrivalProblem) { $arrivalProblem = Get-Fat32MbrTypeProblem $partition }`, logo depois do
  `Get-XboxLayoutProblem`. O log de motivo que já existe ("O Xbox 360 nao le este layout (…)") passa a dizer
  `particao com tipo 4, nao FAT32 (11 ou 12)`. Efeito colateral aceito: um pendrive NTFS/exFAT (tipo 7) com
  "Formatar antes" volta ao `clean` + `convert mbr`, que até a 2.12.63 era o caminho de todo preparo. Só
  pendrive que já chega em FAT32 (11/12) é formatado no lugar.
- **T7b:** a correção do tipo no fim vira a função `Repair-Fat32MbrType`. Ela tenta `Set-Partition` em
  `try/catch` e, na recusa, `diskpart select partition N` + `set id=0C override`, que grava o mesmo byte por outro
  caminho (VDS, e não o provedor `StorageWMI` que recusou). Depois relê a partição. Se o tipo continuar errado, o
  `throw` diz que o Windows recusou corrigir o tipo neste dispositivo e manda usar outro pendrive ou HD. **Não**
  manda marcar "Formatar antes".
- **Desvio da passagem de bastão: sem "recriar a tabela uma vez" no fim.** Depois da T7a, o fim só vê tipo errado
  em dois casos. (1) A tabela **acabou** de ser recriada: recriar de novo repete o mesmo `diskpart` e dá o mesmo
  resultado. (2) A partição chegou 11/12 e foi formatada no lugar: `Format-Volume` e `format.com` mantêm o tipo que
  chegou (H2, confirmada no #254), e o `fat32format` grava 12 ou mantém. Nenhum dos dois caminhos deixa tipo fora
  de 11/12. O ramo de recriar seria código que não roda, e por isso não foi escrito.

### Tarefas

| | arquivo::símbolo | prova |
|---|---|---|
| T7a | `fat32Format.ts::buildGuardedWindowsFat32Script` (decisão de `$needsNewTable`) | unidade: as duas linhas de `$arrivalProblem` do texto gerado, executadas no PowerShell com chegada `MBR, 1, tipo 4` → `$needsNewTable` verdadeiro; com tipo 12 → falso. **Falha no código de hoje.** VHD: S3/S5/S6 passam a `expectRecreate: true`, mais o S8 (MBR com 1 partição FAT32 remarcada como tipo 4 antes do preparo) |
| T7b | `fat32Format.ts::Repair-Fat32MbrType` (nova) e conferência final | unidade: a função executada no PowerShell com `Set-Partition` falso que lança *Not Supported* → chama o diskpart com `set id=0C override` e devolve a partição relida; e o `Set-Partition` do texto gerado fica dentro de `try`. **Falha no código de hoje** (a função não existe). VHD: S9 = S6 com o `Set-Partition` da cópia trocado por `throw 'Not Supported'` → log `tentando pelo diskpart`, final tipo 12 |
| doc-sync | `AGENTS.md` (entrada `fat32Format.ts`), `docs/CAPACIDADE-E-ESPACO.md` (linha 68), versão nos 4 lugares, `CHANGELOG.md` | -- |

O VHD é elevado (UAC) e roda à parte. A prova em hardware continua sendo o critério para fechar: pendrive real com
tipo 4, ou a query de telemetria `message LIKE '%Set-Partition%'` zerada nas versões novas.

## Correção aplicada — T7 (2026-10-23, 2.12.117, sem release)

- `fat32Format.ts::buildGuardedWindowsFat32Script`, decisão de chegada: `if (-not $arrivalProblem) { $arrivalProblem
  = Get-Fat32MbrTypeProblem $partition }`. Tipo fora de 11/12 liga `$needsNewTable` e leva ao `clean` + `convert
  mbr` nos dois ramos. O log de motivo que já existia passa a mostrar `particao com tipo 4, nao FAT32 (11 ou 12)`.
- `fat32Format.ts::Repair-Fat32MbrType` (nova): `Set-Partition -MbrType 12` dentro de `try`. No `catch`, grava no log
  `Set-Partition recusou a troca do tipo (<mensagem>); tentando pelo diskpart...` e roda `select disk N`,
  `select partition P` e `set id=0C override`, mais `Update-Disk`. No fim, devolve a partição relida. A conferência
  final chama essa função. Se o tipo continuar errado, lança `… $typeProblem. O Windows recusou corrigir o tipo da
  particao neste dispositivo; use outro pendrive ou HD.`, sem "Formatar antes".
- O parâmetro da função se chama `$diskNumber`, e não `$diskNo`, de propósito: assim o `Update-Disk` dela não
  repete o texto da linha que os patches S6/S7/S9 do VHD trocam, e que o `Replace-Once` exige casar uma vez só.
- **Desvio do plano:** não há "recriar a tabela uma vez" na conferência final. O motivo está em "Análise antes de
  implementar T7 → Decisões".
- `scripts/vhd-format-test/`: S3 e S5 (tipo 7) passam a `expectRecreate: true`. S6 passa a chegar `fat32` (tipo
  12), para continuar exercitando a formatação no lugar mais o `Set-Partition`. Entram o S8 (setup novo
  `fat32-type4` em `run-elevated.ps1`, chegada MBR 1 partição tipo 4) e o S9 (S6 com o `Set-Partition` de
  `Repair-Fat32MbrType` trocado por `throw 'Not Supported…'`).
- Doc-sync: `AGENTS.md` (entrada `fat32Format.ts`), `docs/CAPACIDADE-E-ESPACO.md`, `CHANGELOG.md` e a versão 2.12.117
  nos 4 lugares. O portão do app (`xboxDiskLayoutPolicy.ts` / `requireXboxReadableLayout`) **não mudou**.

## Testes executados — T7 (2026-10-23)

- `npm run tsc` e depois `node --test tests/unit/fat32FormatGuard.test.cjs`: 22 pass / 0 fail.
- **Controle negativo:** `git show HEAD:…/fat32Format.ts` transpilado (`typescript.transpileModule`) por cima do
  `infrastructure/fat32Format.js` compilado deu 19 pass / **3 fail**, cada um pelo motivo certo:
  - `tipo fora de 11/12 na chegada…`: `actual { recria: false, motivo: '' }`, quando o esperado era `recria: true`;
  - `Set-Partition recusado…`: `Repair-Fat32MbrType existe no script`;
  - a ordem da conferência: falta `$finalPartition = Repair-Fat32MbrType …`.

  O `.js` foi restaurado (`cmp` idêntico).
- `npm run test:safety` (tsc, renderer:typecheck e `node --test tests/unit/*.test.cjs`): **360 pass / 0 fail**.
- `node scripts/vhd-format-test/generate.cjs <dir>` gerou 9 cenários. Contados no template, todos os textos que o
  `run-elevated.ps1` troca (guarda de BusType e patches) casam exatamente uma vez: S6, S7 e S9 inclusive.
- **Não rodado:** o pendrive real com tipo 4. O *Not Supported* de verdade só se reproduz em hardware. O critério
  para fechar continua sendo o hardware, ou a telemetria zerada nas versões ≥ 2.12.117:
  `SELECT COUNT(*) FROM errors WHERE message LIKE '%Set-Partition%' AND <versão> >= '2.12.117'`.

### Teste em VHD — T7 (2026-10-23 12:21–12:36, elevado, Windows 10.0.26300)

`run-elevated.ps1` elevado (via `Start-Process -Verb RunAs`) seguido de `generate.cjs --verify`: **9/9 `ok`, exit 0**.
Os discos estavam `2, 1, 0` antes e depois, e os VHDs foram apagados.

| | Chegada (lida pelo harness) | Caminho no log | Final |
|---|---|---|---|
| S1, S7 | 8 GB, GPT, MSR + dados | `disco GPT, nao MBR` → `diskpart clean` + `convert mbr` + `format fs=fat32` | MBR, 1, tipo 12, FAT32 |
| S2 | 8 GB, MBR, 2 partições (FAT32 tipo 12 + NTFS tipo 7) | `2 particoes no disco` → mesmo diskpart | MBR, 1, tipo 12; 4 GB → 8 GB |
| S3 | 8 GB, MBR, 1 partição NTFS **tipo 7** | **T7a:** tabela recriada (antes: `Format-Volume` no lugar) | MBR, 1, tipo 12 |
| S4 | 40 GB, GPT | partição crua + `fat32format` | MBR, 1, tipo 12 |
| S5 | 40 GB, MBR, 1 partição NTFS **tipo 7** | **T7a:** `Recriando a tabela…` → partição crua + `fat32format` | MBR, 1, tipo 12 |
| S6 | 8 GB, MBR, 1 partição FAT32 tipo 12; remarcada como 7 depois de formatar | `Format-Volume` no lugar → `corrigindo para 12` → `Set-Partition` aceitou | MBR, 1, tipo 12 |
| **S8** | 8 GB, MBR, 1 partição `FAT16/mbr4` (**tipo 4**, o layout de campo) | `O Xbox 360 nao le este layout (particao com tipo 4, nao FAT32 (11 ou 12))` → diskpart clean | MBR, 1, **tipo 12**, sem `Set-Partition` |
| **S9** | igual a S6, com o `Set-Partition` da cópia trocado por `throw` | `Set-Partition recusou a troca do tipo (Not Supported (simulado no teste S9)); tentando pelo diskpart...` → *"O DiskPart definiu com êxito a identificação da partição"* | MBR, 1, **tipo 12**, volume FAT32 com a letra |

**O que isto prova:** a T7a recria a tabela para a chegada de tipo 4 (S8) e de tipo 7 (S3, S5) nos dois ramos, e o
caminho limpo sai com tipo 12 sem depender do `Set-Partition`. A T7b sobrevive à recusa do `Set-Partition`: o
`diskpart set id=0C override` grava o tipo, e o volume continua FAT32 e montado (S9). **Continua sem prova:** que
o `diskpart set id` funcione no dispositivo real em que o `Set-Partition` recusou (HA/HB). Com a T7a esse recurso
só roda em casos raros, então a prova de campo é a telemetria.

**Achados do harness nesta rodada:**
- A primeira rodada do dono, num console **não elevado**, falhou nos 9 cenários com `diskpart falhou ()`, sem
  saída e sem `$LASTEXITCODE`: o `diskpart.exe` exige administrador e foi aberto por fora do console. O
  `run-elevated.ps1` passou a conferir a elevação no início e a parar com uma mensagem clara.
- Cada cenário levou de 29 a 53 s, contra 5 a 9 s em 2026-10-08. O Windows passou de 10.0.26200 para 10.0.26300
  entre as duas rodadas. Não foi investigado: não afeta o resultado.
