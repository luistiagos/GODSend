//go:build windows

package usb

import (
	"encoding/binary"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

var (
	setupapiDLL                          = syscall.NewLazyDLL("setupapi.dll")
	procSetupDiGetClassDevsW             = setupapiDLL.NewProc("SetupDiGetClassDevsW")
	procSetupDiEnumDeviceInterfaces      = setupapiDLL.NewProc("SetupDiEnumDeviceInterfaces")
	procSetupDiGetDeviceInterfaceDetailW = setupapiDLL.NewProc("SetupDiGetDeviceInterfaceDetailW")
	procSetupDiDestroyDeviceInfoList     = setupapiDLL.NewProc("SetupDiDestroyDeviceInfoList")

	cfgmgr32DLL                       = syscall.NewLazyDLL("cfgmgr32.dll")
	procCMGetParent                   = cfgmgr32DLL.NewProc("CM_Get_Parent")
	procCMGetDeviceIDW                = cfgmgr32DLL.NewProc("CM_Get_Device_IDW")
	procCMGetDevNodeRegistryPropertyW = cfgmgr32DLL.NewProc("CM_Get_DevNode_Registry_PropertyW")
	procCMGetDevNodeStatus            = cfgmgr32DLL.NewProc("CM_Get_DevNode_Status")
	procCMRequestDeviceEjectW         = cfgmgr32DLL.NewProc("CM_Request_Device_EjectW")

	procFlushFileBuffers = kernel32DLL.NewProc("FlushFileBuffers")
)

const (
	winGenericWrite          = 0x40000000
	winFileShareDelete       = 0x00000004
	winFileFlagBackupSem     = 0x02000000
	fsctlLockVolume          = 0x00090018
	fsctlDismountVolume      = 0x00090020
	ioctlStorageEjectMedia   = 0x002D4808

	digcfPresent         = 0x00000002
	digcfDeviceInterface = 0x00000010

	cmDrpService      = 0x00000005
	cmDrpCapabilities = 0x00000010
	cmDevcapRemovable = 0x00000004
	dnRemovable       = 0x00004000

	crSuccess      = 0x00000000
	crRemoveVetoed = 0x00000017

	winErrorNoMoreItems = syscall.Errno(259)
)

type winGUID struct {
	Data1 uint32
	Data2 uint16
	Data3 uint16
	Data4 [8]byte
}

// GUID_DEVINTERFACE_DISK = {53f56307-b6bf-11d0-94f2-00a0c91efb8b}
var guidDevInterfaceDisk = winGUID{
	Data1: 0x53f56307,
	Data2: 0xb6bf,
	Data3: 0x11d0,
	Data4: [8]byte{0x94, 0xf2, 0x00, 0xa0, 0xc9, 0x1e, 0xfb, 0x8b},
}

// spDeviceInterfaceData matches Windows SP_DEVICE_INTERFACE_DATA on both amd64 (32 B) and 386 (28 B).
type spDeviceInterfaceData struct {
	cbSize             uint32
	interfaceClassGuid winGUID
	flags              uint32
	reserved           uintptr
}

// spDevInfoData matches Windows SP_DEVINFO_DATA on both amd64 (32 B) and 386 (28 B).
type spDevInfoData struct {
	cbSize    uint32
	classGuid winGUID
	devInst   uint32
	reserved  uintptr
}

func detailDataCbSize() uint32 {
	// sizeof(SP_DEVICE_INTERFACE_DETAIL_DATA_W) is 8 on amd64 (pshpack8) and 6 on 386 (pshpack1).
	if unsafe.Sizeof(uintptr(0)) == 8 {
		return 8
	}
	return 6
}

func queryDeviceNumberWithType(h uintptr) (devType uint32, diskNumber int, partNumber int, ok bool) {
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
		return 0, -1, -1, false
	}
	return binary.LittleEndian.Uint32(out[0:4]),
		int(binary.LittleEndian.Uint32(out[4:8])),
		int(binary.LittleEndian.Uint32(out[8:12])),
		true
}

func cmGetDeviceID(devInst uint32) string {
	var buf [512]uint16
	r, _, _ := procCMGetDeviceIDW.Call(
		uintptr(devInst),
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(len(buf)),
		0,
	)
	if r != crSuccess {
		return ""
	}
	return strings.TrimSpace(syscall.UTF16ToString(buf[:]))
}

func cmGetDeviceService(devInst uint32) string {
	var buf [256]uint16
	var regType uint32
	size := uint32(len(buf) * 2)
	r, _, _ := procCMGetDevNodeRegistryPropertyW.Call(
		uintptr(devInst),
		cmDrpService,
		uintptr(unsafe.Pointer(&regType)),
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(unsafe.Pointer(&size)),
		0,
	)
	if r != crSuccess {
		return ""
	}
	return strings.TrimSpace(syscall.UTF16ToString(buf[:]))
}

func cmIsRemovable(devInst uint32) bool {
	var caps uint32
	var regType uint32
	size := uint32(4)
	r, _, _ := procCMGetDevNodeRegistryPropertyW.Call(
		uintptr(devInst),
		cmDrpCapabilities,
		uintptr(unsafe.Pointer(&regType)),
		uintptr(unsafe.Pointer(&caps)),
		uintptr(unsafe.Pointer(&size)),
		0,
	)
	if r == crSuccess && (caps&cmDevcapRemovable) != 0 {
		return true
	}
	var status, problem uint32
	r2, _, _ := procCMGetDevNodeStatus.Call(
		uintptr(unsafe.Pointer(&status)),
		uintptr(unsafe.Pointer(&problem)),
		uintptr(devInst),
		0,
	)
	return r2 == crSuccess && (status&dnRemovable) != 0
}

// findDiskDevInst locates the PnP DEVINST for the physical disk matching (deviceType, diskNumber)
// by enumerating GUID_DEVINTERFACE_DISK interfaces via SetupAPI.
func findDiskDevInst(targetDevType uint32, targetDiskNumber int) (uint32, string, error) {
	hDevInfo, _, callErr := procSetupDiGetClassDevsW.Call(
		uintptr(unsafe.Pointer(&guidDevInterfaceDisk)),
		0,
		0,
		digcfPresent|digcfDeviceInterface,
	)
	if hDevInfo == 0 || hDevInfo == uintptr(syscall.InvalidHandle) {
		return 0, "", fmt.Errorf("SetupDiGetClassDevsW failed: %v", callErr)
	}
	defer procSetupDiDestroyDeviceInfoList.Call(hDevInfo)

	for idx := uint32(0); ; idx++ {
		var ifData spDeviceInterfaceData
		ifData.cbSize = uint32(unsafe.Sizeof(ifData))
		ok, _, enumErr := procSetupDiEnumDeviceInterfaces.Call(
			hDevInfo,
			0,
			uintptr(unsafe.Pointer(&guidDevInterfaceDisk)),
			uintptr(idx),
			uintptr(unsafe.Pointer(&ifData)),
		)
		if ok == 0 {
			if enumErr == winErrorNoMoreItems {
				break
			}
			break
		}

		var required uint32
		procSetupDiGetDeviceInterfaceDetailW.Call(
			hDevInfo,
			uintptr(unsafe.Pointer(&ifData)),
			0,
			0,
			uintptr(unsafe.Pointer(&required)),
			0,
		)
		if required < 8 || required > 65536 {
			continue
		}

		buf := make([]byte, required)
		binary.LittleEndian.PutUint32(buf[0:4], detailDataCbSize())
		var devInfo spDevInfoData
		devInfo.cbSize = uint32(unsafe.Sizeof(devInfo))

		ok2, _, _ := procSetupDiGetDeviceInterfaceDetailW.Call(
			hDevInfo,
			uintptr(unsafe.Pointer(&ifData)),
			uintptr(unsafe.Pointer(&buf[0])),
			uintptr(required),
			0,
			uintptr(unsafe.Pointer(&devInfo)),
		)
		if ok2 == 0 {
			continue
		}

		// DevicePath UTF-16 string starts at byte offset 4 on both amd64 and 386.
		u16Len := (len(buf) - 4) / 2
		if u16Len <= 0 {
			continue
		}
		u16 := make([]uint16, u16Len)
		for i := 0; i < u16Len; i++ {
			u16[i] = binary.LittleEndian.Uint16(buf[4+i*2 : 6+i*2])
		}
		devPath := syscall.UTF16ToString(u16)
		if devPath == "" {
			continue
		}

		hDisk, err := openDeviceHandle(devPath, 0)
		if err != nil {
			continue
		}
		dt, dn, _, okNum := queryDeviceNumberWithType(hDisk)
		closeDeviceHandle(hDisk)
		if okNum && dt == targetDevType && dn == targetDiskNumber {
			return devInfo.devInst, cmGetDeviceID(devInfo.devInst), nil
		}
	}

	return 0, "", fmt.Errorf("disk device interface not found for DiskNumber=%d", targetDiskNumber)
}

// resolveRemovableEjectNode walks up at most 2 levels from a disk DevInst (disk ->
// USBSTOR/UASP device -> composite USB parent) to locate the safe removable USB node.
// Stops immediately before any USB hub, root hub, PCI, or ACPI controller so we can
// never eject a hub or internal controller.
func resolveRemovableEjectNode(diskDevInst uint32) (ejectInst uint32, ejectID string, removable bool) {
	diskID := cmGetDeviceID(diskDevInst)
	diskSvc := cmGetDeviceService(diskDevInst)
	if cmIsRemovable(diskDevInst) && isSafeEjectableDeviceID(diskID, diskSvc) {
		return diskDevInst, diskID, true
	}

	curr := diskDevInst
	for depth := 0; depth < 2; depth++ {
		var parent uint32
		r, _, _ := procCMGetParent.Call(
			uintptr(unsafe.Pointer(&parent)),
			uintptr(curr),
			0,
		)
		if r != crSuccess || parent == 0 {
			break
		}
		parentID := cmGetDeviceID(parent)
		parentSvc := cmGetDeviceService(parent)
		if !isSafeEjectableDeviceID(parentID, parentSvc) {
			break
		}
		if cmIsRemovable(parent) {
			return parent, parentID, true
		}
		curr = parent
	}
	return 0, "", false
}

func isDriveLetterPresent(letter byte) bool {
	mask, _, _ := procGetLogicalDrives.Call()
	bit := uint(letter - 'A')
	return bit < 26 && (mask&(1<<bit)) != 0
}

func isDriveLetterAccessible(letter byte) bool {
	if !isDriveLetterPresent(letter) {
		return false
	}
	root := string(letter) + `:\`
	_, _, _, ok, _, _, _ := queryVolumeFilesystemSafe(root)
	return ok
}

func flushDirectoryHandle(dirPath string) bool {
	ptr, err := syscall.UTF16PtrFromString(dirPath)
	if err != nil {
		return false
	}
	h, _, _ := procCreateFileW.Call(
		uintptr(unsafe.Pointer(ptr)),
		uintptr(winGenericWrite),
		uintptr(winFileShareRead|winFileShareWrite|winFileShareDelete),
		0,
		uintptr(winOpenExisting),
		uintptr(winFileFlagBackupSem),
		0,
	)
	if h == 0 || h == uintptr(syscall.InvalidHandle) {
		return false
	}
	defer closeDeviceHandle(h)
	r, _, _ := procFlushFileBuffers.Call(h)
	return r != 0
}

// flushVolumeBuffers attempts a full volume handle FlushFileBuffers (succeeds when
// elevated), falling back to non-admin directory FlushFileBuffers on the root and
// critical Xbox/BadAvatar directories (which invokes fastfat FatFlushDirectory +
// FatFlushFat without requiring administrator privileges).
func flushVolumeBuffers(letter byte) (flushed bool, method string, err error) {
	devicePath := `\\.\` + string(letter) + `:`
	h, openErr := openDeviceHandle(devicePath, winGenericRead|winGenericWrite)
	if openErr == nil {
		r, _, flushErr := procFlushFileBuffers.Call(h)
		closeDeviceHandle(h)
		if r != 0 {
			return true, "volume", nil
		}
		openErr = flushErr
	}

	root := string(letter) + `:\`
	dirs := []string{
		root,
		filepath.Join(root, "Content"),
		filepath.Join(root, "BadUpdatePayload"),
		filepath.Join(root, "Aurora"),
		filepath.Join(root, ".xbox-downloader"),
	}
	flushedAny := false
	for _, dir := range dirs {
		if dir != root {
			st, stErr := os.Stat(dir)
			if stErr != nil || !st.IsDir() {
				continue
			}
		}
		if flushDirectoryHandle(dir) {
			flushedAny = true
		}
	}
	if flushedAny {
		return true, "directory", nil
	}
	return false, "", openErr
}

// ejectRemovableMediaViaIOCTL handles removable-media slots that sit under a non-removable
// controller (such as built-in laptop PCIe SD/MMC card readers) without touching the controller.
func ejectRemovableMediaViaIOCTL(letter byte) error {
	devicePath := `\\.\` + string(letter) + `:`
	h, err := openDeviceHandle(devicePath, winGenericRead|winGenericWrite)
	if err != nil {
		h, err = openDeviceHandle(devicePath, winGenericRead)
		if err != nil {
			return err
		}
	}
	defer closeDeviceHandle(h)

	var br uint32
	if r, _, lockErr := procDeviceIoControl.Call(h, fsctlLockVolume, 0, 0, 0, 0, uintptr(unsafe.Pointer(&br)), 0); r == 0 {
		return fmt.Errorf("FSCTL_LOCK_VOLUME failed: %v", lockErr)
	}
	procDeviceIoControl.Call(h, fsctlDismountVolume, 0, 0, 0, 0, uintptr(unsafe.Pointer(&br)), 0)
	if r, _, ejectErr := procDeviceIoControl.Call(h, ioctlStorageEjectMedia, 0, 0, 0, 0, uintptr(unsafe.Pointer(&br)), 0); r == 0 {
		return fmt.Errorf("IOCTL_STORAGE_EJECT_MEDIA failed: %v", ejectErr)
	}
	return nil
}

// validateUSBSafetyForLetter verifies that `letter` is a safe external USB drive
// (never the system/boot disk, never an internal SATA/NVMe drive) and returns its
// device type, disk number, drive type, and bus name.
func validateUSBSafetyForLetter(letter byte) (devType uint32, diskNum int, driveType uint32, busLabel string, err error) {
	root := string(letter) + `:\`
	systemLetter := detectSystemDriveLetter()
	if letter == systemLetter {
		return 0, -1, 0, "", fmt.Errorf("refusing to operate on system drive %s", root)
	}
	if !isDriveLetterPresent(letter) {
		return 0, -1, 0, "", fmt.Errorf("drive %s is not mounted", root)
	}
	ptr, pErr := syscall.UTF16PtrFromString(root)
	if pErr != nil {
		return 0, -1, 0, "", pErr
	}
	dt, _, _ := procGetDriveTypeW.Call(uintptr(unsafe.Pointer(ptr)))
	driveType = uint32(dt)
	if driveType != winDriveRemovable && driveType != winDriveFixed {
		return 0, -1, driveType, "", fmt.Errorf("drive %s is not a removable or external disk (type=%s)", root, driveTypeName(driveType))
	}

	devicePath := `\\.\` + string(letter) + `:`
	hVol, openErr := openDeviceHandle(devicePath, 0)
	if openErr != nil {
		return 0, -1, driveType, "", fmt.Errorf("could not open volume %s: %v", devicePath, openErr)
	}
	defer closeDeviceHandle(hVol)

	dtNum, dn, _, okNum := queryDeviceNumberWithType(hVol)
	if !okNum || dn < 0 {
		return 0, -1, driveType, "", fmt.Errorf("could not determine disk number for %s", root)
	}
	systemDisk := detectSystemDiskNumber(systemLetter)
	if systemDisk >= 0 && dn == systemDisk {
		return 0, -1, driveType, "", fmt.Errorf("refusing to operate on system disk %d (%s)", dn, root)
	}

	var storage storageDeviceInfo
	hasStorage := false
	if raw, ok := queryStorageProperty(hVol, 0, 1024); ok {
		storage, hasStorage = parseStorageDeviceDescriptor(raw)
	}
	bus, include := isUSBCandidateBus(driveType, storage.BusType, hasStorage)
	if !include {
		return 0, -1, driveType, bus, fmt.Errorf("drive %s is not a safe USB storage device (driveType=%s, bus=%s)", root, driveTypeName(driveType), bus)
	}
	return dtNum, dn, driveType, bus, nil
}

// ResolveWindowsUSBEjectTarget resolves the PnP device node that would be ejected for
// `rootPath` without mutating or ejecting the device.
func ResolveWindowsUSBEjectTarget(rootPath string) (EjectTargetInfo, error) {
	letter := normalizeTargetLetter(rootPath)
	if letter == 0 {
		return EjectTargetInfo{RootPath: rootPath}, fmt.Errorf("invalid Windows drive root: %q", rootPath)
	}
	root := string(letter) + `:\`
	devType, diskNum, driveType, busLabel, err := validateUSBSafetyForLetter(letter)
	if err != nil {
		return EjectTargetInfo{RootPath: root, DriveType: driveTypeName(driveType), BusType: busLabel}, err
	}
	diskInst, diskID, err := findDiskDevInst(devType, diskNum)
	if err != nil {
		return EjectTargetInfo{RootPath: root, DiskNumber: diskNum, DriveType: driveTypeName(driveType), BusType: busLabel}, err
	}
	_, ejectID, removable := resolveRemovableEjectNode(diskInst)
	return EjectTargetInfo{
		RootPath:        root,
		DiskNumber:      diskNum,
		DriveType:       driveTypeName(driveType),
		BusType:         busLabel,
		DiskInstanceID:  diskID,
		EjectInstanceID: ejectID,
		RemovableParent: removable,
	}, nil
}

// FlushWindowsUSBVolume flushes cached volume/directory buffers (FAT32 directories,
// FAT table, FSInfo) for a safe external USB drive letter.
func FlushWindowsUSBVolume(rootPath string) FlushVolumeResult {
	letter := normalizeTargetLetter(rootPath)
	if letter == 0 {
		return FlushVolumeResult{OK: false, RootPath: rootPath, Error: "invalid drive root"}
	}
	root := string(letter) + `:\`
	if _, _, _, _, err := validateUSBSafetyForLetter(letter); err != nil {
		return FlushVolumeResult{OK: false, RootPath: root, Error: err.Error()}
	}
	flushed, method, err := flushVolumeBuffers(letter)
	if !flushed {
		errMsg := "flush failed"
		if err != nil {
			errMsg = err.Error()
		}
		return FlushVolumeResult{OK: false, RootPath: root, Flushed: false, Error: errMsg}
	}
	return FlushVolumeResult{OK: true, RootPath: root, Flushed: true, Method: method}
}

func waitForDriveUnmount(letter byte, maxWait time.Duration) bool {
	deadline := time.Now().Add(maxWait)
	for {
		if !isDriveLetterAccessible(letter) {
			return true
		}
		if time.Now().After(deadline) {
			return false
		}
		time.Sleep(100 * time.Millisecond)
	}
}

// EjectWindowsUSB safely flushes, dismounts, and ejects a USB flash drive or external
// USB hard drive via Win32 PnP (CM_Request_Device_EjectW). Works across all Windows
// display languages and for both DRIVE_REMOVABLE pendrives and DRIVE_FIXED UASP/USB HDDs
// without administrator privileges, and verifies that the volume actually unmounted.
func EjectWindowsUSB(rootPath string) EjectResult {
	letter := normalizeTargetLetter(rootPath)
	if letter == 0 {
		return EjectResult{OK: false, RootPath: rootPath, Method: "win32-pnp", Error: "invalid drive letter"}
	}
	root := string(letter) + `:\`

	devType, diskNum, driveType, _, err := validateUSBSafetyForLetter(letter)
	if err != nil {
		return EjectResult{OK: false, RootPath: root, Method: "win32-pnp", Error: err.Error()}
	}

	// Best-effort flush before removal; every handle is closed before ejecting so we
	// never veto our own CM_Request_Device_EjectW call.
	flushed, _, _ := flushVolumeBuffers(letter)

	diskInst, _, err := findDiskDevInst(devType, diskNum)
	if err != nil {
		return EjectResult{OK: false, RootPath: root, Method: "win32-pnp", Flushed: flushed, Error: err.Error()}
	}
	ejectInst, ejectID, removable := resolveRemovableEjectNode(diskInst)
	if !removable || ejectInst == 0 {
		// Built-in removable-media reader (e.g. PCIe SD slot) without a removable USB parent:
		// eject media via IOCTL without touching the host controller.
		if driveType == winDriveRemovable {
			if mErr := ejectRemovableMediaViaIOCTL(letter); mErr != nil {
				return EjectResult{
					OK:      false,
					RootPath: root,
					Method:  "win32-media",
					Flushed: flushed,
					Error:   mErr.Error(),
				}
			}
			if waitForDriveUnmount(letter, 2500*time.Millisecond) {
				return EjectResult{
					OK:                true,
					RootPath:          root,
					Method:            "win32-media",
					Flushed:           flushed,
					VerifiedUnmounted: true,
				}
			}
			return EjectResult{
				OK:      false,
				RootPath: root,
				Method:  "win32-media",
				Flushed: flushed,
				Error:   "removable media remained mounted after IOCTL_STORAGE_EJECT_MEDIA",
			}
		}
		return EjectResult{
			OK:      false,
			RootPath: root,
			Method:  "win32-pnp",
			Flushed: flushed,
			Error:   "no safe removable USB PnP parent found for disk",
		}
	}

	var lastRet uint32
	var lastVetoType uint32
	var lastVetoName string

	// Retry up to 3 times if Windows briefly vetoes while releasing transient handles.
	for attempt := 0; attempt < 3; attempt++ {
		var vetoType uint32
		var vetoBuf [512]uint16
		r, _, _ := procCMRequestDeviceEjectW.Call(
			uintptr(ejectInst),
			uintptr(unsafe.Pointer(&vetoType)),
			uintptr(unsafe.Pointer(&vetoBuf[0])),
			uintptr(len(vetoBuf)),
			0,
		)
		lastRet = uint32(r)
		lastVetoType = vetoType
		lastVetoName = strings.TrimSpace(syscall.UTF16ToString(vetoBuf[:]))

		if lastRet == crSuccess && lastVetoType == 0 {
			if waitForDriveUnmount(letter, 2500*time.Millisecond) {
				return EjectResult{
					OK:                true,
					RootPath:          root,
					Method:            "win32-pnp",
					Flushed:           flushed,
					VerifiedUnmounted: true,
					DeviceInstanceID:  ejectID,
				}
			}
		}
		if attempt < 2 {
			time.Sleep(400 * time.Millisecond)
		}
	}

	if lastRet == crRemoveVetoed || lastVetoType != 0 {
		detail := fmt.Sprintf("eject vetoed (%s", pnpVetoTypeName(lastVetoType))
		if lastVetoName != "" {
			detail += ": " + lastVetoName
		}
		detail += ")"
		return EjectResult{
			OK:               false,
			RootPath:         root,
			Method:           "win32-pnp",
			Flushed:          flushed,
			Vetoed:           true,
			VetoType:         lastVetoType,
			VetoName:         lastVetoName,
			DeviceInstanceID: ejectID,
			Error:            detail,
		}
	}

	return EjectResult{
		OK:               false,
		RootPath:         root,
		Method:           "win32-pnp",
		Flushed:          flushed,
		DeviceInstanceID: ejectID,
		Error:            fmt.Sprintf("CM_Request_Device_EjectW failed (CONFIGRET=0x%X) or volume remained mounted", lastRet),
	}
}
