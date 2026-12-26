/**
 * IPC handlers for the BadAvatar USB toolbox tool.
 */

import { app, IpcMain } from "electron";
import { resolveFat32FormatExe } from "../infrastructure/fat32Format";
import {
  formatRequiresElevation,
  isBadAvatarPreparationEnabled,
  isRunningAsAdmin,
  listFat32UsbDrives,
  setUsbPreparationActive,
} from "../services/badAvatarUsbService";
import { getWebContentsForPush } from "../app/window";
import { inspectTrustedManifestReadiness } from "../services/preparationReadinessService";
import {
  runTrustedPreparationPreview,
  type PreparationPreviewRequest,
} from "../services/preparationPreviewService";
import {
  inspectFixedPayloadReadiness,
  prepareFixedBadAvatarDevice,
  type FixedPreparationProgress,
  type FixedPreparationRequest,
} from "../services/fixedBadAvatarPreparationService";
import { appendAppEvent } from "../infrastructure/serverLog";
import { reportError, reportErrorWithResult } from "../infrastructure/telemetry";
import { describeWindowsExecutableEnvironment } from "../infrastructure/windowsSystemExecutables";
import {
  formatBadAvatarListErrorForUser,
  formatBadAvatarPrepareErrorForUser,
} from "../infrastructure/badAvatarPrepareError";
import { formatErrorForUser } from "../infrastructure/userFriendlyError";

let previewInProgress = false;
let previewAbortController: AbortController | null = null;
let preparationInProgress = false;
let lastDiagnosticsSentAt = 0;

const DIAGNOSTICS_COOLDOWN_MS = 30_000;

export function register(ipcMain: IpcMain): void {
  ipcMain.handle("tools:badavatar-list-drives", async (_event, options?: { fresh?: boolean }) => {
    try {
      const drives = await listFat32UsbDrives(options?.fresh === true);
      appendAppEvent(
        "usb",
        `lista enviada à interface: ${drives.length} unidade(s); ${drives.map((drive) => `${drive.rootPath}:${drive.safety?.allowed ? "permitida" : "bloqueada"}`).join(", ") || "nenhuma"}`,
      );
      return { ok: true, drives };
    } catch (err: any) {
      // This failure is caught, so it never reaches the uncaughtException /
      // unhandledRejection hooks in bootstrap.ts — the only telemetry sources.
      // That is why the `spawn powershell.exe ENOENT` of v2.12.76 only ever
      // existed as a photo of a screen. Report it explicitly.
      const message = err?.message || String(err);
      const environment = describeWindowsExecutableEnvironment();
      appendAppEvent("usb", `falha ao listar unidades: ${message}`);
      appendAppEvent("usb", `ambiente de execução: ${environment}`);
      reportError(
        "electron-main",
        "badAvatarHandlers.ts",
        "tools:badavatar-list-drives",
        message,
        "",
        [environment],
        false,
      );
      return { ok: false, drives: [], error: formatBadAvatarListErrorForUser(err) };
    }
  });

  ipcMain.handle("tools:badavatar-is-admin", async () => {
    const manifest = inspectTrustedManifestReadiness();
    const writerEnabled = isBadAvatarPreparationEnabled();
    const fixedPayload = inspectFixedPayloadReadiness();
    const previewBlockers = [
      ...(process.platform === "win32"
        ? []
        : ["A prévia segura está disponível somente no Windows nesta fase."]),
      ...(manifest.blocker ? [manifest.blocker] : []),
    ];
    const preparationBlockers = [
      ...(process.platform === "win32" ? [] : ["A preparação está disponível somente no Windows."]),
      ...(fixedPayload.ready ? [] : [fixedPayload.blocker || "O pacote BadAvatar ativo não está disponível."]),
    ];
    return {
      ok: true,
      isAdmin: await isRunningAsAdmin(),
      platform: process.platform,
      formatRequiresElevation: formatRequiresElevation(),
      hasFat32FormatExe: process.platform === "win32" && resolveFat32FormatExe() != null,
      previewEnabled: process.platform === "win32" && manifest.ready && previewBlockers.length === 0,
      previewBlockers,
      preparationEnabled:
        process.platform === "win32" && fixedPayload.ready && preparationBlockers.length === 0,
      preparationBlockers,
      trustedManifest: manifest,
      fixedPayload,
      legacyWriterEnabled: writerEnabled,
    };
  });

  ipcMain.handle("tools:badavatar-prepare", async (_event, request: FixedPreparationRequest) => {
    if (preparationInProgress) {
      return { ok: false, error: "Já existe uma preparação em andamento." };
    }
    preparationInProgress = true;
    setUsbPreparationActive(true, request?.driveRoot);
    const wc = getWebContentsForPush();
    let lastProgress: FixedPreparationProgress | null = null;
    try {
      const result = await prepareFixedBadAvatarDevice(request, (progress) => {
        lastProgress = progress;
        if (wc && !wc.isDestroyed()) wc.send("tools:badavatar-prepare-progress", progress);
      });
      return { ok: true, result };
    } catch (err: any) {
      // Caught failures never reach the bootstrap.ts hooks, so a failed preparation used to
      // exist only on the customer's screen. Report it with the phase it stopped in
      // [[electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28]].
      const message = err?.message || String(err);
      // The callback assignment is invisible to control-flow narrowing (it would read as `null`).
      const phase = lastProgress as FixedPreparationProgress | null;
      const context =
        `modo=${request?.isRghOnly ? "rgh" : "badavatar"}; formatar=${request?.formatDrive === true}; ` +
        `unidade=${request?.driveRoot}; fase=` +
        (phase
          ? `${phase.status} (${phase.percent}%${phase.detail ? `, ${phase.detail}` : ""})`
          : "antes do primeiro progresso");
      appendAppEvent("BADAVATAR", `falha no preparo: ${context}; ${message}`);
      reportError(
        "electron-main",
        "badAvatarHandlers.ts",
        "tools:badavatar-prepare",
        message,
        "",
        err?.stack ? [context, err.stack] : [context],
        false,
      );
      return {
        ok: false,
        error: formatBadAvatarPrepareErrorForUser(err, request?.driveRoot),
      };
    } finally {
      preparationInProgress = false;
      setUsbPreparationActive(false);
    }
  });

  ipcMain.handle("tools:badavatar-preview", async (_event, request: PreparationPreviewRequest) => {
    if (previewInProgress) {
      return { ok: false, error: "Já existe uma prévia em andamento." };
    }
    previewInProgress = true;
    previewAbortController = new AbortController();
    const wc = getWebContentsForPush();
    try {
      const report = await runTrustedPreparationPreview(
        request,
        app.getPath("userData"),
        (progress) => {
          if (wc && !wc.isDestroyed()) wc.send("tools:badavatar-preview-progress", progress);
        },
        previewAbortController.signal,
      );
      return { ok: true, report };
    } catch (err: any) {
      if (previewAbortController?.signal.aborted || err?.name === "AbortError") {
        return {
          ok: false,
          cancelled: true,
          error: "Prévia cancelada; nenhum arquivo foi gravado no dispositivo.",
        };
      }
      const raw = err?.message || String(err);
      appendAppEvent("BADAVATAR", `falha na prévia: ${raw}`);
      return { ok: false, error: formatErrorForUser(err, { area: "drive-maintenance", driveRoot: request?.driveRoot }) };
    } finally {
      previewInProgress = false;
      previewAbortController = null;
    }
  });

  ipcMain.handle("tools:badavatar-preview-cancel", async () => {
    if (!previewInProgress || !previewAbortController) {
      return { ok: false, error: "Não existe prévia em andamento." };
    }
    previewAbortController.abort();
    return { ok: true };
  });

  ipcMain.handle(
    "tools:send-support-diagnostics",
    async (
      _event,
      payload?: { area?: string; driveRoot?: string; summary?: string },
    ) => {
      const now = Date.now();
      if (now - lastDiagnosticsSentAt < DIAGNOSTICS_COOLDOWN_MS) {
        const waitSec = Math.max(1, Math.ceil((DIAGNOSTICS_COOLDOWN_MS - (now - lastDiagnosticsSentAt)) / 1000));
        return {
          ok: false,
          error: `Você acabou de enviar um diagnóstico. Aguarde ${waitSec} segundo(s) antes de enviar novamente.`,
        };
      }
      const area = String(payload?.area || "badavatar-usb").slice(0, 60);
      const driveMatch = String(payload?.driveRoot || "").trim().match(/^([A-Za-z]):/);
      const driveLetter = driveMatch ? `${driveMatch[1].toUpperCase()}:` : "nenhuma";
      const summary = String(payload?.summary || "").trim().slice(0, 400);
      const envDiag = typeof describeWindowsExecutableEnvironment === "function"
        ? describeWindowsExecutableEnvironment()
        : "";
      const contextLine = [
        `area=${area}`,
        `unidade=${driveLetter}`,
        `arch=${process.arch}`,
        summary ? `resumo=${summary}` : "",
        envDiag ? `env=${envDiag}` : "",
      ].filter(Boolean).join("; ");

      appendAppEvent("DIAGNOSTICS", `envio manual solicitado pelo usuario: ${contextLine}`);
      const msg = `Diagnóstico enviado pelo usuário (${area}, unidade=${driveLetter}, arch=${process.arch})`;
      let delivered = false;
      try {
        if (typeof reportErrorWithResult === "function") {
          delivered = await reportErrorWithResult(
            "support-diagnostics",
            "badAvatarHandlers.ts",
            "tools:send-support-diagnostics",
            msg,
            "",
            [contextLine],
            { timeoutMs: 12_000, allowGetFallback: false, skipSessionDedup: true },
          );
        } else {
          reportError(
            "support-diagnostics",
            "badAvatarHandlers.ts",
            "tools:send-support-diagnostics",
            msg,
            "",
            [contextLine],
            false,
          );
          delivered = true;
        }
      } catch (err: any) {
        appendAppEvent("DIAGNOSTICS", `falha ao enviar diagnostico manual: ${err?.message || String(err)}`);
        delivered = false;
      }

      if (!delivered) {
        return {
          ok: false,
          error:
            "Não foi possível enviar o diagnóstico agora (sem internet ou envio de relatórios desativado em Configurações). Tente novamente com internet conectada.",
        };
      }
      lastDiagnosticsSentAt = Date.now();
      return {
        ok: true,
        message:
          "Diagnóstico enviado ao suporte com sucesso! Pode avisar no WhatsApp que acabou de enviar.",
      };
    },
  );

}
