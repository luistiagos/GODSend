import { app } from "electron";
import crypto from "crypto";
import path from "path";
import fs from "fs";
import { ensureDirectory, getWritableRuntimeRoot } from "../infrastructure/fileSystem";

export interface GodsendConfig {
  installId?: string;
  appDataDir?: string;
  storagePath?: string;
  torrentTempPath?: string;
  transferFolder?: string;
  saveBackupFolder?: string;
  profileLabels?: Record<string, string>;
  iaCookie?: string;
  iaAuthorization?: string;
  serverPort?: number | string;
  iaEmail?: string;
  iaScreenname?: string;
  romPath?: string;
  xboxIp?: string;
  ftpUser?: string;
  ftpPassword?: string;
  ftpScriptsPath?: string;
  defaultXboxDrive?: string;
  customGodPath?: string;
  customXexPath?: string;
  aria2ListenPort?: string | number;
  aria2DhtPort?: string | number;
  simpleMode?: boolean;
  providerPriority?: string[];
  errorReporting?: boolean;
  errorReportingEndpoint?: string;
  minDownloadSpeed?: string;
  autoCheckUpdates?: boolean;
  lastUpdateCheck?: number;
  skippedUpdateVersion?: string;
}

export function configFilePath(): string {
  return path.join(app.getPath("userData"), "config.json");
}

export function readConfig(): GodsendConfig {
  try {
    return JSON.parse(fs.readFileSync(configFilePath(), "utf8"));
  } catch {
    return {};
  }
}

export function getConfiguredAutoCheckUpdates(): boolean {
  const v = readConfig().autoCheckUpdates;
  return typeof v === "boolean" ? v : true;
}

export function getLastUpdateCheck(): number {
  const v = readConfig().lastUpdateCheck;
  return typeof v === "number" ? v : 0;
}

export function setLastUpdateCheck(timestamp: number): void {
  writeConfig({ lastUpdateCheck: timestamp });
}

export function getSkippedUpdateVersion(): string {
  const v = readConfig().skippedUpdateVersion;
  return typeof v === "string" ? v.trim() : "";
}

export function setSkippedUpdateVersion(version: string): void {
  writeConfig({ skippedUpdateVersion: version.trim() });
}

export function getConfiguredSimpleMode(): boolean {
  const v = readConfig().simpleMode;
  return typeof v === "boolean" ? v : true;
}

export function getConfiguredProviderPriority(): string[] {
  const v = readConfig().providerPriority;
  if (Array.isArray(v) && v.length > 0) {
    const allowed = ["huggingface", "ia", "minerva"];
    const filtered = v.filter(x => allowed.includes(x));
    if (filtered.length > 0) return filtered;
  }
  return ["huggingface", "ia", "minerva"];
}


export function writeConfig(partial: Partial<GodsendConfig>): GodsendConfig {
  const next = { ...readConfig(), ...partial };
  ensureDirectory(path.dirname(configFilePath()));
  fs.writeFileSync(configFilePath(), JSON.stringify(next, null, 2), "utf8");
  return next;
}

export function getConfiguredStoragePath(): string {
  const v = readConfig().storagePath;
  return typeof v === "string" ? v.trim() : "";
}

export function getConfiguredTorrentTempPath(): string {
  const v = readConfig().torrentTempPath;
  return typeof v === "string" ? v.trim() : "";
}

export function getDefaultTorrentTempPath(writableRoot: string): string {
  return path.join(writableRoot, "Temp", "torrent-dl");
}

export function getEffectiveTorrentTempPath(writableRoot: string): string {
  const custom = getConfiguredTorrentTempPath();
  return custom ? path.resolve(custom) : getDefaultTorrentTempPath(writableRoot);
}

export function getConfiguredTransferFolder(): string {
  const v = readConfig().transferFolder;
  return typeof v === "string" ? v.trim() : "";
}

export function getDefaultTransferFolder(writableRoot: string): string {
  return path.join(writableRoot, "Transfer");
}

export function getConfiguredSaveBackupFolder(): string {
  const v = readConfig().saveBackupFolder;
  return typeof v === "string" ? v.trim() : "";
}

export function getEffectiveSaveBackupFolder(): string {
  const custom = getConfiguredSaveBackupFolder();
  if (custom) return path.resolve(custom);
  const tf = getConfiguredTransferFolder();
  if (tf) return path.resolve(tf);
  return getDefaultTransferFolder(getWritableRuntimeRoot());
}

export function getConfiguredIACookie(): string {
  const v = readConfig().iaCookie;
  return typeof v === "string" ? v.trim() : "";
}

export function getConfiguredIAAuthorization(): string {
  const v = readConfig().iaAuthorization;
  return typeof v === "string" ? v.trim() : "";
}

export function getConfiguredServerPort(): number {
  const v = readConfig().serverPort;
  const n = parseInt(String(v), 10);
  if (isNaN(n) || n < 1 || n > 65535) return 8080;
  return n;
}

export function getConfiguredIAEmail(): string {
  const v = readConfig().iaEmail;
  return typeof v === "string" ? v.trim() : "";
}

export function getConfiguredIAScreenname(): string {
  const v = readConfig().iaScreenname;
  return typeof v === "string" ? v.trim() : "";
}

export function getConfiguredROMPath(): string {
  const v = readConfig().romPath;
  return typeof v === "string" ? v.trim() : "";
}

export function getDefaultROMPath(): string {
  return "Emulators\\RetroArch\\roms";
}

export function getConfiguredXboxIP(): string {
  const v = readConfig().xboxIp;
  return typeof v === "string" ? v.trim() : "";
}

export function getConfiguredFtpUser(): string {
  const v = readConfig().ftpUser;
  return typeof v === "string" && v.trim() !== "" ? v.trim() : "xboxftp";
}

export function getConfiguredFtpPassword(): string {
  const v = readConfig().ftpPassword;
  return typeof v === "string" ? v : "xboxftp";
}

export function getDefaultFtpScriptsPath(): string {
  return "/Hdd1/Aurora/User/Scripts/Utility/GODSend";
}

export function getConfiguredFtpScriptsPath(): string {
  const v = readConfig().ftpScriptsPath;
  return typeof v === "string" && v.trim() ? v.trim() : getDefaultFtpScriptsPath();
}

export function getConfiguredDefaultXboxDrive(): string {
  const v = readConfig().defaultXboxDrive;
  return typeof v === "string" ? v.trim() : "";
}

export function getConfiguredAria2ListenPort(): string {
  const v = readConfig().aria2ListenPort;
  const n = parseInt(String(v), 10);
  return isNaN(n) || n < 1 || n > 65535 ? "" : String(n);
}

export function getConfiguredAria2DhtPort(): string {
  const v = readConfig().aria2DhtPort;
  const n = parseInt(String(v), 10);
  return isNaN(n) || n < 1 || n > 65535 ? "" : String(n);
}

export function getConfiguredCustomGodPath(): string {
  const v = readConfig().customGodPath;
  return typeof v === "string" ? v.trim() : "";
}

export function getConfiguredCustomXexPath(): string {
  const v = readConfig().customXexPath;
  return typeof v === "string" ? v.trim() : "";
}

export function getConfiguredMinDownloadSpeed(): string {
  const v = readConfig().minDownloadSpeed;
  return typeof v === "string" ? v.trim() : "";
}

export function buildGodsendEnv(writableRoot: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GODSEND_HOME: writableRoot };
  const torrentTemp = getConfiguredTorrentTempPath();
  if (torrentTemp) env.GODSEND_TORRENT_TEMP = path.resolve(torrentTemp);
  const custom = getConfiguredTransferFolder();
  if (custom) env.GODSEND_TRANSFER = path.resolve(custom);
  const saveBackup = getConfiguredSaveBackupFolder();
  if (saveBackup) env.GODSEND_SAVE_BACKUP = path.resolve(saveBackup);
  const iaCookie = getConfiguredIACookie();
  if (iaCookie) env.GODSEND_IA_COOKIE = iaCookie;
  const iaAuth = getConfiguredIAAuthorization();
  if (iaAuth) env.GODSEND_IA_AUTHORIZATION = iaAuth;
  const romPath = getConfiguredROMPath();
  if (romPath) env.GODSEND_ROM_PATH = romPath;
  env.GODSEND_PORT = String(getConfiguredServerPort());
  env.GODSEND_FTP_USER = getConfiguredFtpUser();
  env.GODSEND_FTP_PASS = getConfiguredFtpPassword();
  const defaultDrive = getConfiguredDefaultXboxDrive();
  if (defaultDrive) env.GODSEND_DEFAULT_DRIVE = defaultDrive;
  const aria2Listen = getConfiguredAria2ListenPort();
  if (aria2Listen) env.GODSEND_ARIA2_LISTEN_PORT = aria2Listen;
  const aria2Dht = getConfiguredAria2DhtPort();
  if (aria2Dht) env.GODSEND_ARIA2_DHT_PORT = aria2Dht;
  const customGodPath = getConfiguredCustomGodPath();
  if (customGodPath) env.GODSEND_CUSTOM_GOD_PATH = customGodPath;
  const customXexPath = getConfiguredCustomXexPath();
  if (customXexPath) env.GODSEND_CUSTOM_XEX_PATH = customXexPath;

  const minSpeed = getConfiguredMinDownloadSpeed();
  if (minSpeed) env.GODSEND_MIN_DOWNLOAD_SPEED = minSpeed;

  const errorReporting = getConfiguredErrorReporting();
  env.GODSEND_ERROR_REPORTING = errorReporting ? "1" : "0";
  const errorReportingEndpoint = getConfiguredErrorReportingEndpoint();
  if (errorReportingEndpoint) env.GODSEND_ERROR_REPORTING_ENDPOINT = errorReportingEndpoint;
  const installId = getOrCreateInstallId();
  if (installId) env.GODSEND_INSTALL_ID = installId;

  return env;
}

const INSTALL_ID_RE = /^[a-f0-9]{16,64}$/i;
let fallbackSessionInstallId = "";

/**
 * Returns a persistent, anonymous random installation identifier (16 hex chars,
 * zero PII) shared across Electron and Go backend telemetry so recurring errors
 * can be correlated per installation.
 */
export function getOrCreateInstallId(): string {
  const existing = readConfig().installId;
  if (typeof existing === "string" && INSTALL_ID_RE.test(existing.trim())) {
    return existing.trim().toLowerCase();
  }
  if (!fallbackSessionInstallId) {
    fallbackSessionInstallId = crypto.randomBytes(8).toString("hex");
  }
  try {
    writeConfig({ installId: fallbackSessionInstallId });
  } catch {
    // Keep the generated in-memory ID if config.json cannot be written.
  }
  return fallbackSessionInstallId;
}

export function getConfiguredErrorReporting(): boolean {
  const v = readConfig().errorReporting;
  return typeof v === "boolean" ? v : true;
}

export function getConfiguredErrorReportingEndpoint(): string {
  const v = readConfig().errorReportingEndpoint;
  return typeof v === "string" ? v.trim() : "";
}
