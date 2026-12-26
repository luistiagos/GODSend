import { app } from "electron";
import https from "node:https";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn, type SpawnOptions } from "node:child_process";
import {
  getConfiguredAutoCheckUpdates,
  getLastUpdateCheck,
  setLastUpdateCheck,
  getSkippedUpdateVersion,
  setSkippedUpdateVersion,
} from "./settingsService";
import { appendAppEvent } from "../infrastructure/serverLog";
import { reportError } from "../infrastructure/telemetry";
import { powerShellExe, system32Exe } from "../infrastructure/windowsSystemExecutables";

export interface VersionManifest {
  version: string;
  versionCode?: number | string;
  releaseDate?: string;
  channel?: string;
  downloadUrl: string;
  sha256?: string;
  size?: number;
  notes?: string;
  portableUrl?: string;
  hfUrl?: string;
  /** Windows 32-bit build. The top-level fields are the x64 build, which a 32-bit copy must never download. */
  ia32?: ManifestBuild;
}

export interface ManifestBuild {
  version: string;
  releaseDate?: string;
  downloadUrl: string;
  sha256?: string;
  size?: number;
  notes?: string;
}

/**
 * The build of the manifest this copy may update to, or null when there is none
 * for its architecture. A 32-bit copy only takes the `ia32` block: the top-level
 * link is the x64 portable, which would replace it and then refuse to start
 * ("requer Windows 64 bits").
 */
export function selectManifestBuild(manifest: VersionManifest, arch: string): ManifestBuild | null {
  if (arch === "ia32") {
    const build = manifest.ia32;
    return build && build.version && build.downloadUrl ? build : null;
  }
  const downloadUrl = manifest.downloadUrl || manifest.portableUrl;
  if (!manifest.version || !downloadUrl) return null;
  return {
    version: manifest.version,
    releaseDate: manifest.releaseDate,
    downloadUrl,
    sha256: manifest.sha256,
    size: manifest.size,
    notes: manifest.notes,
  };
}

export interface UpdateCheckResult {
  ok: boolean;
  updateAvailable: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseDate?: string;
  notes?: string;
  downloadUrl?: string;
  sha256?: string;
  size?: number;
  skipped?: boolean;
  error?: string;
}

export interface UpdateProgress {
  percent: number;
  bytesDownloaded: number;
  totalBytes: number;
  speedBytesPerSec: number;
}

const UPDATE_ENDPOINTS = [
  "https://versions.digitalstoregames.com/XBOX360Companion/version.json",
  "https://versions.digitalstoregames.com/version.json",
];

const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

let currentDownloadAbortController: AbortController | null = null;
let lastDownloadedUpdatePath: string | null = null;
let lastDownloadedSha256: string | null = null;

/**
 * Compare two semver strings: returns true if remote > current.
 */
export function isNewerVersion(remote: string, current: string): boolean {
  if (!remote || !current) return false;

  const clean = (v: string) => v.trim().replace(/^v/i, "");
  const rParts = clean(remote).split(".").map((n) => parseInt(n, 10) || 0);
  const cParts = clean(current).split(".").map((n) => parseInt(n, 10) || 0);

  const maxLen = Math.max(rParts.length, cParts.length);
  for (let i = 0; i < maxLen; i++) {
    const r = rParts[i] ?? 0;
    const c = cParts[i] ?? 0;
    if (r > c) return true;
    if (r < c) return false;
  }
  return false;
}

/**
 * Fetches JSON content with HTTPS/HTTP supporting redirects and timeout.
 */
function fetchJson<T>(url: string, timeoutMs = 15000): Promise<T> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === "http:" ? http : https;

    const req = lib.get(
      url,
      {
        headers: {
          "User-Agent": `Xbox360Companion/${app.getVersion()}`,
          "Cache-Control": "no-cache",
          Pragma: "no-cache",
        },
        timeout: timeoutMs,
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          const redirectUrl = new URL(res.headers.location, url).href;
          return fetchJson<T>(redirectUrl, timeoutMs).then(resolve, reject);
        }

        if (res.statusCode !== 200) {
          return reject(new Error(`HTTP ${res.statusCode}: ${res.statusMessage}`));
        }

        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          try {
            const parsed = JSON.parse(body);
            resolve(parsed as T);
          } catch (e: any) {
            reject(new Error(`Invalid JSON from ${url}: ${e.message}`));
          }
        });
      }
    );

    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
    });
  });
}

/**
 * Checks for updates against remote version.json.
 */
export async function checkForUpdates(force = false): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion();

  if (!force) {
    if (!getConfiguredAutoCheckUpdates()) {
      return {
        ok: true,
        updateAvailable: false,
        currentVersion,
        latestVersion: currentVersion,
      };
    }

    const lastCheck = getLastUpdateCheck();
    if (Date.now() - lastCheck < TWELVE_HOURS_MS) {
      return {
        ok: true,
        updateAvailable: false,
        currentVersion,
        latestVersion: currentVersion,
      };
    }
  }

  setLastUpdateCheck(Date.now());

  let manifest: VersionManifest | null = null;
  let lastErr: Error | null = null;

  for (const endpoint of UPDATE_ENDPOINTS) {
    try {
      const cacheBustUrl = `${endpoint}?t=${Date.now()}`;
      manifest = await fetchJson<VersionManifest>(cacheBustUrl, 10000);
      if (manifest && manifest.version) {
        break;
      }
    } catch (err: any) {
      lastErr = err;
    }
  }

  if (!manifest || !manifest.version) {
    const errorMsg = lastErr?.message || "Failed to reach update servers";
    appendAppEvent("UPDATE", `Check failed: ${errorMsg}`);
    return {
      ok: false,
      updateAvailable: false,
      currentVersion,
      latestVersion: currentVersion,
      error: errorMsg,
    };
  }

  const build = selectManifestBuild(manifest, process.arch);
  if (!build) {
    appendAppEvent("UPDATE", `Check result: no ${process.arch} build in the manifest (latest x64=${manifest.version})`);
    return {
      ok: true,
      updateAvailable: false,
      currentVersion,
      latestVersion: currentVersion,
    };
  }

  const latestVersion = build.version;
  const updateAvailable = isNewerVersion(latestVersion, currentVersion);

  if (!force && updateAvailable && getSkippedUpdateVersion() === latestVersion) {
    return {
      ok: true,
      updateAvailable: false,
      currentVersion,
      latestVersion,
      skipped: true,
      releaseDate: build.releaseDate,
      notes: build.notes,
      downloadUrl: build.downloadUrl,
      sha256: build.sha256,
      size: build.size,
    };
  }

  appendAppEvent(
    "UPDATE",
    `Check result: current=${currentVersion}, latest=${latestVersion}, updateAvailable=${updateAvailable}`
  );

  return {
    ok: true,
    updateAvailable,
    currentVersion,
    latestVersion,
    releaseDate: build.releaseDate,
    notes: build.notes,
    downloadUrl: build.downloadUrl,
    sha256: build.sha256,
    size: build.size,
  };
}

/**
 * Downloads update binary with progress and verifies SHA-256 hash.
 */
export async function downloadUpdate(
  downloadUrl: string,
  expectedSha256?: string,
  expectedSize?: number,
  onProgress?: (p: UpdateProgress) => void
): Promise<string> {
  if (currentDownloadAbortController) {
    currentDownloadAbortController.abort();
    currentDownloadAbortController = null;
  }

  const abortController = new AbortController();
  currentDownloadAbortController = abortController;

  const tempDir = path.join(os.tmpdir(), "godsend-update");
  if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
  }

  const targetTempFile = path.join(tempDir, "xboxcompanion-update.exe");
  const partFile = `${targetTempFile}.part`;

  if (fs.existsSync(partFile)) {
    try {
      fs.unlinkSync(partFile);
    } catch {}
  }

  return new Promise<string>((resolve, reject) => {
    let bytesDownloaded = 0;
    let totalBytes = expectedSize || 0;
    let lastTime = Date.now();
    let lastBytes = 0;
    let speedBytesPerSec = 0;

    const hash = crypto.createHash("sha256");
    const fileStream = fs.createWriteStream(partFile, { flags: "w" });

    function cleanup() {
      currentDownloadAbortController = null;
      if (fileStream && !fileStream.destroyed) {
        fileStream.destroy();
      }
    }

    abortController.signal.addEventListener("abort", () => {
      cleanup();
      try {
        if (fs.existsSync(partFile)) fs.unlinkSync(partFile);
      } catch {}
      reject(new Error("Download cancelado pelo usuario"));
    });

    function makeRequest(currentUrl: string) {
      const u = new URL(currentUrl);
      const lib = u.protocol === "http:" ? http : https;

      const req = lib.get(
        currentUrl,
        {
          headers: {
            "User-Agent": `Xbox360Companion/${app.getVersion()}`,
          },
        },
        (res) => {
          if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            const redirectUrl = new URL(res.headers.location, currentUrl).href;
            return makeRequest(redirectUrl);
          }

          if (res.statusCode !== 200) {
            cleanup();
            return reject(new Error(`Falha no download (HTTP ${res.statusCode}: ${res.statusMessage})`));
          }

          const contentLength = res.headers["content-length"];
          if (contentLength) {
            totalBytes = parseInt(contentLength, 10);
          }

          res.on("data", (chunk: Buffer) => {
            if (abortController.signal.aborted) return;
            bytesDownloaded += chunk.length;
            hash.update(chunk);

            const now = Date.now();
            if (now - lastTime >= 500) {
              const deltaBytes = bytesDownloaded - lastBytes;
              const deltaTime = (now - lastTime) / 1000;
              speedBytesPerSec = Math.round(deltaBytes / deltaTime);
              lastBytes = bytesDownloaded;
              lastTime = now;

              const percent = totalBytes > 0 ? Math.min(100, Math.round((bytesDownloaded / totalBytes) * 100)) : 0;
              if (onProgress) {
                onProgress({
                  percent,
                  bytesDownloaded,
                  totalBytes,
                  speedBytesPerSec,
                });
              }
            }
          });

          res.pipe(fileStream);

          fileStream.on("finish", () => {
            cleanup();
            fileStream.close(async () => {
              try {
                const calculatedSha256 = hash.digest("hex").toLowerCase();

                if (expectedSha256 && calculatedSha256 !== expectedSha256.toLowerCase()) {
                  if (fs.existsSync(partFile)) fs.unlinkSync(partFile);
                  return reject(
                    new Error(
                      `Falha de integridade SHA-256. Esperado: ${expectedSha256.slice(0, 12)}..., Calculado: ${calculatedSha256.slice(0, 12)}...`
                    )
                  );
                }

                if (fs.existsSync(targetTempFile)) {
                  fs.unlinkSync(targetTempFile);
                }
                fs.renameSync(partFile, targetTempFile);

                lastDownloadedUpdatePath = targetTempFile;
                lastDownloadedSha256 = calculatedSha256;

                if (onProgress) {
                  onProgress({
                    percent: 100,
                    bytesDownloaded,
                    totalBytes: bytesDownloaded,
                    speedBytesPerSec: 0,
                  });
                }

                appendAppEvent("UPDATE", `Download complete & verified: ${targetTempFile} (${calculatedSha256})`);
                resolve(targetTempFile);
              } catch (e: any) {
                reject(e);
              }
            });
          });

          fileStream.on("error", (err) => {
            cleanup();
            reject(err);
          });
        }
      );

      req.on("error", (err) => {
        cleanup();
        reject(err);
      });
    }

    makeRequest(downloadUrl);
  });
}

/**
 * Cancels any active update download.
 */
export function cancelUpdateDownload(): void {
  if (currentDownloadAbortController) {
    currentDownloadAbortController.abort();
    currentDownloadAbortController = null;
  }
}

const PENDING_UPDATE_FILE = "update-pending.json";
const UPDATE_RESULT_FILE = "update-result.txt";
const REPLACE_SCRIPT_FILE = "update-replace.ps1";
const REPLACE_LAUNCH_SCRIPT_FILE = "update-launch.ps1";
const REPLACE_CMD_SCRIPT_FILE = "update-replace.cmd";
const REPLACE_STATE_FILE = "update-replace.state";

export interface PendingUpdate {
  fromVersion: string;
  targetVersion: string;
  target: string;
  source: string;
}

export interface UpdateApplyFailure {
  fromVersion: string;
  targetVersion: string;
  currentVersion: string;
  reason: string;
}

let lastApplyFailure: UpdateApplyFailure | null = null;

/** Where downloadUpdate() leaves the verified package. */
export function getDownloadedUpdateFile(): string {
  return lastDownloadedUpdatePath || path.join(os.tmpdir(), "godsend-update", "xboxcompanion-update.exe");
}

/**
 * Picks the .exe the update overwrites. "" means there is none to overwrite
 * (dev build / not Windows). Throws when the only candidate is the portable's
 * extracted copy under %TEMP%: overwriting it updates nothing the user opens,
 * and the launcher deletes that folder on exit anyway.
 */
export function resolveReplaceTarget(opts: {
  portableFile?: string;
  isPackaged: boolean;
  platform: string;
  execPath: string;
  tmpDir: string;
}): string {
  if (opts.portableFile) return opts.portableFile;
  if (!(opts.isPackaged && opts.platform === "win32")) return "";
  const rel = path.win32.relative(opts.tmpDir.toLowerCase(), opts.execPath.toLowerCase());
  if (rel && !rel.startsWith("..") && !path.win32.isAbsolute(rel)) {
    throw new Error(
      `Este Xbox Companion foi aberto a partir de uma cópia temporária (${opts.execPath}), e não do xboxcompanion.exe. ` +
        "Não é possível atualizar automaticamente."
    );
  }
  return opts.execPath;
}

/**
 * Pre-flight writability check before quitting the app for an update.
 *
 * Node's `fs.accessSync(dir, W_OK)` does not check NTFS ACLs or Controlled
 * Folder Access on Windows, so we actually create, write and remove a tiny
 * probe file in the target directory. If permissions, read-only media,
 * Controlled Folder Access or a disconnected drive block writes (e.g. errors
 * 15920/15921/16338/16389 on `D:\`), we surface the error immediately in the
 * modal with manual steps instead of closing the app and reopening the old
 * version.
 */
export function verifyReplaceTargetWritable(targetExecutable: string): void {
  const targetDir = path.dirname(targetExecutable);
  const probeName = `.xboxcompanion-update-probe-${process.pid}-${crypto.randomBytes(4).toString("hex")}.tmp`;
  const probePath = path.join(targetDir, probeName);
  let fd: number | null = null;
  try {
    fd = fs.openSync(probePath, "wx");
    fs.writeSync(fd, Buffer.from("ok"));
    fs.closeSync(fd);
    fd = null;
  } catch (err: any) {
    const code = String(err?.code || "");
    const rawMsg = String(err?.message || err || "");
    if (code === "EACCES" || code === "EPERM" || code === "EROFS") {
      throw new Error(
        `Acesso negado ao gravar na pasta do executável (${targetDir}) [${code}]: ${rawMsg}`
      );
    }
    if (code === "ENOENT") {
      throw new Error(
        `A pasta ou unidade do executável não está acessível (${targetDir}) [${code}]: ${rawMsg}`
      );
    }
    if (code === "ENOSPC") {
      throw new Error(
        `Espaço insuficiente no disco de destino (${targetDir}) [${code}]: ${rawMsg}`
      );
    }
    throw new Error(`Não foi possível gravar na pasta do executável (${targetDir}): ${rawMsg}`);
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
    try {
      if (fs.existsSync(probePath)) fs.unlinkSync(probePath);
    } catch {}
  }
}

/**
 * Cleans up temporary `.old` / `.old.<digits>` / `.new` files left next to the
 * updated executable after a rename-aside swap (for example when the old
 * portable launcher was still finishing `RMDir /r $INSTDIR` after the new
 * version launched). Never touches unrelated files in the directory.
 */
export function cleanupOldUpdateArtifacts(
  targetExecutable: string,
  opts: { scheduleRetries?: boolean } = {}
): { removed: string[]; remaining: string[] } {
  const removed: string[] = [];
  const remaining: string[] = [];
  if (!targetExecutable) return { removed, remaining };

  const dir = path.dirname(targetExecutable);
  const baseLower = path.basename(targetExecutable).toLowerCase();
  let entries: string[];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return { removed, remaining };
  }

  for (const name of entries) {
    const lower = name.toLowerCase();
    const isBackup =
      lower === `${baseLower}.old` ||
      lower === `${baseLower}.new` ||
      (lower.startsWith(`${baseLower}.old.`) && /^\d+(?:\.\d+)*$/.test(lower.slice(baseLower.length + 5)));
    if (!isBackup) continue;

    const fullPath = path.join(dir, name);
    try {
      const st = fs.lstatSync(fullPath);
      if (!st.isFile()) continue;
      try {
        fs.chmodSync(fullPath, 0o666);
      } catch {}
      fs.unlinkSync(fullPath);
      removed.push(fullPath);
    } catch {
      remaining.push(fullPath);
    }
  }

  if (remaining.length > 0 && opts.scheduleRetries) {
    for (const delayMs of [15_000, 60_000]) {
      const timer = setTimeout(() => {
        try {
          cleanupOldUpdateArtifacts(targetExecutable, { scheduleRetries: false });
        } catch {}
      }, delayMs);
      if (typeof timer.unref === "function") timer.unref();
    }
  }

  return { removed, remaining };
}

const psQuote = (s: string) => `'${s.replace(/'/g, "''")}'`;

/**
 * PowerShell that swaps the .exe once Electron exits, writes the outcome to
 * `resultFile` and relaunches `target`.
 *
 * Key design invariants ([[electron-main-atualizacao-in-app-reabre-a-versao-antiga-sem-aviso_2026-09-24T15-18]]):
 *  1) `started` is written to `resultFile` immediately (plus PID/stage in
 *     `stateFile`), so the boot check separates "never ran", "still running
 *     because the user reopened manually", and "terminated prematurely".
 *  2) Waits for Electron (`waitPid`) first so backend/locks are released.
 *  3) Stages `source` to `<target>.new` and swaps via same-directory rename
 *     (`<target>` -> `<target>.old`, `<target>.new` -> `<target>`, with
 *     immediate rollback on error). On Windows, renaming a running `.exe`
 *     (`SEC_IMAGE` with `FILE_SHARE_DELETE`) succeeds EVEN WHILE the old
 *     portable launcher (`build/portable.nsi`) is still running `RMDir /r` or
 *     cannot be seen via `Get-Process.Path` (elevation / 32-bit / AV). Retries
 *     up to `copyWaitSeconds` (default 60 s, vs old 10 s) for transient AV
 *     `FileShare.Read` locks, with direct `Copy-Item` fallback if disk space
 *     prevents staging or folder policy blocks rename.
 *  4) After the swap, waits up to `cleanupWaitSeconds` (default 25 s, extended
 *     up to `waitSeconds` when `%TEMP%` has < 3 GB free for the new launcher's
 *     `checkFreeSpace`) for old launcher processes to exit so `<target>.old` is
 *     removed cleanly; any leftover `.old` is removed on next boot.
 *  5) On failure, inspects who holds `$target` (Windows Restart Manager
 *     `rstrtmgr.dll::RmGetList` + `Win32_Process` + `Get-Process`) and records
 *     wait outcome (`exited` vs `timeout`), attempts, and lockers in
 *     `update-result.txt` for telemetry.
 */
export function buildReplaceScript(opts: {
  target: string;
  source: string;
  resultFile: string;
  waitPid: number;
  waitSeconds?: number;
  launcherPid?: number;
  copyWaitSeconds?: number;
  cleanupWaitSeconds?: number;
  stateFile?: string;
}): string {
  const waitSeconds = Math.max(1, Math.round(opts.waitSeconds ?? 180));
  const copyWaitSeconds = Math.max(1, Math.round(opts.copyWaitSeconds ?? 60));
  const cleanupWaitSeconds = Math.max(0, Math.round(opts.cleanupWaitSeconds ?? 25));
  const launcherPid = Math.max(0, Math.round(opts.launcherPid ?? 0));
  const stateFile = opts.stateFile || path.join(path.dirname(opts.resultFile), REPLACE_STATE_FILE);

  // Single-line C# definition (no here-string) so the script parses identically
  // under both `-File` (production) and `-Command` (unit tests). Loaded ONLY
  // on failure (`if (-not $swapped)`), never on the happy path.
  const rmCSharp = [
    "using System;",
    "using System.Collections.Generic;",
    "using System.Runtime.InteropServices;",
    "public static class GodsendRmProbe {",
    "  [StructLayout(LayoutKind.Sequential)] struct RM_UNIQUE_PROCESS { public int dwProcessId; public System.Runtime.InteropServices.ComTypes.FILETIME ProcessStartTime; }",
    "  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct RM_PROCESS_INFO {",
    "    public RM_UNIQUE_PROCESS Process;",
    "    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string strAppName;",
    "    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string strServiceShortName;",
    "    public int ApplicationType; public uint AppStatus; public uint TSSessionId;",
    "    [MarshalAs(UnmanagedType.Bool)] public bool bRestartable;",
    "  }",
    "  [DllImport(\"rstrtmgr.dll\", CharSet = CharSet.Unicode)] static extern int RmStartSession(out uint h, int f, string k);",
    "  [DllImport(\"rstrtmgr.dll\")] static extern int RmEndSession(uint h);",
    "  [DllImport(\"rstrtmgr.dll\", CharSet = CharSet.Unicode)] static extern int RmRegisterResources(uint h, uint nf, string[] files, uint na, IntPtr a, uint ns, string[] s);",
    "  [DllImport(\"rstrtmgr.dll\", CharSet = CharSet.Unicode)] static extern int RmGetList(uint h, out uint needed, ref uint count, [In, Out] RM_PROCESS_INFO[] apps, ref uint reasons);",
    "  public static string[] GetLockers(string p) {",
    "    uint h; if (RmStartSession(out h, 0, Guid.NewGuid().ToString(\"N\")) != 0) return new string[0];",
    "    try {",
    "      if (RmRegisterResources(h, 1, new[] { p }, 0, IntPtr.Zero, 0, null) != 0) return new string[0];",
    "      uint needed = 0, count = 0, reasons = 0;",
    "      for (int tries = 0; tries < 3; tries++) {",
    "        int res = RmGetList(h, out needed, ref count, null, ref reasons);",
    "        if (res != 234 || needed == 0) return new string[0];",
    "        var infos = new RM_PROCESS_INFO[needed]; count = needed;",
    "        res = RmGetList(h, out needed, ref count, infos, ref reasons);",
    "        if (res == 0) {",
    "          var list = new List<string>();",
    "          for (int i = 0; i < count; i++) {",
    "            var label = !string.IsNullOrWhiteSpace(infos[i].strServiceShortName) ? infos[i].strServiceShortName : infos[i].strAppName;",
    "            if (string.IsNullOrWhiteSpace(label)) label = \"pid\";",
    "            list.Add(label.Trim() + \"(pid=\" + infos[i].Process.dwProcessId + \")\");",
    "          }",
    "          return list.ToArray();",
    "        }",
    "        if (res != 234) return new string[0];",
    "      }",
    "      return new string[0];",
    "    } finally { RmEndSession(h); }",
    "  }",
    "}",
  ].join(" ");

  return `
      $target = ${psQuote(opts.target)}
      $source = ${psQuote(opts.source)}
      $resultFile = ${psQuote(opts.resultFile)}
      $stateFile = ${psQuote(stateFile)}
      $waitPid = ${Math.max(0, Math.round(opts.waitPid))}
      $candidateLauncherPid = ${launcherPid}
      $waitSeconds = ${waitSeconds}
      $copyWaitSeconds = ${copyWaitSeconds}
      $cleanupWaitSeconds = ${cleanupWaitSeconds}
      $rmCode = ${psQuote(rmCSharp)}

      function Write-ReplaceState([string]$stage) {
        try { Set-Content -LiteralPath $stateFile -Value ("pid=" + $PID + " stage=" + $stage) -Encoding UTF8 } catch {}
      }

      function Get-RootErr($errRecord) {
        $ex = $errRecord.Exception
        while ($null -ne $ex -and $null -ne $ex.InnerException) { $ex = $ex.InnerException }
        return $ex
      }

      function Get-FreeBytes([string]$anyPath) {
        try {
          $root = [System.IO.Path]::GetPathRoot([System.IO.Path]::GetFullPath($anyPath))
          if (-not $root) { return [long]-1 }
          return [long]([System.IO.DriveInfo]::new($root)).AvailableFreeSpace
        } catch {
          return [long]-1
        }
      }

      function Get-LiveMatchingTargetPids([string]$fullTarget, [string]$baseName, [int]$excludePid, [int]$knownLauncherPid) {
        $ids = New-Object System.Collections.Generic.HashSet[int]
        if ($knownLauncherPid -gt 0 -and $knownLauncherPid -ne $excludePid) {
          if (Get-Process -Id $knownLauncherPid -ErrorAction SilentlyContinue) { [void]$ids.Add($knownLauncherPid) }
        }
        foreach ($p in @(Get-Process -ErrorAction SilentlyContinue)) {
          if ($p.Id -eq $excludePid -or $p.Id -eq $PID) { continue }
          $pPath = $null
          try { $pPath = $p.Path } catch {}
          if ($pPath) {
            try {
              if ([System.IO.Path]::GetFullPath($pPath) -ieq $fullTarget) { [void]$ids.Add($p.Id) }
            } catch {
              if ($pPath -ieq $fullTarget) { [void]$ids.Add($p.Id) }
            }
          } elseif ($baseName -and $p.ProcessName -ieq $baseName) {
            [void]$ids.Add($p.Id)
          }
        }
        return @($ids)
      }

      function Get-TargetLockers([string]$fullTarget, [int]$wPid, [int]$lPid) {
        $found = New-Object System.Collections.Generic.List[string]
        $seen = New-Object System.Collections.Generic.HashSet[string] ([System.StringComparer]::OrdinalIgnoreCase)
        function Add-Locker([string]$entry) {
          if ($entry -and $seen.Add($entry)) { $found.Add($entry) }
        }
        try {
          if (-not ('GodsendRmProbe' -as [type])) {
            Add-Type -TypeDefinition $rmCode -ErrorAction Stop
          }
          foreach ($item in @([GodsendRmProbe]::GetLockers($fullTarget))) {
            Add-Locker $item
          }
        } catch {}
        try {
          $wmiProcs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue
          if (-not $wmiProcs) { $wmiProcs = Get-WmiObject Win32_Process -ErrorAction SilentlyContinue }
          foreach ($wp in @($wmiProcs)) {
            $ep = $wp.ExecutablePath
            $id = [int]$wp.ProcessId
            if ($id -eq $PID) { continue }
            $matchPath = $false
            if ($ep) {
              try { $matchPath = ([System.IO.Path]::GetFullPath($ep) -ieq $fullTarget) } catch { $matchPath = ($ep -ieq $fullTarget) }
            }
            if ($matchPath -or ($wPid -gt 0 -and $id -eq $wPid) -or ($lPid -gt 0 -and $id -eq $lPid)) {
              $nm = if ($wp.Name) { $wp.Name } else { 'proc' }
              Add-Locker ($nm + '(pid=' + $id + ')')
            }
          }
        } catch {}
        foreach ($pidCheck in @($wPid, $lPid)) {
          if ($pidCheck -le 0) { continue }
          $gp = Get-Process -Id $pidCheck -ErrorAction SilentlyContinue
          if ($gp) { Add-Locker ($gp.ProcessName + '(pid=' + $gp.Id + ')') }
        }
        if ($found.Count -eq 0) { return 'none' }
        return ($found -join ', ')
      }

      try { Set-Content -LiteralPath $resultFile -Value 'started' -Encoding UTF8 } catch {}
      Write-ReplaceState 'wait-electron'

      $targetFull = $target
      try { $targetFull = [System.IO.Path]::GetFullPath($target) } catch {}
      $targetDir = Split-Path -Parent $targetFull
      $targetBaseName = [System.IO.Path]::GetFileNameWithoutExtension($targetFull)

      # Validate candidateLauncherPid so we never wait on an unrelated parent (e.g. Playwright/node).
      $launcherPid = 0
      if ($candidateLauncherPid -gt 0 -and $candidateLauncherPid -ne $waitPid -and $candidateLauncherPid -ne $PID) {
        $lp = Get-Process -Id $candidateLauncherPid -ErrorAction SilentlyContinue
        if ($lp) {
          $lpPath = $null
          try { $lpPath = $lp.Path } catch {}
          if ($lpPath) {
            try {
              if ([System.IO.Path]::GetFullPath($lpPath) -ieq $targetFull) { $launcherPid = $candidateLauncherPid }
            } catch {
              if ($lpPath -ieq $targetFull) { $launcherPid = $candidateLauncherPid }
            }
          } elseif ($targetBaseName -and $lp.ProcessName -ieq $targetBaseName) {
            $launcherPid = $candidateLauncherPid
          }
        }
      }

      # Snapshot running processes of target BEFORE any rename (PEB Path stays the original name after Move).
      $initialTargetPids = @(Get-LiveMatchingTargetPids $targetFull $targetBaseName $waitPid $launcherPid)

      # Phase 1: wait for Electron (waitPid) to exit so backend and userData locks are released.
      $waitStart = Get-Date
      $waitDeadline = $waitStart.AddSeconds($waitSeconds)
      $electronWaitStatus = 'exited'
      if ($waitPid -gt 0) {
        while ((Get-Date) -lt $waitDeadline) {
          if (-not (Get-Process -Id $waitPid -ErrorAction SilentlyContinue)) { break }
          Start-Sleep -Milliseconds 300
        }
        if (Get-Process -Id $waitPid -ErrorAction SilentlyContinue) {
          $electronWaitStatus = 'timeout'
        }
      }
      $electronWaitSec = [int][Math]::Round(((Get-Date) - $waitStart).TotalSeconds)

      # Refresh target PIDs once Electron is gone (catches any launcher started/visible right before quit).
      foreach ($procId in @(Get-LiveMatchingTargetPids $targetFull $targetBaseName $waitPid $launcherPid)) {
        if ($initialTargetPids -notcontains $procId) { $initialTargetPids += $procId }
      }

      # Phase 2: stage new binary in target dir and swap via rename-aside (with direct copy fallback).
      Write-ReplaceState 'swap'
      $sourceLen = [long]-1
      try { $sourceLen = [long](Get-Item -LiteralPath $source -ErrorAction Stop).Length } catch {}
      $stage = $targetFull + '.new'
      $backup = ''
      $canStage = $true
      if ($sourceLen -gt 0) {
        $targetFree = Get-FreeBytes $targetDir
        if ($targetFree -ge 0 -and $targetFree -lt ($sourceLen + [long]10485760)) {
          $canStage = $false
        }
      }

      $targetWaitStatus = 'skipped'
      $targetWaitSec = 0
      if (-not $canStage -and $initialTargetPids.Count -gt 0) {
        # Low space on target drive: wait for target processes before in-place overwrite.
        $twStart = Get-Date
        $twDeadline = $twStart.AddSeconds($waitSeconds)
        $targetWaitStatus = 'exited'
        while ((Get-Date) -lt $twDeadline) {
          $alive = @($initialTargetPids | Where-Object { $_ -gt 0 -and (Get-Process -Id $_ -ErrorAction SilentlyContinue) })
          if ($alive.Count -eq 0) { break }
          Start-Sleep -Milliseconds 500
        }
        $stillAlive = @($initialTargetPids | Where-Object { $_ -gt 0 -and (Get-Process -Id $_ -ErrorAction SilentlyContinue) })
        if ($stillAlive.Count -gt 0) { $targetWaitStatus = 'timeout' }
        $targetWaitSec = [int][Math]::Round(((Get-Date) - $twStart).TotalSeconds)
      }

      $swapped = $false
      $swapMethod = ''
      $swapTried = New-Object System.Collections.Generic.List[string]
      $lastError = ''
      $attempts = 0
      $consecutiveAccessDenied = 0
      $missingDirAttempts = 0
      $swapStart = Get-Date
      $swapDeadline = $swapStart.AddSeconds($copyWaitSeconds)

      while (-not $swapped) {
        $attempts++
        $attemptError = ''
        $attemptAccessDenied = $false

        if (-not (Test-Path -LiteralPath $targetDir)) {
          $missingDirAttempts++
          $lastError = "Não foi possível localizar a pasta de destino: $targetDir"
          if ($missingDirAttempts -ge 6 -or (Get-Date) -ge $swapDeadline) { break }
          Start-Sleep -Milliseconds 500
          continue
        }

        if ($canStage) {
          if (-not $swapTried.Contains('rename')) { $swapTried.Add('rename') }
          $stagedOk = $false
          try {
            if ((Test-Path -LiteralPath $stage) -and $sourceLen -ge 0 -and ((Get-Item -LiteralPath $stage -ErrorAction Stop).Length -eq $sourceLen)) {
              $stagedOk = $true
            } else {
              Copy-Item -LiteralPath $source -Destination $stage -Force -ErrorAction Stop
              if ($sourceLen -lt 0 -or ((Get-Item -LiteralPath $stage -ErrorAction Stop).Length -eq $sourceLen)) {
                $stagedOk = $true
              } else {
                throw [System.IO.IOException]::new('Arquivo temporário ficou com tamanho divergente após a cópia')
              }
            }
          } catch {
            $ex = Get-RootErr $_
            $attemptError = if ($ex) { $ex.Message } else { $_.Exception.Message }
            $hr = if ($ex) { $ex.HResult } else { 0 }
            if ($hr -eq -2147024784 -or $hr -eq -2147024857 -or $attemptError -match 'not enough space|disk full|espaço suficiente') {
              $canStage = $false
              try { Remove-Item -LiteralPath $stage -Force -ErrorAction SilentlyContinue } catch {}
            }
            if ($ex -is [System.UnauthorizedAccessException] -or $hr -eq -2147024891) {
              $attemptAccessDenied = $true
            }
          }

          if ($stagedOk) {
            $candidateBackup = $targetFull + '.old'
            if (Test-Path -LiteralPath $candidateBackup) {
              try {
                try { [System.IO.File]::SetAttributes($candidateBackup, [System.IO.FileAttributes]::Normal) } catch {}
                Remove-Item -LiteralPath $candidateBackup -Force -ErrorAction Stop
              } catch {
                $candidateBackup = $targetFull + '.old.' + $PID + '.' + $attempts
              }
            }
            $movedOld = $false
            try {
              if (Test-Path -LiteralPath $targetFull) {
                [System.IO.File]::Move($targetFull, $candidateBackup)
                $movedOld = $true
                $backup = $candidateBackup
              }
              [System.IO.File]::Move($stage, $targetFull)
              $swapped = $true
              $swapMethod = 'rename'
              break
            } catch {
              $ex = Get-RootErr $_
              $attemptError = if ($ex) { $ex.Message } else { $_.Exception.Message }
              $hr = if ($ex) { $ex.HResult } else { 0 }
              if ($ex -is [System.UnauthorizedAccessException] -or $hr -eq -2147024891) {
                $attemptAccessDenied = $true
              }
              if ($movedOld -and (-not (Test-Path -LiteralPath $targetFull)) -and (Test-Path -LiteralPath $candidateBackup)) {
                try { [System.IO.File]::Move($candidateBackup, $targetFull) } catch {}
                $backup = ''
              }
            }
          }
        }

        # Fallback: direct copy in place (handles low disk space or folders that allow file overwrite but block rename/create).
        if (-not $swapped) {
          if (-not $swapTried.Contains('copy')) { $swapTried.Add('copy') }
          try {
            if (Test-Path -LiteralPath $targetFull) {
              try {
                $item = Get-Item -LiteralPath $targetFull -ErrorAction SilentlyContinue
                if ($item -and $item.IsReadOnly) { $item.IsReadOnly = $false }
              } catch {}
            }
            Copy-Item -LiteralPath $source -Destination $targetFull -Force -ErrorAction Stop
            $swapped = $true
            $swapMethod = 'copy'
            break
          } catch {
            $ex = Get-RootErr $_
            $copyErr = if ($ex) { $ex.Message } else { $_.Exception.Message }
            $hr = if ($ex) { $ex.HResult } else { 0 }
            $attemptError = if ($copyErr) { $copyErr } else { $attemptError }
            if ($ex -is [System.UnauthorizedAccessException] -or $hr -eq -2147024891) {
              $attemptAccessDenied = $true
            } else {
              $attemptAccessDenied = $false
            }
          }
        }

        if ($attemptError) { $lastError = $attemptError }
        if ($attemptAccessDenied) {
          $consecutiveAccessDenied++
          if ($consecutiveAccessDenied -ge 6) {
            $probeLockers = Get-TargetLockers $targetFull $waitPid $launcherPid
            if ($probeLockers -eq 'none') { break }
          }
        } else {
          $consecutiveAccessDenied = 0
        }

        if ((Get-Date) -ge $swapDeadline) { break }
        Start-Sleep -Milliseconds 500
      }

      if (Test-Path -LiteralPath $stage) {
        try { Remove-Item -LiteralPath $stage -Force -ErrorAction SilentlyContinue } catch {}
      }

      $swapElapsedSec = [int][Math]::Round(((Get-Date) - $swapStart).TotalSeconds)

      if ($swapped) {
        # Phase 3: wait for old launcher processes to finish cleanup (frees %TEMP% & allows deleting .old).
        Write-ReplaceState 'cleanup-old'
        if ($backup -or $initialTargetPids.Count -gt 0) {
          $cleanupStart = Get-Date
          $softDeadline = $cleanupStart.AddSeconds($cleanupWaitSeconds)
          $hardDeadline = $cleanupStart.AddSeconds([Math]::Max($cleanupWaitSeconds, $waitSeconds))
          while ($true) {
            $oldAlive = @($initialTargetPids | Where-Object { $_ -gt 0 -and (Get-Process -Id $_ -ErrorAction SilentlyContinue) })
            $backupDeleted = $true
            if ($backup -and (Test-Path -LiteralPath $backup)) {
              try {
                try { [System.IO.File]::SetAttributes($backup, [System.IO.FileAttributes]::Normal) } catch {}
                Remove-Item -LiteralPath $backup -Force -ErrorAction Stop
              } catch {
                $backupDeleted = $false
              }
            }
            if ($oldAlive.Count -eq 0 -and $backupDeleted) { break }
            $now = Get-Date
            if ($now -ge $hardDeadline) { break }
            if ($now -ge $softDeadline) {
              # Only keep waiting past softDeadline if %TEMP% is low (< 3 GB) and needs the old launcher's RMDir.
              $tempFree = Get-FreeBytes $env:TEMP
              if ($tempFree -lt 0 -or $tempFree -ge [long]3221225472) { break }
            }
            Start-Sleep -Milliseconds 500
          }
        }

        try { Set-Content -LiteralPath $resultFile -Value 'ok' -Encoding UTF8 } catch {}
        try { Remove-Item -LiteralPath $stateFile -Force -ErrorAction SilentlyContinue } catch {}

        # Avoid launching a duplicate if the user already opened the newly swapped executable manually.
        $newInstanceAlive = @(Get-LiveMatchingTargetPids $targetFull $targetBaseName $waitPid 0 | Where-Object { $initialTargetPids -notcontains $_ })
        if ($newInstanceAlive.Count -eq 0) {
          Start-Process -FilePath $targetFull
        }
      } else {
        $lockers = Get-TargetLockers $targetFull $waitPid $launcherPid
        $swapModes = if ($swapTried.Count -gt 0) { ($swapTried -join '+') } else { 'none' }
        $diag = 'wait=' + $electronWaitStatus + '(' + $electronWaitSec + 's/' + $waitSeconds + 's); target_wait=' + $targetWaitStatus + '(' + $targetWaitSec + 's); swap=' + $swapModes + '; attempts=' + $attempts + '(' + $swapElapsedSec + 's); lockers=' + $lockers
        $outcome = 'copy-failed: ' + $lastError + ' [' + $diag + ']'
        try { Set-Content -LiteralPath $resultFile -Value $outcome -Encoding UTF8 } catch {}
        try { Remove-Item -LiteralPath $stateFile -Force -ErrorAction SilentlyContinue } catch {}
        if (Test-Path -LiteralPath $targetFull) {
          Start-Process -FilePath $targetFull
        }
      }
    `;
}

/**
 * How the replace script is started: a detached `cmd.exe` that `start`s
 * PowerShell on `scriptFile` ([[electron-main-updater-script-substituicao-interrompido-sem-resultado_2026-09-30T22-58]]).
 *
 * Never spawn PowerShell itself with `detached: true`: that is
 * DETACHED_PROCESS, and on some machines such a PowerShell exits 0 without
 * ever running the script — the app closed, nothing was swapped and nothing
 * was written. Without `detached` it lands in libuv's kill-on-close job and
 * dies with Electron. A detached `cmd.exe` does run, and `start` gives
 * PowerShell a console of its own, outside that job. The script goes in a
 * file because `-WindowStyle Hidden` with the inline `-Command` was refused
 * (`spawn EPERM`). `cwd` keeps both off the portable's extracted folder, which
 * the launcher deletes while the script waits.
 */
export function buildReplaceLaunch(scriptFile: string): { file: string; args: string[]; options: SpawnOptions } {
  const command =
    `start "" /min "${powerShellExe()}" -NoProfile -NonInteractive -ExecutionPolicy Bypass ` +
    `-WindowStyle Hidden -File "${scriptFile}"`;
  return {
    file: system32Exe("cmd.exe", "cmd.exe"),
    // `/s /c "..."`: cmd drops only the outer quotes and keeps the inner ones.
    args: ["/d", "/s", "/c", `"${command}"`],
    options: {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      windowsVerbatimArguments: true,
      cwd: path.dirname(scriptFile),
    },
  };
}

export interface StartReplaceScriptOptions {
  resultFile?: string;
  target?: string;
  source?: string;
  waitPid?: number;
  startupWaitMs?: number;
}

function readTrimmedResult(resultFile: string): string {
  try {
    return fs.readFileSync(resultFile, "utf8").replace(/^\uFEFF/, "").trim();
  } catch {
    return "";
  }
}

function extractPsVar(script: string, name: string): string {
  const m = script.match(new RegExp(`\\$${name}\\s*=\\s*'((?:[^']|'')*)'`));
  return m ? m[1].replace(/''/g, "'") : "";
}

function extractWaitPid(script: string): number {
  const m = script.match(/\$waitPid\s*=\s*(\d+)|Get-Process\s+-Id\s+(\d+)/);
  if (!m) return 0;
  return parseInt(m[1] || m[2], 10) || 0;
}

/**
 * Helper PowerShell script that spawns the real replace PowerShell via WMI
 * `Win32_Process.Create` (`WmiPrvSE.exe`), breaking completely out of any
 * caller Job Object (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) without passing
 * `DETACHED_PROCESS` and without `cmd.exe` quote/env expansion.
 */
export function buildWmiLaunchScript(opts: {
  powerShellPath: string;
  scriptFile: string;
  workDir: string;
}): string {
  return `
      $ErrorActionPreference = 'Stop'
      $psExe = ${psQuote(opts.powerShellPath)}
      $scriptFile = ${psQuote(opts.scriptFile)}
      $workDir = ${psQuote(opts.workDir)}
      $cmd = '"' + $psExe + '" -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $scriptFile + '"'
      $mc = [wmiclass]'Win32_Process'
      $si = ([wmiclass]'Win32_ProcessStartup').CreateInstance()
      $si.ShowWindow = 0
      $res = $mc.Create($cmd, $workDir, $si)
      if ($null -eq $res -or $res.ReturnValue -ne 0) {
        $code = if ($null -eq $res) { 'null' } else { $res.ReturnValue }
        Write-Error ("Win32_Process.Create failed with code " + $code)
        exit 1
      }
      Write-Output ("WMI_PID=" + $res.ProcessId)
    `;
}

/**
 * Pure cmd.exe fallback script when PowerShell itself is blocked on the
 * machine (AppLocker / ASR / GPO). Avoids BOM on byte 0 so cmd.exe parses
 * `@echo off` cleanly, and prefers UTF-16 environment variables when provided so
 * accented paths work even without a console (`chcp 65001` fails in DETACHED_PROCESS).
 */
export function buildCmdFallbackScript(opts: {
  target: string;
  source: string;
  resultFile: string;
  waitPid: number;
  waitSeconds?: number;
}): string {
  const esc = (s: string) => s.replace(/%/g, "%%");
  const maxTries = Math.max(60, Math.ceil(opts.waitSeconds ?? 180));
  // Avoid pipes (`|`), `tasklist` (outputs nothing under DETACHED_PROCESS), and
  // parenthesized `if (...)` blocks around paths (filenames like `xboxcompanion (2).exe`
  // contain `)`). Pure `goto` + `ping` + `copy`/`move` works reliably under DETACHED_PROCESS.
  return [
    "@echo off",
    "setlocal",
    `if not defined GODSEND_UPD_TARGET set "GODSEND_UPD_TARGET=${esc(opts.target)}"`,
    `if not defined GODSEND_UPD_SOURCE set "GODSEND_UPD_SOURCE=${esc(opts.source)}"`,
    `if not defined GODSEND_UPD_RESULT set "GODSEND_UPD_RESULT=${esc(opts.resultFile)}"`,
    "> \"%GODSEND_UPD_RESULT%\" echo started",
    "ping -n 3 127.0.0.1 >nul",
    "set /a TRIES=0",
    ":retry_copy",
    "set /a TRIES+=1",
    "copy /y \"%GODSEND_UPD_SOURCE%\" \"%GODSEND_UPD_TARGET%.new\" >nul 2>nul",
    "if errorlevel 1 goto :try_direct_copy",
    "del /f /q \"%GODSEND_UPD_TARGET%.old\" >nul 2>nul",
    "if exist \"%GODSEND_UPD_TARGET%\" move /y \"%GODSEND_UPD_TARGET%\" \"%GODSEND_UPD_TARGET%.old\" >nul 2>nul",
    "move /y \"%GODSEND_UPD_TARGET%.new\" \"%GODSEND_UPD_TARGET%\" >nul 2>nul",
    "if not errorlevel 1 goto :swap_ok",
    "if not exist \"%GODSEND_UPD_TARGET%\" if exist \"%GODSEND_UPD_TARGET%.old\" move /y \"%GODSEND_UPD_TARGET%.old\" \"%GODSEND_UPD_TARGET%\" >nul 2>nul",
    "del /f /q \"%GODSEND_UPD_TARGET%.new\" >nul 2>nul",
    ":try_direct_copy",
    "copy /y \"%GODSEND_UPD_SOURCE%\" \"%GODSEND_UPD_TARGET%\" >nul 2>nul",
    "if not errorlevel 1 goto :swap_ok",
    `if %TRIES% lss ${maxTries} goto :wait_retry`,
    "> \"%GODSEND_UPD_RESULT%\" echo copy-failed: could not overwrite executable [fallback=cmd; attempts=%TRIES%]",
    "start \"\" \"%GODSEND_UPD_TARGET%\"",
    "exit /b 1",
    ":wait_retry",
    "ping -n 2 127.0.0.1 >nul",
    "goto :retry_copy",
    ":swap_ok",
    "del /f /q \"%GODSEND_UPD_TARGET%.old\" >nul 2>nul",
    "> \"%GODSEND_UPD_RESULT%\" echo ok",
    "start \"\" \"%GODSEND_UPD_TARGET%\"",
    "exit /b 0",
    "",
  ].join("\r\n");
}

async function waitForResultFile(resultFile: string, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = readTrimmedResult(resultFile);
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return readTrimmedResult(resultFile);
}

async function launchViaWmi(scriptFile: string): Promise<{ ok: boolean; wmiPid?: number; error?: string }> {
  const dir = path.dirname(scriptFile);
  const launchFile = path.join(dir, REPLACE_LAUNCH_SCRIPT_FILE);
  const ps = powerShellExe();
  const launchScript = buildWmiLaunchScript({
    powerShellPath: ps,
    scriptFile,
    workDir: dir,
  });
  fs.writeFileSync(launchFile, "\uFEFF" + launchScript, "utf8");
  try {
    const child = spawn(
      ps,
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", launchFile],
      {
        cwd: dir,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      }
    );
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d: Buffer) => { stdout += d.toString("utf8"); });
    child.stderr?.on("data", (d: Buffer) => { stderr += d.toString("utf8"); });
    const exit = await new Promise<{ code: number | null; err?: Error }>((resolve) => {
      const timer = setTimeout(() => {
        try { child.kill(); } catch {}
        resolve({ code: null, err: new Error("WMI launcher timed out") });
      }, 10000);
      child.once("error", (err) => {
        clearTimeout(timer);
        resolve({ code: null, err });
      });
      child.once("close", (code) => {
        clearTimeout(timer);
        resolve({ code });
      });
    });
    if (exit.err || exit.code !== 0) {
      return {
        ok: false,
        error: exit.err?.message || stderr.trim() || `exit=${exit.code}`,
      };
    }
    const m = stdout.match(/WMI_PID=(\d+)/);
    return { ok: true, wmiPid: m ? parseInt(m[1], 10) : undefined };
  } finally {
    try { fs.unlinkSync(launchFile); } catch {}
  }
}

/**
 * Writes `script` to `scriptFile` and launches it, verifying that the script
 * actually wrote `started` (or an outcome) to `resultFile` before resolving so
 * `app.quit()` never kills the app while the updater failed to start.
 *
 * 1) Primary: WMI `Win32_Process.Create` (breaks out of any parent Job Object
 *    with `KILL_ON_JOB_CLOSE` and avoids `DETACHED_PROCESS`).
 * 2) Fallback: `buildReplaceLaunch` (`cmd.exe /d /s /c "start ..."`).
 * 3) Fallback: pure `cmd.exe` batch script when PowerShell itself is blocked.
 */
export async function startReplaceScript(
  scriptFile: string,
  script: string,
  opts: StartReplaceScriptOptions = {}
): Promise<void> {
  // BOM: Windows PowerShell 5.1 reads a .ps1 without one in the ANSI code page,
  // and the target path may carry accents.
  fs.writeFileSync(scriptFile, "\uFEFF" + script, "utf8");

  const dir = path.dirname(scriptFile);
  const resultFile =
    opts.resultFile || extractPsVar(script, "resultFile") || path.join(dir, UPDATE_RESULT_FILE);
  const startupWaitMs = opts.startupWaitMs ?? 8000;
  const failures: string[] = [];

  if (process.platform === "win32") {
    const wmi = await launchViaWmi(scriptFile);
    if (wmi.ok) {
      if (await waitForResultFile(resultFile, startupWaitMs)) return;
      if (wmi.wmiPid) {
        try { process.kill(wmi.wmiPid); } catch {}
      }
      failures.push(`wmi(pid=${wmi.wmiPid ?? "?"}): result file not created within ${startupWaitMs}ms`);
    } else {
      failures.push(`wmi: ${wmi.error || "failed"}`);
    }
  }

  // Fallback 2: detached cmd.exe + start
  try {
    const { file, args, options } = buildReplaceLaunch(scriptFile);
    const child = spawn(file, args, options);
    await new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
    child.unref();
    if (await waitForResultFile(resultFile, startupWaitMs)) return;
    failures.push(`cmd-start: result file not created within ${startupWaitMs}ms`);
  } catch (err: any) {
    failures.push(`cmd-start: ${err?.message || err}`);
  }

  // Fallback 3: pure cmd.exe batch script (no PowerShell dependency)
  const target = opts.target || extractPsVar(script, "target");
  const source = opts.source || extractPsVar(script, "source");
  const waitPid = opts.waitPid ?? extractWaitPid(script);
  if (process.platform === "win32" && target && source) {
    try {
      const cmdFile = path.join(dir, REPLACE_CMD_SCRIPT_FILE);
      fs.writeFileSync(
        cmdFile,
        buildCmdFallbackScript({ target, source, resultFile, waitPid }),
        "utf8"
      );
      const child = spawn(
        system32Exe("cmd.exe", "cmd.exe"),
        ["/d", "/c", cmdFile],
        {
          detached: true,
          stdio: "ignore",
          windowsHide: true,
          cwd: dir,
          env: {
            ...process.env,
            GODSEND_UPD_TARGET: target,
            GODSEND_UPD_SOURCE: source,
            GODSEND_UPD_RESULT: resultFile,
          },
        }
      );
      await new Promise<void>((resolve, reject) => {
        child.once("spawn", resolve);
        child.once("error", reject);
      });
      child.unref();
      if (await waitForResultFile(resultFile, Math.min(startupWaitMs, 5000))) return;
      failures.push("cmd-fallback: result file not created");
    } catch (err: any) {
      failures.push(`cmd-fallback: ${err?.message || err}`);
    }
  }

  throw new Error(`Não foi possível iniciar o script de atualização (${failures.join("; ")})`);
}

function isPidAlive(pid: number): boolean {
  if (!Number.isFinite(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: any) {
    return err?.code === "EPERM";
  }
}

function parseReplaceState(raw: string): { pid: number; stage: string } {
  const pidMatch = raw.match(/\bpid=(\d+)/i);
  const stageMatch = raw.match(/\bstage=([a-z0-9_-]+)/i);
  return {
    pid: pidMatch ? parseInt(pidMatch[1], 10) : 0,
    stage: stageMatch ? stageMatch[1] : "",
  };
}

/**
 * Reads and deletes the marker left by applyUpdateAndRestart(). Returns the
 * failure when the app came back on a version older than the one applied.
 */
export function consumePendingUpdate(
  dir: string,
  currentVersion: string,
  opts: { isPidAliveFn?: (pid: number) => boolean; scheduleArtifactCleanupRetries?: boolean } = {}
): UpdateApplyFailure | null {
  const markerFile = path.join(dir, PENDING_UPDATE_FILE);
  const resultFile = path.join(dir, UPDATE_RESULT_FILE);
  const stateFile = path.join(dir, REPLACE_STATE_FILE);
  if (!fs.existsSync(markerFile)) return null;

  let marker: PendingUpdate | null = null;
  let outcome = "";
  let stateRaw = "";
  try {
    marker = JSON.parse(fs.readFileSync(markerFile, "utf8"));
  } catch {}
  try {
    outcome = fs.readFileSync(resultFile, "utf8").replace(/^\uFEFF/, "").trim();
  } catch {}
  try {
    stateRaw = fs.readFileSync(stateFile, "utf8").replace(/^\uFEFF/, "").trim();
  } catch {}
  for (const f of [
    markerFile,
    resultFile,
    stateFile,
    path.join(dir, REPLACE_SCRIPT_FILE),
    path.join(dir, REPLACE_LAUNCH_SCRIPT_FILE),
    path.join(dir, REPLACE_CMD_SCRIPT_FILE),
  ]) {
    try {
      fs.unlinkSync(f);
    } catch {}
  }

  if (marker?.target) {
    cleanupOldUpdateArtifacts(marker.target, { scheduleRetries: opts.scheduleArtifactCleanupRetries === true });
  }

  if (!marker?.targetVersion || !isNewerVersion(marker.targetVersion, currentVersion)) return null;
  let reason = outcome;
  if (outcome === "started") {
    const state = parseReplaceState(stateRaw);
    if (state.pid > 0) {
      const alive = (opts.isPidAliveFn || isPidAlive)(state.pid);
      const stagePart = state.stage ? `, etapa=${state.stage}` : "";
      if (alive) {
        reason =
          `o script de substituição começou mas não terminou ` +
          `(script ainda em execução, pid=${state.pid}${stagePart}; o app foi reaberto antes de a troca concluir)`;
      } else {
        reason =
          `o script de substituição começou mas não terminou ` +
          `(processo do script encerrado prematuramente, pid=${state.pid}${stagePart})`;
      }
    } else {
      reason = "o script de substituição começou mas não terminou (interrompido, ou o app foi reaberto antes de ele acabar)";
    }
  } else if (!outcome) {
    reason = "o script de substituição não chegou a rodar";
  }
  return {
    fromVersion: marker.fromVersion,
    targetVersion: marker.targetVersion,
    currentVersion,
    reason,
  };
}

/** Boot hook: logs and reports an update that did not take, and cleans leftover `.old` files. */
export function checkPendingUpdateResult(): void {
  const portableTarget = process.env.PORTABLE_EXECUTABLE_FILE || "";
  if (portableTarget) {
    cleanupOldUpdateArtifacts(portableTarget, { scheduleRetries: true });
  }
  const failure = consumePendingUpdate(app.getPath("userData"), app.getVersion(), {
    scheduleArtifactCleanupRetries: true,
  });
  if (!failure) return;
  lastApplyFailure = failure;
  const msg =
    `update aplicado mas a versão não mudou: ${failure.fromVersion} -> ${failure.targetVersion}, ` +
    `abriu ${failure.currentVersion}; ${failure.reason}`;
  appendAppEvent("UPDATE", msg);
  reportError("electron-main", "autoUpdateService.ts", "applyUpdateAndRestart", msg);
}

/** Hands the boot-time failure to the renderer once. */
export function takeLastApplyFailure(): UpdateApplyFailure | null {
  const f = lastApplyFailure;
  lastApplyFailure = null;
  return f;
}

/**
 * Applies the downloaded update and restarts the app.
 */
export async function applyUpdateAndRestart(downloadedFilePath?: string, targetVersion?: string): Promise<boolean> {
  const updateFile = downloadedFilePath || lastDownloadedUpdatePath;
  if (!updateFile || !fs.existsSync(updateFile)) {
    throw new Error("Arquivo de atualização não encontrado para instalação.");
  }

  appendAppEvent("UPDATE", `Applying update from ${updateFile}...`);

  const targetExecutable = resolveReplaceTarget({
    portableFile: process.env.PORTABLE_EXECUTABLE_FILE,
    isPackaged: app.isPackaged,
    platform: process.platform,
    execPath: process.execPath,
    tmpDir: os.tmpdir(),
  });

  if (process.platform === "win32" && targetExecutable) {
    // Check write permission on the target directory BEFORE quitting the app so
    // access-denied / read-only drives (e.g. D:\) show manual steps immediately.
    verifyReplaceTargetWritable(targetExecutable);

    const dir = app.getPath("userData");
    const markerFile = path.join(dir, PENDING_UPDATE_FILE);
    const resultFile = path.join(dir, UPDATE_RESULT_FILE);
    const stateFile = path.join(dir, REPLACE_STATE_FILE);
    try {
      fs.unlinkSync(resultFile);
    } catch {}
    try {
      fs.unlinkSync(stateFile);
    } catch {}
    const marker: PendingUpdate = {
      fromVersion: app.getVersion(),
      targetVersion: targetVersion || "",
      target: targetExecutable,
      source: updateFile,
    };
    fs.writeFileSync(markerFile, JSON.stringify(marker));

    const launcherPid = process.env.PORTABLE_EXECUTABLE_FILE ? process.ppid : 0;
    const psScript = buildReplaceScript({
      target: targetExecutable,
      source: updateFile,
      resultFile,
      waitPid: process.pid,
      launcherPid,
      stateFile,
    });
    try {
      // Quit only once the replacement script confirmed startup (`started` written);
      // a blocked or dead launcher must surface as an error, not close the app silently.
      await startReplaceScript(path.join(dir, REPLACE_SCRIPT_FILE), psScript, {
        resultFile,
        target: targetExecutable,
        source: updateFile,
        waitPid: process.pid,
      });
    } catch (err) {
      try {
        fs.unlinkSync(markerFile);
      } catch {}
      try {
        fs.unlinkSync(stateFile);
      } catch {}
      throw err;
    }

    appendAppEvent("UPDATE", `Replace script started: ${targetExecutable} -> v${marker.targetVersion}`);
    app.quit();
    return true;
  } else {
    // Non-windows or unpackaged dev mode
    const child = spawn(updateFile, [], {
      detached: true,
      stdio: "ignore",
    });
    child.unref();
    app.quit();
    return true;
  }
}

/**
 * Dismisses a version so the user won't be prompted again until a newer release.
 */
export function dismissVersion(version: string): void {
  setSkippedUpdateVersion(version);
}
