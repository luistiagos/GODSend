const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");

const usbDevices = require("../../infrastructure/windowsUsbDeviceService.js");
const preparedState = require("../../services/preparedDeviceState.js");
const xboxOneSeriesState = require("../../services/xboxOneSeriesDeviceState.js");
const {
  getActiveUsbPreparationDriveRoot,
  invalidateUsbDriveListCache,
  isDriveUnderActiveUsbPreparation,
  isUsbPreparationActive,
  listFat32UsbDrives,
  setUsbPreparationActive,
} = require("../../services/badAvatarUsbService.js");

// Cada enumeracao real abre dois ou tres powershell.exe; em algumas maquinas cada
// um pisca uma janela de terminal. Com o app parado na Home, nenhuma deve abrir.
test(
  "listFat32UsbDrives: so reenumera (PowerShell) quando um volume montado muda",
  { skip: process.platform !== "win32" },
  async (t) => {
    let clock = 1_000_000;
    let volumes = { "C:\\": 1, "E:\\": 42 };
    let free = 400;
    let enumerations = 0;
    let enumerationError = null;
    let releaseEnumeration = null;

    t.mock.method(performance, "now", () => clock);
    t.mock.method(fs.promises, "stat", async (root) => {
      const volume = volumes[root];
      if (volume === undefined) throw Object.assign(new Error("no such drive"), { code: "ENOENT" });
      if (volume === "RAW") throw Object.assign(new Error("unrecognized volume"), { code: "EIO" });
      return { dev: volume };
    });
    t.mock.method(fs.promises, "statfs", async () => ({ bavail: free, bsize: 1 }));
    // O que ha dentro do pendrive nao importa aqui, e os dois leriam a unidade E: deste computador.
    t.mock.method(preparedState, "detectPreparedDeviceState", async () => "sem-preparo");
    t.mock.method(xboxOneSeriesState, "detectXboxOneSeriesDeviceState", async () => "sem-preparo");
    t.mock.method(usbDevices, "enumerateSafeWindowsUsbDevices", async () => {
      enumerations++;
      if (enumerationError) throw enumerationError;
      if (releaseEnumeration) await new Promise((resolve) => { releaseEnumeration = resolve; });
      else await new Promise((resolve) => setImmediate(resolve));
      return [{ rootPath: "E:\\", label: "XBOX", sizeBytes: 1000, freeBytes: 400 }];
    });

    // Volume recem-montado: o Windows pode ainda nao listar o disco, nada fica em cache.
    await listFat32UsbDrives();
    await listFat32UsbDrives();
    assert.equal(enumerations, 2);

    // Assentado: uma enumeracao enche o cache e o polling para de abrir processos.
    clock += 15_000;
    await listFat32UsbDrives();
    await listFat32UsbDrives();
    await listFat32UsbDrives();
    assert.equal(enumerations, 3);

    // Espaco livre muda com downloads para o pendrive e e relido sem reenumerar.
    free = 123;
    const [drive] = await listFat32UsbDrives();
    assert.equal(drive.freeBytes, 123);
    assert.equal(enumerations, 3);

    // Formatar gera numero de serie novo: reenumera.
    volumes = { ...volumes, "E:\\": 43 };
    await listFat32UsbDrives();
    assert.equal(enumerations, 4);

    // Chamadas simultaneas (Home + contador de jogos) dividem uma enumeracao.
    await Promise.all([listFat32UsbDrives(), listFat32UsbDrives(), listFat32UsbDrives()]);
    assert.equal(enumerations, 5);

    // Pendrive RAW (novo, ext4, FAT corrompida) ganha letra mas o stat falha: ainda conta.
    clock += 15_000;
    await listFat32UsbDrives();
    await listFat32UsbDrives();
    assert.equal(enumerations, 6);
    volumes = { ...volumes, "F:\\": "RAW" };
    await listFat32UsbDrives();
    assert.equal(enumerations, 7);

    // "Atualizar" e o reparo (chkdsk) nao mudam letra nem serial: fresh/invalidar reenumeram.
    clock += 15_000;
    await listFat32UsbDrives();
    await listFat32UsbDrives();
    assert.equal(enumerations, 8);
    await listFat32UsbDrives(true);
    assert.equal(enumerations, 9);
    invalidateUsbDriveListCache();
    await listFat32UsbDrives();
    await listFat32UsbDrives();
    assert.equal(enumerations, 10);

    // Quem pede depois de invalidar nao pega carona na enumeracao anterior (resposta velha).
    invalidateUsbDriveListCache();
    releaseEnumeration = () => {};
    const beforeRepair = listFat32UsbDrives();
    await new Promise((resolve) => setImmediate(resolve));
    const releaseOld = releaseEnumeration;
    releaseEnumeration = null;
    invalidateUsbDriveListCache();
    const afterRepair = listFat32UsbDrives();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(enumerations, 12);
    releaseOld();
    await Promise.all([beforeRepair, afterRepair]);
    await listFat32UsbDrives();
    assert.equal(enumerations, 12);

    // Se o Windows falha sem mudanca real de volumes, a UI preserva a ultima lista boa.
    enumerationError = new Error("timeout");
    const stale = await listFat32UsbDrives(true);
    assert.equal(enumerations, 13);
    assert.equal(stale[0].rootPath, "E:\\");

    // Durante o preparo, nem a formatacao (serial novo), nem "Atualizar", nem o contador de jogos
    // abrem powershell.exe: num PC lento cada um deixa a revalidacao do preparo mais lenta.
    enumerationError = null;
    setUsbPreparationActive(true);
    volumes = { ...volumes, "E:\\": 44 };
    clock += 15_000;
    free = 77;
    const during = await listFat32UsbDrives(true);
    await listFat32UsbDrives();
    assert.equal(enumerations, 13);
    assert.equal(during[0].rootPath, "E:\\");
    assert.equal(during[0].freeBytes, 77);

    // Terminado o preparo, a mudanca de volume que ele causou reenumera normalmente.
    setUsbPreparationActive(false);
    await listFat32UsbDrives();
    assert.equal(enumerations, 14);
  },
);

test("setUsbPreparationActive: restringe supressao de varredura a unidade em preparo ativo", () => {
  try {
    setUsbPreparationActive(false);
    assert.equal(isUsbPreparationActive(), false);
    assert.equal(getActiveUsbPreparationDriveRoot(), null);
    assert.equal(isDriveUnderActiveUsbPreparation("E:\\"), false);

    setUsbPreparationActive(true, "e:");
    assert.equal(isUsbPreparationActive(), true);
    assert.equal(getActiveUsbPreparationDriveRoot(), "E:\\");
    assert.equal(isDriveUnderActiveUsbPreparation("E:\\"), true);
    assert.equal(isDriveUnderActiveUsbPreparation("e:/"), true);
    assert.equal(isDriveUnderActiveUsbPreparation("F:\\"), false);

    // Sem driveRoot explicito (ex.: disco bruto sem letra no fluxo Xenia): pausa todas as unidades.
    setUsbPreparationActive(true);
    assert.equal(isUsbPreparationActive(), true);
    assert.equal(getActiveUsbPreparationDriveRoot(), null);
    assert.equal(isDriveUnderActiveUsbPreparation("E:\\"), true);
    assert.equal(isDriveUnderActiveUsbPreparation("F:\\"), true);
  } finally {
    setUsbPreparationActive(false);
  }
});
