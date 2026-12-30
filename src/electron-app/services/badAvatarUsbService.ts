/**
 * BadAvatar USB setup — downloads BadStick release packages and extracts them
 * to a FAT32 USB drive. Package URLs mirror LxcyDr0p/BadStick releases.
 * @see https://github.com/LxcyDr0p/BadStick
 */

import { app } from "electron";
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import https from "https";
import http from "http";
import { formatVolumeFat32 } from "../infrastructure/fat32Format";
import {
  enumerateSafeWindowsUsbDevices,
  requireSafeWindowsUsbTarget,
} from "../infrastructure/windowsUsbDeviceService";
import { powerShellExe, system32Exe } from "../infrastructure/windowsSystemExecutables";
import { appendAppEvent } from "../infrastructure/serverLog";
import { exploitProfileFiles, type ExploitProfileFile } from "./fixedBadAvatarPreparationService";
import { detectPreparedDeviceState, hasOutdatedReadyToPlayConfiguration } from "./preparedDeviceState";
import { detectXboxOneSeriesDeviceState } from "./xboxOneSeriesDeviceState";
import { quickCheckXeniaDriveAcl } from "../infrastructure/ntfsAclVerifier";
import type { PreparedDeviceState, XboxOneSeriesDeviceState } from "./preparedUsbDetection";

// The inherited writer downloads unpinned archives and extracts them directly
// onto the target. Keep it impossible to invoke until the trusted-manifest and
// transactional writer milestones replace that implementation.
const PREPARATION_WRITES_ENABLED = false;

const BADSTICK_PACKAGES_BASE =
  "https://github.com/LxcyDr0p/BadStick/releases/download/packages";

export interface UsbDriveInfo {
  rootPath: string;
  label: string;
  sizeBytes: number;
  fingerprint?: string;
  serialNumber?: string;
  friendlyName?: string;
  manufacturer?: string;
  diskNumber?: number;
  partitionNumber?: number;
  busType?: string;
  fileSystem?: string;
  freeBytes?: number;
  allocationUnitBytes?: number;
  safety?: {
    allowed: boolean;
    codes: string[];
    reasons: string[];
  };
  preparedState?: PreparedDeviceState;
  /** Preparado com configuração ready-to-play de versão anterior (marcador antigo, sem o atual). */
  readyToPlayOutdated?: boolean;
  xboxOneSeriesState?: XboxOneSeriesDeviceState;
}

export interface BadAvatarPackage {
  id: string;
  fileName: string;
  downloadUrl: string;
  required?: boolean;
}

export const BADAVATAR_CORE_PACKAGES: BadAvatarPackage[] = [
  {
    id: "badavatar",
    fileName: "Payload-XeUnshackle.zip",
    downloadUrl: `${BADSTICK_PACKAGES_BASE}/Payload-XeUnshackle.zip`,
    required: true,
  },
  {
    id: "xexmenu",
    fileName: "XeXMenu.zip",
    downloadUrl: `${BADSTICK_PACKAGES_BASE}/XeXMenu.zip`,
    required: true,
  },
];

export const BADAVATAR_OPTIONAL_PACKAGES: BadAvatarPackage[] = [
  {
    id: "proto",
    fileName: "Proto.zip",
    downloadUrl: `${BADSTICK_PACKAGES_BASE}/Proto.zip`,
  },
  {
    id: "freestyle",
    fileName: "Freestyle.zip",
    downloadUrl: `${BADSTICK_PACKAGES_BASE}/Freestyle.zip`,
  },
  {
    id: "aurora",
    fileName: "Aurora.zip",
    downloadUrl: `${BADSTICK_PACKAGES_BASE}/Aurora.zip`,
  },
];

export interface BadAvatarCreateOptions {
  driveRoot: string;
  expectedDeviceFingerprint?: string;
  formatDrive: boolean;
  overwriteExisting: boolean;
  installProto: boolean;
  installFreestyle: boolean;
  installAurora: boolean;
}

export interface BadAvatarProgress {
  status: string;
  percent: number;
  detail?: string;
}

export type ProgressCallback = (progress: BadAvatarProgress) => void;

export function isBadAvatarPreparationEnabled(): boolean {
  return PREPARATION_WRITES_ENABLED;
}

function cacheDir(): string {
  const dir = path.join(app.getPath("userData"), "badavatar-cache");
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function normalizeRoot(driveRoot: string): string {
  let root = driveRoot.trim();
  if (process.platform === "win32") {
    if (!root.endsWith("\\")) root += "\\";
  } else if (!root.endsWith("/")) {
    root += "/";
  }
  return root;
}

function runCommand(
  command: string,
  args: string[],
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d) => { stdout += d.toString(); });
    child.stderr?.on("data", (d) => { stderr += d.toString(); });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

export function isRunningAsAdmin(): Promise<boolean> {
  if (process.platform === "win32") {
    // Windows may deny net.exe itself. Rejecting locked the prepare button, which does not need this answer.
    return runCommand(system32Exe("net.exe", "net"), ["session"]).then((r) => r.code === 0, () => false);
  }
  if (process.platform === "linux") {
    return Promise.resolve(process.getuid?.() === 0);
  }
  // macOS: removable USB format via diskutil usually works without root
  return Promise.resolve(true);
}

/** True when elevation is required for formatting on this OS. */
export function formatRequiresElevation(): boolean {
  return process.platform === "win32" || process.platform === "linux";
}

async function listWindowsUsbDrives(): Promise<UsbDriveInfo[]> {
  const script = [
    "$usb = @(Get-Disk | Where-Object { $_.BusType -eq 'USB' } | Select-Object -ExpandProperty Number);",
    "Get-Partition | Where-Object {",
    "  $_.DriveLetter -and ($usb -contains $_.DiskNumber -or (Get-Disk -Number $_.DiskNumber).BusType -eq 'USB')",
    "} | ForEach-Object {",
    "  $v = Get-Volume -Partition $_ -ErrorAction SilentlyContinue;",
    "  [PSCustomObject]@{",
    "    RootPath = ($_.DriveLetter.ToString() + ':\\');",
    "    Label = if ($v.FileSystemLabel) { $v.FileSystemLabel } else { 'No Label' };",
    "    SizeBytes = [int64]($_.Size)",
    "  }",
    "} | ConvertTo-Json -Compress",
  ].join(" ");

  const { code, stdout } = await runCommand(powerShellExe(), [
    "-NoProfile",
    "-Command",
    script,
  ]);
  if (code !== 0 || !stdout.trim()) {
    // Fallback: any removable volume with a drive letter
    const fallback = [
      "Get-Volume | Where-Object {",
      "  $_.DriveLetter -and $_.DriveType -eq 'Removable'",
      "} | ForEach-Object {",
      "  [PSCustomObject]@{",
      "    RootPath = ($_.DriveLetter.ToString() + ':\\');",
      "    Label = if ($_.FileSystemLabel) { $_.FileSystemLabel } else { 'No Label' };",
      "    SizeBytes = [int64]$_.Size",
      "  }",
      "} | ConvertTo-Json -Compress",
    ].join(" ");
    const fb = await runCommand(powerShellExe(), ["-NoProfile", "-Command", fallback]);
    if (fb.code !== 0 || !fb.stdout.trim()) return [];
    return parseDriveJson(fb.stdout);
  }
  return parseDriveJson(stdout);
}

function parseDriveJson(stdout: string): UsbDriveInfo[] {
  try {
    const parsed = JSON.parse(stdout.trim());
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    return rows
      .filter((r) => r && r.RootPath)
      .map((r) => ({
        rootPath: String(r.RootPath),
        label: String(r.Label || "No Label"),
        sizeBytes: Number(r.SizeBytes) || 0,
      }));
  } catch {
    return [];
  }
}

async function listDarwinUsbDrives(): Promise<UsbDriveInfo[]> {
  const roots: UsbDriveInfo[] = [];
  const volumesRoot = "/Volumes";
  if (!fs.existsSync(volumesRoot)) return roots;

  let entries: string[] = [];
  try {
    entries = fs.readdirSync(volumesRoot);
  } catch {
    return roots;
  }

  for (const entry of entries) {
    if (entry.startsWith(".")) continue;
    const full = path.join(volumesRoot, entry);
    try {
      const stat = fs.statSync(full);
      if (!stat.isDirectory()) continue;

      const info = await runCommand("diskutil", ["info", full]);
      if (info.code !== 0) continue;
      if (/Internal:\s+Yes/i.test(info.stdout)) continue;
      if (!/Protocol:\s+USB|Device Location:\s+External|Removable Media:\s+Removable/i.test(info.stdout)) {
        if (!/Internal:\s+No/i.test(info.stdout)) continue;
      }

      const sizeMatch = info.stdout.match(/Disk Size:\s+[\d.]+\s+\w+\s+\((\d+)\s+Bytes\)/);
      roots.push({
        rootPath: full.endsWith("/") ? full : `${full}/`,
        label: entry,
        sizeBytes: sizeMatch ? Number(sizeMatch[1]) : 0,
      });
    } catch {
      /* skip */
    }
  }
  return roots;
}

function walkMountDirs(dir: string, depth: number, roots: UsbDriveInfo[], seen: Set<string>): void {
  if (depth > 4 || !fs.existsSync(dir)) return;
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.startsWith(".")) continue;
    const full = path.join(dir, entry);
    addLinuxMount(full, roots, seen);
    try {
      if (fs.statSync(full).isDirectory()) {
        walkMountDirs(full, depth + 1, roots, seen);
      }
    } catch {
      /* skip */
    }
  }
}

async function listLinuxUsbDrives(): Promise<UsbDriveInfo[]> {
  const roots: UsbDriveInfo[] = [];
  const seen = new Set<string>();

  const lsblk = await runCommand("lsblk", [
    "-J",
    "-o",
    "NAME,SIZE,LABEL,MOUNTPOINT,RM,TYPE",
  ]).catch(() => ({ code: 1, stdout: "", stderr: "" }));

  if (lsblk.code === 0 && lsblk.stdout.trim()) {
    try {
      const tree = JSON.parse(lsblk.stdout);
      const devices = tree.blockdevices || [];
      const walkBlk = (nodes: any[]) => {
        for (const n of nodes) {
          if (n.rm === true || n.rm === "1" || n.rm === 1) {
            if (n.type === "part" && n.mountpoint) {
              const mp = String(n.mountpoint);
              const rootPath = mp.endsWith("/") ? mp : `${mp}/`;
              if (!seen.has(rootPath)) {
                seen.add(rootPath);
                roots.push({
                  rootPath,
                  label: n.label || path.basename(mp),
                  sizeBytes: Number(n.size) || 0,
                });
              }
            }
          }
          if (n.children) walkBlk(n.children);
        }
      };
      walkBlk(devices);
    } catch {
      /* fall through to mount walk */
    }
  }

  for (const mountRoot of ["/media", "/run/media", "/mnt"]) {
    walkMountDirs(mountRoot, 0, roots, seen);
  }
  return roots;
}

function addLinuxMount(full: string, roots: UsbDriveInfo[], seen: Set<string>): void {
  try {
    const stat = fs.statSync(full);
    if (!stat.isDirectory()) return;
    const rootPath = full.endsWith("/") ? full : `${full}/`;
    if (seen.has(rootPath)) return;
    if (full === "/media" || full === "/mnt") return;
    seen.add(rootPath);
    roots.push({
      rootPath,
      label: path.basename(full),
      sizeBytes: 0,
    });
  } catch {
    /* skip */
  }
}

let exploitProfileBlockerLogged = "";

/**
 * O perfil do exploit vem do manifesto do pacote ativo. Se ele não puder ser lido, a varredura
 * segue sem poder provar nada — e uma lista vazia nunca vira "preparado", então o assistente
 * pergunta o modo do console em vez de convidar a pular a preparação. Loga uma vez por motivo:
 * a Home pede esta lista a cada 5 s.
 */
function readExploitProfileFiles(): ExploitProfileFile[] {
  try {
    return exploitProfileFiles();
  } catch (error: any) {
    const message = error?.message || String(error);
    if (exploitProfileBlockerLogged !== message) {
      exploitProfileBlockerLogged = message;
      appendAppEvent("usb", `sem o perfil do exploit para conferir os dispositivos: ${message}`);
    }
    return [];
  }
}

/**
 * Windows only sees USB drives through PowerShell — two or three powershell.exe per
 * listing, plus csc.exe for Add-Type — and the Home screen and the installed-games
 * counter ask for this list every few seconds, in the background too. On some
 * machines every one of those processes flashes a console window, so an idle app
 * kept blinking terminals on the screen.
 *
 * The listing is now reused until a mounted volume changes. Letters and serial
 * numbers come from stat() on each drive root (`dev` is the volume serial), which
 * spawns nothing; formatting mints a new serial and ejecting drops the letter. A
 * change keeps re-enumerating for USB_LIST_SETTLE_MS, because Windows shows the
 * letter a few seconds before Storage Management lists the disk, and caching that
 * empty answer would hide the drive until it is reconnected.
 */
const USB_LIST_SETTLE_MS = 15_000;
let mountedVolumes = "";
let mountedVolumesChangedAt = 0;
let usbListCache: UsbDriveInfo[] | null = null;
let usbListLastGood: UsbDriveInfo[] | null = null;
let usbListGeneration = 0;
let usbListInFlight: { generation: number; drives: Promise<UsbDriveInfo[]> } | null = null;
let usbPreparationActive = false;
let activePreparationDriveKey: string | null = null;
/**
 * Cache do resultado da verificação rápida de ACL NTFS por assinatura de volume (`root|mountedVolumes`),
 * garantindo que o polling de 5 s da Home NUNCA abra PowerShell repetidamente quando o dispositivo não mudou.
 */
const xeniaAclCache = new Map<string, boolean>();

function normalizePreparationDriveKey(driveRoot?: string): string | null {
  const trimmed = String(driveRoot || "").trim();
  if (!trimmed) return null;
  const winRootMatch = trimmed.match(/^([A-Za-z]):[/\\]*$/);
  if (winRootMatch) return `${winRootMatch[1].toUpperCase()}:`;
  return trimmed.replace(/[/\\]+$/, "").toLowerCase() || null;
}

/**
 * While a preparation runs, the Home list and the game counter keep polling, and on a slow
 * machine each extra powershell.exe makes the preparation's own revalidation slower — report
 * 9529 has two enumerations interleaved. Until it ends, the list answers with the last good one.
 * Passing `driveRoot` scopes background scan suppression to the drive actively being written.
 */
export function setUsbPreparationActive(active: boolean, driveRoot?: string): void {
  usbPreparationActive = active;
  activePreparationDriveKey = active ? normalizePreparationDriveKey(driveRoot) : null;
}

export function isUsbPreparationActive(): boolean {
  return usbPreparationActive;
}

export function getActiveUsbPreparationDriveRoot(): string | null {
  if (!usbPreparationActive || !activePreparationDriveKey) return null;
  return /^[A-Z]:$/.test(activePreparationDriveKey)
    ? `${activePreparationDriveKey}\\`
    : activePreparationDriveKey;
}

export function isDriveUnderActiveUsbPreparation(driveRoot?: string): boolean {
  if (!usbPreparationActive) return false;
  if (!activePreparationDriveKey) return true;
  const key = normalizePreparationDriveKey(driveRoot);
  return key !== null && key === activePreparationDriveKey;
}

/**
 * Forces the next listing to re-enumerate. For what changes neither letter nor
 * serial: chkdsk fixing the health hints, and whatever the user clicks "Atualizar"
 * for — a write-protect flag cleared in software, or a health probe that timed out
 * on the enumeration that got cached.
 */
export function invalidateUsbDriveListCache(): void {
  usbListCache = null;
  xeniaAclCache.clear();
  usbListGeneration++;
}

async function refreshUsbDriveFreeBytes(drives: UsbDriveInfo[]): Promise<void> {
  await Promise.all(
    drives.map(async (drive) => {
      try {
        const stats = await fs.promises.statfs(normalizeRoot(drive.rootPath));
        drive.freeBytes = stats.bavail * stats.bsize;
      } catch {
        // keep the last enumerated value
      }
    }),
  );
}

function mountedVolumeSignatureHasRoot(volumes: string, rootPath: string): boolean {
  const root = normalizeRoot(rootPath).toUpperCase();
  return volumes
    .split("|")
    .some((volume) => volume.toUpperCase().startsWith(root));
}

async function readMountedVolumes(): Promise<string> {
  const roots = Array.from({ length: 26 }, (_, i) => `${String.fromCharCode(65 + i)}:\\`);
  const volumes = await Promise.all(
    roots.map((root) =>
      fs.promises.stat(root).then(
        (stat) => `${root}${stat.dev}`,
        // Only a letter that does not exist drops out. A RAW volume — a new, foreign
        // or corrupted stick — has a letter whose stat fails, and must still count.
        (error) => (error?.code === "ENOENT" ? "" : `${root}!${error?.code}`),
      ),
    ),
  );
  return volumes.filter(Boolean).join("|");
}

async function listWindowsUsbDrivesOnVolumeChange(): Promise<UsbDriveInfo[]> {
  if (usbPreparationActive && usbListLastGood) {
    await refreshUsbDriveFreeBytes(usbListLastGood);
    return usbListLastGood;
  }
  const volumes = await readMountedVolumes();
  // Monotonic: a wall clock set backwards would keep the list unsettled for as long.
  const now = performance.now();
  const volumeSignatureChanged = volumes !== mountedVolumes;
  if (volumeSignatureChanged) {
    mountedVolumes = volumes;
    mountedVolumesChangedAt = now;
    usbListCache = null;
  }

  if (usbListCache) {
    // Downloads to the drive move free space without touching the volume serial.
    await refreshUsbDriveFreeBytes(usbListCache);
    return usbListCache;
  }

  const generation = usbListGeneration;
  try {
    // The only consumer of the health/repair hints is the device list this feeds.
    const drives = await enumerateSafeWindowsUsbDevices(true);
    usbListLastGood = drives;
    if (now - mountedVolumesChangedAt >= USB_LIST_SETTLE_MS && generation === usbListGeneration) {
      usbListCache = drives;
    }
    return drives;
  } catch (error: any) {
    if (usbListLastGood && (!volumeSignatureChanged || usbListLastGood.every((drive) => mountedVolumeSignatureHasRoot(volumes, drive.rootPath)))) {
      await refreshUsbDriveFreeBytes(usbListLastGood);
      appendAppEvent(
        "usb",
        `enumeracao indisponivel; mantendo a ultima lista confiavel: ${error?.message || String(error)}`,
      );
      return usbListLastGood;
    }
    throw error;
  }
}

/**
 * USB / external drives (any filesystem) suitable for BadAvatar setup.
 * @param fresh Re-enumerate even if no volume changed. For user actions only
 * ("Atualizar", after preparing or repairing) — background polls must leave it off.
 */
export async function listFat32UsbDrives(fresh = false): Promise<UsbDriveInfo[]> {
  let drives: UsbDriveInfo[] = [];
  if (process.platform === "win32") {
    if (fresh) invalidateUsbDriveListCache();
    let inFlight = usbListInFlight;
    // An enumeration that started before an invalidation holds the stale answer.
    if (!inFlight || inFlight.generation !== usbListGeneration) {
      const entry = {
        generation: usbListGeneration,
        drives: listWindowsUsbDrivesOnVolumeChange().finally(() => {
          if (usbListInFlight === entry) usbListInFlight = null;
        }),
      };
      usbListInFlight = inFlight = entry;
    }
    drives = await inFlight.drives;
  } else if (process.platform === "darwin") {
    drives = await listDarwinUsbDrives();
  } else if (process.platform === "linux") {
    drives = await listLinuxUsbDrives();
  }

  const exploitProfile = readExploitProfileFiles();
  await Promise.all(drives.map(async (drive) => {
    // While a preparation is actively writing to this drive, preserve its cached prepared/Xenia
    // state instead of probing Content/Aurora/Xbox360 on every 5 s UI poll (freeBytes was already
    // refreshed above so usbDriveListCache invariants remain intact).
    if (isDriveUnderActiveUsbPreparation(drive.rootPath) && drive.preparedState !== undefined) {
      return;
    }
    drive.preparedState = await detectPreparedDeviceState(drive.rootPath, exploitProfile, {
      requirePayloadDir: true,
      fileSystem: drive.fileSystem,
    });
    // [[badavatar-pendrive-antigo-nunca-recebe-launch-ini-com-contpatch-e-licpatch_2026-12-14T13-00]]
    drive.readyToPlayOutdated =
      (drive.preparedState === "preparado-bloqueado-lt" || drive.preparedState === "preparado-rgh")
        ? await hasOutdatedReadyToPlayConfiguration(drive.rootPath)
        : false;
    const aclCacheKey = `${normalizeRoot(drive.rootPath).toUpperCase()}|${mountedVolumes}`;
    const checkAclCached = async (root: string): Promise<boolean> => {
      if (!fresh && xeniaAclCache.has(aclCacheKey)) {
        return xeniaAclCache.get(aclCacheKey) === true;
      }
      const ok = await quickCheckXeniaDriveAcl(root);
      xeniaAclCache.set(aclCacheKey, ok);
      return ok;
    };
    drive.xboxOneSeriesState = await detectXboxOneSeriesDeviceState(drive.rootPath, {
      fileSystem: drive.fileSystem,
      xbox360PreparedState: drive.preparedState,
      checkAcl: checkAclCached,
    });
  }));
  return drives;
}

function isValidZip(filePath: string): boolean {
  try {
    const fd = fs.openSync(filePath, "r");
    const buf = Buffer.alloc(4);
    fs.readSync(fd, buf, 0, 4, 0);
    fs.closeSync(fd);
    return buf[0] === 0x50 && buf[1] === 0x4b;
  } catch {
    return false;
  }
}

function downloadFile(
  url: string,
  destPath: string,
  onProgress: (percent: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const follow = (fetchUrl: string, redirects = 0) => {
      if (redirects > 8) {
        reject(new Error("Too many redirects"));
        return;
      }
      const lib = fetchUrl.startsWith("https:") ? https : http;
      lib.get(fetchUrl, { headers: { "User-Agent": "GODsend-BadAvatar/1.0" } }, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          follow(res.headers.location, redirects + 1);
          return;
        }
        if (res.statusCode && res.statusCode >= 400) {
          reject(new Error(`Download failed (${res.statusCode})`));
          return;
        }
        const total = Number(res.headers["content-length"]) || 0;
        let received = 0;
        const file = fs.createWriteStream(destPath);
        res.on("data", (chunk: Buffer) => {
          received += chunk.length;
          if (total > 0) onProgress(Math.min(99, Math.round((received / total) * 100)));
        });
        res.pipe(file);
        file.on("finish", () => {
          file.close(() => resolve());
        });
        file.on("error", (err) => {
          fs.unlink(destPath, () => reject(err));
        });
      }).on("error", reject);
    };
    follow(url);
  });
}

async function extractZip(
  zipPath: string,
  destPath: string,
  overwrite: boolean,
): Promise<void> {
  if (process.platform === "win32") {
    const script = overwrite
      ? `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${destPath.replace(/'/g, "''")}' -Force`
      : [
          `$dest = '${destPath.replace(/'/g, "''")}';`,
          `Add-Type -AssemblyName System.IO.Compression.FileSystem;`,
          `[System.IO.Compression.ZipFile]::OpenRead('${zipPath.replace(/'/g, "''")}').Entries | ForEach-Object {`,
          `  $out = Join-Path $dest $_.FullName;`,
          `  if ($_.Name -and (Test-Path $out)) { return };`,
          `  $dir = Split-Path $out -Parent; if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null };`,
          `  if ($_.Name) { [System.IO.Compression.ZipFileExtensions]::ExtractToFile($_, $out, $false) }`,
          `}`,
        ].join(" ");
    const { code, stderr } = await runCommand(powerShellExe(), [
      "-NoProfile",
      "-Command",
      script,
    ]);
    if (code !== 0) throw new Error(stderr.trim() || "Extraction failed");
    return;
  }

  const args = overwrite
    ? ["-o", zipPath, "-d", destPath]
    : ["-n", zipPath, "-d", destPath];
  const { code, stderr } = await runCommand("unzip", args);
  if (code !== 0) {
    throw new Error(stderr.trim() || "Extraction failed (is unzip installed?)");
  }
}

function buildPackageList(opts: BadAvatarCreateOptions): BadAvatarPackage[] {
  const list = [...BADAVATAR_CORE_PACKAGES];
  if (opts.installProto) {
    list.push(BADAVATAR_OPTIONAL_PACKAGES.find((p) => p.id === "proto")!);
  }
  if (opts.installFreestyle) {
    list.push(BADAVATAR_OPTIONAL_PACKAGES.find((p) => p.id === "freestyle")!);
  }
  if (opts.installAurora) {
    list.push(BADAVATAR_OPTIONAL_PACKAGES.find((p) => p.id === "aurora")!);
  }
  return list;
}

export async function createBadAvatarUsb(
  opts: BadAvatarCreateOptions,
  onProgress: ProgressCallback,
): Promise<void> {
  if (process.platform !== "win32") {
    throw new Error("O novo preparador seguro está disponível somente no Windows nesta fase.");
  }
  if (!opts.expectedDeviceFingerprint) {
    throw new Error("Atualize a lista e selecione novamente o dispositivo USB.");
  }
  await requireSafeWindowsUsbTarget(opts.driveRoot, opts.expectedDeviceFingerprint);
  if (!PREPARATION_WRITES_ENABLED) {
    throw new Error(
      "A gravação permanece bloqueada nesta versão inicial. O manifesto confiável e o escritor transacional ainda estão em implementação.",
    );
  }

  const usbRoot = normalizeRoot(opts.driveRoot);
  if (!fs.existsSync(usbRoot)) {
    throw new Error("Selected drive is not available.");
  }

  if (opts.formatDrive) {
    if (formatRequiresElevation()) {
      const admin = await isRunningAsAdmin();
      if (!admin) {
        throw new Error(
          "Formatting requires Administrator privileges. Uncheck “Format USB” or restart GODsend as Administrator.",
        );
      }
    }
    await formatVolumeFat32(usbRoot, (p) =>
      onProgress({ status: p.status, percent: p.percent }),
    );
    await requireSafeWindowsUsbTarget(usbRoot, opts.expectedDeviceFingerprint);
  } else {
    onProgress({ status: "Skipping format (per your settings)…", percent: 3 });
  }

  const packages = buildPackageList(opts);
  const tempDir = cacheDir();
  const total = packages.length;

  for (let i = 0; i < packages.length; i++) {
    await requireSafeWindowsUsbTarget(usbRoot, opts.expectedDeviceFingerprint);
    const pkg = packages[i];
    const tempFile = path.join(tempDir, pkg.fileName);
    const basePercent = 10 + Math.round((i / total) * 80);

    const needsDownload =
      opts.overwriteExisting || !fs.existsSync(tempFile) || !isValidZip(tempFile);
    if (!needsDownload) {
      onProgress({
        status: `Using cached ${pkg.fileName}`,
        percent: basePercent,
        detail: `${i + 1}/${total}`,
      });
    } else {
      onProgress({
        status: `Downloading ${pkg.fileName}…`,
        percent: basePercent,
        detail: `${i + 1}/${total}`,
      });
      await downloadFile(pkg.downloadUrl, tempFile, (pct) => {
        onProgress({
          status: `Downloading ${pkg.fileName}…`,
          percent: basePercent + Math.round(pct * 0.4),
          detail: `${i + 1}/${total}`,
        });
      });
    }

    onProgress({
      status: `Extracting ${pkg.fileName}…`,
      percent: basePercent + 40,
      detail: `${i + 1}/${total}`,
    });
    await extractZip(tempFile, usbRoot, opts.overwriteExisting);
  }

  onProgress({ status: "Done! BadAvatar USB is ready.", percent: 100 });
}
