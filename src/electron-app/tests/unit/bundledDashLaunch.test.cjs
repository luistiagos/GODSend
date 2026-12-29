const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { BUNDLED_DASHLAUNCH_FILES, removeBundledDashLaunch } = require("../../infrastructure/bundledDashLaunch.js");
const { isDashLaunchInstallerPath } = require("../../scripts/update-fixed-payload.js");

const ASSETS = path.join(__dirname, "..", "..", "assets");
const index = JSON.parse(fs.readFileSync(path.join(ASSETS, "badavatar-package.json"), "utf8"));
const manifest = JSON.parse(fs.readFileSync(path.join(ASSETS, index.manifestFileName), "utf8"));

const INSTALLER = "apps/dash_launch_v3.21/Installer/default.xex";
const PACKAGE = "Content/0000000000000000/10102001/00007000/DashLaunch 3.21";
const entry = (name) => ({
  path: name,
  sizeBytes: Buffer.byteLength(name),
  sha256: crypto.createHash("sha256").update(name).digest("hex"),
});
const FILES = [entry(INSTALLER), entry(PACKAGE)];
const revalidate = async () => {};

function device(t, { badAvatar = true } = {}) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "companion-dashlaunch-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 75 }));
  if (badAvatar) write(root, "BadUpdatePayload/default.xex");
  write(root, INSTALLER);
  write(root, PACKAGE);
  return root;
}

function write(root, name, contents = name) {
  const target = path.join(root, ...name.split("/"));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
}

const has = (root, name) => fs.existsSync(path.join(root, ...name.split("/")));

test("o pacote ativo nao leva o instalador do DashLaunch, mas mantem o que abre a Aurora", () => {
  const paths = manifest.files.map((file) => file.path);
  assert.deepEqual(paths.filter(isDashLaunchInstallerPath), []);
  // Mesmo conteudo com outro nome tambem nao pode voltar.
  const known = new Set(BUNDLED_DASHLAUNCH_FILES.map((file) => file.sha256));
  assert.deepEqual(manifest.files.filter((file) => known.has(file.sha256)), []);
  for (const required of ["lhelper.xex", "BadUpdatePayload/default.xex", "Aurora/default.xex"]) {
    assert.ok(paths.includes(required), required);
  }
});

test("a lista cobre as duas copias distribuidas", () => {
  const paths = BUNDLED_DASHLAUNCH_FILES.map((file) => file.path);
  assert.equal(paths.length, 11);
  assert.ok(paths.includes(INSTALLER));
  assert.ok(paths.includes(PACKAGE));
  assert.ok(paths.every(isDashLaunchInstallerPath));
});

test("remove as duas copias e as pastas vazias, preservando jogos, saves e o desbloqueio", async (t) => {
  const root = device(t);
  const kept = [
    "lhelper.xex", "launch.ini", "BadUpdatePayload/default.xex", "Aurora/default.xex", "apps/Aurora/default.xex",
    "games/Halo 3/default.xex", "Content/0000000000000000/4D5307E6/00007000/ABC", "Content/E000/4D5307E6/00000001/save",
  ];
  for (const name of kept) write(root, name);

  assert.deepEqual(await removeBundledDashLaunch(root, revalidate, FILES), [INSTALLER, PACKAGE]);
  assert.equal(has(root, "apps/dash_launch_v3.21"), false);
  assert.equal(has(root, "Content/0000000000000000/10102001"), false);
  for (const name of kept) assert.ok(has(root, name), name);
  assert.deepEqual(await removeBundledDashLaunch(root, revalidate, FILES), []);
});

test("preserva um DashLaunch diferente do nosso e arquivos do usuario na mesma pasta", async (t) => {
  const root = device(t);
  write(root, INSTALLER, "x".repeat(Buffer.byteLength(INSTALLER)));
  write(root, "Content/0000000000000000/10102001/00007000/outro", "do usuario");
  assert.deepEqual(await removeBundledDashLaunch(root, revalidate, FILES), [PACKAGE]);
  assert.ok(has(root, INSTALLER));
  assert.ok(has(root, "Content/0000000000000000/10102001/00007000/outro"));
});

test("nao mexe em dispositivo sem BadAvatar (RGH)", async (t) => {
  const root = device(t, { badAvatar: false });
  assert.deepEqual(await removeBundledDashLaunch(root, revalidate, FILES), []);
  assert.ok(has(root, INSTALLER) && has(root, PACKAGE));
});

test("nao apaga nada se o dispositivo mudou, nem atravessa junction", async (t) => {
  const root = device(t);
  await assert.rejects(
    removeBundledDashLaunch(root, async () => { throw new Error("dispositivo diferente"); }, FILES),
    /dispositivo diferente/,
  );
  assert.ok(has(root, INSTALLER) && has(root, PACKAGE));

  const other = device(t);
  fs.rmSync(path.join(other, "apps"), { recursive: true });
  fs.symlinkSync(path.join(root, "apps"), path.join(other, "apps"), process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(removeBundledDashLaunch(other, revalidate, FILES), /diretório real/);
  assert.ok(has(root, INSTALLER));
});
