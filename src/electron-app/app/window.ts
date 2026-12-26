import { app, BrowserWindow, dialog, shell } from "electron";
import path from "path";

import { showTrayBalloon } from "../infrastructure/electronTray";
import { getFirstValidIconPath } from "../infrastructure/fileSystem";
import { isAllowedApplicationNavigation, isAllowedExternalLink } from "../infrastructure/navigationPolicy";
import { appendAppEvent } from "../infrastructure/serverLog";
import { reportError } from "../infrastructure/telemetry";
import { setMainWindowRef } from "../services/backendClient";

let mainWindow: BrowserWindow | null = null;
let mainRendererHealth: RendererHealth | null = null;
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

/** Testing hook to set the main window reference (and its renderer health watcher). */
export function setMainWindowForTesting(win: any, health: RendererHealth | null = null): void {
  mainWindow = win;
  mainRendererHealth = health;
}

function revealWindow(win: BrowserWindow): void {
  if (win.isMinimized()) {
    win.restore();
  }
  if (!win.isVisible()) {
    win.show();
  }
  win.focus();
}

/**
 * Focus and restore the main window if it is hidden (e.g. minimized to tray),
 * minimized, or obscured by other applications.
 */
export function focusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  revealWindow(mainWindow);
}

/**
 * second-instance (the user opened the exe again): restore the window and, if
 * its renderer is hung, show the hang dialog right away instead of handing back
 * the same frozen window ([[electron-renderer-tela-branca-travada-na-abertura_2026-12-14T23-29]]).
 */
export function restoreMainWindowForSecondInstance(log: (category: string, message: string) => void = appendAppEvent): void {
  const win = mainWindow;
  const unresponsive = mainRendererHealth?.isUnresponsive() ?? false;
  const state = win && !win.isDestroyed()
    ? `minimized=${win.isMinimized()} visible=${win.isVisible()} crashed=${win.webContents.isCrashed()} loading=${win.webContents.isLoading()} unresponsive=${unresponsive}`
    : "window=none";
  log("LIFECYCLE", `second-instance event received; restoring and focusing window ${state}`);
  focusMainWindow();
  if (unresponsive) mainRendererHealth?.showHangDialogNow();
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
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  showDialog: (win: BrowserWindow, options: Electron.MessageBoxOptions) => Promise<{ response: number }>;
  quit: () => void;
}

/** What the rest of the main process may ask about the renderer of a watched window. */
export interface RendererHealth {
  isUnresponsive: () => boolean;
  /** Opens the hang dialog now if the renderer is hung and no dialog is open. */
  showHangDialogNow: () => void;
}

/** How long a hang lasts before the user is asked what to do (a slow PC may just be loading). */
export const RENDERER_HANG_DIALOG_DELAY_MS = 10_000;

const HANG_DIALOG_OPTIONS: Electron.MessageBoxOptions = {
  type: "warning",
  title: "Xbox 360 Companion",
  message: "O Xbox 360 Companion parou de responder",
  detail:
    "A janela do app travou (ficou em branco ou parada). Os downloads continuam funcionando.\n\n" +
    "• Recarregar a janela: abre a tela de novo, sem parar os downloads.\n" +
    "• Esperar: se o computador estiver lento, dê mais um tempo.\n" +
    "• Fechar o app: se voltar a travar, feche o app, confira se o antivírus bloqueou o Xbox 360 Companion e abra o app de novo.",
  buttons: ["Recarregar a janela", "Esperar", "Fechar o app"],
  defaultId: 0,
  cancelId: 1,
  noLink: true,
};

const RENDERER_RELOAD_COOLDOWN_MS = 60_000;
const MAX_CONSOLE_ERROR_LINES = 50;
const MAX_CONSOLE_ERROR_CHARS = 500;

/**
 * Log renderer crash/hang/load failure/console errors to the app log (and the
 * crash/hang to telemetry), and reload the page once after a renderer crash so
 * the window restored from the tray is not left blank. Without this a white
 * window left no trace at all in the log ([[electron-main-janela-branca-ao-reabrir-com-o-app-ja-aberto-sem-telemetria-do-renderer_2026-10-07T21-48]]).
 * Reloading does not restart the backend: bootstrap starts it on a `once`.
 *
 * A renderer still hung RENDERER_HANG_DIALOG_DELAY_MS after `unresponsive` gets
 * a native dialog (the main process is free): Recarregar / Esperar / Fechar o
 * app. Before it, a hung window stayed white forever and X only hid it to the
 * tray ([[electron-renderer-tela-branca-travada-na-abertura_2026-12-14T23-29]]).
 */
export function watchRendererHealth(win: BrowserWindow, deps: Partial<RendererHealthDeps> = {}): RendererHealth {
  const {
    log = appendAppEvent,
    report = (component: string, file: string, method: string, message: string, extraLogs: string[] = []) =>
      reportError(component, file, method, message, "", extraLogs),
    now = Date.now,
    isQuitting: quitting = getIsQuitting,
    metrics = () => app.getAppMetrics(),
    setTimer = (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimer = (handle: unknown) => clearTimeout(handle as NodeJS.Timeout),
    // Resolved at call time: tests (plain Node) have no `dialog`, and the E2E stubs it.
    showDialog = (w: BrowserWindow, o: Electron.MessageBoxOptions) => dialog.showMessageBox(w, o),
    // Same path as the tray's "Sair": before-quit then stops the backend.
    quit = () => {
      setIsQuitting(true);
      app.quit();
    },
  } = deps;
  const wc = win.webContents;
  let lastReloadAt = -Infinity;
  let unresponsiveSince: number | null = null;
  let consoleErrorLines = 0;
  let hangTimer: unknown = null;
  let hangDialog: AbortController | null = null;
  // "Recarregar a janela" crashes the hung renderer on purpose: the next
  // render-process-gone is the user's action, not a crash to report.
  let recoveryRequested = false;

  const cancelHangTimer = () => {
    if (hangTimer === null) return;
    clearTimer(hangTimer);
    hangTimer = null;
  };
  const armHangTimer = () => {
    cancelHangTimer();
    hangTimer = setTimer(() => {
      hangTimer = null;
      openHangDialog();
    }, RENDERER_HANG_DIALOG_DELAY_MS);
  };
  // The hang is over (responsive again or the renderer is gone): no timer, no dialog.
  const endHang = () => {
    cancelHangTimer();
    hangDialog?.abort();
  };
  const canAsk = () => unresponsiveSince !== null && !quitting() && !win.isDestroyed();

  function openHangDialog(): void {
    if (hangDialog || !canAsk()) return;
    cancelHangTimer();
    const controller = new AbortController();
    hangDialog = controller;
    let answer: Promise<{ response: number }>;
    try {
      revealWindow(win); // hidden in the tray, the dialog would show up behind nothing
      answer = Promise.resolve(showDialog(win, { ...HANG_DIALOG_OPTIONS, signal: controller.signal }));
    } catch (err) {
      answer = Promise.reject(err);
    }
    answer.then(
      ({ response }) => {
        if (hangDialog === controller) hangDialog = null;
        // An aborted dialog resolves as cancelled (cancelId): tell it apart by the signal.
        const choice = controller.signal.aborted ? "aborted" : response === 0 ? "reload" : response === 2 ? "quit" : "wait";
        log("RENDERER", `hang dialog choice=${choice}`);
        if (choice === "aborted" || quitting() || win.isDestroyed()) return;
        if (choice === "quit") {
          quit();
        } else if (choice === "reload") {
          recoveryRequested = true;
          try {
            wc.forcefullyCrashRenderer();
          } catch (err: any) {
            recoveryRequested = false;
            log("RENDERER", `forcefullyCrashRenderer failed: ${err?.message || err}`);
          }
        } else if (unresponsiveSince !== null) {
          armHangTimer(); // still hung: ask again after the same delay
        }
      },
      (err: any) => {
        if (hangDialog === controller) hangDialog = null;
        log("RENDERER", `hang dialog failed: ${err?.message || err}`);
      },
    );
  }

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
    const recovery = recoveryRequested;
    recoveryRequested = false;
    unresponsiveSince = null; // the hung renderer no longer exists
    endHang();
    const what = `reason=${details.reason} exitCode=${details.exitCode}`;
    log("RENDERER", `render-process-gone ${what}${recovery ? " (hang recovery requested by the user)" : ""}`);
    if (details.reason === "clean-exit" || quitting()) return;
    if (!recovery) report("electron-main", "window.ts", "render-process-gone", `renderer gone: ${what}`);
    if (win.isDestroyed()) return;
    // The crash-loop guard is for automatic reloads; the user's reload neither checks nor arms it.
    if (!recovery) {
      const t = now();
      if (t - lastReloadAt < RENDERER_RELOAD_COOLDOWN_MS) {
        log("RENDERER", "not reloading: crash loop");
        return;
      }
      lastReloadAt = t;
    }
    log("RENDERER", recovery ? "reloading after hang recovery" : "reloading after render-process-gone");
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
    // A repeated `unresponsive` keeps the pending timer / open dialog: never two dialogs.
    if (hangTimer === null && !hangDialog) armHangTimer();
  });

  wc.on("responsive", () => {
    const since = unresponsiveSince;
    unresponsiveSince = null;
    endHang();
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

  return {
    isUnresponsive: () => unresponsiveSince !== null,
    showHangDialogNow: openHangDialog,
  };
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

export const INITIAL_SHOW_FALLBACK_MS = 4_000;
export const MAIN_WINDOW_BACKGROUND_COLOR = "#1f1f23";
export const MAIN_WINDOW_TITLE = "Xbox 360 Companion";

export interface InitialRevealDeps {
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  fallbackMs?: number;
}

/**
 * Reveals the main window on `ready-to-show` (so the portable launcher splash stays up
 * until Chromium has painted the dark page, avoiding a white/blue flash), with a safety
 * fallback timer so a slow or hung renderer still becomes visible and triggers the hang UI.
 */
export function attachInitialWindowReveal(
  win: Pick<BrowserWindow, "once" | "maximize" | "show" | "isDestroyed">,
  deps: InitialRevealDeps = {},
): () => void {
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((handle: unknown) => clearTimeout(handle as NodeJS.Timeout));
  const fallbackMs = deps.fallbackMs ?? INITIAL_SHOW_FALLBACK_MS;
  let revealed = false;
  let fallbackTimer: unknown = null;

  const cancel = () => {
    if (fallbackTimer !== null) {
      clearTimer(fallbackTimer);
      fallbackTimer = null;
    }
  };

  const revealOnce = () => {
    if (revealed) return;
    revealed = true;
    cancel();
    if (win.isDestroyed()) return;
    win.maximize();
    win.show();
  };

  win.once("ready-to-show", revealOnce);
  win.once("closed", cancel);
  fallbackTimer = setTimer(revealOnce, fallbackMs);
  return cancel;
}

/** Create the main BrowserWindow and hook up close-to-tray behaviour. */
export function createMainWindow(): void {
  const windowIconPath = getFirstValidIconPath();
  mainWindow = new BrowserWindow({
    width:           900,
    height:          600,
    show:            false,
    title:           MAIN_WINDOW_TITLE,
    backgroundColor: MAIN_WINDOW_BACKGROUND_COLOR,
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
  mainRendererHealth = watchRendererHealth(mainWindow);
  attachInitialWindowReveal(mainWindow);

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
