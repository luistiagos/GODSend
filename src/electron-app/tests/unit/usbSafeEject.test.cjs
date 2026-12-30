const assert = require("node:assert/strict");
const test = require("node:test");
const http = require("node:http");
const { once } = require("node:events");
const childProcess = require("node:child_process");

const usbDevices = require("../../infrastructure/windowsUsbDeviceService.js");
const readiness = require("../../infrastructure/backendReadiness.js");
const settings = require("../../services/settingsService.js");
const fileSystem = require("../../infrastructure/fileSystem.js");
const { hasTechnicalErrorLeak } = require("../../infrastructure/userFriendlyError.js");

const winOnly = { skip: process.platform !== "win32", timeout: 20_000 };

async function startFakeBackend(t, handler) {
  const server = http.createServer(handler);
  t.after(() => new Promise((resolve) => {
    readiness.markBackendStopped();
    usbDevices.setNativeUsbCliEnabledForTests(null);
    server.close(resolve);
    server.closeAllConnections();
  }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  t.mock.method(settings, "getConfiguredServerPort", () => port);
  readiness.markBackendListening();
  return port;
}

function forbidPowerShellSpawn(t) {
  t.mock.method(childProcess, "spawn", (exe) => {
    throw new Error(`PowerShell nao deveria ter sido aberto (${exe})`);
  });
}

test("safelyEjectWindowsDrive usa Win32 PnP via backend HTTP com ZERO PowerShell (pendrive ou HD externo)", winOnly, async (t) => {
  forbidPowerShellSpawn(t);
  let receivedMethod = "";
  let receivedUrl = "";
  await startFakeBackend(t, (req, res) => {
    receivedMethod = req.method;
    receivedUrl = req.url;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      ok: true,
      rootPath: "E:\\",
      method: "win32-pnp",
      flushed: true,
      verifiedUnmounted: true,
      deviceInstanceId: "USB\\VID_152D&PID_0578\\MSFT300123456789ABCDEF",
    }));
  });

  const result = await usbDevices.safelyEjectWindowsDrive("E:\\");
  assert.equal(result.ok, true);
  assert.equal(receivedMethod, "POST");
  assert.match(receivedUrl, /^\/tools\/windows-usb-eject\?root=E%3A%5C$/i);
});

test("safelyEjectWindowsDrive informa veto em portugues leigo (sem vazamento tecnico) e nao cai para PowerShell", winOnly, async (t) => {
  forbidPowerShellSpawn(t);
  await startFakeBackend(t, (_req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      ok: false,
      rootPath: "E:\\",
      method: "win32-pnp",
      flushed: true,
      verifiedUnmounted: false,
      vetoed: true,
      vetoType: 3,
      vetoName: "C:\\Windows\\explorer.exe",
      error: "eject vetoed (WindowsApp: C:\\Windows\\explorer.exe)",
    }));
  });

  const result = await usbDevices.safelyEjectWindowsDrive("E:\\");
  assert.equal(result.ok, false);
  assert.ok(result.error && result.error.includes("(E:)"));
  assert.equal(hasTechnicalErrorLeak(result.error), false, `vazamento tecnico: ${result.error}`);
});

test("safelyEjectWindowsDrive recusa sucesso falso quando verifiedUnmounted e false", winOnly, async (t) => {
  forbidPowerShellSpawn(t);
  await startFakeBackend(t, (_req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      ok: true,
      rootPath: "E:\\",
      method: "win32-pnp",
      verifiedUnmounted: false,
    }));
  });

  const result = await usbDevices.safelyEjectWindowsDrive("E:\\");
  assert.equal(result.ok, false);
  assert.equal(hasTechnicalErrorLeak(result.error), false, `vazamento tecnico: ${result.error}`);
});

test("flushWindowsUsbVolume envia POST /tools/windows-usb-flush quando backend esta ativo", winOnly, async (t) => {
  let receivedUrl = "";
  await startFakeBackend(t, (req, res) => {
    receivedUrl = req.url;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, rootPath: "F:\\", flushed: true }));
  });

  const flushed = await usbDevices.flushWindowsUsbVolume("F:\\");
  assert.equal(flushed, true);
  assert.match(receivedUrl, /^\/tools\/windows-usb-flush\?root=F%3A%5C$/i);
});

test("buildPowerShellEjectFallbackScript reconhece verbos localizados (PT-BR Ejetar) e exige confirmacao de desmontagem", () => {
  const script = usbDevices.buildPowerShellEjectFallbackScript("E:\\");
  assert.doesNotMatch(script, /InvokeVerb\("E&ject"\)/, "nao pode mais usar InvokeVerb('E&ject') silencioso");
  assert.match(script, /Ejetar/, "precisa suportar verbo em portugues (Ejetar)");
  assert.match(script, /VERB_UNAVAILABLE/, "precisa falhar explicitamente quando o Shell nao tem verbo de ejecao (ex.: HD externo)");
  assert.match(script, /STILL_MOUNTED/, "precisa confirmar que o volume desmontou antes de responder OK");
});

test("fallback PowerShell de ejecao em unidade sem verbo de ejecao (ex.: C:) falha sem mentir OK", winOnly, async (t) => {
  readiness.markBackendStopped();
  usbDevices.setNativeUsbCliEnabledForTests(false);
  t.after(() => usbDevices.setNativeUsbCliEnabledForTests(null));

  const result = await usbDevices.safelyEjectWindowsDrive("C:\\");
  assert.equal(result.ok, false);
  assert.ok(result.error && result.error.includes("(C:)"));
  assert.equal(hasTechnicalErrorLeak(result.error), false, `vazamento tecnico: ${result.error}`);
});

// [[electron-main-programa-negado-pelo-windows-derruba-lista-ejecao-e-botao-de-preparar_2026-12-30T00-05]]
test("Windows nega abrir o programa do servidor: a ejecao usa o PowerShell", winOnly, async (t) => {
  readiness.markBackendStopped();
  usbDevices.setNativeUsbCliEnabledForTests(true);
  t.after(() => usbDevices.setNativeUsbCliEnabledForTests(null));
  t.mock.method(fileSystem, "getGodsendExePath", () => process.execPath);
  // EPERM nao chega ao callback: o execFile lanca na hora.
  t.mock.method(childProcess, "execFile", () => {
    throw Object.assign(new Error("spawn EPERM"), { code: "EPERM" });
  });
  const realSpawn = childProcess.spawn;
  t.mock.method(childProcess, "spawn", () =>
    realSpawn(process.execPath, ["-e", "process.stdout.write('OK')"], { windowsHide: true }));

  assert.deepEqual(await usbDevices.safelyEjectWindowsDrive("E:\\"), { ok: true });
});

test("safelyEjectWindowsDrive cai para PowerShell quando backend antigo devolve HTTP 404", winOnly, async (t) => {
  usbDevices.setNativeUsbCliEnabledForTests(false);
  await startFakeBackend(t, (_req, res) => {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("404 page not found");
  });

  const result = await usbDevices.safelyEjectWindowsDrive("C:\\");
  assert.equal(result.ok, false);
  assert.ok(result.error && result.error.includes("(C:)"));
  assert.equal(hasTechnicalErrorLeak(result.error), false, `vazamento tecnico: ${result.error}`);
});
