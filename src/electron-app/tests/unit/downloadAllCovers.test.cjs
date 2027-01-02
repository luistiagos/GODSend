// "Baixar capas" (xbox:download-all-covers) counts a game whose image did not reach the console
// as a failure, not as a skip [[electron-main-baixar-capas-nao-mostra-falha-e-pula-a-capa-cortada_2026-12-31T20-30]]
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");

const TITLE = "4D5307E6";
const GAME_DIR = `${TITLE}_00000001`;
const AURORA = "/Hdd1/Aurora";
const IMG = Buffer.alloc(200, 1);

// Loads the compiled handler with its collaborators replaced. `ftp` answers each /ftp/batch
// operation; `image` is what the internet search returns. backendPost decides by URL.
function load({ ftp, image, port }) {
  const ops = [];
  const mocks = {
    electron: { app: { getPath: () => os.tmpdir() }, BrowserWindow: {}, dialog: {} },
    "../services/settingsService": {
      getConfiguredXboxIP: () => "192.168.18.177",
      getConfiguredFtpScriptsPath: () => `${AURORA}/User/Scripts/Utility/GODSend`,
      getConfiguredServerPort: () => port,
    },
    "../services/backendClient": { addOutputLine: () => {} },
    "../infrastructure/serverLog": { appendAppEvent: () => {} },
    "../services/auroraPathHelper": { xboxAuroraRoot: () => AURORA, xboxAuroraMediaDir: () => `${AURORA}/Media` },
    "../services/auroraVisualService": {},
    "../services/coverArtService": {
      searchXboxUnityCovers: async () => [{ front: "http://x/cover.png" }],
      fetchXboxCdnAssets: async () => ({ background: ["http://x/bk.png"], icon: ["http://x/icon.png"] }),
    },
    "../infrastructure/httpHelper": { imageExtFromMagic: () => ".png", fetchHttpImage: async () => image },
    "../app/window": { getMainWindow: () => null, getWebContentsForPush: () => null },
    "../infrastructure/backendHttp": {
      backendPost: async (url, body) => {
        if (url === "/ftp/batch") {
          ops.push(...body.ops);
          return { ok: true, results: body.ops.map(ftp) };
        }
        throw new Error(`rota inesperada ${url}`);
      },
    },
  };
  const filename = path.resolve(__dirname, "../..", "ipc/auroraAssetHandlers.js");
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const realRequire = loaded.require.bind(loaded);
  loaded.require = (id) => (Object.hasOwn(mocks, id) ? mocks[id] : realRequire(id));
  loaded._compile(fs.readFileSync(filename, "utf8"), filename);
  const handlers = new Map();
  loaded.exports.register({ handle: (name, fn) => handlers.set(name, fn) });
  return { handler: handlers.get("xbox:download-all-covers"), ops };
}

// Stand-in for the local server's /rxea/encode: returns a valid-sized asset.
async function encoder(t) {
  const server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => res.end(Buffer.alloc(4096, 2)));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return server.address().port;
}

async function run(t, { upload, image = IMG }) {
  const port = await encoder(t);
  const ftp = (op) => {
    if (op.op === "size") return { ok: false, error: "550 File not found" };
    if (op.op === "upload_base64") return upload;
    return { ok: true };
  };
  const { handler, ops } = load({ ftp, image, port });
  const result = await handler(null, { games: [{ titleId: TITLE, gameDataDir: GAME_DIR, name: "Halo 3" }] });
  return { result, uploads: ops.filter((op) => op.op === "upload_base64") };
}

test("console que recusa o envio das imagens conta o jogo como falha, nao como pulado", async (t) => {
  const { result, uploads } = await run(t, { upload: { ok: false, error: "O arquivo não chegou inteiro ao Xbox 360" } });
  assert.equal(uploads.length, 3);
  assert.deepEqual(result, { ok: true, uploaded: 0, skipped: 0, errors: 1 });
});

test("imagem nao encontrada na internet continua como pulado", async (t) => {
  const { result, uploads } = await run(t, { upload: { ok: true }, image: null });
  assert.equal(uploads.length, 0);
  assert.deepEqual(result, { ok: true, uploaded: 0, skipped: 1, errors: 0 });
});

test("console que aceita o envio conta o jogo como enviado", async (t) => {
  const { result, uploads } = await run(t, { upload: { ok: true } });
  assert.equal(uploads.length, 3);
  assert.deepEqual(result, { ok: true, uploaded: 1, skipped: 0, errors: 0 });
});
