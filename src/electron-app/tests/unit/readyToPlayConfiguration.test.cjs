const assert = require("node:assert/strict");
const test = require("node:test");

const {
  AURORA_READY_TO_PLAY_FILTER_PATH,
  generateAuroraReadyToPlayFilterLua,
  generateReadyToPlayLaunchIni,
  generateReadyToPlayMarker,
  READY_TO_PLAY_MARKER_PATH,
  READY_TO_PLAY_RESTART_GUARD_PATH,
  READY_TO_PLAY_TU_SCAN_ATTEMPT_PATH,
} = require("../../infrastructure/readyToPlayConfiguration.js");
const { lua, lauxlib, lualib, to_luastring } = require("fengari");
const luaparse = require("luaparse");
const initSqlJs = require("sql.js");

test("configuracao pronta para jogar gera launch.ini canonico", () => {
  assert.equal(
    generateReadyToPlayLaunchIni(),
    "[Paths]\r\nDefault = Usb:\\Aurora\\default.xex\r\nDumpfile = Usb:\\crashlog.txt\r\n\r\n[Settings]\r\nnoupdater = true\r\nliveblock = true\r\nlivestrong = false\r\ncontpatch = true\r\nxblapatch = true\r\nlicpatch = true\r\n",
  );
});

test("launch.ini habilita patches de licenca para DLCs e XBLA em [Settings]", () => {
  const ini = generateReadyToPlayLaunchIni();
  const settings = ini.slice(ini.indexOf("[Settings]"));

  assert.match(settings, /^contpatch = true$/m);
  assert.match(settings, /^xblapatch = true$/m);
  assert.match(settings, /^licpatch = true$/m);
});

test("launch.ini aponta o dump do DashLaunch para o proprio pendrive", () => {
  const ini = generateReadyToPlayLaunchIni();
  const paths = ini.slice(ini.indexOf("[Paths]"), ini.indexOf("[Settings]"));

  // Dumpfile so vale dentro de [Paths]; fora dela o DashLaunch ignora e a excecao
  // interceptada continua saindo apenas pela UART.
  assert.match(paths, /^Dumpfile = Usb:\\crashlog\.txt$/m);
});

test("hook carregado pelo Aurora identifica o pendrive e registra os caminhos de jogos", () => {
  const lua = generateAuroraReadyToPlayFilterLua();

  assert.equal(
    AURORA_READY_TO_PLAY_FILTER_PATH,
    "Aurora/User/Scripts/Content/Filters/XboxCompanionReady.lua",
  );
  assert.equal(READY_TO_PLAY_MARKER_PATH, ".xbox-downloader/ready-to-play-v8.marker");
  assert.equal(generateReadyToPlayMarker(), "xbox-companion-ready-to-play-v8\r\n");
  assert.match(lua, /FileSystem\.GetDrives\(false\)/);
  assert.match(lua, /string\.sub\(mountPoint, 1, 5\) == "game:"/);
  assert.match(lua, /normalizedSerial/);
  assert.match(lua, /ready-to-play-v8\.marker/);
  assert.match(lua, /Aurora\\\\default\.xex/);
  assert.match(lua, /path = "\\\\games", depth = 3/);
  assert.match(lua, /path = "\\\\Content\\\\0000000000000000", depth = 2/);
  assert.match(lua, /path = "\\\\Games", depth = 3/);
  assert.match(lua, /string\.find\(mountPoint, "\^hdd%d\+:"\)/);
  assert.match(lua, /SELECT id, path, deviceid, depth FROM scanpaths/);
  assert.match(lua, /INSERT INTO scanpaths/);
  assert.match(lua, /UPDATE scanpaths SET depth=/);
  assert.match(lua, /Name = 'ScanAutoStart'/);
  assert.match(lua, /Aurora\.Restart\(\)/);
  assert.doesNotMatch(lua, /Content\.StartScan\(\)/);
  assert.doesNotMatch(lua, /Usb[0-9]:/);
});

test("cadastro reconhece o mesmo dispositivo quando o serial vem prefixado por _", () => {
  const lua = generateAuroraReadyToPlayFilterLua();

  // O mesmo pendrive aparece duas vezes na lista de drives: Usb0: com o serial fisico e
  // Game: com o mesmo serial prefixado por "_". Comparar o deviceid cru faria a linha ja
  // gravada parecer de outro aparelho, e o hook inseriria um caminho duplicado a cada boot.
  assert.match(lua, /normalizedSerial\(rowDeviceId\) == normalizedSerial\(deviceId\)/);
  assert.doesNotMatch(lua, /rowDeviceId == deviceId/);
});

test("marcas gravadas pelo console seguem a versao da configuracao", () => {
  const lua = generateAuroraReadyToPlayFilterLua();

  assert.equal(READY_TO_PLAY_RESTART_GUARD_PATH, ".xbox-downloader/ready-to-play-v8.restart");
  assert.equal(READY_TO_PLAY_TU_SCAN_ATTEMPT_PATH, ".xbox-downloader/ready-to-play-v8.tuscan");
  assert.match(lua, /local RESTART_GUARD_PATH = "\.xbox-downloader\\\\ready-to-play-v8\.restart"/);
  assert.match(lua, /local TU_SCAN_ATTEMPT_PATH = "\.xbox-downloader\\\\ready-to-play-v8\.tuscan"/);
  assert.doesNotMatch(lua, /TUScanAutoStart/);
});

test("hook gerado e Lua 5.1 valido", () => {
  // A Aurora e Lua 5.1 e o fengari abaixo e 5.3: `//`, operadores de bit e `goto` passariam
  // na execucao e quebrariam no console. So a sintaxe e conferida; funcao de biblioteca
  // inexistente na 5.1 (table.unpack, utf8.*) nao e pega aqui.
  assert.doesNotThrow(() => luaparse.parse(generateAuroraReadyToPlayFilterLua(), { luaVersion: "5.1" }));

  for (const only53 of ["local a = 7 // 2", "local a = 1 & 2", "local a = ~1", "local a = 1 << 2", "goto x ::x::"]) {
    assert.doesNotThrow(() => luaparse.parse(only53, { luaVersion: "5.3" }), only53);
    assert.throws(() => luaparse.parse(only53, { luaVersion: "5.1" }), SyntaxError, only53);
  }
});

// ---------------------------------------------------------------------------
// O hook executado de verdade (fengari, Lua 5.3; a Aurora e 5.1) contra um console falso: cada
// boot e um estado Lua novo, e o banco (sql.js) e os arquivos do pendrive persistem entre boots.
// O esquema imita o da Aurora: SystemSettings fica no settings.db, anexado como Config.
// ---------------------------------------------------------------------------

const ROOT = "Game:\\";
const SERIAL = "ABC123";
const onDevice = (relative) => ROOT + relative.replaceAll("/", "\\");
const GUARD = onDevice(READY_TO_PLAY_RESTART_GUARD_PATH);
const ATTEMPT = onDevice(READY_TO_PLAY_TU_SCAN_ATTEMPT_PATH);

async function createConsole(extraFiles = []) {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run("CREATE TABLE ScanPaths (Id INTEGER PRIMARY KEY AUTOINCREMENT, Path TEXT, DeviceId TEXT, Depth INTEGER, ScriptData TEXT, OptionsFlag INTEGER)");
  db.run("ATTACH ':memory:' AS Config");
  db.run("CREATE TABLE Config.SystemSettings (Id INTEGER PRIMARY KEY AUTOINCREMENT, Name TEXT COLLATE NOCASE, Value TEXT COLLATE NOCASE, UNIQUE(Name))");
  return {
    db,
    files: new Set([onDevice("Aurora/default.xex"), onDevice(READY_TO_PLAY_MARKER_PATH), ...extraFiles]),
    // O que FileSystem.GetDrives(false) devolve: o pendrive como Game: (serial com "_") e Usb0:.
    drives: [
      { MountPoint: "Game:", Serial: `_${SERIAL}` },
      { MountPoint: "Usb0:", Serial: SERIAL },
    ],
    failExecute: () => false,
    failFetch: () => false,
    writable: true,
  };
}

function tuScanAtBoot(console) {
  const rows = console.db.exec("SELECT Value FROM SystemSettings WHERE Name = 'TUScanAtBoot'");
  return rows.length === 0 ? null : rows[0].values[0][0];
}

function scanAutoStart(console) {
  const rows = console.db.exec("SELECT Value FROM SystemSettings WHERE Name = 'ScanAutoStart'");
  return rows.length === 0 ? null : rows[0].values[0][0];
}

/** O que a propria Aurora faz: fim da varredura grava 0; "Procurar agora" grava 1. */
function setTuScanAtBoot(console, value) {
  console.db.run("INSERT OR REPLACE INTO SystemSettings (Name, Value) VALUES ('TUScanAtBoot', ?)", [value]);
}

/** O que o usuario faz ao clicar na caixa AutoScan de Manage Paths. */
function setScanAutoStart(console, value) {
  console.db.run("INSERT OR REPLACE INTO SystemSettings (Name, Value) VALUES ('ScanAutoStart', ?)", [value]);
}

function pushValue(L, value) {
  if (value === null || value === undefined) lua.lua_pushnil(L);
  else if (typeof value === "boolean") lua.lua_pushboolean(L, value);
  else if (typeof value === "number") lua.lua_pushnumber(L, value);
  else if (typeof value === "string") lua.lua_pushstring(L, to_luastring(value));
  else if (Array.isArray(value)) {
    lua.lua_createtable(L, value.length, 0);
    value.forEach((item, index) => {
      pushValue(L, item);
      lua.lua_rawseti(L, -2, index + 1);
    });
  } else {
    lua.lua_createtable(L, 0, 0);
    for (const [key, item] of Object.entries(value)) {
      pushValue(L, item);
      lua.lua_setfield(L, -2, to_luastring(key));
    }
  }
}

function setLibrary(L, name, functions) {
  lua.lua_createtable(L, 0, 0);
  for (const [key, fn] of Object.entries(functions)) {
    lua.lua_pushjsfunction(L, (state) => {
      const args = [];
      for (let i = 1; i <= lua.lua_gettop(state); i++) {
        args.push(lua.lua_type(state, i) === lua.LUA_TSTRING ? lua.lua_tojsstring(state, i) : lua.lua_toboolean(state, i));
      }
      const result = fn(...args);
      if (result === undefined) return 0;
      pushValue(state, result);
      return 1;
    });
    lua.lua_setfield(L, -2, to_luastring(key));
  }
  lua.lua_setglobal(L, to_luastring(name));
}

function boot(console) {
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  const logs = [];
  let restarts = 0;

  lua.lua_pushjsfunction(L, (state) => {
    logs.push(lauxlib.luaL_tolstring(state, 1) && lua.lua_tojsstring(state, -1));
    return 0;
  });
  lua.lua_setglobal(L, to_luastring("print"));

  setLibrary(L, "FileSystem", {
    GetDrives: () => console.drives,
    FileExists: (path) => console.files.has(path),
    WriteFile: (path) => {
      if (console.writable) console.files.add(path);
      return console.writable;
    },
    DeleteFile: (path) => console.files.delete(path),
  });
  setLibrary(L, "Sql", {
    Execute: (query) => {
      if (console.failExecute(query)) return false;
      try {
        console.db.run(query);
        return true;
      } catch {
        return false;
      }
    },
    ExecuteFetchRows: (query) => {
      if (console.failFetch(query)) return null;
      try {
        const statement = console.db.prepare(query);
        const rows = [];
        while (statement.step()) rows.push(statement.getAsObject());
        statement.free();
        return rows;
      } catch {
        return null;
      }
    },
  });
  setLibrary(L, "Aurora", { Restart: () => void restarts++ });

  if (lauxlib.luaL_dostring(L, to_luastring(generateAuroraReadyToPlayFilterLua())) !== lua.LUA_OK) {
    throw new Error(`hook nao executou: ${lua.lua_tojsstring(L, -1)}`);
  }
  // Um erro dentro do pcall vira esta linha; nos cenarios abaixo ela nunca e esperada.
  assert.ok(!logs.some((line) => line.includes("falha ao configurar jogos")), logs.join("\n"));
  return { restarted: restarts > 0, restarts, logs };
}

test("pendrive novo: o boot que cadastra reinicia, a primeira varredura corre e, terminada, nada mais muda", async () => {
  const console = await createConsole();

  const first = boot(console);
  assert.equal(first.restarts, 1);
  assert.ok(!console.files.has(ATTEMPT), "o boot que reinicia nao chega a varredura");
  assert.equal(console.db.exec("SELECT COUNT(*) FROM ScanPaths")[0].values[0][0], 2);

  assert.equal(boot(console).restarted, false);
  assert.ok(console.files.has(ATTEMPT), "o boot que vai varrer deixa a marca de tentativa");
  assert.ok(!console.files.has(GUARD));

  setTuScanAtBoot(console, "0");
  assert.equal(boot(console).restarted, false);
  assert.ok(!console.files.has(ATTEMPT), "varredura concluida: a marca some");
  assert.equal(tuScanAtBoot(console), "0");
});

test("cadastro do scan path acerta na primeira query e nao grava OptionsFlag", async () => {
  // A coluna da Aurora e OptionsFlag; a query com "optionsflags" falhava sempre e caia na segunda.
  // O valor gravado era NULL e continua NULL: o bit 1 nao tem significado provado na Aurora.
  const console = await createConsole();
  const inserts = [];
  console.failExecute = (query) => {
    if (query.startsWith("INSERT INTO scanpaths")) inserts.push(query);
    return false;
  };

  boot(console);

  assert.equal(inserts.length, 2, inserts.join("\n"));
  assert.deepEqual(console.db.exec("SELECT OptionsFlag FROM ScanPaths")[0].values, [[null], [null]]);
});

test("varredura interrompida: o boot seguinte apaga TUScanAtBoot e reinicia uma vez so", async () => {
  const console = await createConsole();
  boot(console);
  boot(console);
  // desligou na tela de carga: a Aurora nao gravou 0

  const third = boot(console);
  assert.equal(third.restarts, 1);
  assert.equal(tuScanAtBoot(console), "0");
  assert.ok(!console.files.has(ATTEMPT));
  assert.ok(console.files.has(GUARD));
  assert.ok(third.logs.some((line) => line.includes("varredura de Title Updates anterior interrompida")));

  assert.equal(boot(console).restarted, false);
  assert.ok(!console.files.has(GUARD));
  assert.ok(!console.files.has(ATTEMPT));

  // "Procurar agora" grava 1: vira uma tentativa normal, sem reinicio
  setTuScanAtBoot(console, "1");
  assert.equal(boot(console).restarted, false);
  assert.ok(console.files.has(ATTEMPT));
  setTuScanAtBoot(console, "0");
  assert.equal(boot(console).restarted, false);
  assert.ok(!console.files.has(ATTEMPT));
});

test("se o 0 gravado nao persistir, nao ha laco de reinicio", async () => {
  const console = await createConsole();
  boot(console);
  boot(console);
  assert.equal(boot(console).restarts, 1);

  // A Aurora regrava o 1 da memoria: o boot seguinte e uma tentativa nova, nao outro reinicio.
  setTuScanAtBoot(console, "1");
  assert.equal(boot(console).restarted, false);
  assert.ok(console.files.has(ATTEMPT));
});

test("marca de reinicio ja presente: apaga TUScanAtBoot sem reiniciar", async () => {
  // O cadastro dos caminhos nao sobreviveu ao reinicio anterior e havia uma tentativa pendente.
  const console = await createConsole([GUARD, ATTEMPT]);

  const result = boot(console);
  assert.equal(result.restarted, false);
  assert.equal(tuScanAtBoot(console), "0");
  assert.ok(result.logs.some((line) => line.includes("TUScanAtBoot apagado sem reiniciar")));
});

test("cadastro que nao persiste nao reinicia em laco", async () => {
  const console = await createConsole();
  assert.equal(boot(console).restarts, 1);
  for (let i = 0; i < 3; i++) {
    console.db.run("DELETE FROM ScanPaths");
    const result = boot(console);
    assert.equal(result.restarted, false);
    assert.ok(result.logs.some((line) => line.includes("caminhos recadastrados sem reiniciar")));
  }
});

test("falhas de Sql ou de escrita devolvem o comportamento de hoje, sem reinicio nem erro", async () => {
  const executeFails = await createConsole();
  boot(executeFails);
  boot(executeFails);
  executeFails.failExecute = (query) => query.includes("SystemSettings");
  const afterExecute = boot(executeFails);
  assert.equal(afterExecute.restarted, false);
  assert.equal(tuScanAtBoot(executeFails), null);
  assert.ok(afterExecute.logs.some((line) => line.includes("falha ao apagar TUScanAtBoot")));

  const fetchFails = await createConsole();
  boot(fetchFails);
  boot(fetchFails);
  fetchFails.failFetch = (query) => query.includes("SystemSettings");
  const afterFetch = boot(fetchFails);
  assert.equal(afterFetch.restarted, false);
  assert.equal(tuScanAtBoot(fetchFails), null);
  assert.ok(afterFetch.logs.some((line) => line.includes("TUScanAtBoot ilegivel")));

  const readOnly = await createConsole();
  readOnly.writable = false;
  for (let i = 0; i < 4; i++) assert.equal(boot(readOnly).restarted, false);
  assert.equal(tuScanAtBoot(readOnly), null);
});

test("pendrive novo: grava profundidades 3 e 2 e nao cria linha desnecessaria de ScanAutoStart", async () => {
  const console = await createConsole();

  const first = boot(console);
  assert.equal(first.restarts, 1);
  assert.deepEqual(
    console.db.exec("SELECT Path, Depth FROM ScanPaths ORDER BY Id ASC")[0].values,
    [
      ["\\games", 3],
      ["\\Content\\0000000000000000", 2],
    ],
  );
  // Sem linha vale o padrao do Aurora ("1"); o hook nao mexe em bancos virgens.
  assert.equal(scanAutoStart(console), null);
  assert.equal(boot(console).restarted, false);
  assert.equal(scanAutoStart(console), null);
});

test("ScanAutoStart desmarcado (0) e reativado para 1 com reinicio unico e protegido contra laco", async () => {
  const console = await createConsole();
  boot(console);
  boot(console);
  setTuScanAtBoot(console, "0");

  // Usuario desmarcou AutoScan em Manage Paths.
  setScanAutoStart(console, "0");
  const idBefore = console.db.exec("SELECT Id FROM SystemSettings WHERE Name = 'ScanAutoStart'")[0].values[0][0];
  const repaired = boot(console);
  assert.equal(repaired.restarts, 1);
  assert.equal(scanAutoStart(console), "1");
  // UPDATE preserva o Id da linha existente, igual ao UpdateSystemSetting da propria Aurora.
  assert.equal(console.db.exec("SELECT Id FROM SystemSettings WHERE Name = 'ScanAutoStart'")[0].values[0][0], idBefore);
  assert.ok(console.files.has(GUARD));
  assert.ok(repaired.logs.some((line) => line.includes("ScanAutoStart reativado para 1")));
  assert.ok(repaired.logs.some((line) => line.includes("AutoScan reativado; reiniciando Aurora.")));

  // Boot seguinte: ja esta em 1, apaga a marca e nao reinicia.
  const steady = boot(console);
  assert.equal(steady.restarted, false);
  assert.ok(!console.files.has(GUARD));

  // Se o 1 nao persistir (banco volta a 0), a marca segura o laco apos um unico reinicio.
  setScanAutoStart(console, "0");
  assert.equal(boot(console).restarts, 1);
  for (let i = 0; i < 3; i++) {
    setScanAutoStart(console, "0");
    const blocked = boot(console);
    assert.equal(blocked.restarted, false);
    assert.ok(blocked.logs.some((line) => line.includes("AutoScan reativado sem reiniciar")));
  }
});

test("atualiza profundidades legadas (6 e 5) para 3 e 2 com reinicio unico", async () => {
  const console = await createConsole();
  console.db.run(
    "INSERT INTO ScanPaths (Path, DeviceId, Depth, ScriptData) VALUES ('\\games', ?, 6, ''), ('\\Content\\0000000000000000', ?, 5, '')",
    [SERIAL, SERIAL],
  );
  setTuScanAtBoot(console, "0");

  const upgraded = boot(console);
  assert.equal(upgraded.restarts, 1);
  assert.deepEqual(
    console.db.exec("SELECT Path, Depth FROM ScanPaths ORDER BY Id ASC")[0].values,
    [
      ["\\games", 3],
      ["\\Content\\0000000000000000", 2],
    ],
  );
  assert.equal(boot(console).restarted, false);
});

test("falhas ao ler ou gravar ScanAutoStart nao geram erro nem reinicio", async () => {
  const fetchFails = await createConsole();
  boot(fetchFails);
  boot(fetchFails);
  setTuScanAtBoot(fetchFails, "0");
  fetchFails.failFetch = (query) => query.includes("ScanAutoStart");
  const r1 = boot(fetchFails);
  assert.equal(r1.restarted, false);
  assert.ok(r1.logs.some((line) => line.includes("ScanAutoStart ilegivel")));

  const execFails = await createConsole();
  boot(execFails);
  boot(execFails);
  setTuScanAtBoot(execFails, "0");
  setScanAutoStart(execFails, "0");
  execFails.failExecute = (query) => query.includes("ScanAutoStart");
  const r2 = boot(execFails);
  assert.equal(r2.restarted, false);
  assert.equal(scanAutoStart(execFails), "0");
  assert.ok(r2.logs.some((line) => line.includes("falha ao reativar ScanAutoStart")));
});

// ---------------------------------------------------------------------------
// HD interno: o envio pela rede grava em HddN:\Games; o hook cadastra esse caminho com o serial do HD
// [[aurora-jogos-enviados-por-ftp-ao-hdd1-de-lt-nao-aparecem-porque-hdd1-games-nao-e-caminho-de-varredura_2026-12-15T11-40]].
// ---------------------------------------------------------------------------

const HDD_SERIAL = "HDD999";
// O hook grava o pendrive com o serial do Game:, o mesmo aparelho do Usb0:.
const USB_DEVICE_ID = `_${SERIAL}`;

function scanPathRows(console) {
  const rows = console.db.exec("SELECT Path, DeviceId, Depth FROM ScanPaths ORDER BY Id ASC");
  return rows.length === 0 ? [] : rows[0].values;
}

function hddRows(console) {
  return scanPathRows(console).filter(([, deviceId]) => deviceId === HDD_SERIAL);
}

test("HD interno presente: o 1o boot cadastra \\Games do HD junto com o pendrive e reinicia uma vez so", async () => {
  const console = await createConsole();
  console.drives.push({ MountPoint: "Hdd1:", Serial: HDD_SERIAL });

  const first = boot(console);
  assert.equal(first.restarts, 1);
  assert.deepEqual(scanPathRows(console), [
    ["\\games", USB_DEVICE_ID, 3],
    ["\\Content\\0000000000000000", USB_DEVICE_ID, 2],
    ["\\Games", HDD_SERIAL, 3],
  ]);

  const second = boot(console);
  assert.equal(second.restarted, false);
  assert.equal(scanPathRows(console).length, 3);
  assert.ok(!console.files.has(GUARD));
});

test("particoes de sistema e HD sem serial nao viram caminho de varredura", async () => {
  const console = await createConsole();
  console.drives.push(
    { MountPoint: "HddX:", Serial: "SYSX01" },
    { MountPoint: "System:", Serial: "SYS002" },
    { MountPoint: "Flash:", Serial: "FLASH3" },
    { MountPoint: "Hdd1:", Serial: "" },
  );

  assert.equal(boot(console).restarts, 1);
  assert.deepEqual(scanPathRows(console), [
    ["\\games", USB_DEVICE_ID, 3],
    ["\\Content\\0000000000000000", USB_DEVICE_ID, 2],
  ]);
});

test("caminho do HD cadastrado a mao com outra profundidade vira 3 sem segunda linha", async () => {
  for (const manualPath of ["\\Games", "\\games"]) {
    const console = await createConsole();
    console.drives.push({ MountPoint: "Hdd1:", Serial: HDD_SERIAL });
    boot(console);
    boot(console);
    setTuScanAtBoot(console, "0");
    console.db.run("DELETE FROM ScanPaths WHERE DeviceId = ?", [HDD_SERIAL]);
    console.db.run("INSERT INTO ScanPaths (Path, DeviceId, Depth, ScriptData) VALUES (?, ?, 7, '')", [manualPath, HDD_SERIAL]);
    // O mesmo caminho em outro aparelho nao e o do HD e fica como esta.
    console.db.run("INSERT INTO ScanPaths (Path, DeviceId, Depth, ScriptData) VALUES ('\\Games', 'OUTRO1', 7, '')");

    assert.equal(boot(console).restarts, 1, manualPath);
    assert.deepEqual(hddRows(console), [[manualPath, HDD_SERIAL, 3]], manualPath);
    assert.deepEqual(
      scanPathRows(console).filter(([, deviceId]) => deviceId === "OUTRO1"),
      [["\\Games", "OUTRO1", 7]],
      manualPath,
    );
    assert.equal(boot(console).restarted, false, manualPath);
  }
});

test("pendrive nao identificado: nenhuma linha, nem do HD", async () => {
  const console = await createConsole();
  console.files.delete(onDevice(READY_TO_PLAY_MARKER_PATH));
  console.drives.push({ MountPoint: "Hdd1:", Serial: HDD_SERIAL });

  const result = boot(console);
  assert.equal(result.restarted, false);
  assert.deepEqual(scanPathRows(console), []);
  assert.ok(result.logs.some((line) => line.includes("pendrive preparado nao identificado")));
});

test("HD que aparece num pendrive ja configurado: um reinicio so e, se nao persistir, sem laco", async () => {
  const console = await createConsole();
  boot(console);
  boot(console);
  setTuScanAtBoot(console, "0");
  assert.equal(boot(console).restarted, false);
  assert.ok(!console.files.has(GUARD));

  console.drives.push({ MountPoint: "Hdd1:", Serial: HDD_SERIAL });
  const withHdd = boot(console);
  assert.equal(withHdd.restarts, 1);
  assert.deepEqual(hddRows(console), [["\\Games", HDD_SERIAL, 3]]);

  for (let i = 0; i < 3; i++) {
    console.db.run("DELETE FROM ScanPaths WHERE DeviceId = ?", [HDD_SERIAL]);
    const blocked = boot(console);
    assert.equal(blocked.restarted, false);
    assert.ok(blocked.logs.some((line) => line.includes("caminhos recadastrados sem reiniciar")));
  }

  // Cadastro que persistiu: a marca some e nada mais reinicia.
  assert.equal(boot(console).restarted, false);
  assert.ok(!console.files.has(GUARD));
  assert.equal(hddRows(console).length, 1);
});
