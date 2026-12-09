const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

// Loads the compiled handler with the backend replaced. `postReply` answers
// POST /ftp/upload-scripts; `jobStates` is the sequence of states GET /ftp/jobs
// shows for the queued job (one per poll).
function createScriptsHandler({ postReply, jobStates = [], jobError = "" }) {
  const handlers = new Map();
  const reports = [];
  const events = [];
  let polls = 0;
  const mocks = {
    "../services/settingsService": {
      getConfiguredXboxIP: () => "192.168.18.177",
      getConfiguredFtpUser: () => "xboxftp",
      getConfiguredFtpPassword: () => "xboxftp",
      getConfiguredFtpScriptsPath: () => "/Hdd1/Aurora/User/Scripts/Utility/GODSend",
      getConfiguredServerPort: () => 8097,
    },
    "../infrastructure/serverLog": { appendAppEvent: (...args) => events.push(args) },
    "../infrastructure/fileSystem": { getAuroraScriptsPath: () => "C:\\app\\aurora-scripts" },
    "../app/window": { getMainWindow: () => null },
    "../services/auroraPathHelper": {},
    "../services/auroraLibraryService": {},
    "../infrastructure/telemetry": { reportError: (...args) => reports.push(args) },
    "../infrastructure/backendHttp": {
      backendPost: async () => postReply(),
      backendGet: async (url) => {
        assert.equal(url, "/ftp/jobs");
        const state = jobStates[Math.min(polls++, jobStates.length - 1)];
        const jobs = state ? [{ id: 7, state, error: state === "Error" ? jobError : undefined }] : [];
        return JSON.stringify({ ok: true, jobs });
      },
    },
  };
  const filename = path.resolve(__dirname, "../../ipc/xboxFtpHandlers.js");
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const realRequire = loaded.require.bind(loaded);
  loaded.require = (id) => Object.hasOwn(mocks, id) ? mocks[id] : realRequire(id);
  loaded._compile(fs.readFileSync(filename, "utf8"), filename);
  loaded.exports.register({ handle: (name, handler) => handlers.set(name, handler) });
  return {
    upload: () => handlers.get("xbox:ftp-scripts")(null, {}),
    reports,
    events,
    polls: () => polls,
  };
}

test("xbox:ftp-scripts so diz sucesso depois que o job de envio termina Ready", async () => {
  const h = createScriptsHandler({
    postReply: () => ({ ok: true, id: 7 }),
    jobStates: ["Processing", "Ready"],
  });
  const r = await h.upload();
  assert.equal(r.ok, true);
  assert.equal(r.remotePath, "/Hdd1/Aurora/User/Scripts/Utility/GODSend");
  assert.equal(h.polls(), 2);
  assert.equal(h.reports.length, 0);
});

test("xbox:ftp-scripts devolve o motivo e reporta quando o job falha depois de aceito", async () => {
  const h = createScriptsHandler({
    postReply: () => ({ ok: true, id: 7 }),
    jobStates: ["Error"],
    jobError: "upload state.lua: 530 Login incorrect",
  });
  const r = await h.upload();
  assert.equal(r.ok, false);
  assert.match(r.error, /recusou o usuário ou a senha/);
  assert.equal(h.reports.length, 1);
  const [component, file, method, message] = h.reports[0];
  assert.equal(component, "electron-main");
  assert.equal(file, "xboxFtpHandlers.ts");
  assert.equal(method, "xbox:ftp-scripts");
  assert.match(message, /530 Login incorrect/);
  assert.doesNotMatch(message, /192\.168\.18\.177/);
  assert.match(h.events.at(-1)[1], /upload scripts failed.*530 Login incorrect/);
});

test("xbox:ftp-scripts falha quando o job some da lista em vez de supor sucesso", async () => {
  const h = createScriptsHandler({ postReply: () => ({ ok: true, id: 7 }), jobStates: [null] });
  const r = await h.upload();
  assert.equal(r.ok, false);
  assert.match(h.reports[0][3], /missing/);
});

test("xbox:ftp-scripts devolve o motivo e reporta quando o backend nao responde", async () => {
  const h = createScriptsHandler({
    postReply: () => { throw new Error("ECONNREFUSED ao contatar o servidor local em http://127.0.0.1:8097/ftp/upload-scripts"); },
  });
  const r = await h.upload();
  assert.equal(r.ok, false);
  assert.match(r.error, /terminando de iniciar/);
  assert.equal(h.polls(), 0);
  assert.equal(h.reports.length, 1);
  assert.match(h.reports[0][3], /ECONNREFUSED/);
});
