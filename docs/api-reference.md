# Backend HTTP API

The backend listens on port `8080` by default (configurable via Electron `Backend server port` or `GODSEND_PORT`). Endpoints used by the Lua script:

| Method | Path | Description |
|--------|------|-------------|
| GET | `/browse?platform=<p>` | Game list (pipe-separated); `platform` includes `xbox360`, `xbox`, `xbla`, `digital`, `dlc`, `xblig`, `games`, `local`, `rom_<sysid>`. Optional `source=huggingface\|ia\|minerva` limits the list to one catalog; without it (or with `source=unified`) the catalogs are merged in `priority` order (default `huggingface,ia,minerva`). The merge lists each title once, owned by the first provider that has it, and among that provider's variants shows the one a region-less request resolves to (an English/Portuguese release over a single-country one), so the name listed is the release `/trigger` downloads. |
| GET | `/browse/releases?platform=<p>` | Multi-disc releases of that platform's catalog, as JSON: `release_title`, the `discs` that belong to it (ONE dump per disc number, chosen relative to the first disc listed — the one the view triggers first; each disc may carry `alternates`, the other dumps of the same disc number that the queue does NOT fetch), `disc_count`, `missing_discs` and a ready-made `warning`. Grouping comes from the same code `/trigger` uses to enqueue companion discs, so the browse view never lists a disc the queue would not fetch. Names absent from the response are one-disc games. |
| GET | `/status?game=<name>` | Poll job state: `Idle`, `Processing`, `Ready`, `Error`, `Missing` |
| GET | `/queue` | List all active and completed jobs; jobs left unfinished by a previous session are restored here at startup from `pending_queue/` |
| GET | `/trigger?game=<name>&platform=<p>` | Start processing a game (Aurora uses GET). When the title is one disc of a multi-disc release, the companion discs of the same release title in the active catalog are enqueued too, on every source path (`unified`, `huggingface`, `ia`, `minerva`, local Transfer ISO). Requeueing a disc that is already queued replaces the older launch instead of duplicating it. |
| GET | `/register?game=<name>&ip=<xbox-ip>&drive=...&platform=...` | Register the console IP and drive for FTP transfer |
| GET | `/files/<name>/...` | Serve finished GOD/archive files to the Xbox over HTTP |
| GET/POST | `/queue/remove?game=<name>` | Remove one job (`game` omitted clears all); Aurora uses GET. Also drops the job's `pending_queue/` record, so it is not resumed on the next launch |
| GET | `/cache-status` | Per-platform cache build state and counts |
| GET | `/cache-refresh?platform=<p>` | Trigger cache rebuild (`all`, an IA platform, or `rom_<sysid>`); Electron uses GET |
| GET | `/disc-info` | Probe a local ISO in the Transfer folder for disc compatibility metadata (used by the multi-disc install picker) |
| GET | `/data/status` | Returns `active_jobs`, `pending_ftp_jobs`, `local_data_mb` — used by Electron clear-data UI |
| GET | `/data/clear` | Cancels all jobs and pending FTP transfers, wipes `Ready/` and `Temp/` |
| GET | `/config` | Returns server-side config (`default_drive`, `custom_god_path`, `custom_xex_path`, and the resolved `temp_dir` / `torrent_temp_dir` the backend is actually using) |
| GET | `/content/discover?titleId=<id>` | Combined DLC discovery: scans installed DLC on the Xbox plus Minerva / Internet Archive candidates for the title |
| GET | `/content/tu?titleId=<id>` | List Title Updates from XboxUnity for the title; merges with installed TUs |
| GET | `/content/installed?titleId=<id>` | List only the DLC / TU already installed on the Xbox for the title |
| GET | `/content/sources?titleId=<id>` | Available download sources (Minerva, Internet Archive, XboxUnity) for a content item |
| POST | `/content/queue` | Queue a DLC / TU download + FTP install; supports Minerva torrent and direct-URL paths |
| POST | `/content/set-active` | Activate / deactivate an installed Title Update via FTP rename (auto-disables sibling TUs in the same folder) |
| GET | `/saves/discover?titleId=<id>` | List Xbox profiles (XUID, gamertag) with saves for a title; `titleId` optional |
| GET | `/saves/list?titleId=<id>&profileId=<xuid>` | List individual save files for a profile + title |
| POST | `/saves/download` | Download save files (or entire profile package) to the local backup folder |
| POST | `/saves/delete` | Delete a save folder on the Xbox |
| POST | `/saves/copy` | Copy saves between profiles or drives |
| POST | `/saves/backup-all` | Bulk-pull every profile package and per-game save for every profile on the connected Xbox into the local backup folder |
| GET | `/saves/keyvault-status` | Report whether a usable KeyVault is present (needed to re-sign profile saves for cross-profile copy) |
| POST | `/tools/probe-iso` | Probe ISO disc metadata (title ID, media ID, disc number) without converting |
| POST | `/tools/iso2god` | Convert a local ISO file to Games on Demand format |
| POST | `/tools/iso2xex` | Convert a local ISO file to XEX folder format |
| GET | `/tools/windows-usb-drives` | Enumerate safe external Windows USB drives natively via Win32 `kernel32.dll` IOCTLs (zero PowerShell) |
| POST | `/tools/windows-usb-eject` | Flush, dismount, and safely eject a Windows USB flash drive or external UASP HDD via Win32 PnP (`CM_Request_Device_EjectW`) with unmount verification |
| POST | `/tools/windows-usb-flush` | Flush FAT32 volume/directory buffers via Win32 `FlushFileBuffers` (`FILE_FLAG_BACKUP_SEMANTICS` without admin) |
| POST | `/tools/windows-usb-verify` | Clear DOS `+H/+S/+R` attributes, flush buffers, and physically read back expected files via `CreateFileW(FILE_FLAG_NO_BUFFERING)` + 4 KiB sector-aligned buffer, returning SHA-256 verification and volume free/total bytes |
| POST | `/rxea/decode` | Decode an Aurora RXEA `.asset` file to PNG images (returns JSON with slot→PNG data) |
| POST | `/rxea/encode?slot=N` | Encode a PNG/JPEG/image into an RXEA `.asset` file (returns raw RXEA bytes) |
| POST | `/rxea/encode-multi` | Encode multiple slot images into a single RXEA `.asset` file in one call |
| GET | `/ftp/ping` | Test FTP connectivity to the Xbox |
| GET | `/ftp/test` | Verbose FTP connection test with detailed diagnostics |
| POST | `/ftp/list` | List directory contents on the Xbox via FTP |
| POST | `/ftp/mkdir` | Create a directory on the Xbox via FTP |
| POST | `/ftp/delete` | Delete a file or directory on the Xbox via FTP |
| POST | `/ftp/rename` | Rename/move a file or directory on the Xbox via FTP |
| POST | `/ftp/size` | Get file size on the Xbox via FTP |
| POST | `/ftp/download-file` | Download a file from the Xbox via FTP |
| POST | `/ftp/upload-file` | Upload a single file to the Xbox via FTP |
| GET | `/ftp/drives` | List Xbox drives (filters to valid `Hdd\d*`/`Usb\d+` patterns) |
| POST | `/ftp/batch` | Execute multiple FTP operations over a single connection (list, size, download, upload, ensure_dir, remove, cd, pwd). Optional `lock_wait_ms` bounds how long the call waits for the per-IP FTP lock; if not acquired, responds `{ok:false, busy:true}` so callers can fall back to cached data. Downloads and uploads compare the byte count with the size on the console: a cut file returns `ok:false`, and `download` keeps the previous local file |
| POST | `/ftp/upload` | Queue a tracked async FTP upload job with progress reporting |
| POST | `/ftp/copy` | Queue a tracked async FTP copy job (download + re-upload) |
| POST | `/ftp/move-game` | Queue a tracked async game drive move (rename or download-reupload-delete) |
| POST | `/ftp/upload-scripts` | Queue a tracked async Aurora scripts upload |
| GET | `/ftp/jobs` | List all active and completed FTP Manager jobs |
| POST | `/ftp/jobs/remove` | Remove an FTP Manager job from the list |

## Runtime folders

The backend creates these under its working directory (or `GODSEND_HOME` if set):

| Folder | Purpose |
|--------|---------|
| `Transfer/` | Drop ISOs here for local-library installs (used instead of downloading from IA) |
| `Ready/` | Staging area for GOD/archive files pending FTP transfer; also used by `pending_ftp/` job tracking |
| `Temp/` | Working directory for FTP staging and save keyvault pulls. Per-game download/extract/ISO→GOD scratch also defaults here, but on Windows auto-relocates to the roomiest fixed NTFS/exFAT drive's `godsend-temp\proc` (see `GODSEND_TORRENT_TEMP`) |
| `Temp/torrent-dl/` | Fallback aria2c torrent download staging (`gd-dl-*` folders); on Windows the default is the roomiest fixed NTFS/exFAT drive's `godsend-temp\torrent-dl`. Override with `GODSEND_TORRENT_TEMP` |
| `pending_ftp/` | One JSON per game transfer waiting on the console's FTP server; resumed at startup |
| `pending_queue/` | One JSON per queued download (destination, install type, provider priority, partial-file path and its source URL). Written when a job is queued, updated on each state change, deleted when the game is delivered or removed. Restores the queue after the app is closed mid-download, and keeps that job's partial file out of the startup scratch cleanup |
| `cache/` | Cached Internet Archive game metadata (avoids re-fetching on each launch) |
| `Saves/` | Local backup of Xbox profiles and save files; layout `<gamertag> (<XUID>)/<gameName> - <titleID>/<files>`, profile STFS at `<gamertag> (<XUID>)/Profile/<XUID>` |

## Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `GODSEND_HOME` | binary directory | Root path for Transfer/Ready/Temp/cache |
| `GODSEND_TORRENT_TEMP` | roomiest fixed NTFS/exFAT drive (Windows), else `$GODSEND_HOME/Temp/torrent-dl` | aria2c Minerva torrent download staging (`.torrent` scratch + `gd-dl-*` folders) |
| `GODSEND_TRANSFER` | `$GODSEND_HOME/Transfer` | Override Transfer folder path independently |
| `GODSEND_IA_COOKIE` | — | `logged-in-user=…; logged-in-sig=…` session cookie for IA auth. Optional: without it the backend logs in by itself with the shared account. If archive.org answers 401/403 to it, it is dropped for that run and the shared account is used (the saved value is not erased) |
| `GODSEND_IA_AUTHORIZATION` | — | Bearer token as an alternative to cookie auth. Same fallback to the shared account on 401/403 |
| `GODSEND_IA_MAX_CONNECTIONS` | `16` | Max concurrent HTTP range requests per large IA / EdgeEmu download (1–32). Optional. |
| `GODSEND_IA_CONCURRENCY` | — | Legacy alias for `GODSEND_IA_MAX_CONNECTIONS` (same clamp 1–32). |
| `GODSEND_PORT` | `8080` | Backend listen port |
| `GODSEND_FTP_USER` | — | FTP username for the Xbox (default `xboxftp`) |
| `GODSEND_FTP_PASS` | — | FTP password for the Xbox (default `xboxftp`) |
| `GODSEND_ROM_PATH` | `Emulators\RetroArch\roms` | Drive-relative ROM install path |
| `GODSEND_DEFAULT_DRIVE` | — | Default Xbox destination drive (e.g. `Hdd1:`); when set, Aurora skips the drive picker |
| `GODSEND_ARIA2_LISTEN_PORT` | — | Override BitTorrent listen port used by aria2c (Minerva downloads) |
| `GODSEND_ARIA2_DHT_PORT` | — | Override DHT listen port used by aria2c |
