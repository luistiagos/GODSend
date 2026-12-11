const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

// [[renderer-configuracoes-mostra-versao-instalada-fixa-v2-12-39_2026-12-10T15-07]]
function createUpdateHandlers(appVersion) {
  const handlers = new Map();
  const mocks = {
    electron: { app: { getVersion: () => appVersion }, shell: {} },
    "../services/autoUpdateService": {},
    "../services/settingsService": { getConfiguredAutoCheckUpdates: () => true, writeConfig: () => {} },
    "../app/window": { getWebContentsForPush: () => null },
    "../infrastructure/serverLog": { appendAppEvent: () => {} },
    "../infrastructure/userFriendlyError": { formatErrorForUser: (e) => String(e) },
  };
  const filename = path.resolve(__dirname, "../../ipc/updateHandlers.js");
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const realRequire = loaded.require.bind(loaded);
  loaded.require = (id) => Object.hasOwn(mocks, id) ? mocks[id] : realRequire(id);
  loaded._compile(fs.readFileSync(filename, "utf8"), filename);
  loaded.exports.register({ handle: (name, handler) => handlers.set(name, handler) });
  return (channel, arg) => {
    assert.ok(handlers.has(channel), `canal ${channel} nao registrado`);
    return handlers.get(channel)(null, arg);
  };
}

test("update:get-current-version devolve a versao de app.getVersion()", async () => {
  const invoke = createUpdateHandlers("9.8.7");
  assert.deepEqual(await invoke("update:get-current-version"), { ok: true, version: "9.8.7" });
});

test("SettingsPage.tsx nao escreve numero de versao fixo", () => {
  const src = fs.readFileSync(path.resolve(__dirname, "../../renderer/components/SettingsPage.tsx"), "utf8");
  assert.doesNotMatch(src, /2\.12\.\d+/);
});
