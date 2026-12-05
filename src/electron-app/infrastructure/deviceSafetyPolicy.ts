import { createHash } from "crypto";

export type DeviceSafetyCode =
  | "NOT_USB"
  | "BOOT_OR_SYSTEM"
  | "WINDOWS_VOLUME"
  | "DISK_ZERO"
  | "READ_ONLY"
  | "OFFLINE"
  | "AMBIGUOUS_IDENTITY"
  | "INVALID_CAPACITY"
  | "MULTIPLE_MOUNTED_PARTITIONS";

export interface PhysicalUsbDevice {
  rootPath: string;
  label: string;
  fileSystem: string;
  sizeBytes: number;
  partitionSizeBytes: number;
  freeBytes: number;
  allocationUnitBytes: number;
  diskNumber: number;
  partitionNumber: number;
  diskUniqueId: string;
  serialNumber: string;
  volumeGuid: string;
  friendlyName: string;
  manufacturer: string;
  busType: string;
  partitionStyle: string;
  // Physical layout, read only by ENUMERATE_USB_SCRIPT; 0 means unknown (native and CIM rows).
  // Deliberately absent from createDeviceFingerprint: the fingerprint seeds the transaction id.
  /** Every partition on the disk, including the ones without a drive letter. */
  partitionCount: number;
  /** MBR partition type byte (11/12 = FAT32); 0 on GPT. */
  mbrType: number;
  /** Starting byte offset of the partition on disk; 0 indicates a superfloppy (no real MBR table). Undefined when unknown. */
  partitionOffsetBytes?: number;
  logicalSectorSize: number;
  physicalSectorSize: number;
  driveType: string;
  diskPath: string;
  operationalStatus: string;
  healthStatus?: string;
  needsRepair?: boolean;
  isBoot: boolean;
  isSystem: boolean;
  isReadOnly: boolean;
  isOffline: boolean;
  mountedPartitionCount: number;
}

export interface DeviceSafetyAssessment {
  allowed: boolean;
  codes: DeviceSafetyCode[];
  reasons: string[];
}

export interface SafeUsbDevice extends PhysicalUsbDevice {
  fingerprint: string;
  safety: DeviceSafetyAssessment;
}

const MIN_DEVICE_SIZE_BYTES = 1024 ** 3;

function normalized(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

export function normalizeDriveRoot(value: string): string {
  const match = value.trim().match(/^([a-z]):/i);
  return match ? `${match[1].toUpperCase()}:\\` : value.trim();
}


export function createDeviceFingerprint(device: PhysicalUsbDevice): string {
  const identity = [
    "xbox360-usb-device-v1",
    device.diskNumber,
    device.partitionNumber,
    normalized(device.diskUniqueId),
    normalized(device.serialNumber),
    normalized(device.volumeGuid),
    normalized(device.manufacturer),
    normalized(device.friendlyName),
    normalized(device.busType),
    device.sizeBytes,
    normalizeDriveRoot(device.rootPath),
  ].join("\n");

  return createHash("sha256").update(identity, "utf8").digest("hex");
}

// Same pattern as `hasStableVolumeIdentity` in BadAvatarUsbPage.tsx, which gates "Formatar antes".
const MOUNT_MANAGER_VOLUME_GUID = /^\\\\\?\\Volume\{[0-9a-f-]+\}\\?$/i;

/**
 * Whether `mountvol <root> /L` answered with the volume's GUID. When it fails it prints the error to
 * stdout, so the enumeration scripts turn the localized error text ("O sistema nao pode encontrar o
 * arquivo especificado.") into the device's identity; when it prints nothing they fall back to
 * `removable|<root>|<size>|<label>`. Neither survives the next reading that gets the GUID.
 */
export function isMountManagerVolumeGuid(value: unknown): boolean {
  return MOUNT_MANAGER_VOLUME_GUID.test(String(value ?? "").trim());
}

/** A device's identity for the app log, which goes to telemetry: no volume label and no raw GUID. */
export function describeVolumeIdentity(device: SafeUsbDevice): string {
  const guid = String(device.volumeGuid ?? "").trim();
  const kind = isMountManagerVolumeGuid(guid)
    ? "volume"
    : guid.startsWith("removable|")
      ? "fallback"
      : guid
        ? "erro"
        : "vazio";
  return (
    `${device.fingerprint.slice(0, 12)} guid=${kind} tamanho=${device.sizeBytes} ` +
    `origem=${device.diskNumber === -1 ? "nativa" : "fisica"}`
  );
}

export function assessDeviceSafety(
  device: PhysicalUsbDevice,
  systemDrive = "C:",
): DeviceSafetyAssessment {
  const codes: DeviceSafetyCode[] = [];
  const reasons: string[] = [];
  const reject = (code: DeviceSafetyCode, reason: string) => {
    if (!codes.includes(code)) {
      codes.push(code);
      reasons.push(reason);
    }
  };

  if (normalized(device.busType) !== "usb") {
    reject("NOT_USB", "O disco físico não usa barramento USB.");
  }
  if (device.isBoot || device.isSystem) {
    reject("BOOT_OR_SYSTEM", "O Windows identifica este disco como boot ou sistema.");
  }
  if (normalizeDriveRoot(device.rootPath)[0] === normalizeDriveRoot(systemDrive)[0]) {
    reject("WINDOWS_VOLUME", "Esta unidade contém o Windows em execução.");
  }
  if (device.diskNumber === 0) {
    reject("DISK_ZERO", "O disco físico 0 nunca pode ser preparado automaticamente.");
  }
  if (device.isReadOnly) {
    reject("READ_ONLY", "O disco está marcado como somente leitura.");
  }
  if (device.isOffline) {
    reject("OFFLINE", "O disco está offline.");
  }
  if (!normalized(device.diskUniqueId) && !normalized(device.serialNumber)) {
    reject(
      "AMBIGUOUS_IDENTITY",
      "O dispositivo não fornece identificador único nem número de série suficiente para uma revalidação segura.",
    );
  }
  if (!Number.isSafeInteger(device.sizeBytes) || device.sizeBytes < MIN_DEVICE_SIZE_BYTES) {
    reject("INVALID_CAPACITY", "A capacidade física informada é inválida ou inferior a 1 GB.");
  }
  if (device.mountedPartitionCount !== 1) {
    reject(
      "MULTIPLE_MOUNTED_PARTITIONS",
      "O disco precisa possuir exatamente uma partição montada para o fluxo automático.",
    );
  }

  return { allowed: codes.length === 0, codes, reasons };
}

export function enrichDeviceSafety(
  device: PhysicalUsbDevice,
  systemDrive = "C:",
): SafeUsbDevice {
  return {
    ...device,
    fingerprint: createDeviceFingerprint(device),
    safety: assessDeviceSafety(device, systemDrive),
  };
}

export function createSyntheticRemovableFingerprint(
  device: PhysicalUsbDevice,
  customSizeBytes?: number,
): string {
  const volumeGuid = normalized(device.volumeGuid);
  const size =
    typeof customSizeBytes === "number" && customSizeBytes > 0
      ? customSizeBytes
      : (device.partitionSizeBytes || device.sizeBytes);

  const identity = [
    "xbox360-usb-device-v1",
    -1,
    -1,
    volumeGuid,
    volumeGuid,
    volumeGuid,
    "",
    normalized("Dispositivo USB removivel"),
    "usb",
    size,
    normalizeDriveRoot(device.rootPath),
  ].join("\n");

  return createHash("sha256").update(identity, "utf8").digest("hex");
}

export function assertDeviceStillMatches(
  expectedFingerprint: string,
  current: SafeUsbDevice,
): void {
  const exactMatch = Boolean(expectedFingerprint && expectedFingerprint === current.fingerprint);

  const matchesSynthetic = (): boolean => {
    if (!expectedFingerprint || !current.volumeGuid) return false;

    if (
      current.partitionSizeBytes &&
      expectedFingerprint === createSyntheticRemovableFingerprint(current, current.partitionSizeBytes)
    ) {
      return true;
    }

    if (
      current.sizeBytes &&
      expectedFingerprint === createSyntheticRemovableFingerprint(current, current.sizeBytes)
    ) {
      return true;
    }

    if (expectedFingerprint === createSyntheticRemovableFingerprint(current)) {
      return true;
    }

    return false;
  };

  if (!exactMatch && !matchesSynthetic()) {
    throw new Error(
      "O dispositivo mudou desde a seleção. Atualize a lista e selecione novamente antes de continuar.",
    );
  }
  if (!current.safety.allowed) {
    throw new Error(`Operação bloqueada: ${current.safety.reasons.join(" ")}`);
  }
}

export type RevalidationRetryPath = "physical" | "native" | "none";

/**
 * Which enumeration script, if any, is worth re-running after a failed revalidation.
 *
 * The native script (DriveInfo + mountvol) and the physical one (Get-Disk) mint
 * different fingerprints for the same stick, and which one answers is decided at
 * runtime. So a mismatch often means "the other path answered this time" rather
 * than "the device changed" — but retrying is **not** symmetric:
 *
 * - Native row → retry physical. The physical script reports the real `isReadOnly`,
 *   `isOffline`, `isBoot`/`isSystem` and mounted-partition count, so a second
 *   opinion from it can only tighten the verdict. Always worth it.
 * - Physical row → retry native only when the physical verdict was `allowed`. The
 *   native rows hardcode those flags to their permissive value and the partition
 *   count to 1, so retrying after a block would hand back as safe a device that
 *   the physical enumeration had just refused — a write-protected stick, or one
 *   that grew a second mounted partition.
 *
 * The `Removable` requirement is about cost, not safety: the native script skips
 * anything that is not `DriveType.Removable`, so for a USB HDD (reported as
 * `Fixed`) the retry cannot produce a row at all and would only spend a process
 * and a timeout before the same error is raised.
 */
export function planRevalidationRetry(current: SafeUsbDevice): RevalidationRetryPath {
  if (current.diskNumber === -1) return "physical";
  if (!current.safety.allowed) return "none";
  if (normalized(current.driveType) !== "removable") return "none";
  return "native";
}

