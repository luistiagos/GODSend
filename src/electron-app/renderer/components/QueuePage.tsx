import { useState, useEffect, useCallback } from "react";
import { RefreshCw, Loader2, X, Upload, HardDrive, RotateCcw, Usb, AlertTriangle } from "lucide-react";
import { Button } from "./ui/button";
import { cn } from "../lib/utils";
import { formatErrorForUser } from "../../infrastructure/userFriendlyError.ts";

// ── Unified job type ──────────────────────────────────────────────────────────

interface UnifiedJob {
  /** Unique key for React (game name for pipeline, "ftp-{id}" for FTP jobs) */
  key: string;
  /** Display name */
  name: string;
  /** Normalised state */
  state: string;
  /** Optional status message */
  message?: string;
  /** 0-100 progress (null = indeterminate) */
  progress: number | null;
  /** Transfer speed string (e.g. "2.4 MB/s") */
  speed?: string;
  /** "pipeline" | "ftp" — which source this job came from */
  source: "pipeline" | "ftp";
  /** Original FTP job id (for remove) */
  ftpJobId?: number;
  /** Reason a local job is paused ("disconnected" | "device_mismatch") */
  pausedReason?: "disconnected" | "device_mismatch";
  /** Target local root path for paused local jobs (used by "Usar este dispositivo") */
  localRoot?: string;
}

// ── State helpers ─────────────────────────────────────────────────────────────

function stateColor(state: string) {
  if (state === "Ready")       return "text-green-400";
  if (state === "Error")       return "text-red-400";
  if (state === "Paused")      return "text-amber-400";
  if (state === "Pending FTP") return "text-yellow-400";
  if (state === "Queued")      return "text-yellow-400";
  if (state === "Processing")  return "text-blue-400";
  return "text-muted-foreground";
}

function stateIcon(state: string) {
  if (state === "Ready")       return "OK";
  if (state === "Error")       return "!!";
  if (state === "Paused")      return "||";
  if (state === "Pending FTP") return "..";
  if (state === "Queued")      return "..";
  if (state === "Processing")  return ">>";
  return "?";
}

// Traduz apenas a EXIBIÇÃO do estado. As comparações de lógica continuam
// usando os valores originais do backend (stateColor, stateIcon, filtros).
function stateLabel(state: string) {
  if (state === "Ready")       return "Pronto";
  if (state === "Error")       return "Erro";
  if (state === "Paused")      return "Pausado";
  if (state === "Pending FTP") return "Aguardando FTP";
  if (state === "Queued")      return "Na fila";
  if (state === "Processing")  return "Processando";
  return state;
}

function sourceLabel(source: "pipeline" | "ftp") {
  return source === "pipeline" ? "Loja" : "FTP";
}

function sourceIcon(source: "pipeline" | "ftp") {
  return source === "pipeline"
    ? <HardDrive className="h-2.5 w-2.5" />
    : <Upload className="h-2.5 w-2.5" />;
}

// ── Job row ───────────────────────────────────────────────────────────────────

interface JobRowProps {
  job: UnifiedJob;
  onRemove: (job: UnifiedJob) => void;
  onRetry: (job: UnifiedJob) => void;
  removing: boolean;
  retrying: boolean;
}

function JobRow({ job, onRemove, onRetry, removing, retrying }: JobRowProps) {
  const pct = job.progress;
  const isFinished = job.state === "Ready" || job.state === "Error";
  const isError = job.state === "Error";
  const isPaused = job.state === "Paused";

  return (
    <div className="flex items-start gap-2 py-2 border-b border-[#1e242e] last:border-0">
      <span className={cn("font-mono text-[11px] mt-0.5 shrink-0 w-6 text-center", stateColor(job.state))}>
        {stateIcon(job.state)}
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-[13px] font-medium text-foreground truncate">{job.name}</span>
          <span className={cn("text-[11px] shrink-0 font-medium", stateColor(job.state))}>{stateLabel(job.state)}</span>
          {!isFinished && pct !== null && pct > 0 && (
            <span className="text-[11px] text-muted-foreground shrink-0">{pct}%</span>
          )}
          {!isFinished && job.speed && (
            <span className="text-[10px] text-muted-foreground/70 font-mono shrink-0">{job.speed}</span>
          )}
          <span className="flex items-center gap-0.5 text-[9px] text-muted-foreground/60 shrink-0 ml-auto border border-border/40 rounded px-1 py-0.5">
            {sourceIcon(job.source)}
            {sourceLabel(job.source)}
          </span>
        </div>
        {job.message && (
          // Em erro a mensagem carrega o motivo; traduzimos qualquer mensagem tecnica
          // para linguagem simples e acionavel ao usuario leigo.
          <p
            className={cn(
              "text-[11px] mt-0.5",
              isError
                ? "text-red-300 whitespace-pre-wrap break-words"
                : isPaused
                  ? "text-amber-200/90 whitespace-pre-wrap break-words"
                  : "text-muted-foreground truncate"
            )}
            title={isError ? formatErrorForUser(job.message, { area: "queue", gameName: job.name }) : job.message}
          >
            {isError ? formatErrorForUser(job.message, { area: "queue", gameName: job.name }) : job.message}
          </p>
        )}
        {!isFinished && pct !== null && pct > 0 && (
          <div className="mt-1 h-1 bg-muted rounded-full overflow-hidden max-w-[300px]">
            <div
              className="h-full bg-primary rounded-full transition-all duration-300"
              style={{ width: `${Math.min(100, pct)}%` }}
            />
          </div>
        )}
      </div>
      {isError && (
        <Button
          size="icon"
          className="shrink-0 h-6 w-6 text-yellow-400 hover:text-yellow-300 hover:bg-yellow-400/10 border border-yellow-500/30"
          title="Tentar novamente (repetir processo)"
          aria-label="Tentar novamente"
          disabled={retrying || removing}
          onClick={() => onRetry(job)}
        >
          {retrying ? <Loader2 className="h-3 w-3 animate-spin text-yellow-400" /> : <RotateCcw className="h-3 w-3 text-yellow-400" />}
        </Button>
      )}
      <Button
        size="icon"
        className="shrink-0 h-6 w-6"
        title="Remover da fila"
        aria-label="Remover da fila"
        disabled={removing || retrying}
        onClick={() => onRemove(job)}
      >
        {removing ? <Loader2 className="h-3 w-3 animate-spin" /> : <X className="h-3 w-3" />}
      </Button>
    </div>
  );
}

// ── QueuePage ─────────────────────────────────────────────────────────────────

export default function QueuePage() {
  const [jobs, setJobs]           = useState<UnifiedJob[]>([]);
  const [loading, setLoading]     = useState(true);
  const [removing, setRemoving]   = useState<Record<string, boolean>>({});
  const [retrying, setRetrying]   = useState<Record<string, boolean>>({});
  const [adopting, setAdopting]   = useState(false);
  const [adoptError, setAdoptError] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    // Fetch both sources in parallel
    const [pipelineRes, ftpRes] = await Promise.all([
      window.godsendApi.getQueue().catch(() => ({ ok: false, jobs: [] })),
      window.godsendApi.toolsFtpUploadStatus().catch(() => ({ ok: false, jobs: [] })),
    ]);

    const unified: UnifiedJob[] = [];

    // Pipeline jobs (game downloads from Aurora Store)
    if (pipelineRes.ok && Array.isArray(pipelineRes.jobs)) {
      for (const j of pipelineRes.jobs) {
        // Extract percentage from message if present
        const pctMatch = (j.message || "").match(/\((\d+\.?\d*)%\)/) ||
                         (j.message || "").match(/:\s*(\d+)%/);
        const pctNum = pctMatch ? Math.round(parseFloat(pctMatch[1])) : null;

        unified.push({
          key:          `pipeline-${j.game}`,
          name:         j.game,
          state:        j.state,
          message:      j.message || undefined,
          progress:     pctNum,
          source:       "pipeline",
          pausedReason: j.paused_reason === "disconnected" || j.paused_reason === "device_mismatch"
            ? j.paused_reason
            : undefined,
          localRoot:    typeof j.local_root === "string" && j.local_root ? j.local_root : undefined,
        });
      }
    }

    // FTP Manager jobs (uploads, copies, moves, script uploads)
    if (ftpRes.ok && Array.isArray(ftpRes.jobs)) {
      for (const j of ftpRes.jobs) {
        // Build message: prefer detail over remote path; show remote path for completed/errored jobs
        const isActive = j.state === "Processing" || j.state === "Queued";
        const detailMsg = isActive && j.detail ? j.detail : undefined;
        const fallbackMsg = j.error || (j.remotePath ? `→ ${j.remotePath}` : undefined);

        unified.push({
          key:       `ftp-${j.id}`,
          name:      j.name,
          state:     j.state,
          message:   detailMsg || fallbackMsg,
          progress:  typeof j.progress === "number" ? j.progress : null,
          speed:     isActive && j.speed ? j.speed : undefined,
          source:    "ftp",
          ftpJobId:  j.id,
        });
      }
    }

    setJobs(unified);
    if (!unified.some((j) => j.source === "pipeline" && j.state === "Paused")) {
      setAdoptError(null);
    }
    setLoading(false);
  }, []);

  // Initial load + auto-refresh every 3 s
  useEffect(() => {
    fetchAll();
    const id = setInterval(fetchAll, 3000);
    return () => clearInterval(id);
  }, [fetchAll]);

  async function handleRemove(job: UnifiedJob) {
    setRemoving((prev) => ({ ...prev, [job.key]: true }));
    try {
      if (job.source === "pipeline") {
        await window.godsendApi.removeFromQueue(job.name);
      } else if (job.ftpJobId != null) {
        await window.godsendApi.toolsFtpUploadRemove(job.ftpJobId);
      }
      await fetchAll();
    } finally {
      setRemoving((prev) => ({ ...prev, [job.key]: false }));
    }
  }

  async function handleRetry(job: UnifiedJob) {
    setRetrying((prev) => ({ ...prev, [job.key]: true }));
    try {
      if (job.source === "pipeline") {
        await window.godsendApi.retryQueueItem(job.name);
      }
      await fetchAll();
    } catch (err) {
      console.error("Retry failed:", err);
    } finally {
      setRetrying((prev) => ({ ...prev, [job.key]: false }));
    }
  }

  async function handleAdoptDevice(localRoot: string) {
    setAdopting(true);
    setAdoptError(null);
    try {
      const res = await window.godsendApi.adoptQueueLocalDevice(localRoot);
      if (!res?.ok) {
        setAdoptError(formatErrorForUser(res?.error || "Não foi possível usar este dispositivo agora.", { area: "queue", driveRoot: localRoot, isLocal: true }));
      }
      await fetchAll();
    } catch (err) {
      setAdoptError(formatErrorForUser(err, { area: "queue", driveRoot: localRoot, isLocal: true }));
    } finally {
      setAdopting(false);
    }
  }

  const pipelineJobs   = jobs.filter(j => j.source === "pipeline");
  const ftpJobs        = jobs.filter(j => j.source === "ftp");
  const pausedJobs     = pipelineJobs.filter(j => j.state === "Paused");
  const primaryPaused  = pausedJobs[0];
  const activeCount    = jobs.filter(j => j.state === "Processing" || j.state === "Queued").length;
  const pendingCount   = pipelineJobs.filter(j => j.state === "Pending FTP").length;
  const ftpActiveCount = ftpJobs.filter(j => j.state === "Processing" || j.state === "Queued").length;

  return (
    <div className="flex flex-col h-full p-3 gap-2.5">
      {/* Header — refresh + summary */}
      <header className="flex items-center gap-2.5 shrink-0">
        <span className="text-[13px] text-muted-foreground flex-1">
          {!loading && jobs.length > 0 && (
            <>
              {jobs.length} tarefa{jobs.length !== 1 ? "s" : ""}
              {activeCount > 0 ? `, ${activeCount} ativa${activeCount !== 1 ? "s" : ""}` : ""}
              {pausedJobs.length > 0 ? `, ${pausedJobs.length} pausada${pausedJobs.length !== 1 ? "s" : ""}` : ""}
              {pendingCount > 0 ? `, ${pendingCount} aguardando FTP` : ""}
              {ftpActiveCount > 0 ? `, ${ftpActiveCount} transferência${ftpActiveCount !== 1 ? "s" : ""} FTP` : ""}
            </>
          )}
        </span>
        <Button size="icon" title="Atualizar" aria-label="Atualizar" onClick={fetchAll} disabled={loading}>
          {loading
            ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
            : <RefreshCw className="h-3.5 w-3.5" />}
        </Button>
      </header>

      {/* Paused local-destination banner */}
      {primaryPaused && (
        <div
          role="status"
          className="shrink-0 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 flex flex-col gap-2"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-[12px] font-semibold text-amber-300">
                Fila pausada — aguardando o pendrive/HD
              </p>
              <p className="text-[11px] text-amber-100/90 mt-0.5 whitespace-pre-wrap break-words">
                {primaryPaused.message || "Conecte o pendrive/HD escolhido para continuar."}
              </p>
              {primaryPaused.pausedReason === "disconnected" && (
                <p className="text-[11px] text-amber-200/75 mt-1">
                  Nenhum jogo será baixado enquanto o dispositivo estiver desconectado. Assim que ele voltar, a fila continua sozinha.
                </p>
              )}
              {primaryPaused.pausedReason === "device_mismatch" && primaryPaused.localRoot && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={adopting}
                    onClick={() => handleAdoptDevice(primaryPaused.localRoot!)}
                    className="h-7 px-2.5 text-[11px] font-semibold flex items-center gap-1.5"
                  >
                    {adopting
                      ? <Loader2 className="h-3 w-3 animate-spin" />
                      : <Usb className="h-3 w-3" />}
                    Usar este dispositivo
                  </Button>
                  <span className="text-[11px] text-amber-200/75">
                    Aplica este pendrive/HD para toda a fila deste destino.
                  </span>
                </div>
              )}
              {adoptError && (
                <p className="text-[11px] text-red-300 mt-1.5 whitespace-pre-wrap break-words">
                  {adoptError}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Job list */}
      <div className="flex-1 min-h-0 overflow-auto">
        {loading && jobs.length === 0 ? (
          <div className="flex justify-center items-center h-24">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : jobs.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-24 gap-1">
            <p className="text-[13px] text-muted-foreground">Nenhuma tarefa ativa.</p>
            <p className="text-[11px] text-muted-foreground">
              Downloads de jogos, envios FTP, cópias e movimentações aparecem aqui.
            </p>
          </div>
        ) : (
          <div className="pr-1">
            {jobs.map((job) => (
              <JobRow
                key={job.key}
                job={job}
                onRemove={handleRemove}
                onRetry={handleRetry}
                removing={!!removing[job.key]}
                retrying={!!retrying[job.key]}
              />
            ))}
          </div>
        )}
      </div>

      {/* Footer hint */}
      {pendingCount > 0 && (
        <footer className="shrink-0 px-1 py-1.5 border-t border-border">
          <p className="text-[11px] text-yellow-400/80">
            {pendingCount} tarefa{pendingCount !== 1 ? "s" : ""} aguardando o FTP do Xbox.
            O servidor tentará novamente assim que o console estiver acessível.
          </p>
        </footer>
      )}
    </div>
  );
}
