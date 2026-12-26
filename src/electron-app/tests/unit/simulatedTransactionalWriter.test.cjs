const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  executeTransactionalWriteToDevice,
  executeTransactionalWriteSimulation,
  SIMULATION_MARKER_CONTENT,
  SIMULATION_MARKER_FILE,
  SimulatedInterruptionError,
} = require("../../infrastructure/simulatedTransactionalWriter.js");
const {
  buildTransactionalWritePlan,
} = require("../../infrastructure/transactionalWritePlan.js");
const { canonicalizeJson } = require("../../infrastructure/trustedComponentManifest.js");

function temp(t, prefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 75 }));
  return root;
}

function createSimulationRoot(t) {
  const root = temp(t, "xbox360-writer-target-");
  fs.writeFileSync(path.join(root, SIMULATION_MARKER_FILE), SIMULATION_MARKER_CONTENT);
  return root;
}

function sha256(contents) {
  return crypto.createHash("sha256").update(contents).digest("hex");
}

async function createPlan(t, entries, transactionId = crypto.randomUUID()) {
  const sourceRoot = temp(t, "xbox360-writer-source-");
  const planEntries = entries.map((entry, index) => {
    const contents = Buffer.from(entry.contents);
    const sourcePath = path.join(sourceRoot, `source-${index}.bin`);
    fs.writeFileSync(sourcePath, contents);
    return {
      sourcePath,
      relativePath: entry.relativePath,
      sizeBytes: contents.length,
      sha256: sha256(contents),
    };
  });
  return buildTransactionalWritePlan({
    sourceRoot,
    deviceFingerprint: "c".repeat(64),
    manifestId: "test.production",
    manifestRelease: "0.1.0",
    entries: planEntries,
  }, new Date("2026-06-22T12:00:00.000Z"), transactionId);
}

test("executa commit completo somente dentro de raiz simulada", async (t) => {
  const target = createSimulationRoot(t);
  const plan = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "aurora" },
    { relativePath: "launch.ini", contents: "launch" },
  ]);
  let validations = 0;
  const result = await executeTransactionalWriteSimulation(plan, target, {
    revalidateTarget: async () => { validations++; },
  });
  assert.equal(result.journal.state, "completed");
  assert.equal(result.writtenFiles, 2);
  assert.equal(result.writtenBytes, Buffer.byteLength("aurora") + Buffer.byteLength("launch"));
  assert.equal(fs.readFileSync(path.join(target, "Aurora", "default.xex"), "utf8"), "aurora");
  assert.equal(fs.readFileSync(path.join(target, "launch.ini"), "utf8"), "launch");
  assert.ok(validations >= 8);
});

test("executa o mesmo commit transacional em uma raiz física revalidada", async (t) => {
  const target = temp(t, "xbox360-writer-physical-");
  const plan = await createPlan(t, [
    { relativePath: "apps/Aurora/default.xex", contents: "aurora-fixed" },
    { relativePath: "UsbdSecPatch.xex", contents: "usb-patch" },
  ]);
  const progress = [];
  let validations = 0;
  const result = await executeTransactionalWriteToDevice(plan, target, {
    revalidateTarget: async () => { validations++; },
    onProgress: (value) => progress.push(value),
  });
  assert.equal(result.journal.state, "completed");
  assert.equal(result.writtenFiles, 2);
  assert.equal(result.writtenBytes, Buffer.byteLength("aurora-fixed") + Buffer.byteLength("usb-patch"));
  assert.equal(fs.readFileSync(path.join(target, "apps", "Aurora", "default.xex"), "utf8"), "aurora-fixed");
  assert.equal(fs.readFileSync(path.join(target, "UsbdSecPatch.xex"), "utf8"), "usb-patch");
  assert.ok(validations >= 8);
  assert.equal(progress.at(-1).percent, 100);
  assert.equal(fs.existsSync(path.join(target, ".xbox-downloader", "backup", plan.transactionId)), false);
});

test("reutiliza arquivo existente somente quando tamanho e hash conferem", async (t) => {
  const target = createSimulationRoot(t);
  fs.mkdirSync(path.join(target, "Aurora"));
  fs.writeFileSync(path.join(target, "Aurora", "default.xex"), "aurora");
  const plan = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "aurora" },
  ]);
  const result = await executeTransactionalWriteSimulation(plan, target, {
    revalidateTarget: async () => {},
  });
  assert.equal(result.reusedFiles, 1);
  assert.equal(result.writtenFiles, 0);
  assert.equal(result.writtenBytes, 0);
});

test("repara arquivo removido mesmo quando a transacao anterior consta como concluida", async (t) => {
  const target = createSimulationRoot(t);
  const plan = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "aurora" },
    { relativePath: "launch.ini", contents: "launch-canonico" },
  ], "43333333-3333-4333-8333-333333333333");

  await executeTransactionalWriteSimulation(plan, target, {
    revalidateTarget: async () => {},
  });
  const staleBackup = path.join(
    target,
    ".xbox-downloader-sim",
    "backup",
    plan.transactionId,
    "launch.ini",
  );
  fs.mkdirSync(path.dirname(staleBackup), { recursive: true });
  fs.writeFileSync(staleBackup, "backup-obsoleto");
  fs.rmSync(path.join(target, "launch.ini"));

  const repaired = await executeTransactionalWriteSimulation(plan, target, {
    revalidateTarget: async () => {},
  });
  assert.equal(repaired.journal.state, "completed");
  assert.equal(repaired.resumed, false);
  assert.equal(repaired.reusedFiles, 1);
  assert.equal(repaired.writtenFiles, 1);
  assert.equal(repaired.writtenBytes, Buffer.byteLength("launch-canonico"));
  assert.equal(fs.readFileSync(path.join(target, "launch.ini"), "utf8"), "launch-canonico");
  assert.equal(fs.existsSync(path.dirname(staleBackup)), false);
});

test("substitui arquivo diferente e remove backup somente após concluir", async (t) => {
  const target = createSimulationRoot(t);
  fs.mkdirSync(path.join(target, "Aurora"));
  fs.writeFileSync(path.join(target, "Aurora", "default.xex"), "antigo");
  const plan = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "novo" },
  ]);
  const result = await executeTransactionalWriteSimulation(plan, target, {
    revalidateTarget: async () => {},
  });
  assert.equal(result.journal.state, "completed");
  assert.equal(fs.readFileSync(path.join(target, "Aurora", "default.xex"), "utf8"), "novo");
  assert.equal(
    fs.existsSync(path.join(target, ".xbox-downloader-sim", "backup", plan.transactionId)),
    false,
  );
});

test("retoma após queda simulada entre promoção e atualização do diário", async (t) => {
  const target = createSimulationRoot(t);
  const plan = await createPlan(t, [
    { relativePath: "Content/game.bin", contents: "game" },
  ], "44444444-4444-4444-8444-444444444444");
  let interrupted = false;
  await assert.rejects(
    () => executeTransactionalWriteSimulation(plan, target, {
      revalidateTarget: async () => {},
      faultInjector: async (point) => {
        if (!interrupted && point === "after-target-promoted") {
          interrupted = true;
          throw new SimulatedInterruptionError();
        }
      },
    }),
    SimulatedInterruptionError,
  );
  assert.equal(fs.readFileSync(path.join(target, "Content", "game.bin"), "utf8"), "game");
  const resumed = await executeTransactionalWriteSimulation(plan, target, {
    revalidateTarget: async () => {},
  });
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.journal.state, "completed");
});

test("retoma substituição interrompida depois de preservar o backup", async (t) => {
  const target = createSimulationRoot(t);
  fs.mkdirSync(path.join(target, "Aurora"));
  fs.writeFileSync(path.join(target, "Aurora", "default.xex"), "antigo");
  const plan = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "novo" },
  ], "55555555-5555-4555-8555-555555555555");
  let interrupted = false;
  await assert.rejects(
    () => executeTransactionalWriteSimulation(plan, target, {
      revalidateTarget: async () => {},
      faultInjector: async (point) => {
        if (!interrupted && point === "after-backup-created") {
          interrupted = true;
          throw new SimulatedInterruptionError();
        }
      },
    }),
    SimulatedInterruptionError,
  );
  assert.equal(fs.existsSync(path.join(target, "Aurora", "default.xex")), false);
  const resumed = await executeTransactionalWriteSimulation(plan, target, {
    revalidateTarget: async () => {},
  });
  assert.equal(resumed.journal.state, "completed");
  assert.equal(fs.readFileSync(path.join(target, "Aurora", "default.xex"), "utf8"), "novo");
});

test("recusa qualquer diretório sem marcador explícito de simulação", async (t) => {
  const target = temp(t, "xbox360-writer-unmarked-");
  const plan = await createPlan(t, [
    { relativePath: "launch.ini", contents: "launch" },
  ]);
  await assert.rejects(
    () => executeTransactionalWriteSimulation(plan, target, { revalidateTarget: async () => {} }),
    /marcador/i,
  );
  assert.equal(fs.existsSync(path.join(target, "launch.ini")), false);
});

test("aborta quando a revalidação do destino falha", async (t) => {
  const target = createSimulationRoot(t);
  const plan = await createPlan(t, [
    { relativePath: "launch.ini", contents: "launch" },
  ]);
  await assert.rejects(
    () => executeTransactionalWriteSimulation(plan, target, {
      revalidateTarget: async () => { throw new Error("dispositivo trocado"); },
    }),
    /dispositivo trocado/i,
  );
  assert.equal(fs.existsSync(path.join(target, "launch.ini")), false);
});

for (const [faultPoint, transactionId] of [
  ["after-journal-created", "61111111-1111-4111-8111-111111111111"],
  ["after-entry-staged", "62222222-2222-4222-8222-222222222222"],
  ["after-entry-committed", "63333333-3333-4333-8333-333333333333"],
  ["after-completed", "64444444-4444-4444-8444-444444444444"],
]) {
  test(`retoma após interrupção em ${faultPoint}`, async (t) => {
    const target = createSimulationRoot(t);
    const plan = await createPlan(t, [
      { relativePath: "launch.ini", contents: "launch" },
    ], transactionId);
    let interrupted = false;
    await assert.rejects(
      () => executeTransactionalWriteSimulation(plan, target, {
        revalidateTarget: async () => {},
        faultInjector: async (point) => {
          if (!interrupted && point === faultPoint) {
            interrupted = true;
            throw new SimulatedInterruptionError();
          }
        },
      }),
      SimulatedInterruptionError,
    );
    const resumed = await executeTransactionalWriteSimulation(plan, target, {
      revalidateTarget: async () => {},
    });
    assert.equal(resumed.resumed, true);
    assert.equal(resumed.journal.state, "completed");
    assert.equal(fs.readFileSync(path.join(target, "launch.ini"), "utf8"), "launch");
  });
}

test("repreparo sem formatar a partir de outro sourceRoot reutiliza arquivos e conclui", async (t) => {
  const target = createSimulationRoot(t);
  const transactionId = "71111111-1111-4111-8111-111111111111";
  const planA = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "aurora" },
    { relativePath: "launch.ini", contents: "launch" },
  ], transactionId);

  const initial = await executeTransactionalWriteSimulation(planA, target, {
    revalidateTarget: async () => {},
  });
  assert.equal(initial.journal.state, "completed");
  assert.equal(initial.writtenFiles, 2);

  // Segunda abertura do app (outro sourceRoot temporário, mesmos arquivos e transactionId)
  const planB = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "aurora" },
    { relativePath: "launch.ini", contents: "launch" },
  ], transactionId);

  assert.notEqual(planA.sourceRoot, planB.sourceRoot);

  const second = await executeTransactionalWriteSimulation(planB, target, {
    revalidateTarget: async () => {},
  });
  assert.equal(second.journal.state, "completed");
  assert.equal(second.resumed, true);
  assert.equal(second.reusedFiles, 2);
  assert.equal(second.writtenFiles, 0);
});

test("retomada de preparo interrompido a partir de outro sourceRoot continua a gravacao", async (t) => {
  const target = createSimulationRoot(t);
  const transactionId = "72222222-2222-4222-8222-222222222222";
  const planA = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "aurora" },
    { relativePath: "launch.ini", contents: "launch" },
  ], transactionId);

  let interrupted = false;
  await assert.rejects(
    () => executeTransactionalWriteSimulation(planA, target, {
      revalidateTarget: async () => {},
      faultInjector: async (point) => {
        if (!interrupted && point === "after-entry-staged") {
          interrupted = true;
          throw new SimulatedInterruptionError();
        }
      },
    }),
    SimulatedInterruptionError,
  );

  // Segunda abertura do app (outro sourceRoot temporário)
  const planB = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "aurora" },
    { relativePath: "launch.ini", contents: "launch" },
  ], transactionId);

  assert.notEqual(planA.sourceRoot, planB.sourceRoot);

  const resumed = await executeTransactionalWriteSimulation(planB, target, {
    revalidateTarget: async () => {},
  });
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.journal.state, "completed");
  assert.equal(fs.readFileSync(path.join(target, "Aurora", "default.xex"), "utf8"), "aurora");
  assert.equal(fs.readFileSync(path.join(target, "launch.ini"), "utf8"), "launch");
});

test("adota diário legado com planHash diferente quando todas as entradas conferem", async (t) => {
  const target = createSimulationRoot(t);
  const transactionId = "73333333-3333-4333-8333-333333333333";
  const plan = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "aurora" },
    { relativePath: "launch.ini", contents: "launch" },
  ], transactionId);

  // Simula um diário gravado pela 2.12.110 (com planHash legado diferente)
  const legacyJournal = {
    journalVersion: 1,
    transactionId,
    planHash: "f".repeat(64),
    deviceFingerprint: plan.deviceFingerprint,
    state: "completed",
    updatedAt: new Date().toISOString(),
    entries: plan.entries.map((entry) => ({
      entryId: entry.entryId,
      relativePath: entry.relativePath,
      status: "committed",
    })),
  };
  const { journalHash: _, ...contents } = legacyJournal;
  const signedLegacy = {
    ...contents,
    journalHash: crypto.createHash("sha256").update(canonicalizeJson(contents), "utf8").digest("hex"),
  };

  const journalDir = path.join(target, ".xbox-downloader-sim", "transactions");
  fs.mkdirSync(journalDir, { recursive: true });
  fs.writeFileSync(path.join(journalDir, `${transactionId}.json`), JSON.stringify(signedLegacy));

  // Também cria os arquivos no destino
  fs.mkdirSync(path.join(target, "Aurora"), { recursive: true });
  fs.writeFileSync(path.join(target, "Aurora", "default.xex"), "aurora");
  fs.writeFileSync(path.join(target, "launch.ini"), "launch");

  const result = await executeTransactionalWriteSimulation(plan, target, {
    revalidateTarget: async () => {},
  });
  assert.equal(result.journal.state, "completed");
  assert.equal(result.resumed, true);
  assert.equal(result.reusedFiles, 2);
  assert.equal(result.writtenFiles, 0);
  assert.equal(result.journal.planHash, plan.planHash);
});

test("repreparo com diário anterior interrompido de plano divergente restaura backup órfão, reseta e conclui", async (t) => {
  const target = createSimulationRoot(t);
  const transactionId = crypto.randomUUID();

  // Cria primeiro um plano antigo que tinha um arquivo diferente ("Aurora/old_plugin.xex")
  const oldPlan = await createPlan(t, [
    { relativePath: "Aurora/old_plugin.xex", contents: "new-plugin-v1" },
    { relativePath: "launch.ini", contents: "launch-old" },
  ], transactionId);

  const divergentContents = {
    journalVersion: 1,
    transactionId,
    planHash: oldPlan.planHash,
    deviceFingerprint: oldPlan.deviceFingerprint,
    state: "staging",
    updatedAt: "2026-10-13T12:00:00.000Z",
    entries: oldPlan.entries.map((entry, idx) => ({
      entryId: entry.entryId,
      relativePath: entry.relativePath,
      status: idx === 0 ? "backup-created" : "staged",
    })),
  };
  const signedDivergent = {
    ...divergentContents,
    journalHash: crypto.createHash("sha256").update(canonicalizeJson(divergentContents), "utf8").digest("hex"),
  };

  const journalDir = path.join(target, ".xbox-downloader-sim", "transactions");
  fs.mkdirSync(journalDir, { recursive: true });
  fs.writeFileSync(path.join(journalDir, `${transactionId}.json`), JSON.stringify(signedDivergent));

  // Simula arquivo que havia sido movido para backupRoot pelo plano interrompido anterior
  const orphanBackupFile = path.join(target, ".xbox-downloader-sim", "backup", transactionId, "Aurora", "old_plugin.xex");
  fs.mkdirSync(path.dirname(orphanBackupFile), { recursive: true });
  fs.writeFileSync(orphanBackupFile, "original-user-plugin");

  const plan = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "aurora" },
    { relativePath: "launch.ini", contents: "launch" },
  ], transactionId);

  const result = await executeTransactionalWriteSimulation(plan, target, {
    revalidateTarget: async () => {},
  });
  assert.equal(result.journal.state, "completed");
  assert.equal(result.resumed, false);
  assert.equal(result.writtenFiles, 2);
  assert.equal(fs.readFileSync(path.join(target, "Aurora", "default.xex"), "utf8"), "aurora");
  assert.equal(fs.readFileSync(path.join(target, "launch.ini"), "utf8"), "launch");
  // O arquivo que estava em backupRoot do plano antigo deve ter sido restaurado para o alvo antes da limpeza
  assert.equal(fs.readFileSync(path.join(target, "Aurora", "old_plugin.xex"), "utf8"), "original-user-plugin");
});

test("repreparo sem formatar após encolher o plano (ex.: exclusão de caches doadores) conclui transição válida", async (t) => {
  const target = createSimulationRoot(t);
  const transactionId = "74444444-4444-4444-8444-444444444444";

  // 1º preparo (versão anterior): gravava também um arquivo do console doador.
  const oldPlan = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "aurora" },
    { relativePath: "launch.ini", contents: "launch" },
    { relativePath: "Content/0000000000000000/FFFE07DF/00040000/ContentCache.pkg", contents: "donor-cache" },
  ], transactionId);
  const first = await executeTransactionalWriteSimulation(oldPlan, target, {
    revalidateTarget: async () => {},
  });
  assert.equal(first.journal.state, "completed");

  // 2º preparo (versão nova): o cache doador foi colocado em quarentena e saiu do plano,
  // mas os demais arquivos já existem intactos no pendrive e o transactionId é o mesmo.
  fs.rmSync(path.join(target, "Content", "0000000000000000", "FFFE07DF", "00040000", "ContentCache.pkg"));
  const newPlan = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "aurora" },
    { relativePath: "launch.ini", contents: "launch" },
  ], transactionId);

  const second = await executeTransactionalWriteSimulation(newPlan, target, {
    revalidateTarget: async () => {},
  });
  assert.equal(second.journal.state, "completed");
  assert.equal(second.journal.planHash, newPlan.planHash);
  assert.equal(second.journal.entries.length, 2);
  assert.equal(second.resumed, true);
  assert.equal(second.reusedFiles, 2);
  assert.equal(second.writtenFiles, 0);
});

test("repreparo com arquivo de diário truncado ou corrompido no pendrive reseta e conclui com sucesso", async (t) => {
  const target = createSimulationRoot(t);
  const transactionId = crypto.randomUUID();

  const journalDir = path.join(target, ".xbox-downloader-sim", "transactions");
  fs.mkdirSync(journalDir, { recursive: true });
  fs.writeFileSync(path.join(journalDir, `${transactionId}.json`), "{corrupted-json-after-crash");

  const plan = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "aurora" },
    { relativePath: "launch.ini", contents: "launch" },
  ], transactionId);

  const result = await executeTransactionalWriteSimulation(plan, target, {
    revalidateTarget: async () => {},
  });
  assert.equal(result.journal.state, "completed");
  assert.equal(result.resumed, false);
  assert.equal(result.writtenFiles, 2);
});

test("batching reduz drasticamente reescritas do diario sem perder retomada no meio de um lote", async (t) => {
  const target = createSimulationRoot(t);
  const transactionId = "75555555-5555-4555-8555-555555555555";
  const entries = Array.from({ length: 60 }, (_, i) => ({
    relativePath: `Aurora/file_${String(i).padStart(3, "0")}.bin`,
    contents: `payload-${i}`,
  }));
  const plan = await createPlan(t, entries, transactionId);

  // Interrompe no arquivo #10 (antes do lote de 25 gravar o diario!)
  let stagedCount = 0;
  let interrupted = false;
  await assert.rejects(
    () => executeTransactionalWriteSimulation(plan, target, {
      revalidateTarget: async () => {},
      journalBatchEntries: 25,
      faultInjector: async (point) => {
        if (point === "after-entry-staged") {
          stagedCount++;
          if (!interrupted && stagedCount === 10) {
            interrupted = true;
            throw new SimulatedInterruptionError();
          }
        }
      },
    }),
    SimulatedInterruptionError,
  );

  // Retomada deve concluir normalmente com muito menos escritas do diario (<= 10 vs 124 sem batching).
  const resumed = await executeTransactionalWriteSimulation(plan, target, {
    revalidateTarget: async () => {},
    journalBatchEntries: 25,
  });
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.journal.state, "completed");
  assert.equal(resumed.writtenFiles, 60);
  assert.ok(
    resumed.journalWriteCount <= 10,
    `esperava <= 10 escritas de diario com batching de 25 em 60 arquivos, teve ${resumed.journalWriteCount}`,
  );
  assert.equal(fs.readFileSync(path.join(target, "Aurora", "file_059.bin"), "utf8"), "payload-59");
});

test("copyAndVerify com handle unico e buffer de 1 MiB grava corretamente arquivos de 0 bytes e > 2 MiB", async (t) => {
  const target = createSimulationRoot(t);
  const largeBuf = crypto.randomBytes(2 * 1024 * 1024 + 13_579);
  const sourceRoot = temp(t, "xbox360-writer-large-src-");
  const emptySrc = path.join(sourceRoot, "empty.bin");
  const largeSrc = path.join(sourceRoot, "large.bin");
  fs.writeFileSync(emptySrc, Buffer.alloc(0));
  fs.writeFileSync(largeSrc, largeBuf);
  const plan = await buildTransactionalWritePlan({
    sourceRoot,
    deviceFingerprint: "c".repeat(64),
    manifestId: "test.production",
    manifestRelease: "0.1.0",
    entries: [
      { sourcePath: emptySrc, relativePath: "BadUpdatePayload/empty.marker", sizeBytes: 0, sha256: sha256(Buffer.alloc(0)) },
      { sourcePath: largeSrc, relativePath: "Aurora/large.bin", sizeBytes: largeBuf.length, sha256: sha256(largeBuf) },
    ],
  }, new Date("2026-06-22T12:00:00.000Z"), "76666666-6666-4666-8666-666666666666");

  const result = await executeTransactionalWriteSimulation(plan, target, {
    revalidateTarget: async () => {},
  });
  assert.equal(result.journal.state, "completed");
  assert.equal(result.writtenFiles, 2);
  assert.equal(result.writtenBytes, largeBuf.length);
  assert.equal(fs.statSync(path.join(target, "BadUpdatePayload", "empty.marker")).size, 0);
  assert.equal(sha256(fs.readFileSync(path.join(target, "Aurora", "large.bin"))), sha256(largeBuf));
});

test("stagedPath removido ou truncado entre staging e committing recupera antes de deslocar arquivo existente", async (t) => {
  const target = createSimulationRoot(t);
  const transactionId = "77777777-7777-4777-8777-777777777777";
  fs.mkdirSync(path.join(target, "Aurora"), { recursive: true });
  fs.writeFileSync(path.join(target, "Aurora", "default.xex"), "original-user-xex");
  const plan = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "new-aurora-xex" },
  ], transactionId);

  const result = await executeTransactionalWriteSimulation(plan, target, {
    revalidateTarget: async () => {},
    faultInjector: async (point) => {
      if (point === "after-entry-staged") {
        // Simula antivirus removendo o arquivo em staging antes do commit.
        const staged = path.join(target, ".xbox-downloader-sim", "staging", transactionId, "Aurora", "default.xex");
        fs.rmSync(staged, { force: true });
      }
    },
  });
  assert.equal(result.journal.state, "completed");
  assert.equal(result.writtenFiles, 1);
  assert.equal(fs.readFileSync(path.join(target, "Aurora", "default.xex"), "utf8"), "new-aurora-xex");
});

test("corrupcao silenciosa de mesmo tamanho em stagedPath ainda falha apos promover e restaura backup original", async (t) => {
  const target = createSimulationRoot(t);
  const transactionId = "78888888-8888-4888-8888-888888888888";
  fs.mkdirSync(path.join(target, "Aurora"), { recursive: true });
  fs.writeFileSync(path.join(target, "Aurora", "default.xex"), "original-user-xex");
  const plan = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "new-aurora-xex" },
  ], transactionId);

  await assert.rejects(
    () => executeTransactionalWriteSimulation(plan, target, {
      revalidateTarget: async () => {},
      faultInjector: async (point) => {
        if (point === "after-entry-staged") {
          // Mesmo tamanho, 1 byte corrompido: fileQuickMatches passa, mas fileMatches(targetPath)
          // pos-rename precisa detectar e restaurar o backup original.
          const staged = path.join(target, ".xbox-downloader-sim", "staging", transactionId, "Aurora", "default.xex");
          fs.writeFileSync(staged, "Xew-aurora-xex");
        }
      },
    }),
    /Falha de verificação após promover/i,
  );
  assert.equal(
    fs.readFileSync(path.join(target, "Aurora", "default.xex"), "utf8"),
    "original-user-xex",
    "backup original precisa ser restaurado quando a verificacao pos-promocao falha",
  );
});

test("retomada de transacao interrompida continua validando SHA-256 de stagedPath antes do rename", async (t) => {
  const target = createSimulationRoot(t);
  const transactionId = "79999999-9999-4999-8999-999999999999";
  const plan = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "new-aurora-xex" },
  ], transactionId);

  let interrupted = false;
  await assert.rejects(
    () => executeTransactionalWriteSimulation(plan, target, {
      revalidateTarget: async () => {},
      faultInjector: async (point) => {
        if (!interrupted && point === "after-entry-staged") {
          interrupted = true;
          throw new SimulatedInterruptionError();
        }
      },
    }),
    SimulatedInterruptionError,
  );

  // Corrompe 1 byte (mesmo tamanho) do stagedPath entre sessoes: na retomada, stagedInThisRun esta
  // vazio, entao fileMatches(stagedPath) detecta a corrupcao e recopia do sourcePath antes do rename.
  const staged = path.join(target, ".xbox-downloader-sim", "staging", transactionId, "Aurora", "default.xex");
  fs.writeFileSync(staged, "Xew-aurora-xex");

  const resumed = await executeTransactionalWriteSimulation(plan, target, {
    revalidateTarget: async () => {},
  });
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.journal.state, "completed");
  assert.equal(fs.readFileSync(path.join(target, "Aurora", "default.xex"), "utf8"), "new-aurora-xex");
});

test("retomada em committing com entrada ainda pending e arquivo existente faz pending -> staged -> backup-created -> committed sem erro de transicao", async (t) => {
  const target = createSimulationRoot(t);
  const transactionId = "7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  fs.mkdirSync(path.join(target, "Aurora"), { recursive: true });
  fs.writeFileSync(path.join(target, "Aurora", "default.xex"), "old-user-xex");
  const plan = await createPlan(t, [
    { relativePath: "Aurora/default.xex", contents: "new-aurora-xex" },
  ], transactionId);

  // Simula diario ja em committing com a entrada ainda em status pending.
  const journalContents = {
    journalVersion: 1,
    transactionId,
    planHash: plan.planHash,
    deviceFingerprint: plan.deviceFingerprint,
    state: "committing",
    updatedAt: "2026-12-23T12:00:00.000Z",
    entries: plan.entries.map((e) => ({
      entryId: e.entryId,
      relativePath: e.relativePath,
      status: "pending",
    })),
  };
  const signed = {
    ...journalContents,
    journalHash: crypto.createHash("sha256").update(canonicalizeJson(journalContents), "utf8").digest("hex"),
  };
  const journalDir = path.join(target, ".xbox-downloader-sim", "transactions");
  fs.mkdirSync(journalDir, { recursive: true });
  fs.writeFileSync(path.join(journalDir, `${transactionId}.json`), JSON.stringify(signed));

  const resumed = await executeTransactionalWriteSimulation(plan, target, {
    revalidateTarget: async () => {},
    journalBatchEntries: 25,
  });
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.journal.state, "completed");
  assert.equal(fs.readFileSync(path.join(target, "Aurora", "default.xex"), "utf8"), "new-aurora-xex");
});
