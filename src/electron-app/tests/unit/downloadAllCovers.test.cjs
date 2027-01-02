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
function load({ ftp, image, port, ftpDelete }) {
  const ops = [];
  const deletes = [];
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
        if (url === "/ftp/delete" && ftpDelete) {
          deletes.push(body.path);
          return ftpDelete(body);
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
  return { handler: handlers.get("xbox:download-all-covers"), ops, deletes };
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

// ── Cut file left by a refused upload ─────────────────────────────────────────
// Console that keeps the size of each file. With `full`, it stores half of the upload and refuses
// it (what storeAndConfirm reports). The batch `remove` answers like Aurora does to an
// absolute-path DELE and deletes nothing; /ftp/delete (CWD + DELE of the name) deletes.
const GAME_PATH = `${AURORA}/Data/GameData/${GAME_DIR}`;
const GC = `${GAME_PATH}/GC${TITLE}.asset`;
const BK = `${GAME_PATH}/BK${TITLE}.asset`;
const GL = `${GAME_PATH}/GL${TITLE}.asset`;

function fakeConsole(files = {}, sizeErrors = {}) {
  const state = { files, full: true };
  const ftp = (op) => {
    if (op.op === "size") {
      if (sizeErrors[op.path]) return { ok: false, error: sizeErrors[op.path] };
      return op.path in files ? { ok: true, data: files[op.path] } : { ok: false, error: "550 File not found" };
    }
    if (op.op === "upload_base64") {
      const len = Buffer.from(op.data, "base64").length;
      if (state.full) {
        files[op.path] = len / 2;
        return { ok: false, error: "O arquivo não chegou inteiro ao Xbox 360" };
      }
      files[op.path] = len;
      return { ok: true };
    }
    if (op.op === "remove") return { ok: false, error: "550 No such directory" };
    return { ok: true };
  };
  const ftpDelete = ({ path: p }) => {
    if (!(p in files)) return { state: "Error", message: "550 File not found" };
    delete files[p];
    return { state: "ok" };
  };
  return { state, ftp, ftpDelete };
}

async function loadConsole(t, files, sizeErrors) {
  const port = await encoder(t);
  const con = fakeConsole(files, sizeErrors);
  const loaded = load({ ftp: con.ftp, ftpDelete: con.ftpDelete, image: IMG, port });
  const run = async () => {
    const before = loaded.ops.length;
    const result = await loaded.handler(null, { games: [{ titleId: TITLE, gameDataDir: GAME_DIR, name: "Halo 3" }] });
    const ops = loaded.ops.slice(before);
    return { result, uploads: ops.filter((op) => op.op === "upload_base64").map((op) => op.path), ops };
  };
  return { con, run, deletes: loaded.deletes };
}

test("envio recusado apaga o arquivo cortado por /ftp/delete e a repeticao reenvia as 3 imagens", async (t) => {
  const { con, run, deletes } = await loadConsole(t, {});

  const first = await run();
  assert.deepEqual(first.result, { ok: true, uploaded: 0, skipped: 0, errors: 1 });
  assert.deepEqual(first.uploads.sort(), [BK, GC, GL]);
  assert.deepEqual([...deletes].sort(), [BK, GC, GL]);
  assert.equal(first.ops.filter((op) => op.op === "remove").length, 0, "nao usa o remove do lote");
  assert.deepEqual(con.state.files, {}, "nenhum arquivo cortado fica no console");

  con.state.full = false;
  const second = await run();
  assert.deepEqual(second.uploads.sort(), [BK, GC, GL]);
  assert.deepEqual(second.result, { ok: true, uploaded: 1, skipped: 0, errors: 0 });
  assert.deepEqual(con.state.files, { [GC]: 4096, [BK]: 4096, [GL]: 4096 });
});

test("size do GL com erro que nao e 550 nao regrava nem apaga o GL e conta falha", async (t) => {
  const { con, run, deletes } = await loadConsole(t, {}, { [GL]: "421 Timeout" });
  con.state.full = false;

  const { result, uploads } = await run();
  assert.deepEqual(uploads.sort(), [BK, GC]);
  assert.equal(deletes.includes(GL), false);
  assert.deepEqual(result, { ok: true, uploaded: 0, skipped: 0, errors: 1 });
});

test("size do GL com erro e as outras imagens presentes: nada enviado, conta falha e nao pulado", async (t) => {
  const { run, deletes } = await loadConsole(t, { [GC]: 4096, [BK]: 4096 }, { [GL]: "421 Timeout" });

  const { result, uploads } = await run();
  assert.deepEqual(uploads, []);
  assert.deepEqual(deletes, []);
  assert.deepEqual(result, { ok: true, uploaded: 0, skipped: 0, errors: 1 });
});

test("as 3 imagens presentes: jogo pulado sem envio nem exclusao", async (t) => {
  const { con, run, deletes } = await loadConsole(t, { [GC]: 4096, [BK]: 4096, [GL]: 4096 });

  const { result, uploads } = await run();
  assert.deepEqual(uploads, []);
  assert.deepEqual(deletes, []);
  assert.deepEqual(result, { ok: true, uploaded: 0, skipped: 1, errors: 0 });
  assert.deepEqual(con.state.files, { [GC]: 4096, [BK]: 4096, [GL]: 4096 });
});
