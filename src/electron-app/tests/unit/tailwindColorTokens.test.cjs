// Cores usadas em renderer/ precisam estar em tailwind.config.js theme.extend.colors,
// senao o Tailwind nao gera a classe e o elemento sai sem cor
// ([[renderer-cor-destructive-nao-existe-no-tailwind-erros-e-avisos-saem-sem_2026-12-10T15-07]]).
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const postcss = require("postcss");
const tailwind = require("tailwindcss");

const app = path.resolve(__dirname, "../..");
const base = require(path.join(app, "tailwind.config.js"));

// [cor, seletor esperado no CSS]; acrescente aqui as cores novas.
const SELECTORS = [
  ["destructive", ".text-destructive"],
  ["destructive", ".bg-destructive\\/10"],
  ["destructive", ".bg-destructive\\/20"],
  ["destructive", ".border-destructive\\/40"],
  ["destructive", ".accent-destructive"],
  ["destructive", ".hover\\:text-destructive:hover"],
  ["popover", ".bg-popover"],
  ["card", ".bg-card"],
  ["card", ".bg-card\\/60"],
  ["card", ".hover\\:bg-card\\/90:hover"],
];

let cssPromise;
function generatedCss() {
  // content ABSOLUTO e com "/" (o glob do Tailwind no Windows nao aceita "\\")
  const cfg = { ...base, content: [path.join(app, "renderer/**/*.{js,jsx,ts,tsx}").replace(/\\/g, "/")] };
  cssPromise ??= postcss([tailwind(cfg)])
    .process("@tailwind utilities;", { from: undefined })
    .then((r) => r.css);
  return cssPromise;
}

for (const [color, selector] of SELECTORS) {
  test(`gera ${selector}`, async () => {
    const css = await generatedCss();
    assert.ok(
      css.includes(`${selector} {`) || css.includes(`${selector}{`),
      `a cor ${color} e usada em renderer/ mas nao esta em tailwind.config.js theme.extend.colors (falta ${selector})`,
    );
  });
}
