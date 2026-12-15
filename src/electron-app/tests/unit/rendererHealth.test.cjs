const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");

const { watchRendererHealth } = require("../../app/window.js");

function setup({ quitting = false, destroyed = false, metrics = () => [], pid = 4242 } = {}) {
  const wc = new EventEmitter();
  wc.reloads = 0;
  wc.reload = () => { wc.reloads++; };
  wc.getOSProcessId = typeof pid === "function" ? pid : () => pid;
  const win = new EventEmitter();
  win.webContents = wc;
  win.isDestroyed = () => destroyed;
  const logs = [];
  const reports = [];
  const extras = [];
  const clock = { t: 1_000_000 };
  watchRendererHealth(win, {
    log: (cat, msg) => logs.push(`${cat} ${msg}`),
    report: (component, file, method, message, extraLogs) => {
      reports.push({ component, file, method, message });
      extras.push(extraLogs);
    },
    now: () => clock.t,
    isQuitting: () => quitting,
    metrics,
  });
  return { win, wc, logs, reports, extras, clock };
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
