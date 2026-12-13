// Preload, nao e teste (rode com node -r). Gatilho reproduzivel do sintoma de [[testes-e2e-electron-estouram-o-goto-de-15s-com-o-vite-sem-cache_2026-12-10T13-37]]:
// atrasa em 20 s a resposta de "GET /" de todo http.Server deste processo (o Vite do harness), como o Vite frio numa
// maquina carregada. Fica fora dos scripts, entao vale igual na base e na lane. Uso, em src/electron-app:
//   env -u ELECTRON_RUN_AS_NODE node -r <caminho absoluto>/goto-lento.cjs tests/electron/<script>.cjs
// Sem o fix, o page.goto herda os 15 s do setDefaultTimeout e estoura; com o prazo proprio (180 s), passa.
const http = require("node:http");

const ATRASO_MS = 20_000;
const emit = http.Server.prototype.emit;

http.Server.prototype.emit = function (event, req, ...rest) {
  if (event !== "request" || req.url !== "/") return emit.call(this, event, req, ...rest);
  process.stderr.write(`[goto-lento] GET / atrasado ${ATRASO_MS} ms\n`);
  setTimeout(() => emit.call(this, event, req, ...rest), ATRASO_MS).unref();
  return true;
};
