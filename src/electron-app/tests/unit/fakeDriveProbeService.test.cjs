const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");

const {
  ProbeCancelledError,
  isProbeCancelledError,
  generateProbeBlock,
  verifyProbeBlock,
  probeFakeDrive,
} = require("../../services/fakeDriveProbeService.js");

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-drive-probe-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 75 }));
  return dir;
}

test("generateProbeBlock gera bloco determinístico de 2 MB com hash válido", () => {
  const block1 = generateProbeBlock(1, 1024 * 1024 * 500, "salt-test-123");
  assert.equal(block1.buffer.length, 2 * 1024 * 1024);
  assert.ok(block1.hash.length === 64);

  const block1Repeat = generateProbeBlock(1, 1024 * 1024 * 500, "salt-test-123");
  assert.equal(block1.hash, block1Repeat.hash);

  const block2 = generateProbeBlock(2, 1024 * 1024 * 1000, "salt-test-123");
  assert.notEqual(block1.hash, block2.hash);
});

test("verifyProbeBlock valida com sucesso bloco íntegro", () => {
  const block = generateProbeBlock(5, 1024 * 1024 * 2000, "salt-test-abc");
  const result = verifyProbeBlock(block.buffer, block.hash, 5);
  assert.equal(result.valid, true);
  assert.equal(result.error, undefined);
});

test("verifyProbeBlock detecta corrupção ou sobrescrita em bloco adulterado", () => {
  const block = generateProbeBlock(3, 1024 * 1024 * 800, "salt-test-xyz");
  const corruptedBuffer = Buffer.from(block.buffer);
  corruptedBuffer[100] = (corruptedBuffer[100] + 1) % 256;

  const result = verifyProbeBlock(corruptedBuffer, block.hash, 3);
  assert.equal(result.valid, false);
  assert.ok(result.error?.includes("Dados corrompidos ou sobrescritos"));
});

test("verifyProbeBlock identifica leitura de zeros como falha de controlador", () => {
  const zeroBuffer = Buffer.alloc(2 * 1024 * 1024, 0);
  const result = verifyProbeBlock(zeroBuffer, "dummy-hash", 1);
  assert.equal(result.valid, false);
  assert.ok(result.error?.includes("preenchido com zeros"));
});

test("probeFakeDrive grava blocos reais, valida fora do cache e informa cobertura parcial com honestidade", async (t) => {
  const dir = makeTempDir(t);
  let verifiedFiles = 0;

  const res = await probeFakeDrive(dir, {
    fastMode: true,
    maxTestBytes: 6 * 1024 * 1024, // 6 MiB de escrita real no teste
    chunkSizeBytes: 2 * 1024 * 1024,
    sentinelSizeBytes: 1 * 1024 * 1024,
    safetyMarginBytes: 1 * 1024 * 1024,
    // Simula pendrive de 64 GB com 60 GB livres -> 6 MiB testados é cobertura parcial!
    readStatfs: async () => ({ blocks: 64 * 1024, bfree: 60 * 1024, bavail: 60 * 1024, bsize: 1024 * 1024 }),
    verifyNoCache: async (root, files) => {
      for (const f of files) {
        const full = path.join(root, ...f.relativePath.split("/"));
        assert.equal(fs.statSync(full).size, f.sizeBytes);
        verifiedFiles++;
      }
      return { ok: true, bypassedCache: true, checkedCount: files.length, clearedAttributeCount: 0, failures: [] };
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.authentic, true);
  assert.equal(res.coverageMode, "partial");
  assert.equal(res.bypassedCache, true);
  assert.equal(res.testedSizeBytes, 6 * 1024 * 1024);
  assert.ok(verifiedFiles >= 6, `esperava verificacoes sem cache do sentinela + chunks, teve ${verifiedFiles}`);
  // Nunca pode afirmar "capacidade real confirmada: 64 GB" no modo parcial!
  assert.doesNotMatch(res.summary, /64(\.|,)0\s*GB/);
  assert.match(res.summary, /Primeiros .* verificados sem erro/);
  // Pasta temporaria deve ser removida no fim
  assert.equal(fs.existsSync(path.join(dir, ".xbox-downloader", "capacity-probe")), false);
});

test("probeFakeDrive detecta wrap-around imediatamente ao corromper Bloco 0 e limpa arquivos", async (t) => {
  const dir = makeTempDir(t);
  let sentinelChecks = 0;

  const res = await probeFakeDrive(dir, {
    fastMode: true,
    maxTestBytes: 8 * 1024 * 1024,
    chunkSizeBytes: 2 * 1024 * 1024,
    sentinelSizeBytes: 1 * 1024 * 1024,
    safetyMarginBytes: 1 * 1024 * 1024,
    readStatfs: async () => ({ blocks: 16 * 1024, bfree: 14 * 1024, bavail: 14 * 1024, bsize: 1024 * 1024 }),
    verifyNoCache: async (_root, files) => {
      sentinelChecks++;
      if (sentinelChecks === 3) {
        return {
          ok: false,
          bypassedCache: true,
          checkedCount: 0,
          clearedAttributeCount: 0,
          failures: [{ path: files[0].relativePath, reason: "hash-mismatch", allZeros: true }],
        };
      }
      return { ok: true, bypassedCache: true, checkedCount: files.length, clearedAttributeCount: 0, failures: [] };
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.authentic, false);
  assert.equal(res.wrapAroundDetected, true);
  // Sentinel (1 MiB) + chunk 1 (2 MiB) passed before chunk 2 triggered wrap-around -> boundary must be 3 MiB, NOT 1 MiB.
  assert.equal(res.realCapacityEstimateBytes, 3 * 1024 * 1024);
  assert.match(res.summary, /Capacidade falsa.*3 MB/i);
  assert.equal(fs.existsSync(path.join(dir, ".xbox-downloader", "capacity-probe")), false);
});

test("probeFakeDrive limpa pasta temporaria quando cancelado por AbortSignal", async (t) => {
  const dir = makeTempDir(t);
  const ac = new AbortController();
  let calls = 0;

  await assert.rejects(
    probeFakeDrive(dir, {
      fastMode: true,
      abortSignal: ac.signal,
      maxTestBytes: 8 * 1024 * 1024,
      chunkSizeBytes: 2 * 1024 * 1024,
      sentinelSizeBytes: 1 * 1024 * 1024,
      safetyMarginBytes: 1 * 1024 * 1024,
      readStatfs: async () => ({ blocks: 16 * 1024, bfree: 14 * 1024, bavail: 14 * 1024, bsize: 1024 * 1024 }),
      verifyNoCache: async (_root, files) => {
        calls++;
        if (calls === 2) ac.abort();
        return { ok: true, bypassedCache: true, checkedCount: files.length, clearedAttributeCount: 0, failures: [] };
      },
    }),
    /cancelado/i,
  );

  assert.equal(fs.existsSync(path.join(dir, ".xbox-downloader", "capacity-probe")), false);
});

test("tools:drive-probe-fake cancelado nao reporta erro a telemetria e bloqueia reinicio ate finalizar limpeza", async () => {
  const handlersFile = path.resolve(__dirname, "../../ipc/driveMaintenanceHandlers.js");
  const handlers = new Map();
  const reports = [];
  let releaseCleanup;
  let probeRuns = 0;

  const mocks = {
    "../app/window": { getWebContentsForPush: () => null },
    "../services/driveRepairService": { diagnoseDrive: async () => ({}), repairDrive: async () => ({ ok: true }) },
    "../services/fakeDriveProbeService": {
      isProbeCancelledError,
      probeFakeDrive: async (_root, opts) => {
        probeRuns++;
        if (probeRuns === 1) {
          await new Promise((resolve) => {
            if (opts.abortSignal?.aborted) resolve();
            else opts.abortSignal?.addEventListener("abort", resolve, { once: true });
          });
          // Simula limpeza demorada no finally antes de lancar ProbeCancelledError
          await new Promise((resolve) => { releaseCleanup = resolve; });
          throw new ProbeCancelledError();
        }
        return { ok: true, authentic: true, coverageMode: "partial", bypassedCache: true, checkpoints: [] };
      },
    },
    "../services/badAvatarUsbService": { invalidateUsbDriveListCache: () => {} },
    "../infrastructure/windowsUsbDeviceService": { safelyEjectWindowsDrive: async () => ({ ok: true }) },
    "../infrastructure/serverLog": { appendAppEvent: () => {} },
    "../infrastructure/telemetry": { reportError: (...args) => reports.push(args) },
  };

  const loaded = new Module(handlersFile, module);
  loaded.filename = handlersFile;
  loaded.paths = Module._nodeModulePaths(path.dirname(handlersFile));
  const realRequire = loaded.require.bind(loaded);
  loaded.require = (id) => (Object.hasOwn(mocks, id) ? mocks[id] : realRequire(id));
  loaded._compile(fs.readFileSync(handlersFile, "utf8"), handlersFile);
  loaded.exports.register({ handle: (ch, fn) => handlers.set(ch, fn) });

  const startProbe = handlers.get("tools:drive-probe-fake");
  const cancelProbe = handlers.get("tools:drive-probe-fake-cancel");

  const run1Promise = startProbe({}, "E:\\", true);
  // Aguarda entrar em probeFakeDrive e dispara o cancelamento
  await new Promise((r) => setTimeout(r, 10));
  const cancelRes = await cancelProbe({});
  assert.equal(cancelRes.ok, true);

  // Enquanto a limpeza ainda nao terminou, uma nova tentativa deve ser recusada (sem corrida)
  await new Promise((r) => setTimeout(r, 10));
  const overlapRes = await startProbe({}, "E:\\", true);
  assert.equal(overlapRes.ok, false);
  assert.match(overlapRes.error, /em andamento/i);

  // Conclui limpeza e verifica resposta neutra sem telemetria de erro
  releaseCleanup();
  const run1Res = await run1Promise;
  assert.equal(run1Res.ok, false);
  assert.equal(run1Res.cancelled, true);
  assert.equal(reports.length, 0, "cancelamento voluntario nunca deve enviar reportError");

  // Apos finalizar limpeza, um novo teste pode iniciar normalmente
  const run2Res = await startProbe({}, "E:\\", true);
  assert.equal(run2Res.ok, true);
  assert.equal(run2Res.result.authentic, true);
});
