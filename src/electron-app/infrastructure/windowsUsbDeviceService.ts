import { execFile, spawn } from "child_process";
import { existsSync, writeFileSync, mkdtempSync, rmSync, promises as fsPromises } from "fs";
import http from "http";
import { tmpdir } from "os";
import { join } from "path";
import {
  assertDeviceStillMatches,
  describeVolumeIdentity,
  enrichDeviceSafety,
  isMountManagerVolumeGuid,
  planRevalidationRetry,
  type PhysicalUsbDevice,
  type SafeUsbDevice,
} from "./deviceSafetyPolicy";
import {
  isBackendListening,
  isBackendStarting,
  waitForBackendListening,
} from "./backendReadiness";
import { getGodsendExePath } from "./fileSystem";
import { appendAppEvent } from "./serverLog";
import {
  isExecutableNotFound,
  powerShellExe,
  powerShellMissingMessage,
} from "./windowsSystemExecutables";
import { getConfiguredServerPort } from "../services/settingsService";

const USB_ENUMERATION_TIMEOUT_MS = 12_000;
const REMOVABLE_ENUMERATION_TIMEOUT_MS = 5_000;
const REMOVABLE_RECOVERY_TIMEOUT_MS = 12_000;
const ENUMERATION_RECOVERY_DELAY_MS = 750;
const HEALTH_PROBE_TIMEOUT_MS = 3_000;
const ENUMERATION_TIMEOUT_CEILING_MS = 30_000;
const SLOW_MACHINE_TIMEOUT_FACTOR = 3;
const RECENT_DURATION_SAMPLES = 5;
const SLOW_POWERSHELL_LOG_MS = 2_000;

// Native Win32 enumeration via the local Go backend (HTTP first, one-shot CLI fallback)
// avoids spawning powershell.exe / mountvol.exe / Storage Management altogether.
const BACKEND_USB_STARTUP_WAIT_MS = 2_500;
const NATIVE_USB_HTTP_TIMEOUT_MS = 8_000;
const NATIVE_USB_CLI_TIMEOUT_MS = 10_000;
const NATIVE_USB_RETRY_PER_DRIVE_MS = 12_000;
const SLOW_NATIVE_DRIVE_LOG_MS = 500;

interface NativeDriveProbeDiagnostic {
  rootPath?: string;
  driveType?: string;
  busType?: string;
  durationMs?: number;
  status?: string;
  error?: string;
}

interface NativeGoUsbEnumerationResponse {
  ok?: boolean;
  elapsedMs?: number;
  devices?: any[];
  drives?: NativeDriveProbeDiagnostic[];
  timedOut?: string[];
}

let nativeCliEnabledOverride: boolean | null = null;

/**
 * Controls whether the one-shot `godsend-backend.exe --enumerate-windows-usb` CLI fallback
 * is tried when the backend HTTP server is not listening. Enabled by default inside Electron;
 * disabled by default in plain Node unit tests so existing PowerShell fallback tests stay isolated.
 */
export function setNativeUsbCliEnabledForTests(enabled: boolean | null): void {
  nativeCliEnabledOverride = enabled;
}

function isNativeUsbCliEnabled(): boolean {
  return nativeCliEnabledOverride ?? Boolean(process.versions?.electron);
}

// One window per script label: five fast native runs used to push a slow physical run out of a
// shared window, dropping the physical deadline back to its base on the machine that needed more.
const recentPowerShellDurationsMs = new Map<string, number[]>();

/**
 * Deadline for an enumeration script on a machine whose recent PowerShell runs took
 * `recentDurationsMs`. The bases were tuned where a powershell.exe answers in ~0.5 s; on
 * machines where it takes 5–8 s (slow PC, antivirus inspecting every process) they expired with
 * the drive mounted and listed, and the preparation — which has no last good list to fall back
 * on — failed with "O Windows ainda está reconhecendo...". Never below the base, never above the
 * ceiling, so a child that is really stuck still expires.
 */
export function enumerationTimeoutFor(baseMs: number, recentDurationsMs: readonly number[]): number {
  const slowest = Math.max(0, ...recentDurationsMs);
  return Math.max(baseMs, Math.min(ENUMERATION_TIMEOUT_CEILING_MS, slowest * SLOW_MACHINE_TIMEOUT_FACTOR));
}

// Only successes are measured: a timeout may be a real hang (Storage Management after a flaky
// disconnect), and learning from it would stretch every later wait toward the ceiling.
function enumerationTimeout(baseMs: number): number {
  return enumerationTimeoutFor(baseMs, [...recentPowerShellDurationsMs.values()].flat());
}

type UsbEnumerationTimeoutError = Error & {
  code?: string;
  timeoutMs?: number;
};

function usbEnumerationTimeout(timeoutMs: number): UsbEnumerationTimeoutError {
  const error = new Error(
    "O Windows ainda está reconhecendo seu pendrive ou HD. " +
      "Aguarde alguns instantes e clique no botão 'Atualizar'. " +
      "(Dica: se não aparecer após alguns segundos, experimente reconectar em outra porta USB).",
  ) as UsbEnumerationTimeoutError;
  error.code = "USB_ENUMERATION_TIMEOUT";
  error.timeoutMs = timeoutMs;
  return error;
}

function isUsbEnumerationTimeout(error: unknown): boolean {
  return (error as UsbEnumerationTimeoutError | undefined)?.code === "USB_ENUMERATION_TIMEOUT";
}

/**
 * The timeout message blames the device ("ainda está reconhecendo... outra porta USB"). When the
 * drive letter answers, Windows has already mounted it and the time went to PowerShell itself —
 * a customer told to swap ports changes nothing. Any other error is returned untouched.
 */
export async function explainSlowEnumeration(error: unknown, rootPath: string): Promise<unknown> {
  if (!isUsbEnumerationTimeout(error)) return error;
  try {
    await fsPromises.stat(normalizeRoot(rootPath));
  } catch {
    return error;
  }
  const slow = new Error(
    "Seu pendrive ou HD está conectado, mas o computador está demorando para responder à " +
      "verificação de segurança do Windows (computador lento ou antivírus analisando). " +
      "Não é preciso trocar de porta: aguarde alguns segundos e tente de novo.",
  ) as UsbEnumerationTimeoutError;
  slow.code = "USB_ENUMERATION_TIMEOUT";
  slow.timeoutMs = (error as UsbEnumerationTimeoutError).timeoutMs;
  return slow;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const LATE_TIMER_GRACE_MS = 1_000;

/**
 * setTimeout for a child-process deadline. A timer that fires well past its deadline means the
 * event loop was blocked, and the child's exit may already be queued: on Windows it is delivered
 * in libuv's poll phase, which runs after the timers phase. Expiring there reports a finished
 * PowerShell as "O Windows ainda está reconhecendo..." — so a late timer waits one short grace
 * period first. A child that is really stuck still expires (deadline + grace at most).
 * Returns the cancel function.
 */
export function setLoopAwareTimeout(timeoutMs: number, onExpire: () => void): () => void {
  const deadline = Date.now() + timeoutMs;
  let graceUsed = false;
  let timer: ReturnType<typeof setTimeout>;
  const fire = () => {
    if (!graceUsed && Date.now() - deadline > LATE_TIMER_GRACE_MS) {
      graceUsed = true;
      timer = setTimeout(fire, LATE_TIMER_GRACE_MS);
      return;
    }
    onExpire();
  };
  timer = setTimeout(fire, timeoutMs);
  return () => clearTimeout(timer);
}

/**
 * @param label Names the script in the log lines about slow or expired runs.
 * @param learnDuration Feed this run's duration into enumerationTimeout(). Off for scripts that
 * are slow by nature (ejection), which say nothing about how fast this machine starts PowerShell.
 */
function runPowerShell(
  script: string,
  timeoutMs: number,
  label: string,
  learnDuration = true,
): Promise<string> {
  let tmpDir = "";
  return new Promise<string>((resolve, reject) => {
    // Write script to a temp file so PowerShell uses -File instead of -Command.
    // -Command has trouble parsing complex multiline scripts (hashtables, if/else
    // expressions, embedded quotes) and does not accept -ExecutionPolicy Bypass.
    let scriptPath = "";
    try {
      tmpDir = mkdtempSync(join(tmpdir(), "godsend-ps-"));
      scriptPath = join(tmpDir, "usb.ps1");
      writeFileSync(scriptPath, script, { encoding: "utf8" });
    } catch (e) {
      reject(e);
      return;
    }

    const startedAt = performance.now();
    const child = spawn(
      powerShellExe(),
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
      { windowsHide: true },
    );
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      cancelTimeout();
      callback();
    };

    const cancelTimeout = setLoopAwareTimeout(timeoutMs, () => {
      child.kill();
      finish(() => {
        appendAppEvent("usb", `powershell (${label}) excedeu o prazo de ${timeoutMs} ms`);
        reject(usbEnumerationTimeout(timeoutMs));
      });
    });
    child.stdout.on("data", (data) => { stdout += data.toString(); });
    child.stderr.on("data", (data) => { stderr += data.toString(); });
    child.on("error", (error) => finish(() => {
      reject(isExecutableNotFound(error) ? new Error(powerShellMissingMessage()) : error);
    }));
    child.on("close", (code) => {
      finish(() => {
        if (code !== 0) {
          reject(new Error(stderr.trim() || "Não foi possível enumerar os dispositivos USB."));
          return;
        }
        const durationMs = Math.round(performance.now() - startedAt);
        if (learnDuration) {
          const samples = recentPowerShellDurationsMs.get(label) ?? [];
          samples.push(durationMs);
          if (samples.length > RECENT_DURATION_SAMPLES) samples.shift();
          recentPowerShellDurationsMs.set(label, samples);
        }
        if (durationMs >= SLOW_POWERSHELL_LOG_MS) {
          appendAppEvent("usb", `powershell (${label}) respondeu em ${durationMs} ms (prazo ${timeoutMs} ms)`);
        }
        resolve(stdout);
      });
    });
  }).finally(() => {
    // Out here so it also runs when Windows denies powershell.exe and spawn throws.
    if (tmpDir) try { rmSync(tmpDir, { recursive: true, force: true }); } catch { /* best-effort */ }
  });
}

// Storage Management (Get-Disk/Get-Volume/Get-CimInstance) can block indefinitely
// after a flaky USB disconnect. DriveInfo + mountvol use independent Win32 paths
// and keep ordinary removable pendrives selectable while that service recovers.
//
// Nothing in this script may call Storage Management, or the fallback stops being
// a fallback. Health/repair hints used to be read here with Get-Volume, which cost
// 1.2 s on a healthy machine and hung on exactly the machines this script exists
// for; they now come from annotateRemovableHealth(), out of band.
//
// AllocationUnitBytes stays 0 here and fillAllocationUnits() reads it from fs.statfs. It used to
// come from GetDiskFreeSpace through Add-Type, which compiles C# with csc.exe on every run — the
// costliest step of the script, and worse on the slow machines where enumerations time out.
//
// A USB HDD is reported as Fixed, so it never becomes a row here. Each mounted Fixed drive other
// than the system one is emitted as a bare marker row instead (FixedDriveMarker = $true): the
// native listing cannot tell its bus, but the marker tells enumerateSafeWindowsUsbDevices() that
// the physical script has something to find next to the pendrive. Markers never become devices.
const ENUMERATE_REMOVABLE_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$rows = @()
$mountvol = Join-Path $env:SystemRoot 'System32\mountvol.exe'
$systemRoot = ([string]$env:SystemDrive).TrimEnd('\').ToUpperInvariant() + '\'

foreach ($drive in [System.IO.DriveInfo]::GetDrives()) {
  try {
    $dtype = $drive.DriveType
    if ($dtype -ne [System.IO.DriveType]::Fixed -and $dtype -ne [System.IO.DriveType]::Removable) { continue }
    $root = $drive.Name.ToUpperInvariant()
    if ($dtype -eq [System.IO.DriveType]::Fixed) {
      if ($root -eq $systemRoot) { continue }
      if (-not $drive.IsReady) { continue }
      $rows += [PSCustomObject]@{ RootPath = $root; DriveType = 'Fixed'; FixedDriveMarker = $true }
      continue
    }
    if (-not $drive.IsReady) { continue }
    $volumeGuid = ((& $mountvol $root '/L' 2>$null) -join '').Trim()
    if (-not $volumeGuid) {
      $volumeGuid = 'removable|' + $root + '|' + [string]$drive.TotalSize + '|' + [string]$drive.VolumeLabel
    }

    $rows += [PSCustomObject]@{
      RootPath = $root
      Label = if ($drive.VolumeLabel) { [string]$drive.VolumeLabel } else { 'Sem nome' }
      FileSystem = [string]$drive.DriveFormat
      SizeBytes = [int64]$drive.TotalSize
      PartitionSizeBytes = [int64]$drive.TotalSize
      FreeBytes = [int64]$drive.AvailableFreeSpace
      AllocationUnitBytes = 0
      DiskNumber = -1
      PartitionNumber = -1
      DiskUniqueId = $volumeGuid
      SerialNumber = $volumeGuid
      VolumeGuid = $volumeGuid
      FriendlyName = 'Dispositivo USB removivel'
      Manufacturer = ''
      BusType = 'USB'
      PartitionStyle = ''
      DriveType = 'Removable'
      DiskPath = $volumeGuid
      OperationalStatus = 'OK'
      HealthStatus = 'Healthy'
      NeedsRepair = $false
      IsBoot = $false
      IsSystem = $false
      IsReadOnly = $false
      IsOffline = $false
      MountedPartitionCount = 1
    }
  } catch {}
}

if ($rows.Count -eq 0) { '[]' } else { @($rows) | ConvertTo-Json -Compress -Depth 4 }
`;

const ENUMERATE_USB_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$rows = @()
$mountvol = Join-Path $env:SystemRoot 'System32\mountvol.exe'

try {
  $disks = @(Get-Disk -ErrorAction SilentlyContinue | Where-Object { $_.BusType -eq 'USB' })
  foreach ($disk in $disks) {
    $partitions = @(Get-Partition -DiskNumber $disk.Number -ErrorAction SilentlyContinue)
    $mounted = @($partitions | Where-Object { $_.DriveLetter })
    foreach ($partition in $mounted) {
      $volume = Get-Volume -Partition $partition -ErrorAction SilentlyContinue
      $rootPath = $partition.DriveLetter.ToString().ToUpperInvariant() + ':\'
      $volumeGuid = ((& $mountvol $rootPath '/L' 2>$null) -join '').Trim()
      $health = if ($volume.HealthStatus) { [string]$volume.HealthStatus } else { 'Healthy' }
      $op = if ($volume.OperationalStatus) { (@($volume.OperationalStatus) -join ',') } else { (@($disk.OperationalStatus) -join ',') }
      $needsFix = [bool]($health -match 'Warning|Unhealthy' -or $op -match 'Repair|Need|Corrupt')
      $rows += [PSCustomObject]@{
        RootPath = $rootPath
        Label = if ($volume.FileSystemLabel) { [string]$volume.FileSystemLabel } else { 'Sem nome' }
        FileSystem = if ($volume.FileSystem) { [string]$volume.FileSystem } else { '' }
        SizeBytes = [int64]$disk.Size
        PartitionSizeBytes = [int64]$partition.Size
        FreeBytes = if ($volume.SizeRemaining -ne $null) { [int64]$volume.SizeRemaining } else { 0 }
        AllocationUnitBytes = if ($volume.AllocationUnitSize -ne $null) { [int64]$volume.AllocationUnitSize } else { 0 }
        DiskNumber = [int]$disk.Number
        PartitionNumber = [int]$partition.PartitionNumber
        DiskUniqueId = [string]$disk.UniqueId
        SerialNumber = [string]$disk.SerialNumber
        VolumeGuid = $volumeGuid
        FriendlyName = [string]$disk.FriendlyName
        Manufacturer = [string]$disk.Manufacturer
        BusType = [string]$disk.BusType
        PartitionStyle = [string]$disk.PartitionStyle
        PartitionCount = [int]$partitions.Count
        MbrType = [int]$partition.MbrType
        PartitionOffset = [int64]$partition.Offset
        LogicalSectorSize = [int]$disk.LogicalSectorSize
        PhysicalSectorSize = [int]$disk.PhysicalSectorSize
        DriveType = if ($volume.DriveType) { [string]$volume.DriveType } else { '' }
        DiskPath = [string]$disk.Path
        OperationalStatus = $op
        HealthStatus = $health
        NeedsRepair = $needsFix
        IsBoot = [bool]($disk.IsBoot -or $partition.IsBoot)
        IsSystem = [bool]($disk.IsSystem -or $partition.IsSystem)
        IsReadOnly = [bool]$disk.IsReadOnly
        IsOffline = [bool]$disk.IsOffline
        MountedPartitionCount = [int]$mounted.Count
      }
    }
  }
} catch {}

if ($rows.Count -eq 0) {
  # [[usb-enumeracao-alternativa-nao-acha-hd-usb-que-o-win32-chama-de-scsi_2026-12-29T21-50]]: a USB HDD
  # on UASP has InterfaceType SCSI, like the internal NVMe drives, so the field alone drops it. A disk
  # counts as USB when it is also in the USB controller's device tree (Win32_USBControllerDevice lists
  # descendants, the disk node included). MediaType and the PnP parent were measured and rejected (see
  # the bug). If that query fails the list is empty and only InterfaceType USB is left.
  $usbTree = @(Get-CimInstance -ClassName Win32_USBControllerDevice -ErrorAction SilentlyContinue | ForEach-Object { [string]$_.Dependent.DeviceID } | Where-Object { $_ })
  $usbDrives = @(Get-CimInstance -ClassName Win32_DiskDrive -ErrorAction SilentlyContinue | Where-Object { $_.InterfaceType -eq 'USB' -or ($_.PNPDeviceID -and $usbTree -contains [string]$_.PNPDeviceID) })
  foreach ($disk in $usbDrives) {
    # The id goes in raw: inside single quotes WMI does not unescape, so a doubled \\ is "not found"
    # (measured: the fallback returned no row at all, not even for an InterfaceType USB pendrive).
    $safeId = $disk.DeviceID -replace "'","''"
    $parts = @(Get-CimInstance -Query "ASSOCIATORS OF {Win32_DiskDrive.DeviceID='$safeId'} WHERE AssocClass=Win32_DiskDriveToDiskPartition" -ErrorAction SilentlyContinue)
    foreach ($part in $parts) {
      $logicals = @(Get-CimInstance -Query "ASSOCIATORS OF {Win32_DiskPartition.DeviceID='$($part.DeviceID)'} WHERE AssocClass=Win32_LogicalDiskToPartition" -ErrorAction SilentlyContinue)
      foreach ($ld in $logicals) {
        if (-not $ld.DeviceID) { continue }
        $rootPath = $ld.DeviceID + '\'
        $volumeGuid = ((& $mountvol $rootPath '/L' 2>$null) -join '').Trim()
        $rows += [PSCustomObject]@{
          RootPath = $rootPath
          Label = if ($ld.VolumeName) { [string]$ld.VolumeName } else { 'Sem nome' }
          FileSystem = if ($ld.FileSystem) { [string]$ld.FileSystem } else { '' }
          SizeBytes = [int64]$disk.Size
          PartitionSizeBytes = [int64]$ld.Size
          FreeBytes = if ($ld.FreeSpace -ne $null) { [int64]$ld.FreeSpace } else { 0 }
          AllocationUnitBytes = 0
          DiskNumber = -1
          PartitionNumber = -1
          DiskUniqueId = [string]$disk.SerialNumber
          SerialNumber = [string]$disk.SerialNumber
          VolumeGuid = $volumeGuid
          FriendlyName = [string]$disk.Model
          Manufacturer = [string]$disk.Manufacturer
          BusType = 'USB'
          PartitionStyle = ''
          DriveType = 'Removable'
          DiskPath = [string]$disk.DeviceID
          OperationalStatus = 'OK'
          HealthStatus = 'Healthy'
          NeedsRepair = $false
          IsBoot = $false
          IsSystem = $false
          IsReadOnly = $false
          IsOffline = $false
          MountedPartitionCount = 1
        }
      }
    }
  }
}

if ($rows.Count -eq 0) { '[]' } else { @($rows) | ConvertTo-Json -Compress -Depth 4 }
`;

function asString(value: unknown): string {
  return String(value ?? "").trim();
}

function asNumber(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function asBoolean(value: unknown): boolean {
  return value === true || String(value).toLowerCase() === "true";
}

function parsePhysicalDevice(row: any): PhysicalUsbDevice {
  return {
    rootPath: asString(row.RootPath),
    label: asString(row.Label) || "Sem nome",
    fileSystem: asString(row.FileSystem),
    sizeBytes: asNumber(row.SizeBytes),
    partitionSizeBytes: asNumber(row.PartitionSizeBytes),
    freeBytes: asNumber(row.FreeBytes),
    allocationUnitBytes: asNumber(row.AllocationUnitBytes),
    diskNumber: asNumber(row.DiskNumber),
    partitionNumber: asNumber(row.PartitionNumber),
    diskUniqueId: asString(row.DiskUniqueId),
    serialNumber: asString(row.SerialNumber),
    volumeGuid: asString(row.VolumeGuid),
    friendlyName: asString(row.FriendlyName),
    manufacturer: asString(row.Manufacturer),
    busType: asString(row.BusType),
    partitionStyle: asString(row.PartitionStyle),
    partitionCount: asNumber(row.PartitionCount),
    mbrType: asNumber(row.MbrType),
    ...(row.PartitionOffset !== undefined && row.PartitionOffset !== null && row.PartitionOffset !== ""
      ? { partitionOffsetBytes: asNumber(row.PartitionOffset) }
      : {}),
    logicalSectorSize: asNumber(row.LogicalSectorSize),
    physicalSectorSize: asNumber(row.PhysicalSectorSize),
    driveType: asString(row.DriveType),
    diskPath: asString(row.DiskPath),
    operationalStatus: asString(row.OperationalStatus),
    healthStatus: asString(row.HealthStatus) || "Healthy",
    needsRepair: asBoolean(row.NeedsRepair),
    isBoot: asBoolean(row.IsBoot),
    isSystem: asBoolean(row.IsSystem),
    isReadOnly: asBoolean(row.IsReadOnly),
    isOffline: asBoolean(row.IsOffline),
    mountedPartitionCount: asNumber(row.MountedPartitionCount),
  };
}

/** A marker row from ENUMERATE_REMOVABLE_SCRIPT for a Fixed drive: never a device. */
function isFixedDriveMarker(row: any): boolean {
  return row?.FixedDriveMarker === true;
}

function normalizeRoot(rootPath: string): string {
  const match = rootPath.trim().match(/^([a-z]):/i);
  return match ? `${match[1].toUpperCase()}:\\` : rootPath.trim();
}

/**
 * Cluster size for rows whose script could not read it (the native script never does, nor the
 * Win32_DiskDrive fallback). On Windows libuv fills statfs' bsize with SectorsPerAllocationUnit ×
 * BytesPerSector from FileFsFullSizeInformation — the same numbers GetDiskFreeSpace returns. A
 * failure leaves 0, which assessWriteCapacity already treats as unknown.
 */
async function fillAllocationUnits(devices: SafeUsbDevice[]): Promise<SafeUsbDevice[]> {
  await Promise.all(
    devices
      .filter((device) => !device.allocationUnitBytes)
      .map(async (device) => {
        try {
          device.allocationUnitBytes = (await fsPromises.statfs(normalizeRoot(device.rootPath))).bsize;
        } catch {
          // keep 0
        }
      }),
  );
  return devices;
}

/**
 * Fills in the health/repair hints that ENUMERATE_REMOVABLE_SCRIPT deliberately
 * leaves out, in a process of its own.
 *
 * These hints only drive the "sistema de arquivos com inconsistências" banner —
 * they are read by neither `createDeviceFingerprint` nor `assessDeviceSafety`, so
 * losing them costs a suggestion, not a safety check. Reading them costs a call to
 * Get-Volume, which is Storage Management: the service that wedges after a flaky
 * USB disconnect and the reason the native enumeration exists at all. Probing it
 * separately means a wedged service degrades the banner instead of taking the
 * whole device list down with it.
 */
async function annotateRemovableHealth(devices: SafeUsbDevice[]): Promise<void> {
  const byLetter = new Map<string, SafeUsbDevice[]>();
  for (const device of devices) {
    const letter = normalizeRoot(device.rootPath)[0];
    if (!/^[A-Z]$/.test(letter)) continue;
    const bucket = byLetter.get(letter);
    if (bucket) bucket.push(device);
    else byLetter.set(letter, [device]);
  }
  if (byLetter.size === 0) return;

  const letters = [...byLetter.keys()].map((letter) => `'${letter}'`).join(",");
  const script = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$rows = @()
foreach ($letter in @(${letters})) {
  $vol = Get-Volume -DriveLetter $letter -ErrorAction SilentlyContinue
  if (-not $vol) { continue }
  $rows += [PSCustomObject]@{
    DriveLetter = $letter
    HealthStatus = [string]$vol.HealthStatus
    OperationalStatus = (@($vol.OperationalStatus) -join ',')
  }
}
if ($rows.Count -eq 0) { '[]' } else { @($rows) | ConvertTo-Json -Compress -Depth 3 }
`;

  // Fixed deadline on purpose: the hints are best-effort, and waiting longer for them on a slow
  // machine would delay the whole device list.
  const output = (await runPowerShell(script, HEALTH_PROBE_TIMEOUT_MS, "diagnostico de integridade")).trim();
  if (!output) return;
  const parsed = JSON.parse(output);
  const rows = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
  for (const row of rows) {
    const targets = byLetter.get(asString(row?.DriveLetter).toUpperCase());
    if (!targets) continue;
    const health = asString(row.HealthStatus) || "Healthy";
    const operational = asString(row.OperationalStatus) || "OK";
    for (const device of targets) {
      device.healthStatus = health;
      device.operationalStatus = operational;
      device.needsRepair =
        /Warning|Unhealthy/i.test(health) || /Repair|Need|Corrupt/i.test(operational);
    }
  }
}

async function finishRemovableEnumeration(
  devices: SafeUsbDevice[],
  includeHealth: boolean,
  logPrefix = "enumeracao nativa",
): Promise<SafeUsbDevice[]> {
  if (includeHealth) {
    try {
      await annotateRemovableHealth(devices);
    } catch (error: any) {
      // Best-effort: the rows keep the neutral Healthy/OK they were built with.
      appendAppEvent(
        "usb",
        `diagnostico de integridade indisponivel: ${error?.message || String(error)}`,
      );
    }
  }
  appendAppEvent(
    "usb",
    `${logPrefix} encontrou ${devices.length} unidade(s): ${devices.map((device) => device.rootPath).join(", ")}`,
  );
  return devices;
}

function formatNativeDriveDiagnostics(
  drives: readonly NativeDriveProbeDiagnostic[] | undefined,
  timedOut: readonly string[] | undefined,
): string {
  const notable = (drives || []).filter(
    (entry) =>
      entry &&
      (entry.status === "timeout" ||
        entry.status === "error" ||
        Number(entry.durationMs || 0) >= SLOW_NATIVE_DRIVE_LOG_MS),
  );
  const parts: string[] = [];
  if (timedOut && timedOut.length > 0) {
    parts.push(`timeout em: ${timedOut.join(", ")}`);
  }
  if (notable.length > 0) {
    parts.push(
      `unidades lentas/erro: ${notable
        .map((d) => {
          const err = d.error ? `:${d.error}` : "";
          return `${d.rootPath || "?"}=${d.status || "?"}${err}(${Math.round(Number(d.durationMs || 0))}ms)`;
        })
        .join(", ")}`,
    );
  }
  return parts.length > 0 ? ` (${parts.join("; ")})` : "";
}

async function fetchNativeUsbViaBackendHttp(
  includeHealth: boolean,
  targetRoot?: string,
  perDriveTimeoutMs?: number,
): Promise<NativeGoUsbEnumerationResponse | null> {
  if (isBackendStarting()) {
    await waitForBackendListening(BACKEND_USB_STARTUP_WAIT_MS);
  }
  if (!isBackendListening()) return null;

  const port = getConfiguredServerPort();
  const params = new URLSearchParams();
  if (includeHealth) params.set("health", "1");
  if (targetRoot) params.set("root", normalizeRoot(targetRoot));
  if (perDriveTimeoutMs && perDriveTimeoutMs > 0) {
    params.set("timeoutMs", String(Math.round(perDriveTimeoutMs)));
  }
  const urlPath = `/tools/windows-usb-drives?${params.toString()}`;
  const reqTimeoutMs = perDriveTimeoutMs
    ? Math.max(NATIVE_USB_HTTP_TIMEOUT_MS, perDriveTimeoutMs + 3_000)
    : NATIVE_USB_HTTP_TIMEOUT_MS;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: NativeGoUsbEnumerationResponse | null) => {
      if (settled) return;
      settled = true;
      cancelTimeout();
      resolve(val);
    };
    const req = http.get(
      {
        hostname: "127.0.0.1",
        port,
        path: urlPath,
      },
      (res) => {
        let body = "";
        res.on("data", (chunk: Buffer) => {
          body += chunk.toString("utf8");
        });
        res.on("end", () => {
          if (res.statusCode !== 200) {
            appendAppEvent(
              "usb",
              `enumeracao Win32 via backend HTTP indisponivel (status ${res.statusCode ?? 0})`,
            );
            finish(null);
            return;
          }
          try {
            const parsed = JSON.parse(body) as NativeGoUsbEnumerationResponse;
            if (parsed?.ok === true && Array.isArray(parsed.devices)) {
              finish(parsed);
              return;
            }
            appendAppEvent("usb", "enumeracao Win32 via backend HTTP retornou payload inesperado");
            finish(null);
          } catch (err: any) {
            appendAppEvent(
              "usb",
              `enumeracao Win32 via backend HTTP retornou JSON invalido: ${err?.message || String(err)}`,
            );
            finish(null);
          }
        });
        res.on("error", (err) => {
          appendAppEvent("usb", `enumeracao Win32 via backend HTTP falhou: ${err.message}`);
          finish(null);
        });
      },
    );
    const cancelTimeout = setLoopAwareTimeout(reqTimeoutMs, () => {
      appendAppEvent("usb", `enumeracao Win32 via backend HTTP excedeu ${reqTimeoutMs} ms`);
      req.destroy();
      finish(null);
    });
    req.on("error", (err) => {
      appendAppEvent("usb", `enumeracao Win32 via backend HTTP indisponivel: ${err.message}`);
      finish(null);
    });
  });
}

async function runNativeUsbViaGoCli(
  includeHealth: boolean,
  targetRoot?: string,
  perDriveTimeoutMs?: number,
): Promise<NativeGoUsbEnumerationResponse | null> {
  if (!isNativeUsbCliEnabled()) return null;
  let exePath = "";
  try {
    exePath = getGodsendExePath();
  } catch {
    return null;
  }
  if (!exePath || !existsSync(exePath)) return null;

  const args = ["--enumerate-windows-usb"];
  if (includeHealth) args.push("--health");
  if (targetRoot) args.push(`--root=${normalizeRoot(targetRoot)}`);
  if (perDriveTimeoutMs && perDriveTimeoutMs > 0) {
    args.push(`--timeout-ms=${Math.round(perDriveTimeoutMs)}`);
  }
  const procTimeoutMs = perDriveTimeoutMs
    ? Math.max(NATIVE_USB_CLI_TIMEOUT_MS, perDriveTimeoutMs + 4_000)
    : NATIVE_USB_CLI_TIMEOUT_MS;

  return new Promise<NativeGoUsbEnumerationResponse | null>((resolve) => {
    let settled = false;
    const finish = (val: NativeGoUsbEnumerationResponse | null) => {
      if (settled) return;
      settled = true;
      cancelTimeout();
      resolve(val);
    };
    const child = execFile(
      exePath,
      args,
      { windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => {
        if (error) {
          appendAppEvent(
            "usb",
            `enumeracao Win32 via CLI indisponivel: ${error.message || String(error)}`,
          );
          finish(null);
          return;
        }
        try {
          const parsed = JSON.parse(String(stdout || "").trim()) as NativeGoUsbEnumerationResponse;
          if (parsed?.ok === true && Array.isArray(parsed.devices)) {
            finish(parsed);
            return;
          }
          appendAppEvent("usb", "enumeracao Win32 via CLI retornou payload inesperado");
          finish(null);
        } catch (parseErr: any) {
          appendAppEvent(
            "usb",
            `enumeracao Win32 via CLI retornou JSON invalido: ${parseErr?.message || String(parseErr)}`,
          );
          finish(null);
        }
      },
    );
    // Guard against an older prebuilt godsend.exe that does not recognize --enumerate-windows-usb
    // and starts printing the HTTP server banner instead of returning JSON.
    child.stdout?.on("data", (chunk: Buffer | string) => {
      if (String(chunk).includes("Backend Server v")) {
        try {
          child.kill();
        } catch {}
        appendAppEvent("usb", "enumeracao Win32 via CLI ignorada: binario sem suporte a --enumerate-windows-usb");
        finish(null);
      }
    });
    const cancelTimeout = setLoopAwareTimeout(procTimeoutMs, () => {
      try {
        child.kill();
      } catch {}
      appendAppEvent("usb", `enumeracao Win32 via CLI excedeu ${procTimeoutMs} ms`);
      finish(null);
    });
  }).catch((err: any) => {
    // A denied program (EPERM) makes execFile throw instead of calling back: the PowerShell fallback
    // has to run then too.
    appendAppEvent("usb", `enumeracao Win32 via CLI indisponivel: ${err?.message || err}`);
    return null;
  });
}

/**
 * Primary Windows USB enumeration path: queries kernel32.dll directly inside the Go backend
 * (HTTP when running, one-shot CLI otherwise). Avoids PowerShell startup, AMSI/antivirus
 * scanning per child process, mountvol.exe spawns, and Storage Management hangs, while
 * isolating every drive letter in its own timed goroutine.
 *
 * Returns null only when neither native Go path is available so the caller falls back to
 * the legacy PowerShell path.
 */
async function tryNativeGoUsbEnumeration(
  includeHealth: boolean,
  targetRoot: string | undefined,
  systemDrive: string,
): Promise<SafeUsbDevice[] | null> {
  const runOnce = async (
    perDriveTimeoutMs?: number,
  ): Promise<{ source: "backend" | "cli"; response: NativeGoUsbEnumerationResponse } | null> => {
    const httpRes = await fetchNativeUsbViaBackendHttp(includeHealth, targetRoot, perDriveTimeoutMs);
    if (httpRes) return { source: "backend", response: httpRes };
    const cliRes = await runNativeUsbViaGoCli(includeHealth, targetRoot, perDriveTimeoutMs);
    if (cliRes) return { source: "cli", response: cliRes };
    return null;
  };

  let attempt = await runOnce();
  if (!attempt) return null;

  const normalizedTarget = targetRoot ? normalizeRoot(targetRoot) : "";
  const timedOutList = (res: NativeGoUsbEnumerationResponse) =>
    (res.timedOut || []).map((r) => normalizeRoot(r));

  let timedOut = timedOutList(attempt.response);
  const targetTimedOut = Boolean(normalizedTarget && timedOut.includes(normalizedTarget));
  const needsSpinUpRetry =
    targetTimedOut || ((attempt.response.devices?.length ?? 0) === 0 && timedOut.length > 0);

  if (needsSpinUpRetry) {
    appendAppEvent(
      "usb",
      `enumeracao Win32 (${attempt.source}) teve timeout em ${timedOut.join(", ")}; tentando novamente com prazo maior`,
    );
    const retry = await runOnce(NATIVE_USB_RETRY_PER_DRIVE_MS);
    if (retry) {
      attempt = retry;
      timedOut = timedOutList(attempt.response);
    }
  }

  const rows = (attempt.response.devices || []).filter((row) => row?.RootPath);
  const devices = await fillAllocationUnits(
    rows.map((row) => enrichDeviceSafety(parsePhysicalDevice(row), systemDrive)),
  );
  const diagSuffix = formatNativeDriveDiagnostics(attempt.response.drives, attempt.response.timedOut);
  const elapsedMs = Math.round(Number(attempt.response.elapsedMs || 0));
  appendAppEvent(
    "usb",
    `enumeracao Win32 (${attempt.source}) encontrou ${devices.length} unidade(s) em ${elapsedMs} ms: ${devices.map((d) => d.rootPath).join(", ") || "nenhuma"}${diagSuffix}`,
  );

  if (normalizedTarget && timedOut.includes(normalizedTarget)) {
    throw usbEnumerationTimeout(NATIVE_USB_RETRY_PER_DRIVE_MS);
  }
  return devices;
}

/**
 * @param includeHealth Probe the health/repair hints too. Off by default: this
 * function is also the revalidation path, which `createThrottledUsbTargetRevalidator`
 * fires every 10 s or more for the whole write phase, and the hints are read only by the
 * device list in the UI. Probing them there as well would spawn a Get-Volume on
 * every revalidation throughout a preparation — putting Storage Management back on the hot path
 * that ENUMERATE_REMOVABLE_SCRIPT exists to keep clear of it.
 * @param targetRoot The one drive the caller cares about (the revalidation). When the native
 * listing already has it, the physical USB HDD pass is skipped: it could only add other drives.
 */
export async function enumerateSafeWindowsUsbDevices(
  includeHealth = false,
  targetRoot?: string,
): Promise<SafeUsbDevice[]> {
  if (process.platform !== "win32") return [];
  const systemDrive = process.env.SystemDrive || "C:";

  const nativeDevices = await tryNativeGoUsbEnumeration(includeHealth, targetRoot, systemDrive);
  if (nativeDevices !== null) {
    return nativeDevices;
  }
  const parseRows = (rawOutput: string): any[] => {
    const output = rawOutput.trim();
    if (!output) return [];
    let parsed: any;
    try {
      parsed = JSON.parse(output);
    } catch {
      throw new Error("O Windows retornou dados inválidos ao enumerar os dispositivos USB.");
    }
    const rows = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
    return rows.filter((row) => row?.RootPath);
  };
  const toDevices = (rows: any[]): Promise<SafeUsbDevice[]> =>
    fillAllocationUnits(rows.map((row) => enrichDeviceSafety(parsePhysicalDevice(row), systemDrive)));
  const parseOutput = (rawOutput: string): Promise<SafeUsbDevice[]> => toDevices(parseRows(rawOutput));

  // The native rows plus the roots of the non-system Fixed drives (possible USB HDDs) mounted.
  let fixedDriveRoots: string[] = [];
  const parseNativeOutput = (rawOutput: string): Promise<SafeUsbDevice[]> => {
    const rows = parseRows(rawOutput);
    fixedDriveRoots = rows.filter(isFixedDriveMarker).map((row) => asString(row.RootPath));
    return toDevices(rows.filter((row) => !isFixedDriveMarker(row)));
  };

  // The native listing returns early with the pendrives, and a USB HDD (Fixed) is only ever found
  // by the physical script — so with both plugged in the HDD vanished from the list. When a Fixed
  // drive is mounted, ask the physical script for it. Its failure costs the HDD, never the pendrives.
  const finishNative = async (
    removable: SafeUsbDevice[],
    logPrefix?: string,
  ): Promise<SafeUsbDevice[]> => {
    const devices = await finishRemovableEnumeration(removable, includeHealth, logPrefix);
    if (fixedDriveRoots.length === 0) return devices;
    const listed = new Set(devices.map((device) => normalizeRoot(device.rootPath)));
    // The physical rows for a root already listed are dropped by the filter below, so for a target
    // the native script already listed this pass cannot change the row the caller matches — it only
    // cost the preparation one more powershell.exe per revalidation whenever any non-system Fixed
    // drive (an internal D:) was mounted. [[electron-main-preparo-em-pc-lento-para-a-copia-a-cada-revalidacao-usb-e-a-fisica-de-hd-entra-em-toda-revalidacao_2026-10-10T23-00]]
    if (targetRoot && listed.has(normalizeRoot(targetRoot))) return devices;
    try {
      const fixed = (
        await parseOutput(
          await runPowerShell(
            ENUMERATE_USB_SCRIPT,
            enumerationTimeout(USB_ENUMERATION_TIMEOUT_MS),
            "enumeracao fisica de HD USB",
          ),
        )
      ).filter((device) => !listed.has(normalizeRoot(device.rootPath)));
      appendAppEvent(
        "usb",
        `enumeracao fisica de HD USB encontrou ${fixed.length} unidade(s): ${fixed.map((device) => device.rootPath).join(", ") || "nenhuma"}`,
      );
      return [...devices, ...fixed];
    } catch (error: any) {
      appendAppEvent(
        "usb",
        `enumeracao fisica de HD USB falhou; listando so os removiveis: ${error?.message || String(error)}`,
      );
      return devices;
    }
  };

  // Also without includeHealth: the preparation's revalidation has no last good list to fall
  // back on, so a second, longer native attempt is all that stands between a slow PowerShell and
  // a failed preparation (finishRemovableEnumeration skips the health probe there).
  let nativeRecoveryAttempted = false;
  const recoverNativeListing = async (reason: string): Promise<SafeUsbDevice[] | null> => {
    if (nativeRecoveryAttempted) return null;
    nativeRecoveryAttempted = true;
    appendAppEvent("usb", `${reason}; tentando novamente pela enumeracao nativa`);
    await wait(ENUMERATION_RECOVERY_DELAY_MS);
    try {
      const removable = await parseNativeOutput(
        await runPowerShell(
          ENUMERATE_REMOVABLE_SCRIPT,
          // With no success yet there is nothing to adapt from, and a machine that is always past
          // the base would never get a first measurement: give this attempt the ceiling.
          recentPowerShellDurationsMs.size === 0
            ? ENUMERATION_TIMEOUT_CEILING_MS
            : enumerationTimeout(REMOVABLE_RECOVERY_TIMEOUT_MS),
          "enumeracao nativa, nova tentativa",
        ),
      );
      if (removable.length > 0) {
        return finishNative(removable, "enumeracao nativa recuperada");
      }
    } catch (error: any) {
      appendAppEvent(
        "usb",
        `recuperacao por enumeracao nativa falhou: ${error?.message || String(error)}`,
      );
    }
    return null;
  };

  try {
    const removable = await parseNativeOutput(
      await runPowerShell(
        ENUMERATE_REMOVABLE_SCRIPT,
        enumerationTimeout(REMOVABLE_ENUMERATION_TIMEOUT_MS),
        "enumeracao nativa",
      ),
    );
    if (removable.length > 0) {
      return finishNative(removable);
    }
  } catch (error: any) {
    appendAppEvent("usb", `enumeracao nativa falhou: ${error?.message || String(error)}`);
    if (isUsbEnumerationTimeout(error)) {
      const recovered = await recoverNativeListing("enumeracao nativa excedeu o tempo");
      if (recovered) return recovered;
    }
  }

  // Here a native run answered with no pendrive but a mounted Fixed drive, so only the physical
  // script can list it (a USB HDD) and the native recovery below is blind to it. A fresh process
  // starts with no measurement, and Storage Management took over 12 s on a customer's machine with
  // the HDD mounted and readable: give it the ceiling at once instead of the base.
  // [[electron-main-hd-externo-estoura-12s-na-enumeracao-fisica-e-recuperacao-nativa-e-cega-para-fixed_2026-11-12T20-35]]
  const onlyPhysicalCanList = fixedDriveRoots.length > 0;
  try {
    const devices = await parseOutput(
      await runPowerShell(
        ENUMERATE_USB_SCRIPT,
        onlyPhysicalCanList
          ? ENUMERATION_TIMEOUT_CEILING_MS
          : enumerationTimeout(USB_ENUMERATION_TIMEOUT_MS),
        "enumeracao fisica",
      ),
    );
    appendAppEvent(
      "usb",
      `enumeracao fisica encontrou ${devices.length} unidade(s): ${devices.map((device) => device.rootPath).join(", ") || "nenhuma"}`,
    );
    return devices;
  } catch (error: any) {
    appendAppEvent("usb", `enumeracao fisica falhou: ${error?.message || String(error)}`);
    if (onlyPhysicalCanList) throw await explainSlowEnumeration(error, fixedDriveRoots[0]);
    if (isUsbEnumerationTimeout(error)) {
      const recovered = await recoverNativeListing("enumeracao fisica excedeu o tempo");
      if (recovered) return recovered;
      // No drive letter is known here, so nothing can be said about the device itself.
      error.message =
        "O Windows não respondeu à busca por pendrives e HDs. " +
        "Retire o pendrive ou HD do computador e clique em “Atualizar”.";
    }
    throw error;
  }
}

/**
 * The physical row (partition style, partition count, MBR type, sector size) for the drive at
 * `rootPath`, for the preparation's console-compatibility gate.
 *
 * A pendrive is listed by ENUMERATE_REMOVABLE_SCRIPT, which cannot see any of that, so the gate
 * runs the physical script once per preparation. Never call this from a poll: it is Storage
 * Management, the service the native listing exists to stay clear of.
 *
 * Returns null when the layout cannot be read (PowerShell slow or failing, no single row for
 * the letter) and logs why; the caller decides what an unknown layout means. A row from the
 * Win32_DiskDrive fallback comes back with an empty partition style, which is unknown too.
 */
export async function readWindowsUsbDiskLayout(rootPath: string): Promise<PhysicalUsbDevice | null> {
  if (process.platform !== "win32") return null;
  const normalizedRoot = normalizeRoot(rootPath);
  const systemDrive = process.env.SystemDrive || "C:";
  try {
    const nativeDevices = await tryNativeGoUsbEnumeration(false, normalizedRoot, systemDrive);
    if (nativeDevices) {
      const nativeMatches = nativeDevices.filter(
        (device) => normalizeRoot(device.rootPath) === normalizedRoot,
      );
      if (
        nativeMatches.length === 1 &&
        nativeMatches[0].partitionStyle &&
        nativeMatches[0].partitionCount > 0 &&
        nativeMatches[0].logicalSectorSize > 0
      ) {
        return nativeMatches[0];
      }
    }
  } catch (error: any) {
    appendAppEvent(
      "usb",
      `layout do disco ${normalizedRoot} via Win32 indisponivel: ${error?.message || String(error)}`,
    );
  }

  let rows: any[];
  try {
    const output = (
      await runPowerShell(
        ENUMERATE_USB_SCRIPT,
        enumerationTimeout(USB_ENUMERATION_TIMEOUT_MS),
        "layout do disco",
      )
    ).trim();
    const parsed = output ? JSON.parse(output) : [];
    rows = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
  } catch (error: any) {
    appendAppEvent("usb", `layout do disco ${normalizedRoot} indisponivel: ${error?.message || String(error)}`);
    return null;
  }
  const matches = rows.filter(
    (row) => row?.RootPath && normalizeRoot(asString(row.RootPath)) === normalizedRoot,
  );
  if (matches.length !== 1) {
    appendAppEvent("usb", `layout do disco ${normalizedRoot}: ${matches.length} linha(s) na enumeracao fisica`);
    return null;
  }
  return parsePhysicalDevice(matches[0]);
}

interface NativeGoUsbEjectResponse {
  ok?: boolean;
  rootPath?: string;
  method?: string;
  flushed?: boolean;
  verifiedUnmounted?: boolean;
  vetoed?: boolean;
  vetoType?: number;
  vetoName?: string;
  deviceInstanceId?: string;
  error?: string;
}

interface NativeGoUsbFlushResponse {
  ok?: boolean;
  rootPath?: string;
  flushed?: boolean;
  error?: string;
}

const NATIVE_USB_EJECT_TIMEOUT_MS = 25_000;
const NATIVE_USB_FLUSH_TIMEOUT_MS = 6_000;

type NativePostResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "timeout" }
  | { kind: "unavailable" };

function postNativeBackendJson<T>(urlPath: string, timeoutMs: number, label: string): Promise<NativePostResult<T>> {
  if (!isBackendListening()) return Promise.resolve({ kind: "unavailable" });
  const port = getConfiguredServerPort();
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: NativePostResult<T>) => {
      if (settled) return;
      settled = true;
      cancelTimeout();
      resolve(val);
    };
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: urlPath,
        method: "POST",
        headers: { "Content-Length": "0" },
      },
      (res) => {
        let body = "";
        res.on("data", (chunk: Buffer) => {
          body += chunk.toString("utf8");
        });
        res.on("end", () => {
          if (res.statusCode !== 200) {
            appendAppEvent("usb", `${label} via backend HTTP indisponivel (status ${res.statusCode ?? 0})`);
            finish({ kind: "unavailable" });
            return;
          }
          try {
            finish({ kind: "ok", data: JSON.parse(body) as T });
          } catch (err: any) {
            appendAppEvent("usb", `${label} via backend HTTP retornou JSON invalido: ${err?.message || String(err)}`);
            finish({ kind: "unavailable" });
          }
        });
        res.on("error", (err) => {
          appendAppEvent("usb", `${label} via backend HTTP falhou: ${err.message}`);
          finish({ kind: "unavailable" });
        });
      },
    );
    const cancelTimeout = setLoopAwareTimeout(timeoutMs, () => {
      appendAppEvent("usb", `${label} via backend HTTP excedeu ${timeoutMs} ms`);
      req.destroy();
      finish({ kind: "timeout" });
    });
    req.on("error", (err) => {
      appendAppEvent("usb", `${label} via backend HTTP indisponivel: ${err.message}`);
      finish({ kind: "unavailable" });
    });
    req.end();
  });
}

async function runNativeUsbEjectViaGoCli(normalizedRoot: string): Promise<NativePostResult<NativeGoUsbEjectResponse>> {
  if (!isNativeUsbCliEnabled()) return { kind: "unavailable" };
  let exePath = "";
  try {
    exePath = getGodsendExePath();
  } catch {
    return { kind: "unavailable" };
  }
  if (!exePath || !existsSync(exePath)) return { kind: "unavailable" };

  return new Promise<NativePostResult<NativeGoUsbEjectResponse>>((resolve) => {
    let settled = false;
    let stdoutPreview = "";
    const finish = (val: NativePostResult<NativeGoUsbEjectResponse>) => {
      if (settled) return;
      settled = true;
      cancelTimeout();
      resolve(val);
    };
    const child = execFile(
      exePath,
      ["--eject-windows-usb", `--root=${normalizedRoot}`],
      { windowsHide: true, maxBuffer: 1024 * 1024 },
      (_error, stdout) => {
        const trimmed = String(stdout || "").trim();
        if (!trimmed) {
          finish({ kind: "unavailable" });
          return;
        }
        try {
          const parsed = JSON.parse(trimmed) as NativeGoUsbEjectResponse;
          if (typeof parsed?.ok === "boolean") {
            finish({ kind: "ok", data: parsed });
            return;
          }
          finish({ kind: "unavailable" });
        } catch {
          finish({ kind: "unavailable" });
        }
      },
    );
    child.stdout?.on("data", (chunk: Buffer | string) => {
      if (stdoutPreview.length < 512) {
        stdoutPreview += String(chunk);
      }
      if (stdoutPreview.includes("Backend Server v")) {
        try {
          child.kill();
        } catch {}
        appendAppEvent("usb", "ejecao Win32 via CLI ignorada: binario sem suporte a --eject-windows-usb");
        finish({ kind: "unavailable" });
      }
    });
    const cancelTimeout = setLoopAwareTimeout(NATIVE_USB_EJECT_TIMEOUT_MS, () => {
      try {
        child.kill();
      } catch {}
      appendAppEvent("usb", `ejecao Win32 via CLI excedeu ${NATIVE_USB_EJECT_TIMEOUT_MS} ms`);
      finish({ kind: "timeout" });
    });
  }).catch((err: any) => {
    // Same as runNativeUsbViaGoCli: a denied program throws.
    appendAppEvent("usb", `ejecao Win32 via CLI indisponivel: ${err?.message || err}`);
    return { kind: "unavailable" };
  });
}

/**
 * Best-effort Win32 volume/directory flush (`FlushFileBuffers`) via the running Go backend.
 * Commits dirty FAT32 directory clusters, FAT tables, and FSInfo metadata to physical storage.
 */
export async function flushWindowsUsbVolume(rootPath: string): Promise<boolean> {
  if (process.platform !== "win32") return false;
  const normalizedRoot = normalizeRoot(rootPath);
  if (!/^[A-Z]:\\$/.test(normalizedRoot)) return false;
  if (isBackendStarting()) {
    await waitForBackendListening(BACKEND_USB_STARTUP_WAIT_MS);
  }
  const params = new URLSearchParams({ root: normalizedRoot });
  const res = await postNativeBackendJson<NativeGoUsbFlushResponse>(
    `/tools/windows-usb-flush?${params.toString()}`,
    NATIVE_USB_FLUSH_TIMEOUT_MS,
    "flush de volume Win32",
  );
  if (res.kind === "ok" && res.data?.ok && res.data.flushed) {
    appendAppEvent("usb", `volume ${normalizedRoot} sincronizado via Win32 FlushFileBuffers`);
    return true;
  }
  return false;
}

/**
 * Builds the PowerShell fallback eject script used ONLY when neither the Go backend HTTP
 * nor the Go CLI native Win32 PnP (`CM_Request_Device_EjectW`) path is available.
 *
 * Unlike the old hardcoded `$drive.InvokeVerb("E&ject")` — which silently no-oped on PT-BR
 * Windows (`E&jetar`) and on ALL external USB HDDs (`DriveType = Fixed`, which have no Shell
 * eject verb) while still printing "OK" — this script matches localized eject verbs AND
 * verifies that the volume actually unmounted before returning OK.
 */
export function buildPowerShellEjectFallbackScript(driveLetter: string): string {
  const letter = String(driveLetter || "").trim().replace(/[:\\\/]/g, "").toUpperCase();
  return String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$letter = '${letter}'
try {
  $shell = New-Object -ComObject Shell.Application
  $drive = $shell.Namespace(17).ParseName("${letter}:")
  if (-not $drive) {
    Write-Output "FAIL: Dispositivo nao encontrado no Shell"
    exit 0
  }
  $ejectVerb = $null
  foreach ($verb in @($drive.Verbs())) {
    $clean = ([string]$verb.Name) -replace '&', ''
    if ($clean -match '^(Eject|Ejetar|Expulsar|Auswerfen|Éjecter|Ejecter|Espelli|Uitwerpen|Wysuń)$') {
      $ejectVerb = $verb
      break
    }
  }
  if (-not $ejectVerb) {
    Write-Output "FAIL: VERB_UNAVAILABLE"
    exit 0
  }
  $ejectVerb.DoIt()
  $unmounted = $false
  for ($i = 0; $i -lt 25; $i++) {
    Start-Sleep -Milliseconds 100
    $stillMounted = $false
    try {
      $di = New-Object System.IO.DriveInfo("${letter}:")
      if ($di.IsReady) { $stillMounted = $true }
    } catch {}
    if (-not $stillMounted) {
      $unmounted = $true
      break
    }
  }
  if ($unmounted) {
    Write-Output "OK"
  } else {
    Write-Output "FAIL: STILL_MOUNTED"
  }
} catch {
  Write-Output "FAIL: $($_.Exception.Message)"
}
`;
}

function formatNativeEjectFailureForUser(driveLetter: string, res: NativeGoUsbEjectResponse): string {
  if (res.vetoed) {
    return `O Windows informou que algum programa ou pasta ainda está usando o dispositivo (${driveLetter}:). Feche todas as janelas desse pendrive ou HD e clique em ejetar novamente (ou use “Remover Hardware com Segurança” perto do relógio do Windows).`;
  }
  return `Não foi possível ejetar o dispositivo (${driveLetter}:) automaticamente. Feche todas as pastas abertas dele e use “Remover Hardware com Segurança” perto do relógio do Windows antes de desconectar.`;
}

export async function safelyEjectWindowsDrive(rootPath: string): Promise<{ ok: boolean; error?: string }> {
  if (process.platform !== "win32") {
    return { ok: false, error: "A ejeção de dispositivos só é suportada no Windows." };
  }
  const driveLetter = rootPath.trim().replace(/[:\\\/]/g, "").toUpperCase();
  if (!driveLetter || driveLetter.length !== 1 || !/^[A-Z]$/.test(driveLetter)) {
    return { ok: false, error: "Letra da unidade inválida para ejeção." };
  }
  const normalizedRoot = `${driveLetter}:\\`;

  // 1. Primary path: Native Win32 PnP (FlushFileBuffers + CM_Request_Device_EjectW + unmount check)
  // via Go backend HTTP or one-shot CLI. Works on all Windows languages and for BOTH USB flash drives
  // (DRIVE_REMOVABLE) and external USB HDDs (DRIVE_FIXED / UASP) without administrator privileges.
  if (isBackendStarting()) {
    await waitForBackendListening(BACKEND_USB_STARTUP_WAIT_MS);
  }
  const params = new URLSearchParams({ root: normalizedRoot });
  let nativeAttempt = await postNativeBackendJson<NativeGoUsbEjectResponse>(
    `/tools/windows-usb-eject?${params.toString()}`,
    NATIVE_USB_EJECT_TIMEOUT_MS,
    "ejecao Win32",
  );
  if (nativeAttempt.kind === "unavailable") {
    nativeAttempt = await runNativeUsbEjectViaGoCli(normalizedRoot);
  }
  if (nativeAttempt.kind === "timeout") {
    return {
      ok: false,
      error: `O Windows ainda está finalizando a gravação no dispositivo (${driveLetter}:). Aguarde alguns segundos, feche pastas abertas dele e tente ejetar novamente (ou use “Remover Hardware com Segurança” perto do relógio do Windows).`,
    };
  }
  if (nativeAttempt.kind === "ok") {
    const nativeRes = nativeAttempt.data;
    if (nativeRes.ok === true && nativeRes.verifiedUnmounted !== false) {
      appendAppEvent(
        "usb",
        `Dispositivo ${driveLetter}: ejetado com seguranca via Win32 (${nativeRes.method || "win32-pnp"}, flush=${nativeRes.flushed === true}, dev=${nativeRes.deviceInstanceId || "-"}).`,
      );
      return { ok: true };
    }
    const rawDetail = [
      nativeRes.error || "sem detalhe",
      nativeRes.vetoed ? `vetoType=${nativeRes.vetoType ?? "?"} vetoName=${nativeRes.vetoName || "?"}` : "",
      nativeRes.deviceInstanceId ? `dev=${nativeRes.deviceInstanceId}` : "",
    ]
      .filter(Boolean)
      .join("; ");
    appendAppEvent("usb", `Falha na ejecao Win32 de ${driveLetter}: ${rawDetail}`);
    return {
      ok: false,
      error: formatNativeEjectFailureForUser(driveLetter, nativeRes),
    };
  }

  // 2. Fallback (only when Go backend/CLI is unavailable): localized Shell eject verb + unmount verification.
  const script = buildPowerShellEjectFallbackScript(driveLetter);
  try {
    const res = await runPowerShell(script, 10_000, "ejecao", false);
    const trimmed = res.trim();
    if (trimmed === "OK" || trimmed.split(/\r?\n/).some((line) => line.trim() === "OK")) {
      appendAppEvent("usb", `Dispositivo ${driveLetter}: ejetado com sucesso (fallback Shell verificado).`);
      return { ok: true };
    }
    const rawReason = trimmed.replace(/^FAIL:\s*/i, "");
    appendAppEvent("usb", `Falha ao ejetar ${driveLetter}: ${rawReason || "sem detalhe"}`);
    if (rawReason === "VERB_UNAVAILABLE") {
      return {
        ok: false,
        error: `O Windows não liberou a ejeção direta para este disco (${driveLetter}:). Feche todas as pastas dele e use “Remover Hardware com Segurança” perto do relógio do Windows antes de desconectar.`,
      };
    }
    return {
      ok: false,
      error: `Não foi possível ejetar o dispositivo (${driveLetter}:). Feche todas as pastas dele que estiverem abertas no Windows e tente novamente (ou use “Remover Hardware com Segurança” perto do relógio do Windows).`,
    };
  } catch (err: any) {
    appendAppEvent("usb", `Exceção ao ejetar ${driveLetter}: ${err?.message || String(err)}`);
    return {
      ok: false,
      error: `Não foi possível ejetar o dispositivo (${driveLetter}:). Feche todas as pastas dele que estiverem abertas no Windows e tente novamente.`,
    };
  }
}

const MOUNTVOL_REREADS = 2;
const MOUNTVOL_REREAD_DELAY_MS = 1_000;

async function readSingleUsbTarget(normalizedRoot: string): Promise<SafeUsbDevice> {
  let devices: SafeUsbDevice[];
  try {
    devices = await enumerateSafeWindowsUsbDevices(false, normalizedRoot);
  } catch (error) {
    throw await explainSlowEnumeration(error, normalizedRoot);
  }
  const matches = devices.filter((device) => normalizeRoot(device.rootPath) === normalizedRoot);
  if (matches.length !== 1) {
    throw new Error(
      "Não foi possível identificar uma única unidade USB física para o destino selecionado.",
    );
  }
  return matches[0];
}

function stillMatches(expectedFingerprint: string, device: SafeUsbDevice): boolean {
  try {
    assertDeviceStillMatches(expectedFingerprint, device);
    return true;
  } catch {
    return false;
  }
}

export async function requireSafeWindowsUsbTarget(
  rootPath: string,
  expectedFingerprint: string,
): Promise<SafeUsbDevice> {
  if (process.platform !== "win32") {
    throw new Error("O preparador seguro está disponível somente no Windows nesta fase.");
  }

  const normalizedRoot = normalizeRoot(rootPath);
  let current = await readSingleUsbTarget(normalizedRoot);

  // `mountvol` prints its error to stdout, so while Windows remounts the volume the row's identity is
  // that error text, and no fingerprint taken with the GUID matches it — nor does the other script's
  // row (below), since it runs the same `mountvol`. A refusal here killed the preparation of a stick
  // nobody touched, so read the same drive again first. Acceptance is unchanged: the reading that
  // passes still has to match the fingerprint exactly.
  // [[electron-main-preparo-com-formatar-antes-falha-em-dispositivo-mudou-desde-a-selecao-logo-depois-de-formatar_2026-12-04T20-09]]
  for (
    let reread = 0;
    reread < MOUNTVOL_REREADS &&
    !isMountManagerVolumeGuid(current.volumeGuid) &&
    !stillMatches(expectedFingerprint, current);
    reread++
  ) {
    appendAppEvent(
      "usb",
      `revalidacao de ${normalizedRoot} sem GUID do volume (${describeVolumeIdentity(current)}); lendo de novo`,
    );
    await wait(MOUNTVOL_REREAD_DELAY_MS);
    try {
      current = await readSingleUsbTarget(normalizedRoot);
    } catch {
      break; // The drive did not answer this time: judge the reading already in hand.
    }
  }

  try {
    assertDeviceStillMatches(expectedFingerprint, current);
    return current;
  } catch (initialError: any) {
    // A fingerprint minted by one enumeration script is never reproduced by the
    // other, and which script answers is decided at runtime — so retry against the
    // path the user's fingerprint must have come from before accusing them of
    // swapping a device that never left the port. See planRevalidationRetry() for
    // why the retry is deliberately asymmetric.
    const retry = planRevalidationRetry(current);
    if (retry !== "none") {
      const [fallbackScript, fallbackTimeout] =
        retry === "physical"
          ? ([ENUMERATE_USB_SCRIPT, USB_ENUMERATION_TIMEOUT_MS] as const)
          : ([ENUMERATE_REMOVABLE_SCRIPT, REMOVABLE_ENUMERATION_TIMEOUT_MS] as const);
      try {
        const recovered = await revalidateWithScript(
          fallbackScript,
          fallbackTimeout,
          normalizedRoot,
          expectedFingerprint,
        );
        if (recovered) return recovered;
      } catch {
        // The other path cannot confirm it either; report the original failure.
      }
    }
    // What changed is the only lead when this fires on a stick nobody touched.
    // [[electron-main-preparo-com-formatar-antes-falha-em-dispositivo-mudou-desde-a-selecao-logo-depois-de-formatar_2026-12-04T20-09]]
    appendAppEvent(
      "usb",
      `revalidacao recusou ${normalizedRoot}: esperado ${String(expectedFingerprint).slice(0, 12)}, ` +
        `atual ${describeVolumeIdentity(current)}`,
    );
    throw initialError;
  }
}

/**
 * Re-runs one specific enumeration script and revalidates the selection against
 * whatever it reports for `normalizedRoot`.
 *
 * Returns null when that script cannot single out the drive; throws when it can
 * but the device does not match. Either way the caller falls back to the error
 * from the first attempt.
 */
async function revalidateWithScript(
  script: string,
  timeoutMs: number,
  normalizedRoot: string,
  expectedFingerprint: string,
): Promise<SafeUsbDevice | null> {
  const systemDrive = process.env.SystemDrive || "C:";
  const output = (
    await runPowerShell(script, enumerationTimeout(timeoutMs), "revalidacao pela outra enumeracao")
  ).trim();
  if (!output) return null;

  const parsed = JSON.parse(output);
  const rows = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
  const candidates = rows
    .filter((row: any) => row?.RootPath && !isFixedDriveMarker(row))
    .map((row: any) => enrichDeviceSafety(parsePhysicalDevice(row), systemDrive))
    .filter((device) => normalizeRoot(device.rootPath) === normalizedRoot);
  if (candidates.length !== 1) return null;

  assertDeviceStillMatches(expectedFingerprint, candidates[0]);
  return (await fillAllocationUnits(candidates))[0];
}


