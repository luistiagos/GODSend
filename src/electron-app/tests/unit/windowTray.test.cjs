const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");

const { attachCloseToTray } = require("../../app/window.js");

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
