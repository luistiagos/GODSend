//go:build !windows

package usb

// EjectWindowsUSB is only supported on Windows.
func EjectWindowsUSB(rootPath string) EjectResult {
	return EjectResult{
		OK:       false,
		RootPath: rootPath,
		Method:   "unsupported",
		Error:    "safe USB ejection is only supported on Windows",
	}
}

// FlushWindowsUSBVolume is only supported on Windows.
func FlushWindowsUSBVolume(rootPath string) FlushVolumeResult {
	return FlushVolumeResult{
		OK:       false,
		RootPath: rootPath,
		Flushed:  false,
		Error:    "volume flush is only supported on Windows",
	}
}

// ResolveWindowsUSBEjectTarget is only supported on Windows.
func ResolveWindowsUSBEjectTarget(rootPath string) (EjectTargetInfo, error) {
	return EjectTargetInfo{RootPath: rootPath}, nil
}
