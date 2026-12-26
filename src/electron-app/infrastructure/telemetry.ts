import os from "os";
import fs from "fs";
import { app } from "electron";
import {
  getConfiguredErrorReporting,
  getConfiguredErrorReportingEndpoint,
  getOrCreateInstallId,
} from "../services/settingsService";
import { getLogInfo, getAppVersion } from "./serverLog";

const DEFAULT_ENDPOINT = "https://digitalstoregames.pythonanywhere.com/logErr";
const MAX_MESSAGE_CHARS = 4000;
const MAX_LOG_BYTES = 256 * 1024;
const TIMEOUT_MS = 5000;

const seenErrors = new Set<string>();

export interface TelemetryPayload {
  project: string;
  file: string;
  method: string;
  message: string;
  user_agent: string;
  platform: string;
  screen: string;
  page_url: string;
  logs: string[];
}

export interface SendTelemetryOptions {
  /** Timeout per HTTP attempt in milliseconds (defaults to 5000). */
  timeoutMs?: number;
  /** Whether to fall back to GET without logs when POST fails (defaults to true). */
  allowGetFallback?: boolean;
}

export interface ReportErrorOptions extends SendTelemetryOptions {
  /** Skip in-memory `component|message` deduplication when the caller manages its own persistence. */
  skipSessionDedup?: boolean;
}

/**
 * Reads the tail of the current session log file up to MAX_LOG_BYTES.
 */
function readLogTail(): string {
  try {
    const { currentLogFile } = getLogInfo();
    if (fs.existsSync(currentLogFile)) {
      const stats = fs.statSync(currentLogFile);
      const start = Math.max(0, stats.size - MAX_LOG_BYTES);
      const length = stats.size - start;

      const fd = fs.openSync(currentLogFile, "r");
      const buffer = Buffer.alloc(length);
      fs.readSync(fd, buffer, 0, length, start);
      fs.closeSync(fd);

      return buffer.toString("utf8");
    }
  } catch (err) {
    console.error("[Telemetry] Failed to read log tail:", err);
  }
  return "";
}

/**
 * Formats a string to stay under the MAX_LOG_BYTES tail limit.
 */
function capLog(log: string): string {
  if (!log) return "";
  if (log.length > MAX_LOG_BYTES) {
    return log.slice(log.length - MAX_LOG_BYTES);
  }
  return log;
}

function buildPayload(
  component: string,
  file: string,
  method: string,
  message: string,
  pageUrl = "",
  extraLogs: string[] = []
): TelemetryPayload {
  let msg = message || "";
  if (msg.length > MAX_MESSAGE_CHARS) {
    msg = msg.slice(0, MAX_MESSAGE_CHARS);
  }

  const logs: string[] = [];
  const logTail = readLogTail();
  if (logTail) logs.push(logTail);

  for (const log of extraLogs) {
    if (logs.length >= 20) break;
    logs.push(capLog(log));
  }

  const appVersion = getAppVersion();
  const platform = `${process.platform}/${process.arch}/${os.release()}`;
  let screen = "";
  try {
    if (typeof getOrCreateInstallId === "function") {
      const installId = getOrCreateInstallId();
      if (installId) screen = `install:${installId}`;
    }
  } catch {
    // Non-fatal: keep screen empty if settingsService is unavailable.
  }

  return {
    project: `xbox-360-companion/${component}`,
    file: file || "unknown",
    method: method || "unknown",
    message: msg,
    user_agent: `ElectronApp v${appVersion}`,
    platform,
    screen,
    page_url: pageUrl || "",
    logs,
  };
}

/**
 * Sends a telemetry payload to the endpoint using POST, optionally falling back to GET on failure.
 * Returns true only when the server accepted the request (HTTP 2xx).
 */
async function send(payload: TelemetryPayload, options: SendTelemetryOptions = {}): Promise<boolean> {
  const customEndpoint = getConfiguredErrorReportingEndpoint();
  const endpoint = customEndpoint || DEFAULT_ENDPOINT;
  const timeoutMs =
    typeof options.timeoutMs === "number" && options.timeoutMs > 0 ? options.timeoutMs : TIMEOUT_MS;
  const allowGetFallback = options.allowGetFallback !== false;

  // Try POST
  {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (res.ok) {
        console.log(`[Telemetry] Error reported successfully via POST to ${endpoint}`);
        return true;
      }
      if (allowGetFallback) {
        console.warn(`[Telemetry] POST returned status ${res.status}, trying GET fallback`);
      } else {
        console.warn(`[Telemetry] POST returned status ${res.status} (GET fallback disabled to preserve logs)`);
        return false;
      }
    } catch (err: any) {
      if (allowGetFallback) {
        console.warn("[Telemetry] POST failed, trying GET fallback:", err.message || String(err));
      } else {
        console.warn("[Telemetry] POST failed (GET fallback disabled to preserve logs):", err.message || String(err));
        return false;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  // Fallback GET (no logs)
  {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const u = new URL(endpoint);
      u.searchParams.set("project", payload.project);
      u.searchParams.set("file", payload.file);
      u.searchParams.set("method", payload.method);
      u.searchParams.set("message", payload.message);
      u.searchParams.set("user_agent", payload.user_agent);
      u.searchParams.set("platform", payload.platform);
      u.searchParams.set("screen", payload.screen);
      u.searchParams.set("page_url", payload.page_url);

      const res = await fetch(u.toString(), {
        method: "GET",
        signal: controller.signal,
      });

      if (res.ok) {
        console.log("[Telemetry] Error reported successfully via GET fallback");
        return true;
      }
      console.error(`[Telemetry] GET fallback returned status ${res.status}`);
      return false;
    } catch (err: any) {
      console.error("[Telemetry] GET fallback failed:", err.message || String(err));
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Report an error and resolve with whether the server accepted it (HTTP 2xx).
 * Never throws. Releases the in-memory dedup key when delivery fails so callers
 * (such as connected-device crashlog uploads) can safely retry once connectivity returns.
 */
export async function reportErrorWithResult(
  component: string,
  file: string,
  method: string,
  message: string,
  pageUrl = "",
  extraLogs: string[] = [],
  options: ReportErrorOptions = {}
): Promise<boolean> {
  const dedupKey = `${component}|${message}`;
  const trackDedup = options.skipSessionDedup !== true;
  try {
    const enabled = getConfiguredErrorReporting();
    if (!enabled) return false;

    if (trackDedup) {
      if (seenErrors.has(dedupKey)) return false;
      seenErrors.add(dedupKey);
    }

    const payload = buildPayload(component, file, method, message, pageUrl, extraLogs);
    const delivered = await send(payload, options);
    if (!delivered && trackDedup) {
      seenErrors.delete(dedupKey);
    }
    return delivered;
  } catch (err) {
    if (trackDedup) {
      seenErrors.delete(dedupKey);
    }
    console.error("[Telemetry] Error reporting failed in wrapper:", err);
    return false;
  }
}

/**
 * Report an error to the telemetry endpoint.
 * This function is fully safe and will never throw or block the main thread.
 */
export function reportError(
  component: string,
  file: string,
  method: string,
  message: string,
  pageUrl = "",
  extraLogs: string[] = [],
  terminal = false
): void {
  try {
    const enabled = getConfiguredErrorReporting();
    if (!enabled) return;

    const dedupKey = `${component}|${message}`;
    if (seenErrors.has(dedupKey)) return;
    seenErrors.add(dedupKey);

    const payload = buildPayload(component, file, method, message, pageUrl, extraLogs);

    if (terminal) {
      // For terminal errors (e.g. uncaughtExceptions), we fire immediately
      // to give the network operation a chance to run before exiting.
      send(payload).catch((e) => console.error("[Telemetry] Terminal send failed:", e));
    } else {
      // Standard async fire-and-forget
      setTimeout(() => {
        send(payload).catch((e) => console.error("[Telemetry] Async send failed:", e));
      }, 0);
    }
  } catch (err) {
    console.error("[Telemetry] Error reporting failed in wrapper:", err);
  }
}
