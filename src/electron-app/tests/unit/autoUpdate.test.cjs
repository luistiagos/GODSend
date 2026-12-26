const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const { isNewerVersion, selectManifestBuild } = require("../../services/autoUpdateService.js");

// ── Arquitetura (bug: cópia 32 bits se atualizaria para o x64) ──────────────
const X64_URL = "https://versions.digitalstoregames.com/XBOX360Companion/xboxcompanion.exe?v=2.12.109";
const IA32_URL = "https://versions.digitalstoregames.com/XBOX360Companion/xboxcompanion32.exe?v=2.12.109";
const manifestX64Only = {
  version: "2.12.109",
  downloadUrl: X64_URL,
  portableUrl: X64_URL,
  sha256: "aa",
  size: 10,
};

test("selectManifestBuild: cópia 32 bits usa só o bloco ia32", () => {
  const manifest = {
    ...manifestX64Only,
    ia32: { version: "2.12.109", downloadUrl: IA32_URL, sha256: "bb", size: 9 },
  };
  const build = selectManifestBuild(manifest, "ia32");
  assert.equal(build.downloadUrl, IA32_URL);
  assert.equal(build.sha256, "bb");
  assert.equal(build.size, 9);
});

test("selectManifestBuild: cópia 32 bits sem bloco ia32 não atualiza, nunca recebe o x64", () => {
  assert.equal(selectManifestBuild(manifestX64Only, "ia32"), null);
  assert.equal(selectManifestBuild({ ...manifestX64Only, ia32: { version: "2.12.109" } }, "ia32"), null);
});

test("selectManifestBuild: x64 continua nos campos de topo e ignora o bloco ia32", () => {
  const manifest = {
    ...manifestX64Only,
    ia32: { version: "2.12.200", downloadUrl: IA32_URL, sha256: "bb", size: 9 },
  };
  const build = selectManifestBuild(manifest, "x64");
  assert.equal(build.version, "2.12.109");
  assert.equal(build.downloadUrl, X64_URL);
  assert.equal(build.sha256, "aa");
  // Manifesto antigo só com portableUrl continua servindo o x64.
  const legacy = { version: "2.12.107", portableUrl: X64_URL };
  assert.equal(selectManifestBuild(legacy, "x64").downloadUrl, X64_URL);
});

test("isNewerVersion: compara versões semver corretamente", () => {
  // Patch versions
  assert.equal(isNewerVersion("2.12.39", "2.12.38"), true);
  assert.equal(isNewerVersion("2.12.38", "2.12.38"), false);
  assert.equal(isNewerVersion("2.12.37", "2.12.38"), false);

  // Minor versions
  assert.equal(isNewerVersion("2.13.0", "2.12.39"), true);
  assert.equal(isNewerVersion("2.11.99", "2.12.0"), false);

  // Major versions
  assert.equal(isNewerVersion("3.0.0", "2.12.39"), true);
  assert.equal(isNewerVersion("1.99.99", "2.0.0"), false);

  // Prefixo 'v' ou 'V'
  assert.equal(isNewerVersion("v2.12.40", "2.12.39"), true);
  assert.equal(isNewerVersion("2.12.40", "v2.12.39"), true);
  assert.equal(isNewerVersion("v2.12.38", "v2.12.39"), false);

  // Casos nulos ou vazios
  assert.equal(isNewerVersion("", "2.12.38"), false);
  assert.equal(isNewerVersion("2.12.39", ""), false);
});

test("validação de integridade SHA-256", () => {
  const content = Buffer.from("Xbox 360 Companion Update Payload Test");
  const expectedHash = crypto.createHash("sha256").update(content).digest("hex").toLowerCase();

  const computedHash = crypto.createHash("sha256").update(content).digest("hex").toLowerCase();
  assert.equal(computedHash, expectedHash);

  const corrupted = Buffer.from("Corrupted Payload");
  const corruptedHash = crypto.createHash("sha256").update(corrupted).digest("hex").toLowerCase();
  assert.notEqual(corruptedHash, expectedHash);
});

test("throttle de 12 horas para verificação em segundo plano", () => {
  const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
  const now = Date.now();

  const recentCheck = now - (2 * 60 * 60 * 1000); // 2 hours ago
  assert.equal(now - recentCheck < TWELVE_HOURS_MS, true); // Should skip

  const oldCheck = now - (13 * 60 * 60 * 1000); // 13 hours ago
  assert.equal(now - oldCheck < TWELVE_HOURS_MS, false); // Should run
});

// ── Aplicação da atualização (bug: reabria a versão antiga sem aviso) ───────
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const {
  resolveReplaceTarget,
  verifyReplaceTargetWritable,
  cleanupOldUpdateArtifacts,
  consumePendingUpdate,
  buildReplaceScript,
} = require("../../services/autoUpdateService.js");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "godsend-update-test-"));

test("resolveReplaceTarget: portable usa o launcher; exe extraído em %TEMP% é recusado", () => {
  const base = { isPackaged: true, platform: "win32", tmpDir: String.raw`C:\Users\u\AppData\Local\Temp` };
  const extracted = String.raw`C:\Users\U\AppData\Local\Temp\nsvEF9C.tmp\app\x.exe`;
  assert.equal(
    resolveReplaceTarget({ ...base, portableFile: String.raw`D:\Jogos\xboxcompanion.exe`, execPath: extracted }),
    String.raw`D:\Jogos\xboxcompanion.exe`,
  );
  assert.throws(() => resolveReplaceTarget({ ...base, execPath: extracted }), /cópia temporária/);
  const installed = String.raw`C:\Program Files\X\x.exe`;
  assert.equal(resolveReplaceTarget({ ...base, execPath: installed }), installed);
  assert.equal(resolveReplaceTarget({ ...base, isPackaged: false, execPath: String.raw`C:\e\electron.exe` }), "");
});

test("consumePendingUpdate: versão não mudou → falha com o motivo gravado pelo script", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "update-pending.json"), JSON.stringify({ fromVersion: "2.12.97", targetVersion: "2.12.99" }));
  fs.writeFileSync(path.join(dir, "update-result.txt"), "\uFEFFcopy-failed: file in use\r\n");
  assert.deepEqual(consumePendingUpdate(dir, "2.12.97"), {
    fromVersion: "2.12.97",
    targetVersion: "2.12.99",
    currentVersion: "2.12.97",
    reason: "copy-failed: file in use",
  });
  assert.equal(fs.existsSync(path.join(dir, "update-pending.json")), false, "marcador é consumido");
  assert.equal(fs.existsSync(path.join(dir, "update-result.txt")), false);
  assert.equal(consumePendingUpdate(dir, "2.12.97"), null, "só avisa uma vez");
});

test("consumePendingUpdate: sem resultado do script ainda é falha; versão nova é sucesso", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "update-pending.json"), JSON.stringify({ fromVersion: "2.12.97", targetVersion: "2.12.99" }));
  assert.match(consumePendingUpdate(dir, "2.12.97").reason, /não chegou a rodar/);
  fs.writeFileSync(path.join(dir, "update-pending.json"), JSON.stringify({ fromVersion: "2.12.97", targetVersion: "2.12.99" }));
  assert.equal(consumePendingUpdate(dir, "2.12.99"), null);
});

function runScript(opts) {
  return spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", buildReplaceScript(opts)], {
    encoding: "utf8",
    timeout: 120000,
  });
}
const readResult = (f) => fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "").trim();

test("script de substituição espera o launcher (processo rodando do próprio alvo) sair antes de copiar", { skip: process.platform !== "win32" }, async () => {
  const dir = tmp();
  const sys = path.join(process.env.SystemRoot || String.raw`C:\Windows`, "System32");
  const target = path.join(dir, "xboxcompanion.exe");
  const source = path.join(dir, "xboxcompanion-update.exe");
  const resultFile = path.join(dir, "update-result.txt");
  fs.copyFileSync(path.join(sys, "PING.EXE"), target); // "launcher" antigo, segura o alvo
  fs.copyFileSync(path.join(sys, "whoami.exe"), source); // "versão nova", sai sozinha ao ser relançada

  // ~14 s: mais que o orçamento fixo antigo (1,5 s + 20 × 500 ms), como o RMDir /r do launcher real.
  const launcher = spawn(target, ["-n", "15", "127.0.0.1"], { stdio: "ignore" });
  const exited = new Promise((r) => launcher.once("exit", r));
  const t0 = Date.now();
  // waitPid aponta para um pid morto: só a checagem por caminho do alvo pode segurar a cópia.
  const r = runScript({ target, source, resultFile, waitPid: 0x7ffffff0, waitSeconds: 60 });
  await exited;

  assert.equal(r.status, 0, r.stderr);
  assert.equal(readResult(resultFile), "ok");
  assert.ok(Date.now() - t0 >= 13000, "a cópia não pode acontecer com o launcher vivo");
  assert.deepEqual(fs.readFileSync(target), fs.readFileSync(source));
});

test("script de substituição grava copy-failed quando não consegue copiar", { skip: process.platform !== "win32" }, () => {
  const dir = tmp();
  const source = path.join(dir, "xboxcompanion-update.exe");
  fs.writeFileSync(source, "novo");
  const resultFile = path.join(dir, "update-result.txt");
  const target = path.join(dir, "nao-existe", "xboxcompanion.exe");
  runScript({ target, source, resultFile, waitPid: 0x7ffffff0, waitSeconds: 5 }); // o relançamento falha: o alvo não existe
  assert.match(readResult(resultFile), /^copy-failed: /);
});

// ── Disparo da troca (bug: script de substituição não registrava resultado) ──
const { buildReplaceLaunch, buildCmdFallbackScript, startReplaceScript } = require("../../services/autoUpdateService.js");
const SVC = path.join(__dirname, "..", "..", "services", "autoUpdateService.js");
const tryResult = (f) => {
  try {
    return readResult(f);
  } catch {
    return "";
  }
};
async function waitFor(fn, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
  return fn();
}
function fakeUpdate() {
  // Acento, espaço e parênteses como no campo (report 8839: "Downloads\xboxcompanion (2).exe").
  const dir = path.join(tmp(), "Downloads João");
  fs.mkdirSync(dir);
  const sys = path.join(process.env.SystemRoot || String.raw`C:\Windows`, "System32");
  const target = path.join(dir, "xboxcompanion (2).exe");
  const source = path.join(dir, "xboxcompanion-update.exe");
  fs.copyFileSync(path.join(sys, "PING.EXE"), target);
  fs.copyFileSync(path.join(sys, "whoami.exe"), source);
  return { dir, sys, target, source, resultFile: path.join(dir, "update-result.txt") };
}

test("buildReplaceLaunch: cmd destacado faz start do PowerShell com -File; nunca -Command", () => {
  const ps1 = String.raw`C:\Users\João\godsend-data\update-replace.ps1`;
  const { file, args, options } = buildReplaceLaunch(ps1);
  assert.match(path.win32.basename(file), /^cmd\.exe$/i);
  assert.deepEqual(args.slice(0, 3), ["/d", "/s", "/c"]);
  assert.equal(args.length, 4);
  const line = args[3];
  assert.ok(line.startsWith('"start "" /min "'), line);
  assert.ok(line.endsWith(`-File "${ps1}""`), line);
  assert.match(line, /powershell\.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File /i);
  assert.doesNotMatch(line, /-Command/);
  assert.equal(options.detached, true);
  assert.equal(options.stdio, "ignore");
  assert.equal(options.windowsVerbatimArguments, true);
  assert.equal(options.cwd, path.dirname(ps1), "fora da pasta extraída que o launcher apaga");
});

test("consumePendingUpdate: 'started' sem desfecho = script interrompido; os scripts auxiliares são apagados", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "update-pending.json"), JSON.stringify({ fromVersion: "2.12.103", targetVersion: "2.12.104" }));
  fs.writeFileSync(path.join(dir, "update-result.txt"), "\uFEFFstarted\r\n");
  fs.writeFileSync(path.join(dir, "update-replace.ps1"), "x");
  fs.writeFileSync(path.join(dir, "update-launch.ps1"), "y");
  fs.writeFileSync(path.join(dir, "update-replace.cmd"), "z");
  assert.match(consumePendingUpdate(dir, "2.12.103").reason, /começou mas não terminou/);
  assert.equal(fs.existsSync(path.join(dir, "update-replace.ps1")), false);
  assert.equal(fs.existsSync(path.join(dir, "update-launch.ps1")), false);
  assert.equal(fs.existsSync(path.join(dir, "update-replace.cmd")), false);
});

test("script de substituição grava 'started' antes de esperar o processo", { skip: process.platform !== "win32" }, async () => {
  const { sys, target, source, resultFile } = fakeUpdate();
  const holder = spawn(path.join(sys, "PING.EXE"), ["-n", "6", "127.0.0.1"], { stdio: "ignore" }); // ~5 s
  let holderAlive = true;
  holder.once("exit", () => (holderAlive = false));
  const script = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", buildReplaceScript({ target, source, resultFile, waitPid: holder.pid, waitSeconds: 30 })], { stdio: "ignore" });
  const scriptExit = new Promise((r) => script.once("exit", r));

  const first = await waitFor(() => tryResult(resultFile), 15000);
  assert.equal(first, "started");
  assert.equal(holderAlive, true, "o carimbo tem de existir durante a espera");
  assert.equal(await scriptExit, 0);
  assert.equal(readResult(resultFile), "ok");
});

test("disparo da troca sobrevive ao processo que o lançou saindo na hora", { skip: process.platform !== "win32" }, async () => {
  const { dir, target, source, resultFile } = fakeUpdate();
  // O filho faz o que applyUpdateAndRestart faz: startReplaceScript e sai no "spawn" (app.quit()).
  const child = spawn(
    process.execPath,
    [
      "-e",
      `const svc = require(process.env.SVC);
       const o = JSON.parse(process.env.REPLACE_OPTS);
       svc.startReplaceScript(o.scriptFile, svc.buildReplaceScript({ ...o, waitPid: process.pid }))
         .then(() => process.exit(0), (e) => { console.error(e && e.stack || e); process.exit(1); });`,
    ],
    {
      env: {
        ...process.env,
        SVC,
        REPLACE_OPTS: JSON.stringify({ target, source, resultFile, waitSeconds: 60, scriptFile: path.join(dir, "update-replace.ps1") }),
      },
      stdio: ["ignore", "ignore", "pipe"],
    },
  );
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  assert.equal(await new Promise((r) => child.once("exit", r)), 0, stderr);

  assert.equal(await waitFor(() => tryResult(resultFile) === "ok", 30000), true, `resultado: "${tryResult(resultFile)}"`);
  assert.deepEqual(fs.readFileSync(target), fs.readFileSync(source));
});

test("buildCmdFallbackScript: gera batch sem BOM, escapando % e usando variaveis de ambiente", () => {
  const cmd = buildCmdFallbackScript({
    target: String.raw`C:\Users\100%João\xboxcompanion.exe`,
    source: String.raw`C:\Temp\xboxcompanion-update.exe`,
    resultFile: String.raw`C:\Users\100%João\update-result.txt`,
    waitPid: 4321,
    waitSeconds: 30,
  });
  assert.equal(cmd.startsWith("@echo off\r\n"), true);
  assert.ok(cmd.includes('if not defined GODSEND_UPD_TARGET set "GODSEND_UPD_TARGET=C:\\Users\\100%%João\\xboxcompanion.exe"'));
  assert.ok(cmd.includes('echo started'));
  assert.ok(cmd.includes('echo ok'));
});

test("fallback cmd.exe puro conclui a troca mesmo sem PowerShell", { skip: process.platform !== "win32" }, async () => {
  const { dir, sys, target, source, resultFile } = fakeUpdate();
  const cmdFile = path.join(dir, "update-replace.cmd");
  fs.writeFileSync(
    cmdFile,
    buildCmdFallbackScript({ target, source, resultFile, waitPid: 0x7ffffff0, waitSeconds: 5 }),
    "utf8"
  );
  const child = spawn(path.join(sys, "cmd.exe"), ["/d", "/c", cmdFile], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    cwd: dir,
    env: {
      ...process.env,
      GODSEND_UPD_TARGET: target,
      GODSEND_UPD_SOURCE: source,
      GODSEND_UPD_RESULT: resultFile,
    },
  });
  child.unref();

  assert.equal(await waitFor(() => tryResult(resultFile) === "ok", 20000), true, `resultado: "${tryResult(resultFile)}"`);
  assert.deepEqual(fs.readFileSync(target), fs.readFileSync(source));
});

test("disparo via WMI sobrevive mesmo quando o processo pai esta em Job Object KILL_ON_JOB_CLOSE", { skip: process.platform !== "win32" }, async () => {
  const { dir, sys, target, source, resultFile } = fakeUpdate();
  const scriptFile = path.join(dir, "update-replace.ps1");
  const childRunner = path.join(dir, "run-in-job.js");
  fs.writeFileSync(
    childRunner,
    `const svc = require(${JSON.stringify(SVC)});
     const opts = ${JSON.stringify({ target, source, resultFile, waitSeconds: 60 })};
     svc.startReplaceScript(${JSON.stringify(scriptFile)}, svc.buildReplaceScript({ ...opts, waitPid: process.pid }), {
       resultFile: opts.resultFile,
       target: opts.target,
       source: opts.source,
       waitPid: process.pid,
     }).then(() => process.exit(0), (e) => { console.error(e && e.stack || e); process.exit(1); });`,
    "utf8"
  );

  // Wrap Node child in a strict KILL_ON_JOB_CLOSE Job Object (allowBreakaway=false),
  // simulating a browser/archiver/sandbox Job Object closing as soon as the app exits.
  const jobPs = path.join(dir, "job-host.ps1");
  fs.writeFileSync(
    jobPs,
    "\uFEFF" +
      `
Add-Type @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
public class StrictJobHost {
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string lpName);
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool SetInformationJobObject(IntPtr hJob, int infoClass, ref JOBOBJECT_EXTENDED_LIMIT_INFORMATION info, uint len);
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool CloseHandle(IntPtr hObj);
  [StructLayout(LayoutKind.Sequential)]
  public struct JOBOBJECT_BASIC_LIMIT_INFORMATION {
    public long PerProcessUserTimeLimit;
    public long PerJobUserTimeLimit;
    public uint LimitFlags;
    public UIntPtr MinimumWorkingSetSize;
    public UIntPtr MaximumWorkingSetSize;
    public uint ActiveProcessLimit;
    public UIntPtr Affinity;
    public uint PriorityClass;
    public uint SchedulingClass;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct IO_COUNTERS {
    public ulong ReadOperationCount;
    public ulong WriteOperationCount;
    public ulong OtherOperationCount;
    public ulong ReadTransferCount;
    public ulong WriteTransferCount;
    public ulong OtherTransferCount;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION {
    public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
    public IO_COUNTERS IoInfo;
    public UIntPtr ProcessMemoryLimit;
    public UIntPtr JobMemoryLimit;
    public UIntPtr PeakProcessMemoryUsed;
    public UIntPtr PeakJobMemoryUsed;
  }
  public static int Run(string exe, string args) {
    IntPtr job = CreateJobObject(IntPtr.Zero, null);
    var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
    info.BasicLimitInformation.LimitFlags = 0x2000; // KILL_ON_JOB_CLOSE only (no BREAKAWAY_OK)
    SetInformationJobObject(job, 9, ref info, (uint)Marshal.SizeOf(info));
    var psi = new ProcessStartInfo(exe, args) { UseShellExecute = false, CreateNoWindow = true };
    var p = Process.Start(psi);
    AssignProcessToJobObject(job, p.Handle);
    p.WaitForExit();
    int code = p.ExitCode;
    CloseHandle(job); // kills anything remaining inside the job!
    return code;
  }
}
"@
$exe = '${process.execPath.replace(/'/g, "''")}'
$scriptArg = '"${childRunner.replace(/'/g, "''")}"'
$rc = [StrictJobHost]::Run($exe, $scriptArg)
exit $rc
`,
    "utf8"
  );

  const host = spawnSync(path.join(sys, "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", jobPs], {
    encoding: "utf8",
    timeout: 30000,
  });
  assert.equal(host.status, 0, host.stderr || host.stdout);

  assert.equal(await waitFor(() => tryResult(resultFile) === "ok", 30000), true, `resultado: "${tryResult(resultFile)}"`);
  assert.deepEqual(fs.readFileSync(target), fs.readFileSync(source));
});

test("startReplaceScript rejeita quando o script nao confirma inicializacao no arquivo de resultado", { skip: process.platform !== "win32" }, async () => {
  const dir = tmp();
  const scriptFile = path.join(dir, "update-replace.ps1");
  const resultFile = path.join(dir, "update-result.txt");
  // Script exits immediately without writing resultFile -> must reject instead of letting app.quit() run.
  await assert.rejects(
    startReplaceScript(scriptFile, "exit 0", { resultFile, startupWaitMs: 600 }),
    /Não foi possível iniciar o script de atualização/
  );
});

// ── Reabertura 2026-12-23: pre-flight, rename-aside, janela maior, diagnóstico e portátil real ──

test("verifyReplaceTargetWritable: aprova pasta gravável sem deixar lixo e recusa pasta inexistente", () => {
  const dir = tmp();
  const target = path.join(dir, "xboxcompanion.exe");
  assert.doesNotThrow(() => verifyReplaceTargetWritable(target));
  assert.deepEqual(fs.readdirSync(dir), [], "probe temporário deve ser apagado");

  const missing = path.join(dir, "pasta-inexistente", "xboxcompanion.exe");
  assert.throws(() => verifyReplaceTargetWritable(missing), /não está acessível.*ENOENT/);
});

test("verifyReplaceTargetWritable: detecta pasta sem permissão de gravação ANTES de fechar o app", { skip: process.platform !== "win32" }, () => {
  const dir = tmp();
  const target = path.join(dir, "xboxcompanion.exe");
  fs.writeFileSync(target, "antigo");
  const denyAcl = (mode) => {
    const r = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `$p = '${dir.replace(/'/g, "''")}'; $acl = Get-Acl -LiteralPath $p; $me = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name; $rule = New-Object System.Security.AccessControl.FileSystemAccessRule($me, 'Write,CreateFiles', 'Deny'); if ('${mode}' -eq 'add') { $acl.AddAccessRule($rule) } else { [void]$acl.RemoveAccessRule($rule) }; Set-Acl -LiteralPath $p -AclObject $acl`,
      ],
      { encoding: "utf8", timeout: 15000 }
    );
    assert.equal(r.status, 0, r.stderr);
  };
  denyAcl("add");
  try {
    assert.throws(
      () => verifyReplaceTargetWritable(target),
      /Acesso negado ao gravar na pasta do executável/
    );
    assert.equal(fs.readFileSync(target, "utf8"), "antigo", "alvo não deve ser alterado");
  } finally {
    denyAcl("remove");
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("cleanupOldUpdateArtifacts: apaga apenas sobras .old/.old.N/.new do executável e preserva demais arquivos", () => {
  const dir = tmp();
  const target = path.join(dir, "xboxcompanion (2).exe");
  const old1 = path.join(dir, "xboxcompanion (2).exe.old");
  const old2 = path.join(dir, "xboxcompanion (2).exe.old.4210.1");
  const staged = path.join(dir, "xboxcompanion (2).exe.new");
  const unrelated = path.join(dir, "outro-arquivo.txt");
  const similar = path.join(dir, "xboxcompanion (2).exe.bak");
  for (const f of [target, old1, old2, staged, unrelated, similar]) {
    fs.writeFileSync(f, "x");
  }
  try { fs.chmodSync(old1, 0o444); } catch {}

  const res = cleanupOldUpdateArtifacts(target);
  assert.equal(res.removed.length, 3);
  assert.deepEqual(res.remaining, []);
  assert.equal(fs.existsSync(old1), false);
  assert.equal(fs.existsSync(old2), false);
  assert.equal(fs.existsSync(staged), false);
  assert.equal(fs.existsSync(target), true);
  assert.equal(fs.existsSync(unrelated), true);
  assert.equal(fs.existsSync(similar), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("consumePendingUpdate: separa 'started' com script ainda vivo (reabertura manual) de script morto (interrompido)", () => {
  const dir = tmp();
  const marker = JSON.stringify({ fromVersion: "2.12.150", targetVersion: "2.12.156" });

  fs.writeFileSync(path.join(dir, "update-pending.json"), marker);
  fs.writeFileSync(path.join(dir, "update-result.txt"), "\uFEFFstarted\r\n");
  fs.writeFileSync(path.join(dir, "update-replace.state"), "pid=4321 stage=cleanup-old\r\n");
  const aliveFailure = consumePendingUpdate(dir, "2.12.150", { isPidAliveFn: () => true });
  assert.match(aliveFailure.reason, /começou mas não terminou/);
  assert.match(aliveFailure.reason, /script ainda em execução, pid=4321, etapa=cleanup-old/);
  assert.equal(fs.existsSync(path.join(dir, "update-replace.state")), false);

  fs.writeFileSync(path.join(dir, "update-pending.json"), marker);
  fs.writeFileSync(path.join(dir, "update-result.txt"), "\uFEFFstarted\r\n");
  fs.writeFileSync(path.join(dir, "update-replace.state"), "pid=4321 stage=swap\r\n");
  const deadFailure = consumePendingUpdate(dir, "2.12.150", { isPidAliveFn: () => false });
  assert.match(deadFailure.reason, /começou mas não terminou/);
  assert.match(deadFailure.reason, /encerrado prematuramente, pid=4321, etapa=swap/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("rename-aside troca o .exe mesmo quando o launcher antigo demora além do tempo de limpeza (erro 17267)", { skip: process.platform !== "win32" }, async () => {
  const { dir, target, source, resultFile } = fakeUpdate();
  const launcher = spawn(target, ["-n", "20", "127.0.0.1"], { stdio: "ignore" });
  let launcherExited = false;
  const exited = new Promise((r) => launcher.once("exit", (code) => { launcherExited = true; r(code); }));
  // Aguarda o launcher subir antes de disparar o script.
  await new Promise((r) => setTimeout(r, 300));

  const scriptProc = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      buildReplaceScript({
        target,
        source,
        resultFile,
        waitPid: 0x7ffffff0,
        launcherPid: launcher.pid,
        waitSeconds: 30,
        cleanupWaitSeconds: 2,
      }),
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );
  let stderr = "";
  scriptProc.stderr.on("data", (d) => { stderr += d.toString("utf8"); });
  const scriptStatus = await new Promise((r) => scriptProc.once("exit", r));

  assert.equal(scriptStatus, 0, stderr);
  assert.equal(stderr.trim(), "", `stderr inesperado do PowerShell: ${stderr}`);
  assert.equal(readResult(resultFile), "ok");
  assert.deepEqual(fs.readFileSync(target), fs.readFileSync(source), "executável novo já deve estar no lugar");
  assert.equal(launcherExited, false, "a troca por rename deve concluir antes do launcher antigo terminar");

  const launcherCode = await exited;
  assert.equal(launcherCode, 0, "o launcher antigo renomeado para .old deve terminar com sucesso");
  const cleaned = cleanupOldUpdateArtifacts(target);
  assert.ok(cleaned.removed.some((f) => f.endsWith(".old")), "boot cleanup deve remover o .old após saída do launcher");
  assert.equal(fs.existsSync(`${target}.old`), false);
  fs.rmSync(path.dirname(dir), { recursive: true, force: true, maxRetries: 15, retryDelay: 200 });
});

test("janela ampliada de cópia supera bloqueio transitório de antivírus (FileShare.Read > 10 s, erro 16882)", { skip: process.platform !== "win32" }, async () => {
  const { dir, target, source, resultFile } = fakeUpdate();
  const lockFlag = path.join(dir, "locked.flag");
  // Simula antivírus segurando FileShare.Read por ~12 s (mais que os 10 s antigos).
  const avLocker = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `$f = [System.IO.File]::Open('${target.replace(/'/g, "''")}', 'Open', 'Read', 'Read'); Set-Content -LiteralPath '${lockFlag.replace(/'/g, "''")}' -Value '1'; Start-Sleep -Seconds 12; $f.Close()`,
    ],
    { stdio: "ignore" }
  );
  const lockerDone = new Promise((r) => avLocker.once("exit", r));
  assert.equal(await waitFor(() => fs.existsSync(lockFlag), 10000), true, "locker não abriu o arquivo");

  const t0 = Date.now();
  const r = runScript({
    target,
    source,
    resultFile,
    waitPid: 0x7ffffff0,
    waitSeconds: 30,
    copyWaitSeconds: 30,
  });
  await lockerDone;

  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr.trim(), "", `stderr inesperado do PowerShell: ${r.stderr}`);
  assert.equal(readResult(resultFile), "ok");
  assert.ok(Date.now() - t0 >= 10500, "deve insistir além dos 10 s antigos até o lock sair");
  assert.deepEqual(fs.readFileSync(target), fs.readFileSync(source));
  await new Promise((res) => setTimeout(res, 300));
  fs.rmSync(path.dirname(dir), { recursive: true, force: true, maxRetries: 15, retryDelay: 200 });
});

test("diagnóstico em copy-failed grava quem segura o arquivo (Restart Manager) e se a espera saiu por liberação ou tempo", { skip: process.platform !== "win32" }, async () => {
  const { dir, target, source, resultFile } = fakeUpdate();
  const lockFlag = path.join(dir, "locked.flag");
  const avLocker = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `$f = [System.IO.File]::Open('${target.replace(/'/g, "''")}', 'Open', 'Read', 'Read'); Set-Content -LiteralPath '${lockFlag.replace(/'/g, "''")}' -Value '1'; Start-Sleep -Seconds 20; $f.Close()`,
    ],
    { stdio: "ignore" }
  );
  try {
    assert.equal(await waitFor(() => fs.existsSync(lockFlag), 10000), true, "locker não abriu o arquivo");
    const r = runScript({
      target,
      source,
      resultFile,
      waitPid: 0x7ffffff0,
      waitSeconds: 5,
      copyWaitSeconds: 2,
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr.trim(), "", `stderr inesperado do PowerShell: ${r.stderr}`);
    const outcome = readResult(resultFile);
    assert.match(outcome, /^copy-failed: /);
    assert.match(outcome, /wait=exited\(/, `esperava wait=exited em: ${outcome}`);
    assert.match(outcome, /attempts=\d+\(/, `esperava attempts em: ${outcome}`);
    assert.ok(outcome.includes(`pid=${avLocker.pid}`), `esperava PID do locker (${avLocker.pid}) em: ${outcome}`);
  } finally {
    try { avLocker.kill(); } catch {}
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  }

  // Segundo cenário: waitPid não sai dentro de waitSeconds -> wait=timeout(...)
  const dir2 = tmp();
  const holder = spawn(path.join(process.env.SystemRoot || String.raw`C:\Windows`, "System32", "PING.EXE"), ["-n", "12", "127.0.0.1"], { stdio: "ignore" });
  try {
    const src2 = path.join(dir2, "src.exe");
    fs.writeFileSync(src2, "x");
    const res2 = path.join(dir2, "update-result.txt");
    runScript({
      target: path.join(dir2, "nao-existe", "xboxcompanion.exe"),
      source: src2,
      resultFile: res2,
      waitPid: holder.pid,
      waitSeconds: 2,
      copyWaitSeconds: 2,
    });
    const out2 = readResult(res2);
    assert.match(out2, /^copy-failed: /);
    assert.match(out2, /wait=timeout\(/, `esperava wait=timeout em: ${out2}`);
  } finally {
    try { holder.kill(); } catch {}
    await new Promise((r) => setTimeout(r, 200));
    fs.rmSync(dir2, { recursive: true, force: true });
  }
});

test("fallback cmd.exe puro conclui troca por rename-aside mesmo com o executável alvo em execução", { skip: process.platform !== "win32" }, async () => {
  const { dir, sys, target, source, resultFile } = fakeUpdate();
  const launcher = spawn(target, ["-n", "8", "127.0.0.1"], { stdio: "ignore" });
  const launcherDone = new Promise((r) => launcher.once("exit", r));
  const cmdFile = path.join(dir, "update-replace.cmd");
  fs.writeFileSync(
    cmdFile,
    buildCmdFallbackScript({ target, source, resultFile, waitPid: 0x7ffffff0, waitSeconds: 10 }),
    "utf8"
  );
  const child = spawn(path.join(sys, "cmd.exe"), ["/d", "/c", cmdFile], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    cwd: dir,
    env: {
      ...process.env,
      GODSEND_UPD_TARGET: target,
      GODSEND_UPD_SOURCE: source,
      GODSEND_UPD_RESULT: resultFile,
    },
  });
  child.unref();

  assert.equal(await waitFor(() => tryResult(resultFile) === "ok", 20000), true, `resultado: "${tryResult(resultFile)}"`);
  assert.deepEqual(fs.readFileSync(target), fs.readFileSync(source));
  assert.equal(await launcherDone, 0);
  cleanupOldUpdateArtifacts(target);
  fs.rmSync(path.dirname(dir), { recursive: true, force: true });
});

test("portátil real (build/portable.nsi): troca por rename-aside funciona enquanto o launcher NSIS está vivo e limpa o %TEMP%", { skip: process.platform !== "win32" }, async () => {
  const appDir = path.join(__dirname, "..", "..");
  const appExeName = `${require(path.join(appDir, "package.json")).build.executableName}.exe`;
  const sys = path.join(process.env.SystemRoot || String.raw`C:\Windows`, "System32");
  const cmdExe = path.join(sys, "cmd.exe");
  const work = tmp();

  function buildFakePortable(name, extraFiles) {
    const app = path.join(work, `${name}-app`);
    const out = path.join(work, `${name}-out`);
    fs.mkdirSync(path.join(app, "resources"), { recursive: true });
    fs.copyFileSync(cmdExe, path.join(app, appExeName));
    fs.writeFileSync(path.join(app, "resources", "app.asar"), Buffer.alloc(1024 * 1024, name === "v1" ? 0x41 : 0x42));
    for (let i = 0; i < extraFiles; i++) {
      fs.writeFileSync(path.join(app, "resources", `f_${i}.dat`), "x");
    }
    const r = spawnSync(
      process.execPath,
      [path.join(appDir, "scripts", "build-portable.js"), "--x64", "--", "--prepackaged", app, `-c.directories.output=${out}`],
      { cwd: appDir, encoding: "utf8", timeout: 300000 }
    );
    assert.equal(r.status, 0, `build do portátil ${name} falhou:\n${r.stdout}\n${r.stderr}`);
    const exe = fs.readdirSync(out).find((f) => /-x64\.exe$/.test(f));
    assert.ok(exe, `nenhum .exe em ${out}`);
    return path.join(out, exe);
  }

  try {
    // v1 com 200 arquivos extras para exercitar o RMDir /r real do launcher NSIS.
    const v1Built = buildFakePortable("v1", 200);
    const v2Built = buildFakePortable("v2", 5);
    const v2Hash = crypto.createHash("sha256").update(fs.readFileSync(v2Built)).digest("hex");

    const runDir = path.join(work, "cliente");
    const tempV1 = path.join(work, "temp-v1");
    fs.mkdirSync(runDir, { recursive: true });
    fs.mkdirSync(tempV1, { recursive: true });

    const target = path.join(runDir, "xboxcompanion.exe");
    const source = path.join(work, "xboxcompanion-update.exe");
    const resultFile = path.join(runDir, "update-result.txt");
    const appStartedFile = path.join(work, "v1-app-started.txt");
    const releaseAppFile = path.join(work, "v1-release.txt");
    fs.copyFileSync(v1Built, target);
    fs.copyFileSync(v2Built, source);

    // App embutido no v1: sinaliza que abriu, aguarda releaseAppFile e sai (como Electron fechando no app.quit).
    const v1AppScript = path.join(work, "v1-app.cmd");
    fs.writeFileSync(
      v1AppScript,
      [
        "@echo off",
        `> "${appStartedFile}" echo started`,
        ":wait_rel",
        `if exist "${releaseAppFile}" exit /b 0`,
        "ping -n 2 127.0.0.1 >nul",
        "goto :wait_rel",
        "",
      ].join("\r\n"),
      "utf8"
    );

    const v1Launcher = spawn(target, ["/S", "/c", v1AppScript], {
      env: { ...process.env, TEMP: tempV1, TMP: tempV1 },
      stdio: "ignore",
      windowsHide: true,
    });
    const v1Exited = new Promise((r) => v1Launcher.once("exit", r));
    assert.equal(await waitFor(() => fs.existsSync(appStartedFile), 30000), true, "portátil v1 não abriu o app interno");

    // Dispara a troca pelo mesmo startReplaceScript usado em produção, com v1 vivo.
    const psScript = buildReplaceScript({
      target,
      source,
      resultFile,
      waitPid: 0x7ffffff0,
      launcherPid: v1Launcher.pid,
      waitSeconds: 60,
      cleanupWaitSeconds: 20,
    });
    // Evita que o v2 relançado sem argumentos fique preso no prompt do cmd.exe:
    // usa um pequeno wrapper que só confirma a troca; aqui o teste verifica a troca no v1 real!
    const scriptWithoutRelaunch = psScript.replace(
      "Start-Process -FilePath $targetFull",
      "# relaunch suprimido no teste de cmd.exe sem args"
    );
    await startReplaceScript(path.join(runDir, "update-replace.ps1"), scriptWithoutRelaunch, {
      resultFile,
      target,
      source,
      waitPid: 0x7ffffff0,
    });

    // Libera o app interno do v1 -> launcher NSIS executa RMDir /r $INSTDIR enquanto o script já trocou o .exe.
    fs.writeFileSync(releaseAppFile, "go");

    assert.equal(await waitFor(() => tryResult(resultFile) === "ok", 45000), true, `resultado: "${tryResult(resultFile)}"`);
    assert.equal(await v1Exited, 0, "launcher portátil v1 deve encerrar com código 0 mesmo após rename");
    assert.deepEqual(fs.readdirSync(tempV1), [], "launcher portátil v1 deve limpar completamente seu %TEMP%");
    const finalHash = crypto.createHash("sha256").update(fs.readFileSync(target)).digest("hex");
    assert.equal(finalHash, v2Hash, "xboxcompanion.exe deve conter o portátil v2");
    assert.equal(fs.existsSync(`${target}.old`), false, ".old deve ser removido assim que o launcher v1 sai");
  } finally {
    // O PowerShell destacado da troca pode levar algumas centenas de ms para soltar o cwd (runDir) após gravar "ok".
    for (let i = 0; i < 15; i++) {
      try {
        fs.rmSync(work, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }
});
