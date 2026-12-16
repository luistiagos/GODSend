const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync, execFileSync } = require("node:child_process");

// docs/backlog/build-and-upload-cumpre-o-contrato-de-publicacao_2026-12-10.md
// Everything runs in a temporary repository with a local bare remote and fake tools.

const rootDir = path.resolve(__dirname, "../../../..");
const script = path.join(rootDir, "build-and-upload.ps1");
const skip = process.platform !== "win32" && "Windows PowerShell only";

function runPs(body) {
  const load = `
$ErrorActionPreference = "Stop"
$ast = [System.Management.Automation.Language.Parser]::ParseFile('${script}', [ref]$null, [ref]$null)
$ast.FindAll({ $args[0] -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false) |
  ForEach-Object { . ([scriptblock]::Create($_.Extent.Text)) }
`;
  const encoded = Buffer.from(load + body, "utf16le").toString("base64");
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}

function setup(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "publish-contract-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, "repo");
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  execFileSync("git", ["init", "-q", "--bare", path.join(base, "remote.git")]);
  execFileSync("git", ["init", "-q", "-b", "main", root]);
  git("config", "user.email", "test@example.invalid");
  git("config", "user.name", "test");
  git("remote", "add", "origin", path.join(base, "remote.git"));
  write("package.json", "1");
  write("docs/bugs/testado/a.md", "a");
  git("add", "-A");
  git("commit", "-q", "-m", "base");

  const pipeline = path.join(base, "pipeline.py");
  fs.writeFileSync(pipeline, "import os, sys\nr = sys.argv[-1]\nos.makedirs(r + '/docs/bugs/no-ar', exist_ok=True)\nos.replace(r + '/docs/bugs/testado/a.md', r + '/docs/bugs/no-ar/a.md')\n");
  const ran = path.join(base, "problems.txt");
  const problems = path.join(base, "problems.py");
  fs.writeFileSync(problems, `import sys\nopen(r'${ran}', 'w').write(' '.join(sys.argv[1:]))\n`);
  const complete = (commit, tools = pipeline) =>
    runPs(`Complete-Release -Root '${root}' -Version '1.0.1' -Commit '${commit}' -Pipeline '${tools}' -Problems '${problems}'`);
  return { root, git, write, ran, complete };
}

test("the release commit takes only the version files, and -SkipBuild uses the version commit", { skip }, (t) => {
  const { root, git, write } = setup(t);
  write("package.json", "2");
  write("other.txt", "staged by another session");
  git("add", "other.txt");
  const sha = runPs(`Get-ReleaseCommit -Root '${root}' -Version '1.0.1' -CommitFiles @('package.json') 6>$null | Select-Object -Last 1`).trim().split(/\r?\n/).pop();
  assert.equal(sha, git("rev-parse", "HEAD"));
  assert.equal(git("show", "--name-only", "--format=", "HEAD"), "package.json");
  git("commit", "-q", "-m", "later fix");
  const skipBuild = runPs(`Get-ReleaseCommit -Root '${root}' -Version '1.0.1' -SkipBuild`).trim();
  assert.equal(skipBuild, sha);
});

test("outside main there is no release commit", { skip }, (t) => {
  const { root, git } = setup(t);
  git("checkout", "-q", "-b", "feature");
  assert.match(runPs(`"[$(Get-ReleaseCommit -Root '${root}' -Version '1.0.1')]"`), /\[\]/);
});

test("tags the built commit, commits the moved docs, pushes and updates the problems", { skip }, (t) => {
  const { git, write, ran, complete } = setup(t);
  const built = git("rev-parse", "HEAD");
  write("during-build.txt", "x");
  git("add", "-A");
  git("commit", "-q", "-m", "landed during the build");
  write("staged.txt", "another session");
  git("add", "staged.txt");
  complete(built);
  assert.equal(git("rev-list", "-n", "1", "publicado/1.0.1"), built);
  assert.equal(git("ls-tree", "-r", "--name-only", "HEAD", "docs"), "docs/bugs/no-ar/a.md");
  assert.equal(git("diff", "--cached", "--name-only"), "staged.txt");
  assert.equal(git("ls-remote", "origin", "refs/heads/main").split("\t")[0], git("rev-parse", "HEAD"));
  assert.match(git("ls-remote", "--tags", "origin"), /publicado\/1\.0\.1/);
  assert.equal(fs.readFileSync(ran, "utf8"), "--executar --gatilho xbox360-companion");
});

test("a tag on another commit is never moved, and nothing else runs", { skip }, (t) => {
  const { git, write, ran, complete } = setup(t);
  const old = git("rev-parse", "HEAD");
  git("tag", "-a", "publicado/1.0.1", "-m", "old");
  write("fix.txt", "x");
  git("add", "-A");
  git("commit", "-q", "-m", "fix");
  assert.match(complete(git("rev-parse", "HEAD")), /ja existe em outro commit/);
  assert.equal(git("rev-list", "-n", "1", "publicado/1.0.1"), old);
  assert.equal(fs.existsSync(ran), false);
});

test("uncommitted docs are not swept into the release commit", { skip }, (t) => {
  const { git, write, ran, complete } = setup(t);
  const head = git("rev-parse", "HEAD");
  write("docs/bugs/aberto/b.md", "another session");
  assert.match(complete(head), /mudancas sem commit em docs/);
  assert.equal(git("rev-parse", "HEAD"), head);
  assert.equal(git("rev-list", "-n", "1", "publicado/1.0.1"), head);
  assert.ok(fs.existsSync(ran));
});

test("a failed push or a missing generator only warns", { skip }, (t) => {
  const { git, ran, complete } = setup(t);
  git("remote", "set-url", "origin", "Z:/does/not/exist.git");
  const out = complete(git("rev-parse", "HEAD"), "Z:/missing.py");
  assert.match(out, /gerador nao instalado/);
  assert.match(out, /nao foi enviado ao GitHub/);
  assert.ok(fs.existsSync(ran));
});
