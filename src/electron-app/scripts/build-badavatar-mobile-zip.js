"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const yazl = require("yazl");

const {
  AURORA_READY_TO_PLAY_FILTER_PATH,
  READY_TO_PLAY_CONFIGURATION_VERSION,
  READY_TO_PLAY_MARKER_PATH,
  READY_TO_PLAY_VISIBLE_MARKER_PATH,
  generateAuroraReadyToPlayFilterLua,
  generateReadyToPlayLaunchIni,
  generateReadyToPlayMarker,
} = require("../infrastructure/readyToPlayConfiguration.js");
const { isForeignConsoleStatePath } = require("../infrastructure/foreignConsoleState.js");

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function loadPackageConfig(assetsRoot) {
  const indexPath = path.join(assetsRoot, "badavatar-package.json");
  const index = JSON.parse(fs.readFileSync(indexPath, "utf8"));
  const manifestPath = path.join(assetsRoot, index.manifestFileName);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const payloadRoot = path.join(assetsRoot, index.directoryName);
  return { index, manifest, payloadRoot };
}

/**
 * Monta o pacote ZIP do BadAvatar para preparo pelo celular (OTG) a partir dos assets versionados
 * e dos arquivos gerados da configuracao ready-to-play vigente (`launch.ini`, hook
 * `XboxCompanionReady.lua`, marcador em `.xbox-downloader/` e copia visivel em `Aurora/User/`).
 *
 * Exclui estado residual de outro console (`isForeignConsoleStatePath`) e usa Deflate padrao
 * (sem ZIP64) para maxima compatibilidade com extratores Android.
 */
async function buildBadAvatarMobileZip(options = {}) {
  const assetsRoot = options.assetsRoot || path.resolve(__dirname, "..", "assets");
  const { index, manifest, payloadRoot } = loadPackageConfig(assetsRoot);
  const outputPath =
    options.outputPath ||
    path.resolve(__dirname, "..", "..", "..", "dist", `${index.directoryName}.zip`);
  const verifyHashes = options.verifyHashes !== false;

  if (!fs.existsSync(payloadRoot)) {
    throw new Error(`Diretorio do payload nao encontrado: ${payloadRoot}`);
  }

  const generatedFiles = new Map([
    [AURORA_READY_TO_PLAY_FILTER_PATH, Buffer.from(generateAuroraReadyToPlayFilterLua(), "utf8")],
    [READY_TO_PLAY_MARKER_PATH, Buffer.from(generateReadyToPlayMarker(), "utf8")],
    [READY_TO_PLAY_VISIBLE_MARKER_PATH, Buffer.from(generateReadyToPlayMarker(), "utf8")],
    ["launch.ini", Buffer.from(generateReadyToPlayLaunchIni(), "utf8")],
  ]);
  const generatedLower = new Set([...generatedFiles.keys()].map((key) => key.toLowerCase()));

  const entries = [];
  for (const file of manifest.files) {
    const normalized = String(file.path || "").replace(/\\/g, "/");
    if (isForeignConsoleStatePath(normalized)) continue;
    if (generatedLower.has(normalized.toLowerCase())) continue;

    const fullPath = path.join(payloadRoot, ...normalized.split("/"));
    if (!fs.existsSync(fullPath)) {
      throw new Error(`Arquivo do manifesto ausente no payload: ${normalized}`);
    }
    if (verifyHashes && file.sha256) {
      const actualHash = sha256File(fullPath);
      if (actualHash !== file.sha256) {
        throw new Error(`SHA-256 divergente em ${normalized}: esperado ${file.sha256}, obtido ${actualHash}`);
      }
    }
    entries.push({ kind: "file", archivePath: normalized, sourcePath: fullPath });
  }

  for (const [archivePath, buffer] of generatedFiles.entries()) {
    entries.push({ kind: "buffer", archivePath, buffer });
  }

  entries.sort((a, b) => a.archivePath.localeCompare(b.archivePath, "en"));

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const tempPath = `${outputPath}.tmp-${process.pid}`;
  const zipFile = new yazl.ZipFile();
  const mtime = new Date(manifest.createdAt || "2026-01-01T00:00:00Z");

  for (const entry of entries) {
    if (entry.kind === "file") {
      zipFile.addFile(entry.sourcePath, entry.archivePath, { compress: true, mtime });
    } else {
      zipFile.addBuffer(entry.buffer, entry.archivePath, { compress: true, mtime });
    }
  }

  await new Promise((resolve, reject) => {
    const output = fs.createWriteStream(tempPath);
    output.on("error", reject);
    zipFile.outputStream.on("error", reject);
    output.on("close", resolve);
    zipFile.outputStream.pipe(output);
    zipFile.end();
  });

  fs.renameSync(tempPath, outputPath);
  const stat = fs.statSync(outputPath);
  return {
    outputPath,
    release: manifest.release,
    readyToPlayVersion: READY_TO_PLAY_CONFIGURATION_VERSION,
    entryCount: entries.length,
    sizeBytes: stat.size,
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let outputPath;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--out" && args[i + 1]) {
      outputPath = path.resolve(args[++i]);
    }
  }
  buildBadAvatarMobileZip({ outputPath })
    .then((result) => {
      console.log(
        `[badavatar-zip] Gerado ${result.outputPath} (release ${result.release}, ready-to-play v${result.readyToPlayVersion}, ${result.entryCount} entradas, ${result.sizeBytes} bytes)`,
      );
    })
    .catch((err) => {
      console.error(`[badavatar-zip] Falha ao montar pacote: ${err?.message || err}`);
      process.exit(1);
    });
}

module.exports = { buildBadAvatarMobileZip };
