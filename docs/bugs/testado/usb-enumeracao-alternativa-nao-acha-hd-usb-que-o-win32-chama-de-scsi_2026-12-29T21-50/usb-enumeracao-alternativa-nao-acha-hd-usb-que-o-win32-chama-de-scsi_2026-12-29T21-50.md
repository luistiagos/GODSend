---
fecha_por: dono
tasks: [TASK-0068, TASK-0079]
---
# Bug: sem o Go e sem o `Get-Partition`, a busca por dispositivos não acha HD USB que o Win32 chama de "SCSI"

- **Detectado em:** 2026-12-29 (medição da correção de [[xbox-one-series-oferece-disco-montado-como-sem-letra-e-deixa-formatar_2026-12-29T18-06]])
- **Origem:** `src/electron-app/infrastructure/windowsUsbDeviceService.ts::ENUMERATE_USB_SCRIPT`, último recurso por `Win32_DiskDrive`
- **Errors (serviço):** N/A. Nenhum caso conhecido; não procurei na telemetria
- **Classe:** falha funcional
- **Severidade:** P3. Exige duas falhas juntas: o Go indisponível (HTTP e linha de comando) e o Storage Management sem devolver a partição
- **Complexidade:** alta pelo critério (enumeração de disco); a mudança é pequena

## Sintoma (previsto)

O HD USB está montado e o app diz que não há dispositivo.

## Causa raiz

O último recurso filtra `InterfaceType -eq 'USB'`. Há HD USB que aparece como `SCSI` nesse campo.

## Medição (2026-12-29, HD USB real, só leitura)

- `Get-Disk -Number 2`: `BusType` = `USB`. `Win32_DiskDrive` com `Index` 2: `InterfaceType` = `SCSI`.
- `ENUMERATE_USB_SCRIPT` normal: acha `E:`. Com o `Get-Partition` trocado por um que não devolve nada: `[]`.

**Hipótese, não medida:** o adaptador usa o protocolo UASP, e o Windows o apresenta como SCSI.

## Tarefas propostas

1. Identificar o USB por outro campo no último recurso e **não** aceitar disco interno por engano: aqui os dois NVMe internos também aparecem como `SCSI`.
   Teste com os três discos acima.

## Critérios para fechar

- [ ] O HD USB com `InterfaceType` = `SCSI` aparece na lista pelo último recurso
- [ ] Os discos internos continuam fora dela

## Planejamento (pipeline 20270101-2216, 2027-01-01)

**Veredito:** corrigir — uma task `implementacao` (`ultimo-recurso-aceita-disco-sob-controlador-usb`): o último recurso passa a aceitar também o disco cujo `PNPDeviceID` está na árvore de `Win32_USBControllerDevice`.
**Complexidade:** alta — enumeração de disco em `windowsUsbDeviceService.ts` (critério de `docs/bugs/aberto/README.md`); a mudança é de poucas linhas.
**Severidade:** baixo — P3: só acontece com o Go indisponível (HTTP e CLI) **e** o Storage Management sem devolver a partição; nenhum caso conhecido.
**Arquivos a alterar (reserva da onda):**
- `src/electron-app/infrastructure/windowsUsbDeviceService.ts` — filtro do último recurso do `ENUMERATE_USB_SCRIPT`
- `src/electron-app/tests/unit/usbWin32FallbackUasp.test.cjs` — teste novo (script real com stubs)

### Causa raiz (símbolos abertos)

- `windowsUsbDeviceService.ts::ENUMERATE_USB_SCRIPT` — 1º via `Get-Disk | BusType -eq 'USB'` + `Get-Partition`/`Get-Volume`; se não sai nenhuma linha, último recurso `Win32_DiskDrive | Where-Object { $_.InterfaceType -eq 'USB' }` -> partições -> `Win32_LogicalDisk`, linha com `DiskNumber = -1`, `BusType = 'USB'`, `DriveType = 'Removable'` fixos. Em erro: tudo `SilentlyContinue`, devolve `[]`.
- Chamadores (call-site): `enumerateSafeWindowsUsbDevices` (física de HD USB em `finishNative`, e a física principal), `readWindowsUsbDiskLayout` (depois do Win32 nativo), `requireSafeWindowsUsbTarget` (retry `physical`). Todos só leem a lista; a linha `DiskNumber = -1` já é tratada como "nativa" em `deviceSafetyPolicy.ts::planRevalidationRetry` (sempre `physical`), então a linha nova do HD UASP segue o caminho que o pendrive do último recurso já segue.
- O HD USB UASP aparece em `Win32_DiskDrive` com `InterfaceType = 'SCSI'` (medido 2026-12-29, acima), igual aos NVMe internos: o campo não separa os dois.
- Go: `src/server/infrastructure/usb/eject_windows.go::resolveRemovableEjectNode` já anda disco -> pai `USB\VID_...` (serviço `UASPStor`; fixture em `eject_test.go`: `USB\VID_152D&PID_0578\...`). É o mesmo mecanismo: o disco UASP é filho de um nó USB.

### Provas (comando literal -> resultado, 2027-01-01, sem HD USB nem pendrive plugados)

- `Get-Disk | Select Number,FriendlyName,BusType` -> só os dois NVMe (`Patriot M.2 P320`, `WD Green SN350`), `BusType = NVMe`.
- `Get-CimInstance Win32_DiskDrive | Select Index,InterfaceType,MediaType,PNPDeviceID` -> os dois com `InterfaceType = SCSI`, `MediaType = Fixed hard disk media`, `PNPDeviceID` `SCSI\DISK&VEN_NVME&PROD_PATRIOT_M.2_P320\5&339562AE&0&000000` e `SCSI\DISK&VEN_NVME&PROD_WD_GREEN_SN350_2\5&203F417A&0&000000`.
- `Get-PnpDeviceProperty -InstanceId <PNPDeviceID> -KeyName DEVPKEY_Device_Parent` -> `PCI\VEN_10EC&DEV_5765...` (serviço `stornvme`) e `PCI\VEN_15B7&DEV_5014...`. Sem admin (`IsInRole(Administrator)` = `False`). ID inexistente -> vazio, sem exceção.
- Tempo, `powershell.exe -NoProfile -File` (2 execuções): pai por `Win32_PnPEntity -Filter` + `GetDeviceProperties` = 3 267 / 2 978 ms para 2 discos (o `-Filter` sozinho: 1 572 ms); `Get-PnpDeviceProperty` = 3 906 / 3 769 ms frio e 4 326 / 4 130 ms quente.
- `Get-CimInstance Win32_USBControllerDevice` -> **25 ms**, 21 entradas; `.Dependent.DeviceID` traz `USB\ROOT_HUB30\...`, `USB\VID_24AE&PID_1417\...`, `USB\VID_24AE&PID_1417&MI_00\...` **e o neto** `HID\VID_24AE&PID_1417&MI_00\8&32EC73FA&0&0000` (filho do `MI_00`): a associação cobre descendentes, não só filhos diretos do hub. Nenhum `SCSI\DISK&VEN_NVME...` na lista.
- **Não medido (o HD não está plugado hoje):** que o `SCSI\DISK&...` do HD UASP aparece nos `Dependent` de `Win32_USBControllerDevice`. Inferido do neto `HID\...` acima e do pai `USB\VID` do UASP no Go. Fica para a Aceitação (Roteiro E2E) e para o dono.

### Hipóteses descartadas (e por quê)

- **`MediaType = 'External hard disk media'`:** o Windows o deriva de hotplug, não do barramento; SATA interno com hotplug ligado na BIOS também pode aparecer assim, e aceitar disco interno aqui leva a formatar o disco errado. Também não foi medido no HD do dono.
- **Pai PnP (`DEVPKEY_Device_Parent`) por `Get-PnpDeviceProperty` ou `Win32_PnPEntity.GetDeviceProperties`:** prova exata, mas ~1,5–2 s por disco (medido acima) dentro do teto de 12 s do script; com 4–5 discos comeria o teto.
- **Prefixo do `PNPDeviceID` (`USBSTOR\`):** pega só o pendrive BOT, que o `InterfaceType = USB` já pega; o UASP é `SCSI\DISK&...` como o NVMe.
- **IOCTL `BusType` via `Add-Type`:** o projeto tirou `Add-Type` dos scripts por custo de compilação (entrada 2.12.108); e o caminho Go já faz isso.
- **Variante irmã:** `grep -rn "InterfaceType\|Win32_DiskDrive" src/ build/` -> o único filtro por `InterfaceType` é este; `ENUMERATE_REMOVABLE_SCRIPT` usa `DriveInfo`. Sem ampliação.

### Tarefas

- [ ] `ultimo-recurso-aceita-disco-sob-controlador-usb` (implementacao) — `windowsUsbDeviceService.ts::ENUMERATE_USB_SCRIPT`: `InterfaceType -eq 'USB'` **ou** `PNPDeviceID` em `Win32_USBControllerDevice.Dependent.DeviceID` (sem caixa); consulta falhando = regra antiga — teste `tests/unit/usbWin32FallbackUasp.test.cjs` com o script real e stubs (HD `SCSI` na árvore entra; NVMe fora; consulta falhando mantém o antigo).

### Plano de teste

- **Offline (sem slot):** o teste unitário novo e `npm --prefix src/electron-app run test:safety` (cada assert de ausência no mesmo cenário de stubs de um de presença); sonda somente leitura do script com só `function Get-Disk {}` como stub e o CIM real: NVMe internos ausentes **e** `Win32_USBControllerDevice` com mais de 0 entradas, nenhuma delas o `PNPDeviceID` de um NVMe (sem disco USB a base também dá `[]`; ver a revisão do plano, rodada 1).
- **T2 reprodução como o usuário:** não há caminho de UI que o usuário faça para chegar aqui: o sintoma exige o Go (HTTP e CLI) fora do ar **e** o Storage Management sem partição. O mais próximo do usuário é rodar o `ENUMERATE_USB_SCRIPT` real da lane no `powershell.exe` com o hardware real plugado e só `Get-Disk` trocado por uma função vazia (o que a medição de 2026-12-29 fez). Sinal: a linha `E:\` (ou a letra do HD USB) no JSON.
- **Controle positivo:** o mesmo comando sobre o script da base (`deploy --at-base`) devolve `[]` com o HD USB UASP plugado (medido em 2026-12-29). Sem o HD plugado não há controle positivo nesta máquina: registrar como "falta para close".
- **T3 regressão direcionada:** pendrive de teste (`247700023090`, `InterfaceType = USB`) continua aparecendo no último recurso; discos internos continuam fora; `test:safety` sem `fail` novo (inclui `usbFixedDriveMerge`, `xboxDiskLayoutPolicy`, `xboxOneSeriesUsbService`).

### Sessões seguintes

- dev: effort high, ultrathink sim — filtro de disco em `windowsUsbDeviceService.ts` (aceitar disco interno por engano = formatar o disco errado); teste com PowerShell real e stubs exige cuidado com o mock do `spawn`.
- teste: (modo lote: sem sessão de teste; a Aceitação roda o roteiro E2E).

## Revisao do planejamento (rodada 1)

**Resultado:** corrigida — o diagnóstico e a task estão certos; as provas tinham dois pontos que passariam sem a correção (a sonda da `validacao` e os asserts de ausência do teste), agora com controle positivo.

### Correcoes
- `validacao` da task, `## Plano de teste` (Offline) e rascunho (Plano de teste da task) — a sonda "script com só `function Get-Disk {}` e o CIM real: NVMe ausentes" passa na base também. Cenário: sem HD nem pendrive plugados (o estado desta máquina), base e fix devolvem `[]`; o dev marcaria verde sem que a consulta nova tenha rodado ou olhado os NVMe. Prova: `sonda.cjs` (em `C:\projects\.pg-xbox360\reports\<bug>-revisao-plano\`), que extrai o `ENUMERATE_USB_SCRIPT` da lane e roda base e fix no `powershell.exe` real -> `base: rc=0 []`, `fix: rc=0 []`, stderr do fix `usbTree=21 nvme_na_arvore=0`, discos 0 e 1 `SCSI ... na_arvore=False`. Corrigido: "NVMe ausentes" -> "NVMe ausentes **e** `Win32_USBControllerDevice` com mais de 0 entradas, sem `PNPDeviceID` de NVMe nelas" (stderr de uma cópia do script fora da lane).
- `roteiro_e2e`, passo 4 — mesma lacuna na Aceitação: sem disco USB, "NVMe não aparecem" vale para a base. Corrigido: o passo 4 ganhou o comando `$t = @(Get-CimInstance Win32_USBControllerDevice | ...); $t.Count; Get-CimInstance Win32_DiskDrive | ForEach-Object { $_.PNPDeviceID + ' ' + ($t -contains $_.PNPDeviceID) }`, com o verde (contagem > 0, NVMe `False`, HD UASP `True` se plugado). Prova: rodei o comando literal extraído do JSON (`roteiro_cmd.ps1`) -> `21`, os dois NVMe `False`.
- Rascunho, "Teste que prova" (casos 2 e 3) e `validacao` — asserts de ausência sem presença no mesmo cenário. Cenário: `readWindowsUsbDiskLayout` devolve `null` também quando o PowerShell falha ou a saída não é JSON, então um `C:\` ausente num cenário de stubs próprio passaria com o script quebrado. Prova: `windowsUsbDeviceService.ts::readWindowsUsbDiskLayout`, o `catch` do `runPowerShell`/`JSON.parse` faz `appendAppEvent(... indisponivel ...)` e `return null`; `matches.length !== 1` também `return null`. Corrigido: caso 2 no mesmo `test` e com os mesmos stubs do caso 1 (o `E:\` presente é o controle), caso 3 com os dois asserts no mesmo cenário; caso 1 também confere `busType` `USB` e `diskNumber` `-1`.
- Rascunho, stub de `Win32_DiskDrive` — faltava o `DeviceID`. Cenário: o script monta `ASSOCIATORS OF {Win32_DiskDrive.DeviceID='$safeId'}` com `$disk.DeviceID`; um stub de `-Query` que não distingue os discos devolve `E:` para todos e o teste não vê um NVMe entrando. Prova: `ENUMERATE_USB_SCRIPT`, linhas do último recurso (`$safeId = $disk.DeviceID -replace ...`). Corrigido: cada disco com `DeviceID` próprio (`\\.\PHYSICALDRIVE0`..`2`) e o stub roteando por ele.
- Rascunho, caso 3 — acrescentada a medição do `throw` do stub (não muda a task: confirma o que ela dizia). `quirk.ps1`/`quirk2.ps1`: `throw` e `$PSCmdlet.ThrowTerminatingError` numa função `[CmdletBinding()]` chamada com `-ErrorAction SilentlyContinue`, sob `$ErrorActionPreference = 'SilentlyContinue'` -> `usbTree=0`, `usbDrives=1`, `fim`, rc 0: a consulta falhando volta à regra antiga sem `try/catch` a mais.

### O que conferi
- `windowsUsbDeviceService.ts::ENUMERATE_USB_SCRIPT` (linhas 327-425) -> o último recurso é `if ($rows.Count -eq 0)` com `Where-Object { $_.InterfaceType -eq 'USB' }` e a linha gerada com `DiskNumber = -1`, `BusType = 'USB'`, `DriveType = 'Removable'`, `IsSystem = $false` fixos; sem `try` em volta (o `SilentlyContinue` do topo cobre). Como o plano diz.
- Chamadores (call-site): `enumerateSafeWindowsUsbDevices` (`finishNative` "enumeracao fisica de HD USB" e a física principal), `readWindowsUsbDiskLayout`, `requireSafeWindowsUsbTarget` (`ENUMERATE_USB_SCRIPT` no retry) -> só leem a lista; `deviceSafetyPolicy.ts::planRevalidationRetry` devolve `physical` para `diskNumber === -1`.
- Segurança da linha nova: `assessDeviceSafety` barra a letra do Windows (`WINDOWS_VOLUME`) mesmo com `IsSystem = $false`; e os formatadores reconferem pelo `Get-Disk` antes de apagar (`fat32Format.ts:710` e `ntfsXboxFormat.ts:179/215`: `$diskNo -eq 0 -or $disk.BusType -ne 'USB' -or $disk.IsBoot -or $disk.IsSystem`). Um NVMe que entrasse por engano seria recusado no formatador; o filtro continua sendo a trava da lista, por isso o effort `high`.
- Variante irmã: `git grep -n "Win32_DiskDrive" -- src build` -> só este script filtra por `InterfaceType` (o resto são comentários e testes). Sem ampliação, como o plano diz.
- `src/server/infrastructure/usb/eject_test.go:27` -> fixture `uasp_usb_hdd` `USB\VID_152D&PID_0578\...` com serviço `UASPStor`: o pai USB do disco UASP, como o plano cita.
- Reserva: `test:safety` = `node --test tests/unit/*.test.cjs` (`src/electron-app/package.json:14`) -> o teste novo entra pelo glob, `package.json` não precisa ir na reserva. `AGENTS.md:104` descreve o `ENUMERATE_USB_SCRIPT` como `Get-Disk`/`Get-Partition`/`Get-Volume`, sem o filtro do último recurso: nada de doc-sync. `CHANGELOG.md` fora da reserva (manual).
- Teste pela entrada pública: `readWindowsUsbDiskLayout` cai no PowerShell em teste Node puro (`isNativeUsbCliEnabled` = `Boolean(process.versions?.electron)`; HTTP só com `isBackendListening()`), e `test:safety` pega o arquivo novo.
- Esforço: `complexity: alta`, `effort.dev: high`, `ultrathink` sim -> batem com filtro de disco (manual: `high` para `windowsUsbDeviceService.ts`); a revisão de código nasce `xhigh` pela `alta`.
- `fecha_por: dono` no frontmatter e o roteiro dizendo que o HD real fica com o dono -> coerentes (não há HD UASP nesta máquina: `Get-Disk` só os dois NVMe).

### Observacoes
- Não medido por ninguém até aqui: que o `SCSI\DISK&...` de um HD UASP aparece nos `Dependent` de `Win32_USBControllerDevice`. O neto `HID\...` (medido) e o pai `USB\VID` do UASP (Go) sustentam; o passo 4 do roteiro agora imprime isso (`True`) quando o HD estiver plugado.

## Roteiro E2E

Nao ha caminho de UI: o sintoma exige o Go (HTTP e CLI) fora do ar E o Storage Management sem devolver a particao. A reproducao e o script real da lane no powershell.exe com o hardware real, trocando so o Get-Disk por uma funcao vazia (como a medicao de 2026-12-29). Somente leitura: nada grava em disco.

1. Estado de partida: `Get-Disk | Select Number,FriendlyName,BusType,SerialNumber` e `Get-CimInstance Win32_DiskDrive | Select Index,InterfaceType,PNPDeviceID` (anotar). Plugue o pendrive de teste (serial `247700023090`) se estiver livre (lock `C:\projects\.pendrive-teste-247700023090.lock`). Se o HD USB UASP do dono estiver plugado (BusType USB no Get-Disk e InterfaceType SCSI no Win32_DiskDrive), anote a letra.
2. Extraia o `ENUMERATE_USB_SCRIPT` de `src/electron-app/infrastructure/windowsUsbDeviceService.ts` para um .ps1 na evidencia e rode `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "& { function Get-Disk {}; . '<arquivo.ps1>' }"`.
3. Controle positivo (base, `deploy --at-base`, mesmo comando sobre o script da base): com o HD UASP plugado a linha dele NAO aparece (medido 2026-12-29: `[]`). Sem o HD plugado nao ha controle positivo nesta maquina: registrar em 'falta para close'.
4. Com o fix (lane): a linha da letra do HD UASP aparece no JSON (RootPath dessa letra); os dois NVMe internos (C:, e o outro volume interno) NAO aparecem; o pendrive de teste, se plugado, aparece como antes.
   A ausencia dos NVMe so vale com a consulta nova respondendo: rode tambem, no mesmo powershell, `$t = @(Get-CimInstance Win32_USBControllerDevice | ForEach-Object { [string]$_.Dependent.DeviceID }); $t.Count; Get-CimInstance Win32_DiskDrive | ForEach-Object { $_.PNPDeviceID + ' ' + ($t -contains $_.PNPDeviceID) }` e anote: contagem > 0, NVMe `False`, HD UASP (se plugado) `True`. Sem disco USB plugado a base e o fix devolvem `[]` os dois, e so essa linha mostra que o filtro novo olhou os NVMe e os recusou.
5. Regressao direcionada: `npm --prefix src/electron-app run test:safety` sem fail novo (linha de base do manual), incluindo usbFixedDriveMerge, xboxDiskLayoutPolicy, xboxOneSeriesUsbService e o teste novo usbWin32FallbackUasp.

Sinal do sintoma: linha do HD USB ausente no JSON do ultimo recurso. Falta para close sem o HD: a prova do HD real fica com o dono (fecha_por: dono).
