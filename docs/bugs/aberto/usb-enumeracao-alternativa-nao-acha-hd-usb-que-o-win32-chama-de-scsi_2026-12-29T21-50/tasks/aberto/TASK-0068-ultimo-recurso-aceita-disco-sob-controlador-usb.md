---
tipo: implementacao
demandas: [usb-enumeracao-alternativa-nao-acha-hd-usb-que-o-win32-chama-de-scsi_2026-12-29T21-50]
depende_de: []
---
# Último recurso Win32 reconhece HD USB UASP pela árvore do controlador USB, sem aceitar disco interno

Bug: [[usb-enumeracao-alternativa-nao-acha-hd-usb-que-o-win32-chama-de-scsi_2026-12-29T21-50]] (leia o `## Planejamento` do doc: provas e hipóteses descartadas).

## Objetivo

No último recurso do `ENUMERATE_USB_SCRIPT` (o bloco `if ($rows.Count -eq 0)` que lê `Win32_DiskDrive`), um disco passa a contar como USB quando:

- `InterfaceType -eq 'USB'` (o que já existe: pendrive USBSTOR), **ou**
- o `PNPDeviceID` do disco está entre os `Dependent.DeviceID` de `Win32_USBControllerDevice` (o disco está na árvore de um controlador USB: o HD UASP, que o Win32 chama de `SCSI`).

Disco interno (NVMe/SATA, pai `PCI\...`) não está nessa lista e continua fora. Se a consulta a `Win32_USBControllerDevice` falhar ou vier vazia, o comportamento é o de hoje (só `InterfaceType = USB`): fecha, nunca abre.

## O que mudar

- `src/electron-app/infrastructure/windowsUsbDeviceService.ts::ENUMERATE_USB_SCRIPT`, bloco do último recurso (hoje a linha `$usbDrives = @(Get-CimInstance -ClassName Win32_DiskDrive ... | Where-Object { $_.InterfaceType -eq 'USB' })`):
  1. uma consulta, antes do filtro: `$usbTree = @(Get-CimInstance -ClassName Win32_USBControllerDevice -ErrorAction SilentlyContinue | ForEach-Object { [string]$_.Dependent.DeviceID } | Where-Object { $_ })`;
  2. o filtro vira `$_.InterfaceType -eq 'USB' -or ($_.PNPDeviceID -and $usbTree -contains [string]$_.PNPDeviceID)`. `-contains` do PowerShell já ignora maiúsculas/minúsculas; mantenha assim (não troque por `-ccontains`).
  3. comentário curto citando `[[usb-enumeracao-alternativa-nao-acha-hd-usb-que-o-win32-chama-de-scsi_2026-12-29T21-50]]` e o porquê: HD UASP aparece como `SCSI`, igual aos NVMe internos; `MediaType` e o pai PnP foram descartados (ver o doc).
- O resto da linha gerada (`BusType = 'USB'`, `DiskNumber = -1`, `DriveType = 'Removable'`) fica como está: mudar isso mexe em `planRevalidationRetry()` e na política de segurança, fora do escopo.
- **Não** use `Get-PnpDeviceProperty`/`GetDeviceProperties` nem `MediaType` (medidos e descartados no doc: ~1,5 s por disco; `MediaType` não prova USB).
- **Não** chame `Get-Disk`/`Get-Partition`/Storage Management no bloco: ele existe para quando isso falha.
- `CHANGELOG.md`: entrada em `## [Unreleased]` / `### Fixed` (sem subir versão).

## Teste que prova

Novo `src/electron-app/tests/unit/usbWin32FallbackUasp.test.cjs` (`node --test`, só Windows: `skip` fora do win32), rodando o script **real** no `powershell.exe` com funções-stub, no padrão de `tests/unit/xboxOneSeriesUsbService.test.cjs` (stubs dentro de `& { ... }`; o `runPowerShell` do serviço passa o script por `-File`, então o mock de `spawn` lê o arquivo do `-File`, como `fakePowerShell` em `tests/unit/usbFixedDriveMerge.test.cjs`, e regrava com os stubs na frente). Entrada pública sugerida: `readWindowsUsbDiskLayout("E:\\")` (com o CLI nativo desligado, que já é o padrão nos testes) ou, se ficar mais simples, exportar o script só para teste. Stubs:

- `Get-Disk` não devolve nada (força o último recurso);
- `Get-CimInstance -ClassName Win32_DiskDrive`: os três discos medidos no bug — índice 2 `InterfaceType = 'SCSI'`, `PNPDeviceID = 'SCSI\DISK&VEN_JMICRON&PROD_TECH\7&1A2B3C4D&0&000000'`; índices 0 e 1 NVMe `SCSI\DISK&VEN_NVME&PROD_...` (os `PNPDeviceID` reais dos NVMe estão no doc). Cada disco com `DeviceID` próprio (`\\.\PHYSICALDRIVE0`..`2`): é por ele que o script monta o `ASSOCIATORS OF {Win32_DiskDrive.DeviceID='...'}`, e o stub do `-Query` tem de devolver a partição de cada disco pelo `DeviceID` (um stub que devolve `E:` para qualquer disco esconde o NVMe entrando);
- `Get-CimInstance -ClassName Win32_USBControllerDevice`: objetos com `Dependent = [pscustomobject]@{ DeviceID = ... }` incluindo o `PNPDeviceID` do disco 2 (pode vir em minúsculas num dos casos, para provar a comparação sem caixa) e os `USB\...`/`HID\...` da máquina;
- `Get-CimInstance -Query 'ASSOCIATORS OF ...'`: partição e `Win32_LogicalDisk` `E:` para o disco 2, `C:`/`D:` para os NVMe.

Casos (cada um com assert):

1. HD `SCSI` na árvore USB -> linha `E:\` presente (o `readWindowsUsbDiskLayout("E:\\")` não é `null`, com `busType` `USB` e `diskNumber` `-1`: veio do último recurso).
2. NVMe `SCSI` fora da árvore -> `C:\`/`D:\` ausentes, **no mesmo `test` e com os mesmos stubs do caso 1** (o `E:\` presente ali é o controle positivo da ausência).
3. `Win32_USBControllerDevice` falhando (stub que lança) -> `E:\` ausente e pendrive com `InterfaceType = 'USB'` continua presente (o comportamento antigo), os dois asserts no mesmo cenário de stubs.
4. Pendrive `InterfaceType = 'USB'` (`USBSTOR\DISK&...`) fora da lista do controlador -> continua presente.

Por que os asserts de ausência andam junto de um de presença: `readWindowsUsbDiskLayout` devolve `null` também quando o PowerShell falha ou a saída não é JSON (o `catch` dele registra e devolve `null`), então um "ausente" sozinho passaria com o script quebrado. O `throw` do stub do caso 3 é engolido pelo `$ErrorActionPreference = 'SilentlyContinue'` do script e ele segue com a lista vazia (medido na revisão do plano: `throw` e `ThrowTerminatingError` dentro de função `[CmdletBinding()]` chamada com `-ErrorAction SilentlyContinue` -> a linha seguinte roda, `usbTree=0`, `usbDrives=1`, rc 0); não precisa de `try/catch` a mais no script.

Controle: com o filtro antigo o caso 1 falha (rode o teste na base antes de aplicar o fix e anote).

## Plano de teste da task

- `npm --prefix src/electron-app run test:safety` na lane: o teste novo passa e nenhum `fail` novo (linha de base no manual).
- Sonda somente leitura na máquina real (sem gravar em disco): o script com só `function Get-Disk {}` como stub e o CIM real -> os dois NVMe **não** aparecem; com o pendrive de teste (`247700023090`) plugado, ele aparece. Se o HD USB do dono estiver plugado, ele aparece (antes não aparecia: medido em 2026-12-29).
  - Sem HD nem pendrive, o JSON sai `[]` na base **e** com o fix, então "NVMe ausentes" sozinho não prova o filtro novo. A sonda também imprime (no stderr, numa cópia do script fora da lane) quantas entradas o `Win32_USBControllerDevice` real devolveu e, para cada `Win32_DiskDrive`, se o `PNPDeviceID` está nela: verde = contagem > 0 e os dois NVMe com `na_arvore=False`. Medido na revisão do plano (2027-01-01, sem USB de disco plugado): `usbTree=21 nvme_na_arvore=0`, discos 0 e 1 `SCSI ... na_arvore=False`, JSON `[]`, ~0,7 s (sonda em `C:\projects\.pg-xbox360\reports\<bug>-revisao-plano\sonda.cjs`).

## Observacoes

- A linha do último recurso grava `IsSystem = $false` e `DriveType = 'Removable'` fixos. Com o HD UASP passando a entrar por aqui, um HD USB com Windows instalado (Windows To Go) seria linha sem `IsSystem`. Sem cenário concreto medido; não é deste item.

## Nota ao plano (dev, 2027-01-01): o código desmentiu o plano

O plano supunha que o resto do último recurso funciona e que só o filtro `InterfaceType` tirava o HD da lista. Medido na máquina (somente leitura, pendrive de teste `247700023090` plugado, `E:`, `InterfaceType = USB`): **o último recurso não devolve linha nenhuma hoje, nem a do pendrive**, porque a consulta de partições usa um escape que o WMI não aceita.

- `ENUMERATE_USB_SCRIPT` da base, extraído do `.ts` e rodado com só `function Get-Disk {}` como stub (`sonda.cjs`; scripts da medição em `C:\projects\.pg-xbox360\reports\TASK-0068-dev\`) -> `rc=0`, `[]`, com o pendrive USB montado em `E:`.
- `$safeId = $disk.DeviceID -replace '\\','\\'` transforma `\\.\PHYSICALDRIVE2` em `\\\\.\\PHYSICALDRIVE2`. `Get-CimInstance -Query "ASSOCIATORS OF {Win32_DiskDrive.DeviceID='<id>'} WHERE AssocClass=Win32_DiskDriveToDiskPartition"` (`assoc2.ps1`/`assoc3.ps1`, Windows 11 Pro 10.0.26300):
  - id cru, aspas simples -> 1 partição (`Disk #2, Partition #0`), lógico `E:`;
  - id escapado, aspas simples (o do script) -> erro `Não encontrado` (HRESULT 0x80041002);
  - id escapado, aspas duplas -> 1 partição (o WMI só processa escape dentro de aspas duplas);
  - `Get-WmiObject` com o id cru e aspas simples -> 1 (as duas pilhas WMI concordam);
  - `Get-CimAssociatedInstance -InputObject $disk -ResultClassName Win32_DiskPartition` -> 1.
- A linha existe desde `071bbdf9` (2026-07-02, "atualizações"), e não há medição de que tenha funcionado. `grep "ASSOCIATORS OF"` em `src/`: só estas duas consultas. A de `Win32_DiskPartition` (`Disk #2, Partition #0`, sem barra) funciona como está.
- Consequência para a demanda: a medição de 2026-12-29 (`[]` com o HD UASP) tinha duas causas, o filtro e o escape. Só com o filtro novo o HD real continuaria fora. O critério da demanda ("o HD USB com `InterfaceType` = `SCSI` aparece pelo último recurso") exige as duas correções, que estão no mesmo bloco e no mesmo arquivo reservado: **o escape entra nesta task** (tirar o `-replace '\\','\\'`, manter aspas simples e o id cru). Não é achado lateral: sem ele, a task não cumpre o objetivo.
- Efeito além do HD UASP: o pendrive com `InterfaceType = USB` também volta a aparecer pelo último recurso, como o código sempre pretendeu (o plano e a revisão do plano já analisaram esta linha como se funcionasse: `DiskNumber = -1` -> `planRevalidationRetry` `physical`; `assessDeviceSafety` barra a letra do Windows; os formatadores reconferem pelo `Get-Disk`).

Medido também (responde ao "não medido" do plano): `Win32_USBControllerDevice` real -> 23 entradas, e as 23 aparecem **com a mesma caixa** em `Win32_PnPEntity.PNPDeviceID`. O disco do pendrive, `USBSTOR\DISK&VEN_&PROD_USB_DISK_2.0&REV_PMAP\270039F46C714702&0` (neto do controlador: `USB\VID_13FE&PID_4300\...` -> disco), **está na lista**. O nó de disco sob um dispositivo USB entra na árvore, que é a posição do `SCSI\DISK&...` do UASP (filho do `USB\VID_...` com `UASPStor`). Os NVMe (`SCSI\DISK&VEN_NVME...`) não estão.

## Estado

- Feito: análise (acima); teste novo `src/electron-app/tests/unit/usbWin32FallbackUasp.test.cjs` escrito; contraprova na base (build do helper verde sobre a base, `node --test --test-reporter=tap tests/unit/usbWin32FallbackUasp.test.cjs`): `not ok 1` (caso 1: `E:\ ausente`, a saída só traz o `F:\` do pendrive USBSTOR) e `ok 2` (caso 3), `# pass 1 # fail 1`.
- Falta:
  1. `windowsUsbDeviceService.ts::ENUMERATE_USB_SCRIPT`, último recurso: a consulta `$usbTree`, o filtro `InterfaceType -eq 'USB' -or ($_.PNPDeviceID -and $usbTree -contains [string]$_.PNPDeviceID)` e o `$safeId` sem o `-replace '\\','\\'`.
  2. O stub de `-Query` do teste passa a responder só ao id cru (`DeviceID='\\.\PHYSICALDRIVEn'`), como o WMI real: o escape antigo volta a quebrar o teste.
  3. `CHANGELOG.md` `[Unreleased]` / `### Fixed`.
  4. Validação: build do helper, `test:safety`, a sonda com o CIM real (com o fix: o pendrive aparece, os NVMe não, `usbTree` > 0 e NVMe `na_arvore=False`; e uma variante da cópia sem o ramo `InterfaceType`, que prova que só a árvore já aceita o disco USB real e recusa os NVMe).
- Próximo passo: item 1.
