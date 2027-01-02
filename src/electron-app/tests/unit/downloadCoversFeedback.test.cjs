// Notice shown after "Baixar capas" [[electron-main-baixar-capas-nao-mostra-falha-e-pula-a-capa-cortada_2026-12-31T20-30]]
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { buildDownloadCoversFeedback } = require("../../infrastructure/downloadCoversFeedback.js");

const SUCCESS = /Atualize os dados no Aurora/;
const TECHNICAL = /FTP|550|upload|RXEA/i;

const CASES = [
  ["excecao do IPC", null],
  ["ok false", { ok: false, error: "O endereço do seu Xbox 360 ainda não foi configurado." }],
  ["jogos com falha", { ok: true, uploaded: 0, skipped: 0, errors: 2 }],
  ["falha e envio", { ok: true, uploaded: 3, skipped: 0, errors: 1 }],
  ["envio", { ok: true, uploaded: 2, skipped: 1, errors: 0 }],
  ["nada novo", { ok: true, uploaded: 0, skipped: 4, errors: 0 }],
];

test("excecao do IPC mostra erro generico", () => {
  const fb = buildDownloadCoversFeedback(null);
  assert.equal(fb.tone, "error");
  assert.match(fb.text, /Não foi possível baixar as capas/);
  assert.equal(buildDownloadCoversFeedback(undefined).tone, "error");
  assert.equal(buildDownloadCoversFeedback({}).tone, "error");
});

test("ok false mostra a mensagem do handler", () => {
  const fb = buildDownloadCoversFeedback(CASES[1][1]);
  assert.equal(fb.tone, "error");
  assert.equal(fb.text, CASES[1][1].error);
});

test("jogos com falha dizem quantos e o que fazer, sem o aviso de sucesso", () => {
  const fb = buildDownloadCoversFeedback(CASES[2][1]);
  assert.equal(fb.tone, "error");
  assert.match(fb.text, /\b2 jogos ficaram sem imagem/);
  assert.match(fb.text, /ligado/);
  assert.match(fb.text, /espaço livre/);
  assert.doesNotMatch(fb.text, SUCCESS);
  assert.match(buildDownloadCoversFeedback({ ok: true, uploaded: 0, errors: 1 }).text, /\b1 jogo ficou sem imagem/);
});

test("falha parcial diz tambem quantos receberam", () => {
  const fb = buildDownloadCoversFeedback(CASES[3][1]);
  assert.equal(fb.tone, "warning");
  assert.match(fb.text, /1 jogo ficou sem imagem/);
  assert.match(fb.text, /3 jogos receberam/);
  assert.doesNotMatch(fb.text, SUCCESS);
});

test("envio sem falha mantem o aviso de atualizar o Aurora", () => {
  const fb = buildDownloadCoversFeedback(CASES[4][1]);
  assert.equal(fb.tone, "success");
  assert.match(fb.text, SUCCESS);
});

test("nada enviado e nada falhou diz que nao havia imagem nova", () => {
  const fb = buildDownloadCoversFeedback(CASES[5][1]);
  assert.equal(fb.tone, "success");
  assert.match(fb.text, /Nenhuma imagem nova/);
  assert.doesNotMatch(fb.text, SUCCESS);
});

test("nenhum texto tem termo tecnico", () => {
  for (const [name, result] of CASES.filter(([n]) => n !== "ok false")) {
    assert.doesNotMatch(buildDownloadCoversFeedback(result).text, TECHNICAL, name);
  }
});

test("a Biblioteca mostra o aviso calculado pelo resultado", () => {
  const src = fs.readFileSync(path.join(__dirname, "../../renderer/components/LibraryPage.tsx"), "utf8");
  assert.match(src, /import \{ buildDownloadCoversFeedback[^}]*\} from "\.\.\/\.\.\/infrastructure\/downloadCoversFeedback\.ts"/);
  assert.match(src, /buildDownloadCoversFeedback\(result\)/);
  assert.doesNotMatch(src, /setDlCoversToast\("Atualize os dados no Aurora/);
});
