import fs from "fs";
import { promises as fsPromises } from "fs";
import path from "path";
import { hashFileSha256 } from "./secureComponentStaging";
import {
  adoptJournalForPlan,
  canTransitionJournalEntryStatus,
  createTransactionJournal,
  journalEntriesMatchPlan,
  loadTransactionJournal,
  transitionJournalEntries,
  transitionTransactionState,
  verifyTransactionJournalAgainstPlan,
  writeTransactionJournal,
  type TransactionEntryStatus,
  type TransactionJournal,
} from "./transactionJournal";
import {
  verifyTransactionalWritePlan,
  type TransactionalWritePlan,
  type TransactionalWritePlanEntry,
} from "./transactionalWritePlan";

export const SIMULATION_MARKER_FILE = ".xbox-downloader-simulation-root";
export const SIMULATION_MARKER_CONTENT = "XBOX360_TRANSACTION_SIMULATION_V1\n";

export type SimulationFaultPoint =
  | "after-journal-created"
  | "after-entry-staged"
  | "after-backup-created"
  | "after-target-promoted"
  | "after-entry-committed"
  | "after-completed";

export class SimulatedInterruptionError extends Error {
  constructor(message = "Interrupção simulada.") {
    super(message);
    this.name = "SimulatedInterruptionError";
  }
}

const JOURNAL_BATCH_ENTRIES = 25;
const JOURNAL_BATCH_INTERVAL_MS = 15_000;
const COPY_BUFFER_BYTES = 1024 * 1024; // 1 MiB reusable buffer (safe on 32-bit Electron)

export interface SimulatedWriterOptions {
  revalidateTarget: () => Promise<void>;
  onProgress?: (progress: TransactionalWriterProgress) => void;
  faultInjector?: (
    point: SimulationFaultPoint,
    entry?: TransactionalWritePlanEntry,
  ) => void | Promise<void>;
  /** Override journal batch size for tests (defaults to 25 entries). */
  journalBatchEntries?: number;
}

export interface TransactionalWriterProgress {
  status: string;
  percent: number;
  completedFiles: number;
  totalFiles: number;
  relativePath?: string;
}

export interface SimulatedWriterResult {
  journal: TransactionJournal;
  resumed: boolean;
  reusedFiles: number;
  writtenFiles: number;
  writtenBytes?: number;
  journalWriteCount?: number;
}

function resolveInside(root: string, relativePath: string): string {
  const candidate = path.resolve(root, ...relativePath.split("/"));
  const relative = path.relative(root, candidate);
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`Destino escaparia da raiz autorizada: ${relativePath}.`);
  }
  return candidate;
}

async function assertRegularDirectory(directoryPath: string, field: string): Promise<void> {
  const stat = await fsPromises.lstat(directoryPath);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(`${field} precisa ser um diretório real.`);
  }
}

async function verifySimulationRoot(targetRoot: string): Promise<string> {
  if (!path.isAbsolute(targetRoot)) throw new Error("A raiz simulada precisa ser absoluta.");
  const root = path.resolve(targetRoot);
  await assertRegularDirectory(root, "A raiz simulada");
  const realRoot = await fsPromises.realpath(root);
  if (
    (process.platform === "win32" ? realRoot.toLowerCase() : realRoot) !==
    (process.platform === "win32" ? root.toLowerCase() : root)
  ) {
    throw new Error("A raiz simulada atravessa link ou redirecionamento de diretório.");
  }
  const marker = path.join(root, SIMULATION_MARKER_FILE);
  let markerStat;
  try {
    markerStat = await fsPromises.lstat(marker);
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error("A raiz não contém o marcador obrigatório de simulação.");
    }
    throw error;
  }
  if (!markerStat.isFile() || markerStat.isSymbolicLink()) {
    throw new Error("A raiz não contém um marcador regular de simulação.");
  }
  if (await fsPromises.readFile(marker, "utf8") !== SIMULATION_MARKER_CONTENT) {
    throw new Error("O marcador da raiz simulada é inválido.");
  }
  return root;
}

async function verifyPhysicalRoot(targetRoot: string): Promise<string> {
  if (!path.isAbsolute(targetRoot)) throw new Error("A raiz do dispositivo precisa ser absoluta.");
  const root = path.resolve(targetRoot);
  await assertRegularDirectory(root, "A raiz do dispositivo");
  const realRoot = await fsPromises.realpath(root);
  if (
    (process.platform === "win32" ? realRoot.toLowerCase() : realRoot) !==
    (process.platform === "win32" ? root.toLowerCase() : root)
  ) {
    throw new Error("A raiz do dispositivo atravessa link ou redirecionamento de diretório.");
  }
  return root;
}

async function ensureSafeDirectory(
  root: string,
  directoryPath: string,
  revalidate: () => Promise<void>,
): Promise<void> {
  const relative = path.relative(root, directoryPath);
  if (relative === "" || relative === ".") return;
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error("Tentativa de criar diretório fora da raiz autorizada.");
  }
  let current = root;
  for (const segment of relative.split(path.sep)) {
    current = path.join(current, segment);
    try {
      const stat = await fsPromises.lstat(current);
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw new Error(`Segmento de destino não é diretório real: ${current}.`);
      }
    } catch (error: any) {
      if (error?.code !== "ENOENT") throw error;
      await revalidate();
      await fsPromises.mkdir(current);
    }
  }
}

async function fileMatches(filePath: string, entry: TransactionalWritePlanEntry): Promise<boolean> {
  try {
    const stat = await fsPromises.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== entry.sizeBytes) return false;
    return (await hashFileSha256(filePath)) === entry.sha256;
  } catch (error: any) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

async function fileQuickMatches(filePath: string, entry: TransactionalWritePlanEntry): Promise<boolean> {
  try {
    const stat = await fsPromises.lstat(filePath);
    return stat.isFile() && !stat.isSymbolicLink() && stat.size === entry.sizeBytes;
  } catch (error: any) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await fsPromises.lstat(filePath);
    return true;
  } catch (error: any) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

async function copyAndVerify(
  entry: TransactionalWritePlanEntry,
  stagedPath: string,
  simulationRoot: string,
  revalidate: () => Promise<void>,
  copyBuffer: Buffer,
): Promise<void> {
  await ensureSafeDirectory(simulationRoot, path.dirname(stagedPath), revalidate);
  const partialPath = `${stagedPath}.partial`;
  await revalidate();
  await fsPromises.rm(partialPath, { force: true });
  try {
    // Open destination once with "wx" and flush on the same handle before closing:
    // preserves per-file sync durability while avoiding a second open/close + AV scan cycle.
    const srcHandle = await fsPromises.open(entry.sourcePath, "r");
    let dstHandle: fsPromises.FileHandle | null = null;
    let copySucceeded = false;
    try {
      dstHandle = await fsPromises.open(partialPath, "wx", 0o600);
      while (true) {
        const { bytesRead } = await srcHandle.read(copyBuffer, 0, copyBuffer.length, null);
        if (bytesRead <= 0) break;
        let offset = 0;
        while (offset < bytesRead) {
          const { bytesWritten } = await dstHandle.write(copyBuffer, offset, bytesRead - offset, null);
          if (bytesWritten <= 0) {
            throw new Error(`Escrita interrompida ao copiar ${entry.relativePath}.`);
          }
          offset += bytesWritten;
        }
      }
      await dstHandle.sync();
      copySucceeded = true;
    } finally {
      const [dstClose, srcClose] = await Promise.allSettled([
        dstHandle ? dstHandle.close() : Promise.resolve(),
        srcHandle.close(),
      ]);
      if (copySucceeded) {
        if (dstClose.status === "rejected") throw dstClose.reason;
        if (srcClose.status === "rejected") throw srcClose.reason;
      }
    }
    if (!(await fileMatches(partialPath, entry))) {
      throw new Error(`Falha de verificação ao copiar ${entry.relativePath}.`);
    }
    await revalidate();
    await fsPromises.rename(partialPath, stagedPath);
  } catch (error) {
    await fsPromises.rm(partialPath, { force: true }).catch(() => {});
    throw error;
  }
}

function metadataPaths(root: string, plan: TransactionalWritePlan, simulation: boolean) {
  const metadataRoot = path.join(root, simulation ? ".xbox-downloader-sim" : ".xbox-downloader");
  return {
    metadataRoot,
    journalRoot: path.join(metadataRoot, "transactions"),
    stagingRoot: path.join(metadataRoot, "staging", plan.transactionId),
    backupRoot: path.join(metadataRoot, "backup", plan.transactionId),
  };
}

async function persistJournal(
  paths: ReturnType<typeof metadataPaths>,
  journal: TransactionJournal,
  revalidate: () => Promise<void>,
): Promise<void> {
  await revalidate();
  await writeTransactionJournal(paths.journalRoot, journal);
}

async function loadOrCreateJournal(
  root: string,
  plan: TransactionalWritePlan,
  paths: ReturnType<typeof metadataPaths>,
  revalidate: () => Promise<void>,
): Promise<{ journal: TransactionJournal; resumed: boolean }> {
  const current = path.join(paths.journalRoot, `${plan.transactionId}.json`);
  const previous = path.join(paths.journalRoot, `${plan.transactionId}.previous.json`);
  if (await pathExists(current) || await pathExists(previous)) {
    let journal: TransactionJournal | null = null;
    try {
      journal = await loadTransactionJournal(paths.journalRoot, plan.transactionId);
    } catch {
      // Quando o arquivo de diário anterior foi corrompido ou truncado por crash,
      // resetamos o diário corrompido para que o repreparo prossiga limpo.
      await resetCompletedJournalForRepair(root, paths, plan, revalidate);
      const fresh = createTransactionJournal(plan);
      await persistJournal(paths, fresh, revalidate);
      return { journal: fresh, resumed: false };
    }
    if (journal.planHash === plan.planHash) {
      verifyTransactionJournalAgainstPlan(journal, plan);
      return { journal, resumed: true };
    }
    if (journalEntriesMatchPlan(journal, plan)) {
      const adopted = adoptJournalForPlan(journal, plan);
      await persistJournal(paths, adopted, revalidate);
      return { journal: adopted, resumed: true };
    }
    if (journal.state === "completed") {
      if (await completedPlanStillMatchesTarget(root, plan)) {
        let completed = transitionTransactionState(createTransactionJournal(plan), "staging");
        completed = transitionJournalEntries(
          completed,
          new Map(plan.entries.map((entry) => [entry.entryId, "committed" as const])),
        );
        completed = transitionTransactionState(completed, "committing");
        completed = transitionTransactionState(completed, "completed");
        await persistJournal(paths, completed, revalidate);
        return { journal: completed, resumed: true };
      }
      await resetCompletedJournalForRepair(root, paths, plan, revalidate);
      const fresh = createTransactionJournal(plan);
      await persistJournal(paths, fresh, revalidate);
      return { journal: fresh, resumed: false };
    }
    // Quando um diário anterior de outro plano/versão foi interrompido (não-completed),
    // restauramos eventuais backups pendentes para o alvo, limpamos o staging/backup antigo
    // do diário divergente e reiniciamos um diário novo para o plano atual.
    await resetCompletedJournalForRepair(root, paths, plan, revalidate);
    const fresh = createTransactionJournal(plan);
    await persistJournal(paths, fresh, revalidate);
    return { journal: fresh, resumed: false };
  }
  await ensureSafeDirectory(root, paths.journalRoot, revalidate);
  const journal = createTransactionJournal(plan);
  await persistJournal(paths, journal, revalidate);
  return { journal, resumed: false };
}

async function completedPlanStillMatchesTarget(
  root: string,
  plan: TransactionalWritePlan,
): Promise<boolean> {
  for (const entry of plan.entries) {
    if (!(await fileMatches(resolveInside(root, entry.relativePath), entry))) return false;
  }
  return true;
}

async function restoreOrphanedBackups(
  root: string,
  backupRoot: string,
  revalidate: () => Promise<void>,
): Promise<void> {
  if (!(await pathExists(backupRoot))) return;
  async function walk(currentDir: string): Promise<void> {
    let entries: fs.Dirent[] = [];
    try {
      entries = await fsPromises.readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile()) {
        const rel = path.relative(backupRoot, fullPath).replace(/\\/g, "/");
        try {
          const targetPath = resolveInside(root, rel);
          if (!(await pathExists(targetPath))) {
            await ensureSafeDirectory(root, path.dirname(targetPath), revalidate);
            await revalidate();
            await fsPromises.rename(fullPath, targetPath);
          }
        } catch {
          // Best-effort: se o caminho do backup antigo não for válido, ignora na limpeza.
        }
      }
    }
  }
  await walk(backupRoot);
}

async function resetCompletedJournalForRepair(
  root: string,
  paths: ReturnType<typeof metadataPaths>,
  plan: TransactionalWritePlan,
  revalidate: () => Promise<void>,
): Promise<void> {
  await revalidate();
  await restoreOrphanedBackups(root, paths.backupRoot, revalidate);
  await fsPromises.rm(paths.stagingRoot, { recursive: true, force: true });
  await fsPromises.rm(paths.backupRoot, { recursive: true, force: true });
  for (const suffix of [".json", ".previous.json", ".next.json"]) {
    await fsPromises.rm(path.join(paths.journalRoot, `${plan.transactionId}${suffix}`), { force: true });
  }
}

async function executeTransactionalWrite(
  plan: TransactionalWritePlan,
  targetRoot: string,
  options: SimulatedWriterOptions,
  simulation: boolean,
): Promise<SimulatedWriterResult> {
  if (!options?.revalidateTarget) throw new Error("A gravação exige revalidação explícita do destino.");
  verifyTransactionalWritePlan(plan);
  const root = simulation
    ? await verifySimulationRoot(targetRoot)
    : await verifyPhysicalRoot(targetRoot);
  const paths = metadataPaths(root, plan, simulation);
  await options.revalidateTarget();
  options.onProgress?.({
    status: "Preparando a cópia…",
    percent: 1,
    completedFiles: 0,
    totalFiles: plan.entries.length,
  });
  let { journal, resumed } = await loadOrCreateJournal(root, plan, paths, options.revalidateTarget);
  let reusedFiles = 0;
  let writtenFiles = 0;
  let writtenBytes = 0;
  const batchLimit = Math.max(1, options.journalBatchEntries ?? JOURNAL_BATCH_ENTRIES);
  let dirtyEntries = 0;
  let lastPersistAt = Date.now();
  let journalWriteCount = resumed ? 0 : 1;
  const copyBuffer = Buffer.allocUnsafe(COPY_BUFFER_BYTES);
  const stagedInThisRun = new Set<string>();
  const entryStatusById = new Map<string, TransactionEntryStatus>();
  const pendingEntryUpdates = new Map<string, TransactionEntryStatus>();

  const syncInMemoryJournalState = (currentJournal: TransactionJournal): void => {
    entryStatusById.clear();
    pendingEntryUpdates.clear();
    for (const item of currentJournal.entries) {
      entryStatusById.set(item.entryId, item.status);
    }
  };
  syncInMemoryJournalState(journal);

  const getEntryStatus = (entryId: string): TransactionEntryStatus => {
    const status = entryStatusById.get(entryId);
    if (!status) throw new Error("A entrada não pertence ao diário transacional.");
    return status;
  };

  const recordEntryTransition = (entryId: string, nextStatus: TransactionEntryStatus): void => {
    const current = getEntryStatus(entryId);
    if (!canTransitionJournalEntryStatus(current, nextStatus)) {
      throw new Error(`Transição de arquivo inválida: ${current} -> ${nextStatus}.`);
    }
    // If this entry already has an un-flushed transition in pendingEntryUpdates (e.g. pending ->
    // staged followed immediately by staged -> backup-created during resumed committing), flush
    // the intermediate step first so transitionJournalEntries sees every valid direct edge.
    if (pendingEntryUpdates.has(entryId)) {
      flushPendingEntryUpdates();
    }
    entryStatusById.set(entryId, nextStatus);
    pendingEntryUpdates.set(entryId, nextStatus);
  };

  const flushPendingEntryUpdates = (): void => {
    if (pendingEntryUpdates.size === 0) return;
    journal = transitionJournalEntries(journal, pendingEntryUpdates);
    pendingEntryUpdates.clear();
  };

  const persistNow = async (): Promise<void> => {
    flushPendingEntryUpdates();
    await persistJournal(paths, journal, options.revalidateTarget);
    journalWriteCount++;
    dirtyEntries = 0;
    lastPersistAt = Date.now();
  };

  const maybePersist = async (): Promise<void> => {
    dirtyEntries++;
    if (dirtyEntries >= batchLimit || Date.now() - lastPersistAt >= JOURNAL_BATCH_INTERVAL_MS) {
      await persistNow();
    }
  };

  try {
    if (!resumed) await options.faultInjector?.("after-journal-created");
    if (journal.state === "completed") {
      if (await completedPlanStillMatchesTarget(root, plan)) {
        await options.revalidateTarget();
        await fsPromises.rm(paths.stagingRoot, { recursive: true, force: true });
        await fsPromises.rm(paths.backupRoot, { recursive: true, force: true });
        return { journal, resumed: true, reusedFiles: plan.entries.length, writtenFiles: 0, writtenBytes: 0, journalWriteCount };
      }
      await resetCompletedJournalForRepair(root, paths, plan, options.revalidateTarget);
      ({ journal, resumed } = await loadOrCreateJournal(root, plan, paths, options.revalidateTarget));
      syncInMemoryJournalState(journal);
      journalWriteCount++;
      dirtyEntries = 0;
      lastPersistAt = Date.now();
    }
    if (journal.state === "failed") {
      throw new Error("Uma transação marcada como falha não pode ser retomada; crie um novo plano.");
    }
    if (journal.state === "planned") {
      flushPendingEntryUpdates();
      journal = transitionTransactionState(journal, "staging");
      await persistNow();
    }

    if (journal.state === "staging") {
      for (let index = 0; index < plan.entries.length; index++) {
        const entry = plan.entries[index];
        options.onProgress?.({
          status: `Copiando ${entry.relativePath}`,
          percent: 5 + Math.floor((index / plan.entries.length) * 80),
          completedFiles: index,
          totalFiles: plan.entries.length,
          relativePath: entry.relativePath,
        });
        const entryStatus = getEntryStatus(entry.entryId);
        const targetPath = resolveInside(root, entry.relativePath);
        const stagedPath = resolveInside(paths.stagingRoot, entry.relativePath);
        if (entryStatus === "committed") {
          if (!(await fileMatches(targetPath, entry))) {
            throw new Error(`Arquivo confirmado não confere: ${entry.relativePath}.`);
          }
          reusedFiles++;
          continue;
        }
        if (await fileMatches(targetPath, entry)) {
          if (entryStatus === "pending" || entryStatus === "staged") {
            recordEntryTransition(entry.entryId, "committed");
            await maybePersist();
          }
          reusedFiles++;
          continue;
        }
        if (!(await fileMatches(stagedPath, entry))) {
          await copyAndVerify(entry, stagedPath, root, options.revalidateTarget, copyBuffer);
          stagedInThisRun.add(entry.entryId);
        }
        if (entryStatus === "pending") {
          recordEntryTransition(entry.entryId, "staged");
          await maybePersist();
        }
        await options.faultInjector?.("after-entry-staged", entry);
      }
      flushPendingEntryUpdates();
      journal = transitionTransactionState(journal, "committing");
      await persistNow();
    }

    if (journal.state !== "committing") throw new Error(`Estado inesperado para commit: ${journal.state}.`);
    for (let index = 0; index < plan.entries.length; index++) {
      const entry = plan.entries[index];
      options.onProgress?.({
        status: `Finalizando ${entry.relativePath}`,
        percent: 86 + Math.floor((index / plan.entries.length) * 13),
        completedFiles: index,
        totalFiles: plan.entries.length,
        relativePath: entry.relativePath,
      });
      let entryStatus = getEntryStatus(entry.entryId);
      const targetPath = resolveInside(root, entry.relativePath);
      const stagedPath = resolveInside(paths.stagingRoot, entry.relativePath);
      const backupPath = resolveInside(paths.backupRoot, entry.relativePath);
      if (entryStatus === "committed") {
        if (!(await fileMatches(targetPath, entry))) {
          throw new Error(`Arquivo confirmado não confere: ${entry.relativePath}.`);
        }
        continue;
      }
      if (await fileMatches(targetPath, entry)) {
        recordEntryTransition(entry.entryId, "committed");
        await maybePersist();
        await options.faultInjector?.("after-entry-committed", entry);
        continue;
      }
      if (entryStatus === "pending") {
        if (!(await fileMatches(stagedPath, entry))) {
          await copyAndVerify(entry, stagedPath, root, options.revalidateTarget, copyBuffer);
          stagedInThisRun.add(entry.entryId);
        }
        recordEntryTransition(entry.entryId, "staged");
        await maybePersist();
        entryStatus = "staged";
      }
      if (entryStatus === "staged") {
        if (stagedInThisRun.has(entry.entryId) && !(await fileQuickMatches(stagedPath, entry))) {
          stagedInThisRun.delete(entry.entryId);
        }
        if (await pathExists(targetPath)) {
          const targetStat = await fsPromises.lstat(targetPath);
          if (!targetStat.isFile() || targetStat.isSymbolicLink()) {
            throw new Error(`Destino existente não é arquivo regular: ${entry.relativePath}.`);
          }
          // Before moving an existing user/system file to backup, ensure stagedPath is intact
          // (if AV removed or truncated it since staging, re-copy first before displacing targetPath).
          if (!stagedInThisRun.has(entry.entryId) && !(await fileMatches(stagedPath, entry))) {
            await copyAndVerify(entry, stagedPath, root, options.revalidateTarget, copyBuffer);
            stagedInThisRun.add(entry.entryId);
          }
          await ensureSafeDirectory(root, path.dirname(backupPath), options.revalidateTarget);
          if (!(await pathExists(backupPath))) {
            await options.revalidateTarget();
            await fsPromises.rename(targetPath, backupPath);
          }
          recordEntryTransition(entry.entryId, "backup-created");
          // Persist immediately whenever an existing user/system file is moved to backup.
          await persistNow();
          await options.faultInjector?.("after-backup-created", entry);
          entryStatus = "backup-created";
        }
      }
      if (entryStatus !== "staged" && entryStatus !== "backup-created") {
        throw new Error(`Estado inesperado para ${entry.relativePath}: ${entryStatus}.`);
      }
      // For entries copied and hash-verified during this same run, skip the redundant pre-rename
      // SHA-256 read on stagedPath (a fast lstat verifies existence + size); post-rename
      // fileMatches(targetPath) still validates every promoted file and rolls back backup on mismatch.
      // Resumed runs always have an empty stagedInThisRun and run the full pre-rename SHA-256 check.
      const stagedReady = stagedInThisRun.has(entry.entryId)
        ? await fileQuickMatches(stagedPath, entry)
        : await fileMatches(stagedPath, entry);
      if (!stagedReady) {
        stagedInThisRun.delete(entry.entryId);
        if (await fileMatches(targetPath, entry)) {
          recordEntryTransition(entry.entryId, "committed");
          await maybePersist();
          continue;
        }
        await copyAndVerify(entry, stagedPath, root, options.revalidateTarget, copyBuffer);
        stagedInThisRun.add(entry.entryId);
      }
      await ensureSafeDirectory(root, path.dirname(targetPath), options.revalidateTarget);
      await options.revalidateTarget();
      await fsPromises.rename(stagedPath, targetPath);
      await options.faultInjector?.("after-target-promoted", entry);
      if (!(await fileMatches(targetPath, entry))) {
        await options.revalidateTarget();
        await fsPromises.rm(targetPath, { force: true });
        if (await pathExists(backupPath)) await fsPromises.rename(backupPath, targetPath);
        throw new Error(`Falha de verificação após promover ${entry.relativePath}.`);
      }
      recordEntryTransition(entry.entryId, "committed");
      await maybePersist();
      writtenFiles++;
      writtenBytes += entry.sizeBytes;
      await options.faultInjector?.("after-entry-committed", entry);
    }

    flushPendingEntryUpdates();
    journal = transitionTransactionState(journal, "completed");
    await persistNow();
    await options.faultInjector?.("after-completed");
    await options.revalidateTarget();
    await fsPromises.rm(paths.stagingRoot, { recursive: true, force: true });
    await fsPromises.rm(paths.backupRoot, { recursive: true, force: true });
    options.onProgress?.({
      status: "Dispositivo preparado com sucesso.",
      percent: 100,
      completedFiles: plan.entries.length,
      totalFiles: plan.entries.length,
    });
    return { journal, resumed, reusedFiles, writtenFiles, writtenBytes, journalWriteCount };
  } catch (error: any) {
    if (error instanceof SimulatedInterruptionError) throw error;
    // Best-effort flush of batched progress when aborting on a real error (if drive still answers).
    if (dirtyEntries > 0 || pendingEntryUpdates.size > 0) {
      await persistNow().catch(() => {});
    }
    // Keep the last monotonic journal resumable. A transient unplug, permission
    // error or failed revalidation must never convert a recoverable transaction
    // into a terminal state while a backup may be holding the original file.
    throw error;
  }
}

export async function executeTransactionalWriteSimulation(
  plan: TransactionalWritePlan,
  targetRoot: string,
  options: SimulatedWriterOptions,
): Promise<SimulatedWriterResult> {
  return executeTransactionalWrite(plan, targetRoot, options, true);
}

export async function executeTransactionalWriteToDevice(
  plan: TransactionalWritePlan,
  targetRoot: string,
  options: SimulatedWriterOptions,
): Promise<SimulatedWriterResult> {
  return executeTransactionalWrite(plan, targetRoot, options, false);
}
