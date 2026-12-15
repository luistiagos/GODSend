const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");

const { watchRendererHealth, RENDERER_HANG_DIALOG_DELAY_MS } = require("../../app/window.js");

function setup({ quitting = false, destroyed = false, metrics = () => [], pid = 4242 } = {}) {
  const wc = new EventEmitter();
  wc.reloads = 0;
  wc.reload = () => { wc.reloads++; };
  wc.crashes = 0;
  wc.forcefullyCrashRenderer = () => { wc.crashes++; };
  wc.getOSProcessId = typeof pid === "function" ? pid : () => pid;
  const win = new EventEmitter();
  win.webContents = wc;
  const state = { quitting, destroyed, visible: true, minimized: false, quits: 0 };
  win.isDestroyed = () => state.destroyed;
  win.isMinimized = () => state.minimized;
  win.isVisible = () => state.visible;
  win.restore = () => { state.minimized = false; };
  win.show = () => { state.visible = true; };
  win.focus = () => {};
  const logs = [];
  const reports = [];
  const extras = [];
  const clock = { t: 1_000_000 };
  // Fake timers: nothing fires until the test calls fireTimers().
  const timers = [];
  const pendingTimers = () => timers.filter((h) => !h.cleared && !h.fired);
  const fireTimers = () => pendingTimers().forEach((h) => { h.fired = true; h.fn(); });
  // Fake dialog: each call waits until the test answers it.
  const dialogs = [];
  const health = watchRendererHealth(win, {
    log: (cat, msg) => logs.push(`${cat} ${msg}`),
    report: (component, file, method, message, extraLogs) => {
      reports.push({ component, file, method, message });
      extras.push(extraLogs);
    },
    now: () => clock.t,
    isQuitting: () => state.quitting,
    metrics,
    setTimer: (fn, ms) => { const h = { fn, ms, cleared: false, fired: false }; timers.push(h); return h; },
    clearTimer: (h) => { h.cleared = true; },
    showDialog: (w, options) => new Promise((resolve) => dialogs.push({ win: w, options, resolve })),
    quit: () => { state.quits++; },
  });
  return { win, wc, logs, reports, extras, clock, state, timers, pendingTimers, fireTimers, dialogs, health };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

// Hang -> delay elapses -> dialog open; returns the dialog.
function hangUntilDialog(s) {
  s.wc.emit("unresponsive");
  s.fireTimers();
  assert.equal(s.dialogs.length >= 1, true, "o aviso abriu");
  return s.dialogs.at(-1);
}

async function answer(s, dialog, response) {
  dialog.resolve({ response, checkboxChecked: false });
  await flush();
}

const crash = (wc, reason = "crashed", exitCode = -1073741819) =>
  wc.emit("render-process-gone", {}, { reason, exitCode });

test("render-process-gone loga, reporta e recarrega a janela", () => {
  const { wc, logs, reports } = setup();
  crash(wc);
  assert.deepEqual(logs, [
    "RENDERER render-process-gone reason=crashed exitCode=-1073741819",
    "RENDERER reloading after render-process-gone",
  ]);
  assert.deepEqual(reports, [{
    component: "electron-main",
    file: "window.ts",
    method: "render-process-gone",
    message: "renderer gone: reason=crashed exitCode=-1073741819",
  }]);
  assert.equal(wc.reloads, 1);
});

test("render-process-gone clean-exit ou durante o Quit loga mas nao reporta nem recarrega", () => {
  const clean = setup();
  crash(clean.wc, "clean-exit", 0);
  assert.deepEqual(clean.logs, ["RENDERER render-process-gone reason=clean-exit exitCode=0"]);
  assert.equal(clean.reports.length, 0);
  assert.equal(clean.wc.reloads, 0);

  const quitting = setup({ quitting: true });
  crash(quitting.wc);
  assert.equal(quitting.reports.length, 0);
  assert.equal(quitting.wc.reloads, 0);
});

test("render-process-gone com janela destruida reporta mas nao recarrega", () => {
  const { wc, reports } = setup({ destroyed: true });
  crash(wc);
  assert.equal(reports.length, 1);
  assert.equal(wc.reloads, 0);
});

test("trava contra laco: no maximo uma recarga a cada 60 s", () => {
  const { wc, logs, clock } = setup();
  crash(wc);
  assert.equal(wc.reloads, 1);

  clock.t += 59_000;
  crash(wc);
  assert.equal(wc.reloads, 1, "segundo crash em menos de 60 s nao recarrega");
  assert.equal(logs.at(-1), "RENDERER not reloading: crash loop");

  clock.t += 61_000;
  crash(wc);
  assert.equal(wc.reloads, 2, "passados 60 s da ultima recarga, recarrega de novo");
});

test("reload que lanca nao escapa do handler", () => {
  const { wc, logs } = setup();
  wc.reload = () => { throw new Error("boom"); };
  assert.doesNotThrow(() => crash(wc));
  assert.equal(logs.at(-1), "RENDERER reload failed: boom");
});

test("unresponsive loga e reporta; responsive loga a duracao e reporta que voltou", () => {
  const { wc, logs, reports, extras, clock } = setup();
  wc.emit("unresponsive");
  clock.t += 40_000;
  wc.emit("responsive");
  assert.deepEqual(logs, [
    "RENDERER unresponsive stage=created +0 ms renderer=unknown gpu=unknown",
    "RENDERER responsive after 40000 ms",
  ]);
  assert.deepEqual(reports.map((r) => [r.method, r.message]), [
    ["unresponsive", "renderer unresponsive stage=created"],
    ["responsive", "renderer responsive again stage=created"],
  ]);
  assert.deepEqual(extras[1], ["responsive after 40000 ms"]);
});

test("responsive sem unresponsive antes so loga, nao reporta", () => {
  const { wc, logs, reports } = setup();
  wc.emit("responsive");
  assert.deepEqual(logs, ["RENDERER responsive"]);
  assert.equal(reports.length, 0);
});

test("etapas da carga: loga cada uma uma vez e o unresponsive diz a ultima", () => {
  const { wc, logs, reports, extras, clock } = setup();
  clock.t += 100;
  wc.emit("did-start-loading");
  clock.t += 250;
  wc.emit("dom-ready");
  wc.emit("dom-ready");
  clock.t += 5_000;
  wc.emit("unresponsive");
  assert.deepEqual(logs, [
    "RENDERER stage did-start-loading +100 ms",
    "RENDERER stage dom-ready +350 ms",
    "RENDERER unresponsive stage=dom-ready +350 ms renderer=unknown gpu=unknown",
  ]);
  assert.equal(reports[0].message, "renderer unresponsive stage=dom-ready");
  assert.equal(extras[0][0], "stage=dom-ready +350 ms");
});

test("recarga (did-start-loading de novo) recomeca a sequencia de etapas", () => {
  const { wc, logs } = setup();
  wc.emit("did-start-loading");
  wc.emit("did-finish-load");
  wc.emit("did-start-loading");
  wc.emit("did-finish-load");
  assert.deepEqual(logs, [
    "RENDERER stage did-start-loading +0 ms",
    "RENDERER stage did-finish-load +0 ms",
    "RENDERER stage did-start-loading +0 ms",
    "RENDERER stage did-finish-load +0 ms",
  ]);
});

test("ready-to-show da janela vira a etapa", () => {
  const { win, wc, reports, clock } = setup();
  wc.emit("did-finish-load");
  clock.t += 700;
  win.emit("ready-to-show");
  wc.emit("unresponsive");
  assert.equal(reports[0].message, "renderer unresponsive stage=ready-to-show");
});

test("metricas do renderer (pid do webContents) e da GPU na linha e nos extraLogs", () => {
  const metrics = () => [
    { pid: 1, type: "Browser", creationTime: 990_000, cpu: { cumulativeCPUUsage: 3, percentCPUUsage: 0 }, memory: { workingSetSize: 1 } },
    { pid: 4242, type: "Tab", creationTime: 970_000, cpu: { cumulativeCPUUsage: 29.46, percentCPUUsage: 0 }, memory: { workingSetSize: 180_000 } },
    { pid: 7, type: "GPU", creationTime: 980_000, cpu: { cumulativeCPUUsage: 0.04, percentCPUUsage: 0 }, memory: { workingSetSize: 90_000 } },
  ];
  const { wc, logs, extras } = setup({ metrics });
  wc.emit("unresponsive");
  const r = "renderer cpuSec=29.5 ageSec=30.0 memKB=180000";
  const g = "gpu cpuSec=0.0 ageSec=20.0 memKB=90000";
  assert.equal(logs.at(-1), `RENDERER unresponsive stage=created +0 ms ${r} ${g}`);
  assert.deepEqual(extras[0], ["stage=created +0 ms", r, g]);
});

test("metrics que lanca vira metrics=unavailable; getOSProcessId que lanca vira renderer=unknown", () => {
  const broken = setup({ metrics: () => { throw new Error("boom"); } });
  assert.doesNotThrow(() => broken.wc.emit("unresponsive"));
  assert.equal(broken.logs.at(-1), "RENDERER unresponsive stage=created +0 ms metrics=unavailable");
  assert.deepEqual(broken.extras[0], ["stage=created +0 ms", "metrics=unavailable"]);

  const noPid = setup({
    metrics: () => [{ pid: 4242, type: "Tab", creationTime: 1_000_000, cpu: {}, memory: { workingSetSize: 1 } }],
    pid: () => { throw new Error("gone"); },
  });
  noPid.wc.emit("unresponsive");
  assert.equal(noPid.logs.at(-1), "RENDERER unresponsive stage=created +0 ms renderer=unknown gpu=unknown");
});

test("did-fail-load loga so o frame principal e ignora ERR_ABORTED", () => {
  const { wc, logs } = setup();
  wc.emit("did-fail-load", {}, -3, "ERR_ABORTED", "file:///a", true);
  wc.emit("did-fail-load", {}, -6, "ERR_FILE_NOT_FOUND", "file:///iframe", false);
  wc.emit("did-fail-load", {}, -6, "ERR_FILE_NOT_FOUND", "file:///index.html", true);
  assert.deepEqual(logs, ["RENDERER did-fail-load code=-6 desc=ERR_FILE_NOT_FOUND url=file:///index.html"]);
});

test("console-message loga so nivel error, truncado e com teto por sessao", () => {
  const { wc, logs } = setup();
  const msg = (level, message) => wc.emit("console-message", { level, message, sourceId: "app.js", lineNumber: 7 });

  msg("warning", "aviso");
  msg("info", "info");
  assert.equal(logs.length, 0);

  msg("error", "x".repeat(1000));
  assert.equal(logs[0], `RENDERER console error ${`app.js:7 ${"x".repeat(1000)}`.slice(0, 500)}`);

  for (let i = 0; i < 60; i++) msg("error", `erro ${i}`);
  assert.equal(logs.length, 50, "teto de 50 linhas de console error por sessao");
  assert.equal(logs.at(-1), "RENDERER console error app.js:7 erro 48");
});

// Aviso de renderer travado ([[electron-renderer-tela-branca-travada-na-abertura_2026-12-14T23-29]]).

test("travado alem do atraso: abre o aviso 1x, em portugues, com as 3 opcoes", () => {
  const s = setup();
  s.wc.emit("unresponsive");
  assert.equal(s.dialogs.length, 0, "nada antes do atraso");
  assert.deepEqual(s.pendingTimers().map((h) => h.ms), [RENDERER_HANG_DIALOG_DELAY_MS]);
  assert.equal(RENDERER_HANG_DIALOG_DELAY_MS, 10_000);
  s.fireTimers();
  assert.equal(s.dialogs.length, 1);
  const { win, options } = s.dialogs[0];
  assert.equal(win, s.win, "o aviso e filho da janela travada");
  assert.equal(options.type, "warning");
  assert.equal(options.title, "Xbox 360 Companion");
  assert.equal(options.message, "O Xbox 360 Companion parou de responder");
  assert.deepEqual(options.buttons, ["Recarregar a janela", "Esperar", "Fechar o app"]);
  assert.equal(options.defaultId, 0);
  assert.equal(options.cancelId, 1);
  assert.equal(options.noLink, true);
  assert.match(options.detail, /downloads continuam/);
  assert.match(options.detail, /antivírus/);
  assert.equal(options.signal.aborted, false);
});

test("aviso com a janela escondida na bandeja mostra a janela antes", () => {
  const s = setup();
  s.state.visible = false;
  s.state.minimized = true;
  hangUntilDialog(s);
  assert.equal(s.state.visible, true);
  assert.equal(s.state.minimized, false);
});

test("responsive antes do atraso: nenhum aviso", () => {
  const s = setup();
  s.wc.emit("unresponsive");
  s.wc.emit("responsive");
  assert.equal(s.pendingTimers().length, 0, "timer cancelado");
  s.fireTimers();
  assert.equal(s.dialogs.length, 0);
});

test("responsive com o aviso aberto aborta o aviso e nao faz mais nada", async () => {
  const s = setup();
  const d = hangUntilDialog(s);
  s.wc.emit("responsive");
  assert.equal(d.options.signal.aborted, true);
  await answer(s, d, 1); // o Electron resolve o aviso abortado como cancelado (cancelId)
  assert.equal(s.logs.at(-1), "RENDERER hang dialog choice=aborted");
  assert.equal(s.pendingTimers().length, 0, "abortado nao rearma");
  assert.equal(s.wc.crashes, 0);
  assert.equal(s.state.quits, 0);
});

test("render-process-gone com o aviso aberto tambem aborta o aviso", () => {
  const s = setup();
  const d = hangUntilDialog(s);
  crash(s.wc);
  assert.equal(d.options.signal.aborted, true);
  assert.equal(s.health.isUnresponsive(), false);
});

test("resposta 0 (Recarregar): 1 crash forcado e 1 recarga, sem report renderer gone, mesmo dentro da trava de 60 s", async () => {
  const s = setup();
  crash(s.wc); // crash real: recarrega e arma a trava de 60 s
  assert.equal(s.wc.reloads, 1);
  assert.equal(s.reports.length, 1);

  s.clock.t += 5_000;
  s.wc.forcefullyCrashRenderer = () => { s.wc.crashes++; crash(s.wc, "killed", 1003); };
  const d = hangUntilDialog(s);
  await answer(s, d, 0);

  assert.equal(s.wc.crashes, 1);
  assert.equal(s.wc.reloads, 2, "exatamente uma recarga a mais");
  assert.deepEqual(s.reports.map((r) => r.message).filter((m) => m.startsWith("renderer gone")), [
    "renderer gone: reason=crashed exitCode=-1073741819",
  ], "o crash pedido pelo usuario nao vira report");
  assert.ok(s.logs.includes("RENDERER hang dialog choice=reload"));
  assert.ok(s.logs.includes("RENDERER render-process-gone reason=killed exitCode=1003 (hang recovery requested by the user)"));
  assert.equal(s.logs.at(-1), "RENDERER reloading after hang recovery");
  assert.equal(s.health.isUnresponsive(), false);

  // A recuperacao consome o flag: o crash real seguinte volta a reportar (e respeita a trava).
  s.clock.t += 1_000;
  crash(s.wc);
  assert.equal(s.reports.filter((r) => r.message.startsWith("renderer gone")).length, 2);
  assert.equal(s.wc.reloads, 2, "crash real 6 s depois do primeiro: trava de laco");
});

test("resposta 0 com render-process-gone assincrono: o flag espera o evento", async () => {
  const s = setup();
  const d = hangUntilDialog(s);
  await answer(s, d, 0);
  assert.equal(s.wc.crashes, 1);
  assert.equal(s.wc.reloads, 0, "recarrega so quando o renderer morre");
  crash(s.wc, "killed", 1003);
  assert.equal(s.wc.reloads, 1);
  assert.equal(s.reports.filter((r) => r.method === "render-process-gone").length, 0);
});

test("forcefullyCrashRenderer que lanca: loga e o proximo crash real volta a reportar", async () => {
  const s = setup();
  s.wc.forcefullyCrashRenderer = () => { throw new Error("no view"); };
  const d = hangUntilDialog(s);
  await answer(s, d, 0);
  assert.equal(s.logs.at(-1), "RENDERER forcefullyCrashRenderer failed: no view");
  crash(s.wc);
  assert.equal(s.reports.filter((r) => r.method === "render-process-gone").length, 1);
});

test("resposta 1 (Esperar): nada e feito e o aviso volta depois de novo atraso se continuar travado", async () => {
  const s = setup();
  const d = hangUntilDialog(s);
  await answer(s, d, 1);
  assert.equal(s.logs.at(-1), "RENDERER hang dialog choice=wait");
  assert.equal(s.wc.crashes, 0);
  assert.equal(s.state.quits, 0);
  assert.deepEqual(s.pendingTimers().map((h) => h.ms), [RENDERER_HANG_DIALOG_DELAY_MS], "rearmado");
  s.fireTimers();
  assert.equal(s.dialogs.length, 2, "o aviso voltou");

  await answer(s, s.dialogs[1], 1);
  s.wc.emit("responsive");
  s.fireTimers();
  assert.equal(s.dialogs.length, 2, "voltou a responder: sem mais aviso");
});

test("resposta 2 (Fechar o app): quit 1x", async () => {
  const s = setup();
  const d = hangUntilDialog(s);
  await answer(s, d, 2);
  assert.equal(s.logs.at(-1), "RENDERER hang dialog choice=quit");
  assert.equal(s.state.quits, 1);
  assert.equal(s.wc.crashes, 0);
  assert.equal(s.pendingTimers().length, 0);
});

test("saindo ou janela destruida: nenhum aviso", () => {
  const quitting = setup();
  quitting.wc.emit("unresponsive");
  quitting.state.quitting = true;
  quitting.fireTimers();
  assert.equal(quitting.dialogs.length, 0);

  const destroyed = setup();
  destroyed.wc.emit("unresponsive");
  destroyed.state.destroyed = true;
  destroyed.fireTimers();
  destroyed.health.showHangDialogNow();
  assert.equal(destroyed.dialogs.length, 0);
});

test("resposta depois que o app comecou a sair nao age", async () => {
  const s = setup();
  const d = hangUntilDialog(s);
  s.state.quitting = true;
  await answer(s, d, 0);
  assert.equal(s.wc.crashes, 0);
  assert.equal(s.pendingTimers().length, 0);
});

test("nunca dois avisos: unresponsive repetido e pedido imediato com aviso aberto", () => {
  const s = setup();
  s.wc.emit("unresponsive");
  s.wc.emit("unresponsive");
  assert.equal(s.pendingTimers().length, 1, "um timer so");
  s.fireTimers();
  s.wc.emit("unresponsive");
  s.health.showHangDialogNow();
  s.fireTimers();
  assert.equal(s.dialogs.length, 1);
});

test("showHangDialogNow: travado abre na hora; saudavel nao abre", () => {
  const healthy = setup();
  assert.equal(healthy.health.isUnresponsive(), false);
  healthy.health.showHangDialogNow();
  assert.equal(healthy.dialogs.length, 0);

  const hung = setup();
  hung.wc.emit("unresponsive");
  assert.equal(hung.health.isUnresponsive(), true);
  hung.health.showHangDialogNow();
  assert.equal(hung.dialogs.length, 1, "sem esperar o atraso");
  assert.equal(hung.pendingTimers().length, 0, "o timer pendente foi cancelado");
});

test("showDialog que falha: loga e libera um proximo aviso", async () => {
  const s = setup();
  const d = hangUntilDialog(s);
  d.resolve(Promise.reject(new Error("no display")));
  await flush();
  assert.equal(s.logs.at(-1), "RENDERER hang dialog failed: no display");
  s.health.showHangDialogNow();
  assert.equal(s.dialogs.length, 2, "o aviso pode abrir de novo");
});
