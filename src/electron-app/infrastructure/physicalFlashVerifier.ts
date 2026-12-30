/**
 * Verificação física pós-gravação (sem cache de página do Windows) e normalização de atributos
 * FAT32 dos arquivos e pastas críticos do BadAvatar.
 *
 * Problema que este módulo fecha:
 * 1. Leitura comum no Windows (`fs.createReadStream`) acerta o Page Cache em RAM: num pendrive
 *    falsificado (capacidade adulterada que sobrescreve setores anteriores ao gravar centenas de
 *    MB), com células defeituosas ou porta USB com mau contato, o escritor transacional lia de
 *    volta os bytes limpos da RAM e declarava "Pronto!" com o perfil corrompido na flash real.
 *    Abrir cada arquivo crítico com `FILE_FLAG_NO_BUFFERING` (0x20000000) obriga o Windows a
 *    descarregar páginas pendentes e ler direto da mídia física, fora do cache em RAM.
 * 2. Quando o preparo roda sem formatar sobre um pendrive que já tinha a pasta `Content/` (ou
 *    arquivos) marcada com atributos DOS `Hidden` (+H), `System` (+S) ou `ReadOnly` (+R), o
 *    escritor mantinha esses atributos. Limpá-los nas pastas/arquivos críticos garante entradas
 *    FAT32 limpas e legíveis pelo console.
 *
 * Usa `DefinePInvokeMethod` (emissão IL em memória) em vez de `Add-Type`, evitando invocar
 * `csc.exe`, criar DLLs temporárias ou disparar alertas de antivírus. Roda uma única vez no fim
 * do preparo (nunca em polling) e não exige elevação de administrador.
 */

import { execFile, spawn } from "child_process";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { isBackendListening, isBackendStarting, waitForBackendListening } from "./backendReadiness";
import { isExploitProfilePath } from "./exploitProfile";
import { getGodsendExePath } from "./fileSystem";
import { hashFileSha256 } from "./secureComponentStaging";
import { appendAppEvent } from "./serverLog";
import { powerShellExe } from "./windowsSystemExecutables";
import { getConfiguredServerPort } from "../services/settingsService";

export interface CriticalFileExpectation {
  relativePath: string;
  sizeBytes: number;
  sha256: string;
}

export interface PhysicalReadbackFileFailure {
  path: string;
  reason: "missing" | "size-mismatch" | "hash-mismatch" | "open-failed" | "read-error";
  expectedSize?: number;
  actualSize?: number;
  expectedSha256?: string;
  actualSha256?: string;
  allZeros?: boolean;
  win32Error?: number;
}

export type PhysicalReadbackMethod = "win32-http" | "win32-cli" | "powershell" | "buffered-fallback";

export interface PhysicalReadbackResult {
  ok: boolean;
  bypassedCache: boolean;
  checkedCount: number;
  clearedAttributeCount: number;
  volumeFlushed?: boolean;
  volumeTotalBytes?: number;
  volumeFreeBytes?: number;
  method?: PhysicalReadbackMethod;
  failures: PhysicalReadbackFileFailure[];
  diagnosticError?: string;
}

export interface PhysicalReadbackOptions {
  /** Skip DOS attribute normalization (used by capacity probe on its own temp files). */
  clearAttributes?: boolean;
  /** Skip FlushFileBuffers before readback (when caller already flushed). */
  skipFlush?: boolean;
  /** Override HTTP/CLI/PS timeout in ms (useful for large probe blocks). */
  timeoutMs?: number;
}

const VERIFIER_TIMEOUT_MS = 45_000;
const BACKEND_STARTUP_WAIT_MS = 2_500;

let nativeVerifyCliEnabledOverride: boolean | null = null;

/**
 * Controls whether the one-shot `godsend-backend.exe --verify-windows-usb` CLI
 * is attempted when the Go HTTP backend is not listening. Enabled by default
 * inside Electron; disabled in plain Node unit tests so PowerShell fallback tests
 * remain deterministic and isolated.
 */
export function setNativeVerifyCliEnabledForTests(enabled: boolean | null): void {
  nativeVerifyCliEnabledOverride = enabled;
}

function isNativeVerifyCliEnabled(): boolean {
  return nativeVerifyCliEnabledOverride ?? Boolean(process.versions?.electron);
}

/**
 * Seleciona os arquivos críticos para o console reconhecer o perfil ABadAvatar, disparar o
 * exploit/Aurora e executar o hook de bibliotecas: o perfil do exploit, todo o `BadUpdatePayload/`,
 * `launch.ini`, `Aurora/default.xex`, `UsbdSecPatch.xex`, `lhelper.xex`, o hook Lua e os marcadores.
 */
export function selectCriticalBootFiles<T extends CriticalFileExpectation>(
  entries: readonly T[],
): T[] {
  return entries.filter((entry) => {
    const key = String(entry.relativePath || "").toLowerCase();
    return (
      isExploitProfilePath(entry.relativePath) ||
      key.startsWith("badupdatepayload/") ||
      key === "launch.ini" ||
      key === "aurora/default.xex" ||
      key === "usbdsecpatch.xex" ||
      key === "lhelper.xex" ||
      key === "aurora/user/scripts/content/filters/xboxcompanionready.lua" ||
      /^(?:aurora\/user|\.xbox-downloader)\/ready-to-play-v\d+\.marker$/i.test(key)
    );
  });
}

/**
 * Lista caminhos (diretórios ancestrais + arquivos críticos) cujos atributos DOS Hidden/System/ReadOnly
 * devem estar limpos na raiz FAT32 para o Xbox 360 enumerar `Content/` e o perfil sem bloqueio.
 */
export function collectCriticalAttributePaths(
  driveRoot: string,
  criticalFiles: readonly CriticalFileExpectation[],
): string[] {
  const root = path.resolve(driveRoot);
  const seen = new Set<string>();
  const ordered: string[] = [];
  const push = (fullPath: string) => {
    const norm = process.platform === "win32" ? fullPath.toLowerCase() : fullPath;
    if (!seen.has(norm)) {
      seen.add(norm);
      ordered.push(fullPath);
    }
  };

  for (const file of criticalFiles) {
    const segments = file.relativePath.split("/").filter(Boolean);
    let current = root;
    for (const seg of segments) {
      current = path.join(current, seg);
      push(current);
    }
  }
  return ordered;
}

/**
 * Script PowerShell que normaliza atributos DOS (limpa Hidden/System/ReadOnly) e faz leitura
 * física sem cache (`FILE_FLAG_NO_BUFFERING`) usando buffer alinhado de página (`VirtualAlloc`).
 */
export function buildPhysicalFlashVerifyScript(): string {
  return String.raw`param([Parameter(Mandatory = $true)][string]$SpecPath)
$ErrorActionPreference = 'Stop'

$spec = Get-Content -LiteralPath $SpecPath -Raw -Encoding UTF8 | ConvertFrom-Json

$ab = [AppDomain]::CurrentDomain.DefineDynamicAssembly(
  (New-Object System.Reflection.AssemblyName('GodsendPhysicalFlashIO')),
  [System.Reflection.Emit.AssemblyBuilderAccess]::Run
)
$mb = $ab.DefineDynamicModule('M')
$tb = $mb.DefineType('K32', 'Public,Class')

function Add-Win32PInvoke([string]$name, [type]$ret, [type[]]$paramTypes, [System.Runtime.InteropServices.CharSet]$cs) {
  $m = $tb.DefinePInvokeMethod(
    $name,
    'kernel32.dll',
    'Public,Static',
    [System.Reflection.CallingConventions]::Standard,
    $ret,
    $paramTypes,
    [System.Runtime.InteropServices.CallingConvention]::Winapi,
    $cs
  )
  $m.SetImplementationFlags([System.Reflection.MethodImplAttributes]::PreserveSig)
}

Add-Win32PInvoke 'CreateFileW' ([IntPtr]) @([string],[uint32],[uint32],[IntPtr],[uint32],[uint32],[IntPtr]) ([System.Runtime.InteropServices.CharSet]::Unicode)
Add-Win32PInvoke 'ReadFile' ([bool]) @([IntPtr],[IntPtr],[uint32],[uint32].MakeByRefType(),[IntPtr]) ([System.Runtime.InteropServices.CharSet]::Auto)
Add-Win32PInvoke 'FlushFileBuffers' ([bool]) @([IntPtr]) ([System.Runtime.InteropServices.CharSet]::Auto)
Add-Win32PInvoke 'CloseHandle' ([bool]) @([IntPtr]) ([System.Runtime.InteropServices.CharSet]::Auto)
Add-Win32PInvoke 'VirtualAlloc' ([IntPtr]) @([IntPtr],[UIntPtr],[uint32],[uint32]) ([System.Runtime.InteropServices.CharSet]::Auto)
Add-Win32PInvoke 'VirtualFree' ([bool]) @([IntPtr],[UIntPtr],[uint32]) ([System.Runtime.InteropServices.CharSet]::Auto)
Add-Win32PInvoke 'GetFileAttributesW' ([uint32]) @([string]) ([System.Runtime.InteropServices.CharSet]::Unicode)
Add-Win32PInvoke 'SetFileAttributesW' ([bool]) @([string],[uint32]) ([System.Runtime.InteropServices.CharSet]::Unicode)
$k32 = $tb.CreateType()

$GENERIC_READ = [uint32]2147483648
$GENERIC_WRITE = [uint32]1073741824
$GENERIC_RW = [uint32]3221225472
$FILE_SHARE_RW = [uint32]3
$FILE_SHARE_RWD = [uint32]7
$OPEN_EXISTING = [uint32]3
$FILE_FLAG_BACKUP_SEMANTICS = [uint32]0x02000000
$FILE_FLAG_NO_BUFFERING = [uint32]0x20000000
$INVALID_HANDLE = [IntPtr](-1)
$INVALID_ATTRS = [uint32]4294967295
$ATTR_MASK_CLEAR = [uint32]7   # READONLY (1) | HIDDEN (2) | SYSTEM (4)
$ATTR_NORMAL = [uint32]128

$cleared = 0
foreach ($attrPath in @($spec.clearAttrPaths)) {
  if (-not $attrPath) { continue }
  $a = $k32::GetFileAttributesW([string]$attrPath)
  if ($a -ne $INVALID_ATTRS) {
    $clean = $a -band (-bnot $ATTR_MASK_CLEAR)
    if ($clean -ne $a) {
      if ($clean -eq 0) { $clean = $ATTR_NORMAL }
      if ($k32::SetFileAttributesW([string]$attrPath, $clean)) { $cleared++ }
    }
  }
}

# Descarrega os buffers de cada arquivo critico promovido por rename() e de seus diretorios
# ancestrais + raiz (FILE_FLAG_BACKUP_SEMANTICS, que funciona sem admin e chama FatFlushDirectory +
# FatFlushFat no driver fastfat), alem de tentar FlushFileBuffers no volume inteiro quando elevado.
$volumeFlushed = $false
if (-not $spec.skipFlush) {
  foreach ($item in @($spec.files)) {
    $fp = [string]$item.fullPath
    if (-not $fp -or -not (Test-Path -LiteralPath $fp -PathType Leaf)) { continue }
    $hw = $k32::CreateFileW($fp, $GENERIC_WRITE, $FILE_SHARE_RW, [IntPtr]::Zero, $OPEN_EXISTING, [uint32]0, [IntPtr]::Zero)
    if ($hw -ne $INVALID_HANDLE) {
      try { [void]$k32::FlushFileBuffers($hw) } finally { [void]$k32::CloseHandle($hw) }
    }
  }

  if ($spec.volumeDevicePath) {
    $hVol = $k32::CreateFileW([string]$spec.volumeDevicePath, $GENERIC_RW, $FILE_SHARE_RW, [IntPtr]::Zero, $OPEN_EXISTING, [uint32]0, [IntPtr]::Zero)
    if ($hVol -ne $INVALID_HANDLE) {
      try {
        $volumeFlushed = [bool]$k32::FlushFileBuffers($hVol)
      } finally {
        [void]$k32::CloseHandle($hVol)
      }
    }
  }
  if (-not $volumeFlushed) {
    foreach ($dirPath in @($spec.flushDirPaths)) {
      if (-not $dirPath -or -not (Test-Path -LiteralPath $dirPath -PathType Container)) { continue }
      $hDir = $k32::CreateFileW([string]$dirPath, $GENERIC_WRITE, $FILE_SHARE_RWD, [IntPtr]::Zero, $OPEN_EXISTING, $FILE_FLAG_BACKUP_SEMANTICS, [IntPtr]::Zero)
      if ($hDir -ne $INVALID_HANDLE) {
        try {
          if ($k32::FlushFileBuffers($hDir)) { $volumeFlushed = $true }
        } finally {
          [void]$k32::CloseHandle($hDir)
        }
      }
    }
  }
}

$bufSize = [uint32]65536
$mem = $k32::VirtualAlloc([IntPtr]::Zero, [UIntPtr]::new($bufSize), [uint32]0x3000, [uint32]0x04)
if ($mem -eq [IntPtr]::Zero) {
  throw 'VirtualAlloc falhou ao alocar buffer alinhado para verificacao fisica.'
}
$managed = New-Object byte[] $bufSize
$failures = @()
$checked = 0

try {
  foreach ($item in @($spec.files)) {
    $fp = [string]$item.fullPath
    $rel = [string]$item.relativePath
    $expectedSize = [int64]$item.sizeBytes
    $expectedHash = ([string]$item.sha256).ToLowerInvariant()

    if (-not (Test-Path -LiteralPath $fp -PathType Leaf)) {
      $failures += [pscustomobject]@{
        path = $rel
        reason = 'missing'
        expectedSize = $expectedSize
      }
      continue
    }

    $fi = New-Object System.IO.FileInfo($fp)
    if ($fi.Length -ne $expectedSize) {
      $failures += [pscustomobject]@{
        path = $rel
        reason = 'size-mismatch'
        expectedSize = $expectedSize
        actualSize = [int64]$fi.Length
      }
      continue
    }

    $h = $k32::CreateFileW($fp, $GENERIC_READ, $FILE_SHARE_RW, [IntPtr]::Zero, $OPEN_EXISTING, $FILE_FLAG_NO_BUFFERING, [IntPtr]::Zero)
    if ($h -eq $INVALID_HANDLE) {
      $err = [System.Runtime.InteropServices.Marshal]::GetLastWin32Error()
      $failures += [pscustomobject]@{
        path = $rel
        reason = 'open-failed'
        win32Error = $err
      }
      continue
    }

    try {
      $sha = [System.Security.Cryptography.SHA256]::Create()
      try {
        $readTotal = [int64]0
        $allZeros = $true
        $ioErr = $false
        $lastErr = 0
        while ($true) {
          [uint32]$br = 0
          $ok = $k32::ReadFile($h, $mem, $bufSize, [ref]$br, [IntPtr]::Zero)
          if (-not $ok) {
            $ioErr = $true
            $lastErr = [System.Runtime.InteropServices.Marshal]::GetLastWin32Error()
            break
          }
          if ($br -eq 0) { break }
          [System.Runtime.InteropServices.Marshal]::Copy($mem, $managed, 0, [int]$br)
          if ($allZeros) {
            for ($zi = 0; $zi -lt [int]$br; $zi++) {
              if ($managed[$zi] -ne 0) { $allZeros = $false; break }
            }
          }
          [void]$sha.TransformBlock($managed, 0, [int]$br, $null, 0)
          $readTotal += [int64]$br
          if ([int]$br -lt [int]$bufSize) { break }
        }
        if ($ioErr) {
          $failures += [pscustomobject]@{
            path = $rel
            reason = 'read-error'
            win32Error = $lastErr
          }
        } else {
          [void]$sha.TransformFinalBlock($managed, 0, 0)
          $actualHash = ([BitConverter]::ToString($sha.Hash) -replace '-', '').ToLowerInvariant()
          if ($readTotal -ne $expectedSize) {
            $failures += [pscustomobject]@{
              path = $rel
              reason = 'size-mismatch'
              expectedSize = $expectedSize
              actualSize = $readTotal
            }
          } elseif ($actualHash -ne $expectedHash) {
            $failures += [pscustomobject]@{
              path = $rel
              reason = 'hash-mismatch'
              expectedSha256 = $expectedHash
              actualSha256 = $actualHash
              allZeros = ($allZeros -and ($readTotal -gt 0))
            }
          } else {
            $checked++
          }
        }
      } finally {
        $sha.Dispose()
      }
    } finally {
      [void]$k32::CloseHandle($h)
    }
  }
} finally {
  [void]$k32::VirtualFree($mem, [UIntPtr]::Zero, [uint32]0x8000)
}

[pscustomobject]@{
  ok = ($failures.Count -eq 0)
  checkedCount = $checked
  clearedAttributeCount = $cleared
  volumeFlushed = $volumeFlushed
  failures = $failures
} | ConvertTo-Json -Compress -Depth 4
`;
}

function runVerifierPowerShell(
  ps1Path: string,
  specPath: string,
  timeoutMs = VERIFIER_TIMEOUT_MS,
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      powerShellExe(),
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        ps1Path,
        "-SpecPath",
        specPath,
      ],
      { windowsHide: true },
    );
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error(`Verificação física excedeu o prazo de ${timeoutMs} ms.`));
    }, timeoutMs);
    child.stdout?.on("data", (d) => { stdout += d.toString(); });
    child.stderr?.on("data", (d) => { stderr += d.toString(); });
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

interface NativeGoVerifySpec {
  rootPath: string;
  volumeDevicePath: string;
  clearAttrPaths: string[];
  flushDirPaths: string[];
  skipFlush?: boolean;
  files: Array<{
    relativePath: string;
    fullPath: string;
    sizeBytes: number;
    sha256: string;
  }>;
}

interface NativeGoVerifyResponse {
  ok?: boolean;
  bypassedCache?: boolean;
  checkedCount?: number;
  clearedAttributeCount?: number;
  volumeFlushed?: boolean;
  volumeTotalBytes?: number;
  volumeFreeBytes?: number;
  failures?: PhysicalReadbackFileFailure[];
  error?: string;
}

function parseNativeVerifyResponse(
  parsed: NativeGoVerifyResponse,
  method: "win32-http" | "win32-cli",
): PhysicalReadbackResult | null {
  if (typeof parsed?.ok !== "boolean" || parsed.bypassedCache !== true) {
    return null;
  }
  const failures: PhysicalReadbackFileFailure[] = Array.isArray(parsed.failures)
    ? parsed.failures
    : parsed.failures
      ? [parsed.failures]
      : [];
  return {
    ok: parsed.ok === true && failures.length === 0,
    bypassedCache: true,
    checkedCount: Number(parsed.checkedCount) || 0,
    clearedAttributeCount: Number(parsed.clearedAttributeCount) || 0,
    volumeFlushed: parsed.volumeFlushed === true,
    volumeTotalBytes: Number(parsed.volumeTotalBytes) || undefined,
    volumeFreeBytes: Number(parsed.volumeFreeBytes) || undefined,
    method,
    failures,
  };
}

function runNativeVerifyViaHttp(
  spec: NativeGoVerifySpec,
  timeoutMs: number,
): Promise<PhysicalReadbackResult | null> {
  if (!isBackendListening()) return Promise.resolve(null);
  const port = getConfiguredServerPort();
  const payload = Buffer.from(JSON.stringify(spec), "utf8");
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: PhysicalReadbackResult | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: "/tools/windows-usb-verify",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(payload.length),
        },
      },
      (res) => {
        let body = "";
        res.on("data", (chunk: Buffer) => { body += chunk.toString("utf8"); });
        res.on("end", () => {
          if (res.statusCode !== 200) {
            appendAppEvent("BADAVATAR", `verificacao fisica Win32 via HTTP indisponivel (status ${res.statusCode ?? 0})`);
            finish(null);
            return;
          }
          try {
            const parsed = JSON.parse(body) as NativeGoVerifyResponse;
            finish(parseNativeVerifyResponse(parsed, "win32-http"));
          } catch (err: any) {
            appendAppEvent("BADAVATAR", `verificacao fisica Win32 via HTTP retornou JSON invalido: ${err?.message || String(err)}`);
            finish(null);
          }
        });
        res.on("error", (err) => {
          appendAppEvent("BADAVATAR", `verificacao fisica Win32 via HTTP falhou: ${err.message}`);
          finish(null);
        });
      },
    );
    const timer = setTimeout(() => {
      appendAppEvent("BADAVATAR", `verificacao fisica Win32 via HTTP excedeu ${timeoutMs} ms`);
      req.destroy();
      finish(null);
    }, timeoutMs);
    req.on("error", (err) => {
      appendAppEvent("BADAVATAR", `verificacao fisica Win32 via HTTP indisponivel: ${err.message}`);
      finish(null);
    });
    req.write(payload);
    req.end();
  });
}

async function runNativeVerifyViaGoCli(
  specPath: string,
  timeoutMs: number,
): Promise<PhysicalReadbackResult | null> {
  if (!isNativeVerifyCliEnabled()) return null;
  let exePath = "";
  try {
    exePath = getGodsendExePath();
  } catch {
    return null;
  }
  if (!exePath || !fs.existsSync(exePath)) return null;

  return new Promise<PhysicalReadbackResult | null>((resolve) => {
    let settled = false;
    let stdoutPreview = "";
    const finish = (val: PhysicalReadbackResult | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };
    const child = execFile(
      exePath,
      ["--verify-windows-usb", `--spec=${specPath}`],
      { windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (_error, stdout) => {
        const trimmed = String(stdout || "").trim();
        if (!trimmed) {
          finish(null);
          return;
        }
        try {
          const parsed = JSON.parse(trimmed) as NativeGoVerifyResponse;
          finish(parseNativeVerifyResponse(parsed, "win32-cli"));
        } catch {
          finish(null);
        }
      },
    );
    child.stdout?.on("data", (chunk: Buffer | string) => {
      if (stdoutPreview.length < 512) stdoutPreview += String(chunk);
      if (stdoutPreview.includes("Backend Server v")) {
        try { child.kill(); } catch {}
        appendAppEvent("BADAVATAR", "verificacao fisica Win32 via CLI ignorada: binario sem suporte a --verify-windows-usb");
        finish(null);
      }
    });
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      appendAppEvent("BADAVATAR", `verificacao fisica Win32 via CLI excedeu ${timeoutMs} ms`);
      finish(null);
    }, timeoutMs);
  }).catch((err: any) => {
    // A denied program (EPERM) makes execFile throw instead of calling back. Rejecting here would skip
    // the PowerShell reading and fall back to one that may come from the cache.
    appendAppEvent("BADAVATAR", `verificacao fisica Win32 via CLI indisponivel: ${err?.message || err}`);
    return null;
  });
}

async function verifyBufferedFallback(
  driveRoot: string,
  criticalFiles: readonly CriticalFileExpectation[],
  diagnosticError?: string,
): Promise<PhysicalReadbackResult> {
  const failures: PhysicalReadbackFileFailure[] = [];
  let checkedCount = 0;
  for (const file of criticalFiles) {
    const fullPath = path.join(driveRoot, ...file.relativePath.split("/"));
    try {
      const stat = await fs.promises.lstat(fullPath);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        failures.push({ path: file.relativePath, reason: "missing", expectedSize: file.sizeBytes });
        continue;
      }
      if (stat.size !== file.sizeBytes) {
        failures.push({
          path: file.relativePath,
          reason: "size-mismatch",
          expectedSize: file.sizeBytes,
          actualSize: stat.size,
        });
        continue;
      }
      const actualHash = await hashFileSha256(fullPath);
      if (actualHash !== file.sha256.toLowerCase()) {
        let allZeros = false;
        if (stat.size > 0) {
          try {
            const sampleLen = Math.min(4096, stat.size);
            const fh = await fs.promises.open(fullPath, "r");
            try {
              const sample = Buffer.alloc(sampleLen);
              const { bytesRead } = await fh.read(sample, 0, sampleLen, 0);
              allZeros = bytesRead > 0 && sample.subarray(0, bytesRead).every((b) => b === 0);
            } finally {
              await fh.close();
            }
          } catch {}
        }
        failures.push({
          path: file.relativePath,
          reason: "hash-mismatch",
          expectedSha256: file.sha256.toLowerCase(),
          actualSha256: actualHash,
          ...(allZeros ? { allZeros: true } : {}),
        });
        continue;
      }
      checkedCount++;
    } catch (err: any) {
      failures.push({
        path: file.relativePath,
        reason: err?.code === "ENOENT" ? "missing" : "read-error",
      });
    }
  }
  return {
    ok: failures.length === 0,
    bypassedCache: false,
    checkedCount,
    clearedAttributeCount: 0,
    volumeFlushed: false,
    method: "buffered-fallback",
    failures,
    ...(diagnosticError ? { diagnosticError } : {}),
  };
}

/**
 * Executa a normalização de atributos DOS e a releitura física sem cache (`FILE_FLAG_NO_BUFFERING`)
 * de todos os arquivos críticos de boot/exploit no dispositivo de destino.
 *
 * No Windows, tenta primeiro o backend Go Win32 nativo (HTTP → CLI one-shot), evitando
 * `powershell.exe` e `Reflection.Emit`/AMSI, caindo para o script PowerShell apenas quando
 * o binário Go não está disponível, e para conferência padrão como último recurso.
 */
export async function verifyCriticalFilesPhysicalReadback(
  driveRoot: string,
  criticalFiles: readonly CriticalFileExpectation[],
  options: PhysicalReadbackOptions = {},
): Promise<PhysicalReadbackResult> {
  if (criticalFiles.length === 0) {
    return { ok: true, bypassedCache: false, checkedCount: 0, clearedAttributeCount: 0, failures: [] };
  }
  if (process.platform !== "win32") {
    return verifyBufferedFallback(driveRoot, criticalFiles);
  }

  const timeoutMs = options.timeoutMs ?? VERIFIER_TIMEOUT_MS;
  const clearAttributes = options.clearAttributes !== false;
  const skipFlush = options.skipFlush === true;

  const root = path.resolve(driveRoot);
  const systemLetter = String(process.env.SystemDrive || "C:").trim().slice(0, 1).toUpperCase();
  const driveMatch = String(driveRoot || "").trim().match(/^([A-Za-z]):[\\/]?$/);
  const targetLetter = driveMatch ? driveMatch[1].toUpperCase() : "";
  const volumeDevicePath =
    !skipFlush && targetLetter && targetLetter !== systemLetter ? `\\\\.\\${targetLetter}:` : "";
  const clearAttrPaths = clearAttributes ? collectCriticalAttributePaths(root, criticalFiles) : [];
  const fileFullSet = new Set(
    criticalFiles.map((file) => path.join(root, ...file.relativePath.split("/")).toLowerCase()),
  );
  const allAncestorPaths = collectCriticalAttributePaths(root, criticalFiles);
  const flushDirPaths = skipFlush
    ? []
    : [root, ...allAncestorPaths.filter((p) => !fileFullSet.has(p.toLowerCase()))];
  const spec: NativeGoVerifySpec = {
    rootPath: root,
    volumeDevicePath,
    clearAttrPaths,
    flushDirPaths,
    skipFlush,
    files: criticalFiles.map((file) => ({
      relativePath: file.relativePath,
      fullPath: path.join(root, ...file.relativePath.split("/")),
      sizeBytes: file.sizeBytes,
      sha256: file.sha256.toLowerCase(),
    })),
  };

  // 1. Primary path: Native Go Win32 via HTTP (zero spawn, ~50 ms, works on amd64 & 386).
  if (isBackendStarting()) {
    await waitForBackendListening(BACKEND_STARTUP_WAIT_MS);
  }
  const httpResult = await runNativeVerifyViaHttp(spec, timeoutMs);
  if (httpResult) return httpResult;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godsend-flash-verify-"));
  const ps1Path = path.join(tmpDir, "verify.ps1");
  const specPath = path.join(tmpDir, "spec.json");
  try {
    fs.writeFileSync(specPath, JSON.stringify(spec), "utf8");

    // 2. Secondary path: Native Go Win32 via one-shot CLI (--verify-windows-usb).
    const cliResult = await runNativeVerifyViaGoCli(specPath, timeoutMs);
    if (cliResult) return cliResult;

    // 3. Tertiary fallback: PowerShell FILE_FLAG_NO_BUFFERING script.
    fs.writeFileSync(ps1Path, "\uFEFF" + buildPhysicalFlashVerifyScript(), "utf8");
    const { code, stdout, stderr } = await runVerifierPowerShell(ps1Path, specPath, timeoutMs);
    if (code !== 0 || !stdout.trim()) {
      const reason = (stderr || stdout || `exit ${code}`).trim();
      appendAppEvent("BADAVATAR", `verificacao fisica sem cache indisponivel (${reason}); usando conferencia padrao`);
      return verifyBufferedFallback(driveRoot, criticalFiles, reason);
    }

    const parsed = JSON.parse(stdout.trim());
    const failures: PhysicalReadbackFileFailure[] = Array.isArray(parsed.failures)
      ? parsed.failures
      : parsed.failures
        ? [parsed.failures]
        : [];
    return {
      ok: parsed.ok === true && failures.length === 0,
      bypassedCache: true,
      checkedCount: Number(parsed.checkedCount) || 0,
      clearedAttributeCount: Number(parsed.clearedAttributeCount) || 0,
      volumeFlushed: parsed.volumeFlushed === true,
      method: "powershell",
      failures,
    };
  } catch (err: any) {
    const reason = err?.message || String(err);
    appendAppEvent("BADAVATAR", `verificacao fisica sem cache falhou (${reason}); usando conferencia padrao`);
    return verifyBufferedFallback(driveRoot, criticalFiles, reason);
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* best-effort */
    }
  }
}

/**
 * Formata um resumo técnico das falhas encontradas na verificação física para log/telemetria e erro bruto.
 */
export function formatPhysicalReadbackFailureSummary(
  failures: readonly PhysicalReadbackFileFailure[],
): string {
  return failures
    .slice(0, 5)
    .map((f) => {
      if (f.reason === "hash-mismatch") return `${f.path} (hash físico divergente)`;
      if (f.reason === "size-mismatch") {
        return `${f.path} (tamanho físico ${f.actualSize} != ${f.expectedSize})`;
      }
      if (f.reason === "missing") return `${f.path} (ausente)`;
      if (f.reason === "open-failed") return `${f.path} (abertura física falhou, Win32=${f.win32Error ?? "?"})`;
      return `${f.path} (erro de leitura física, Win32=${f.win32Error ?? "?"})`;
    })
    .join("; ");
}
