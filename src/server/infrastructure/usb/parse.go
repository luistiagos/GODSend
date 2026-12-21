package usb

import (
	"encoding/binary"
	"fmt"
	"sort"
	"strings"
)

// Win32 GetDriveTypeW constants.
const (
	winDriveUnknown   = 0
	winDriveNoRootDir = 1
	winDriveRemovable = 2
	winDriveFixed     = 3
	winDriveRemote    = 4
	winDriveCDRom     = 5
	winDriveRAMDisk   = 6
)

// Win32 STORAGE_BUS_TYPE constants (winioctl.h).
const (
	busTypeUnknown           = 0x00
	busTypeScsi              = 0x01
	busTypeAtapi             = 0x02
	busTypeAta               = 0x03
	busType1394              = 0x04
	busTypeSsa               = 0x05
	busTypeFibre             = 0x06
	busTypeUsb               = 0x07
	busTypeRAID              = 0x08
	busTypeiScsi             = 0x09
	busTypeSas               = 0x0A
	busTypeSata              = 0x0B
	busTypeSd                = 0x0C
	busTypeMmc               = 0x0D
	busTypeVirtual           = 0x0E
	busTypeFileBackedVirtual = 0x0F
	busTypeSpaces            = 0x10
	busTypeNvme              = 0x11
	busTypeSCM               = 0x12
	busTypeUfs               = 0x13
)

// Win32 PARTITION_STYLE constants.
const (
	partitionStyleMBR = 0
	partitionStyleGPT = 1
	partitionStyleRAW = 2
)

// Win32 GET_DISK_ATTRIBUTES flags.
const (
	diskAttributeOffline  = 0x0000000000000001
	diskAttributeReadOnly = 0x0000000000000002
)

type storageDeviceInfo struct {
	RemovableMedia bool
	Vendor         string
	Product        string
	Serial         string
	BusType        uint32
}

type partitionInfo struct {
	Style           string
	StartingOffset  int64
	PartitionLength int64
	PartitionNumber int
	MbrType         int
}

type driveLayoutInfo struct {
	Style          string
	PartitionCount int
	MBRSignature   uint32
	GPTDiskID      string
}

type letterCandidate struct {
	Letter    byte
	DriveType uint32
}

type letterProbeOutcome struct {
	Letter      byte
	DriveType   uint32
	DurationMs  int64
	Status      string // ok | not_ready | skipped_non_usb | timeout | error
	Error       string
	DiskNumber  int // -1 when unknown
	BusTypeName string
	Device      *WindowsUSBDevice
}

func driveTypeName(dt uint32) string {
	switch dt {
	case winDriveRemovable:
		return "Removable"
	case winDriveFixed:
		return "Fixed"
	case winDriveRemote:
		return "Network"
	case winDriveCDRom:
		return "CDRom"
	case winDriveRAMDisk:
		return "Ram"
	default:
		return "Unknown"
	}
}

func busTypeName(bt uint32) string {
	switch bt {
	case busTypeUnknown:
		return "Unknown"
	case busTypeScsi:
		return "SCSI"
	case busTypeAtapi:
		return "ATAPI"
	case busTypeAta:
		return "ATA"
	case busType1394:
		return "1394"
	case busTypeSsa:
		return "SSA"
	case busTypeFibre:
		return "Fibre"
	case busTypeUsb:
		return "USB"
	case busTypeRAID:
		return "RAID"
	case busTypeiScsi:
		return "iSCSI"
	case busTypeSas:
		return "SAS"
	case busTypeSata:
		return "SATA"
	case busTypeSd:
		return "SD"
	case busTypeMmc:
		return "MMC"
	case busTypeVirtual:
		return "Virtual"
	case busTypeFileBackedVirtual:
		return "FileBackedVirtual"
	case busTypeSpaces:
		return "Spaces"
	case busTypeNvme:
		return "NVMe"
	case busTypeSCM:
		return "SCM"
	case busTypeUfs:
		return "UFS"
	default:
		return fmt.Sprintf("Bus%d", bt)
	}
}

func partitionStyleName(style uint32) string {
	switch style {
	case partitionStyleMBR:
		return "MBR"
	case partitionStyleGPT:
		return "GPT"
	case partitionStyleRAW:
		return "RAW"
	default:
		return ""
	}
}

// isUSBCandidateBus enforces the strict safety invariant for enumerating drives:
//   - DRIVE_FIXED drives (internal HDDs/SSDs vs external USB HDDs) MUST positively
//     report BusTypeUsb (0x07). Failure to query StorageDeviceProperty or any
//     non-USB bus rejects the drive so internal disks are never listed.
//   - DRIVE_REMOVABLE drives are listed as "USB" when BusType is USB, SD, MMC,
//     Unknown, or when the device does not implement StorageDeviceProperty (matching
//     the legacy DriveInfo removable fallback). If the driver positively reports an
//     internal/virtual bus (SATA, NVMe, RAID, Virtual, etc.), it is rejected.
func isUSBCandidateBus(driveType uint32, busType uint32, hasStorageProp bool) (busLabel string, include bool) {
	if driveType == winDriveFixed {
		if hasStorageProp && busType == busTypeUsb {
			return "USB", true
		}
		if hasStorageProp {
			return busTypeName(busType), false
		}
		return "Unknown", false
	}
	if driveType == winDriveRemovable {
		if !hasStorageProp {
			return "USB", true
		}
		switch busType {
		case busTypeUsb, busTypeSd, busTypeMmc, busTypeUnknown:
			return "USB", true
		default:
			return busTypeName(busType), false
		}
	}
	return "Unknown", false
}

// sanitizeDescriptorString reads a NUL-terminated ASCII string from a Win32
// STORAGE_DEVICE_DESCRIPTOR buffer, stripping control/non-printable bytes and
// collapsing excess whitespace common in USB/SCSI inquiry strings.
func sanitizeDescriptorString(buf []byte, offset uint32) string {
	if offset == 0 || offset == 0xFFFFFFFF || int(offset) >= len(buf) {
		return ""
	}
	end := int(offset)
	for end < len(buf) && buf[end] != 0 {
		end++
	}
	var b strings.Builder
	b.Grow(end - int(offset))
	prevSpace := false
	for _, ch := range buf[offset:end] {
		if ch < 0x20 || ch >= 0x7F {
			continue
		}
		if ch == ' ' {
			if b.Len() == 0 || prevSpace {
				continue
			}
			prevSpace = true
			b.WriteByte(' ')
			continue
		}
		prevSpace = false
		b.WriteByte(ch)
	}
	return strings.TrimSpace(b.String())
}

// parseStorageDeviceDescriptor decodes a STORAGE_DEVICE_DESCRIPTOR buffer using
// fixed Windows ABI byte offsets (identical on amd64 and 386).
func parseStorageDeviceDescriptor(buf []byte) (storageDeviceInfo, bool) {
	if len(buf) < 32 {
		return storageDeviceInfo{}, false
	}
	vendorOff := binary.LittleEndian.Uint32(buf[12:16])
	productOff := binary.LittleEndian.Uint32(buf[16:20])
	serialOff := binary.LittleEndian.Uint32(buf[24:28])
	busType := binary.LittleEndian.Uint32(buf[28:32])
	return storageDeviceInfo{
		RemovableMedia: buf[10] != 0,
		Vendor:         sanitizeDescriptorString(buf, vendorOff),
		Product:        sanitizeDescriptorString(buf, productOff),
		Serial:         sanitizeDescriptorString(buf, serialOff),
		BusType:        busType,
	}, true
}

// parseStorageAccessAlignment decodes STORAGE_ACCESS_ALIGNMENT_DESCRIPTOR
// (fixed Windows ABI offsets, identical on amd64 and 386).
func parseStorageAccessAlignment(buf []byte) (logicalSector, physicalSector int, ok bool) {
	if len(buf) < 28 {
		return 0, 0, false
	}
	logical := int(binary.LittleEndian.Uint32(buf[16:20]))
	physical := int(binary.LittleEndian.Uint32(buf[24:28]))
	if logical <= 0 {
		return 0, 0, false
	}
	if physical <= 0 {
		physical = logical
	}
	return logical, physical, true
}

// parseDiskGeometryEx decodes DISK_GEOMETRY_EX (fixed Windows ABI offsets).
func parseDiskGeometryEx(buf []byte) (bytesPerSector int, diskSize int64, ok bool) {
	if len(buf) < 32 {
		return 0, 0, false
	}
	bps := int(binary.LittleEndian.Uint32(buf[20:24]))
	size := int64(binary.LittleEndian.Uint64(buf[24:32]))
	if size < 0 {
		size = 0
	}
	return bps, size, bps > 0 || size > 0
}

// parsePartitionInfoEx decodes PARTITION_INFORMATION_EX (144 bytes, fixed ABI offsets).
func parsePartitionInfoEx(buf []byte) (partitionInfo, bool) {
	if len(buf) < 40 {
		return partitionInfo{}, false
	}
	style := binary.LittleEndian.Uint32(buf[0:4])
	startOffset := int64(binary.LittleEndian.Uint64(buf[8:16]))
	partLength := int64(binary.LittleEndian.Uint64(buf[16:24]))
	partNumber := int(binary.LittleEndian.Uint32(buf[24:28]))
	mbrType := 0
	if style == partitionStyleMBR {
		mbrType = int(buf[32])
	}
	return partitionInfo{
		Style:           partitionStyleName(style),
		StartingOffset:  startOffset,
		PartitionLength: partLength,
		PartitionNumber: partNumber,
		MbrType:         mbrType,
	}, true
}

func formatGUID(b []byte) string {
	if len(b) < 16 {
		return ""
	}
	allZero := true
	for _, v := range b[:16] {
		if v != 0 {
			allZero = false
			break
		}
	}
	if allZero {
		return ""
	}
	d1 := binary.LittleEndian.Uint32(b[0:4])
	d2 := binary.LittleEndian.Uint16(b[4:6])
	d3 := binary.LittleEndian.Uint16(b[6:8])
	return fmt.Sprintf("{%08x-%04x-%04x-%02x%02x-%02x%02x%02x%02x%02x%02x}",
		d1, d2, d3, b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15])
}

// parseDriveLayoutEx decodes DRIVE_LAYOUT_INFORMATION_EX (48-byte header + N * 144-byte entries).
// On MBR disks, Windows pads PartitionCount to a multiple of 4 with empty slots; we count only
// real data partitions (non-zero length, non-zero type, excluding extended containers 0x05/0x0F).
func parseDriveLayoutEx(buf []byte) (driveLayoutInfo, bool) {
	const (
		headerSize = 48
		entrySize  = 144
	)
	if len(buf) < headerSize {
		return driveLayoutInfo{}, false
	}
	style := binary.LittleEndian.Uint32(buf[0:4])
	rawCount := int(binary.LittleEndian.Uint32(buf[4:8]))
	if rawCount < 0 {
		rawCount = 0
	}
	maxEntries := (len(buf) - headerSize) / entrySize
	if rawCount > maxEntries {
		rawCount = maxEntries
	}

	info := driveLayoutInfo{
		Style: partitionStyleName(style),
	}
	switch style {
	case partitionStyleMBR:
		info.MBRSignature = binary.LittleEndian.Uint32(buf[8:12])
		for i := 0; i < rawCount; i++ {
			entry := buf[headerSize+i*entrySize : headerSize+(i+1)*entrySize]
			partLen := int64(binary.LittleEndian.Uint64(entry[16:24]))
			partType := entry[32]
			// Skip unused MBR slots and extended partition containers (0x05 CHS / 0x0F LBA).
			if partLen <= 0 || partType == 0 || partType == 0x05 || partType == 0x0F {
				continue
			}
			info.PartitionCount++
		}
	case partitionStyleGPT:
		info.GPTDiskID = formatGUID(buf[8:24])
		for i := 0; i < rawCount; i++ {
			entry := buf[headerSize+i*entrySize : headerSize+(i+1)*entrySize]
			partLen := int64(binary.LittleEndian.Uint64(entry[16:24]))
			typeGUID := formatGUID(entry[32:48])
			if partLen <= 0 || typeGUID == "" {
				continue
			}
			info.PartitionCount++
		}
	case partitionStyleRAW:
		info.PartitionCount = 0
	default:
		return driveLayoutInfo{}, false
	}
	return info, true
}

// parseDiskAttributes decodes GET_DISK_ATTRIBUTES (16 bytes, fixed ABI offsets).
func parseDiskAttributes(buf []byte) (offline, readOnly, ok bool) {
	if len(buf) < 16 {
		return false, false, false
	}
	attrs := binary.LittleEndian.Uint64(buf[8:16])
	return attrs&diskAttributeOffline != 0, attrs&diskAttributeReadOnly != 0, true
}

func normalizeTargetLetter(root string) byte {
	s := strings.TrimSpace(root)
	if len(s) >= 2 && s[1] == ':' {
		c := s[0]
		if c >= 'a' && c <= 'z' {
			c -= 'a' - 'A'
		}
		if c >= 'A' && c <= 'Z' {
			return c
		}
	}
	return 0
}

// finalizeUSBDevices aggregates mounted partition counts across all probed letters,
// enforces system/boot disk markings, sorts deterministically by root path, and builds
// the non-PII diagnostic summary.
func finalizeUSBDevices(
	outcomes []letterProbeOutcome,
	systemDriveLetter byte,
	systemDiskNumber int,
) ([]WindowsUSBDevice, []DriveProbeDiagnostic, []string) {
	mountedByDisk := make(map[int]int)
	for _, out := range outcomes {
		if out.DiskNumber >= 0 && out.Status != "not_ready" && out.Status != "timeout" {
			mountedByDisk[out.DiskNumber]++
		}
	}

	devices := make([]WindowsUSBDevice, 0, len(outcomes))
	diags := make([]DriveProbeDiagnostic, 0, len(outcomes))
	var timedOut []string

	for _, out := range outcomes {
		root := string(out.Letter) + `:\`
		diags = append(diags, DriveProbeDiagnostic{
			RootPath:   root,
			DriveType:  driveTypeName(out.DriveType),
			BusType:    out.BusTypeName,
			DurationMs: out.DurationMs,
			Status:     out.Status,
			Error:      out.Error,
		})
		if out.Status == "timeout" {
			timedOut = append(timedOut, root)
			continue
		}
		if out.Device == nil {
			continue
		}
		dev := *out.Device
		if dev.DiskNumber >= 0 {
			count := mountedByDisk[dev.DiskNumber]
			if count < 1 {
				count = 1
			}
			dev.MountedPartitionCount = count
		} else if dev.MountedPartitionCount < 1 {
			dev.MountedPartitionCount = 1
		}
		if out.Letter == systemDriveLetter || (systemDiskNumber >= 0 && dev.DiskNumber == systemDiskNumber) {
			dev.IsBoot = true
			dev.IsSystem = true
		}
		devices = append(devices, dev)
	}

	sort.Slice(devices, func(i, j int) bool {
		return devices[i].RootPath < devices[j].RootPath
	})
	sort.Slice(diags, func(i, j int) bool {
		return diags[i].RootPath < diags[j].RootPath
	})
	sort.Strings(timedOut)
	return devices, diags, timedOut
}
