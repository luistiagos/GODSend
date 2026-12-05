const assert = require("node:assert/strict");
const test = require("node:test");

const usbDevices = require("../../infrastructure/windowsUsbDeviceService.js");
const { describeVolumeIdentity } = require("../../infrastructure/deviceSafetyPolicy.js");
const { waitForFormattedDevice } = require("../../services/fixedBadAvatarPreparationService.js");

// Bug electron-main-preparo-com-formatar-antes-falha-em-dispositivo-mudou-desde-a-selecao-logo-depois-
// de-formatar: a primeira leitura depois de formatar foi aceita com o volume ainda remontando, e a
// conferencia de 20% leu outro fingerprint para o mesmo pendrive.
const SIZE = 62_913_511_424;
// O que o ENUMERATE_REMOVABLE_SCRIPT recebe do `mountvol <raiz> /L` quando ele falha: o erro vai para o stdout.
const MOUNTVOL_ERROR = "O sistema nao pode encontrar o arquivo especificado.";

function row(fingerprint, overrides = {}) {
  return {
    rootPath: "D:\\",
    fingerprint,
    volumeGuid: `\\\\?\\Volume{${fingerprint.charCodeAt(0).toString(16).padStart(8, "0")}-0000-0000-0000-000000000000}\\`,
    label: "BADAVATAR",
    fileSystem: "FAT32",
    sizeBytes: SIZE,
    partitionSizeBytes: SIZE,
    diskNumber: -1,
    safety: { allowed: true, codes: [], reasons: [] },
    ...overrides,
  };
}

const fp = (char) => char.repeat(64);

/** Cada chamada da enumeracao devolve a proxima leitura; uma leitura `Error` e lancada. */
function enumerateInSequence(t, readings) {
  const state = { calls: 0 };
  t.mock.method(usbDevices, "enumerateSafeWindowsUsbDevices", async () => {
    const reading = readings[Math.min(state.calls, readings.length - 1)];
    state.calls++;
    if (reading instanceof Error) throw reading;
    return reading;
  });
  return state;
}

/** Roda a espera com os 500 ms entre leituras num relogio falso. */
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

test("waitForFormattedDevice: nao aceita a primeira leitura; devolve quando duas seguidas concordam", async (t) => {
  const state = enumerateInSequence(t, [[row(fp("a"))], [row(fp("b"))], [row(fp("b"))]]);
  const { value } = await settle(t, waitForFormattedDevice("D:\\", SIZE));
  assert.equal(value.fingerprint, fp("b"));
  assert.equal(state.calls, 3);
});

test("waitForFormattedDevice: leitura reprovada no meio nao apaga a anterior de mesmo fingerprint", async (t) => {
  const state = enumerateInSequence(t, [[row(fp("c"))], [row(fp("c"), { fileSystem: "RAW" })], [row(fp("c"))]]);
  const { value } = await settle(t, waitForFormattedDevice("D:\\", SIZE));
  assert.equal(value.fingerprint, fp("c"));
  assert.equal(state.calls, 3);
});

test("waitForFormattedDevice: com GUID antes de formatar, o erro do mountvol repetido nao conta como assentado", async (t) => {
  const failing = row(fp("e"), { volumeGuid: MOUNTVOL_ERROR });
  const state = enumerateInSequence(t, [[failing], [failing], [row(fp("f"))], [row(fp("f"))]]);
  const { value } = await settle(t, waitForFormattedDevice("D:\\", SIZE, true));
  assert.equal(value.fingerprint, fp("f"));
  assert.equal(state.calls, 4);
});

test("waitForFormattedDevice: sem GUID antes de formatar, a maquina em que o mountvol nunca responde segue preparando", async (t) => {
  const failing = row(fp("e"), { volumeGuid: MOUNTVOL_ERROR });
  const state = enumerateInSequence(t, [[failing], [failing]]);
  const { value } = await settle(t, waitForFormattedDevice("D:\\", SIZE, false));
  assert.equal(value.fingerprint, fp("e"));
  assert.equal(state.calls, 2);
});

test("waitForFormattedDevice: pendrive que so volta na ultima tentativa ganha a leitura que o confirma", async (t) => {
  const missing = new Error("O Windows ainda nao listou o pendrive.");
  const readings = Array.from({ length: 19 }, () => missing);
  readings.push([row(fp("g"))], [row(fp("g"))]);
  const state = enumerateInSequence(t, readings);
  const { value } = await settle(t, waitForFormattedDevice("D:\\", SIZE));
  assert.equal(value.fingerprint, fp("g"));
  assert.equal(state.calls, 21);
});

test("waitForFormattedDevice: identidade que nunca assenta lanca o erro da ultima falha real, nao um generico", async (t) => {
  const real = new Error("O dispositivo voltou a aparecer, mas ainda nao esta em FAT32.");
  const readings = [real];
  for (let i = 0; i < 25; i++) readings.push([row(i % 2 ? fp("h") : fp("i"))]);
  const state = enumerateInSequence(t, readings);
  const { error } = await settle(t, waitForFormattedDevice("D:\\", SIZE));
  assert.equal(error, real);
  assert.equal(state.calls, 21);
});

test("describeVolumeIdentity: o log vai para a telemetria sem rotulo nem GUID cru", () => {
  const fallback = row(fp("j"), { label: "JOAO SILVA", volumeGuid: "removable|D:\\|62913511424|JOAO SILVA" });
  const line = describeVolumeIdentity(fallback);
  assert.match(line, /guid=fallback/);
  assert.doesNotMatch(line, /JOAO/);

  const real = row(fp("k"));
  assert.match(describeVolumeIdentity(real), /guid=volume/);
  assert.doesNotMatch(describeVolumeIdentity(real), /Volume\{/);
  assert.match(describeVolumeIdentity(row(fp("l"), { volumeGuid: MOUNTVOL_ERROR })), /guid=erro/);
});
