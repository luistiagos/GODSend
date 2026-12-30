const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const childProcess = require("node:child_process");

// [[electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28]]
function createBadAvatarHandlers(prepare, options = {}) {
  const handlers = new Map();
  const events = [];
  const reports = [];
  const reportsWithResult = [];
  const active = [];
  const pushed = [];
  const mocks = {
    electron: { app: { getPath: () => "" } },
    "../infrastructure/fat32Format": { resolveFat32FormatExe: () => null },
    "../services/badAvatarUsbService": {
      setUsbPreparationActive: (value) => active.push(value),
      ...options.usbService,
    },
    "../app/window": {
      getWebContentsForPush: () => ({ isDestroyed: () => false, send: (...args) => pushed.push(args) }),
    },
    "../services/preparationReadinessService": { inspectTrustedManifestReadiness: () => ({ ready: false }) },
    "../services/preparationPreviewService": {},
    "../services/fixedBadAvatarPreparationService": {
      prepareFixedBadAvatarDevice: prepare,
      inspectFixedPayloadReadiness: () => ({ ready: true }),
    },
    "../infrastructure/serverLog": { appendAppEvent: (...args) => events.push(args) },
    "../infrastructure/telemetry": {
      reportError: (...args) => reports.push(args),
      reportErrorWithResult: async (...args) => {
        reportsWithResult.push(args);
        return options.diagDeliveryResult ?? true;
      },
    },
    "../infrastructure/windowsSystemExecutables": {
      describeWindowsExecutableEnvironment: () => "ps=ok; arch=x64",
    },
  };
  const filename = path.resolve(__dirname, "../../ipc/badAvatarHandlers.js");
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const realRequire = loaded.require.bind(loaded);
  loaded.require = (id) => Object.hasOwn(mocks, id) ? mocks[id] : realRequire(id);
  loaded._compile(fs.readFileSync(filename, "utf8"), filename);
  loaded.exports.register({ handle: (name, handler) => handlers.set(name, handler) });
  return {
    prepare: (request) => handlers.get("tools:badavatar-prepare")(null, request),
    sendDiagnostics: (payload) => handlers.get("tools:send-support-diagnostics")(null, payload),
    readiness: () => handlers.get("tools:badavatar-is-admin")(null),
    events,
    reports,
    reportsWithResult,
    active,
    pushed,
  };
}

const baseRequest = {
  driveRoot: "D:\\",
  expectedDeviceFingerprint: "a".repeat(64),
  formatDrive: true,
  requirementsAccepted: true,
};

test("tools:badavatar-prepare reports a failure with mode, drive and last progress phase", async () => {
  const error = new Error("UNKNOWN: unknown error, mkdir 'D:/.xbox-downloader/transactions'");
  const h = createBadAvatarHandlers(async (_request, onProgress) => {
    onProgress({ status: "Gravando…", percent: 40, detail: "3/10" });
    throw error;
  });
  const result = await h.prepare(baseRequest);
  assert.equal(result.ok, false);
  assert.match(result.error, /pendrive ou HD \(D:\)/);
  assert.ok(!result.error.includes("UNKNOWN:"));
  assert.ok(!result.error.includes(".xbox-downloader"));
  assert.equal(h.pushed.length, 1);
  assert.equal(h.reports.length, 1);
  const [component, file, method, message, extra, logs, terminal] = h.reports[0];
  assert.equal(component, "electron-main");
  assert.equal(file, "badAvatarHandlers.ts");
  assert.equal(method, "tools:badavatar-prepare");
  assert.equal(message, error.message);
  assert.equal(extra, "");
  assert.equal(terminal, false);
  assert.match(logs[0], /modo=badavatar; formatar=true; unidade=D:\\; fase=Gravando… \(40%, 3\/10\)/);
  assert.ok(logs.includes(error.stack));
  assert.ok(!logs.join("\n").includes(baseRequest.expectedDeviceFingerprint));
  assert.equal(h.events.length, 1);
  assert.equal(h.events[0][0], "BADAVATAR");
  assert.ok(h.events[0][1].startsWith("falha no preparo: "));
  assert.ok(h.events[0][1].includes(logs[0]));
  assert.ok(h.events[0][1].includes(error.message));
  assert.deepEqual(h.active, [true, false]);
});

test("tools:badavatar-prepare reports RGH failures before any progress", async () => {
  const h = createBadAvatarHandlers(async () => {
    throw new Error("Atualize a lista e selecione novamente o pendrive ou HD.");
  });
  const result = await h.prepare({ ...baseRequest, isRghOnly: true, formatDrive: false });
  assert.equal(result.ok, false);
  assert.equal(h.reports.length, 1);
  assert.match(h.reports[0][5][0], /modo=rgh; formatar=false; unidade=D:\\; fase=antes do primeiro progresso/);
});

test("tools:badavatar-prepare does not report the 'already in progress' refusal", async () => {
  let finish;
  const h = createBadAvatarHandlers(() => new Promise((resolve) => { finish = resolve; }));
  const first = h.prepare(baseRequest);
  const second = await h.prepare(baseRequest);
  assert.deepEqual(second, { ok: false, error: "Já existe uma preparação em andamento." });
  assert.equal(h.reports.length, 0);
  assert.equal(h.events.length, 0);
  finish({ done: true });
  assert.deepEqual(await first, { ok: true, result: { done: true } });
  assert.deepEqual(h.active, [true, false]);
});

test("tools:badavatar-prepare does not report a successful preparation", async () => {
  const h = createBadAvatarHandlers(async (_request, onProgress) => {
    onProgress({ status: "Concluído", percent: 100 });
    return { ok: true };
  });
  assert.deepEqual(await h.prepare(baseRequest), { ok: true, result: { ok: true } });
  assert.equal(h.reports.length, 0);
  assert.equal(h.events.length, 0);
  assert.deepEqual(h.active, [true, false]);
});

// [[electron-main-preparo-com-formatar-antes-falha-em-dispositivo-mudou-desde-a-selecao-logo-depois-de-formatar_2026-12-04T20-09]] (T3)
test("tools:badavatar-prepare: falha depois da formatacao diz que o pendrive foi apagado e nao esta pronto", async () => {
  const { markErasedByFormat } = require("../../infrastructure/badAvatarPrepareError.js");
  const raw = "O dispositivo mudou desde a seleção. Atualize a lista e selecione novamente antes de continuar.";
  const erased = createBadAvatarHandlers(async () => {
    throw markErasedByFormat(new Error(raw));
  });
  const result = await erased.prepare(baseRequest);
  assert.equal(result.ok, false);
  assert.match(result.error, /^A formatação já apagou o seu pendrive ou HD \(D:\).*ainda não está pronto para o Xbox 360\. /);
  // A orientacao de sempre continua depois do aviso.
  assert.match(result.error, /mudou desde que esta tela foi aberta/);

  const intact = createBadAvatarHandlers(async () => {
    throw new Error(raw);
  });
  const control = await intact.prepare(baseRequest);
  assert.ok(!control.error.includes("apagou"));
  assert.match(control.error, /^O dispositivo conectado mudou/);
});

test("tools:send-support-diagnostics envia sem GET fallback, aplica cooldown e trata falha offline", async () => {
  const okH = createBadAvatarHandlers(async () => ({}), { diagDeliveryResult: true });
  const first = await okH.sendDiagnostics({ area: "badavatar-usb", driveRoot: "E:\\", summary: "preparo=concluido" });
  assert.equal(first.ok, true);
  assert.match(first.message, /sucesso/i);
  assert.equal(okH.reportsWithResult.length, 1);
  assert.equal(okH.reportsWithResult[0][0], "support-diagnostics");
  assert.equal(okH.reportsWithResult[0][6].allowGetFallback, false);
  assert.equal(okH.reportsWithResult[0][6].skipSessionDedup, true);

  // Cooldown imediato bloqueia envio duplicado
  const second = await okH.sendDiagnostics({ area: "badavatar-usb", driveRoot: "E:\\" });
  assert.equal(second.ok, false);
  assert.match(second.error, /Aguarde/);

  // Falha de envio (offline) retorna mensagem amigavel e nao ativa cooldown
  const failH = createBadAvatarHandlers(async () => ({}), { diagDeliveryResult: false });
  const failed = await failH.sendDiagnostics({ area: "badavatar-usb", driveRoot: "E:\\" });
  assert.equal(failed.ok, false);
  assert.match(failed.error, /internet/i);
});

// [[electron-main-programa-negado-pelo-windows-derruba-lista-ejecao-e-botao-de-preparar_2026-12-30T00-05]]
// A tela so libera o botao com esta resposta; sem ela dizia que o preparo "nao esta disponivel nesta versao".
test("tools:badavatar-is-admin: Windows nega abrir o net.exe e o preparo continua liberado", {
  skip: process.platform !== "win32",
}, async (t) => {
  const denied = [];
  t.mock.method(childProcess, "spawn", (exe) => {
    denied.push(path.win32.basename(exe));
    throw Object.assign(new Error("spawn EPERM"), { code: "EPERM" });
  });
  const { formatRequiresElevation, isBadAvatarPreparationEnabled, isRunningAsAdmin } =
    require("../../services/badAvatarUsbService.js");
  const h = createBadAvatarHandlers(async () => {}, {
    usbService: { formatRequiresElevation, isBadAvatarPreparationEnabled, isRunningAsAdmin },
  });

  const answer = await h.readiness();
  assert.deepEqual(denied, ["net.exe"]);
  assert.equal(answer.isAdmin, false);
  assert.equal(answer.preparationEnabled, true);
});
