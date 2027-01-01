const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// [[badavatar-ajuda-17559-manda-formatar-pendrive-sem-avisar-que-apaga-os_2026-11-22T16-45]]
// The grey-avatar help told the user to "format a pen drive in FAT32" without saying it must be
// ANOTHER pen drive (formatting the BadAvatar one wipes the games) nor that Windows only offers
// FAT32 up to 32 GB. A customer formatted their only stick and lost 12 games.
function greyAvatarHelpBlock() {
  const file = path.resolve(__dirname, "../../renderer/components/BadAvatarUsbPage.tsx");
  const content = fs.readFileSync(file, "utf8");
  const start = content.indexOf("Como corrigir os avatares cinzas");
  assert.notEqual(start, -1, "grey-avatar help <details> not found");
  const end = content.indexOf("</details>", start);
  assert.notEqual(end, -1, "grey-avatar help </details> not found");
  return content.slice(start, end);
}

test("grey-avatar help says to use another pen drive and that formatting wipes the games", () => {
  const block = greyAvatarHelpBlock();
  assert.match(block, /outro pendrive/);
  assert.match(block, /apaga/i);
  assert.match(block, /jogos/);
});

test("grey-avatar help states the Windows 32 GB FAT32 limit", () => {
  assert.match(greyAvatarHelpBlock(), /32 GB/);
});

test("grey-avatar help keeps the root and $SystemUpdate instructions", () => {
  const block = greyAvatarHelpBlock();
  assert.ok(block.includes("$SystemUpdate"));
  assert.match(block, /raiz/);
});

test("grey-avatar help no longer says just 'format a pen drive'", () => {
  assert.doesNotMatch(greyAvatarHelpBlock(), /Formate um pendrive em/);
});

// [[badavatar-console-sem-memoria-interna-trava-com-dois-pendrives_2026-12-31T14-50]]
const { BADAVATAR_INTERNAL_STORAGE_NOTICE } = require("../../services/preparedDeviceCopy.js");

function sliceBetween(content, startMarker, endMarker, label) {
  const start = content.indexOf(startMarker);
  assert.notEqual(start, -1, `${label}: start marker not found (${startMarker})`);
  const end = endMarker ? content.indexOf(endMarker, start + startMarker.length) : content.length;
  assert.notEqual(end, -1, `${label}: end marker not found (${endMarker})`);
  return content.slice(start, end);
}

test("shared internal-storage notice tells the user how to check before preparing", () => {
  assert.match(BADAVATAR_INTERNAL_STORAGE_NOTICE.title, /HD interno/);
  assert.match(BADAVATAR_INTERNAL_STORAGE_NOTICE.title, /4 GB/);
  assert.match(BADAVATAR_INTERNAL_STORAGE_NOTICE.title, /Unidade de Memória oficial/);
  assert.match(BADAVATAR_INTERNAL_STORAGE_NOTICE.detail, /sem nenhum pendrive plugado/i);
  assert.match(BADAVATAR_INTERNAL_STORAGE_NOTICE.detail, /Armazenamento/);
  assert.match(BADAVATAR_INTERNAL_STORAGE_NOTICE.detail, /não é compatível com o BadAvatar USB/i);
});

test("grey-avatar help warns about internal storage requirement before applying 17559", () => {
  const block = greyAvatarHelpBlock();
  assert.match(block, /armazenamento interno/i);
  assert.match(block, /Disco Rígido/);
  assert.match(block, /Unidade de Memória/);
  assert.match(block, /dois pendrives/i);
});

test("grey-avatar help tells the user to power on the console using the controller", () => {
  const block = greyAvatarHelpBlock();
  assert.match(block, /ligue o console usando o botão central do controle|ligue pelo controle/i);
  assert.match(block, /some sozinho/i);
  assert.match(block, /sem nenhum pendrive ligado/i);
});

test("BadAvatar unlock selection, preparation screen, and HomePage unlock step each render the internal-storage warning", () => {
  const badAvatarFile = path.resolve(__dirname, "../../renderer/components/BadAvatarUsbPage.tsx");
  const badAvatarContent = fs.readFileSync(badAvatarFile, "utf8");
  const homeFile = path.resolve(__dirname, "../../renderer/components/HomePage.tsx");
  const homeContent = fs.readFileSync(homeFile, "utf8");

  // Scoped slices so removing the notice from any one screen fails the test.
  const unlockSelectionStep = sliceBetween(
    badAvatarContent,
    'if (step === "unlock-selection")',
    "// Step 3: Preparation Page",
    "BadAvatarUsbPage unlock-selection",
  );
  assert.match(
    unlockSelectionStep,
    /isRghOnly === false &&[\s\S]*?BADAVATAR_INTERNAL_STORAGE_NOTICE\.title[\s\S]*?BADAVATAR_INTERNAL_STORAGE_NOTICE\.detail/,
  );

  const preparationStep = sliceBetween(
    badAvatarContent,
    "// Step 3: Preparation Page",
    null,
    "BadAvatarUsbPage preparation",
  );
  assert.match(
    preparationStep,
    /BADAVATAR_INTERNAL_STORAGE_NOTICE\.title[\s\S]*?BADAVATAR_INTERNAL_STORAGE_NOTICE\.detail/,
  );
  assert.match(
    preparationStep,
    /checked=\{requirementsAccepted\}[\s\S]*?HD interno, memória interna de 4 GB ou Unidade de Memória oficial[\s\S]*?dashboard 17559/,
  );

  const homeUnlockStep = sliceBetween(
    homeContent,
    'wizardStep === "unlock"',
    'wizardStep === "method"',
    "HomePage unlock",
  );
  assert.match(
    homeUnlockStep,
    /selectedUnlockMode === false &&[\s\S]*?BADAVATAR_INTERNAL_STORAGE_NOTICE\.title[\s\S]*?BADAVATAR_INTERNAL_STORAGE_NOTICE\.detail/,
  );
});

test("support KBs stay in sync on internal storage requirement and controller boot for 17559", () => {
  const kb1 = fs.readFileSync(path.resolve(__dirname, "../../../../docs/SUPPORT_AGENT_KB.md"), "utf8");
  const kb2 = fs.readFileSync(path.resolve(__dirname, "../../../../docs/BASE_CONHECIMENTO_SUPORTE_WHATSAPP.md"), "utf8");
  const q1a = sliceBetween(kb1, '#### ❓ 1.', '#### ❓ 2.', "SUPPORT_AGENT_KB Q1");
  const q1b = sliceBetween(kb2, '#### ❓ 1.', '#### ❓ 2.', "BASE_CONHECIMENTO Q1");
  assert.equal(q1a, q1b, "Q1 grey-avatar section must stay identical across both support KBs");
  assert.match(q1a, /armazenamento interno/i);
  assert.match(q1a, /dois pendrives/i);
  assert.match(q1a, /ligue o console pelo botão central do controle/i);
});
