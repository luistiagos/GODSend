---
fecha_por: dono
movido_por: agente - 2026-12-30 - "publicado/2.12.170 contem a correcao (4052b0e6); movido com a autorizacao do dono"
versao_minima: 2.12.170
---
# Bug: o preparo do pendrive/HD para Xbox One/Series para quando o Windows não devolve a partição da letra, sem nova tentativa e com orientação errada na tela

- **Detectado em:** 2026-12-29 17:20 (leitura do código, ao corrigir o mesmo defeito no fluxo do Xbox 360)
- **Origem:** `src/electron-app/infrastructure/ntfsXboxFormat.ts::buildGuardedWindowsNtfsXeniaScript`
- **Errors (serviço):** N/A. **Nenhum cliente caiu nisto até agora** (medição abaixo)
- **Classe:** falha funcional + ux
- **Severidade:** P2, pelo efeito se acontecer (o cliente não consegue preparar o dispositivo). Sem ocorrência conhecida, não é urgente
- **Complexidade:** alta pelo critério do `docs/bugs/aberto/README.md` (formatação de disco), embora a solução já exista no fluxo vizinho
- **Versões:** código do HEAD `1159d206` (2.12.169). O arquivo só tem o commit de criação, `044ff66f` (2026-11-26)
- **Reincidência:** mesmo padrão de
  [[badavatar-formatar-antes-falha-porque-o-windows-nao-devolve-a-particao-da-letra_2026-12-29T02-00]] (#123, chamado #687), corrigido só em
  `fat32Format.ts` no commit `2647a68b`

## Sintoma (previsto, não observado)

O dispositivo aparece na lista, o cliente aceita a permissão do Windows e o preparo para. O script registraria o mesmo erro do #687:

```
Get-Partition : Nenhum objeto MSFT_Partition encontrado com a propriedade 'DriveLetter' igual a 'E'.
    + FullyQualifiedErrorId : CmdletizationQuery_NotFound_DriveLetter,Get-Partition
```

Na tela sai este texto, obtido executando `formatErrorForUser` com o erro acima e `{ area: "drive-maintenance", driveRoot: "E:\\" }`:

> Não foi possível concluir a verificação do seu pendrive ou HD (E:). Feche todas as pastas abertas dele, desconecte e conecte em outra porta
> USB e tente novamente.

É a mesma orientação que prendeu o cliente do #687 por 36 minutos: pasta aberta não tem relação com esse erro.

## Causa raiz

A consulta é feita uma única vez, com `-ErrorAction Stop`, em dois pontos de `ntfsXboxFormat.ts`:

| Linha | Quando roda | Se a partição não vier |
|---|---|---|
| 161 | validação, antes de qualquer alteração; só com alvo `volume` | para sem apagar nada |
| 427 | conferência final, em todos os modos | **o disco já foi formatado** (se pedido) e as permissões já foram aplicadas; mesmo assim o preparo é dado como falho |

- Na linha 427 o serviço (`xboxOneSeriesUsbService.ts::prepareXboxOneSeriesDevice`) recebe a exceção de `executeWindowsNtfsXeniaSetup` e não chega à
  verificação de permissões nem à gravação do marcador. O dispositivo pode estar bom, e a tela diz que falhou.
- `Update-HostStorageCache` não é chamado no arquivo. Depois de formatar há só `Update-Disk` (linhas 301 e 425).
- O modo "corrigir permissões" (`tools:xenia-repair-permissions`) usa o mesmo script com `formatDrive: false` e passa pelas duas linhas.
- A lista e a revalidação tentam primeiro a enumeração nativa em Go, por IOCTL (`windowsUsbDeviceService.ts::enumerateSafeWindowsUsbDevices`). Por
  isso a tela pode oferecer uma unidade que o `Get-Partition` não encontra.
- `ipc/xboxOneSeriesHandlers.ts` traduz o erro com `userFriendlyError.ts::formatErrorForUser`, que não conhece esse caso e cai no texto geral de
  `drive-maintenance`. O texto novo do #123 está em `badAvatarPrepareError.ts` e não vale aqui.

**Não provado:** por que o Windows responde assim. A causa no computador do #687 também está em aberto; o cache desatualizado é hipótese.

### Ponto vizinho, a decidir na correção

Linha 305: `Get-Partition -DiskNumber $diskNo -ErrorAction Stop`, logo depois do `diskpart`. Se ela não achar partição, lança, e as alternativas das
linhas 306-317 (consulta pela letra e `assign`) não rodam. Os erros 9913 e 11024 mostram essa consulta por número falhando no fluxo do Xbox 360,
depois de formatar. O disco já foi apagado nesse momento.

## Medição na telemetria (2026-12-29, só leitura)

`python telemetria.py todos --prefixo xbox-360-companion --desde 2026-11-26` (dia em que o fluxo foi criado), qualquer status: **1.197 erros**.

- Com `MSFT_Partition` ou `NotFound_DriveLetter` na mensagem: 14, todos do #687 (18728 a 18732, 18734 a 18736, 18738, 18739, 18743 a 18746), do Xbox 360.
- Com `xenia` em qualquer campo devolvido: 1, o 17165 (2026-12-17, fechado). É **outro erro**: "A unidade D: mudou antes do preparo", porque o
  `mountvol` não achou o volume. Para antes da linha 161.

Limite: isso mostra que ninguém reportou, não que não possa ocorrer. Não medi quantas pessoas usam o preparo do Xbox One/Series, então a ausência
pode ser só pouco uso.

## Como reproduzir

Não reproduzido de ponta a ponta. Em teste, com as funções do script no PowerShell 5.1 e um dublê de `Get-Partition` que lança
`CmdletizationQuery_NotFound_DriveLetter` (mesma técnica de `tests/unit/fat32FormatGuard.test.cjs`):

1. dublê falha na primeira chamada e acha na segunda: hoje o preparo para; deveria seguir;
2. dublê falha sempre: hoje para sem diagnóstico; deveria parar, sem apagar, com o diagnóstico no log.

## Tarefas propostas

1. **Linha 161:** usar a recuperação que já existe em `fat32Format.ts` (`Get-TargetPartition` e `Write-MissingPartitionDiagnostics`), extraída para um
   trecho PowerShell compartilhado, sem copiar. Conferir de novo o GUID do volume depois da espera e manter todas as validações seguintes.
   Teste em `tests/unit/ntfsXboxFormat.test.cjs`: os dois casos acima, e dispositivo trocado durante a espera bloqueia.
2. **Linha 427:** mesma recuperação. Se ainda faltar, a mensagem não pode dizer que nada foi apagado. Teste: falha só na conferência final.
3. **Tela:** texto próprio para esse erro no fluxo do Xbox One/Series: reiniciar o computador, conectar só esse dispositivo, testar outro. "Esta
   tentativa não apagou nada" só quando a falha for na validação. Teste com o texto real do erro.
4. **Linha 305:** decidir se entra na mesma correção (ver "Ponto vizinho").

Cuidados ao reaproveitar:

- As funções usam `$log`, `$expectedVolumeGuid` e `Normalize-VolumeGuid`. Com alvo `unassigned-disk`, `$expectedVolumeGuid` **não existe** no script, e
  depois de formatar o GUID antigo pode não valer mais: na linha 427 o diagnóstico "volume esperado em nenhuma particao" enganaria.
- Aqui a mensagem leva os últimos **2.000** caracteres do log (`executeWindowsNtfsXeniaSetup`), contra 2.500 no `fat32Format.ts`. O diagnóstico medido
  no #123 teve 1.284, sem disco USB defeituoso; conferir se cabe junto com o erro.
- `readStorageCacheRecovery` (registro de que a segunda consulta resolveu) só é chamado por `formatWindowsFat32`; chamar também aqui.
- Não formatar por número de disco obtido por outra via: as conferências de USB, disco de sistema e tamanho dependem dessa partição.

## Análise antes da correção (2026-12-29)

**Símbolos abertos**

- `ntfsXboxFormat.ts::buildGuardedWindowsNtfsXeniaScript`: roda com `$ErrorActionPreference = 'Stop'` (o de `fat32Format.ts` usa `Continue`). Qualquer
  erro cai no `catch` principal, que grava o registro no log e sai com 1. O `diskpart` só é chamado depois da validação.
- `ntfsXboxFormat.ts::executeWindowsNtfsXeniaSetup`: em erro, lança os últimos 2.000 caracteres do log como mensagem.
- `fat32Format.ts::Get-TargetPartition` e `Write-MissingPartitionDiagnostics`: usam `$log`, `$expectedVolumeGuid` e `Normalize-VolumeGuid` do script que as contém.
- `userFriendlyError.ts::formatErrorForUser`: também roda no renderer, sobre a mensagem já traduzida (`UsbGamesPage.tsx:354`). O texto novo tem de
  sobreviver a uma segunda passagem. Os padrões genéricos (`/530/`, `/4 GB/`, "acesso negado") casariam com números e respostas do diagnóstico, então
  o caso novo vem antes deles.
- `telemetry.ts`: corta a mensagem em 4.000 caracteres. Subir o trecho do log para 2.500 cabe.

**Medições** (nesta máquina, PowerShell 5.1 sem elevação, só leitura)

| Comando | Resultado |
|---|---|
| `Get-Partition -DriveLetter 'Q' -ErrorAction Stop` | `CmdletizationQuery_NotFound_DriveLetter,Get-Partition` |
| `Get-Partition -DiskNumber 99 -ErrorAction Stop` (a consulta da linha 305) | `CmdletizationQuery_NotFound_DiskNumber,Get-Partition` |
| `Get-Volume -DriveLetter 'Q' -ErrorAction Stop` (linhas 324 e 428) | `CmdletizationQuery_NotFound_DriveLetter,Get-Volume` |
| `@($null \| Where-Object { $true }).Count` | 1: com GUID vazio, o diagnóstico daria uma partição sem `AccessPaths` como dona do volume |
| `formatErrorForUser` com o texto real de letra e de disco | os dois caem em "Feche todas as pastas abertas dele" |
| `version.json` publicado | 2.12.168. A 2.12.169 ainda não saiu; esta correção entra nela |

**Decisões**

- **Linha 305 entra na correção.** É o mesmo defeito no mesmo script, e ali o disco já foi apagado. As alternativas das linhas 306-317 não ajudam sem
  atualizar o cache, porque também dependem do `Get-Partition`.
- **GUID depois de formatar:** `$expectedVolumeGuid` passa a vazio (o `clean` cria outro volume) e o diagnóstico diz que não há GUID para procurar.
- **"Não apagou nada" só com prova:** o `catch` grava por último `Formatacao iniciada nesta tentativa: sim|nao`. A tela só afirma com o `nao` escrito.
  Por ser a última linha, nunca é cortada do trecho enviado.

**Descartado**

- Dar o preparo como concluído quando só a conferência final não acha a partição: aceitaria um disco sem conferir. Continua falhando, com texto certo.
- Conferir o GUID de novo na conferência final: o serviço já testa as permissões na unidade depois do script, e um dispositivo trocado reprova ali, a não ser que já
  estivesse preparado.

**O que fazer:** tarefas 1 a 4. Testes em `ntfsXboxFormat.test.cjs`, com o script gerado inteiro rodando no PowerShell 5.1 e todas as chamadas externas
trocadas por dublês; texto da tela em `userFriendlyError.test.cjs`.

## Correção (2026-12-29, 2.12.169, publicada na 2.12.170)

- `fat32Format.ts::TARGET_PARTITION_LOOKUP_PS`: `Get-TargetPartition` e `Write-MissingPartitionDiagnostics` saíram do script FAT32 para este trecho, que os dois
  scripts usam. `Get-TargetPartition` também busca pelo número do disco. Sem GUID, o diagnóstico diz "sem GUID para procurar".
- `ntfsXboxFormat.ts`: as três consultas (validação, logo depois do `diskpart`, conferência final) atualizam o cache e repetem uma vez. Na validação, o GUID é
  conferido antes e depois. O `catch` grava por último se a formatação começou. A mensagem leva 2.500 caracteres do log, e a recuperação vai para o log do app.
- `userFriendlyError.ts`: texto próprio, só na área `drive-maintenance`:
  - não formatou: "O Windows mostra o seu pendrive ou HD (E:), mas não deixou o programa chegar até ele. Esta tentativa não apagou nada. Reinicie o
    computador, conecte só esse pendrive ou HD, abra o programa e tente novamente. Se continuar, teste com outro pendrive ou HD."
  - já formatou: "O seu pendrive ou HD (E:) já foi formatado, mas o Windows não deixou o programa conferir se ele ficou pronto. Reinicie (...)"
- **Diferença do plano:** em "corrigir permissões", a falha na conferência final também diz "não apagou nada", porque ali nada é formatado.

**Verificação**

- `ntfsXboxFormat.test.cjs` 17/17 e `userFriendlyError.test.cjs` 14/14. O script gerado roda inteiro no PowerShell 5.1 com dublês, sem alcançar `diskpart` nem `icacls`.
- Contraprova: cada peça desfeita sozinha (linhas 161, 305 e 427, reconferência do GUID, GUID zerado, marca de formatação) derruba os testes dela.
- `fat32FormatGuard.test.cjs` + `badAvatarPrepareError.test.cjs`: 50/50, sem mudar esses testes.
- Resto da suíte unitária: 674 de 675. A falha, "rename-aside troca o .exe" (`autoUpdate.test.cjs`), passou isolada; a máquina estava com 96% de CPU e o teste não
  importa nada do que mudou. `tsc` do processo principal e do renderer: sem erro.
- Comandos reais do Windows, só leitura: letra `Q:` e disco 99 inexistentes dão o diagnóstico completo em 1.305 e 1.308 caracteres; `C:` é achada de primeira.
- **HD USB real** (JMicron 465,8 GB, MBR, FAT32, com arquivos), sem formatar e sem elevar, com `diskpart`, `icacls`, `takeown` e `New-Item` trocados por funções que
  abortam:
  - a validação passa (GUID, disco USB 2, capacidade) e para em "está em FAT32, e não em NTFS", antes de qualquer escrita;
  - com a primeira consulta falhando (simulada), o `Update-HostStorageCache` real roda, a segunda consulta real acha a partição e a validação segue;
  - com a consulta pela letra falhando sempre (simulada), o diagnóstico real sai completo em 1.107 caracteres, com o disco USB, e a tela mostra o texto novo.
- **Preparo real, elevado, no mesmo HD** (apagado com autorização do dono), por `prepareXboxOneSeriesDevice`, com o código compilado:

  | Rodada | Resultado |
  |---|---|
  | formatar, sem simulação | 25 s; MBR, NTFS, permissões conferidas, marcador gravado |
  | corrigir permissões, com um arquivo de herança cortada e sem `S-1-15-2-1` | 24 s; mesmo SHA-256, herança ativa, `S-1-15-2-1` com Controle Total |
  | formatar com a primeira consulta falhando (simulada) nas três fases | 30 s; as três recuperaram com `Update-HostStorageCache` real, um só `diskpart`, preparo concluído e recuperação no log do app |

  O código testado já trazia a correção em andamento de [[xbox-one-series-oferece-disco-montado-como-sem-letra-e-deixa-formatar_2026-12-29T18-06]], de outra sessão, e é
  anterior aos prazos que a 2.12.170 vai pôr em `Get-TargetPartition`.
- **E2E pela tela do app**, no mesmo HD: Playwright abriu o Electron, seguiu "Preparar Pendrive / HD" → Xbox One/Series → "Preparar novamente" e clicou no botão de
  preparo, com administrador aceito e formatação real:

  | Rodada | Tela |
  |---|---|
  | consulta pela letra falhando sempre (simulada) | texto novo, "Esta tentativa não apagou nada"; GUID do volume e recibo do preparo iguais aos de antes |
  | formatar, sem simulação | "Pronto!", "Tudo verificado (NTFS · MBR · permissões ALL APPLICATION PACKAGES confirmadas)"; GUID novo |
  | corrigir permissões, com o mesmo arquivo de herança cortada | "Pronto!"; mesmo GUID, mesmo SHA-256, `S-1-15-2-1` e herança de volta |

  A caixa de confirmação do Windows foi respondida pelo teste (`window.confirm`), com o texto conferido.
- **Não verificado:** a recuperação com um cache realmente velho (a falha foi simulada), o disco "sem letra" real e a leitura do HD no console.

**Outros defeitos achados, não corrigidos aqui:** [[xbox-one-series-oferece-disco-montado-como-sem-letra-e-deixa-formatar_2026-12-29T18-06]] (a guarda do disco sem letra lê a falta de resposta do Windows como "não tem letra") e [[xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55]].

## Critérios para fechar

- [x] Linhas 161 e 427 repetem a consulta uma vez depois de atualizar o cache, com testes dos casos acima
- [x] A tela não fala em pasta aberta para esse erro, e não diz que nada foi apagado quando o disco já foi formatado
- [x] Preparo real de um dispositivo USB para Xbox One/Series, com e sem formatar, continua funcionando (HD de 465,8 GB)
