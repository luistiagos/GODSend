//go:build !windows

package usb

// VerifyWindowsUSBFiles is only supported on Windows.
func VerifyWindowsUSBFiles(_ VerifyRequest) VerifyResult {
	return VerifyResult{
		OK:            false,
		BypassedCache: false,
		Failures:      []VerifyFileFailure{},
		Error:         "Windows USB physical verification is only supported on Windows",
	}
}
