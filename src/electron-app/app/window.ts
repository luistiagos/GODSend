import { app, BrowserWindow, shell } from "electron";
import path from "path";

import { showTrayBalloon } from "../infrastructure/electronTray";
import { getFirstValidIconPath } from "../infrastructure/fileSystem";
import { isAllowedApplicationNavigation, isAllowedExternalLink } from "../infrastructure/navigationPolicy";
import { appendAppEvent } from "../infrastructure/serverLog";
import { reportError } from "../infrastructure/telemetry";
import { setMainWindowRef } from "../services/backendClient";

let mainWindow: BrowserWindow | null = null;
let isQuitting = false;

/**
 * Get the webContents to use for pushing events to the renderer.
 * Prefers the main window; falls back to any non-destroyed BrowserWindow.
 */
export function getWebContentsForPush(): Electron.WebContents | null {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow.webContents;
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed() && w.webContents) return w.webContents;
  }
  return null;
}

/** Return the main BrowserWindow reference (may be null during startup/teardown). */
export function getMainWindow(): BrowserWindow | null {
  return mainWindow;
}

/** Testing hook to set the main window reference. */
export function setMainWindowForTesting(win: any): void {
  mainWindow = win;
}

/**
 * Focus and restore the main window if it is hidden (e.g. minimized to tray),
 * minimized, or obscured by other applications.
 */
export function focusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
  mainWindow.focus();
}


/** Return whether the app is in the process of quitting. */
export function getIsQuitting(): boolean {
  return isQuitting;
}

/** Mark the app as quitting so close events allow the window to close. */
export function setIsQuitting(value: boolean): void {
  isQuitting = Boolean(value);
}

export interface RendererHealthDeps {
  log: (category: string, message: string) => void;
  report: (component: string, file: string, method: string, message: string, extraLogs?: string[]) => void;
  now: () => number;
  isQuitting: () => boolean;
  metrics: () => Electron.ProcessMetric[];
}

const RENDERER_RELOAD_COOLDOWN_MS = 60_000;
const MAX_CONSOLE_ERROR_LINES = 50;
const MAX_CONSOLE_ERROR_CHARS = 500;

/**
 * Log renderer crash/hang/load failure/console errors to the app log (and the
 * crash/hang to telemetry), and reload the page once after a renderer crash so
 * the window restored from the tray is not left blank. Without this a white
 * window left no trace at all in the log ([[electron-main-janela-branca-ao-reabrir-com-o-app-ja-aberto-sem-telemetria-do-renderer_2026-10-07T21-48]]).
 * Reloading does not restart the backend: bootstrap starts it on a `once`.
 */
export function watchRendererHealth(win: BrowserWindow, deps: Partial<RendererHealthDeps> = {}): void {
  const {
    log = appendAppEvent,
    report = (component: string, file: string, method: string, message: string, extraLogs: string[] = []) =>
      reportError(component, file, method, message, "", extraLogs),
    now = Date.now,
    isQuitting: quitting = getIsQuitting,
    metrics = () => app.getAppMetrics(),
  } = deps;
  const wc = win.webContents;
  let lastReloadAt = -Infinity;
  let unresponsiveSince: number | null = null;
  let consoleErrorLines = 0;

  // A hang report alone cannot tell "page stuck loading" from "JS busy" from
  // "blocked from outside" (antivirus, GPU): record the last load stage reached
  // and the CPU/memory of the renderer and GPU processes
  // ([[electron-renderer-tela-branca-travada-na-abertura_2026-12-14T23-29]]).
  const createdAt = now();
  let stage = "created";
  let stageMs = 0;
  let stagesSeen = new Set<string>();
  const reachStage = (name: string) => {
    if (name === "did-start-loading") stagesSeen = new Set(); // reload: sequence restarts
    if (stagesSeen.has(name)) return;
    stagesSeen.add(name);
    stage = name;
    stageMs = now() - createdAt;
    log("RENDERER", `stage ${name} +${stageMs} ms`);
  };
  wc.on("did-start-loading", () => reachStage("did-start-loading"));
  wc.on("dom-ready", () => reachStage("dom-ready"));
  wc.on("did-finish-load", () => reachStage("did-finish-load"));
  win.on("ready-to-show", () => reachStage("ready-to-show"));

  // cumulativeCPUUsage, not percentCPUUsage (that one is "since the last call": 0 on the first).
  // cpuSec close to ageSec = JS loop / slow PC; cpuSec ~0 = blocked from outside.
  const describeProcess = (label: string, m: Electron.ProcessMetric | undefined, t: number): string => {
    if (!m) return `${label}=unknown`;
    const cpu = m.cpu?.cumulativeCPUUsage;
    const cpuSec = typeof cpu === "number" ? cpu.toFixed(1) : "?";
    const ageSec = ((t - m.creationTime) / 1000).toFixed(1);
    return `${label} cpuSec=${cpuSec} ageSec=${ageSec} memKB=${m.memory?.workingSetSize ?? "?"}`;
  };
  const describeMetrics = (): string[] => {
    try {
      const list = metrics();
      let pid: number | undefined;
      try {
        pid = wc.getOSProcessId();
      } catch {
        pid = undefined;
      }
      const t = now();
      const renderer = pid ? list.find((m) => m.pid === pid) : undefined;
      return [
        describeProcess("renderer", renderer, t),
        describeProcess("gpu", list.find((m) => m.type === "GPU"), t),
      ];
    } catch {
      return ["metrics=unavailable"];
    }
  };

  wc.on("render-process-gone", (_event, details) => {
    const what = `reason=${details.reason} exitCode=${details.exitCode}`;
    log("RENDERER", `render-process-gone ${what}`);
    if (details.reason === "clean-exit" || quitting()) return;
    report("electron-main", "window.ts", "render-process-gone", `renderer gone: ${what}`);
    if (win.isDestroyed()) return;
    const t = now();
    if (t - lastReloadAt < RENDERER_RELOAD_COOLDOWN_MS) {
      log("RENDERER", "not reloading: crash loop");
      return;
    }
    lastReloadAt = t;
    log("RENDERER", "reloading after render-process-gone");
    try {
      wc.reload();
    } catch (err: any) {
      log("RENDERER", `reload failed: ${err?.message || err}`);
    }
  });

  wc.on("unresponsive", () => {
    unresponsiveSince = now();
    const where = `stage=${stage} +${stageMs} ms`;
    const extra = describeMetrics();
    log("RENDERER", `unresponsive ${where} ${extra.join(" ")}`);
    // The message carries only the stage: telemetry dedups by component|message.
    report("electron-main", "window.ts", "unresponsive", `renderer unresponsive stage=${stage}`, [where, ...extra]);
  });

  wc.on("responsive", () => {
    const since = unresponsiveSince;
    unresponsiveSince = null;
    if (since === null) {
      log("RENDERER", "responsive");
      return;
    }
    const after = `responsive after ${now() - since} ms`;
    log("RENDERER", after);
    report("electron-main", "window.ts", "responsive", `renderer responsive again stage=${stage}`, [after]);
  });

  wc.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return; // -3 = ERR_ABORTED (navigation replaced)
    log("RENDERER", `did-fail-load code=${errorCode} desc=${errorDescription} url=${validatedURL}`);
  });

  wc.on("console-message", (details) => {
    if (details.level !== "error" || consoleErrorLines >= MAX_CONSOLE_ERROR_LINES) return;
    consoleErrorLines++;
    const line = `${details.sourceId}:${details.lineNumber} ${details.message}`;
    log("RENDERER", `console error ${line.slice(0, MAX_CONSOLE_ERROR_CHARS)}`);
  });
}

export interface CloseToTrayDeps {
  isQuitting: () => boolean;
  notify: (title: string, content: string) => void;
  log: (category: string, message: string) => void;
}

/**
 * Closing the window (X) hides it to the tray so downloads/preparation keep
 * running; the first time in a session the tray icon says so, otherwise a
 * layperson thinks the app quit. Minimizing is left to the OS (taskbar).
 * See [[electron-main-minimizar-ou-fechar-esconde-a-janela-na-bandeja-sem-aviso-e-o-leigo-acha-que-o-app-fechou_2026-12-04T20-00]].
 */
export function attachCloseToTray(win: BrowserWindow, deps: Partial<CloseToTrayDeps> = {}): void {
  const {
    isQuitting: quitting = getIsQuitting,
    notify = showTrayBalloon,
    log = appendAppEvent,
  } = deps;
  let notified = false;
  win.on("close", (event: Electron.Event) => {
    if (quitting()) return;
    event.preventDefault();
    win.hide();
    log("LIFECYCLE", `window hidden to tray (close) notified=${notified}`);
    if (notified) return;
    notified = true;
    notify(
      "O Xbox 360 Companion continua aberto",
      "Ele está aqui na bandeja, perto do relógio (talvez na setinha ^). Clique no ícone para abrir de novo. Para sair de vez, clique com o botão direito no ícone e escolha Sair.",
    );
  });
}

/** Create the main BrowserWindow and hook up close-to-tray behaviour. */
export function createMainWindow(): void {
  const windowIconPath = getFirstValidIconPath();
  mainWindow = new BrowserWindow({
    width:           900,
    height:          600,
    show:            false,
    autoHideMenuBar: true,
    icon:            windowIconPath || undefined,
    webPreferences: {
      preload:          path.join(__dirname, "..", "preload.js"),
      contextIsolation: true,
      nodeIntegration:  false,
      sandbox:          true,
      webSecurity:      true,
      allowRunningInsecureContent: false,
      navigateOnDragDrop: false,
      safeDialogs:      true,
      devTools:         process.env.NODE_ENV === "development",
    },
  });
  watchRendererHealth(mainWindow);

  mainWindow.maximize();
  mainWindow.show();

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalLink(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, targetUrl) => {
    if (!isAllowedApplicationNavigation(
      targetUrl,
      mainWindow?.webContents.getURL() || "",
      process.env.VITE_DEV_SERVER_URL,
    )) {
      event.preventDefault();
    }
  });
  mainWindow.webContents.session.setPermissionCheckHandler(() => false);
  mainWindow.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, "..", "renderer-dist", "index.html"), {
      query: { nocache: String(Date.now()) },
    });
  }

  // Force clear renderer cache on every startup so vite-dist changes
  // are always picked up (Electron keeps compiled JS in renderer caches).
  mainWindow.webContents.on("did-finish-load", () => {
    if (!mainWindow) return;
    mainWindow.webContents.session.clearCache().catch(() => {});
  });

  attachCloseToTray(mainWindow);

  setMainWindowRef(mainWindow);
}
