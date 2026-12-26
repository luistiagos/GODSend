const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");

const SETTINGS_SERVICE = path.resolve(__dirname, "../../services/settingsService.js");

function loadSettingsService(userDataDir) {
  const loaded = new Module(SETTINGS_SERVICE, module);
  loaded.filename = SETTINGS_SERVICE;
  loaded.paths = Module._nodeModulePaths(path.dirname(SETTINGS_SERVICE));
  const realRequire = loaded.require.bind(loaded);
  loaded.require = (id) => {
    if (id === "electron") {
      return {
        app: {
          getPath: (name) => {
            if (name === "userData") return userDataDir;
            return userDataDir;
          },
        },
      };
    }
    return realRequire(id);
  };
  loaded._compile(fs.readFileSync(SETTINGS_SERVICE, "utf8"), SETTINGS_SERVICE);
  return loaded.exports;
}

test("getOrCreateInstallId gera ID anonimo de 16 hex, persiste em config.json e propaga via GODSEND_INSTALL_ID", (t) => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-settings-test-"));
  const writableRoot = path.join(userDataDir, "runtime");
  fs.mkdirSync(writableRoot, { recursive: true });
  t.after(() => fs.rmSync(userDataDir, { recursive: true, force: true }));

  const svc = loadSettingsService(userDataDir);
  const first = svc.getOrCreateInstallId();
  assert.match(first, /^[a-f0-9]{16}$/);

  const persisted = JSON.parse(fs.readFileSync(path.join(userDataDir, "config.json"), "utf8"));
  assert.equal(persisted.installId, first);

  // Recarregar o módulo deve devolver exatamente o mesmo ID persistido.
  const svcReloaded = loadSettingsService(userDataDir);
  assert.equal(svcReloaded.getOrCreateInstallId(), first);

  const env = svcReloaded.buildGodsendEnv(writableRoot);
  assert.equal(env.GODSEND_INSTALL_ID, first);
});

test("getOrCreateInstallId normaliza ID em maiusculas e substitui valor corrompido no config.json", (t) => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-settings-norm-"));
  t.after(() => fs.rmSync(userDataDir, { recursive: true, force: true }));

  fs.writeFileSync(
    path.join(userDataDir, "config.json"),
    JSON.stringify({ installId: "  ABCDEF0123456789  " }),
    "utf8",
  );
  const svc = loadSettingsService(userDataDir);
  assert.equal(svc.getOrCreateInstallId(), "abcdef0123456789");

  fs.writeFileSync(
    path.join(userDataDir, "config.json"),
    JSON.stringify({ installId: "not-a-valid-id" }),
    "utf8",
  );
  const regenerated = loadSettingsService(userDataDir).getOrCreateInstallId();
  assert.match(regenerated, /^[a-f0-9]{16}$/);
  assert.notEqual(regenerated, "not-a-valid-id");
});
