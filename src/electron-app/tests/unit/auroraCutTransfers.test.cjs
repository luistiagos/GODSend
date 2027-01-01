// Aurora images when a file does not arrive whole over FTP
// [[ftp-operacoes-em-lote-dizem-ok-com-arquivo-cortado_2026-12-31T14-00]]
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");

const go = fs.readFileSync(path.join(__dirname, "../../../server/infrastructure/ftp/manager.go"), "utf8");
const NOT_DELIVERED = go.match(/errFileNotDelivered\s*=\s*errors\.New\("([^"]+)"\)/)[1];

const TITLE = "4D5307E6";
const GAME_DIR = `${TITLE}_00000001`;
const AURORA = "/Hdd1/Aurora";
const DATA_DIR = `${AURORA}/Data/GameData/${GAME_DIR}`;

// Loads a compiled module with its collaborators replaced. `reply` answers each FTP batch operation.
function load(relPath, { reply, port = 0 }) {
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
    "../services/coverArtService": {},
    "../infrastructure/httpHelper": { imageExtFromMagic: () => ".png", fetchHttpImage: async () => null },
    "../app/window": { getMainWindow: () => null, getWebContentsForPush: () => null },
    "../infrastructure/backendHttp": {
      backendPost: async (url, body) => {
        assert.equal(url, "/ftp/batch");
        ops.push(...body.ops);
        return { ok: true, results: body.ops.map(reply) };
      },
    },
  };
  mocks["./settingsService"] = mocks["../services/settingsService"];
  mocks["./backendClient"] = mocks["../services/backendClient"];
  const filename = path.resolve(__dirname, "../..", relPath);
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const realRequire = loaded.require.bind(loaded);
  loaded.require = (id) => (Object.hasOwn(mocks, id) ? mocks[id] : realRequire(id));
  loaded._compile(fs.readFileSync(filename, "utf8"), filename);
  return { exports: loaded.exports, ops };
}

// ── Changing the icon rewrites the file that also holds the banner ──────────────

const PNG = Buffer.alloc(200, 1).toString("base64");

async function saveIcon(t, reply) {
  // Stand-in for the local server: the console file holds an icon (0) and a banner (1).
  const encoded = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      if (req.url === "/rxea/decode") {
        res.end(JSON.stringify({ slots: [{ slot: 0, png: PNG }, { slot: 1, png: PNG }] }));
      } else {
        encoded.push(JSON.parse(Buffer.concat(chunks)).slots.map((s) => s.slot).sort());
        res.end(Buffer.alloc(4096, 2));
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());

  const { exports, ops } = load("ipc/auroraAssetHandlers.js", { reply, port: server.address().port });
  const handlers = new Map();
  exports.register({ handle: (name, fn) => handlers.set(name, fn) });
  const result = await handlers.get("xbox:upload-asset-to-console")(null, {
    titleId: TITLE, gameDataDir: GAME_DIR, assetType: "icon", imageBase64: PNG,
  });
  return { result, encoded, uploads: ops.filter((op) => op.op === "upload_base64") };
}

const GL = `${DATA_DIR}/GL${TITLE}.asset`;
const glReply = ({ size, download }) => (op) => {
  if (op.op === "size") return size;
  if (op.op === "download_base64") return download;
  return { ok: true };
};

for (const [name, answers, message] of [
  ["veio cortado", { size: { ok: true, data: 83968 }, download: { ok: false, error: NOT_DELIVERED } }, NOT_DELIVERED],
  ["existe mas nao abriu", { size: { ok: true, data: 83968 }, download: { ok: false, error: `RETR ${GL}: 550 File not found` } }],
  ["ficou sem resposta porque a conexao caiu", { size: { ok: false, error: "EOF" }, download: { ok: false, error: `RETR ${GL}: EOF` } }],
]) {
  test(`trocar o icone nao grava nada no console quando o arquivo atual ${name}`, async (t) => {
    const { result, uploads } = await saveIcon(t, glReply(answers));
    assert.deepEqual(uploads, [], "gravaria o arquivo sem o banner");
    assert.equal(result.ok, false);
    if (message) assert.equal(result.error, message);
    assert.doesNotMatch(result.error, /RETR|EOF|550|GL4D/);
  });
}

test("trocar o icone preserva o banner quando o arquivo atual veio inteiro", async (t) => {
  const { result, encoded, uploads } = await saveIcon(t, glReply({
    size: { ok: true, data: 83968 }, download: { ok: true, data: Buffer.alloc(4096, 3).toString("base64") },
  }));
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(encoded, [[0, 1]]);
  assert.deepEqual(uploads.map((op) => op.path), [GL]);
});

test("trocar o icone funciona quando o console ainda nao tem o arquivo", async (t) => {
  const { result, encoded, uploads } = await saveIcon(t, glReply({
    size: { ok: false, error: "550 File not found" }, download: { ok: false, error: `RETR ${GL}: 550 File not found` },
  }));
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(encoded, [[0]]);
  assert.equal(uploads.length, 1);
});

// ── A picture that failed is fetched again on the next sync ─────────────────────

for (const [name, remote, slotKey] of [
  ["da pasta Import", `${AURORA}/User/Import/${TITLE}/background.png`, "background"],
  ["do arquivo .asset", `${DATA_DIR}/BK${TITLE}.asset`, "background"],
]) {
  test(`imagem ${name} que veio cortada e buscada de novo na proxima sincronizacao`, async (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "aurora-cut-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const server = http.createServer((req, res) => {
      req.resume();
      req.on("end", () => res.end(JSON.stringify({ slots: [{ slot: 4, png: PNG }] })));
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => server.close());

    let cut = true;
    const { exports, ops } = load("services/auroraVisualService.js", {
      port: server.address().port,
      reply: (op) => {
        if (op.op === "list") {
          return { ok: true, data: remote.startsWith(op.path) ? [{ name: "background.png", type: "file", size: 4096 }] : [] };
        }
        if (op.path !== remote) return { ok: false, error: "550 File not found" };
        if (op.op === "size") return { ok: true, data: 4096 };
        return cut ? { ok: false, error: NOT_DELIVERED } : { ok: true, data: Buffer.alloc(4096, 5).toString("base64") };
      },
    });
    const sync = async () => {
      ops.length = 0;
      await exports.syncAuroraTitleVisualAssets("192.168.18.177", AURORA, TITLE, GAME_DIR, root, false);
      const manifest = JSON.parse(fs.readFileSync(path.join(root, "games", GAME_DIR, "visual-manifest.json"), "utf8"));
      return { image: manifest[slotKey], downloads: ops.filter((op) => op.op === "download_base64").map((op) => op.path) };
    };

    assert.deepEqual(await sync(), { image: null, downloads: [remote] });
    cut = false;
    const second = await sync();
    assert.deepEqual(second.downloads, [remote], "a imagem que faltou nao foi buscada de novo");
    assert.ok(fs.existsSync(path.join(root, second.image.rel)));
    assert.deepEqual((await sync()).downloads, [], "imagem inteira nao deve ser baixada outra vez");
  });
}
