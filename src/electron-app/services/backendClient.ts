import { spawn, ChildProcess } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { BrowserWindow, dialog } from "electron";
import {
  getGodsendExePath,
  prepareWritableRuntime,
} from "../infrastructure/fileSystem";
import { system32Exe } from "../infrastructure/windowsSystemExecutables";
import {
  appendBackendSessionStart,
  appendBackendSessionEnd,
  appendBackendStdout,
  appendBackendStderr,
  appendAppLine,
  appendAppEvent,
  getPrimaryIPv4,
  getAppVersion,
  getLogInfo,
} from "../infrastructure/serverLog";
import {
  getConfiguredStoragePath,
  getConfiguredTransferFolder,
  getDefaultTransferFolder,
  getEffectiveTorrentTempPath,
  getConfiguredServerPort,
  writeConfig,
  buildGodsendEnv,
} from "./settingsService";
import { normalizeIACookiePair } from "./iaCookie";
import { reportError } from "../infrastructure/telemetry";
import { markBackendStarting, markBackendListening, markBackendStopped } from "../infrastructure/backendReadiness";

const GODSEND_LISTEN_PORT_RE = /GODSEND_LISTEN_PORT=(\d+)/;
const GODSEND_FTP_COMPLETE_PREFIX = "GODSEND_FTP_COMPLETE:";

const IA_XAUTHN_URL = "https://archive.org/services/xauthn/?op=login";
const IA_LOGIN_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

let outputBuffer: string[] = [];
const maxBufferLines = 3000;
let godsendProcess: ChildProcess | null = null;
let activeProcessExitPromise: Promise<void> | null = null;
let restartPending = false;
let stopRequested = false;
let homeLockRetries = 0;
let homeLockRetryTimer: NodeJS.Timeout | null = null;
let crashRestartTimer: NodeJS.Timeout | null = null;
let crashRestarts = 0;
let crashSeriesStartedAt = 0;
let mainWindowRef: BrowserWindow | null = null;

const HOME_LOCK_CONFLICT_MARKER = "is locked by another instance of godsend";
const MAX_HOME_LOCK_RETRIES = 3;
const HOME_LOCK_RETRY_DELAY_MS = 800;
const STOP_GRACE_MS = 1500;
const FORCE_KILL_WAIT_MS = 2500;
// A backend that dies on its own after opening its port is started again, at
// most MAX_CRASH_RESTARTS times in a series of crashes that began less than
// CRASH_RESTART_WINDOW_MS ago
// ([[electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]]).
const MAX_CRASH_RESTARTS = 3;
const CRASH_RESTART_DELAY_MS = 2000;
const CRASH_RESTART_WINDOW_MS = 10 * 60 * 1000;
const CRASH_EXCERPT_LINES = 30;

export interface FTPCompletePayload {
  gameName: string;
  titleId: string;
  xboxIp: string;
}

type FTPCompleteCallback = (payload: FTPCompletePayload) => void;

let _ftpCompleteListeners: FTPCompleteCallback[] = [];

export function onFTPComplete(cb: FTPCompleteCallback): void {
  _ftpCompleteListeners.push(cb);
}

export function setMainWindowRef(win: BrowserWindow): void {
  mainWindowRef = win;
}

export function getProcess(): ChildProcess | null {
  return godsendProcess;
}

export function addOutputLine(line: string, stream: "ui" | "out" | "err" = "ui"): void {
  outputBuffer.push(line);
  if (outputBuffer.length > maxBufferLines) {
    outputBuffer = outputBuffer.slice(outputBuffer.length - maxBufferLines);
  }
  if (stream === "out") {
    appendBackendStdout(line);
  } else if (stream === "err") {
    appendBackendStderr(line);
  } else {
    appendAppLine(line);
  }
  let wc: Electron.WebContents | null = null;
  if (mainWindowRef && !mainWindowRef.isDestroyed()) wc = mainWindowRef.webContents;
  else {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed() && w.webContents) {
        wc = w.webContents;
        break;
      }
    }
  }
  if (wc) wc.send("godsend-output", line);
}

export function getOutputBuffer(): string[] {
  return outputBuffer;
}

function consumeBufferedLines(
  buffer: string,
  chunk: string,
  onLine: (line: string) => void,
): string {
  const combined = buffer + chunk;
  const lines = combined.split(/\r?\n/);
  const remainder = lines.pop() ?? "";
  for (const line of lines) {
    if (line.trim().length > 0) onLine(line);
  }
  return remainder;
}

function handleBackendStdoutLine(line: string): void {
  const m = line.match(GODSEND_LISTEN_PORT_RE);
  if (m) {
    const p = parseInt(m[1], 10);
    if (!isNaN(p) && p >= 1 && p <= 65535 && p !== getConfiguredServerPort()) {
      writeConfig({ serverPort: p });
      appendAppEvent("CONFIG", `serverPort=${p} (auto, requested port in use)`);
    }
    markBackendListening();
  }
  if (line.startsWith(GODSEND_FTP_COMPLETE_PREFIX)) {
    const jsonStr = line.slice(GODSEND_FTP_COMPLETE_PREFIX.length);
    try {
      const evt = JSON.parse(jsonStr);
      const payload: FTPCompletePayload = {
        gameName: evt.game_name || "",
        titleId:  (evt.title_id || "").toUpperCase(),
        xboxIp:   evt.xbox_ip  || "",
      };
      for (const cb of _ftpCompleteListeners) {
        try { cb(payload); } catch { /* listener error must not crash stdout handler */ }
      }
    } catch { /* malformed JSON — ignore */ }
  }
  addOutputLine(line, "out");
}

function clearHomeLockRetry(): void {
  if (homeLockRetryTimer) {
    clearTimeout(homeLockRetryTimer);
    homeLockRetryTimer = null;
  }
}

function clearCrashRestart(): void {
  if (crashRestartTimer) {
    clearTimeout(crashRestartTimer);
    crashRestartTimer = null;
  }
}

// Plain Portuguese for a lay customer (AGENTS.md item 7); the exit code stays in the log and telemetry.
export const BACKEND_GAVE_UP_MESSAGE =
  "O programa interno do Xbox 360 Companion parou várias vezes seguidas e não conseguiu voltar. " +
  "Isso costuma acontecer quando o computador fica sem memória. Feche outros programas abertos " +
  "(navegador, jogos) e abra o Xbox 360 Companion de novo.";

// The one place a crash series ends without a backend: warns the customer once
// ([[electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]]).
// Both callers already require !stopRequested and schedule no further start.
function onCrashRestartsExhausted(reason: string): void {
  crashRestarts = 0;
  appendAppEvent("BACKEND", `crash restarts exhausted (${reason})`);
  addOutputLine(`[ERROR] ${BACKEND_GAVE_UP_MESSAGE}`);
  // Resolved at call time: tests (plain Node) have no `dialog`. Not awaited: the
  // close handler must not wait for the customer to click OK.
  if (typeof dialog?.showMessageBox !== "function") return;
  const options: Electron.MessageBoxOptions = {
    type: "error",
    title: "Xbox 360 Companion",
    message: BACKEND_GAVE_UP_MESSAGE,
    buttons: ["OK"],
    noLink: true,
  };
  const logFailure = (err: any) =>
    appendAppEvent("BACKEND", `crash warning dialog failed: ${err?.message || err}`);
  try {
    const win = mainWindowRef && !mainWindowRef.isDestroyed() ? mainWindowRef : null;
    void Promise.resolve(win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options)).catch(logFailure);
  } catch (err) {
    logFailure(err);
  }
}

function forceKillProcessTree(proc: ChildProcess, pid: number | undefined, timeoutMs = FORCE_KILL_WAIT_MS): Promise<void> {
  if (process.platform === "win32" && pid) {
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      timer.unref?.();
      try {
        const killer = spawn(
          system32Exe("taskkill.exe", "taskkill.exe"),
          ["/F", "/T", "/PID", String(pid)],
          { windowsHide: true, stdio: "ignore" }
        );
        killer.once("error", () => {
          try { proc.kill("SIGKILL"); } catch {}
          done();
        });
        killer.once("close", done);
      } catch {
        try { proc.kill("SIGKILL"); } catch {}
        done();
      }
    });
  }
  try {
    proc.kill("SIGKILL");
  } catch {}
  return Promise.resolve();
}

function waitWithTimeout(promise: Promise<void> | null, timeoutMs: number): Promise<void> {
  if (!promise) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    timer.unref?.();
    promise.finally(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

// afterCrash: this start is a restart after an unexpected exit, so the process
// belongs to the current crash series.
function startGodsend(afterCrash = false): void {
  if (godsendProcess) return;
  clearHomeLockRetry();
  clearCrashRestart();
  stopRequested = false;

  const writableRoot    = prepareWritableRuntime();
  const godsendExePath  = getGodsendExePath();
  const transferNote    =
    getConfiguredTransferFolder() || getDefaultTransferFolder(writableRoot);
  const torrentTempNote = getEffectiveTorrentTempPath(writableRoot);

  const childEnv = buildGodsendEnv(writableRoot);
  addOutputLine(`[INFO] Starting: ${godsendExePath}`);
  addOutputLine(`[INFO] Data dir (GODSEND_HOME): ${writableRoot}`);
  addOutputLine(`[INFO] Backend Temp: ${path.join(writableRoot, "Temp")}`);
  addOutputLine(`[INFO] Torrent download temp: ${torrentTempNote}`);
  addOutputLine(`[INFO] Local Transfer folder: ${transferNote}`);
  addOutputLine(`[INFO] Server logs: ${getLogInfo().logsDirectory}`);

  appendBackendSessionStart({
    appVersion:     getAppVersion(),
    writableRoot,
    godsendExePath,
    transferFolder: transferNote,
    env:            childEnv,
    localIPv4:      getPrimaryIPv4(),
  });

  // Pre-flight: confirm the backend binary is actually there and readable
  // before we hand it to spawn(). On Windows, antivirus quarantine yields
  // `spawn UNKNOWN` (a *synchronous* throw) rather than an ENOENT-style
  // error event — which used to crash the main process with the generic
  // "A JavaScript error occurred…" dialog.
  if (!fs.existsSync(godsendExePath)) {
    const msg =
      `[ERROR] Backend binary not found at:\n  ${godsendExePath}\n` +
      `This usually means the installer didn't ship godsend-backend.exe ` +
      `next to GODsend.exe. Reinstall, or place the binary there manually.`;
    addOutputLine(msg);
    appendAppEvent("BACKEND", `start failed: missing binary at ${godsendExePath}`);
    appendBackendSessionEnd("missing_binary", null, null);
    markBackendStopped();
    return;
  }

  // spawn() with a missing cwd fails as `spawn <exe> ENOENT`, which points
  // everyone at the executable. The usual cause is a storage folder on a drive
  // that was unplugged (docs/bugs/retest/electron-main-pasta-de-armazenamento-
  // inexistente-derruba-o-backend-com-spawn-enoent-do-godsend-backend_2026-12-05T04-30.md).
  if (!fs.existsSync(writableRoot)) {
    const remedy = getConfiguredStoragePath()
      ? `Se ela fica num HD externo ou pendrive, conecte-o e abra o programa de novo. ` +
        `Ou vá em Configurações → Pasta de armazenamento local → "Usar padrão".`
      : `Escolha outra pasta em Configurações → Pasta de armazenamento local → "Procurar…".`;
    addOutputLine(
      `[ERROR] A pasta de armazenamento não existe e não pôde ser criada:\n  ${writableRoot}\n${remedy}`
    );
    appendAppEvent("BACKEND", `start failed: storage folder missing ${writableRoot}`);
    appendBackendSessionEnd("missing_storage_folder", null, null);
    markBackendStopped();
    reportError(
      "electron-main", "backendClient.ts", "startGodsend",
      `storage folder missing (drive=${path.parse(writableRoot).root || "?"})`
    );
    return;
  }

  // The message field carries no path (it names the user's profile); the app.log
  // tail that reportError attaches still does, as for every other report.
  const reportSpawnFailure = (code: string) =>
    reportError(
      "electron-main", "backendClient.ts", "startGodsend",
      `backend process error ${code} (exeExists=${fs.existsSync(godsendExePath)} rootExists=${fs.existsSync(writableRoot)})`
    );

  let proc: ChildProcess;
  try {
    proc = spawn(godsendExePath, [], {
      cwd:         writableRoot,
      windowsHide: true,
      env:         childEnv,
    });
  } catch (err: any) {
    const code = err?.code || "UNKNOWN";
    const hint =
      process.platform === "win32" && (code === "UNKNOWN" || code === "EACCES")
        ? `\nThis usually means antivirus (Windows Defender, Avast, Norton, etc.) ` +
          `quarantined or blocked the backend executable. Whitelist:\n` +
          `  ${godsendExePath}\n` +
          `and restart GODsend. The Go binary is unsigned and sometimes ` +
          `flagged as a false positive.`
        : "";
    const msg = `[ERROR] Could not start backend (${code}): ${err?.message || err}${hint}`;
    addOutputLine(msg);
    appendAppEvent("BACKEND", `spawn threw ${code}: ${err?.message || err}`);
    appendBackendSessionEnd("spawn_throw", null, null);
    markBackendStopped();
    reportSpawnFailure(code);
    return;
  }

  let resolveExit!: () => void;
  const exitPromise = new Promise<void>((resolve) => {
    resolveExit = resolve;
  });
  godsendProcess = proc;
  activeProcessExitPromise = exitPromise;
  appendAppEvent("BACKEND", `spawned pid=${proc.pid}`);
  markBackendStarting();

  let sessionEnded = false;
  const endBackendSession = (reason: string, code: number | null, signal: string | null) => {
    if (sessionEnded) return;
    sessionEnded = true;
    appendBackendSessionEnd(reason, code, signal);
  };

  let heardListenPort = false;
  let sawHomeLockConflict = false;
  // This process's own stderr, for the crash report. A Go `fatal error` dumps
  // every goroutine after the cause, so keep the lines from the first
  // `panic:`/`fatal error:` (and the `runtime:` line before it); without one,
  // the last lines.
  let stderrTail: string[] = [];
  let crashExcerpt: string[] | null = null;
  const recordStderrLine = (line: string) => {
    if (crashExcerpt) {
      if (crashExcerpt.length < CRASH_EXCERPT_LINES) crashExcerpt.push(line);
      return;
    }
    if (/^(panic:|fatal error:)/.test(line.trimStart())) {
      const prev = stderrTail[stderrTail.length - 1];
      crashExcerpt = prev !== undefined && prev.trimStart().startsWith("runtime:") ? [prev, line] : [line];
      return;
    }
    stderrTail.push(line);
    if (stderrTail.length > CRASH_EXCERPT_LINES) stderrTail.shift();
  };
  const onStdoutLine = (line: string) => {
    if (GODSEND_LISTEN_PORT_RE.test(line)) {
      heardListenPort = true;
      homeLockRetries = 0;
    }
    if (line.includes(HOME_LOCK_CONFLICT_MARKER)) {
      sawHomeLockConflict = true;
    }
    handleBackendStdoutLine(line);
  };

  let stdoutBuffer = "";
  let stderrBuffer = "";
  const flushBufferedStreams = () => {
    if (stdoutBuffer.trim().length > 0) {
      onStdoutLine(stdoutBuffer);
    }
    stdoutBuffer = "";
    if (stderrBuffer.trim().length > 0) {
      if (stderrBuffer.includes(HOME_LOCK_CONFLICT_MARKER)) {
        sawHomeLockConflict = true;
      }
      recordStderrLine(stderrBuffer);
      addOutputLine(`[ERR] ${stderrBuffer}`, "err");
    }
    stderrBuffer = "";
  };

  let lifecycleFinished = false;
  // exit: the process's close event; null when it never ran (spawn error).
  const finishProcessLifecycle = (exit: { code: number | null; signal: string | null } | null) => {
    if (lifecycleFinished) return;
    lifecycleFinished = true;
    flushBufferedStreams();
    if (godsendProcess === proc) {
      godsendProcess = null;
    }
    if (activeProcessExitPromise === exitPromise) {
      activeProcessExitPromise = null;
    }
    resolveExit();

    if (restartPending) {
      restartPending = false;
      homeLockRetries = 0;
      // Keep the readiness gate closed across the restart so concurrent callers
      // wait for the new process's GODSEND_LISTEN_PORT instead of hitting ECONNREFUSED.
      markBackendStarting();
      startGodsendSafely();
      return;
    }

    if (
      !stopRequested &&
      !heardListenPort &&
      sawHomeLockConflict &&
      homeLockRetries < MAX_HOME_LOCK_RETRIES
    ) {
      homeLockRetries += 1;
      appendAppEvent(
        "BACKEND",
        `GODSEND_HOME locked by exiting instance; retrying start (${homeLockRetries}/${MAX_HOME_LOCK_RETRIES})...`
      );
      markBackendStarting();
      homeLockRetryTimer = setTimeout(() => {
        homeLockRetryTimer = null;
        if (!stopRequested) startGodsendSafely(afterCrash);
      }, HOME_LOCK_RETRY_DELAY_MS);
      return;
    }

    homeLockRetries = 0;

    if (exit && !stopRequested && heardListenPort) {
      const code = `code=${exit.code} signal=${exit.signal || "none"}`;
      const excerpt = crashExcerpt ?? stderrTail;
      const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))}MB`;
      reportError(
        "electron-main", "backendClient.ts", "startGodsend",
        `backend exited unexpectedly after listening (${code})`,
        "",
        [
          `mem total=${mb(os.totalmem())} free=${mb(os.freemem())}`,
          excerpt.length > 0 ? excerpt.join("\n") : "(no stderr output)",
        ]
      );

      const now = Date.now();
      if (!afterCrash || now - crashSeriesStartedAt > CRASH_RESTART_WINDOW_MS) {
        crashSeriesStartedAt = now;
        crashRestarts = 0;
      }
      if (crashRestarts >= MAX_CRASH_RESTARTS) {
        onCrashRestartsExhausted(`${MAX_CRASH_RESTARTS} restarts used; last exit ${code}`);
        markBackendStopped();
        return;
      }
      crashRestarts += 1;
      appendAppEvent("BACKEND", `unexpected exit ${code}; restarting (${crashRestarts}/${MAX_CRASH_RESTARTS})`);
      addOutputLine(
        `[INFO] O programa interno do Xbox 360 Companion parou sozinho e está sendo religado ` +
        `(tentativa ${crashRestarts} de ${MAX_CRASH_RESTARTS})...`
      );
      // Keep the readiness gate closed: requests wait for the new port instead of ECONNREFUSED.
      markBackendStarting();
      crashRestartTimer = setTimeout(() => {
        crashRestartTimer = null;
        if (!stopRequested) startGodsendSafely(true);
      }, CRASH_RESTART_DELAY_MS);
      return;
    }

    // A restart after a crash that dies before opening its port (the PC is
    // still out of memory) ends the series instead of leaving the app silent.
    if (afterCrash && !stopRequested && !heardListenPort) {
      onCrashRestartsExhausted(
        `restarted backend exited before listening (${exit ? `code=${exit.code}` : "spawn error"})`
      );
    }
    markBackendStopped();
  };

  proc.stdout?.on("data", (data: Buffer) => {
    stdoutBuffer = consumeBufferedLines(stdoutBuffer, data.toString("utf8"), onStdoutLine);
  });

  proc.stderr?.on("data", (data: Buffer) => {
    stderrBuffer = consumeBufferedLines(stderrBuffer, data.toString("utf8"), (line) => {
      if (line.includes(HOME_LOCK_CONFLICT_MARKER)) {
        sawHomeLockConflict = true;
      }
      recordStderrLine(line);
      addOutputLine(`[ERR] ${line}`, "err");
    });
  });

  proc.on("error", (error: Error) => {
    endBackendSession("spawn_error", null, null);
    addOutputLine(`[ERROR] Failed to start process: ${error.message}`);
    reportSpawnFailure((error as NodeJS.ErrnoException).code || "UNKNOWN");
    finishProcessLifecycle(null);
  });

  proc.on("close", (code: number | null, signal: NodeJS.Signals | null) => {
    endBackendSession("process_exit", code, signal);
    addOutputLine(
      `[INFO] Process closed (code=${code}, signal=${signal || "none"})`
    );
    finishProcessLifecycle({ code, signal });
  });
}

export function stopGodsend(): void {
  stopRequested = true;
  restartPending = false;
  clearHomeLockRetry();
  clearCrashRestart();
  const proc = godsendProcess;
  if (!proc) {
    markBackendStopped();
    return;
  }
  const pid = proc.pid;
  appendAppEvent("BACKEND", "stop requested (kill)");
  addOutputLine("[INFO] Stopping process...");
  try {
    proc.kill();
  } catch {}
  const timer = setTimeout(() => {
    if (godsendProcess === proc) {
      appendAppEvent("BACKEND", `backend pid=${pid} still alive after ${STOP_GRACE_MS}ms; forcing tree kill`);
      void forceKillProcessTree(proc, pid);
    }
  }, STOP_GRACE_MS);
  timer.unref?.();
}

/**
 * Stops the backend process and waits until it has exited (or force-kills the
 * process tree after a short grace period) so quitting the app never leaves
 * godsend-backend.exe alive holding `.godsend.lock`.
 */
export async function stopGodsendAndWait(opts?: {
  graceMs?: number;
  killTimeoutMs?: number;
}): Promise<void> {
  const graceMs = opts?.graceMs ?? STOP_GRACE_MS;
  const killTimeoutMs = opts?.killTimeoutMs ?? FORCE_KILL_WAIT_MS;
  stopRequested = true;
  restartPending = false;
  clearHomeLockRetry();
  clearCrashRestart();

  const proc = godsendProcess;
  const exitPromise = activeProcessExitPromise;
  if (!proc) {
    markBackendStopped();
    return;
  }

  const pid = proc.pid;
  appendAppEvent("BACKEND", "stop requested (kill)");
  addOutputLine("[INFO] Stopping process...");
  try {
    proc.kill();
  } catch {}

  await waitWithTimeout(exitPromise, graceMs);
  if (godsendProcess === proc) {
    appendAppEvent("BACKEND", `backend pid=${pid} still alive after ${graceMs}ms; forcing tree kill`);
    await forceKillProcessTree(proc, pid, killTimeoutMs);
    await waitWithTimeout(exitPromise, killTimeoutMs);
  }
}

// Use this from timer callbacks and Electron event handlers. A throw that
// escapes there is a fatal uncaughtException: the user loses the whole app
// instead of just the backend, which is exactly how a missing logs folder
// used to kill startup (docs/bugs/closed/electron-main-falha-na-pasta-de-
// logs-impede-backend-de-subir_2026-09-13T15-59.md).
export function startGodsendSafely(afterCrash = false): void {
  try {
    startGodsend(afterCrash);
  } catch (err: any) {
    markBackendStopped();
    const stack = err?.stack ? String(err.stack) : String(err);
    appendAppEvent("BACKEND", `startGodsend threw: ${stack}`);
    addOutputLine(`[ERROR] Could not start the backend: ${err?.message || err}`);
    reportError(
      "electron-main",
      "backendClient.ts",
      "startGodsendSafely",
      err instanceof Error ? err.message : String(err),
      "",
      [stack],
      false
    );
  }
}

export function restartGodsendIfRunning(): void {
  const proc = godsendProcess;
  if (!proc) return;
  if (restartPending) return;
  stopRequested = false;
  restartPending = true;
  markBackendStarting();
  const pid = proc.pid;
  appendAppEvent("BACKEND", "stop requested (kill)");
  addOutputLine("[INFO] Stopping process...");
  try {
    proc.kill();
    const timer = setTimeout(() => {
      if (godsendProcess === proc && restartPending) {
        appendAppEvent("BACKEND", `backend pid=${pid} still alive during restart; forcing tree kill`);
        void forceKillProcessTree(proc, pid);
      }
    }, FORCE_KILL_WAIT_MS);
    timer.unref?.();
  } catch (err: any) {
    restartPending = false;
    markBackendStopped();
    addOutputLine(`[ERROR] Could not stop backend for restart: ${err?.message || err}`);
  }
}

export interface IALoginResult {
  cookieHeader: string;
  screenname: string;
  email: string;
}

export async function loginInternetArchive(email: string, password: string): Promise<IALoginResult> {
  const trimmed = typeof email === "string" ? email.trim() : "";
  if (!trimmed || typeof password !== "string" || !password) {
    throw new Error("Email and password are required.");
  }

  const body = new URLSearchParams({ email: trimmed, password });
  const res = await fetch(IA_XAUTHN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": IA_LOGIN_UA,
      Accept: "application/json",
    },
    body,
  });

  let j: any;
  try {
    j = await res.json();
  } catch {
    throw new Error(
      `Internet Archive login failed (HTTP ${res.status}, not JSON).`
    );
  }

  if (!j || j.success !== true) {
    let msg = "Login failed.";
    try {
      if (j.values && j.values.reason) msg = j.values.reason;
      else if (j.error) msg = j.error;
    } catch { /* keep default */ }
    if (msg === "account_not_found") msg = "Account not found. Check your email.";
    else if (msg === "account_bad_password") msg = "Incorrect password.";
    throw new Error(msg);
  }

  const cookies = j.values && j.values.cookies;
  const u   = cookies && cookies["logged-in-user"];
  const sig = cookies && cookies["logged-in-sig"];
  if (!u || !sig) {
    throw new Error(
      "Login succeeded but session cookies were missing. Try again or use archive.org in a browser."
    );
  }

  const cookieHeader = [
    normalizeIACookiePair("logged-in-user", u),
    normalizeIACookiePair("logged-in-sig", sig),
  ].join("; ");
  const screenname   = (j.values && j.values.screenname) || "";
  return { cookieHeader, screenname, email: trimmed };
}
