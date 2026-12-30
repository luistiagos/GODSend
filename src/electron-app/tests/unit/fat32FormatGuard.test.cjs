const test = require("node:test");
const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const { spawnSync } = childProcess;

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  buildElevationScript,
  buildGuardedWindowsFat32Script,
  formatVolumeFat32,
  readDiskpartRescanRecovery,
  readFormattedPartitionBytes,
  readLogTail,
  readStorageCacheRecovery,
  validateWindowsFormatGuard,
  writePowerShellScript,
} = require("../../infrastructure/fat32Format.js");
const { formatBadAvatarPrepareErrorForUser } = require("../../infrastructure/badAvatarPrepareError.js");

const validGuard = {
  expectedVolumeGuid: "\\\\?\\Volume{3dbb510f-622c-11f0-9508-bcf171ac5412}\\",
  expectedVolumeBytes: 62_518_624_256,
};

test("aceita GUID de volume estavel e capacidade valida antes da formatacao", () => {
  assert.deepEqual(validateWindowsFormatGuard(validGuard), validGuard);
});

test("script elevado preserva barras e possui sintaxe PowerShell valida sem executa-lo", (t) => {
  const script = buildGuardedWindowsFat32Script(
    "F",
    "C:\\Xbox Companion\\fat32format.exe",
    "C:\\Temp\\fat32.log",
    validGuard,
  );
  assert.ok(script.includes("System32\\mountvol.exe"));
  assert.ok(script.includes("'F:\\' '/L'"));
  assert.ok(!script.includes("System32mountvol.exe"));

  if (process.platform !== "win32") {
    t.skip("validador de sintaxe PowerShell disponível somente no Windows");
    return;
  }
  const parserCommand = [
    "$source=[Console]::In.ReadToEnd()",
    "$tokens=$null",
    "$errors=$null",
    "[void][System.Management.Automation.Language.Parser]::ParseInput($source,[ref]$tokens,[ref]$errors)",
    "if($errors.Count -gt 0){$errors | ForEach-Object { Write-Error $_.Message }; exit 1}",
    "Write-Output 'OK'",
  ].join("; ");
  const parsed = spawnSync("powershell.exe", [
    "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", parserCommand,
  ], { input: script, encoding: "utf8", timeout: 10_000 });
  assert.equal(parsed.status, 0, parsed.stderr || parsed.stdout);
  assert.match(parsed.stdout, /OK/);
});

test("bloqueia formatacao sem GUID estavel ou com capacidade invalida", () => {
  assert.throws(
    () => validateWindowsFormatGuard({ expectedVolumeGuid: "F:\\", expectedVolumeBytes: 62_518_624_256 }),
    /identidade estável/,
  );
  assert.throws(
    () => validateWindowsFormatGuard({
      expectedVolumeGuid: "\\\\?\\Volume{3dbb510f-622c-11f0-9508-bcf171ac5412}\\",
      expectedVolumeBytes: 0,
    }),
    /capacidade esperada/,
  );
});

test("calcula tolerancia sem overflow de Int32 em unidades de grande capacidade (2 TB)", (t) => {
  const largeGuard = {
    expectedVolumeGuid: "\\\\?\\Volume{3dbb510f-622c-11f0-9508-bcf171ac5412}\\",
    expectedVolumeBytes: 2_097_133_649_900,
  };
  const script = buildGuardedWindowsFat32Script(
    "D",
    "C:\\Xbox Companion\\fat32format.exe",
    "C:\\Temp\\fat32.log",
    largeGuard,
  );
  assert.ok(script.includes("$expectedVolumeBytes = [int64]2097133649900"));

  if (process.platform !== "win32") {
    t.skip("avaliação de execução PowerShell disponível somente no Windows");
    return;
  }
  const evalCommand = [
    "$expectedVolumeBytes = [int64]2097133649900",
    "$tolerance = [Math]::Max([double]16777216, [Math]::Floor([double]$expectedVolumeBytes * 0.01))",
    "if ($tolerance -lt 20000000000) { throw 'Tolerancia incorreta' }",
    "Write-Output 'OK'",
  ].join("; ");
  const executed = spawnSync("powershell.exe", [
    "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", evalCommand,
  ], { encoding: "utf8", timeout: 10_000 });
  assert.equal(executed.status, 0, executed.stderr || executed.stdout);
  assert.match(executed.stdout, /OK/);
});

test("gera script com Format-Volume nativo e fallback de diskpart e fat32format para unidades pequenas (<= 32 GB)", () => {
  const smallGuard = {
    expectedVolumeGuid: "\\\\?\\Volume{975884d1-9cfc-11f1-bba6-bcf171ac5412}\\",
    expectedVolumeBytes: 1_998_782_464, // ~1.86 GB
  };
  const script = buildGuardedWindowsFat32Script(
    "E",
    "C:\\dist\\tools\\fat32format.exe",
    "C:\\Temp\\fat32_small.log",
    smallGuard,
    "XBOX360USB",
  );
  assert.ok(script.includes("$targetBytes -le $limit32GB"));
  assert.ok(script.includes("Close-ExplorerWindows"));
  assert.ok(script.includes("Format-Volume -DriveLetter 'E' -FileSystem FAT32"));
  assert.ok(script.includes("Invoke-Fat32FormatTool"));
  assert.ok(script.includes("Invoke-DiskpartScript"));
  assert.ok(script.includes('format fs=fat32 quick label=""$targetLabel"""'));
  assert.ok(script.includes("$targetLabel = 'XBOX360USB'"));
});

test("script de elevacao cita o interpretador ja resolvido e escapa aspas simples", (t) => {
  const script = buildElevationScript(
    "C:\\Temp\\It's Here\\fat32.ps1",
    "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
  );
  // O caminho resolvido pelo processo pai entra literal: o Start-Process aninhado
  // nao pode repetir a busca no %PATH% e acabar noutro PowerShell.
  assert.ok(script.includes("Start-Process 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'"));
  // Aspas simples no caminho do .ps1 viram '' — senao o script quebra ou muda de alvo.
  assert.ok(script.includes("It''s Here"));

  if (process.platform !== "win32") {
    t.skip("validador de sintaxe PowerShell disponível somente no Windows");
    return;
  }
  const parserCommand = [
    "$source=[Console]::In.ReadToEnd()",
    "$tokens=$null",
    "$errors=$null",
    "[void][System.Management.Automation.Language.Parser]::ParseInput($source,[ref]$tokens,[ref]$errors)",
    "if($errors.Count -gt 0){$errors | ForEach-Object { Write-Error $_.Message }; exit 1}",
    "Write-Output 'OK'",
  ].join("; ");
  const parsed = spawnSync("powershell.exe", [
    "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", parserCommand,
  ], { input: script, encoding: "utf8", timeout: 10_000 });
  assert.equal(parsed.status, 0, parsed.stderr || parsed.stdout);
  assert.match(parsed.stdout, /OK/);
});



const bigDriveGuard = {
  expectedVolumeGuid: "\\\\?\\Volume{3dbb510f-622c-11f0-9508-bcf171ac5412}\\",
  expectedVolumeBytes: 2_199_022_206_976, // 2 TiB, o HD do relato de acesso negado
};

function bigDriveScript() {
  return buildGuardedWindowsFat32Script(
    "D",
    "C:\\dist\\tools\\fat32format.exe",
    "C:\\Temp\\fat32_big.log",
    bigDriveGuard,
  );
}

test("a particao entregue ao fat32format nao tem sistema de arquivos montado (> 32 GB)", () => {
  const script = bigDriveScript();
  const rawCmds = script.slice(
    script.indexOf("$rawPartitionCmds"),
    script.indexOf("$vol = Get-Volume"),
  );
  assert.ok(rawCmds.includes("create partition primary"));
  assert.ok(rawCmds.includes("convert mbr"), "o Xbox 360 le FAT32 em MBR");
  assert.ok(rawCmds.includes("assign letter=D"));
  // O fat32format escreve setores direto em \\.\D:; com NTFS montado o Windows
  // recusa a escrita com GetLastError()=5 e nenhuma repeticao resolve.
  assert.ok(
    !/format fs=ntfs/.test(rawCmds),
    "pre-formatar NTFS antes do fat32format reintroduz o acesso negado",
  );
});

test("acesso negado para de repetir, diagnostica e nao culpa o Explorer", () => {
  const script = bigDriveScript();
  assert.ok(script.includes("GetLastError\\(\\)=5:"));
  assert.ok(script.includes("Write-Fat32AccessDiagnostics"));
  assert.ok(script.includes("Deny_Write"), "o log precisa dizer se a politica bloqueia escrita");
  assert.ok(script.includes("negou a escrita direta na unidade D:"));
  // A saida nativa passa por [string] para nao virar o bloco NativeCommandError.
  assert.ok(script.includes("ForEach-Object { [string]$_ }"));
});

test("falha na formatacao devolve a particao a NTFS em vez de deixar o HD em RAW", () => {
  const script = bigDriveScript();
  assert.ok(script.includes("select partition 1"));
  assert.ok(script.includes("devolvendo a particao a NTFS"));
});

// ---- modal "Formate o disco na unidade X:" (chamado #464) ----

test("> 32 GB suspende a Deteccao de Hardware do Shell antes da particao crua e religa no finally", () => {
  const script = bigDriveScript();
  const bigBranch = script.slice(script.indexOf("Formatando unidade (> 32 GB)"));
  const suspend = bigBranch.indexOf("\n    Suspend-ShellHardwareDetection\n");
  assert.ok(suspend > 0 && suspend < bigBranch.indexOf("$rawPartitionCmds = @("), "suspende antes do diskpart deixar o volume RAW");
  assert.ok(bigBranch.indexOf("$script:formatPromptPossible = $true") < suspend);
  // O catch faz 'exit 1': so no finally o servico volta tambem quando a formatacao falha.
  const tail = script.slice(script.lastIndexOf("} finally {"));
  assert.match(tail, /Restore-Fat32RawWriteProtection \$exePath[\s\S]*?\n  Resume-ShellHardwareDetection\s+if \(\$script:formatPromptPossible\) \{ Close-FormatPrompt 'D' \}/);
  // O ramo <= 32 GB formata antes do assign e nao mexe no servico.
  const small = smallDriveScript();
  const smallBody = small.slice(small.indexOf("try {\n  Close-ExplorerWindows"), small.indexOf("} else {\n    \"Formatando unidade (> 32 GB)"));
  assert.ok(!smallBody.includes("Suspend-ShellHardwareDetection"));
});

test("servico parado com inicio automatico e sobra de execucao morta e volta a ser religado", () => {
  const script = bigDriveScript();
  const fn = (name) => {
    const start = script.indexOf(`function ${name} {`);
    assert.ok(start >= 0, `${name} existe no script`);
    return script.slice(start, script.indexOf("\n}\n", start) + 2);
  };
  const suspend = fn("Suspend-ShellHardwareDetection");
  // Parado e desabilitado pelo usuario: nao e nosso, nao religar.
  assert.ok(suspend.includes("} elseif ([string]$svc.StartType -ne 'Automatic') {\n      return\n    }"));
  assert.ok(suspend.indexOf("$script:shellHwSuspended = $true") > suspend.indexOf("elseif"));
  const resume = fn("Resume-ShellHardwareDetection");
  assert.ok(resume.includes("if (-not $script:shellHwSuspended) { return }"));
});

test("fat32format tentado com o modal possivel fecha o modal depois de cada tentativa", () => {
  const tool = psFunction(bigDriveScript(), "Invoke-Fat32FormatTool");
  const run = tool.indexOf('& $fatExe "$($drvLetter):"');
  const close = tool.indexOf("if ($script:formatPromptPossible) { Close-FormatPrompt $drvLetter }");
  assert.ok(run > 0 && close > run && close < tool.indexOf("if ($ec -eq 0"));
});

test("Close-FormatPrompt fecha o modal do Windows da letra pedida e so ele (MessageBox real)", (t) => {
  if (process.platform !== "win32") {
    t.skip("janelas Win32 disponiveis somente no Windows");
    return;
  }
  const script = bigDriveScript();
  const source = script.slice(script.indexOf("$formatPromptSource = @'"), script.indexOf("\n'@\n") + 4);
  const executed = runPowerShellCode([
    source,
    "Add-Type -TypeDefinition $formatPromptSource -ErrorAction Stop",
    "$template = [GodsendFormatPrompt]::Shell32Text(4097)",
    "$q = $template.Replace('%c', 'Q')",
    "$r = $template.Replace('%c', 'R')",
    // O modal real e um #32770 do Explorer; a MessageBox de outro processo tem a mesma classe e o
    // texto num controle filho, como ele.
    "$child = \"Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.MessageBox]::Show('$($q.Replace(\"'\", \"''\"))', 'Microsoft Windows')\"",
    "$p = Start-Process powershell.exe -ArgumentList '-NoProfile', '-EncodedCommand', ([Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($child))) -PassThru",
    "$wrong = 0; $closed = 0",
    "for ($i = 0; $i -lt 60 -and $closed -eq 0; $i++) {",
    "  Start-Sleep -Milliseconds 250",
    "  $wrong += [GodsendFormatPrompt]::Close($r, $null)",
    "  $closed = [GodsendFormatPrompt]::Close($q, $null)",
    "}",
    "$exited = $p.WaitForExit(5000)",
    "if (-not $exited) { $p.Kill() }",
    "[ordered]@{ template = $template; wrong = $wrong; closed = $closed; exited = $exited } | ConvertTo-Json -Compress",
  ].join("\n"));
  assert.equal(executed.status, 0, executed.stderr || executed.stdout);
  const result = JSON.parse(executed.stdout.trim());
  assert.match(result.template, /%c:/, "shell32 4097 e o texto do modal com a letra em %c");
  assert.equal(result.wrong, 0, "modal de outra letra nao e fechado");
  assert.equal(result.closed, 1);
  assert.equal(result.exited, true, "IDCANCEL fechou a janela");
});


test("libera o fat32format no acesso controlado a pastas e desfaz a liberacao no fim", () => {
  const script = bigDriveScript();
  // O print do usuario e o bloqueio do Defender: "Alteracoes nao autorizadas bloqueadas ...
  // de fazer alteracoes na memoria". Sem a liberacao, a escrita bruta volta GetLastError()=5.
  assert.ok(script.includes("Add-MpPreference -ControlledFolderAccessAllowedApplications $fatExe"));
  assert.ok(script.includes("Remove-MpPreference -ControlledFolderAccessAllowedApplications $fatExe"));
  assert.ok(script.includes("Unblock-Fat32RawWrite $exePath"));
  // A restauracao fica no finally porque o catch faz 'exit 1': sem isso, uma formatacao
  // que falha deixaria o exe permanentemente liberado na maquina do usuario.
  const tail = script.slice(script.indexOf("} catch {"));
  assert.match(tail, /\} finally \{[\s\S]*Restore-Fat32RawWriteProtection \$exePath/);
});

test("nao desliga o acesso controlado a pastas nem mexe fora dos modos que bloqueiam", () => {
  const script = bigDriveScript();
  // Desligar a protecao inteira seria desproporcional; so o nosso exe e liberado.
  assert.ok(!/Set-MpPreference/.test(script), "a protecao nunca e desligada globalmente");
  // Modos 2 e 4 sao auditoria e deixam a escrita passar; 0 esta desligado.
  assert.ok(script.includes("if ($mode -ne 1 -and $mode -ne 3) { return }"));
});

test("adota liberacao orfa de execucao anterior para ela nao virar permanente", () => {
  const script = bigDriveScript();
  const unblock = script.slice(
    script.indexOf("function Unblock-Fat32RawWrite"),
    script.indexOf("function Restore-Fat32RawWriteProtection"),
  );
  // O flag "nos adicionamos" vive so no processo elevado. Se uma execucao morrer antes do
  // finally (queda de energia, processo morto), a entrada fica na lista; sem adotar, toda
  // execucao seguinte a veria como preexistente e o fat32format.exe ficaria liberado para
  // sempre na protecao contra ransomware do usuario.
  const alreadyBranch = unblock.slice(
    unblock.indexOf("if (Test-Fat32Allowlisted $fatExe) {"),
    unblock.indexOf("  try {"),
  );
  assert.ok(alreadyBranch.includes("sobra de execucao anterior"));
  assert.match(alreadyBranch, /\$script:cfaAllowlistAdded = \$true/);
  const restore = script.slice(
    script.indexOf("function Restore-Fat32RawWriteProtection"),
    script.indexOf("function Write-Fat32AccessDiagnostics"),
  );
  assert.ok(restore.includes("if (-not $script:cfaAllowlistAdded) { return }"));
});

test("Defender gerenciado por politica vira passo a passo manual com o caminho do exe", () => {
  const script = bigDriveScript();
  assert.ok(script.includes("$script:cfaManualAllowNeeded = $true"));
  assert.ok(script.includes("Permitir um aplicativo pelo acesso controlado a pastas e adicione: $exePath"));
  assert.ok(script.includes("$cfaHint"));
  // O estado do acesso controlado tem de aparecer no log de acesso negado.
  assert.ok(script.includes("Acesso controlado a pastas ATIVO (modo $cfaMode)"));
});

// ---- layout que o Xbox 360 le: MBR com particao unica (bug "Nao Formatado", T2) ----

function psFunction(script, name) {
  const start = script.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} existe no script`);
  return script.slice(start, script.indexOf("\n}\n", start) + 2);
}

function runPowerShellCode(code) {
  return spawnSync("powershell.exe", [
    "-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand",
    Buffer.from(code, "utf16le").toString("base64"),
  ], { encoding: "utf8", timeout: 20_000 });
}

function smallDriveScript() {
  return buildGuardedWindowsFat32Script(
    "E",
    "C:\\dist\\tools\\fat32format.exe",
    "C:\\Temp\\fat32_small.log",
    { expectedVolumeGuid: validGuard.expectedVolumeGuid, expectedVolumeBytes: 15_524_167_680 },
  );
}

test("so MBR com particao unica escapa da recriacao da tabela (funcoes executadas no PowerShell)", (t) => {
  if (process.platform !== "win32") {
    t.skip("execucao PowerShell disponivel somente no Windows");
    return;
  }
  const script = bigDriveScript();
  const executed = runPowerShellCode([
    psFunction(script, "Get-XboxLayoutProblem"),
    psFunction(script, "Get-Fat32MbrTypeProblem"),
    "$p = [pscustomobject]@{ MbrType = [uint16]12 }",
    "[ordered]@{",
    // Disco de dados GPT criado pelo Windows: MSR sem letra + particao de dados.
    "  gpt = Get-XboxLayoutProblem ([pscustomobject]@{ PartitionStyle = 'GPT' }) @([pscustomobject]@{}, $p)",
    "  mbrDuas = Get-XboxLayoutProblem ([pscustomobject]@{ PartitionStyle = 'MBR' }) @($p, $p)",
    "  mbrUma = Get-XboxLayoutProblem ([pscustomobject]@{ PartitionStyle = 'MBR' }) @($p)",
    "  raw = Get-XboxLayoutProblem ([pscustomobject]@{ PartitionStyle = 'RAW' }) @()",
    "  mbrVazio = Get-XboxLayoutProblem ([pscustomobject]@{ PartitionStyle = 'MBR' }) @()",
    "  mbrNulo = Get-XboxLayoutProblem ([pscustomobject]@{ PartitionStyle = 'MBR' }) $null",
    "  tipo12 = Get-Fat32MbrTypeProblem $p",
    "  tipo11 = Get-Fat32MbrTypeProblem ([pscustomobject]@{ MbrType = [uint16]11 })",
    "  tipo7 = Get-Fat32MbrTypeProblem ([pscustomobject]@{ MbrType = [uint16]7 })",
    "  tipoGpt = Get-Fat32MbrTypeProblem ([pscustomobject]@{ MbrType = $null })",
    "} | ConvertTo-Json -Compress",
  ].join("\n"));
  assert.equal(executed.status, 0, executed.stderr || executed.stdout);
  const result = JSON.parse(executed.stdout.trim());
  assert.equal(result.gpt, "disco GPT, nao MBR");
  assert.equal(result.mbrDuas, "2 particoes no disco");
  assert.equal(result.mbrUma, "", "o caso comum continua formatando a particao existente");
  assert.equal(result.raw, "disco RAW, nao MBR");
  assert.equal(result.mbrVazio, "0 particoes no disco");
  // @($null).Count e 1 no PowerShell: sem o teste explicito, nenhuma particao passaria por uma.
  assert.equal(result.mbrNulo, "0 particoes no disco");
  assert.equal(result.tipo12, "");
  assert.equal(result.tipo11, "");
  assert.equal(result.tipo7, "particao com tipo 7, nao FAT32 (11 ou 12)");
  assert.equal(result.tipoGpt, "particao com tipo 0, nao FAT32 (11 ou 12)");
});

test("layout de chegada fora do padrao vai direto ao diskpart clean + convert mbr nos dois ramos", () => {
  for (const script of [smallDriveScript(), bigDriveScript()]) {
    // Conta todas as particoes do disco, inclusive as sem letra, antes de filtrar as montadas.
    assert.ok(script.includes("$arrivalPartitions = @(Get-Partition -DiskNumber $diskNo -ErrorAction Stop)"));
    assert.ok(script.includes("$mountedCount = @($arrivalPartitions | Where-Object { $_.DriveLetter }).Count"));
    assert.ok(script.includes("$needsNewTable = [bool]$arrivalProblem"));
    assert.ok(
      script.indexOf("$needsNewTable = [bool]$arrivalProblem") < script.indexOf("Unblock-Fat32RawWrite $exePath"),
      "a decisao vem antes de qualquer formatador",
    );
  }
  const script = smallDriveScript();
  // <= 32 GB: os tres formatadores da particao existente ficam atras do teste, o diskpart nao.
  const guard = script.indexOf("if (-not $needsNewTable) {");
  const inPlace = script.indexOf("Format-Volume -DriveLetter 'E' -FileSystem FAT32");
  const formatCom = script.indexOf("format.com direto falhou");
  const diskpart = script.indexOf("Tentando recriar particao primaria limpa (MBR) via diskpart...");
  assert.ok(guard > 0 && guard < inPlace && inPlace < formatCom && formatCom < diskpart);
  const dpBlock = script.slice(diskpart, script.indexOf("$dpOk = Invoke-DiskpartScript $dpCmds"));
  assert.ok(dpBlock.includes('"clean"') && dpBlock.includes('"convert mbr"'));
  // > 32 GB: a tabela e recriada sem sistema de arquivos antes do fat32format.
  const big = bigDriveScript();
  const recreate = big.indexOf("if ($needsNewTable -or -not $vol) {");
  assert.ok(recreate > 0);
  assert.ok(big.indexOf("$dpOk = Invoke-DiskpartScript $rawPartitionCmds", recreate) > recreate);
  assert.ok(
    big.indexOf("$success = Invoke-Fat32FormatTool 'D' $exePath", recreate) >
      big.indexOf("$dpOk = Invoke-DiskpartScript $rawPartitionCmds", recreate),
  );
});

test("com a tabela recriada o formatador e escolhido pelo tamanho que a particao vai ter", (t) => {
  const script = bigDriveScript();
  const line = script.split("\n").find((candidate) => candidate.trim().startsWith("$targetBytes = "));
  assert.ok(line, "o script calcula $targetBytes");
  assert.ok(script.includes("$mbrMaxBytes = [int64]2199023255552"));
  if (process.platform !== "win32") {
    t.skip("execucao PowerShell disponivel somente no Windows");
    return;
  }
  const executed = runPowerShellCode([
    "$limit32GB = [int64]34359738368",
    "$mbrMaxBytes = [int64]2199023255552",
    "function Pick($diskSize, $partSize, $needsNewTable) {",
    "  $disk = [pscustomobject]@{ Size = [uint64]$diskSize }",
    "  $partition = [pscustomobject]@{ Size = [uint64]$partSize }",
    line.trim(),
    "  if ($targetBytes -le $limit32GB) { 'ate32' } else { 'acima32' }",
    "}",
    "[ordered]@{",
    "  hdGptRecriado = Pick 4000787030016 4000650887168 $true",
    "  pendriveGptRecriado = Pick 15524167680 15507390464 $true",
    "  segundaParticaoRecriada = Pick 64021856256 8589934592 $true",
    "  segundaParticaoMantida = Pick 64021856256 8589934592 $false",
    "} | ConvertTo-Json -Compress",
  ].join("\n"));
  assert.equal(executed.status, 0, executed.stderr || executed.stdout);
  assert.deepEqual(JSON.parse(executed.stdout.trim()), {
    hdGptRecriado: "acima32",
    pendriveGptRecriado: "ate32",
    // Particao de 8 GB num disco de 64 GB: recriada, ela vira 64 GB, que o format fs=fat32 recusa.
    segundaParticaoRecriada: "acima32",
    segundaParticaoMantida: "ate32",
  });
});

test("depois de formatar o script confere MBR, particao unica e tipo FAT32 antes de declarar sucesso", () => {
  const script = bigDriveScript();
  const order = [
    "$verifyVol = Get-Volume -DriveLetter 'D'",
    "Update-Disk -Number $diskNo -ErrorAction SilentlyContinue",
    "$finalPartitions = @(Get-Partition -DiskNumber $diskNo -ErrorAction Stop)",
    "$finalProblem = Get-XboxLayoutProblem $finalDisk $finalPartitions",
    'throw "A formatacao terminou, mas o Xbox 360 nao vai ler o disco: $finalProblem."',
    "$finalPartition = Repair-Fat32MbrType $diskNo $finalPartition",
    'throw "A formatacao terminou, mas o Xbox 360 nao vai ler o disco: $typeProblem.',
    '"Particao final: $([int64]$finalPartition.Size) bytes"',
    "Formatação FAT32 concluída com sucesso.",
  ].map((needle) => {
    const at = script.indexOf(needle);
    assert.ok(at > 0, `o script contem: ${needle}`);
    return at;
  });
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "conferencia na ordem certa");
  // Dentro do try principal: a reprovacao sai por exit 1 e o finally devolve o Defender.
  assert.ok(order[order.length - 1] < script.lastIndexOf("\n} catch {"));
});

test("tipo fora de 11/12 na chegada recria a tabela em vez de formatar no lugar (chamado #254)", (t) => {
  if (process.platform !== "win32") {
    t.skip("execucao PowerShell disponivel somente no Windows");
    return;
  }
  for (const script of [smallDriveScript(), bigDriveScript()]) {
    const start = script.indexOf("  $arrivalProblem = Get-XboxLayoutProblem");
    const endNeedle = "$needsNewTable = [bool]$arrivalProblem";
    assert.ok(start > 0 && script.indexOf(endNeedle, start) > start);
    const decision = script.slice(start, script.indexOf(endNeedle, start) + endNeedle.length);
    const executed = runPowerShellCode([
      psFunction(script, "Get-XboxLayoutProblem"),
      psFunction(script, "Get-Fat32MbrTypeProblem"),
      "function Decide($style, $type) {",
      "  $disk = [pscustomobject]@{ PartitionStyle = $style }",
      "  $partition = [pscustomobject]@{ MbrType = [uint16]$type }",
      "  $arrivalPartitions = @($partition)",
      decision,
      "  @{ recria = $needsNewTable; motivo = [string]$arrivalProblem }",
      "}",
      "[ordered]@{",
      "  tipo4 = Decide 'MBR' 4",
      "  tipo7 = Decide 'MBR' 7",
      "  tipo11 = Decide 'MBR' 11",
      "  tipo12 = Decide 'MBR' 12",
      "  gpt = Decide 'GPT' 0",
      "} | ConvertTo-Json -Compress",
    ].join("\n"));
    assert.equal(executed.status, 0, executed.stderr || executed.stdout);
    const result = JSON.parse(executed.stdout.trim());
    // O layout que os 6 dispositivos de campo trouxeram: MBR, 1 particao, tipo 4.
    assert.deepEqual(result.tipo4, { recria: true, motivo: "particao com tipo 4, nao FAT32 (11 ou 12)" });
    assert.equal(result.tipo7.recria, true);
    assert.deepEqual(result.tipo11, { recria: false, motivo: "" });
    assert.deepEqual(result.tipo12, { recria: false, motivo: "" });
    assert.deepEqual(result.gpt, { recria: true, motivo: "disco GPT, nao MBR" });
  }
});

test("superfloppy (offset 0) e FAT32 CHS (tipo 11) acima de 8 GB recriam a tabela MBR", (t) => {
  if (process.platform !== "win32") {
    t.skip("execucao PowerShell disponivel somente no Windows");
    return;
  }
  for (const script of [smallDriveScript(), bigDriveScript()]) {
    const start = script.indexOf("  $arrivalProblem = Get-XboxLayoutProblem");
    const endNeedle = "$needsNewTable = [bool]$arrivalProblem";
    assert.ok(start > 0 && script.indexOf(endNeedle, start) > start);
    const decision = script.slice(start, script.indexOf(endNeedle, start) + endNeedle.length);
    const executed = runPowerShellCode([
      psFunction(script, "Get-XboxLayoutProblem"),
      psFunction(script, "Get-Fat32MbrTypeProblem"),
      "function Decide($style, $type, $offset, $size) {",
      "  $disk = [pscustomobject]@{ PartitionStyle = $style }",
      "  $partition = [pscustomobject]@{ MbrType = [uint16]$type; Offset = [int64]$offset; Size = [uint64]$size }",
      "  $arrivalPartitions = @($partition)",
      decision,
      "  @{ recria = $needsNewTable; motivo = [string]$arrivalProblem }",
      "}",
      "[ordered]@{",
      "  superfloppy = Decide 'MBR' 12 0 31000000000",
      "  mbrNormal = Decide 'MBR' 12 1048576 31000000000",
      "  chsGrande = Decide 'MBR' 11 1048576 128000000000",
      "  chsPequeno = Decide 'MBR' 11 1048576 4000000000",
      "  lbaGrande = Decide 'MBR' 12 1048576 128000000000",
      "} | ConvertTo-Json -Compress",
    ].join("\n"));
    assert.equal(executed.status, 0, executed.stderr || executed.stdout);
    const result = JSON.parse(executed.stdout.trim());
    assert.equal(result.superfloppy.recria, true);
    assert.match(result.superfloppy.motivo, /superfloppy/i);
    assert.deepEqual(result.mbrNormal, { recria: false, motivo: "" });
    assert.equal(result.chsGrande.recria, true);
    assert.match(result.chsGrande.motivo, /CHS/i);
    assert.deepEqual(result.chsPequeno, { recria: false, motivo: "" });
    assert.deepEqual(result.lbaGrande, { recria: false, motivo: "" });
  }
});

test("Set-Partition recusado nao mata o preparo: o tipo e gravado pelo diskpart", (t) => {
  const script = bigDriveScript();
  const repair = psFunction(script, "Repair-Fat32MbrType");
  // O unico Set-Partition do script fica dentro do try da funcao de reparo.
  assert.equal(script.split("Set-Partition -DiskNumber").length - 1, 1);
  const inRepair = repair.indexOf("Set-Partition -DiskNumber");
  assert.ok(repair.indexOf("try {") < inRepair && inRepair < repair.indexOf("} catch {"));
  const finalThrow = script.split("\n").find((line) => line.includes("$typeProblem. O Windows recusou"));
  assert.ok(finalThrow, "a reprovacao final explica a recusa");
  assert.doesNotMatch(finalThrow, /Formatar antes/, "marcar 'Formatar antes' e justamente o que ja falhou");

  if (process.platform !== "win32") {
    t.skip("execucao PowerShell disponivel somente no Windows");
    return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fat32-repair-"));
  try {
    const run = (setPartitionBody) => {
      const executed = runPowerShellCode([
        `$log = '${path.join(dir, "fat32.log").replace(/'/g, "''")}'`,
        "$script:dp = @()",
        "$script:setCalls = 0",
        `function Set-Partition { $script:setCalls++; ${setPartitionBody} }`,
        "function Invoke-DiskpartScript([string[]]$commands) { $script:dp = $commands; return $true }",
        "function Update-Disk { }",
        "function Get-Partition { [pscustomobject]@{ PartitionNumber = 1; MbrType = [uint16]12 } }",
        repair,
        "$r = Repair-Fat32MbrType 3 ([pscustomobject]@{ PartitionNumber = 1; MbrType = [uint16]4 })",
        "@{ unico = -not ($r -is [array]); tipo = [int]$r.MbrType; set = $script:setCalls; dp = ($script:dp -join '|') } | ConvertTo-Json -Compress",
      ].join("\n"));
      assert.equal(executed.status, 0, executed.stderr || executed.stdout);
      return JSON.parse(executed.stdout.trim());
    };
    // Como em pendrive e HD reais (erros 10527, 10722): Not Supported / Invalid Parameter.
    assert.deepEqual(run("throw 'Not Supported'"), {
      unico: true, tipo: 12, set: 1, dp: "select disk 3|select partition 1|set id=0C override",
    });
    assert.match(fs.readFileSync(path.join(dir, "fat32.log"), "utf8"), /Set-Partition recusou a troca do tipo \(Not Supported\)/);
    // Como no VHD (S6): Set-Partition aceita e o diskpart nao roda.
    assert.deepEqual(run(""), { unico: true, tipo: 12, set: 1, dp: "" });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("o tamanho final da particao chega ao app pela linha do log", (t) => {
  const log = [
    "=== fat32format D: ===",
    "Layout final: MBR, 1 particao, tipo 12.",
    "Particao final: 2199022206976 bytes",
    "Formatação FAT32 concluída com sucesso.",
  ].join("\r\n");
  assert.equal(readFormattedPartitionBytes(log), 2_199_022_206_976);
  assert.equal(readFormattedPartitionBytes("\uFEFFParticao final: 31457280000 bytes\r\n"), 31_457_280_000);
  assert.equal(readFormattedPartitionBytes("Particao final: 1 bytes\nParticao final: 2 bytes"), 2, "vale a ultima");
  assert.equal(readFormattedPartitionBytes("Formatação FAT32 concluída com sucesso."), undefined);
  assert.equal(readFormattedPartitionBytes("Particao final: 0 bytes"), undefined);
  assert.equal(readFormattedPartitionBytes(""), undefined);

  if (process.platform !== "win32") {
    t.skip("Out-File do PowerShell disponivel somente no Windows");
    return;
  }
  // Gravado como o script elevado grava: Out-File -Encoding utf8 (com BOM) e depois -Append.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fat32-log-"));
  const logPath = path.join(dir, "fat32.log");
  try {
    const escaped = logPath.replace(/'/g, "''");
    const written = runPowerShellCode([
      `$log = '${escaped}'`,
      "'=== fat32format D: ===' | Out-File -FilePath $log -Encoding utf8",
      '"Particao final: $([int64]15524167680) bytes" | Out-File -FilePath $log -Append -Encoding utf8',
      '"Formatação FAT32 concluída com sucesso." | Out-File -FilePath $log -Append -Encoding utf8',
    ].join("\n"));
    assert.equal(written.status, 0, written.stderr || written.stdout);
    assert.equal(readFormattedPartitionBytes(fs.readFileSync(logPath, "utf8")), 15_524_167_680);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("o script elevado e gravado com BOM UTF-8", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fat32-bom-"));
  try {
    const ps1 = path.join(dir, "s.ps1");
    writePowerShellScript(ps1, "'Formatação' | Out-Null");
    const bytes = fs.readFileSync(ps1);
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.equal(bytes.subarray(3).toString("utf8"), "'Formatação' | Out-Null");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("PowerShell 5.1 com -File le acento do texto e do caminho do script gravado pelo app", (t) => {
  if (process.platform !== "win32") {
    t.skip("PowerShell 5.1 disponivel somente no Windows");
    return;
  }
  // Pasta com acento como um perfil C:\Users\João: sem BOM o 5.1 nem acha o caminho do log.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fat32-Área ç-"));
  const ps1 = path.join(dir, "fmt.ps1");
  const logPath = `${ps1}.log`;
  try {
    writePowerShellScript(ps1, [
      `$log = '${logPath.replace(/'/g, "''")}'`,
      "try {",
      '  "Formatação FAT32 concluída com sucesso." | Out-File -FilePath $log -Encoding utf8',
      '  throw "O destino não é um disco USB externo seguro (disco=1)."',
      "} catch {",
      "  ($_ | Out-String) | Out-File -FilePath $log -Append -Encoding utf8",
      "  exit 1",
      "}",
    ].join("\r\n"));
    const psExe = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const ran = spawnSync(psExe, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1], {
      encoding: "utf8", timeout: 20_000,
    });
    assert.equal(ran.status, 1, ran.stderr || ran.stdout);
    assert.ok(fs.existsSync(logPath), `log nao criado: ${ran.stderr || ran.stdout}`);
    const log = fs.readFileSync(logPath, "utf8");
    assert.match(log, /Formatação FAT32 concluída com sucesso\./);
    assert.match(log, /O destino não é um disco USB externo seguro/);
    assert.ok(!log.includes("Ã"), log);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---- diagnostico e recuperacao controlada quando diskpart rejeita 'select disk N' ----

test("readDiskpartRescanRecovery extrai linha de recuperacao do log completo", () => {
  assert.equal(
    readDiskpartRescanRecovery("linha 1\r\nDiskpart recuperado apos rescan no disco 4.\r\nFormatação FAT32 concluída."),
    "Diskpart recuperado apos rescan no disco 4.",
  );
  assert.equal(
    readDiskpartRescanRecovery("\uFEFFDiskpart recuperado apos rescan no disco 2.\n"),
    "Diskpart recuperado apos rescan no disco 2.",
  );
  assert.equal(readDiskpartRescanRecovery("Formatação FAT32 concluída."), undefined);
});

test("Test-DiskpartSelectDiskFailure e Format-DiskpartListDiskSummary reconhecem falhas de select disk e resumem list disk", (t) => {
  if (process.platform !== "win32") {
    t.skip("execucao PowerShell disponivel somente no Windows");
    return;
  }
  const script = bigDriveScript();
  const executed = runPowerShellCode([
    psFunction(script, "Test-DiskpartSelectDiskFailure"),
    psFunction(script, "Get-DiskpartSelectDiskNumber"),
    psFunction(script, "Format-DiskpartListDiskSummary"),
    "$listOut = @(",
    "  'Microsoft DiskPart versao 10.0.19041.3636',",
    "  'No computador: DESKTOP-SECRETO',",
    "  '  Disco 0    Online          931 GB       0 B        *',",
    "  '  Disco 4    Online          115 GB       0 B'",
    ") -join [Environment]::NewLine",
    "[ordered]@{",
    "  ptBr = Test-DiskpartSelectDiskFailure \"O disco especificado não é válido.`r`nNão há um disco selecionado.\"",
    "  ptSemAcento = Test-DiskpartSelectDiskFailure 'O disco especificado nao e valido.'",
    "  enUs = Test-DiskpartSelectDiskFailure \"The disk you specified is not valid.`r`nThere is no disk selected.\"",
    "  esEs = Test-DiskpartSelectDiskFailure 'El disco especificado no es válido.'",
    "  acessoNegado = Test-DiskpartSelectDiskFailure \"O disco 4 é o disco selecionado.`r`nO DiskPart encontrou um erro: Acesso negado.\"",
    "  semParticao = Test-DiskpartSelectDiskFailure 'Nenhuma partição foi selecionada.'",
    "  diskNo = Get-DiskpartSelectDiskNumber @('select disk 4', 'clean', 'convert mbr')",
    "  semDiskNo = Get-DiskpartSelectDiskNumber @('rescan', 'list disk')",
    "  resumo = Format-DiskpartListDiskSummary $listOut",
    "} | ConvertTo-Json -Compress",
  ].join("\n"));
  assert.equal(executed.status, 0, executed.stderr || executed.stdout);
  const res = JSON.parse(executed.stdout.trim());
  assert.equal(res.ptBr, true);
  assert.equal(res.ptSemAcento, true);
  assert.equal(res.enUs, true);
  assert.equal(res.esEs, true);
  assert.equal(res.acessoNegado, false);
  assert.equal(res.semParticao, false);
  assert.equal(res.diskNo, 4);
  assert.equal(res.semDiskNo, -1);
  assert.equal(res.resumo, "Disco 0 Online 931 GB 0 B * | Disco 4 Online 115 GB 0 B");
  assert.ok(!res.resumo.includes("DESKTOP-SECRETO"), "nao vaza nome do computador no resumo");
});

test("Get-ValidatedDiskIdentityProblem exige mesmo numero, USB seguro, tamanho e serial/UniqueId", (t) => {
  if (process.platform !== "win32") {
    t.skip("execucao PowerShell disponivel somente no Windows");
    return;
  }
  const script = bigDriveScript();
  const executed = runPowerShellCode([
    psFunction(script, "Get-ValidatedDiskIdentityProblem"),
    "$base = @{ Number = 4; BusType = 'USB'; IsBoot = $false; IsSystem = $false; IsOffline = $false; IsReadOnly = $false; Size = [int64]128000000000; FriendlyName = 'Exbom USB 3.1'; SerialNumber = 'EXBOM-1234'; UniqueId = 'USBSTOR\\DISK\\EXBOM-1234' }",
    "function Mk([hashtable]$ov) { $h = $base.Clone(); foreach ($k in $ov.Keys) { $h[$k] = $ov[$k] }; [pscustomobject]$h }",
    "[ordered]@{",
    "  igual = Get-ValidatedDiskIdentityProblem (Mk @{}) 4 'EXBOM-1234' 'USBSTOR\\DISK\\EXBOM-1234' 128000000000 'Exbom USB 3.1'",
    "  soSerial = Get-ValidatedDiskIdentityProblem (Mk @{ UniqueId = '' }) 4 'exbom-1234' '' 128000000000 'Exbom USB 3.1'",
    "  soUniqueId = Get-ValidatedDiskIdentityProblem (Mk @{ SerialNumber = '' }) 4 '' 'USBSTOR\\DISK\\EXBOM-1234' 128000000000 'Exbom USB 3.1'",
    "  semIdentidade = Get-ValidatedDiskIdentityProblem (Mk @{ SerialNumber = ''; UniqueId = '' }) 4 '' '' 128000000000 'Exbom USB 3.1'",
    "  modeloDiff = Get-ValidatedDiskIdentityProblem (Mk @{ FriendlyName = 'Outro Pendrive' }) 4 'EXBOM-1234' 'USBSTOR\\DISK\\EXBOM-1234' 128000000000 'Exbom USB 3.1'",
    "  serialDiff = Get-ValidatedDiskIdentityProblem (Mk @{ SerialNumber = 'OUTRO-9999' }) 4 'EXBOM-1234' 'USBSTOR\\DISK\\EXBOM-1234' 128000000000 'Exbom USB 3.1'",
    "  uidDiff = Get-ValidatedDiskIdentityProblem (Mk @{ UniqueId = 'USBSTOR\\DISK\\OUTRO' }) 4 'EXBOM-1234' 'USBSTOR\\DISK\\EXBOM-1234' 128000000000 'Exbom USB 3.1'",
    "  numDiff = Get-ValidatedDiskIdentityProblem (Mk @{ Number = 5 }) 4 'EXBOM-1234' 'USBSTOR\\DISK\\EXBOM-1234' 128000000000 'Exbom USB 3.1'",
    "  naoUsb = Get-ValidatedDiskIdentityProblem (Mk @{ BusType = 'NVMe' }) 4 'EXBOM-1234' 'USBSTOR\\DISK\\EXBOM-1234' 128000000000 'Exbom USB 3.1'",
    "  sistema = Get-ValidatedDiskIdentityProblem (Mk @{ IsSystem = $true }) 4 'EXBOM-1234' 'USBSTOR\\DISK\\EXBOM-1234' 128000000000 'Exbom USB 3.1'",
    "  offline = Get-ValidatedDiskIdentityProblem (Mk @{ IsOffline = $true }) 4 'EXBOM-1234' 'USBSTOR\\DISK\\EXBOM-1234' 128000000000 'Exbom USB 3.1'",
    "  tamanhoDiff = Get-ValidatedDiskIdentityProblem (Mk @{ Size = [int64]64000000000 }) 4 'EXBOM-1234' 'USBSTOR\\DISK\\EXBOM-1234' 128000000000 'Exbom USB 3.1'",
    "} | ConvertTo-Json -Compress",
  ].join("\n"));
  assert.equal(executed.status, 0, executed.stderr || executed.stdout);
  const res = JSON.parse(executed.stdout.trim());
  assert.equal(res.igual, "");
  assert.equal(res.soSerial, "");
  assert.equal(res.soUniqueId, "");
  assert.match(res.semIdentidade, /identidade do disco indisponivel/i);
  assert.match(res.modeloDiff, /modelo do disco mudou/i);
  assert.match(res.serialDiff, /numero de serie divergente/i);
  assert.match(res.uidDiff, /UniqueId divergente/i);
  assert.match(res.numDiff, /numero de disco diferente/i);
  assert.match(res.naoUsb, /barramento nao e USB/i);
  assert.match(res.sistema, /boot\/sistema/i);
  assert.match(res.offline, /indisponivel/i);
  assert.match(res.tamanhoDiff, /tamanho do disco mudou/i);
});

test("Invoke-DiskpartScript diagnostica queda do disco, faz rescan com revalidacao de serial e nunca repete em outro numero", (t) => {
  if (process.platform !== "win32") {
    t.skip("execucao PowerShell disponivel somente no Windows");
    return;
  }
  const script = bigDriveScript();
  const helpers = [
    psFunction(script, "Test-DiskpartSelectDiskFailure"),
    psFunction(script, "Get-DiskpartSelectDiskNumber"),
    psFunction(script, "Format-DiskpartListDiskSummary"),
    psFunction(script, "Get-ValidatedDiskIdentityProblem"),
    psFunction(script, "Diagnose-And-PrepareDiskpartRetry"),
    psFunction(script, "Invoke-DiskpartScript"),
  ].join("\n");

  const runScenario = (setupPs) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fat32-dp-recover-"));
    const logPath = path.join(dir, "fat32.log");
    try {
      const executed = runPowerShellCode([
        `$log = '${logPath.replace(/'/g, "''")}'`,
        "'' | Out-File -FilePath $log -Encoding utf8",
        "$script:validatedDiskNo = 4",
        "$script:validatedDiskSerial = 'EXBOM-SER-42'",
        "$script:validatedDiskUniqueId = 'USBSTOR\\DISK\\EXBOM-SER-42'",
        "$script:validatedDiskName = 'Exbom USB 3.1'",
        "$script:validatedDiskSize = [int64]128000000000",
        "$script:lastDiskpartDiagnostic = ''",
        "$script:rawCalls = @()",
        "function Start-Sleep { }",
        "function Update-Disk { }",
        setupPs,
        helpers,
        "$ok = Invoke-DiskpartScript @('select disk 4', 'clean', 'convert mbr', 'create partition primary', 'active', 'assign letter=D')",
        "[ordered]@{ ok = $ok; diag = $script:lastDiskpartDiagnostic; calls = @($script:rawCalls) } | ConvertTo-Json -Compress -Depth 4",
      ].join("\n"));
      assert.equal(executed.status, 0, executed.stderr || executed.stdout);
      const parsed = JSON.parse(executed.stdout.trim());
      const log = fs.readFileSync(logPath, "utf8");
      return { ...parsed, log };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  // Cenario 1 (Hipotese 1): disco 4 sumiu do Windows -> registra discoAindaExiste=nao e NAO faz rescan nem retry.
  const gone = runScenario([
    "function Get-Disk { param([int]$Number = -1) if ($Number -ge 0) { return $null }; return @() }",
    "function Invoke-DiskpartRaw([string[]]$commands, [switch]$Quiet) {",
    "  $script:rawCalls += ($commands -join '|')",
    "  [pscustomobject]@{ Ok = $false; ExitCode = 1; Output = \"O disco especificado não é válido.`r`nNão há um disco selecionado.\" }",
    "}",
  ].join("\n"));
  assert.equal(gone.ok, false);
  assert.equal(gone.calls.length, 1, "nao faz rescan nem repete quando o disco sumiu");
  assert.match(gone.diag, /discoAindaExiste=nao/);
  assert.match(gone.log, /Diagnostico select disk 4: discoAindaExiste=nao/);

  // Cenario 2 (Hipotese 1b): mesmo USB reenumerou como disco 5 -> bloqueia repeticao e nunca tenta disco 5.
  const reenum = runScenario([
    "function Get-Disk { param([int]$Number = -1)",
    "  if ($Number -ge 0) { return $null }",
    "  return @([pscustomobject]@{ Number = 5; BusType = 'USB'; SerialNumber = 'EXBOM-SER-42'; UniqueId = 'USBSTOR\\DISK\\EXBOM-SER-42' })",
    "}",
    "function Invoke-DiskpartRaw([string[]]$commands, [switch]$Quiet) {",
    "  $script:rawCalls += ($commands -join '|')",
    "  [pscustomobject]@{ Ok = $false; ExitCode = 1; Output = \"O disco especificado não é válido.`r`nNão há um disco selecionado.\" }",
    "}",
  ].join("\n"));
  assert.equal(reenum.ok, false);
  assert.equal(reenum.calls.length, 1, "nunca repete com outro numero de disco");
  assert.match(reenum.diag, /discoAindaExiste=nao; reenumerado_em_outro_numero=sim; repeticao_bloqueada=sim/);
  assert.ok(!reenum.log.includes("EXBOM-SER-42"), "nao grava numero de serie cru no log");

  // Cenario 3 (Hipotese 2 - sucesso): disco 4 ainda existe com mesmo serial -> rescan + revalidacao + 1 retry -> sucesso.
  const recovered = runScenario([
    "$script:disk4 = [pscustomobject]@{ Number = 4; BusType = 'USB'; OperationalStatus = 'Online'; IsBoot = $false; IsSystem = $false; IsOffline = $false; IsReadOnly = $false; PartitionStyle = 'GPT'; Size = [int64]128000000000; FriendlyName = 'Exbom USB 3.1'; SerialNumber = 'EXBOM-SER-42'; UniqueId = 'USBSTOR\\DISK\\EXBOM-SER-42' }",
    "function Get-Disk { param([int]$Number = -1) if ($Number -eq 4) { return $script:disk4 }; return @($script:disk4) }",
    "function Invoke-DiskpartRaw([string[]]$commands, [switch]$Quiet) {",
    "  $script:rawCalls += ($commands -join '|')",
    "  if ($script:rawCalls.Count -eq 1) { return [pscustomobject]@{ Ok = $false; ExitCode = 1; Output = \"O disco especificado não é válido.`r`nNão há um disco selecionado.\" } }",
    "  if ($Quiet) { return [pscustomobject]@{ Ok = $true; ExitCode = 0; Output = '  Disco 4    Online          119 GB       0 B        *' } }",
    "  return [pscustomobject]@{ Ok = $true; ExitCode = 0; Output = 'O disco 4 é o disco selecionado.' }",
    "}",
  ].join("\n"));
  assert.equal(recovered.ok, true);
  assert.equal(recovered.diag, "");
  assert.equal(recovered.calls.length, 3);
  assert.equal(recovered.calls[1], "rescan|list disk");
  // O rescan ja ocorreu antes da revalidacao do serial; o retry roda os comandos validados sem novo rescan.
  assert.match(recovered.calls[2], /^select disk 4\|clean\|convert mbr\|/);
  assert.match(recovered.log, /Diagnostico select disk 4: discoAindaExiste=sim/);
  assert.match(recovered.log, /Diskpart list disk apos rescan: Disco 4 Online 119 GB 0 B \*/);
  assert.equal(readDiskpartRescanRecovery(recovered.log), "Diskpart recuperado apos rescan no disco 4.");
  assert.ok(!recovered.log.includes("EXBOM-SER-42"), "nao grava numero de serie cru no log");

  // Cenario 4 (Hipotese 2 - falha tambem no retry): repete estritamente uma vez e registra diagnostico final.
  const stillFails = runScenario([
    "$script:disk4 = [pscustomobject]@{ Number = 4; BusType = 'USB'; OperationalStatus = 'Online'; IsBoot = $false; IsSystem = $false; IsOffline = $false; IsReadOnly = $false; PartitionStyle = 'GPT'; Size = [int64]128000000000; FriendlyName = 'Exbom USB 3.1'; SerialNumber = 'EXBOM-SER-42'; UniqueId = 'USBSTOR\\DISK\\EXBOM-SER-42' }",
    "function Get-Disk { param([int]$Number = -1) if ($Number -eq 4) { return $script:disk4 }; return @($script:disk4) }",
    "function Invoke-DiskpartRaw([string[]]$commands, [switch]$Quiet) {",
    "  $script:rawCalls += ($commands -join '|')",
    "  if ($Quiet) { return [pscustomobject]@{ Ok = $true; ExitCode = 0; Output = '  Disco 0    Online          500 GB       0 B        *' } }",
    "  return [pscustomobject]@{ Ok = $false; ExitCode = 1; Output = \"O disco especificado não é válido.`r`nNão há um disco selecionado.\" }",
    "}",
  ].join("\n"));
  assert.equal(stillFails.ok, false);
  assert.equal(stillFails.calls.length, 3, "repete estritamente uma vez, nunca entra em loop");
  assert.match(stillFails.diag, /discoAindaExiste=sim; revalidado=sim; repeticao_apos_rescan_falhou=sim; select_ainda_falha=sim/);

  // Cenario 5 (Seguranca): apos rescan o disco 4 passou a ter outro serial -> bloqueia repeticao destrutiva.
  const swappedAfterRescan = runScenario([
    "$script:getDiskCalls = 0",
    "function Get-Disk { param([int]$Number = -1)",
    "  $script:getDiskCalls++",
    "  $ser = if ($script:getDiskCalls -eq 1) { 'EXBOM-SER-42' } else { 'OUTRO-DISCO-99' }",
    "  return [pscustomobject]@{ Number = 4; BusType = 'USB'; OperationalStatus = 'Online'; IsBoot = $false; IsSystem = $false; IsOffline = $false; IsReadOnly = $false; PartitionStyle = 'MBR'; Size = [int64]128000000000; FriendlyName = 'Exbom USB 3.1'; SerialNumber = $ser; UniqueId = 'USBSTOR\\DISK\\EXBOM-SER-42' }",
    "}",
    "function Invoke-DiskpartRaw([string[]]$commands, [switch]$Quiet) {",
    "  $script:rawCalls += ($commands -join '|')",
    "  if ($Quiet) { return [pscustomobject]@{ Ok = $true; ExitCode = 0; Output = '  Disco 4    Online          119 GB       0 B' } }",
    "  return [pscustomobject]@{ Ok = $false; ExitCode = 1; Output = \"O disco especificado não é válido.`r`nNão há um disco selecionado.\" }",
    "}",
  ].join("\n"));
  assert.equal(swappedAfterRescan.ok, false);
  assert.equal(swappedAfterRescan.calls.length, 2, "roda apenas a tentativa inicial e o rescan somente-leitura, bloqueando o retry destrutivo");
  assert.match(swappedAfterRescan.diag, /revalidacao_apos_rescan_falhou=numero de serie divergente/);

  // Cenario 6 (Outro erro do diskpart): falha fora do select disk nao aciona recuperacao de select disk.
  const otherErr = runScenario([
    "function Get-Disk { throw 'nao deveria consultar Get-Disk fora de erro de select disk' }",
    "function Invoke-DiskpartRaw([string[]]$commands, [switch]$Quiet) {",
    "  $script:rawCalls += ($commands -join '|')",
    "  return [pscustomobject]@{ Ok = $false; ExitCode = 1; Output = 'O DiskPart encontrou um erro: Acesso negado.' }",
    "}",
  ].join("\n"));
  assert.equal(otherErr.ok, false);
  assert.equal(otherErr.calls.length, 1);
  assert.equal(otherErr.diag, "");
});

// ---- o Windows monta a letra, mas nenhum MSFT_Partition a tem (chamado #687) ----

const targetGuid = validGuard.expectedVolumeGuid;

// Roda o trecho do script que valida o alvo, com as consultas do Windows trocadas por dubles.
function runTargetValidation(setup) {
  const script = bigDriveScript();
  const start = script.indexOf("  $currentVolumeGuid = Get-ValidatedVolumeGuid");
  const end = script.indexOf("  $script:validatedDiskNo = $diskNo");
  assert.ok(start > 0 && end > start, "trecho de validacao do alvo existe");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fat32-part-"));
  const logPath = path.join(dir, "fat32.log");
  try {
    const executed = runPowerShellCode([
      `$log = '${logPath.replace(/'/g, "''")}'`,
      "'=== fat32format D: ===' | Out-File -FilePath $log -Encoding utf8",
      `$expectedVolumeGuid = '${targetGuid}'`,
      `$expectedVolumeBytes = [int64]${bigDriveGuard.expectedVolumeBytes}`,
      "$script:letterQueries = 0; $script:refreshes = 0; $script:guidReads = 0",
      `$mountvol = { $script:guidReads++; '${targetGuid}' }`,
      "$target = [pscustomobject]@{ DiskNumber = 4; DriveLetter = [char]'D'; Size = $expectedVolumeBytes; AccessPaths = @('D:\\', $expectedVolumeGuid) }",
      "$semLetra = [pscustomobject]@{ DiskNumber = 4; DriveLetter = [char]0; Size = $expectedVolumeBytes; AccessPaths = @($expectedVolumeGuid) }",
      "$interno = [pscustomobject]@{ DiskNumber = 0; DriveLetter = [char]'C'; Size = 1; AccessPaths = @('C:\\') }",
      "function Start-Sleep { }",
      // Com -AsJob a resposta e o erro so chegam no Receive-Job; $script:hung lista quem nunca responde.
      "$script:hung = @(); $script:waited = @()",
      "function New-FakeJob($command, $bound) { [void]$bound.Remove('AsJob'); [pscustomobject]@{ Command = $command; Params = $bound } }",
      "function Wait-Job { param($Job, [int]$Timeout) $script:waited += \"$($Job.Command)=$Timeout\"; if ($script:hung -notcontains $Job.Command) { $Job } }",
      "function Receive-Job { [CmdletBinding()] param($Job) $bound = $Job.Params; & $Job.Command @bound }",
      "function Update-HostStorageCache { [CmdletBinding()] param([switch]$AsJob)",
      "  if ($AsJob) { return New-FakeJob 'Update-HostStorageCache' $PSBoundParameters }",
      "  $script:refreshes++",
      "}",
      "function Get-Disk { [CmdletBinding()] param([int]$Number = -1, [switch]$AsJob)",
      "  if ($AsJob) { return New-FakeJob 'Get-Disk' $PSBoundParameters }",
      "  $usb = [pscustomobject]@{ Number = 4; BusType = 'USB'; PartitionStyle = 'MBR'; Size = 2199023255552; OperationalStatus = 'Online'; SerialNumber = 'SERIE-SECRETA'; UniqueId = 'UID-SECRETO'; IsBoot = $false; IsSystem = $false; IsOffline = $false; IsReadOnly = $false }",
      "  if ($Number -ge 0) { return $usb }",
      "  return @([pscustomobject]@{ Number = 0; BusType = 'NVMe'; PartitionStyle = 'GPT'; Size = 512110190592; OperationalStatus = 'Online'; SerialNumber = 'SERIE-SECRETA'; UniqueId = 'UID-SECRETO' }, $usb)",
      "}",
      "function Get-Volume { [CmdletBinding()] param($DriveLetter, [switch]$AsJob)",
      "  if ($AsJob) { return New-FakeJob 'Get-Volume' $PSBoundParameters }",
      "  [pscustomobject]@{ FileSystem = 'FAT32'; DriveType = 'Removable'; Size = 2199022206976; HealthStatus = 'Healthy'; OperationalStatus = 'OK' }",
      "}",
      "function Get-Service { [CmdletBinding()] param($Name) if ($Name -ne 'vds') { [pscustomobject]@{ Status = 'Running' } } }",
      "function Get-CimInstance { [pscustomobject]@{ FileSystem = 'FAT32'; DriveType = 2 } }",
      "function Get-CimAssociatedInstance { [pscustomobject]@{ DiskIndex = 4; Type = 'Unknown'; Size = 2199022206976; StartingOffset = 1048576 } }",
      "function Get-Partition { [CmdletBinding()] param($DriveLetter, [int]$DiskNumber = -1, [switch]$AsJob)",
      "  if ($AsJob) { return New-FakeJob 'Get-Partition' $PSBoundParameters }",
      "  if ($DriveLetter) {",
      "    $script:letterQueries++",
      "    if ($script:letterQueries -ge $script:foundAt) { return $target }",
      "    Write-Error -Message \"Nenhum objeto MSFT_Partition encontrado com a propriedade 'DriveLetter' igual a 'D'.\" -ErrorId 'CmdletizationQuery_NotFound_DriveLetter' -Category ObjectNotFound",
      "    return",
      "  }",
      "  if ($DiskNumber -ge 0) { return $target }",
      "  return @($interno, $semLetra)",
      "}",
      setup,
      psFunction(script, "Normalize-VolumeGuid"),
      psFunction(script, "Get-ValidatedVolumeGuid"),
      psFunction(script, "Invoke-StorageQuery"),
      psFunction(script, "Write-MissingPartitionDiagnostics"),
      psFunction(script, "Get-TargetPartition"),
      "$ok = $false",
      "try {",
      script.slice(start, end),
      "  $ok = $true",
      "} catch { ($_ | Out-String) | Out-File -FilePath $log -Append -Encoding utf8 }",
      "[ordered]@{ ok = $ok; diskNo = $diskNo; letterQueries = $script:letterQueries; refreshes = $script:refreshes; guidReads = $script:guidReads; waited = @($script:waited) } | ConvertTo-Json -Compress",
    ].join("\n"));
    assert.equal(executed.status, 0, executed.stderr || executed.stdout);
    return {
      ...JSON.parse(executed.stdout.trim()),
      log: fs.readFileSync(logPath, "utf8"),
      // O que formatWindowsFat32 manda para a telemetria e para o tradutor da mensagem.
      sent: readLogTail(logPath, 2500),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("particao achada na primeira consulta segue sem atualizar o cache", (t) => {
  if (process.platform !== "win32") return t.skip("execucao PowerShell disponivel somente no Windows");
  const r = runTargetValidation("$script:foundAt = 1");
  assert.equal(r.ok, true, r.log);
  assert.deepEqual([r.diskNo, r.letterQueries, r.refreshes], [4, 1, 0]);
  assert.deepEqual(r.waited, [], "quem acha de primeira nao ganha prazo novo");
  assert.equal(readStorageCacheRecovery(r.log), undefined);
});

test("particao achada so na segunda consulta segue, com o GUID conferido de novo e o motivo no log", (t) => {
  if (process.platform !== "win32") return t.skip("execucao PowerShell disponivel somente no Windows");
  const r = runTargetValidation("$script:foundAt = 2");
  assert.equal(r.ok, true, r.log);
  assert.deepEqual([r.diskNo, r.letterQueries, r.refreshes, r.guidReads], [4, 2, 1, 2]);
  assert.equal(
    readStorageCacheRecovery(r.log),
    "Particao da unidade D: encontrada so depois de atualizar o cache (disco 4).",
  );

  // Update-HostStorageCache recusado (sem elevacao responde MI RESULT 2) nao impede a segunda consulta.
  const refused = runTargetValidation(
    "$script:foundAt = 2\nfunction Update-HostStorageCache { throw 'Acesso negado' }",
  );
  assert.equal(refused.ok, true, refused.log);
  assert.equal(refused.letterQueries, 2);
  assert.match(refused.log, /Update-HostStorageCache falhou: Acesso negado/);
});

test("dispositivo trocado durante a espera da segunda consulta bloqueia a formatacao", (t) => {
  if (process.platform !== "win32") return t.skip("execucao PowerShell disponivel somente no Windows");
  const r = runTargetValidation([
    "$script:foundAt = 2",
    `$mountvol = { $script:guidReads++; if ($script:guidReads -eq 1) { '${targetGuid}' } else { '\\\\?\\Volume{ffffffff-0000-0000-0000-000000000000}\\' } }`,
  ].join("\n"));
  assert.equal(r.ok, false);
  assert.equal(r.guidReads, 2);
  assert.match(r.log, /A unidade D: mudou antes da formata/);
});

test("particao que continua faltando para antes de apagar e leva o diagnostico para a telemetria", (t) => {
  if (process.platform !== "win32") return t.skip("execucao PowerShell disponivel somente no Windows");
  const r = runTargetValidation("$script:foundAt = 99");
  assert.equal(r.ok, false);
  assert.deepEqual([r.letterQueries, r.refreshes], [2, 1], "repete estritamente uma vez");
  assert.match(r.sent, /Servicos: smphost=Running, StorSvc=Running, vds=ausente, Winmgmt=Running/);
  assert.match(r.sent, /Get-Disk: #0 NVMe GPT 512110190592 Online \| #4 USB MBR 2199023255552 Online/);
  assert.match(r.sent, /Get-Partition: volume esperado no disco #4, sem letra; #0 1 particao\(oes\) letras=\[C\] \| #4 1 particao\(oes\) letras=\[\]/);
  assert.match(r.sent, /Get-Volume: FAT32 Removable 2199022206976 Healthy\/OK/);
  assert.match(r.sent, /Win32: disco #4 tipo=Unknown tamanho=2199022206976 offset=1048576 fs=FAT32 driveType=2/);
  assert.match(r.sent, /CmdletizationQuery_NotFound_DriveLetter/, "o erro original continua na mensagem");
  assert.ok(!/SERIE-SECRETA|UID-SECRETO|\0/.test(r.log), "sem numero de serie nem caractere nulo");
  assert.match(formatBadAvatarPrepareErrorForUser(new Error(r.sent), "D:\\"), /Reinicie o computador/);

  // Uma camada que nao responde nao derruba as outras, e um texto enorme nao expulsa o erro.
  const broken = runTargetValidation([
    "$script:foundAt = 99",
    "function Get-Disk { throw 'Acesso negado.' }",
    "function Get-CimInstance { throw ('x' * 5000) }",
  ].join("\n"));
  assert.match(broken.sent, /particao da unidade nao encontrada: diagnostico/);
  assert.match(broken.sent, /Get-Disk: erro: Acesso negado\./);
  assert.match(broken.sent, /Get-Volume: FAT32/);
  assert.match(broken.sent, /CmdletizationQuery_NotFound_DriveLetter/);
  assert.doesNotMatch(
    formatBadAvatarPrepareErrorForUser(new Error(broken.sent), "D:\\"),
    /antivírus/,
    "o Acesso negado do diagnostico nao vira culpa do antivirus",
  );
});

// O Storage Management pode travar de vez depois de uma queda de USB, e de fora nada encerra o script
// elevado: sem prazo, a tela ficava em "Formatando" ate fechar o app.
test("Windows que para de responder depois da primeira falha encerra o preparo com erro e diagnostico", (t) => {
  if (process.platform !== "win32") return t.skip("execucao PowerShell disponivel somente no Windows");
  const r = runTargetValidation([
    "$script:foundAt = 99",
    "$script:hung = @('Update-HostStorageCache', 'Get-Partition', 'Get-Disk', 'Get-Volume')",
  ].join("\n"));
  assert.equal(r.ok, false);
  assert.deepEqual(r.waited, [
    "Update-HostStorageCache=30", "Get-Partition=30", "Get-Disk=30", "Get-Partition=30", "Get-Volume=30",
  ], "toda consulta depois da primeira falha tem prazo");
  assert.match(r.log, /Update-HostStorageCache falhou: sem resposta do Windows em 30 s/);
  assert.match(r.log, /Segunda consulta falhou: sem resposta do Windows em 30 s/);
  assert.match(r.sent, /Get-Disk: erro: sem resposta do Windows em 30 s/);
  assert.match(r.sent, /Servicos: smphost=Running/, "as outras camadas continuam sendo consultadas");
  assert.match(r.sent, /Win32: disco #4 tipo=Unknown/);
  assert.match(r.sent, /CmdletizationQuery_NotFound_DriveLetter/, "o erro enviado e o da primeira consulta, nao o prazo");
  assert.match(
    formatBadAvatarPrepareErrorForUser(new Error(r.sent), "D:\\"),
    /Esta tentativa não apagou nada\. Reinicie o computador/,
  );

  // So a atualizacao do cache trava: a segunda consulta ainda decide.
  const slowRefresh = runTargetValidation("$script:foundAt = 2\n$script:hung = @('Update-HostStorageCache')");
  assert.equal(slowRefresh.ok, true, slowRefresh.log);
  assert.match(slowRefresh.log, /Update-HostStorageCache falhou: sem resposta do Windows em 30 s/);
  assert.ok(readStorageCacheRecovery(slowRefresh.log));
});

test("Invoke-StorageQuery com jobs de verdade: devolve a resposta, repassa o erro e desiste no prazo", (t) => {
  if (process.platform !== "win32") return t.skip("execucao PowerShell disponivel somente no Windows");
  const query = psFunction(bigDriveScript(), "Invoke-StorageQuery");
  assert.match(query, /-Timeout 30\b/);
  const executed = runPowerShellCode([
    query,
    "$r = [ordered]@{}",
    // Get-DnsClient e gerado do mesmo jeito que os cmdlets do modulo Storage (CDXML) e nao toca em disco.
    "$r.achou = @(Invoke-StorageQuery 'Get-DnsClient')[0].GetType().Name",
    "try { Invoke-StorageQuery 'Get-DnsClient' @{ InterfaceAlias = 'nao-existe' } } catch { $r.erro = $_.FullyQualifiedErrorId }",
    query.replace("-Timeout 30", "-Timeout 1"),
    "function Get-Preso([switch]$AsJob) { Register-ObjectEvent (New-Object Timers.Timer) Elapsed -Action { } }",
    "try { Invoke-StorageQuery 'Get-Preso' } catch { $r.preso = $_.Exception.Message }",
    "$r | ConvertTo-Json -Compress",
  ].join("\n"));
  assert.equal(executed.status, 0, executed.stderr || executed.stdout);
  assert.deepEqual(JSON.parse(executed.stdout.trim()), {
    achou: "CimInstance",
    erro: "CmdletizationQuery_NotFound_InterfaceAlias,Get-DnsClient",
    preso: "sem resposta do Windows em 30 s",
  });
});

// [[electron-main-programa-negado-pelo-windows-derruba-lista-ejecao-e-botao-de-preparar_2026-12-30T00-05]]
test("formatacao concluida nao vira erro quando o Windows nega o PowerShell que so fecha as janelas do Explorer", {
  skip: process.platform !== "win32",
}, async (t) => {
  const realSpawn = childProcess.spawn;
  let opened = 0;
  t.mock.method(childProcess, "spawn", (_exe, args) => {
    if (++opened === 2) throw Object.assign(new Error("spawn EPERM"), { code: "EPERM" });
    // A janela de permissao foi aceita e o script elevado terminou bem: log gravado e codigo 0.
    const ps1Path = args.at(-1).match(/'-File','([^']+)'/)[1];
    fs.writeFileSync(`${ps1Path}.log`, "Particao final: 62518624256 bytes\r\n");
    return realSpawn(process.execPath, ["-e", "console.log(0)"], { windowsHide: true });
  });

  assert.deepEqual(
    await formatVolumeFat32("Q:\\", () => {}, "BADAVATAR", validGuard),
    { partitionBytes: 62_518_624_256 },
  );
  assert.equal(opened, 2);
});

test("a validacao do alvo termina antes de qualquer comando que apaga", () => {
  for (const script of [smallDriveScript(), bigDriveScript()]) {
    const body = script.slice(script.indexOf("try {\n  Close-ExplorerWindows"));
    const lookup = body.indexOf("$partition = Get-TargetPartition '");
    assert.ok(lookup > 0);
    for (const destructive of ["Format-Volume -DriveLetter", "Invoke-DiskpartScript", "Invoke-Fat32FormatTool", "format.com"]) {
      assert.ok(body.indexOf(destructive) > lookup, `${destructive} vem depois da consulta da particao`);
    }
  }
});
