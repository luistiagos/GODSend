const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const Module = require("node:module");

const { hasTechnicalErrorLeak } = require("../../infrastructure/userFriendlyError.js");
const {
  classifyFtpBanner,
  formatDiscoveryFailureMessage,
  formatFtpTestErrorForUser,
  selectXboxCandidateFromScan,
} = require("../../infrastructure/xboxFtpDiscovery.js");

// Loads the compiled handler with backend/net/telemetry optionally replaced.
function createFtpHandlersHarness({
  postReply,
  jobStates = [],
  jobError = "",
  netMock = null,
  localIp = "192.168.0.15",
} = {}) {
  const handlers = new Map();
  const reports = [];
  const events = [];
  const debugLines = [];
  let polls = 0;
  const mocks = {
    os: {
      networkInterfaces: () => ({
        Ethernet: [{ family: "IPv4", internal: false, address: localIp }],
      }),
    },
    "../services/settingsService": {
      getConfiguredXboxIP: () => "192.168.18.177",
      getConfiguredFtpUser: () => "xboxftp",
      getConfiguredFtpPassword: () => "xboxftp",
      getConfiguredFtpScriptsPath: () => "/Hdd1/Aurora/User/Scripts/Utility/GODSend",
      getConfiguredServerPort: () => 8097,
    },
    "../infrastructure/serverLog": { appendAppEvent: (...args) => events.push(args) },
    "../infrastructure/fileSystem": { getAuroraScriptsPath: () => "C:\\app\\aurora-scripts" },
    "../app/window": {
      getMainWindow: () => ({
        isDestroyed: () => false,
        webContents: { send: (ch, line) => { if (ch === "godsend-ftp-debug") debugLines.push(line); } },
      }),
    },
    "../services/auroraPathHelper": {},
    "../services/auroraLibraryService": {},
    "../infrastructure/telemetry": { reportError: (...args) => reports.push(args) },
    "../infrastructure/backendHttp": {
      backendPost: async (url, body) => postReply(url, body),
      backendGet: async (url) => {
        assert.equal(url, "/ftp/jobs");
        const state = jobStates[Math.min(polls++, jobStates.length - 1)];
        const jobs = state ? [{ id: 7, state, error: state === "Error" ? jobError : undefined }] : [];
        return JSON.stringify({ ok: true, jobs });
      },
    },
  };
  if (netMock) {
    mocks.net = netMock;
  }
  const filename = path.resolve(__dirname, "../../ipc/xboxFtpHandlers.js");
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const realRequire = loaded.require.bind(loaded);
  loaded.require = (id) => (Object.hasOwn(mocks, id) ? mocks[id] : realRequire(id));
  loaded._compile(fs.readFileSync(filename, "utf8"), filename);
  loaded.exports.register({ handle: (name, handler) => handlers.set(name, handler) });
  return {
    upload: () => handlers.get("xbox:ftp-scripts")(null, {}),
    ftpTest: (payload) => handlers.get("xbox:ftp-test")(null, payload),
    ftpScan: (subnet) => handlers.get("xbox:ftp-scan")(null, subnet),
    probeFtpHost: loaded.exports.probeFtpHost,
    reports,
    events,
    debugLines,
    polls: () => polls,
  };
}

function createFakeNetForScan(hostBanners) {
  class FakeSocket extends EventEmitter {
    setTimeout() {}
    write() {}
    destroy() {}
    connect(_port, ip) {
      queueMicrotask(() => {
        if (Object.hasOwn(hostBanners, ip)) {
          this.emit("connect");
          const banner = hostBanners[ip];
          if (banner !== null && banner !== "") {
            this.emit("data", Buffer.from(banner, "utf8"));
          } else {
            this.emit("end");
          }
        } else {
          this.emit("error", new Error("ECONNREFUSED"));
        }
      });
    }
  }
  return { Socket: FakeSocket };
}

// ── xbox:ftp-scripts (existing regression coverage) ──────────────────────────

test("xbox:ftp-scripts so diz sucesso depois que o job de envio termina Ready", async () => {
  const h = createFtpHandlersHarness({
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
  const h = createFtpHandlersHarness({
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
  const h = createFtpHandlersHarness({ postReply: () => ({ ok: true, id: 7 }), jobStates: [null] });
  const r = await h.upload();
  assert.equal(r.ok, false);
  assert.match(h.reports[0][3], /missing/);
});

test("xbox:ftp-scripts devolve o motivo e reporta quando o backend nao responde", async () => {
  const h = createFtpHandlersHarness({
    postReply: () => { throw new Error("ECONNREFUSED ao contatar o servidor local em http://127.0.0.1:8097/ftp/upload-scripts"); },
  });
  const r = await h.upload();
  assert.equal(r.ok, false);
  assert.match(r.error, /terminando de iniciar/);
  assert.equal(h.polls(), 0);
  assert.equal(h.reports.length, 1);
  assert.match(h.reports[0][3], /ECONNREFUSED/);
});

// ── T1 & T3: xbox:ftp-test differentiates dial vs login vs not_xbox + telemetry

test("xbox:ftp-test diferencia falha no dial (sem culpar senha) e reporta telemetria sem IP", async () => {
  const h = createFtpHandlersHarness({
    postReply: (url) => {
      assert.equal(url, "/ftp/test");
      return {
        ok: false,
        failureStage: "dial",
        error: "dial tcp 192.168.0.5:21: connectex: No connection could be made",
        log: [
          "[TEST] Connecting to 192.168.0.5:21 as xboxftp...",
          "[TEST] FAILED: dial tcp 192.168.0.5:21: connectex: No connection could be made",
        ],
      };
    },
  });

  const r = await h.ftpTest({ xboxIp: "192.168.0.5", ftpUser: "xboxftp", ftpPassword: "xboxftp" });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "dial");
  assert.equal(hasTechnicalErrorLeak(r.error), false, r.error);
  assert.doesNotMatch(r.error, /recusou.*(?:usuário|senha|credenciais)/i);
  assert.match(r.error, /Back.*IP Address/i);

  assert.equal(h.reports.length, 1);
  const [component, file, method, message, , extraLogs] = h.reports[0];
  assert.equal(component, "electron-main");
  assert.equal(file, "xboxFtpHandlers.ts");
  assert.equal(method, "xbox:ftp-test");
  assert.match(message, /^stage=dial:/);
  assert.doesNotMatch(message, /192\.168\.0\.5/);
  assert.doesNotMatch(extraLogs.join("\n"), /192\.168\.0\.5/);
});

test("xbox:ftp-test diferencia falha no login (mesmo só via r.log legado) e reporta telemetria sem IP", async () => {
  const h = createFtpHandlersHarness({
    postReply: () => ({
      ok: false,
      // Legacy backend shape without explicit failureStage
      log: [
        "[TEST] Connecting to 192.168.0.5:21 as xboxftp...",
        "[TEST] Login FAILED: 530 Login incorrect",
      ],
    }),
  });

  const r = await h.ftpTest({ xboxIp: "192.168.0.5", ftpUser: "xboxftp", ftpPassword: "xboxftp" });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "login");
  assert.equal(hasTechnicalErrorLeak(r.error), false, r.error);
  assert.match(r.error, /usuário ou a senha/i);
  assert.match(r.error, /Back.*IP Address/i);

  assert.equal(h.reports.length, 1);
  assert.match(h.reports[0][3], /^stage=login:.*530 Login incorrect/);
  assert.doesNotMatch(h.reports[0][3], /192\.168\.0\.5/);
});

test("xbox:ftp-test identifica host nao-Xbox (sem Hdd1/Usb0) e reporta telemetria sem IP", async () => {
  const h = createFtpHandlersHarness({
    postReply: () => ({
      ok: false,
      failureStage: "not_xbox",
      error: "FTP root listing has no Xbox 360 drives (Hdd1/Usb0)",
      isXbox: false,
      log: [
        "[TEST] Connecting to 192.168.0.5:21 as xboxftp...",
        "[TEST] Login successful.",
        "[TEST] Not an Xbox 360 FTP server (no Hdd1/Usb0 drives in root directory).",
      ],
    }),
  });

  const r = await h.ftpTest({ xboxIp: "192.168.0.5", ftpUser: "xboxftp", ftpPassword: "xboxftp" });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "not_xbox");
  assert.equal(r.isXbox, false);
  assert.equal(hasTechnicalErrorLeak(r.error), false, r.error);
  assert.match(r.error, /não é o Xbox 360/i);
  assert.match(r.error, /Back.*IP Address/i);

  assert.equal(h.reports.length, 1);
  assert.match(h.reports[0][3], /^stage=not_xbox:/);
  assert.doesNotMatch(h.reports[0][3], /192\.168\.0\.5/);
});

test("xbox:ftp-test reporta falha quando o backend local cai e devolve reason=backend", async () => {
  const h = createFtpHandlersHarness({
    postReply: () => { throw new Error("ECONNREFUSED ao contatar o servidor local em http://127.0.0.1:8097/ftp/test"); },
  });

  const r = await h.ftpTest({ xboxIp: "192.168.0.5", ftpUser: "xboxftp", ftpPassword: "xboxftp" });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "backend");
  assert.equal(hasTechnicalErrorLeak(r.error), false, r.error);
  assert.equal(h.reports.length, 1);
  assert.match(h.reports[0][3], /^stage=backend:.*ECONNREFUSED/);
  assert.doesNotMatch(h.reports[0][3], /192\.168\.0\.5/);
});

test("xbox:ftp-test classifica jsonError HTTP do backend ({state:'Error', message}) como backend", async () => {
  const h = createFtpHandlersHarness({
    postReply: () => ({ state: "Error", message: "ip required" }),
  });

  const r = await h.ftpTest({ xboxIp: "192.168.0.5", ftpUser: "xboxftp", ftpPassword: "xboxftp" });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "backend");
  assert.equal(hasTechnicalErrorLeak(r.error), false, r.error);
  assert.equal(h.reports.length, 1);
  assert.match(h.reports[0][3], /^stage=backend:.*ip required/);
});

test("xbox:ftp-test devolve isXbox e drives no sucesso sem chamar telemetria", async () => {
  const h = createFtpHandlersHarness({
    postReply: () => ({
      ok: true,
      isXbox: true,
      drives: ["Hdd1", "Usb0"],
      log: ["[TEST] Connection test PASSED."],
    }),
  });

  const r = await h.ftpTest({ xboxIp: "192.168.0.23", ftpUser: "xboxftp", ftpPassword: "xboxftp" });
  assert.equal(r.ok, true);
  assert.equal(r.isXbox, true);
  assert.deepEqual(r.drives, ["Hdd1", "Usb0"]);
  assert.equal(h.reports.length, 0);
});

// ── T2: xbox:ftp-scan banner verification + multi-host fallback ──────────────

test("xbox:ftp-scan com dois hosts na porta 21 ignora o primeiro nao-Xbox e devolve o Xbox", async () => {
  const h = createFtpHandlersHarness({
    netMock: createFakeNetForScan({
      "192.168.0.5": "220 vsFTPd 3.0.3\r\n",
      "192.168.0.23": "220 Aurora FTP Server ready\r\n",
    }),
  });

  const scanRes = await h.ftpScan("192.168.0");
  assert.equal(scanRes.ok, true);
  assert.deepEqual(scanRes.hosts, ["192.168.0.23"]);
  assert.deepEqual(scanRes.ignoredHosts, ["192.168.0.5"]);
  assert.equal(scanRes.candidates[0].ip, "192.168.0.23");
  assert.equal(scanRes.candidates[0].classification, "xbox");
  assert.equal(scanRes.candidates[1].ip, "192.168.0.5");
  assert.equal(scanRes.candidates[1].classification, "non-xbox");
});

test("xbox:ftp-scan prioriza banner Xbox antes de banner FTP generico e pula o proprio IP do PC", async () => {
  const h = createFtpHandlersHarness({
    localIp: "192.168.0.15",
    netMock: createFakeNetForScan({
      "192.168.0.5": "220 FTP Ready\r\n",
      "192.168.0.15": "220 FTP Ready\r\n",
      "192.168.0.40": "220 Aurora FTP Server ready\r\n",
    }),
  });

  const scanRes = await h.ftpScan("192.168.0");
  assert.equal(scanRes.ok, true);
  assert.deepEqual(scanRes.hosts, ["192.168.0.40", "192.168.0.5"]);
  assert.ok(!scanRes.hosts.includes("192.168.0.15"), "should skip local PC IP");
});

test("probeFtpHost le banners reais via TCP loopback e classifica Xbox x nao-Xbox", async () => {
  const startBannerServer = (banner) =>
    new Promise((resolve) => {
      const srv = net.createServer((sock) => {
        sock.write(banner);
        sock.on("error", () => {});
      });
      srv.listen(0, "127.0.0.1", () => resolve({ srv, port: srv.address().port }));
    });

  const nonXbox = await startBannerServer("220 TP-LINK FTP Server ready\r\n");
  const xbox = await startBannerServer("220 Aurora FTP Server ready\r\n");
  const startChunkedBannerServer = (chunks) =>
    new Promise((resolve) => {
      const srv = net.createServer((sock) => {
        sock.on("error", () => {});
        sock.write(chunks[0]);
        setTimeout(() => {
          if (!sock.destroyed) sock.write(chunks[1]);
        }, 25);
      });
      srv.listen(0, "127.0.0.1", () => resolve({ srv, port: srv.address().port }));
    });
  const multiNonXbox = await startChunkedBannerServer([
    "220-Welcome to Home Server\r\n",
    "220 vsFTPd 3.0.3\r\n",
  ]);
  const multiXbox = await startChunkedBannerServer([
    "220-Welcome\r\n",
    "220 Aurora FTP Server ready\r\n",
  ]);
  try {
    const h = createFtpHandlersHarness();
    const first = await h.probeFtpHost("127.0.0.1", nonXbox.port, 1000, 1000);
    const second = await h.probeFtpHost("127.0.0.1", xbox.port, 1000, 1000);
    const third = await h.probeFtpHost("127.0.0.1", multiNonXbox.port, 1000, 1000);
    const fourth = await h.probeFtpHost("127.0.0.1", multiXbox.port, 1000, 1000);
    assert.equal(first.classification, "non-xbox");
    assert.equal(second.classification, "xbox");
    assert.equal(third.classification, "non-xbox");
    assert.equal(fourth.classification, "xbox");
  } finally {
    nonXbox.srv.close();
    xbox.srv.close();
    multiNonXbox.srv.close();
    multiXbox.srv.close();
  }
});

test("selectXboxCandidateFromScan tenta o proximo host quando o primeiro generico nao e o Xbox", async () => {
  const scanRes = {
    ok: true,
    hosts: ["192.168.0.5", "192.168.0.23"],
    ignoredHosts: [],
    candidates: [
      { ip: "192.168.0.5", banner: "220 FTP Ready", classification: "unknown" },
      { ip: "192.168.0.23", banner: "220 FTP Ready", classification: "unknown" },
    ],
  };

  // Subcase A: first host accepts login but has no Hdd1/Usb0 (not_xbox); second host is Xbox.
  const testedA = [];
  const resA = await selectXboxCandidateFromScan(scanRes, async (ip) => {
    testedA.push(ip);
    if (ip === "192.168.0.5") {
      return { ok: false, reason: "not_xbox", isXbox: false, error: formatFtpTestErrorForUser("not_xbox") };
    }
    return { ok: true, isXbox: true, drives: ["Hdd1", "Usb0"] };
  });
  assert.deepEqual(testedA, ["192.168.0.5", "192.168.0.23"]);
  assert.equal(resA.ok, true);
  assert.equal(resA.ip, "192.168.0.23");

  // Subcase B: first host refuses login (530); second host is Xbox.
  const testedB = [];
  const resB = await selectXboxCandidateFromScan(scanRes, async (ip) => {
    testedB.push(ip);
    if (ip === "192.168.0.5") {
      return { ok: false, reason: "login", isXbox: false, error: formatFtpTestErrorForUser("login") };
    }
    return { ok: true, isXbox: true, drives: ["Usb0"] };
  });
  assert.deepEqual(testedB, ["192.168.0.5", "192.168.0.23"]);
  assert.equal(resB.ok, true);
  assert.equal(resB.ip, "192.168.0.23");

  // Subcase C: first host accepts login but LIST failed (ok: true, isXbox: false); second host is confirmed Xbox.
  const testedC = [];
  const resC = await selectXboxCandidateFromScan(scanRes, async (ip) => {
    testedC.push(ip);
    if (ip === "192.168.0.5") {
      return { ok: true, isXbox: false };
    }
    return { ok: true, isXbox: true, drives: ["Hdd1"] };
  });
  assert.deepEqual(testedC, ["192.168.0.5", "192.168.0.23"]);
  assert.equal(resC.ok, true);
  assert.equal(resC.ip, "192.168.0.23");
});

// ── T1 & T4: Layman messages match actual failure and guide Back -> IP Address

test("busca automatica e conexao manual mostram a frase certa para dial x login e orientam Back -> IP Address", async () => {
  // Same dial failure in auto vs manual must NEVER claim credentials were refused
  const autoDial = await selectXboxCandidateFromScan(
    {
      ok: true,
      hosts: ["192.168.0.5"],
      candidates: [{ ip: "192.168.0.5", banner: "220 FTP Ready", classification: "unknown" }],
    },
    async () => ({ ok: false, reason: "dial", isXbox: false, error: formatFtpTestErrorForUser("dial") }),
  );
  assert.equal(autoDial.ok, false);
  assert.doesNotMatch(autoDial.message, /recusou.*(?:usuário|senha|credenciais)/i);
  assert.match(autoDial.message, /Back.*IP Address/i);
  assert.equal(hasTechnicalErrorLeak(autoDial.message), false, autoDial.message);

  const manualDial = formatDiscoveryFailureMessage({
    ip: "192.168.0.5",
    source: "manual",
    reason: "dial",
  });
  assert.doesNotMatch(manualDial, /recusou.*(?:usuário|senha|credenciais)/i);
  assert.match(manualDial, /Back.*IP Address/i);
  assert.equal(hasTechnicalErrorLeak(manualDial), false, manualDial);

  // Unknown-banner login failure in auto-discovery must NOT assert "Xbox encontrado"
  const autoUnknownLogin = await selectXboxCandidateFromScan(
    {
      ok: true,
      hosts: ["192.168.0.5"],
      candidates: [{ ip: "192.168.0.5", banner: "220 FTP Ready", classification: "unknown" }],
    },
    async () => ({ ok: false, reason: "login", isXbox: false, error: formatFtpTestErrorForUser("login") }),
  );
  assert.equal(autoUnknownLogin.ok, false);
  assert.doesNotMatch(autoUnknownLogin.message, /Xbox(?: 360)? encontrado/i);
  assert.match(autoUnknownLogin.message, /não foi possível confirmar se é o Xbox 360/i);
  assert.match(autoUnknownLogin.message, /Back.*IP Address/i);
  assert.equal(hasTechnicalErrorLeak(autoUnknownLogin.message), false, autoUnknownLogin.message);

  // Confirmed Xbox banner + login failure accurately says Xbox refused default credentials
  const autoXboxLogin = await selectXboxCandidateFromScan(
    {
      ok: true,
      hosts: ["192.168.0.23"],
      candidates: [{ ip: "192.168.0.23", banner: "220 Aurora FTP Server ready", classification: "xbox" }],
    },
    async () => ({ ok: false, reason: "login", isXbox: false, error: formatFtpTestErrorForUser("login") }),
  );
  assert.equal(autoXboxLogin.ok, false);
  assert.match(autoXboxLogin.message, /Xbox 360 encontrado no IP 192\.168\.0\.23/i);
  assert.match(autoXboxLogin.message, /usuário e a senha padrão/i);
  assert.match(autoXboxLogin.message, /Back.*IP Address/i);
  assert.equal(hasTechnicalErrorLeak(autoXboxLogin.message), false, autoXboxLogin.message);

  // Manual login failure also reports credential refusal + Back -> IP Address
  const manualLogin = formatDiscoveryFailureMessage({
    ip: "192.168.0.23",
    source: "manual",
    reason: "login",
  });
  assert.match(manualLogin, /usuário e a senha padrão/i);
  assert.match(manualLogin, /Back.*IP Address/i);
  assert.equal(hasTechnicalErrorLeak(manualLogin), false, manualLogin);

  // Only non-Xbox hosts found on subnet
  const onlyNonXbox = await selectXboxCandidateFromScan(
    {
      ok: true,
      hosts: [],
      ignoredHosts: ["192.168.0.5"],
      candidates: [{ ip: "192.168.0.5", banner: "220 vsFTPd 3.0.3", classification: "non-xbox" }],
    },
    async () => { throw new Error("should not test non-xbox host"); },
  );
  assert.equal(onlyNonXbox.ok, false);
  assert.match(onlyNonXbox.message, /Nenhum Xbox 360 foi encontrado/i);
  assert.match(onlyNonXbox.message, /Back.*IP Address/i);
  assert.equal(hasTechnicalErrorLeak(onlyNonXbox.message), false, onlyNonXbox.message);

  // Banner classification sanity checks + leak checks on every reason
  assert.equal(classifyFtpBanner("220 Aurora FTP Server ready"), "xbox");
  assert.equal(classifyFtpBanner("220 vsFTPd 3.0.3"), "non-xbox");
  assert.equal(classifyFtpBanner("HTTP/1.1 400 Bad Request"), "non-xbox");
  assert.equal(classifyFtpBanner(""), "non-xbox");
  assert.equal(classifyFtpBanner("220 FTP Ready"), "unknown");

  for (const reason of ["dial", "login", "not_xbox", "backend", "missing_ip"]) {
    const msg = formatFtpTestErrorForUser(reason);
    assert.equal(hasTechnicalErrorLeak(msg), false, `leak in ${reason}: ${msg}`);
  }
});
