---
tipo: implementacao
demandas: [usb-enumeracao-alternativa-nao-acha-hd-usb-que-o-win32-chama-de-scsi_2026-12-29T21-50]
depende_de: []
integrado_em: f0721b69cfbc31bb65157e3641b0a8085e8dadc7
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

- Feito: análise (acima); teste novo; contraprova na base (`not ok 1`, `ok 2`); fix, teste e `CHANGELOG.md` (`## Correcao`, abaixo); build do helper verde; sonda com o CIM real; mutações.
- Fix commitado em `71a7c9ec`; validação registrada (`## Validacao`).
- Falta: `entregar --bug TASK-0068` (abre a revisão do código).
- Próximo passo: se a revisão reprovar, ler `## Revisao (rodada N)` e corrigir cada bloqueante.

## Validacao (2027-01-02)

Logs e scripts em `C:\projects\.pg-xbox360\reports\TASK-0068-dev\`.

1. **Build do helper:** `python pipeline.py --projeto C:\projects\Downloader-XBOX360-XEX-HDD-Games build --bug TASK-0068`, na base (antes do fix) `rc=0` e com o fix `rc=0` (`build-fix.log`).
2. **Contraprova do teste novo na base** (build da base, fix ainda não aplicado): `node --test --test-reporter=tap tests/unit/usbWin32FallbackUasp.test.cjs` -> `not ok 1` (`E:\ ausente`: só saiu a linha do `F:\`), `ok 2`, `# pass 1 # fail 1`. O caso 1 falha na base, como a task pedia.
3. **Teste novo com o fix:** o mesmo comando -> `ok 1`, `ok 2`, `# pass 2 # fail 0`.
4. **Mutações no `.js` compilado** (cópia restaurada depois, `cmp` igual), o mesmo comando:
   - M1, sem o ramo da árvore -> `not ok 1`;
   - M2, `-ccontains` (com caixa) -> `not ok 1`, porque a árvore do stub traz o HD em minúsculas;
   - M3, o escape antigo `-replace '\\','\\'` de volta -> `not ok 1` e `not ok 2`;
   - M4, sem o ramo `InterfaceType` -> `not ok 1` e `not ok 2`, porque o pendrive some;
   - M5, aceitar todo `SCSI` -> `not ok 1` (as linhas ganham `C:\`, `D:\`) e `not ok 2`. Os asserts de ausência pegam o NVMe entrando.
5. **`npm --prefix src/electron-app run test:safety`** (`test-safety.log`): `tests 829`, `pass 829`, `fail 0`, `rc=0`; os dois testes novos `✔`. Nenhum `fail`.
6. **Sonda somente leitura, CIM real** (`node sonda.cjs <ts> <saida> [diag|sotree]`: o `ENUMERATE_USB_SCRIPT` extraído do `.ts` para uma cópia fora da lane, rodado com `& { function Get-Disk {}; . '<copia>' }`). Nada grava em disco. Pendrive de teste `247700023090` plugado (`E:`, disco 2, `InterfaceType = USB`), sem HD USB:
   - base -> `rc=0`, `[]`, ~1,2 s: o último recurso da base não lista nem o pendrive;
   - fix -> `rc=0`, uma linha, `RootPath` `E:\`, `DiskNumber` `-1`, `BusType` `USB`, `DiskPath` `\\.\PHYSICALDRIVE2`, ~1,3 s; os dois NVMe ausentes;
   - fix `diag` (stderr) -> `usbTree=23`; disco 1 `SCSI ...PATRIOT_M.2_P320... na_arvore=False`; disco 0 `SCSI ...WD_GREEN_SN350_2... na_arvore=False`; disco 2 `USB USBSTOR\DISK&VEN_&PROD_USB_DISK_2.0&REV_PMAP\270039F46C714702&0 na_arvore=True`. Verde pelo critério da `validacao`: contagem maior que 0, nenhum NVMe na lista;
   - fix `sotree` (a cópia sem o ramo `InterfaceType`, só a árvore decide) -> a mesma linha `E:\` e os NVMe ausentes. No hardware real, a árvore sozinha aceita o disco USB e recusa os dois NVMe.
7. **Não medido (fica para a Aceitação e para o dono, `fecha_por: dono`):** o HD USB UASP real. Não há um nesta máquina. O que sustenta o fix: o nó de disco `USBSTOR\DISK&...` sob o dispositivo USB está na árvore (item 6), e é a mesma posição do `SCSI\DISK&...` do UASP (filho do `USB\VID_...` com `UASPStor`; fixture Go `eject_test.go`).

## Correcao (pipeline 20270101-2216, rodada 1)

- `src/electron-app/infrastructure/windowsUsbDeviceService.ts::ENUMERATE_USB_SCRIPT`, bloco `if ($rows.Count -eq 0)`:
  - `$usbTree = @(Get-CimInstance -ClassName Win32_USBControllerDevice -ErrorAction SilentlyContinue | ForEach-Object { [string]$_.Dependent.DeviceID } | Where-Object { $_ })`, antes do filtro (como a task pediu);
  - o filtro agora é `$_.InterfaceType -eq 'USB' -or ($_.PNPDeviceID -and $usbTree -contains [string]$_.PNPDeviceID)` (`-contains`, sem caixa);
  - `$safeId = $disk.DeviceID -replace "'","''"`: saiu o `-replace '\\','\\'`, que fazia a consulta `ASSOCIATORS OF` dar "Não encontrado" (nota ao plano, acima). O `-replace` das aspas ficou como estava: um `DeviceID` `\\.\PHYSICALDRIVEn` não tem aspas;
  - comentário citando `[[usb-enumeracao-alternativa-nao-acha-hd-usb-que-o-win32-chama-de-scsi_2026-12-29T21-50]]`.
  - Intocados, como a task mandou: `BusType = 'USB'`, `DiskNumber = -1`, `DriveType = 'Removable'`, nenhum `Get-Disk`/`Get-PnpDeviceProperty`/`MediaType` no bloco.
- `src/electron-app/tests/unit/usbWin32FallbackUasp.test.cjs` (novo): roda o script real no `powershell.exe`. O mock de `spawn` regrava o arquivo do `-File` com `& { <stubs> <script> }`, guarda o stdout da execução (as linhas inteiras) e chama o spawn real. Stubs: `Get-Disk` vazio; `Get-CimInstance` com 4 discos (NVMe 0/1 com os `PNPDeviceID` reais, HD UASP 2 `SCSI`, pendrive 3 `USBSTOR` `InterfaceType = USB`), cada um com `DeviceID` próprio e letras `C:`/`D:`/`E:`/`F:`; a árvore USB traz o HD **em minúsculas** e deixa o pendrive de fora. A consulta de partições só responde ao id cru entre aspas simples, como o WMI real.
  - Teste 1 (casos 1, 2 e 4, uma execução): `readWindowsUsbDiskLayout("E:\\")` não é `null`, com `busType` `USB`, `diskNumber` `-1` e `diskPath` `\\.\PHYSICALDRIVE2`; as linhas da mesma execução são exatamente `["E:\\","F:\\"]` (sem `C:`/`D:`).
  - Teste 2 (caso 3): a árvore lança (`throw`); `readWindowsUsbDiskLayout("F:\\")` não é `null`, e as linhas são exatamente `["F:\\"]` (sem `E:`, sem NVMe).
- `CHANGELOG.md`: entrada em `## [Unreleased]` / `### Fixed`.
- Ajuste ao Plano de teste: o `roteiro_e2e` da Aceitação continua valendo. Com o pendrive de teste plugado, a base **já não** lista o pendrive pelo último recurso (`[]`), e o fix lista. É um controle positivo nesta máquina, sem o HD do dono (ver `## Validacao`).

## Revisao (rodada 1)

**Resultado:** aprovada — o filtro novo aceita só disco na árvore do controlador USB (sem caixa, por igualdade), o escape retirado faz o último recurso voltar a achar partições, e o teste derruba a base e as mutações; nenhum bloqueante.

### Achados
- **menor** `TASK-0068-...md`, `## Validacao` item 2 — a contraprova registrada ("na base: `not ok 1`, só saiu a linha do `F:\`; `ok 2`") não é a do teste commitado. Com o teste final e o script da base (filtro **e** escape antigos), o último recurso não devolve linha nenhuma, nem o `F:\`: `not ok 1` **e** `not ok 2`, `# pass 0 # fail 2` (`mirror-base`, abaixo). A contraprova anotada foi feita com uma versão anterior do stub, que ainda aceitava o id escapado. O que a `validacao` pede continua valendo: o caso 1 falha na base. Não reprova.

### O que rodou
Sondas e logs em `C:\projects\.pg-xbox360\reports\TASK-0068-revisao\`. Nada grava em disco: só consultas CIM, e o `mountvol /L`, que só lê.
- `python pipeline.py --projeto C:\projects\Downloader-XBOX360-XEX-HDD-Games build --bug TASK-0068` -> `rc=0` (`build.log`: `build:server` x64/ia32, `tsc`, `renderer:typecheck`).
- `npm --prefix src/electron-app run test:safety`, 1ª rodada (`test-safety.log`) -> `tests 829`, `pass 828`, `fail 1`: `backendReadiness.test.cjs:40` ("controle: sem o gate, a porta ainda fechada recusa a conexão") recebeu `HPE_INVALID_CONSTANT` na porta 63451, quando esperava `ECONNREFUSED`. O teste libera uma porta efêmera e espera que ninguém a ocupe; outro processo a pegou no intervalo. Fora do diff, que não toca `backendHttp`/`backendReadiness`. O arquivo sozinho, 3 vezes (`node --test tests/unit/backendReadiness.test.cjs`) -> `pass 10 fail 0` nas três.
- `npm --prefix src/electron-app run test:safety`, 2ª rodada (`test-safety-2.log`) -> `tests 829`, `pass 829`, `fail 0`, `rc=0`; os dois testes novos `✔`. Nenhum `fail` novo.
- Teste novo contra a base e contra mutações, **fora da lane** (`node mirror.cjs <lane>\src\electron-app <destino> <variante>` copia o fecho de `require` relativo do teste e troca só o bloco do último recurso no `.js` copiado; `NODE_PATH=<lane>\node_modules node --test --test-reporter=tap tests/unit/usbWin32FallbackUasp.test.cjs`; `mirror-saida.txt`):
  - `fix` (o `.js` da lane) -> `ok 1`, `ok 2`;
  - `base` (filtro `InterfaceType -eq 'USB'` e `-replace '\\','\\'`) -> `not ok 1`, `not ok 2`;
  - `M1` (sem o ramo da árvore) -> `not ok 1`, `ok 2`;
  - `M2` (`-ccontains`) -> `not ok 1`, `ok 2`;
  - `M5` (aceita todo `SCSI`) -> `not ok 1`, `not ok 2`.
- Sonda com stubs próprios da revisão, independentes dos do teste (`node sonda.cjs <ts> <rótulo> stubs|stubsfail`, `sonda-saida*.txt`). São 4 discos como no bug, e a consulta de partições só responde ao id cru entre aspas simples. A árvore traz o HD em caixa mista e um NVMe com um `X` a mais no fim (para provar igualdade, não substring); o pendrive fica fora dela:
  - base `stubs` -> `[]`; stderr `consulta recusada: ...DeviceID='\\\\.\\PHYSICALDRIVE3'...`: só o pendrive passava no filtro antigo, e o escape o perdia;
  - fix `stubs` -> `E:\` (HD, `disk=-1`, `bus=USB`, `PHYSICALDRIVE2`) e `F:\` (pendrive); sem `C:`/`D:`;
  - fix `stubsfail` (árvore lançando) -> só `F:\`.
- Sonda com o CIM real e só `function Get-Disk {}` como stub (`sonda.cjs <ts> <rótulo> real|diag|sotree`). Pendrive de teste `247700023090` plugado (disco 2, `E:`, `InterfaceType = USB`); `Get-Disk` mostra só ele e os dois NVMe:
  - base `real` -> `rc=0`, `[]`;
  - fix `real` -> `rc=0`, `E:\|disk=-1|bus=USB|path=\\.\PHYSICALDRIVE2`, ~1,0 s; os NVMe ausentes;
  - fix `diag` (stderr de uma cópia fora da lane) -> `usbTree=23`; disco 1 `SCSI ...PATRIOT_M.2_P320... na_arvore=False`; disco 0 `SCSI ...WD_GREEN_SN350_2... na_arvore=False`; disco 2 `USB USBSTOR\DISK&VEN_&PROD_USB_DISK_2.0&REV_PMAP\270039F46C714702&0 na_arvore=True`. Verde pelo critério da `validacao`: contagem maior que 0 e nenhum NVMe na árvore;
  - fix `sotree` (sem o ramo `InterfaceType`) -> a mesma linha `E:\`, os NVMe ausentes: no hardware real, a árvore sozinha aceita o disco USB e recusa os internos.
- Escape, conferido direto no WMI (`escape.ps1`, `escape-saida.txt`, PS 5.1.26100, Windows NT 10.0.26300) nos 3 discos: id cru com aspas simples -> partições e letras (`D:`, `C:` com 3 partições, `E:`); escape antigo com aspas simples -> `particoes=0`, `Nao encontrado`; escape antigo com aspas duplas -> as mesmas partições. Confirma a nota do dev.
- Não medido (não há HD UASP nesta máquina): que o `SCSI\DISK&...` de um HD UASP real está em `Win32_USBControllerDevice`. Sustentam a conclusão o `USBSTOR\DISK&...` neto do controlador na lista (medido acima) e o pai `USB\VID_...`/`UASPStor` do disco UASP (fixture Go `eject_test.go`). Fica com o dono (`fecha_por: dono`) e com o passo 4 do Roteiro E2E.

### Regressao conferida
- `readWindowsUsbDiskLayout`, que antes recebia `null` do último recurso e agora recebe a linha (`partitionStyle` vazio, `partitionCount` 0, `logicalSectorSize` 0). Chamadores abertos:
  - `fixedBadAvatarPreparationService.ts::requireXboxReadableLayout`: `assessXboxLayout` devolve `unknown` sem estilo, contagem ou setor (`xboxDiskLayoutPolicy.ts:45-48`), o mesmo veredito da linha nativa; a linha só vai ao recibo (diagnóstico, dentro de `try`);
  - `xboxOneSeriesUsbService.ts:343`: `assessXboxOneSeriesLayout` também dá `unknown` (`xboxOneSeriesDiskLayoutPolicy.ts:69-77`), então nada reprova. `partitionStyle` e `partitionBytes` do retorno caem em `execResult` como antes.
- `enumerateSafeWindowsUsbDevices`:
  - `finishNative` descarta a linha física de raiz já listada pela nativa (`windowsUsbDeviceService.ts:934`), então o pendrive do último recurso não duplica;
  - no ramo "só a física lista", o HD UASP passa a aparecer (o objetivo). Sem disco USB, o custo é `Win32_USBControllerDevice`: fix `real` ~1,0 s contra ~0,6-0,8 s na base, longe do teto de 12 s.
- `requireSafeWindowsUsbTarget`: uma linha com `diskNumber -1` vai a `planRevalidationRetry` -> `physical` (`deviceSafetyPolicy.ts:276`). Se a nativa não confere e a física responde pelo último recurso, o fingerprint é outro (serial e modelo do Win32, e não o GUID), `assertDeviceStillMatches` lança e cai no `catch` que relata a falha original: o mesmo desfecho do `null` de antes. `driveType` (`Removable` fixo na linha) só é lido ali, depois do teste do `-1` (grep de `driveType` em `src/electron-app`).
- Segurança: `assessDeviceSafety` barra a letra do Windows e `AMBIGUOUS_IDENTITY` sem serial. Os formatadores reconferem pelo Storage Management antes de apagar (`fat32Format.ts:708-713` e `ntfsXboxFormat.ts:178-182`: disco 0, `BusType -ne 'USB'`, `IsBoot`/`IsSystem`, `$mountedCount -ne 1`).
- Usos de `ENUMERATE_USB_SCRIPT` (`windowsUsbDeviceService.ts:929, 1010, 1079, 1501`): os quatro só leem a lista. `test:safety` verde nos testes vizinhos: `usbFixedDriveMerge`, `usbFixedOnlyPhysicalDeadline`, `usbNativeWin32Provider`, `xboxDiskLayoutPolicy`, `xboxOneSeriesUsbService`, `usbRevalidationMountvolReread`.
- Escopo: o escape está fora do texto da task, mas está no bloco e no arquivo reservados, e a demanda só fecha com ele (HD real continuaria fora, medido acima: `base stubs` e `base real` dão `[]`). Foi declarado na `## Nota ao plano` e coberto pelo teste (o `F:\` presente nos dois casos; a mutação M3 do dev). Intocados, como a task mandou: `BusType`, `DiskNumber`, `DriveType`, e nenhum `Get-Disk`/`Get-PnpDeviceProperty`/`MediaType` no bloco. `CHANGELOG.md` em `[Unreleased]`/`### Fixed`, com o link do doc; versão não subiu (manual). doc-sync: sem rota, IPC, serviço ou env nova.

### Observacoes
- A linha do último recurso fixa `MountedPartitionCount = 1`. Um HD UASP com duas letras, que agora entra por ali, fica `allowed` na lista, onde a via `Get-Disk` daria `MULTIPLE_MOUNTED_PARTITIONS`. Apagar continua barrado pelos formatadores (`$mountedCount -ne 1`, acima); só a cópia sem formatar passaria. Sem caso medido, e a task manda deixar o resto da linha como está. Não é deste item.
- Para quem mexer no teste: `throw` dentro do `Get-CimInstance` stub (`[CmdletBinding()]`, chamado com `-ErrorAction SilentlyContinue`) **não interrompe a função**, e a linha seguinte roda (medido: `stub continuou depois do throw`, `sonda-saida-stubsfail.txt`). O caso 3 do teste só simula a falha porque `return` vem logo depois do `throw`. Um stub com saída depois do `throw` devolveria a árvore.
