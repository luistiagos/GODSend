import { createHash } from "crypto";
import {
  existsSync,
  mkdirSync,
  promises as fsPromises,
  rmSync,
} from "fs";
import { join, relative } from "path";
import { normalizeDriveRoot } from "../infrastructure/deviceSafetyPolicy";
import {
  verifyCriticalFilesPhysicalReadback,
  type CriticalFileExpectation,
  type PhysicalReadbackOptions,
  type PhysicalReadbackResult,
} from "../infrastructure/physicalFlashVerifier";
import { appendAppEvent } from "../infrastructure/serverLog";
import { formatErrorForUser } from "../infrastructure/userFriendlyError";

export interface ProbeCheckpointResult {
  offsetBytes: number;
  offsetGb: number;
  valid: boolean;
  blockIndex: number;
  error?: string;
}

export interface FakeDriveProbeProgress {
  phase: "init" | "writing" | "verifying" | "cleanup" | "done";
  percent: number;
  currentGb: number;
  totalGb: number;
  status: string;
  detail?: string;
  writeSpeedMBps?: number;
  readSpeedMBps?: number;
}

export interface FakeDriveProbeResult {
  ok: boolean;
  authentic: boolean;
  coverageMode: "partial" | "full";
  bypassedCache: boolean;
  rootPath: string;
  advertisedSizeBytes: number;
  freeBytesAtStart: number;
  testedSizeBytes: number;
  realCapacityEstimateBytes: number;
  wrapAroundDetected: boolean;
  readErrorsDetected: boolean;
  writeSpeedMBps?: number;
  readSpeedMBps?: number;
  slowDriveDetected?: boolean;
  summary: string;
  details: string;
  checkpoints: ProbeCheckpointResult[];
  error?: string;
}

export interface FakeDriveProbeOptions {
  fastMode?: boolean;
  abortSignal?: AbortSignal;
  onProgress?: (progress: FakeDriveProbeProgress) => void;
  /** Internal/test overrides */
  maxTestBytes?: number;
  chunkSizeBytes?: number;
  sentinelSizeBytes?: number;
  safetyMarginBytes?: number;
  readStatfs?: (root: string) => Promise<{ blocks: number; bfree: number; bavail?: number; bsize: number }>;
  verifyNoCache?: (
    root: string,
    files: readonly CriticalFileExpectation[],
    opts?: PhysicalReadbackOptions,
  ) => Promise<PhysicalReadbackResult>;
}

export class ProbeCancelledError extends Error {
  constructor(message = "Teste de capacidade cancelado pelo usuário.") {
    super(message);
    this.name = "ProbeCancelledError";
  }
}

export function isProbeCancelledError(error: unknown): boolean {
  return (
    error instanceof ProbeCancelledError ||
    (error instanceof Error && (error.name === "ProbeCancelledError" || error.name === "AbortError"))
  );
}

const BLOCK_PAYLOAD_SIZE = 2 * 1024 * 1024; // 2 MiB (default sentinel & legacy test block size)
const STREAM_SLICE_SIZE = 4 * 1024 * 1024; // 4 MiB streaming slice (safe on 32-bit Electron)
const FAST_MODE_TARGET_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB real writes
const FAST_MODE_CHUNK_BYTES = 64 * 1024 * 1024; // 64 MiB chunks
const FULL_MODE_CHUNK_BYTES = 256 * 1024 * 1024; // 256 MiB chunks (< 4 GiB FAT32 limit)
const DEFAULT_SAFETY_MARGIN_BYTES = 64 * 1024 * 1024; // 64 MiB safety margin
const ALIGNMENT_BYTES = 64 * 1024; // 64 KiB (multiple of 512 B and 4 KiB sectors)
const MIN_TESTABLE_BYTES = 4 * 1024 * 1024; // 4 MiB minimum
const SLOW_WRITE_THRESHOLD_MBPS = 1.5;

function fillDeterministicPattern(
  buf: Buffer,
  startOffset: number,
  seed: number,
): number {
  let state = seed >>> 0;
  for (let i = startOffset; i <= buf.length - 4; i += 4) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    buf.writeUInt32LE(state, i);
  }
  return state;
}

/**
 * Generates a deterministic pseudo-random test block with a header and payload.
 */
export function generateProbeBlock(
  blockIndex: number,
  offsetBytes: number,
  salt: string,
  sizeBytes = BLOCK_PAYLOAD_SIZE,
): { buffer: Buffer; hash: string } {
  const buf = Buffer.alloc(sizeBytes);
  const header = `GODSEND_PROBE_V2|IDX:${blockIndex}|OFF:${offsetBytes}|SALT:${salt}|ENDHDR\n`;
  buf.write(header, 0, "utf8");
  const seed = (blockIndex * 1664525 + 1013904223 + (offsetBytes & 0xffffffff)) >>> 0;
  fillDeterministicPattern(buf, header.length, seed);
  const hash = createHash("sha256").update(buf).digest("hex");
  return { buffer: buf, hash };
}

/**
 * Validates a read buffer against the expected hash and block index.
 */
export function verifyProbeBlock(
  buffer: Buffer,
  expectedHash: string,
  _expectedIndex: number,
  expectedSizeBytes = BLOCK_PAYLOAD_SIZE,
): { valid: boolean; error?: string } {
  if (buffer.length !== expectedSizeBytes) {
    return {
      valid: false,
      error: `Tamanho do bloco incorreto: esperado ${expectedSizeBytes}, recebido ${buffer.length}`,
    };
  }
  const actualHash = createHash("sha256").update(buffer).digest("hex");
  if (actualHash !== expectedHash) {
    let allZeros = true;
    for (let i = 0; i < Math.min(1024, buffer.length); i++) {
      if (buffer[i] !== 0) {
        allZeros = false;
        break;
      }
    }
    if (allZeros) {
      return {
        valid: false,
        error: "O bloco retornou preenchido com zeros (leitura vazia do controlador de memória)",
      };
    }
    return {
      valid: false,
      error: "Dados corrompidos ou sobrescritos (hash SHA-256 não confere)",
    };
  }
  return { valid: true };
}

/**
 * Streams a deterministic pseudo-random file of arbitrary size using small 4 MiB
 * slices (safe on 32-bit Electron), computes SHA-256 on the fly, and calls fsync.
 */
async function writeStreamingProbeChunk(
  filePath: string,
  blockIndex: number,
  offsetBytes: number,
  salt: string,
  sizeBytes: number,
  signal?: AbortSignal,
): Promise<{ sizeBytes: number; sha256: string }> {
  const hasher = createHash("sha256");
  const sliceLen = Math.min(STREAM_SLICE_SIZE, sizeBytes);
  const slice = Buffer.alloc(sliceLen);
  const header = `GODSEND_PROBE_V2|IDX:${blockIndex}|OFF:${offsetBytes}|SALT:${salt}|ENDHDR\n`;
  let state = (blockIndex * 1664525 + 1013904223 + (offsetBytes & 0xffffffff)) >>> 0;

  const handle = await fsPromises.open(filePath, "w");
  try {
    let written = 0;
    let firstSlice = true;
    while (written < sizeBytes) {
      if (signal?.aborted) {
        throw new ProbeCancelledError();
      }
      const remaining = sizeBytes - written;
      const toWrite = Math.min(sliceLen, remaining);
      const view = toWrite === sliceLen ? slice : slice.subarray(0, toWrite);
      let startOff = 0;
      if (firstSlice) {
        view.fill(0, 0, Math.min(header.length, toWrite));
        view.write(header, 0, "utf8");
        startOff = header.length;
        firstSlice = false;
      }
      state = fillDeterministicPattern(view, startOff, state);
      hasher.update(view);
      let slicePos = 0;
      while (slicePos < toWrite) {
        const { bytesWritten } = await handle.write(view, slicePos, toWrite - slicePos, written + slicePos);
        if (bytesWritten <= 0) {
          throw new Error("Escrita interrompida: o dispositivo não aceitou mais bytes.");
        }
        slicePos += bytesWritten;
      }
      written += toWrite;
    }
    await handle.sync();
  } finally {
    await handle.close();
  }

  return { sizeBytes, sha256: hasher.digest("hex") };
}

function formatGbText(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const gb = bytes / (1024 ** 3);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = Math.max(1, Math.round(bytes / (1024 ** 2)));
  return `${mb} MB`;
}

function alignDown(bytes: number, alignment: number): number {
  return Math.floor(bytes / alignment) * alignment;
}

function toRelPosix(root: string, fullPath: string): string {
  return relative(root, fullPath).replace(/\\/g, "/");
}

function describeReadbackFailure(result: PhysicalReadbackResult, fallback: string): string {
  const first = result.failures[0];
  if (!first) return fallback;
  if (first.allZeros) {
    return "O bloco retornou preenchido com zeros (leitura vazia do controlador de memória)";
  }
  if (first.reason === "hash-mismatch") {
    return "Dados corrompidos ou sobrescritos (hash SHA-256 não confere)";
  }
  if (first.reason === "size-mismatch") {
    return `Tamanho físico divergiu (${first.actualSize ?? "?"} != ${first.expectedSize ?? "?"})`;
  }
  if (first.reason === "missing") {
    return "O bloco desapareceu do dispositivo após a gravação";
  }
  return `Falha física de leitura (Win32=${first.win32Error ?? "?"})`;
}

/**
 * Probes a drive for fake capacity and flash authenticity by writing real sequential
 * payloads inside `.xbox-downloader/capacity-probe` (preserving existing user files),
 * continuously checking the sentinel Block 0 with `FILE_FLAG_NO_BUFFERING` to catch
 * ring-buffer wrap-around immediately, and verifying all written blocks without OS
 * RAM Page Cache at the end.
 */
export async function probeFakeDrive(
  rootPath: string,
  options?: FakeDriveProbeOptions,
): Promise<FakeDriveProbeResult> {
  const normalizedRoot = normalizeDriveRoot(rootPath);
  const fastMode = options?.fastMode !== false;
  const signal = options?.abortSignal;
  const onProgress = options?.onProgress;
  const verifyNoCache = options?.verifyNoCache ?? verifyCriticalFilesPhysicalReadback;
  const readStatfs =
    options?.readStatfs ?? (async (root: string) => fsPromises.statfs(root));

  appendAppEvent(
    "usb",
    `Iniciando teste real de autenticidade/capacidade em ${normalizedRoot} (modo=${fastMode ? "essencial-2GB" : "completo"})`,
  );

  onProgress?.({
    phase: "init",
    percent: 0,
    currentGb: 0,
    totalGb: 0,
    status: "Iniciando verificação de autenticidade e espaço livre...",
  });

  const probeDir = join(normalizedRoot, ".xbox-downloader", "capacity-probe");
  try {
    if (existsSync(probeDir)) {
      rmSync(probeDir, { recursive: true, force: true });
    }
    mkdirSync(probeDir, { recursive: true });
  } catch (err: any) {
    appendAppEvent("usb", `Teste de capacidade falhou ao criar pasta em ${normalizedRoot}: ${err.message}`);
    const userMsg = formatErrorForUser(err, { area: "drive-maintenance", driveRoot: normalizedRoot });
    return {
      ok: false,
      authentic: false,
      coverageMode: fastMode ? "partial" : "full",
      bypassedCache: false,
      rootPath: normalizedRoot,
      advertisedSizeBytes: 0,
      freeBytesAtStart: 0,
      testedSizeBytes: 0,
      realCapacityEstimateBytes: 0,
      wrapAroundDetected: false,
      readErrorsDetected: false,
      summary: userMsg,
      details: userMsg,
      checkpoints: [],
      error: userMsg,
    };
  }

  let totalCapacity = 0;
  let freeBytes = 0;
  try {
    const stat = await readStatfs(normalizedRoot);
    totalCapacity = Number(stat.blocks) * Number(stat.bsize);
    const availBlocks = typeof stat.bavail === "number" ? stat.bavail : stat.bfree;
    freeBytes = Number(availBlocks) * Number(stat.bsize);
  } catch (err: any) {
    appendAppEvent("usb", `statfs falhou em ${normalizedRoot}: ${err?.message || String(err)}`);
  }

  const safetyMargin = options?.safetyMarginBytes ?? DEFAULT_SAFETY_MARGIN_BYTES;
  const usableFreeBytes = Math.max(0, freeBytes - safetyMargin);
  const requestedCap =
    options?.maxTestBytes ??
    (fastMode ? FAST_MODE_TARGET_BYTES : usableFreeBytes);
  const targetTestBytes = alignDown(Math.min(usableFreeBytes, requestedCap), ALIGNMENT_BYTES);

  if (targetTestBytes < MIN_TESTABLE_BYTES) {
    try {
      rmSync(probeDir, { recursive: true, force: true });
    } catch {}
    const msg =
      "Não há espaço livre suficiente neste dispositivo para rodar o teste de capacidade com segurança. Libere pelo menos 100 MB (ou use um pendrive vazio) e tente novamente.";
    return {
      ok: false,
      authentic: false,
      coverageMode: fastMode ? "partial" : "full",
      bypassedCache: false,
      rootPath: normalizedRoot,
      advertisedSizeBytes: totalCapacity,
      freeBytesAtStart: freeBytes,
      testedSizeBytes: 0,
      realCapacityEstimateBytes: 0,
      wrapAroundDetected: false,
      readErrorsDetected: false,
      summary: msg,
      details: msg,
      checkpoints: [],
      error: msg,
    };
  }

  const coverageMode: "partial" | "full" =
    !fastMode || targetTestBytes >= usableFreeBytes - 128 * 1024 * 1024 ? "full" : "partial";
  const sentinelSize = Math.min(
    options?.sentinelSizeBytes ?? BLOCK_PAYLOAD_SIZE,
    alignDown(Math.max(ALIGNMENT_BYTES, Math.floor(targetTestBytes / 2)), ALIGNMENT_BYTES),
  );
  const chunkSize = options?.chunkSizeBytes ?? (fastMode ? FAST_MODE_CHUNK_BYTES : FULL_MODE_CHUNK_BYTES);
  const salt = Date.now().toString(16);
  const targetGb = Number((targetTestBytes / (1024 ** 3)).toFixed(2));
  const totalGb = Number(((totalCapacity || freeBytes) / (1024 ** 3)).toFixed(1));

  const checkpoints: ProbeCheckpointResult[] = [];
  const writtenChunks: Array<{
    index: number;
    path: string;
    expectation: CriticalFileExpectation;
    endOffsetBytes: number;
  }> = [];

  let wrapAroundDetected = false;
  let readErrorsDetected = false;
  let bypassedCache = true;
  let maxValidBytes = 0;
  let totalWrittenBytes = 0;
  let totalReadBytes = 0;
  let writeElapsedMs = 0;
  let readElapsedMs = 0;
  let firstFailureMessage = "";

  try {
    // 1. Write Block 0 (Sentinel) first and verify immediately without cache.
    const block0Path = join(probeDir, "block_000.chk");
    const w0Start = Date.now();
    const block0Meta = await writeStreamingProbeChunk(block0Path, 0, 0, salt, sentinelSize, signal);
    writeElapsedMs += Math.max(1, Date.now() - w0Start);
    totalWrittenBytes += block0Meta.sizeBytes;

    const block0Expectation: CriticalFileExpectation = {
      relativePath: toRelPosix(normalizedRoot, block0Path),
      sizeBytes: block0Meta.sizeBytes,
      sha256: block0Meta.sha256,
    };
    writtenChunks.push({
      index: 0,
      path: block0Path,
      expectation: block0Expectation,
      endOffsetBytes: block0Meta.sizeBytes,
    });

    const r0Start = Date.now();
    const verify0Init = await verifyNoCache(normalizedRoot, [block0Expectation], {
      clearAttributes: false,
      skipFlush: false,
      timeoutMs: 60_000,
    });
    readElapsedMs += Math.max(1, Date.now() - r0Start);
    totalReadBytes += block0Meta.sizeBytes;
    if (!verify0Init.bypassedCache) bypassedCache = false;
    if (!verify0Init.ok) {
      readErrorsDetected = true;
      const errDetail = describeReadbackFailure(verify0Init, "Falha ao ler bloco inicial");
      firstFailureMessage = `O dispositivo já falhou ao ler o primeiro bloco gravado: ${errDetail}.`;
      checkpoints.push({
        offsetBytes: block0Meta.sizeBytes,
        offsetGb: Number((block0Meta.sizeBytes / (1024 ** 3)).toFixed(3)),
        valid: false,
        blockIndex: 0,
        error: errDetail,
      });
    } else {
      maxValidBytes = block0Meta.sizeBytes;
    }

    // 2. Sequentially fill real data chunks up to targetTestBytes, checking sentinel Block 0
    //    without OS Page Cache after every chunk to catch wrap-around immediately.
    let blockIndex = 1;
    while (!wrapAroundDetected && !readErrorsDetected && totalWrittenBytes < targetTestBytes) {
      if (signal?.aborted) {
        throw new ProbeCancelledError();
      }

      const remaining = targetTestBytes - totalWrittenBytes;
      const thisSize = alignDown(Math.min(chunkSize, remaining), ALIGNMENT_BYTES);
      if (thisSize < ALIGNMENT_BYTES) break;

      const chunkEnd = totalWrittenBytes + thisSize;
      const currentGb = Number((chunkEnd / (1024 ** 3)).toFixed(2));
      const writePct = Math.min(60, Math.round((totalWrittenBytes / targetTestBytes) * 60));
      const currentWriteSpeed =
        writeElapsedMs > 0 ? Number(((totalWrittenBytes / (1024 * 1024)) / (writeElapsedMs / 1000)).toFixed(1)) : undefined;

      onProgress?.({
        phase: "writing",
        percent: writePct,
        currentGb,
        totalGb: targetGb,
        writeSpeedMBps: currentWriteSpeed,
        status: `Gravando dados reais (${formatGbText(chunkEnd)} de ${formatGbText(targetTestBytes)})...`,
        detail: currentWriteSpeed ? `Velocidade de gravação: ${currentWriteSpeed.toFixed(1)} MB/s` : `Bloco ${blockIndex}`,
      });

      const chunkPath = join(probeDir, `block_${String(blockIndex).padStart(4, "0")}.chk`);
      let chunkMeta: { sizeBytes: number; sha256: string };
      try {
        const wStart = Date.now();
        chunkMeta = await writeStreamingProbeChunk(chunkPath, blockIndex, totalWrittenBytes, salt, thisSize, signal);
        writeElapsedMs += Math.max(1, Date.now() - wStart);
        totalWrittenBytes += chunkMeta.sizeBytes;
      } catch (writeErr: any) {
        if (signal?.aborted || isProbeCancelledError(writeErr) || /cancelado/i.test(writeErr?.message || "")) throw writeErr;
        appendAppEvent("usb", `Probe write error at ${formatGbText(chunkEnd)} (${normalizedRoot}): ${writeErr.message}`);
        readErrorsDetected = true;
        firstFailureMessage = `O dispositivo falhou ao gravar perto de ${formatGbText(chunkEnd)}.`;
        checkpoints.push({
          offsetBytes: chunkEnd,
          offsetGb: currentGb,
          valid: false,
          blockIndex,
          error: writeErr.message,
        });
        break;
      }

      const chunkExpectation: CriticalFileExpectation = {
        relativePath: toRelPosix(normalizedRoot, chunkPath),
        sizeBytes: chunkMeta.sizeBytes,
        sha256: chunkMeta.sha256,
      };
      writtenChunks.push({
        index: blockIndex,
        path: chunkPath,
        expectation: chunkExpectation,
        endOffsetBytes: chunkEnd,
      });

      // CRITICAL CHECK: Re-read sentinel Block 0 WITHOUT OS Page Cache to catch ring-buffer wrap-around!
      const sStart = Date.now();
      const sentinelCheck = await verifyNoCache(normalizedRoot, [block0Expectation], {
        clearAttributes: false,
        skipFlush: false,
        timeoutMs: 60_000,
      });
      readElapsedMs += Math.max(1, Date.now() - sStart);
      totalReadBytes += block0Meta.sizeBytes;
      if (!sentinelCheck.bypassedCache) bypassedCache = false;
      if (!sentinelCheck.ok) {
        wrapAroundDetected = true;
        const errDetail = describeReadbackFailure(sentinelCheck, "Setor inicial sobrescrito");
        appendAppEvent("usb", `Probe wrap-around detected at ${formatGbText(chunkEnd)} (${normalizedRoot}): ${errDetail}`);
        firstFailureMessage = `Ao gravar cerca de ${formatGbText(chunkEnd)}, o início do dispositivo foi sobrescrito ou corrompido — sinal clássico de capacidade falsa.`;
        checkpoints.push({
          offsetBytes: chunkEnd,
          offsetGb: currentGb,
          valid: false,
          blockIndex,
          error: `Wrap-around detectado: ${errDetail}`,
        });
        break;
      }

      // Sentinel survived writing up to chunkEnd: advance last known valid write boundary
      // so wrap-around on a subsequent chunk reports the realistic capacity boundary.
      maxValidBytes = Math.max(maxValidBytes, chunkEnd);
      blockIndex++;
    }

    // 3. Full No-Cache Readback Phase: verify every single written chunk outside RAM Page Cache.
    if (!wrapAroundDetected && !readErrorsDetected) {
      let verifiedBytes = 0;
      maxValidBytes = 0;
      for (let i = 0; i < writtenChunks.length; i++) {
        if (signal?.aborted) {
          throw new Error("Teste de capacidade cancelado pelo usuário.");
        }
        const chunk = writtenChunks[i];
        const pct = 60 + Math.round(((i + 1) / writtenChunks.length) * 35);
        const verifiedGb = Number((chunk.endOffsetBytes / (1024 ** 3)).toFixed(2));
        const currentReadSpeed =
          readElapsedMs > 0 ? Number(((totalReadBytes / (1024 * 1024)) / (readElapsedMs / 1000)).toFixed(1)) : undefined;

        onProgress?.({
          phase: "verifying",
          percent: Math.min(95, pct),
          currentGb: verifiedGb,
          totalGb: targetGb,
          readSpeedMBps: currentReadSpeed,
          status: `Conferindo dados fora da memória do Windows (${formatGbText(chunk.endOffsetBytes)} de ${formatGbText(totalWrittenBytes)})...`,
          detail: currentReadSpeed ? `Leitura física: ${currentReadSpeed.toFixed(1)} MB/s` : `Bloco ${i + 1}/${writtenChunks.length}`,
        });

        const rStart = Date.now();
        // Scale timeout generously for slow USB 2.0 drives reading 256 MiB (~5 MB/s -> ~52 s)
        const chunkTimeoutMs = Math.max(60_000, Math.ceil((chunk.expectation.sizeBytes / (1024 * 1024)) * 1200));
        const check = await verifyNoCache(normalizedRoot, [chunk.expectation], {
          clearAttributes: false,
          skipFlush: i > 0, // already flushed before first chunk
          timeoutMs: chunkTimeoutMs,
        });
        readElapsedMs += Math.max(1, Date.now() - rStart);
        totalReadBytes += chunk.expectation.sizeBytes;
        if (!check.bypassedCache) bypassedCache = false;

        if (!check.ok) {
          const errDetail = describeReadbackFailure(check, "Falha de leitura física");
          appendAppEvent("usb", `Probe verify failed at chunk ${chunk.index} (${formatGbText(chunk.endOffsetBytes)}, ${normalizedRoot}): ${errDetail}`);
          const firstFail = check.failures[0];
          // Earlier blocks corrupted after full write (or all-zeros / hash mismatch on chunk 0) indicates wrap-around/fake controller.
          if (chunk.index === 0 || firstFail?.allZeros || (firstFail?.reason === "hash-mismatch" && i < writtenChunks.length - 1)) {
            wrapAroundDetected = true;
            firstFailureMessage = `Na conferência física perto de ${formatGbText(chunk.endOffsetBytes)}, os dados já gravados vieram corrompidos ou zerados — sinal de pendrive falsificado ou memória com defeito.`;
          } else {
            readErrorsDetected = true;
            firstFailureMessage = `Os dados gravados perto de ${formatGbText(chunk.endOffsetBytes)} não conferem na leitura física: ${errDetail}.`;
          }
          checkpoints.push({
            offsetBytes: chunk.endOffsetBytes,
            offsetGb: verifiedGb,
            valid: false,
            blockIndex: chunk.index,
            error: errDetail,
          });
          break;
        }

        verifiedBytes += chunk.expectation.sizeBytes;
        maxValidBytes = Math.max(maxValidBytes, verifiedBytes);
        checkpoints.push({
          offsetBytes: chunk.endOffsetBytes,
          offsetGb: verifiedGb,
          valid: true,
          blockIndex: chunk.index,
        });
      }
    }
  } finally {
    onProgress?.({
      phase: "cleanup",
      percent: 98,
      currentGb: targetGb,
      totalGb: targetGb,
      status: "Limpando arquivos temporários do teste...",
    });
    try {
      if (existsSync(probeDir)) {
        rmSync(probeDir, { recursive: true, force: true });
      }
    } catch {}
  }

  const writeSpeedMBps =
    writeElapsedMs > 0 && totalWrittenBytes > 0
      ? Number(((totalWrittenBytes / (1024 * 1024)) / (writeElapsedMs / 1000)).toFixed(1))
      : undefined;
  const readSpeedMBps =
    readElapsedMs > 0 && totalReadBytes > 0
      ? Number(((totalReadBytes / (1024 * 1024)) / (readElapsedMs / 1000)).toFixed(1))
      : undefined;
  const slowDriveDetected =
    typeof writeSpeedMBps === "number" &&
    writeSpeedMBps < SLOW_WRITE_THRESHOLD_MBPS &&
    totalWrittenBytes >= 32 * 1024 * 1024;

  const isAuthentic =
    !wrapAroundDetected &&
    !readErrorsDetected &&
    checkpoints.length > 0 &&
    checkpoints.every((c) => c.valid);

  const realCapacityEstimate = maxValidBytes;
  const testedLabel = formatGbText(maxValidBytes);
  const speedText =
    writeSpeedMBps || readSpeedMBps
      ? ` Velocidade medida: gravação ${writeSpeedMBps?.toFixed(1) ?? "?"} MB/s · leitura ${readSpeedMBps?.toFixed(1) ?? "?"} MB/s.`
      : "";
  const slowNote = slowDriveDetected
    ? " Atenção: a velocidade de gravação ficou muito baixa (< 1,5 MB/s), comum em pendrives antigos ou desgastados."
    : "";
  const cacheNote =
    process.platform === "win32" && !bypassedCache
      ? " Aviso: o Windows não permitiu desabilitar o cache durante a leitura — para garantia total, teste desconectando e reconectando o pendrive."
      : "";

  let summary: string;
  let details: string;
  if (wrapAroundDetected) {
    summary = `ALERTA: Capacidade falsa ou memória defeituosa detectada após ${testedLabel}!`;
    details = `O dispositivo começou a apagar ou zerar dados anteriores ao passar de ~${testedLabel}. Use outro pendrive ou HD original para não perder jogos nem travar o BadAvatar. ${firstFailureMessage}${speedText}`;
  } else if (readErrorsDetected) {
    summary = `Aviso: O dispositivo falhou ao gravar ou ler perto de ${testedLabel}.`;
    details = `O dispositivo apresentou falhas físicas ou mau contato durante o teste. Tente em outra porta USB ou use outro pendrive ou HD. ${firstFailureMessage}${speedText}`;
  } else if (coverageMode === "partial") {
    summary = `Primeiros ${testedLabel} verificados sem erro (suficiente para o BadAvatar).`;
    details = `Foram gravados e conferidos ${testedLabel} reais fora da memória temporária do Windows sem falhas. Para confirmar todos os ${totalGb} GB do dispositivo, desmarque o Modo Essencial e rode a Verificação Completa.${speedText}${slowNote}${cacheNote}`;
  } else {
    summary = `Pendrive ou HD autêntico! Todo o espaço livre testado (${testedLabel}) passou sem erro.`;
    details = `O dispositivo gravou e releu ${testedLabel} reais (de ${totalGb} GB totais) fora da memória temporária do Windows sem corrupção.${speedText}${slowNote}${cacheNote}`;
  }

  appendAppEvent(
    "usb",
    `Resultado do teste real em ${normalizedRoot}: autentico=${isAuthentic}, modo=${coverageMode}, sem-cache=${bypassedCache}, wrapAround=${wrapAroundDetected}, testado=${testedLabel}, velGrava=${writeSpeedMBps ?? "?"}MB/s, velLe=${readSpeedMBps ?? "?"}MB/s`,
  );

  onProgress?.({
    phase: "done",
    percent: 100,
    currentGb: Number((maxValidBytes / (1024 ** 3)).toFixed(2)),
    totalGb: targetGb,
    writeSpeedMBps,
    readSpeedMBps,
    status: isAuthentic
      ? coverageMode === "full"
        ? "Teste concluído: Pendrive Autêntico!"
        : `Teste essencial concluído (${testedLabel} confirmados)`
      : "Teste concluído: Problemas Detectados!",
    detail: summary,
  });

  return {
    ok: true,
    authentic: isAuthentic,
    coverageMode,
    bypassedCache,
    rootPath: normalizedRoot,
    advertisedSizeBytes: totalCapacity,
    freeBytesAtStart: freeBytes,
    testedSizeBytes: maxValidBytes,
    realCapacityEstimateBytes: realCapacityEstimate,
    wrapAroundDetected,
    readErrorsDetected,
    writeSpeedMBps,
    readSpeedMBps,
    slowDriveDetected,
    summary,
    details,
    checkpoints,
  };
}
