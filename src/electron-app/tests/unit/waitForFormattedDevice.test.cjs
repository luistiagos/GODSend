const assert = require("node:assert/strict");
const test = require("node:test");

const usbDevices = require("../../infrastructure/windowsUsbDeviceService.js");
const { waitForFormattedDevice } = require("../../services/fixedBadAvatarPreparationService.js");

// Bug electron-main-preparo-com-formatar-antes-falha-em-dispositivo-mudou-desde-a-selecao-logo-depois-
// de-formatar: a primeira leitura depois de formatar foi aceita com o volume ainda remontando, e a
// conferencia de 20% leu outro fingerprint para o mesmo pendrive.
const SIZE = 62_913_511_424;

function row(fingerprint, overrides = {}) {
  return {
    rootPath: "D:\\",
    fingerprint,
    volumeGuid: `\\\\?\\Volume{${fingerprint}}\\`,
    label: "BADAVATAR",
    fileSystem: "FAT32",
    sizeBytes: SIZE,
    partitionSizeBytes: SIZE,
    diskNumber: -1,
    safety: { allowed: true, codes: [], reasons: [] },
    ...overrides,
  };
}

function enumerateInSequence(t, readings) {
  const state = { calls: 0 };
  t.mock.method(usbDevices, "enumerateSafeWindowsUsbDevices", async () => {
    const reading = readings[Math.min(state.calls, readings.length - 1)];
    state.calls++;
    return reading;
  });
  return state;
}

test("waitForFormattedDevice: nao aceita a primeira leitura; devolve quando duas seguidas concordam", async (t) => {
  const state = enumerateInSequence(t, [[row("a".repeat(64))], [row("b".repeat(64))], [row("b".repeat(64))]]);
  const device = await waitForFormattedDevice("D:\\", SIZE);
  assert.equal(device.fingerprint, "b".repeat(64));
  assert.equal(state.calls, 3);
});

test("waitForFormattedDevice: leitura reprovada no meio zera a contagem", async (t) => {
  const fp = "c".repeat(64);
  const state = enumerateInSequence(t, [
    [row(fp)],
    [row(fp, { fileSystem: "RAW" })],
    [row(fp)],
    [row(fp)],
  ]);
  const device = await waitForFormattedDevice("D:\\", SIZE);
  assert.equal(device.fingerprint, fp);
  assert.equal(state.calls, 4);
});
