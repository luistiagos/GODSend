---
fecha_por: dono
movido_por: agente - 2026-12-29 - "Correcao da 2.12.169 revisada e ajustada na 2.12.170 (prazo nas consultas de armazenamento); testes verdes, falta publicar"
---
# Bug: "Formatar antes" para antes de começar porque o Windows mostra a unidade E: mas não devolve a partição dela

- **Detectado em:** 2026-12-29 02:00 (chamado #687 do painel, sessão `28338211012707@lid`, conta 3844)
- **Problema:** #123
- **Origem:** conversa de suporte + telemetria + leitura de `src/electron-app/infrastructure/fat32Format.ts::buildGuardedWindowsFat32Script`
- **Errors (serviço):** 18728 a 18732, 18734 a 18736, 18738, 18739, 18743 a 18746 (14 ocorrências, um só computador)
- **Classe:** falha funcional + diagnóstico; ponto da falha provado, causa no Windows/pendrive não provada (passada 1)
- **Severidade:** P2. O cliente comprou e não consegue preparar o pendrive; repetiu por 36 minutos. O app para antes de apagar o disco
- **Complexidade:** baixa para o diagnóstico e o texto; a correção depende da causa
- **Versão do cliente:** 2.12.166, a mais recente na hora (`APP_UPDATE current=2.12.166, latest=2.12.166`), Windows 10.0.19045
- **Reincidência:** primeira vez neste ponto. Ver "Casos relacionados"

## Sintoma, na ordem que o cliente viveu (2026-12-28, hora local)

1. 18:05 a 18:41: com "Formatar antes" marcado, 14 falhas iguais. Na tela: *"Não foi possível formatar o seu pendrive ou HD (E:).
   Feche pastas abertas dele, tente em outra porta USB ou use outro pendrive ou HD."* (`[260917]`).
2. O agente mandou fechar pastas, trocar de porta e baixar o app de novo. *"Já repeti a operação e o erro continua"* (`[260930]`),
   *"Continua o erro"* (`[260936]`).
3. 18:36, sem formatar: "o Windows marcou o volume como sujo" (18740).
4. 18:37 e 18:54, sem formatar: "O dispositivo precisa estar em FAT32" (18741, 18750).
5. 18:55, sem formatar: `spawn EPERM` (18751). É outro defeito, ver "Escopo".

## Evidência

Texto do erro, igual nas 14 vezes (só muda o número do arquivo temporário):

```
=== fat32format E: ===
Get-Partition : Nenhum objeto MSFT_Partition encontrado com a propriedade 'DriveLetter' igual a 'E'.
+   $partition = Get-Partition -DriveLetter 'E' -ErrorAction Stop
    + FullyQualifiedErrorId : CmdletizationQuery_NotFound_DriveLetter,Get-Partition
```

- No mesmo período o backend enumerava `E:\` como `permitida`, inclusive no segundo da falha.
- Entre as tentativas a unidade sumiu e voltou (18:20:42 a 18:20:47 e 18:36:56 a 18:37:01), e o erro continuou.
- A mesma letra `E:` apareceu ora em FAT32 (18:36 e 18:55, passou em `requireFat32`), ora não (18:37 e 18:54). O log não diz se era o mesmo
  pendrive, outro, ou o mesmo formatado por fora.
- **Ligação com o cliente:** os erros chegaram sem `account_id`. A ligação é pelo horário, pela unidade `E:`, pelo texto da tela e pelo nome
  do usuário do Windows, compatível com a ficha.

## Onde quebra (provado)

- `fat32Format.ts:578-582`: `mountvol E:\ /L` devolveu o GUID esperado. Se não devolvesse, o erro seria "A unidade E: mudou".
- `fat32Format.ts:583`: `Get-Partition -DriveLetter ... -ErrorAction Stop` não acha a partição e encerra o script. Nada foi apagado: a
  formatação e o diskpart vêm depois.
- `badAvatarPrepareError.ts::formatPowerShellFormatError`: nenhum padrão casa com esse erro, e ele cai no texto genérico, que manda fechar
  pastas. Foi esse texto que guiou o atendimento.
- A enumeração da tela usa IOCTL direto no volume (`src/server/infrastructure/usb/usb_windows.go`), e o script usa a camada de armazenamento do
  PowerShell (`MSFT_Partition`). Por isso a tela oferece uma unidade que o formatador não encontra.

## Hipóteses — nenhuma verificada

1. A camada de armazenamento do Windows estava desatualizada ou com o serviço parado neste PC. O script não chama `Update-HostStorageCache`.
2. O pendrive tem layout que essa camada não expõe como partição. Contra: o comentário de `Get-XboxLayoutProblem` diz que o Windows cria uma
   partição sintética para disco sem tabela MBR.
3. Pendrive ou leitor com defeito, ou dispositivo que o Windows não expõe como disco USB comum.

O que separa: testar outro pendrive no mesmo PC, print do Gerenciamento de Disco, e `Get-Disk` + `Get-Partition` + `Get-Volume` no PowerShell.

## Casos relacionados

9913 (2026-10-13) e 11024 (2026-10-20), ambos na 2.12.110 e já fechados: `Get-Partition -DiskNumber 1` também não achou `MSFT_Partition`, mas
na conferência **final**, com o `fat32format` já concluído ("Done"). Mesmo tipo de resposta do Windows, outro ponto do script. Favorece a
hipótese 1, não prova.

## Escopo — o que NÃO é este bug

- **`diskpart` "disco inválido"** ([[badavatar-diskpart-responde-disco-invalido-ao-recriar-a-particao-investigacao_2026-12-23T13-36]]): falha
  depois da linha 583. O diagnóstico da 2.12.167 não é alcançado aqui.
- **`spawn EPERM` do 18751:** `driveRepairService.ts::checkChkdskFatErrors` promete devolver `null` com acesso negado, mas o `spawn` lança
  antes de o `child.on("error")` existir, a Promise rejeita e o preparo para. Outra causa:
  [[badavatar-preparo-para-em-spawn-eperm-quando-o-windows-nega-abrir-o-chkdsk_2026-12-29T11-04]].
- **Versão antiga do app:** descartado, o cliente já estava na última.

## Tarefas propostas

1. `fat32Format.ts`, linha 583: ao não achar a partição, chamar `Update-HostStorageCache`, esperar e repetir a consulta **uma vez**, mantendo
   todas as validações seguintes. Teste em `tests/unit/fat32FormatGuard.test.cjs`: acha na segunda consulta e segue; não acha e para sem apagar.
2. Se continuar sem achar, gravar no log o que `Get-Disk`, `Get-Volume` e o serviço de armazenamento respondem (sem número de série). Teste: o
   diagnóstico aparece na mensagem enviada à telemetria.
3. `badAvatarPrepareError.ts`: texto próprio para esse erro (reiniciar o PC, conectar só um pendrive, testar outro), sem falar em pasta
   aberta. Teste em `tests/unit/badAvatarPrepareError.test.cjs` com o texto real acima.

## Análise antes da correção (2026-12-29)

**Símbolos abertos**

- `fat32Format.ts::buildGuardedWindowsFat32Script`: `mountvol` confere o GUID, depois `Get-Partition -DriveLetter ... -ErrorAction Stop`. Em erro, o
  `catch` principal grava o registro no log e sai com 1; o `finally` só desfaz Defender e ShellHWDetection. Nada destrutivo roda antes disso.
- `fat32Format.ts::formatWindowsFat32`: manda à telemetria os **últimos 2500 caracteres** do log. O diagnóstico tem de caber aí junto com o erro.
- `badAvatarPrepareError.ts::formatPowerShellFormatError`: testa "Acesso negado" antes do texto genérico. O padrão novo tem de vir **antes**, porque uma
  consulta do diagnóstico pode responder "Acesso negado".
- `usb_windows.go::probeWindowsDrive`: lê o número do disco e a tabela por IOCTL, mas o app não grava esses valores no log.

**Medições** (nesta máquina, Windows 11, PowerShell 5.1 sem elevação, só leitura)

| Comando | Resultado |
|---|---|
| `Get-Partition -DriveLetter 'Q' -ErrorAction Stop` (letra que não existe) | mesmo texto e mesmo `CmdletizationQuery_NotFound_DriveLetter` do cliente |
| `Update-HostStorageCache -ErrorAction Stop` | `MI RESULT 2` (acesso negado) sem elevação. O script roda elevado, mas a falha não pode derrubar o preparo |
| `Get-Partition` (todas) | partição sem letra tem `DriveLetter` = caractere 0; `AccessPaths` traz o GUID do volume mesmo sem letra |
| `Win32_LogicalDisk` -> `Win32_DiskPartition` de `C:` | devolve disco, tipo, tamanho e offset por outra via que não `MSFT_Partition` |

**Logs do cliente relidos** (`err18728`, `18736`, `18740`, `18741`, `18746`, `18750`, `18751`): o backend lista `E:\:permitida` o tempo todo, sem número
de disco nem tabela. Eles não separam as hipóteses 1, 2 e 3; por isso o diagnóstico da tarefa 2 compara `MSFT_*` com `Win32_*` e procura o GUID.

**Descartado:** seguir formatando pelo número de disco obtido por outra via quando `Get-Partition` não acha a partição. As conferências de
barramento, disco de sistema e tamanho, e a conferência final do layout, dependem da mesma camada que não respondeu.

**O que fazer:** as três tarefas acima, mais: conferir o GUID **de novo** depois da consulta, porque a espera abre uma janela para trocarem o
dispositivo; e gravar no log do app quando a segunda consulta resolver, senão a hipótese 1 nunca se confirma.

## Correção (2026-12-29, 2.12.169, commit `2647a68b`, não publicada)

**A causa no Windows/pendrive do cliente continua não provada.** A mudança cobre a hipótese 1 e faz a próxima falha dizer qual é.

- `fat32Format.ts::Get-TargetPartition`: não achou a partição -> `Update-HostStorageCache`, 2 s de espera, **uma** repetição. A recusa do
  `Update-HostStorageCache` só vai para o log.
- `fat32Format.ts::Get-ValidatedVolumeGuid`: confere o GUID antes e **depois** da consulta. Dispositivo trocado na espera bloqueia a formatação.
- `fat32Format.ts::Write-MissingPartitionDiagnostics`: serviços, `Get-Disk`, `Get-Partition` (com o disco e a letra da partição que tem o GUID
  esperado), `Get-Volume` e `Win32_DiskPartition`. Sem número de série; cada consulta é cortada em 300 caracteres.
- `fat32Format.ts::readStorageCacheRecovery`: quando a segunda consulta resolve, grava no log do app "encontrada so depois de atualizar o cache".
- `badAvatarPrepareError.ts`: texto próprio (reiniciar, conectar só o dispositivo, testar outro), testado antes do padrão "Acesso negado".

**Como ler a próxima ocorrência**

| No diagnóstico | Aponta para |
|---|---|
| log do app com "encontrada so depois de atualizar o cache" | hipótese 1 (cache velho), resolvida pela repetição |
| `Get-Partition: volume esperado no disco #N, sem letra` | a partição existe, só a letra não está associada |
| `em nenhuma particao`, e `Win32: disco #N ...` | hipótese 2: layout que `MSFT_Partition` não expõe |
| `Get-Disk` sem disco USB | hipótese 3, ou serviço de armazenamento com problema (ver `Servicos` e os `erro:`) |

**Verificação**

- `fat32FormatGuard.test.cjs`: 36/36, com as funções geradas rodando no PowerShell 5.1 e as consultas de disco trocadas por dublês. A máquina estava com a
  CPU em 100% e os prazos de 10/20 s do arquivo estouravam; o 36/36 é de uma cópia idêntica com prazo de 240 s. `badAvatarPrepareError.test.cjs`: 14/14.
- `tsc --noEmit`: sem erro.
- Resto da suíte unitária, sem `driveRepairService.test.cjs` (em edição por outra sessão): 666 de 670. As 4 falhas são de `autoUpdate.test.cjs`; isoladas, 1
  passou e 3 repetiram. O teste e os 6 arquivos que ele alcança por import estão iguais ao HEAD `9e83718a`. Em duas, o processo de apoio do teste dura 20 s
  e acabou antes de o script terminar, com a CPU em 100%; na terceira, a pasta temporária ainda estava em uso. Repetir com a máquina livre.
- Comandos reais do Windows, só leitura, na letra inexistente `Q:`: mesmo erro do cliente, diagnóstico completo em 1.284 caracteres (limite 2.500).
- **Não verificado:** a recuperação com um cache realmente velho e uma formatação real de ponta a ponta. A primeira não foi reproduzida; a segunda pede
  administrador e um pendrive (ou `scripts/vhd-format-test`).

**Mesmo padrão em outro lugar, não corrigido aqui:** `ntfsXboxFormat.ts:161` (preparo NTFS do Xbox One/Series) faz a mesma consulta sem repetir.

## Ajuste antes de publicar (2026-12-29, v2.12.170)

A 2.12.169 não foi publicada. A revisão dela achou um risco criado pela própria correção: **o preparo podia ficar parado para sempre**. É risco lido no
código, não foi observado em cliente.

### Análise

- Depois da primeira falha, o script faz cinco chamadas novas ao Storage Management, todas sem prazo: `Update-HostStorageCache`, a segunda
  `Get-Partition` e, no diagnóstico, `Get-Disk`, `Get-Partition` e `Get-Volume`.
- `windowsUsbDeviceService.ts:257` registra que essa camada pode travar sem prazo depois de uma queda de USB.
- `fat32Format.ts::runCommand` e `::runPs1Elevated` esperam o script sem limite. A tela não tem cancelar, e
  `badAvatarHandlers.ts::preparationInProgress` só volta a `false` quando a chamada termina. O usuário teria de fechar o app.

Medido com PowerShell 5.1, sem elevação e sem tocar em disco:

| Pergunta | Como medi | Resultado |
|---|---|---|
| Os quatro comandos aceitam `-AsJob`? | `(Get-Command <nome>).Parameters.ContainsKey('AsJob')` | sim |
| O prazo dispara com a consulta presa? | job CIM real sobre `Win32_PingStatus` (`Address='192.0.2.1'`, `Timeout=120000`) e `Wait-Job -Timeout 4` | sim, aos 4 s |
| O PowerShell encerra com a consulta presa deixada para trás? | o mesmo script, com `exit 1` no `catch` | sim: código 1, `finally` executado, 5,1 s no total |
| E se quem não responde é o outro lado da conexão? | `Get-Disk -CimSession` para um servidor local que aceita e nunca responde | sim: código 1, 7,1 s no total |
| O `-OperationTimeoutSec` que o diagnóstico já usa vale para consulta presa? | `Get-CimInstance` na consulta de 120 s, com 5 s | sim, erro em 5,6 s |
| Relançar o erro da primeira consulta mantém o código que a tela reconhece? | `throw` do `ErrorRecord` guardado, com `$ErrorActionPreference` em `Continue` e em `Stop` | sim, `CmdletizationQuery_NotFound_...` fica no texto |

**Descartado**

- Prazo do lado de fora, em `runPs1Elevated`: o app não elevado não encerra um processo elevado, e desistir de esperar no meio da formatação deixaria o
  disco sendo apagado sem ninguém acompanhar.
- Um temporizador que mata o script: perderia as respostas das outras camadas, que são o que separa as hipóteses 1, 2 e 3.
- `Start-Job`: abriria outro PowerShell por consulta.
- Prazo também na primeira `Get-Partition` e nas consultas depois dela: já eram assim antes do #123, e um PC lento que hoje conclui poderia passar a
  falhar.

**O que fazer**

1. `fat32Format.ts`, função nova `Invoke-StorageQuery` no script: roda o comando com `-AsJob`, espera 30 s e lança "sem resposta do Windows em 30 s". É o
   teto que o app já usa para PC lento (`ENUMERATION_TIMEOUT_CEILING_MS`).
2. `Get-TargetPartition` e `Write-MissingPartitionDiagnostics`: as cinco chamadas passam por ela. Se a segunda consulta falhar, o script relança o erro da
   **primeira**, que é o que as mensagens da tela reconhecem.
3. Testes em `tests/unit/fat32FormatGuard.test.cjs`: nada responde -> para com erro, com o texto certo na tela e as respostas das outras camadas no log;
   só a atualização do cache trava -> segue se a segunda consulta achar a partição.

### Correção e verificação

As cinco chamadas passam por `Invoke-StorageQuery`. Se tudo travar depois da primeira falha, o preparo termina com erro em cerca de 3 minutos (cinco prazos de
30 s, 2 s de espera e duas consultas `Win32` de 20 s).

- `fat32FormatGuard.test.cjs`: antes da correção, 6 dos 7 testes desta consulta falham; depois, 38 de 38 no arquivo inteiro. Um dos testes novos usa
  pedidos reais do Windows, fora da camada de discos.
- Os testes acusam o erro de propósito: relançar o erro da segunda consulta, ou deixar uma única chamada sem prazo, faz o teste novo falhar.
- Comandos reais na letra inexistente `Q:`: mesmo erro do cliente, texto certo na tela e diagnóstico completo em 1.348 caracteres (limite 2.500), 9,5 s
  no total.
- `Update-HostStorageCache` sem elevação respondeu sem erro às 21:57, direto e com prazo: o `MI RESULT 2` da tabela da análise não é constante. Com uma
  conexão que não abre, o erro chega ao log igual, com e sem prazo.
- Suíte unitária completa numa cópia do commit `4052b0e6` com esta mudança: 758 de 759. A que falhou procura os programas do servidor já compilados, que
  ficam fora do git, e passa na pasta do projeto. `tsc`, `renderer:typecheck` e o teste de versão do Go: sem erro.
- O preparo do Xbox One/Series usa a mesma consulta desde `4052b0e6` (`TARGET_PARTITION_LOOKUP_PS`), então o prazo vale lá também.
- **Não verificado:** o armazenamento do Windows travado de verdade. O prazo foi provado com consultas presas de outro tipo.

## Prova num HD USB real (2026-12-30, código da 2.12.170 publicada, autorizada pelo dono)

HD USB de 500 GB (disco 2, `E:`), que chegou em NTFS com uma partição. A formatação foi chamada pela função que o "Formatar antes" usa (`formatVolumeFat32`), sem dublê:

- terminou em 26,2 s: tabela recriada, FAT32, MBR, uma partição de tipo 12;
- o dispositivo voltou e passou na conferência de layout do app (`requireXboxReadableLayout`: o Xbox 360 lê); 8 MB gravados e lidos iguais;
- a "Detecção de Hardware do Shell", suspensa durante a formatação, voltou a rodar.

Antes, no mesmo HD e só leitura, a conferência do script (cortada antes da primeira escrita) passou no caso normal. Com a primeira consulta falhando (simulada), achou a
partição depois de atualizar o cache; com a consulta por letra sempre falhando, gravou o diagnóstico completo e parou.

**O que esta prova não cobre:** o defeito do cliente, porque neste PC o Windows devolve a partição; um pendrive de até 32 GB, que usa outros formatadores; e o resto do preparo
BadAvatar (cópia dos arquivos), que não foi rodado.

## Critérios para fechar

- [ ] Causa identificada com o diagnóstico da tarefa 2 ou com o teste do cliente
- [ ] O cliente do #687 preparou o pendrive, ou ficou provado que o defeito é do pendrive/PC
