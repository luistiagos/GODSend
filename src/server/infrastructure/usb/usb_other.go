//go:build !windows

package usb

// EnumerateWindowsUSB is a no-op outside Windows.
func EnumerateWindowsUSB(_ EnumerateOptions) WindowsUSBEnumerationResult {
	return WindowsUSBEnumerationResult{
		OK:      true,
		Devices: []WindowsUSBDevice{},
		Drives:  []DriveProbeDiagnostic{},
	}
}
