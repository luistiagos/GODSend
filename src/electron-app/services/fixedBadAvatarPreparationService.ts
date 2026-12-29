import { createHash } from "crypto";
import { app } from "electron";
import fs, { promises as fsPromises } from "fs";
import path from "path";
import {
  collectConsoleCrashArtifacts,
  describeConsoleCrashArtifacts,
  isConsoleCrashRecord,
  type ConsoleCrashArtifact,
} from "../infrastructure/consoleCrashArtifacts";
import {
  backupUsbUserProfilesAndSaves,
  restoreUsbUserProfilesAndSaves,
} from "../infrastructure/usbUserContentBackup";
import { formatVolumeFat32 } from "../infrastructure/fat32Format";
import { checkChkdskFatErrors, findBrokenEntries, isVolumeDirty } from "./driveRepairService";
import { hasLegacyXbox360Container } from "./preparedDeviceState";
import { isExploitProfilePath } from "../infrastructure/exploitProfile";
import { removeBundledDashLaunch } from "../infrastructure/bundledDashLaunch";
import { getBundledResourcesRoot, getRepoRoot } from "../infrastructure/fileSystem";
import { isForeignConsoleStatePath, quarantineForeignConsoleState } from "../infrastructure/foreignConsoleState";
import { quarantineConflictingRootBootEntries } from "../infrastructure/rootBootConflicts";
import {
  buildPreparationReceipt,
  writePreparationReceipt,
} from "../infrastructure/preparationReceipt";
import {
  formatPhysicalReadbackFailureSummary,
  selectCriticalBootFiles,
  verifyCriticalFilesPhysicalReadback,
  type CriticalFileExpectation,
  type PhysicalReadbackResult,
} from "../infrastructure/physicalFlashVerifier";
import { appendAppEvent } from "../infrastructure/serverLog";
import { reportError, reportErrorWithResult } from "../infrastructure/telemetry";
import { markErasedByFormat } from "../infrastructure/badAvatarPrepareError";
export { isForeignConsoleStatePath } from "../infrastructure/foreignConsoleState";
import {
  AURORA_READY_TO_PLAY_FILTER_PATH,
  generateAuroraReadyToPlayFilterLua,
  generateReadyToPlayMarker,
  generateReadyToPlayLaunchIni,
  READY_TO_PLAY_MARKER_PATH,
  READY_TO_PLAY_VISIBLE_MARKER_PATH,
  READY_TO_PLAY_CONFIGURATION_VERSION,
} from "../infrastructure/readyToPlayConfiguration";
import { executeTransactionalWriteToDevice } from "../infrastructure/simulatedTransactionalWriter";
import { buildTransactionalWritePlan, validateXboxTargetRelativePath } from "../infrastructure/transactionalWritePlan";
import { assessWriteCapacity } from "../infrastructure/writeCapacityPolicy";
import {
  describeVolumeIdentity,
  isMountManagerVolumeGuid,
  type PhysicalUsbDevice,
  type SafeUsbDevice,
} from "../infrastructure/deviceSafetyPolicy";
import {
  enumerateSafeWindowsUsbDevices,
  explainSlowEnumeration,
  flushWindowsUsbVolume,
  readWindowsUsbDiskLayout,
  requireSafeWindowsUsbTarget,
} from "../infrastructure/windowsUsbDeviceService";
import { assessXboxLayout } from "../infrastructure/xboxDiskLayoutPolicy";

const PACKAGE_INDEX_FILE_NAME = "badavatar-package.json";
const DEVICE_REVALIDATION_INTERVAL_MS = 10_000;
const DEVICE_REVALIDATION_INTERVAL_CEILING_MS = 30_000;
const DEVICE_REVALIDATION_DURATION_FACTOR = 4;

interface FixedPayloadPackageIndex {
  schemaVersion: 1;
  directoryName: string;
  manifestFileName: string;
  release: string;
  bundleSha256: string;
}

interface FixedPayloadManifestFile {
  path: string;
  sizeBytes: number;
  sha256: string;
}

interface FixedPayloadManifest {
  manifestVersion: 1;
  manifestId: string;
  release: string;
  createdAt: string;
  bundleSha256: string;
  fileCount: number;
  totalBytes: number;
  files: FixedPayloadManifestFile[];
}

export interface FixedPreparationRequest {
  driveRoot: string;
  expectedDeviceFingerprint: string;
  formatDrive: boolean;
  requirementsAccepted: boolean;
  isRghOnly?: boolean;
}

export interface FixedPreparationProgress {
  status: string;
  percent: number;
  detail?: string;
}

export interface FixedPreparationResult {
  release: string;
  fileCount: number;
  totalBytes: number;
  writtenFiles: number;
  reusedFiles: number;
  resumed: boolean;
  durationMs?: number;
  averageWriteBytesPerSec?: number;
  verificationBypassedCache?: boolean;
  volumeFlushed?: boolean;
  verificationMethod?: string;
  verificationWarning?: string;
  slowDriveWarning?: string;
}

const SLOW_DRIVE_MIN_BYTES_PER_SEC = 1.5 * 1024 * 1024; // 1.5 MB/s
const SLOW_DRIVE_DURATION_MS = 8 * 60 * 1000; // 8 minutos
const MIN_POST_FLUSH_CHECK_BYTES = 50 * 1024 * 1024; // 50 MiB

function assetsCandidates(): string[] {
  return [
    path.join(getBundledResourcesRoot(), "assets"),
    path.join(getRepoRoot(), "src", "electron-app", "assets"),
  ];
}

function loadPackageIndex(): { assetsRoot: string; index: FixedPayloadPackageIndex } {
  for (const assetsRoot of assetsCandidates()) {
    const indexPath = path.join(assetsRoot, PACKAGE_INDEX_FILE_NAME);
    if (!fs.existsSync(indexPath)) continue;
    const index = JSON.parse(fs.readFileSync(indexPath, "utf8"));
    if (
      index?.schemaVersion !== 1 ||
      !/^badavatar-[0-9A-Za-z._-]+$/.test(index?.directoryName || "") ||
      !/^badavatar-[0-9A-Za-z._-]+\.manifest\.json$/.test(index?.manifestFileName || "") ||
      typeof index?.release !== "string" ||
      !/^[a-f0-9]{64}$/.test(index?.bundleSha256 || "")
    ) {
      throw new Error("O arquivo da versão ativa do BadAvatar é inválido.");
    }
    return { assetsRoot, index: index as FixedPayloadPackageIndex };
  }
  throw new Error("O arquivo da versão ativa do BadAvatar não foi encontrado.");
}

function payloadCandidates(assetsRoot: string, index: FixedPayloadPackageIndex): string[] {
  return [
    process.env.GODSEND_BADAVATAR_PAYLOAD || "",
    path.join(assetsRoot, index.directoryName),
  ].filter(Boolean);
}

function firstExistingDirectory(candidates: string[]): string | null {
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isDirectory()) return candidate;
    } catch {
      // Try the next bundled/development location.
    }
  }
  return null;
}

function firstExistingFile(candidates: string[]): string | null {
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // Try the next bundled/development location.
    }
  }
  return null;
}

function deterministicTransactionId(
  bundleHash: string,
  fingerprint: string,
  scope = "",
): `${string}-${string}-${string}-${string}-${string}` {
  const seed = scope ? `${bundleHash}:${fingerprint}:${scope}` : `${bundleHash}:${fingerprint}`;
  const hex = createHash("sha256").update(seed, "utf8").digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function loadManifest(assetsRoot: string, index: FixedPayloadPackageIndex): FixedPayloadManifest {
  const manifestPath = firstExistingFile([path.join(assetsRoot, index.manifestFileName)]);
  if (!manifestPath) throw new Error(`O manifesto da versão ${index.release} não foi encontrado.`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (
    manifest?.manifestVersion !== 1 ||
    manifest?.manifestId !== "godsend.fixed.badavatar" ||
    typeof manifest?.release !== "string" ||
    !Number.isFinite(Date.parse(manifest?.createdAt)) ||
    !/^[a-f0-9]{64}$/.test(manifest?.bundleSha256 || "") ||
    !Number.isSafeInteger(manifest?.fileCount) ||
    !Number.isSafeInteger(manifest?.totalBytes) ||
    !Array.isArray(manifest?.files) ||
    manifest.files.length !== manifest.fileCount
  ) {
    throw new Error(`O manifesto da versão ${index.release} é inválido.`);
  }
  const seen = new Set<string>();
  let totalBytes = 0;
  const bundleHash = createHash("sha256");
  for (const file of manifest.files) {
    const relativePath = validateXboxTargetRelativePath(file?.path);
    const key = relativePath.toLowerCase();
    if (seen.has(key)) throw new Error(`Arquivo duplicado no pacote fixo: ${relativePath}.`);
    if (!Number.isSafeInteger(file?.sizeBytes) || file.sizeBytes < 0 || !/^[a-f0-9]{64}$/.test(file?.sha256 || "")) {
      throw new Error(`Entrada inválida no pacote fixo: ${relativePath}.`);
    }
    seen.add(key);
    totalBytes += file.sizeBytes;
    bundleHash.update(`${key}\n${file.sizeBytes}\n${file.sha256}\n`, "utf8");
  }
  if (
    manifest.release !== index.release ||
    manifest.bundleSha256 !== index.bundleSha256 ||
    totalBytes !== manifest.totalBytes ||
    bundleHash.digest("hex") !== manifest.bundleSha256
  ) {
    throw new Error(`O catálogo da versão ${index.release} foi alterado.`);
  }
  return manifest as FixedPayloadManifest;
}

async function listPayloadFiles(root: string, directory = root, output: string[] = []): Promise<string[]> {
  for (const entry of await fsPromises.readdir(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`O pacote contém um link não permitido: ${entry.name}.`);
    if (entry.isDirectory()) await listPayloadFiles(root, fullPath, output);
    else if (entry.isFile()) output.push(path.relative(root, fullPath).split(path.sep).join("/"));
  }
  return output;
}

async function createReadyToPlayStagingDirectory(sourceRoot: string, transactionId: string): Promise<string> {
  const directoryName = `.godsend-ready-to-play-${transactionId}`;
  const candidates = [
    path.join(path.dirname(sourceRoot), directoryName),
    path.join(app.getPath("temp"), directoryName),
  ];
  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      await fsPromises.rm(candidate, { recursive: true, force: true });
      await fsPromises.mkdir(candidate);
      return candidate;
    } catch (error) {
      lastError = error;
      await fsPromises.rm(candidate, { recursive: true, force: true }).catch(() => {});
    }
  }
  throw lastError || new Error("N\u00e3o foi poss\u00edvel criar o staging da configura\u00e7\u00e3o autom\u00e1tica.");
}

async function stagePayloadEntry(sourcePath: string, destinationPath: string): Promise<void> {
  await fsPromises.mkdir(path.dirname(destinationPath), { recursive: true });
  try {
    await fsPromises.link(sourcePath, destinationPath);
  } catch {
    await fsPromises.copyFile(sourcePath, destinationPath);
  }
}

async function replaceGeneratedEntry(
  entries: Array<{ sourcePath: string; relativePath: string; sizeBytes: number; sha256: string }>,
  stagingRoot: string,
  relativePath: string,
  contents: string,
): Promise<void> {
  const key = relativePath.toLowerCase();
  const destinationPath = path.join(stagingRoot, ...relativePath.split("/"));
  await fsPromises.mkdir(path.dirname(destinationPath), { recursive: true });
  await fsPromises.rm(destinationPath, { force: true });
  await fsPromises.writeFile(destinationPath, contents, "utf8");
  const stat = await fsPromises.stat(destinationPath);
  const existingIndex = entries.findIndex((entry) => entry.relativePath.toLowerCase() === key);
  if (existingIndex >= 0) entries.splice(existingIndex, 1);
  entries.push({
    sourcePath: destinationPath,
    relativePath,
    sizeBytes: stat.size,
    sha256: createHash("sha256").update(contents, "utf8").digest("hex"),
  });
}

const PREPARE_CRASH_REPORT_TIMEOUT_MS = 4_000;
const CONNECTED_CRASH_REPORT_TIMEOUT_MS = 15_000;
const CONNECTED_CRASH_RETRY_BASE_MS = 60_000;
const CONNECTED_CRASH_RETRY_MAX_MS = 300_000;

async function deliverConsoleCrashReport(
  method: string,
  message: string,
  extraLogs: string[],
  timeoutMs: number,
): Promise<boolean> {
  // Em producao `reportErrorWithResult` confirma o POST com logs (sem fallback GET sem logs).
  // Mocks legados de teste que fornecem apenas `reportError` continuam funcionando.
  if (typeof reportErrorWithResult === "function") {
    return reportErrorWithResult(
      "badavatar-console-crash",
      "services/fixedBadAvatarPreparationService.ts",
      method,
      message,
      "",
      extraLogs,
      { timeoutMs, allowGetFallback: false, skipSessionDedup: true },
    );
  }
  reportError(
    "badavatar-console-crash",
    "services/fixedBadAvatarPreparationService.ts",
    method,
    message,
    "",
    extraLogs,
  );
  return true;
}

/**
 * O pendrive volta ao PC com os dois vestígios que o console deixou de uma falha: o `crashlog.txt`
 * do DashLaunch e os dumps do Aurora. Antes isso dependia de pedir ao usuário que os procurasse e
 * enviasse à mão, e nenhuma reprodução real chegou. Nunca lança: diagnóstico não interrompe uma
 * preparação, e o dispositivo só é lido, nunca alterado.
 */
async function reportConsoleCrashArtifacts(
  driveRoot: string,
  bundledFiles: readonly FixedPayloadManifestFile[],
): Promise<number> {
  try {
    const collection = await collectConsoleCrashArtifacts(driveRoot, bundledFiles);
    if (collection.unreadable.length > 0) {
      appendAppEvent("BADAVATAR_CRASH", `Registros ilegíveis no pendrive: ${collection.unreadable.join("; ")}`);
    }
    if (collection.artifacts.length === 0) return 0;
    const summary = describeConsoleCrashArtifacts(collection);
    appendAppEvent("BADAVATAR_CRASH", `O console deixou registros de falha no pendrive: ${summary}`);
    const delivered = await deliverConsoleCrashReport(
      "prepareFixedBadAvatarDevice",
      `Pendrive preparado trouxe ${collection.artifacts.length} registro(s) de falha do console: ${summary}`,
      collection.artifacts.map((artifact) => `===== ${artifact.path} =====\n${artifact.content}`),
      PREPARE_CRASH_REPORT_TIMEOUT_MS,
    );
    // Sem formatar, o `crashlog.txt` continua no pendrive depois do preparo; so grava como enviado
    // quando a telemetria confirmou o recebimento, para tentar de novo depois se estiver offline.
    if (delivered) {
      rememberReportedConsoleCrashRecords(collection.artifacts);
      return collection.artifacts.length;
    }
    appendAppEvent(
      "BADAVATAR_CRASH",
      "Envio dos registros de falha durante o preparo não foi confirmado; o registro continua elegível para reenvio.",
    );
    return 0;
  } catch (error: any) {
    appendAppEvent(
      "BADAVATAR_CRASH",
      `Falha ao ler os registros de falha do console: ${error?.message || String(error)}`,
    );
    return 0;
  }
}

// O dump fica no pendrive até o próximo "Formatar antes", e o app é reaberto muitas vezes nesse
// meio-tempo: a dedupe do `reportError` é só da sessão. Aqui ficam os registros já enviados.
const REPORTED_CRASH_RECORDS_FILE = "console-crash-reports.json";
const REPORTED_CRASH_RECORDS_LIMIT = 200;
let reportedCrashRecords: Set<string> | null = null;
let cachedPayloadManifestFiles: FixedPayloadManifestFile[] | null = null;
let lastConnectedDeviceCrashFailure = "";
let lastConnectedDeviceUnreadable = "";
let lastConnectedDeviceDeliveryFailure = "";
const inFlightConnectedDeviceCrashReports = new Map<string, Promise<number>>();
const connectedDeviceRetryState = new Map<string, { signature: string; attempts: number; nextRetryAt: number }>();

function crashRecordKey(artifact: ConsoleCrashArtifact): string {
  return `${artifact.path.toLowerCase()}|${artifact.sizeBytes}|${artifact.modifiedAt}`;
}

function reportedCrashRecordsFile(): string {
  return path.join(app.getPath("userData"), REPORTED_CRASH_RECORDS_FILE);
}

function reportedConsoleCrashRecords(): Set<string> {
  if (!reportedCrashRecords) {
    try {
      const stored = JSON.parse(fs.readFileSync(reportedCrashRecordsFile(), "utf8"));
      reportedCrashRecords = new Set(Array.isArray(stored) ? stored.filter((key: unknown) => typeof key === "string") : []);
    } catch {
      reportedCrashRecords = new Set();
    }
  }
  return reportedCrashRecords;
}

/** Síncrono de propósito: duas coletas em paralelo nunca intercalam a gravação do arquivo. */
function rememberReportedConsoleCrashRecords(artifacts: readonly ConsoleCrashArtifact[]): void {
  const known = reportedConsoleCrashRecords();
  for (const artifact of artifacts) {
    if (isConsoleCrashRecord(artifact.path)) known.add(crashRecordKey(artifact));
  }
  const kept = [...known].slice(-REPORTED_CRASH_RECORDS_LIMIT);
  reportedCrashRecords = new Set(kept);
  try {
    fs.writeFileSync(reportedCrashRecordsFile(), JSON.stringify(kept), "utf8");
  } catch (error: any) {
    appendAppEvent(
      "BADAVATAR_CRASH",
      `Não foi possível gravar os registros de falha já enviados: ${error?.message || String(error)}`,
    );
  }
}

/** Memorizado como `exploitProfileFiles()`: a varredura de jogos instalados chama a coleta a cada ~21 s. */
function payloadManifestFiles(): FixedPayloadManifestFile[] {
  if (!cachedPayloadManifestFiles) {
    const { assetsRoot, index } = loadPackageIndex();
    cachedPayloadManifestFiles = loadManifest(assetsRoot, index).files;
  }
  return cachedPayloadManifestFiles;
}

/**
 * O cliente volta do console com o dump no pendrive/HD e o liga no PC para baixar mais jogos — quase
 * nunca para prepará-lo de novo, que era o único momento em que o dump era lido (chamado #254). Roda a
 * cada varredura de jogos instalados (`localGameScannerService.ts::scanUsbAndLocalGames`), então só
 * reporta um registro de falha ainda não enviado: o `debug.log` sozinho não conta, e o mesmo dump não
 * vai duas vezes, nem depois de reabrir o aplicativo. Só grava em `console-crash-reports.json` depois
 * que o POST de telemetria retorna 2xx (offline/timeout/5xx tenta de novo na próxima varredura) e
 * serializa chamadas concorrentes por dispositivo. O dispositivo só é lido. Nunca lança.
 * [[badavatar-crashlog-do-console-so-e-coletado-no-proximo-preparo_2026-12-14T13-00]]
 */
export function reportConsoleCrashesOnConnectedDevice(driveRoot: string): Promise<number> {
  const key = path.resolve(String(driveRoot || "")).toLowerCase();
  const existing = inFlightConnectedDeviceCrashReports.get(key);
  if (existing) return existing;

  const task = (async (): Promise<number> => {
    try {
      const collection = await collectConsoleCrashArtifacts(driveRoot, payloadManifestFiles());
      if (collection.unreadable.length > 0) {
        const unreadableKey = `${key}|${collection.unreadable.join(";")}`;
        if (unreadableKey !== lastConnectedDeviceUnreadable) {
          lastConnectedDeviceUnreadable = unreadableKey;
          appendAppEvent(
            "BADAVATAR_CRASH",
            `Registros ilegíveis no dispositivo ligado (${driveRoot}): ${collection.unreadable.join("; ")}`,
          );
        }
      }
      const known = reportedConsoleCrashRecords();
      const unsent = collection.artifacts.filter(
        (artifact) => isConsoleCrashRecord(artifact.path) && !known.has(crashRecordKey(artifact)),
      );
      if (unsent.length === 0) {
        connectedDeviceRetryState.delete(key);
        return 0;
      }
      const unsentSignature = unsent.map(crashRecordKey).join(",");
      const retryState = connectedDeviceRetryState.get(key);
      const now = Date.now();
      if (retryState && retryState.signature === unsentSignature && now < retryState.nextRetryAt) {
        return 0;
      }
      const deliveryAttemptKey = `${key}|${unsentSignature}`;
      const isRetry = deliveryAttemptKey === lastConnectedDeviceDeliveryFailure;
      const summary = describeConsoleCrashArtifacts(collection);
      if (!isRetry) {
        appendAppEvent(
          "BADAVATAR_CRASH",
          `Dispositivo ligado ao PC (${driveRoot}) trouxe registros de falha do console: ${summary}`,
        );
      }
      const delivered = await deliverConsoleCrashReport(
        "reportConsoleCrashesOnConnectedDevice",
        `Dispositivo preparado ligado ao PC trouxe ${unsent.length} registro(s) de falha do console ainda não enviado(s): ${summary}`,
        collection.artifacts.map((artifact) => `===== ${artifact.path} =====\n${artifact.content}`),
        CONNECTED_CRASH_REPORT_TIMEOUT_MS,
      );
      if (!delivered) {
        const attempts = retryState && retryState.signature === unsentSignature ? retryState.attempts + 1 : 1;
        const delayMs = Math.min(
          CONNECTED_CRASH_RETRY_MAX_MS,
          CONNECTED_CRASH_RETRY_BASE_MS * Math.pow(2, attempts - 1),
        );
        connectedDeviceRetryState.set(key, {
          signature: unsentSignature,
          attempts,
          nextRetryAt: Date.now() + delayMs,
        });
        if (!isRetry) {
          lastConnectedDeviceDeliveryFailure = deliveryAttemptKey;
          appendAppEvent(
            "BADAVATAR_CRASH",
            `Envio dos registros de falha de ${driveRoot} não foi confirmado (offline, telemetria desativada ou timeout); nova tentativa após backoff.`,
          );
        }
        return 0;
      }
      connectedDeviceRetryState.delete(key);
      if (isRetry) {
        appendAppEvent(
          "BADAVATAR_CRASH",
          `Registros de falha de ${driveRoot} enviados com sucesso após nova tentativa: ${summary}`,
        );
      }
      lastConnectedDeviceDeliveryFailure = "";
      rememberReportedConsoleCrashRecords(collection.artifacts);
      return unsent.length;
    } catch (error: any) {
      // A varredura repete a cada ~21 s: a mesma falha vai ao log uma vez.
      const message = error?.message || String(error);
      if (message !== lastConnectedDeviceCrashFailure) {
        lastConnectedDeviceCrashFailure = message;
        appendAppEvent("BADAVATAR_CRASH", `Falha ao ler os registros de falha do dispositivo ligado: ${message}`);
      }
      return 0;
    } finally {
      if (inFlightConnectedDeviceCrashReports.get(key) === task) {
        inFlightConnectedDeviceCrashReports.delete(key);
      }
    }
  })();

  inFlightConnectedDeviceCrashReports.set(key, task);
  return task;
}

/**
 * A pasta oculta de sistema "Xbox360" (formato legado de armazenamento do console em contêineres
 * Data0000..Data0003) tem precedência sobre a pasta Content da raiz FAT32 segundo a documentação
 * oficial e do ConsoleMods ("Files and Directories"). Quando está presente com dados, a dashboard original
 * do console ignora a pasta Content da raiz, impedindo que o perfil ABadAvatar seja reconhecido.
 * O preparo sem formatação é recusado para evitar que o usuário vá ao console com um pendrive inoperante.
 */
export async function requireNoLegacyXbox360Container(
  driveRoot: string,
  deps: {
    hasLegacyXbox360Container?: (rootPath: string) => Promise<boolean>;
  } = {},
): Promise<void> {
  const checkLegacy = deps.hasLegacyXbox360Container ?? hasLegacyXbox360Container;
  if (!(await checkLegacy(driveRoot))) return;
  appendAppEvent(
    "BADAVATAR",
    `pasta legada Xbox360 detectada em ${driveRoot}; preparo sem formatacao recusado`,
  );
  throw new Error(
    "O dispositivo contém a pasta oculta de sistema “Xbox360” (formato antigo de armazenamento do console). " +
    "Nessa estrutura, o Xbox 360 ignora o perfil do exploit na pasta Content. " +
    "Se houver perfis ou saves dentro dela, faça backup antes; depois marque “Formatar antes” (apaga tudo no pendrive) ou use “Remover Armazenamento do Xbox” nas Opções do Dispositivo no console e prepare novamente.",
  );
}

function requireFat32(device: { fileSystem?: string }): void {
  if (String(device.fileSystem || "").toUpperCase() !== "FAT32") {
    throw new Error("O dispositivo precisa estar em FAT32. Marque “Formatar antes” e tente novamente.");
  }
}

export async function requireCleanFileSystem(
  driveRoot: string,
  deps: {
    isVolumeDirty?: (rootPath: string) => Promise<boolean | null>;
    findBrokenEntries?: (rootPath: string) => Promise<string[]>;
    checkChkdskFatErrors?: (rootPath: string) => Promise<{ hasErrors: boolean; summary?: string } | null>;
  } = {},
): Promise<void> {
  const isDirty = deps.isVolumeDirty ?? isVolumeDirty;
  const findBroken = deps.findBrokenEntries ?? findBrokenEntries;
  const checkChkdsk = deps.checkChkdskFatErrors ?? checkChkdskFatErrors;

  const dirty = await isDirty(driveRoot);
  const broken = await findBroken(driveRoot);
  let chkdskErrors = false;

  // Se o bit NT ou a varredura não acusaram nada, confere a FAT real via CHKDSK somente-leitura
  // para pegar corrupções deixadas pelo console (onde o kernel do Xbox 360 não seta o bit NT do Windows).
  if (dirty !== true && broken.length === 0) {
    const chkdsk = await checkChkdsk(driveRoot);
    if (chkdsk?.hasErrors) {
      chkdskErrors = true;
    }
  }

  if (dirty !== true && broken.length === 0 && !chkdskErrors) return;

  const reason = [
    dirty === true ? "o Windows marcou o volume como sujo" : "",
    broken.length > 0 ? `entradas ilegíveis: ${broken.join("; ")}` : "",
    chkdskErrors ? "o CHKDSK detectou erros na estrutura da FAT" : "",
  ].filter(Boolean).join("; ");

  appendAppEvent("BADAVATAR", `sistema de arquivos danificado em ${driveRoot}: ${reason}`);
  throw new Error(
    "O sistema de arquivos do pendrive está danificado e gravar por cima pode falhar ou piorar o dano. " +
    "Em “Jogos Instalados”, use “Reparar (CHKDSK)”, que tenta preservar perfis e saves, e prepare de novo. " +
    "Se o reparo não resolver, marque “Formatar antes” (apaga tudo no pendrive). " +
    `Detalhe: ${reason}.`,
  );
}

export interface ExploitProfileFile {
  path: string;
  sizeBytes: number;
}

let cachedExploitProfileFiles: ExploitProfileFile[] | null = null;

/**
 * Os arquivos do perfil do exploit no pacote ativo — o que a detecção de estado confere no
 * dispositivo para responder "este pendrive tem o desbloqueio?" em vez de "tem alguma pasta de
 * Xbox?". Sai do manifesto já validado porque o XUID pertence ao pacote (ver
 * `infrastructure/exploitProfile.ts`).
 *
 * Lança se o pacote não trouxer nenhum: lista vazia jamais pode ser lida como "confere".
 * O resultado é memorizado porque a Home pede a lista de dispositivos a cada 5 s e validar o
 * manifesto significa reler e reconferir 643 entradas; só sucesso entra no cache.
 */
export function exploitProfileFiles(): ExploitProfileFile[] {
  if (cachedExploitProfileFiles) return cachedExploitProfileFiles;
  const { assetsRoot, index } = loadPackageIndex();
  const manifest = loadManifest(assetsRoot, index);
  const files = manifest.files
    .filter((file) => isExploitProfilePath(file.path))
    .map((file) => ({ path: file.path, sizeBytes: file.sizeBytes }));
  if (files.length === 0) {
    throw new Error(`O pacote ${manifest.release} não traz o perfil do exploit.`);
  }
  cachedExploitProfileFiles = files;
  return files;
}

export function inspectFixedPayloadReadiness(): {
  ready: boolean;
  blocker?: string;
  release?: string;
  fileCount?: number;
  totalBytes?: number;
} {
  try {
    const { assetsRoot, index } = loadPackageIndex();
    const root = firstExistingDirectory(payloadCandidates(assetsRoot, index));
    if (!root) return { ready: false, blocker: `A versão ${index.release} não foi incorporada ao aplicativo.` };
    const manifest = loadManifest(assetsRoot, index);
    return {
      ready: true,
      release: manifest.release,
      fileCount: manifest.fileCount,
      totalBytes: manifest.totalBytes,
    };
  } catch (error: any) {
    return { ready: false, blocker: error?.message || String(error) };
  }
}

const FORMATTED_DEVICE_ATTEMPTS = 20;

/**
 * The device that comes back after our own format, once its identity has settled. Windows is still
 * remounting the volume right after the format, and the first reading was accepted 9 s before the
 * 20% check read another fingerprint for the same stick — the preparation died with "O dispositivo
 * mudou" on a freshly erased pendrive. So a reading counts only when the next one agrees, and, when
 * `mountvol` gave the volume's GUID before the format, only once it gives one again: its error text
 * would otherwise be the identity, and it repeats (see `isMountManagerVolumeGuid`).
 * [[electron-main-preparo-com-formatar-antes-falha-em-dispositivo-mudou-desde-a-selecao-logo-depois-de-formatar_2026-12-04T20-09]]
 */
export async function waitForFormattedDevice(
  root: string,
  expectedVolumeBytes: number,
  requireVolumeGuid = false,
) {
  const normalizedRoot = root.trim().toUpperCase();
  let lastError: any;
  let previous: SafeUsbDevice | null = null;
  // A device first read on the last attempt still gets the reading that confirms it.
  for (
    let attempt = 0;
    attempt < FORMATTED_DEVICE_ATTEMPTS || (attempt === FORMATTED_DEVICE_ATTEMPTS && previous !== null);
    attempt++
  ) {
    try {
      const matches = (await enumerateSafeWindowsUsbDevices(false, root)).filter(
        (candidate) => candidate.rootPath.trim().toUpperCase() === normalizedRoot,
      );
      if (matches.length !== 1 || !matches[0].safety.allowed) {
        throw new Error("O dispositivo formatado ainda não voltou a ficar disponível com segurança.");
      }
      const candidate = matches[0];
      const actualBytes = candidate.partitionSizeBytes || candidate.sizeBytes;
      const tolerance = Math.max(16 * 1024 ** 2, Math.floor(expectedVolumeBytes * 0.01));
      if (Math.abs(actualBytes - expectedVolumeBytes) > tolerance) {
        throw new Error("A capacidade mudou após a formatação; selecione o dispositivo novamente.");
      }
      if (String(candidate.fileSystem || "").toUpperCase() !== "FAT32") {
        throw new Error("O dispositivo voltou a aparecer, mas ainda não está em FAT32.");
      }
      if (requireVolumeGuid && !isMountManagerVolumeGuid(candidate.volumeGuid)) {
        appendAppEvent("BADAVATAR", `dispositivo formatado sem GUID do volume: ${describeVolumeIdentity(candidate)}`);
        throw new Error("O dispositivo formatado ainda não voltou a ficar disponível com segurança.");
      }
      if (previous?.fingerprint === candidate.fingerprint) {
        appendAppEvent("BADAVATAR", `dispositivo formatado estavel: ${describeVolumeIdentity(candidate)}`);
        return candidate;
      }
      if (previous) {
        appendAppEvent(
          "BADAVATAR",
          `dispositivo formatado ainda assentando: ${describeVolumeIdentity(previous)} -> ${describeVolumeIdentity(candidate)}`,
        );
      }
      previous = candidate;
    } catch (error) {
      // `previous` stays: a failed reading in between does not make two equal fingerprints two volumes.
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (lastError) throw await explainSlowEnumeration(lastError, root);
  throw new Error("O dispositivo não voltou a ficar disponível após a formatação.");
}

function describeDiskLayout(device: PhysicalUsbDevice): string {
  return [
    device.partitionStyle || "estilo ?",
    `${device.partitionCount} particao(oes)`,
    `tipo ${device.mbrType}`,
    `setor ${device.logicalSectorSize}/${device.physicalSectorSize}`,
    device.fileSystem || "sistema de arquivos ?",
    `${device.partitionSizeBytes} bytes`,
    typeof device.partitionOffsetBytes === "number" ? `offset ${device.partitionOffsetBytes}` : "",
    `"${device.friendlyName}"`,
  ].filter(Boolean).join(", ");
}

/**
 * Releitura física sem cache (`FILE_FLAG_NO_BUFFERING`) + limpeza de atributos DOS (`+H/+S/+R`)
 * dos arquivos críticos de boot/exploit no dispositivo recém-preparado.
 *
 * O escritor transacional valida cada arquivo logo após escrevê-lo, o que no Windows costuma ler
 * do Page Cache em RAM. Em pendrives com capacidade falsificada (wrap-around depois de gravar
 * centenas de MB), células defeituosas ou porta USB instável, o perfil `ABadAvatar` ficava
 * corrompido na flash física enquanto o app relatava "Pronto!".
 */
export async function verifyWrittenBootFilesOnPhysicalFlash(
  driveRoot: string,
  entries: readonly CriticalFileExpectation[],
  deps: {
    verify?: (root: string, files: readonly CriticalFileExpectation[]) => Promise<PhysicalReadbackResult>;
    report?: typeof reportError;
  } = {},
): Promise<PhysicalReadbackResult> {
  const critical = selectCriticalBootFiles(entries);
  const verify = deps.verify ?? verifyCriticalFilesPhysicalReadback;
  const report = deps.report ?? reportError;
  const verification = await verify(driveRoot, critical);
  if (!verification.ok) {
    const summary = formatPhysicalReadbackFailureSummary(verification.failures);
    appendAppEvent(
      "BADAVATAR",
      `verificacao fisica pos-gravacao FALHOU em ${driveRoot} (metodo=${verification.method || "?"}, sem-cache=${verification.bypassedCache}): ${summary}`,
    );
    throw new Error(`Falha na verificação física pós-gravação: ${summary}`);
  }
  appendAppEvent(
    "BADAVATAR",
    `verificacao fisica pos-gravacao concluida em ${driveRoot}: ${verification.checkedCount}/${critical.length} arquivo(s) critico(s) validados (metodo=${verification.method || "?"}, sem-cache=${verification.bypassedCache}, volume-flush=${verification.volumeFlushed === true}, atributos-limpos=${verification.clearedAttributeCount})`,
  );
  if (!verification.bypassedCache || verification.volumeFlushed === false) {
    const detail =
      `Verificacao fisica degradada (metodo=${verification.method || "?"}, ` +
      `sem-cache=${verification.bypassedCache}, volume-flush=${verification.volumeFlushed === true}, ` +
      `arch=${process.arch}${verification.diagnosticError ? `, erro=${verification.diagnosticError}` : ""})`;
    appendAppEvent("BADAVATAR", detail);
    report(
      "badavatar-verify-fallback",
      "services/fixedBadAvatarPreparationService.ts",
      "verifyWrittenBootFilesOnPhysicalFlash",
      detail,
      "",
      [],
      false,
    );
  }
  return verification;
}

/**
 * Confere após o flush final que um volume recém-formatado não voltou praticamente vazio
 * (ex.: controlador de pendrive defeituoso que perdeu os dados após o flush).
 */
export async function assertPostFlushVolumeNotEmpty(
  driveRoot: string,
  expectedTotalBytes: number,
  formatted: boolean,
  writtenFiles: number,
  deps: {
    readStatfs?: (root: string) => Promise<{ blocks: number; bfree: number; bsize: number }>;
  } = {},
): Promise<void> {
  if (!formatted || writtenFiles <= 0 || expectedTotalBytes < MIN_POST_FLUSH_CHECK_BYTES) {
    return;
  }
  const readStatfs = deps.readStatfs ?? (async (root: string) => fsPromises.statfs(root));
  let stat: { blocks: number; bfree: number; bsize: number };
  try {
    stat = await readStatfs(driveRoot);
  } catch (err: any) {
    appendAppEvent("BADAVATAR", `conferencia pos-flush de espaco ocupado indisponivel em ${driveRoot}: ${err?.message || String(err)}`);
    return;
  }
  const totalBytes = Number(stat.blocks) * Number(stat.bsize);
  const freeBytes = Number(stat.bfree) * Number(stat.bsize);
  if (!Number.isFinite(totalBytes) || totalBytes <= 0 || !Number.isFinite(freeBytes) || freeBytes < 0) {
    return;
  }
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  const minimumExpectedUsed = Math.floor(expectedTotalBytes * 0.5);
  appendAppEvent(
    "BADAVATAR",
    `conferencia pos-flush de espaco em ${driveRoot}: usado=${usedBytes} bytes (esperado>=${minimumExpectedUsed}, total=${totalBytes}, livre=${freeBytes})`,
  );
  if (usedBytes < minimumExpectedUsed) {
    throw new Error(
      `Falha na verificação física pós-gravação: volume aparenta vazio após flush (usado=${usedBytes} bytes, esperado>=${minimumExpectedUsed} bytes).`,
    );
  }
}

/**
 * "Preparado" tem de significar "o console lê". O Xbox 360 lista como "Não Formatado" um FAT32 em
 * GPT, com uma segunda partição (mesmo sem letra), com o tipo de partição errado ou com setor de
 * 4 KB, e o preparo declarava esse dispositivo pronto porque só conferia o sistema de arquivos. A
 * regra mora em `xboxDiskLayoutPolicy.ts`; aqui se decide o que dizer e a quem.
 *
 * Num pendrive a linha vem da enumeração nativa, que não vê layout, e o layout é lido uma vez pelo
 * script físico. Layout desconhecido (essa leitura não respondeu) passa e fica no log, e isso é
 * deliberado: reprovar ali tiraria o preparo sem formatar das máquinas em que o `Get-Disk` não
 * responde. Com "Formatar antes", o script elevado já conferiu o layout que entregou.
 *
 * Devolve o veredito e a linha de onde o layout foi lido (a física, quando houve leitura), para o
 * recibo do preparo levar o layout ao pendrive ([[badavatar-dispositivo-preparado-aparece-como-nao-formatado-no-xbox-360_2026-10-08T17-09]]).
 */
export async function requireXboxReadableLayout(
  driveRoot: string,
  device: PhysicalUsbDevice,
  formatted: boolean,
  deps: {
    readLayout?: (driveRoot: string) => Promise<PhysicalUsbDevice | null>;
    report?: typeof reportError;
  } = {},
): Promise<{ verdict: "ok" | "unknown"; device: PhysicalUsbDevice }> {
  const readLayout = deps.readLayout ?? readWindowsUsbDiskLayout;
  const report = deps.report ?? reportError;

  let source = device;
  let layout = assessXboxLayout(device);
  if (layout.verdict === "unknown") {
    const physical = await readLayout(driveRoot);
    if (physical) {
      source = physical;
      layout = assessXboxLayout(physical);
    }
  }
  if (layout.verdict === "unknown") {
    appendAppEvent("BADAVATAR", `layout do disco ${driveRoot} nao conferido: a enumeracao fisica nao o informou`);
    return { verdict: "unknown", device: source };
  }

  const summary = describeDiskLayout(source);
  appendAppEvent(
    "BADAVATAR",
    `layout do disco: ${summary} -> ${layout.verdict === "ok" ? "o Xbox 360 le" : `reprovado (${layout.codes.join(", ")})`}`,
  );
  if (layout.verdict === "ok") return { verdict: "ok", device: source };

  const reasons = layout.reasons.join(" ");
  if (!layout.fixableByFormat) {
    throw new Error(`Este dispositivo não funciona no Xbox 360. ${reasons} Use outro pendrive ou HD.`);
  }
  if (!formatted) {
    throw new Error(
      `O Xbox 360 não vai ler este dispositivo como está. ${reasons} Marque “Formatar antes” e tente novamente.`,
    );
  }
  // Acabamos de formatar: o layout errado saiu do nosso formatador, e é isso que a telemetria precisa ver.
  report(
    "badavatar-layout",
    "services/fixedBadAvatarPreparationService.ts",
    "prepareFixedBadAvatarDevice",
    `Formatacao terminou com layout que o Xbox 360 nao le (${layout.codes.join(", ")}): ${summary}`,
  );
  throw new Error(
    `A formatação terminou, mas o disco ficou num formato que o Xbox 360 não lê. ${reasons} ` +
      "Fale com o suporte e informe esta mensagem.",
  );
}

/**
 * Time between full revalidations when the last one took `lastFullValidationMs`. The copy waits
 * for each full revalidation, so a fixed 10 s interval on a PC where it takes ~7 s left ~40% of the
 * write phase waiting on PowerShell; spacing it at 4 × its duration keeps that wait near 20%.
 * Never below 10 s, never above 30 s, so a swapped device is still caught within half a minute.
 * [[electron-main-preparo-em-pc-lento-para-a-copia-a-cada-revalidacao-usb-e-a-fisica-de-hd-entra-em-toda-revalidacao_2026-10-10T23-00]]
 */
export function revalidationIntervalFor(lastFullValidationMs: number): number {
  return Math.min(
    DEVICE_REVALIDATION_INTERVAL_CEILING_MS,
    Math.max(DEVICE_REVALIDATION_INTERVAL_MS, lastFullValidationMs * DEVICE_REVALIDATION_DURATION_FACTOR),
  );
}

export function createThrottledUsbTargetRevalidator(root: string, fingerprint: string): () => Promise<void> {
  let lastFullValidationAt = 0;
  let lastFullValidationMs = 0;
  let pendingFullValidation: Promise<void> | null = null;

  return async () => {
    try {
      await fsPromises.access(root);
    } catch {
      lastFullValidationAt = 0;
      throw new Error("O dispositivo USB não está acessível. Reconecte o pendrive e tente novamente.");
    }

    const now = Date.now();
    if (now - lastFullValidationAt < revalidationIntervalFor(lastFullValidationMs)) return;

    if (!pendingFullValidation) {
      const startedAt = Date.now();
      pendingFullValidation = requireSafeWindowsUsbTarget(root, fingerprint)
        .then(() => {
          lastFullValidationAt = Date.now();
          lastFullValidationMs = lastFullValidationAt - startedAt;
        })
        .finally(() => {
          pendingFullValidation = null;
        });
    }
    await pendingFullValidation;
  };
}

/**
 * A failure after "Formatar antes" erased the drive leaves it empty and not ready; the error says so
 * (`markErasedByFormat`), so the screen does not read like an ordinary failure on an intact stick.
 */
export async function prepareFixedBadAvatarDevice(
  request: FixedPreparationRequest,
  onProgress: (progress: FixedPreparationProgress) => void,
): Promise<FixedPreparationResult> {
  const formatState = { done: false };
  try {
    return await runFixedPreparation(request, onProgress, formatState);
  } catch (error) {
    throw formatState.done ? markErasedByFormat(error) : error;
  }
}

async function runFixedPreparation(
  request: FixedPreparationRequest,
  onProgress: (progress: FixedPreparationProgress) => void,
  formatState: { done: boolean },
): Promise<FixedPreparationResult> {
  if (process.platform !== "win32") throw new Error("A preparação está disponível somente no Windows.");
  if (!request?.isRghOnly && !request?.requirementsAccepted) {
    throw new Error("Confirme os requisitos do Xbox 360 antes de preparar o dispositivo.");
  }
  if (!request?.driveRoot || !/^[a-f0-9]{64}$/i.test(request?.expectedDeviceFingerprint || "")) {
    throw new Error("Atualize a lista e selecione novamente o pendrive ou HD.");
  }

  let device = await requireSafeWindowsUsbTarget(request.driveRoot, request.expectedDeviceFingerprint);

  // O manifesto sobe para antes da formatação porque é ele que separa um dump do console do
  // usuário de uma cópia do estado que veio no pacote — e formatar apaga o dump. Esta é a única
  // janela em que o vestígio de uma reprodução ainda existe quando "Formatar antes" está marcado.
  const { assetsRoot, index } = loadPackageIndex();
  let sourceRoot = firstExistingDirectory(payloadCandidates(assetsRoot, index));
  if (!sourceRoot) throw new Error(`A versão ${index.release} não foi encontrada no aplicativo.`);
  const manifest = loadManifest(assetsRoot, index);

  onProgress({ status: "Procurando registros de falha do console…", percent: 1 });
  const crashArtifacts = await reportConsoleCrashArtifacts(request.driveRoot, manifest.files);
  if (crashArtifacts > 0) {
    onProgress({
      status: "Registros de falha do console recolhidos do pendrive.",
      percent: 2,
      detail: `${crashArtifacts} arquivo(s)`,
    });
  }

  if (!request.formatDrive) {
    onProgress({ status: "Conferindo o sistema de arquivos do pendrive…", percent: 3 });
    // O formato vem antes da saúde: um NTFS/exFAT sujo voltaria "Reparar (CHKDSK)", e reparar não
    // muda o formato (chamado #473).
    requireFat32(device);
    await requireNoLegacyXbox360Container(request.driveRoot);
    await requireCleanFileSystem(request.driveRoot);
  }

  let userContentBackupSnapshotDir: string | null = null;
  if (request.formatDrive) {
    onProgress({ status: "Salvando backup preventivo de perfis e saves…", percent: 3 });
    try {
      const backupResult = await backupUsbUserProfilesAndSaves(request.driveRoot, {
        exploitFiles: manifest.files.filter((f) => isExploitProfilePath(f.path)),
        onProgress: (status) => onProgress({ status, percent: 3 }),
      });
      if (backupResult.totalFiles > 0) {
        userContentBackupSnapshotDir = backupResult.backupDir;
        appendAppEvent(
          "BADAVATAR",
          `Backup preventivo concluído antes da formatação: ${backupResult.totalFiles} arquivo(s) salvos em ${backupResult.backupDir}`,
        );
        onProgress({
          status: `Backup preventivo: ${backupResult.totalFiles} perfil(is)/save(s) preservado(s).`,
          percent: 4,
          detail: `${backupResult.totalFiles} arquivo(s)`,
        });
      }
    } catch (backupErr: any) {
      appendAppEvent(
        "BADAVATAR",
        `Aviso: backup preventivo de perfis/saves falhou: ${backupErr?.message || String(backupErr)}`,
      );
    }

    const expectedVolumeBytes = device.partitionSizeBytes || device.sizeBytes;
    const formatted = await formatVolumeFat32(request.driveRoot, (progress) => {
      onProgress({ status: progress.status, percent: Math.min(12, progress.percent) });
    }, "BADAVATAR", {
      expectedVolumeGuid: device.volumeGuid,
      expectedVolumeBytes,
    });
    formatState.done = true;
    // Quando o formatador recria a tabela (GPT, segunda partição), a partição muda de tamanho;
    // o script elevado informa qual ficou, e é contra ela que o dispositivo que volta é conferido.
    device = await waitForFormattedDevice(
      request.driveRoot,
      formatted.partitionBytes ?? expectedVolumeBytes,
      isMountManagerVolumeGuid(device.volumeGuid),
    );
  }

  const effectiveDeviceFingerprint = device.fingerprint;

  requireFat32(device);

  onProgress({ status: "Conferindo se o Xbox 360 vai ler o dispositivo…", percent: 13 });
  const layoutCheck = await requireXboxReadableLayout(request.driveRoot, device, request.formatDrive);

  onProgress({ status: `Verificando o pacote ${manifest.release}…`, percent: 14 });
  const transactionScope = request.isRghOnly
    ? `rgh-only-ready-to-play-v${READY_TO_PLAY_CONFIGURATION_VERSION}`
    : `badavatar-ready-to-play-v${READY_TO_PLAY_CONFIGURATION_VERSION}`;
  const transactionId = deterministicTransactionId(
    manifest.bundleSha256,
    effectiveDeviceFingerprint,
    transactionScope,
  );

  const actualPaths = (await listPayloadFiles(sourceRoot)).sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
  const expectedPaths = manifest.files.map((file) => file.path).sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
  if (actualPaths.length !== expectedPaths.length || actualPaths.some((item, index) => item !== expectedPaths[index])) {
    throw new Error(`Os arquivos incorporados da versão ${manifest.release} não correspondem ao catálogo.`);
  }

  let entries = manifest.files.map((file) => ({
    sourcePath: path.join(sourceRoot, ...file.path.split("/")),
    relativePath: file.path,
    sizeBytes: file.sizeBytes,
    sha256: file.sha256,
  }));

  let tempStagingDir: string | null = null;

  try {
    entries = entries.filter((entry) => !isForeignConsoleStatePath(entry.relativePath));
    if (request.isRghOnly) {
      entries = entries.filter((entry) => entry.relativePath.startsWith("Aurora/"));
    }

    onProgress({ status: "Configurando inicializa\u00e7\u00e3o e biblioteca do Aurora\u2026", percent: 17 });
    tempStagingDir = await createReadyToPlayStagingDirectory(sourceRoot, transactionId);
    for (const entry of entries) {
      const destinationPath = path.join(tempStagingDir, ...entry.relativePath.split("/"));
      await stagePayloadEntry(entry.sourcePath, destinationPath);
      entry.sourcePath = destinationPath;
    }

    await replaceGeneratedEntry(
      entries,
      tempStagingDir,
      AURORA_READY_TO_PLAY_FILTER_PATH,
      generateAuroraReadyToPlayFilterLua(),
    );
    await replaceGeneratedEntry(
      entries,
      tempStagingDir,
      READY_TO_PLAY_MARKER_PATH,
      generateReadyToPlayMarker(),
    );
    await replaceGeneratedEntry(
      entries,
      tempStagingDir,
      READY_TO_PLAY_VISIBLE_MARKER_PATH,
      generateReadyToPlayMarker(),
    );
    await replaceGeneratedEntry(
      entries,
      tempStagingDir,
      "launch.ini",
      generateReadyToPlayLaunchIni(),
    );
    sourceRoot = tempStagingDir;

    const plan = await buildTransactionalWritePlan({
      sourceRoot,
      deviceFingerprint: effectiveDeviceFingerprint,
      manifestId: manifest.manifestId,
      manifestRelease: manifest.release,
      entries,
    }, new Date(manifest.createdAt), transactionId);

    // Remove sobras de um teste de capacidade interrompido anteriormente antes de medir espaço livre.
    const staleProbeDir = path.join(request.driveRoot, ".xbox-downloader", "capacity-probe");
    await fsPromises.rm(staleProbeDir, { recursive: true, force: true }).catch(() => {});

    onProgress({ status: "Verificando espaço disponível…", percent: 20 });
    device = await requireSafeWindowsUsbTarget(request.driveRoot, effectiveDeviceFingerprint);
    const capacity = await assessWriteCapacity(plan, request.driveRoot, {
      fileSystem: device.fileSystem,
      totalBytes: device.partitionSizeBytes || device.sizeBytes,
      freeBytes: device.freeBytes,
      allocationUnitBytes: device.allocationUnitBytes,
    });
    if (!capacity.allowed) throw new Error(capacity.blockers[0] || "O dispositivo não possui espaço suficiente.");

    const revalidateTarget = createThrottledUsbTargetRevalidator(
      request.driveRoot,
      effectiveDeviceFingerprint,
    );
    await revalidateTarget();

    onProgress({ status: "Verificando arquivos conflitantes na raiz do dispositivo…", percent: 22 });
    const quarantinedRootConflicts = await quarantineConflictingRootBootEntries(
      request.driveRoot,
      revalidateTarget,
    );
    if (quarantinedRootConflicts.length > 0) {
      const names = quarantinedRootConflicts.map((item) => item.originalName).join(", ");
      appendAppEvent(
        "BADAVATAR",
        `arquivos conflitantes na raiz isolados em quarentena (prevencao de E71): ${names}`,
      );
      onProgress({
        status: `Arquivos conflitantes na raiz isolados para evitar erro E71 (${names}).`,
        percent: 22,
        detail: `${quarantinedRootConflicts.length} item(ns)`,
      });
    }

    onProgress({ status: "Preservando em quarentena o estado antigo do pacote…", percent: 23 });
    await quarantineForeignConsoleState(
      request.driveRoot,
      request.isRghOnly ? manifest.files.filter((file) => file.path.startsWith("Aurora/")) : manifest.files,
      revalidateTarget,
    );
    if (!request.isRghOnly) {
      const removedDashLaunch = await removeBundledDashLaunch(request.driveRoot, revalidateTarget);
      if (removedDashLaunch.length > 0) {
        appendAppEvent("BADAVATAR", `instalador do DashLaunch removido: ${removedDashLaunch.length} arquivo(s)`);
      }
    }

    const writeStartedAt = Date.now();
    const result = await executeTransactionalWriteToDevice(plan, request.driveRoot, {
      revalidateTarget,
      onProgress: (progress) => onProgress({
        status: progress.status,
        percent: 24 + Math.floor(progress.percent * 0.72),
        detail: `${Math.min(progress.completedFiles + 1, progress.totalFiles)}/${progress.totalFiles}`,
      }),
    });
    const writeDurationMs = Math.max(1, Date.now() - writeStartedAt);
    const writtenBytes = result.writtenBytes ?? (result.writtenFiles > 0 ? plan.totalBytes : 0);
    const averageWriteBytesPerSec = writtenBytes > 0
      ? Math.round((writtenBytes / writeDurationMs) * 1000)
      : 0;

    if (userContentBackupSnapshotDir) {
      onProgress({ status: "Restaurando perfis e saves pessoais preservados…", percent: 97 });
      try {
        const restoreResult = await restoreUsbUserProfilesAndSaves(
          userContentBackupSnapshotDir,
          request.driveRoot,
        );
        appendAppEvent(
          "BADAVATAR",
          `Restauração de perfis/saves concluída: ${restoreResult.restoredFiles} arquivo(s) restaurados no pendrive.`,
        );
        if (restoreResult.restoredFiles > 0) {
          onProgress({
            status: `Restaurado(s) ${restoreResult.restoredFiles} perfil(is)/save(s) no pendrive.`,
            percent: 98,
            detail: `${restoreResult.restoredFiles} arquivo(s)`,
          });
        }
      } catch (restoreErr: any) {
        appendAppEvent(
          "BADAVATAR",
          `Aviso: falha ao restaurar perfis/saves pós-formatação: ${restoreErr?.message || String(restoreErr)}`,
        );
      }
    }

    onProgress({ status: "Confirmando gravação física na memória do dispositivo…", percent: 99 });
    const verification = await verifyWrittenBootFilesOnPhysicalFlash(request.driveRoot, plan.entries);

    // Fora da transação, e depois dela: o recibo carrega data e versão, e qualquer byte volátil
    // dentro do plano faria toda retomada interrompida falhar (ver preparationReceipt.ts).
    // Diagnóstico nunca derruba uma preparação que já terminou de gravar.
    try {
      const layoutRow = layoutCheck.device;
      const receipt = buildPreparationReceipt({
        isRghOnly: request.isRghOnly === true,
        appVersion: app.getVersion(),
        release: manifest.release,
        readyToPlayVersion: READY_TO_PLAY_CONFIGURATION_VERSION,
        diskLayout: {
          verdict: layoutCheck.verdict,
          formatted: request.formatDrive === true,
          partitionStyle: layoutRow.partitionStyle,
          partitionCount: layoutRow.partitionCount,
          mbrType: layoutRow.mbrType,
          logicalSectorSize: layoutRow.logicalSectorSize,
          physicalSectorSize: layoutRow.physicalSectorSize,
          fileSystem: layoutRow.fileSystem,
          partitionSizeBytes: layoutRow.partitionSizeBytes,
          // A linha relida antes da escrita passou por fillAllocationUnits; a do portão pode vir com 0.
          allocationUnitBytes: device.allocationUnitBytes || layoutRow.allocationUnitBytes,
          model: layoutRow.friendlyName,
          manufacturer: layoutRow.manufacturer,
        },
      });
      await writePreparationReceipt(request.driveRoot, receipt);
      appendAppEvent(
        "BADAVATAR",
        `recibo do preparo gravado: modo ${receipt.mode}, pacote ${receipt.release}, layout ${layoutCheck.verdict}`,
      );
    } catch (error: any) {
      appendAppEvent("BADAVATAR", `falha ao gravar o recibo do preparo: ${error?.message || String(error)}`);
    }

    // Best-effort final volume flush after writing preparo.json so FAT32 directory
    // entries and FSInfo are committed even if the user unplugs without clicking Eject.
    let finalFlushed = verification.volumeFlushed === true;
    try {
      const flushedNow = await flushWindowsUsbVolume(request.driveRoot);
      if (flushedNow) finalFlushed = true;
    } catch {
      /* best-effort */
    }

    // Confere que o volume recém-formatado realmente retém os arquivos após o flush final.
    await assertPostFlushVolumeNotEmpty(
      request.driveRoot,
      plan.totalBytes,
      request.formatDrive === true,
      result.writtenFiles,
    );

    const verificationWarning = !verification.bypassedCache
      ? "O Windows não permitiu confirmar todos os arquivos fora da memória temporária. Clique em “Ejetar pendrive com segurança” e, se quiser garantir, reconecte no computador para conferir se as pastas Aurora, Content e BadUpdatePayload continuam lá."
      : !finalFlushed
        ? "O preparo terminou, mas o Windows não confirmou o esvaziamento automático do cache de gravação. Clique obrigatoriamente em “Ejetar pendrive com segurança” antes de desconectar."
        : undefined;

    const slowDriveWarning =
      writtenBytes >= 100 * 1024 * 1024 &&
      ((averageWriteBytesPerSec > 0 && averageWriteBytesPerSec < SLOW_DRIVE_MIN_BYTES_PER_SEC) ||
        writeDurationMs > SLOW_DRIVE_DURATION_MS)
        ? "Este pendrive gravou bem devagar. Depois de clicar em “Ejetar pendrive com segurança”, recomendamos reconectar no computador para conferir se as pastas continuam gravadas antes de levar ao Xbox (ou rodar “Testar Capacidade” em Jogos Instalados)."
        : undefined;

    appendAppEvent(
      "BADAVATAR",
      `preparo concluido em ${request.driveRoot}: tempo=${Math.round(writeDurationMs / 1000)}s, ` +
        `vel=${(averageWriteBytesPerSec / (1024 * 1024)).toFixed(2)} MB/s, ` +
        `sem-cache=${verification.bypassedCache}, flush=${finalFlushed}, metodo=${verification.method || "?"}`,
    );

    return {
      release: manifest.release,
      fileCount: plan.entries.length,
      totalBytes: plan.totalBytes,
      writtenFiles: result.writtenFiles,
      reusedFiles: result.reusedFiles,
      resumed: result.resumed,
      durationMs: writeDurationMs,
      averageWriteBytesPerSec,
      verificationBypassedCache: verification.bypassedCache,
      volumeFlushed: finalFlushed,
      verificationMethod: verification.method,
      ...(verificationWarning ? { verificationWarning } : {}),
      ...(slowDriveWarning ? { slowDriveWarning } : {}),
    };
  } finally {
    if (tempStagingDir) {
      await fsPromises.rm(tempStagingDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
