const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const http = require("node:http");
const { once } = require("node:events");
const childProcess = require("node:child_process");

const usbDevices = require("../../infrastructure/windowsUsbDeviceService.js");
const readiness = require("../../infrastructure/backendReadiness.js");
const settings = require("../../services/settingsService.js");
const fileSystem = require("../../infrastructure/fileSystem.js");
const { assessXboxLayout } = require("../../infrastructure/xboxDiskLayoutPolicy.js");

const winOnly = { skip: process.platform !== "win32", timeout: 30_000 };

const PENDRIVE_WIN32 = {
  RootPath: "E:\\",
  Label: "BADAVATAR",
  FileSystem: "FAT32",
  SizeBytes: 31_457_280_000,
  PartitionSizeBytes: 31_456_231_424,
  FreeBytes: 30_000_000_000,
  AllocationUnitBytes: 16_384,
  DiskNumber: 2,
  PartitionNumber: 1,
  DiskUniqueId: "SANDISK-SER-001",
  SerialNumber: "SANDISK-SER-001",
  VolumeGuid: "\\\\?\\Volume{0b1c2d3e-0000-0000-0000-000000000010}\\",
  FriendlyName: "Cruzer Blade",
  Manufacturer: "SanDisk",
  BusType: "USB",
  PartitionStyle: "MBR",
  PartitionCount: 1,
  MbrType: 12,
  PartitionOffset: 1_048_576,
  LogicalSectorSize: 512,
  PhysicalSectorSize: 512,
  DriveType: "Removable",
  DiskPath: "\\\\.\\PhysicalDrive2",
  OperationalStatus: "OK",
  HealthStatus: "Healthy",
  NeedsRepair: false,
  IsBoot: false,
  IsSystem: false,
  IsReadOnly: false,
  IsOffline: false,
  MountedPartitionCount: 1,
};

const HDD_USB_WIN32 = {
  RootPath: "F:\\",
  Label: "XBOX_HDD",
  FileSystem: "FAT32",
  SizeBytes: 1_000_000_000_000,
  PartitionSizeBytes: 999_990_000_000,
  FreeBytes: 850_000_000_000,
  AllocationUnitBytes: 32_768,
  DiskNumber: 3,
  PartitionNumber: 1,
  DiskUniqueId: "WD-ELEMENTS-999",
  SerialNumber: "WD-ELEMENTS-999",
  VolumeGuid: "\\\\?\\Volume{0b1c2d3e-0000-0000-0000-000000000020}\\",
  FriendlyName: "Elements 25A2",
  Manufacturer: "WD",
  BusType: "USB",
  PartitionStyle: "MBR",
  PartitionCount: 1,
  MbrType: 12,
  PartitionOffset: 1_048_576,
  LogicalSectorSize: 512,
  PhysicalSectorSize: 4096,
  DriveType: "Fixed",
  DiskPath: "\\\\.\\PhysicalDrive3",
  OperationalStatus: "OK",
  HealthStatus: "Healthy",
  NeedsRepair: false,
  IsBoot: false,
  IsSystem: false,
  IsReadOnly: false,
  IsOffline: false,
  MountedPartitionCount: 1,
};

async function startFakeBackend(t, handler) {
  const server = http.createServer(handler);
  t.after(() => new Promise((resolve) => {
    readiness.markBackendStopped();
    usbDevices.setNativeUsbCliEnabledForTests(null);
    server.close(resolve);
    server.closeAllConnections();
  }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  t.mock.method(settings, "getConfiguredServerPort", () => port);
  readiness.markBackendListening();
  return port;
}

function forbidPowerShellSpawn(t) {
  t.mock.method(childProcess, "spawn", (exe) => {
    throw new Error(`PowerShell nao deveria ter sido aberto (${exe})`);
  });
}

test("Win32 via backend HTTP: lista pendrive + HD externo, revalida e le layout com ZERO PowerShell", winOnly, async (t) => {
  const seenUrls = [];
  await startFakeBackend(t, (req, res) => {
    seenUrls.push(req.url);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      ok: true,
      elapsedMs: 4,
      devices: [PENDRIVE_WIN32, HDD_USB_WIN32],
      drives: [
        { rootPath: "C:\\", driveType: "Fixed", busType: "NVMe", durationMs: 1, status: "skipped_non_usb" },
        { rootPath: "E:\\", driveType: "Removable", busType: "USB", durationMs: 2, status: "ok" },
        { rootPath: "F:\\", driveType: "Fixed", busType: "USB", durationMs: 2, status: "ok" },
      ],
    }));
  });
  forbidPowerShellSpawn(t);

  const devices = await usbDevices.enumerateSafeWindowsUsbDevices(true);
  assert.deepEqual(devices.map((d) => d.rootPath), ["E:\\", "F:\\"]);
  assert.equal(devices[0].safety.allowed, true);
  assert.equal(devices[1].safety.allowed, true);
  assert.equal(devices[0].allocationUnitBytes, 16_384);
  assert.equal(devices[1].driveType, "Fixed");
  assert.equal(assessXboxLayout(devices[0]).verdict, "ok");

  // Revalidacao do preparo passa sem abrir PowerShell.
  const revalidated = await usbDevices.requireSafeWindowsUsbTarget("e:", devices[0].fingerprint);
  assert.equal(revalidated.fingerprint, devices[0].fingerprint);

  // Leitura de layout fisico usa o Win32 nativo sem abrir PowerShell.
  const layout = await usbDevices.readWindowsUsbDiskLayout("f:");
  assert.ok(layout);
  assert.equal(layout.partitionStyle, "MBR");
  assert.equal(layout.partitionCount, 1);
  assert.equal(layout.mbrType, 12);
  assert.equal(layout.logicalSectorSize, 512);
  assert.equal(layout.partitionOffsetBytes, 1_048_576);

  assert.ok(seenUrls.some((u) => u.includes("health=1")));
  assert.ok(seenUrls.some((u) => u.includes("root=E%3A%5C")));
});

test("Win32 via backend HTTP: preserva PartitionOffset=0 (superfloppy) para o portao de layout rejeitar", winOnly, async (t) => {
  await startFakeBackend(t, (_req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      ok: true,
      elapsedMs: 3,
      devices: [{ ...PENDRIVE_WIN32, PartitionOffset: 0 }],
      drives: [],
    }));
  });
  forbidPowerShellSpawn(t);

  const [device] = await usbDevices.enumerateSafeWindowsUsbDevices(false);
  assert.equal(device.partitionOffsetBytes, 0);
  const verdict = assessXboxLayout(device);
  assert.equal(verdict.verdict, "rejected");
  assert.ok(verdict.codes.includes("SUPERFLOPPY"));
});

test("Win32 via backend HTTP: unidade travada G:\\ nao impede listar E:\\ e spin-up retry recupera HD lento", winOnly, async (t) => {
  let calls = 0;
  const seenUrls = [];
  await startFakeBackend(t, (req, res) => {
    calls++;
    seenUrls.push(req.url);
    res.writeHead(200, { "Content-Type": "application/json" });
    if (calls === 1) {
      // Primeira tentativa: HD USB em spin-up deu timeout e nenhum outro dispositivo apareceu.
      res.end(JSON.stringify({
        ok: true,
        elapsedMs: 6000,
        devices: [],
        drives: [{ rootPath: "F:\\", driveType: "Fixed", durationMs: 6000, status: "timeout", error: "per_drive_timeout" }],
        timedOut: ["F:\\"],
      }));
      return;
    }
    // Segunda tentativa com timeoutMs=12000: HD acordou, mas G:\ continua travado.
    res.end(JSON.stringify({
      ok: true,
      elapsedMs: 1400,
      devices: [HDD_USB_WIN32],
      drives: [
        { rootPath: "F:\\", driveType: "Fixed", busType: "USB", durationMs: 1200, status: "ok" },
        { rootPath: "G:\\", driveType: "Removable", durationMs: 200, status: "timeout", error: "busy_timeout" },
      ],
      timedOut: ["G:\\"],
    }));
  });
  forbidPowerShellSpawn(t);

  const devices = await usbDevices.enumerateSafeWindowsUsbDevices(true);
  assert.deepEqual(devices.map((d) => d.rootPath), ["F:\\"]);
  assert.equal(calls, 2);
  assert.ok(seenUrls[1].includes("timeoutMs=12000"));
});

test("Win32 via backend HTTP: se o proprio alvo da revalidacao trava nas duas tentativas, lanca timeout honesto sem PowerShell", winOnly, async (t) => {
  await startFakeBackend(t, (_req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      ok: true,
      elapsedMs: 12000,
      devices: [],
      drives: [{ rootPath: "E:\\", driveType: "Removable", durationMs: 12000, status: "timeout" }],
      timedOut: ["E:\\"],
    }));
  });
  forbidPowerShellSpawn(t);
  t.mock.method(fs.promises, "stat", async () => ({ dev: 7 }));

  await assert.rejects(
    usbDevices.requireSafeWindowsUsbTarget("e:", "a".repeat(64)),
    (err) => {
      assert.equal(err.code, "USB_ENUMERATION_TIMEOUT");
      assert.match(err.message, /está conectado/);
      return true;
    },
  );
});

test("Win32 via CLI one-shot: funciona quando o backend HTTP esta parado, com ZERO PowerShell", winOnly, async (t) => {
  readiness.markBackendStopped();
  usbDevices.setNativeUsbCliEnabledForTests(true);
  t.after(() => {
    usbDevices.setNativeUsbCliEnabledForTests(null);
    readiness.markBackendStopped();
  });

  // Usa um script Node via execFile mockado para validar o caminho CLI sem depender do dist/ compilado.
  t.mock.method(fileSystem, "getGodsendExePath", () => process.execPath);
  const seenArgs = [];
  t.mock.method(childProcess, "execFile", (_exe, args, _opts, cb) => {
    seenArgs.push(args);
    setImmediate(() =>
      cb(
        null,
        JSON.stringify({ ok: true, elapsedMs: 12, devices: [PENDRIVE_WIN32], drives: [] }),
        "",
      ),
    );
    return { kill() {} };
  });
  forbidPowerShellSpawn(t);

  const devices = await usbDevices.enumerateSafeWindowsUsbDevices(true);
  assert.deepEqual(devices.map((d) => d.rootPath), ["E:\\"]);
  assert.deepEqual(seenArgs[0], ["--enumerate-windows-usb", "--health"]);
});

/** Troca o powershell.exe por um processo que devolve um pendrive em E:; retorna os scripts pedidos, em ordem. */
function fakePowerShellListing(t) {
  t.mock.method(fs.promises, "statfs", async () => ({ bsize: 16_384, bavail: 1, blocks: 1 }));

  const realSpawn = childProcess.spawn;
  const started = [];
  t.mock.method(childProcess, "spawn", (_exe, args) => {
    const script = fs.readFileSync(args[args.indexOf("-File") + 1], "utf8");
    const kind = script.includes("[System.IO.DriveInfo]::GetDrives()") ? "nativa" : "fisica";
    started.push(kind);
    const row = {
      RootPath: "E:\\",
      Label: "FALLBACK",
      FileSystem: "FAT32",
      SizeBytes: 16_000_000_000,
      PartitionSizeBytes: 16_000_000_000,
      FreeBytes: 15_000_000_000,
      AllocationUnitBytes: 0,
      DiskNumber: -1,
      PartitionNumber: -1,
      DiskUniqueId: "\\\\?\\Volume{0b1c2d3e-0000-0000-0000-000000000099}\\",
      SerialNumber: "\\\\?\\Volume{0b1c2d3e-0000-0000-0000-000000000099}\\",
      VolumeGuid: "\\\\?\\Volume{0b1c2d3e-0000-0000-0000-000000000099}\\",
      FriendlyName: "Dispositivo USB removivel",
      BusType: "USB",
      DriveType: "Removable",
      OperationalStatus: "OK",
      HealthStatus: "Healthy",
      MountedPartitionCount: 1,
    };
    return realSpawn(
      process.execPath,
      ["-e", `process.stdout.write(${JSON.stringify(JSON.stringify([row]))})`],
      { windowsHide: true },
    );
  });
  return started;
}

test("degradacao graciosa: se backend HTTP falha com 500 e CLI esta indisponivel, cai para o fallback PowerShell", winOnly, async (t) => {
  await startFakeBackend(t, (_req, res) => {
    res.writeHead(500);
    res.end("boom");
  });
  usbDevices.setNativeUsbCliEnabledForTests(false);
  const started = fakePowerShellListing(t);

  const devices = await usbDevices.enumerateSafeWindowsUsbDevices(false);
  assert.deepEqual(devices.map((d) => d.rootPath), ["E:\\"]);
  assert.deepEqual(started, ["nativa"]);
});

// [[electron-main-programa-negado-pelo-windows-derruba-lista-ejecao-e-botao-de-preparar_2026-12-30T00-05]]
function denyBackendExe(t) {
  readiness.markBackendStopped();
  usbDevices.setNativeUsbCliEnabledForTests(true);
  t.after(() => usbDevices.setNativeUsbCliEnabledForTests(null));
  t.mock.method(fileSystem, "getGodsendExePath", () => process.execPath);
  // EPERM nao chega ao callback: o execFile lanca na hora.
  t.mock.method(childProcess, "execFile", () => {
    throw Object.assign(new Error("spawn EPERM"), { code: "EPERM" });
  });
}

test("Windows nega abrir o programa do servidor: a lista e a revalidacao do preparo usam o PowerShell", winOnly, async (t) => {
  denyBackendExe(t);
  const started = fakePowerShellListing(t);

  const [device] = await usbDevices.enumerateSafeWindowsUsbDevices(false);
  assert.equal(device.rootPath, "E:\\");
  const revalidated = await usbDevices.requireSafeWindowsUsbTarget("E:\\", device.fingerprint);
  assert.equal(revalidated.fingerprint, device.fingerprint);
  assert.deepEqual(started, ["nativa", "nativa"]);
});

test("Windows nega abrir tambem o PowerShell: a lista falha sem deixar o script no Temp", winOnly, async (t) => {
  denyBackendExe(t);
  const scripts = [];
  t.mock.method(childProcess, "spawn", (_exe, args) => {
    scripts.push(args[args.indexOf("-File") + 1]);
    throw Object.assign(new Error("spawn EPERM"), { code: "EPERM" });
  });

  await assert.rejects(usbDevices.enumerateSafeWindowsUsbDevices(false), { code: "EPERM" });
  assert.equal(scripts.length, 2);
  assert.deepEqual(scripts.filter((script) => fs.existsSync(script)), []);
});

test("backendReadiness: isBackendListening acompanha starting -> listening -> stopped", () => {
  readiness.markBackendStopped();
  assert.equal(readiness.isBackendListening(), false);
  readiness.markBackendStarting();
  assert.equal(readiness.isBackendStarting(), true);
  assert.equal(readiness.isBackendListening(), false);
  readiness.markBackendListening();
  assert.equal(readiness.isBackendStarting(), false);
  assert.equal(readiness.isBackendListening(), true);
  readiness.markBackendStopped();
  assert.equal(readiness.isBackendListening(), false);
});
