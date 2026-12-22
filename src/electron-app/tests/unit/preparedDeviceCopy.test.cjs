const test = require("node:test");
const assert = require("node:assert/strict");

const {
  DEVICE_STATE_BADGE,
  OUTDATED_CONFIGURATION_NOTICE,
  PREPARED_DEVICE_NOTICE,
  PREPARED_DEVICE_SUMMARY,
  PREPARED_DEVICE_TITLE,
  SKIP_SCREEN_TEXT,
  isXbox360FileSystem,
  notFat32Notice,
} = require("../../services/preparedDeviceCopy.js");
const { canSkipPreparation } = require("../../services/preparedUsbDetection.js");

const STATES = ["sem-preparo", "jogos-apenas", "preparado-rgh", "preparado-bloqueado-lt"];

test("todo estado tem texto proprio, e nenhum fica sem titulo", () => {
  for (const state of STATES) {
    assert.equal(typeof PREPARED_DEVICE_NOTICE[state], "string", state);
    assert.ok(PREPARED_DEVICE_NOTICE[state].length > 0, state);
    assert.ok(PREPARED_DEVICE_TITLE[state].length > 0, state);
    assert.equal(typeof PREPARED_DEVICE_SUMMARY[state], "string", state);
  }
});

// A frase que causou o dano foi "Já existe um desbloqueio ou pastas de jogos ... Você pode pular a
// preparação", mostrada para um pendrive onde a preparação nunca tinha rodado.
test("so o estado com o perfil do exploit afirma que existe desbloqueio", () => {
  for (const state of STATES) {
    const texts = [
      PREPARED_DEVICE_NOTICE[state],
      PREPARED_DEVICE_TITLE[state],
      PREPARED_DEVICE_SUMMARY[state],
      DEVICE_STATE_BADGE[state]?.title || "",
      DEVICE_STATE_BADGE[state]?.detail || "",
    ].join(" ").toLowerCase();

    if (state === "preparado-bloqueado-lt") {
      assert.match(texts, /desbloqueio badavatar|perfil abadavatar/);
      continue;
    }
    assert.doesNotMatch(
      texts,
      /(?:já |ja |existe )?(?:um )?desbloqueio (?:badavatar|instalado|no pendrive)/,
      `${state} nao pode afirmar desbloqueio`,
    );
    assert.doesNotMatch(texts, /pode pular a prepara/, `${state} nao pode convidar a pular`);
  }
});

test("o pendrive preparado em RGH orienta tanto RGH quanto console travado ou LT", () => {
  const notice = PREPARED_DEVICE_NOTICE["preparado-rgh"];
  const texts = `${notice} ${DEVICE_STATE_BADGE["preparado-rgh"].detail}`;
  assert.match(notice, /Xbox Desbloqueado RGH/);
  assert.match(notice, /Avançar/);
  assert.match(notice, /não tem o perfil do exploit/);
  assert.match(texts, /travado ou LT/);
  assert.match(texts, /Xbox Bloqueado ou LT/);
  assert.match(texts, /não tem o perfil do exploit/);
});

test("a tela de pular existe exatamente para os estados que podem pular", () => {
  const skippable = STATES.filter((state) => canSkipPreparation(state, true));
  assert.deepEqual(skippable.sort(), Object.keys(SKIP_SCREEN_TEXT).sort());
  for (const state of skippable) {
    assert.ok(SKIP_SCREEN_TEXT[state].title.length > 0, state);
    assert.match(SKIP_SCREEN_TEXT[state].detail, /pular a prepara/);
  }
});

test("o alerta amarelo cobre todo estado que nao pode pular, menos o dispositivo vazio", () => {
  assert.equal(DEVICE_STATE_BADGE["sem-preparo"], null);
  assert.equal(DEVICE_STATE_BADGE["jogos-apenas"].tone, "amber");
  assert.equal(DEVICE_STATE_BADGE["preparado-rgh"].tone, "amber");
  assert.equal(DEVICE_STATE_BADGE["preparado-bloqueado-lt"].tone, "green");
});

// Chamado #473: o aviso de CHKDSK prometia "corrigir a tabela FAT32" num HD em NTFS.
test("so FAT32 e o formato do Xbox 360; fora dele o aviso manda formatar, nunca reparar", () => {
  assert.equal(isXbox360FileSystem("FAT32"), true);
  assert.equal(isXbox360FileSystem(" fat32 "), true);
  for (const fs of ["NTFS", "exFAT", "RAW", "FAT", "", undefined]) {
    assert.equal(isXbox360FileSystem(fs), false, String(fs));
  }
  for (const fs of ["NTFS", "exFAT", "RAW"]) {
    const notice = notFat32Notice(fs, true);
    const text = `${notice.title} ${notice.detail}`;
    assert.match(notice.detail, new RegExp(`^Ele está em ${fs}, e o Xbox 360 só lê FAT32`));
    assert.match(text, /Formatar antes/);
    assert.doesNotMatch(text, /CHKDSK|preservando/);
  }
});

// Revisao do ecb0e05: com a caixa desabilitada (sem formatador, volume sem identidade estavel), o
// aviso mandava marcar uma opcao que o cliente nao consegue marcar.
test("sem Formatar antes disponivel, o aviso nao manda marca-lo", () => {
  const notice = notFat32Notice("NTFS", false);
  assert.doesNotMatch(notice.detail, /Formatar antes/);
  assert.match(notice.detail, /use outro pendrive ou HD que já esteja em FAT32/);
});

// Chamado #546: pendrive preparado por versao antiga ("desbloqueio detectado") ficava sem
// contpatch/licpatch para sempre. O aviso vale para LT e RGH e leva ao preparo SEM formatar.
test("o aviso de configuracao antiga nao afirma desbloqueio e manda nao formatar", () => {
  const { title, detail, action } = OUTDATED_CONFIGURATION_NOTICE;
  for (const text of [title, detail, action]) {
    assert.equal(typeof text, "string");
    assert.ok(text.length > 0);
  }
  const all = `${title} ${detail} ${action}`;
  assert.doesNotMatch(all.toLowerCase(), /desbloqueio/);
  assert.match(detail, /n[aã]o apaga/);
  assert.match(detail, /Formatar antes/);
  assert.match(detail, /desmarcado/);
});

// [[aurora-jogos-enviados-por-ftp-ao-hdd1-de-lt-nao-aparecem-porque-hdd1-games-nao-e-caminho-de-varredura_2026-12-15T11-40]]
// Um pendrive v7 ja tem contpatch: o aviso nao pode dar so DLC/Arcade como motivo. A v8 cadastra o
// HD interno, para onde vai o envio pela rede, e a v9 desativa o carregamento automatico do Nova.xex.
test("o aviso de configuracao antiga cita os jogos enviados pela rede para o HD e estabilidade em jogos pesados sem jargao", () => {
  const { detail } = OUTDATED_CONFIGURATION_NOTICE;
  assert.match(detail, /pela rede/);
  assert.match(detail, /HD do console/);
  assert.match(detail, /n[aã]o aparecer/);
  assert.match(detail, /jogos pesados/);
  assert.match(detail, /fechar/);
  assert.doesNotMatch(detail, /Nova\.xex|PluginLoadAtBoot|launch\.ini|DashLaunch/i);
});
