const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildDiscMembership,
  isRedundantAlternate,
} = require("../../infrastructure/browseDiscMembership.js");

// [[multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21]]
const OBLIVION = "Elder Scrolls IV, The - Oblivion - Edition Jeu de L'Annee (France)";
const D1 = `${OBLIVION} (Disc 1)`;
const D2 = `${OBLIVION} (Disc 2)`;
const DISQUE2 = `${OBLIVION} (Disque 2)`;

function oblivionRelease(withAlternates) {
  return {
    release_title: OBLIVION,
    discs: [
      { name: D1, disc_number: 1 },
      withAlternates ? { name: D2, disc_number: 2, alternates: [DISQUE2] } : { name: D2, disc_number: 2 },
    ],
    disc_count: 2,
    missing_discs: [],
  };
}

test("browseDiscMembership: o dump alternativo aponta para o mesmo lancamento, com alternateOf do escolhido", () => {
  const release = oblivionRelease(true);
  const m = buildDiscMembership([release]);
  assert.deepEqual([...m.keys()].sort(), [D1, D2, DISQUE2].sort());
  for (const name of [D1, D2, DISQUE2]) {
    assert.equal(m.get(name).release, release);
    assert.equal(m.get(name).releaseTitle, OBLIVION);
  }
  assert.equal(m.get(DISQUE2).discNumber, 2);
  assert.equal(m.get(DISQUE2).alternateOf, D2);
  assert.equal(m.get(D1).alternateOf, undefined);
  assert.equal(m.get(D2).alternateOf, undefined);
});

test("browseDiscMembership: alternativo e redundante so quando o escolhido esta no catalogo mostrado", () => {
  const m = buildDiscMembership([oblivionRelease(true)]);
  assert.equal(isRedundantAlternate(m.get(DISQUE2), new Set([D1, D2, DISQUE2])), true);
  assert.equal(isRedundantAlternate(m.get(DISQUE2), new Set([D1, DISQUE2])), false);
  assert.equal(isRedundantAlternate(m.get(D2), new Set([D1, D2, DISQUE2])), false);
  assert.equal(isRedundantAlternate(undefined, new Set([D1, D2])), false);
});

test("browseDiscMembership: resposta sem alternates da o mesmo mapa de antes", () => {
  const release = oblivionRelease(false);
  const m = buildDiscMembership([release]);
  assert.deepEqual(
    [...m.entries()],
    [
      [D1, { releaseTitle: OBLIVION, discNumber: 1, subtitle: undefined, release }],
      [D2, { releaseTitle: OBLIVION, discNumber: 2, subtitle: undefined, release }],
    ],
  );
  for (const entry of m.values()) {
    assert.equal(isRedundantAlternate(entry, new Set([D1, D2])), false);
  }
});
