const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

// [[publicacao-build-and-upload-republica-o-mesmo-numero-de-versao_2026-12-16T16-33]]

const rootDir = path.resolve(__dirname, "../../../..");
const script = path.join(rootDir, "build-and-upload.ps1");
const skip = process.platform !== "win32" && "Windows PowerShell only";
const FILES = ["package.json", "src/electron-app/package.json", "src/server/main.go", "aurora-scripts/main.lua"];

// Runs `body` with only the script's functions loaded: nothing is built or published.
function runPs(body) {
  const load = `
$ErrorActionPreference = "Stop"
$ast = [System.Management.Automation.Language.Parser]::ParseFile('${script}', [ref]$null, [ref]$null)
$ast.FindAll({ $args[0] -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false) |
  ForEach-Object { . ([scriptblock]::Create($_.Extent.Text)) }
`;
  const encoded = Buffer.from(load + body, "utf16le").toString("base64");
  return spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], { encoding: "utf8" });
}

function copyVersionFiles(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "publish-version-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const rel of FILES) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.copyFileSync(path.join(rootDir, rel), path.join(dir, rel));
  }
  return dir;
}

const current = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8")).version;

test("a published version is never reused", { skip }, () => {
  const r = runPs(`
Resolve-PublishVersion -Current "2.12.151" -Published @("2.12.151", "2.12.151")
Resolve-PublishVersion -Current "2.12.150" -Published @("2.12.151", "2.12.149")
Resolve-PublishVersion -Current "2.12.152" -Published @("2.12.151", $null)
Resolve-PublishVersion -Current "2.12.99" -Published @("2.12.100")
`);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split(/\r?\n/), ["2.12.152", "2.12.152", "2.12.152", "2.12.101"]);
});

test("-SkipBuild refuses a published version, and an unreadable manifest stops the run", { skip }, () => {
  const reused = runPs(`Resolve-PublishVersion -Current "2.12.151" -Published @("2.12.151") -SkipBuild`);
  assert.notEqual(reused.status, 0);
  const fresh = runPs(`Resolve-PublishVersion -Current "2.12.152" -Published @("2.12.151") -SkipBuild`);
  assert.equal(fresh.stdout.trim(), "2.12.152", fresh.stderr);
  const unread = runPs(`Resolve-PublishVersion -Current "2.12.151" -Published @($null, $null)`);
  assert.notEqual(unread.status, 0);
});

test("the bump changes only the version, in the four real files", { skip }, (t) => {
  const dir = copyVersionFiles(t);
  const r = runPs(`Set-ProjectVersion -Root '${dir}' -From '${current}' -To '99.0.1'`);
  assert.equal(r.status, 0, r.stderr);
  for (const rel of FILES) {
    const before = fs.readFileSync(path.join(rootDir, rel), "utf8");
    const after = fs.readFileSync(path.join(dir, rel), "utf8");
    assert.notEqual(after, before, rel);
    assert.equal(after.replace('"99.0.1"', `"${current}"`), before, rel);
  }
});

test("a file with another version stops the bump before anything is written", { skip }, (t) => {
  const dir = copyVersionFiles(t);
  const lua = path.join(dir, "aurora-scripts/main.lua");
  fs.writeFileSync(lua, fs.readFileSync(lua, "utf8").replace(`"${current}"`, '"0.0.1"'));
  const r = runPs(`Set-ProjectVersion -Root '${dir}' -From '${current}' -To '99.0.1'`);
  assert.notEqual(r.status, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).version, current);
});
