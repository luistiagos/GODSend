//go:build windows

package usb

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

var (
	procReadFile           = kernel32DLL.NewProc("ReadFile")
	procGetFileAttributesW = kernel32DLL.NewProc("GetFileAttributesW")
	procSetFileAttributesW = kernel32DLL.NewProc("SetFileAttributesW")
)

const (
	winFileFlagNoBuffering = 0x20000000
	winInvalidFileAttrs    = ^uint32(0)
	winAttrClearMask       = uint32(0x00000007) // READONLY (1) | HIDDEN (2) | SYSTEM (4)
	winAttrReparsePoint    = uint32(0x00000400)
	winAttrNormal          = uint32(0x00000080)
	verifyReadBufferBytes  = 65536 // 64 KiB, multiple of both 512 B and 4 KiB sectors
	verifySectorAlignment  = 4096  // 4 KiB alignment satisfies both 512 B and 4096 B physical sectors
)

// allocSectorAlignedBuffer returns a GC-safe Go byte slice whose first byte is
// aligned to a 4 KiB boundary (required by Windows FILE_FLAG_NO_BUFFERING on
// both 512 B and 4 KiB disks, across amd64 and 386) without uintptr->unsafe.Pointer.
func allocSectorAlignedBuffer(size int) (raw []byte, aligned []byte) {
	raw = make([]byte, size+verifySectorAlignment)
	base := uintptr(unsafe.Pointer(&raw[0]))
	offset := int((verifySectorAlignment - (base & (verifySectorAlignment - 1))) & (verifySectorAlignment - 1))
	aligned = raw[offset : offset+size]
	return raw, aligned
}

func clearDosAttributes(filePath string) bool {
	if strings.TrimSpace(filePath) == "" {
		return false
	}
	// Never follow symlinks or directory junctions when mutating attributes.
	if st, err := os.Lstat(filePath); err != nil || (st.Mode()&os.ModeSymlink) != 0 {
		return false
	}
	ptr, err := syscall.UTF16PtrFromString(filePath)
	if err != nil {
		return false
	}
	attrs, _, _ := procGetFileAttributesW.Call(uintptr(unsafe.Pointer(ptr)))
	a := uint32(attrs)
	if a == winInvalidFileAttrs || (a&winAttrReparsePoint) != 0 {
		return false
	}
	clean := a &^ winAttrClearMask
	if clean == a {
		return false
	}
	if clean == 0 {
		clean = winAttrNormal
	}
	ok, _, _ := procSetFileAttributesW.Call(uintptr(unsafe.Pointer(ptr)), uintptr(clean))
	return ok != 0
}

func flushSingleFile(filePath string) bool {
	if strings.TrimSpace(filePath) == "" {
		return false
	}
	ptr, err := syscall.UTF16PtrFromString(filePath)
	if err != nil {
		return false
	}
	h, _, _ := procCreateFileW.Call(
		uintptr(unsafe.Pointer(ptr)),
		uintptr(winGenericWrite),
		uintptr(winFileShareRead|winFileShareWrite),
		0,
		uintptr(winOpenExisting),
		0,
		0,
	)
	if h == 0 || h == uintptr(syscall.InvalidHandle) {
		return false
	}
	defer closeDeviceHandle(h)
	r, _, _ := procFlushFileBuffers.Call(h)
	return r != 0
}

func queryVolumeSpaceBytes(rootPath string) (totalBytes int64, freeBytes int64) {
	trimmed := strings.TrimSpace(rootPath)
	if trimmed == "" {
		return 0, 0
	}
	ptr, err := syscall.UTF16PtrFromString(trimmed)
	if err != nil {
		return 0, 0
	}
	var freeAvail, total, totalFree uint64
	r, _, _ := procGetDiskFreeSpaceExW.Call(
		uintptr(unsafe.Pointer(ptr)),
		uintptr(unsafe.Pointer(&freeAvail)),
		uintptr(unsafe.Pointer(&total)),
		uintptr(unsafe.Pointer(&totalFree)),
	)
	if r == 0 {
		return 0, 0
	}
	return int64(total), int64(freeAvail)
}

func win32Errno(err error) uint32 {
	if errno, ok := err.(syscall.Errno); ok {
		return uint32(errno)
	}
	return 0
}

// VerifyWindowsUSBFiles normalizes DOS attributes (+H/+S/+R), flushes file and
// volume/directory buffers, and reads every expected file back directly from
// physical storage with FILE_FLAG_NO_BUFFERING using a 4 KiB sector-aligned
// buffer (compatible with both windows/amd64 and windows/386).
func VerifyWindowsUSBFiles(req VerifyRequest) VerifyResult {
	started := time.Now()
	failures := make([]VerifyFileFailure, 0)
	sysLetter := detectSystemDriveLetter()

	if len(req.Files) == 0 {
		total, free := queryVolumeSpaceBytes(req.RootPath)
		return VerifyResult{
			OK:               true,
			BypassedCache:    true,
			VolumeTotalBytes: total,
			VolumeFreeBytes:  free,
			ElapsedMs:        time.Since(started).Milliseconds(),
			Failures:         failures,
		}
	}

	cleared := 0
	rootTrim := strings.TrimSpace(req.RootPath)
	// Require a non-empty RootPath, never mutate attributes when RootPath is the
	// Windows system drive root (e.g. C:\), and restrict every ClearAttrPath to
	// stay strictly inside RootPath.
	if rootTrim != "" && !isDriveRootForLetter(rootTrim, sysLetter) {
		for _, attrPath := range req.ClearAttrPaths {
			if !isPathInsideRoot(rootTrim, attrPath) {
				continue
			}
			if clearDosAttributes(attrPath) {
				cleared++
			}
		}
	}

	volumeFlushed := false
	if !req.SkipFlush {
		for _, item := range req.Files {
			fp := resolveVerifyFilePath(req.RootPath, item)
			if fp == "" {
				continue
			}
			if st, err := os.Lstat(fp); err == nil && st.Mode().IsRegular() {
				flushSingleFile(fp)
			}
		}

		// Never open a raw volume handle for the Windows system drive (e.g. during
		// unit tests running under %TEMP% on C:).
		if volLetter := normalizeVolumeDeviceLetter(req.VolumeDevicePath); volLetter != 0 && volLetter != sysLetter {
			if hVol, err := openDeviceHandle(req.VolumeDevicePath, winGenericRead|winGenericWrite); err == nil {
				r, _, _ := procFlushFileBuffers.Call(hVol)
				closeDeviceHandle(hVol)
				if r != 0 {
					volumeFlushed = true
				}
			}
		}

		if !volumeFlushed && rootTrim != "" {
			flushDirs := req.FlushDirPaths
			if len(flushDirs) == 0 {
				flushDirs = []string{rootTrim}
			}
			for _, dirPath := range flushDirs {
				if strings.TrimSpace(dirPath) == "" || !isPathInsideRoot(rootTrim, dirPath) {
					continue
				}
				if st, err := os.Lstat(dirPath); err == nil && st.IsDir() && (st.Mode()&os.ModeSymlink) == 0 {
					if flushDirectoryHandle(dirPath) {
						volumeFlushed = true
					}
				}
			}
		}
	}

	rawBuf, alignedBuf := allocSectorAlignedBuffer(verifyReadBufferBytes)
	defer runtime.KeepAlive(rawBuf)
	checked := 0

	for _, item := range req.Files {
		fp := resolveVerifyFilePath(req.RootPath, item)
		rel := item.RelativePath
		if rel == "" {
			rel = item.FullPath
		}
		expSize := item.SizeBytes
		expHash := strings.ToLower(strings.TrimSpace(item.SHA256))

		if fp == "" {
			e := expSize
			failures = append(failures, VerifyFileFailure{
				Path:         rel,
				Reason:       "missing",
				ExpectedSize: &e,
			})
			continue
		}

		st, stErr := os.Lstat(fp)
		if stErr != nil || !st.Mode().IsRegular() {
			e := expSize
			failures = append(failures, VerifyFileFailure{
				Path:         rel,
				Reason:       "missing",
				ExpectedSize: &e,
			})
			continue
		}
		if st.Size() != expSize {
			e, a := expSize, st.Size()
			failures = append(failures, VerifyFileFailure{
				Path:         rel,
				Reason:       "size-mismatch",
				ExpectedSize: &e,
				ActualSize:   &a,
			})
			continue
		}

		ptr, ptrErr := syscall.UTF16PtrFromString(fp)
		if ptrErr != nil {
			failures = append(failures, VerifyFileFailure{
				Path:   rel,
				Reason: "open-failed",
			})
			continue
		}

		h, _, openErr := procCreateFileW.Call(
			uintptr(unsafe.Pointer(ptr)),
			uintptr(winGenericRead),
			uintptr(winFileShareRead|winFileShareWrite),
			0,
			uintptr(winOpenExisting),
			uintptr(winFileFlagNoBuffering),
			0,
		)
		if h == 0 || h == uintptr(syscall.InvalidHandle) {
			failures = append(failures, VerifyFileFailure{
				Path:       rel,
				Reason:     "open-failed",
				Win32Error: win32Errno(openErr),
			})
			continue
		}

		hasher := sha256.New()
		var readTotal int64
		allZeros := true
		var ioFailed bool
		var ioErrCode uint32

		for {
			var br uint32
			ok, _, readErr := procReadFile.Call(
				h,
				uintptr(unsafe.Pointer(&alignedBuf[0])),
				uintptr(len(alignedBuf)),
				uintptr(unsafe.Pointer(&br)),
				0,
			)
			if ok == 0 {
				ioFailed = true
				ioErrCode = win32Errno(readErr)
				break
			}
			if br == 0 {
				break
			}
			chunk := alignedBuf[:br]
			if allZeros {
				for _, b := range chunk {
					if b != 0 {
						allZeros = false
						break
					}
				}
			}
			hasher.Write(chunk)
			readTotal += int64(br)
			// Stop after a short read (EOF) so we never issue another
			// FILE_FLAG_NO_BUFFERING ReadFile at a non-sector-aligned offset.
			if int(br) < len(alignedBuf) {
				break
			}
		}
		closeDeviceHandle(h)

		if ioFailed {
			failures = append(failures, VerifyFileFailure{
				Path:       rel,
				Reason:     "read-error",
				Win32Error: ioErrCode,
			})
			continue
		}

		if readTotal != expSize {
			e, a := expSize, readTotal
			failures = append(failures, VerifyFileFailure{
				Path:         rel,
				Reason:       "size-mismatch",
				ExpectedSize: &e,
				ActualSize:   &a,
			})
			continue
		}

		actualHash := hex.EncodeToString(hasher.Sum(nil))
		if expHash != "" && actualHash != expHash {
			failures = append(failures, VerifyFileFailure{
				Path:           rel,
				Reason:         "hash-mismatch",
				ExpectedSHA256: expHash,
				ActualSHA256:   actualHash,
				AllZeros:       allZeros && readTotal > 0,
			})
			continue
		}

		checked++
	}

	totalBytes, freeBytes := queryVolumeSpaceBytes(req.RootPath)
	return VerifyResult{
		OK:                    len(failures) == 0,
		BypassedCache:         true,
		CheckedCount:          checked,
		ClearedAttributeCount: cleared,
		VolumeFlushed:         volumeFlushed,
		VolumeTotalBytes:      totalBytes,
		VolumeFreeBytes:       freeBytes,
		ElapsedMs:             time.Since(started).Milliseconds(),
		Failures:              failures,
	}
}
