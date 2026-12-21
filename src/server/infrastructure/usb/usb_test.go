package usb

import (
	"encoding/binary"
	"sync/atomic"
	"testing"
	"time"
)

func buildStorageDeviceDescriptor(busType uint32, removable bool, vendor, product, serial string) []byte {
	buf := make([]byte, 36)
	binary.LittleEndian.PutUint32(buf[0:4], 40)
	if removable {
		buf[10] = 1
	}
	binary.LittleEndian.PutUint32(buf[28:32], busType)
	appendStr := func(offsetSlot int, val string) {
		if val == "" {
			return
		}
		off := uint32(len(buf))
		binary.LittleEndian.PutUint32(buf[offsetSlot:offsetSlot+4], off)
		buf = append(buf, []byte(val)...)
		buf = append(buf, 0)
	}
	appendStr(12, vendor)
	appendStr(16, product)
	appendStr(24, serial)
	binary.LittleEndian.PutUint32(buf[4:8], uint32(len(buf)))
	return buf
}

func TestParseStorageDeviceDescriptor(t *testing.T) {
	raw := buildStorageDeviceDescriptor(busTypeUsb, true, "SanDisk  ", "Cruzer\x00Blade  ", "  AA0102\x0103  ")
	info, ok := parseStorageDeviceDescriptor(raw)
	if !ok {
		t.Fatal("expected parseStorageDeviceDescriptor to succeed")
	}
	if !info.RemovableMedia || info.BusType != busTypeUsb {
		t.Fatalf("unexpected bus/removable: %+v", info)
	}
	if info.Vendor != "SanDisk" {
		t.Fatalf("vendor = %q, want SanDisk", info.Vendor)
	}
	// NUL terminates C string in descriptor.
	if info.Product != "Cruzer" {
		t.Fatalf("product = %q, want Cruzer", info.Product)
	}
	if info.Serial != "AA010203" {
		t.Fatalf("serial = %q, want AA010203", info.Serial)
	}
}

func TestIsUSBCandidateBusSafety(t *testing.T) {
	cases := []struct {
		name      string
		driveType uint32
		busType   uint32
		hasProp   bool
		wantInc   bool
		wantBus   string
	}{
		{"fixed_usb_hdd", winDriveFixed, busTypeUsb, true, true, "USB"},
		{"fixed_nvme_internal", winDriveFixed, busTypeNvme, true, false, "NVMe"},
		{"fixed_sata_internal", winDriveFixed, busTypeSata, true, false, "SATA"},
		{"fixed_unknown_no_prop", winDriveFixed, 0, false, false, "Unknown"},
		{"fixed_sd_not_usb", winDriveFixed, busTypeSd, true, false, "SD"},
		{"removable_usb_stick", winDriveRemovable, busTypeUsb, true, true, "USB"},
		{"removable_sd_reader", winDriveRemovable, busTypeSd, true, true, "USB"},
		{"removable_mmc_reader", winDriveRemovable, busTypeMmc, true, true, "USB"},
		{"removable_no_prop_fallback", winDriveRemovable, 0, false, true, "USB"},
		{"removable_sata_esata_rejected", winDriveRemovable, busTypeSata, true, false, "SATA"},
		{"removable_virtual_rejected", winDriveRemovable, busTypeVirtual, true, false, "Virtual"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			bus, inc := isUSBCandidateBus(tc.driveType, tc.busType, tc.hasProp)
			if inc != tc.wantInc || bus != tc.wantBus {
				t.Fatalf("got (%q, %v), want (%q, %v)", bus, inc, tc.wantBus, tc.wantInc)
			}
		})
	}
}

func TestParseDriveLayoutExMBRAndGPT(t *testing.T) {
	// MBR with 4 slots: 1 real FAT32 LBA (0x0C), 1 extended container (0x0F), 2 empty slots.
	mbr := make([]byte, 48+4*144)
	binary.LittleEndian.PutUint32(mbr[0:4], partitionStyleMBR)
	binary.LittleEndian.PutUint32(mbr[4:8], 4)
	binary.LittleEndian.PutUint32(mbr[8:12], 0xDEADBEEF)
	// Slot 0: real FAT32 LBA
	e0 := mbr[48 : 48+144]
	binary.LittleEndian.PutUint64(e0[8:16], 1048576)
	binary.LittleEndian.PutUint64(e0[16:24], 31_000_000_000)
	e0[32] = 0x0C
	// Slot 1: extended container (must be ignored)
	e1 := mbr[48+144 : 48+2*144]
	binary.LittleEndian.PutUint64(e1[16:24], 1_000_000)
	e1[32] = 0x0F

	lay, ok := parseDriveLayoutEx(mbr)
	if !ok {
		t.Fatal("expected MBR layout parse to succeed")
	}
	if lay.Style != "MBR" || lay.PartitionCount != 1 || lay.MBRSignature != 0xDEADBEEF {
		t.Fatalf("unexpected MBR layout: %+v", lay)
	}

	// Add a second real hidden partition in slot 2.
	e2 := mbr[48+2*144 : 48+3*144]
	binary.LittleEndian.PutUint64(e2[16:24], 16_000_000)
	e2[32] = 0x07
	lay2, ok := parseDriveLayoutEx(mbr)
	if !ok || lay2.PartitionCount != 2 {
		t.Fatalf("expected 2 MBR partitions, got %+v (ok=%v)", lay2, ok)
	}

	// GPT with 2 real partitions.
	gpt := make([]byte, 48+2*144)
	binary.LittleEndian.PutUint32(gpt[0:4], partitionStyleGPT)
	binary.LittleEndian.PutUint32(gpt[4:8], 2)
	gpt[8] = 0x11
	for i := 0; i < 2; i++ {
		e := gpt[48+i*144 : 48+(i+1)*144]
		binary.LittleEndian.PutUint64(e[16:24], 500_000_000)
		e[32] = byte(i + 1) // non-zero GUID
	}
	layGpt, ok := parseDriveLayoutEx(gpt)
	if !ok || layGpt.Style != "GPT" || layGpt.PartitionCount != 2 || layGpt.GPTDiskID == "" {
		t.Fatalf("unexpected GPT layout: %+v (ok=%v)", layGpt, ok)
	}
}

func TestParsePartitionInfoExSuperfloppyPreservesZeroOffset(t *testing.T) {
	buf := make([]byte, 144)
	binary.LittleEndian.PutUint32(buf[0:4], partitionStyleMBR)
	binary.LittleEndian.PutUint64(buf[8:16], 0)
	binary.LittleEndian.PutUint64(buf[16:24], 15_500_000_000)
	binary.LittleEndian.PutUint32(buf[24:28], 1)
	buf[32] = 0x0C
	p, ok := parsePartitionInfoEx(buf)
	if !ok {
		t.Fatal("expected parsePartitionInfoEx to succeed")
	}
	if p.Style != "MBR" || p.StartingOffset != 0 || p.MbrType != 12 || p.PartitionLength != 15_500_000_000 {
		t.Fatalf("unexpected partition info: %+v", p)
	}
}

func TestEnumerateWithProberIsolatesHungLetterAndDedupesInFlight(t *testing.T) {
	tracker := newProbeTracker()
	unblockG := make(chan struct{})
	defer close(unblockG)

	var gCalls atomic.Int32
	prober := func(letter byte, driveType uint32, _ bool) letterProbeOutcome {
		if letter == 'G' {
			gCalls.Add(1)
			<-unblockG
			return letterProbeOutcome{Letter: 'G', DriveType: driveType, Status: "not_ready", DiskNumber: -1}
		}
		if letter == 'C' {
			return letterProbeOutcome{Letter: 'C', DriveType: driveType, Status: "skipped_non_usb", DiskNumber: 0, BusTypeName: "NVMe"}
		}
		off := int64(1048576)
		return letterProbeOutcome{
			Letter:      letter,
			DriveType:   driveType,
			Status:      "ok",
			DiskNumber:  2,
			BusTypeName: "USB",
			Device: &WindowsUSBDevice{
				RootPath:        string(letter) + `:\`,
				Label:           "BADAVATAR",
				FileSystem:      "FAT32",
				SizeBytes:       32_000_000_000,
				DiskNumber:      2,
				PartitionNumber: 1,
				SerialNumber:    "SER-123",
				DiskUniqueId:    "SER-123",
				VolumeGuid:      `\\?\Volume{00000000-0000-0000-0000-000000000001}\`,
				BusType:         "USB",
				PartitionStyle:  "MBR",
				PartitionCount:  1,
				MbrType:         12,
				PartitionOffset: &off,
				DriveType:       "Removable",
			},
		}
	}

	candidates := []letterCandidate{
		{Letter: 'C', DriveType: winDriveFixed},
		{Letter: 'E', DriveType: winDriveRemovable},
		{Letter: 'G', DriveType: winDriveRemovable},
	}

	// First call: G hangs, E succeeds within per-drive timeout.
	res1 := enumerateWithProber(candidates, EnumerateOptions{
		PerDriveTimeout: 120 * time.Millisecond,
		StuckRetryWait:  25 * time.Millisecond,
	}, 'C', 0, prober, tracker)
	if !res1.OK {
		t.Fatal("expected OK result even when one unrelated drive hangs")
	}
	if len(res1.Devices) != 1 || res1.Devices[0].RootPath != `E:\` {
		t.Fatalf("expected only E:\\, got %+v", res1.Devices)
	}
	if len(res1.TimedOut) != 1 || res1.TimedOut[0] != `G:\` {
		t.Fatalf("expected TimedOut=[G:\\], got %+v", res1.TimedOut)
	}

	// Second call with the same normal PerDriveTimeout while G is still wedged in the kernel:
	// must NOT spawn another G goroutine and must bail out fast (~StuckRetryWait) still returning E:\.
	t2 := time.Now()
	res2 := enumerateWithProber(candidates, EnumerateOptions{
		PerDriveTimeout: 120 * time.Millisecond,
		StuckRetryWait:  25 * time.Millisecond,
	}, 'C', 0, prober, tracker)
	elapsed2 := time.Since(t2)
	if len(res2.Devices) != 1 || res2.Devices[0].RootPath != `E:\` {
		t.Fatalf("second call expected E:\\, got %+v", res2.Devices)
	}
	if gCalls.Load() != 1 {
		t.Fatalf("expected stuck letter G to have 1 in-flight probe, got %d", gCalls.Load())
	}
	if elapsed2 > 90*time.Millisecond {
		t.Fatalf("second call took %v; expected fast stuck-retry bailout (< 90ms)", elapsed2)
	}
}

func TestEnumerateWithProberSpinUpRetryRecoversInFlightProbe(t *testing.T) {
	tracker := newProbeTracker()
	var fCalls atomic.Int32
	prober := func(letter byte, driveType uint32, _ bool) letterProbeOutcome {
		fCalls.Add(1)
		time.Sleep(160 * time.Millisecond) // simulates slow USB HDD spin-up
		return letterProbeOutcome{
			Letter:      letter,
			DriveType:   driveType,
			Status:      "ok",
			DiskNumber:  3,
			BusTypeName: "USB",
			Device: &WindowsUSBDevice{
				RootPath:   `F:\`,
				Label:      "HDD",
				FileSystem: "FAT32",
				SizeBytes:  1_000_000_000_000,
				DiskNumber: 3,
				BusType:    "USB",
				DriveType:  "Fixed",
			},
		}
	}
	candidates := []letterCandidate{{Letter: 'F', DriveType: winDriveFixed}}

	// First call times out at 70ms while the HDD is still spinning up.
	res1 := enumerateWithProber(candidates, EnumerateOptions{
		PerDriveTimeout: 70 * time.Millisecond,
		StuckRetryWait:  20 * time.Millisecond,
	}, 'C', 0, prober, tracker)
	if len(res1.Devices) != 0 || len(res1.TimedOut) != 1 || res1.TimedOut[0] != `F:\` {
		t.Fatalf("expected initial spin-up timeout, got %+v", res1)
	}

	// Retry with a wider PerDriveTimeout (300ms) reuses the SAME in-flight probe and succeeds!
	res2 := enumerateWithProber(candidates, EnumerateOptions{
		PerDriveTimeout: 300 * time.Millisecond,
		StuckRetryWait:  20 * time.Millisecond,
	}, 'C', 0, prober, tracker)
	if len(res2.Devices) != 1 || res2.Devices[0].RootPath != `F:\` {
		t.Fatalf("expected spin-up retry to recover F:\\, got %+v", res2)
	}
	if fCalls.Load() != 1 {
		t.Fatalf("expected single reused probe, got %d", fCalls.Load())
	}
}

func TestFinalizeUSBDevicesCountsMountedPartitionsAndMarksSystemDisk(t *testing.T) {
	devE := &WindowsUSBDevice{RootPath: `E:\`, DiskNumber: 2, BusType: "USB"}
	devF := &WindowsUSBDevice{RootPath: `F:\`, DiskNumber: 2, BusType: "USB"}
	devD := &WindowsUSBDevice{RootPath: `D:\`, DiskNumber: 0, BusType: "USB"} // pathological case on Disk 0

	devices, _, _ := finalizeUSBDevices([]letterProbeOutcome{
		{Letter: 'C', DriveType: winDriveFixed, Status: "skipped_non_usb", DiskNumber: 0},
		{Letter: 'D', DriveType: winDriveFixed, Status: "ok", DiskNumber: 0, Device: devD},
		{Letter: 'F', DriveType: winDriveFixed, Status: "ok", DiskNumber: 2, Device: devF},
		{Letter: 'E', DriveType: winDriveFixed, Status: "ok", DiskNumber: 2, Device: devE},
	}, 'C', 0)

	if len(devices) != 3 {
		t.Fatalf("expected 3 devices, got %d", len(devices))
	}
	// Sorted by root path: D, E, F.
	if devices[0].RootPath != `D:\` || !devices[0].IsBoot || !devices[0].IsSystem || devices[0].MountedPartitionCount != 2 {
		t.Fatalf("unexpected D:\\ device: %+v", devices[0])
	}
	if devices[1].RootPath != `E:\` || devices[1].MountedPartitionCount != 2 || devices[1].IsBoot {
		t.Fatalf("unexpected E:\\ device: %+v", devices[1])
	}
	if devices[2].RootPath != `F:\` || devices[2].MountedPartitionCount != 2 {
		t.Fatalf("unexpected F:\\ device: %+v", devices[2])
	}
}
