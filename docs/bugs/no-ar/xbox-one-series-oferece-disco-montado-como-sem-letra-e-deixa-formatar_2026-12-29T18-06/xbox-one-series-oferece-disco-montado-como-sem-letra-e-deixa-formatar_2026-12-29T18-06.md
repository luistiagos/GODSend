---
fecha_por: dono
movido_por: agente - 2026-12-30 - "publicado/2.12.170 contem a correcao (2700f4b9); falta a prova com um HD formatado pelo proprio Xbox"
versao_minima: 2.12.170
---
# Bug: quando o Windows não devolve a partição, o Xbox One/Series pode oferecer um disco montado como "sem letra" e deixa formatar

- **Detectado em:** 2026-12-29 (revisão da correção de [[xbox-one-series-preparo-para-quando-o-windows-nao-devolve-a-particao-da-letra_2026-12-29T17-20]])
- **Origem:** `src/electron-app/services/xboxOneSeriesUsbService.ts::listUnassignedXboxUsbDisks` e
  `src/electron-app/infrastructure/ntfsXboxFormat.ts::buildGuardedWindowsNtfsXeniaScript` (linha 207, alvo `unassigned-disk`)
- **Errors (serviço):** N/A. Nenhum caso conhecido; previsto pela leitura do código e medido com dublês
- **Classe:** perda de dados
- **Severidade:** P1. O efeito é de P0 (apaga um disco com arquivos), mas exige o Windows no estado do chamado #687 e a confirmação do cliente
- **Complexidade:** alta pelo critério (formatação de disco); a mudança é pequena
- **Versões:** 2.12.168 (no ar) e 2.12.169. É anterior à correção do bug acima, que não mexeu nesse trecho

## Sintoma (previsto, não observado)

O mesmo pendrive aparece duas vezes na lista: como `E:` e como "HD/Pendrive detectado sem letra no Windows (provavelmente formatado pelo Xbox)". Quem não consegue
preparar pela letra tende a tentar a segunda opção. A confirmação avisa que os dados serão apagados, mas chama o dispositivo de "sem letra" e não mostra o alerta
"está preparado para o XBOX 360", que só existe para unidade montada.

## Causa raiz

As duas consultas usam `Get-Partition -DiskNumber ... -ErrorAction SilentlyContinue | Where-Object { $_.DriveLetter }` e tratam "o Windows não respondeu" como "não tem
letra montada":

- `listUnassignedXboxUsbDisks`: coloca o disco na lista. `prepareXboxOneSeriesDevice` revalida com a mesma função, então o erro se repete.
- Script elevado, linha 207: é a última guarda antes do `clean`, e passa.

Vale também quando a partição vem sem a letra associada. Só acontece se o `Get-Disk` ainda mostrar o disco como USB.

## Medição (2026-12-29)

Script gerado para o disco 4, rodando inteiro no PowerShell 5.1 com dublês, disco montado em `E:`:

| `Get-Partition` na validação | Resultado |
|---|---|
| devolve a partição | sai com 1, "O disco USB #4 já possui letra montada"; não chega ao `diskpart` |
| não devolve | sai com 0; **chama o `diskpart`** |

Repetido com um HD USB real montado em `E:` (disco 2), com o script cortado logo depois da guarda: com o Windows respondendo, bloqueia; com a consulta pelo número sem
resposta (simulada), a guarda deixa passar. No mesmo HD, `godsend-backend.exe --enumerate-windows-usb` devolve `DiskNumber: 2` para `E:`, o que sustenta a tarefa 1.

**Não medido:** o estado real num computador. No #687 sabemos que a consulta pela letra falhava com a unidade montada; não sabemos o que a consulta pelo número respondia.

## Tarefas propostas

1. **Lista e revalidação:** tirar dos "sem letra" todo disco cujo número seja o de uma unidade montada. `UsbDriveInfo.diskNumber` vem da enumeração em Go por IOCTL
   (`usb_windows.go::queryDeviceNumber`), que não depende do `Get-Partition`. Teste: disco 4 montado e sem partição na resposta não aparece nem é aceito no preparo.
2. **Script, linha 207:** atualizar o cache antes de concluir que não há letra e conferir por uma segunda via que não seja `MSFT_Partition` (por exemplo
   `Win32_DiskDrive` até `Win32_LogicalDisk`). Se uma delas achar letra, parar. Teste: a segunda linha da tabela acima passa a bloquear.

Cuidado: um disco novo ou formatado pelo Xbox não tem partição visível, e "não achei nada" é o estado normal dele. Não dá para só trocar por `-ErrorAction Stop`.

## Análise antes da correção (2026-12-29)

**Símbolos abertos**

- `xboxOneSeriesUsbService.ts::listUnassignedXboxUsbDisks`: roda o PowerShell com `SilentlyContinue` e limite de 12 s; em erro ou tempo esgotado devolve lista vazia.
- `badAvatarUsbService.ts::listFat32UsbDrives`: durante um preparo (`usbPreparationActive`) devolve a **última lista boa**, sem consultar o Windows. Serve para a tela, não
  para a revalidação, que precisa de `windowsUsbDeviceService.ts::enumerateSafeWindowsUsbDevices`.
- `enumerateSafeWindowsUsbDevices`: tenta o Go (HTTP e depois linha de comando) e só então o PowerShell. O número do disco só é certo quando vem do Go: nas linhas do
  PowerShell sem Storage Management ele é `-1`. No Go, uma letra que estoura o tempo sai da lista.
- `ntfsXboxFormat.ts::buildGuardedWindowsNtfsXeniaScript`: qualquer erro na validação cai no `catch`, grava `Formatacao iniciada nesta tentativa: nao` e sai com 1, antes do `diskpart`.
- `Get-TargetPartition` (correção anterior) **não serve aqui**: lança quando não acha partição, e isso é o estado normal de um HD formatado pelo Xbox.

**Medições** (HD USB real de 500 GB, disco 2, montado em `E:`; só leitura; `Get-Partition` trocado por um que não devolve nada)

| O que respondeu | `Get-Partition` normal | `Get-Partition` mudo |
|---|---|---|
| Script de `listUnassignedXboxUsbDisks` | `[]` | **disco 2 oferecido como "sem letra"**: defeito reproduzido |
| `ENUMERATE_USB_SCRIPT` (caminho sem o Go) | `E:`, disco 2 | `[]` |
| `godsend.exe --enumerate-windows-usb` (não usa `Get-Partition`) | `E:`, disco 2 | não se aplica |
| `Win32_DiskPartition` com `DiskIndex=2`, até `Win32_LogicalDisk` (não usa `Get-Partition`) | `E:`, em 401 ms | não se aplica |

- `Win32_*` é do provedor `CIMWin32`; `MSFT_Partition` é do `StorageWMI`. São caminhos diferentes, mas **não está medido** que o Win32 responda certo no estado do #687.
- Disco sem partição no Win32 (`DiskIndex=99`): lista vazia, sem erro. Consulta que falha lança. Dá para separar "não há letra" de "não respondeu".
- `Update-HostStorageCache`: 3,7 s. `version.json` publicado: 2.12.168; esta correção entra na 2.12.169.

**Decisões**

- **Só o número vindo do Go não basta para a tarefa 1.** Sem o Go, a segunda linha da tabela mostra a lista de montados vazia no mesmo estado. A lista também consulta o Win32.
- **Consulta ao Win32 que falha bloqueia** (não lista, não formata). "Não achei letra" libera.
- No script elevado, o cache é atualizado **antes** do `Get-Disk`, para que identidade e tamanho também sejam conferidos com dado novo.
- Texto da tela não muda aqui: é o [[xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55]].

**Descartado**

- Trocar por `-ErrorAction Stop`: bloquearia o HD formatado pelo Xbox.
- Bloquear quando alguma letra não tem disco conhecido: letras de disco virtual ou de nuvem impediriam recuperações legítimas.
- `Win32_DiskDrive` com `InterfaceType = 'USB'` (sugestão da tarefa 2): o HD USB desta máquina aparece ali como `SCSI`. A busca é pelo número do disco.
- `Add-Type` para chamar o IOCTL no script: o projeto evita o `csc.exe`.

**O que fazer**

1. `ntfsXboxFormat.ts`: `WIN32_DISK_LETTERS_PS` (função `Get-Win32DiskLetters`), usada na validação do alvo `unassigned-disk` depois de atualizar o cache. Testes em
   `ntfsXboxFormat.test.cjs`: montado e calado bloqueia; letra que só aparece com o cache novo bloqueia; consulta com erro bloqueia; HD do Xbox segue até o `diskpart`.
2. `xboxOneSeriesUsbService.ts`: a lista consulta o Win32 e tira os discos das unidades montadas; a revalidação do preparo faz o mesmo com enumeração nova. Testes em
   `xboxOneSeriesUsbService.test.cjs` (novo).

## Correção (2026-12-29, 2.12.170, publicada em 2026-12-29)

- `ntfsXboxFormat.ts::WIN32_DISK_LETTERS_PS`: função `Get-Win32DiskLetters`, que busca as letras de um disco pelo Win32. O script elevado e a lista usam a mesma.
- **Script elevado:** atualiza o cache antes do `Get-Disk`. Se o `Get-Partition` não achar letra, pergunta ao Win32. Letra achada ou consulta com erro param antes do
  `diskpart`. A mensagem diz a letra e se só o Win32 a devolveu: isso vai para a telemetria e mostra o que falta medir no estado do #687.
- **Lista (`listUnassignedXboxUsbDisks`):** faz a mesma pergunta ao Win32. O disco que sai da lista por isso deixa registro no log do app.
- **Lista e revalidação (`excludeMountedDisks`):** tiram também os discos das unidades montadas, pelo número que vem do Go. A revalidação enumera de novo.

**Verificação**

- `xboxOneSeriesUsbService.test.cjs` (novo) 3/3 e `ntfsXboxFormat.test.cjs` 24/24. O script inteiro e a lista rodam no PowerShell 5.1 com dublês.
- Contraprova: cada uma de 7 peças desfeita sozinha derruba algum teste (Win32 no script, cache, erro do Win32 no script e na lista, Win32 na lista, montados na lista,
  enumeração nova na revalidação).
- **HD USB real** (disco 2, `E:`), só leitura, com o `Get-Partition` mudo: a lista passou de "oferece o disco 2" para vazia; a validação do script, cortada antes da
  formatação, para em "O disco USB #2 já possui letra montada: E: (so o Win32 devolveu)".
- Outra sessão formatou esse HD pela letra com esta mudança no código, e o preparo concluiu; montado, ele não apareceu como "sem letra" nas 3 rodadas.
- Resto da suíte unitária: 738 de 739. A falha ("rename-aside troca o .exe", `autoUpdate.test.cjs`) passou isolada (28/28). `tsc` do processo principal e do renderer sem erro.
- Tempo da lista: 2,2 s com o Win32 fora do caminho; 2,3 e 3,1 s com ele (limite de 12 s). O script elevado ganha uns 6 s (cache e espera) no caminho "sem letra", com teto de 32 s.
- **Não verificado:** a recuperação de um HD formatado pelo próprio Xbox (só com dublês) e o que o Win32 responde num computador no estado do #687.

**Texto da tela:** o bloqueio na revalidação aparece certo ("não foi encontrado. Clique em Atualizar e selecione novamente"). O do script elevado ainda vira "Feche todas as
pastas"; é o [[xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55]], onde o caso foi anotado.

**Outro defeito achado, não corrigido aqui:** [[usb-enumeracao-alternativa-nao-acha-hd-usb-que-o-win32-chama-de-scsi_2026-12-29T21-50]].

## Revisão da correção (2026-12-29, pedida pelo dono)

Dois defeitos criados pela própria correção:

1. **Preparo preso.** O `Update-HostStorageCache` entrou sem prazo no caminho normal do disco "sem letra". O Storage Management pode travar depois de uma queda de USB
   (`windowsUsbDeviceService.ts`, comentário antes de `ENUMERATE_REMOVABLE_SCRIPT`), `runPs1Elevated` espera sem limite e a tela não tem cancelar. Medido com a
   atualização presa (simulada): a validação ainda rodava aos 45 s, até ser encerrada.
   **Correção:** roda com `-AsJob` e espera no máximo 30 s; passado isso, segue, e o Win32 decide. É o mesmo prazo que a 2.12.170 adota em `Get-TargetPartition`.
2. **Lista vazia sem explicação.** Com o Win32 preso (simulado), a lista inteira voltava vazia aos 12 s, sem registro: o prazo da consulta (20 s) era maior que o da lista (12 s).
   **Correção:** na lista a consulta espera 5 s, para só aquele disco sair dela, com o motivo no log. Lista que falha ou estoura o tempo também passa a deixar registro.

Medido e sem problema: a consulta ao Win32 custa uns 0,1 s na lista (médias de 3,12 s antes e 3,22 s depois, 4 rodadas, HD real).

**Verificação da revisão:** `ntfsXboxFormat.test.cjs` 24/24 e `xboxOneSeriesUsbService.test.cjs` 4/4; `tsc` sem erro; as 4 peças novas desfeitas uma a uma derrubam testes. Com os
mesmos travamentos simulados: o cache preso é largado aos 30 s e a validação termina em 35 s; na lista, só o disco travado sai, em 6,4 s, com o motivo no log. Com o cache real, num
disco interno, a atualização conclui e o script recusa o disco (não é USB). Com o código final, sobre o commit `4052b0e6`, a
conferência no HD USB real (`E:`, só leitura, `Get-Partition` mudo) deu o mesmo resultado: fora da lista e bloqueado pelo Win32. O resto da suíte não foi repetido: nenhum outro teste usa estes arquivos, e há um teste que lê a
unidade `E:` real, em uso por outra sessão.

**Limites que continuam:** `Get-Disk` e `Get-Partition` do script seguem sem prazo, como antes desta correção. Não sei se o Win32 lista a partição de um pendrive sem tabela de
partições; nesse caso, a proteção confirmada é a do número vindo do Go, na lista e na revalidação.

## Prova com o HD sem letra (2026-12-29 22:30, autorizada pelo dono)

HD USB real (disco 2, 500 GB) com a letra retirada por `Remove-PartitionAccessPath`; código do commit `2700f4b9`. O pedido foi o mesmo que a tela monta, enviado direto ao serviço
(`listXboxOneSeriesDevices` e `prepareXboxOneSeriesDevice`), sem dublê:

- o disco apareceu como "sem letra", passou pela revalidação e pela validação do script elevado, sem falha na atualização do cache, e foi formatado;
- terminou em 34,7 s: `E:`, NTFS, MBR, uma partição, permissão do Xbox (`S-1-15-2-1`) na raiz, em `Games` e em `Content`;
- depois do preparo, ele aparece só como `E:` preparado, e não mais como "sem letra".

**O que esta prova não cobre:** o disco tinha uma partição NTFS sem letra. Um HD formatado pelo próprio Xbox tem outra tabela e outras partições, e não foi testado. A tela do
app também não foi usada nesta rodada.

## Critérios para fechar

- [x] Disco com letra montada nunca aparece como "sem letra", mesmo com o `Get-Partition` sem responder
- [x] O script não chama o `diskpart` nesse estado
- [x] Um HD sem letra de verdade continua sendo recuperado (provado com o HD USB real)
- [ ] O mesmo com um HD formatado pelo próprio Xbox: só nos testes com dublês
