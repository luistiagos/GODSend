---
tipo: implementacao
demandas: [multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21]
depende_de: [TASK-0049]
---
# Catalogo: o dump alternativo de um disco fica no lancamento, mas nao e contado nem enfileirado

Bug: `multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21` (leia a secao Planejamento do doc).
Depende da task `browse-releases-marca-dump-alternativo` (o `/browse/releases` passa a mandar `alternates` em cada
disco).

## Objetivo

Hoje, em `src/electron-app/renderer/components/BrowsePage.tsx`:

- `loadDiscMembership` mapeia cada `disc.name` de `/browse/releases` para o lancamento;
- o `useMemo` `groupedGames` percorre os nomes do catalogo MOSTRADO (`games`, do `/browse` unificado) e empurra em
  `rel.discs` todo nome com membership;
- `QueueDialog::discsToQueue = rel.discs.map(d => d.rawName)` e o `browse:queue-game`
  (`ipc/browseHandlers.ts`) faz `/register` + `/trigger` para CADA nome.

No catalogo unificado, o Oblivion France mostra `(Disc 1)`, `(Disc 2)` e `(Disque 2)` e o COD Ghosts Japan mostra
`(Disc 1) (Game Disc) (Fukikaeban)`, `(Disc 1) (Game Disc) (Jimakuban)` e `(Disc 2) (Install Disc) (Fukikaeban)`:
a tela diz "3 Discos incluidos" e ela mesma enfileira o disco repetido.

Depois do fix, com `alternates` vindo do backend:

1. Um nome listado em `alternates` de um disco cujo dump escolhido (`disc.name`) ESTA no catalogo mostrado: fica
   no item do catalogo (`allRawNames`, para o selo de "instalado" e a busca) mas NAO entra em `rel.discs` (nao
   conta em "N Discos incluidos", nao aparece na lista de discos do dialogo, nao e enfileirado).
2. Se o dump escolhido NAO esta no catalogo mostrado, o alternativo fica em `rel.discs` como hoje (ele e o unico
   representante daquele disco na tela; o `/trigger` dele ainda funciona).
3. Sem `alternates` na resposta (backend antigo, lancamento sem repeticao): comportamento identico ao de hoje.

## O que tocar

- `src/electron-app/infrastructure/browseDiscMembership.ts` (novo, puro, como `browseQueueFeedback.ts`):
  - `buildDiscMembership(releases)` -> `Map<nome, membership>`; para cada disco, o `disc.name` e cada nome de
    `disc.alternates` apontam para o lancamento, os alternativos com `alternateOf: disc.name`;
  - `isRedundantAlternate(membership, shownNames: Set<string>)` -> `true` so quando `alternateOf` existe e esta em
    `shownNames`.
- `src/electron-app/renderer/components/BrowsePage.tsx` — `BackendRelease.discs[]` ganha `alternates?: string[]`;
  `DiscMembership` ganha `alternateOf?: string`; `loadDiscMembership` usa `buildDiscMembership`; em
  `groupedGames`, depois de `catItem.allRawNames.push(raw)`, `if (isRedundantAlternate(membership, shownSet))
  continue;` (`shownSet = new Set(games)`, calculado uma vez no `useMemo`). Comentario cita
  `[[multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21]]`.
- `src/electron-app/tests/unit/browseDiscMembership.test.cjs` (novo; importa o `.js` que o `tsc` gera, como
  `browseCatalogSort.test.cjs`): resposta do Oblivion France com `alternates` -> os 3 nomes mapeados ao mesmo
  lancamento, `(Disque 2)` com `alternateOf` `(Disc 2)`; `isRedundantAlternate` true com `(Disc 2)` mostrado e
  false sem ele; resposta sem `alternates` -> mapa igual ao de hoje.
- `CHANGELOG.md` `[Unreleased]` / `### Fixed` (fora da reserva). So fonte: `renderer-dist` nao e versionado.

## Validacao (modo lote: o dev roda sozinho)

- `npm --prefix src/electron-app run test:safety`: verde (inclui `tsc`, `renderer:typecheck` e o teste novo);
  sem `fail` novo contra a linha de base.
- Mutacao: `isRedundantAlternate` sempre `false` -> o teste novo FALHA.
- `build` do helper rc 0.

## Plano de teste da task

Offline acima. O E2E pela UI (Oblivion France "2 Discos incluidos" e 2 jobs na Fila) e da Aceitacao.
