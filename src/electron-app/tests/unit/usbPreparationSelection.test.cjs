const test = require("node:test");
const assert = require("node:assert/strict");
const {
  collectOtherUsbSummaries,
  createPreparedUsbSnapshot,
  describeUsbDevice,
  formatUsbBytes,
  resolveUsbDriveSelection,
} = require("../../infrastructure/usbPreparationSelection");

const genericD = {
  rootPath: "D:\\",
  label: "BADAVATAR",
  friendlyName: "Flash Disk",
  manufacturer: "Generic",
  sizeBytes: Math.round(14.6 * 1024 ** 3),
  freeBytes: Math.round(14.0 * 1024 ** 3),
  fileSystem: "FAT32",
  diskNumber: 1,
  safety: { allowed: true, codes: [], reasons: [] },
};

const sandiskE = {
  rootPath: "E:\\",
  label: "MEU_PENDRIVE",
  friendlyName: "SanDisk Cruzer Blade",
  manufacturer: "SanDisk",
  sizeBytes: Math.round(14.3 * 1024 ** 3),
  freeBytes: Math.round(14.3 * 1024 ** 3),
  fileSystem: "FAT32",
  diskNumber: 2,
  safety: { allowed: true, codes: [], reasons: [] },
};

const blockedF = {
  rootPath: "F:\\",
  label: "EXTERNO_DUAS_PART",
  friendlyName: "Elements 25A2",
  manufacturer: "WD",
  sizeBytes: 1000 * 1024 ** 3,
  fileSystem: "NTFS",
  diskNumber: 3,
  safety: { allowed: false, codes: ["MULTIPLE_MOUNTED_PARTITIONS"], reasons: ["duas partições"] },
};

test("resolveUsbDriveSelection: 1 dispositivo permitido pré-seleciona automaticamente (comportamento atual)", () => {
  const res = resolveUsbDriveSelection({
    items: [genericD],
    currentSelection: "",
    selectionWasManual: false,
    getKey: (d) => d.rootPath,
    isAllowed: (d) => d.safety?.allowed === true,
  });

  assert.equal(res.selectedKey, "D:\\");
  assert.equal(res.selectionWasManual, false);
  assert.equal(res.allowedCount, 1);
  assert.equal(res.requiresExplicitChoice, false);
});

test("resolveUsbDriveSelection: 1 permitido + 1 bloqueado pré-seleciona o único permitido", () => {
  const res = resolveUsbDriveSelection({
    items: [blockedF, sandiskE],
    currentSelection: "",
    selectionWasManual: false,
    getKey: (d) => d.rootPath,
    isAllowed: (d) => d.safety?.allowed === true,
  });

  assert.equal(res.selectedKey, "E:\\");
  assert.equal(res.allowedCount, 1);
  assert.equal(res.requiresExplicitChoice, false);
});

test("resolveUsbDriveSelection: 2 permitidos não pré-seleciona e exige escolha explícita", () => {
  const res = resolveUsbDriveSelection({
    items: [genericD, sandiskE],
    currentSelection: "",
    selectionWasManual: false,
    getKey: (d) => d.rootPath,
    isAllowed: (d) => d.safety?.allowed === true,
  });

  assert.equal(res.selectedKey, "");
  assert.equal(res.selectionWasManual, false);
  assert.equal(res.allowedCount, 2);
  assert.equal(res.requiresExplicitChoice, true);
});

test("resolveUsbDriveSelection: 2 permitidos preserva a escolha manual em refreshes seguintes", () => {
  const res = resolveUsbDriveSelection({
    items: [genericD, sandiskE],
    currentSelection: "E:\\",
    selectionWasManual: true,
    getKey: (d) => d.rootPath,
    isAllowed: (d) => d.safety?.allowed === true,
  });

  assert.equal(res.selectedKey, "E:\\");
  assert.equal(res.selectionWasManual, true);
  assert.equal(res.allowedCount, 2);
  assert.equal(res.requiresExplicitChoice, true);
});

test("resolveUsbDriveSelection: 1 permitido pré-selecionado automaticamente limpa seleção quando um 2º permitido aparece", () => {
  const res = resolveUsbDriveSelection({
    items: [genericD, sandiskE],
    currentSelection: "D:\\",
    selectionWasManual: false,
    getKey: (d) => d.rootPath,
    isAllowed: (d) => d.safety?.allowed === true,
  });

  assert.equal(res.selectedKey, "");
  assert.equal(res.selectionWasManual, false);
  assert.equal(res.allowedCount, 2);
  assert.equal(res.requiresExplicitChoice, true);
});

test("resolveUsbDriveSelection: 2 permitidos limpa seleção se o escolhido manualmente foi desconectado", () => {
  const thirdG = { ...sandiskE, rootPath: "G:\\", label: "OUTRO" };
  const res = resolveUsbDriveSelection({
    items: [genericD, thirdG],
    currentSelection: "E:\\",
    selectionWasManual: true,
    getKey: (d) => d.rootPath,
    isAllowed: (d) => d.safety?.allowed === true,
  });

  assert.equal(res.selectedKey, "");
  assert.equal(res.selectionWasManual, false);
  assert.equal(res.requiresExplicitChoice, true);
});

test("resolveUsbDriveSelection: 0 permitidos e 1 bloqueado seleciona o bloqueado para mostrar o motivo", () => {
  const res = resolveUsbDriveSelection({
    items: [blockedF],
    currentSelection: "",
    selectionWasManual: false,
    getKey: (d) => d.rootPath,
    isAllowed: (d) => d.safety?.allowed === true,
  });

  assert.equal(res.selectedKey, "F:\\");
  assert.equal(res.allowedCount, 0);
  assert.equal(res.requiresExplicitChoice, false);
});

test("resolveUsbDriveSelection: fluxo Xenia trata 1 montado permitido + 1 disco sem letra gravável como 2 elegíveis", () => {
  const items = [
    { key: "vol:D:\\", allowed: true },
    { key: "disk:2", allowed: true },
  ];
  const res = resolveUsbDriveSelection({
    items,
    currentSelection: "",
    selectionWasManual: false,
    getKey: (i) => i.key,
    isAllowed: (i) => i.allowed,
  });

  assert.equal(res.selectedKey, "");
  assert.equal(res.allowedCount, 2);
  assert.equal(res.requiresExplicitChoice, true);
});

test("describeUsbDevice formata nome sem duplicar fabricante, tamanho e rótulo", () => {
  const dInfo = describeUsbDevice(genericD);
  assert.equal(dInfo.rootLabel, "D:");
  assert.equal(dInfo.deviceName, "Generic Flash Disk");
  assert.equal(dInfo.volumeLabel, "BADAVATAR");
  assert.equal(dInfo.sizeText, "14.6 GB");
  assert.equal(dInfo.summary, 'D: — Generic Flash Disk (14.6 GB, rótulo "BADAVATAR")');

  const eInfo = describeUsbDevice(sandiskE);
  assert.equal(eInfo.deviceName, "SanDisk Cruzer Blade");
  assert.equal(eInfo.summary, 'E: — SanDisk Cruzer Blade (14.3 GB, rótulo "MEU_PENDRIVE")');

  const unassignedInfo = describeUsbDevice({
    isUnassigned: true,
    manufacturer: "Seagate",
    friendlyName: "Expansion",
    sizeBytes: 500 * 1024 ** 3,
  });
  assert.equal(unassignedInfo.rootLabel, "Sem letra (Formato Xbox)");
  assert.equal(unassignedInfo.summary, "Sem letra (Formato Xbox) — Seagate Expansion (500.0 GB)");
  assert.equal(formatUsbBytes(2 * 1024 ** 4), "2.0 TB");
});

test("collectOtherUsbSummaries lista apenas os outros USBs e não duplica disco que ganhou letra após formatar", () => {
  const preparedE = createPreparedUsbSnapshot("E:\\", sandiskE);
  const others = collectOtherUsbSummaries([genericD, sandiskE], (d) => d.rootPath, preparedE);
  assert.deepEqual(others, ['D: — Generic Flash Disk (14.6 GB, rótulo "BADAVATAR")']);

  const onlyPrepared = collectOtherUsbSummaries([sandiskE], (d) => d.rootPath, preparedE);
  assert.deepEqual(onlyPrepared, []);

  // Disco sem letra (diskNumber 2) que virou F:\ (diskNumber 2) após formatar no Xenia
  const preparedFromUnassigned = createPreparedUsbSnapshot("vol:F:\\", {
    rootPath: "F:\\",
    diskNumber: 2,
    friendlyName: "Expansion",
    manufacturer: "Seagate",
    label: "XENIA_USB",
    sizeBytes: 500 * 1024 ** 3,
  });
  const afterFormatItems = [
    { ...genericD, _key: "vol:D:\\" },
    {
      rootPath: "F:\\",
      diskNumber: 2,
      friendlyName: "Expansion",
      manufacturer: "Seagate",
      label: "XENIA_USB",
      sizeBytes: 500 * 1024 ** 3,
      _key: "vol:F:\\",
    },
  ];
  const othersAfterFormat = collectOtherUsbSummaries(
    afterFormatItems,
    (i) => i._key,
    preparedFromUnassigned,
  );
  assert.deepEqual(othersAfterFormat, ['D: — Generic Flash Disk (14.6 GB, rótulo "BADAVATAR")']);
});
