const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const childProcess = require("node:child_process");

const service = require("../../services/xboxOneSeriesUsbService.js");
const badAvatarUsb = require("../../services/badAvatarUsbService.js");
const usbDevices = require("../../infrastructure/windowsUsbDeviceService.js");
const ntfsFormat = require("../../infrastructure/ntfsXboxFormat.js");
const serverLog = require("../../infrastructure/serverLog.js");
const { formatErrorForUser } = require("../../infrastructure/userFriendlyError.js");

const winOnly = { skip: process.platform === "win32" ? false : "listagem disponivel somente no Windows" };
const SIZE = 64 * 1024 ** 3;

function captureEvents(t) {
  const events = [];
  t.mock.method(serverLog, "appendAppEvent", (tag, message) => events.push(message));
  return events;
}

/** O PowerShell da listagem responde com estes discos. */
function answerDisks(t, ...diskNumbers) {
  const rows = diskNumbers.map((diskNumber) => ({
    diskNumber, friendlyName: "USB", sizeBytes: SIZE, partitionStyle: "RAW", diskUniqueId: `UID-${diskNumber}`, serialNumber: "", win32Letters: "",
  }));
  t.mock.method(childProcess, "spawn", () => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill() {} });
    setImmediate(() => {
      child.stdout.emit("data", JSON.stringify(rows));
      child.emit("close", 0);
    });
    return child;
  });
}

test("a listagem dos sem letra confere no Win32 o disco em que o Get-Partition nao acha letra", winOnly, async (t) => {
  const events = captureEvents(t);
  const realSpawn = childProcess.spawn;
  // Dentro de um bloco: definidas no escopo global, estas funcoes perderiam para as do modulo Storage.
  const stubs = [
    "function Get-Disk { 1..7 | ForEach-Object { [pscustomobject]@{ Number = $_; BusType = 'USB'; Size = 68719476736; FriendlyName = 'USB'; UniqueId = \"UID-$_\"; PartitionStyle = 'MBR' } } }",
    // 1: montado e visivel. 2: a particao vem sem letra. Os outros: nenhuma particao.
    "function Get-Partition { [CmdletBinding()] param([int]$DiskNumber)",
    "  if ($DiskNumber -eq 1) { [pscustomobject]@{ DriveLetter = [char]'E' } }",
    "  if ($DiskNumber -eq 2) { [pscustomobject]@{ DriveLetter = [char]0 } }",
    "}",
    // 2 e 3: montados. 4: a consulta falha. 5: particao sem letra. 6 e 7: formatados pelo Xbox.
    "function Get-CimInstance { [CmdletBinding()] param($ClassName, $Filter, $OperationTimeoutSec)",
    "  if ($OperationTimeoutSec -gt 5) { throw 'prazo maior que o da lista' }",
    "  if ($Filter -eq 'DiskIndex=4') { Write-Error 'WMI fora do ar'; return }",
    "  if ($Filter -match '=(2|3|5)$') { [pscustomobject]@{ DiskIndex = [int]$Matches[1] } }",
    "}",
    "function Get-CimAssociatedInstance { [CmdletBinding()] param($InputObject, $ResultClassName, $OperationTimeoutSec)",
    "  if ($InputObject.DiskIndex -ne 5) { [pscustomobject]@{ DeviceID = 'FGH'[$InputObject.DiskIndex - 2] + ':' } }",
    "}",
  ].join("\n");
  t.mock.method(childProcess, "spawn", (command, args, options) =>
    realSpawn(command, [...args.slice(0, -1), `& {\n${stubs}\n${args.at(-1)}\n}`], options));

  const disks = await service.listUnassignedXboxUsbDisks();

  assert.deepEqual(disks.map((disk) => disk.diskNumber), [5, 6, 7]);
  assert.ok(!("win32Letters" in disks[0]), "o campo interno nao vai para a tela");
  assert.equal(events.length, 3, events.join("\n"));
  assert.match(events[0], /disco #2 .*Win32 respondeu F:$/);
  assert.match(events[1], /disco #3 .*Win32 respondeu G:$/);
  assert.match(events[2], /disco #4 .*Win32 respondeu erro: WMI fora do ar$/);
});

test("lista dos sem letra que falha ou estoura o tempo volta vazia e deixa registro", winOnly, async (t) => {
  const events = captureEvents(t);
  t.mock.method(childProcess, "spawn", () => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill() {} });
    setImmediate(() => {
      child.stderr.emit("data", "Storage fora do ar\n");
      child.emit("close", 1);
    });
    return child;
  });
  assert.deepEqual(await service.listUnassignedXboxUsbDisks(), []);
  assert.deepEqual(events, ["lista de discos USB sem letra indisponivel (codigo 1): Storage fora do ar"]);
});

test("um disco nao aparece ao mesmo tempo como unidade montada e como sem letra", winOnly, async (t) => {
  const events = captureEvents(t);
  answerDisks(t, 4, 5);
  const drives = [
    { rootPath: "E:\\", diskNumber: 4 },
    { rootPath: "F:\\", diskNumber: -1 }, // Linha do PowerShell, sem numero: nao casa com nada.
  ];
  t.mock.method(badAvatarUsb, "listFat32UsbDrives", async () => drives);

  const result = await service.listXboxOneSeriesDevices(true);

  assert.deepEqual(result.drives, drives);
  assert.deepEqual(result.unassignedDisks.map((disk) => disk.diskNumber), [5]);
  assert.match(events.join("\n"), /disco #4 .*montado em E:/);
});

test("o preparo recusa como sem letra um disco montado, mesmo com a ultima lista desatualizada", winOnly, async (t) => {
  captureEvents(t);
  answerDisks(t, 4);
  const request = { targetKind: "unassigned-disk", diskNumber: 4, expectedDiskUniqueId: "UID-4", formatDrive: true };
  const targets = [];
  t.mock.method(ntfsFormat, "executeWindowsNtfsXeniaSetup", async ({ target }) => {
    targets.push(target);
    throw new Error("parou no script elevado");
  });
  // Durante o preparo listFat32UsbDrives() devolve a ultima lista: aqui ela ainda nao tem o E:.
  t.mock.method(badAvatarUsb, "listFat32UsbDrives", async () => []);
  let mounted = [{ rootPath: "E:\\", diskNumber: 4 }];
  t.mock.method(usbDevices, "enumerateSafeWindowsUsbDevices", async () => mounted);

  await assert.rejects(service.prepareXboxOneSeriesDevice(request), (err) => {
    assert.match(err.message, /sem letra selecionado não foi encontrado/);
    assert.match(formatErrorForUser(err, { area: "drive-maintenance" }), /Clique em Atualizar e selecione novamente/);
    return true;
  });
  assert.deepEqual(targets, [], "nem chega a pedir a permissao do Windows");

  mounted = [{ rootPath: "F:\\", diskNumber: 5 }];
  await assert.rejects(service.prepareXboxOneSeriesDevice(request), /parou no script elevado/);
  assert.equal(targets.length, 1, "HD sem letra de verdade continua indo para o preparo");
  assert.equal(targets[0].guard.diskNumber, 4);
});
