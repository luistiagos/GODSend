/**
 * IPC handlers for direct Xbox FTP operations:
 *   xbox:ping, xbox:ftp-test, xbox:ftp-scan, xbox:ftp-scripts
 *   xbox:list-drives, xbox:list-games, xbox:fetch-covers
 *
 * All FTP operations are proxied through the Go backend for centralised tracking.
 */

import os from "os";
import net from "net";
import { IpcMain } from "electron";

import {
  getConfiguredXboxIP,
  getConfiguredFtpUser,
  getConfiguredFtpPassword,
  getConfiguredFtpScriptsPath,
  getConfiguredServerPort,
  writeConfig,
} from "../services/settingsService";
import { appendAppEvent } from "../infrastructure/serverLog";
import { getAuroraScriptsPath } from "../infrastructure/fileSystem";
import { getMainWindow } from "../app/window";
import { discoverAuroraRoot, xboxAuroraMediaDir, xboxAuroraRoot } from "../services/auroraPathHelper";
import { xboxBuildGameNameMap } from "../services/auroraLibraryService";
import { backendGet, backendPost } from "../infrastructure/backendHttp";
import { formatErrorForUser } from "../infrastructure/userFriendlyError";
import { reportError } from "../infrastructure/telemetry";
import {
  classifyFtpBanner,
  formatFtpTestErrorForUser,
  inferFtpTestFailure,
  MISSING_XBOX_IP_MESSAGE,
  normalizeXboxFtpHost,
  sanitizeFtpTestLogForTelemetry,
  scrubIpAddresses,
  sortFtpScanCandidates,
  type FtpScanCandidate,
} from "../infrastructure/xboxFtpDiscovery";

const MISSING_IP_MSG = MISSING_XBOX_IP_MESSAGE;

const FTP_SCAN_CONNECT_TIMEOUT_MS = 2000;
const FTP_SCAN_BANNER_TIMEOUT_MS  = 2000;

function isCompleteFtpGreeting(buf: string): boolean {
  const normalized = buf.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!normalized.includes("\n")) return false;
  const completeLines = normalized
    .split("\n")
    .slice(0, -1)
    .map((line) => line.trim())
    .filter(Boolean);
  if (completeLines.length === 0) return false;
  const first = completeLines[0];
  // Multi-line RFC 959 greeting ("220-..." / "421-...") terminates on "220 " / "421 ".
  if (/^(?:220|421)-/.test(first)) {
    const code = first.slice(0, 3);
    return completeLines.some((line) => line === code || line.startsWith(`${code} `));
  }
  return true;
}

/**
 * Probes one IP:port via TCP and reads the initial FTP greeting banner (220 ...)
 * so subnet auto-discovery can distinguish Xbox 360 dashboards from routers,
 * NAS appliances, printers, or non-FTP services listening on port 21.
 */
export function probeFtpHost(
  ip: string,
  port = 21,
  connectTimeoutMs = FTP_SCAN_CONNECT_TIMEOUT_MS,
  bannerTimeoutMs = FTP_SCAN_BANNER_TIMEOUT_MS,
): Promise<FtpScanCandidate | null> {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    let settled = false;
    let connected = false;
    let bannerBuf = "";
    let bannerTimer: NodeJS.Timeout | null = null;

    const finish = (result: FtpScanCandidate | null, politeEnd = false) => {
      if (settled) return;
      settled = true;
      if (bannerTimer) {
        clearTimeout(bannerTimer);
        bannerTimer = null;
      }
      sock.removeAllListeners();
      sock.on("error", () => {});
      if (politeEnd && !sock.destroyed && sock.writable && typeof sock.end === "function") {
        // Flush QUIT + TCP FIN cleanly so Aurora's FtpDll releases the slot
        // immediately before /ftp/test connects, without blocking the scan.
        const killTimer = setTimeout(() => {
          try { sock.destroy(); } catch {}
        }, 200);
        killTimer.unref?.();
        sock.once("close", () => clearTimeout(killTimer));
        try {
          sock.end("QUIT\r\n");
        } catch {
          clearTimeout(killTimer);
          sock.destroy();
        }
      } else {
        sock.destroy();
      }
      resolve(result);
    };

    const finalizeConnected = (sendQuit: boolean) => {
      const normalized = bannerBuf
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .join(" | ");
      // Classify on the full captured greeting (up to 1024 bytes) before
      // truncating the display summary, so multi-line RFC 959 banners don't
      // lose the server identifier on the closing "220 " line.
      const classification = classifyFtpBanner(normalized);
      const summary = normalized.slice(0, 256);
      if (sendQuit && !sock.destroyed && sock.writable && typeof sock.end !== "function") {
        try {
          sock.write("QUIT\r\n");
        } catch {
          // Ignore write errors during polite disconnect.
        }
      }
      finish({ ip, banner: summary, classification }, sendQuit);
    };

    sock.setTimeout(connectTimeoutMs);

    sock.once("connect", () => {
      connected = true;
      sock.setTimeout(bannerTimeoutMs);
      bannerTimer = setTimeout(() => {
        finalizeConnected(true);
      }, bannerTimeoutMs);
    });

    sock.on("data", (chunk: Buffer | string) => {
      bannerBuf += typeof chunk === "string" ? chunk : chunk.toString("utf8");
      if (isCompleteFtpGreeting(bannerBuf) || bannerBuf.length >= 1024) {
        finalizeConnected(true);
      }
    });

    sock.once("timeout", () => {
      if (connected) {
        finalizeConnected(true);
      } else {
        finish(null);
      }
    });

    sock.once("end", () => {
      if (connected) {
        finalizeConnected(false);
      } else {
        finish(null);
      }
    });

    sock.once("close", () => {
      if (!settled) {
        if (connected) {
          finalizeConnected(false);
        } else {
          finish(null);
        }
      }
    });

    sock.once("error", () => {
      if (connected && bannerBuf.length > 0) {
        finalizeConnected(false);
      } else {
        finish(null);
      }
    });

    sock.connect(port, ip);
  });
}

const SCRIPTS_JOB_POLL_MS    = 500;
const SCRIPTS_JOB_TIMEOUT_MS = 60000;

/**
 * /ftp/upload-scripts only queues the job; the upload to the console happens
 * afterwards. Wait for the job to end so "success" means the scripts arrived.
 * Returns null on success, or the technical reason the upload failed.
 */
async function waitForScriptsJob(jobId: number): Promise<string | null> {
  const deadline = Date.now() + SCRIPTS_JOB_TIMEOUT_MS;
  for (;;) {
    const data = JSON.parse(await backendGet("/ftp/jobs"));
    const job  = (data.jobs || []).find((j: any) => j.id === jobId);
    if (!job) return `scripts job ${jobId} missing from /ftp/jobs`;
    if (job.state === "Ready") return null;
    if (job.state === "Error") return job.error || "scripts job failed without detail";
    if (Date.now() >= deadline) return `scripts job ${jobId} still ${job.state} after ${SCRIPTS_JOB_TIMEOUT_MS / 1000}s`;
    await new Promise((res) => setTimeout(res, SCRIPTS_JOB_POLL_MS));
  }
}

const SCRIPTS_RETRY_FAILED_MSG =
  "O programa achou a pasta da Aurora no Xbox 360, mas o envio dos arquivos da loja para ela não terminou. Confira se o console continua ligado com a Aurora aberta e tente de novo.";

/**
 * The configured scripts path moved to the Aurora the console really has, or null. Only for a path that
 * starts at its Aurora root (a custom path without an `Aurora` segment is kept), and only when the Aurora
 * found is another one. A failed discovery is null: the caller reports the first error
 * [[ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40]].
 */
async function scriptsPathOnDiscoveredAurora(xboxIp: string, remotePath: string): Promise<string | null> {
  const p    = remotePath.replace(/\\/g, "/");
  const root = xboxAuroraRoot(p);
  const rest = p.slice(root.length);
  if (p.slice(0, root.length).toLowerCase() !== root.toLowerCase() || (rest && !rest.startsWith("/"))) return null;
  let found: string | null;
  try {
    found = await discoverAuroraRoot(xboxIp);
  } catch (err: any) {
    appendAppEvent("FTP", `upload scripts: Aurora discovery failed: ${scrubIpAddresses(err?.message || String(err))}`);
    return null;
  }
  if (!found || found.toLowerCase() === root.toLowerCase()) return null;
  return found + rest;
}

function getLocalIPAddress(): string | null {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]!) {
      if (iface.family === "IPv4" && !iface.internal) return iface.address;
    }
  }
  return null;
}

export function register(ipcMain: IpcMain): void {

  // ── Get local PC IP (for automatic subnet scanning) ────────────────────────
  ipcMain.handle("xbox:get-local-ip", () => {
    return getLocalIPAddress();
  });

  // ── Ping (proxied to Go backend) ──────────────────────────────────────────
  ipcMain.handle("xbox:ping", async () => {
    const xboxIp = getConfiguredXboxIP();
    if (!xboxIp) return { ok: false, error: MISSING_IP_MSG };

    try {
      const res = await backendPost("/ftp/ping", { ip: xboxIp });
      if (res && res.ok === false && res.error) {
        appendAppEvent("FTP", `xbox:ping failed (${xboxIp}): ${res.error}`);
        return { ...res, error: formatErrorForUser(res.error, { area: "ftp" }) };
      }
      return res;
    } catch (err: any) {
      appendAppEvent("FTP", `xbox:ping error (${xboxIp}): ${err.message || String(err)}`);
      return { ok: false, error: formatErrorForUser(err, { area: "ftp" }) };
    }
  });

  // ── FTP Test (verbose connection diagnostics — proxied to Go backend) ─────
  ipcMain.handle("xbox:ftp-test", async (_event, payload) => {
    const p         = payload || {};
    const rawXboxIp = (typeof p.xboxIp  === "string" ? p.xboxIp.trim()  : "") || getConfiguredXboxIP();
    const ftpUser   = (typeof p.ftpUser  === "string" ? p.ftpUser.trim() : "") || getConfiguredFtpUser();
    const ftpPass   = typeof p.ftpPassword === "string" ? p.ftpPassword : getConfiguredFtpPassword();

    const normalizedHost = normalizeXboxFtpHost(rawXboxIp);
    if (!normalizedHost.ok || !normalizedHost.host) {
      if (normalizedHost.reason === "missing_ip") {
        return { ok: false, reason: "missing_ip", error: MISSING_IP_MSG };
      }
      appendAppEvent("FTP", `xbox:ftp-test rejected invalid host (${rawXboxIp})`);
      return {
        ok: false,
        reason: "invalid_ip",
        isXbox: false,
        error: formatFtpTestErrorForUser("invalid_ip"),
      };
    }
    const xboxIp = normalizedHost.host;

    const sendDebug = (line: string) => {
      const win = getMainWindow();
      if (win && !win.isDestroyed()) win.webContents.send("godsend-ftp-debug", line);
    };

    try {
      const r = await backendPost("/ftp/test", { ip: xboxIp, user: ftpUser, password: ftpPass });
      // Replay log lines to the renderer
      if (Array.isArray(r.log)) {
        for (const line of r.log) sendDebug(line);
      }
      if (!r.ok) {
        const { reason, rawDetail } = inferFtpTestFailure(r);
        appendAppEvent("FTP", `xbox:ftp-test failed (${xboxIp}) [stage=${reason}]: ${rawDetail}`);
        const customUser = ftpUser.toLowerCase() !== "xboxftp" && ftpUser.length >= 3 ? ftpUser : "";
        let scrubbedDetail = scrubIpAddresses(rawDetail, xboxIp);
        if (customUser) scrubbedDetail = scrubbedDetail.split(customUser).join("<user>");
        const telemetryMsg = `stage=${reason}: ${scrubbedDetail}`;
        const sanitizedLog = sanitizeFtpTestLogForTelemetry(r.log, xboxIp, ftpUser);
        const extraLogs = sanitizedLog ? [sanitizedLog] : [];
        reportError("electron-main", "xboxFtpHandlers.ts", "xbox:ftp-test", telemetryMsg, "", extraLogs, false);
        return {
          ok: false,
          reason,
          isXbox: false,
          error: formatFtpTestErrorForUser(reason, rawDetail, (detail) =>
            formatErrorForUser(detail, { area: "ftp" }),
          ),
        };
      }
      return {
        ok: true,
        isXbox: typeof r.isXbox === "boolean" ? r.isXbox : undefined,
        listFailed: typeof r.listError === "string" && r.listError.trim().length > 0,
        drives: Array.isArray(r.drives) ? r.drives : undefined,
      };
    } catch (err: any) {
      const raw = err?.message || String(err);
      sendDebug(`[TEST] FAILED: ${raw}`);
      appendAppEvent("FTP", `xbox:ftp-test error (${xboxIp}): ${raw}`);
      const telemetryMsg = `stage=backend: ${scrubIpAddresses(raw, xboxIp)}`;
      reportError(
        "electron-main",
        "xboxFtpHandlers.ts",
        "xbox:ftp-test",
        telemetryMsg,
        "",
        err?.stack ? [scrubIpAddresses(String(err.stack), xboxIp)] : [],
        false,
      );
      return {
        ok: false,
        reason: "backend",
        isXbox: false,
        error: formatFtpTestErrorForUser("backend", raw, (detail) =>
          formatErrorForUser(detail, { area: "ftp" }),
        ),
      };
    }
  });

  // ── FTP Port Scanner (TCP + banner probe — stays Electron-side) ───────────
  ipcMain.handle("xbox:ftp-scan", async (_event, subnet: string) => {
    if (typeof subnet !== "string" || !/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(subnet.trim())) {
      return { ok: false, error: formatErrorForUser("Invalid subnet", { area: "ftp" }) };
    }
    subnet = subnet.trim();

    const sendDebug = (line: string) => {
      const win = getMainWindow();
      if (win && !win.isDestroyed()) win.webContents.send("godsend-ftp-debug", line);
    };

    const localIp = getLocalIPAddress();
    sendDebug(`[SCAN] Scanning ${subnet}.1 - ${subnet}.254 on port 21...`);

    const found: FtpScanCandidate[] = [];
    const BATCH = 25;

    for (let batchStart = 1; batchStart <= 254; batchStart += BATCH) {
      const batchEnd = Math.min(batchStart + BATCH - 1, 254);
      sendDebug(`[SCAN] Probing ${subnet}.${batchStart} - ${subnet}.${batchEnd}...`);

      const promises: Promise<FtpScanCandidate | null>[] = [];
      for (let i = batchStart; i <= batchEnd; i++) {
        const ip = `${subnet}.${i}`;
        if (localIp && ip === localIp) continue;
        promises.push(probeFtpHost(ip, 21, FTP_SCAN_CONNECT_TIMEOUT_MS, FTP_SCAN_BANNER_TIMEOUT_MS));
      }

      const results = await Promise.all(promises);
      for (const candidate of results) {
        if (!candidate) continue;
        found.push(candidate);
        if (candidate.classification === "xbox") {
          sendDebug(`[SCAN] FOUND (Xbox): ${candidate.ip}:21 — ${candidate.banner}`);
        } else if (candidate.classification === "unknown") {
          sendDebug(`[SCAN] FOUND (FTP candidate): ${candidate.ip}:21 — ${candidate.banner}`);
        } else {
          sendDebug(`[SCAN] IGNORED (non-Xbox): ${candidate.ip}:21 — ${candidate.banner || "(no FTP 220 banner)"}`);
        }
      }
    }

    const sorted       = sortFtpScanCandidates(found);
    const hosts        = sorted.filter((c) => c.classification !== "non-xbox").map((c) => c.ip);
    const ignoredHosts = sorted.filter((c) => c.classification === "non-xbox").map((c) => c.ip);

    if (hosts.length === 0 && ignoredHosts.length === 0) {
      sendDebug(`[SCAN] No FTP servers found on ${subnet}.0/24.`);
    } else if (hosts.length === 0) {
      sendDebug(`[SCAN] Done. No Xbox 360 FTP candidates found (ignored ${ignoredHosts.length} non-Xbox host(s): ${ignoredHosts.join(", ")}).`);
    } else {
      sendDebug(`[SCAN] Done. Found ${hosts.length} candidate host(s): ${hosts.join(", ")}`);
    }
    return { ok: true, hosts, ignoredHosts, candidates: sorted };
  });

  // ── Upload Aurora scripts (proxied to Go backend — async tracked) ──────────
  ipcMain.handle("xbox:ftp-scripts", async (_event, payload) => {
    const p           = payload || {};
    const xboxIp      = (typeof p.xboxIp        === "string" ? p.xboxIp.trim()        : "") || getConfiguredXboxIP();
    const remotePath  = (typeof p.ftpScriptsPath === "string" && p.ftpScriptsPath.trim())
      ? p.ftpScriptsPath.trim()
      : getConfiguredFtpScriptsPath();

    const sendProgress = (msg: string) => {
      appendAppEvent("FTP", msg);
      const win = getMainWindow();
      if (win && !win.isDestroyed()) win.webContents.send("godsend-ftp-progress", msg);
    };

    if (!xboxIp) return { ok: false, error: MISSING_IP_MSG };

    const scriptsDir = getAuroraScriptsPath();
    const pcIp       = getLocalIPAddress();
    const serverPort = getConfiguredServerPort();
    if (!pcIp) {
      appendAppEvent("FTP", "xbox:ftp-scripts: local IPv4 unavailable");
      return { ok: false, error: formatErrorForUser("local IPv4 unavailable", { area: "ftp" }) };
    }

    const fail = (raw: string, stack?: string, userError?: string) => {
      appendAppEvent("FTP", `upload scripts failed host=${xboxIp} path=${remotePath}: ${raw}`);
      reportError("electron-main", "xboxFtpHandlers.ts", "xbox:ftp-scripts", raw, "",
        [`remotePath=${remotePath}`, ...(stack ? [stack] : [])], false);
      return { ok: false, remotePath, error: userError ?? formatErrorForUser(raw, { area: "ftp" }) };
    };

    // null when the scripts arrived, else the technical reason.
    const uploadTo = async (path: string): Promise<string | null> => {
      const r = await backendPost("/ftp/upload-scripts", {
        ip:          xboxIp,
        scripts_dir: scriptsDir,
        remote_path: path,
        server_ip:   pcIp,
        server_port: String(serverPort),
      });
      if (!r.ok) return r.message || r.error || "Upload failed";
      return waitForScriptsJob(r.id);
    };

    try {
      sendProgress("Uploading scripts via backend...");
      const jobError = await uploadTo(remotePath);
      if (jobError) {
        // The folder does not exist on the console (suffix from manager.go::scriptsDestDiagnosis): try
        // once more on the Aurora the console has, e.g. the one on the USB drive
        // [[ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40]].
        const retryPath = jobError.includes("[destino: pasta nao existe;")
          ? await scriptsPathOnDiscoveredAurora(xboxIp, remotePath)
          : null;
        if (!retryPath) return fail(jobError);
        const retryError = await uploadTo(retryPath).catch((err: any) => err?.message || String(err));
        if (retryError) {
          // The screen speaks of the retry's error: the first one's "pasta nao existe" would deny the
          // Aurora just found. One left untranslated (it comes back as it is) gets a sentence of its own.
          const shown = formatErrorForUser(retryError, { area: "ftp" });
          return fail(`${jobError} | nova tentativa em ${retryPath}: ${retryError}`, undefined,
            shown === retryError.trim() ? SCRIPTS_RETRY_FAILED_MSG : shown);
        }
        try {
          writeConfig({ ftpScriptsPath: retryPath });
        } catch (err: any) {
          // The scripts are on the console already: a config that could not be saved is no failure.
          appendAppEvent("FTP", `upload scripts: could not save ftpScriptsPath: ${err?.message || String(err)}`);
        }
        sendProgress("Upload complete.");
        appendAppEvent("FTP", `upload complete path=${retryPath} (Aurora found after: ${jobError})`);
        return { ok: true, remotePath: retryPath };
      }
      sendProgress("Upload complete.");
      appendAppEvent("FTP", `upload complete host=${xboxIp} path=${remotePath}`);
      return { ok: true, remotePath };
    } catch (err: any) {
      return fail(err?.message || String(err), err?.stack);
    }
  });

  // ── List Xbox drives (proxied to Go backend) ──────────────────────────────
  ipcMain.handle("xbox:list-drives", async () => {
    const xboxIp = getConfiguredXboxIP();
    if (!xboxIp) return { ok: false, error: MISSING_IP_MSG };

    try {
      const raw = await backendGet(`/ftp/drives?ip=${encodeURIComponent(xboxIp)}`);
      const parsed = JSON.parse(raw);
      if (parsed && parsed.ok === false && parsed.error) {
        appendAppEvent("FTP", `xbox:list-drives failed (${xboxIp}): ${parsed.error}`);
        return { ...parsed, error: formatErrorForUser(parsed.error, { area: "ftp" }) };
      }
      return parsed;
    } catch (err: any) {
      appendAppEvent("FTP", `xbox:list-drives error (${xboxIp}): ${err.message || String(err)}`);
      return { ok: false, error: formatErrorForUser(err, { area: "ftp" }) };
    }
  });

  // ── List games (via Go backend /ftp/batch for multi-directory scan) ────────
  ipcMain.handle("xbox:list-games", async () => {
    const xboxIp = getConfiguredXboxIP();
    if (!xboxIp) return { ok: false, error: MISSING_IP_MSG };

    try {
      const nameMap  = xboxBuildGameNameMap();
      const mediaDir = xboxAuroraMediaDir(getConfiguredFtpScriptsPath());
      const games    = new Map<string, any>();

      function addGame(titleId: string, fallbackName: string | null, location: string) {
        const id = titleId.toUpperCase();
        if (!games.has(id)) {
          games.set(id, {
            titleId:      id,
            name:         nameMap.get(id) || fallbackName || id,
            location,
            coverFtpPath: `${mediaDir}/${id}GC.jpg`,
          });
        }
      }

      // Step 1: List /Hdd1/Content profiles
      const batchOps: any[] = [
        { op: "list", path: "/Hdd1/Content" },
        { op: "list", path: "/Hdd1/Games" },
      ];
      const batchRes = await backendPost("/ftp/batch", { ip: xboxIp, ops: batchOps });
      const results  = batchRes.results || [];

      // Process /Hdd1/Content/<profile>/<TitleID>
      if (results[0] && results[0].ok && Array.isArray(results[0].data)) {
        const profileDirs = (results[0].data as any[]).filter((e: any) => e.type === "dir");
        // Build batch ops for all profile directories
        const profileOps = profileDirs.map((d: any) => ({ op: "list", path: `/Hdd1/Content/${d.name}` }));
        if (profileOps.length > 0) {
          const profileRes = await backendPost("/ftp/batch", { ip: xboxIp, ops: profileOps });
          const profResults = profileRes.results || [];
          for (let pi = 0; pi < profileDirs.length; pi++) {
            if (profResults[pi] && profResults[pi].ok && Array.isArray(profResults[pi].data)) {
              for (const titleDir of profResults[pi].data as any[]) {
                if (titleDir.type !== "dir") continue;
                const id = titleDir.name.toUpperCase();
                if (!/^[0-9A-F]{8}$/.test(id)) continue;
                addGame(id, null, `/Hdd1/Content/${profileDirs[pi].name}/${titleDir.name}`);
              }
            }
          }
        }
      }

      // Process /Hdd1/Games/<GameName>/Content/<TitleID>
      if (results[1] && results[1].ok && Array.isArray(results[1].data)) {
        const gameDirs = (results[1].data as any[]).filter((e: any) => e.type === "dir");
        const gameOps  = gameDirs.map((d: any) => ({ op: "list", path: `/Hdd1/Games/${d.name}/Content` }));
        if (gameOps.length > 0) {
          const gameRes     = await backendPost("/ftp/batch", { ip: xboxIp, ops: gameOps });
          const gameResults = gameRes.results || [];
          for (let gi = 0; gi < gameDirs.length; gi++) {
            if (gameResults[gi] && gameResults[gi].ok && Array.isArray(gameResults[gi].data)) {
              for (const entry of gameResults[gi].data as any[]) {
                if (entry.type !== "dir") continue;
                const id = entry.name.toUpperCase();
                if (!/^[0-9A-F]{8}$/.test(id)) continue;
                addGame(id, gameDirs[gi].name, `/Hdd1/Games/${gameDirs[gi].name}`);
              }
            } else {
              // Content dir unreadable — add with fallback name
              addGame(
                gameDirs[gi].name.toUpperCase().padEnd(8, "0").slice(0, 8),
                gameDirs[gi].name,
                `/Hdd1/Games/${gameDirs[gi].name}`
              );
            }
          }
        }
      }

      const gameList = Array.from(games.values()).sort((a: any, b: any) => a.name.localeCompare(b.name));
      return { ok: true, games: gameList, connectedTo: xboxIp };
    } catch (err: any) {
      appendAppEvent("FTP", `xbox:list-games error (${xboxIp}): ${err.message || String(err)}`);
      return { ok: false, error: formatErrorForUser(err, { area: "library" }) };
    }
  });

  // ── Fetch covers (via Go backend /ftp/batch download_base64) ──────────────
  ipcMain.handle("xbox:fetch-covers", async (_event, coverRequests) => {
    if (!Array.isArray(coverRequests) || coverRequests.length === 0) return { ok: true };

    const xboxIp = getConfiguredXboxIP();
    if (!xboxIp) return { ok: false, error: MISSING_IP_MSG };

    try {
      // Build batch ops to download each cover as base64
      const ops = coverRequests.map((cr: any) => ({
        op:   "download_base64",
        path: cr.ftpPath,
      }));

      const batchRes = await backendPost("/ftp/batch", { ip: xboxIp, ops });
      const results  = batchRes.results || [];

      for (let i = 0; i < coverRequests.length; i++) {
        const { titleId } = coverRequests[i];
        let dataUrl: string | null = null;

        if (results[i] && results[i].ok && results[i].data) {
          const b64 = results[i].data as string;
          // Detect MIME from first bytes of base64
          const raw = Buffer.from(b64.slice(0, 8), "base64");
          const mime = (raw[0] === 0xFF && raw[1] === 0xD8) ? "image/jpeg"
                     : (raw[0] === 0x89 && raw[1] === 0x50) ? "image/png"
                     : "image/jpeg";
          dataUrl = `data:${mime};base64,${b64}`;
        }

        const win = getMainWindow();
        if (win && !win.isDestroyed()) win.webContents.send("xbox-cover", { titleId, dataUrl });
      }
      return { ok: true };
    } catch (err: any) {
      appendAppEvent("FTP", `xbox:fetch-covers error (${xboxIp}): ${err.message || String(err)}`);
      return { ok: false, error: formatErrorForUser(err, { area: "library" }) };
    }
  });
}
