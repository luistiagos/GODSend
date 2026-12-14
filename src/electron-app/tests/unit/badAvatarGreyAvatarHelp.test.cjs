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
