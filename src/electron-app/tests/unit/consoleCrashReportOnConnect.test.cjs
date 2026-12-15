const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");

// Bug badavatar-crashlog-do-console-so-e-coletado-no-proximo-preparo_2026-12-14T13-00: o crashlog.txt
// do console so era lido num novo preparo; o cliente do chamado #254 ligou o HD no PC, abriu "Jogos
// Instalados", e o dump nunca chegou a telemetria.

const SERVICE = path.resolve(__dirname, "../../services/fixedBadAvatarPreparationService.js");
const SCANNER = path.resolve(__dirname, "../../services/localGameScannerService.js");
const PAYLOAD = path.resolve(__dirname, "../../assets/badavatar-1.3");
const LOG_DIR = "Aurora/Data/Logs";

function loadWithMocks(filename, mocks) {
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const realRequire = loaded.require.bind(loaded);
  loaded.require = (id) => (Object.hasOwn(mocks, id) ? mocks[id] : realRequire(id));
  loaded._compile(fs.readFileSync(filename, "utf8"), filename);
  return loaded.exports;
}

/** Uma instancia nova do servico e o aplicativo reaberto; o que ja foi enviado fica em userData. */
function openApp(userData) {
  const reports = [];
  const events = [];
  const service = loadWithMocks(SERVICE, {
    electron: { app: { getPath: (name) => (name === "userData" ? userData : "") } },
    "../infrastructure/telemetry": { reportError: (...args) => reports.push(args) },
    "../infrastructure/serverLog": { appendAppEvent: (...args) => events.push(args) },
  });
  return { service, reports, events };
}

function tempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), `companion-${prefix}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 75 }));
  return dir;
}

function write(root, relativePath, contents, modifiedAtMs = 1_700_000_000_000) {
  const target = path.join(root, ...relativePath.split("/"));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
  fs.utimesSync(target, modifiedAtMs / 1000, modifiedAtMs / 1000);
}

/** Dispositivo com o marcador que so este aplicativo grava ao preparar. */
function preparedDevice(t) {
  const root = tempDir(t, "device");
  write(root, ".xbox-downloader/ready-to-play-v4.marker", "x");
  return root;
}

test("o crashlog.txt vai uma vez so: nem a varredura seguinte nem o app reaberto o reenviam", async (t) => {
  const userData = tempDir(t, "userdata");
  const root = preparedDevice(t);
  write(root, "crashlog.txt", "0xC0000005 em 0x80086134");
  write(root, `${LOG_DIR}/debug.log`, "boot do Aurora\n");

  const first = openApp(userData);
  assert.equal(await first.service.reportConsoleCrashesOnConnectedDevice(root), 1);
  assert.equal(first.reports.length, 1);
  const [component, file, method, message, , logs] = first.reports[0];
  assert.equal(component, "badavatar-console-crash");
  assert.equal(file, "services/fixedBadAvatarPreparationService.ts");
  assert.equal(method, "reportConsoleCrashesOnConnectedDevice");
  assert.match(message, /1 registro\(s\) de falha do console/);
  assert.match(message, /crashlog\.txt \(24 bytes/);
  // O fim do debug.log vai junto como contexto, mas nao e o que conta.
  assert.ok(logs.includes("===== crashlog.txt =====\n0xC0000005 em 0x80086134"));
  assert.ok(logs.includes(`===== ${LOG_DIR}/debug.log =====\nboot do Aurora\n`));
  assert.match(first.events.map(([, line]) => line).join("\n"), /Dispositivo ligado ao PC .* trouxe registros de falha/);

  assert.equal(await first.service.reportConsoleCrashesOnConnectedDevice(root), 0);
  assert.equal(first.reports.length, 1);

  const reopened = openApp(userData);
  assert.equal(await reopened.service.reportConsoleCrashesOnConnectedDevice(root), 0);
  assert.equal(reopened.reports.length, 0);

  // Outra queda: o DashLaunch reescreve o dump.
  write(root, "crashlog.txt", "0xC0000005 em 0x82001234 (outra queda)", 1_700_000_900_000);
  assert.equal(await reopened.service.reportConsoleCrashesOnConnectedDevice(root), 1);
  assert.equal(reopened.reports.length, 1);
});

test("o dump do Aurora tambem conta como falha", async (t) => {
  const root = preparedDevice(t);
  write(root, `${LOG_DIR}/20261027010203.crash.log`, "ScnProfileDVD");
  write(root, `${LOG_DIR}/20261027010203.crash.log.callstack`, "48 quadros");

  const app = openApp(tempDir(t, "userdata"));

  assert.equal(await app.service.reportConsoleCrashesOnConnectedDevice(root), 2);
  assert.equal(app.reports.length, 1);
});

test("debug.log sozinho muda a cada boot e nao e falha: nada vai para a telemetria", async (t) => {
  const userData = tempDir(t, "userdata");
  const root = preparedDevice(t);
  write(root, `${LOG_DIR}/debug.log`, "boot\n");
  write(root, `${LOG_DIR}/debug.log.last`, "boot anterior\n");

  const app = openApp(userData);

  assert.equal(await app.service.reportConsoleCrashesOnConnectedDevice(root), 0);
  assert.deepEqual(app.reports, []);
  assert.deepEqual(fs.readdirSync(userData), []);
});

test("dispositivo que este aplicativo nao preparou nao e lido", async (t) => {
  const root = tempDir(t, "device");
  write(root, "crashlog.txt", "log de outra origem");

  const app = openApp(tempDir(t, "userdata"));

  assert.equal(await app.service.reportConsoleCrashesOnConnectedDevice(root), 0);
  assert.deepEqual(app.reports, []);
});

test("copia do pacote ainda identica ao manifesto nao vira falha do cliente", { skip: !fs.existsSync(PAYLOAD) && "sem o pacote badavatar-1.3 nesta arvore" }, async (t) => {
  const root = preparedDevice(t);
  const bundled = `${LOG_DIR}/20250916014053.crash.log`;
  write(root, bundled, fs.readFileSync(path.join(PAYLOAD, ...bundled.split("/"))));

  const app = openApp(tempDir(t, "userdata"));

  assert.equal(await app.service.reportConsoleCrashesOnConnectedDevice(root), 0);
  assert.deepEqual(app.reports, []);
});

test("o preparo grava o que enviou: a varredura nao reenvia o crashlog.txt que ficou no pendrive", {
  skip: (process.platform !== "win32" && "o preparo so roda no Windows") ||
    (!fs.existsSync(PAYLOAD) && "sem o pacote badavatar-1.3 nesta arvore"),
}, async (t) => {
  const usbDevices = require("../../infrastructure/windowsUsbDeviceService.js");
  const root = preparedDevice(t);
  write(root, "crashlog.txt", "0xC0000005");
  // NTFS para o preparo parar logo depois da coleta, antes de qualquer gravacao.
  t.mock.method(usbDevices, "requireSafeWindowsUsbTarget", async () => ({
    rootPath: root,
    fingerprint: "a".repeat(64),
    fileSystem: "NTFS",
    safety: { allowed: true, codes: [], reasons: [] },
  }));
  const app = openApp(tempDir(t, "userdata"));

  await assert.rejects(
    () => app.service.prepareFixedBadAvatarDevice(
      { driveRoot: root, expectedDeviceFingerprint: "a".repeat(64), formatDrive: false, requirementsAccepted: true },
      () => {},
    ),
    /FAT32/,
  );
  assert.equal(app.reports.length, 1);
  assert.equal(app.reports[0][2], "prepareFixedBadAvatarDevice");

  assert.equal(await app.service.reportConsoleCrashesOnConnectedDevice(root), 0);
  assert.equal(app.reports.length, 1);
});

test("a varredura de jogos instalados pede a coleta para cada pendrive/HD USB", async (t) => {
  const root = tempDir(t, "device");
  const collected = [];
  const { scanUsbAndLocalGames } = loadWithMocks(SCANNER, {
    "./badAvatarUsbService": { listFat32UsbDrives: async () => [{ rootPath: root, label: "BADAVATAR" }] },
    "./fixedBadAvatarPreparationService": {
      reportConsoleCrashesOnConnectedDevice: async (driveRoot) => {
        collected.push(driveRoot);
        return 0;
      },
    },
    "./settingsService": { readConfig: () => ({}) },
    "./auroraLibraryService": { xboxBuildGameNameMap: () => new Map() },
    "../infrastructure/serverLog": { appendAppEvent: () => {} },
  });
  // Sem isso o passo 2 varre as unidades D:..Z: reais desta maquina.
  const platform = Object.getOwnPropertyDescriptor(process, "platform");
  Object.defineProperty(process, "platform", { ...platform, value: "linux" });
  t.after(() => Object.defineProperty(process, "platform", platform));

  await scanUsbAndLocalGames(true);

  assert.deepEqual(collected, [root]);
});
