// Package utils — Pure-Go ISO→GOD converter and archive helpers (iso2god.go).
//
// Replaces the bundled iso2god.exe and 7z.exe binaries entirely.
// Xbox 360/Original disc access uses the game-partition offset (XSF/XGD1/XGD2/XGD3)
// and XDVDFS (2048-byte sectors) — the same on-disc layout tools like
// [XboxDev/extract-xiso](https://github.com/XboxDev/extract-xiso) read for extract/create;
// there is no separate “raw ISO” byte read path for console game data.
//
// ISO→GOD pipeline (RunIso2GodNative):
//   1. Detect XGD disc format (XSF / XGD1 / XGD2 / XGD3)
//   2. Parse XDVDFS volume descriptor
//   3. Locate default.xex (Xbox 360) or default.xbe (Xbox Original)
//   4. Extract TitleID, MediaID and execution metadata
//   5. Write GOD data partition files (DataNNNN) with SHA-1 hash tables
//   6. Build inter-partition MHT hash chain
//   7. Write STFS/LIVE CON header file
//
// Output layout under outDir (matches github.com/iliazeus/iso2god-rs file_layout):
//   {TitleID}/00007000/{MediaID}.data/Data0000 … DataNNNN   (Xbox 360 GOD)
//   {TitleID}/00007000/{MediaID}                            ← CON (no extension)
//   Original Xbox: 00005000, folder {TitleID}.data, CON name = TitleID.
//
// Archive helpers replace all exec.Command("7z …") calls:
//   extractArchive   — read ZIP / 7z / RAR archives
//   extractISO       — extract first .iso from an archive
//   createZipFromDir — pack a directory into a store-only ZIP
//   compressROMFile  — pack a single file into a deflated ZIP

package utils

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha1"
	_ "embed"
	"encoding/binary"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"unicode/utf16"

	"github.com/bodgit/sevenzip"
	"github.com/nwaples/rardecode/v2"
)

//go:embed data/empty_live.bin
var emptyLIVEBin []byte

func init() {
	if len(emptyLIVEBin) != conHeaderSz {
		panic(fmt.Sprintf("iso2god: embedded data/empty_live.bin: want %d bytes, got %d", conHeaderSz, len(emptyLIVEBin)))
	}
}

// ══════════════════════════════════════════════════════════════════════════════
// Constants
// ══════════════════════════════════════════════════════════════════════════════

const (
	// XDVDFS filesystem
	xdvdfsMagic    = "MICROSOFT*XBOX*MEDIA" // 20-byte volume identifier
	xdvdfsSectorSz = 2048                   // bytes per disc sector
	xdvdfsAttrDir  = 0x10                   // directory attribute flag

	// XEX2 / XBE executable magic strings
	xex2Magic = "XEX2"
	xbeMagic  = "XBEH"

	// XEX2 optional-header key that holds the execution-info block
	xex2ExecInfoKey = uint32(0x00040006)

	// Maximum bytes read from the XEX/XBE header (the full file can be huge)
	xexReadLimit = 65536

	// GOD / STFS constants
	godBlockSz       = 4096                        // bytes per data block
	godBlocksPerPart = 41412                       // 0xA1C4 – data blocks per partition
	godBlocksPerSP   = 204                         // 0xCC   – data blocks per subpart
	godSPsPerPart    = 203                         // 0xCB   – subparts per partition
	godSPSz          = godBlocksPerSP * godBlockSz // subpart data size (835 584 B)
	godHashListSz    = 4096                        // hash-list block is always 4 096 B
	godMaxHashes     = 204                         // max SHA-1 entries per hash list

	// Full blocks per partition = 1 MHT + 203 SHTs + 41 412 data = 41 616
	godBlocksPerPartFull = godBlocksPerPart + godSPsPerPart + 1

	// STFS/LIVE CON header size
	conHeaderSz = 45056 // 0xB000
)

// xgdPartitions maps XGD disc format names to their game-partition byte offsets
// within the ISO image.  Detection order matters: XSF must come first because
// it has offset 0 and would false-positive on all others.
var xgdPartitions = []struct {
	name   string
	offset uint64
}{
	{"XSF", 0},
	{"XGD2", 0x0fd90000},
	{"XGD1", 0x18300000},
	{"XGD3", 0x02080000},
}

// ══════════════════════════════════════════════════════════════════════════════
// Internal types
// ══════════════════════════════════════════════════════════════════════════════

// godHashList is the fixed 4 096-byte block that holds up to 204 × 20-byte
// SHA-1 hashes used in the GOD/STFS hash tree.
type godHashList struct {
	buf [godHashListSz]byte
	n   int // number of hashes written so far
}

func (h *godHashList) addBlockHash(block []byte) {
	d := sha1.Sum(block)
	copy(h.buf[h.n*20:], d[:])
	h.n++
}

func (h *godHashList) addHash(hash [20]byte) {
	copy(h.buf[h.n*20:], hash[:])
	h.n++
}

// digest returns SHA-1 of the entire 4 096-byte buffer (including zero padding).
func (h *godHashList) digest() [20]byte { return sha1.Sum(h.buf[:]) }

// TitleExecInfo contains metadata extracted from a game executable.
type TitleExecInfo struct {
	MediaID        uint32
	Version        uint32
	BaseVersion    uint32
	TitleID        uint32
	Platform       byte
	ExecutableType byte
	DiscNumber     byte
	DiscCount      byte
	IsOriginalXbox bool // true → XBE (Original Xbox), false → XEX2 (Xbox 360)
}

// ══════════════════════════════════════════════════════════════════════════════
// Public entry point: ISO → GOD
// ══════════════════════════════════════════════════════════════════════════════

// RunIso2GodNative converts an Xbox 360 (or Original Xbox) disc ISO into
// Games-on-Demand format entirely in Go; no external binary is required.
//
// Output under outDir (same tree as iliazeus/iso2god-rs):
//
//	{TitleID}/00007000/{MediaID}.data/Data0000 …   (Xbox 360)
//	{TitleID}/00007000/{MediaID}                  ← STFS/LIVE CON header
//	Original Xbox uses 00005000 and {TitleID}.data / CON name = TitleID.
//
// resolveDisplayTitle, if non-nil, is called with the Title ID from the ISO so
// the LIVE header gets UTF-16 display title fields at 0x411 and 0x1691 (same as
// iso2god-rs with_game_title). Pass nil to leave those slots zero.
func RunIso2GodNative(isoPath, outDir string, resolveDisplayTitle func(titleID uint32) string) error {
	return RunIso2GodNativeWithContext(context.Background(), isoPath, outDir, resolveDisplayTitle)
}

// RunIso2GodNativeWithContext converts an Xbox ISO to GOD format and aborts
// cooperatively when ctx is cancelled.
func RunIso2GodNativeWithContext(ctx context.Context, isoPath, outDir string, resolveDisplayTitle func(titleID uint32) string) error {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	f, err := os.Open(isoPath)
	if err != nil {
		return fmt.Errorf("iso2god: open %s: %w", isoPath, err)
	}
	defer f.Close()

	// 1. Detect partition offset.
	partOff, err := detectXGDPartition(f)
	if err != nil {
		return fmt.Errorf("iso2god: %w", err)
	}

	// 2. Read XDVDFS volume descriptor.
	rootSector, rootSize, err := readXDVDFSVolDesc(f, partOff)
	if err != nil {
		return fmt.Errorf("iso2god: volume descriptor: %w", err)
	}

	// 3. Parse game executable for TitleID / MediaID.
	info, err := extractExecInfo(f, partOff, rootSector, rootSize)
	if err != nil {
		return fmt.Errorf("iso2god: exec info: %w", err)
	}

	titleIDStr := fmt.Sprintf("%08X", info.TitleID)
	mediaIDStr := fmt.Sprintf("%08X", info.MediaID)
	if info.IsOriginalXbox {
		mediaIDStr = titleIDStr // XBE has no separate media ID
	}

	// 4. Prepare output directory (iso2god-rs layout: content-type folder + ".data" bundle).
	contentTypeStr := "00007000"
	if info.IsOriginalXbox {
		contentTypeStr = "00005000"
	}
	innerBase := filepath.Join(outDir, titleIDStr, contentTypeStr)
	dataDir := filepath.Join(innerBase, mediaIDStr+".data")
	if err := os.MkdirAll(dataDir, 0755); err != nil {
		return fmt.Errorf("iso2god: mkdir: %w", err)
	}

	// 5. Compute block / partition counts.
	fi, err := f.Stat()
	if err != nil {
		return fmt.Errorf("iso2god: stat ISO: %w", err)
	}
	availableSize := fi.Size() - int64(partOff)
	if availableSize <= 0 {
		return fmt.Errorf("iso2god: no game data after partition offset")
	}
	usedSize, err := maxXDVDFSUsedPrefix(f, partOff, rootSector, rootSize)
	if err != nil {
		return fmt.Errorf("iso2god: validate XDVDFS extents: %w", err)
	}
	if usedSize > uint64(availableSize) {
		return fmt.Errorf("iso2god: ISO truncada: o XDVDFS referencia %d bytes, mas somente %d bytes estao disponiveis", usedSize, availableSize)
	}
	// Match iso2god-rs' safe default: omit unused disc padding after the final
	// XDVDFS extent. TGM ACE is the documented retail exception and requires
	// partial/no game-partition trimming to remain bootable.
	dataSize := godDataSizeForTitle(info.TitleID, int64(usedSize), availableSize)
	blockCount := uint64((dataSize + godBlockSz - 1) / godBlockSz)
	partCount := (blockCount + godBlocksPerPart - 1) / godBlocksPerPart

	// 6. Write DataNNNN partition files.
	partSizes := make([]int64, partCount)
	for p := uint64(0); p < partCount; p++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		outPath := filepath.Join(dataDir, fmt.Sprintf("Data%04d", p))
		sz, err := writeGODPartWithContext(ctx, f, partOff, p, blockCount, outPath)
		if err != nil {
			if errors.Is(err, context.Canceled) {
				return err
			}
			return fmt.Errorf("iso2god: part %d: %w", p, err)
		}
		partSizes[p] = sz
	}

	if err := ctx.Err(); err != nil {
		return err
	}

	// 7. Link MHT hash chain across partitions.
	mhtHash, err := buildMHTChain(dataDir, partCount)
	if err != nil {
		return fmt.Errorf("iso2god: MHT chain: %w", err)
	}

	displayTitle := ""
	if resolveDisplayTitle != nil {
		displayTitle = strings.TrimSpace(resolveDisplayTitle(info.TitleID))
	}

	// 8. Write STFS/LIVE CON header (sibling of {MediaID}.data, not inside it).
	conPath := filepath.Join(innerBase, mediaIDStr)
	if err := writeConHeader(conPath, info, blockCount, partCount, partSizes, mhtHash, displayTitle); err != nil {
		return fmt.Errorf("iso2god: CON header: %w", err)
	}

	return nil
}

// ══════════════════════════════════════════════════════════════════════════════
// XDVDFS parsing
// ══════════════════════════════════════════════════════════════════════════════

func detectXGDPartition(f *os.File) (uint64, error) {
	for _, xgd := range xgdPartitions {
		off := int64(xgd.offset) + int64(0x20)*xdvdfsSectorSz
		var buf [20]byte
		if _, err := f.ReadAt(buf[:], off); err != nil {
			continue
		}
		if string(buf[:]) == xdvdfsMagic {
			return xgd.offset, nil
		}
	}
	return 0, fmt.Errorf("XDVDFS magic not found — not a valid Xbox/Xbox 360 ISO")
}

func readXDVDFSVolDesc(f *os.File, partOff uint64) (rootSector, rootSize uint32, err error) {
	// Volume descriptor sits at sector 0x20 from the partition start.
	// The 20-byte magic has already been verified; skip it and read the two u32 fields.
	off := int64(partOff) + int64(0x20)*xdvdfsSectorSz + 20
	var buf [8]byte
	if _, err = f.ReadAt(buf[:], off); err != nil {
		return 0, 0, fmt.Errorf("read volume descriptor: %w", err)
	}
	rootSector = binary.LittleEndian.Uint32(buf[0:4])
	rootSize = binary.LittleEndian.Uint32(buf[4:8])
	return rootSector, rootSize, nil
}

type xdvdfsDirEntry struct {
	sector uint32
	size   uint32
	attrs  byte
	name   string
}

func (e xdvdfsDirEntry) isDir() bool { return e.attrs&xdvdfsAttrDir != 0 }

// readXDVDFSDirTable reads every entry from the directory table stored in the
// given sector range.  Entries are stored sequentially with 4-byte alignment.
func readXDVDFSDirTable(f *os.File, partOff uint64, sector, size uint32) []xdvdfsDirEntry {
	sectorCount := (size + xdvdfsSectorSz - 1) / xdvdfsSectorSz
	var result []xdvdfsDirEntry
	for si := uint32(0); si < sectorCount; si++ {
		off := int64(partOff) + int64(sector+si)*xdvdfsSectorSz
		buf := make([]byte, xdvdfsSectorSz)
		n, err := f.ReadAt(buf, off)
		if n == 0 || (err != nil && err != io.EOF) {
			break
		}
		result = append(result, parseDirSector(buf[:n])...)
	}
	return result
}

// parseDirSector extracts directory entries from a raw 2 048-byte sector buffer.
// Parsing stops at the 0xFFFF subtree padding marker or at an all-zero entry
// (nameLen == 0). A zero-byte file is a legitimate entry with size == 0; stopping
// on it dropped every entry after it in the sector
// [[backend-iso2god-leitor-xdvdfs-para-no-primeiro-arquivo-vazio-e-extrai-iso-incompleta-sem-erro_2026-10-09T20-20]].
func parseDirSector(data []byte) []xdvdfsDirEntry {
	var entries []xdvdfsDirEntry
	pos := 0
	for {
		if pos+14 > len(data) {
			break
		}
		left := binary.LittleEndian.Uint16(data[pos:])
		right := binary.LittleEndian.Uint16(data[pos+2:])
		if left == 0xFFFF || right == 0xFFFF {
			break
		}
		sector := binary.LittleEndian.Uint32(data[pos+4:])
		size := binary.LittleEndian.Uint32(data[pos+8:])
		attrs := data[pos+12]
		nameLen := int(data[pos+13])
		if nameLen == 0 {
			break
		}
		if pos+14+nameLen > len(data) {
			break
		}
		entries = append(entries, xdvdfsDirEntry{
			sector: sector,
			size:   size,
			attrs:  attrs,
			name:   string(data[pos+14 : pos+14+nameLen]),
		})
		after := pos + 14 + nameLen
		pos = (after + 3) &^ 3 // 4-byte align
	}
	return entries
}

// findInDir returns the sector / size of the first entry with the given name
// (case-insensitive) in the directory at (sector, size).
func findInDir(f *os.File, partOff uint64, sector, size uint32, name string) (uint32, uint32, bool) {
	lname := strings.ToLower(name)
	for _, e := range readXDVDFSDirTable(f, partOff, sector, size) {
		if strings.ToLower(e.name) == lname {
			return e.sector, e.size, true
		}
	}
	return 0, 0, false
}

// maxXDVDFSUsedPrefix returns the byte immediately after the last filesystem
// extent, relative to the game partition. A declared extent beyond EOF means
// the source image is incomplete even when its volume descriptor/default.xex
// remain readable.
func maxXDVDFSUsedPrefix(f *os.File, partOff uint64, rootSector, rootSize uint32) (uint64, error) {
	type directoryExtent struct {
		sector uint32
		size   uint32
	}
	visited := make(map[directoryExtent]bool)
	maxUsed := uint64(0x21 * xdvdfsSectorSz)

	var walk func(sector, size uint32) error
	walk = func(sector, size uint32) error {
		key := directoryExtent{sector: sector, size: size}
		if visited[key] {
			return nil
		}
		visited[key] = true
		end := uint64(sector)*xdvdfsSectorSz + uint64(size)
		if end > maxUsed {
			maxUsed = end
		}
		for _, entry := range readXDVDFSDirTable(f, partOff, sector, size) {
			if entry.size == 0 {
				continue // zero-byte extent occupies nothing; its sector may point anywhere
			}
			entryEnd := uint64(entry.sector)*xdvdfsSectorSz + uint64(entry.size)
			if entryEnd > maxUsed {
				maxUsed = entryEnd
			}
			if entry.isDir() {
				if err := walk(entry.sector, entry.size); err != nil {
					return err
				}
			}
		}
		return nil
	}
	if err := walk(rootSector, rootSize); err != nil {
		return 0, err
	}
	return maxUsed, nil
}

func godDataSizeForTitle(titleID uint32, usedSize, availableSize int64) int64 {
	if titleID == 0x434107D2 { // Tetris: The Grand Master Ace / TGM ACE
		return availableSize
	}
	return usedSize
}

// ══════════════════════════════════════════════════════════════════════════════
// XEX2 / XBE executable parsing
// ══════════════════════════════════════════════════════════════════════════════

// ErrNoExecutable is returned when an ISO has valid filesystem structure but no
// default.xex or default.xbe executable in the root directory (e.g. content/DLC discs).
var ErrNoExecutable = errors.New("no game executable (default.xex / default.xbe) found in ISO root")

func extractExecInfo(f *os.File, partOff uint64, rootSector, rootSize uint32) (*TitleExecInfo, error) {
	// Xbox 360 executable
	if sec, sz, ok := findInDir(f, partOff, rootSector, rootSize, "default.xex"); ok {
		data, err := readISOSlice(f, partOff, sec, sz, xexReadLimit)
		if err != nil {
			return nil, fmt.Errorf("read default.xex: %w", err)
		}
		return parseXEX2(data)
	}
	// Original Xbox executable
	if sec, sz, ok := findInDir(f, partOff, rootSector, rootSize, "default.xbe"); ok {
		data, err := readISOSlice(f, partOff, sec, sz, xexReadLimit)
		if err != nil {
			return nil, fmt.Errorf("read default.xbe: %w", err)
		}
		return parseXBE(data)
	}
	return nil, ErrNoExecutable
}

// readISOSlice reads up to limit bytes from a file embedded in the XDVDFS.
func readISOSlice(f *os.File, partOff uint64, sector, size uint32, limit int) ([]byte, error) {
	n := int(size)
	if n > limit {
		n = limit
	}
	buf := make([]byte, n)
	off := int64(partOff) + int64(sector)*xdvdfsSectorSz
	read, err := f.ReadAt(buf, off)
	if err != nil && err != io.EOF {
		return nil, err
	}
	return buf[:read], nil
}

func parseXEX2(data []byte) (*TitleExecInfo, error) {
	if len(data) < 24 {
		return nil, fmt.Errorf("XEX2 data too short (%d B)", len(data))
	}
	if string(data[:4]) != xex2Magic {
		return nil, fmt.Errorf("missing XEX2 magic")
	}
	fieldCount := binary.BigEndian.Uint32(data[20:])
	pos := 24
	for i := uint32(0); i < fieldCount; i++ {
		if pos+8 > len(data) {
			break
		}
		key := binary.BigEndian.Uint32(data[pos:])
		val := binary.BigEndian.Uint32(data[pos+4:])
		pos += 8
		if key != xex2ExecInfoKey {
			continue
		}
		off := int(val)
		if off+20 > len(data) {
			return nil, fmt.Errorf("XEX2 execution-info offset 0x%X out of range (data=%d)", off, len(data))
		}
		d := data[off:]
		return &TitleExecInfo{
			MediaID:        binary.BigEndian.Uint32(d[0:]),
			Version:        binary.BigEndian.Uint32(d[4:]),
			BaseVersion:    binary.BigEndian.Uint32(d[8:]),
			TitleID:        binary.BigEndian.Uint32(d[12:]),
			Platform:       d[16],
			ExecutableType: d[17],
			DiscNumber:     d[18],
			DiscCount:      d[19],
		}, nil
	}
	return nil, fmt.Errorf("XEX2 execution-info optional header (0x40006) not found")
}

func parseXBE(data []byte) (*TitleExecInfo, error) {
	if len(data) < 0x11C+4 {
		return nil, fmt.Errorf("XBE data too short (%d B)", len(data))
	}
	if string(data[:4]) != xbeMagic {
		return nil, fmt.Errorf("missing XBEH magic")
	}
	baseAddr := binary.LittleEndian.Uint32(data[0x104:])
	certAddr := binary.LittleEndian.Uint32(data[0x118:])
	certOff := int(certAddr) - int(baseAddr)
	if certOff < 0 || certOff+12 > len(data) {
		return nil, fmt.Errorf("XBE certificate offset 0x%X out of range", certOff)
	}
	tid := binary.LittleEndian.Uint32(data[certOff+8:])
	return &TitleExecInfo{
		TitleID:        tid,
		DiscNumber:     1,
		DiscCount:      1,
		IsOriginalXbox: true,
	}, nil
}

// ExtractTitleIDFromFile reads default.xex or default.xbe and returns the TitleID as an 8-character uppercase hex string.
func ExtractTitleIDFromFile(execPath string) (string, error) {
	f, err := os.Open(execPath)
	if err != nil {
		return "", err
	}
	defer f.Close()

	buf := make([]byte, 64*1024)
	n, err := f.Read(buf)
	if err != nil && err != io.EOF {
		return "", err
	}
	data := buf[:n]
	if len(data) >= 4 && string(data[:4]) == xex2Magic {
		info, err := parseXEX2(data)
		if err != nil {
			return "", err
		}
		return fmt.Sprintf("%08X", info.TitleID), nil
	}
	if len(data) >= 4 && string(data[:4]) == xbeMagic {
		info, err := parseXBE(data)
		if err != nil {
			return "", err
		}
		return fmt.Sprintf("%08X", info.TitleID), nil
	}
	return "", fmt.Errorf("unknown executable format")
}

// ══════════════════════════════════════════════════════════════════════════════
// GOD data partition writing
// ══════════════════════════════════════════════════════════════════════════════

// writeGODPart creates one DataNNNN file.
//
// Partition layout:
//
//	[MHT  4 096 B]
//	[Subpart 0: SHT 4 096 B | 204×4 096 B data blocks]
//	[Subpart 1: SHT 4 096 B | 204×4 096 B data blocks]
//	…
//	[Subpart 202: SHT 4 096 B | ≤204×4 096 B data blocks]
//
// Returns the actual byte size of the written file.
func writeGODPart(iso *os.File, partOff uint64, partIdx, totalBlocks uint64, outPath string) (int64, error) {
	return writeGODPartWithContext(context.Background(), iso, partOff, partIdx, totalBlocks, outPath)
}

func writeGODPartWithContext(ctx context.Context, iso *os.File, partOff uint64, partIdx, totalBlocks uint64, outPath string) (int64, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	out, err := os.Create(outPath)
	if err != nil {
		return 0, err
	}
	closed := false
	defer func() {
		if !closed {
			_ = out.Close()
		}
	}()

	var mht godHashList

	// Write placeholder MHT (overwritten at the end).
	if _, err := out.Write(mht.buf[:]); err != nil {
		return 0, fmt.Errorf("write MHT placeholder: %w", err)
	}

	isoEnd := int64(partOff) + int64(totalBlocks)*godBlockSz
	isoPos := int64(partOff) + int64(partIdx)*int64(godBlocksPerPart)*godBlockSz

	for sp := 0; sp < godSPsPerPart; sp++ {
		if err := ctx.Err(); err != nil {
			_ = out.Close()
			closed = true
			_ = os.Remove(outPath)
			return 0, err
		}
		if isoPos >= isoEnd {
			break
		}

		// How many bytes to read for this subpart?
		want := int64(godSPSz)
		if isoPos+want > isoEnd {
			want = isoEnd - isoPos
		}

		spData := make([]byte, want)
		n, err := iso.ReadAt(spData, isoPos)
		if err != nil && err != io.EOF {
			return 0, fmt.Errorf("read ISO at 0x%X: %w", isoPos, err)
		}
		spData = spData[:n]
		if len(spData) == 0 {
			break
		}

		// Build Sub Hash Table: one SHA-1 per 4 096-byte block.
		var sht godHashList
		for blk := 0; blk < len(spData); blk += godBlockSz {
			end := blk + godBlockSz
			if end > len(spData) {
				end = len(spData)
			}
			sht.addBlockHash(spData[blk:end])
		}

		// Write SHT, then add its digest to the MHT.
		if _, err := out.Write(sht.buf[:]); err != nil {
			return 0, fmt.Errorf("write SHT: %w", err)
		}
		mht.addBlockHash(sht.buf[:]) // MHT entry = SHA-1(entire SHT block)

		// Write raw data blocks.
		if _, err := out.Write(spData); err != nil {
			return 0, fmt.Errorf("write data: %w", err)
		}

		isoPos += int64(len(spData))
		if int64(len(spData)) < int64(godSPSz) {
			break // last (partial) subpart
		}
	}

	// Rewrite MHT at offset 0 with the accumulated subpart hashes.
	if _, err := out.WriteAt(mht.buf[:], 0); err != nil {
		return 0, fmt.Errorf("write final MHT: %w", err)
	}

	size, err := out.Seek(0, io.SeekEnd)
	if err != nil {
		return 0, err
	}
	if err := out.Sync(); err != nil {
		return 0, fmt.Errorf("sync GOD part: %w", err)
	}
	closed = true
	if err := out.Close(); err != nil {
		return 0, fmt.Errorf("close GOD part: %w", err)
	}
	return size, nil
}

// buildMHTChain links the MHT of each partition to the one that follows it.
// For N partitions the chain is built right-to-left:
//
//	Part[N-2].MHT  ← append digest(Part[N-1].MHT)
//	Part[N-3].MHT  ← append digest(Part[N-2].MHT updated)
//	…
//	Part[0].MHT    ← append digest(Part[1].MHT updated)
//
// Returns the digest of Part[0]'s final MHT, used as the root hash in the CON header.
func buildMHTChain(dataDir string, partCount uint64) ([20]byte, error) {
	cur, err := readPartMHT(dataDir, partCount-1)
	if err != nil {
		return [20]byte{}, fmt.Errorf("read MHT part %d: %w", partCount-1, err)
	}
	for p := int64(partCount) - 2; p >= 0; p-- {
		prev, err := readPartMHT(dataDir, uint64(p))
		if err != nil {
			return [20]byte{}, fmt.Errorf("read MHT part %d: %w", p, err)
		}
		d := cur.digest()
		prev.addHash(d)
		if err := writePartMHT(dataDir, uint64(p), &prev); err != nil {
			return [20]byte{}, fmt.Errorf("write MHT part %d: %w", p, err)
		}
		cur = prev
	}
	return cur.digest(), nil
}

func readPartMHT(dataDir string, idx uint64) (godHashList, error) {
	path := filepath.Join(dataDir, fmt.Sprintf("Data%04d", idx))
	f, err := os.Open(path)
	if err != nil {
		return godHashList{}, err
	}
	defer f.Close()

	var hl godHashList
	if _, err := io.ReadFull(f, hl.buf[:]); err != nil {
		return godHashList{}, err
	}
	// Count non-zero hash entries.
	var zero [20]byte
	for i := 0; i < godMaxHashes; i++ {
		if [20]byte(hl.buf[i*20:(i+1)*20]) == zero {
			hl.n = i
			return hl, nil
		}
	}
	hl.n = godMaxHashes
	return hl, nil
}

func writePartMHT(dataDir string, idx uint64, mht *godHashList) error {
	path := filepath.Join(dataDir, fmt.Sprintf("Data%04d", idx))
	f, err := os.OpenFile(path, os.O_RDWR, 0)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = f.WriteAt(mht.buf[:], 0)
	return err
}

// ══════════════════════════════════════════════════════════════════════════════
// STFS / LIVE CON header
// ══════════════════════════════════════════════════════════════════════════════

// writeConHeader creates the 45 056-byte STFS/LIVE metadata header file that
// Aurora/FSD uses to identify and launch a GOD game.
func writeConHeader(path string, info *TitleExecInfo, blockCount, partCount uint64, partSizes []int64, mhtHash [20]byte, displayTitle string) error {
	buf := emptyLIVEHeader()

	var contentType uint32
	if info.IsOriginalXbox {
		contentType = 0x00005000 // Xbox Original
	} else {
		contentType = 0x00007000 // Games on Demand
	}

	// Content type  0x0344 (4 B, BE)
	binary.BigEndian.PutUint32(buf[0x0344:], contentType)

	// Execution info  0x0354–0x0367
	// Note: version (0x0358) and baseVersion (0x035C) are intentionally left as
	// zeroed template values — iso2god-rs does not write these from the XEX2 header.
	binary.BigEndian.PutUint32(buf[0x0354:], info.MediaID)
	binary.BigEndian.PutUint32(buf[0x0360:], info.TitleID)
	buf[0x0364] = info.Platform
	buf[0x0365] = info.ExecutableType
	buf[0x0366] = info.DiscNumber
	buf[0x0367] = info.DiscCount

	// MHT root hash  0x037D (20 B)
	copy(buf[0x037D:], mhtHash[:])

	// Blocks allocated  0x0392 (24-bit BE)
	buf[0x0392] = byte(blockCount >> 16)
	buf[0x0393] = byte(blockCount >> 8)
	buf[0x0394] = byte(blockCount)

	// Blocks not allocated  0x0395 (16-bit BE) — always 0
	buf[0x0395] = 0
	buf[0x0396] = 0

	// Part count  0x03A0 (4 B, LE)
	binary.LittleEndian.PutUint32(buf[0x03A0:], uint32(partCount))

	// Parts total size  0x03A4 (4 B, BE, in 256-byte units)
	// Formula from iso2god-rs:  lastPartSize + (N-1) × fullPartitionBytes
	lastSz := partSizes[len(partSizes)-1]
	fullPartBytes := int64(godBlocksPerPartFull) * godBlockSz
	totalSz := lastSz + int64(partCount-1)*fullPartBytes
	binary.BigEndian.PutUint32(buf[0x03A4:], uint32(totalSz/0x100))

	// Display title (UTF-16 BE + NUL), same offsets as iso2god-rs ConHeaderBuilder::with_game_title.
	if displayTitle != "" {
		writeLIVETitleUTF16BE(buf, displayTitle)
	}

	// Thumbnail: iso2god-rs only touches 0x1712+ when with_game_icon(Some) is used; otherwise
	// empty_live.bin values remain — do not zero here (would diverge from RS).

	// Finalise: match iso2god-rs ConHeaderBuilder::finalize (then SHA-1 over 0x0344..0x0b000).
	buf[0x035B] = 0
	buf[0x035F] = 0
	buf[0x0391] = 0
	digest := sha1.Sum(buf[0x0344:0x0b000])
	copy(buf[0x032C:], digest[:])

	return os.WriteFile(path, buf, 0644)
}

const (
	liveTitleSlot1Off   = 0x0411
	liveTitleSlot1Bytes = 0x1691 - liveTitleSlot1Off
	liveTitleSlot2Off   = 0x1691
	liveTitleSlot2Bytes = 0x1712 - liveTitleSlot2Off // stops before PNG size fields
)

// writeLIVETitleUTF16BE writes the same two title regions as iso2god-rs (full string
// in slot 1; same string truncated to slot 2 if needed).
func writeLIVETitleUTF16BE(buf []byte, title string) {
	writeUTF16BENullTerminated(buf, liveTitleSlot1Off, liveTitleSlot1Bytes, title)
	writeUTF16BENullTerminated(buf, liveTitleSlot2Off, liveTitleSlot2Bytes, title)
}

func writeUTF16BENullTerminated(buf []byte, offset, maxBytes int, s string) {
	if maxBytes < 2 || offset < 0 || offset+maxBytes > len(buf) {
		return
	}
	units := utf16.Encode([]rune(s))
	maxUnits := (maxBytes - 2) / 2
	if len(units) > maxUnits {
		units = units[:maxUnits]
	}
	for len(units) > 0 && isUTF16HighSurrogate(units[len(units)-1]) {
		units = units[:len(units)-1]
	}
	pos := 0
	for _, u := range units {
		binary.BigEndian.PutUint16(buf[offset+pos:], u)
		pos += 2
	}
	binary.BigEndian.PutUint16(buf[offset+pos:], 0)
}

func isUTF16HighSurrogate(u uint16) bool { return u >= 0xD800 && u <= 0xDBFF }

// emptyLIVEHeader returns a copy of iliazeus/iso2god-rs `src/god/empty_live.bin` (embedded).
func emptyLIVEHeader() []byte {
	out := make([]byte, conHeaderSz)
	copy(out, emptyLIVEBin)
	return out
}

// ══════════════════════════════════════════════════════════════════════════════
// Archive extraction  (replaces: 7z x …)
// ══════════════════════════════════════════════════════════════════════════════

// extractArchive extracts a .zip, .7z, or .rar archive to destDir using pure-Go
// libraries (archive/zip, bodgit/sevenzip, nwaples/rardecode/v2).
func ExtractArchive(archivePath, destDir string) error {
	return ExtractArchiveWithProgress(archivePath, destDir, nil)
}

// ExtractArchiveWithProgress reports bounded, synchronous updates while extracting.
// The callback is optional; existing callers can continue using ExtractArchive.
func ExtractArchiveWithProgress(archivePath, destDir string, callback func(ExtractionProgress)) error {
	return ExtractArchiveWithContext(context.Background(), archivePath, destDir, callback)
}

// ExtractArchiveWithContext behaves like ExtractArchiveWithProgress and aborts
// cooperatively when ctx is cancelled.
func ExtractArchiveWithContext(ctx context.Context, archivePath, destDir string, callback func(ExtractionProgress)) error {
	progress := newArchiveProgressWithContext(ctx, callback)
	if err := extractArchiveFilter(archivePath, destDir, "", progress); err != nil {
		return err
	}
	progress.markDone()
	return nil
}

func extractArchiveFilter(archivePath, destDir, wantExt string, progress *archiveProgress) error {
	if err := os.MkdirAll(destDir, 0755); err != nil {
		return err
	}
	switch strings.ToLower(filepath.Ext(archivePath)) {
	case ".zip":
		return extractZipFilter(archivePath, destDir, wantExt, progress)
	case ".7z":
		return extract7zFilter(archivePath, destDir, wantExt, progress)
	case ".rar":
		return extractRarFilter(archivePath, destDir, wantExt, progress)
	default:
		return fmt.Errorf("unsupported archive format: %s", filepath.Ext(archivePath))
	}
}

// ArchiveSpaceNeeded returns how many more bytes extracting archivePath into
// destDir will write, reading only the archive index. wantExt filters entries
// the same way ExtractISO does ("" = all). zip/7z entries already extracted
// with the right size are skipped by the extractor, so they cost nothing; RAR
// rewrites every entry beside the old copy, so the largest present entry is
// added as peak. It errors when the size cannot be known in advance.
func ArchiveSpaceNeeded(archivePath, destDir, wantExt string) (int64, error) {
	type entry struct {
		name string
		size int64
	}
	var entries []entry
	reuse := true
	switch strings.ToLower(filepath.Ext(archivePath)) {
	case ".zip":
		r, err := zip.OpenReader(archivePath)
		if err != nil {
			return 0, fmt.Errorf("open zip: %w", err)
		}
		defer r.Close()
		for _, f := range r.File {
			if !f.FileInfo().IsDir() {
				entries = append(entries, entry{f.Name, int64(f.UncompressedSize64)})
			}
		}
	case ".7z":
		r, err := sevenzip.OpenReader(archivePath)
		if err != nil {
			return 0, fmt.Errorf("open 7z: %w", err)
		}
		defer r.Close()
		for _, f := range r.File {
			if !f.FileInfo().IsDir() {
				entries = append(entries, entry{f.Name, f.FileInfo().Size()})
			}
		}
	case ".rar":
		files, err := rardecode.List(archivePath)
		if err != nil {
			return 0, fmt.Errorf("open rar: %w", err)
		}
		for _, f := range files {
			if f.IsDir {
				continue
			}
			if f.UnKnownSize {
				return 0, fmt.Errorf("rar sem tamanho descompactado: %s", f.Name)
			}
			entries = append(entries, entry{f.Name, f.UnPackedSize})
		}
		reuse = false
	default:
		return 0, fmt.Errorf("unsupported archive format: %s", filepath.Ext(archivePath))
	}
	var need, largestPresent int64
	for _, e := range entries {
		if wantExt != "" && !strings.EqualFold(filepath.Ext(e.name), wantExt) {
			continue
		}
		outPath := filepath.Join(destDir, filepath.FromSlash(e.name))
		if st, err := os.Stat(outPath); err == nil && st.Mode().IsRegular() && st.Size() == e.size {
			if e.size > largestPresent {
				largestPresent = e.size
			}
			continue
		}
		need += e.size
	}
	if !reuse {
		need += largestPresent
	}
	return need, nil
}

// ExtractISO extracts the first .iso file found inside a .zip/.7z/.rar archive.
// tempRoot is typically GODSEND_HOME/Temp (caller passes filepath.Join(home, "Temp")).
func ExtractISO(archivePath, safeName, tempRoot string) (string, error) {
	return ExtractISOWithProgress(archivePath, safeName, tempRoot, nil)
}

// ExtractISOWithProgress uses the total of matching entries, excluding other files.
func ExtractISOWithProgress(archivePath, safeName, tempRoot string, callback func(ExtractionProgress)) (string, error) {
	return ExtractISOWithContext(context.Background(), archivePath, safeName, tempRoot, callback)
}

// ErrNoISOInArchive is returned by ExtractISOWithContext when the archive
// contains no .iso file (for example, a loose XEX folder rip or XBLA package).
var ErrNoISOInArchive = errors.New("no .iso found in archive")

// ExtractISOWithContext behaves like ExtractISOWithProgress and aborts
// cooperatively when ctx is cancelled.
func ExtractISOWithContext(ctx context.Context, archivePath, safeName, tempRoot string, callback func(ExtractionProgress)) (string, error) {
	dest := filepath.Join(tempRoot, safeName+"_extracted")
	progress := newArchiveProgressWithContext(ctx, callback)
	if err := extractArchiveFilter(archivePath, dest, ".iso", progress); err != nil {
		return "", err
	}
	iso := findFirstFileByExt(dest, ".iso")
	if iso == "" {
		return "", ErrNoISOInArchive
	}
	progress.markDone()
	return iso, nil
}

// findFirstFileByExt walks dir and returns the first file with the given extension.
func findFirstFileByExt(dir, ext string) string {
	var found string
	filepath.Walk(dir, func(p string, i os.FileInfo, e error) error {
		if e != nil || i.IsDir() {
			return nil
		}
		if strings.EqualFold(filepath.Ext(p), ext) {
			found = p
			return io.EOF
		}
		return nil
	})
	return found
}

// ── ZIP ──────────────────────────────────────────────────────────────────────

func extractZipFilter(src, destDir, wantExt string, progress *archiveProgress) error {
	r, err := zip.OpenReader(src)
	if err != nil {
		return fmt.Errorf("open zip: %w", err)
	}
	defer r.Close()
	var totalBytes int64
	for _, f := range r.File {
		if !f.FileInfo().IsDir() && (wantExt == "" || strings.EqualFold(filepath.Ext(f.Name), wantExt)) {
			totalBytes += int64(f.UncompressedSize64)
		}
	}
	progress.setTotalBytes(totalBytes)
	progress.report(true)
	for _, f := range r.File {
		if err := progress.cancelled(); err != nil {
			return err
		}
		if wantExt != "" && strings.ToLower(filepath.Ext(f.Name)) != wantExt {
			continue
		}
		if err := extractZipEntry(f, destDir, progress); err != nil {
			return err
		}
	}
	return nil
}

func extractZipEntry(f *zip.File, destDir string, progress *archiveProgress) error {
	outPath := filepath.Join(destDir, filepath.FromSlash(f.Name))
	if f.FileInfo().IsDir() {
		return os.MkdirAll(outPath, 0755)
	}
	rc, err := f.Open()
	if err != nil {
		return err
	}
	defer rc.Close()
	progress.startEntry(f.Name, int64(f.UncompressedSize64))
	return extractFileAtomically(outPath, int64(f.UncompressedSize64), f.CRC32, true, true, rc, progress)
}

// ── 7Z ───────────────────────────────────────────────────────────────────────

func extract7zFilter(src, destDir, wantExt string, progress *archiveProgress) error {
	r, err := sevenzip.OpenReader(src)
	if err != nil {
		return fmt.Errorf("open 7z: %w", err)
	}
	defer r.Close()
	var totalBytes int64
	for _, f := range r.File {
		if !f.FileInfo().IsDir() && (wantExt == "" || strings.EqualFold(filepath.Ext(f.Name), wantExt)) {
			totalBytes += f.FileInfo().Size()
		}
	}
	progress.setTotalBytes(totalBytes)
	progress.report(true)
	for _, f := range r.File {
		if err := progress.cancelled(); err != nil {
			return err
		}
		if wantExt != "" && strings.ToLower(filepath.Ext(f.Name)) != wantExt {
			continue
		}
		if err := extract7zEntry(f, destDir, progress); err != nil {
			return err
		}
	}
	return nil
}

func extract7zEntry(f *sevenzip.File, destDir string, progress *archiveProgress) error {
	outPath := filepath.Join(destDir, filepath.FromSlash(f.Name))
	if f.FileInfo().IsDir() {
		return os.MkdirAll(outPath, 0755)
	}
	rc, err := f.Open()
	if err != nil {
		return err
	}
	defer rc.Close()
	progress.startEntry(f.Name, f.FileInfo().Size())
	return extractFileAtomically(outPath, f.FileInfo().Size(), f.CRC32, true, true, rc, progress)
}

// ── RAR ──────────────────────────────────────────────────────────────────────

func extractRarFilter(src, destDir, wantExt string, progress *archiveProgress) error {
	r, err := rardecode.OpenReader(src)
	if err != nil {
		return fmt.Errorf("open rar: %w", err)
	}
	defer r.Close()
	progress.report(true)
	return drainRAR(r, destDir, wantExt, progress)
}

func drainRAR(r *rardecode.ReadCloser, destDir, wantExt string, progress *archiveProgress) error {
	for {
		if err := progress.cancelled(); err != nil {
			return err
		}
		progress.setOp("rar-next")
		h, err := r.Next()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		expected := h.UnPackedSize
		if h.UnKnownSize {
			expected = -1
		}
		if wantExt != "" && strings.ToLower(filepath.Ext(h.Name)) != wantExt {
			if !h.IsDir {
				progress.startEntry(h.Name, expected)
				progress.setOp("rar-skip")
			}
			continue
		}
		outPath := filepath.Join(destDir, filepath.FromSlash(h.Name))
		if h.IsDir {
			os.MkdirAll(outPath, 0755)
			continue
		}
		// RAR readers may need the current entry fully drained (especially solid
		// archives), so redo that entry atomically instead of size-skipping it.
		progress.startEntry(h.Name, expected)
		if err := extractFileAtomically(outPath, expected, 0, false, false, r, progress); err != nil {
			return err
		}
	}
}

// extractFileAtomically never exposes a truncated final file. Fully committed
// files are reused when a stage restarts; an interrupted .part is rewritten.
func extractFileAtomically(outPath string, expectedSize int64, expectedCRC uint32, verifyCRC, allowReuse bool, src io.Reader, progress *archiveProgress) error {
	if err := progress.cancelled(); err != nil {
		return err
	}
	progress.ensureEntryName(filepath.Base(outPath), expectedSize)
	if allowReuse && expectedSize >= 0 {
		if st, err := os.Stat(outPath); err == nil && st.Mode().IsRegular() && st.Size() == expectedSize {
			if !verifyCRC {
				progress.addBytes(expectedSize)
				progress.commitFile()
				return nil
			}
			f, openErr := os.Open(outPath)
			if openErr == nil {
				h := crc32.NewIEEE()
				_, hashErr := io.Copy(h, cancelReader{Reader: f, progress: progress, op: "crc-reuse"})
				closeErr := f.Close()
				if err := progress.cancelled(); err != nil {
					return err
				}
				if hashErr == nil && closeErr == nil && h.Sum32() == expectedCRC {
					progress.addBytes(expectedSize)
					progress.commitFile()
					return nil
				}
			}
		}
	}
	if err := progress.cancelled(); err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(outPath), 0755); err != nil {
		return err
	}
	partial := outPath + ".xbox-companion-part"
	_ = os.Remove(partial)
	out, err := os.OpenFile(partial, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
	if err != nil {
		return err
	}
	var crc hash32
	writer := io.Writer(out)
	if verifyCRC {
		crc = crc32.NewIEEE()
		writer = io.MultiWriter(out, crc)
	}
	writer = extractionProgressWriter{Writer: writer, progress: progress}
	written, copyErr := io.CopyBuffer(writer, cancelReader{Reader: src, progress: progress, op: "read"}, make([]byte, 1024*1024))
	if cancelErr := progress.cancelled(); cancelErr != nil || errors.Is(copyErr, context.Canceled) {
		_ = out.Close()
		_ = os.Remove(partial)
		if cancelErr != nil {
			return cancelErr
		}
		return copyErr
	}
	if copyErr != nil {
		_ = out.Close()
		return copyErr
	}
	progress.setOp("sync")
	syncErr := out.Sync()
	closeErr := out.Close()
	if cancelErr := progress.cancelled(); cancelErr != nil {
		_ = os.Remove(partial)
		return cancelErr
	}
	if syncErr != nil {
		return syncErr
	}
	if closeErr != nil {
		return closeErr
	}
	if expectedSize >= 0 && written != expectedSize {
		return fmt.Errorf("arquivo extraido incompleto: %s (%d/%d bytes)", filepath.Base(outPath), written, expectedSize)
	}
	if verifyCRC && crc.Sum32() != expectedCRC {
		return fmt.Errorf("CRC32 invalido ao extrair %s", filepath.Base(outPath))
	}
	progress.setOp("rename")
	if err := os.Remove(outPath); err != nil && !os.IsNotExist(err) {
		return err
	}
	if err := os.Rename(partial, outPath); err != nil {
		return err
	}
	progress.commitFile()
	return nil
}

type hash32 interface {
	io.Writer
	Sum32() uint32
}

// ══════════════════════════════════════════════════════════════════════════════
// Archive creation  (replaces: 7z a -t7z -mx0 / -mx=1 …)
// ══════════════════════════════════════════════════════════════════════════════

// createZipFromDir archives all files under dir into a ZIP file at outPath.
// Files are stored without compression (zip.Store), matching the old -mx0 flag.
// The archive is readable by Aurora/FSD's ZipFile API on the Xbox 360.
func CreateZipFromDir(dir, outPath string) error {
	f, err := os.Create(outPath)
	if err != nil {
		return err
	}
	defer f.Close()
	w := zip.NewWriter(f)
	defer w.Close()

	// Another disc of the same title nested in the game folder, and the Content tree beside its
	// default.xex, are not part of the game (utils.NonGameFolders).
	nestedDiscs := NonGameFolders(dir)
	return filepath.Walk(dir, func(path string, info os.FileInfo, err error) error {
		if err == nil && info.IsDir() && WithinAnyDir(path, nestedDiscs) {
			return filepath.SkipDir
		}
		if err != nil || info.IsDir() {
			return err
		}
		rel, err := filepath.Rel(dir, path)
		if err != nil {
			return err
		}
		fh, err := zip.FileInfoHeader(info)
		if err != nil {
			return err
		}
		fh.Name = filepath.ToSlash(rel)
		fh.Method = zip.Store
		fw, err := w.CreateHeader(fh)
		if err != nil {
			return err
		}
		src, err := os.Open(path)
		if err != nil {
			return err
		}
		defer src.Close()
		_, err = io.Copy(fw, src)
		return err
	})
}

// ══════════════════════════════════════════════════════════════════════════════
// Disc-info probe  (lightweight — no conversion, just reads XEX metadata)
// ══════════════════════════════════════════════════════════════════════════════

// ProbeISODiscInfo opens an ISO, reads the XDVDFS, and returns TitleExecInfo
// from the game executable. No output files are written.
func ProbeISODiscInfo(isoPath string) (*TitleExecInfo, error) {
	f, err := os.Open(isoPath)
	if err != nil {
		return nil, fmt.Errorf("probeDiscInfo: open: %w", err)
	}
	defer f.Close()
	partOff, err := detectXGDPartition(f)
	if err != nil {
		return nil, fmt.Errorf("probeDiscInfo: %w", err)
	}
	rootSector, rootSize, err := readXDVDFSVolDesc(f, partOff)
	if err != nil {
		return nil, fmt.Errorf("probeDiscInfo: volDesc: %w", err)
	}
	return extractExecInfo(f, partOff, rootSector, rootSize)
}

// ISOInstallLayout describes installable STFS content embedded in a disc ISO.
// It is intentionally independent of a title-name compatibility table.
type ISOInstallLayout struct {
	HasInstallableContent bool
	ContentTitleID        uint32
	ContentType           string
}

// ProbeISOInstallLayout inspects the real XDVDFS directory tree. Content discs
// are identified by files below Content/0000000000000000/<TitleID>/00000002
// (or the FFFFFFFF layout used by several retail installer discs).
func ProbeISOInstallLayout(isoPath string, info *TitleExecInfo) (*ISOInstallLayout, error) {
	if info == nil {
		var err error
		info, err = ProbeISODiscInfo(isoPath)
		if err != nil && !errors.Is(err, ErrNoExecutable) {
			return nil, err
		}
		if info == nil {
			info = &TitleExecInfo{}
		}
	}
	f, err := os.Open(isoPath)
	if err != nil {
		return nil, fmt.Errorf("probeInstallLayout: open: %w", err)
	}
	defer f.Close()
	partOff, err := detectXGDPartition(f)
	if err != nil {
		return nil, fmt.Errorf("probeInstallLayout: %w", err)
	}
	rootSector, rootSize, err := readXDVDFSVolDesc(f, partOff)
	if err != nil {
		return nil, fmt.Errorf("probeInstallLayout: volDesc: %w", err)
	}
	layout := &ISOInstallLayout{}
	cSec, cSz, ok := findInDir(f, partOff, rootSector, rootSize, "content")
	if !ok {
		return layout, nil
	}
	zSec, zSz, ok := findInDir(f, partOff, cSec, cSz, "0000000000000000")
	if !ok {
		return layout, nil
	}

	type extent struct{ sector, size uint32 }
	var hasRegularFile func(extent, map[extent]bool) bool
	hasRegularFile = func(dir extent, visited map[extent]bool) bool {
		if visited[dir] {
			return false
		}
		visited[dir] = true
		for _, entry := range readXDVDFSDirTable(f, partOff, dir.sector, dir.size) {
			if !entry.isDir() && entry.size > 0 {
				return true
			}
			if entry.isDir() && hasRegularFile(extent{entry.sector, entry.size}, visited) {
				return true
			}
		}
		return false
	}

	for _, titleDir := range readXDVDFSDirTable(f, partOff, zSec, zSz) {
		if !titleDir.isDir() {
			continue
		}
		for _, typeDir := range readXDVDFSDirTable(f, partOff, titleDir.sector, titleDir.size) {
			if !typeDir.isDir() || (!strings.EqualFold(typeDir.name, "00000002") && !strings.EqualFold(typeDir.name, "FFFFFFFF")) {
				continue
			}
			if !hasRegularFile(extent{typeDir.sector, typeDir.size}, make(map[extent]bool)) {
				continue
			}
			layout.HasInstallableContent = true
			layout.ContentType = strings.ToUpper(typeDir.name)
			if parsed, parseErr := strconv.ParseUint(titleDir.name, 16, 32); parseErr == nil && uint32(parsed) != 0xFFED2000 {
				layout.ContentTitleID = uint32(parsed)
			}
			if packageTitleID, probeErr := ProbeContentPackageTitleID(isoPath, info); probeErr == nil && packageTitleID != 0 {
				layout.ContentTitleID = packageTitleID
			}
			if layout.ContentTitleID == 0 && info != nil && info.TitleID != 0 && info.TitleID != 0xFFED2000 {
				layout.ContentTitleID = info.TitleID
			}
			return layout, nil
		}
	}
	return layout, nil
}

// ══════════════════════════════════════════════════════════════════════════════
// Content-disc extraction  (Disc 2+ DLC/bonus content from XDVDFS)
// ══════════════════════════════════════════════════════════════════════════════

// extractXDVDFSContentToDir extracts the secondary-disc content files from an
// ISO image into destDir (flat — no enclosing subfolder).
//
// It navigates: content/0000000000000000/{TitleID|FFED2000}/{00000002|first-dir}/
// and copies every file recursively into destDir.
func ExtractXDVDFSContentToDir(isoPath, destDir string, info *TitleExecInfo) error {
	return ExtractXDVDFSContentToDirWithContext(context.Background(), isoPath, destDir, info)
}

// ExtractXDVDFSContentToDirWithContext behaves like ExtractXDVDFSContentToDir
// and aborts cooperatively when ctx is cancelled.
func ExtractXDVDFSContentToDirWithContext(ctx context.Context, isoPath, destDir string, info *TitleExecInfo) error {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	f, err := os.Open(isoPath)
	if err != nil {
		return fmt.Errorf("contentExtract: open: %w", err)
	}
	defer f.Close()

	partOff, err := detectXGDPartition(f)
	if err != nil {
		return fmt.Errorf("contentExtract: partition: %w", err)
	}
	rootSector, rootSize, err := readXDVDFSVolDesc(f, partOff)
	if err != nil {
		return fmt.Errorf("contentExtract: volDesc: %w", err)
	}

	dSec, dSz, err := locateXDVDFSContentDir(f, partOff, rootSector, rootSize, info)
	if err != nil {
		return err
	}
	return xdvdfsExtractRecursive(ctx, f, partOff, dSec, dSz, destDir)
}

// locateXDVDFSContentDir is the one navigation of the content extraction:
// content/0000000000000000/{TitleID|FFED2000|first dir}/{00000002|first dir}/.
// ProbeISOContentSource calls it too, so the early check in the pipeline can never
// refuse a disc the extraction would install.
func locateXDVDFSContentDir(f *os.File, partOff uint64, rootSector, rootSize uint32, info *TitleExecInfo) (uint32, uint32, error) {
	// Navigate content/0000000000000000/
	cSec, cSz, ok := findInDir(f, partOff, rootSector, rootSize, "content")
	if !ok {
		return 0, 0, fmt.Errorf("contentExtract: no content/ dir in ISO")
	}
	zSec, zSz, ok := findInDir(f, partOff, cSec, cSz, "0000000000000000")
	if !ok {
		return 0, 0, fmt.Errorf("contentExtract: no content/0000000000000000/ in ISO")
	}

	// Find TitleID subfolder; fall back to FFED2000 or first dir found.
	var tSec, tSz uint32
	ok = false
	if info != nil && info.TitleID != 0 {
		titleIDStr := fmt.Sprintf("%08X", info.TitleID)
		tSec, tSz, ok = findInDir(f, partOff, zSec, zSz, titleIDStr)
	}
	if !ok {
		if sec, sz, ok2 := findInDir(f, partOff, zSec, zSz, "FFED2000"); ok2 {
			tSec, tSz = sec, sz
		} else {
			for _, e := range readXDVDFSDirTable(f, partOff, zSec, zSz) {
				if e.isDir() {
					tSec, tSz = e.sector, e.size
					ok = true
					break
				}
			}
			if !ok {
				return 0, 0, fmt.Errorf("contentExtract: no TitleID subfolder in content/0000000000000000/")
			}
		}
	}

	// Find 00000002 subfolder (standard secondary-disc content code); fall back to first dir.
	dSec, dSz, ok := findInDir(f, partOff, tSec, tSz, "00000002")
	if !ok {
		for _, e := range readXDVDFSDirTable(f, partOff, tSec, tSz) {
			if e.isDir() {
				dSec, dSz = e.sector, e.size
				ok = true
				break
			}
		}
		if !ok {
			return 0, 0, fmt.Errorf("contentExtract: no 00000002 subfolder found")
		}
	}
	return dSec, dSz, nil
}

// ProbeISOContentSource reports, without writing anything, whether the content
// extraction would find its tree in this ISO. When it would not, the error is the
// one the extraction would return plus the entries of the ISO root, so a disc the
// compatibility table calls an install disc fails with what the disc really holds
// ([[pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console-reincidencia_2026-10-15T15-40]], T3).
func ProbeISOContentSource(isoPath string, info *TitleExecInfo) error {
	f, err := os.Open(isoPath)
	if err != nil {
		return fmt.Errorf("contentExtract: open: %w", err)
	}
	defer f.Close()
	partOff, err := detectXGDPartition(f)
	if err != nil {
		return fmt.Errorf("contentExtract: partition: %w", err)
	}
	rootSector, rootSize, err := readXDVDFSVolDesc(f, partOff)
	if err != nil {
		return fmt.Errorf("contentExtract: volDesc: %w", err)
	}
	if _, _, err := locateXDVDFSContentDir(f, partOff, rootSector, rootSize, info); err != nil {
		return fmt.Errorf("%w; raiz da ISO: %s", err, describeXDVDFSDir(readXDVDFSDirTable(f, partOff, rootSector, rootSize)))
	}
	return nil
}

// describeXDVDFSDir lists a directory for an error message: folders end in "/",
// files carry their size (a zero-byte file first in the root is what once made
// the reader see an empty disc).
func describeXDVDFSDir(entries []xdvdfsDirEntry) string {
	const maxListed = 40
	if len(entries) == 0 {
		return "(vazia)"
	}
	parts := make([]string, 0, maxListed+1)
	for i, e := range entries {
		if i == maxListed {
			parts = append(parts, fmt.Sprintf("... +%d", len(entries)-maxListed))
			break
		}
		if e.isDir() {
			parts = append(parts, e.name+"/")
		} else {
			parts = append(parts, fmt.Sprintf("%s (%d B)", e.name, e.size))
		}
	}
	return strings.Join(parts, ", ")
}

// ProbeContentPackageTitleID opens an ISO and reads the real Title ID from the
// first STFS/CON content package in the content directory.
//
// Many publishers (e.g. 2K Games) ship Add-On Content Discs whose default.xex
// carries a generic placeholder Title ID such as 0xFFED2000 rather than the
// parent game's real Title ID. The individual content packages (CON/LIVE/PIRS
// STFS files) embedded in content/0000000000000000/…/00000002/ always contain
// the correct Title ID at STFS header offset 0x0360. This function reads that
// value so the server can install to the right folder on the Xbox.
//
// Returns (0, nil) when no valid STFS package with a non-placeholder Title ID
// is found (caller should fall back to game-name heuristics or warn).
func ProbeContentPackageTitleID(isoPath string, info *TitleExecInfo) (uint32, error) {
	f, err := os.Open(isoPath)
	if err != nil {
		return 0, fmt.Errorf("probeContentTitleID: open: %w", err)
	}
	defer f.Close()

	partOff, err := detectXGDPartition(f)
	if err != nil {
		return 0, fmt.Errorf("probeContentTitleID: %w", err)
	}
	rootSector, rootSize, err := readXDVDFSVolDesc(f, partOff)
	if err != nil {
		return 0, fmt.Errorf("probeContentTitleID: volDesc: %w", err)
	}

	// Navigate content/0000000000000000/
	cSec, cSz, ok := findInDir(f, partOff, rootSector, rootSize, "content")
	if !ok {
		return 0, nil
	}
	zSec, zSz, ok := findInDir(f, partOff, cSec, cSz, "0000000000000000")
	if !ok {
		return 0, nil
	}

	// Find TitleID subfolder (same fallback logic as ExtractXDVDFSContentToDir).
	var tSec, tSz uint32
	ok = false
	if info != nil && info.TitleID != 0 {
		titleIDStr := fmt.Sprintf("%08X", info.TitleID)
		tSec, tSz, ok = findInDir(f, partOff, zSec, zSz, titleIDStr)
	}
	if !ok {
		if sec, sz, ok2 := findInDir(f, partOff, zSec, zSz, "FFED2000"); ok2 {
			tSec, tSz = sec, sz
		} else {
			for _, e := range readXDVDFSDirTable(f, partOff, zSec, zSz) {
				if e.isDir() {
					tSec, tSz = e.sector, e.size
					ok = true
					break
				}
			}
			if !ok {
				return 0, nil
			}
		}
	}

	// Find 00000002 subfolder (standard secondary-disc content type code).
	dSec, dSz, ok := findInDir(f, partOff, tSec, tSz, "00000002")
	if !ok {
		for _, e := range readXDVDFSDirTable(f, partOff, tSec, tSz) {
			if e.isDir() {
				dSec, dSz = e.sector, e.size
				ok = true
				break
			}
		}
		if !ok {
			return 0, nil
		}
	}

	// Read the first 0x0364 bytes of each file in the directory and look for an
	// STFS magic (CON /LIVE/PIRS) followed by a non-placeholder Title ID at 0x0360.
	const stfsHeaderSize = 0x0364
	for _, e := range readXDVDFSDirTable(f, partOff, dSec, dSz) {
		if e.isDir() || e.size < stfsHeaderSize {
			continue
		}
		data, err := readISOSlice(f, partOff, e.sector, e.size, stfsHeaderSize)
		if err != nil || len(data) < stfsHeaderSize {
			continue
		}
		magic := string(data[:4])
		if magic != "CON " && magic != "LIVE" && magic != "PIRS" {
			continue
		}
		tid := binary.BigEndian.Uint32(data[0x0360:])
		if tid != 0 && tid != 0xFFED2000 {
			return tid, nil
		}
	}
	return 0, nil
}

// findXEXRootDirRecursive returns the XDVDFS directory (sector/size) that contains
// default.xex or default.xbe, searching subdirectories depth-first.
func findXEXRootDirRecursive(f *os.File, partOff uint64, dirSec, dirSz uint32) (uint32, uint32, bool) {
	entries := readXDVDFSDirTable(f, partOff, dirSec, dirSz)
	for _, e := range entries {
		if e.isDir() {
			continue
		}
		ln := strings.ToLower(e.name)
		if ln == "default.xex" || ln == "default.xbe" {
			return dirSec, dirSz, true
		}
	}
	for _, e := range entries {
		if !e.isDir() {
			continue
		}
		if ds, dz, ok := findXEXRootDirRecursive(f, partOff, e.sector, e.size); ok {
			return ds, dz, true
		}
	}
	return 0, 0, false
}

// ExtractXEXFolderFromISO extracts the XDVDFS directory tree that contains default.xex
// (Xbox 360) or default.xbe (Original Xbox) into destDir — equivalent to a loose XEX
// folder layout for FTP/HTTP install.
func ExtractXEXFolderFromISO(isoPath, destDir string) error {
	return ExtractXEXFolderFromISOWithContext(context.Background(), isoPath, destDir)
}

// ExtractXEXFolderFromISOWithContext behaves like ExtractXEXFolderFromISO and
// aborts cooperatively when ctx is cancelled.
func ExtractXEXFolderFromISOWithContext(ctx context.Context, isoPath, destDir string) error {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	f, err := os.Open(isoPath)
	if err != nil {
		return fmt.Errorf("xexFromISO: open: %w", err)
	}
	defer f.Close()
	partOff, err := detectXGDPartition(f)
	if err != nil {
		return fmt.Errorf("xexFromISO: partition: %w", err)
	}
	rootSector, rootSize, err := readXDVDFSVolDesc(f, partOff)
	if err != nil {
		return fmt.Errorf("xexFromISO: volDesc: %w", err)
	}
	xSec, xSz, ok := findXEXRootDirRecursive(f, partOff, rootSector, rootSize)
	if !ok {
		return fmt.Errorf("xexFromISO: no default.xex or default.xbe in ISO")
	}
	if err := os.MkdirAll(destDir, 0755); err != nil {
		return err
	}
	return xdvdfsExtractRecursive(ctx, f, partOff, xSec, xSz, destDir)
}

// xdvdfsExtractRecursive recursively copies an XDVDFS directory tree into destDir.
func xdvdfsExtractRecursive(ctx context.Context, f *os.File, partOff uint64, sector, size uint32, destDir string) error {
	if ctx == nil {
		ctx = context.Background()
	}
	for _, e := range readXDVDFSDirTable(f, partOff, sector, size) {
		if err := ctx.Err(); err != nil {
			return err
		}
		dest := filepath.Join(destDir, e.name)
		if e.isDir() {
			if err := os.MkdirAll(dest, 0755); err != nil {
				return err
			}
			if err := xdvdfsExtractRecursive(ctx, f, partOff, e.sector, e.size, dest); err != nil {
				return err
			}
		} else {
			if err := xdvdfsExtractFile(ctx, f, partOff, e.sector, e.size, dest); err != nil {
				return err
			}
		}
	}
	return nil
}

// xdvdfsExtractFile copies a single XDVDFS file to a local path.
func xdvdfsExtractFile(ctx context.Context, f *os.File, partOff uint64, sector, size uint32, destPath string) error {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	off := int64(partOff) + int64(sector)*xdvdfsSectorSz
	if xdvdfsExtractedFileMatches(f, off, int64(size), destPath) {
		return nil
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	partial := destPath + ".xbox-companion-part"
	_ = os.Remove(partial)
	out, err := os.OpenFile(partial, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
	if err != nil {
		return err
	}
	remaining := int64(size)
	buf := make([]byte, 256*1024)
	for remaining > 0 {
		if err := ctx.Err(); err != nil {
			_ = out.Close()
			_ = os.Remove(partial)
			return err
		}
		toRead := int64(len(buf))
		if toRead > remaining {
			toRead = remaining
		}
		n, readErr := f.ReadAt(buf[:toRead], off)
		if n > 0 {
			if _, werr := out.Write(buf[:n]); werr != nil {
				_ = out.Close()
				return werr
			}
		}
		if readErr != nil && readErr != io.EOF {
			_ = out.Close()
			return readErr
		}
		if n == 0 {
			break
		}
		off += int64(n)
		remaining -= int64(n)
	}
	if err := ctx.Err(); err != nil {
		_ = out.Close()
		_ = os.Remove(partial)
		return err
	}
	if remaining != 0 {
		_ = out.Close()
		return fmt.Errorf("xex/content incompleto: %s (%d bytes restantes)", filepath.Base(destPath), remaining)
	}
	if err := out.Sync(); err != nil {
		_ = out.Close()
		return err
	}
	if err := out.Close(); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		_ = os.Remove(partial)
		return err
	}
	if err := os.Remove(destPath); err != nil && !os.IsNotExist(err) {
		return err
	}
	return os.Rename(partial, destPath)
}

func xdvdfsExtractedFileMatches(source *os.File, sourceOffset, size int64, destPath string) bool {
	st, err := os.Stat(destPath)
	if err != nil || !st.Mode().IsRegular() || st.Size() != size {
		return false
	}
	dest, err := os.Open(destPath)
	if err != nil {
		return false
	}
	defer dest.Close()
	sourceHash := sha1.New()
	if _, err := io.Copy(sourceHash, io.NewSectionReader(source, sourceOffset, size)); err != nil {
		return false
	}
	destHash := sha1.New()
	if _, err := io.Copy(destHash, dest); err != nil {
		return false
	}
	return bytes.Equal(sourceHash.Sum(nil), destHash.Sum(nil))
}

// CompressROMFile packages a single ROM file into a deflated ZIP archive.
// Equivalent to the old: 7z a -mx=1 -mmt=on destArchive romFile
func CompressROMFile(romFile, destArchive string) error {
	f, err := os.Create(destArchive)
	if err != nil {
		return err
	}
	defer f.Close()
	w := zip.NewWriter(f)
	defer w.Close()

	info, err := os.Stat(romFile)
	if err != nil {
		return err
	}
	fh, err := zip.FileInfoHeader(info)
	if err != nil {
		return err
	}
	fh.Name = filepath.Base(romFile)
	fh.Method = zip.Deflate
	fw, err := w.CreateHeader(fh)
	if err != nil {
		return err
	}
	src, err := os.Open(romFile)
	if err != nil {
		return err
	}
	defer src.Close()
	_, err = io.Copy(fw, src)
	return err
}
