const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const childProcess = require("node:child_process");

// Chamado #541 (bug electron-main-powershell-lento-...): o prazo adaptativo so aprende com sucesso.
// Num processo novo em que a primeira enumeracao ja passa de 12 s, nada nunca era medido e a lista
// ficava presa em 5/12/12 s.
const MODULE = require.resolve("../../infrastructure/windowsUsbDeviceService.js");
const { formatBadAvatarListErrorForUser } = require("../../infrastructure/badAvatarPrepareError.js");

/** O modulo guarda o historico de duracoes em memoria: cada teste comeca como um processo novo. */
function freshUsbDevices() {
  delete require.cache[MODULE];
  return require(MODULE);
}

const PENDRIVE_NATIVE = {
  RootPath: "E:\\",
  FileSystem: "FAT32",
  SizeBytes: 32_000_000_000,
  VolumeGuid: "\\\\?\\Volume{0b1c2d3e-0000-0000-0000-000000000001}\\",
  BusType: "USB",
  DriveType: "Removable",
};

/** Troca o powershell.exe por um node: a nativa responde apos `nativeDelay`; a fisica, nunca. */
function fakePowerShell(t, nativeDelay) {
  const realSpawn = childProcess.spawn;
  const started = [];
  t.mock.method(childProcess, "spawn", (_exe, args) => {
    const script = fs.readFileSync(args[args.indexOf("-File") + 1], "utf8");
    const kind = script.includes("[System.IO.DriveInfo]::GetDrives()") ? "nativa" : "fisica";
    started.push(kind);
    const body = kind === "nativa" && Number.isFinite(nativeDelay)
      ? `setTimeout(() => process.stdout.write(${JSON.stringify(JSON.stringify([PENDRIVE_NATIVE]))}), ${nativeDelay})`
      : "setInterval(() => {}, 60000)";
    return realSpawn(process.execPath, ["-e", body], { windowsHide: true });
  });
  t.mock.method(fs.promises, "statfs", async () => ({ bsize: 16_384, bavail: 1, blocks: 1 }));
  return started;
}

const winOnly = { skip: process.platform !== "win32", timeout: 90_000 };

test("processo novo: a nativa que passa de 12 s ainda lista o pendrive", winOnly, async (t) => {
  const usbDevices = freshUsbDevices();
  const started = fakePowerShell(t, 13_000);
  const devices = await usbDevices.enumerateSafeWindowsUsbDevices(false);
  assert.deepEqual(devices.map((d) => d.rootPath), ["E:\\"]);
  assert.deepEqual(started, ["nativa", "nativa"]);
});

test("tudo trava: o erro diz que o Windows nao respondeu, sem culpar a porta", winOnly, async (t) => {
  const usbDevices = freshUsbDevices();
  const started = fakePowerShell(t, Infinity);
  await assert.rejects(usbDevices.enumerateSafeWindowsUsbDevices(false), (error) => {
    assert.equal(error.code, "USB_ENUMERATION_TIMEOUT");
    assert.match(error.message, /^O Windows não respondeu/);
    assert.match(error.message, /Atualizar/);
    assert.doesNotMatch(error.message, /outra porta|está conectado/);
    // A tela recebe o texto inteiro, nao o generico de "outra porta USB".
    assert.equal(formatBadAvatarListErrorForUser(error), error.message);
    return true;
  });
  assert.deepEqual(started, ["nativa", "nativa", "fisica"]);
});
