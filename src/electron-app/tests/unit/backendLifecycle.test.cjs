const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const readiness = require("../../infrastructure/backendReadiness.js");
const { createBeforeQuitHandler } = require("../../app/quitLifecycle.js");

function loadBackendClientHarness({
  exeExists = true,
  rootExists = true,
  storagePath = "",
  configuredPort = 8080,
  spawnImpl = null,
  dialog = undefined,
} = {}) {
  const spawned = [];
  const spawnCalls = [];
  const appEvents = [];
  const reports = [];
  const output = [];
  let port = configuredPort;

  const defaultFakeChildFactory = () => {
    const proc = new EventEmitter();
    proc.pid = 2000 + spawned.length + 1;
    proc.stdout = new EventEmitter();
    proc.stderr = new EventEmitter();
    proc.kill = (sig) => {
      proc.killedWith = sig || "SIGTERM";
      proc.killed = true;
      return true;
    };
    spawned.push(proc);
    return proc;
  };

  const mocks = {
    electron: { BrowserWindow: { getAllWindows: () => [] }, ...(dialog ? { dialog } : {}) },
    child_process: {
      spawn: (cmd, args, opts) => {
        spawnCalls.push({ cmd, args, opts });
        if (spawnImpl) return spawnImpl(cmd, args, opts, defaultFakeChildFactory);
        return defaultFakeChildFactory();
      },
    },
    fs: {
      existsSync: (p) => (p === "C:\\fake\\runtime" ? rootExists : exeExists),
    },
    "../infrastructure/fileSystem": {
      getGodsendExePath: () => "C:\\fake\\godsend-backend.exe",
      prepareWritableRuntime: () => "C:\\fake\\runtime",
    },
    "../infrastructure/serverLog": {
      appendBackendSessionStart: () => {},
      appendBackendSessionEnd: () => {},
      appendBackendStdout: () => {},
      appendBackendStderr: () => {},
      appendAppLine: (line) => output.push(line),
      appendAppEvent: (cat, msg) => appEvents.push({ cat, msg }),
      getPrimaryIPv4: () => "127.0.0.1",
      getAppVersion: () => "2.12.130",
      getLogInfo: () => ({ logsDirectory: "C:\\fake\\logs" }),
    },
    "./settingsService": {
      getConfiguredStoragePath: () => storagePath,
      getConfiguredTransferFolder: () => "",
      getDefaultTransferFolder: () => "C:\\fake\\Transfer",
      getEffectiveTorrentTempPath: () => "C:\\fake\\Temp\\torrent-dl",
      getConfiguredServerPort: () => port,
      writeConfig: (partial) => {
        if (partial && partial.serverPort) port = partial.serverPort;
      },
      buildGodsendEnv: () => ({}),
    },
    "./iaCookie": { normalizeIACookiePair: (k, v) => `${k}=${v}` },
    "../infrastructure/telemetry": { reportError: (...args) => reports.push(args) },
    "../infrastructure/backendReadiness": readiness,
  };

  const filename = path.resolve(__dirname, "../../services/backendClient.js");
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const realRequire = loaded.require.bind(loaded);
  loaded.require = (id) => (Object.hasOwn(mocks, id) ? mocks[id] : realRequire(id));
  loaded._compile(fs.readFileSync(filename, "utf8"), filename);
  return { client: loaded.exports, spawned, spawnCalls, appEvents, reports, output };
}

test("pasta de armazenamento ausente: nao chama spawn, diz qual pasta e reporta sem caminho", (t) => {
  t.after(() => readiness.markBackendStopped());
  const { client, spawnCalls, reports, output } = loadBackendClientHarness({
    rootExists: false,
    storagePath: "C:\\fake\\runtime",
  });
  client.startGodsendSafely();

  assert.equal(spawnCalls.length, 0);
  assert.equal(client.getProcess(), null);
  assert.equal(readiness.isBackendStarting(), false);
  const err = output.find((l) => l.startsWith("[ERROR]"));
  assert.ok(err && err.includes("C:\\fake\\runtime") && err.includes("Usar padrão"), err);
  assert.equal(reports.length, 1);
  assert.match(reports[0][3], /storage folder missing \(drive=/);
  assert.ok(!reports[0][3].includes("fake"), "mensagem da telemetria nao leva caminho");
});

test("pasta padrao ausente: a mensagem manda escolher outra pasta, nao 'Usar padrão'", (t) => {
  t.after(() => readiness.markBackendStopped());
  const { client, spawnCalls, output } = loadBackendClientHarness({ rootExists: false });
  client.startGodsendSafely();

  assert.equal(spawnCalls.length, 0);
  const err = output.find((l) => l.startsWith("[ERROR]"));
  assert.ok(err && err.includes("Procurar") && !err.includes("Usar padrão"), err);
});

test("erro do processo no spawn vai para a telemetria com code e flags, sem caminho", (t) => {
  t.after(() => readiness.markBackendStopped());
  const { client, spawned, reports } = loadBackendClientHarness();
  client.startGodsendSafely();
  const e = new Error("spawn C:\\fake\\godsend-backend.exe ENOENT");
  e.code = "ENOENT";
  spawned[0].emit("error", e);

  assert.equal(reports.length, 1);
  assert.equal(reports[0][3], "backend process error ENOENT (exeExists=true rootExists=true)");
});

test("before-quit aguarda stopAndWait antes de re-disparar app.quit quando backend esta rodando", async () => {
  let quitting = false;
  let backendAlive = true;
  let stopSyncCalls = 0;
  let stopAndWaitCalls = 0;
  let retriggerCalls = 0;
  const logs = [];
  let resolveStop;

  const handler = createBeforeQuitHandler({
    setIsQuitting: (v) => { quitting = v; },
    hasRunningBackend: () => backendAlive,
    stopSync: () => { stopSyncCalls++; },
    stopAndWait: () => {
      stopAndWaitCalls++;
      return new Promise((r) => { resolveStop = r; });
    },
    retriggerQuit: () => { retriggerCalls++; },
    logEvent: (cat, msg) => logs.push(`${cat}:${msg}`),
  });

  // First pass (Quit from tray): must prevent default and wait for backend stop.
  let prevented1 = false;
  handler({ preventDefault: () => { prevented1 = true; } });
  assert.equal(quitting, true);
  assert.equal(prevented1, true);
  assert.equal(stopAndWaitCalls, 1);
  assert.equal(retriggerCalls, 0);

  // Duplicate before-quit while still stopping: prevented, no duplicate stopAndWait.
  let preventedDup = false;
  handler({ preventDefault: () => { preventedDup = true; } });
  assert.equal(preventedDup, true);
  assert.equal(stopAndWaitCalls, 1);

  // Backend finishes stopping: retriggerQuit fires.
  backendAlive = false;
  resolveStop();
  await new Promise((r) => setImmediate(r));
  assert.equal(retriggerCalls, 1);

  // Second pass triggered by app.quit(): proceeds without preventDefault.
  let prevented2 = false;
  handler({ preventDefault: () => { prevented2 = true; } });
  assert.equal(prevented2, false);
  assert.equal(stopSyncCalls, 1);
  assert.ok(logs.some((l) => l.includes("waiting for backend stop")));
});

test("before-quit sai direto sem preventDefault quando nao ha backend ativo", () => {
  let stopSyncCalls = 0;
  let stopAndWaitCalls = 0;
  const handler = createBeforeQuitHandler({
    setIsQuitting: () => {},
    hasRunningBackend: () => false,
    stopSync: () => { stopSyncCalls++; },
    stopAndWait: async () => { stopAndWaitCalls++; },
    retriggerQuit: () => {},
    logEvent: () => {},
  });
  let prevented = false;
  handler({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, false);
  assert.equal(stopSyncCalls, 1);
  assert.equal(stopAndWaitCalls, 0);
});

test("stopGodsendAndWait aguarda fechamento do processo antes de resolver", { timeout: 5000 }, async (t) => {
  t.after(() => readiness.markBackendStopped());
  const { client, spawned } = loadBackendClientHarness();
  client.startGodsendSafely();
  assert.equal(spawned.length, 1);

  let resolved = false;
  const stopPromise = client.stopGodsendAndWait({ graceMs: 1000, killTimeoutMs: 1000 }).then(() => {
    resolved = true;
  });

  await new Promise((r) => setTimeout(r, 80));
  assert.equal(spawned[0].killed, true);
  assert.equal(resolved, false, "nao pode resolver enquanto o processo ainda nao fechou");

  spawned[0].emit("close", 0, "SIGTERM");
  await stopPromise;
  assert.equal(resolved, true);
  assert.equal(client.getProcess(), null);
});

test("stopGodsendAndWait força taskkill /F /T /PID quando processo ignora kill inicial", { timeout: 5000 }, async (t) => {
  t.after(() => readiness.markBackendStopped());
  let killerProc = null;
  const { client, spawned, spawnCalls } = loadBackendClientHarness({
    spawnImpl: (cmd, args, opts, makeFake) => {
      if (String(cmd).toLowerCase().includes("taskkill")) {
        killerProc = makeFake();
        setTimeout(() => {
          killerProc.emit("close", 0, null);
          spawned[0].emit("close", 1, null);
        }, 30);
        return killerProc;
      }
      return makeFake();
    },
  });

  client.startGodsendSafely();
  const targetPid = spawned[0].pid;

  await client.stopGodsendAndWait({ graceMs: 60, killTimeoutMs: 1000 });
  assert.equal(client.getProcess(), null);

  if (process.platform === "win32") {
    const taskkillCall = spawnCalls.find((c) => String(c.cmd).toLowerCase().includes("taskkill"));
    assert.ok(taskkillCall, "deve chamar taskkill no Windows quando o processo nao sai na graca");
    assert.deepEqual(taskkillCall.args, ["/F", "/T", "/PID", String(targetPid)]);
  } else {
    assert.equal(spawned[0].killedWith, "SIGKILL");
  }
});

test("stopGodsendAndWait mata processo real em execucao antes de retornar", { timeout: 5000 }, async (t) => {
  t.after(() => readiness.markBackendStopped());
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-stop-real-"));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const mocks = {
    electron: { BrowserWindow: { getAllWindows: () => [] } },
    "../infrastructure/fileSystem": {
      getGodsendExePath: () => process.execPath,
      prepareWritableRuntime: () => tmpDir,
    },
    "../infrastructure/serverLog": {
      appendBackendSessionStart: () => {},
      appendBackendSessionEnd: () => {},
      appendBackendStdout: () => {},
      appendBackendStderr: () => {},
      appendAppLine: () => {},
      appendAppEvent: () => {},
      getPrimaryIPv4: () => "127.0.0.1",
      getAppVersion: () => "2.12.130",
      getLogInfo: () => ({ logsDirectory: tmpDir }),
    },
    "./settingsService": {
      getConfiguredTransferFolder: () => "",
      getDefaultTransferFolder: () => tmpDir,
      getEffectiveTorrentTempPath: () => tmpDir,
      getConfiguredServerPort: () => 8080,
      writeConfig: () => {},
      buildGodsendEnv: () => ({ ...process.env }),
    },
    "./iaCookie": { normalizeIACookiePair: (k, v) => `${k}=${v}` },
    "../infrastructure/telemetry": { reportError: () => {} },
    "../infrastructure/backendReadiness": readiness,
    child_process: {
      spawn: (_exe, _args, opts) =>
        spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], opts),
    },
  };

  const filename = path.resolve(__dirname, "../../services/backendClient.js");
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const realRequire = loaded.require.bind(loaded);
  loaded.require = (id) => (Object.hasOwn(mocks, id) ? mocks[id] : realRequire(id));
  loaded._compile(fs.readFileSync(filename, "utf8"), filename);
  const client = loaded.exports;

  client.startGodsendSafely();
  const proc = client.getProcess();
  assert.ok(proc && proc.pid);
  const pid = proc.pid;

  await client.stopGodsendAndWait({ graceMs: 500, killTimeoutMs: 2000 });
  assert.equal(client.getProcess(), null);
  assert.throws(() => process.kill(pid, 0), "processo antigo nao pode continuar vivo apos stopGodsendAndWait");
});

test("reabertura imediata retenta brevemente se GODSEND_HOME ainda estiver travado pelo backend saindo", { timeout: 8000 }, async (t) => {
  t.after(() => readiness.markBackendStopped());
  const { client, spawned } = loadBackendClientHarness();

  client.startGodsendSafely();
  assert.equal(spawned.length, 1);
  assert.equal(readiness.isBackendStarting(), true);

  // First attempt fails with home lock conflict from exiting previous backend.
  spawned[0].stdout.emit(
    "data",
    Buffer.from("[FATAL] Setup failed: data directory C:\\fake\\runtime is locked by another instance of godsend (pid 11072)\n")
  );
  spawned[0].emit("close", 1, null);

  // Readiness gate must remain closed while retry timer is pending.
  assert.equal(readiness.isBackendStarting(), true);

  // Wait for retry (~800 ms).
  await new Promise((r) => setTimeout(r, 1000));
  assert.equal(spawned.length, 2, "deve tentar subir o backend novamente apos liberacao do lock");
  assert.equal(readiness.isBackendStarting(), true);

  // Second attempt succeeds and opens the port.
  spawned[1].stdout.emit("data", Buffer.from("[INFO] GODSEND_LISTEN_PORT=8080\n"));
  assert.equal(readiness.isBackendStarting(), false);

  await client.stopGodsendAndWait({ graceMs: 100, killTimeoutMs: 100 });
});

// Queda depois de abrir a porta
// ([[electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]]).
// Timers falsos: a nova subida espera 2 s.
const CRASH_RESTART_DELAY_MS = 2000;

function listen(proc) {
  proc.stdout.emit("data", Buffer.from("[INFO] GODSEND_LISTEN_PORT=8080\n"));
}

function crashEvents(appEvents) {
  return appEvents.filter((e) => /crash restarts exhausted/.test(e.msg));
}

test("queda depois de abrir a porta: relata com memoria e o fatal error, segura o gate e sobe de novo", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => readiness.markBackendStopped());
  const { client, spawned, reports, appEvents, output } = loadBackendClientHarness();

  client.startGodsendSafely();
  listen(spawned[0]);
  const stderrLines = [
    "queue: job Jimakuban started",
    "runtime: VirtualAlloc of 8192 bytes failed with errno=1455",
    "fatal error: out of memory",
    "",
    "runtime stack:",
  ];
  for (let i = 0; i < 50; i++) stderrLines.push(`goroutine ${i} [running]:`);
  spawned[0].stderr.emit("data", Buffer.from(stderrLines.join("\n") + "\n"));
  spawned[0].emit("close", 2, null);

  assert.equal(reports.length, 1);
  assert.equal(reports[0][3], "backend exited unexpectedly after listening (code=2 signal=none)");
  assert.ok(!reports[0][3].includes("fake"), "mensagem da telemetria nao leva caminho");
  const extra = reports[0][5];
  assert.equal(extra.length, 2);
  assert.match(extra[0], /^mem total=\d+MB free=\d+MB$/);
  assert.match(extra[1], /^runtime: VirtualAlloc of 8192 bytes failed with errno=1455\nfatal error: out of memory\n/);
  assert.ok(extra[1].split("\n").length <= 30, "trecho limitado a ~30 linhas");
  assert.ok(!extra[1].includes("queue: job"), "o trecho comeca na causa");

  assert.equal(readiness.isBackendStarting(), true, "gate fechado enquanto espera a nova subida");
  assert.ok(output.some((l) => /parou sozinho e está sendo religado/.test(l)));
  assert.ok(appEvents.some((e) => e.msg === "unexpected exit code=2 signal=none; restarting (1/3)"));
  assert.equal(spawned.length, 1, "a nova subida espera o atraso");

  t.mock.timers.tick(CRASH_RESTART_DELAY_MS);
  assert.equal(spawned.length, 2);
  assert.equal(readiness.isBackendStarting(), true);
  listen(spawned[1]);
  assert.equal(readiness.isBackendStarting(), false);
});

test("queda sem fatal error: o relato leva as ultimas linhas do stderr", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => readiness.markBackendStopped());
  const { client, spawned, reports } = loadBackendClientHarness();

  client.startGodsendSafely();
  listen(spawned[0]);
  const lines = [];
  for (let i = 0; i < 40; i++) lines.push(`linha ${i}`);
  spawned[0].stderr.emit("data", Buffer.from(lines.join("\n") + "\n"));
  spawned[0].emit("close", 1, null);

  assert.equal(reports.length, 1);
  assert.equal(reports[0][5].length, 2);
  assert.equal(reports[0][5][1], lines.slice(-30).join("\n"));
});

test("parada pedida depois de abrir a porta nao religa nem relata", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => readiness.markBackendStopped());
  const { client, spawned, reports } = loadBackendClientHarness();

  client.startGodsendSafely();
  listen(spawned[0]);
  const stopPromise = client.stopGodsendAndWait();
  assert.equal(spawned[0].killed, true);
  spawned[0].emit("close", 1, null);
  await stopPromise;

  t.mock.timers.tick(CRASH_RESTART_DELAY_MS * 5);
  assert.equal(spawned.length, 1);
  assert.equal(reports.length, 0);
  assert.equal(readiness.isBackendStarting(), false);
});

test("stopGodsend durante a espera da nova subida cancela a subida", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => readiness.markBackendStopped());
  const { client, spawned } = loadBackendClientHarness();

  client.startGodsendSafely();
  listen(spawned[0]);
  spawned[0].emit("close", 2, null);
  assert.equal(readiness.isBackendStarting(), true);

  client.stopGodsend();
  t.mock.timers.tick(CRASH_RESTART_DELAY_MS * 5);
  assert.equal(spawned.length, 1);
  assert.equal(readiness.isBackendStarting(), false);
});

test("quatro quedas seguidas: 3 novas subidas e a 4a encerra a serie", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => readiness.markBackendStopped());
  const { client, spawned, appEvents } = loadBackendClientHarness();

  client.startGodsendSafely();
  for (let i = 0; i < 4; i++) {
    assert.equal(spawned.length, i + 1);
    listen(spawned[i]);
    spawned[i].emit("close", 2, null);
    t.mock.timers.tick(CRASH_RESTART_DELAY_MS);
  }

  assert.equal(spawned.length, 4);
  assert.equal(readiness.isBackendStarting(), false);
  assert.equal(client.getProcess(), null);
  assert.equal(crashEvents(appEvents).length, 1);
  t.mock.timers.tick(CRASH_RESTART_DELAY_MS * 5);
  assert.equal(spawned.length, 4);
});

test("nova subida que fecha sem abrir a porta encerra a serie", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => readiness.markBackendStopped());
  const { client, spawned, appEvents } = loadBackendClientHarness();

  client.startGodsendSafely();
  listen(spawned[0]);
  spawned[0].emit("close", 2, null);
  t.mock.timers.tick(CRASH_RESTART_DELAY_MS);
  assert.equal(spawned.length, 2);

  spawned[1].emit("close", 2, null);
  t.mock.timers.tick(CRASH_RESTART_DELAY_MS * 5);
  assert.equal(spawned.length, 2);
  assert.equal(readiness.isBackendStarting(), false);
  assert.equal(crashEvents(appEvents).length, 1);
});

test("falha de subida fora de uma serie de quedas continua como antes", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => readiness.markBackendStopped());
  const { client, spawned, reports, appEvents } = loadBackendClientHarness();

  client.startGodsendSafely();
  spawned[0].emit("close", 1, null);
  t.mock.timers.tick(CRASH_RESTART_DELAY_MS * 5);
  assert.equal(spawned.length, 1);
  assert.equal(reports.length, 0);
  assert.equal(crashEvents(appEvents).length, 0);
  assert.equal(readiness.isBackendStarting(), false);
});

// Aviso ao cliente quando as novas subidas acabam
// ([[electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]]).
function fakeDialog() {
  const calls = [];
  return {
    calls,
    dialog: {
      showMessageBox: (...args) => {
        calls.push(args[args.length - 1]);
        return Promise.resolve({ response: 0 });
      },
    },
  };
}

function assertGaveUpWarning(calls, output) {
  assert.equal(calls.length, 1, "um aviso por serie");
  assert.match(calls[0].message, /parou várias vezes/);
  assert.match(calls[0].message, /abra o Xbox 360 Companion de novo/);
  assert.deepEqual(calls[0].buttons, ["OK"]);
  const errors = output.filter((l) => l.startsWith("[ERROR] "));
  assert.equal(errors.length, 1);
  assert.equal(errors[0], `[ERROR] ${calls[0].message}`);
}

test("aviso: quatro quedas seguidas abrem o dialogo uma vez e a linha [ERROR] na Home", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => readiness.markBackendStopped());
  const d = fakeDialog();
  const { client, spawned, output } = loadBackendClientHarness({ dialog: d.dialog });

  client.startGodsendSafely();
  for (let i = 0; i < 4; i++) {
    listen(spawned[i]);
    spawned[i].emit("close", 2, null);
    t.mock.timers.tick(CRASH_RESTART_DELAY_MS);
  }
  t.mock.timers.tick(CRASH_RESTART_DELAY_MS * 5);

  assert.equal(spawned.length, 4);
  assertGaveUpWarning(d.calls, output);
});

test("aviso: uma queda que religa nao abre dialogo", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => readiness.markBackendStopped());
  const d = fakeDialog();
  const { client, spawned, output } = loadBackendClientHarness({ dialog: d.dialog });

  client.startGodsendSafely();
  listen(spawned[0]);
  spawned[0].emit("close", 2, null);
  t.mock.timers.tick(CRASH_RESTART_DELAY_MS);
  listen(spawned[1]);

  assert.equal(spawned.length, 2);
  assert.equal(d.calls.length, 0);
  assert.equal(output.filter((l) => l.startsWith("[ERROR] ")).length, 0);
});

test("aviso: nova subida que fecha sem abrir a porta abre o dialogo uma vez", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => readiness.markBackendStopped());
  const d = fakeDialog();
  const { client, spawned, output } = loadBackendClientHarness({ dialog: d.dialog });

  client.startGodsendSafely();
  listen(spawned[0]);
  spawned[0].emit("close", 2, null);
  t.mock.timers.tick(CRASH_RESTART_DELAY_MS);
  spawned[1].emit("close", 2, null);
  t.mock.timers.tick(CRASH_RESTART_DELAY_MS * 5);

  assertGaveUpWarning(d.calls, output);
});

test("aviso: sem dialog no electron nada lanca e a linha [ERROR] sai", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => readiness.markBackendStopped());
  const { client, spawned, output } = loadBackendClientHarness();

  client.startGodsendSafely();
  listen(spawned[0]);
  spawned[0].emit("close", 2, null);
  t.mock.timers.tick(CRASH_RESTART_DELAY_MS);
  assert.doesNotThrow(() => spawned[1].emit("close", 2, null));

  const errors = output.filter((l) => l.startsWith("[ERROR] "));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /parou várias vezes/);
});

test("aviso: dialogo que rejeita ou lanca nao derruba o close", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => readiness.markBackendStopped());
  const { client, spawned, appEvents } = loadBackendClientHarness({
    dialog: { showMessageBox: () => { throw new Error("boom"); } },
  });

  client.startGodsendSafely();
  listen(spawned[0]);
  spawned[0].emit("close", 2, null);
  t.mock.timers.tick(CRASH_RESTART_DELAY_MS);
  assert.doesNotThrow(() => spawned[1].emit("close", 2, null));
  assert.equal(readiness.isBackendStarting(), false);
  assert.ok(appEvents.some((e) => e.msg === "crash warning dialog failed: boom"));
});

test("aviso: parada pedida nao abre dialogo", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => readiness.markBackendStopped());
  const d = fakeDialog();
  const { client, spawned, output } = loadBackendClientHarness({ dialog: d.dialog });

  client.startGodsendSafely();
  listen(spawned[0]);
  const stopPromise = client.stopGodsendAndWait();
  spawned[0].emit("close", 1, null);
  await stopPromise;
  t.mock.timers.tick(CRASH_RESTART_DELAY_MS * 5);

  assert.equal(d.calls.length, 0);
  assert.equal(output.filter((l) => l.startsWith("[ERROR] ")).length, 0);
});
