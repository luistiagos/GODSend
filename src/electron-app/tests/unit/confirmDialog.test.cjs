const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  CONFIRM_DIALOG_TITLE,
  buildConfirmMessageBoxOptions,
} = require("../../infrastructure/confirmDialogOptions.js");

test("confirm dialog options use XboxCompanion title instead of package name", () => {
  assert.equal(CONFIRM_DIALOG_TITLE, "XboxCompanion");
  const opts = buildConfirmMessageBoxOptions("Formatar E:\\ e preparar para o Xbox 360?");
  assert.equal(opts.title, "XboxCompanion");
  assert.equal(opts.type, "question");
  assert.equal(opts.message, "Formatar E:\\ e preparar para o Xbox 360?");
  assert.deepEqual(opts.buttons, ["OK", "Cancelar"]);
  assert.equal(opts.defaultId, 0);
  assert.equal(opts.cancelId, 1);
  assert.equal(opts.noLink, true);
});

test("renderer components use confirmDialog helper instead of raw window.confirm", () => {
  const componentsDir = path.resolve(__dirname, "../../renderer/components");
  for (const file of ["BadAvatarUsbPage.tsx", "XboxOneSeriesUsbPage.tsx", "SettingsPage.tsx"]) {
    const content = fs.readFileSync(path.join(componentsDir, file), "utf8");
    assert.equal(
      /\bwindow\.confirm\s*\(/.test(content),
      false,
      `${file} should not call raw window.confirm() directly`,
    );
    assert.equal(
      /\bconfirmDialog\s*\(/.test(content),
      true,
      `${file} should call confirmDialog()`,
    );
  }
});
