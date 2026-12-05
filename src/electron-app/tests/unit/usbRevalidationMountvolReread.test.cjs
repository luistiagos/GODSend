const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const childProcess = require("node:child_process");

const usbDevices = require("../../infrastructure/windowsUsbDeviceService.js");

// Bug electron-main-preparo-com-formatar-antes-falha-em-dispositivo-mudou-desde-a-selecao-logo-depois-
// de-formatar (T4): o `mountvol` manda o erro para o stdout, e enquanto o Windows remonta o volume a
// linha nativa sai com o texto do erro no lugar do GUID. A revalidacao recusava o mesmo pendrive.
const GUID = "\\\\?\\Volume{0b1c2d3e-0000-0000-0000-000000000001}\\";
const OTHER_GUID = "\\\\?\\Volume{0b1c2d3e-0000-0000-0000-0000000000ff}\\";
const MOUNTVOL_ERROR = "O dispositivo nao esta pronto.";
// A nativa mede o volume pelo DriveInfo.TotalSize do FAT32, menor que a particao e o disco da fisica:
// por isso o fingerprint sintetico da linha fisica nao reproduz o da nativa.
const FAT32_TOTAL_SIZE = 62_881_103_872;

function nativeRow(volumeGuid) {
  return {
    RootPath: "E:\\",
    Label: "BADAVATAR",
    FileSystem: "FAT32",
    SizeBytes: FAT32_TOTAL_SIZE,
    PartitionSizeBytes: FAT32_TOTAL_SIZE,
    FreeBytes: 62_000_000_000,
    AllocationUnitBytes: 0,
    DiskNumber: -1,
    PartitionNumber: -1,
    DiskUniqueId: volumeGuid,
    SerialNumber: volumeGuid,
    VolumeGuid: volumeGuid,
    FriendlyName: "Dispositivo USB removivel",
    BusType: "USB",
    DriveType: "Removable",
    OperationalStatus: "OK",
    HealthStatus: "Healthy",
    MountedPartitionCount: 1,
  };
}

function physicalRow(volumeGuid, serial = "270039F46C714702") {
  return {
    ...nativeRow(volumeGuid),
    SizeBytes: 62_914_560_000,
    PartitionSizeBytes: 62_913_511_424,
    DiskNumber: 2,
    PartitionNumber: 1,
    DiskUniqueId: `USBSTOR-${serial}`,
    SerialNumber: serial,
    FriendlyName: "Generic Flash Disk",
    PartitionStyle: "MBR",
    PartitionCount: 1,
    MbrType: 12,
  };
}

/**
 * Troca o powershell.exe por um node que devolve, a cada chamada de um tipo, a proxima leitura de
 * `readings[tipo]` (a ultima se repete). Devolve a lista de scripts iniciados, na ordem.
 */
function fakePowerShell(t, readings) {
  const realSpawn = childProcess.spawn;
  const started = [];
  const calls = { nativa: 0, fisica: 0 };
  t.mock.method(childProcess, "spawn", (_exe, args) => {
    const script = fs.readFileSync(args[args.indexOf("-File") + 1], "utf8");
    const kind = script.includes("[System.IO.DriveInfo]::GetDrives()") ? "nativa" : "fisica";
    started.push(kind);
    const sequence = readings[kind];
    const output = sequence[Math.min(calls[kind]++, sequence.length - 1)];
    const body = `process.stdout.write(${JSON.stringify(JSON.stringify(output))})`;
    return realSpawn(process.execPath, ["-e", body], { windowsHide: true });
  });
  return started;
}

function mockStatfs(t) {
  t.mock.method(fs.promises, "statfs", async () => ({ bsize: 16_384, bavail: 1, blocks: 1 }));
}

/** O fingerprint que a tela teria guardado ao listar o pendrive com a linha nativa `row`. */
async function selectedFingerprint(t, row) {
  mockStatfs(t);
  fakePowerShell(t, { nativa: [[row]], fisica: [[physicalRow(GUID)]] });
  const [device] = await usbDevices.enumerateSafeWindowsUsbDevices();
  t.mock.restoreAll();
  mockStatfs(t);
  return device.fingerprint;
}

const winOnly = { skip: process.platform !== "win32", timeout: 30_000 };

test("mountvol falha numa leitura: a revalidacao le de novo e aceita o mesmo pendrive", winOnly, async (t) => {
  const fingerprint = await selectedFingerprint(t, nativeRow(GUID));
  const started = fakePowerShell(t, {
    nativa: [[nativeRow(MOUNTVOL_ERROR)], [nativeRow(GUID)]],
    fisica: [[physicalRow(GUID)]],
  });
  const device = await usbDevices.requireSafeWindowsUsbTarget("e:", fingerprint);
  assert.equal(device.fingerprint, fingerprint);
  assert.deepEqual(started, ["nativa", "nativa"]);
});

test("outro pendrive na mesma letra continua recusado, sem releitura", winOnly, async (t) => {
  const fingerprint = await selectedFingerprint(t, nativeRow(GUID));
  const started = fakePowerShell(t, {
    nativa: [[nativeRow(OTHER_GUID)]],
    fisica: [[physicalRow(OTHER_GUID, "OUTRO-PENDRIVE")]],
  });
  await assert.rejects(usbDevices.requireSafeWindowsUsbTarget("e:", fingerprint), /mudou desde a seleção/);
  // Com GUID real a recusa e a de antes: so a tentativa pela outra enumeracao.
  assert.deepEqual(started, ["nativa", "fisica"]);
});

test("mountvol que nao volta: duas releituras e a recusa de antes", winOnly, async (t) => {
  const fingerprint = await selectedFingerprint(t, nativeRow(GUID));
  const started = fakePowerShell(t, {
    nativa: [[nativeRow(MOUNTVOL_ERROR)]],
    fisica: [[physicalRow(MOUNTVOL_ERROR)]],
  });
  await assert.rejects(usbDevices.requireSafeWindowsUsbTarget("e:", fingerprint), /mudou desde a seleção/);
  assert.deepEqual(started, ["nativa", "nativa", "nativa", "fisica"]);
});

test("selecao e leitura sem GUID, iguais: passa de primeira, sem releitura", winOnly, async (t) => {
  const fingerprint = await selectedFingerprint(t, nativeRow(MOUNTVOL_ERROR));
  const started = fakePowerShell(t, {
    nativa: [[nativeRow(MOUNTVOL_ERROR)]],
    fisica: [[physicalRow(GUID)]],
  });
  const device = await usbDevices.requireSafeWindowsUsbTarget("e:", fingerprint);
  assert.equal(device.fingerprint, fingerprint);
  assert.deepEqual(started, ["nativa"]);
});
