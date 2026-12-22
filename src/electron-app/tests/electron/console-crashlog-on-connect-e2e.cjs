const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { _electron: electron } = require("playwright");

// End-to-end test in real Electron + Chromium + real loopback HTTP telemetry server:
// Mounts the real UsbGamesPage.tsx ("Jogos Instalados"), dispatches through the real
// preload.js (contextIsolation + sandbox) -> ipcMain -> compiled ipc/browseHandlers.js
// -> services/localGameScannerService.js -> services/fixedBadAvatarPreparationService.js
// -> infrastructure/consoleCrashArtifacts.js -> infrastructure/telemetry.js (real fetch POST)
// -> real local HTTP /logErr server + real <userData>/console-crash-reports.json + real logs/.
//
// Only physical USB hardware discovery (listFat32UsbDrives) points at temporary directories
// simulating plugged-in USB drives, and coverArtService is stubbed to avoid external internet calls.
const appDir = path.resolve(__dirname, "../..");
const harnessPath = "/__console-crashlog-e2e-harness.jsx";
const harness = `
  import React from "react";
  import { createRoot } from "react-dom/client";
  import UsbGamesPage from "/renderer/components/UsbGamesPage.tsx";
  import "/renderer/index.css";

  let root;
  window.mountUsbGamesPage = () => {
    root?.unmount();
    root = createRoot(document.getElementById("root"));
    root.render(<UsbGamesPage />);
  };
`;

function writeFile(root, relPath, contents, mtimeMs) {
  const fullPath = path.join(root, ...relPath.split("/"));
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, contents);
  if (mtimeMs) {
    const secs = mtimeMs / 1000;
    fs.utimesSync(fullPath, secs, secs);
  }
}

async function waitFor(predicate, timeoutMs, description) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await predicate();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timeout (${timeoutMs} ms) aguardando: ${description}`);
}

function startTelemetryServer() {
  const state = {
    mode: "ok", // "ok" | "503"
    posts: [],
    gets: [],
  };

  const server = http.createServer((req, res) => {
    if (req.method === "GET") {
      state.gets.push({ url: req.url, at: Date.now() });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let payload = null;
      try {
        payload = JSON.parse(raw);
      } catch {
        payload = { raw };
      }
      state.posts.push({
        url: req.url,
        statusReturned: state.mode === "ok" ? 200 : 503,
        payload,
        at: Date.now(),
      });
      if (state.mode === "ok") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      } else {
        res.writeHead(503, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "simulated outage" }));
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        server,
        state,
        url: `http://127.0.0.1:${port}/logErr`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

async function launchSession({ mainScript, url, userDataDir, drivesFile, pageErrors }) {
  const env = {
    ...process.env,
    E2E_USER_DATA: userDataDir,
    E2E_DRIVES_FILE: drivesFile,
    E2E_PAGE_URL: url,
  };
  delete env.ELECTRON_RUN_AS_NODE;

  const electronApp = await electron.launch({
    executablePath: require("electron"),
    args: [mainScript],
    env,
  });
  const page = await electronApp.firstWindow();
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  // O Vite otimiza dependencias no primeiro carregamento.
  await page.goto(url, { timeout: 180_000 });
  await page.waitForFunction(() => typeof window.mountUsbGamesPage === "function");
  return { electronApp, page };
}

async function main() {
  const tempDir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "xbox360-crashlog-e2e-"));
  const userDataDir = path.join(tempDir, "userData");
  const drivesFile = path.join(tempDir, "connected-drives.json");
  fs.mkdirSync(userDataDir, { recursive: true });

  const telemetryServer = await startTelemetryServer();
  // Real settingsService config.json inside temp userData pointing telemetry to our local HTTP server.
  fs.writeFileSync(
    path.join(userDataDir, "config.json"),
    JSON.stringify({
      errorReporting: true,
      errorReportingEndpoint: telemetryServer.url,
    }, null, 2),
    "utf8",
  );

  // Device A: Prepared with ready-to-play-v10.marker + GTA V + crashlog.txt + 15 newer big routine logs
  const deviceA = path.join(tempDir, "device-a-prepared");
  writeFile(deviceA, ".xbox-downloader/ready-to-play-v10.marker", "xbox-companion-ready-to-play-v10\r\n");
  writeFile(deviceA, "Games/GTA V - 545408A7/default.xex", "XEX2_DUMMY_GTAV");
  writeFile(
    deviceA,
    "crashlog.txt",
    "Fatal Crash Intercepted!\nException 0xC0000005 at 0x82001234 (GTA V)\n",
    1_700_000_000_000,
  );
  writeFile(deviceA, "Aurora/Data/Logs/debug.log", "Aurora boot OK\n", 1_700_001_000_000);
  const routinePayload = "R".repeat(60 * 1024);
  for (let i = 0; i < 15; i++) {
    writeFile(
      deviceA,
      `Aurora/Data/Logs/routine-${String(i).padStart(2, "0")}.log`,
      routinePayload,
      1_700_001_001_000 + i * 1000,
    );
  }

  // Device B: Pre-v10 mobile zip where Android stripped `.xbox-downloader/`, leaving only XboxCompanionReady.lua
  const deviceB = path.join(tempDir, "device-b-mobile-zip");
  writeFile(
    deviceB,
    "Aurora/User/Scripts/Content/Filters/XboxCompanionReady.lua",
    "-- Xbox 360 Companion ready-to-play hook\n",
  );
  writeFile(deviceB, "Games/Red Dead Redemption - 5454082B/default.xex", "XEX2_DUMMY_RDR");
  writeFile(
    deviceB,
    "crashlog.txt",
    "Fatal Crash Intercepted!\nException 0xC0000005 at 0x8211ABCD (RDR mobile-zip)\n",
    1_700_002_000_000,
  );

  // Device C: Foreign / unprepared drive containing a crashlog.txt that MUST NEVER be read or uploaded
  const deviceForeign = path.join(tempDir, "device-c-foreign");
  writeFile(deviceForeign, "crashlog.txt", "SECRET_FOREIGN_USER_FILE_MUST_NOT_LEAK\n", 1_700_003_000_000);

  const makeDriveEntry = (rootPath, label) => ({
    rootPath,
    label,
    sizeBytes: 64 * 1024 * 1024 * 1024,
    freeBytes: 32 * 1024 * 1024 * 1024,
    fileSystem: "FAT32",
    safety: { allowed: true, codes: [], reasons: [] },
  });

  const setConnectedDrives = (list) => {
    fs.writeFileSync(drivesFile, JSON.stringify(list), "utf8");
  };

  let viteServer;
  let activeElectron = null;
  const pageErrors = [];

  try {
    const { createServer } = await import("vite");
    viteServer = await createServer({
      configFile: false,
      root: appDir,
      cacheDir: path.join(tempDir, "vite-cache"),
      logLevel: "error",
      server: { host: "127.0.0.1", port: 0, hmr: false },
      esbuild: { jsx: "automatic" },
      css: {
        postcss: {
          plugins: [
            require("tailwindcss")({
              ...require("../../tailwind.config.js"),
              content: [path.join(appDir, "renderer/**/*.{js,jsx,ts,tsx}")],
            }),
            require("autoprefixer")(),
          ],
        },
      },
      plugins: [{
        name: "console-crashlog-e2e-harness",
        resolveId(id) { if (id === harnessPath) return id; },
        load(id) { if (id === harnessPath) return harness; },
        configureServer(vite) {
          vite.middlewares.use((req, res, next) => {
            if (req.url !== "/") return next();
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.end(
              '<!doctype html><html><body><div id="root"></div><script type="module" src="' +
                harnessPath +
                '"></script></body></html>',
            );
          });
        },
      }],
    });
    await viteServer.listen();
    const url = `http://127.0.0.1:${viteServer.httpServer.address().port}`;
    const mainScript = path.join(tempDir, "main.cjs");
    const preloadFile = path.join(appDir, "preload.js");
    const browseHandlersFile = path.join(appDir, "ipc", "browseHandlers.js");
    const badAvatarUsbServiceFile = path.join(appDir, "services", "badAvatarUsbService.js");
    const coverArtServiceFile = path.join(appDir, "services", "coverArtService.js");

    fs.writeFileSync(mainScript, `
      const fs = require("node:fs");
      const Module = require("node:module");
      const path = require("node:path");
      const { app, BrowserWindow, ipcMain, session } = require("electron");

      app.setPath("userData", process.env.E2E_USER_DATA);

      function readDrives() {
        try {
          return JSON.parse(fs.readFileSync(process.env.E2E_DRIVES_FILE, "utf8"));
        } catch {
          return [];
        }
      }

      const realLoad = Module._load;
      const targetUsbService = path.resolve(${JSON.stringify(badAvatarUsbServiceFile)}).toLowerCase();
      const targetCoverService = path.resolve(${JSON.stringify(coverArtServiceFile)}).toLowerCase();

      Module._load = function (request, parent, isMain) {
        try {
          const resolved = Module._resolveFilename(request, parent, isMain);
          const norm = path.resolve(resolved).toLowerCase();
          if (norm === targetUsbService) {
            return { listFat32UsbDrives: async () => readDrives() };
          }
          if (norm === targetCoverService) {
            return {
              browseCoverCache: new Map(),
              baseTitleForCover: (n) => n,
              generateSearchCandidates: () => [],
              generateSearchCandidateEntries: () => [],
              fetchXboxUnityCoverWithMeta: async () => ({ dataUrl: null, notFound: true }),
              tryXboxCdnFromMicrosoftStoreSearch: async () => null,
              fetchWikipediaCover: async () => null,
              fetchCustomCover: async () => null,
              hasCustomCover: () => false,
              getCachedCoverFromDisk: () => null,
              getCoverStatusHints: () => ({}),
              saveCoverToDisk: () => {},
            };
          }
        } catch {
          // Non-file or builtin module: fall through to default loader.
        }
        return realLoad.apply(this, arguments);
      };

      // Register real browseHandlers (uses REAL localGameScannerService -> REAL fixedBadAvatarPreparationService
      // -> REAL consoleCrashArtifacts -> REAL telemetry -> REAL serverLog -> REAL settingsService).
      const browseHandlers = require(${JSON.stringify(browseHandlersFile)});
      browseHandlers.register(ipcMain);

      ipcMain.handle("tools:badavatar-list-drives", async () => ({
        ok: true,
        drives: readDrives(),
      }));

      app.whenReady().then(() => {
        const pageUrl = process.env.E2E_PAGE_URL;
        session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
          callback({ cancel: new URL(details.url).origin !== new URL(pageUrl).origin });
        });
        const win = new BrowserWindow({
          show: false,
          width: 1200,
          height: 850,
          webPreferences: {
            preload: ${JSON.stringify(preloadFile)},
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            backgroundThrottling: false,
          },
        });
        win.loadURL(pageUrl);
      });
    `);

    const reportsJsonPath = path.join(userDataDir, "console-crash-reports.json");

    // ── Scenario 1: Server 503 (simulated outage) ────────────────────────────
    // Opening "Jogos Instalados" scans Device A, renders GTA V, attempts POST /logErr
    // with crashlog.txt (not starved by 15 newer 60 KB routine logs!), receives 503,
    // does NOT fall back to GET without logs, and does NOT persist console-crash-reports.json.
    setConnectedDrives([makeDriveEntry(deviceA, "BADAVATAR_A")]);
    telemetryServer.state.mode = "503";

    let session1 = await launchSession({ mainScript, url, userDataDir, drivesFile, pageErrors });
    activeElectron = session1.electronApp;
    await session1.page.evaluate(() => window.mountUsbGamesPage());
    await session1.page.getByText("GTA V").waitFor({ state: "visible", timeout: 15_000 });

    await waitFor(
      () => telemetryServer.state.posts.length >= 1,
      10_000,
      "primeiro POST /logErr (503) de Device A",
    );
    // Give any buggy GET fallback or file write a brief moment to settle.
    await new Promise((r) => setTimeout(r, 400));

    assert.equal(telemetryServer.state.posts.length, 1, "deve tentar 1 POST durante outage 503");
    assert.equal(telemetryServer.state.gets.length, 0, "allowGetFallback=false nunca cai em GET sem logs");
    assert.equal(telemetryServer.state.posts[0].statusReturned, 503);
    assert.equal(telemetryServer.state.posts[0].payload.project, "xbox-360-companion/badavatar-console-crash");
    assert.equal(telemetryServer.state.posts[0].payload.method, "reportConsoleCrashesOnConnectedDevice");
    assert.ok(
      telemetryServer.state.posts[0].payload.logs.some((entry) =>
        entry.includes("===== crashlog.txt =====\nFatal Crash Intercepted!\nException 0xC0000005 at 0x82001234 (GTA V)"),
      ),
      "crashlog.txt deve chegar inteiro mesmo com 15 logs rotineiros mais novos de 60 KB",
    );
    assert.equal(
      fs.existsSync(reportsJsonPath),
      false,
      "503 nao pode gravar console-crash-reports.json, senao perderia o dump para sempre",
    );

    await session1.electronApp.close();
    activeElectron = null;

    // ── Scenario 2: Server recovers (200) + Real Electron reopen ─────────────
    // Reopening the app retries Device A, receives HTTP 200, persists console-crash-reports.json,
    // logs BADAVATAR_CRASH in real <userData>/logs/, and manual refresh does NOT re-send.
    telemetryServer.state.mode = "ok";

    let session2 = await launchSession({ mainScript, url, userDataDir, drivesFile, pageErrors });
    activeElectron = session2.electronApp;
    await session2.page.evaluate(() => window.mountUsbGamesPage());
    await session2.page.getByText("GTA V").waitFor({ state: "visible", timeout: 15_000 });

    await waitFor(
      () => telemetryServer.state.posts.length >= 2 && fs.existsSync(reportsJsonPath),
      10_000,
      "entrega confirmada (200) e gravacao de console-crash-reports.json",
    );

    const deliveredPost = telemetryServer.state.posts[1];
    assert.equal(deliveredPost.statusReturned, 200);
    assert.equal(deliveredPost.payload.project, "xbox-360-companion/badavatar-console-crash");
    assert.equal(deliveredPost.payload.method, "reportConsoleCrashesOnConnectedDevice");
    assert.match(deliveredPost.payload.user_agent, /^ElectronApp v\d+\.\d+\.\d+/);
    assert.match(deliveredPost.payload.message, /1 registro\(s\) de falha do console/);
    assert.ok(
      deliveredPost.payload.logs.some((entry) =>
        entry.includes("===== crashlog.txt =====\nFatal Crash Intercepted!\nException 0xC0000005 at 0x82001234 (GTA V)"),
      ),
    );
    assert.ok(
      deliveredPost.payload.logs.some((entry) => entry.includes("===== Aurora/Data/Logs/debug.log =====")),
      "debug.log deve acompanhar como contexto",
    );

    const persistedKeys = JSON.parse(fs.readFileSync(reportsJsonPath, "utf8"));
    assert.ok(
      Array.isArray(persistedKeys) && persistedKeys.some((k) => k.startsWith("crashlog.txt|")),
      "console-crash-reports.json deve conter a chave do crashlog.txt entregue",
    );

    // Real session log check
    const logsDir = path.join(userDataDir, "logs");
    const logFiles = fs.readdirSync(logsDir);
    assert.ok(logFiles.length > 0, "log real de sessao deve existir em userData/logs");
    const logContent = logFiles.map((f) => fs.readFileSync(path.join(logsDir, f), "utf8")).join("\n");
    assert.match(logContent, /BADAVATAR_CRASH.*Dispositivo ligado ao PC/);

    // Clicking "Atualizar" on the real UsbGamesPage must NOT re-send the same dump.
    await session2.page.getByTitle("Atualizar lista de jogos").click();
    await new Promise((r) => setTimeout(r, 800));
    assert.equal(telemetryServer.state.posts.length, 2, "Atualizar manual nao deve reenviar o mesmo crashlog.txt");

    await session2.electronApp.close();
    activeElectron = null;

    // ── Scenario 3: Reopen #3 verifies disk dedup + hot-plug mobile-zip + foreign drive + new crash ──
    let session3 = await launchSession({ mainScript, url, userDataDir, drivesFile, pageErrors });
    activeElectron = session3.electronApp;
    await session3.page.evaluate(() => window.mountUsbGamesPage());
    await session3.page.getByText("GTA V").waitFor({ state: "visible", timeout: 15_000 });
    await new Promise((r) => setTimeout(r, 800));
    assert.equal(
      telemetryServer.state.posts.length,
      2,
      "reabrir o app com o mesmo pendrive nao pode reenviar o crashlog.txt ja confirmado",
    );

    // Within the 15 s cache window, plug in Device B (pre-v10 mobile zip without .xbox-downloader/,
    // only XboxCompanionReady.lua) AND Device C (unprepared foreign drive with secret crashlog.txt),
    // then click real "Atualizar" button -> fresh=true bypasses 15 s cache immediately!
    setConnectedDrives([
      makeDriveEntry(deviceA, "BADAVATAR_A"),
      makeDriveEntry(deviceB, "MOBILE_ZIP_B"),
      makeDriveEntry(deviceForeign, "FOREIGN_C"),
    ]);

    await session3.page.getByTitle("Atualizar lista de jogos").click();
    // Red Dead Redemption must appear immediately (proving { fresh: true } bypassed the 15 s scan cache!).
    await session3.page.getByText("Red Dead Redemption").waitFor({ state: "visible", timeout: 10_000 });

    await waitFor(
      () => telemetryServer.state.posts.length >= 3,
      10_000,
      "POST /logErr de Device B (zip movel sem .xbox-downloader/)",
    );
    await new Promise((r) => setTimeout(r, 600));

    assert.equal(
      telemetryServer.state.posts.length,
      3,
      "somente Device B deve enviar (Device A ja enviado; Device C estrangeiro bloqueado)",
    );
    const mobileZipPost = telemetryServer.state.posts[2];
    assert.ok(
      mobileZipPost.payload.logs.some((entry) => entry.includes("0x8211ABCD (RDR mobile-zip)")),
      "pendrive do zip movel antigo sem .xbox-downloader/ deve enviar crashlog.txt via XboxCompanionReady.lua",
    );
    for (const p of telemetryServer.state.posts) {
      assert.equal(
        JSON.stringify(p.payload).includes("SECRET_FOREIGN_USER_FILE_MUST_NOT_LEAK"),
        false,
        "dispositivo estrangeiro sem marcador/hook jamais pode vazar para a telemetria",
      );
    }

    // ── Scenario 4: A brand-new crash on Device A IS uploaded on next refresh ──
    writeFile(
      deviceA,
      "crashlog.txt",
      "Fatal Crash Intercepted!\nException 0xC0000005 at 0x82FF9999 (second crash)\n",
      1_700_009_000_000,
    );
    await session3.page.getByTitle("Atualizar lista de jogos").click();

    await waitFor(
      () => telemetryServer.state.posts.length >= 4,
      10_000,
      "POST /logErr da nova queda em Device A",
    );
    assert.ok(
      telemetryServer.state.posts[3].payload.logs.some((entry) =>
        entry.includes("0x82FF9999 (second crash)"),
      ),
      "nova queda no mesmo dispositivo deve ser enviada normalmente",
    );
    assert.equal(telemetryServer.state.gets.length, 0, "nenhum GET sem logs em toda a execucao E2E");
    assert.deepEqual(pageErrors, [], `erros no renderer Chromium: ${pageErrors.join("; ")}`);

    console.log(
      `PASS: console-crashlog-on-connect-e2e.cjs (4 cenarios E2E reais em 3 sessoes Electron; ` +
      `posts=${telemetryServer.state.posts.length}, gets=${telemetryServer.state.gets.length}, pageErrors=0)`,
    );
  } finally {
    if (activeElectron) {
      await activeElectron.close().catch(() => {});
    }
    if (viteServer) {
      await viteServer.close().catch(() => {});
    }
    await telemetryServer.close().catch(() => {});
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
}

main().catch((err) => {
  console.error("FAIL: console-crashlog-on-connect-e2e.cjs:", err);
  process.exit(1);
});
