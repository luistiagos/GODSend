const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const TELEMETRY = path.resolve(__dirname, "../../infrastructure/telemetry.js");

function loadTelemetry({ enabled = true, endpoint = "https://telemetry.invalid/logErr", installId } = {}) {
  const loaded = new Module(TELEMETRY, module);
  loaded.filename = TELEMETRY;
  loaded.paths = Module._nodeModulePaths(path.dirname(TELEMETRY));
  const realRequire = loaded.require.bind(loaded);
  loaded.require = (id) => {
    if (id === "electron") return { app: {} };
    if (id === "../services/settingsService") {
      const mod = {
        getConfiguredErrorReporting: () => enabled,
        getConfiguredErrorReportingEndpoint: () => endpoint,
      };
      if (installId !== undefined) {
        mod.getOrCreateInstallId = () => installId;
      }
      return mod;
    }
    if (id === "./serverLog") {
      return {
        getLogInfo: () => ({ currentLogFile: "" }),
        getAppVersion: () => "2.12.161",
      };
    }
    return realRequire(id);
  };
  loaded._compile(fs.readFileSync(TELEMETRY, "utf8"), TELEMETRY);
  return loaded.exports;
}

test("reportErrorWithResult retorna true quando POST responde 200 com os logs completos", async (t) => {
  const calls = [];
  const originalFetch = global.fetch;
  global.fetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200 };
  };
  t.after(() => { global.fetch = originalFetch; });

  const { reportErrorWithResult } = loadTelemetry();
  const ok = await reportErrorWithResult(
    "badavatar-console-crash",
    "services/fixedBadAvatarPreparationService.ts",
    "reportConsoleCrashesOnConnectedDevice",
    "crashlog.txt encontrado",
    "",
    ["===== crashlog.txt =====\n0xC0000005"],
    { timeoutMs: 15_000, allowGetFallback: false, skipSessionDedup: true },
  );

  assert.equal(ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, "POST");
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.project, "xbox-360-companion/badavatar-console-crash");
  assert.equal(body.method, "reportConsoleCrashesOnConnectedDevice");
  assert.deepEqual(body.logs, ["===== crashlog.txt =====\n0xC0000005"]);
});

test("reportErrorWithResult com allowGetFallback=false retorna false em 500/offline sem cair no GET sem logs", async (t) => {
  const calls = [];
  const originalFetch = global.fetch;
  global.fetch = async (url, init) => {
    calls.push({ url, method: init?.method });
    if (calls.length === 1) return { ok: false, status: 503 };
    throw new Error("ECONNREFUSED");
  };
  t.after(() => { global.fetch = originalFetch; });

  const { reportErrorWithResult } = loadTelemetry();

  const first = await reportErrorWithResult(
    "badavatar-console-crash",
    "file.ts",
    "reportConsoleCrashesOnConnectedDevice",
    "falha",
    "",
    ["dump"],
    { allowGetFallback: false },
  );
  assert.equal(first, false);
  assert.deepEqual(calls.map((c) => c.method), ["POST"]);

  // A falha nao envenena seenErrors: uma segunda tentativa ainda tenta POST.
  const second = await reportErrorWithResult(
    "badavatar-console-crash",
    "file.ts",
    "reportConsoleCrashesOnConnectedDevice",
    "falha",
    "",
    ["dump"],
    { allowGetFallback: false },
  );
  assert.equal(second, false);
  assert.deepEqual(calls.map((c) => c.method), ["POST", "POST"]);
});

test("reportErrorWithResult libera seenErrors na falha e entrega quando a rede volta", async (t) => {
  let online = false;
  const calls = [];
  const originalFetch = global.fetch;
  global.fetch = async (url, init) => {
    calls.push(init?.method);
    if (!online) throw new Error("ENOTFOUND");
    return { ok: true, status: 200 };
  };
  t.after(() => { global.fetch = originalFetch; });

  const { reportErrorWithResult } = loadTelemetry();

  assert.equal(
    await reportErrorWithResult("badavatar-console-crash", "f.ts", "m", "mesmo dump", "", ["x"], { allowGetFallback: false }),
    false,
  );
  online = true;
  assert.equal(
    await reportErrorWithResult("badavatar-console-crash", "f.ts", "m", "mesmo dump", "", ["x"], { allowGetFallback: false }),
    true,
  );
  assert.deepEqual(calls, ["POST", "POST"]);
});

test("reportErrorWithResult retorna false sem chamar rede quando errorReporting esta desligado", async (t) => {
  let called = 0;
  const originalFetch = global.fetch;
  global.fetch = async () => {
    called += 1;
    return { ok: true, status: 200 };
  };
  t.after(() => { global.fetch = originalFetch; });

  const { reportErrorWithResult } = loadTelemetry({ enabled: false });
  const ok = await reportErrorWithResult("badavatar-console-crash", "f.ts", "m", "dump", "", ["x"]);
  assert.equal(ok, false);
  assert.equal(called, 0);
});

test("reportErrorWithResult sempre limpa o timer do AbortController mesmo quando fetch rejeita imediatamente", async (t) => {
  const created = [];
  const cleared = [];
  const origSetTimeout = global.setTimeout;
  const origClearTimeout = global.clearTimeout;
  const originalFetch = global.fetch;

  global.setTimeout = (...args) => {
    const handle = origSetTimeout(...args);
    created.push(handle);
    return handle;
  };
  global.clearTimeout = (handle) => {
    cleared.push(handle);
    return origClearTimeout(handle);
  };
  global.fetch = async () => {
    throw new Error("ECONNREFUSED");
  };
  t.after(() => {
    global.setTimeout = origSetTimeout;
    global.clearTimeout = origClearTimeout;
    global.fetch = originalFetch;
  });

  const { reportErrorWithResult } = loadTelemetry();
  const ok = await reportErrorWithResult(
    "badavatar-console-crash",
    "f.ts",
    "m",
    "dump",
    "",
    ["x"],
    { timeoutMs: 15_000, allowGetFallback: false },
  );

  assert.equal(ok, false);
  assert.equal(created.length, 1);
  assert.deepEqual(cleared, created);
});

test("buildPayload inclui identificador anonimo de instalacao em screen sem alterar logs", async (t) => {
  const calls = [];
  const originalFetch = global.fetch;
  global.fetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200 };
  };
  t.after(() => { global.fetch = originalFetch; });

  const { reportErrorWithResult } = loadTelemetry({ installId: "a1b2c3d4e5f60718" });
  const ok = await reportErrorWithResult(
    "electron-main",
    "infrastructure/transactionalWritePlan.ts",
    "buildTransactionalWritePlan",
    "entries[601] mudou de conteúdo depois do staging.",
    "",
    ["trace"],
    { allowGetFallback: false },
  );

  assert.equal(ok, true);
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.screen, "install:a1b2c3d4e5f60718");
  assert.deepEqual(body.logs, ["trace"]);
});
