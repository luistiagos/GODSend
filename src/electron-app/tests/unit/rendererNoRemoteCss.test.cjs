const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// [[renderer-csp-bloqueia-google-fonts-e-loga-erro-a-cada-abertura]]: a CSP do renderer (index.html) so permite 'self'
// para estilo e fonte; uma folha/fonte remota e bloqueada e grava "console error" no log a cada abertura da janela.
test("renderer/index.css nao carrega nada de http(s)://", () => {
  const css = fs.readFileSync(path.join(__dirname, "../../renderer/index.css"), "utf8");
  const remote = css.match(/@import\s+(url\()?\s*['"]?\s*https?:\/\/[^\s'")]*|url\(\s*['"]?\s*https?:\/\/[^\s'")]*/gi) || [];
  assert.deepEqual(remote, []);
});
