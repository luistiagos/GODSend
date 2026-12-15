---
tipo: implementacao
demandas: [multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21]
depende_de: []
---
# FindCompanionDiscs devolve um dump por numero de disco, o mais parecido com o disco escolhido

Bug: `multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21` (leia a secao Planejamento do doc).

## Objetivo

`src/server/models/compat.go::FindCompanionDiscs(gameName, catalog)` hoje devolve TODA linha do catalogo com o
mesmo `ReleaseTitle`, sem olhar o `DiscNumber`. Quando o catalogo tem dois dumps do mesmo disco com nomes
diferentes (`(Disc 1)` e `(Disco 1)`; `(Disc 01)` e `(Disc 1)`; `(Disc 2)` e `(Disque 2)`), o `enqueueCompanions`
(`interfaces/http/handlers.go`) enfileira os dois e o mesmo disco e baixado e gravado duas vezes.

Depois do fix:

1. Para cada `DiscNumber > 0`, o resultado tem UM nome so.
2. O disco do primario e sempre o proprio `gameName` (o cliente clicou nele; nunca troque).
3. Para os outros numeros, entre os dumps candidatos fica o de maior pontuacao de semelhanca com o primario;
   empate -> o menor nome em ordem lexical (deterministico).
4. Linhas com `DiscNumber == 0` ficam como hoje (todas): `(Install Disc)`/`(Game Disc)` sem numero sao discos
   diferentes; o teste `TestBrowseReleasesGroupsTheSameDiscsTheQueueEnqueues` (Dragon's Dogma, 3 linhas) fixa isso.
5. Lancamento sem numero repetido: saida IDENTICA a de hoje (mesma ordem: disco asc, 0 conta como 1, empate pelo
   nome).

## Regra de semelhanca (sugerida; o dev pode refinar se manter os 4 casos abaixo)

`grupos(x)` = conjunto dos grupos entre `()`/`[]` do nome, em minusculas e sem espacos nas pontas; no grupo da
tag de disco (o que `discTagPattern` casa) troque cada digito por `#` (preserva o zero a esquerda:
`disc 01` -> `disc ##`, `disc 1` -> `disc #`, `disco 2` -> `disco #`).
`pontos(c) = |grupos(c) ∩ grupos(primario)| - |grupos(c) \ grupos(primario)|`.

Conferido a mao com os 4 lancamentos reais do catalogo (todos tem de virar teste):

| primario | candidatos do outro disco | escolhido |
|---|---|---|
| `Mass Effect 3 (Italy) (En,Ja,Fr,De,Es,It,Pl,Ru) (Disc 1)` | `(Disc 2)` 3 pts, `(Disco 2)` 1 pt | `(Disc 2)` |
| `Mass Effect 3 (Italy) (En,Ja,Fr,De,Es,It,Pl,Ru) (Disco 1)` | `(Disco 2)` | `(Disco 2)` |
| `Star Ocean - The Last Hope (Japan) (Disc 1)` | `(Disc 2)`/`(Disc 3)` vs `(Disc 02)`/`(Disc 03)` | `(Disc 2)`, `(Disc 3)` |
| `Star Ocean - The Last Hope (Japan) (Disc 01)` | idem | `(Disc 02)`, `(Disc 03)` |
| `Elder Scrolls IV, The - Oblivion - Edition Jeu de L'Annee (France) (Disc 1)` | `(Disc 2)` 2, `(Disque 2)` 0 | `(Disc 2)` |
| `... (France) (Disque 2)` | so `(Disc 1)` | `(Disc 1)` + o proprio `(Disque 2)` |
| `Call of Duty - Ghosts (Japan) (Disc 1) (Game Disc) (Fukikaeban)` | `(Disc 2) (Install Disc)` 1, `(Disc 2) (Install Disc) (Fukikaeban)` 2 | o Fukikaeban |
| `Call of Duty - Ghosts (Japan) (Disc 1) (Game Disc) (Jimakuban)` | `(Install Disc)` 1, `(Install Disc) (Fukikaeban)` 0 | `(Disc 2) (Install Disc)` |
| `Call of Duty - Ghosts (Japan) (Disc 2) (Install Disc)` | os dois D1 empatam em 0 | `(Fukikaeban)` (lexical) |

Os nomes completos estao no doc do bug, secao Provas.

## O que tocar

- `src/server/models/compat.go::FindCompanionDiscs` — deduplicar por numero antes de ordenar. Um helper privado
  para `grupos`/`pontos` e aceitavel; nao mexa em `ExtractDiscInfo`, `discTagPattern`, `discSubtitlePattern`
  (invariantes do `AGENTS.md`, secao `compat.go`). Atualize o comentario da funcao dizendo que ela devolve um dump
  por disco e por que (cite `[[multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21]]`).
- `src/server/models/compat_test.go` — teste novo (ex.: `TestFindCompanionDiscsKeepsOneDumpPerDisc`) com a tabela
  acima (catalogo com TODOS os dumps de cada lancamento, primario variando) e um caso de controle: lancamento sem
  repeticao (GTA V `(Disc 1) (Install)` + `(Disc 2) (Play)`; COD Advanced Warfare sem numero) igual a hoje.
- `CHANGELOG.md` `[Unreleased]` / `### Fixed` (fora da reserva; regra do manual).

## Validacao (modo lote: o dev roda sozinho)

- `go test -count=1 ./models/ ./interfaces/http/` em `src/server`: verde, incluindo o teste novo e o
  `TestBrowseReleasesGroupsTheSameDiscsTheQueueEnqueues` (que nao muda nesta task).
- Mutacao: comentar a deduplicacao -> o teste novo FALHA (registre a saida).
- `go test -count=1 ./...` em `src/server` sem `FAIL` novo; `build` do helper rc 0.

## Plano de teste da task

Offline acima. O E2E e da Aceitacao (roteiro no doc da demanda): Mass Effect 3 (Italy) passa de 4 para 2 jobs.
