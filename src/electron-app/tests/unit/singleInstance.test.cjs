const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { focusMainWindow, setMainWindowRef } = require("../../app/window.js");

test("focusMainWindow restaura, exibe e foca janela minimizada ou oculta", () => {
  let restored = false;
  let shown = false;
  let focused = false;
  let minimized = true;
  let visible = false;

  const mockWindow = {
    isDestroyed: () => false,
    isMinimized: () => minimized,
    isVisible: () => visible,
    restore: () => {
      restored = true;
      minimized = false;
    },
    show: () => {
      shown = true;
      visible = true;
    },
    focus: () => {
      focused = true;
    },
  };

  // Inject mock window using setMainWindowForTesting
  const { setMainWindowForTesting } = require("../../app/window.js");
  setMainWindowForTesting(mockWindow);

  focusMainWindow();

  assert.equal(restored, true, "deve restaurar janela se minimizada");
  assert.equal(shown, true, "deve exibir janela se oculta na bandeja");
  assert.equal(focused, true, "deve dar foco na janela");

  // Clean up
  setMainWindowForTesting(null);
});

test("focusMainWindow ignora chamada com janela nula ou destruída", () => {
  const { setMainWindowForTesting } = require("../../app/window.js");
  setMainWindowForTesting(null);
  assert.doesNotThrow(() => focusMainWindow());

  setMainWindowForTesting({
    isDestroyed: () => true,
    restore: () => { throw new Error("não deve chamar restore em destruída"); },
    show: () => { throw new Error("não deve chamar show em destruída"); },
    focus: () => { throw new Error("não deve chamar focus em destruída"); },
  });
  assert.doesNotThrow(() => focusMainWindow());
  setMainWindowForTesting(null);
});

test("configuração portátil usa unpackDirName: true para isolar cada execução", () => {
  const pkgPath = path.resolve(__dirname, "../../package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));

  assert.equal(
    pkg.build?.portable?.unpackDirName,
    true,
    "unpackDirName deve ser true para que o electron-builder não defina pasta fixa em %TEMP% que apaga binários de outras instâncias",
  );
});

test("main.ts invoca requestSingleInstanceLock antes de registrar esquemas ou subir UI", () => {
  const mainPath = path.resolve(__dirname, "../../main.ts");
  const mainSrc = fs.readFileSync(mainPath, "utf8");

  assert.match(
    mainSrc,
    /app\.requestSingleInstanceLock\(\)/,
    "main.ts deve chamar app.requestSingleInstanceLock()",
  );
  assert.match(
    mainSrc,
    /if\s*\(!gotSingleInstanceLock\)[\s\S]*?app\.quit\(\);/,
    "segunda instância deve chamar app.quit() imediatamente",
  );
});

// second-instance com o renderer travado abre o aviso na hora
// ([[electron-renderer-tela-branca-travada-na-abertura_2026-12-14T23-29]]).
function secondInstanceSetup() {
  const { EventEmitter } = require("node:events");
  const { watchRendererHealth } = require("../../app/window.js");
  const wc = new EventEmitter();
  wc.isCrashed = () => false;
  wc.isLoading = () => false;
  wc.getOSProcessId = () => 1;
  const win = new EventEmitter();
  win.webContents = wc;
  const state = { visible: false, focused: 0 };
  win.isDestroyed = () => false;
  win.isMinimized = () => false;
  win.isVisible = () => state.visible;
  win.restore = () => {};
  win.show = () => { state.visible = true; };
  win.focus = () => { state.focused++; };
  const dialogs = [];
  const timers = [];
  const health = watchRendererHealth(win, {
    log: () => {},
    report: () => {},
    isQuitting: () => false,
    metrics: () => [],
    setTimer: (fn, ms) => { const h = { fn, ms }; timers.push(h); return h; },
    clearTimer: () => {},
    showDialog: (w, options) => new Promise(() => dialogs.push(options)),
    quit: () => {},
  });
  const logs = [];
  const { setMainWindowForTesting, restoreMainWindowForSecondInstance } = require("../../app/window.js");
  setMainWindowForTesting(win, health);
  const run = () => restoreMainWindowForSecondInstance((cat, msg) => logs.push(`${cat} ${msg}`));
  return { wc, state, dialogs, logs, run, cleanup: () => setMainWindowForTesting(null) };
}

test("second-instance com o renderer travado foca a janela e abre o aviso na hora", () => {
  const s = secondInstanceSetup();
  s.wc.emit("unresponsive");
  s.run();
  assert.equal(s.dialogs.length, 1, "sem esperar o atraso de 10 s");
  assert.equal(s.state.visible, true);
  assert.ok(s.state.focused >= 1);
  assert.match(s.logs[0], /^LIFECYCLE second-instance event received; .* unresponsive=true$/);
  s.cleanup();
});

test("second-instance com o renderer saudavel so foca, sem aviso", () => {
  const s = secondInstanceSetup();
  s.run();
  assert.equal(s.dialogs.length, 0);
  assert.equal(s.state.visible, true);
  assert.equal(s.state.focused, 1);
  assert.equal(
    s.logs[0],
    "LIFECYCLE second-instance event received; restoring and focusing window minimized=false visible=false crashed=false loading=false unresponsive=false",
  );
  s.cleanup();
});

test("second-instance sem janela so loga", () => {
  const { setMainWindowForTesting, restoreMainWindowForSecondInstance } = require("../../app/window.js");
  setMainWindowForTesting(null);
  const logs = [];
  assert.doesNotThrow(() => restoreMainWindowForSecondInstance((cat, msg) => logs.push(`${cat} ${msg}`)));
  assert.deepEqual(logs, ["LIFECYCLE second-instance event received; restoring and focusing window window=none"]);
});
