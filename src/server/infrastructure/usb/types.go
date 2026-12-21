// Package usb enumerates Windows USB storage volumes directly through Win32
// kernel32.dll APIs without spawning PowerShell, mountvol.exe, or querying
// Storage Management (Get-Disk/Get-Volume).
package usb

import "time"

// WindowsUSBDevice mirrors the JSON contract consumed by
// src/electron-app/infrastructure/windowsUsbDeviceService.ts::parsePhysicalDevice.
type WindowsUSBDevice struct {
	RootPath              string `json:"RootPath"`
	Label                 string `json:"Label"`
	FileSystem            string `json:"FileSystem"`
	SizeBytes             int64  `json:"SizeBytes"`
	PartitionSizeBytes    int64  `json:"PartitionSizeBytes"`
	FreeBytes             int64  `json:"FreeBytes"`
	AllocationUnitBytes   int64  `json:"AllocationUnitBytes"`
	DiskNumber            int    `json:"DiskNumber"`
	PartitionNumber       int    `json:"PartitionNumber"`
	DiskUniqueId          string `json:"DiskUniqueId"`
	SerialNumber          string `json:"SerialNumber"`
	VolumeGuid            string `json:"VolumeGuid"`
	FriendlyName          string `json:"FriendlyName"`
	Manufacturer          string `json:"Manufacturer"`
	BusType               string `json:"BusType"`
	PartitionStyle        string `json:"PartitionStyle"`
	PartitionCount        int    `json:"PartitionCount"`
	MbrType               int    `json:"MbrType"`
	PartitionOffset       *int64 `json:"PartitionOffset,omitempty"`
	LogicalSectorSize     int    `json:"LogicalSectorSize"`
	PhysicalSectorSize    int    `json:"PhysicalSectorSize"`
	DriveType             string `json:"DriveType"`
	DiskPath              string `json:"DiskPath"`
	OperationalStatus     string `json:"OperationalStatus"`
	HealthStatus          string `json:"HealthStatus"`
	NeedsRepair           bool   `json:"NeedsRepair"`
	IsBoot                bool   `json:"IsBoot"`
	IsSystem              bool   `json:"IsSystem"`
	IsReadOnly            bool   `json:"IsReadOnly"`
	IsOffline             bool   `json:"IsOffline"`
	MountedPartitionCount int    `json:"MountedPartitionCount"`
}

// DriveProbeDiagnostic reports per-drive timing and status for logs/telemetry.
// Never includes user volume labels or raw volume GUIDs.
type DriveProbeDiagnostic struct {
	RootPath   string `json:"rootPath"`
	DriveType  string `json:"driveType"`
	BusType    string `json:"busType,omitempty"`
	DurationMs int64  `json:"durationMs"`
	Status     string `json:"status"`
	Error      string `json:"error,omitempty"`
}

// WindowsUSBEnumerationResult is returned by both the HTTP endpoint and the
// one-shot CLI subcommand.
type WindowsUSBEnumerationResult struct {
	OK        bool                   `json:"ok"`
	ElapsedMs int64                  `json:"elapsedMs"`
	Devices   []WindowsUSBDevice     `json:"devices"`
	Drives    []DriveProbeDiagnostic `json:"drives"`
	TimedOut  []string               `json:"timedOut,omitempty"`
}

// EnumerateOptions configures a single USB enumeration pass.
type EnumerateOptions struct {
	// IncludeHealth probes FSCTL_IS_VOLUME_DIRTY (best-effort, non-blocking).
	IncludeHealth bool
	// TargetRoot optionally hints which drive root (e.g. "E:\") the caller is
	// revalidating so unrelated stuck letters do not stall revalidation.
	TargetRoot string
	// PerDriveTimeout caps how long each drive letter may block before being
	// skipped as timed out. Zero defaults to DefaultPerDriveTimeout.
	PerDriveTimeout time.Duration
	// NonTargetTimeout caps how long non-target drives are waited on once
	// TargetRoot has finished. Zero defaults to DefaultNonTargetTimeout.
	NonTargetTimeout time.Duration
	// StuckRetryWait caps how long a caller waits on a letter whose previous
	// probe already timed out and is still blocked in the kernel. Zero defaults
	// to DefaultStuckRetryWait.
	StuckRetryWait time.Duration
}

const (
	DefaultPerDriveTimeout  = 6 * time.Second
	DefaultNonTargetTimeout = 1500 * time.Millisecond
	DefaultStuckRetryWait   = 200 * time.Millisecond
)
