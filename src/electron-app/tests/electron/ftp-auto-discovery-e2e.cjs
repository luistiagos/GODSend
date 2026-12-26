const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { _electron: electron } = require("playwright");

const { hasTechnicalErrorLeak } = require("../../infrastructure/userFriendlyError.js");

// Real full-stack Electron E2E test for:
// docs/bugs/aberto/electron-renderer-busca-automatica-diz-que-o-ftp-recusou-as-credenciais-para-qualquer-falha_2026-12-21T16-19
//
// Exercises the REAL BrowsePage.tsx (XboxDiscoveryModal) and HomePage.tsx (Network Mode)
// in Chromium/Electron -> real preload.js (contextIsolation + sandbox) -> ipcMain
// -> real compiled ipc/xboxFtpHandlers.js -> infrastructure/xboxFtpDiscovery.js
// -> infrastructure/backendHttp.js -> real local HTTP backend (/ftp/test, /ftp/upload-scripts, /ftp/jobs)
// -> infrastructure/telemetry.js -> real local HTTP /logErr telemetry server + real logs/.
//
// Run from repo root:
//   node src/electron-app/tests/electron/ftp-auto-discovery-e2e.cjs

const appDir = path.resolve(__dirname, "../..");
const harnessPath = "/__ftp-auto-discovery-e2e-harness.jsx";
const harness = `
  import React from "react";
  import { createRoot } from "react-dom/client";
  import BrowsePage from "/renderer/components/BrowsePage.tsx";
  import HomePage from "/renderer/components/HomePage.tsx";
  import "/renderer/index.css";

  let root;
  window.mountBrowse = () => {
    root?.unmount();
    root = createRoot(document.getElementById("root"));
    root.render(<BrowsePage simpleMode={false} />);
  };
  window.mountHome = () => {
    root?.unmount();
    root = createRoot(document.getElementById("root"));
    root.render(
      <HomePage
        outputLines={[]}
        logInfo={null}
        simpleMode={true}
        isXboxConnected={false}
        onNavigateBrowse={() => {}}
        onNavigateUsbGames={() => {}}
        onNavigateSettings={() => {}}
        onReconnect={() => {}}
        onAppendLine={() => {}}
      />
    );
  };
`;

async function waitFor(predicate, timeoutMs, description) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await predicate();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`Timeout (${timeoutMs} ms) aguardando: ${description}`);
}

function assertLayman(text, label) {
  assert.equal(typeof text, "string", `${label}: expected string`);
  assert.ok(text.trim().length > 20, `${label}: message too short: ${JSON.stringify(text)}`);
  assert.equal(
    hasTechnicalErrorLeak(text),
    false,
    `${label}: technical detail leaked to UI: ${JSON.stringify(text)}`,
  );
}

function startTelemetryServer() {
  const posts = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (req.method === "POST") {
        try {
          posts.push(JSON.parse(raw));
        } catch {
          posts.push({ raw });
        }
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve({
        server,
        posts,
        url: `http://127.0.0.1:${server.address().port}/logErr`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

function startFakeBackendServer(state) {
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const rawBody = Buffer.concat(chunks).toString("utf8");
      let body = {};
      try {
        if (rawBody) body = JSON.parse(rawBody);
      } catch {}

      res.setHeader("Content-Type", "application/json");

      if (req.url === "/ftp/test" && req.method === "POST") {
        state.ftpTestCalls.push(body);
        const handler = state.ftpTestByIp[body.ip] || state.defaultFtpTest;
        const reply = typeof handler === "function" ? handler(body) : handler;
        res.writeHead(200);
        res.end(JSON.stringify(reply));
        return;
      }

      if (req.url === "/ftp/upload-scripts" && req.method === "POST") {
        state.uploadCalls.push(body);
        res.writeHead(200);
        res.end(JSON.stringify({ ok: true, id: 42, name: "Aurora Scripts" }));
        return;
      }

      if (req.url === "/ftp/jobs" && req.method === "GET") {
        res.writeHead(200);
        res.end(JSON.stringify({ ok: true, jobs: [{ id: 42, state: "Ready" }] }));
        return;
      }

      if (req.url && req.url.startsWith("/ftp/drives")) {
        res.writeHead(200);
        res.end(JSON.stringify({ ok: true, drives: ["Hdd1:", "Usb0:"] }));
        return;
      }

      if (req.url && req.url.startsWith("/browse/releases")) {
        res.writeHead(200);
        res.end(JSON.stringify({ ok: true, releases: [] }));
        return;
      }

      if (req.url && req.url.startsWith("/browse")) {
        res.writeHead(200);
        res.end(JSON.stringify({ ok: true, games: ["Halo 3 (USA)"] }));
        return;
      }

      if (req.url && req.url.startsWith("/disc-info")) {
        res.writeHead(200);
        res.end(JSON.stringify({ ok: true, discs: ["Halo 3 (USA)"], missingDiscs: [] }));
        return;
      }

      res.writeHead(200);
      res.end(JSON.stringify({ ok: true }));
    });
  });

  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve({
        server,
        port: server.address().port,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

async function main() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "xbox360-ftp-discovery-e2e-"));
  const userDataDir = path.join(tempRoot, "userData");
  const scanScenarioFile = path.join(tempRoot, "scan-scenario.json");
  fs.mkdirSync(userDataDir, { recursive: true });

  const telemetry = await startTelemetryServer();
  const backendState = {
    ftpTestCalls: [],
    uploadCalls: [],
    ftpTestByIp: {},
    defaultFtpTest: {
      ok: false,
      failureStage: "dial",
      error: "dial tcp 192.168.0.5:21: connectex: No connection could be made",
      log: [
        "[TEST] Connecting to 192.168.0.5:21 as xboxftp...",
        "[TEST] FAILED: dial tcp 192.168.0.5:21: connectex: No connection could be made",
      ],
    },
  };
  const backend = await startFakeBackendServer(backendState);

  const setScanBanners = (banners) => {
    fs.writeFileSync(scanScenarioFile, JSON.stringify({ localIp: "192.168.0.15", banners }), "utf8");
  };

  setScanBanners({
    "192.168.0.5": "220 FTP Ready\r\n",
  });

  // Pre-seed config.json for settingsService
  fs.writeFileSync(
    path.join(userDataDir, "config.json"),
    JSON.stringify(
      {
        serverPort: backend.port,
        xboxIp: "",
        ftpUser: "xboxftp",
        ftpPassword: "xboxftp",
        ftpScriptsPath: "/Hdd1/Aurora/User/Scripts/Utility/GODSend",
        errorReporting: true,
        errorReportingEndpoint: telemetry.url,
        autoCheckUpdates: false,
      },
      null,
      2,
    ),
    "utf8",
  );

  let viteServer;
  let electronApp;
  const pageErrors = [];

  try {
    const { createServer } = await import("vite");
    viteServer = await createServer({
      configFile: false,
      root: appDir,
      cacheDir: path.join(tempRoot, "vite-cache"),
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
      plugins: [
        {
          name: "ftp-auto-discovery-e2e-harness",
          resolveId(id) {
            if (id === harnessPath) return id;
          },
          load(id) {
            if (id === harnessPath) return harness;
          },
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
        },
      ],
    });
    await viteServer.listen();
    const pageUrl = `http://127.0.0.1:${viteServer.httpServer.address().port}`;

    // Electron main script that wires the REAL preload.js + REAL compiled xboxFtpHandlers.js
    // + REAL telemetry.js + REAL serverLog.js + REAL settingsService.js, stubbing only
    // LAN subnet port-21 sockets (192.168.0.X:21) via scanScenarioFile so no real LAN/Xbox is needed.
    const mainScript = path.join(tempRoot, "main.cjs");
    fs.writeFileSync(
      mainScript,
      `
      const { EventEmitter } = require("node:events");
      const fs = require("node:fs");
      const Module = require("node:module");
      const net = require("node:net");
      const os = require("node:os");
      const path = require("node:path");
      const { app, BrowserWindow, ipcMain, session } = require("electron");

      const appDir = ${JSON.stringify(appDir)};
      const userDataDir = ${JSON.stringify(userDataDir)};
      const scanFile = ${JSON.stringify(scanScenarioFile)};
      const pageUrl = ${JSON.stringify(pageUrl)};

      app.setPath("userData", userDataDir);

      // Patch net.Socket only for port 21 on 192.168.0.* so loopback HTTP (backend/telemetry/vite) uses real TCP!
      const RealSocket = net.Socket;
      class PatchedSocket extends RealSocket {
        connect(...args) {
          const port = typeof args[0] === "number" ? args[0] : args[0]?.port;
          const host = typeof args[1] === "string" ? args[1] : args[0]?.host;
          if (port === 21 && typeof host === "string" && host.startsWith("192.168.0.")) {
            let scenario = { banners: {} };
            try { scenario = JSON.parse(fs.readFileSync(scanFile, "utf8")); } catch {}
            queueMicrotask(() => {
              if (Object.hasOwn(scenario.banners || {}, host)) {
                this.emit("connect");
                const banner = scenario.banners[host];
                if (banner) {
                  this.emit("data", Buffer.from(banner, "utf8"));
                } else {
                  this.emit("end");
                }
              } else {
                this.emit("error", Object.assign(new Error("ECONNREFUSED"), { code: "ECONNREFUSED" }));
              }
            });
            return this;
          }
          return super.connect(...args);
        }
      }
      net.Socket = PatchedSocket;

      const realNetworkInterfaces = os.networkInterfaces.bind(os);
      os.networkInterfaces = () => {
        let localIp = "192.168.0.15";
        try { localIp = JSON.parse(fs.readFileSync(scanFile, "utf8")).localIp || localIp; } catch {}
        return { Ethernet: [{ family: "IPv4", internal: false, address: localIp }] };
      };

      const settingsService = require(path.join(appDir, "services/settingsService.js"));
      const xboxFtpHandlers = require(path.join(appDir, "ipc/xboxFtpHandlers.js"));

      app.whenReady().then(() => {
        xboxFtpHandlers.register(ipcMain);

        // Minimal non-FTP IPC handlers needed by BrowsePage and HomePage
        const savedConnectionCalls = [];
        ipcMain.handle("config:get-xbox-connection", () => ({
          xboxIp: settingsService.getConfiguredXboxIP(),
          ftpUser: settingsService.getConfiguredFtpUser(),
          ftpPassword: settingsService.getConfiguredFtpPassword(),
          ftpScriptsPath: settingsService.getConfiguredFtpScriptsPath(),
        }));
        ipcMain.handle("config:set-xbox-connection", (_ev, p) => {
          savedConnectionCalls.push(p || {});
          if (p && typeof p === "object") {
            const patch = {};
            if (typeof p.xboxIp === "string") patch.xboxIp = p.xboxIp.trim();
            if (typeof p.ftpUser === "string") patch.ftpUser = p.ftpUser.trim();
            if (typeof p.ftpPassword === "string") patch.ftpPassword = p.ftpPassword;
            if (typeof p.ftpScriptsPath === "string") patch.ftpScriptsPath = p.ftpScriptsPath.trim();
            settingsService.writeConfig(patch);
          }
          return { ok: true };
        });
        ipcMain.handle("e2e:get-saved-connection-calls", () => savedConnectionCalls);
        ipcMain.handle("e2e:clear-saved-connection-calls", () => {
          savedConnectionCalls.length = 0;
          return { ok: true };
        });
        ipcMain.handle("config:get-default-xbox-drive", () => "Hdd1:");
        ipcMain.handle("config:get-auto-check-updates", () => ({ ok: true, enabled: false }));
        ipcMain.handle("tools:badavatar-list-drives", () => ({ ok: true, drives: [] }));
        ipcMain.handle("xbox-one-series:list-drives", () => ({ ok: true, drives: [] }));
        ipcMain.handle("browse:get-games", () => ({ ok: true, games: ["Halo 3 (USA)"] }));
        ipcMain.handle("browse:get-release-groups", () => ({ ok: true, releases: [] }));
        ipcMain.handle("browse:get-installed-games", () => ({ ok: true, games: [] }));
        ipcMain.handle("browse:get-cover-hints", () => ({ ok: true, hints: {} }));
        ipcMain.handle("browse:fetch-cover", () => ({ ok: false }));
        ipcMain.handle("browse:get-disc-info", () => ({ ok: true, discs: ["Halo 3 (USA)"], missingDiscs: [] }));
        ipcMain.handle("e2e:reset-xbox-ip", () => {
          settingsService.writeConfig({ xboxIp: "" });
          return { ok: true };
        });

        session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
          const origin = new URL(details.url).origin;
          callback({ cancel: origin !== new URL(pageUrl).origin });
        });

        const win = new BrowserWindow({
          show: false,
          width: 1180,
          height: 800,
          webPreferences: {
            preload: path.join(appDir, "preload.js"),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            backgroundThrottling: false,
          },
        });
        win.loadURL(pageUrl);
      });
      `,
      "utf8",
    );

    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;

    electronApp = await electron.launch({
      executablePath: require("electron"),
      args: [mainScript],
      env,
    });

    const page = await electronApp.firstWindow();
    page.setDefaultTimeout(20_000);
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(pageUrl, { timeout: 180_000 });
    await page.waitForFunction(() => typeof window.mountBrowse === "function" && typeof window.godsendApi === "object");

    // ── SCENARIO 1: BrowsePage auto-discovery with DIAL failure (T1 + T3 + T4)
    await page.evaluate(() => window.mountBrowse());
    await page.getByRole("button", { name: "Halo 3", exact: true }).click();
    await page.getByRole("button", { name: "Enviar via FTP" }).click();

    await page.getByText("Conexão Automática de Rede").waitFor({ state: "visible" });
    const modalText1 = await waitFor(async () => {
      const el = page.locator("p.text-yellow-500").first();
      if ((await el.count()) === 0) return null;
      const txt = (await el.innerText()).trim();
      return txt.includes("192.168.0.5") ? txt : null;
    }, 15_000, "mensagem de erro dial no XboxDiscoveryModal");

    assertLayman(modalText1, "Scenario 1 BrowsePage auto dial");
    assert.match(modalText1, /Não foi possível conectar ao IP 192\.168\.0\.5/i);
    assert.doesNotMatch(modalText1, /recusou.*(?:credenciais|usuário|senha)/i);
    assert.match(modalText1, /Back.*IP Address/i);

    await waitFor(
      () => telemetry.posts.some((p) => p.method === "xbox:ftp-test" && /^stage=dial:/.test(String(p.message || ""))),
      5_000,
      "telemetria stage=dial para xbox:ftp-test",
    );
    const dialReport = telemetry.posts.find((p) => p.method === "xbox:ftp-test" && /^stage=dial:/.test(String(p.message || "")));
    assert.doesNotMatch(dialReport.message, /192\.168\.0\.5/, "telemetry message must never contain user LAN IP");
    assert.doesNotMatch(
      (dialReport.logs || []).slice(1).join("\n"),
      /192\.168\.0\.5/,
      "telemetry extraLogs must never contain user LAN IP",
    );

    const logText = fs
      .readdirSync(path.join(userDataDir, "logs"))
      .map((f) => fs.readFileSync(path.join(userDataDir, "logs", f), "utf8"))
      .join("\n");
    assert.match(logText, /xbox:ftp-test failed \(192\.168\.0\.5\) \[stage=dial\]:.*connectex/);
    process.stdout.write("PASS Scenario 1: BrowsePage auto-discovery dial failure (UI + telemetry sem IP + log local)\n");

    // ── SCENARIO 2a: BrowsePage manual IP with LOGIN failure (T1 + T3 + T4)
    backendState.ftpTestByIp["192.168.0.23"] = {
      ok: false,
      failureStage: "login",
      error: "530 Login incorrect",
      log: [
        "[TEST] Connecting to 192.168.0.23:21 as xboxftp...",
        "[TEST] Login FAILED: 530 Login incorrect",
      ],
    };
    const ipInput = page.locator('input[placeholder="Ex: 192.168.1.50"]');
    await ipInput.fill("192.168.0.23");
    await page.getByRole("button", { name: "Conectar", exact: true }).click();

    const modalText2a = await waitFor(async () => {
      const txt = (await page.locator("p.text-yellow-500").first().innerText()).trim();
      return txt.includes("192.168.0.23") ? txt : null;
    }, 10_000, "mensagem de erro login no IP manual");

    assertLayman(modalText2a, "Scenario 2a BrowsePage manual login");
    assert.match(modalText2a, /recusou o usuário e a senha padrão/i);
    assert.match(modalText2a, /Back.*IP Address/i);
    await waitFor(
      () => telemetry.posts.some((p) => p.method === "xbox:ftp-test" && /^stage=login:.*530/.test(String(p.message || ""))),
      5_000,
      "telemetria stage=login",
    );
    const loginReport = telemetry.posts.find((p) => p.method === "xbox:ftp-test" && /^stage=login:/.test(String(p.message || "")));
    assert.doesNotMatch(loginReport.message, /192\.168\.0\.23/);

    // ── SCENARIO 2b: BrowsePage manual IP with NOT_XBOX failure (T1 + T3 + T4)
    backendState.ftpTestByIp["192.168.0.1"] = {
      ok: false,
      failureStage: "not_xbox",
      isXbox: false,
      error: "FTP root listing has no Xbox 360 drives (Hdd1/Usb0)",
      log: [
        "[TEST] Connecting to 192.168.0.1:21 as xboxftp...",
        "[TEST] Login successful.",
        "[TEST] Not an Xbox 360 FTP server (no Hdd1/Usb0 drives in root directory).",
      ],
    };
    await ipInput.fill("192.168.0.1");
    await page.getByRole("button", { name: "Conectar", exact: true }).click();

    const modalText2b = await waitFor(async () => {
      const txt = (await page.locator("p.text-yellow-500").first().innerText()).trim();
      return txt.includes("192.168.0.1") ? txt : null;
    }, 10_000, "mensagem de erro not_xbox no IP manual");

    assertLayman(modalText2b, "Scenario 2b BrowsePage manual not_xbox");
    assert.match(modalText2b, /outro aparelho da rede e não ao Xbox 360/i);
    assert.match(modalText2b, /Back.*IP Address/i);
    await waitFor(
      () => telemetry.posts.some((p) => p.method === "xbox:ftp-test" && /^stage=not_xbox:/.test(String(p.message || ""))),
      5_000,
      "telemetria stage=not_xbox",
    );
    process.stdout.write("PASS Scenario 2: BrowsePage manual IP diferencia login x not_xbox + telemetria sem IP\n");

    // ── SCENARIO 3: Two hosts on port 21 (1st vsFTPd router, 2nd Aurora Xbox) -> skips router, connects to Xbox (T2)
    backendState.ftpTestCalls.length = 0;
    backendState.ftpTestByIp["192.168.0.5"] = { ok: false, failureStage: "login", error: "530 should never be called" };
    backendState.ftpTestByIp["192.168.0.23"] = {
      ok: true,
      isXbox: true,
      drives: ["Hdd1", "Usb0"],
      log: ["[TEST] Connection test PASSED."],
    };
    setScanBanners({
      "192.168.0.5": "220-Welcome to Router\r\n220 vsFTPd 3.0.3\r\n",
      "192.168.0.23": "220 Aurora FTP Server ready\r\n",
    });

    await page.getByRole("button", { name: "Tentar Novamente" }).click();
    const successText3 = await waitFor(async () => {
      const el = page.locator("p.text-green-400").first();
      if ((await el.count()) === 0) return null;
      return (await el.innerText()).trim();
    }, 15_000, "sucesso ao conectar no 2o host Xbox");

    assert.match(successText3, /Conectado com sucesso ao Xbox 360 \(192\.168\.0\.23\)/);
    assert.deepEqual(
      backendState.ftpTestCalls.map((c) => c.ip),
      ["192.168.0.23"],
      "non-Xbox router banner must be filtered out before calling /ftp/test",
    );
    process.stdout.write("PASS Scenario 3: scan ignora roteador (vsFTPd multi-linha) e conecta direto no Xbox (192.168.0.23)\n");

    // ── SCENARIO 4: Two generic-banner hosts (1st has no Hdd1/Usb0 -> not_xbox; 2nd is Xbox) -> tries 2nd and succeeds (T2)
    await electronApp.evaluate(({ ipcMain }) => {}); // wait a beat
    await page.waitForTimeout(1600); // wait for modal auto-close timeout
    await electronApp.evaluate(() => {});
    // Reset configured IP so clicking "Enviar via FTP" reopens XboxDiscoveryModal
    await page.evaluate(() => window.godsendApi.setXboxConnection({ xboxIp: "" }));

    backendState.ftpTestCalls.length = 0;
    backendState.ftpTestByIp["192.168.0.5"] = {
      ok: false,
      failureStage: "not_xbox",
      isXbox: false,
      error: "FTP root listing has no Xbox 360 drives (Hdd1/Usb0)",
      log: ["[TEST] Not an Xbox 360 FTP server."],
    };
    backendState.ftpTestByIp["192.168.0.44"] = {
      ok: true,
      isXbox: true,
      drives: ["Usb0"],
      log: ["[TEST] Connection test PASSED."],
    };
    setScanBanners({
      "192.168.0.5": "220 FTP Ready\r\n",
      "192.168.0.44": "220 FTP Ready\r\n",
    });

    await page.evaluate(() => window.mountBrowse());
    await page.getByRole("button", { name: "Halo 3", exact: true }).click();
    await page.getByRole("button", { name: "Enviar via FTP" }).click();

    const successText4 = await waitFor(async () => {
      const el = page.locator("p.text-green-400").first();
      if ((await el.count()) === 0) return null;
      return (await el.innerText()).trim();
    }, 15_000, "sucesso ao avançar para o 2o host genérico Xbox");

    assert.match(successText4, /Conectado com sucesso ao Xbox 360 \(192\.168\.0\.44\)/);
    assert.deepEqual(
      backendState.ftpTestCalls.map((c) => c.ip),
      ["192.168.0.5", "192.168.0.44"],
      "must test first generic host, reject not_xbox, and fall back to second host",
    );
    process.stdout.write("PASS Scenario 4: com dois hosts genericos na porta 21, descarta 1o nao-Xbox e conecta no 2o (192.168.0.44)\n");

    // ── SCENARIO 5: HomePage Network Mode (5a: only non-Xbox router; 5b: generic host refuses login -> does NOT claim "Xbox encontrado")
    await page.evaluate(() => window.godsendApi.setXboxConnection({ xboxIp: "" }));
    backendState.ftpTestCalls.length = 0;
    setScanBanners({
      "192.168.0.5": "220 TP-LINK FTP Server\r\n",
    });

    await page.evaluate(() => window.mountHome());
    await page.getByRole("button", { name: /Preparar Pendrive/i }).click();
    await page.getByRole("button", { name: /Xbox 360/i }).first().click();
    await page.getByRole("button", { name: /RGH/i }).first().click();
    await page.getByRole("button", { name: "Avançar", exact: true }).click();
    await page.getByRole("button", { name: /Enviar direto para o Xbox/i }).click();

    const homeText5a = await waitFor(async () => {
      const el = page.locator("p.text-yellow-500").first();
      if ((await el.count()) === 0) return null;
      const txt = (await el.innerText()).trim();
      return txt.length > 0 ? txt : null;
    }, 15_000, "HomePage aviso quando só roteador responde na porta 21");

    assertLayman(homeText5a, "Scenario 5a HomePage only non-Xbox");
    assert.match(homeText5a, /Nenhum Xbox 360 foi encontrado na rede/i);
    assert.match(homeText5a, /Back.*IP Address/i);
    assert.equal(backendState.ftpTestCalls.length, 0, "should not call /ftp/test for TP-LINK banner");

    // 5b: generic host refuses login -> must NOT assert "Xbox encontrado"
    setScanBanners({
      "192.168.0.5": "220 FTP Ready\r\n",
    });
    backendState.ftpTestByIp["192.168.0.5"] = {
      ok: false,
      failureStage: "login",
      error: "530 Login incorrect",
      log: ["[TEST] Login FAILED: 530 Login incorrect"],
    };
    await page.getByRole("button", { name: "Tentar Novamente" }).click();

    const homeText5b = await waitFor(async () => {
      const el = page.locator("p.text-yellow-500").first();
      if ((await el.count()) === 0) return null;
      const txt = (await el.innerText()).trim();
      return txt.includes("192.168.0.5") ? txt : null;
    }, 15_000, "HomePage aviso para host generico com login recusado");

    assertLayman(homeText5b, "Scenario 5b HomePage generic host login refusal");
    assert.doesNotMatch(homeText5b, /Xbox(?: 360)? encontrado/i);
    assert.match(homeText5b, /não foi possível confirmar se é o Xbox 360/i);
    assert.match(homeText5b, /Back.*IP Address/i);
    process.stdout.write("PASS Scenario 5: HomePage ignora roteador TP-LINK e nao chama host generico de Xbox ao recusar login\n");

    // ── SCENARIO 6: Saved custom FTP credentials + custom scriptsPath are honored and never overwritten, and IP:21 is normalized
    await page.evaluate(() =>
      window.godsendApi.setXboxConnection({
        xboxIp: "",
        ftpUser: "customuser",
        ftpPassword: "custompass",
        ftpScriptsPath: "/Usb0/Aurora/User/Scripts/Utility/GODSend",
        skipRestart: true,
      }),
    );
    await electronApp.evaluate(({ ipcMain }) => {});
    backendState.ftpTestCalls.length = 0;
    backendState.uploadCalls.length = 0;
    setScanBanners({});
    backendState.ftpTestByIp["192.168.0.77"] = (body) => {
      if (body.user === "customuser" && body.password === "custompass") {
        return { ok: true, isXbox: true, drives: ["Usb0"], log: ["[TEST] Connection test PASSED."] };
      }
      return {
        ok: false,
        failureStage: "login",
        error: "530 Login incorrect",
        log: [`[TEST] Connecting to 192.168.0.77:21 as ${body.user}...`, "[TEST] Login FAILED: 530 Login incorrect"],
      };
    };

    await page.evaluate(() => window.mountBrowse());
    await page.getByRole("button", { name: "Halo 3", exact: true }).click();
    await page.getByRole("button", { name: "Enviar via FTP" }).click();
    await page.getByText("Conexão Automática de Rede").waitFor({ state: "visible" });

    // Wait for auto-scan to finish (no hosts) and reveal manual IP input
    const ipInput6 = page.locator('input[placeholder="Ex: 192.168.1.50"]');
    await ipInput6.waitFor({ state: "visible" });
    await ipInput6.fill("192.168.0.77:21");
    await page.getByRole("button", { name: "Conectar", exact: true }).click();

    const successText6 = await waitFor(async () => {
      const el = page.locator("p.text-green-400").first();
      if ((await el.count()) === 0) return null;
      return (await el.innerText()).trim();
    }, 15_000, "sucesso ao conectar com credenciais customizadas e IP:21 normalizado");

    assert.match(successText6, /Conectado com sucesso ao Xbox 360 \(192\.168\.0\.77\)/);
    assert.deepEqual(
      backendState.ftpTestCalls.map((c) => ({ ip: c.ip, user: c.user, password: c.password })),
      [{ ip: "192.168.0.77", user: "customuser", password: "custompass" }],
    );
    assert.equal(backendState.uploadCalls.length, 1);
    assert.equal(backendState.uploadCalls[0].remote_path, "/Usb0/Aurora/User/Scripts/Utility/GODSend");
    const savedConnAfter = await page.evaluate(() => window.godsendApi.getXboxConnection());
    assert.equal(savedConnAfter.ftpUser, "customuser");
    assert.equal(savedConnAfter.ftpPassword, "custompass");
    assert.equal(savedConnAfter.ftpScriptsPath, "/Usb0/Aurora/User/Scripts/Utility/GODSend");
    process.stdout.write("PASS Scenario 6: credenciais e scriptsPath customizados preservados + normalizacao de IP:21\n");

    assert.deepEqual(pageErrors, [], "no unhandled page errors in renderer");
    console.log(
      `PASS: FTP auto-discovery E2E verified (real Electron + BrowsePage + HomePage + preload + xboxFtpHandlers + telemetry=${telemetry.posts.length}, pageErrors=0)`,
    );
  } finally {
    if (electronApp) await electronApp.close().catch(() => {});
    if (viteServer) await viteServer.close().catch(() => {});
    await backend.close().catch(() => {});
    await telemetry.close().catch(() => {});
    fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
