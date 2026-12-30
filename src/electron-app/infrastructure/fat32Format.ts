/**
 * Cross-platform FAT32 formatting (including drives > 32 GB).
 *
 * - Windows: Ridgecrop fat32format.exe (bundled next to the app)
 * - macOS:   diskutil + newfs_msdos
 * - Linux:   umount + mkfs.vfat
 */

import fs from "fs";
import os from "os";
import path from "path";
import { spawn } from "child_process";
import { getBundledRoot, getRepoRoot } from "./fileSystem";
import { appendAppEvent } from "./serverLog";
import {
  isResolvedSystemExe,
  powerShellExe,
  powerShellMissingMessage,
} from "./windowsSystemExecutables";

export interface FormatProgress {
  status: string;
  percent: number;
}

export type FormatProgressCallback = (p: FormatProgress) => void;

export interface FormatVolumeResult {
  /** Windows only: size of the partition the elevated script handed back after its layout check. */
  partitionBytes?: number;
}

/**
 * Size of the partition the elevated script handed back, from the "Particao final: <bytes> bytes"
 * line it logs after checking the layout. Recreating the partition table changes that size (GPT
 * to MBR, the 2 TiB MBR ceiling, a second partition absorbed), so it, and not the size measured
 * before formatting, is what the device coming back has to match.
 */
export function readFormattedPartitionBytes(log: string): number | undefined {
  const matches = [...String(log || "").matchAll(/^\uFEFF?Particao final: (\d+) bytes\s*$/gm)];
  const bytes = matches.length > 0 ? Number(matches[matches.length - 1][1]) : NaN;
  return Number.isSafeInteger(bytes) && bytes > 0 ? bytes : undefined;
}

/**
 * Extracts the recovery summary line when diskpart initially rejected `select disk N`
 * and succeeded on the single guarded retry after `rescan`.
 */
export function readDiskpartRescanRecovery(log: string): string | undefined {
  const matches = [...String(log || "").matchAll(/^\uFEFF?(Diskpart recuperado apos rescan no disco \d+\..*)$/gm)];
  return matches.length > 0 ? matches[matches.length - 1][1].trim() : undefined;
}

/**
 * Extracts the line logged when the partition of the drive letter (or of the disk just formatted) only
 * showed up after the Windows storage cache was refreshed: the one proof that a stale cache was what
 * blocked the preparation.
 */
export function readStorageCacheRecovery(log: string): string | undefined {
  const match = String(log || "").match(
    /^\uFEFF?(Particao (?:da unidade [A-Z]:|do disco \d+) encontrada so depois de atualizar o cache.*)$/m,
  );
  return match ? match[1].trim() : undefined;
}

export interface WindowsFormatGuard {
  expectedVolumeGuid: string;
  expectedVolumeBytes: number;
}

export function validateWindowsFormatGuard(guard?: WindowsFormatGuard): WindowsFormatGuard {
  const expectedVolumeGuid = String(guard?.expectedVolumeGuid || "").trim();
  const expectedVolumeBytes = Number(guard?.expectedVolumeBytes || 0);
  if (!/^\\\\\?\\Volume\{[0-9a-f-]+\}\\?$/i.test(expectedVolumeGuid)) {
    throw new Error(
      "A identidade estável do volume não está disponível. Atualize a lista antes de formatar.",
    );
  }
  if (!Number.isSafeInteger(expectedVolumeBytes) || expectedVolumeBytes < 1024 ** 3) {
    throw new Error("A capacidade esperada do volume é inválida; a formatação foi bloqueada.");
  }
  return { expectedVolumeGuid, expectedVolumeBytes };
}

/**
 * PowerShell shared by the two elevated scripts that touch a disk: the FAT32 one below and the NTFS one
 * in ntfsXboxFormat.ts. The host script has to define `$log`, `$expectedVolumeGuid` (empty when there is
 * no volume to look for) and `Normalize-VolumeGuid`.
 */
export const TARGET_PARTITION_LOOKUP_PS = String.raw`# Depois de uma queda de USB o Storage Management pode nunca mais responder, e de fora nada encerra este
# script elevado: sem prazo, o preparo ficaria parado na tela. Toda consulta feita depois que a primeira
# falhou passa por aqui. A que estoura o prazo fica para tras e nao segura o fim do processo.
function Invoke-StorageQuery([string]$command, [hashtable]$params = @{}) {
  $job = & $command @params -AsJob
  if (-not (Wait-Job -Job $job -Timeout 30)) { throw 'sem resposta do Windows em 30 s' }
  return Receive-Job -Job $job -ErrorAction Stop
}

# A unidade esta montada e mesmo assim nenhum MSFT_Partition a devolve. Compara o que cada camada do
# Windows responde, sem numero de serie. Cada consulta e cortada para o conjunto caber, junto com o
# erro, nos 2500 caracteres que vao para a telemetria.
function Write-MissingPartitionDiagnostics([string]$drvLetter) {
  '--- particao da unidade nao encontrada: diagnostico ---' | Out-File -FilePath $log -Append -Encoding utf8
  $wanted = Normalize-VolumeGuid $expectedVolumeGuid
  $probes = [ordered]@{
    'Servicos' = {
      @('smphost', 'StorSvc', 'vds', 'Winmgmt' | ForEach-Object {
        $svc = Get-Service -Name $_ -ErrorAction SilentlyContinue
        if ($svc) { "$_=$($svc.Status)" } else { "$_=ausente" }
      }) -join ', '
    }
    'Get-Disk' = {
      @(Invoke-StorageQuery 'Get-Disk' | ForEach-Object {
        "#$($_.Number) $($_.BusType) $($_.PartitionStyle) $($_.Size) $(@($_.OperationalStatus) -join '/')"
      }) -join ' | '
    }
    'Get-Partition' = {
      $all = @(Invoke-StorageQuery 'Get-Partition')
      $rows = @($all | Group-Object DiskNumber | ForEach-Object {
        # Sem letra o DriveLetter e o caractere 0, que nao pode ir para o log.
        $letters = @($_.Group | Where-Object { $_.DriveLetter } | ForEach-Object { $_.DriveLetter }) -join ','
        "#$($_.Name) $($_.Count) particao(oes) letras=[$letters]"
      }) -join ' | '
      $owner = @($all | Where-Object { @($_.AccessPaths | Where-Object { (Normalize-VolumeGuid $_) -eq $wanted }).Count -gt 0 })
      $ownerLetter = if ($owner.Count -gt 0 -and $owner[0].DriveLetter) { "letra $($owner[0].DriveLetter)" } else { 'sem letra' }
      # Sem GUID (disco sem letra, ou recem-formatado) uma particao sem AccessPaths casaria com o vazio.
      $ownerText = if (-not $wanted) { 'sem GUID para procurar' } elseif ($owner.Count -gt 0) { "no disco #$($owner[0].DiskNumber), $ownerLetter" } else { 'em nenhuma particao' }
      "volume esperado $ownerText; $rows"
    }
    'Get-Volume' = {
      $volume = Invoke-StorageQuery 'Get-Volume' @{ DriveLetter = $drvLetter }
      "$($volume.FileSystem) $($volume.DriveType) $($volume.Size) $($volume.HealthStatus)/$(@($volume.OperationalStatus) -join ',')"
    }
    'Win32' = {
      $logical = Get-CimInstance -ClassName Win32_LogicalDisk -Filter "DeviceID='$($drvLetter):'" -OperationTimeoutSec 20 -ErrorAction Stop
      if (-not $logical) { return 'unidade ausente' }
      $part = Get-CimAssociatedInstance -InputObject $logical -ResultClassName Win32_DiskPartition -OperationTimeoutSec 20 -ErrorAction Stop | Select-Object -First 1
      $partText = if ($part) { "disco #$($part.DiskIndex) tipo=$($part.Type) tamanho=$($part.Size) offset=$($part.StartingOffset)" } else { 'sem particao associada' }
      "$partText fs=$($logical.FileSystem) driveType=$($logical.DriveType)"
    }
  }
  foreach ($probe in $probes.GetEnumerator()) {
    $text = try { [string](& $probe.Value) } catch { "erro: $($_.Exception.Message)" }
    if ($text.Length -gt 300) { $text = $text.Substring(0, 300) + '...' }
    "$($probe.Key): $text" | Out-File -FilePath $log -Append -Encoding utf8
  }
}

# Chamado #687: 14 tentativas pararam aqui com o volume montado e listado pelo app. O app le o
# dispositivo por IOCTL e este script pelo Storage Management, que guarda cache proprio; atualiza-lo e
# repetir UMA vez cobre o cache velho. Se ainda faltar, para antes de apagar: as conferencias de
# barramento, disco de sistema e tamanho dependem desta particao e nao podem ser puladas.
# Com $diskNumber a busca e pelas particoes do disco, para quando a letra ainda pode nao existir.
function Get-TargetPartition([string]$drvLetter, [int]$diskNumber = -1) {
  $query = @{ DriveLetter = $drvLetter }
  $what = "da unidade $($drvLetter):"
  if ($diskNumber -ge 0) {
    $query = @{ DiskNumber = $diskNumber }
    $what = "do disco $diskNumber"
  }
  try {
    return Get-Partition @query -ErrorAction Stop
  } catch {
    $notFound = $_
    "Particao $what nao encontrada; atualizando o cache de armazenamento do Windows e repetindo uma vez..." | Out-File -FilePath $log -Append -Encoding utf8
  }
  try {
    Invoke-StorageQuery 'Update-HostStorageCache' | Out-Null
  } catch {
    "Update-HostStorageCache falhou: $($_.Exception.Message)" | Out-File -FilePath $log -Append -Encoding utf8
  }
  Start-Sleep -Seconds 2
  try {
    $found = @(Invoke-StorageQuery 'Get-Partition' $query)
  } catch {
    "Segunda consulta falhou: $($_.Exception.Message)" | Out-File -FilePath $log -Append -Encoding utf8
    Write-MissingPartitionDiagnostics $drvLetter
    # O erro desta consulta pode ser so o prazo; as mensagens da tela reconhecem o da primeira.
    throw $notFound
  }
  # Lida por readStorageCacheRecovery().
  "Particao $what encontrada so depois de atualizar o cache (disco $($found[0].DiskNumber))." | Out-File -FilePath $log -Append -Encoding utf8
  return $found
}`;

export function buildGuardedWindowsFat32Script(
  driveLetter: string,
  executablePath: string,
  logPath: string,
  guard: WindowsFormatGuard,
  label = "BADAVATAR",
): string {
  const letter = driveLetterFromRoot(`${driveLetter}:`);
  const { expectedVolumeGuid, expectedVolumeBytes } = validateWindowsFormatGuard(guard);
  const escapedExe = executablePath.replace(/'/g, "''");
  const escapedLog = logPath.replace(/'/g, "''");
  const escapedExpectedVolumeGuid = expectedVolumeGuid.replace(/'/g, "''");
  const escapedLabel = label.replace(/'/g, "''");
  return String.raw`$ErrorActionPreference = 'Continue'
$log = '${escapedLog}'
$expectedVolumeGuid = '${escapedExpectedVolumeGuid}'
$expectedVolumeBytes = [int64]${expectedVolumeBytes}
$targetLabel = '${escapedLabel}'
$limit32GB = [int64]34359738368
$mbrMaxBytes = [int64]2199023255552
$exePath = '${escapedExe}'
$script:lastFat32Error = ''
$script:cfaAllowlistAdded = $false
$script:cfaManualAllowNeeded = $false
$script:shellHwSuspended = $false
$script:formatPromptPossible = $false
$script:validatedDiskNo = 0
$script:validatedDiskSerial = ''
$script:validatedDiskUniqueId = ''
$script:validatedDiskName = ''
$script:validatedDiskSize = [int64]0
$script:lastDiskpartDiagnostic = ''
'=== fat32format ${letter}: ===' | Out-File -FilePath $log -Encoding utf8

function Normalize-VolumeGuid([string]$value) {
  if (-not $value) { return '' }
  return $value.Trim().TrimEnd('\').ToLowerInvariant()
}

function Close-ExplorerWindows([string]$drvLetter) {
  try {
    $pfx = $drvLetter + ':'
    $enc = $drvLetter + '%3A'
    $shell = New-Object -ComObject Shell.Application
    foreach ($win in $shell.Windows()) {
      $loc = [string]$win.LocationURL
      $name = [string]$win.LocationName
      if ($loc -like "*$pfx*" -or $loc -like "*$enc*" -or $name -like "$pfx*") {
        $win.Quit()
      }
    }
  } catch {}
}

function Test-DiskpartSelectDiskFailure([string]$dpOutput) {
  if (-not $dpOutput) { return $false }
  return [bool]($dpOutput -match 'disco especificado n.{1,3}o .{1,3} v.{1,3}lido|n.{1,3}o h.{1,3} um disco selecionado|disk you specified is not valid|there is no disk selected|disco especificado no es v.{1,3}lido|no hay ning.{1,3}n disco seleccionado')
}

function Get-DiskpartSelectDiskNumber([string[]]$commands) {
  foreach ($cmd in @($commands)) {
    if ([string]$cmd -match '^\s*select\s+disk\s+(\d+)\s*$') {
      return [int]$Matches[1]
    }
  }
  return -1
}

function Format-DiskpartListDiskSummary([string]$dpOutput) {
  if (-not $dpOutput) { return '(sem saida)' }
  $rows = @()
  foreach ($line in ($dpOutput -split "\r?\n")) {
    $trimmed = $line.Trim()
    if ($trimmed -match '^(?:Disco|Disk)\s+\d+\b') {
      $rows += ($trimmed -replace '\s+', ' ')
    }
  }
  if ($rows.Count -eq 0) { return '(nenhum disco listado)' }
  return ($rows -join ' | ')
}

function Get-ValidatedDiskIdentityProblem($diskObj, [int]$expectedDiskNo, [string]$expectedSerial, [string]$expectedUniqueId, [int64]$expectedSize, [string]$expectedName = '') {
  if ($null -eq $diskObj) { return 'disco inexistente' }
  if ($expectedDiskNo -le 0 -or [int]$diskObj.Number -ne $expectedDiskNo) {
    return "numero de disco diferente ($($diskObj.Number) != $expectedDiskNo)"
  }
  if ([string]$diskObj.BusType -ne 'USB') {
    return "barramento nao e USB ($($diskObj.BusType))"
  }
  if ($diskObj.IsBoot -or $diskObj.IsSystem) {
    return 'disco marcado como boot/sistema'
  }
  if ($diskObj.IsOffline -or $diskObj.IsReadOnly) {
    return "disco indisponivel (Offline=$($diskObj.IsOffline), ReadOnly=$($diskObj.IsReadOnly))"
  }
  if ($expectedSize -gt 0 -and [int64]$diskObj.Size -ne $expectedSize) {
    return "tamanho do disco mudou ($($diskObj.Size) != $expectedSize)"
  }
  $expName = ([string]$expectedName).Trim()
  $actName = ([string]$diskObj.FriendlyName).Trim()
  if ($expName -and ($actName.ToLowerInvariant() -ne $expName.ToLowerInvariant())) {
    return 'modelo do disco mudou'
  }
  $expSer = ([string]$expectedSerial).Trim()
  $expUid = ([string]$expectedUniqueId).Trim()
  $actSer = ([string]$diskObj.SerialNumber).Trim()
  $actUid = ([string]$diskObj.UniqueId).Trim()
  if ((-not $expSer) -and (-not $expUid)) {
    return 'identidade do disco indisponivel (sem numero de serie nem UniqueId)'
  }
  if ($expSer -and ($actSer.ToLowerInvariant() -ne $expSer.ToLowerInvariant())) {
    return 'numero de serie divergente'
  }
  if ($expUid -and ($actUid.ToLowerInvariant() -ne $expUid.ToLowerInvariant())) {
    return 'UniqueId divergente'
  }
  return ''
}

function Invoke-DiskpartRaw([string[]]$commands, [switch]$Quiet) {
  $dpScript = [System.IO.Path]::GetTempFileName()
  try {
    $commands | Out-File -FilePath $dpScript -Encoding ascii
    $dpExe = Join-Path $env:SystemRoot 'System32\diskpart.exe'
    $global:LASTEXITCODE = 1
    $dpOut = & $dpExe /s $dpScript 2>&1 | ForEach-Object { [string]$_ }
    $dpCode = $LASTEXITCODE
    $dpText = ($dpOut -join [Environment]::NewLine).Trim()
    if (-not $Quiet -and $dpText) {
      $dpText | Out-File -FilePath $log -Append -Encoding utf8
    }
    return [pscustomobject]@{
      Ok = ($dpCode -eq 0)
      ExitCode = $dpCode
      Output = $dpText
    }
  } finally {
    Remove-Item -Path $dpScript -Force -ErrorAction SilentlyContinue
  }
}

# Quando o diskpart rejeita 'select disk N' logo apos o PowerShell validar o disco N,
# separa queda fisica do barramento USB (hipotese 1) de lista desatualizada do VDS/diskpart
# (hipotese 2). Executa 'rescan' ANTES da revalidacao estrita do numero de serie / UniqueId
# (nunca depois, para nao criar janela TOCTOU antes do 'clean'), e so autoriza repetir uma
# vez no MESMO numero de disco; nunca repete em outro numero.
function Diagnose-And-PrepareDiskpartRetry([int]$targetDiskNo) {
  $currentDisk = Get-Disk -Number $targetDiskNo -ErrorAction SilentlyContinue
  if ($null -eq $currentDisk) {
    $usbNow = @(Get-Disk -ErrorAction SilentlyContinue | Where-Object { $_.BusType -eq 'USB' })
    $reenumerated = $false
    foreach ($candidate in $usbNow) {
      $candSer = ([string]$candidate.SerialNumber).Trim()
      $candUid = ([string]$candidate.UniqueId).Trim()
      $serMatch = ($script:validatedDiskSerial -and ($candSer.ToLowerInvariant() -eq $script:validatedDiskSerial.ToLowerInvariant()))
      $uidMatch = ($script:validatedDiskUniqueId -and ($candUid.ToLowerInvariant() -eq $script:validatedDiskUniqueId.ToLowerInvariant()))
      if ($serMatch -or $uidMatch) {
        $reenumerated = $true
        break
      }
    }
    if ($reenumerated) {
      $script:lastDiskpartDiagnostic = "select disk $targetDiskNo falhou; discoAindaExiste=nao; reenumerado_em_outro_numero=sim; repeticao_bloqueada=sim"
      "Diagnostico select disk $($targetDiskNo): discoAindaExiste=nao (mesmo dispositivo USB reapareceu em outro numero de disco; repeticao bloqueada por seguranca — nunca repetir com outro numero). Discos USB atuais: $($usbNow.Count)." | Out-File -FilePath $log -Append -Encoding utf8
    } else {
      $script:lastDiskpartDiagnostic = "select disk $targetDiskNo falhou; discoAindaExiste=nao; discos_usb=$($usbNow.Count)"
      "Diagnostico select disk $($targetDiskNo): discoAindaExiste=nao (o disco nao existe mais para o Windows; provavel queda na porta, adaptador ou cabo USB). Discos USB atuais: $($usbNow.Count)." | Out-File -FilePath $log -Append -Encoding utf8
    }
    return $false
  }

  $serState = if ($script:validatedDiskSerial) { 'presente' } else { 'ausente' }
  $uidState = if ($script:validatedDiskUniqueId) { 'presente' } else { 'ausente' }
  $opStatus = (@($currentDisk.OperationalStatus) -join ',')
  "Diagnostico select disk $($targetDiskNo): discoAindaExiste=sim (BusType=$($currentDisk.BusType), Status=$opStatus, Offline=$($currentDisk.IsOffline), ReadOnly=$($currentDisk.IsReadOnly), Style=$($currentDisk.PartitionStyle), Size=$($currentDisk.Size), Modelo=$($currentDisk.FriendlyName), serial=$serState, uniqueId=$uidState)." | Out-File -FilePath $log -Append -Encoding utf8

  $preProblem = Get-ValidatedDiskIdentityProblem $currentDisk $targetDiskNo $script:validatedDiskSerial $script:validatedDiskUniqueId $script:validatedDiskSize $script:validatedDiskName
  if ($preProblem) {
    $script:lastDiskpartDiagnostic = "select disk $targetDiskNo falhou; discoAindaExiste=sim; revalidacao_falhou=$preProblem"
    "Revalidacao do disco $targetDiskNo falhou ($preProblem); repeticao bloqueada por seguranca." | Out-File -FilePath $log -Append -Encoding utf8
    return $false
  }

  "Disco $targetDiskNo ainda existe no Windows; executando diskpart rescan e revalidando antes de repetir uma vez..." | Out-File -FilePath $log -Append -Encoding utf8
  $scanRes = Invoke-DiskpartRaw @('rescan', 'list disk') -Quiet
  "Diskpart list disk apos rescan: $(Format-DiskpartListDiskSummary $scanRes.Output)" | Out-File -FilePath $log -Append -Encoding utf8
  Start-Sleep -Milliseconds 500
  Update-Disk -Number $targetDiskNo -ErrorAction SilentlyContinue

  $postDisk = Get-Disk -Number $targetDiskNo -ErrorAction SilentlyContinue
  if ($null -eq $postDisk) {
    $script:lastDiskpartDiagnostic = "select disk $targetDiskNo falhou; discoAindaExiste=sim_antes_rescan_nao_apos_rescan"
    "Apos rescan, o disco $targetDiskNo nao existe mais para o Windows; repeticao cancelada." | Out-File -FilePath $log -Append -Encoding utf8
    return $false
  }

  $postProblem = Get-ValidatedDiskIdentityProblem $postDisk $targetDiskNo $script:validatedDiskSerial $script:validatedDiskUniqueId $script:validatedDiskSize $script:validatedDiskName
  if ($postProblem) {
    $script:lastDiskpartDiagnostic = "select disk $targetDiskNo falhou; discoAindaExiste=sim; revalidacao_apos_rescan_falhou=$postProblem"
    "Apos rescan, a revalidacao do disco $targetDiskNo falhou ($postProblem); repeticao bloqueada por seguranca." | Out-File -FilePath $log -Append -Encoding utf8
    return $false
  }

  "Disco $targetDiskNo revalidado apos rescan (mesmo numero, barramento USB e identidade); repetindo diskpart uma vez..." | Out-File -FilePath $log -Append -Encoding utf8
  return $true
}

function Invoke-DiskpartScript([string[]]$commands) {
  $script:lastDiskpartDiagnostic = ''
  $res = Invoke-DiskpartRaw $commands
  if ($res.Ok) { return $true }

  if (Test-DiskpartSelectDiskFailure $res.Output) {
    $cmdDiskNo = Get-DiskpartSelectDiskNumber $commands
    if ($cmdDiskNo -gt 0 -and $cmdDiskNo -eq $script:validatedDiskNo) {
      if (Diagnose-And-PrepareDiskpartRetry $cmdDiskNo) {
        # O 'rescan' ja atualizou o VDS antes da revalidacao do serial; repetir direto
        # com $commands evita reenumeracao apos a checagem de identidade.
        $retryRes = Invoke-DiskpartRaw $commands
        if ($retryRes.Ok) {
          $script:lastDiskpartDiagnostic = ''
          "Diskpart recuperado apos rescan no disco $cmdDiskNo." | Out-File -FilePath $log -Append -Encoding utf8
          return $true
        }
        $stillSelectFail = Test-DiskpartSelectDiskFailure $retryRes.Output
        $selectFlag = if ($stillSelectFail) { 'sim' } else { 'nao' }
        $script:lastDiskpartDiagnostic = "select disk $cmdDiskNo falhou; discoAindaExiste=sim; revalidado=sim; repeticao_apos_rescan_falhou=sim; select_ainda_falha=$selectFlag"
        "Repeticao do diskpart apos rescan no disco $cmdDiskNo tambem falhou (codigo $($retryRes.ExitCode), selectAindaFalha=$selectFlag)." | Out-File -FilePath $log -Append -Encoding utf8
      }
    }
  }
  return $false
}

function Get-ValidatedVolumeGuid() {
  $current = ((& $mountvol '${letter}:\' '/L' 2>$null) -join '').Trim()
  if ((Normalize-VolumeGuid $current) -ne (Normalize-VolumeGuid $expectedVolumeGuid)) {
    throw "A unidade ${letter}: mudou antes da formatação. Esperado: $expectedVolumeGuid; atual: $current"
  }
  return $current
}

${TARGET_PARTITION_LOOKUP_PS}

# O Xbox 360 so le FAT32 em disco MBR com particao unica: em GPT, ou com uma segunda particao
# mesmo sem letra, o console lista o dispositivo como "Nao Formatado". Format-Volume, fat32format
# e format.com trabalham na particao existente e preservam a tabela que chegou; so o diskpart
# clean + convert mbr a refaz. Ate a 2.12.63 o clean rodava em todo preparo, por efeito
# colateral; da 2.12.64 em diante so como ultimo recurso, e um disco GPT saia do preparo GPT.
function Get-XboxLayoutProblem($disk, $partitions) {
  $style = [string]$disk.PartitionStyle
  if ($style -ne 'MBR') { return "disco $style, nao MBR" }
  $count = if ($null -eq $partitions) { 0 } else { @($partitions).Count }
  if ($count -ne 1) { return "$count particoes no disco" }
  $first = @($partitions)[0]
  # Em "superfloppy" o volume FAT32 comeca direto no setor 0 (Offset = 0), sem tabela MBR real:
  # o Windows sintetiza MBR/1 particao e o fat32format ignora o erro de SetPartitionInfo quando
  # HiddenSectors == 0, deixando o disco sem MBR real. Recriar a tabela corrige o offset.
  if ($null -ne $first -and $null -ne $first.PSObject.Properties['Offset'] -and $null -ne $first.Offset -and [int64]$first.Offset -le 0) {
    return 'particao sem tabela MBR real (superfloppy, offset 0)'
  }
  return ''
}

function Get-Fat32MbrTypeProblem($partition) {
  $type = [int]$partition.MbrType
  if ($type -ne 11 -and $type -ne 12) { return "particao com tipo $type, nao FAT32 (11 ou 12)" }
  # Tipo 11 (0x0B) e FAT32 CHS (limite ~8 GB / 1024*255*63 setores); volumes maiores exigem 12 (0x0C, LBA).
  if ($type -eq 11 -and $null -ne $partition.PSObject.Properties['Size'] -and $null -ne $partition.Size -and [int64]$partition.Size -gt 8455716864) {
    return 'particao acima de 8 GB marcada com tipo 11 (FAT32 CHS), precisa de tipo 12 (FAT32 LBA)'
  }
  return ''
}

# Ultima linha de defesa da conferencia final: o tipo errado na chegada ja recriou a tabela. Em
# pendrive e HD reais o Set-Partition recusou a troca ("Not Supported", "Invalid Parameter") e
# matava o preparo; o diskpart grava o mesmo byte por outro caminho.
function Repair-Fat32MbrType([int]$diskNumber, $partition) {
  $number = $partition.PartitionNumber
  "Particao marcada com tipo $($partition.MbrType), nao FAT32; corrigindo para 12 (FAT32 LBA)..." | Out-File -FilePath $log -Append -Encoding utf8
  try {
    Set-Partition -DiskNumber $diskNumber -PartitionNumber $number -MbrType 12 -ErrorAction Stop
  } catch {
    "Set-Partition recusou a troca do tipo ($($_.Exception.Message)); tentando pelo diskpart..." | Out-File -FilePath $log -Append -Encoding utf8
    Invoke-DiskpartScript @("select disk $diskNumber", "select partition $number", "set id=0C override") | Out-Null
    Update-Disk -Number $diskNumber -ErrorAction SilentlyContinue
  }
  return Get-Partition -DiskNumber $diskNumber -PartitionNumber $number -ErrorAction Stop
}

# Acesso controlado a pastas (protecao contra ransomware do Defender): 0 desligado,
# 1 ligado, 2 auditoria, 3 so bloqueio de disco, 4 auditoria de disco. Os modos 1 e 3
# barram a escrita bruta de setores que o fat32format faz em \\.\X: e aparecem para o
# usuario como "Alteracoes nao autorizadas bloqueadas ... de fazer alteracoes na memoria";
# 2 e 4 apenas registram no log do Defender e deixam a escrita passar.
function Get-ControlledFolderAccessMode {
  try {
    return [int](Get-MpPreference -ErrorAction Stop).EnableControlledFolderAccess
  } catch {
    return -1
  }
}

function Test-Fat32Allowlisted([string]$fatExe) {
  try {
    $allowed = @((Get-MpPreference -ErrorAction Stop).ControlledFolderAccessAllowedApplications)
  } catch {
    return $false
  }
  foreach ($entry in $allowed) {
    if (([string]$entry).Trim() -eq $fatExe) { return $true }
  }
  return $false
}

function Unblock-Fat32RawWrite([string]$fatExe) {
  if (-not $fatExe -or -not (Test-Path $fatExe)) { return }
  $mode = Get-ControlledFolderAccessMode
  if ($mode -ne 1 -and $mode -ne 3) { return }
  "Acesso controlado a pastas ativo (modo $mode); ele barra a escrita bruta do fat32format." | Out-File -FilePath $log -Append -Encoding utf8
  if (Test-Fat32Allowlisted $fatExe) {
    # Sobra de uma execucao que morreu antes do finally (queda de energia, processo
    # elevado morto). O estado "nos adicionamos" vive so neste processo, entao sem adotar
    # a sobra ela virava permanente: toda execucao seguinte veria a entrada ja na lista e
    # nunca a retiraria, deixando um gravador bruto de disco excecionado para sempre na
    # protecao contra ransomware. Adotando, o estado final e sempre "fora da lista".
    $script:cfaAllowlistAdded = $true
    'fat32format.exe ja constava na lista de permitidos (sobra de execucao anterior); sera retirado ao final.' | Out-File -FilePath $log -Append -Encoding utf8
    return
  }
  try {
    Add-MpPreference -ControlledFolderAccessAllowedApplications $fatExe -ErrorAction Stop
    $script:cfaAllowlistAdded = $true
    'fat32format.exe liberado temporariamente; sera retirado da lista ao final desta formatacao.' | Out-File -FilePath $log -Append -Encoding utf8
  } catch {
    $script:cfaManualAllowNeeded = $true
    "Nao foi possivel liberar o fat32format.exe no acesso controlado a pastas: $($_.Exception.Message)" | Out-File -FilePath $log -Append -Encoding utf8
  }
}

function Restore-Fat32RawWriteProtection([string]$fatExe) {
  if (-not $script:cfaAllowlistAdded) { return }
  try {
    Remove-MpPreference -ControlledFolderAccessAllowedApplications $fatExe -ErrorAction Stop
    $script:cfaAllowlistAdded = $false
    'fat32format.exe retirado da lista de permitidos; a protecao voltou ao estado anterior.' | Out-File -FilePath $log -Append -Encoding utf8
  } catch {
    "Nao foi possivel retirar o fat32format.exe da lista de permitidos: $($_.Exception.Message)" | Out-File -FilePath $log -Append -Encoding utf8
  }
}

function Write-Fat32AccessDiagnostics([string]$drvLetter) {
  '--- acesso negado na escrita bruta: diagnostico ---' | Out-File -FilePath $log -Append -Encoding utf8
  try {
    $p = Get-Partition -DriveLetter $drvLetter -ErrorAction Stop
    $d = Get-Disk -Number $p.DiskNumber -ErrorAction Stop
    "Disco $($d.Number): IsReadOnly=$($d.IsReadOnly) IsOffline=$($d.IsOffline) BusType=$($d.BusType) Modelo=$($d.FriendlyName)" | Out-File -FilePath $log -Append -Encoding utf8
  } catch {
    "Estado do disco indisponivel: $($_.Exception.Message)" | Out-File -FilePath $log -Append -Encoding utf8
  }
  try {
    $denyKey = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\RemovableStorageDevices\{53f5630d-b6bf-11d0-94f2-00a0c91efb8b}'
    $deny = (Get-ItemProperty -Path $denyKey -Name 'Deny_Write' -ErrorAction Stop).Deny_Write
    "Politica 'Discos removiveis: negar acesso de escrita' ativa (Deny_Write=$deny)." | Out-File -FilePath $log -Append -Encoding utf8
  } catch {
    'Politica de bloqueio de escrita em discos removiveis: ausente.' | Out-File -FilePath $log -Append -Encoding utf8
  }
  $cfaMode = Get-ControlledFolderAccessMode
  if ($cfaMode -eq 1 -or $cfaMode -eq 3) {
    "Acesso controlado a pastas ATIVO (modo $cfaMode) e o fat32format continua barrado." | Out-File -FilePath $log -Append -Encoding utf8
  } elseif ($cfaMode -lt 0) {
    'Estado do acesso controlado a pastas indisponivel (Get-MpPreference falhou).' | Out-File -FilePath $log -Append -Encoding utf8
  } else {
    "Acesso controlado a pastas nao bloqueia (modo $cfaMode)." | Out-File -FilePath $log -Append -Encoding utf8
  }
}

# A particao crua do ramo > 32 GB faz o Windows abrir "Formate o disco na unidade X:". O modal nao
# fecha quando o fat32format termina, e um clique em "Formatar disco" depois do preparo reformata o
# volume pronto em exFAT ou NTFS (chamado #464). Duas defesas, porque nenhuma basta sozinha: suspender
# a Deteccao de Hardware do Shell, que entrega a chegada do volume ao Explorer (ha relato de Windows
# em que o modal aparece mesmo assim), e fechar o modal pelo texto que o proprio shell32 usa.
function Suspend-ShellHardwareDetection {
  try {
    $svc = Get-Service -Name ShellHWDetection -ErrorAction Stop
    if ($svc.Status -eq 'Running') {
      Stop-Service -Name ShellHWDetection -Force -ErrorAction Stop
    } elseif ([string]$svc.StartType -ne 'Automatic') {
      return
    }
    # Parado com inicio automatico e sobra de execucao que morreu antes do finally; adotar, como a
    # liberacao do Defender, para o AutoPlay nao ficar desligado ate o proximo boot.
    $script:shellHwSuspended = $true
    'Deteccao de Hardware do Shell suspensa durante a formatacao (evita o modal "Formate o disco").' | Out-File -FilePath $log -Append -Encoding utf8
  } catch {
    "Nao foi possivel suspender a Deteccao de Hardware do Shell: $($_.Exception.Message)" | Out-File -FilePath $log -Append -Encoding utf8
  }
}

function Resume-ShellHardwareDetection {
  if (-not $script:shellHwSuspended) { return }
  try {
    Start-Service -Name ShellHWDetection -ErrorAction Stop
    $script:shellHwSuspended = $false
    'Deteccao de Hardware do Shell religada.' | Out-File -FilePath $log -Append -Encoding utf8
  } catch {
    "Nao foi possivel religar a Deteccao de Hardware do Shell: $($_.Exception.Message)" | Out-File -FilePath $log -Append -Encoding utf8
  }
}

# shell32.dll 4097 = "You need to format the disk in drive %c: before you can use it." e 4126 = "Format
# disk", no idioma do Windows (pt-BR: "Formate o disco na unidade %c: para poder usa-lo." / "Formatar
# disco"). IDCANCEL equivale ao Cancelar do modal.
$formatPromptSource = @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class GodsendFormatPrompt {
  delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hWnd, StringBuilder buf, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint msg, IntPtr wParam, StringBuilder lParam, uint flags, uint timeout, out IntPtr result);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr LoadLibraryEx(string file, IntPtr reserved, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int LoadString(IntPtr module, uint id, StringBuilder buf, int max);

  public static string Shell32Text(uint id) {
    IntPtr shell32 = LoadLibraryEx("shell32.dll", IntPtr.Zero, 0x22);
    StringBuilder buf = new StringBuilder(512);
    if (shell32 == IntPtr.Zero || LoadString(shell32, id, buf, buf.Capacity) <= 0) return null;
    return buf.ToString();
  }

  // GetWindowText nao le controle de outro processo; WM_GETTEXT le, e o timeout evita travar num Explorer pendurado.
  static string ControlText(IntPtr hWnd) {
    StringBuilder buf = new StringBuilder(1024);
    IntPtr ignored;
    if (SendMessageTimeout(hWnd, 0x000D, (IntPtr)buf.Capacity, buf, 0x0002, 500, out ignored) == IntPtr.Zero) return "";
    return buf.ToString();
  }

  public static int Close(string promptText, string buttonText) {
    int closed = 0;
    EnumWindows(delegate (IntPtr top, IntPtr unused) {
      StringBuilder cls = new StringBuilder(64);
      GetClassName(top, cls, cls.Capacity);
      if (cls.ToString() != "#32770") return true;
      bool match = false;
      EnumChildWindows(top, delegate (IntPtr child, IntPtr unused2) {
        string text = ControlText(child);
        if ((promptText != null && text.Contains(promptText)) || (buttonText != null && text.Replace("&", "") == buttonText)) {
          match = true;
          return false;
        }
        return true;
      }, IntPtr.Zero);
      if (match && PostMessage(top, 0x0111, (IntPtr)2, IntPtr.Zero)) closed++;
      return true;
    }, IntPtr.Zero);
    return closed;
  }
}
'@

function Close-FormatPrompt([string]$drvLetter) {
  try {
    if (-not ('GodsendFormatPrompt' -as [type])) { Add-Type -TypeDefinition $formatPromptSource -ErrorAction Stop }
    $promptText = [GodsendFormatPrompt]::Shell32Text(4097)
    if ($promptText) { $promptText = $promptText.Replace('%c', $drvLetter) }
    $closed = [GodsendFormatPrompt]::Close($promptText, [GodsendFormatPrompt]::Shell32Text(4126))
    if ($closed -gt 0) {
      "Modal ""Formate o disco"" do Windows fechado ($closed janela(s))." | Out-File -FilePath $log -Append -Encoding utf8
    }
  } catch {
    "Nao foi possivel procurar o modal ""Formate o disco"": $($_.Exception.Message)" | Out-File -FilePath $log -Append -Encoding utf8
  }
}

function Invoke-Fat32FormatTool([string]$drvLetter, [string]$fatExe) {
  if (-not $fatExe -or -not (Test-Path $fatExe)) {
    return $false
  }
  for ($attempt = 1; $attempt -le 5; $attempt++) {
    Close-ExplorerWindows $drvLetter
    Start-Sleep -Milliseconds (400 * $attempt)
    # Sem o ForEach-Object o 2>&1 entrega ErrorRecord, e o Out-String despeja o bloco
    # NativeCommandError/CategoryInfo/FullyQualifiedErrorId por cima da mensagem real
    # do fat32format — foi assim que o erro chegou ilegivel ao usuario.
    $out = "Y" | & $fatExe "$($drvLetter):" 2>&1 | ForEach-Object { [string]$_ }
    $ec = $LASTEXITCODE
    $outStr = ($out -join [Environment]::NewLine).Trim()
    $outStr | Out-File -FilePath $log -Append -Encoding utf8
    if ($script:formatPromptPossible) { Close-FormatPrompt $drvLetter }
    if ($ec -eq 0 -and $outStr -notmatch 'Failed to open device|GetLastError\(\)=32') {
      $script:lastFat32Error = ''
      return $true
    }
    if ($outStr -match 'GetLastError\(\)=5:') {
      # Acesso negado numa escrita bruta nao se resolve repetindo: o volume ja foi
      # aberto e travado com sucesso (nenhum 'Failed to lock device' no log), entao
      # o bloqueio nao e um handle que vai ser liberado — repetir so gasta tempo.
      $script:lastFat32Error = 'ACESSO_NEGADO'
      "fat32format tentativa $attempt falhou com acesso negado; repetir nao muda o resultado." | Out-File -FilePath $log -Append -Encoding utf8
      Write-Fat32AccessDiagnostics $drvLetter
      return $false
    }
    $script:lastFat32Error = "codigo $ec"
    "fat32format tentativa $attempt falhou (codigo $ec). Fechando bloqueios e aguardando liberacao da unidade..." | Out-File -FilePath $log -Append -Encoding utf8
  }
  return $false
}

try {
  Close-ExplorerWindows '${letter}'
  $mountvol = Join-Path $env:SystemRoot 'System32\mountvol.exe'
  $currentVolumeGuid = Get-ValidatedVolumeGuid
  $partition = Get-TargetPartition '${letter}'
  # A segunda consulta espera o Windows, e nesse tempo a letra pode ter passado para outro dispositivo.
  $currentVolumeGuid = Get-ValidatedVolumeGuid
  $diskNo = [int]$partition.DiskNumber
  $disk = Get-Disk -Number $diskNo -ErrorAction Stop
  $arrivalPartitions = @(Get-Partition -DiskNumber $diskNo -ErrorAction Stop)
  $mountedCount = @($arrivalPartitions | Where-Object { $_.DriveLetter }).Count
  if ($diskNo -eq 0 -or $disk.BusType -ne 'USB' -or $disk.IsBoot -or $disk.IsSystem) {
    throw "O destino não é um disco USB externo seguro (disco=$diskNo, barramento=$($disk.BusType))."
  }
  if ($disk.IsOffline -or $disk.IsReadOnly -or $mountedCount -ne 1) {
    throw "O disco USB está offline, somente leitura ou possui mais de uma partição montada."
  }
  $tolerance = [Math]::Max([double]16777216, [Math]::Floor([double]$expectedVolumeBytes * 0.01))
  if ([Math]::Abs([double]$partition.Size - [double]$expectedVolumeBytes) -gt $tolerance) {
    throw "A capacidade da partição mudou antes da formatação."
  }
  $script:validatedDiskNo = $diskNo
  $script:validatedDiskSerial = ([string]$disk.SerialNumber).Trim()
  $script:validatedDiskUniqueId = ([string]$disk.UniqueId).Trim()
  $script:validatedDiskName = ([string]$disk.FriendlyName).Trim()
  $script:validatedDiskSize = [int64]$disk.Size
  "Volume GUID validado: $currentVolumeGuid" | Out-File -FilePath $log -Append -Encoding utf8
  "Disco USB validado: $diskNo ($($disk.FriendlyName))" | Out-File -FilePath $log -Append -Encoding utf8
  "Layout de chegada: $($disk.PartitionStyle), $($arrivalPartitions.Count) particao(oes), tipo $($partition.MbrType), offset $($partition.Offset), setor $($disk.LogicalSectorSize)" | Out-File -FilePath $log -Append -Encoding utf8
  $arrivalProblem = Get-XboxLayoutProblem $disk $arrivalPartitions
  # Formatar no lugar mantem o byte de tipo que chegou (pendrive e HD reais, chamado #254), e o
  # Set-Partition recusou troca-lo nesses dispositivos; so a tabela recriada sai com tipo 12.
  if (-not $arrivalProblem) { $arrivalProblem = Get-Fat32MbrTypeProblem $partition }
  $needsNewTable = [bool]$arrivalProblem
  if ($needsNewTable) {
    "O Xbox 360 nao le este layout ($arrivalProblem); a tabela de particoes sera recriada em MBR com particao unica." | Out-File -FilePath $log -Append -Encoding utf8
  }
  # Com a tabela recriada, a particao nova ocupa o disco inteiro (ate o teto de 2 TiB do MBR), e e
  # esse tamanho que escolhe o formatador: o format fs=fat32 do diskpart recusa volume acima de
  # 32 GB, e o recurso seguinte dele (NTFS + fat32format) e o acesso negado descrito mais abaixo.
  $targetBytes = if ($needsNewTable) { [Math]::Min([double]$disk.Size, [double]$mbrMaxBytes) } else { [double]$partition.Size }

  Unblock-Fat32RawWrite $exePath

  $success = $false

  if ($targetBytes -le $limit32GB) {
    # Os tres formatadores deste bloco preservam a tabela que chegou; com $needsNewTable so o
    # diskpart clean + convert mbr, logo abaixo, entrega o que o console le.
    if (-not $needsNewTable) {
      "Formatando unidade (<= 32 GB) diretamente..." | Out-File -FilePath $log -Append -Encoding utf8
      try {
        Close-ExplorerWindows '${letter}'
        Format-Volume -DriveLetter '${letter}' -FileSystem FAT32 -NewFileSystemLabel $targetLabel -Force -Confirm:$false -ErrorAction Stop | Out-Null
        $success = $true
        "Format-Volume FAT32 realizado com sucesso." | Out-File -FilePath $log -Append -Encoding utf8
      } catch {
        "Format-Volume direto falhou ($($_.Exception.Message)). Tentando fat32format.exe ou format.com..." | Out-File -FilePath $log -Append -Encoding utf8
      }

      if (-not $success -and $exePath -and (Test-Path $exePath)) {
        if (Invoke-Fat32FormatTool '${letter}' $exePath) {
          $success = $true
          "fat32format.exe realizado com sucesso." | Out-File -FilePath $log -Append -Encoding utf8
        }
      }

      if (-not $success) {
        try {
          Close-ExplorerWindows '${letter}'
          $fmtExe = Join-Path $env:SystemRoot 'System32\format.com'
          $fmtOut = "Y" | & $fmtExe '${letter}:' /FS:FAT32 "/V:$targetLabel" /Q /X /Y 2>&1
          $fmtCode = $LASTEXITCODE
          ($fmtOut | Out-String).Trim() | Out-File -FilePath $log -Append -Encoding utf8
          if ($fmtCode -eq 0) {
            $success = $true
            "format.com /FS:FAT32 realizado com sucesso." | Out-File -FilePath $log -Append -Encoding utf8
          }
        } catch {
          "format.com direto falhou ($($_.Exception.Message))." | Out-File -FilePath $log -Append -Encoding utf8
        }
      }
    }

    if (-not $success) {
      "Tentando recriar particao primaria limpa (MBR) via diskpart..." | Out-File -FilePath $log -Append -Encoding utf8
      Close-ExplorerWindows '${letter}'
      & $mountvol '${letter}:\' '/D' 2>$null
      $dpCmds = @(
        "select disk $diskNo",
        "clean",
        "convert mbr",
        "create partition primary",
        "active",
        "format fs=fat32 quick label=""$targetLabel""",
        "assign letter=${letter}"
      )
      $dpOk = Invoke-DiskpartScript $dpCmds
      if (-not $dpOk -and $script:lastDiskpartDiagnostic) {
        throw "Falha ao recriar particao no disco $diskNo via diskpart ($($script:lastDiskpartDiagnostic))."
      }
      if ($dpOk) {
        Start-Sleep -Milliseconds 500
        $chkVol = Get-Volume -DriveLetter '${letter}' -ErrorAction SilentlyContinue
        if ($chkVol -and $chkVol.FileSystem -and $chkVol.FileSystem.ToUpperInvariant() -eq 'FAT32') {
          $success = $true
          "diskpart format FAT32 realizado com sucesso." | Out-File -FilePath $log -Append -Encoding utf8
        }
      }

      if (-not $success) {
        "Recriando particao via diskpart com format NTFS e convertendo para FAT32..." | Out-File -FilePath $log -Append -Encoding utf8
        Close-ExplorerWindows '${letter}'
        & $mountvol '${letter}:\' '/D' 2>$null
        $dpCmdsNtfs = @(
          "select disk $diskNo",
          "clean",
          "convert mbr",
          "create partition primary",
          "active",
          "format fs=ntfs quick label=""$targetLabel""",
          "assign letter=${letter}"
        )
        $dpNtfsOk = Invoke-DiskpartScript $dpCmdsNtfs
        if (-not $dpNtfsOk -and $script:lastDiskpartDiagnostic) {
          throw "Falha ao recriar particao no disco $diskNo via diskpart ($($script:lastDiskpartDiagnostic))."
        }
        if ($dpNtfsOk) {
          Start-Sleep -Milliseconds 500
          if ($exePath -and (Test-Path $exePath)) {
            $success = Invoke-Fat32FormatTool '${letter}' $exePath
          }
          if (-not $success) {
            try {
              Close-ExplorerWindows '${letter}'
              Format-Volume -DriveLetter '${letter}' -FileSystem FAT32 -NewFileSystemLabel $targetLabel -Force -Confirm:$false -ErrorAction Stop | Out-Null
              $success = $true
            } catch {
              $fmtExe = Join-Path $env:SystemRoot 'System32\format.com'
              $fmtOut = "Y" | & $fmtExe '${letter}:' /FS:FAT32 "/V:$targetLabel" /Q /X /Y 2>&1
              if ($LASTEXITCODE -eq 0) { $success = $true }
            }
          }
        }
      }

      if (-not $success) {
        throw "Nao foi possivel formatar a particao recriada em FAT32."
      }
    }
  } else {
    "Formatando unidade (> 32 GB) usando fat32format.exe..." | Out-File -FilePath $log -Append -Encoding utf8
    if (-not $exePath -or -not (Test-Path $exePath)) {
      throw "Para unidades maiores que 32 GB é necessário o utilitário fat32format.exe."
    }

    # A particao entregue ao fat32format e criada SEM sistema de arquivos, de proposito.
    # O fat32format escreve setores direto no volume (\\.\X:), e o Windows so libera essa
    # escrita quando nenhum sistema de arquivos esta montado ali. A pre-formatacao NTFS que
    # existia aqui foi acrescentada na 2.12.62 apenas para suprimir o modal "Formate o disco
    # na unidade X:" e devolvia justamente o estado que bloqueia a gravacao com
    # GetLastError()=5. O modal nao e ruido: aberto, ele desfaz o preparo (ver
    # Suspend-ShellHardwareDetection e Close-FormatPrompt).
    $script:formatPromptPossible = $true
    Suspend-ShellHardwareDetection
    $recreated = $false
    $rawPartitionCmds = @(
      "select disk $diskNo",
      "clean",
      "convert mbr",
      "create partition primary",
      "active",
      "assign letter=${letter}"
    )

    $vol = Get-Volume -DriveLetter '${letter}' -ErrorAction SilentlyContinue
    if ($needsNewTable -or -not $vol) {
      $recreateReason = if ($needsNewTable) { 'Recriando a tabela de particoes (MBR, particao unica) via diskpart...' } else { 'Volume não encontrado; inicializando particao limpa via diskpart...' }
      $recreateReason | Out-File -FilePath $log -Append -Encoding utf8
      Close-ExplorerWindows '${letter}'
      & $mountvol '${letter}:\' '/D' 2>$null
      $dpOk = Invoke-DiskpartScript $rawPartitionCmds
      if (-not $dpOk) {
        $dpSuffix = if ($script:lastDiskpartDiagnostic) { " ($($script:lastDiskpartDiagnostic))" } else { '' }
        throw "Falha ao recriar particao no disco $diskNo via diskpart$dpSuffix."
      }
      $recreated = $true
      Start-Sleep -Milliseconds 1500
    }

    $success = Invoke-Fat32FormatTool '${letter}' $exePath
    if (-not $success -and -not $recreated) {
      "Tentativa inicial com fat32format falhou. Recriando a particao sem sistema de arquivos via diskpart..." | Out-File -FilePath $log -Append -Encoding utf8
      Close-ExplorerWindows '${letter}'
      & $mountvol '${letter}:\' '/D' 2>$null
      $dpOk = Invoke-DiskpartScript $rawPartitionCmds
      if ($dpOk) {
        $recreated = $true
        Start-Sleep -Milliseconds 1500
        $success = Invoke-Fat32FormatTool '${letter}' $exePath
      } elseif ($script:lastDiskpartDiagnostic) {
        throw "Falha ao recriar particao no disco $diskNo via diskpart ($($script:lastDiskpartDiagnostic))."
      }
    }

    if (-not $success) {
      if ($recreated) {
        # Nos deixamos a particao sem sistema de arquivos; nao devolver o HD ao usuario
        # em estado RAW, que o Windows mostra como "precisa ser formatado".
        "Formatacao FAT32 falhou; devolvendo a particao a NTFS para a unidade continuar utilizavel..." | Out-File -FilePath $log -Append -Encoding utf8
        Invoke-DiskpartScript @(
          "select disk $diskNo",
          "select partition 1",
          "format fs=ntfs quick label=""$targetLabel""",
          "assign letter=${letter}"
        ) | Out-Null
      }
      if ($script:lastFat32Error -eq 'ACESSO_NEGADO') {
        $cfaHint = ''
        if ($script:cfaManualAllowNeeded) {
          $cfaHint = " O acesso controlado a pastas (protecao contra ransomware do Windows) esta ligado e nao foi possivel liberar o fat32format.exe automaticamente, o que costuma indicar Defender gerenciado por politica. Abra Seguranca do Windows > Protecao contra virus e ameacas > Protecao contra ransomware > Permitir um aplicativo pelo acesso controlado a pastas e adicione: $exePath"
        }
        throw "O Windows negou a escrita direta na unidade ${letter}: (acesso negado). Nao e janela do Explorer aberta: o volume chegou a ser aberto e travado. Verifique se o disco tem chave de protecao contra gravacao no gabinete, se ha politica de bloqueio de escrita em discos removiveis nesta maquina, ou se um antivirus esta protegendo o volume. O diagnostico do disco esta no log acima.$cfaHint"
      }
      throw "fat32format falhou. Feche qualquer programa ou janela do Explorer e tente novamente."
    }
  }

  # O fat32format desmonta o volume no fim e quem remonta e o Windows; uma unica espera
  # de 500 ms acusava "sistema de arquivos indeterminado" em disco que formatou certo.
  $verifyVol = $null
  for ($wait = 1; $wait -le 10; $wait++) {
    Start-Sleep -Milliseconds 500
    $verifyVol = Get-Volume -DriveLetter '${letter}' -ErrorAction SilentlyContinue
    if ($verifyVol -and $verifyVol.FileSystem -and $verifyVol.FileSystem.ToUpperInvariant() -eq 'FAT32') {
      break
    }
  }
  if (-not $verifyVol -or -not $verifyVol.FileSystem -or $verifyVol.FileSystem.ToUpperInvariant() -ne 'FAT32') {
    throw "A unidade foi formatada, mas o sistema de arquivos resultante foi $(if ($verifyVol) { $verifyVol.FileSystem } else { 'indeterminado' }); esperado FAT32."
  }
  if ($verifyVol -and $targetLabel -and ($verifyVol.FileSystemLabel -ne $targetLabel)) {
    Set-Volume -DriveLetter '${letter}' -NewFileSystemLabel $targetLabel -ErrorAction SilentlyContinue
  }

  # FAT32 certo nao basta: o console le o disco pela tabela de particoes. O portao do preparo
  # (xboxDiskLayoutPolicy.ts) repete esta regra no app; aqui ela roda no processo que acabou de
  # mexer no disco. Update-Disk refresca o cache do Storage Management, que pode nao ter visto o
  # diskpart.
  Update-Disk -Number $diskNo -ErrorAction SilentlyContinue
  $finalDisk = Get-Disk -Number $diskNo -ErrorAction Stop
  $finalPartitions = @(Get-Partition -DiskNumber $diskNo -ErrorAction Stop)
  $finalProblem = Get-XboxLayoutProblem $finalDisk $finalPartitions
  if ($finalProblem) {
    throw "A formatacao terminou, mas o Xbox 360 nao vai ler o disco: $finalProblem."
  }
  $finalPartition = $finalPartitions[0]
  if (Get-Fat32MbrTypeProblem $finalPartition) {
    $finalPartition = Repair-Fat32MbrType $diskNo $finalPartition
    $typeProblem = Get-Fat32MbrTypeProblem $finalPartition
    if ($typeProblem) {
      throw "A formatacao terminou, mas o Xbox 360 nao vai ler o disco: $typeProblem. O Windows recusou corrigir o tipo da particao neste dispositivo; use outro pendrive ou HD."
    }
  }
  "Layout final: MBR, 1 particao, tipo $($finalPartition.MbrType), offset $($finalPartition.Offset)." | Out-File -FilePath $log -Append -Encoding utf8
  # Lida por readFormattedPartitionBytes(): recriar a tabela muda o tamanho que o app confere.
  "Particao final: $([int64]$finalPartition.Size) bytes" | Out-File -FilePath $log -Append -Encoding utf8
  "Formatação FAT32 concluída com sucesso." | Out-File -FilePath $log -Append -Encoding utf8
} catch {
  ($_ | Out-String) | Out-File -FilePath $log -Append -Encoding utf8
  Close-ExplorerWindows '${letter}'
  exit 1
} finally {
  # O PowerShell roda o finally antes de efetivar o 'exit 1' do catch, entao a liberacao
  # no Defender tambem e desfeita quando a formatacao falha.
  Restore-Fat32RawWriteProtection $exePath
  # O modal pode ter sido aberto antes da suspensao valer ou apesar dela; fecha-lo so depois de
  # religar o servico pega tambem um aberto nesse meio-tempo.
  Resume-ShellHardwareDetection
  if ($script:formatPromptPossible) { Close-FormatPrompt '${letter}' }
}

Close-ExplorerWindows '${letter}'
exit 0`;
}

function runCommand(
  command: string,
  args: string[],
  opts: { stdin?: string } = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d) => { stdout += d.toString(); });
    child.stderr?.on("data", (d) => { stderr += d.toString(); });
    if (opts.stdin != null) {
      child.stdin?.write(opts.stdin);
      child.stdin?.end();
    }
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

/**
 * Writes a .ps1 with a UTF-8 BOM. Windows PowerShell 5.1 reads a `-File` script
 * without BOM in the ANSI code page, so every accented character of the script
 * text (messages, and paths like `C:\Users\João` embedded in it) turns into
 * two and a path with an accent no longer resolves.
 * [[electron-main-mensagens-do-formatador-elevado-chegam-com-acentos-corrompidos_2026-10-08T21-40]]
 */
export function writePowerShellScript(filePath: string, script: string): void {
  fs.writeFileSync(filePath, "\uFEFF" + script, "utf8");
}

export function readLogTail(logPath: string, limit = 1500): string {
  try {
    const data = fs.readFileSync(logPath, "utf8").trim();
    const lines = data.split("\n").map((l) => l.trimEnd()).filter((l) => l);
    const text = lines.join("\n");
    return text.length > limit ? text.slice(-limit) : text;
  } catch {
    return "";
  }
}

/**
 * Builds the outer script that relaunches `ps1Path` elevated. `psExe` is the
 * interpreter already resolved by the caller, so the elevated child is the same
 * PowerShell the unelevated parent is running — the nested `Start-Process` must
 * not repeat the %PATH% lookup on its own.
 */
export function buildElevationScript(ps1Path: string, psExe: string): string {
  const escapedPs1 = ps1Path.replace(/'/g, "''");
  const escapedExe = psExe.replace(/'/g, "''");
  return (
    `try { $p = Start-Process '${escapedExe}' -Verb RunAs -PassThru -Wait -WindowStyle Hidden ` +
    `-ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','${escapedPs1}'; ` +
    `Write-Output $p.ExitCode } catch { Write-Output 'CANCELLED' }`
  );
}

/** Runs a .ps1 file elevated (UAC). Returns exit code and whether UAC was cancelled. */
export async function runPs1Elevated(
  ps1Path: string,
): Promise<{ code: number; stdout: string; stderr: string; cancelled: boolean }> {
  const psExe = powerShellExe();
  // Elevation only ever runs the verified copy in System32. A bare name here
  // would send the nested Start-Process back to %PATH% inside the elevated
  // child, where a planted powershell.exe would gain administrator rights from
  // a UAC prompt the user approved for the format.
  if (!isResolvedSystemExe(psExe)) {
    throw new Error(powerShellMissingMessage());
  }
  const outerScript = buildElevationScript(ps1Path, psExe);
  const result = await runCommand(psExe, [
    "-NoProfile", "-NonInteractive", "-Command", outerScript,
  ]);
  const out = result.stdout.trim();
  const cancelled = out.includes("CANCELLED");
  let code = result.code;
  if (!cancelled) {
    for (const token of out.split(/\s+/)) {
      if (/^-?\d+$/.test(token)) { code = parseInt(token, 10); break; }
    }
  }
  return { ...result, code, cancelled };
}

function driveLetterFromRoot(driveRoot: string): string {
  const m = driveRoot.trim().match(/^([A-Za-z]):/);
  if (!m) throw new Error(`Invalid Windows drive path: ${driveRoot}`);
  return m[1].toUpperCase();
}

export function resolveFat32FormatExe(): string | null {
  if (process.platform !== "win32") return null;

  const candidates = [
    path.join(getBundledRoot(), "fat32format.exe"),
    path.join(getBundledRoot(), "tools", "fat32format.exe"),
    path.join(getRepoRoot(), "dist", "tools", "fat32format.exe"),
    path.join(getRepoRoot(), "dist", "win-unpacked", "fat32format.exe"),
    path.join(getRepoRoot(), "tools", "fat32format", "fat32format.exe"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

async function formatWindowsFat32(
  driveRoot: string,
  label: string,
  onProgress: FormatProgressCallback,
  guard?: WindowsFormatGuard,
): Promise<FormatVolumeResult> {
  const letter = driveLetterFromRoot(driveRoot);
  const { expectedVolumeGuid, expectedVolumeBytes } = validateWindowsFormatGuard(guard);
  const exe = resolveFat32FormatExe();
  const ts = Date.now();
  const ps1Path = path.join(os.tmpdir(), `godsend_fat32_${ts}.ps1`);
  const logPath = `${ps1Path}.log`;
  let partitionBytes: number | undefined;

  onProgress({ status: "Preparando dispositivo…", percent: 4 });

  try {
    onProgress({
      status: "Formatando para FAT32… Se o Windows pedir para formatar o disco, clique em Cancelar.",
      percent: 8,
    });
    const innerScript = buildGuardedWindowsFat32Script(
      letter,
      exe || "",
      logPath,
      {
        expectedVolumeGuid,
        expectedVolumeBytes,
      },
      label,
    );
    writePowerShellScript(ps1Path, innerScript);

    const { code, cancelled } = await runPs1Elevated(ps1Path);
    const detail = readLogTail(logPath, 2500);

    if (cancelled) {
      throw new Error("Formatação cancelada (a elevação de Administrador foi negada).");
    }
    if (code !== 0) {
      if (!exe && /32\s*GB|34359738368/i.test(detail)) {
        throw new Error(
          `${detail}\n\nExecute "node scripts/download-fat32format.js" ou posicione fat32format.exe junto ao aplicativo.`,
        );
      }
      throw new Error(
        detail || "A formatação falhou. Feche outros programas usando o dispositivo e tente novamente.",
      );
    }
    const fullLog = readLogTail(logPath, Number.POSITIVE_INFINITY);
    partitionBytes = readFormattedPartitionBytes(fullLog);
    const diskpartRecovery = readDiskpartRescanRecovery(fullLog);
    if (diskpartRecovery) {
      appendAppEvent("BADAVATAR", `formatacao ${letter}: ${diskpartRecovery}`);
    }
    const cacheRecovery = readStorageCacheRecovery(fullLog);
    if (cacheRecovery) {
      appendAppEvent("BADAVATAR", `formatacao ${letter}: ${cacheRecovery}`);
    }
  } finally {
    for (const p of [ps1Path, logPath]) {
      try { fs.unlinkSync(p); } catch { /* best-effort cleanup */ }
    }
  }

  onProgress({ status: "Remounting drive…", percent: 12 });
  const closeScript = [
    `Get-Volume -DriveLetter '${letter}' -ErrorAction SilentlyContinue | Out-Null;`,
    `try {`,
    `  $shell = New-Object -ComObject Shell.Application`,
    `  foreach ($win in $shell.Windows()) {`,
    `    $loc = [string]$win.LocationURL`,
    `    $name = [string]$win.LocationName`,
    `    if ($loc -like "*${letter}:*" -or $loc -like "*${letter}%3A*" -or $name -like "${letter}:*") {`,
    `      $win.Quit()`,
    `    }`,
    `  }`,
    `} catch {}`,
  ].join("\r\n");
  // Best effort: the drive is already formatted, so failing to close windows is not a failure.
  await runCommand(powerShellExe(), [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    closeScript,
  ]).catch(() => {});
  return { partitionBytes };
}

async function macPartitionDevice(mountPoint: string): Promise<string> {
  const { code, stdout } = await runCommand("diskutil", ["info", "-plist", mountPoint]);
  if (code !== 0) throw new Error("Could not read drive info for formatting.");

  const devMatch = stdout.match(/DeviceIdentifier<\/key>\s*<string>(disk\d+s\d+)<\/string>/);
  if (devMatch?.[1]) return devMatch[1];

  const devNode = await runCommand("diskutil", ["info", mountPoint]);
  const line = devNode.stdout.match(/Device Node:\s+(\S+)/);
  if (line?.[1]) return line[1].replace("/dev/", "");

  throw new Error("Could not determine partition device for formatting.");
}

async function formatDarwinFat32(
  driveRoot: string,
  label: string,
  onProgress: FormatProgressCallback,
): Promise<void> {
  const mountPoint = driveRoot.replace(/\/$/, "");
  const dev = await macPartitionDevice(mountPoint);
  const rawDev = dev.startsWith("/dev/") ? dev : `/dev/r${dev}`;

  onProgress({ status: "Unmounting drive…", percent: 5 });
  await runCommand("diskutil", ["unmount", mountPoint]);

  onProgress({ status: "Formatting to FAT32…", percent: 8 });
  // newfs_msdos supports large FAT32 volumes (FAT32B / -F 32).
  let result = await runCommand("newfs_msdos", ["-F", "32", "-v", label, rawDev]);
  if (result.code !== 0) {
    result = await runCommand("diskutil", ["eraseVolume", "MS-DOS FAT32", label, dev]);
  }
  if (result.code !== 0) {
    throw new Error((result.stderr || result.stdout).trim() || "Format failed.");
  }

  onProgress({ status: "Remounting drive…", percent: 12 });
  await runCommand("diskutil", ["mount", dev]);
}

async function linuxBlockDevice(mountPoint: string): Promise<string> {
  const r = await runCommand("findmnt", ["-n", "-o", "SOURCE", "--target", mountPoint]);
  if (r.code === 0 && r.stdout.trim()) {
    return r.stdout.trim();
  }

  const mounts = fs.readFileSync("/proc/mounts", "utf8");
  const norm = mountPoint.replace(/\/$/, "");
  for (const line of mounts.split("\n")) {
    const parts = line.split(" ");
    if (parts.length >= 2 && parts[1] === norm) {
      return parts[0];
    }
  }
  throw new Error("Could not determine block device for formatting.");
}

async function formatLinuxFat32(
  driveRoot: string,
  label: string,
  onProgress: FormatProgressCallback,
): Promise<void> {
  const mountPoint = driveRoot.replace(/\/$/, "");
  const dev = await linuxBlockDevice(mountPoint);

  onProgress({ status: "Unmounting drive…", percent: 5 });
  const umount = await runCommand("umount", [mountPoint]);
  if (umount.code !== 0) {
    const umountLazy = await runCommand("umount", ["-l", mountPoint]);
    if (umountLazy.code !== 0) {
      throw new Error(
        (umount.stderr || umount.stdout).trim() ||
          "Could not unmount drive. Close files using the USB and try again (may require root).",
      );
    }
  }

  onProgress({ status: "Formatting to FAT32…", percent: 8 });
  const mkfsCandidates: [string, string[]][] = [
    ["mkfs.vfat", ["-F", "32", "-n", label, dev]],
    ["mkfs.fat", ["-F", "32", "-n", label, dev]],
  ];

  let lastErr = "";
  for (const [cmd, args] of mkfsCandidates) {
    const result = await runCommand(cmd, args).catch(() => ({
      code: 1,
      stdout: "",
      stderr: `${cmd} not found`,
    }));
    if (result.code === 0) {
      onProgress({ status: "Remounting drive…", percent: 12 });
      await runCommand("mount", [dev, mountPoint]).catch(() => ({ code: 0, stdout: "", stderr: "" }));
      return;
    }
    lastErr = (result.stderr || result.stdout).trim();
  }

  throw new Error(
    lastErr ||
      "mkfs.vfat failed. Install dosfstools (mkfs.vfat) and run GODsend as root for formatting.",
  );
}

/** Format a mounted USB volume as FAT32 (any capacity supported on each OS). */
export async function formatVolumeFat32(
  driveRoot: string,
  onProgress: FormatProgressCallback,
  label = "BADAVATAR",
  windowsGuard?: WindowsFormatGuard,
): Promise<FormatVolumeResult> {
  onProgress({ status: "Formatting drive to FAT32…", percent: 3 });

  if (process.platform === "win32") {
    return formatWindowsFat32(driveRoot, label, onProgress, windowsGuard);
  }
  if (process.platform === "darwin") {
    await formatDarwinFat32(driveRoot, label, onProgress);
    return {};
  }
  if (process.platform === "linux") {
    await formatLinuxFat32(driveRoot, label, onProgress);
    return {};
  }

  throw new Error(`FAT32 formatting is not supported on ${process.platform}.`);
}

export function formatToolAvailable(): boolean {
  if (process.platform === "win32") {
    return resolveFat32FormatExe() != null || true; // PowerShell fallback
  }
  return process.platform === "darwin" || process.platform === "linux";
}
