const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");

const {
  attachCloseToTray,
  attachInitialWindowReveal,
  MAIN_WINDOW_BACKGROUND_COLOR,
  MAIN_WINDOW_TITLE,
} = require("../../app/window.js");

function setup({ quitting = false } = {}) {
  const win = new EventEmitter();
  win.hides = 0;
  win.hide = () => { win.hides++; };
  const notes = [];
  attachCloseToTray(win, {
    isQuitting: () => quitting,
    notify: (title, content) => notes.push({ title, content }),
    log: () => {},
  });
  const close = () => {
    const event = { prevented: false, preventDefault() { this.prevented = true; } };
    win.emit("close", event);
    return event;
  };
  return { win, notes, close };
}

test("minimizar nao esconde a janela (fica na barra de tarefas)", () => {
  const { win } = setup();
  win.emit("minimize");
  assert.equal(win.hides, 0);
});

test("fechar esconde na bandeja e avisa so na primeira vez", () => {
  const { win, notes, close } = setup();
  assert.equal(close().prevented, true);
  assert.equal(close().prevented, true);
  assert.equal(win.hides, 2);
  assert.equal(notes.length, 1);
  assert.match(notes[0].title, /continua aberto/);
});

test("fechar durante o Sair deixa a janela fechar sem aviso", () => {
  const { win, notes, close } = setup({ quitting: true });
  assert.equal(close().prevented, false);
  assert.equal(win.hides, 0);
  assert.equal(notes.length, 0);
});

test("attachInitialWindowReveal exibe uma vez no ready-to-show e cancela fallback", () => {
  assert.equal(MAIN_WINDOW_TITLE, "Xbox 360 Companion");
  assert.equal(MAIN_WINDOW_BACKGROUND_COLOR, "#1f1f23");
  const win = new EventEmitter();
  let maximized = 0;
  let shown = 0;
  win.maximize = () => { maximized++; };
  win.show = () => { shown++; };
  win.isDestroyed = () => false;

  const timers = [];
  attachInitialWindowReveal(win, {
    setTimer: (fn, ms) => { const h = { fn, ms, cleared: false }; timers.push(h); return h; },
    clearTimer: (h) => { h.cleared = true; },
  });
  assert.equal(shown, 0);
  assert.equal(timers.length, 1);

  win.emit("ready-to-show");
  assert.equal(maximized, 1);
  assert.equal(shown, 1);
  assert.equal(timers[0].cleared, true);

  // Timer atrasado nao exibe segunda vez
  timers[0].fn();
  assert.equal(shown, 1);
});

test("attachInitialWindowReveal revela pelo fallback se ready-to-show atrasar e ignora janela fechada", () => {
  const win = new EventEmitter();
  let shown = 0;
  win.maximize = () => {};
  win.show = () => { shown++; };
  win.isDestroyed = () => false;

  const timers = [];
  attachInitialWindowReveal(win, {
    setTimer: (fn, ms) => { const h = { fn, ms, cleared: false }; timers.push(h); return h; },
    clearTimer: (h) => { h.cleared = true; },
    fallbackMs: 4000,
  });
  timers[0].fn();
  assert.equal(shown, 1);

  const closedWin = new EventEmitter();
  let closedShown = 0;
  closedWin.maximize = () => {};
  closedWin.show = () => { closedShown++; };
  closedWin.isDestroyed = () => false;
  const closedTimers = [];
  attachInitialWindowReveal(closedWin, {
    setTimer: (fn, ms) => { const h = { fn, ms, cleared: false }; closedTimers.push(h); return h; },
    clearTimer: (h) => { h.cleared = true; },
  });
  closedWin.emit("closed");
  assert.equal(closedTimers[0].cleared, true);
  assert.equal(closedShown, 0);
});
