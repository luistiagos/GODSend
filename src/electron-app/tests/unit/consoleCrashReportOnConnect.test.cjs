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
function openApp(userData, { reportErrorWithResult } = {}) {
  const reports = [];
  const events = [];
  const telemetryMock = {
    reportError: (...args) => reports.push(args),
    reportErrorWithResult: reportErrorWithResult
      ? async (...args) => {
          reports.push(args);
          return reportErrorWithResult(...args);
        }
      : async (...args) => {
          reports.push(args);
          return true;
        },
  };
  const service = loadWithMocks(SERVICE, {
    electron: { app: { getPath: (name) => (name === "userData" ? userData : "") } },
    "../infrastructure/telemetry": telemetryMock,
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

test("o passo 2 de fallback do scanner tambem coleta crashlog.txt em drive com pasta Xbox nao listado no passo 1", async (t) => {
  const usbRoot = "E:\\";
  const fallbackXboxRoot = "F:\\";
  const fallbackPlainRoot = "G:\\";
  const existingDirs = new Set([
    usbRoot.toLowerCase(),
    fallbackXboxRoot.toLowerCase(),
    path.join(fallbackXboxRoot, "Aurora").toLowerCase(),
    fallbackPlainRoot.toLowerCase(),
  ]);
  const fakeDirStat = { isDirectory: () => true, isFile: () => false, size: 0 };
  const fakeFs = {
    existsSync: () => false,
    promises: {
      stat: async (target) => {
        const key = String(target).toLowerCase();
        if (existingDirs.has(key)) return fakeDirStat;
        const err = new Error(`ENOENT: ${target}`);
        err.code = "ENOENT";
        throw err;
      },
      readdir: async () => [],
    },
  };
  const collected = [];
  const { scanUsbAndLocalGames } = loadWithMocks(SCANNER, {
    fs: fakeFs,
    "./badAvatarUsbService": { listFat32UsbDrives: async () => [{ rootPath: usbRoot, label: "BADAVATAR" }] },
    "./fixedBadAvatarPreparationService": {
      reportConsoleCrashesOnConnectedDevice: async (driveRoot) => {
        collected.push(driveRoot);
        return 0;
      },
    },
    "./settingsService": { readConfig: () => ({}) },
    "./auroraLibraryService": { xboxBuildGameNameMap: () => new Map() },
    "../infrastructure/serverLog": { appendAppEvent: () => {} },
    // Usa o fs de verdade: sem isto apagaria o DashLaunch de um pendrive ligado neste computador em E: ou F:.
    "../infrastructure/bundledDashLaunch": { removeBundledDashLaunch: async () => [] },
  });
  const platform = Object.getOwnPropertyDescriptor(process, "platform");
  Object.defineProperty(process, "platform", { ...platform, value: "win32" });
  t.after(() => Object.defineProperty(process, "platform", platform));

  await scanUsbAndLocalGames(true);

  assert.deepEqual(collected, [usbRoot, fallbackXboxRoot]);
});

test("falha de entrega (offline/timeout/5xx) nao grava console-crash-reports.json, aplica backoff sem spam de log e reenvia quando a rede volta", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const userData = tempDir(t, "userdata");
  const root = preparedDevice(t);
  write(root, "crashlog.txt", "0xC0000005 offline");

  let online = false;
  const app = openApp(userData, {
    reportErrorWithResult: async (_component, _file, _method, _msg, _url, _logs, options) => {
      assert.equal(options.allowGetFallback, false);
      assert.equal(options.skipSessionDedup, true);
      assert.ok(options.timeoutMs >= 15_000);
      return online;
    },
  });

  // Offline: tenta enviar, falha, nao grava registro em disco.
  assert.equal(await app.service.reportConsoleCrashesOnConnectedDevice(root), 0);
  assert.equal(app.reports.length, 1);
  assert.deepEqual(fs.readdirSync(userData), []);
  const eventsAfterFirstFailure = app.events.length;
  assert.match(app.events.map(([, line]) => line).join("\n"), /não foi confirmado/);

  // Dentro do backoff de 60 s: nao martela a telemetria nem gera spam no log.
  t.mock.timers.tick(21_000);
  assert.equal(await app.service.reportConsoleCrashesOnConnectedDevice(root), 0);
  assert.equal(app.reports.length, 1);
  assert.equal(app.events.length, eventsAfterFirstFailure);

  // Volta a rede e vence o backoff: reenvia com sucesso e agora persiste para nao repetir.
  online = true;
  t.mock.timers.tick(60_000);
  assert.equal(await app.service.reportConsoleCrashesOnConnectedDevice(root), 1);
  assert.equal(app.reports.length, 2);
  assert.ok(fs.existsSync(path.join(userData, "console-crash-reports.json")));
  assert.match(app.events.map(([, line]) => line).join("\n"), /enviados com sucesso após nova tentativa/);

  // Proxima varredura e app reaberto nao reenviam.
  assert.equal(await app.service.reportConsoleCrashesOnConnectedDevice(root), 0);
  assert.equal(app.reports.length, 2);

  const reopened = openApp(userData);
  assert.equal(await reopened.service.reportConsoleCrashesOnConnectedDevice(root), 0);
  assert.equal(reopened.reports.length, 0);
});

test("um novo crashlog.txt durante o backoff fura a espera e tenta enviar imediatamente", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const userData = tempDir(t, "userdata");
  const root = preparedDevice(t);
  write(root, "crashlog.txt", "0xC0000005 queda 1", 1_700_000_000_000);

  let online = false;
  const app = openApp(userData, {
    reportErrorWithResult: async () => online,
  });

  assert.equal(await app.service.reportConsoleCrashesOnConnectedDevice(root), 0);
  assert.equal(app.reports.length, 1);

  // Nova queda sobrescreve o crashlog.txt apenas 5 s depois (dentro do backoff de 60 s).
  online = true;
  t.mock.timers.tick(5_000);
  write(root, "crashlog.txt", "0xC0000005 queda 2 (nova)", 1_700_000_500_000);
  assert.equal(await app.service.reportConsoleCrashesOnConnectedDevice(root), 1);
  assert.equal(app.reports.length, 2);
});

test("registros ilegiveis em dispositivo ligado sao registrados uma unica vez no log sem lancar", async (t) => {
  const userData = tempDir(t, "userdata");
  const root = preparedDevice(t);
  const events = [];
  const service = loadWithMocks(SERVICE, {
    electron: { app: { getPath: (name) => (name === "userData" ? userData : "") } },
    "../infrastructure/telemetry": { reportError: () => {}, reportErrorWithResult: async () => true },
    "../infrastructure/serverLog": { appendAppEvent: (...args) => events.push(args) },
    "../infrastructure/consoleCrashArtifacts": {
      collectConsoleCrashArtifacts: async () => ({
        artifacts: [],
        bundledCopiesSkipped: 0,
        unreadable: ["crashlog.txt"],
      }),
      describeConsoleCrashArtifacts: () => "",
      isConsoleCrashRecord: () => false,
    },
  });

  assert.equal(await service.reportConsoleCrashesOnConnectedDevice(root), 0);
  assert.equal(await service.reportConsoleCrashesOnConnectedDevice(root), 0);
  const unreadableLogs = events.filter(([, line]) => /Registros ilegíveis no dispositivo ligado/.test(line));
  assert.equal(unreadableLogs.length, 1);
});

test("chamadas concorrentes para o mesmo dispositivo compartilham a coleta em voo e enviam uma unica vez", async (t) => {
  const userData = tempDir(t, "userdata");
  const root = preparedDevice(t);
  write(root, "crashlog.txt", "0xC0000005 concorrente");

  let releaseSend;
  const sendGate = new Promise((resolve) => { releaseSend = resolve; });
  const app = openApp(userData, {
    reportErrorWithResult: async () => {
      await sendGate;
      return true;
    },
  });

  const p1 = app.service.reportConsoleCrashesOnConnectedDevice(root);
  const p2 = app.service.reportConsoleCrashesOnConnectedDevice(root);
  releaseSend();
  const [r1, r2] = await Promise.all([p1, p2]);

  assert.equal(r1, 1);
  assert.equal(r2, 1);
  assert.equal(app.reports.length, 1);
});

test("browse:get-installed-games repassa { fresh: true } para scanUsbAndLocalGames", async () => {
  const BROWSE_HANDLERS = path.resolve(__dirname, "../../ipc/browseHandlers.js");
  const calls = [];
  const handlers = new Map();
  const mod = loadWithMocks(BROWSE_HANDLERS, {
    electron: {},
    "../services/settingsService": {
      getConfiguredXboxIP: () => "",
      getConfiguredServerPort: () => 8080,
      getConfiguredProviderPriority: () => [],
    },
    "../infrastructure/backendHttp": { backendGet: async () => "", backendGetWithStatus: async () => ({ status: 200, body: "" }) },
    "../infrastructure/backendFailure": { backendFailureReason: () => "", errorMessage: (e) => String(e) },
    "../infrastructure/userFriendlyError": { formatErrorForUser: (e) => String(e) },
    "../infrastructure/httpHelper": { fetchHttpImage: async () => null },
    "../infrastructure/serverLog": { appendAppEvent: () => {} },
    "../infrastructure/telemetry": { reportError: () => {} },
    "../services/coverArtService": {},
    "../services/localGameScannerService": {
      scanUsbAndLocalGames: async (forceRefresh) => {
        calls.push(forceRefresh);
        return [];
      },
    },
  });
  mod.register({ handle: (channel, fn) => handlers.set(channel, fn) });
  const handler = handlers.get("browse:get-installed-games");

  await handler({});
  await handler({}, { fresh: false });
  await handler({}, { fresh: true });

  assert.deepEqual(calls, [false, false, true]);
});
