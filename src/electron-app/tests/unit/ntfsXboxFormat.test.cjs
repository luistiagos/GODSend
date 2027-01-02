const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  XBOX_ONE_SERIES_NTFS_SIDS,
  buildGuardedWindowsNtfsXeniaScript,
  executeWindowsNtfsXeniaSetup,
  readNtfsFinalDriveLetter,
  readNtfsFinalPartitionBytes,
  readNtfsFinalPartitionStyle,
  validateUnassignedDiskGuard,
} = require("../../infrastructure/ntfsXboxFormat.js");
const {
  buildNtfsAclAuditScript,
  evaluateNtfsAclAudits,
  parseNtfsAclAuditJson,
} = require("../../infrastructure/ntfsAclVerifier.js");

const fat32Format = require("../../infrastructure/fat32Format.js");
const serverLog = require("../../infrastructure/serverLog.js");
const { formatErrorForUser, hasTechnicalErrorLeak } = require("../../infrastructure/userFriendlyError.js");
const { powerShellExe } = require("../../infrastructure/windowsSystemExecutables.js");

const VALID_VOLUME_GUARD = {
  expectedVolumeGuid: "\\\\?\\Volume{12345678-1234-1234-1234-1234567890ab}\\",
  expectedVolumeBytes: 64 * 1024 ** 3,
};

test("script elevado usa apenas SIDs numericos universais (sem nomes localizados de grupo)", () => {
  const script = buildGuardedWindowsNtfsXeniaScript({
    target: { kind: "volume", driveLetter: "E", guard: VALID_VOLUME_GUARD },
    formatDrive: true,
    label: "XENIA_USB",
    logPath: "C:\\Temp\\xenia.log",
  });

  // Todos os SIDs obrigatorios presentes
  assert.ok(script.includes(XBOX_ONE_SERIES_NTFS_SIDS.ALL_APPLICATION_PACKAGES));
  assert.ok(script.includes(XBOX_ONE_SERIES_NTFS_SIDS.ALL_RESTRICTED_APPLICATION_PACKAGES));
  assert.ok(script.includes(XBOX_ONE_SERIES_NTFS_SIDS.EVERYONE));
  assert.ok(script.includes(XBOX_ONE_SERIES_NTFS_SIDS.ADMINISTRATORS));
  assert.ok(script.includes(XBOX_ONE_SERIES_NTFS_SIDS.SYSTEM));

  // Nunca usar nomes textuais localizados em comandos icacls (falham em Windows PT-BR)
  assert.equal(script.includes("ALL APPLICATION PACKAGES"), false);
  assert.doesNotMatch(script, /\/grant[^;\r\n]*(?:ALL APPLICATION PACKAGES|\bEveryone\b|\bTodos\b)/i);

  // Valida sintaxe PowerShell real do script gerado (sem executa-lo)
  if (process.platform === "win32") {
    const { execFileSync } = require("node:child_process");
    const { powerShellExe } = require("../../infrastructure/windowsSystemExecutables.js");
    const check = execFileSync(
      powerShellExe(),
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$code = [Console]::In.ReadToEnd(); $errors = $null; [void][System.Management.Automation.Language.Parser]::ParseInput($code, [ref]$null, [ref]$errors); if ($errors.Count -gt 0) { $errors | ForEach-Object { $_.Message }; exit 1 }",
      ],
      { input: script, encoding: "utf8" },
    );
    assert.equal(check.trim(), "");
  }

  // Guardas de seguranca obrigatorias contra disco 0, interno, boot/system
  assert.match(script, /\$diskNo -eq 0 -or \$disk\.BusType -ne 'USB' -or \$disk\.IsBoot -or \$disk\.IsSystem/);
  assert.match(script, /Normalize-VolumeGuid \$currentVolumeGuid/);

  // Escolha automatica MBR (<= 2 TiB) vs GPT (> 2 TiB)
  assert.match(script, /\$wantStyle = if \(\[double\]\$disk\.Size -gt \[double\]\$mbrMaxBytes\) \{ 'gpt' \} else \{ 'mbr' \}/);
  assert.match(script, /convert \$wantStyle/);
  assert.match(script, /format fs=ntfs quick/);

  // Remove regras Deny e pula pastas protegidas do Windows
  assert.match(script, /\/remove:d/);
  assert.match(script, /system volume information/);
  assert.match(script, /\$recycle\.bin/);
});

test("modo sem formatar exige NTFS existente e usa takeown para arquivos orfaos", () => {
  const script = buildGuardedWindowsNtfsXeniaScript({
    target: { kind: "volume", driveLetter: "F", guard: VALID_VOLUME_GUARD },
    formatDrive: false,
    logPath: "C:\\Temp\\xenia-perms.log",
  });

  assert.match(script, /\$doFormat = \$false/);
  assert.match(script, /takeown\.exe/);
  assert.match(script, /icacls\.exe/);
  assert.match(script, /\/inheritance:e/);
});

test("disco USB sem letra (formato XboxFS / RAW) exige formatDrive=true e valida diskNumber > 0", () => {
  assert.throws(
    () =>
      buildGuardedWindowsNtfsXeniaScript({
        target: {
          kind: "unassigned-disk",
          guard: { diskNumber: 2, expectedDiskBytes: 1000 * 1024 ** 3, expectedDiskUniqueId: "UID-1" },
        },
        formatDrive: false,
        logPath: "C:\\Temp\\x.log",
      }),
    /precisa ser formatado/,
  );

  assert.throws(
    () => validateUnassignedDiskGuard({ diskNumber: 0, expectedDiskBytes: 500 * 1024 ** 3, expectedDiskUniqueId: "UID-0" }),
    /disco físico 0/i,
  );
  assert.throws(
    () => validateUnassignedDiskGuard({ diskNumber: 2, expectedDiskBytes: 500 * 1024 ** 3 }),
    /identificador único/i,
  );

  const script = buildGuardedWindowsNtfsXeniaScript({
    target: {
      kind: "unassigned-disk",
      guard: { diskNumber: 2, expectedDiskBytes: 4 * 1024 ** 4, expectedDiskUniqueId: "USB-4TB-UID" },
    },
    formatDrive: true,
    logPath: "C:\\Temp\\xenia-recovery.log",
  });
  assert.match(script, /\$diskNo = \[int\]2/);
  assert.match(script, /USB-4TB-UID/);
  assert.match(script, /online disk noerr/);
  assert.match(script, /attributes disk clear readonly noerr/);
});

test("parsers de log extraem letra final, estilo MBR/GPT e tamanho da particao", () => {
  const sampleLog = [
    "\uFEFF=== xenia-ntfs disk #2 ===",
    "Letra final: G:",
    "Estilo final: GPT",
    "Particao final: 4000785000448 bytes",
  ].join("\r\n");

  assert.equal(readNtfsFinalDriveLetter(sampleLog), "G");
  assert.equal(readNtfsFinalPartitionStyle(sampleLog), "GPT");
  assert.equal(readNtfsFinalPartitionBytes(sampleLog), 4000785000448);
});

test("auditoria de ACL reprova Deny, heranca bloqueada, S-1-15-2-1 ausente ou probe sem heranca", () => {
  const auditScript = buildNtfsAclAuditScript(["E:\\", "E:\\Games"]);
  assert.match(auditScript, /S-1-15-2-1/);
  assert.match(auditScript, /SecurityIdentifier/);
  // Zero Add-Type / csc.exe
  assert.equal(auditScript.includes("Add-Type"), false);

  const baseOk = [
    { path: "E:\\", exists: true, isDirectory: true, inheritanceProtected: true, hasAllAppPackages: true, hasRestrictedPackages: true, hasEveryone: true, hasDenyRule: false },
    { path: "E:\\Games", exists: true, isDirectory: true, inheritanceProtected: false, hasAllAppPackages: true, hasRestrictedPackages: true, hasEveryone: true, hasDenyRule: false },
    { path: "E:\\Content\\0000000000000000", exists: true, isDirectory: true, inheritanceProtected: false, hasAllAppPackages: true, hasRestrictedPackages: true, hasEveryone: true, hasDenyRule: false },
    { path: "E:\\Games\\probe.tmp", exists: true, isDirectory: false, inheritanceProtected: false, hasAllAppPackages: true, hasRestrictedPackages: true, hasEveryone: true, hasDenyRule: false },
  ];

  const pass = evaluateNtfsAclAudits(baseOk, "E:\\Games\\probe.tmp");
  assert.equal(pass.verified, true);
  assert.equal(pass.probeInherited, true);
  assert.deepEqual(pass.reasons, []);

  // Regra Deny bloqueia mesmo com Allow presente
  const withDeny = baseOk.map((a, i) => (i === 1 ? { ...a, hasDenyRule: true } : a));
  assert.equal(evaluateNtfsAclAudits(withDeny, "E:\\Games\\probe.tmp").verified, false);

  // Heranca bloqueada na subpasta Games reprova
  const brokenInherit = baseOk.map((a, i) => (i === 1 ? { ...a, inheritanceProtected: true } : a));
  assert.equal(evaluateNtfsAclAudits(brokenInherit, "E:\\Games\\probe.tmp").verified, false);

  // Arquivo probe nao herdou S-1-15-2-1 reprova
  const brokenProbe = baseOk.map((a, i) => (i === 3 ? { ...a, hasAllAppPackages: false } : a));
  const resBrokenProbe = evaluateNtfsAclAudits(brokenProbe, "E:\\Games\\probe.tmp");
  assert.equal(resBrokenProbe.verified, false);
  assert.equal(resBrokenProbe.probeInherited, false);

  // Parser JSON lida tanto com objeto unico quanto array
  assert.equal(parseNtfsAclAuditJson(JSON.stringify(baseOk[0])).length, 1);
  assert.equal(parseNtfsAclAuditJson(JSON.stringify(baseOk)).length, 4);
});

// ---- o Windows monta a letra, mas o Get-Partition nao devolve a particao (mesmo erro do chamado #687) ----

const VOLUME_E = { kind: "volume", driveLetter: "E", guard: VALID_VOLUME_GUARD };
const DISK_4 = {
  kind: "unassigned-disk",
  guard: { diskNumber: 4, expectedDiskBytes: 64 * 1024 ** 3, expectedDiskUniqueId: "UID-SECRETO" },
};

/**
 * Roda o script gerado INTEIRO no PowerShell, com tudo que toca o Windows trocado por dubles. Eles entram
 * depois das funcoes do script e antes do corpo, entao valem no lugar delas; e o %SystemRoot% aponta para
 * uma pasta vazia, para que nem um comando esquecido chegue ao diskpart de verdade.
 * `misses`: quantas consultas de particao falham em cada fase (validacao, formatado, final).
 */
async function runXeniaScript({ target = VOLUME_E, formatDrive = true, misses = {}, setup = "" }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xenia-part-"));
  const q = (value) => `'${value.replace(/'/g, "''")}'`;
  const logPath = path.join(dir, "xenia.log");
  const tracePath = path.join(dir, "trace.txt");
  const ps1Path = path.join(dir, "xenia.ps1");
  const script = buildGuardedWindowsNtfsXeniaScript({ target, formatDrive, logPath });
  const main = script.indexOf("\ntry {\n") + 1;
  assert.ok(main > 0, "corpo do script encontrado");
  const body = script.slice(main);
  assert.ok(!/&\s*\$|\.exe'\s*$/m.test(body), "o corpo so chama executaveis pelas funcoes trocadas");
  const stubs = [
    `$env:SystemRoot = ${q(dir)}`,
    `function Trace([string]$what) { [System.IO.File]::AppendAllText(${q(tracePath)}, $what + ' ') }`,
    "$script:phase = 'validacao'",
    `$script:misses = @{ validacao = ${misses.validacao || 0}; formatado = ${misses.formatado || 0}; final = ${misses.final || 0} }`,
    `$guid = ${q(VALID_VOLUME_GUARD.expectedVolumeGuid)}`,
    "$mountvol = { Trace 'mountvol'; $guid }",
    "function Close-ExplorerWindows { }",
    "function Invoke-DiskpartScript([string[]]$commands) { Trace 'diskpart'; $script:phase = 'formatado'; return $true }",
    "function Invoke-SystemTool { $script:phase = 'final'; return 0 }",
    "function Join-Path($Path, $ChildPath) { \"$Path\\$ChildPath\" }",
    "function Test-Path { $true }",
    "function New-Item { throw 'nada pode ser criado em disco' }",
    "function Get-ChildItem { }",
    "function Get-Item { }",
    "function Start-Sleep { }",
    "function Update-Disk { }",
    "function Update-HostStorageCache { [CmdletBinding()] param([switch]$AsJob) Trace 'refresh'; if ($AsJob) { 'job' } }",
    // O prazo das consultas e testado em fat32FormatGuard.test.cjs; aqui a funcao so chama o duble.
    "function Invoke-StorageQuery([string]$command, [hashtable]$params = @{}) { & $command @params -ErrorAction Stop }",
    // $null e a resposta do Wait-Job quando o prazo acaba.
    "$script:waitJob = 'job'",
    "function Wait-Job { param($Job, [int]$Timeout) if (-not $Timeout) { throw 'espera sem prazo' } $script:waitJob }",
    "function Receive-Job { [CmdletBinding()] param($Job) }",
    "$usb = [pscustomobject]@{ Number = 4; FriendlyName = 'USB'; BusType = 'USB'; PartitionStyle = 'MBR'; Size = 68719476736; OperationalStatus = 'Online'; SerialNumber = 'SERIE-SECRETA'; UniqueId = 'UID-SECRETO'; IsBoot = $false; IsSystem = $false; IsOffline = $false; IsReadOnly = $false }",
    "$nova = [pscustomobject]@{ DiskNumber = 4; PartitionNumber = 1; DriveLetter = [char]'E'; Type = 'IFS'; Size = [int64]68719476736; AccessPaths = @('E:\\', $guid) }",
    // Sem AccessPaths: com GUID vazio, nao pode ser apontada como dona do volume.
    "$semLetra = [pscustomobject]@{ DiskNumber = 4; DriveLetter = [char]0; Size = [int64]68719476736; AccessPaths = $null }",
    "function Get-Disk { [CmdletBinding()] param([int]$Number = -1) $usb }",
    "function Get-Volume { [CmdletBinding()] param($DriveLetter) [pscustomobject]@{ FileSystem = 'NTFS'; DriveType = 'Removable'; Size = 68719476736; HealthStatus = 'Healthy'; OperationalStatus = 'OK' } }",
    "function Get-Service { [CmdletBinding()] param($Name) [pscustomobject]@{ Status = 'Running' } }",
    // Particoes do disco pelo Win32, a segunda via do disco sem letra. Vazio: nao ha letra nenhuma.
    "$script:win32Parts = @()",
    "function Get-CimInstance { [CmdletBinding()] param($ClassName, $Filter, $OperationTimeoutSec)",
    "  if ($ClassName -ne 'Win32_DiskPartition') { return [pscustomobject]@{ FileSystem = 'NTFS'; DriveType = 2 } }",
    "  Trace 'win32'",
    "  if ($Filter -ne 'DiskIndex=4') { throw \"disco errado: $Filter\" }",
    "  return $script:win32Parts",
    "}",
    "function Get-CimAssociatedInstance { [CmdletBinding()] param($InputObject, $ResultClassName, $OperationTimeoutSec)",
    "  if ($ResultClassName -eq 'Win32_LogicalDisk') { return [pscustomobject]@{ DeviceID = 'E:' } }",
    "  [pscustomobject]@{ DiskIndex = 4; Type = 'Unknown'; Size = 68719476736; StartingOffset = 1048576 }",
    "}",
    "function Get-Partition { [CmdletBinding()] param($DriveLetter, [int]$DiskNumber = -1)",
    "  $by = if ($PSBoundParameters.ContainsKey('DriveLetter')) { 'DriveLetter' } elseif ($DiskNumber -ge 0) { 'DiskNumber' } else { '' }",
    "  if (-not $by) { return $semLetra }",
    "  Trace $by",
    "  if ($script:misses[$script:phase] -gt 0) {",
    "    $script:misses[$script:phase]--",
    "    Write-Error -Message \"Nenhum objeto MSFT_Partition encontrado com a propriedade '$by'.\" -ErrorId \"CmdletizationQuery_NotFound_$by\" -Category ObjectNotFound",
    "    return",
    "  }",
    // Disco sem letra: antes do diskpart so ha nele o que o teste puser em $script:arrival.
    "  if ($by -eq 'DiskNumber' -and $script:phase -eq 'validacao' -and -not $targetLetter) { if ($script:arrival) { return $script:arrival } return }",
    "  return $nova",
    "}",
    setup,
    "",
  ].join("\n");
  try {
    fat32Format.writePowerShellScript(ps1Path, script.slice(0, main) + stubs + body);
    const status = await new Promise((resolve, reject) => {
      const child = spawn(powerShellExe(), [
        "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", ps1Path,
      ], { windowsHide: true, stdio: "ignore", timeout: 120_000 });
      child.on("error", reject);
      child.on("close", resolve);
    });
    // O que executeWindowsNtfsXeniaSetup manda para a telemetria e para a tela.
    const sent = fat32Format.readLogTail(logPath, 2500);
    return {
      status,
      log: fs.readFileSync(logPath, "utf8"),
      sent,
      screen: formatErrorForUser(new Error(sent), { area: "drive-maintenance", driveRoot: "E:\\" }),
      trace: fs.readFileSync(tracePath, "utf8").trim(),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const isWindows = process.platform === "win32";
const onWindows = { skip: isWindows ? false : "execucao PowerShell disponivel somente no Windows", concurrency: 3 };

test("particao que o Windows nao devolve no preparo do Xbox One/Series", onWindows, async (t) => {
  await Promise.all([
    t.test("achada de primeira: segue sem atualizar o cache", async () => {
      const r = await runXeniaScript({});
      assert.equal(r.status, 0, r.log);
      assert.equal(r.trace, "mountvol DriveLetter mountvol DiskNumber diskpart DiskNumber DriveLetter");
      assert.equal(fat32Format.readStorageCacheRecovery(r.log), undefined);
      assert.equal(readNtfsFinalDriveLetter(r.log), "E");
    }),

    t.test("validacao acha na segunda consulta: segue, com o GUID conferido de novo antes do diskpart", async () => {
      const r = await runXeniaScript({ misses: { validacao: 1 } });
      assert.equal(r.status, 0, r.log);
      assert.equal(r.trace, "mountvol DriveLetter refresh DriveLetter mountvol DiskNumber diskpart DiskNumber DriveLetter");
      assert.equal(
        fat32Format.readStorageCacheRecovery(r.log),
        "Particao da unidade E: encontrada so depois de atualizar o cache (disco 4).",
      );
    }),

    t.test("dispositivo trocado durante a espera da validacao bloqueia o preparo", async () => {
      const r = await runXeniaScript({
        misses: { validacao: 1 },
        setup: "$script:reads = 0\n$mountvol = { Trace 'mountvol'; $script:reads++; if ($script:reads -eq 1) { $guid } else { '\\\\?\\Volume{ffffffff-0000-0000-0000-000000000000}\\' } }",
      });
      assert.equal(r.status, 1);
      assert.equal(r.trace, "mountvol DriveLetter refresh DriveLetter mountvol");
      assert.match(r.log, /A unidade E: mudou antes do preparo/);
      // [[xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55]]
      assert.match(r.screen, /pendrive ou HD \(E:\) mudou depois que você o escolheu.*não apagou nada.*Clique em Atualizar/);
      assert.doesNotMatch(r.screen, /Volume|ffffffff|12345678/);
    }),

    t.test("validacao nunca acha: para sem apagar, com diagnostico no log e texto proprio na tela", async () => {
      const r = await runXeniaScript({ misses: { validacao: 99 } });
      assert.equal(r.status, 1);
      assert.equal(r.trace, "mountvol DriveLetter refresh DriveLetter", "repete uma vez e nao chega ao diskpart");
      assert.match(r.sent, /Get-Partition: volume esperado em nenhuma particao; #4 1 particao\(oes\) letras=\[\]/);
      assert.match(r.sent, /Win32: disco #4 tipo=Unknown/);
      assert.match(r.sent, /CmdletizationQuery_NotFound_DriveLetter/, "o erro original continua na mensagem");
      assert.match(r.sent, /Formatacao iniciada nesta tentativa: nao$/);
      assert.ok(!/SERIE-SECRETA|UID-SECRETO|\0/.test(r.log), "sem numero de serie nem caractere nulo");
      assert.match(r.screen, /pendrive ou HD \(E:\).*não apagou nada.*Reinicie o computador/);
    }),

    t.test("diagnostico no tamanho maximo nao expulsa o erro nem a linha que a tela le", async () => {
      const r = await runXeniaScript({
        misses: { validacao: 99 },
        setup: ["Get-Disk", "Get-Volume", "Get-CimInstance", "Get-Service"]
          .map((name) => `function ${name} { throw ('530 Acesso negado 4 GB ' + 'x' * 5000) }`).join("\n"),
      });
      assert.equal(r.sent.length <= 2500, true);
      assert.match(r.sent, /particao da unidade nao encontrada: diagnostico/, "o diagnostico coube inteiro");
      assert.match(r.sent, /CmdletizationQuery_NotFound_DriveLetter/);
      assert.match(r.screen, /não apagou nada/, "numeros e Acesso negado do diagnostico nao mudam a mensagem");
    }),

    t.test("depois do diskpart, a particao nova so aparece com o cache atualizado: segue sem formatar outra vez", async () => {
      for (const target of [VOLUME_E, DISK_4]) {
        const r = await runXeniaScript({ target, misses: { formatado: 1 } });
        assert.equal(r.status, 0, r.log);
        assert.match(r.trace, /diskpart DiskNumber refresh DiskNumber DriveLetter$/);
        assert.equal(r.trace.match(/diskpart/g).length, 1);
        assert.equal(
          fat32Format.readStorageCacheRecovery(r.log),
          "Particao do disco 4 encontrada so depois de atualizar o cache (disco 4).",
        );
      }
    }),

    t.test("depois do diskpart, a particao nova nunca aparece: a tela nao diz que nada foi apagado", async () => {
      const r = await runXeniaScript({ target: DISK_4, misses: { formatado: 99 } });
      assert.equal(r.status, 1);
      assert.match(r.sent, /CmdletizationQuery_NotFound_DiskNumber/);
      assert.match(r.sent, /volume esperado sem GUID para procurar/);
      assert.match(r.sent, /Formatacao iniciada nesta tentativa: sim$/);
      assert.match(r.screen, /já foi formatado.*Reinicie o computador/);
      assert.doesNotMatch(r.screen, /não apagou|past/i);
    }),

    t.test("conferencia final acha na segunda consulta: o preparo conclui", async () => {
      const r = await runXeniaScript({ misses: { final: 1 } });
      assert.equal(r.status, 0, r.log);
      assert.match(r.trace, /DriveLetter refresh DriveLetter$/);
      assert.equal(readNtfsFinalPartitionBytes(r.log), 68719476736);
    }),

    t.test("conferencia final nunca acha, com formatacao: diz que ja foi formatado", async () => {
      const r = await runXeniaScript({ misses: { final: 99 } });
      assert.equal(r.status, 1);
      assert.match(r.sent, /volume esperado sem GUID para procurar/, "o GUID de antes do clean nao vale mais");
      assert.match(r.screen, /já foi formatado/);
      assert.doesNotMatch(r.screen, /não apagou|past/i);
    }),

    t.test("corrigir permissoes: conferencia final falha sem nunca ter chamado o diskpart", async () => {
      const r = await runXeniaScript({ formatDrive: false, misses: { final: 99 } });
      assert.equal(r.status, 1);
      assert.doesNotMatch(r.trace, /diskpart/);
      assert.match(r.screen, /não apagou nada/);
    }),
  ]);
});

test("disco escolhido como sem letra: so chega ao diskpart quando nenhuma das duas vias acha letra", onWindows, async (t) => {
  const blocked = (r, letters) => {
    assert.equal(r.status, 1, r.log);
    assert.doesNotMatch(r.trace, /diskpart/);
    assert.ok(r.sent.includes(letters), r.sent);
    assert.match(r.sent, /Formatacao iniciada nesta tentativa: nao$/);
  };
  await Promise.all([
    t.test("HD formatado pelo Xbox: nenhuma particao nas duas vias, segue para a formatacao", async () => {
      const r = await runXeniaScript({ target: DISK_4 });
      assert.equal(r.status, 0, r.log);
      assert.equal(r.trace, "refresh DiskNumber win32 diskpart DiskNumber DriveLetter");
      assert.equal(readNtfsFinalDriveLetter(r.log), "E");
    }),

    t.test("montado em E: e o Get-Partition nao responde: o Win32 bloqueia", async () => {
      const r = await runXeniaScript({ target: DISK_4, setup: "$script:win32Parts = @([pscustomobject]@{ DiskIndex = 4 })" });
      blocked(r, "possui letra montada: E: (so o Win32 devolveu)");
      assert.equal(r.trace, "refresh DiskNumber win32");
    }),

    t.test("a particao vem sem a letra associada: o Win32 bloqueia", async () => {
      const r = await runXeniaScript({
        target: DISK_4,
        setup: "$script:arrival = $semLetra\n$script:win32Parts = @([pscustomobject]@{ DiskIndex = 4 })",
      });
      blocked(r, "possui letra montada: E: (so o Win32 devolveu)");
    }),

    t.test("a letra so aparece com o cache atualizado: bloqueia sem precisar do Win32", async () => {
      const r = await runXeniaScript({
        target: DISK_4,
        setup: "function Update-HostStorageCache { [CmdletBinding()] param([switch]$AsJob) Trace 'refresh'; $script:arrival = $nova; 'job' }",
      });
      blocked(r, "possui letra montada: E:.");
      assert.equal(r.trace, "refresh DiskNumber");
    }),

    t.test("o Win32 nao responde: sem prova de que nao ha letra, bloqueia", async () => {
      const r = await runXeniaScript({
        target: DISK_4,
        setup: "function Get-CimInstance { [CmdletBinding()] param($ClassName, $Filter, $OperationTimeoutSec) Write-Error 'WMI fora do ar' }",
      });
      blocked(r, "WMI fora do ar");
    }),

    t.test("atualizar o cache falha ou nao responde: a segunda via ainda decide", async () => {
      for (const [setup, reason] of [
        ["function Receive-Job { [CmdletBinding()] param($Job) Write-Error 'cache indisponivel' }", /Update-HostStorageCache falhou: cache indisponivel/],
        ["$script:waitJob = $null", /Update-HostStorageCache falhou: sem resposta do Windows em 30 s/],
      ]) {
        const [free, mounted] = await Promise.all([
          runXeniaScript({ target: DISK_4, setup }),
          runXeniaScript({ target: DISK_4, setup: `${setup}\n$script:win32Parts = @([pscustomobject]@{ DiskIndex = 4 })` }),
        ]);
        assert.equal(free.status, 0, free.log);
        assert.match(free.log, reason);
        blocked(mounted, "possui letra montada: E: (so o Win32 devolveu)");
      }
    }),
  ]);
});

test("a recuperacao do cache vai para o log do app e o erro leva 2500 caracteres do log", onWindows, async (t) => {
  const events = [];
  t.mock.method(serverLog, "appendAppEvent", (tag, message) => events.push([tag, message]));
  const recovery = "Particao da unidade E: encontrada so depois de atualizar o cache (disco 4).";
  t.mock.method(fat32Format, "runPs1Elevated", async (ps1Path) => {
    fs.writeFileSync(`${ps1Path}.log`, `${recovery}\n${"x".repeat(5000)}\nFormatacao iniciada nesta tentativa: sim\n`);
    return { code: 1, stdout: "1", stderr: "", cancelled: false };
  });
  await assert.rejects(
    executeWindowsNtfsXeniaSetup({ target: VOLUME_E, formatDrive: true }),
    (err) => err.message.length === 2500 && err.message.endsWith("Formatacao iniciada nesta tentativa: sim"),
  );
  assert.deepEqual(events, [["xenia-usb", recovery]]);
});

// ---- cada parada do script chega a tela com a propria orientacao ----
// [[xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55]]

const PREPARE_SCREEN = /na tela “Preparar USB \(Xbox One \/ Series\)”/i;
// Pelo texto do throw. Parada nova sem linha aqui (ou que case com duas) derruba o teste.
const SCRIPT_STOPS = [
  { name: "nao e USB externo (1, 4)", throw: /O destino não é um disco USB externo seguro/, screen: [/entrada USB/, /clique em Atualizar/i] },
  { name: "offline, somente leitura ou dividido (2)", throw: /O disco USB está offline/, screen: [/Atualizar: a lista mostra o motivo/], not: /formatar/i },
  { name: "dispositivo mudou (3, 5, 6, 8)", throw: /mudou antes d/, screen: [/mudou depois que você o escolheu/, /Clique em Atualizar, escolha ele de novo/] },
  { name: "sem letra que esta montado (7)", throw: /já possui letra montada/, letter: true, screen: [/clique em Atualizar/i] },
  { name: "formatar falhou (9)", throw: /Não foi possível formatar/, formatted: true, screen: [/antivírus/, /clique em Atualizar/i] },
  { name: "formatado sem letra (10)", throw: /não atribuiu uma letra/, formatted: true, noDrive: true, screen: [/já foi formatado/, /clique em Atualizar/i] },
  { name: "fora de NTFS (11)", throw: /e não em NTFS/, screen: [/não está em NTFS/, PREPARE_SCREEN, /Formatar e preparar do zero/, /apaga tudo/] },
  { name: "unidade sumiu (12)", throw: /não está acessível após o preparo/, screen: [/bem conectado/, /clique em Atualizar/i] },
  { name: "permissoes (13, 14)", throw: /Falha ao aplicar permissões/, screen: [/permissões/, /antivírus/, PREPARE_SCREEN, /Formatar e preparar do zero/] },
  { name: "formato final errado (15)", throw: /Sistema de arquivos final inesperado/, screen: [PREPARE_SCREEN, /Formatar e preparar do zero/, /outro pendrive ou HD/] },
];

test("cada throw do script NTFS, pelo catch do script no PowerShell, chega a tela com a propria orientacao", onWindows, async () => {
  const source = fs.readFileSync(path.join(__dirname, "../../infrastructure/ntfsXboxFormat.ts"), "utf8");
  const throws = [...source.matchAll(/^\s*throw (".*")\s*$/gm)].map((m) => m[1]);
  assert.ok(throws.length >= 15, `throws no script: ${throws.length}`);
  const runs = throws.map((code) => ({ code, letter: "E" }));
  // Parada 7 quando a letra veio da segunda via (Get-Win32DiskLetters): a tela mostra so a letra.
  runs.push({ code: throws.find((c) => /letra montada/.test(c)), letter: "F", setup: "$existingMounted = @('F: (so o Win32 devolveu)')" });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xenia-throws-"));
  const q = (value) => `'${value.replace(/'/g, "''")}'`;
  // 530 no nome de proposito: o nome do script aparece no texto que chega ao tradutor.
  const ps1Path = path.join(dir, "godsend_xenia_ntfs_1798530892798.ps1");
  const vars = [
    "$ErrorActionPreference = 'Stop'",
    "$diskNo = 4",
    "$disk = [pscustomobject]@{ BusType = 'SCSI' }",
    "$targetLetter = 'E'",
    "$expectedVolumeGuid = '\\\\?\\Volume{11111111-2222-3333-4444-555555555555}\\'",
    "$currentVolumeGuid = '\\\\?\\Volume{aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee}\\'",
    "$existingMounted = @('E:')",
    "$curVol = [pscustomobject]@{ FileSystem = 'exFAT' }",
    "$rootPath = 'E:\\'",
    "$rcRootGrant = 5",
    "$rcSub = 1332",
    "$itemPath = 'E:\\Games'",
    "$finalVol = [pscustomobject]@{ FileSystem = 'FAT32' }",
  ];
  // O catch e o do script; o teste pelo script inteiro (runXeniaScript) cobre o 8 e o 11.
  const blocks = runs.map((run, i) => [
    `$log = ${q(path.join(dir, `${i}.log`))}`,
    "try {",
    `  ${run.setup || ""}`,
    `  throw ${run.code}`,
    "} catch {",
    "  ($_ | Out-String) | Out-File -FilePath $log -Append -Encoding utf8",
    "  \"Formatacao iniciada nesta tentativa: nao\" | Out-File -FilePath $log -Append -Encoding utf8",
    "}",
  ].join("\n"));
  try {
    fat32Format.writePowerShellScript(ps1Path, [...vars, ...blocks, ""].join("\n"));
    const status = await new Promise((resolve, reject) => {
      const child = spawn(powerShellExe(), [
        "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", ps1Path,
      ], { windowsHide: true, stdio: "ignore", timeout: 120_000 });
      child.on("error", reject);
      child.on("close", resolve);
    });
    assert.equal(status, 0);

    runs.forEach((run, i) => {
      const sent = fat32Format.readLogTail(path.join(dir, `${i}.log`), 2500);
      assert.match(sent, /CategoryInfo[\s\S]*FullyQualifiedErrorId[\s\S]*Formatacao iniciada nesta tentativa: nao$/, sent);
      assert.match(sent, /godsend_xenia_ntfs_1798530892798\.ps1/);
      const stops = SCRIPT_STOPS.filter((s) => s.throw.test(run.code));
      assert.equal(stops.length, 1, `parada sem orientacao propria, ou com duas: ${run.code}`);
      const [stop] = stops;
      for (const ctx of [{ area: "drive-maintenance", driveRoot: "E:\\" }, { area: "drive-maintenance" }]) {
        const screen = formatErrorForUser(new Error(sent), ctx);
        const label = `${stop.name}, ${ctx.driveRoot ? "com" : "sem"} driveRoot: ${screen}`;
        assert.notEqual(screen, formatErrorForUser("", ctx), label);
        assert.doesNotMatch(screen, /senha|usuário|Volume\{|[0-9a-f]{8}-|#\d|icacls|Win32|exFAT|FAT32|caractere|\\/i, label);
        assert.equal(hasTechnicalErrorLeak(screen), false, label);
        assert.equal(formatErrorForUser(screen, ctx), screen, `segunda passada: ${label}`);
        for (const re of stop.screen) assert.match(screen, re, label);
        if (stop.not) assert.doesNotMatch(screen, stop.not, label);
        if (stop.formatted) assert.doesNotMatch(screen, /não apagou/, label);
        else assert.match(screen, /Esta tentativa não apagou nada\./, label);
        if (stop.letter) {
          const L = run.letter;
          assert.match(screen, new RegExp(`aberto no Windows \\(${L}:\\)\\..*pela letra \\(${L}:\\)\\.`), label);
          if (L !== "E") assert.doesNotMatch(screen, /\(E:\)/, label);
        } else if (ctx.driveRoot && !stop.noDrive) {
          assert.match(screen, /\(E:\)/, label);
        }
      }
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("corrigir permissoes num volume que nao esta em NTFS: para antes de mexer e a tela manda formatar", onWindows, async () => {
  const r = await runXeniaScript({
    formatDrive: false,
    setup: "function Get-Volume { [CmdletBinding()] param($DriveLetter) [pscustomobject]@{ FileSystem = 'exFAT' } }",
  });
  assert.equal(r.status, 1, r.log);
  assert.doesNotMatch(r.trace, /diskpart/);
  assert.match(r.sent, /está em exFAT, e não em NTFS/);
  assert.match(r.sent, /Formatacao iniciada nesta tentativa: nao$/);
  assert.match(
    r.screen,
    /pendrive ou HD \(E:\) não está em NTFS.*Esta tentativa não apagou nada\..*Na tela “Preparar USB \(Xbox One \/ Series\)”.*Formatar e preparar do zero/,
  );
  assert.doesNotMatch(r.screen, /exFAT|senha/);
});
