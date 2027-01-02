/**
 * IPC handlers for application configuration, startup settings, logs,
 * Internet Archive auth, cache refresh, aria2 ports, and default Xbox drive.
 */

import { app, BrowserWindow, dialog, IpcMain } from "electron";
import http from "http";
import path from "path";
import fs from "fs";

import { backendGet } from "../infrastructure/backendHttp";

import {
  getDefaultAppDataDir,
  setAppDataDirOverride,
  migrateAppData,
  isPortable,
} from "../services/appDataPath";
import {
  getConfiguredStoragePath,
  getConfiguredTorrentTempPath,
  getDefaultTorrentTempPath,
  getConfiguredTransferFolder,
  getConfiguredSaveBackupFolder,
  getEffectiveSaveBackupFolder,
  getDefaultTransferFolder,
  getConfiguredROMPath,
  getDefaultROMPath,
  getConfiguredIAEmail,
  getConfiguredIAScreenname,
  getConfiguredIACookie,
  getConfiguredServerPort,
  getConfiguredXboxIP,
  getConfiguredFtpUser,
  getConfiguredFtpPassword,
  getConfiguredFtpScriptsPath,
  getConfiguredDefaultXboxDrive,
  getConfiguredAria2ListenPort,
  getConfiguredAria2DhtPort,
  getConfiguredCustomGodPath,
  getConfiguredCustomXexPath,
  getDefaultFtpScriptsPath,
  getConfiguredSimpleMode,
  getConfiguredProviderPriority,
  readConfig,
  writeConfig,
} from "../services/settingsService";
import {
  getProcess,
  restartGodsendIfRunning,
  startGodsendSafely,
  stopGodsend,
  loginInternetArchive,
} from "../services/backendClient";
import { getLogInfo, openLogsFolder, appendAppEvent } from "../infrastructure/serverLog";
import { getWritableRuntimeRoot, getDefaultWritableRuntimeRoot, checkWritableDirectory } from "../infrastructure/fileSystem";
import { getMainWindow } from "../app/window";
import { formatErrorForUser } from "../infrastructure/userFriendlyError";

export function register(ipcMain: IpcMain): void {

  // ── Startup / logs ──────────────────────────────────────────────────────────
  ipcMain.handle("startup:get", () => {
    const settings = app.getLoginItemSettings();
    return !!settings.openAtLogin;
  });

  ipcMain.handle("startup:set", (_event, enabled) => {
    const shouldEnable = Boolean(enabled);
    app.setLoginItemSettings({ openAtLogin: shouldEnable, openAsHidden: true });
    return shouldEnable;
  });

  ipcMain.handle("logs:get-info",    () => getLogInfo());
  ipcMain.handle("logs:open-folder", () => openLogsFolder());

  // ── Simple Mode ─────────────────────────────────────────────────────────────
  ipcMain.handle("config:get-simple-mode", () => getConfiguredSimpleMode());
  ipcMain.handle("config:set-simple-mode", (_event, enabled) => {
    const val = typeof enabled === "boolean" ? enabled : true;
    writeConfig({ simpleMode: val });
    appendAppEvent("CONFIG", `simpleMode set to ${val}`);
    return val;
  });

  // ── Storage path (GODSEND_HOME) ─────────────────────────────────────────────
  ipcMain.handle("config:get-storage-path", () => getConfiguredStoragePath());

  ipcMain.handle("config:get-effective-storage-path", () => getWritableRuntimeRoot());

  ipcMain.handle("config:get-default-storage-path", () => getDefaultWritableRuntimeRoot());

  ipcMain.handle("config:set-storage-path", (_event, folder) => {
    const f = typeof folder === "string" ? folder.trim() : "";
    if (f) {
      const err = checkWritableDirectory(path.resolve(f));
      if (err) {
        appendAppEvent("CONFIG", `storagePath ${path.resolve(f)} rejected: ${err.code || ""} ${err.message || err}`);
        return {
          ok: false,
          error: `Não consegui gravar na pasta ${path.resolve(f)}. Se ela fica num HD externo ou pendrive, confira se está conectado; senão, escolha outra pasta.`,
        };
      }
    }
    writeConfig({ storagePath: f });
    appendAppEvent(
      "CONFIG",
      `storagePath set to ${f ? path.resolve(f) : "(default)"}; restarting backend`
    );
    // A missing storage folder leaves no process to restart; this is the remedy
    // the startup error points to, so it must start the backend too.
    if (getProcess()) restartGodsendIfRunning();
    else startGodsendSafely();
    return { ok: true, path: getConfiguredStoragePath() };
  });

  ipcMain.handle("config:choose-storage-path", async () => {
    const win = BrowserWindow.getFocusedWindow() || getMainWindow();
    const r   = await dialog.showOpenDialog(win || undefined, {
      properties: ["openDirectory", "createDirectory"],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    return r.filePaths[0];
  });

  // ── Torrent download temp (GODSEND_TORRENT_TEMP) ───────────────────────────
  ipcMain.handle("config:get-torrent-temp-path", () => getConfiguredTorrentTempPath());

  // Read a path the backend actually resolved (reported at /config), or "" if
  // the backend is unreachable. Lets the UI show the auto-selected drive instead
  // of the stale computed default. Never throws — falls back to the computed path.
  const backendResolvedPath = async (key: string): Promise<string> => {
    try {
      const cfg = JSON.parse(await backendGet("/config"));
      const v = cfg?.[key];
      return typeof v === "string" ? v : "";
    } catch {
      return "";
    }
  };

  ipcMain.handle("config:get-effective-torrent-temp-path", async () => {
    const writableRoot = getWritableRuntimeRoot();
    // A user override is authoritative; otherwise the backend auto-selects the
    // roomiest drive, so report the path it actually resolved.
    const custom = getConfiguredTorrentTempPath();
    if (custom) return path.resolve(custom);
    return (await backendResolvedPath("torrent_temp_dir")) || getDefaultTorrentTempPath(writableRoot);
  });

  ipcMain.handle("config:get-default-torrent-temp-path", () => {
    const writableRoot = getWritableRuntimeRoot();
    return getDefaultTorrentTempPath(writableRoot);
  });

  ipcMain.handle("config:get-effective-backend-temp-path", async () => {
    // The backend may relocate its processing temp to the roomiest drive.
    return (await backendResolvedPath("temp_dir")) || path.join(getWritableRuntimeRoot(), "Temp");
  });

  ipcMain.handle("config:set-torrent-temp-path", (_event, folder) => {
    const f = typeof folder === "string" ? folder.trim() : "";
    writeConfig({ torrentTempPath: f });
    appendAppEvent(
      "CONFIG",
      `torrentTempPath set to ${f ? path.resolve(f) : "(default under storage Temp/torrent-dl)"}; restarting backend`
    );
    restartGodsendIfRunning();
    return getConfiguredTorrentTempPath();
  });

  ipcMain.handle("config:choose-torrent-temp-path", async () => {
    const win = BrowserWindow.getFocusedWindow() || getMainWindow();
    const r = await dialog.showOpenDialog(win || undefined, {
      title: "Choose torrent download temp folder",
      properties: ["openDirectory", "createDirectory"],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    return r.filePaths[0];
  });

  // ── App data directory (config, logs, caches, runtime root) ───────────────
  ipcMain.handle("config:get-app-data-dir", () => app.getPath("userData"));

  ipcMain.handle("config:get-default-app-data-dir", () => getDefaultAppDataDir());

  ipcMain.handle("config:is-portable", () => isPortable());

  ipcMain.handle("config:choose-app-data-dir", async () => {
    const win = BrowserWindow.getFocusedWindow() || getMainWindow();
    const r = await dialog.showOpenDialog(win || undefined, {
      title: "Choose GODsend data directory",
      properties: ["openDirectory", "createDirectory"],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    return r.filePaths[0];
  });

  /**
   * Move app data to a new location and queue a restart so all path-resolvers
   * pick up the new userData on the next launch. Pass an empty string to clear
   * the override and revert to the default location.
   */
  ipcMain.handle("config:set-app-data-dir", async (_event, newPath: string) => {
    const trimmed = typeof newPath === "string" ? newPath.trim() : "";
    const target = trimmed ? path.resolve(trimmed) : getDefaultAppDataDir();
    const current = app.getPath("userData");

    if (path.resolve(target) === path.resolve(current)) {
      setAppDataDirOverride(trimmed);
      return { ok: true, restarted: false, target };
    }

    // Stop the Go backend so we don't migrate files it's actively writing to.
    // stopGodsend, not proc.kill(): a kill without stopRequested looks like a
    // crash and would restart the backend mid-migration
    // ([[electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]]).
    try {
      stopGodsend();
    } catch { /* ignore */ }

    try { fs.mkdirSync(target, { recursive: true }); }
    catch (err: any) {
      appendAppEvent("CONFIG", `appDataDir mkdir FAILED ${target}: ${err.message || err}`);
      return { ok: false, error: formatErrorForUser(err, { area: "config" }) };
    }

    const result = migrateAppData(current, target);
    if (!result.ok) {
      appendAppEvent("CONFIG", `appDataDir migrate FAILED ${current} → ${target}: ${result.error}`);
      return { ok: false, error: formatErrorForUser(result.error || "Migration failed", { area: "config" }) };
    }

    setAppDataDirOverride(trimmed);
    appendAppEvent("CONFIG", `appDataDir set to ${target}; relaunching`);

    // Relaunch so app.setPath("userData", …) runs fresh in main.ts.
    setTimeout(() => {
      app.relaunch();
      app.exit(0);
    }, 250);

    return { ok: true, restarted: true, target };
  });

  // ── Transfer folder ─────────────────────────────────────────────────────────
  ipcMain.handle("config:get-transfer-folder", () => getConfiguredTransferFolder());

  ipcMain.handle("config:get-effective-transfer-folder", () => {
    const writableRoot = getWritableRuntimeRoot();
    const custom       = getConfiguredTransferFolder();
    return custom
      ? path.resolve(custom)
      : getDefaultTransferFolder(writableRoot);
  });

  ipcMain.handle("config:set-transfer-folder", (_event, folder) => {
    const f = typeof folder === "string" ? folder.trim() : "";
    writeConfig({ transferFolder: f });
    appendAppEvent(
      "CONFIG",
      `transferFolder set to ${f ? path.resolve(f) : "(default runtime/Transfer)"}; restarting backend`
    );
    restartGodsendIfRunning();
    return getConfiguredTransferFolder();
  });

  ipcMain.handle("config:choose-transfer-folder", async () => {
    const win = BrowserWindow.getFocusedWindow() || getMainWindow();
    const r   = await dialog.showOpenDialog(win || undefined, {
      properties: ["openDirectory", "createDirectory"],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    return r.filePaths[0];
  });

  ipcMain.handle("config:get-save-backup-folder", () => getConfiguredSaveBackupFolder());
  ipcMain.handle("config:get-effective-save-backup-folder", () => getEffectiveSaveBackupFolder());
  ipcMain.handle("config:set-save-backup-folder", (_event, folder) => {
    const f = typeof folder === "string" ? folder.trim() : "";
    writeConfig({ saveBackupFolder: f });
    appendAppEvent("CONFIG", `saveBackupFolder set to ${f || "(default: Transfer folder)"}; restarting backend`);
    restartGodsendIfRunning();
    return getConfiguredSaveBackupFolder();
  });
  ipcMain.handle("config:get-profile-labels", () => readConfig().profileLabels || {});
  ipcMain.handle("config:set-profile-label", (_event, profileId: string, label: string) => {
    const labels = { ...(readConfig().profileLabels || {}) };
    if (label) {
      labels[profileId] = label;
    } else {
      delete labels[profileId];
    }
    writeConfig({ profileLabels: labels });
    return labels;
  });

  ipcMain.handle("config:choose-save-backup-folder", async () => {
    const win = BrowserWindow.getFocusedWindow() || getMainWindow();
    const r   = await dialog.showOpenDialog(win || undefined, {
      properties: ["openDirectory", "createDirectory"],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    return r.filePaths[0];
  });

  // ── Server port ─────────────────────────────────────────────────────────────
  ipcMain.handle("config:get-server-port", () => getConfiguredServerPort());

  ipcMain.handle("config:set-server-port", (_event, value) => {
    const n    = parseInt(value, 10);
    const port = Number.isInteger(n) && n >= 1 && n <= 65535 ? n : 8080;
    writeConfig({ serverPort: port });
    appendAppEvent("CONFIG", `serverPort=${port}`);
    restartGodsendIfRunning();
    return port;
  });

  // ── Internet Archive auth ───────────────────────────────────────────────────
  ipcMain.handle("config:get-archive-auth", () => ({
    iaEmail:      getConfiguredIAEmail(),
    iaScreenname: getConfiguredIAScreenname(),
    hasSession:   Boolean(getConfiguredIACookie()),
  }));

  ipcMain.handle("config:ia-login", async (_event, payload) => {
    const p = payload || {};
    try {
      const { cookieHeader, screenname, email } = await loginInternetArchive(
        p.email,
        p.password
      );
      writeConfig({
        iaCookie:        cookieHeader,
        iaEmail:         email,
        iaScreenname:    screenname,
        iaAuthorization: "",
      });
      restartGodsendIfRunning();
      appendAppEvent("IA_LOGIN", `ok email=${email}`);
      return { ok: true, screenname, email };
    } catch (err: any) {
      const msg = err && err.message ? err.message : String(err);
      appendAppEvent("IA_LOGIN", `failed: ${msg}`);
      return { ok: false, error: formatErrorForUser(err, { area: "ia-login" }) };
    }
  });

  ipcMain.handle("config:ia-logout", () => {
    writeConfig({ iaCookie: "", iaAuthorization: "", iaScreenname: "" });
    appendAppEvent("IA_LOGIN", "logout; session cleared");
    restartGodsendIfRunning();
    return true;
  });

  // ── ROM path ────────────────────────────────────────────────────────────────
  ipcMain.handle("config:get-rom-path", () => getConfiguredROMPath() || getDefaultROMPath());

  ipcMain.handle("config:set-rom-path", (_event, value) => {
    const v = typeof value === "string" ? value.trim() : "";
    writeConfig({ romPath: v });
    appendAppEvent("CONFIG", `romPath=${v || "(default)"}`);
    restartGodsendIfRunning();
    return getConfiguredROMPath();
  });

  // ── Cache refresh ───────────────────────────────────────────────────────────
  ipcMain.handle("config:cache-refresh", (_event, platform) => {
    const p = typeof platform === "string" && platform ? platform : "all";
    appendAppEvent("CACHE", `refresh requested platform=${p}`);
    return new Promise((resolve) => {
      const req = http.get(
        `http://127.0.0.1:${getConfiguredServerPort()}/cache-refresh?platform=${encodeURIComponent(p)}`,
        (res) => {
          let data = "";
          res.on("data",  (chunk) => { data += chunk; });
          res.on("end", () => {
            appendAppEvent("CACHE", `refresh http status=${res.statusCode} bodyLen=${data.length}`);
            resolve({ ok: true, data });
          });
        }
      );
      req.on("error", (err: Error) => {
        appendAppEvent("CACHE", `refresh error: ${err.message}`);
        resolve({ ok: false, error: formatErrorForUser(err, { area: "generic" }) });
      });
      req.setTimeout(5000, () => {
        req.destroy();
        appendAppEvent("CACHE", "refresh error: timeout");
        resolve({ ok: false, error: formatErrorForUser("timeout", { area: "generic" }) });
      });
    });
  });

  // ── Xbox connection (IP, FTP credentials, scripts path) ────────────────────
  ipcMain.handle("config:get-xbox-connection", () => ({
    xboxIp:         getConfiguredXboxIP(),
    ftpUser:        getConfiguredFtpUser(),
    ftpPassword:    getConfiguredFtpPassword(),
    ftpScriptsPath: getConfiguredFtpScriptsPath(),
  }));

  ipcMain.handle("config:set-xbox-connection", (_event, payload) => {
    const p = payload || {};
    writeConfig({
      xboxIp:         typeof p.xboxIp         === "string" ? p.xboxIp.trim()         : getConfiguredXboxIP(),
      ftpUser:        typeof p.ftpUser         === "string" ? p.ftpUser.trim()        : getConfiguredFtpUser(),
      ftpPassword:    typeof p.ftpPassword     === "string" ? p.ftpPassword           : getConfiguredFtpPassword(),
      ftpScriptsPath: typeof p.ftpScriptsPath  === "string" ? p.ftpScriptsPath.trim() : getConfiguredFtpScriptsPath(),
    });
    appendAppEvent("CONFIG", `xboxConnection saved (ftpUser=${getConfiguredFtpUser()})`);
    if (!p.skipRestart) restartGodsendIfRunning();
    return true;
  });

  // ── Default Xbox drive ──────────────────────────────────────────────────────
  ipcMain.handle("config:get-default-xbox-drive", () => getConfiguredDefaultXboxDrive());

  ipcMain.handle("config:set-default-xbox-drive", (_event, value) => {
    const v = typeof value === "string" ? value.trim() : "";
    writeConfig({ defaultXboxDrive: v });
    restartGodsendIfRunning();
    return v;
  });

  // ── Aria2 ports ─────────────────────────────────────────────────────────────
  ipcMain.handle("config:get-aria2-listen-port", () => getConfiguredAria2ListenPort());

  ipcMain.handle("config:set-aria2-listen-port", (_event, value) => {
    const n = parseInt(value, 10);
    const v = (Number.isInteger(n) && n >= 1 && n <= 65535) ? String(n) : "";
    writeConfig({ aria2ListenPort: v });
    restartGodsendIfRunning();
    return v;
  });

  ipcMain.handle("config:get-aria2-dht-port", () => getConfiguredAria2DhtPort());

  ipcMain.handle("config:set-aria2-dht-port", (_event, value) => {
    const n = parseInt(value, 10);
    const v = (Number.isInteger(n) && n >= 1 && n <= 65535) ? String(n) : "";
    writeConfig({ aria2DhtPort: v });
    restartGodsendIfRunning();
    return v;
  });

  // ── Custom GOD/XEX install paths ──────────────────────────────────────────
  ipcMain.handle("config:get-custom-god-path", () => getConfiguredCustomGodPath());

  ipcMain.handle("config:set-custom-god-path", (_event, value) => {
    const v = typeof value === "string" ? value.trim() : "";
    writeConfig({ customGodPath: v });
    appendAppEvent("CONFIG", `customGodPath=${v || "(default)"}`);
    restartGodsendIfRunning();
    return v;
  });

  ipcMain.handle("config:get-custom-xex-path", () => getConfiguredCustomXexPath());

  ipcMain.handle("config:set-custom-xex-path", (_event, value) => {
    const v = typeof value === "string" ? value.trim() : "";
    writeConfig({ customXexPath: v });
    appendAppEvent("CONFIG", `customXexPath=${v || "(default)"}`);
    restartGodsendIfRunning();
    return v;
  });

  // ── Data status / clear ─────────────────────────────────────────────────────
  ipcMain.handle("data:status", () => {
    return new Promise((resolve) => {
      const port = getConfiguredServerPort();
      const req  = http.get(`http://127.0.0.1:${port}/data/status`, (res) => {
        let data = "";
        res.on("data",  (chunk) => { data += chunk; });
        res.on("end", () => {
          try { resolve({ ok: true, ...JSON.parse(data) }); }
          catch {
            appendAppEvent("DATA", `data:status parse error: ${data.slice(0, 200)}`);
            resolve({ ok: false, error: formatErrorForUser("parse error", { area: "config" }) });
          }
        });
      });
      req.on("error", (err: Error) => {
        appendAppEvent("DATA", `data:status error: ${err.message}`);
        resolve({ ok: false, error: formatErrorForUser(err, { area: "config" }) });
      });
      req.setTimeout(5000, () => {
        req.destroy();
        appendAppEvent("DATA", "data:status timeout");
        resolve({ ok: false, error: formatErrorForUser("timeout", { area: "config" }) });
      });
    });
  });

  ipcMain.handle("data:clear", () => {
    return new Promise((resolve) => {
      const port = getConfiguredServerPort();
      const req  = http.get(`http://127.0.0.1:${port}/data/clear`, (res) => {
        let data = "";
        res.on("data",  (chunk) => { data += chunk; });
        res.on("end", () => resolve({ ok: true }));
      });
      req.on("error", (err: Error) => {
        appendAppEvent("DATA", `data:clear error: ${err.message}`);
        resolve({ ok: false, error: formatErrorForUser(err, { area: "config" }) });
      });
      req.setTimeout(10000, () => {
        req.destroy();
        appendAppEvent("DATA", "data:clear timeout");
        resolve({ ok: false, error: formatErrorForUser("timeout", { area: "config" }) });
      });
    });
  });

  // ── FTP scripts path default ────────────────────────────────────────────────
  ipcMain.handle("config:get-ftp-scripts-path-default", () => getDefaultFtpScriptsPath());

  // ── Provider priority ───────────────────────────────────────────────────────
  ipcMain.handle("config:get-provider-priority", () => getConfiguredProviderPriority());
  ipcMain.handle("config:set-provider-priority", (_event, priority) => {
    if (Array.isArray(priority)) {
      writeConfig({ providerPriority: priority });
      appendAppEvent("CONFIG", `providerPriority set to ${priority.join(",")}`);
      return priority;
    }
    return getConfiguredProviderPriority();
  });
}
