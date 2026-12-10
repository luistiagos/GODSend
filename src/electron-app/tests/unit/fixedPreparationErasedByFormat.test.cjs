const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const usbDevices = require("../../infrastructure/windowsUsbDeviceService.js");
const fat32Format = require("../../infrastructure/fat32Format.js");
const telemetry = require("../../infrastructure/telemetry.js");
const driveRepair = require("../../services/driveRepairService.js");
const { prepareFixedBadAvatarDevice } = require("../../services/fixedBadAvatarPreparationService.js");

// Bug electron-main-preparo-com-formatar-antes-falha-em-dispositivo-mudou-desde-a-selecao-logo-depois-
// de-formatar (T3): o preparo falhou depois de formatar, a tela mostrou uma falha comum, e o cliente
// levou ao console um pendrive vazio com rotulo BADAVATAR achando que estava pronto.
const SIZE = 62_913_511_424;

function harness(t, formatImpl) {
  // Pasta vazia no lugar do pendrive: sem registros de falha do console nem perfis, nada vai para a
  // telemetria nem para o backup.
  const driveRoot = `${fs.mkdtempSync(path.join(os.tmpdir(), "badavatar-erased-"))}\\`;
  t.after(() => fs.rmSync(driveRoot, { recursive: true, force: true }));
  const state = { formats: 0, enumerations: 0 };
  t.mock.method(telemetry, "reportError", () => {});
  t.mock.method(usbDevices, "requireSafeWindowsUsbTarget", async () => ({
    rootPath: driveRoot,
    fingerprint: "a".repeat(64),
    volumeGuid: "\\\\?\\Volume{0b1c2d3e-0000-0000-0000-000000000001}\\",
    fileSystem: "FAT32",
    sizeBytes: SIZE,
    partitionSizeBytes: SIZE,
    diskNumber: -1,
    safety: { allowed: true, codes: [], reasons: [] },
  }));
  t.mock.method(fat32Format, "formatVolumeFat32", async () => {
    state.formats++;
    return formatImpl();
  });
  t.mock.method(usbDevices, "enumerateSafeWindowsUsbDevices", async () => {
    state.enumerations++;
    throw new Error("O Windows ainda nao listou o pendrive.");
  });
  const request = {
    driveRoot,
    expectedDeviceFingerprint: "a".repeat(64),
    formatDrive: true,
    requirementsAccepted: true,
  };
  return { state, request };
}

/** Roda o preparo com os 500 ms de espera entre leituras num relogio falso. */
async function settle(t, promise) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let done = false;
  const outcome = promise.then(
    (value) => ({ value }),
    (error) => ({ error }),
  );
  outcome.then(() => {
    done = true;
  });
  while (!done) {
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(500);
  }
  return outcome;
}

const winOnly = { skip: process.platform !== "win32", timeout: 30_000 };

test("falha depois da formatacao sai marcada como pendrive apagado", winOnly, async (t) => {
  const { state, request } = harness(t, () => ({ partitionBytes: SIZE }));
  const { error } = await settle(t, prepareFixedBadAvatarDevice(request, () => {}));
  assert.equal(state.formats, 1);
  assert.ok(state.enumerations > 0, "o preparo chegou a esperar o pendrive voltar");
  assert.equal(error.message, "O Windows ainda nao listou o pendrive.");
  assert.equal(error.erasedByFormat, true);
});

test("falha na propria formatacao (antes de ela terminar) nao sai marcada", winOnly, async (t) => {
  const cancelled = new Error("Formatação cancelada: o Windows não autorizou.");
  const { state, request } = harness(t, () => {
    throw cancelled;
  });
  const { error } = await settle(t, prepareFixedBadAvatarDevice(request, () => {}));
  assert.equal(error, cancelled);
  assert.notEqual(error.erasedByFormat, true);
  assert.equal(state.enumerations, 0);
});

// Chamado #473 (revisao do ecb0e05): sem "Formatar antes", a saude do volume era conferida antes do
// formato, e um NTFS sujo voltava "Reparar (CHKDSK)" - reparo que nao deixa o HD legivel no Xbox 360.
test("sem formatar, um NTFS sujo pede formatacao sem olhar a saude do volume", winOnly, async (t) => {
  const driveRoot = `${fs.mkdtempSync(path.join(os.tmpdir(), "badavatar-ntfs-"))}\\`;
  t.after(() => fs.rmSync(driveRoot, { recursive: true, force: true }));
  t.mock.method(telemetry, "reportError", () => {});
  t.mock.method(usbDevices, "requireSafeWindowsUsbTarget", async () => ({
    rootPath: driveRoot,
    fingerprint: "a".repeat(64),
    volumeGuid: "\\\\?\\Volume{0b1c2d3e-0000-0000-0000-000000000002}\\",
    fileSystem: "NTFS",
    sizeBytes: SIZE,
    partitionSizeBytes: SIZE,
    diskNumber: 1,
    safety: { allowed: true, codes: [], reasons: [] },
  }));
  const healthChecks = [];
  t.mock.method(driveRepair, "isVolumeDirty", async () => {
    healthChecks.push("isVolumeDirty");
    return true;
  });
  t.mock.method(driveRepair, "findBrokenEntries", async () => {
    healthChecks.push("findBrokenEntries");
    return [];
  });
  t.mock.method(driveRepair, "checkChkdskFatErrors", async () => {
    healthChecks.push("checkChkdskFatErrors");
    return null;
  });

  await assert.rejects(
    prepareFixedBadAvatarDevice({
      driveRoot,
      expectedDeviceFingerprint: "a".repeat(64),
      formatDrive: false,
      requirementsAccepted: true,
    }, () => {}),
    { message: /^O dispositivo precisa estar em FAT32/ },
  );
  assert.deepEqual(healthChecks, []);
});
