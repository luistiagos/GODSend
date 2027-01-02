const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const childProcess = require("node:child_process");

const usbDevices = require("../../infrastructure/windowsUsbDeviceService.js");
const serverLog = require("../../infrastructure/serverLog.js");

// Bug usb-enumeracao-alternativa-nao-acha-hd-usb-que-o-win32-chama-de-scsi_2026-12-29T21-50: sem o
// Go e sem o Get-Partition, o ultimo recurso do ENUMERATE_USB_SCRIPT (Win32_DiskDrive) so aceitava
// InterfaceType = USB. O HD USB UASP aparece como SCSI, igual aos NVMe internos, e sumia da lista.
// O script REAL roda no powershell.exe; so o Get-Disk (vazio: forca o ultimo recurso) e o
// Get-CimInstance sao trocados por funcoes, dentro de um bloco `& { }` para ganhar das do modulo.

const winOnly = { skip: process.platform === "win32" ? false : "script do PowerShell: somente no Windows", timeout: 60_000 };

const HD_UASP_PNP = String.raw`SCSI\DISK&VEN_JMICRON&PROD_TECH\7&1A2B3C4D&0&000000`;

// Os quatro discos: 0 e 1 sao os NVMe internos medidos no bug (PNPDeviceID reais), 2 e o HD UASP,
// 3 um pendrive USBSTOR. Cada um com DeviceID proprio: e por ele que o script pede as particoes.
const DISKS = String.raw`
  [pscustomobject]@{ Index = 0; DeviceID = '\\.\PHYSICALDRIVE0'; InterfaceType = 'SCSI'; PNPDeviceID = 'SCSI\DISK&VEN_NVME&PROD_WD_GREEN_SN350_2\5&203F417A&0&000000'; Model = 'WD Green SN350 2TB'; Manufacturer = '(Standard disk drives)'; SerialNumber = 'NVME-0'; Size = 2000396321280 }
  [pscustomobject]@{ Index = 1; DeviceID = '\\.\PHYSICALDRIVE1'; InterfaceType = 'SCSI'; PNPDeviceID = 'SCSI\DISK&VEN_NVME&PROD_PATRIOT_M.2_P320\5&339562AE&0&000000'; Model = 'Patriot M.2 P320 512GB'; Manufacturer = '(Standard disk drives)'; SerialNumber = 'NVME-1'; Size = 512105932800 }
  [pscustomobject]@{ Index = 2; DeviceID = '\\.\PHYSICALDRIVE2'; InterfaceType = 'SCSI'; PNPDeviceID = '${HD_UASP_PNP}'; Model = 'JMicron Tech SCSI Disk Device'; Manufacturer = '(Standard disk drives)'; SerialNumber = 'HD-UASP'; Size = 1000204886016 }
  [pscustomobject]@{ Index = 3; DeviceID = '\\.\PHYSICALDRIVE3'; InterfaceType = 'USB'; PNPDeviceID = 'USBSTOR\DISK&VEN_&PROD_USB_DISK_2.0&REV_PMAP\270039F46C714702&0'; Model = 'USB DISK 2.0 USB Device'; Manufacturer = '(Standard disk drives)'; SerialNumber = '247700023090'; Size = 15500000000 }
`;

// A arvore do controlador USB: hub, o adaptador do HD, o HD (em minusculas: a comparacao nao olha
// a caixa) e um HID. O pendrive USBSTOR fica de fora de proposito: ele entra so pelo InterfaceType.
const USB_TREE = String.raw`
  foreach ($id in @('USB\ROOT_HUB30\5&14F44F42&0&0', 'USB\VID_152D&PID_0578\0000000000A1', '${HD_UASP_PNP.toLowerCase()}', 'HID\VID_24AE&PID_1417&MI_00\8&32EC73FA&0&0000')) {
    [pscustomobject]@{ Dependent = [pscustomobject]@{ DeviceID = $id } }
  }
`;

/**
 * Stubs do ultimo recurso; `usbTree` e o corpo do ramo Win32_USBControllerDevice.
 * As particoes so respondem ao DeviceID cru entre aspas simples, como o WMI real: medido em
 * 2027-01-01, o escape antigo (`\\\\.\\PHYSICALDRIVE2`) da "Nao encontrado" e o ultimo recurso nao
 * devolvia linha nenhuma, nem a do pendrive.
 */
function fallbackStubs(usbTree) {
  return String.raw`
function Get-Disk {}
function Get-CimInstance { [CmdletBinding()] param([string]$ClassName, [string]$Query)
  if ($ClassName -eq 'Win32_DiskDrive') {${DISKS}    return }
  if ($ClassName -eq 'Win32_USBControllerDevice') {${usbTree}    return }
  foreach ($n in 0..3) {
    if ($Query.Contains("{Win32_DiskDrive.DeviceID='\\.\PHYSICALDRIVE$n'}")) {
      [pscustomobject]@{ DeviceID = "Disk #$n, Partition #0" }
      return
    }
  }
  if ($Query -match 'Win32_DiskPartition\.DeviceID=.Disk #(\d), Partition #0') {
    $letter = 'CDEF'[[int]$Matches[1]]
    [pscustomobject]@{ DeviceID = "$($letter):"; VolumeName = "DISCO$($Matches[1])"; FileSystem = 'NTFS'; Size = 1000000000; FreeSpace = 500000000 }
    return
  }
  throw "consulta inesperada: $ClassName $Query"
}
`;
}

/**
 * Roda o ENUMERATE_USB_SCRIPT real com `stubs` na frente e guarda o stdout de cada execucao: as
 * linhas que o script devolveu, para os asserts de ausencia olharem a MESMA execucao que deu a
 * presenca.
 */
function powerShellWithStubs(t, stubs) {
  const realSpawn = childProcess.spawn;
  const outputs = [];
  t.mock.method(childProcess, "spawn", (command, args, options) => {
    const scriptPath = args[args.indexOf("-File") + 1];
    const script = fs.readFileSync(scriptPath, "utf8");
    fs.writeFileSync(scriptPath, `& {\n${stubs}\n${script}\n}\n`, "utf8");
    const child = realSpawn(command, args, options);
    let stdout = "";
    child.stdout.on("data", (data) => { stdout += data.toString(); });
    child.on("close", () => outputs.push(stdout));
    return child;
  });
  return outputs;
}

function rootsOf(stdout) {
  const parsed = JSON.parse(stdout.trim() || "[]");
  return (Array.isArray(parsed) ? parsed : [parsed]).map((row) => row.RootPath).sort();
}

function captureEvents(t) {
  const events = [];
  t.mock.method(serverLog, "appendAppEvent", (_tag, message) => events.push(message));
  return events;
}

test("ultimo recurso: HD UASP (SCSI) na arvore do controlador USB entra; NVMe SCSI fora dela nao; pendrive USB continua", winOnly, async (t) => {
  const events = captureEvents(t);
  const outputs = powerShellWithStubs(t, fallbackStubs(USB_TREE));

  const hd = await usbDevices.readWindowsUsbDiskLayout("E:\\");

  assert.equal(outputs.length, 1, events.join("\n"));
  // Caso 1: o HD veio do ultimo recurso (DiskNumber -1, BusType USB fixos nessa linha).
  assert.ok(hd, `E:\\ ausente; eventos: ${events.join(" | ")}; saida: ${outputs[0]}`);
  assert.equal(hd.rootPath, "E:\\");
  assert.equal(hd.busType, "USB");
  assert.equal(hd.diskNumber, -1);
  assert.equal(hd.diskPath, "\\\\.\\PHYSICALDRIVE2");
  // Casos 2 e 4, na mesma execucao: os NVMe (C:, D:) nao entram; o pendrive USBSTOR (F:), fora da
  // arvore do stub, entra pelo InterfaceType como antes.
  assert.deepEqual(rootsOf(outputs[0]), ["E:\\", "F:\\"]);
});

test("ultimo recurso: com Win32_USBControllerDevice falhando vale so InterfaceType USB", winOnly, async (t) => {
  const events = captureEvents(t);
  const outputs = powerShellWithStubs(t, fallbackStubs("\n    throw 'WMI fora do ar'\n"));

  const pendrive = await usbDevices.readWindowsUsbDiskLayout("F:\\");

  assert.equal(outputs.length, 1, events.join("\n"));
  assert.ok(pendrive, `F:\\ ausente; eventos: ${events.join(" | ")}; saida: ${outputs[0]}`);
  assert.equal(pendrive.diskNumber, -1);
  // Caso 3: sem a arvore, o HD SCSI fica de fora (fecha, nunca abre), e os NVMe tambem.
  assert.deepEqual(rootsOf(outputs[0]), ["F:\\"]);
});
