//go:build windows

package usb

import (
	"encoding/binary"
	"fmt"
	"os"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

var (
	kernel32DLL             = syscall.NewLazyDLL("kernel32.dll")
	procGetLogicalDrives    = kernel32DLL.NewProc("GetLogicalDrives")
	procGetDriveTypeW       = kernel32DLL.NewProc("GetDriveTypeW")
	procGetVolumeInfoW      = kernel32DLL.NewProc("GetVolumeInformationW")
	procGetVolumeNameW      = kernel32DLL.NewProc("GetVolumeNameForVolumeMountPointW")
	procGetDiskFreeSpaceExW = kernel32DLL.NewProc("GetDiskFreeSpaceExW")
	procGetDiskFreeSpaceW   = kernel32DLL.NewProc("GetDiskFreeSpaceW")
	procCreateFileW         = kernel32DLL.NewProc("CreateFileW")
	procDeviceIoControl     = kernel32DLL.NewProc("DeviceIoControl")
	procCloseHandle         = kernel32DLL.NewProc("CloseHandle")
	procSetThreadErrorMode  = kernel32DLL.NewProc("SetThreadErrorMode")
)

const (
	winSemFailCriticalErrors  = 0x0001
	winSemNoOpenFileErrorBox  = 0x8000
	winFileShareRead          = 0x00000001
	winFileShareWrite       = 0x00000002
	winOpenExisting         = 3
	winGenericRead          = 0x80000000
	winFileReadOnlyVolume   = 0x00080000
	winErrorWriteProtect    = syscall.Errno(19)
	winErrorInsufficientBuf = syscall.Errno(122)

	ioctlStorageGetDeviceNumber = 0x002D1080
	ioctlStorageQueryProperty   = 0x002D1400
	ioctlDiskIsWritable         = 0x00070024
	ioctlDiskGetPartitionInfoEx = 0x00070048
	ioctlDiskGetDriveLayoutEx   = 0x00070050
	ioctlDiskGetDriveGeometryEx = 0x000700A0
	ioctlDiskGetDiskAttributes  = 0x000700F0
	fsctlIsVolumeDirty          = 0x00090078
	volumeIsDirtyFlag           = 0x00000001
)

func openDeviceHandle(path string, desiredAccess uint32) (uintptr, error) {
	ptr, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return 0, err
	}
	h, _, callErr := procCreateFileW.Call(
		uintptr(unsafe.Pointer(ptr)),
		uintptr(desiredAccess),
		uintptr(winFileShareRead|winFileShareWrite),
		0,
		uintptr(winOpenExisting),
		0,
		0,
	)
	if h == 0 || h == uintptr(syscall.InvalidHandle) {
		return 0, callErr
	}
	return h, nil
}

func closeDeviceHandle(h uintptr) {
	if h != 0 && h != uintptr(syscall.InvalidHandle) {
		procCloseHandle.Call(h)
	}
}

func queryDeviceNumber(h uintptr) (diskNumber int, partNumber int, ok bool) {
	var out [12]byte
	var br uint32
	r, _, _ := procDeviceIoControl.Call(
		h,
		ioctlStorageGetDeviceNumber,
		0,
		0,
		uintptr(unsafe.Pointer(&out[0])),
		uintptr(len(out)),
		uintptr(unsafe.Pointer(&br)),
		0,
	)
	if r == 0 || br < 12 {
		return -1, -1, false
	}
	diskNum := int(binary.LittleEndian.Uint32(out[4:8]))
	partNum := int(binary.LittleEndian.Uint32(out[8:12]))
	return diskNum, partNum, true
}

func queryStorageProperty(h uintptr, propertyID uint32, bufSize int) ([]byte, bool) {
	var query [12]byte
	binary.LittleEndian.PutUint32(query[0:4], propertyID)
	binary.LittleEndian.PutUint32(query[4:8], 0) // PropertyStandardQuery
	buf := make([]byte, bufSize)
	var br uint32
	r, _, _ := procDeviceIoControl.Call(
		h,
		ioctlStorageQueryProperty,
		uintptr(unsafe.Pointer(&query[0])),
		uintptr(len(query)),
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(len(buf)),
		uintptr(unsafe.Pointer(&br)),
		0,
	)
	if r == 0 || br == 0 {
		return nil, false
	}
	if int(br) > len(buf) {
		br = uint32(len(buf))
	}
	return buf[:br], true
}

func queryPartitionInfo(h uintptr) (partitionInfo, bool) {
	buf := make([]byte, 256)
	var br uint32
	r, _, _ := procDeviceIoControl.Call(
		h,
		ioctlDiskGetPartitionInfoEx,
		0,
		0,
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(len(buf)),
		uintptr(unsafe.Pointer(&br)),
		0,
	)
	if r == 0 || br < 40 {
		return partitionInfo{}, false
	}
	return parsePartitionInfoEx(buf[:br])
}

func queryDiskGeometry(h uintptr) (bytesPerSector int, diskSize int64, ok bool) {
	buf := make([]byte, 256)
	var br uint32
	r, _, _ := procDeviceIoControl.Call(
		h,
		ioctlDiskGetDriveGeometryEx,
		0,
		0,
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(len(buf)),
		uintptr(unsafe.Pointer(&br)),
		0,
	)
	if r == 0 || br < 32 {
		return 0, 0, false
	}
	return parseDiskGeometryEx(buf[:br])
}

func queryDriveLayout(h uintptr) (driveLayoutInfo, bool) {
	for _, size := range []int{8192, 32768} {
		buf := make([]byte, size)
		var br uint32
		r, _, callErr := procDeviceIoControl.Call(
			h,
			ioctlDiskGetDriveLayoutEx,
			0,
			0,
			uintptr(unsafe.Pointer(&buf[0])),
			uintptr(len(buf)),
			uintptr(unsafe.Pointer(&br)),
			0,
		)
		if r != 0 && br >= 48 {
			return parseDriveLayoutEx(buf[:br])
		}
		if callErr != winErrorInsufficientBuf {
			return driveLayoutInfo{}, false
		}
	}
	return driveLayoutInfo{}, false
}

func queryDiskAttributes(h uintptr) (offline, readOnly, ok bool) {
	buf := make([]byte, 64)
	var br uint32
	r, _, _ := procDeviceIoControl.Call(
		h,
		ioctlDiskGetDiskAttributes,
		0,
		0,
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(len(buf)),
		uintptr(unsafe.Pointer(&br)),
		0,
	)
	if r == 0 || br < 16 {
		return false, false, false
	}
	return parseDiskAttributes(buf[:br])
}

func queryDiskIsReadOnly(h uintptr) bool {
	var br uint32
	r, _, callErr := procDeviceIoControl.Call(
		h,
		ioctlDiskIsWritable,
		0,
		0,
		0,
		0,
		uintptr(unsafe.Pointer(&br)),
		0,
	)
	return r == 0 && callErr == winErrorWriteProtect
}

func queryVolumeDirty(devicePath string) bool {
	h, err := openDeviceHandle(devicePath, winGenericRead)
	if err != nil {
		return false
	}
	defer closeDeviceHandle(h)
	var flags uint32
	var br uint32
	r, _, _ := procDeviceIoControl.Call(
		h,
		fsctlIsVolumeDirty,
		0,
		0,
		uintptr(unsafe.Pointer(&flags)),
		4,
		uintptr(unsafe.Pointer(&br)),
		0,
	)
	return r != 0 && br >= 4 && (flags&volumeIsDirtyFlag) != 0
}

func queryVolumeGuid(root string) string {
	ptr, err := syscall.UTF16PtrFromString(root)
	if err != nil {
		return ""
	}
	var buf [128]uint16
	r, _, _ := procGetVolumeNameW.Call(
		uintptr(unsafe.Pointer(ptr)),
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(len(buf)),
	)
	if r == 0 {
		return ""
	}
	return strings.TrimSpace(syscall.UTF16ToString(buf[:]))
}

func queryVolumeInfo(root string) (label, fileSystem string, flags uint32, ok bool) {
	ptr, err := syscall.UTF16PtrFromString(root)
	if err != nil {
		return "", "", 0, false
	}
	var labelBuf [128]uint16
	var fsBuf [64]uint16
	var serial, maxComp uint32
	r, _, _ := procGetVolumeInfoW.Call(
		uintptr(unsafe.Pointer(ptr)),
		uintptr(unsafe.Pointer(&labelBuf[0])),
		uintptr(len(labelBuf)),
		uintptr(unsafe.Pointer(&serial)),
		uintptr(unsafe.Pointer(&maxComp)),
		uintptr(unsafe.Pointer(&flags)),
		uintptr(unsafe.Pointer(&fsBuf[0])),
		uintptr(len(fsBuf)),
	)
	if r == 0 {
		return "", "", 0, false
	}
	return strings.TrimSpace(syscall.UTF16ToString(labelBuf[:])),
		strings.TrimSpace(syscall.UTF16ToString(fsBuf[:])),
		flags,
		true
}

func queryVolumeSpace(root string) (freeBytes, totalBytes, allocationUnitBytes int64) {
	ptr, err := syscall.UTF16PtrFromString(root)
	if err != nil {
		return 0, 0, 0
	}
	var freeAvail, total, totalFree uint64
	if r, _, _ := procGetDiskFreeSpaceExW.Call(
		uintptr(unsafe.Pointer(ptr)),
		uintptr(unsafe.Pointer(&freeAvail)),
		uintptr(unsafe.Pointer(&total)),
		uintptr(unsafe.Pointer(&totalFree)),
	); r != 0 {
		freeBytes = int64(freeAvail)
		totalBytes = int64(total)
	}
	var secPerClus, bytesPerSec, freeClus, totalClus uint32
	if r, _, _ := procGetDiskFreeSpaceW.Call(
		uintptr(unsafe.Pointer(ptr)),
		uintptr(unsafe.Pointer(&secPerClus)),
		uintptr(unsafe.Pointer(&bytesPerSec)),
		uintptr(unsafe.Pointer(&freeClus)),
		uintptr(unsafe.Pointer(&totalClus)),
	); r != 0 {
		allocationUnitBytes = int64(secPerClus) * int64(bytesPerSec)
	}
	return freeBytes, totalBytes, allocationUnitBytes
}

func detectSystemDriveLetter() byte {
	if l := normalizeTargetLetter(os.Getenv("SystemDrive")); l != 0 {
		return l
	}
	return 'C'
}

func detectSystemDiskNumber(systemLetter byte) int {
	ch := make(chan int, 1)
	go func() {
		h, err := openDeviceHandle(`\\.\`+string(systemLetter)+`:`, 0)
		if err != nil {
			ch <- -1
			return
		}
		defer closeDeviceHandle(h)
		diskNum, _, ok := queryDeviceNumber(h)
		if !ok {
			ch <- -1
			return
		}
		ch <- diskNum
	}()
	select {
	case diskNum := <-ch:
		return diskNum
	case <-time.After(1500 * time.Millisecond):
		return -1
	}
}

func listWindowsLetterCandidates() []letterCandidate {
	mask, _, _ := procGetLogicalDrives.Call()
	candidates := make([]letterCandidate, 0, 8)
	for i := 0; i < 26; i++ {
		if mask&(1<<uint(i)) == 0 {
			continue
		}
		letter := byte('A' + i)
		root := string(letter) + `:\`
		ptr, err := syscall.UTF16PtrFromString(root)
		if err != nil {
			continue
		}
		dt, _, _ := procGetDriveTypeW.Call(uintptr(unsafe.Pointer(ptr)))
		if dt == winDriveRemovable || dt == winDriveFixed {
			candidates = append(candidates, letterCandidate{
				Letter:    letter,
				DriveType: uint32(dt),
			})
		}
	}
	return candidates
}

func probeWindowsDrive(letter byte, driveType uint32, includeHealth bool) letterProbeOutcome {
	started := time.Now()
	root := string(letter) + `:\`
	devicePath := `\\.\` + string(letter) + `:`

	outcome := letterProbeOutcome{
		Letter:     letter,
		DriveType:  driveType,
		DiskNumber: -1,
	}
	finish := func(status, errMsg string, dev *WindowsUSBDevice) letterProbeOutcome {
		outcome.DurationMs = time.Since(started).Milliseconds()
		outcome.Status = status
		outcome.Error = errMsg
		outcome.Device = dev
		return outcome
	}

	hVol, openErr := openDeviceHandle(devicePath, 0)
	if hVol != 0 {
		defer closeDeviceHandle(hVol)
	}

	diskNum := -1
	partNum := -1
	var storage storageDeviceInfo
	hasStorage := false

	if hVol != 0 {
		if dn, pn, ok := queryDeviceNumber(hVol); ok {
			diskNum = dn
			partNum = pn
			outcome.DiskNumber = dn
		}
		if raw, ok := queryStorageProperty(hVol, 0, 1024); ok {
			storage, hasStorage = parseStorageDeviceDescriptor(raw)
		}
	}

	busLabel, include := isUSBCandidateBus(driveType, storage.BusType, hasStorage)
	outcome.BusTypeName = busLabel
	if !include {
		errTag := ""
		if openErr != nil {
			errTag = fmt.Sprintf("open_volume_err=%d", errnoOf(openErr))
		}
		return finish("skipped_non_usb", errTag, nil)
	}

	var partInfo partitionInfo
	hasPartInfo := false
	var geomBPS int
	var geomDiskSize int64
	var hasGeom bool
	var layout driveLayoutInfo
	hasLayout := false
	var logicalSector, physicalSector int
	isReadOnly := false
	isOffline := false

	if hVol != 0 {
		if raw, ok := queryStorageProperty(hVol, 6, 64); ok {
			logicalSector, physicalSector, _ = parseStorageAccessAlignment(raw)
		}
		partInfo, hasPartInfo = queryPartitionInfo(hVol)
		geomBPS, geomDiskSize, hasGeom = queryDiskGeometry(hVol)
		if queryDiskIsReadOnly(hVol) {
			isReadOnly = true
		}
		if off, ro, ok := queryDiskAttributes(hVol); ok {
			if off {
				isOffline = true
			}
			if ro {
				isReadOnly = true
			}
		}

		// Prefer the physical disk handle (DesiredAccess=0 works without admin on Win10/11)
		// for full disk geometry, full partition table layout and disk attributes.
		if diskNum >= 0 {
			if hPhys, err := openDeviceHandle(fmt.Sprintf(`\\.\PhysicalDrive%d`, diskNum), 0); err == nil {
				if pBps, pSize, ok := queryDiskGeometry(hPhys); ok {
					if pSize > 0 {
						geomDiskSize = pSize
						hasGeom = true
					}
					if pBps > 0 {
						geomBPS = pBps
					}
				}
				if lay, ok := queryDriveLayout(hPhys); ok {
					layout = lay
					hasLayout = true
				}
				if off, ro, ok := queryDiskAttributes(hPhys); ok {
					if off {
						isOffline = true
					}
					if ro {
						isReadOnly = true
					}
				}
				closeDeviceHandle(hPhys)
			}
		}
		if !hasLayout {
			layout, hasLayout = queryDriveLayout(hVol)
		}
	}

	// Suppress any OS critical-error popup (e.g. "no disk in drive") on this OS thread
	// while querying volume filesystem APIs.
	label, fileSystem, volFlags, volInfoOk, freeBytes, totalVolumeBytes, allocUnitBytes := queryVolumeFilesystemSafe(root)
	if (volFlags & winFileReadOnlyVolume) != 0 {
		isReadOnly = true
	}

	if logicalSector <= 0 && geomBPS > 0 {
		logicalSector = geomBPS
	}
	if physicalSector <= 0 && logicalSector > 0 {
		physicalSector = logicalSector
	}

	// Distinguish an empty card reader slot (no media -> not_ready) from a real
	// USB drive with an unrecognized/RAW filesystem (has media -> allow formatting).
	if !volInfoOk && (!hasGeom || geomDiskSize <= 0) && (!hasPartInfo || partInfo.PartitionLength <= 0) {
		return finish("not_ready", "", nil)
	}

	volumeGuid := queryVolumeGuid(root)
	if label == "" {
		label = "Sem nome"
	}

	sizeBytes := geomDiskSize
	if sizeBytes <= 0 && hasPartInfo && partInfo.PartitionLength > 0 {
		sizeBytes = partInfo.PartitionLength
	}
	if sizeBytes <= 0 {
		sizeBytes = totalVolumeBytes
	}

	partSizeBytes := int64(0)
	if hasPartInfo && partInfo.PartitionLength > 0 {
		partSizeBytes = partInfo.PartitionLength
	} else if totalVolumeBytes > 0 {
		partSizeBytes = totalVolumeBytes
	} else {
		partSizeBytes = sizeBytes
	}

	if partNum <= 0 && hasPartInfo && partInfo.PartitionNumber > 0 {
		partNum = partInfo.PartitionNumber
	}

	partStyle := ""
	if hasLayout && layout.Style != "" {
		partStyle = layout.Style
	} else if hasPartInfo && partInfo.Style != "" {
		partStyle = partInfo.Style
	}

	partCount := 0
	if hasLayout {
		partCount = layout.PartitionCount
	}
	// A superfloppy (MBR style, offset 0, non-zero length) has no real MBR table
	// entry so parseDriveLayoutEx may count 0 partitions; preserve partitionCount=1
	// so assessXboxLayout flags SUPERFLOPPY instead of treating the layout as unknown.
	if partCount == 0 && strings.EqualFold(partStyle, "MBR") && hasPartInfo && partInfo.StartingOffset == 0 && partInfo.PartitionLength > 0 {
		partCount = 1
	}

	mbrType := 0
	var partOffset *int64
	if hasPartInfo {
		mbrType = partInfo.MbrType
		off := partInfo.StartingOffset
		partOffset = &off
	}

	// Hardware serial survives formatting, which lets BadAvatarUsbPage recognize
	// retries on the same physical drive via isSamePhysicalUsbSelection. Fall back
	// to the mount-manager volume GUID when the USB descriptor omits a serial.
	serialNumber := storage.Serial
	diskUniqueId := storage.Serial
	if serialNumber == "" {
		if volumeGuid != "" {
			serialNumber = volumeGuid
			diskUniqueId = volumeGuid
		} else if hasLayout && layout.GPTDiskID != "" {
			serialNumber = layout.GPTDiskID
			diskUniqueId = layout.GPTDiskID
		} else if hasLayout && layout.MBRSignature != 0 {
			sig := fmt.Sprintf("MBR:%08X", layout.MBRSignature)
			serialNumber = sig
			diskUniqueId = sig
		}
	}
	if volumeGuid == "" && sizeBytes > 0 {
		volumeGuid = fmt.Sprintf("removable|%s|%d|%s", root, sizeBytes, label)
		if diskUniqueId == "" {
			diskUniqueId = volumeGuid
		}
		if serialNumber == "" {
			serialNumber = volumeGuid
		}
	}

	manufacturer := storage.Vendor
	friendlyName := storage.Product
	if friendlyName == "" && manufacturer != "" {
		friendlyName = manufacturer
		manufacturer = ""
	}
	if friendlyName == "" {
		if driveType == winDriveFixed {
			friendlyName = "Disco USB externo"
		} else {
			friendlyName = "Dispositivo USB removivel"
		}
	}

	diskPath := volumeGuid
	if diskNum >= 0 {
		diskPath = fmt.Sprintf(`\\.\PhysicalDrive%d`, diskNum)
	}

	healthStatus := "Healthy"
	operationalStatus := "OK"
	needsRepair := false
	if includeHealth && volInfoOk && queryVolumeDirty(devicePath) {
		healthStatus = "Warning"
		operationalStatus = "Dirty"
		needsRepair = true
	}

	dev := &WindowsUSBDevice{
		RootPath:              root,
		Label:                 label,
		FileSystem:            fileSystem,
		SizeBytes:             sizeBytes,
		PartitionSizeBytes:    partSizeBytes,
		FreeBytes:             freeBytes,
		AllocationUnitBytes:   allocUnitBytes,
		DiskNumber:            diskNum,
		PartitionNumber:       partNum,
		DiskUniqueId:          diskUniqueId,
		SerialNumber:          serialNumber,
		VolumeGuid:            volumeGuid,
		FriendlyName:          friendlyName,
		Manufacturer:          manufacturer,
		BusType:               busLabel,
		PartitionStyle:        partStyle,
		PartitionCount:        partCount,
		MbrType:               mbrType,
		PartitionOffset:       partOffset,
		LogicalSectorSize:     logicalSector,
		PhysicalSectorSize:    physicalSector,
		DriveType:             driveTypeName(driveType),
		DiskPath:              diskPath,
		OperationalStatus:     operationalStatus,
		HealthStatus:          healthStatus,
		NeedsRepair:           needsRepair,
		IsBoot:                false,
		IsSystem:              false,
		IsReadOnly:            isReadOnly,
		IsOffline:             isOffline,
		MountedPartitionCount: 1,
	}
	return finish("ok", "", dev)
}

func queryVolumeFilesystemSafe(root string) (label, fileSystem string, flags uint32, ok bool, freeBytes, totalBytes, allocUnitBytes int64) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	var oldMode uint32
	restorable := false
	if procSetThreadErrorMode.Find() == nil {
		if r, _, _ := procSetThreadErrorMode.Call(
			uintptr(winSemFailCriticalErrors|winSemNoOpenFileErrorBox),
			uintptr(unsafe.Pointer(&oldMode)),
		); r != 0 {
			restorable = true
		}
	}
	if restorable {
		defer procSetThreadErrorMode.Call(uintptr(oldMode), 0)
	}

	label, fileSystem, flags, ok = queryVolumeInfo(root)
	if ok {
		freeBytes, totalBytes, allocUnitBytes = queryVolumeSpace(root)
	}
	return label, fileSystem, flags, ok, freeBytes, totalBytes, allocUnitBytes
}

func errnoOf(err error) uintptr {
	if e, ok := err.(syscall.Errno); ok {
		return uintptr(e)
	}
	return 0
}

// EnumerateWindowsUSB enumerates mounted USB storage devices directly via Win32
// kernel32.dll APIs, isolating every drive letter in its own goroutine with a
// per-drive timeout.
func EnumerateWindowsUSB(opts EnumerateOptions) WindowsUSBEnumerationResult {
	systemLetter := detectSystemDriveLetter()
	systemDisk := detectSystemDiskNumber(systemLetter)
	candidates := listWindowsLetterCandidates()
	return enumerateWithProber(candidates, opts, systemLetter, systemDisk, probeWindowsDrive, defaultProbeTracker)
}
