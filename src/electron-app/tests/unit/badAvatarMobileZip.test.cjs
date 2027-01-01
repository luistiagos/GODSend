const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const yauzl = require("yauzl");
const { lua, lauxlib, lualib, to_luastring } = require("fengari");
const initSqlJs = require("sql.js");

const { buildBadAvatarMobileZip } = require("../../scripts/build-badavatar-mobile-zip.js");
const {
  AURORA_READY_TO_PLAY_FILTER_PATH,
  READY_TO_PLAY_CONFIGURATION_VERSION,
  READY_TO_PLAY_MARKER_PATH,
  READY_TO_PLAY_RESTART_GUARD_PATH,
  READY_TO_PLAY_VISIBLE_MARKER_PATH,
} = require("../../infrastructure/readyToPlayConfiguration.js");

function writeFixtureFile(root, relPath, content) {
  const fullPath = path.join(root, ...relPath.split("/"));
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
  return {
    path: relPath,
    sizeBytes: Buffer.byteLength(content),
    sha256: crypto.createHash("sha256").update(content).digest("hex"),
  };
}

function readZipEntries(zipPath) {
  return new Promise((resolve, reject) => {
    const entries = new Map();
    yauzl.open(zipPath, { lazyEntries: true }, (openErr, zipfile) => {
      if (openErr) return reject(openErr);
      zipfile.readEntry();
      zipfile.on("entry", (entry) => {
        zipfile.openReadStream(entry, (streamErr, stream) => {
          if (streamErr) return reject(streamErr);
          const chunks = [];
          stream.on("data", (chunk) => chunks.push(chunk));
          stream.on("error", reject);
          stream.on("end", () => {
            entries.set(entry.fileName, {
              compressionMethod: entry.compressionMethod,
              buffer: Buffer.concat(chunks),
            });
            zipfile.readEntry();
          });
        });
      });
      zipfile.on("end", () => resolve(entries));
      zipfile.on("error", reject);
    });
  });
}

test("buildBadAvatarMobileZip gera zip Deflate com marcador visivel, hook v11, launch.ini e sem estado alheio", async (t) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "companion-mobile-zip-"));
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));

  const assetsRoot = path.join(tempRoot, "assets");
  const payloadRoot = path.join(assetsRoot, "badavatar-test");
  const files = [
    writeFixtureFile(payloadRoot, "Aurora/default.xex", "aurora-binary"),
    writeFixtureFile(payloadRoot, "Aurora/Data/Logs/debug.log", "foreign-console-log"),
    writeFixtureFile(payloadRoot, "apps/FreeStyle/Data/Databases/content.db", "foreign-fsd-db"),
    writeFixtureFile(payloadRoot, "games/Street Fighter II' HF/584107F4/000D0000/38AD647E", "sf2-payload"),
    writeFixtureFile(payloadRoot, "launch.ini", "[Paths]\r\nDefault = Old\r\n"),
  ];
  fs.writeFileSync(
    path.join(assetsRoot, "badavatar-package.json"),
    JSON.stringify({
      schemaVersion: 1,
      directoryName: "badavatar-test",
      manifestFileName: "badavatar-test.manifest.json",
      release: "test",
    }),
  );
  fs.writeFileSync(
    path.join(assetsRoot, "badavatar-test.manifest.json"),
    JSON.stringify({
      schemaVersion: 1,
      manifestId: "godsend.fixed.badavatar",
      release: "test",
      createdAt: "2026-12-21T00:00:00.000Z",
      fileCount: files.length,
      files,
    }),
  );

  const outZip = path.join(tempRoot, "out", "badavatar-test.zip");
  const built = await buildBadAvatarMobileZip({ assetsRoot, outputPath: outZip });
  assert.equal(built.readyToPlayVersion, READY_TO_PLAY_CONFIGURATION_VERSION);
  assert.ok(fs.existsSync(outZip));

  const entries = await readZipEntries(outZip);
  assert.ok(entries.has("Aurora/default.xex"));
  assert.ok(entries.has("games/Street Fighter II' HF/584107F4/000D0000/38AD647E"));
  assert.ok(entries.has("launch.ini"));
  assert.ok(entries.has(AURORA_READY_TO_PLAY_FILTER_PATH));
  assert.ok(entries.has(READY_TO_PLAY_MARKER_PATH));
  assert.ok(entries.has(READY_TO_PLAY_VISIBLE_MARKER_PATH));
  // Estado residual de outro console nao entra no zip do celular.
  assert.equal(entries.has("Aurora/Data/Logs/debug.log"), false);
  assert.equal(entries.has("apps/FreeStyle/Data/Databases/content.db"), false);

  for (const [name, meta] of entries.entries()) {
    assert.equal(meta.compressionMethod, 8, `${name} deve usar Deflate (metodo 8)`);
  }
  assert.match(entries.get("launch.ini").buffer.toString("utf8"), /contpatch = true/);

  // Simula extrator Android que descartou toda entrada iniciada por `.` (`.xbox-downloader/...`)
  // e executa o hook extraido do proprio zip num console simulado (fengari + sql.js).
  const extractedFiles = new Set();
  for (const name of entries.keys()) {
    if (name.startsWith(".")) continue;
    extractedFiles.add(`Usb0:\\${name.replaceAll("/", "\\")}`);
  }
  assert.equal(extractedFiles.has(`Usb0:\\${READY_TO_PLAY_MARKER_PATH.replaceAll("/", "\\")}`), false);
  assert.equal(extractedFiles.has(`Usb0:\\${READY_TO_PLAY_VISIBLE_MARKER_PATH.replaceAll("/", "\\")}`), true);

  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run("CREATE TABLE ScanPaths (Id INTEGER PRIMARY KEY AUTOINCREMENT, Path TEXT, DeviceId TEXT, Depth INTEGER, ScriptData TEXT, OptionsFlag INTEGER)");
  db.run("ATTACH ':memory:' AS Config");
  db.run("CREATE TABLE Config.SystemSettings (Id INTEGER PRIMARY KEY AUTOINCREMENT, Name TEXT COLLATE NOCASE, Value TEXT COLLATE NOCASE, UNIQUE(Name))");

  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  let restarts = 0;
  lua.lua_pushjsfunction(L, () => 0);
  lua.lua_setglobal(L, to_luastring("print"));

  const pushVal = (state, val) => {
    if (val === null || val === undefined) lua.lua_pushnil(state);
    else if (typeof val === "boolean") lua.lua_pushboolean(state, val);
    else if (typeof val === "number") lua.lua_pushnumber(state, val);
    else if (typeof val === "string") lua.lua_pushstring(state, to_luastring(val));
    else if (Array.isArray(val)) {
      lua.lua_createtable(state, val.length, 0);
      val.forEach((item, idx) => {
        pushVal(state, item);
        lua.lua_rawseti(state, -2, idx + 1);
      });
    } else {
      lua.lua_createtable(state, 0, 0);
      for (const [k, v] of Object.entries(val)) {
        pushVal(state, v);
        lua.lua_setfield(state, -2, to_luastring(k));
      }
    }
  };
  const bindLib = (libName, fns) => {
    lua.lua_createtable(L, 0, 0);
    for (const [k, fn] of Object.entries(fns)) {
      lua.lua_pushjsfunction(L, (state) => {
        const args = [];
        for (let i = 1; i <= lua.lua_gettop(state); i++) {
          args.push(lua.lua_type(state, i) === lua.LUA_TSTRING ? lua.lua_tojsstring(state, i) : lua.lua_toboolean(state, i));
        }
        const res = fn(...args);
        if (res === undefined) return 0;
        pushVal(state, res);
        return 1;
      });
      lua.lua_setfield(L, -2, to_luastring(k));
    }
    lua.lua_setglobal(L, to_luastring(libName));
  };

  bindLib("FileSystem", {
    GetDrives: () => [
      { MountPoint: "Usb0:", Serial: "MOBILE01" },
      { MountPoint: "Game:", Serial: "_MOBILE01" },
    ],
    FileExists: (p) => extractedFiles.has(p),
    WriteFile: (p) => {
      if (p.toLowerCase().includes("\\.xbox-downloader\\")) return false;
      extractedFiles.add(p);
      return true;
    },
    DeleteFile: (p) => extractedFiles.delete(p),
  });
  bindLib("Sql", {
    Execute: (q) => {
      db.run(q);
      return true;
    },
    ExecuteFetchRows: (q) => {
      const stmt = db.prepare(q);
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      stmt.free();
      return rows;
    },
  });
  bindLib("Aurora", { Restart: () => void restarts++ });

  const hookLua = entries.get(AURORA_READY_TO_PLAY_FILTER_PATH).buffer.toString("utf8");
  assert.equal(lauxlib.luaL_dostring(L, to_luastring(hookLua)), lua.LUA_OK);
  assert.equal(restarts, 1);
  assert.deepEqual(db.exec("SELECT Path, DeviceId, Depth FROM ScanPaths ORDER BY Id ASC")[0].values, [
    ["\\games", "MOBILE01", 3],
    ["\\Content\\0000000000000000", "MOBILE01", 2],
  ]);
  assert.equal(extractedFiles.has(`Usb0:\\${READY_TO_PLAY_RESTART_GUARD_PATH.replaceAll("/", "\\")}`), true);
});
