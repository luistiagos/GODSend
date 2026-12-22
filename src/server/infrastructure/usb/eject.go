package usb

import (
	"fmt"
	"strings"
)

// EjectResult describes the outcome of safely ejecting a mounted Windows USB
// flash drive or external USB hard drive via Win32 PnP (CM_Request_Device_EjectW).
type EjectResult struct {
	OK                bool   `json:"ok"`
	RootPath          string `json:"rootPath"`
	Method            string `json:"method,omitempty"` // win32-pnp | win32-media | unsupported
	Flushed           bool   `json:"flushed"`
	VerifiedUnmounted bool   `json:"verifiedUnmounted"`
	Vetoed            bool   `json:"vetoed,omitempty"`
	VetoType          uint32 `json:"vetoType,omitempty"`
	VetoName          string `json:"vetoName,omitempty"`
	DeviceInstanceID  string `json:"deviceInstanceId,omitempty"`
	Error             string `json:"error,omitempty"`
}

// EjectTargetInfo describes the resolved PnP target for a drive letter without
// modifying or ejecting the device (used by diagnostics and non-destructive tests).
type EjectTargetInfo struct {
	RootPath        string `json:"rootPath"`
	DiskNumber      int    `json:"diskNumber"`
	DriveType       string `json:"driveType"`
	BusType         string `json:"busType"`
	DiskInstanceID  string `json:"diskInstanceId,omitempty"`
	EjectInstanceID string `json:"ejectInstanceId,omitempty"`
	RemovableParent bool   `json:"removableParent"`
}

// FlushVolumeResult describes the outcome of flushing cached FAT32/NTFS volume
// buffers for a USB drive letter.
type FlushVolumeResult struct {
	OK       bool   `json:"ok"`
	RootPath string `json:"rootPath"`
	Flushed  bool   `json:"flushed"`
	Method   string `json:"method,omitempty"` // volume | directory
	Error    string `json:"error,omitempty"`
}

// isSafeEjectableDeviceID verifies that a PnP device node is safe to target with
// CM_Request_Device_EjectW — rejecting root hubs, external USB hubs (whose ejection
// would disconnect every device on that hub), PCI/ACPI controllers, and the PnP root.
func isSafeEjectableDeviceID(deviceID, service string) bool {
	id := strings.ToUpper(strings.TrimSpace(deviceID))
	if id == "" {
		return false
	}
	for _, forbiddenPrefix := range []string{
		`HTREE\`,
		`ACPI\`,
		`PCI\`,
		`ROOT\`,
		`USB\ROOT_HUB`,
		`SWD\`,
	} {
		if strings.HasPrefix(id, forbiddenPrefix) {
			return false
		}
	}
	svc := strings.ToUpper(strings.TrimSpace(service))
	switch svc {
	case "USBHUB", "USBHUB3", "USBXHCI", "USBEHCI", "USBOHCI", "USBUHCI", "PCI":
		return false
	}
	return true
}

// pnpVetoTypeName converts a Windows PNP_VETO_TYPE enum value to a readable token for logs.
func pnpVetoTypeName(vetoType uint32) string {
	switch vetoType {
	case 0:
		return "None"
	case 1:
		return "LegacyDevice"
	case 2:
		return "PendingClose"
	case 3:
		return "WindowsApp"
	case 4:
		return "WindowsService"
	case 5:
		return "OutstandingOpen"
	case 6:
		return "Device"
	case 7:
		return "Driver"
	case 8:
		return "IllegalDeviceRequest"
	case 9:
		return "InsufficientPower"
	case 10:
		return "NonDisableable"
	case 11:
		return "LegacyDriver"
	case 12:
		return "InsufficientRights"
	default:
		return fmt.Sprintf("VetoType(%d)", vetoType)
	}
}
