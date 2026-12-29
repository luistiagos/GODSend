const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  normalizeDriveLetter,
  scanGamesDirectory,
  scanContentDirectory,
  scanIsoDirectory,
} = require("../../services/localGameScannerService.js");

test("normalizeDriveLetter: normaliza caminhos de unidades para maiusculo", async () => {
  assert.equal(normalizeDriveLetter("f:\\"), "F:");
  assert.equal(normalizeDriveLetter("F:/"), "F:");
  assert.equal(normalizeDriveLetter("e:"), "E:");
  assert.equal(normalizeDriveLetter("/media/usb"), "/media/usb");
});

test("scanGamesDirectory: detecta jogos GOD no formato Nome - TitleID", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-test-"));
  try {
    const gamesDir = path.join(tmp, "Games");
    const halo3Dir = path.join(gamesDir, "Halo 3 - 4D5307E6");
    fs.mkdirSync(path.join(halo3Dir, "00007000"), { recursive: true });

    const results = await scanGamesDirectory(gamesDir, "F: (USB)");
    assert.equal(results.length, 1);
    assert.equal(results[0].name, "Halo 3");
    assert.equal(results[0].titleId, "4D5307E6");
    assert.equal(results[0].format, "god");
    assert.equal(results[0].drive, "F: (USB)");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanGamesDirectory: detecta jogos XEX com default.xex", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-test-"));
  try {
    const gamesDir = path.join(tmp, "Games");
    const gowDir = path.join(gamesDir, "Gears of War");
    fs.mkdirSync(gowDir, { recursive: true });
    fs.writeFileSync(path.join(gowDir, "default.xex"), "fake-xex-binary");

    const results = await scanGamesDirectory(gamesDir, "F:");
    assert.equal(results.length, 1);
    assert.equal(results[0].name, "Gears of War");
    assert.equal(results[0].format, "xex");
    assert.equal(results[0].drive, "F:");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanGamesDirectory: le manifesto godsend.ini quando presente", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-test-"));
  try {
    const gamesDir = path.join(tmp, "Games");
    const customDir = path.join(gamesDir, "CustomTitleFolder");
    fs.mkdirSync(customDir, { recursive: true });
    fs.writeFileSync(
      path.join(customDir, "godsend.ini"),
      "[TestGame]\ntype=god\ntitleid=545408A7\ntitlename=Grand Theft Auto V\n"
    );

    const results = await scanGamesDirectory(gamesDir, "F:");
    assert.equal(results.length, 1);
    assert.equal(results[0].name, "Grand Theft Auto V");
    assert.equal(results[0].titleId, "545408A7");
    assert.equal(results[0].format, "god");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanContentDirectory: detecta jogos na pasta Content/0000000000000000", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-test-"));
  try {
    const contentDir = path.join(tmp, "Content", "0000000000000000");
    const gameTidDir = path.join(contentDir, "4D530805");
    fs.mkdirSync(path.join(gameTidDir, "00007000"), { recursive: true });

    const nameMap = new Map([["4D530805", "Alan Wake"]]);
    const results = await scanContentDirectory(contentDir, "E:", nameMap);
    assert.equal(results.length, 1);
    assert.equal(results[0].name, "Alan Wake");
    assert.equal(results[0].titleId, "4D530805");
    assert.equal(results[0].format, "god");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanIsoDirectory: detecta arquivos .iso", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-test-"));
  try {
    const transferDir = path.join(tmp, "Transfer");
    fs.mkdirSync(transferDir, { recursive: true });
    fs.writeFileSync(path.join(transferDir, "Red Dead Redemption.iso"), "fake-iso");
    fs.writeFileSync(path.join(transferDir, "not-a-game.txt"), "text");

    const results = await scanIsoDirectory(transferDir, "Transfer");
    assert.equal(results.length, 1);
    assert.equal(results[0].name, "Red Dead Redemption");
    assert.equal(results[0].format, "iso");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanGamesDirectory: calcula sizeBytes e detecta TitleID em subpastas", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-test-"));
  try {
    const gamesDir = path.join(tmp, "Games");
    const sfDir = path.join(gamesDir, "Street Fighter II");
    const subTidDir = path.join(sfDir, "584107F4", "000D0000");
    fs.mkdirSync(subTidDir, { recursive: true });
    fs.writeFileSync(path.join(subTidDir, "asset.bin"), Buffer.alloc(1024 * 1024));

    const results = await scanGamesDirectory(gamesDir, "E:");
    assert.equal(results.length, 1);
    assert.equal(results[0].titleId, "584107F4");
    assert.ok(results[0].sizeBytes >= 1024 * 1024);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("isCorruptedFolderName & scanGamesDirectory: ignora pastas corrompidas ou sem assinatura de jogo", async () => {
  const { isCorruptedFolderName } = require("../../services/localGameScannerService.js");

  assert.equal(isCorruptedFolderName(""), true);
  assert.equal(isCorruptedFolderName("   "), true);
  assert.equal(isCorruptedFolderName("s\x7Fτqv"), true);
  assert.equal(isCorruptedFolderName("!\x0B¿y╥5╡k.è¢d"), true);
  assert.equal(isCorruptedFolderName("Normal Game Name"), false);
  assert.equal(isCorruptedFolderName("Halo 3 - 4D5307E6"), false);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-corrupt-"));
  try {
    const gamesDir = path.join(tmp, "Games");
    fs.mkdirSync(gamesDir, { recursive: true });

    // 1. Pasta aleatória vazia sem assinatura de jogo
    fs.mkdirSync(path.join(gamesDir, "PastaAleatoriaSemJogo"));

    // 2. Pasta com caracteres de controle (simulando corrupção de FAT)
    const corruptName = "s\x1Ftest";
    try {
      fs.mkdirSync(path.join(gamesDir, corruptName));
    } catch {}

    // 3. Jogo real válido
    const validGameDir = path.join(gamesDir, "Gears of War 2 - 4D53082D");
    fs.mkdirSync(path.join(validGameDir, "00007000"), { recursive: true });
    fs.writeFileSync(path.join(validGameDir, "00007000", "data.bin"), Buffer.alloc(1024));

    const results = await scanGamesDirectory(gamesDir, "E:");
    assert.equal(results.length, 1);
    assert.equal(results[0].name, "Gears of War 2");
    assert.equal(results[0].titleId, "4D53082D");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});



/** Monta um container STFS sintetico (magic + TitleID em 0x360), como os pacotes que acompanham jogos. */
function makeStfsPackage(titleId) {
  const buf = Buffer.alloc(0x400);
  buf.write("PIRS", 0, "ascii");
  buf.write(titleId, 0x360, "hex");
  return buf;
}

test("scanGamesDirectory: nao descarta jogo que carrega pacotes Kinect assinados como FFFE07DF", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-kinect-"));
  try {
    const gamesDir = path.join(tmp, "Games");
    const gameDir = path.join(gamesDir, "Forza.Horizon.2.Presents.Fast.&.Furious.USA.X360-ZTM");
    fs.mkdirSync(gameDir, { recursive: true });
    fs.writeFileSync(path.join(gameDir, "default.xex"), "fake-xex-binary");
    // Pacotes de fala/Kinect que a Microsoft assina sob o TitleID de sistema.
    fs.writeFileSync(path.join(gameDir, "Database.xmplr"), makeStfsPackage("FFFE07DF"));
    fs.writeFileSync(path.join(gameDir, "NuiIdentity.bin.be"), makeStfsPackage("FFFE07DF"));

    const results = await scanGamesDirectory(gamesDir, "E:");
    assert.equal(results.length, 1);
    assert.equal(results[0].name, "Forza Horizon 2 Presents Fast & Furious");
    assert.equal(results[0].format, "xex");
    assert.notEqual(results[0].titleId, "FFFE07DF");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanGamesDirectory: prefere o TitleID do jogo ao de um pacote de sistema na mesma pasta", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-tid-"));
  try {
    const gamesDir = path.join(tmp, "Games");
    const gameDir = path.join(gamesDir, "Jogo Com Kinect");
    fs.mkdirSync(gameDir, { recursive: true });
    fs.writeFileSync(path.join(gameDir, "default.xex"), "fake-xex-binary");
    fs.writeFileSync(path.join(gameDir, "AAA_pacote_sistema"), makeStfsPackage("FFFE07DF"));
    fs.writeFileSync(path.join(gameDir, "nxeart"), makeStfsPackage("4D530AA4"));

    const results = await scanGamesDirectory(gamesDir, "E:");
    assert.equal(results.length, 1);
    assert.equal(results[0].titleId, "4D530AA4");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanGamesDirectory: soma arquivos aninhados alem de tres niveis no tamanho do jogo", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-size-"));
  try {
    const gamesDir = path.join(tmp, "Games");
    const gameDir = path.join(gamesDir, "Jogo Profundo");
    fs.mkdirSync(gameDir, { recursive: true });
    fs.writeFileSync(path.join(gameDir, "default.xex"), Buffer.alloc(1024));

    // media/tracks/<track>/<asset>/ — quatro niveis abaixo da raiz do jogo.
    const deepDir = path.join(gameDir, "media", "tracks", "circuito", "assets");
    fs.mkdirSync(deepDir, { recursive: true });
    fs.writeFileSync(path.join(deepDir, "dados.bin"), Buffer.alloc(500000));

    const results = await scanGamesDirectory(gamesDir, "E:");
    assert.equal(results.length, 1);
    assert.equal(results[0].sizeBytes, 1024 + 500000);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanGamesDirectory: lista jogo cujos unicos containers sao pacotes de sistema", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-sysonly-"));
  try {
    const gamesDir = path.join(tmp, "Games");
    const gameDir = path.join(gamesDir, "Jogo So Com Kinect");
    fs.mkdirSync(gameDir, { recursive: true });
    fs.writeFileSync(path.join(gameDir, "default.xex"), "fake-xex-binary");
    // Nenhum container do proprio jogo — so pacotes assinados sob o titulo de sistema.
    fs.writeFileSync(path.join(gameDir, "Database.xmplr"), makeStfsPackage("FFFE07DF"));

    const results = await scanGamesDirectory(gamesDir, "E:");
    assert.equal(results.length, 1);
    assert.equal(results[0].name, "Jogo So Com Kinect");
    assert.equal(results[0].titleId, undefined);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanGamesDirectory: continua descartando dados de atualizacao do sistema", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-sysdata-"));
  try {
    const gamesDir = path.join(tmp, "Games");
    // Dados de dashboard: containers de sistema com companheiro .data e nenhum executavel.
    const sysDir = path.join(gamesDir, "AtualizacaoDoPainel");
    fs.mkdirSync(path.join(sysDir, "pacote.data"), { recursive: true });
    fs.writeFileSync(path.join(sysDir, "pacote"), makeStfsPackage("FFFE07DF"));

    const results = await scanGamesDirectory(gamesDir, "E:");
    assert.equal(results.length, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanGamesDirectory: resolve o nome real quando a pasta so diz qual disco era", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-disc-"));
  try {
    const gamesDir = path.join(tmp, "Games");
    // Rip de dois discos: a pasta que veio dentro do arquivo se chama "Disc2".
    const gameDir = path.join(gamesDir, "Disc2 - 545408A7");
    fs.mkdirSync(gameDir, { recursive: true });
    fs.writeFileSync(path.join(gameDir, "default.xex"), "fake-xex-binary");

    const nameMap = new Map([["545408A7", "Grand Theft Auto V"]]);
    const results = await scanGamesDirectory(gamesDir, "E:", nameMap);
    assert.equal(results.length, 1);
    assert.equal(results[0].name, "Grand Theft Auto V");
    assert.equal(results[0].titleId, "545408A7");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanGamesDirectory: nome de jogo que comeca com 'Disc' nao e tratado como marcador", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-discname-"));
  try {
    const gamesDir = path.join(tmp, "Games");
    const gameDir = path.join(gamesDir, "Discworld Noir - 4D5307E6");
    fs.mkdirSync(gameDir, { recursive: true });
    fs.writeFileSync(path.join(gameDir, "default.xex"), "fake-xex-binary");

    const nameMap = new Map([["4D5307E6", "Halo 3"]]);
    const results = await scanGamesDirectory(gamesDir, "E:", nameMap);
    assert.equal(results.length, 1);
    assert.equal(results[0].name, "Discworld Noir");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanGamesDirectory: nao bloqueia o loop de eventos enquanto mede o jogo", async () => {
  // A varredura roda no processo principal do Electron. Com fs.*Sync, um HD externo com biblioteca
  // grande deixava a janela "Nao esta respondendo" por 70-105 s e fazia o PowerShell da enumeracao
  // de USB "estourar o tempo" depois de ja ter terminado.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-loop-"));
  try {
    const gamesDir = path.join(tmp, "Games");
    const gameDir = path.join(gamesDir, "Jogo Com Muitos Arquivos");
    fs.mkdirSync(path.join(gameDir, "media"), { recursive: true });
    fs.writeFileSync(path.join(gameDir, "default.xex"), "fake-xex-binary");
    for (let i = 0; i < 300; i++) fs.writeFileSync(path.join(gameDir, "media", `asset${i}.bin`), "x");

    let ticks = 0;
    let scanning = true;
    const tick = () => { ticks++; if (scanning) setImmediate(tick); };
    setImmediate(tick);
    const results = await scanGamesDirectory(gamesDir, "E:");
    scanning = false;

    assert.equal(results.length, 1);
    assert.equal(results[0].sizeBytes, "fake-xex-binary".length + 300);
    // Codigo sincrono: nenhum callback roda ate a varredura acabar (ticks === 0).
    assert.ok(ticks > 10, `o loop deveria girar durante a varredura (ticks=${ticks})`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanGamesDirectory: reaproveita a analise de jogo ja medido, mas lista jogo novo na hora", async () => {
  // A UI consulta a lista a cada 5-7 s; remedir todo arquivo de todo jogo a cada consulta mantinha
  // o HD externo ocupado quase o tempo todo.
  const { invalidateInstalledGamesCache } = require("../../services/localGameScannerService.js");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-reuse-"));
  try {
    const gamesDir = path.join(tmp, "Games");
    const firstGame = path.join(gamesDir, "Primeiro Jogo");
    fs.mkdirSync(firstGame, { recursive: true });
    fs.writeFileSync(path.join(firstGame, "default.xex"), Buffer.alloc(1000));

    const first = await scanGamesDirectory(gamesDir, "E:");
    assert.equal(first.length, 1);
    assert.equal(first[0].sizeBytes, 1000);

    // Arquivo a mais dentro do jogo ja medido: dentro do prazo, o tamanho guardado e reaproveitado.
    fs.writeFileSync(path.join(firstGame, "extra.bin"), Buffer.alloc(500));
    // Jogo novo: a listagem do diretorio e refeita, entao ele aparece ja na varredura seguinte.
    const secondGame = path.join(gamesDir, "Segundo Jogo");
    fs.mkdirSync(secondGame);
    fs.writeFileSync(path.join(secondGame, "default.xex"), Buffer.alloc(200));

    const second = await scanGamesDirectory(gamesDir, "E:");
    assert.deepEqual(second.map((g) => [g.name, g.sizeBytes]).sort(), [["Primeiro Jogo", 1000], ["Segundo Jogo", 200]]);

    // Jogo apagado some, mesmo com a analise guardada.
    fs.rmSync(secondGame, { recursive: true, force: true });
    assert.deepEqual((await scanGamesDirectory(gamesDir, "E:")).map((g) => g.name), ["Primeiro Jogo"]);

    invalidateInstalledGamesCache();
    const third = await scanGamesDirectory(gamesDir, "E:");
    assert.equal(third[0].sizeBytes, 1500);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// docs/bugs/open/pipeline-jogo-com-gravacao-interrompida-aparece-como-instalado-e-baixado_2026-10-09T19-30.md
test("scanGamesDirectory: pasta so com TitleID no nome e sem default.xex (copia interrompida) nao e jogo", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-test-"));
  try {
    const gamesDir = path.join(tmp, "Games");
    const partial = path.join(gamesDir, "EA FC 26 Legacy Edition - 454109F4");
    fs.mkdirSync(path.join(partial, "data", "sceneassets", "faces"), { recursive: true });
    fs.mkdirSync(path.join(partial, "audiodata"), { recursive: true });
    fs.writeFileSync(path.join(partial, "CardsDLLzf.xex.dll"), Buffer.alloc(4096, 1));
    fs.writeFileSync(path.join(partial, "accomplishments.ini"), "[x]\n");
    fs.writeFileSync(path.join(partial, "data", "sceneassets", "faces", "face_1.rx3"), Buffer.alloc(2048, 2));

    const results = await scanGamesDirectory(gamesDir, "E: (BADAVATAR)");
    assert.deepEqual(results, []);

    // Controle positivo: a mesma pasta com default.xex volta a ser um jogo XEX.
    fs.writeFileSync(path.join(partial, "default.xex"), "fake-xex-binary");
    const done = await scanGamesDirectory(gamesDir, "E: (BADAVATAR)");
    assert.equal(done.length, 1);
    assert.equal(done[0].format, "xex");
    assert.equal(done[0].titleId, "454109F4");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanGamesDirectory: pasta com marca de instalacao em andamento nao aparece, nem vinda do cache", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-test-"));
  try {
    const gamesDir = path.join(tmp, "Games");
    const game = path.join(gamesDir, "Gears of War 3 - 4D5308AB");
    fs.mkdirSync(game, { recursive: true });
    fs.writeFileSync(path.join(game, "default.xex"), "fake-xex-binary");

    // Primeira varredura: jogo completo, entra no cache de 10 min.
    assert.equal((await scanGamesDirectory(gamesDir, "F:")).length, 1);

    // Reinstalacao comeca: a marca tem de esconder o jogo ja na varredura seguinte.
    const marker = path.join(game, ".xbox-companion-installing");
    fs.writeFileSync(marker, "Gears of War 3\n");
    assert.deepEqual(await scanGamesDirectory(gamesDir, "F:"), []);

    // Gravacao termina e a marca some: o jogo volta.
    fs.rmSync(marker);
    assert.equal((await scanGamesDirectory(gamesDir, "F:")).length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanContentDirectory: TitleID com pasta de tipo ainda sendo gravada nao aparece", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-test-"));
  try {
    const contentDir = path.join(tmp, "Content", "0000000000000000");
    const godDir = path.join(contentDir, "545408A7", "00007000");
    const typeDir = path.join(contentDir, "545408A7", "00000002");
    fs.mkdirSync(godDir, { recursive: true });
    fs.mkdirSync(typeDir, { recursive: true });
    fs.writeFileSync(path.join(godDir, "545408A700000000"), Buffer.alloc(1024, 2));
    fs.writeFileSync(path.join(typeDir, "pkg"), Buffer.alloc(1024, 3));
    fs.writeFileSync(path.join(typeDir, ".xbox-companion-installing"), "GTA V\n");

    assert.deepEqual(await scanContentDirectory(contentDir, "F:"), []);

    fs.rmSync(path.join(typeDir, ".xbox-companion-installing"));
    assert.equal((await scanContentDirectory(contentDir, "F:")).length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanContentDirectory: pastas apenas de DLC (00000002), TU (000B0000) ou cookies (00040000) nao viram card duplicado de jogo", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-dlc-only-"));
  try {
    const contentDir = path.join(tmp, "Content", "0000000000000000");
    // Jogo base instalado em Games/ e apenas DLC + TU + cookie em Content/
    fs.mkdirSync(path.join(contentDir, "415608C3", "00000002"), { recursive: true });
    fs.writeFileSync(path.join(contentDir, "415608C3", "00000002", "SeasonPass"), Buffer.alloc(100 * 1024, 1));
    fs.mkdirSync(path.join(contentDir, "415608C3", "000B0000"), { recursive: true });
    fs.writeFileSync(path.join(contentDir, "415608C3", "000B0000", "tu00000018_00000000"), Buffer.alloc(64 * 1024, 2));
    fs.mkdirSync(path.join(contentDir, "584D07D1", "00040000"), { recursive: true });
    fs.writeFileSync(path.join(contentDir, "584D07D1", "00040000", "asset_refresh_cookie"), Buffer.alloc(512, 3));

    // XBLA legitimo (000D0000) continua aparecendo normalmente
    fs.mkdirSync(path.join(contentDir, "584107F4", "000D0000"), { recursive: true });
    fs.writeFileSync(path.join(contentDir, "584107F4", "000D0000", "38AD647E"), Buffer.alloc(2048, 4));

    const nameMap = new Map([
      ["415608C3", "Call of Duty: Black Ops II"],
      ["584107F4", "Street Fighter II' HF"],
    ]);
    const results = await scanContentDirectory(contentDir, "E: (BADAVATAR)", nameMap);
    assert.equal(results.length, 1);
    assert.equal(results[0].titleId, "584107F4");
    assert.equal(results[0].name, "Street Fighter II' HF");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanUsbAndLocalGames: pula somente a unidade em preparo ativo e atualiza assim que o preparo termina", async (t) => {
  const Module = require("node:module");
  const scannerFile = path.resolve(__dirname, "../../services/localGameScannerService.js");
  const tmpPrep = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-prep-e-"));
  const tmpOther = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-scan-prep-f-"));
  t.after(() => {
    fs.rmSync(tmpPrep, { recursive: true, force: true });
    fs.rmSync(tmpOther, { recursive: true, force: true });
  });

  // Jogo na unidade em preparo e jogo em uma segunda unidade livre.
  fs.mkdirSync(path.join(tmpPrep, "Games", "Halo 3 - 4D5307E6"), { recursive: true });
  fs.writeFileSync(path.join(tmpPrep, "Games", "Halo 3 - 4D5307E6", "default.xex"), "xex");
  fs.mkdirSync(path.join(tmpOther, "Games", "Gears of War - 4D5307D5"), { recursive: true });
  fs.writeFileSync(path.join(tmpOther, "Games", "Gears of War - 4D5307D5", "default.xex"), "xex");

  let activePrepRoot = tmpPrep;
  const crashChecks = [];
  const dashLaunchChecks = [];
  const loaded = new Module(scannerFile, module);
  loaded.filename = scannerFile;
  loaded.paths = Module._nodeModulePaths(path.dirname(scannerFile));
  const realRequire = loaded.require.bind(loaded);
  const mocks = {
    "./badAvatarUsbService": {
      listFat32UsbDrives: async () => [
        { rootPath: tmpPrep, label: "BADAVATAR" },
        { rootPath: tmpOther, label: "EXTERNO" },
      ],
      isUsbPreparationActive: () => activePrepRoot !== null,
      getActiveUsbPreparationDriveRoot: () => activePrepRoot,
      isDriveUnderActiveUsbPreparation: (root) => activePrepRoot !== null && root === activePrepRoot,
    },
    "./fixedBadAvatarPreparationService": {
      reportConsoleCrashesOnConnectedDevice: async (root) => {
        crashChecks.push(root);
        return 0;
      },
    },
    "./settingsService": { readConfig: () => ({}) },
    "./auroraLibraryService": { xboxBuildGameNameMap: () => new Map() },
    "../infrastructure/serverLog": { appendAppEvent: () => {} },
    // Falha na remocao nunca pode derrubar a lista de jogos.
    "../infrastructure/bundledDashLaunch": {
      removeBundledDashLaunch: async (root) => {
        dashLaunchChecks.push(root);
        throw new Error("somente leitura");
      },
    },
  };
  loaded.require = (id) => (Object.hasOwn(mocks, id) ? mocks[id] : realRequire(id));
  loaded._compile(fs.readFileSync(scannerFile, "utf8"), scannerFile);

  const platform = Object.getOwnPropertyDescriptor(process, "platform");
  Object.defineProperty(process, "platform", { ...platform, value: "linux" });
  t.after(() => Object.defineProperty(process, "platform", platform));

  // Durante o preparo de tmpPrep: apenas tmpOther e varrida e checada para crashlog; tmpPrep fica livre de I/O.
  const during = await loaded.exports.scanUsbAndLocalGames(false);
  assert.deepEqual(during.map((g) => g.name), ["Gears of War"]);
  assert.deepEqual(crashChecks, [tmpOther]);
  assert.deepEqual(dashLaunchChecks, [tmpOther]);

  // Se outro preparo comecar imediatamente em tmpOther (sem pausa de 15 s), o cache fura e passa a listar tmpPrep.
  activePrepRoot = tmpOther;
  const switched = await loaded.exports.scanUsbAndLocalGames(false);
  assert.deepEqual(switched.map((g) => g.name), ["Halo 3"]);
  assert.deepEqual(crashChecks, [tmpOther, tmpPrep]);

  // Preparo termina: chamada seguinte SEM forceRefresh fura o cache de 15 s e inclui ambos os drives na hora.
  activePrepRoot = null;
  const after = await loaded.exports.scanUsbAndLocalGames(false);
  assert.deepEqual(after.map((g) => g.name), ["Gears of War", "Halo 3"]);
  assert.deepEqual(crashChecks, [tmpOther, tmpPrep, tmpPrep, tmpOther]);
});
