import { app, BrowserWindow, ipcMain, protocol, net, dialog } from "electron";
import { pathToFileURL } from "url";
import fs from "fs";

import { appendAppEvent, getLogInfo } from "../infrastructure/serverLog";
import { reportError } from "../infrastructure/telemetry";
import { buildConfirmMessageBoxOptions } from "../infrastructure/confirmDialogOptions";

// Catch otherwise-fatal errors in the main process, log them to the daily
// log file, and show the user where to find it. Without this the user just
// sees Electron's generic "A JavaScript error occurred in the main process"
// dialog with a stack we can't recover after the fact.
function installCrashLogging(): void {
  const log = (kind: string, err: unknown) => {
    const stack =
      err && typeof err === "object" && "stack" in (err as any)
        ? String((err as any).stack)
        : String(err);
    try {
      appendAppEvent("FATAL", `${kind}: ${stack}`);
    } catch {
      /* logging itself failed — fall through to dialog */
    }
  };

  process.on("uncaughtException", (err) => {
    log("uncaughtException", err);
    
    // Report unhandled exception in main process
    const stack = err && typeof err === "object" && "stack" in (err as any)
      ? String((err as any).stack)
      : String(err);
    reportError(
      "electron-main",
      "bootstrap.ts",
      "uncaughtException",
      err instanceof Error ? err.message : String(err),
      "",
      [stack],
      true
    );

    try {
      const logFile = getLogInfo().currentLogFile;
      dialog.showErrorBox(
        "GODsend crashed",
        `An error occurred in the main process. The full stack trace was written to:\n\n${logFile}\n\n${
          (err as any)?.message || err
        }`,
      );
    } catch {
      /* dialog may be unavailable pre-ready; default Electron dialog will show */
    }
  });

  process.on("unhandledRejection", (reason) => {
    log("unhandledRejection", reason);
    
    // Report unhandled rejection in main process
    const stack = reason && typeof reason === "object" && "stack" in (reason as any)
      ? String((reason as any).stack)
      : String(reason);
    reportError(
      "electron-main",
      "bootstrap.ts",
      "unhandledRejection",
      reason instanceof Error ? reason.message : String(reason),
      "",
      [stack],
      false
    );
  });
}

installCrashLogging();
import { safeFileUnderRoot, getActiveAuroraCacheRoot } from "../infrastructure/auroraLibraryCache";
import { createTray } from "../infrastructure/electronTray";
import {
  getProcess,
  getOutputBuffer,
  startGodsendSafely,
  stopGodsend,
  stopGodsendAndWait,
  restartGodsendIfRunning,
  onFTPComplete,
  addOutputLine,
} from "../services/backendClient";
import { autoUploadAuroraAssets, doAuroraLibrarySync } from "../services/autoSyncService";
import { createMainWindow, setIsQuitting, getMainWindow, focusMainWindow } from "./window";
import { createBeforeQuitHandler } from "./quitLifecycle";
import { checkPendingUpdateResult } from "../services/autoUpdateService";
import { reportLauncherFailures } from "../services/portableLauncherReport";

import * as configHandlers        from "../ipc/configHandlers";
import * as xboxFtpHandlers       from "../ipc/xboxFtpHandlers";
import * as auroraLibraryHandlers from "../ipc/auroraLibraryHandlers";
import * as auroraAssetHandlers   from "../ipc/auroraAssetHandlers";
import * as browseHandlers        from "../ipc/browseHandlers";
import * as toolsHandlers         from "../ipc/toolsHandlers";
import * as badAvatarHandlers     from "../ipc/badAvatarHandlers";
import * as xboxOneSeriesHandlers from "../ipc/xboxOneSeriesHandlers";
import * as driveMaintenanceHandlers from "../ipc/driveMaintenanceHandlers";
import * as contentHandlers       from "../ipc/contentHandlers";
import * as saveHandlers          from "../ipc/saveHandlers";
import * as updateHandlers        from "../ipc/updateHandlers";

function registerIpcHandlers(): void {
  ipcMain.handle("godsend:get-buffer", () => getOutputBuffer());
  ipcMain.handle("godsend:start",   () => { startGodsendSafely(); return true; });
  ipcMain.handle("godsend:stop",    () => { stopGodsend();  return true; });
  ipcMain.handle("godsend:restart", () => {
    if (getProcess()) {
      restartGodsendIfRunning();
    } else {
      startGodsendSafely();
    }
    return true;
  });
  ipcMain.handle("ui:confirm", async (event, message: string) => {
    const win = BrowserWindow.fromWebContents(event.sender) || getMainWindow();
    const options = buildConfirmMessageBoxOptions(message);
    const res = win && !win.isDestroyed()
      ? await dialog.showMessageBox(win, options)
      : await dialog.showMessageBox(options);
    return res.response === 0;
  });

  ipcMain.handle("telemetry:report", (_event, payload) => {
    try {
      reportError(
        payload.component,
        payload.file,
        payload.method,
        payload.message,
        payload.pageUrl,
        payload.logs,
        payload.terminal
      );
      return true;
    } catch {
      return false;
    }
  });

  configHandlers.register(ipcMain);
  xboxFtpHandlers.register(ipcMain);
  auroraLibraryHandlers.register(ipcMain);
  auroraAssetHandlers.register(ipcMain);
  browseHandlers.register(ipcMain);
  toolsHandlers.register(ipcMain);
  badAvatarHandlers.register(ipcMain);
  xboxOneSeriesHandlers.register(ipcMain);
  driveMaintenanceHandlers.register(ipcMain);
  contentHandlers.register(ipcMain);
  saveHandlers.register(ipcMain);
  updateHandlers.register(ipcMain);
}


export function bootstrapApp(): void {
  // Window/renderer state and GPU crashes go to the log so a blank window can be
  // diagnosed ([[electron-main-janela-branca-ao-reabrir-com-o-app-ja-aberto-sem-telemetria-do-renderer_2026-10-07T21-48]]).
  app.on("second-instance", () => {
    const win = getMainWindow();
    const state = win && !win.isDestroyed()
      ? `minimized=${win.isMinimized()} visible=${win.isVisible()} crashed=${win.webContents.isCrashed()} loading=${win.webContents.isLoading()}`
      : "window=none";
    appendAppEvent("LIFECYCLE", `second-instance event received; restoring and focusing window ${state}`);
    focusMainWindow();
  });

  app.on("child-process-gone", (_event, details) => {
    if (details.type !== "GPU" || details.reason === "clean-exit") return;
    appendAppEvent("RENDERER", `gpu-process-gone reason=${details.reason} exitCode=${details.exitCode}`);
    reportError("electron-main", "bootstrap.ts", "child-process-gone", `gpu process gone: reason=${details.reason}`);
  });

  app.whenReady().then(() => {
    protocol.handle("godsend-aurora", (request) => {
      const root = getActiveAuroraCacheRoot();
      if (!root) return new Response(null, { status: 404 });
      let u: URL;
      try {
        u = new URL(request.url);
      } catch {
        return new Response(null, { status: 400 });
      }
      if (u.hostname !== "cdn") return new Response(null, { status: 404 });
      const rel  = (u.pathname || "").replace(/^\/+/, "");
      const full = safeFileUnderRoot(root, rel);
      if (!full || !fs.existsSync(full)) return new Response(null, { status: 404 });
      try {
        return net.fetch(pathToFileURL(full).href);
      } catch {
        return new Response(null, { status: 500 });
      }
    });

    app.setAppUserModelId("com.abbu.godsend");
    appendAppEvent(
      "LIFECYCLE",
      `app ready userData=${app.getPath("userData")} logDir=${getLogInfo().logsDirectory}`
    );

    try {
      checkPendingUpdateResult();
    } catch (err: any) {
      appendAppEvent("UPDATE", `pending update check failed: ${err?.message || err}`);
    }

    try {
      reportLauncherFailures();
    } catch (err: any) {
      appendAppEvent("LAUNCHER", `launcher failure report failed: ${err?.message || err}`);
    }

    createMainWindow();
    createTray(getMainWindow()!, {
      onQuit: () => {
        setIsQuitting(true);
        app.quit();
      },
    });

    // Start the backend right at ready instead of waiting for did-finish-load so
    // the readiness gate is active before any renderer IPC can reach backendHttp.
    startGodsendSafely();

    onFTPComplete(({ gameName, titleId, xboxIp }) => {
      (async () => {
        if (titleId) {
          try {
            await autoUploadAuroraAssets(titleId, xboxIp);
          } catch (err: any) {
            addOutputLine(`[WARN] Auto-assets failed for ${gameName}: ${err.message || err}`);
          }
        }
        try {
          await doAuroraLibrarySync();
        } catch (err: any) {
          addOutputLine(`[WARN] Auto-sync failed after ${gameName}: ${err.message || err}`);
        }
      })();
    });
  });

  app.on(
    "before-quit",
    createBeforeQuitHandler({
      setIsQuitting,
      hasRunningBackend: () => Boolean(getProcess()),
      stopSync: stopGodsend,
      stopAndWait: () => stopGodsendAndWait(),
      retriggerQuit: () => app.quit(),
      logEvent: appendAppEvent,
    })
  );

  app.on("window-all-closed", () => {
    // Intentionally do nothing — prevent default quit so tray keeps the app alive.
  });

  registerIpcHandlers();
}
