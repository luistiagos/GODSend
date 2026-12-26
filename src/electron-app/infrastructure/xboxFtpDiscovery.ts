/**
 * Shared FTP discovery, banner classification, failure diagnosis, and
 * layman-friendly Portuguese messages for Xbox 360 network connection flows.
 *
 * Kept free of Node/Electron and sibling relative imports so CommonJS (`tsc`),
 * `renderer:typecheck`, and Vite production builds all resolve it cleanly.
 */

export type FtpHostClassification = "xbox" | "unknown" | "non-xbox";

export interface FtpScanCandidate {
  ip: string;
  banner: string;
  classification: FtpHostClassification;
}

export interface FtpScanResponse {
  ok: boolean;
  hosts?: string[];
  ignoredHosts?: string[];
  candidates?: FtpScanCandidate[];
  error?: string;
}

export type FtpTestFailureReason =
  | "dial"
  | "login"
  | "not_xbox"
  | "list_failed"
  | "backend"
  | "missing_ip"
  | "invalid_ip";

export interface FtpTestResponse {
  ok: boolean;
  reason?: FtpTestFailureReason;
  isXbox?: boolean;
  listFailed?: boolean;
  drives?: string[];
  error?: string;
}

export interface RawBackendFtpTestResult {
  ok?: boolean;
  state?: string;
  message?: string;
  failureStage?: string;
  error?: string;
  isXbox?: boolean;
  listError?: string;
  drives?: string[];
  log?: string[];
}

export const MISSING_XBOX_IP_MESSAGE =
  "O endereço do seu Xbox 360 ainda não foi configurado. Vá em “Configurações”, informe o IP do videogame e tente novamente.";

const XBOX_BANNER_PATTERN =
  /\b(?:aurora(?:ftp)?|freestyle(?:\s*dash)?|fsd\d*|xbox\s*360|xbox|xex\s*menu|xexmenu|xexloader|ftpdll|minftpd|dashlaunch|rgloader|xenon)\b|\bphoenix\b.*\b(?:ftp|aurora|xbox)\b/i;

const NON_XBOX_BANNER_PATTERN =
  /\b(?:vsftpd|proftpd|pure-ftpd|pureftpd|filezilla|microsoft\s+ftp|android\s+ftp|iis|serv-u|cerberus|wing\s+ftp|crushftp|gene6|warftpd|wu-ftpd|bftpd|pyftpdlib|sftp|openssh|dropbear|mikrotik|routeros|synology|qnap|asustor|truenas|freenas|openwrt|dd-wrt|tp-link|tplink|d-link|dlink|netgear|asus|huawei|zte|intelbras|fritz!?box|ubiquiti|cisco|linksys|tenda|mercusys|multilaser|brother|canon|epson|xerox|ricoh|lexmark|kyocera|laserjet|deskjet|officejet|samsung|hikvision|dahua|axis|webcam|printer|router|nas)\b/i;

/**
 * Classifies an FTP port-21 greeting banner into:
 * - "xbox": banner clearly identifies an Xbox 360 dashboard FTP server (Aurora, FSD, XeXMenu, etc.)
 * - "non-xbox": no valid FTP 220 greeting or banner identifies another daemon/device (router, NAS, PC, printer)
 * - "unknown": valid generic 220 FTP greeting that needs login + root-drive verification
 */
export function classifyFtpBanner(banner: string): FtpHostClassification {
  const line = String(banner || "").trim();
  if (!line) return "non-xbox";

  const is220 = /^220(?:[\s-]|$)/.test(line);
  const is421 = /^421(?:[\s-]|$)/.test(line);
  if (!is220 && !is421) {
    return "non-xbox";
  }

  if (XBOX_BANNER_PATTERN.test(line)) {
    return "xbox";
  }

  if (is421 || NON_XBOX_BANNER_PATTERN.test(line)) {
    return "non-xbox";
  }

  return "unknown";
}

const CLASSIFICATION_RANK: Record<FtpHostClassification, number> = {
  xbox: 0,
  unknown: 1,
  "non-xbox": 2,
};

export function sortFtpScanCandidates(candidates: FtpScanCandidate[]): FtpScanCandidate[] {
  return [...candidates].sort(
    (a, b) => CLASSIFICATION_RANK[a.classification] - CLASSIFICATION_RANK[b.classification],
  );
}

/**
 * Normalizes a user-supplied Xbox 360 FTP host (stripping optional ftp://
 * prefix, trailing slash, and default :21 port) and rejects malformed inputs
 * (wrong port, out-of-range IPv4 octets, commas, spaces) before dialing.
 */
export interface NormalizedXboxFtpHost {
  ok: boolean;
  host?: string;
  reason?: "missing_ip" | "invalid_ip";
}

export function normalizeXboxFtpHost(raw: string): NormalizedXboxFtpHost {
  let host = String(raw || "").trim();
  if (!host) return { ok: false, reason: "missing_ip" };

  host = host.replace(/^(?:ftp|https?):\/\//i, "").replace(/\/+$/, "");
  if (host.endsWith(":21")) {
    host = host.slice(0, -3);
  }
  if (!host || /[\s,/:]/.test(host)) {
    return { ok: false, reason: "invalid_ip" };
  }

  // Purely numeric-and-dots input must be a valid IPv4 address (4 octets 0..255).
  if (/^[0-9.]+$/.test(host)) {
    const parts = host.split(".");
    if (parts.length !== 4) return { ok: false, reason: "invalid_ip" };
    for (const part of parts) {
      if (!/^\d{1,3}$/.test(part)) return { ok: false, reason: "invalid_ip" };
      const num = Number(part);
      if (num < 0 || num > 255) return { ok: false, reason: "invalid_ip" };
    }
    return { ok: true, host };
  }

  // Otherwise allow standard LAN hostnames (e.g. localhost, xbox360.local).
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/.test(host)) {
    return { ok: false, reason: "invalid_ip" };
  }
  return { ok: true, host };
}

/**
 * Replaces IPv4 addresses (and the explicit xboxIp, if provided) with "<ip>"
 * so telemetry events never leak user LAN addresses and deduplicate cleanly.
 */
export function scrubIpAddresses(text: string, xboxIp?: string): string {
  let out = String(text || "");
  if (xboxIp && xboxIp.trim()) {
    out = out.split(xboxIp.trim()).join("<ip>");
  }
  out = out.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "<ip>");
  return out.trim();
}

/**
 * Prepares `/ftp/test` log lines for remote telemetry:
 * - keeps only `[TEST]` diagnostic lines (never sends root `DIR`/`FILE` names
 *   from a user's router/NAS/PC FTP server);
 * - scrubs IPv4 addresses and `xboxIp` to `<ip>`;
 * - masks non-default FTP usernames to `<user>`.
 */
export function sanitizeFtpTestLogForTelemetry(
  logLines: string[],
  xboxIp?: string,
  ftpUser?: string,
): string {
  if (!Array.isArray(logLines) || logLines.length === 0) return "";
  const customUser =
    typeof ftpUser === "string" && ftpUser.trim() && ftpUser.trim().toLowerCase() !== "xboxftp"
      ? ftpUser.trim()
      : "";

  const diagnostic = logLines
    .map((line) => String(line || "").trim())
    .filter((line) => line.startsWith("[TEST]"))
    .slice(-6)
    .map((line) => {
      let clean = scrubIpAddresses(line, xboxIp);
      clean = clean.replace(
        /(\[TEST\]\s+Connecting to\s+[^\s]+\s+as\s+)(.+?)(\.\.\.|$)/i,
        (_m, prefix: string, user: string, suffix: string) =>
          user.trim().toLowerCase() === "xboxftp" ? `${prefix}xboxftp${suffix}` : `${prefix}<user>${suffix}`,
      );
      if (customUser && customUser.length >= 3) {
        clean = clean.split(customUser).join("<user>");
      }
      return clean;
    });

  return diagnostic.join("\n");
}

/**
 * Extracts the true failure stage ("dial" | "login" | "not_xbox") and raw technical
 * detail from a `/ftp/test` response, supporting both explicit `failureStage` and
 * legacy `log`-only payloads.
 */
export function inferFtpTestFailure(result: RawBackendFtpTestResult): {
  reason: FtpTestFailureReason;
  rawDetail: string;
} {
  const stage = typeof result?.failureStage === "string" ? result.failureStage.trim().toLowerCase() : "";
  const explicitError = typeof result?.error === "string" ? result.error.trim() : "";
  const explicitMessage = typeof result?.message === "string" ? result.message.trim() : "";
  const detailFallback = explicitError || explicitMessage;
  const hasLog = Array.isArray(result?.log);
  const logLines = hasLog ? result.log!.map((l) => String(l || "")) : [];

  let logLoginDetail = "";
  let logDialDetail = "";
  let logNotXboxDetail = "";

  for (const line of logLines) {
    const loginMatch = line.match(/\[TEST\]\s+Login FAILED:\s*(.+)/i);
    if (loginMatch) {
      logLoginDetail = loginMatch[1].trim();
      continue;
    }
    if (/\[TEST\]\s+Not an Xbox 360/i.test(line)) {
      logNotXboxDetail = line.trim();
      continue;
    }
    const dialMatch = line.match(/\[TEST\]\s+FAILED:\s*(.+)/i);
    if (dialMatch) {
      logDialDetail = dialMatch[1].trim();
    }
  }

  if (stage === "login") {
    return { reason: "login", rawDetail: detailFallback || logLoginDetail || "FTP login failed" };
  }
  if (stage === "not_xbox") {
    return {
      reason: "not_xbox",
      rawDetail: detailFallback || logNotXboxDetail || "FTP root listing has no Xbox 360 drives",
    };
  }
  if (stage === "dial") {
    return { reason: "dial", rawDetail: detailFallback || logDialDetail || "FTP dial failed" };
  }

  if (logLoginDetail) {
    return { reason: "login", rawDetail: detailFallback || logLoginDetail };
  }
  if (logNotXboxDetail) {
    return { reason: "not_xbox", rawDetail: detailFallback || logNotXboxDetail };
  }
  if (logDialDetail) {
    return { reason: "dial", rawDetail: detailFallback || logDialDetail };
  }

  // Backend HTTP error payload (e.g. Go jsonError { state: "Error", message: "..." }
  // or non-JSON { error: "..." }) rather than a Manager.Test TestResult.
  if (!hasLog && (result?.state === "Error" || detailFallback)) {
    return { reason: "backend", rawDetail: detailFallback || "backend HTTP error" };
  }

  if (detailFallback) {
    if (/530|authentication|login incorrect|login failed|credenciais|password/i.test(detailFallback)) {
      return { reason: "login", rawDetail: detailFallback };
    }
    if (/not.?xbox|no xbox 360 drives/i.test(detailFallback)) {
      return { reason: "not_xbox", rawDetail: detailFallback };
    }
    return { reason: "dial", rawDetail: detailFallback };
  }

  const tail = logLines.slice(-2).join(" | ").trim();
  return { reason: "dial", rawDetail: tail || "FTP test failed without detail" };
}

export const BACKEND_UNAVAILABLE_FTP_MESSAGE =
  "O programa ainda está terminando de iniciar ou demorou para responder. Aguarde alguns segundos e tente novamente. Se o problema continuar, feche e abra o aplicativo novamente.";

export const GENERIC_FTP_CONNECT_MESSAGE =
  "Não foi possível concluir a conexão com o Xbox 360 pela rede. Aperte Back na tela de capas da Aurora para conferir o IP Address, veja se o console está na mesma rede do computador e tente novamente.";

/**
 * Translates an `xbox:ftp-test` failure reason into a clear layman-friendly
 * Portuguese message with concrete Aurora instructions (Back -> IP Address).
 */
export function formatFtpTestErrorForUser(
  reason: FtpTestFailureReason,
  rawDetail?: string,
  formatBackendError?: (raw: string) => string,
): string {
  switch (reason) {
    case "missing_ip":
      return MISSING_XBOX_IP_MESSAGE;
    case "invalid_ip":
      return "O endereço IP digitado não é válido. Na Aurora do console, aperte Back na tela de capas para ver o IP Address (por exemplo, 192.168.1.50) e digite apenas os números separados por ponto.";
    case "login":
      return "O aparelho neste IP recusou o usuário ou a senha do FTP. Na Aurora do console, aperte Back na tela de capas para conferir se o IP Address está certo e verifique se o usuário e a senha do FTP estão como xboxftp / xboxftp (ou iguais aos de “Configurações”).";
    case "not_xbox":
      return "O aparelho neste IP respondeu na rede, mas não é o Xbox 360 com a Aurora aberta. Na Aurora do console, aperte Back na tela de capas para conferir o IP Address correto do videogame e tente novamente.";
    case "list_failed":
      return "Conectamos ao aparelho neste IP, mas não foi possível listar as pastas do Xbox 360. Na Aurora do console, aperte Back na tela de capas para conferir o IP Address e veja se o firewall do Windows não está bloqueando o aplicativo.";
    case "dial":
      return "Não foi possível se conectar ao Xbox 360 neste IP. Na Aurora do console, aperte Back na tela de capas para conferir o IP Address, veja se o Xbox está na mesma rede do computador e confirme se o FTP está ativado na Aurora.";
    case "backend":
      return formatBackendError && rawDetail
        ? formatBackendError(rawDetail)
        : BACKEND_UNAVAILABLE_FTP_MESSAGE;
  }
}

export interface DiscoveryFailureMessageParams {
  ip?: string;
  source: "auto" | "manual";
  reason?: FtpTestFailureReason;
  classification?: FtpHostClassification;
  error?: string;
  ignoredCount?: number;
  usingDefaultCreds?: boolean;
}

/**
 * Formats the exact status message displayed in BrowsePage / HomePage for both
 * automatic discovery and manual IP connection, ensuring the reason matches what
 * actually failed and never blaming credentials on a connection/dial error.
 */
export function formatDiscoveryFailureMessage(params: DiscoveryFailureMessageParams): string {
  const {
    ip,
    source,
    reason,
    classification,
    error,
    ignoredCount = 0,
    usingDefaultCreds = true,
  } = params;

  if (reason === "backend") {
    return error && error.trim() ? error.trim() : BACKEND_UNAVAILABLE_FTP_MESSAGE;
  }

  if (reason === "invalid_ip") {
    return formatFtpTestErrorForUser("invalid_ip");
  }

  const credsLabel = usingDefaultCreds
    ? "o usuário e a senha padrão (xboxftp)"
    : "o usuário e a senha configurados";

  if (source === "manual") {
    const target = ip ? `IP ${ip}` : "endereço informado";
    if (reason === "login") {
      return `O ${target} respondeu, mas recusou ${credsLabel}. Aperte Back na tela de capas da Aurora para conferir se ${ip || "esse endereço"} é mesmo o IP Address do Xbox e verifique usuário e senha do FTP na Aurora (ou em “Configurações”).`;
    }
    if (reason === "not_xbox") {
      return `O ${target} pertence a outro aparelho da rede e não ao Xbox 360. Aperte Back na tela de capas da Aurora para ver o IP Address do videogame e digite o endereço correto.`;
    }
    if (reason === "list_failed") {
      return `Conectamos ao ${target}, mas não foi possível listar as pastas do console (o firewall do Windows pode estar bloqueando a conexão). Aperte Back na tela de capas da Aurora para conferir o IP Address e tente novamente.`;
    }
    if (reason === "dial") {
      return `Não foi possível conectar ao ${target}. Aperte Back na tela de capas da Aurora para conferir o IP Address do videogame, verifique se o Xbox está na mesma rede do computador e se o FTP está ativado na Aurora.`;
    }
    return error && error.trim() ? error.trim() : GENERIC_FTP_CONNECT_MESSAGE;
  }

  // Automatic discovery
  if (!ip) {
    if (ignoredCount > 0) {
      return "Nenhum Xbox 360 foi encontrado na rede (outros aparelhos responderam, mas não são o videogame). Ligue o Xbox com a Aurora aberta, aperte Back na tela de capas para ver o IP Address e digite o IP abaixo.";
    }
    return "Nenhum Xbox 360 foi encontrado na rede. Confira se o videogame está ligado na mesma rede com a Aurora aberta, aperte Back na tela de capas para ver o IP Address e digite o IP abaixo.";
  }

  if (reason === "login") {
    if (classification === "xbox") {
      return `Xbox 360 encontrado no IP ${ip}, mas ele recusou ${credsLabel}. Aperte Back na tela de capas da Aurora para confirmar o IP Address e verifique usuário e senha do FTP na Aurora (ou em “Configurações”).`;
    }
    const accessLabel = usingDefaultCreds ? "o acesso padrão" : "o usuário e a senha configurados";
    return `Encontramos um aparelho no IP ${ip}, mas ele recusou ${accessLabel} e não foi possível confirmar se é o Xbox 360. Aperte Back na tela de capas da Aurora para conferir o IP Address do videogame e digite o IP correto abaixo.`;
  }

  if (reason === "list_failed") {
    return `Encontramos um aparelho no IP ${ip}, mas não foi possível listar as pastas para confirmar se é o Xbox 360 (o firewall do Windows pode estar bloqueando a conexão). Aperte Back na tela de capas da Aurora para conferir o IP Address e digite o IP abaixo.`;
  }

  if (reason === "not_xbox") {
    return `Nenhum Xbox 360 foi encontrado na rede (o aparelho no IP ${ip} não é o videogame). Aperte Back na tela de capas da Aurora para ver o IP Address do Xbox 360 e digite o IP abaixo.`;
  }

  if (reason === "dial") {
    if (classification === "xbox") {
      return `Xbox 360 encontrado no IP ${ip}, mas não foi possível concluir a conexão FTP. Aperte Back na tela de capas da Aurora para conferir o IP Address e veja se o FTP continua ativado na Aurora.`;
    }
    return `Não foi possível conectar ao IP ${ip}. Aperte Back na tela de capas da Aurora para conferir o IP Address do videogame, verifique se o FTP está ativado na Aurora e digite o IP abaixo.`;
  }

  return error && error.trim() ? error.trim() : GENERIC_FTP_CONNECT_MESSAGE;
}

export interface DiscoverySelectionResult {
  ok: boolean;
  ip?: string;
  testRes?: FtpTestResponse;
  state?: "not-found" | "error";
  message?: string;
  reason?: FtpTestFailureReason;
}

/**
 * Evaluates scan candidates in priority order (confirmed Xbox banners first,
 * generic FTP banners second, excluding known non-Xbox hosts), trying each
 * candidate via `testHost` until one succeeds and is confirmed as an Xbox 360.
 */
export async function selectXboxCandidateFromScan(
  scanRes: FtpScanResponse,
  testHost: (ip: string) => Promise<FtpTestResponse>,
  onProgress?: (message: string) => void,
  options?: { usingDefaultCreds?: boolean },
): Promise<DiscoverySelectionResult> {
  const usingDefaultCreds = options?.usingDefaultCreds ?? true;
  if (!scanRes || !scanRes.ok) {
    return {
      ok: false,
      state: "not-found",
      message:
        scanRes?.error && scanRes.error.trim()
          ? scanRes.error.trim()
          : GENERIC_FTP_CONNECT_MESSAGE,
    };
  }

  const ignoredCount = Array.isArray(scanRes.ignoredHosts) ? scanRes.ignoredHosts.length : 0;

  let candidates: FtpScanCandidate[];
  if (Array.isArray(scanRes.candidates) && scanRes.candidates.length > 0) {
    candidates = sortFtpScanCandidates(scanRes.candidates).filter(
      (c) => c.classification !== "non-xbox",
    );
  } else {
    candidates = (scanRes.hosts || []).map((ip) => ({
      ip,
      banner: "",
      classification: "unknown" as FtpHostClassification,
    }));
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      state: "not-found",
      message: formatDiscoveryFailureMessage({ source: "auto", ignoredCount, usingDefaultCreds }),
    };
  }

  interface FailedAttempt {
    candidate: FtpScanCandidate;
    reason: FtpTestFailureReason;
    error?: string;
  }
  const attempts: FailedAttempt[] = [];

  for (const candidate of candidates) {
    onProgress?.(`Verificando possível Xbox 360 em ${candidate.ip}...`);
    const testRes = await testHost(candidate.ip);

    if (testRes && testRes.ok) {
      const confirmedXbox =
        testRes.isXbox === true ||
        candidate.classification === "xbox" ||
        testRes.isXbox === undefined;
      if (confirmedXbox) {
        return { ok: true, ip: candidate.ip, testRes };
      }
      attempts.push({
        candidate,
        reason: testRes.listFailed ? "list_failed" : "not_xbox",
        error: testRes.error,
      });
      continue;
    }

    const reason: FtpTestFailureReason = testRes?.reason || "dial";
    if (reason === "backend") {
      return {
        ok: false,
        state: "error",
        reason: "backend",
        message: formatDiscoveryFailureMessage({
          source: "auto",
          reason: "backend",
          error: testRes?.error,
          usingDefaultCreds,
        }),
      };
    }

    attempts.push({
      candidate,
      reason,
      error: testRes?.error,
    });
  }

  // Pick the most informative failure: confirmed Xbox banner first, then login/list_failed/dial over not_xbox.
  const priority = (a: FailedAttempt): number => {
    const xboxBonus = a.candidate.classification === "xbox" ? 0 : 10;
    const reasonRank =
      a.reason === "login"
        ? 0
        : a.reason === "list_failed"
          ? 1
          : a.reason === "dial"
            ? 2
            : 3;
    return xboxBonus + reasonRank;
  };
  attempts.sort((a, b) => priority(a) - priority(b));
  const primary = attempts[0];

  if (!primary) {
    return {
      ok: false,
      state: "not-found",
      message: formatDiscoveryFailureMessage({ source: "auto", ignoredCount, usingDefaultCreds }),
    };
  }

  // If every candidate turned out to be non-Xbox, avoid singling out a wrong IP as an Xbox.
  if (attempts.every((a) => a.reason === "not_xbox")) {
    return {
      ok: false,
      state: "not-found",
      reason: "not_xbox",
      message: formatDiscoveryFailureMessage({
        ip: attempts.length === 1 ? primary.candidate.ip : undefined,
        source: "auto",
        reason: "not_xbox",
        ignoredCount: ignoredCount + attempts.length,
        usingDefaultCreds,
      }),
    };
  }

  return {
    ok: false,
    state: "not-found",
    reason: primary.reason,
    message: formatDiscoveryFailureMessage({
      ip: primary.candidate.ip,
      source: "auto",
      reason: primary.reason,
      classification: primary.candidate.classification,
      error: primary.error,
      ignoredCount,
      usingDefaultCreds,
    }),
  };
}
