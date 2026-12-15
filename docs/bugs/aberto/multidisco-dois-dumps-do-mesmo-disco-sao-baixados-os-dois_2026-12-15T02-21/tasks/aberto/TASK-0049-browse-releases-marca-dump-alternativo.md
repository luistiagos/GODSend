---
tipo: implementacao
demandas: [multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21]
depende_de: [TASK-0048]
---
# /browse/releases lista o mesmo dump que a fila busca e diz quais nomes sao dumps alternativos de cada disco

Bug: `multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21` (leia a secao Planejamento do doc).
Depende da task `multidisco-um-dump-por-disco` (FindCompanionDiscs ja devolve um dump por disco).

## Objetivo

`src/server/interfaces/http/handlers.go::handleBrowseReleases` agrupa `companionCatalog(platform)` por
`ExtractReleaseTitle` e chama `models.FindCompanionDiscs(names[0], names)`. Com a deduplicacao da task anterior
aparecem dois problemas:

1. **Tela x fila divergem.** `names[0]` e o primeiro nome do grupo na ordem do catalogo, nao o disco 1. A escolha
   do dump e relativa ao primario; a tela dispara `/trigger` para os discos na ordem do disco (o primeiro e o
   disco mais baixo), e o `enqueueCompanions` desse `/trigger` escolhe relativo a ESSE nome. Se `names[0]` for outro
   dump, a tela pode listar X e a fila buscar Y do mesmo disco. Conserto: depois de
   `members := FindCompanionDiscs(names[0], names)`, recalcular com o primeiro membro:
   `members = FindCompanionDiscs(members[0], names)` (o primeiro membro e o disco que a tela dispara primeiro).
   Assim vale `FindCompanionDiscs(shown[0], catalog) == shown`, que o teste existente ja exige.
2. **O dump descartado some do lancamento na tela.** O renderer so sabe que um nome pertence a um lancamento se ele
   estiver em `discs`; o nome descartado viraria uma "versao" solta de um disco no dialogo de versoes. Conserto:
   cada entrada de `discs` ganha `alternates []string` (`json:"alternates,omitempty"`): os nomes do grupo (`names`)
   que NAO estao em `members` e tem o mesmo `DiscNumber > 0` daquele disco. O renderer (task seguinte) usa isso.

`MissingDiscNumbers(names[0], members)` e `DeclaredDiscCount(members)`: troque `names[0]` pelo primario canonico
(`members[0]`) para o mesmo primario em toda a funcao; o resultado nao muda (conjunto de numeros).

## O que tocar

- `src/server/interfaces/http/handlers.go::handleBrowseReleases` — primario canonico + `Alternates` no
  `discEntry`; atualize o comentario da funcao (cite
  `[[multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21]]`).
- `src/server/interfaces/http/release_completeness_test.go` — estender
  `TestBrowseReleasesGroupsTheSameDiscsTheQueueEnqueues` (ou teste novo ao lado) com um lancamento de dumps
  repetidos em ORDEM DE CATALOGO desfavoravel (o primeiro nome do grupo e um disco 2), por exemplo Oblivion France
  `(Disque 2)`, `(Disc 1)`, `(Disc 2)` e Mass Effect 3 Italy com os 4 nomes: (a) a invariante tela == fila
  continua passando; (b) cada lancamento tem um disco por numero; (c) `alternates` do disco 2 do Oblivion =
  `["... (Disque 2)"]`; (d) lancamento sem repeticao nao tem `alternates` no JSON.
- `docs/api-reference.md` — linha do `GET /browse/releases`: cada disco pode trazer `alternates` (outros dumps do
  mesmo disco que a fila NAO busca); `discs` tem um dump por numero de disco.
- `AGENTS.md` — no item do `/browse/releases` (e no de `compat.go`, uma frase): a fila e a tela pegam UM dump por
  disco, o `/browse/releases` escolhe relativo ao primeiro disco escolhido, e `alternates` existe para a tela nao
  soltar o dump descartado como versao avulsa.
- `CHANGELOG.md` `[Unreleased]` / `### Fixed` (fora da reserva).

## Validacao (modo lote: o dev roda sozinho)

- `go test -count=1 ./interfaces/http/ ./models/` em `src/server`: verde.
- Mutacao: tirar o recalculo com `members[0]` -> o caso com ordem desfavoravel FALHA na invariante tela == fila;
  tirar `alternates` -> o caso (c) FALHA.
- `go test -count=1 ./...` sem `FAIL` novo; `build` do helper rc 0.

## Plano de teste da task

Offline acima. Complemento opcional com o app da lane: `GET /browse/releases?platform=xbox360` mostra Oblivion
France com 2 discos e `alternates` no disco 2. O E2E pela UI e da Aceitacao.
