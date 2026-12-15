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

## Estado

2026-12-15 (dev, pipeline 20261215-1901) — analise feita, codigo ainda nao.

Simbolos abertos:
- `src/server/models/compat.go::FindCompanionDiscs` — funcao pura; junta toda linha com o mesmo
  `strings.ToLower(ExtractDiscInfo(g).ReleaseTitle)`; `len(matches) <= 1` -> `[gameName]`; ordena (0 conta como
  1, empate pelo nome). O `gameName` so entra no resultado se estiver no catalogo (igualdade exata).
- `interfaces/http/handlers.go::enqueueCompanions` — pula so `cGame == primaryGame` e o que ja esta no
  `JobQueue`; cada outro nome vira job. `handleBrowseReleases` chama `FindCompanionDiscs(names[0], names)` (task 2).
- `release_completeness_test.go::TestBrowseReleasesGroupsTheSameDiscsTheQueueEnqueues` — catalogo SEM dump
  repetido; nao muda com esta task.
- `discTagPattern` casa o grupo inteiro com parenteses/colchetes (`(Disc 1)`, `[DVD1]`, `(Disc 1 of 2)`).

Decisoes:
- Dedup so entre `DiscNumber > 0`; linhas 0 intocadas. O disco do primario fica com o `gameName` quando ele esta
  entre os candidatos; se o `gameName` nao esta no catalogo, o numero dele e escolhido pela mesma regra de
  semelhanca (sem catalogo repetido a saida continua identica a de hoje).
- Regra de semelhanca = a da task (grupos `()`/`[]` em minusculas; no grupo de `discTagPattern` digito -> `#`;
  pontos = |inter| - |so no candidato|; empate -> menor nome). Conferida a mao nos 9 casos da tabela.
- `len <= 1` continua avaliado depois do dedup (devolve `[gameName]`).

2026-12-15, marco 2 — implementado (commit 49ebe1ae), validado (secao `## Validacao`). Falta so o
`entregar --bug TASK-0048` (abre a revisao xhigh). Retomada por reprovacao da revisao: ler `## Revisao (rodada N)`,
corrigir em `compat.go::FindCompanionDiscs`/`prefersDump`/`dumpSimilarity`/`dumpGroups`, repetir a `## Validacao`.

## Correcao (pipeline 20261215-1901, rodada 1)

- `src/server/models/compat.go::FindCompanionDiscs` — depois de juntar as linhas do lancamento, guarda UM nome por
  `DiscNumber > 0` (mapa numero -> indice) antes da ordenacao, que nao mudou; linhas `DiscNumber == 0` passam
  direto. Comentario da funcao cita `[[multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21]]`.
- Helpers privados novos no mesmo arquivo: `prefersDump` (gameName vence o proprio disco; depois maior
  `dumpSimilarity`; empate -> menor nome), `dumpSimilarity` (|inter| - |so no candidato|), `dumpGroups` (grupos
  `()`/`[]` minusculos; no grupo que `discTagPattern` casa, digito -> `#`) e `nameGroupPattern`. `ExtractDiscInfo`,
  `discTagPattern`, `discSubtitlePattern` intocados.
- `src/server/models/compat_test.go::TestFindCompanionDiscsKeepsOneDumpPerDisc` — catalogo com todos os dumps dos 4
  lancamentos (nomes exatos dos caches `src/server/cache/*.json`) + controles (GTA V World, COD AW sem numero,
  ME3 Italy `(Rev 1)` que e outro lancamento, Halo 3); 15 primarios; cada um rodado com o catalogo na ordem e
  invertido (a escolha nao depende da ordem do catalogo).
- `CHANGELOG.md` `[Unreleased]` / `### Fixed`.
- Plano de teste: sem ajuste. A consistencia tela x fila com dump repetido (`handleBrowseReleases` usa `names[0]`)
  e da TASK-0049.

## Validacao

Todos em `src/server` da lane, sobre o commit 49ebe1ae.

- `go test -count=1 ./models/ ./interfaces/http/` -> `ok godsend/models`, `ok godsend/interfaces/http` (inclui
  `TestFindCompanionDiscsKeepsOneDumpPerDisc` com os 4 lancamentos reais e os controles, e
  `TestBrowseReleasesGroupsTheSameDiscsTheQueueEnqueues` sem mudanca).
- Mutacao 1 (sem dedup: `matches = kept` -> `_ = kept`) +
  `go test -count=1 -run TestFindCompanionDiscsKeepsOneDumpPerDisc ./models/` -> `FAIL`; ex.:
  `FindCompanionDiscs("Mass Effect 3 (Italy) (En,Ja,Fr,De,Es,It,Pl,Ru) (Disc 1)")` got `[(Disc 1) (Disco 1) (Disc 2)
  (Disco 2)]`, want `[(Disc 1) (Disc 2)]`; Star Ocean devolve os 6 dumps. Arquivo restaurado.
- Mutacao 2 (sem pontuacao: `return sc > sk` -> `return false`, so o menor nome decide) -> `FAIL` (9 linhas de erro:
  a regra de semelhanca tambem e coberta). Arquivo restaurado.
- `go test -count=1 ./...` 1a rodada (em paralelo com o build do helper) -> rc 1: `godsend/app`
  (`TestEnsureWorkingVolumeFallbackWhenUnavailable`, `TestAcquireGameJobTriggersEnsureWorkingVolume`,
  `TestEnsureWorkingVolumeRevertsReadyDir`) e `godsend/infrastructure/torrent`
  (`TestDownloadViaTorrentStallsWhenAria2cOmitsETA`: `stall took too long: 4.13s`). Os 4 isolados
  (`go test -count=1 -run '<os 4>' ./app ./infrastructure/torrent`) passam com o `compat.go` de `origin/main` E com o
  do fix: instabilidade de carga, nao do fix. 2a rodada, sozinha -> **rc 0, 12 pacotes `ok`**, nenhum `FAIL`.
- `python pipeline.py ... build --bug TASK-0048` -> **rc 0** (`build:server` + `tsc` + `renderer:typecheck`).

## Observacoes

- `gofmt` acusa alinhamento no `compat_test.go::TestDiscRolesStillStrippedAlongsideDemoGuard` (mapa ja existente,
  nao tocado aqui); o codigo novo esta formatado.
- `godsend/app` (`scratch_test.go`, testes de volume `Z:` indisponivel) e `infrastructure/torrent` (tempo de stall)
  falharam uma vez sob carga do build concorrente e passaram em seguida; sem cenario reproduzivel.
- O `AGENTS.md` (secao `compat.go`) ainda nao diz que `FindCompanionDiscs` devolve um dump por disco: o arquivo esta
  na reserva da TASK-0049, que mexe no contrato da rota; la cabe a frase.
