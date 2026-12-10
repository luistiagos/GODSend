const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { _electron: electron } = require("playwright");

// End-to-end, real Electron + real Go backend, for
// docs/bugs/retest/electron-main-pasta-de-armazenamento-inexistente-derruba-o-backend-com-spawn-enoent-do-godsend-backend_2026-12-05T04-30.md
// 1) storagePath on a drive that does not exist: backend is not spawned, the console names the folder, no ENOENT
// 2) Settings → "Procurar…" on another missing drive: refused, message under the field, config.json untouched
// 3) Settings → "Procurar…" on a valid folder: the stopped backend starts and answers
// "Usar padrão" is not exercised: outside a packaged build the default storage is the repo root.
// Run: node src/electron-app/tests/electron/storage-folder-missing-e2e.cjs [screenshotDir]

const appDir = path.resolve(__dirname, "../..");
const shotDir = process.argv[2] || "";

async function freePort() {
  const probe = net.createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));
  return port;
}

function readLogs(logsDir) {
  if (!fs.existsSync(logsDir)) return "";
  return fs
    .readdirSync(logsDir)
    .filter((f) => f.endsWith(".log"))
    .sort()
    .map((f) => fs.readFileSync(path.join(logsDir, f), "utf8"))
    .join("\n");
}

async function waitFor(fn, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const val = await fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 200));
  }
  return fn();
}

function missingDriveLetter() {
  for (const l of "QRSTUVWXYZ") {
    if (!fs.existsSync(`${l}:\\`)) return l;
  }
  throw new Error("no free drive letter");
}

async function shot(page, name) {
  if (!shotDir) return;
  fs.mkdirSync(shotDir, { recursive: true });
  await page.screenshot({ path: path.join(shotDir, name) });
}

async function stubFolderDialog(electronApp, folder) {
  await electronApp.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] });
  }, folder);
}

async function main() {
  if (process.platform !== "win32") {
    console.log("SKIP: Windows-only E2E test");
    return;
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "xbox360-storage-e2e-"));
  const userDataDir = path.join(tempDir, "godsend-data");
  const logsDir = path.join(userDataDir, "logs");
  const configFile = path.join(userDataDir, "config.json");
  const drive = missingDriveLetter();
  const missingRoot = `${drive}:\\godsend-e2e\\runtime`;
  const otherMissing = `${drive}:\\outra-pasta`;
  const validRoot = path.join(tempDir, "runtime");

  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(
    configFile,
    JSON.stringify({
      storagePath: missingRoot,
      serverPort: await freePort(),
      errorReporting: false,
      autoCheckUpdates: false,
      simpleMode: false,
    }),
    "utf8"
  );

  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  env.PORTABLE_EXECUTABLE_DIR = tempDir;
  env.PORTABLE_EXECUTABLE_FILE = path.join(tempDir, "xboxcompanion.exe");
  env.PORTABLE_EXECUTABLE_APP_FILENAME = "xboxcompanion";

  let electronApp = null;
  try {
    // ── 1) startup with the storage folder on a missing drive ────────────────
    console.log(`[E2E 1/3] Launching with storagePath=${missingRoot}...`);
    electronApp = await electron.launch({ executablePath: require("electron"), args: [appDir], env });
    const page = await electronApp.firstWindow();
    page.setDefaultTimeout(30_000);
    await page.waitForFunction(() => Boolean(window.godsendApi && window.godsendApi.getOutputBuffer));

    const errLine = await waitFor(async () => {
      const buf = await page.evaluate(() => window.godsendApi.getOutputBuffer());
      return buf.find((l) => l.startsWith("[ERROR] A pasta de armazenamento"));
    }, 20_000);
    assert.ok(errLine, "console must show the missing storage folder error");
    assert.ok(errLine.includes(missingRoot), `error must name the folder: ${errLine}`);
    assert.ok(errLine.includes("Usar padrão"), errLine);

    const buf1 = (await page.evaluate(() => window.godsendApi.getOutputBuffer())).join("\n");
    assert.doesNotMatch(buf1, /ENOENT|Failed to start process/, "no raw spawn ENOENT on screen");
    const logs1 = readLogs(logsDir);
    assert.doesNotMatch(logs1, /spawned pid=/, "backend must not be spawned");
    assert.match(logs1, /start failed: storage folder missing/);

    await page.locator("pre").filter({ hasText: "A pasta de armazenamento" }).waitFor();
    await shot(page, "1-console-pasta-ausente.png");
    console.log("[E2E 1/3] PASS (no spawn, console names the folder, no ENOENT)");

    // ── 2) choosing another missing folder is refused ────────────────────────
    console.log(`[E2E 2/3] Settings → Procurar… → ${otherMissing}...`);
    await page.getByRole("button", { name: "Configurações" }).first().click();
    const section = page
      .getByText("Pasta de armazenamento local", { exact: true })
      .locator("xpath=..");
    await stubFolderDialog(electronApp, otherMissing);
    await section.getByRole("button", { name: "Procurar…" }).click();
    const status = section.getByText("Não consegui gravar na pasta");
    await status.waitFor();
    assert.ok((await status.textContent()).includes(otherMissing));
    assert.equal(JSON.parse(fs.readFileSync(configFile, "utf8")).storagePath, missingRoot, "config.json must not change");
    await shot(page, "2-configuracoes-pasta-recusada.png");
    console.log("[E2E 2/3] PASS (refused, message under the field, config untouched)");

    // ── 3) choosing a valid folder starts the stopped backend ────────────────
    console.log(`[E2E 3/3] Settings → Procurar… → ${validRoot}...`);
    await stubFolderDialog(electronApp, validRoot);
    await section.getByRole("button", { name: "Procurar…" }).click();
    await status.waitFor({ state: "detached" });
    assert.equal(JSON.parse(fs.readFileSync(configFile, "utf8")).storagePath, validRoot);

    const listening = await waitFor(() => /GODSEND_LISTEN_PORT=/.test(readLogs(logsDir)), 30_000);
    assert.ok(listening, "backend must start and listen after picking a valid folder");
    assert.match(readLogs(logsDir), /spawned pid=/);
    const browse = await page.evaluate(() =>
      window.godsendApi.browseGetGames({ platform: "xbox360", source: "local" })
    );
    assert.equal(browse.ok, true, `browse after recovery failed: ${JSON.stringify(browse)}`);
    assert.ok(fs.existsSync(path.join(validRoot, "Temp")), "runtime prepared in the new folder");
    await shot(page, "3-configuracoes-pasta-valida.png");
    console.log("[E2E 3/3] PASS (backend started in the new folder and answered /browse)");
  } finally {
    if (electronApp) {
      try {
        await electronApp.close();
      } catch {}
    }
    for (let i = 0; i < 15; i++) {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 300));
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
