/**
 * Browser-safe selection and presentation helpers for USB preparation pages
 * (`BadAvatarUsbPage.tsx` and `XboxOneSeriesUsbPage.tsx`).
 *
 * When more than one eligible USB device is connected, the UI must never pick
 * the first one automatically: the user must see name, size, and volume label
 * of every device and choose explicitly which one will be prepared (and, if
 * "Formatar antes" is enabled, wiped).
 */

export interface UsbDeviceDisplayInput {
  rootPath?: string;
  label?: string;
  friendlyName?: string;
  manufacturer?: string;
  sizeBytes?: number;
  fileSystem?: string;
  freeBytes?: number;
  diskNumber?: number;
  isUnassigned?: boolean;
}

export interface UsbDevicePresentation {
  rootLabel: string;
  deviceName: string;
  volumeLabel: string;
  sizeText: string;
  freeText: string;
  /** Concise single-line label for summaries, warnings, and <option> elements. */
  summary: string;
}

export interface PreparedUsbSnapshot {
  key: string;
  rootPath: string;
  diskNumber?: number;
  displayName: string;
  label: string;
  sizeBytes: number;
  summary: string;
}

export interface DriveSelectionInput<T> {
  items: T[];
  currentSelection: string;
  selectionWasManual: boolean;
  getKey: (item: T) => string;
  isAllowed: (item: T) => boolean;
}

export interface DriveSelectionResolution {
  selectedKey: string;
  selectionWasManual: boolean;
  allowedCount: number;
  requiresExplicitChoice: boolean;
}

export function formatUsbBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  const tb = bytes / (1024 ** 4);
  if (tb >= 1) return `${tb.toFixed(1)} TB`;
  const gb = bytes / (1024 ** 3);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${Math.round(bytes / (1024 ** 2))} MB`;
}

function normalizeRootLabel(rootPath?: string): string {
  const trimmed = String(rootPath || "").trim();
  if (!trimmed) return "";
  return trimmed.replace(/\\+$/, "");
}

function combineManufacturerAndModel(manufacturer?: string, friendlyName?: string): string {
  const mfg = String(manufacturer || "").trim();
  const model = String(friendlyName || "").trim();
  if (mfg && model) {
    if (model.toLowerCase().startsWith(mfg.toLowerCase())) {
      return model;
    }
    return `${mfg} ${model}`;
  }
  return model || mfg;
}

/**
 * Produces human-readable fields (letter/root, device hardware name, volume label,
 * and size) so multiple USB devices can always be distinguished at a glance.
 */
export function describeUsbDevice(device: UsbDeviceDisplayInput): UsbDevicePresentation {
  const rootLabel = device.isUnassigned
    ? "Sem letra (Formato Xbox)"
    : normalizeRootLabel(device.rootPath) || "USB";
  const volumeLabel = String(device.label || "").trim();
  const hardwareName = combineManufacturerAndModel(device.manufacturer, device.friendlyName);
  const deviceName = hardwareName || volumeLabel || "Dispositivo USB";
  const sizeText = formatUsbBytes(device.sizeBytes);
  const freeText = formatUsbBytes(device.freeBytes);

  const labelDiffersFromName =
    Boolean(volumeLabel) && volumeLabel.toLowerCase() !== deviceName.toLowerCase();

  const detailParts: string[] = [];
  if (sizeText) detailParts.push(sizeText);
  if (labelDiffersFromName) detailParts.push(`rótulo "${volumeLabel}"`);

  const detailsSuffix = detailParts.length > 0 ? ` (${detailParts.join(", ")})` : "";
  const summary = `${rootLabel} — ${deviceName}${detailsSuffix}`;

  return {
    rootLabel,
    deviceName,
    volumeLabel,
    sizeText,
    freeText,
    summary,
  };
}

export function createPreparedUsbSnapshot(
  key: string,
  device: UsbDeviceDisplayInput,
): PreparedUsbSnapshot {
  const presentation = describeUsbDevice(device);
  return {
    key,
    rootPath: String(device.rootPath || ""),
    diskNumber: typeof device.diskNumber === "number" ? device.diskNumber : undefined,
    displayName: presentation.deviceName,
    label: presentation.volumeLabel,
    sizeBytes: Number(device.sizeBytes || 0),
    summary: presentation.summary,
  };
}

/**
 * Resolves which USB device should be selected after a device scan.
 *
 * Rules:
 * - 2+ allowed devices: never auto-select; keep `currentSelection` only if it
 *   was explicitly chosen by the user and is still present in `items`.
 * - 1 allowed device: preserve manual choice if still present, otherwise
 *   auto-select that single allowed device (existing behavior).
 * - 0 allowed devices: preserve manual choice if still present, otherwise
 *   select the first blocked item so its block reason is displayed.
 */
export function resolveUsbDriveSelection<T>({
  items,
  currentSelection,
  selectionWasManual,
  getKey,
  isAllowed,
}: DriveSelectionInput<T>): DriveSelectionResolution {
  const allowedItems = items.filter(isAllowed);
  const allowedCount = allowedItems.length;
  const requiresExplicitChoice = allowedCount > 1;

  if (items.length === 0) {
    return {
      selectedKey: "",
      selectionWasManual: false,
      allowedCount: 0,
      requiresExplicitChoice: false,
    };
  }

  const currentExists = Boolean(
    currentSelection && items.some((item) => getKey(item) === currentSelection),
  );

  if (requiresExplicitChoice) {
    if (currentExists && selectionWasManual) {
      return {
        selectedKey: currentSelection,
        selectionWasManual: true,
        allowedCount,
        requiresExplicitChoice: true,
      };
    }
    return {
      selectedKey: "",
      selectionWasManual: false,
      allowedCount,
      requiresExplicitChoice: true,
    };
  }

  if (currentExists && selectionWasManual) {
    return {
      selectedKey: currentSelection,
      selectionWasManual: true,
      allowedCount,
      requiresExplicitChoice: false,
    };
  }

  if (allowedCount === 1) {
    return {
      selectedKey: getKey(allowedItems[0]),
      selectionWasManual: false,
      allowedCount: 1,
      requiresExplicitChoice: false,
    };
  }

  return {
    selectedKey: getKey(items[0]),
    selectionWasManual: false,
    allowedCount: 0,
    requiresExplicitChoice: false,
  };
}

function normRootKey(rootPath?: string): string {
  const match = String(rootPath || "").trim().match(/^([a-z]):/i);
  return match ? `${match[1].toUpperCase()}:\\` : String(rootPath || "").trim().toLowerCase();
}

/**
 * Returns summaries of all USB devices in `items` that are NOT the prepared device.
 * Matches by key, normalized root letter, and (when positive) diskNumber so a disk
 * that gained a new drive letter after formatting is never reported as "another USB".
 */
export function collectOtherUsbSummaries<T extends UsbDeviceDisplayInput>(
  items: T[],
  getKey: (item: T) => string,
  prepared: Pick<PreparedUsbSnapshot, "key" | "rootPath" | "diskNumber"> | null,
): string[] {
  if (!prepared) return [];
  const preparedRoot = normRootKey(prepared.rootPath);
  const hasPositiveDisk = typeof prepared.diskNumber === "number" && prepared.diskNumber > 0;
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of items) {
    const key = getKey(item);
    if (key === prepared.key) continue;
    const itemRoot = normRootKey(item.rootPath);
    if (preparedRoot && itemRoot && itemRoot === preparedRoot) continue;
    if (hasPositiveDisk && typeof item.diskNumber === "number" && item.diskNumber === prepared.diskNumber) {
      continue;
    }
    const summary = describeUsbDevice(item).summary;
    if (!seen.has(summary)) {
      seen.add(summary);
      result.push(summary);
    }
  }
  return result;
}
