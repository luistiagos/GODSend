import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  Search, Loader2, WifiOff, Gamepad2, Download,
  RefreshCw, ChevronDown, X, HardDrive, Usb,
  Wifi, CheckCircle2, AlertTriangle, Check, Disc,
  Flame, ArrowDownAZ, FolderOpen, Info,
} from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { ScrollArea } from "./ui/scroll-area";
import { cn } from "../lib/utils";
import { errorMessage } from "../../infrastructure/backendFailure.ts";
import { formatErrorForUser } from "../../infrastructure/userFriendlyError.ts";
import {
  formatDiscoveryFailureMessage,
  normalizeXboxFtpHost,
  selectXboxCandidateFromScan,
} from "../../infrastructure/xboxFtpDiscovery.ts";
import { buildQueueSuccessFeedback } from "../../infrastructure/browseQueueFeedback.ts";
import {
  buildDiscMembership,
  isRedundantAlternate,
  type DiscMembership as BackendDiscMembership,
} from "../../infrastructure/browseDiscMembership.ts";
import {
  sortCatalogItems,
  type CatalogSortOrder,
  type CoverStatus,
} from "../../infrastructure/browseCatalogSort.ts";
import {
  ALL_CATALOG_PLATFORMS,
  assessDriveForCatalogContext,
  catalogPlatformsForContext,
  normalizePlatformForContext,
  pickDefaultDriveForCatalogContext,
  shouldAllowFtpInCatalogContext,
} from "../../infrastructure/catalogConsolePolicy.ts";
import type {
  CatalogConsoleContext,
  PreparedDeviceState,
  XboxOneSeriesDeviceState,
} from "../../services/preparedUsbDetection.ts";

// ── Constants ─────────────────────────────────────────────────────────────────

const PLATFORMS = ALL_CATALOG_PLATFORMS;

const SOURCES = [
  { id: "unified", label: "Catálogo Online" },
  { id: "local",   label: "Biblioteca Local" },
];

const METHODS   = [
  { id: "god",     label: "GOD",     desc: "ISO → Games on Demand" },
  { id: "content", label: "Conteúdo (DLC/Multidisco)", desc: "Pasta de conteúdo (árvore de DLC)" },
  { id: "xex",     label: "XEX",     desc: "Pasta solta (default.xex)" },
];

// ── Small helpers ─────────────────────────────────────────────────────────────

function CenteredOverlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-3 text-muted-foreground min-h-0">
      {children}
    </div>
  );
}

// Pill-style toggle button (source / platform tabs)
interface PillBtnProps {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}

function PillBtn({ active, onClick, children, className }: PillBtnProps) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "shrink-0 px-3 py-1 text-[11px] rounded-full whitespace-nowrap transition-colors",
        "focus:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        active
          ? "bg-primary text-primary-foreground font-semibold"
          : "text-muted-foreground hover:text-foreground bg-muted/50 hover:bg-muted",
        className
      )}
    >
      {children}
    </button>
  );
}

// ── Cover art placeholder / loader ────────────────────────────────────────────

interface CoverArtProps {
  dataUrl?: string | null;
  name: string;
  size?: number;
}

function CoverArt({ dataUrl, name, size = 100 }: CoverArtProps) {
  return (
    <div
      className="relative shrink-0 rounded-lg overflow-hidden border border-border bg-muted"
      style={{ width: size, aspectRatio: "3/4" }}
    >
      {dataUrl === undefined ? (
        <div className="absolute inset-0 bg-gradient-to-r from-muted via-accent/30 to-muted animate-pulse" />
      ) : dataUrl === null ? (
        <div className="absolute inset-0 flex items-center justify-center">
          <Gamepad2 className="h-7 w-7 text-border" />
        </div>
      ) : (
        <img
          src={dataUrl}
          alt={name}
          className="absolute inset-0 w-full h-full object-cover"
          draggable={false}
        />
      )}
    </div>
  );
}

// ── Queue dialog (modal overlay) ──────────────────────────────────────────────

interface LocalDrive {
  rootPath: string;       // e.g. "F:/"
  label: string;          // volume label, e.g. "BADAVATAR"
  freeBytes?: number;
  fileSystem?: string;
  preparedState?: PreparedDeviceState;
  xboxOneSeriesState?: XboxOneSeriesDeviceState;
}

/**
 * Explain a queue attempt that failed without saying why. The backend and the
 * IPC handler both guarantee an `error` now, so reaching this means something
 * unforeseen answered instead — report it to telemetry rather than showing the
 * user a message that tells them nothing.
 */
function queueFailureReason(result: any, game: string, ctx?: { isFolder?: boolean }): string {
  if (result?.error) return formatErrorForUser(result.error, { area: "queue", gameName: game, isFolder: ctx?.isFolder });

  let detail: string;
  try { detail = JSON.stringify(result); } catch { detail = String(result); }

  try {
    (window as any).godsendApi?.reportError?.(
      "electron-renderer",
      "BrowsePage.tsx",
      "handleQueue",
      `Queue failed with no reason for "${game}": ${detail}`,
      window.location.href,
      []
    );
  } catch { /* telemetry must never break the dialog */ }

  return formatErrorForUser("", { area: "queue", gameName: game, isFolder: ctx?.isFolder });
}

// A unified destination shown in the queue dialog dropdown.
interface Destination {
  value: string;          // encoded key, unique per option
  label: string;          // text shown to the user
  kind: "local" | "ftp";
  rootPath?: string;      // for local
  drive?: string;         // for ftp (e.g. "Hdd1:")
}

// "F:/" → "F:"
function driveLetterOf(rootPath: string): string {
  const m = rootPath.match(/^([A-Za-z]):/);
  return m ? `${m[1].toUpperCase()}:` : rootPath.replace(/[/\\]+$/, "");
}

// 12.3 GB livres
function freeLabel(freeBytes?: number): string {
  if (typeof freeBytes !== "number" || freeBytes <= 0) return "";
  const gb = freeBytes / (1024 ** 3);
  return gb >= 1 ? ` · ${gb.toFixed(1)} GB livres` : ` · ${Math.round(freeBytes / (1024 ** 2))} MB livres`;
}

function buildDestinations(
  localDrives: LocalDrive[],
  defaultDrive: string,
  ftpDrives: string[],
  catalogContext: CatalogConsoleContext = "all",
): Destination[] {
  const dests: Destination[] = [];
  for (const d of localDrives) {
    const letter = driveLetterOf(d.rootPath);
    const compat = assessDriveForCatalogContext(d, catalogContext);
    const tag = compat.consoleTag ? ` [${compat.consoleTag}]` : "";
    const name = (d.label ? `${letter} — ${d.label}` : `${letter} (pendrive)`) + tag + freeLabel(d.freeBytes);
    dests.push({ value: `local:${d.rootPath}`, label: name, kind: "local", rootPath: d.rootPath });
  }
  const ftp = [...ftpDrives];
  if (defaultDrive && !ftp.includes(defaultDrive)) ftp.unshift(defaultDrive);
  if (ftp.length === 0) {
    ftp.push("Hdd1:");
  }
  for (const d of ftp) {
    dests.push({ value: `ftp:${d}`, label: `Console (FTP): ${d}`, kind: "ftp", drive: d });
  }
  return dests;
}

interface InstalledGame {
  name: string;
  titleId?: string;
  path: string;
  drive: string;
  format: "god" | "xex" | "iso";
  folderName: string;
}

export interface ParsedDiscGame {
  rawName: string;
  baseTitle: string;
  releaseTitle: string;
  discNumber: number;
  discTotal?: number;
  subtitle?: string;
  isMultiDisc: boolean;
}

export interface ReleaseGroup {
  releaseTitle: string;
  baseTitle: string;
  discs: ParsedDiscGame[];
  isMultiDisc: boolean;
  totalDiscs: number;
  /** Discs of this release that no catalog supplies, straight from the backend. */
  missingDiscs: number[];
  /** Ready-made sentence for the missing discs; the same one the delivery message carries. */
  warning?: string;
}

/** One multi-disc release as /browse/releases describes it. */
interface BackendRelease {
  release_title: string;
  discs: { name: string; disc_number: number; subtitle?: string; alternates?: string[] }[];
  disc_count: number;
  missing_discs: number[] | null;
  warning?: string;
}

/** What the backend knows about one catalog name that belongs to a multi-disc release. */
type DiscMembership = BackendDiscMembership<BackendRelease>;

/**
 * Whether the disc grouping for the shown catalog arrived. "failed" is not the same as "no
 * multi-disc release here": with no grouping every name looks like a one-disc game, which is
 * exactly the silent half-download this whole path exists to prevent — so the queue dialog
 * refuses rather than guessing.
 */
type DiscMembershipState = "loading" | "ready" | "failed";

export interface CatalogGameItem {
  displayTitle: string;
  baseTitle: string;
  releases: ReleaseGroup[];
  allRawNames: string[];
  totalDiscs: number;
  isMultiDisc: boolean;
}

interface QueueDialogProps {
  game: string;
  releaseGroup?: ReleaseGroup;
  platform: string;
  source: string;
  cover?: string | null;
  coverLoading?: boolean;
  defaultDrive: string;
  drives: string[];
  localDrives: LocalDrive[];
  installedGames?: InstalledGame[];
  onClose: () => void;
  onQueue?: () => void;
  onNavigateQueue?: () => void;
  simpleMode?: boolean;
  catalogContext?: CatalogConsoleContext;
  onXboxConfigured?: () => void;
  /** Whether the disc grouping for this catalog is in yet. */
  discInfoState: DiscMembershipState;
  /** Re-fetch the grouping after a failure. */
  onRetryDiscInfo: () => void;
}

function QueueDialog({
  game,
  releaseGroup,
  platform,
  source,
  cover,
  defaultDrive,
  drives,
  localDrives,
  installedGames = [],
  onClose,
  onNavigateQueue,
  simpleMode = true,
  catalogContext = "all",
  onXboxConfigured,
  discInfoState,
  onRetryDiscInfo,
}: QueueDialogProps) {
  const hasMethods = source === "local" || (PLATFORMS.find((p) => p.id === platform)?.methods ?? false);
  const allowFtp = shouldAllowFtpInCatalogContext(catalogContext);
  const destinations = buildDestinations(localDrives, defaultDrive, drives, catalogContext);
  const preferredLocal = pickDefaultDriveForCatalogContext(localDrives, catalogContext);
  const initialDestValue = preferredLocal ? `local:${preferredLocal.rootPath}` : (destinations[0]?.value ?? "");
  const [destValue, setDestValue] = useState(initialDestValue);
  const [method, setMethod] = useState("god");
  const [queuing, setQueuing]   = useState(false);
  const [result,  setResult]    = useState<any>(null);
  const [discRec, setDiscRec]   = useState<string | null>(null);
  const selectedDest = destinations.find((d) => d.value === destValue) ?? destinations[0];
  const [destType, setDestType] = useState<"folder" | "local" | "ftp">(localDrives.length > 0 ? "local" : "folder");
  const [chosenFolder, setChosenFolder] = useState("");
  const [showDiscovery, setShowDiscovery] = useState(false);

  const selectedLocalDrive = useMemo(
    () => (destType === "local" && selectedDest?.rootPath
      ? localDrives.find((d) => d.rootPath === selectedDest.rootPath)
      : undefined),
    [destType, selectedDest, localDrives],
  );
  const selectedDriveCompatibility = useMemo(
    () => assessDriveForCatalogContext(selectedLocalDrive, catalogContext),
    [selectedLocalDrive, catalogContext],
  );
  const isBlockedCrossConsoleDrive = destType === "local" && selectedDriveCompatibility.compatible === false;

  const discsToQueue = useMemo(() => {
    if (releaseGroup && Array.isArray(releaseGroup.discs) && releaseGroup.discs.length > 0) {
      return releaseGroup.discs.map((d) => d.rawName);
    }
    return [game];
  }, [releaseGroup, game]);

  const isMultiDiscGame = (releaseGroup && releaseGroup.discs.length > 1) || discsToQueue.length > 1;

  // A release whose missing disc no catalog carries. Around a third of the multi-disc rows are
  // in this state — a region variant whose companion was never listed — and matching across
  // regions would install the wrong disc, so nothing here can complete it. What it must not do
  // is start a download of several gigabytes that ends in a game the console will not boot
  // without saying so first.
  const missingDiscs = releaseGroup?.missingDiscs ?? [];
  const isIncompleteRelease = missingDiscs.length > 0;
  const [acceptedIncomplete, setAcceptedIncomplete] = useState(false);

  // Check if this game is already installed on the selected destination drive
  const isAlreadyOnSelectedDest = useMemo(() => {
    if (destType !== "local" || !selectedDest || selectedDest.kind !== "local" || !selectedDest.rootPath || !installedGames || installedGames.length === 0) {
      return false;
    }
    const destLetter = selectedDest.rootPath.replace(/[/\\]+$/, "").toUpperCase();
    const gameKey = getComparisonKey(getBaseTitle(game));
    return installedGames.some((g) => {
      const gDrive = g.drive.replace(/[/\\]+$/, "").toUpperCase();
      const matchDrive = gDrive.startsWith(destLetter) || destLetter.startsWith(gDrive);
      if (!matchDrive) return false;
      return getComparisonKey(g.name) === gameKey || (g.titleId && game.toUpperCase().includes(g.titleId));
    });
  }, [destType, installedGames, selectedDest, game]);

  // Keep a valid selection when destinations load/refresh.
  useEffect(() => {
    if (destType === "folder") return;
    const matching = destinations.filter((d) => d.kind === destType);
    if (matching.length > 0) {
      if (!matching.some((d) => d.value === destValue)) {
        setDestValue(matching[0].value);
      }
    } else if (destType === "ftp") {
      setDestValue("ftp:Hdd1:");
    }
  }, [destinations, destValue, destType]);

  async function handleSelectFtp() {
    try {
      const conn = await window.godsendApi.getXboxConnection();
      if (!conn || !conn.xboxIp) {
        setShowDiscovery(true);
      } else {
        setDestType("ftp");
      }
    } catch (err) {
      setShowDiscovery(true);
    }
  }

  // Fetch disc-info recommendation for applicable platforms
  useEffect(() => {
    if (!hasMethods) return;
    const probeTarget = discsToQueue[0] || game;
    window.godsendApi.browseGetDiscInfo(probeTarget).then((r: any) => {
      if (r.ok && r.recommendation) {
        setDiscRec(r.recommendation);
        // Auto-select recommended method in Simple Mode
        if (simpleMode) {
          setMethod(r.recommendation);
        }
      }
    }).catch(() => {});
  }, [game, discsToQueue, hasMethods, simpleMode]);

  async function handleChooseFolderAndQueue() {
    if (discInfoState !== "ready") {
      setResult({ ok: false, error: "Aguarde a leitura dos discos deste lançamento antes de baixar." });
      return;
    }
    if (isBlockedCrossConsoleDrive) {
      setResult({
        ok: false,
        error: selectedDriveCompatibility.blockReason || "Este dispositivo pertence a outro console.",
      });
      return;
    }
    if (isIncompleteRelease && !acceptedIncomplete) {
      setResult({ ok: false, error: "Confirme que entendeu o aviso sobre o disco que falta antes de baixar." });
      return;
    }
    setResult(null);

    let targetFolder = "";
    try {
      const pick = await window.godsendApi.browseChooseFolder();
      if (!pick?.ok || !pick?.folder) {
        if (pick && !pick.canceled && pick.error) {
          setResult({ ok: false, error: pick.error });
        }
        return;
      }
      targetFolder = String(pick.folder);
      setChosenFolder(targetFolder);
    } catch (err: any) {
      setResult({
        ok: false,
        error: formatErrorForUser(err, { area: "local-files", isFolder: true }),
      });
      return;
    }

    setQueuing(true);
    try {
      const r = await window.godsendApi.browseQueueGame({
        game,
        games: discsToQueue,
        platform,
        source,
        installType: hasMethods ? method : "god",
        destinationType: "local",
        destinationKind: "folder",
        localRoot: targetFolder,
      });
      setResult(r?.ok ? r : { ok: false, error: queueFailureReason(r, game, { isFolder: true }) });
    } catch (err: any) {
      setResult({
        ok: false,
        error: formatErrorForUser(err, {
          area: "queue",
          gameName: game,
          driveRoot: targetFolder,
          isLocal: true,
          isFolder: true,
        }),
      });
    } finally {
      setQueuing(false);
    }
  }

  async function handleQueue() {
    if (destType === "folder") {
      await handleChooseFolderAndQueue();
      return;
    }
    if (!selectedDest) {
      setResult({ ok: false, error: "Selecione um destino (pasta no PC, pendrive preparado ou console via FTP)." });
      return;
    }
    if (discInfoState !== "ready") {
      setResult({ ok: false, error: "Aguarde a leitura dos discos deste lançamento antes de baixar." });
      return;
    }
    if (isBlockedCrossConsoleDrive) {
      setResult({
        ok: false,
        error: selectedDriveCompatibility.blockReason || "Este dispositivo pertence a outro console.",
      });
      return;
    }
    if (isIncompleteRelease && !acceptedIncomplete) {
      setResult({ ok: false, error: "Confirme que entendeu o aviso sobre o disco que falta antes de baixar." });
      return;
    }
    setQueuing(true);
    setResult(null);

    try {
      const r = await window.godsendApi.browseQueueGame({
        game,
        games: discsToQueue,
        platform,
        source,
        installType: hasMethods ? method : "god",
        destinationType: selectedDest.kind,
        drive: selectedDest.drive,
        localRoot: selectedDest.rootPath,
      });
      setResult(r?.ok ? r : { ok: false, error: queueFailureReason(r, game) });
    } catch (err: any) {
      // A rejected IPC used to leave the dialog spinning forever; surface it.
      setResult({
        ok: false,
        error: formatErrorForUser(err, {
          area: "queue",
          gameName: game,
          driveRoot: selectedDest?.rootPath,
          isLocal: selectedDest?.kind === "local",
        }),
      });
    } finally {
      setQueuing(false);
    }
  }

  const queued = result?.ok;
  const effectiveConsoleTarget =
    catalogContext === "xbox-one-series" || selectedLocalDrive?.xboxOneSeriesState === "preparado-xenia"
      ? "xbox-one-series"
      : "xbox360";
  const queueSuccessFeedback = buildQueueSuccessFeedback({
    isMultiDisc: isMultiDiscGame,
    discCount: discsToQueue.length,
    destinationKind: destType === "folder" ? "folder" : (selectedDest?.kind ?? (destType === "ftp" ? "ftp" : "local")),
    consoleTarget: effectiveConsoleTarget,
  });

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.75)", backdropFilter: "blur(4px)" }}
    >
      <div className="relative bg-background border border-border rounded-xl p-4 w-full max-w-[400px] flex flex-col gap-3 shadow-2xl">

        {/* Close */}
        <button
          onClick={onClose}
          className="absolute top-3 right-3 p-1 rounded text-muted-foreground hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>

        {/* Cover + title */}
        <div className="flex gap-3 items-start pr-6">
          <CoverArt dataUrl={cover} name={game} size={80} />
          <div className="flex-1 min-w-0 pt-0.5">
            <p className="text-[13px] font-semibold text-foreground leading-snug break-words">
              {game}
            </p>
            <div className="flex flex-wrap items-center gap-1.5 mt-1">
              <p className="text-[10px] text-muted-foreground">
                {source === "local"
                  ? "Biblioteca local"
                  : `${PLATFORMS.find((p) => p.id === platform)?.label ?? platform} · ${SOURCES.find((s) => s.id === source)?.label ?? source}`}
              </p>
              {isMultiDiscGame && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-semibold bg-primary/15 text-primary border border-primary/25">
                  <Disc className="h-2.5 w-2.5" /> {discsToQueue.length} Discos
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Multi-disc details if applicable */}
        {isMultiDiscGame && !queued && (
          <div className="bg-muted/40 border border-border/60 rounded-lg p-2.5 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-foreground">
              <span className="flex items-center gap-1.5 text-primary">
                <Disc className="h-3.5 w-3.5" />
                Jogo Multidisco ({discsToQueue.length} Discos)
              </span>
              <span className="text-[9.5px] font-normal text-muted-foreground">Download completo</span>
            </div>
            <p className="text-[10px] text-muted-foreground/90 leading-tight">
              Todos os {discsToQueue.length} discos deste jogo serão baixados e instalados:
            </p>
            <div className="flex flex-col gap-1 mt-0.5 max-h-[90px] overflow-y-auto pr-0.5">
              {(releaseGroup?.discs || discsToQueue.map((g, idx) => ({ rawName: g, discNumber: idx + 1 }))).map((d: any, i: number) => (
                <div key={d.rawName} className="flex items-center justify-between text-[10px] bg-background/80 px-2 py-1 rounded border border-border/40">
                  <span className="font-semibold text-primary">Disco {d.discNumber || (i + 1)}</span>
                  <span className="text-[9.5px] text-muted-foreground truncate max-w-[190px]">
                    {d.subtitle || d.rawName}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* The grouping never arrived. Queueing now would send whichever single name was
            clicked, and a two-disc release would silently arrive as one disc — the exact
            failure this path exists to prevent, so it refuses instead of guessing. */}
        {discInfoState === "failed" && !queued && (
          <div className="bg-destructive/10 border border-destructive/40 rounded-lg p-2.5 flex flex-col gap-1.5">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-destructive">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              Não foi possível verificar os discos deste jogo
            </span>
            <p className="text-[10px] text-muted-foreground leading-snug">
              O servidor local não respondeu quais discos formam este lançamento. Baixar agora
              poderia trazer só um disco de um jogo que precisa de dois.
            </p>
            <Button variant="outline" size="sm" className="h-7 text-[10px] self-start" onClick={onRetryDiscInfo}>
              <RefreshCw className="h-3 w-3 mr-1.5" />Tentar novamente
            </Button>
          </div>
        )}

        {/* Incomplete release — the missing disc is in no catalog, so this has to be said
            before the download starts, not in the delivery message hours later. */}
        {isIncompleteRelease && !queued && (
          <div className="bg-destructive/10 border border-destructive/40 rounded-lg p-2.5 flex flex-col gap-1.5">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-destructive">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              Lançamento incompleto — falta o disco {missingDiscs.join(" e o ")}
            </span>
            <p className="text-[10px] text-foreground/80 leading-snug">
              {releaseGroup?.warning
                ?? `O disco ${missingDiscs.join(" e o ")} deste lançamento não está em nenhum catálogo disponível.`}
            </p>
            <p className="text-[10px] text-muted-foreground leading-snug">
              Baixar só {discsToQueue.length === 1 ? "este disco" : "estes discos"} costuma resultar num jogo
              que não inicia no console. Nenhum catálogo tem o disco que falta sob um título compatível — o de
              outra região instalaria o jogo errado.
            </p>
            <label className="flex items-start gap-2 mt-0.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={acceptedIncomplete}
                onChange={(e) => setAcceptedIncomplete(e.target.checked)}
                className="mt-0.5 h-3 w-3 shrink-0 accent-destructive cursor-pointer"
              />
              <span className="text-[10px] font-medium text-foreground/90 leading-snug">
                Entendi e quero baixar assim mesmo
              </span>
            </label>
          </div>
        )}

        {/* Destination selector: Type toggle (Folder vs USB vs FTP) */}
        {!queued && (
          <div className="flex flex-col gap-2">
            <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
              Onde você quer salvar este jogo?
            </label>
            <div className="flex gap-1.5 bg-muted/35 p-0.5 rounded-lg border border-border/40">
              <button
                type="button"
                onClick={() => { setDestType("folder"); setResult(null); }}
                className={cn(
                  "flex-1 py-1.5 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 transition-all",
                  destType === "folder"
                    ? "bg-sky-600 text-white shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                <span>Pasta no PC</span>
              </button>
              <button
                type="button"
                onClick={() => { setDestType("local"); setResult(null); }}
                className={cn(
                  "flex-1 py-1.5 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 transition-all",
                  destType === "local"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Usb className="h-3.5 w-3.5 shrink-0" />
                <span>{catalogContext === "xbox-one-series" ? "HD / Pendrive (Xenia)" : "Pendrive (USB)"}</span>
              </button>
              {allowFtp && (
                <button
                  type="button"
                  onClick={handleSelectFtp}
                  className={cn(
                    "flex-1 py-1.5 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 transition-all",
                    destType === "ftp"
                      ? "bg-green-600 text-white shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Wifi className="h-3.5 w-3.5 shrink-0" />
                  <span>Enviar via FTP</span>
                </button>
              )}
            </div>

            {destType === "folder" ? (
              <div className="flex flex-col gap-1.5 rounded-lg border border-sky-500/25 bg-sky-500/5 px-3 py-2.5">
                <p className="text-[11px] font-semibold text-sky-300 flex items-center gap-1.5">
                  <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                  Salvar direto no computador (sem pendrive)
                </p>
                <p className="text-[10.5px] text-muted-foreground leading-relaxed">
                  Ao clicar no botão abaixo, abrirá a janela padrão do Windows para você escolher qualquer pasta (Downloads, Documentos, HD externo…) e o jogo será adicionado à fila automaticamente.
                </p>
                {chosenFolder && (
                  <p className="text-[10px] text-sky-200/90 font-mono truncate bg-background/60 border border-border/40 rounded px-2 py-1" title={chosenFolder}>
                    Última pasta selecionada: {chosenFolder}
                  </p>
                )}
              </div>
            ) : destType === "local" ? (
              localDrives.length === 0 ? (
                <p className="text-[10.5px] text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-md px-2.5 py-2 leading-relaxed">
                  Nenhum pendrive ou HD local encontrado. Conecte um dispositivo preparado no seu computador ou escolha <strong>Pasta no PC</strong> ao lado para salvar direto no computador.
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <div className="relative">
                    <select
                      value={destValue}
                      onChange={(e) => setDestValue(e.target.value)}
                      className={cn(
                        "w-full appearance-none bg-muted border border-border rounded-md",
                        "px-2.5 pr-7 py-1.5 text-[12px] text-foreground focus:outline-none",
                        "focus-visible:ring-1 focus-visible:ring-ring"
                      )}
                    >
                      {destinations.filter((d) => d.kind === "local").map((d) => (
                        <option key={d.value} value={d.value}>{d.label}</option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                  </div>
                  <p className="text-[9.5px] text-muted-foreground/70 flex items-center gap-1">
                    <Usb className="h-3 w-3 shrink-0 text-muted-foreground" />
                    O jogo será gravado direto no dispositivo USB conectado.
                  </p>
                  {isBlockedCrossConsoleDrive && (
                    <div className="rounded-md border border-amber-500/45 bg-amber-950/30 px-2.5 py-2 text-[10.5px] leading-snug text-amber-200 flex items-start gap-2">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" />
                      <span>{selectedDriveCompatibility.blockReason}</span>
                    </div>
                  )}
                </div>
              )
            ) : (
              <div className="flex flex-col gap-1.5">
                <div className="relative">
                  <select
                    value={destValue}
                    onChange={(e) => setDestValue(e.target.value)}
                    className={cn(
                      "w-full appearance-none bg-muted border border-border rounded-md",
                      "px-2.5 pr-7 py-1.5 text-[12px] text-foreground focus:outline-none",
                      "focus-visible:ring-1 focus-visible:ring-ring"
                    )}
                  >
                    {destinations.filter((d) => d.kind === "ftp").map((d) => (
                      <option key={d.value} value={d.value}>{d.label}</option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                </div>
                <p className="text-[9.5px] text-muted-foreground/70 flex items-center gap-1">
                  <Wifi className="h-3 w-3 shrink-0 text-green-400" />
                  O jogo será enviado para o Xbox 360 através da rede local.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Install method (GOD / Content / XEX) — only for applicable platforms */}
        {hasMethods && !queued && !simpleMode && (
          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
              Método de instalação
            </label>
            <div className="flex gap-1.5">
              {METHODS.map((m) => {
                const recommended = discRec === m.id;
                return (
                  <button
                    key={m.id}
                    onClick={() => setMethod(m.id)}
                    title={m.desc + (recommended ? " · Recomendado" : "")}
                    className={cn(
                      "flex-1 py-1 text-[11px] rounded-md border transition-colors",
                      method === m.id
                        ? "bg-primary/20 border-primary/50 text-primary font-semibold"
                        : "bg-muted border-border text-muted-foreground hover:text-foreground",
                      recommended && method !== m.id && "border-yellow-500/40"
                    )}
                  >
                    {m.label}
                    {recommended && (
                      <span className="block text-[8px] text-yellow-400/80 leading-none">
                        rec
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Already downloaded notice */}
        {isAlreadyOnSelectedDest && !queued && (
          <div className="flex items-center gap-2 p-2.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] leading-tight">
            <Check className="h-4 w-4 shrink-0 stroke-[2.5]" />
            <span>Este jogo já está gravado nesta unidade ({selectedDest.label ? `${selectedDest.label} - ${selectedDest.rootPath}` : selectedDest.rootPath}). Você pode reinstalá-lo se desejar.</span>
          </div>
        )}

        {/* Result message */}
        {result && (
          result.ok ? (
            <div
              role="status"
              className="text-[11px] px-2.5 py-2 rounded-md text-center leading-snug break-words bg-green-500/10 text-green-400 border border-green-500/20 flex flex-col gap-1"
            >
              <span className="font-semibold">{queueSuccessFeedback.headline}</span>
              <span className="text-green-300/90">{queueSuccessFeedback.guidance}</span>
              {destType === "folder" && chosenFolder && (
                <span className="text-[10px] font-mono text-green-200/80 break-all pt-0.5">
                  Pasta: {chosenFolder}
                </span>
              )}
            </div>
          ) : (
            <p className="text-[11px] px-2 py-1.5 rounded-md text-center leading-snug break-words bg-red-500/10 text-red-400 border border-red-500/20">
              {result.error}
            </p>
          )
        )}

        {/* Queue button */}
        {!queued ? (
          <Button
            className="w-full font-semibold"
            disabled={queuing || discInfoState !== "ready" || isBlockedCrossConsoleDrive || (isIncompleteRelease && !acceptedIncomplete)}
            onClick={handleQueue}
          >
            {queuing
              ? <><Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />Enfileirando {discsToQueue.length > 1 ? `${discsToQueue.length} discos…` : "…"}</>
              : discInfoState === "loading"
                ? <><Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />Verificando os discos deste jogo…</>
                : discInfoState === "failed"
                ? <><AlertTriangle className="h-3.5 w-3.5 mr-1.5" />Discos não verificados</>
                : isIncompleteRelease && !acceptedIncomplete
                ? <><AlertTriangle className="h-3.5 w-3.5 mr-1.5" />Confirme o aviso acima para continuar</>
                : destType === "folder"
                  ? isMultiDiscGame
                    ? <><FolderOpen className="h-3.5 w-3.5 mr-1.5" />Escolher pasta e baixar todos os {discsToQueue.length} discos</>
                    : <><FolderOpen className="h-3.5 w-3.5 mr-1.5" />Salvar em uma pasta…</>
                : isAlreadyOnSelectedDest
                  ? <><RefreshCw className="h-3.5 w-3.5 mr-1.5" />Adicionar à fila novamente</>
                  : isMultiDiscGame
                    ? <><Download className="h-3.5 w-3.5 mr-1.5" />Baixar todos os {discsToQueue.length} discos</>
                    : <><Download className="h-3.5 w-3.5 mr-1.5" />Adicionar à fila</>
            }
          </Button>
        ) : (
          <div className="flex gap-2">
            {onNavigateQueue && (
              <Button
                className="flex-1 font-semibold"
                onClick={() => {
                  onClose();
                  onNavigateQueue();
                }}
              >
                {queueSuccessFeedback.goToQueueLabel}
              </Button>
            )}
            <Button
              variant="outline"
              className={onNavigateQueue ? "flex-1" : "w-full"}
              onClick={onClose}
            >
              {queueSuccessFeedback.dismissLabel}
            </Button>
          </div>
        )}
      </div>

      {showDiscovery && (
        <XboxDiscoveryModal
          onClose={() => setShowDiscovery(false)}
          onSuccess={(detectedIp) => {
            setTimeout(() => {
              setShowDiscovery(false);
              setDestType("ftp");
              if (onXboxConfigured) {
                onXboxConfigured();
              }
            }, 1500);
          }}
        />
      )}
    </div>
  );
}

// ── Xbox Discovery Modal Component ───────────────────────────────────────────
interface XboxDiscoveryModalProps {
  onClose: () => void;
  onSuccess: (detectedIp: string) => void;
}

function XboxDiscoveryModal({ onClose, onSuccess }: XboxDiscoveryModalProps) {
  const [scanState, setScanState] = useState<"idle" | "checking" | "scanning" | "connecting" | "success" | "not-found" | "error">("idle");
  const [statusMsg, setStatusMsg] = useState("");
  const [manualIp, setManualIp] = useState("");
  const [isManualInputVisible, setIsManualInputVisible] = useState(false);

  const handleAutoDiscovery = async () => {
    setScanState("checking");
    setStatusMsg("Obtendo endereço de IP do seu computador...");
    
    try {
      const localIp = await window.godsendApi.getLocalIp();
      if (!localIp || localIp === "127.0.0.1") {
        setScanState("not-found");
        setStatusMsg("Não foi possível detectar a rede local. Verifique sua conexão.");
        return;
      }
      
      const ipParts = localIp.split(".");
      if (ipParts.length !== 4) {
        setScanState("not-found");
        setStatusMsg("Subrede inválida detectada.");
        return;
      }
      
      const subnet = ipParts.slice(0, 3).join(".");
      setScanState("scanning");
      setStatusMsg(`Procurando Xbox 360 na sua subrede (${subnet}.X)...`);
      
      const savedConn = await window.godsendApi.getXboxConnection().catch(() => null);
      const ftpUser = savedConn?.ftpUser?.trim() || "xboxftp";
      const ftpPassword = typeof savedConn?.ftpPassword === "string" ? savedConn.ftpPassword : "xboxftp";
      const ftpScriptsPath = savedConn?.ftpScriptsPath?.trim() || "/Hdd1/Aurora/User/Scripts/Utility/GODSend";
      const usingDefaultCreds = ftpUser === "xboxftp" && ftpPassword === "xboxftp";

      const scanRes = await window.godsendApi.ftpScanPorts(subnet);
      const selection = await selectXboxCandidateFromScan(
        scanRes,
        (ip) =>
          window.godsendApi.ftpTestConnection({
            xboxIp: ip,
            ftpUser,
            ftpPassword,
          }),
        (msg) => {
          setScanState("connecting");
          setStatusMsg(msg);
        },
        { usingDefaultCreds },
      );

      if (!selection.ok || !selection.ip) {
        setScanState(selection.state || "not-found");
        setStatusMsg(selection.message || formatDiscoveryFailureMessage({ source: "auto", usingDefaultCreds }));
        return;
      }

      const detectedIp = selection.ip;
      setScanState("connecting");
      setStatusMsg(`Configurando conexão e enviando scripts para ${detectedIp}...`);

      await window.godsendApi.setXboxConnection({
        xboxIp: detectedIp,
        ftpUser,
        ftpPassword,
        ftpScriptsPath,
        skipRestart: true,
      });

      const uploadRes = await window.godsendApi.ftpAuroraScripts({
        xboxIp: detectedIp,
        ftpUser,
        ftpPassword,
        ftpScriptsPath,
      });

      if (uploadRes.ok) {
        setScanState("success");
        setStatusMsg(`Conectado com sucesso ao Xbox 360 (${detectedIp})!`);
        onSuccess(detectedIp);
      } else {
        setScanState("not-found");
        setStatusMsg(`Conectado ao IP ${detectedIp}, mas os scripts da Aurora não foram enviados: ${uploadRes.error}`);
      }
    } catch (err: any) {
      setScanState("error");
      setStatusMsg(formatErrorForUser(err, { area: "ftp" }));
    }
  };

  const handleManualConnect = async () => {
    const normalized = normalizeXboxFtpHost(manualIp);
    if (!normalized.ok || !normalized.host) {
      if (normalized.reason === "missing_ip") return;
      setScanState("error");
      setStatusMsg(formatDiscoveryFailureMessage({ source: "manual", reason: "invalid_ip" }));
      return;
    }
    const targetIp = normalized.host;
    setScanState("connecting");
    setStatusMsg(`Tentando conectar ao IP ${targetIp}...`);

    try {
      const savedConn = await window.godsendApi.getXboxConnection().catch(() => null);
      const ftpUser = savedConn?.ftpUser?.trim() || "xboxftp";
      const ftpPassword = typeof savedConn?.ftpPassword === "string" ? savedConn.ftpPassword : "xboxftp";
      const ftpScriptsPath = savedConn?.ftpScriptsPath?.trim() || "/Hdd1/Aurora/User/Scripts/Utility/GODSend";
      const usingDefaultCreds = ftpUser === "xboxftp" && ftpPassword === "xboxftp";

      const testRes = await window.godsendApi.ftpTestConnection({
        xboxIp: targetIp,
        ftpUser,
        ftpPassword,
      });

      if (!testRes.ok) {
        setScanState("error");
        setStatusMsg(
          formatDiscoveryFailureMessage({
            ip: targetIp,
            source: "manual",
            reason: testRes.reason,
            error: testRes.error,
            usingDefaultCreds,
          }),
        );
        return;
      }

      await window.godsendApi.setXboxConnection({
        xboxIp: targetIp,
        ftpUser,
        ftpPassword,
        ftpScriptsPath,
        skipRestart: true,
      });

      const uploadRes = await window.godsendApi.ftpAuroraScripts({
        xboxIp: targetIp,
        ftpUser,
        ftpPassword,
        ftpScriptsPath,
      });

      if (uploadRes.ok) {
        setScanState("success");
        setStatusMsg(`Conectado com sucesso ao Xbox 360 (${targetIp})!`);
        onSuccess(targetIp);
      } else {
        setScanState("error");
        setStatusMsg(`Conexão estabelecida, mas os scripts da Aurora não foram enviados: ${uploadRes.error}`);
      }
    } catch (err: any) {
      setScanState("error");
      setStatusMsg(formatErrorForUser(err, { area: "ftp" }));
    }
  };

  useEffect(() => {
    handleAutoDiscovery();
  }, []);

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.85)", backdropFilter: "blur(6px)" }}
    >
      <div className="relative bg-background border border-border rounded-xl p-5 w-full max-w-[340px] flex flex-col gap-4 shadow-2xl">
        <button
          onClick={onClose}
          className="absolute top-3 right-3 p-1 rounded text-muted-foreground hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="border-b border-border/40 pb-2 flex items-center gap-1.5">
          <Wifi className="h-4 w-4 text-[#22c55e]" />
          <span className="text-[13px] font-semibold text-foreground">
            Conexão Automática de Rede
          </span>
        </div>

        <div className="flex flex-col items-center justify-center py-4 text-center">
          {(scanState === "checking" || scanState === "scanning" || scanState === "connecting") && (
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="h-8 w-8 text-[#22c55e] animate-spin" />
              <p className="text-[12.5px] text-foreground font-medium">{statusMsg}</p>
              <p className="text-[10.5px] text-muted-foreground max-w-xs">
                Certifique-se de que o Xbox está ligado na mesma rede Wi-Fi e com a tela do Aurora aberta.
              </p>
            </div>
          )}

          {scanState === "success" && (
            <div className="flex flex-col items-center gap-3">
              <CheckCircle2 className="h-8 w-8 text-green-400" />
              <p className="text-[12.5px] text-green-400 font-semibold">{statusMsg}</p>
              <p className="text-[10.5px] text-muted-foreground max-w-xs leading-relaxed">
                Conexão de rede testada e scripts do Aurora configurados. Continuando o envio...
              </p>
            </div>
          )}

          {(scanState === "not-found" || scanState === "error") && (
            <div className="flex flex-col items-center gap-3 w-full">
              <AlertTriangle className="h-8 w-8 text-yellow-500" />
              <p className="text-[12.5px] text-yellow-500 font-medium">{statusMsg}</p>
              <p className="text-[10.5px] text-muted-foreground leading-relaxed">
                Na Aurora do Xbox 360, aperte o botão Back na tela de capas para conferir o IP Address do console.
              </p>
              <div className="flex gap-2 mt-2">
                <Button onClick={handleAutoDiscovery} variant="outline" size="sm" className="h-8 text-[11px]">
                  <RefreshCw className="h-3 w-3 mr-1" />
                  Tentar Novamente
                </Button>
                <Button onClick={() => setIsManualInputVisible(!isManualInputVisible)} variant="ghost" size="sm" className="h-8 text-[11px]">
                  Digitar IP
                </Button>
              </div>
            </div>
          )}
        </div>

        {(isManualInputVisible || scanState === "error" || scanState === "not-found") && (
          <div className="border-t border-border/30 pt-3 w-full">
            <label className="block text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-1">
              Endereço de IP do Xbox (Back na Aurora → IP Address)
            </label>
            <div className="flex gap-2">
              <Input
                type="text"
                placeholder="Ex: 192.168.1.50"
                value={manualIp}
                onChange={(e) => setManualIp(e.target.value)}
                className="text-[12px] h-8"
              />
              <Button onClick={handleManualConnect} disabled={!manualIp.trim() || scanState === "connecting"} size="sm" className="h-8 text-[11px]">
                Conectar
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Helpers & Version Selection dialog ────────────────────────────────────────

// Disc numbers, release titles and disc membership are NOT parsed here. They come from
// /browse/releases, which runs the same code /trigger uses to enqueue companion discs. The
// parser that used to live here had drifted from it — it demanded the literal word "Disc"
// inside the role group and never looked at bracketed tags — and on the packaged Xbox 360
// catalogs it left 172 releases holding a single disc where the backend left 85. The view has
// no offline mode to justify a second implementation: the catalog on screen came from that
// same server.

function getBaseTitle(raw: string): string {
  return raw
    .replace(/\s*\(.*?\)/g, "")
    .replace(/\s*\[.*?\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}


function getComparisonKey(baseTitle: string): string {
  let key = baseTitle.toLowerCase();
  
  // Replacements for localized/different spellings
  key = key.replace(/\bbrasil\b/g, "brazil");
  key = key.replace(/\ba era do gelo\b/g, "ice age");
  key = key.replace(/\bac\b/g, "assassin's creed");
  key = key.replace(/\bacdc\b/g, "ac/dc");
  
  // Roman numerals to Arabic numbers
  key = key.replace(/\bxv\b/g, "15");
  key = key.replace(/\bxiv\b/g, "14");
  key = key.replace(/\bxiii\b/g, "13");
  key = key.replace(/\bxii\b/g, "12");
  key = key.replace(/\bxi\b/g, "11");
  key = key.replace(/\bx\b/g, "10");
  key = key.replace(/\bix\b/g, "9");
  key = key.replace(/\bviii\b/g, "8");
  key = key.replace(/\bvii\b/g, "7");
  key = key.replace(/\bvi\b/g, "6");
  key = key.replace(/\biv\b/g, "4");
  key = key.replace(/\biii\b/g, "3");
  key = key.replace(/\bii\b/g, "2");
  key = key.replace(/\bv\b/g, "5"); // after iv, vi, vii, viii, xv, xiv, xiii, xii, xi, ix since they contain v

  // Strip trailing region suffixes from comparison key (e.g. "Game Name Asia" or "Game Name Asia RF")
  let prevKey = "";
  while (key !== prevKey) {
    prevKey = key;
    key = key.replace(/\b(aus|usa|eur|pal|uk|jp|jpn|rf|regionfree|region\s+free|asia|ntsc|kor|chn|eng|spa|ger|fra|ita|rus|por|free)$/g, "").trim();
  }

  // Remove all non-alphanumeric characters for robust comparison
  return key.replace(/[^a-z0-9]/g, "");
}

interface VersionSelectDialogProps {
  baseTitle: string;
  releases: ReleaseGroup[];
  onClose: () => void;
  onSelect: (release: ReleaseGroup) => void;
}

function VersionSelectDialog({ baseTitle, releases, onClose, onSelect }: VersionSelectDialogProps) {
  const [cover, setCover] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    window.godsendApi.browseFetchCover(baseTitle).then((r: any) => {
      setCover(r.ok ? r.dataUrl : null);
    }).catch(() => setCover(null));
  }, [baseTitle]);

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.75)", backdropFilter: "blur(4px)" }}
    >
      <div className="relative bg-background border border-border rounded-xl p-4 w-full max-w-[360px] flex flex-col gap-3 shadow-2xl max-h-[90%]">
        
        {/* Close */}
        <button
          onClick={onClose}
          className="absolute top-3 right-3 p-1 rounded text-muted-foreground hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>

        {/* Header: Cover + baseTitle */}
        <div className="flex gap-3 items-start pr-6 border-b border-border/50 pb-3">
          <CoverArt dataUrl={cover} name={baseTitle} size={80} />
          <div className="flex-1 min-w-0 pt-0.5">
            <p className="text-[13px] font-semibold text-foreground leading-snug break-words">
              {baseTitle}
            </p>
            <p className="text-[10px] text-muted-foreground mt-1">
              Várias versões disponíveis (regiões ou edições diferentes). Clique em uma para escolher onde salvar (pasta no PC, pendrive ou Xbox):
            </p>
          </div>
        </div>

        {/* Scrollable List of Versions */}
        <ScrollArea className="flex-1 overflow-y-auto max-h-[250px] pr-1">
          <div className="flex flex-col gap-1.5 py-1">
            {releases.map((rel) => (
              <button
                key={rel.releaseTitle}
                onClick={() => onSelect(rel)}
                className={cn(
                  "w-full text-left p-2.5 rounded-lg border border-border bg-muted/30 hover:bg-accent/40 active:bg-accent hover:border-accent transition-all",
                  "focus:outline-none focus-visible:ring-1 focus-visible:ring-ring text-[11px] font-medium leading-relaxed break-words text-foreground/90 hover:text-foreground",
                  "flex flex-col gap-1"
                )}
              >
                <span>{rel.releaseTitle}</span>
                {rel.isMultiDisc && rel.totalDiscs > 1 && rel.missingDiscs.length === 0 && (
                  <span className="inline-flex items-center gap-1 text-[9.5px] text-primary font-semibold">
                    <Disc className="h-3 w-3" /> {rel.totalDiscs} Discos incluídos
                  </span>
                )}
                {/* Marked here as well as in the queue dialog: the versions of a game sit side
                    by side in this list, so a complete one is often one row away. */}
                {rel.missingDiscs.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-[9.5px] text-destructive font-semibold">
                    <AlertTriangle className="h-3 w-3" /> Incompleto — falta o disco {rel.missingDiscs.join(" e o ")}
                  </span>
                )}
              </button>
            ))}
          </div>
        </ScrollArea>
      </div>
    </div>
  );
}

// ── Lazy loading Intersection Observer Hook ──────────────────────────────────

function useIntersectionObserver<T extends HTMLElement>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [isIntersecting, setIsIntersecting] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsIntersecting(true);
          observer.unobserve(el);
        }
      },
      { rootMargin: "100px" }
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  return [ref, isIntersecting];
}

// ── Local library game card ──────────────────────────────────────────────────

interface LocalGameCardProps {
  name: string;
  onClick: () => void;
  onCoverStatus?: (name: string, status: CoverStatus) => void;
  isDownloaded?: boolean;
  installedInfo?: InstalledGame;
  isMultiDisc?: boolean;
  totalDiscs?: number;
  versionCount?: number;
}

function LocalGameCard({ name, onClick, onCoverStatus, isDownloaded, installedInfo, isMultiDisc, totalDiscs, versionCount }: LocalGameCardProps) {
  const [cover, setCover] = useState<string | null | undefined>(undefined);
  const [ref, isVisible] = useIntersectionObserver<HTMLButtonElement>();

  useEffect(() => {
    if (!isVisible) return undefined;

    let active = true;
    const timeoutId = setTimeout(() => {
      window.godsendApi.browseFetchCover(name).then((r: any) => {
        if (active) {
          const has = Boolean(r?.ok && r?.dataUrl);
          setCover(has ? r.dataUrl : null);
          onCoverStatus?.(name, has ? "has" : "none");
        }
      }).catch(() => {
        if (active) {
          setCover(null);
          onCoverStatus?.(name, "none");
        }
      });
    }, 150); // 150ms debounce para evitar requests em rolagem rápida

    return () => {
      active = false;
      clearTimeout(timeoutId);
    };
  }, [name, isVisible, onCoverStatus]);

  return (
    <button
      ref={ref}
      onClick={onClick}
      className="group flex flex-col gap-1 rounded-lg p-1.5 hover:bg-accent/40 active:bg-accent transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-ring text-left"
    >
      <div
        className="relative w-full rounded-lg overflow-hidden border border-border bg-muted"
        style={{ aspectRatio: "3/4" }}
      >
        {cover === undefined ? (
          <div className="absolute inset-0 bg-gradient-to-r from-muted via-accent/30 to-muted animate-pulse" />
        ) : cover ? (
          <img
            src={cover}
            alt={name}
            className="absolute inset-0 w-full h-full object-cover"
            draggable={false}
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <Gamepad2 className="h-7 w-7 text-border" />
          </div>
        )}

        {/* Multi-disc badge in top-left */}
        {isMultiDisc && totalDiscs && totalDiscs > 1 && (
          <div className="absolute top-1 left-1 z-10 pointer-events-none">
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[8.5px] font-bold bg-primary text-primary-foreground shadow-sm backdrop-blur-xs">
              <Disc className="h-2.5 w-2.5 stroke-[2.5]" /> {totalDiscs} Discos
            </span>
          </div>
        )}

        {/* Downloaded badge in top-right */}
        {isDownloaded && (
          <div className="absolute top-1 right-1 z-10 pointer-events-none">
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-600 text-white shadow-sm">
              <Check className="h-2.5 w-2.5 stroke-[3]" /> Baixado
            </span>
          </div>
        )}

        {/* Format badge in bottom-left if local */}
        {installedInfo && (
          <div className="absolute bottom-1 left-1 z-10 pointer-events-none">
            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[8px] font-mono font-bold bg-black/75 text-white/90 uppercase backdrop-blur-xs">
              {installedInfo.format}
            </span>
          </div>
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-center pb-2">
          {isDownloaded ? (
            <span className="flex items-center gap-1 text-[10px] text-emerald-300 font-semibold px-2 py-0.5 rounded bg-black/60 backdrop-blur-xs">
              <Check className="h-3 w-3 stroke-[3]" /> Baixado
            </span>
          ) : (
            <Download className="h-4 w-4 text-white/80" />
          )}
        </div>
      </div>
      <span className="text-[10px] leading-tight text-foreground/80 group-hover:text-foreground text-center line-clamp-2 min-h-[2lh] w-full">
        {name}
      </span>
      {installedInfo && (
        <span className="text-[9px] text-muted-foreground/70 text-center truncate px-0.5 -mt-1 w-full">
          {installedInfo.drive}
        </span>
      )}
    </button>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

interface BrowsePageProps {
  simpleMode?: boolean;
  catalogContext?: CatalogConsoleContext;
  onNavigateQueue?: () => void;
  onNavigateHome?: () => void;
}

export default function BrowsePage({
  simpleMode = true,
  catalogContext = "all",
  onNavigateQueue,
  onNavigateHome,
}: BrowsePageProps) {
  const visiblePlatforms = useMemo(
    () => catalogPlatformsForContext(catalogContext),
    [catalogContext],
  );
  const [source,   setSource]   = useState("unified");
  const [platform, setPlatform] = useState(() => normalizePlatformForContext("xbox360", catalogContext));

  useEffect(() => {
    setPlatform((current) => normalizePlatformForContext(current, catalogContext));
  }, [catalogContext]);
  const [status,   setStatus]   = useState("idle");  // idle|loading|cache-building|ready|empty|error
  const [loadError, setLoadError] = useState("");
  const [games,    setGames]    = useState<string[]>([]);
  // Disc membership per catalog name, as the backend groups it. A name that is absent belongs
  // to no multi-disc release, which is the same thing as being a one-disc game.
  const [discMembership, setDiscMembership] = useState<Map<string, DiscMembership>>(new Map());
  const [discMembershipState, setDiscMembershipState] = useState<DiscMembershipState>("loading");
  const [cacheProgress, setCacheProgress] = useState<{ loaded: number; total: number } | null>(null);
  const [filter,   setFilter]   = useState("");
  const [sortOrder, setSortOrder] = useState<CatalogSortOrder>("popular");
  const [coverStatusMap, setCoverStatusMap] = useState<Record<string, CoverStatus>>({});
  const [coverHintSet, setCoverHintSet] = useState<Set<string>>(() => new Set());
  const [defaultDrive, setDefaultDrive] = useState("");

  const [selected,     setSelected]     = useState<string | null>(null);
  const [selectedReleaseGroup, setSelectedReleaseGroup] = useState<ReleaseGroup | undefined>(undefined);
  const [cover,        setCover]        = useState<string | null | undefined>(undefined);
  const [drives,       setDrives]       = useState<string[]>([]);
  const [localDrives,  setLocalDrives]  = useState<LocalDrive[]>([]);
  const [installedGames, setInstalledGames] = useState<InstalledGame[]>([]);
  const filterRef = useRef<HTMLInputElement>(null);

  const isLocal = source === "local";

  // Load local prepared drives (primary), plus default + FTP drives (secondary),
  // and scan for installed games on USB drives/local storage.
  const refreshDestinations = useCallback(() => {
    window.godsendApi.toolsBadAvatarListDrives().then((r: any) => {
      const list = (r?.ok && Array.isArray(r.drives)) ? r.drives : [];
      setLocalDrives(list.map((d: any) => ({
        rootPath: String(d.rootPath || ""),
        label: String(d.label || ""),
        freeBytes: typeof d.freeBytes === "number" ? d.freeBytes : undefined,
        fileSystem: typeof d.fileSystem === "string" ? d.fileSystem : undefined,
        preparedState: d.preparedState,
        xboxOneSeriesState: d.xboxOneSeriesState,
      })).filter((d: LocalDrive) => d.rootPath));
    }).catch(() => setLocalDrives([]));

    window.godsendApi.browseGetInstalledGames().then((r: any) => {
      if (r?.ok && Array.isArray(r.games)) {
        setInstalledGames(r.games);
      }
    }).catch(() => setInstalledGames([]));

    window.godsendApi.getDefaultXboxDrive().then((d: string) => {
      if (d) setDefaultDrive(d);
    }).catch(() => {});
    window.godsendApi.listXboxDrives().then((r: any) => {
      if (r?.ok && Array.isArray(r.drives) && r.drives.length > 0) {
        setDrives(r.drives);
      }
    }).catch(() => {});
  }, []);

  useEffect(() => { refreshDestinations(); }, [refreshDestinations]);

  // Re-scan destinations whenever the queue dialog opens (a pendrive may have
  // just been prepared/plugged in).
  useEffect(() => { if (selected) refreshDestinations(); }, [selected, refreshDestinations]);

  // Auto-load when platform or source changes
  useEffect(() => {
    loadGames();
  }, [platform, source]);

  // Ask the backend how this platform's catalog splits into multi-disc releases. It is keyed by
  // platform only — the same union of provider caches /trigger searches for companion discs —
  // so switching between sources does not need to re-fetch it.
  const loadDiscMembership = useCallback(async (plat: string) => {
    setDiscMembershipState("loading");
    let membership = new Map<string, DiscMembership>();
    try {
      const r = await window.godsendApi.browseGetReleaseGroups({ platform: plat });
      // The IPC handler catches its own errors and answers { ok: false }, so a failure arrives
      // here as a value, not as a throw. Reading only `releases` would turn every failure into
      // "no multi-disc release on this platform" — the map would be empty, every game would
      // look like a one-disc game, and the warning would never appear.
      if (!r?.ok || !Array.isArray(r.releases)) {
        setDiscMembershipState("failed");
        setDiscMembership(membership);
        return;
      }
      membership = buildDiscMembership(r.releases as BackendRelease[]);
      setDiscMembership(membership);
      setDiscMembershipState("ready");
    } catch {
      setDiscMembership(membership);
      setDiscMembershipState("failed");
    }
  }, []);

  async function loadGames() {
    setStatus("loading");
    setLoadError("");
    setGames([]);
    setDiscMembership(new Map());
    setFilter("");
    setCacheProgress(null);

    // Deliberately NOT awaited. It reaches into the Transfer folder and, on Windows, stats
    // every drive letter from D to Z, so a spun-down external disk or a dead network mapping
    // would hold the whole catalog behind a spinner. The list renders immediately; what waits
    // on the answer is the download button, which the queue dialog keeps disabled until the
    // grouping is in — a release the user cannot click yet is a release they cannot half
    // download.
    void loadDiscMembership(isLocal ? "local" : platform);

    try {
      if (!isLocal) {
        // Background-refresh installed games so badges update reactively without blocking catalog display
        window.godsendApi.browseGetInstalledGames()
          .then((instRes: any) => {
            if (instRes?.ok && Array.isArray(instRes.games)) {
              setInstalledGames(instRes.games);
            }
          })
          .catch(() => {});

        const r = await window.godsendApi.browseGetGames({ platform, source });
        if (!r?.ok) {
          setLoadError(formatErrorForUser(r?.error, { area: "browse", isLocal: false }));
          setStatus("error");
          return;
        }
        if (r.loading) {
          setCacheProgress({ loaded: r.loaded, total: r.total });
          setStatus("cache-building");
          return;
        }
        const backendList = Array.isArray(r.games) ? r.games : [];
        setGames(backendList);
        setStatus(backendList.length === 0 ? "empty" : "ready");
        setTimeout(() => filterRef.current?.focus(), 50);
        return;
      }

      // Local library mode: fetch in parallel
      const [instRes, r] = await Promise.all([
        window.godsendApi.browseGetInstalledGames().catch(() => ({ ok: false, games: [] })),
        window.godsendApi.browseGetGames({ platform: "local", source: "local" })
      ]);

      let localInstalled: InstalledGame[] = [];
      if (instRes?.ok && Array.isArray(instRes.games)) {
        localInstalled = instRes.games;
        setInstalledGames(instRes.games);
      }

      if (!r?.ok) {
        setLoadError(formatErrorForUser(r?.error, { area: "browse", isLocal: true }));
        setStatus("error");
        return;
      }
      if (r.loading) {
        setCacheProgress({ loaded: r.loaded, total: r.total });
        setStatus("cache-building");
        return;
      }
      const backendList = Array.isArray(r.games) ? r.games : [];
      let list: string[] = backendList;
      if (isLocal) {
        const combined = new Set<string>();
        for (const g of localInstalled) {
          combined.add(g.name);
        }
        for (const b of backendList) {
          combined.add(b);
        }
        list = Array.from(combined).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
      }

      setGames(list);
      setStatus(list.length === 0 ? "empty" : "ready");
      setTimeout(() => filterRef.current?.focus(), 50);
    } catch (err: unknown) {
      const technicalMessage = `Falha de comunicação com o aplicativo: ${errorMessage(err)}`;
      setLoadError(formatErrorForUser(err, { area: "browse", isLocal }));
      setStatus("error");
      // Expected backend failures are reported by browse:get-games. An IPC
      // rejection never returns that result, so report it from the renderer.
      try {
        await window.godsendApi.reportError?.(
          "electron-renderer", "BrowsePage.tsx", "loadGames", technicalMessage,
          window.location.href,
          [`platform=${isLocal ? "local" : platform}; source=${source}`, err instanceof Error ? err.stack || technicalMessage : technicalMessage],
        );
      } catch { /* telemetry must never prevent retrying the catalog */ }
    }
  }

  function openGame(name: string, releaseGroup?: ReleaseGroup) {
    setSelected(name);
    setSelectedReleaseGroup(releaseGroup);
    setCover(undefined);
    window.godsendApi.browseFetchCover(name).then((r: any) => {
      setCover(r.ok ? r.dataUrl : null);
    }).catch(() => setCover(null));
  }

  function closeDialog() {
    setSelected(null);
    setSelectedReleaseGroup(undefined);
    setCover(undefined);
  }

  const [versionSelectGame, setVersionSelectGame] = useState<{ baseTitle: string; releases: ReleaseGroup[] } | null>(null);

  const groupedGames = useMemo(() => {
    const map = new Map<string, CatalogGameItem>();
    const shownSet = new Set(games);

    for (const raw of games) {
      // A name the backend did not place in a multi-disc release is a one-disc game, and its
      // own name is the release title.
      const membership = discMembership.get(raw);
      const releaseTitle = membership?.releaseTitle ?? raw;
      const baseTitle = getBaseTitle(releaseTitle);
      const parsed: ParsedDiscGame = {
        rawName: raw,
        baseTitle,
        releaseTitle,
        discNumber: membership?.discNumber ?? 1,
        discTotal: membership?.release.disc_count || undefined,
        subtitle: membership?.subtitle,
        isMultiDisc: membership !== undefined,
      };
      const baseKey = getComparisonKey(baseTitle);

      let catItem = map.get(baseKey);
      if (!catItem) {
        catItem = {
          displayTitle: baseTitle,
          baseTitle,
          releases: [],
          allRawNames: [],
          totalDiscs: 1,
          isMultiDisc: false,
        };
        map.set(baseKey, catItem);
      }

      catItem.allRawNames.push(raw);
      // A second dump of a disc whose chosen dump is also on screen stays in the item (installed
      // badge, search) but is not a disc of the release: counting and queueing it would fetch
      // the same disc twice [[multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21]].
      if (isRedundantAlternate(membership, shownSet)) continue;

      let rel = catItem.releases.find((r) => r.releaseTitle === releaseTitle);
      if (!rel) {
        rel = {
          releaseTitle,
          baseTitle,
          discs: [],
          isMultiDisc: false,
          totalDiscs: 1,
          missingDiscs: membership?.release.missing_discs ?? [],
          warning: membership?.release.warning,
        };
        catItem.releases.push(rel);
      }

      if (!rel.discs.some((d) => d.rawName === raw)) {
        rel.discs.push(parsed);
      }
    }

    for (const item of map.values()) {
      let maxDiscs = 1;
      let hasMulti = false;
      for (const rel of item.releases) {
        rel.discs.sort((a, b) => a.discNumber - b.discNumber);
        if (rel.discs.length > 1 || rel.discs.some((d) => d.isMultiDisc)) {
          rel.isMultiDisc = true;
          // Missing discs count toward the total: a release of two discs whose Disc 1 no
          // catalog carries is still a two-disc release, and saying "1 disco" would hide it.
          rel.totalDiscs = Math.max(
            rel.discs.length,
            rel.discs[0]?.discTotal || 1,
            rel.discs.length + rel.missingDiscs.length,
          );
        } else {
          rel.totalDiscs = 1;
        }
        if (rel.totalDiscs > maxDiscs) maxDiscs = rel.totalDiscs;
        if (rel.isMultiDisc) hasMulti = true;
      }
      item.totalDiscs = maxDiscs;
      item.isMultiDisc = hasMulti;
    }

    return map;
  }, [games, discMembership]);

  const handleCoverStatus = useCallback((name: string, nextStatus: CoverStatus) => {
    setCoverStatusMap((prev) => {
      if (prev[name] === nextStatus) return prev;
      return { ...prev, [name]: nextStatus };
    });
  }, []);

  useEffect(() => {
    const names = Array.from(groupedGames.values()).map((item) => item.displayTitle);
    if (names.length === 0) return;

    let cancelled = false;
    window.godsendApi.browseGetCoverHints?.(names)
      ?.then((res: any) => {
        if (cancelled || !res?.ok) return;
        if (Array.isArray(res.withHint)) {
          setCoverHintSet(new Set(res.withHint));
        }
        const hasList: string[] = Array.isArray(res.hasCover) ? res.hasCover : [];
        const noList: string[] = Array.isArray(res.noCover) ? res.noCover : [];
        if (hasList.length === 0 && noList.length === 0) return;
        setCoverStatusMap((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const n of hasList) {
            if (next[n] !== "has") {
              next[n] = "has";
              changed = true;
            }
          }
          for (const n of noList) {
            if (next[n] !== "none") {
              next[n] = "none";
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      })
      ?.catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [groupedGames]);

  const uniqueBaseTitles = useMemo(() => {
    const items = Array.from(groupedGames.values());
    return sortCatalogItems(items, { sortOrder, coverStatusMap, coverHintSet });
  }, [groupedGames, sortOrder, coverStatusMap, coverHintSet]);

  // The search bar counts every release (each region/version the user can pick), not the
  // grouped cards: a game with EU, JP and USA versions is three titles. A multi-disc release
  // is still one, because it is a single download.
  const totalReleases = useMemo(
    () => uniqueBaseTitles.reduce((sum, item) => sum + item.releases.length, 0),
    [uniqueBaseTitles],
  );

  const filteredBaseTitles = useMemo(() => {
    if (!filter.trim()) {
      return uniqueBaseTitles;
    }
    const f = filter.toLowerCase();
    return uniqueBaseTitles.filter((item) => {
      if (item.displayTitle.toLowerCase().includes(f)) return true;
      if (item.allRawNames.some((n) => n.toLowerCase().includes(f))) return true;
      return item.releases.some((r) => r.releaseTitle.toLowerCase().includes(f));
    });
  }, [uniqueBaseTitles, filter]);

  const { installedComparisonKeys, installedGameMap } = useMemo(() => {
    const keys = new Set<string>();
    const byKey = new Map<string, InstalledGame>();
    for (const g of installedGames) {
      const k = getComparisonKey(g.name);
      keys.add(k);
      byKey.set(k, g);
      if (g.titleId) {
        const tid = g.titleId.toUpperCase();
        keys.add(tid);
        byKey.set(tid, g);
      }
    }
    return { installedComparisonKeys: keys, installedGameMap: byKey };
  }, [installedGames]);

  const getInstalledInfo = useCallback((item: CatalogGameItem) => {
    const baseKey = getComparisonKey(item.displayTitle);
    if (installedGameMap.has(baseKey)) return installedGameMap.get(baseKey);
    for (const raw of item.allRawNames) {
      const k = getComparisonKey(raw);
      if (installedGameMap.has(k)) return installedGameMap.get(k);
    }
    for (const rel of item.releases) {
      const rk = getComparisonKey(rel.releaseTitle);
      if (installedGameMap.has(rk)) return installedGameMap.get(rk);
    }
    return undefined;
  }, [installedGameMap]);

  function handleGameClick(item: CatalogGameItem) {
    if (item.releases.length === 1) {
      openGame(item.releases[0].releaseTitle, item.releases[0]);
    } else if (item.releases.length > 1) {
      setVersionSelectGame({ baseTitle: item.displayTitle, releases: item.releases });
    }
  }

  const effectivePlatform = isLocal ? "local" : platform;

  return (
    <div className="relative flex flex-col h-full p-3 gap-2 overflow-hidden">

      {/* ── Header ── */}
      <header className="flex items-center justify-between gap-2 shrink-0 flex-wrap">
        <div className="flex gap-1">
          {SOURCES.map((s) => (
            <PillBtn
              key={s.id}
              active={source === s.id}
              onClick={() => setSource(s.id)}
            >
              {s.id === "local" && <HardDrive className="inline h-3 w-3 mr-1 -mt-px" />}
              {s.label}
            </PillBtn>
          ))}
        </div>
        <div
          className="flex items-center gap-0.5 bg-muted/40 p-0.5 rounded-full border border-border/50"
          role="group"
          aria-label="Ordenação do catálogo"
        >
          <button
            type="button"
            aria-pressed={sortOrder === "popular"}
            onClick={() => setSortOrder("popular")}
            title="Ordenar pelos mais populares (sem capa por último)"
            className={cn(
              "inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] rounded-full whitespace-nowrap transition-colors",
              "focus:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              sortOrder === "popular"
                ? "bg-primary text-primary-foreground font-semibold shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Flame className="h-3 w-3" />
            <span>Mais populares</span>
          </button>
          <button
            type="button"
            aria-pressed={sortOrder === "alphabetical"}
            onClick={() => setSortOrder("alphabetical")}
            title="Ordenar por ordem alfabética (sem capa por último)"
            className={cn(
              "inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] rounded-full whitespace-nowrap transition-colors",
              "focus:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              sortOrder === "alphabetical"
                ? "bg-primary text-primary-foreground font-semibold shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <ArrowDownAZ className="h-3 w-3" />
            <span>Ordem alfabética</span>
          </button>
        </div>
      </header>

      {/* ── Platform tabs (hidden for local library) ── */}
      {!isLocal && (
        <div className="flex gap-1 overflow-x-auto shrink-0 pb-0.5 no-scrollbar">
          {visiblePlatforms.map((p) => (
            <PillBtn
              key={p.id}
              active={platform === p.id}
              onClick={() => setPlatform(p.id)}
            >
              {p.label}
            </PillBtn>
          ))}
        </div>
      )}

      {/* ── Content area ── */}

      {status === "loading" && (
        <CenteredOverlay>
          <Loader2 className="h-7 w-7 animate-spin text-primary" />
          <p className="text-[13px]">
            {isLocal ? "Lendo a pasta Transfer…" : "Carregando a lista de jogos…"}
          </p>
        </CenteredOverlay>
      )}

      {status === "cache-building" && (
        <CenteredOverlay>
          <Loader2 className="h-7 w-7 animate-spin text-primary" />
          <p className="text-[13px]">Montando o cache…</p>
          {cacheProgress && (
            <p className="text-[11px] text-muted-foreground/70">
              {cacheProgress.loaded} / {cacheProgress.total} obtidos
            </p>
          )}
          <p className="text-[11px] text-muted-foreground/60 max-w-[220px] text-center">
            A primeira carga leva um momento. Volte e tente de novo em instantes.
          </p>
          <Button size="sm" variant="outline" onClick={loadGames} className="mt-1">
            <RefreshCw className="h-3 w-3 mr-1.5" />
            Tentar de novo
          </Button>
        </CenteredOverlay>
      )}

      {status === "error" && (
        <CenteredOverlay>
          <WifiOff className="h-7 w-7 text-muted-foreground" />
          <p className="text-[13px] font-medium text-foreground">
            Não foi possível carregar {isLocal ? "a biblioteca local" : "o catálogo de jogos"}.
          </p>
          {loadError && (
            <div
              role="alert"
              className="text-[11px] font-mono text-muted-foreground max-w-lg max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-center select-text bg-muted/40 border border-border/60 rounded px-3 py-2"
            >
              {loadError}
            </div>
          )}
          <p className="text-[11px] text-muted-foreground/70 max-w-md text-center">
            Verifique se o serviço do GODsend está em execução e se antivírus ou firewall não estão bloqueando conexões locais (127.0.0.1).
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
            <Button size="sm" onClick={loadGames}>
              <RefreshCw className="h-3 w-3 mr-1.5" />
              Tentar de novo
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                window.godsendApi.restartProcess?.().then(() => {
                  setTimeout(loadGames, 1500);
                }).catch(() => {});
              }}
            >
              Reiniciar serviço
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                window.godsendApi.openLogsFolder?.().catch(() => {});
              }}
            >
              Abrir pasta de logs
            </Button>
          </div>
        </CenteredOverlay>
      )}

      {status === "empty" && (
        <CenteredOverlay>
          {isLocal ? (
            <>
              <HardDrive className="h-7 w-7 text-muted-foreground" />
              <p className="text-[13px]">Nenhum jogo encontrado no pendrive ou na pasta Transfer.</p>
              <p className="text-[11px] text-muted-foreground/60 max-w-[280px] text-center">
                Conecte um pendrive preparado com jogos na pasta Games ou adicione arquivos ISO à pasta Transfer para vê-los aqui.
              </p>
            </>
          ) : (
            <>
              <Gamepad2 className="h-7 w-7 text-muted-foreground" />
              <p className="text-[13px]">Nenhum jogo encontrado.</p>
              <p className="text-[11px] text-muted-foreground/60 max-w-[220px] text-center">
                A lista ainda pode estar sendo montada. Tente de novo em instantes.
              </p>
            </>
          )}
          <Button size="sm" onClick={loadGames}>
            <RefreshCw className="h-3 w-3 mr-1.5" />
            {isLocal ? "Reescanear" : "Tentar de novo"}
          </Button>
        </CenteredOverlay>
      )}

      {status === "ready" && (
        <>
          {!isLocal && (
            <div className="flex items-center gap-2 rounded-lg border border-sky-500/20 bg-sky-500/5 px-3 py-1.5 text-[11px] text-muted-foreground shrink-0">
              <Info className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span>
                <strong className="text-foreground">Como baixar:</strong> clique em qualquer jogo abaixo para escolher entre <strong className="text-sky-300">Salvar em uma pasta do computador</strong> (sem precisar de pendrive), gravar no <strong className="text-foreground">Pendrive</strong> ou enviar ao <strong className="text-foreground">Xbox pela rede</strong>.
              </span>
            </div>
          )}

          {/* Search bar */}
          <div className="relative shrink-0">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
            <input
              ref={filterRef}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={`Filtrar ${totalReleases} título${totalReleases === 1 ? "" : "s"}…`}
              className={cn(
                "w-full pl-8 pr-3 py-1.5 text-[12px] rounded-md",
                "bg-muted border border-border text-foreground placeholder:text-muted-foreground",
                "focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              )}
            />
            {filter && (
              <button
                onClick={() => setFilter("")}
                title="Limpar filtro"
                aria-label="Limpar filtro"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Result count hint */}
          {filter && (
            <p className="text-[10px] text-muted-foreground/60 shrink-0 -mt-1 px-0.5">
              {filteredBaseTitles.length} resultado{filteredBaseTitles.length !== 1 ? "s" : ""}
            </p>
          )}

          {/* Game grid (local library) or text list (store) */}
          <ScrollArea className="flex-1 min-h-0">
            {filteredBaseTitles.length === 0 ? (
              <p className="text-[12px] text-muted-foreground text-center py-8">
                No matches for &ldquo;{filter}&rdquo;
              </p>
            ) : (
              <div
                className="grid gap-2 pb-4 pr-1"
                style={{ gridTemplateColumns: "repeat(auto-fill, minmax(100px, 1fr))" }}
              >
                {filteredBaseTitles.map((item) => {
                  const inst = getInstalledInfo(item);
                  return (
                    <LocalGameCard
                      key={item.displayTitle}
                      name={item.displayTitle}
                      onClick={() => handleGameClick(item)}
                      onCoverStatus={handleCoverStatus}
                      isDownloaded={Boolean(inst)}
                      installedInfo={isLocal ? inst : undefined}
                      isMultiDisc={item.isMultiDisc}
                      totalDiscs={item.totalDiscs}
                      versionCount={item.releases.length}
                    />
                  );
                })}
              </div>
            )}
          </ScrollArea>
        </>
      )}

      {/* ── Version Selection Modal ── */}
      {versionSelectGame && (
        <VersionSelectDialog
          baseTitle={versionSelectGame.baseTitle}
          releases={versionSelectGame.releases}
          onClose={() => setVersionSelectGame(null)}
          onSelect={(rel) => {
            setVersionSelectGame(null);
            openGame(rel.releaseTitle, rel);
          }}
        />
      )}

      {/* ── Queue dialog overlay ── */}
      {selected && (
        <QueueDialog
          game={selected}
          releaseGroup={selectedReleaseGroup}
          platform={effectivePlatform}
          source={source}
          cover={cover}
          defaultDrive={defaultDrive}
          drives={drives}
          localDrives={localDrives}
          installedGames={installedGames}
          onClose={closeDialog}
          onNavigateQueue={onNavigateQueue}
          simpleMode={simpleMode}
          catalogContext={catalogContext}
          onXboxConfigured={refreshDestinations}
          discInfoState={discMembershipState}
          onRetryDiscInfo={() => loadDiscMembership(effectivePlatform)}
        />
      )}
    </div>
  );
}
