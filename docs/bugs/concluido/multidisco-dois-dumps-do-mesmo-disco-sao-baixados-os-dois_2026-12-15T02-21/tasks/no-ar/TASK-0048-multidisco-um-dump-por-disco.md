---
tipo: implementacao
demandas: [multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21]
depende_de: []
integrado_em: 2e4fc370de863a7b7377e11bb42434483d094910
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
- (revisao) `FindCompanionDiscs` com `gameName` fora do catalogo: o disco do primario fica com o dump mais parecido do
  catalogo e o `enqueueCompanions` o enfileira ao lado do primario. Ja era assim na base (que enfileirava todos os
  dumps); sem cenario concreto hoje: os nomes da tela vem dos mesmos caches e as ISOs da pasta Transfer estao no
  `companionCatalog`.

## Revisao (rodada 1)

**Resultado:** aprovada — `FindCompanionDiscs` devolve um dump por disco nos 4 lancamentos reais, com a escolha da
tabela da task, e devolve o mesmo que a base em todo o resto dos catalogos de 7 plataformas; nenhum achado bloqueante.

### Achados
- **menor** `src/server/models/compat_test.go:392` — o caso "The clicked disc is never swapped for the closer-spelled
  one" (Oblivion `(Disque 2)`) nao prova a regra que o comentario cita: o `(Disque 2)` ja vence o proprio disco pela
  pontuacao (2 contra 0 do `(Disc 2)`), entao tirar o ramo "gameName vence o proprio disco" de
  `compat.go:300-305` (`prefersDump`, mutacao M3) deixa o teste inteiro verde. O ramo so decide empate: outra linha
  do mesmo titulo com os MESMOS grupos (difere so em caixa, espaco ou ordem dos grupos, ex.: `X (USA) (Disc 1)` e
  `X (Disc 1) (USA)`), que nao existe nos caches de hoje (sonda com M3 nas 7 plataformas: 0 mudancas). Idem a
  subtracao de `dumpSimilarity` (`compat.go:323`, M6): nao decide nenhum dos 4 lancamentos (o empate vai ao menor nome
  e da a mesma resposta). Sugestao para quem mexer de novo: um caso de empate no teste (primario e um "gemeo" de grupos
  iguais, nas duas ordens do catalogo). Nao reprova: o codigo faz o que a task pede; falta a trava de teste de um ramo
  defensivo sem cenario atual.

### O que rodou
- `go test -count=1 ./models/ ./interfaces/http/` (em `src/server` da lane, HEAD bca3c40c) -> `ok godsend/models`,
  `ok godsend/interfaces/http`; com `-v -run`: `TestFindCompanionDiscs`, `TestFindCompanionDiscsGroupsFrenchDisqueN`,
  `TestFindCompanionDiscsKeepsOneDumpPerDisc`, `TestBrowseReleasesGroupsTheSameDiscsTheQueueEnqueues` PASS.
- Mutacoes numa copia do pacote, fora da worktree (`C:\projects\.pg-xbox360\reports\TASK-0048-revisao\mut\run_mutations.py`,
  saida `mutacoes.txt`), `go test -count=1 -run 'TestFindCompanionDiscs|TestBrowse' ./models/`: M1 sem dedup -> FAIL
  (22 linhas); M2 sem pontuacao -> FAIL (9); M4 empate sem o menor nome -> FAIL (COD Ghosts D2, catalogo invertido);
  M5 sem mascarar digitos -> FAIL (6); M7 dedup tambem das linhas sem numero -> FAIL (COD AW); M3 sem "gameName vence"
  -> PASSA; M6 sem subtracao -> PASSA (achado menor acima). Copia restaurada.
- Sonda base x fix nos catalogos reais (`...\TASK-0048-revisao\probe\main.go`; pacote `models` copiado com
  `git show afb97587:` e `git show HEAD:`; `go run . C:\projects\.pg-xbox360\lanes\wt-3\cache` -> `out-cache-raiz.txt`),
  catalogo na ordem do `companionCatalog` (hf_, IA, Minerva decodificada, sem demos). Sintoma na base:
  `Mass Effect 3 (Italy) ... (Disco 1)` -> 4 nomes distintos para 2 discos (4 jobs), Star Ocean Japan -> 6 nomes para 3
  discos, Oblivion France -> 3 para 2, COD Ghosts Japan -> 4 para 2. Com o fix: 2, 3, 2, 2, e a escolha bate com a
  tabela da task em todos os primarios dos 4 lancamentos (`(Disque 2)` -> `(Disc 1)` + `(Disque 2)`; D1 Jimakuban ->
  D2 sem Fukikaeban; D2 sem Fukikaeban -> D1 Fukikaeban; Star Ocean `(Disc 0N)` x `(Disc N)` cada um na sua familia).
  Sonda com M3 (`go run ./m3main ...` -> `out-m3.txt`): 0 mudancas.
- `python pipeline.py ... build --bug TASK-0048` -> rc 0 (`build-server` x64/ia32 + `tsc` + `renderer:typecheck`;
  log `...\TASK-0048-revisao\build.log`).
- `go test -count=1 ./...` (em `src/server`, sozinho, depois do build) -> rc 0, 12 pacotes `ok`, nenhum `FAIL`
  (log `...\TASK-0048-revisao\gotest-all.log`).

### Regressao conferida
- Fila (`handlers.go::enqueueCompanions`) e completude (`recordReleaseCompleteness`) — a sonda roda cada nome de grupo
  >= 2 como primario em xbox360 (9442 nomes), xbox (5105), digital (28732), dlc (15534), xbla (1481), xblig (5448) e
  games (3601): so os 4 lancamentos mudam de escolha; 336 (xbox360) + 64 (xbox) primarios so deixam de repetir o MESMO
  nome listado por dois provedores (a fila ja os pulava pelo `JobQueue`); em todos: nenhum numero de disco perdido,
  linhas sem numero intactas, primario sempre no resultado, `MissingDiscNumbers` e `DeclaredDiscCount` iguais aos da
  base, resultado igual com o catalogo embaralhado 4 vezes. 0 violacoes.
- `/browse/releases` (`handlers.go::handleBrowseReleases`, `FindCompanionDiscs(names[0], names)`) — mesma sonda: so
  os 4 lancamentos mudam `discs`; a invariante tela == fila (`FindCompanionDiscs(shown[0], catalogo) == shown`, a do
  `release_completeness_test.go`) vale em todos os lancamentos na ordem real dos caches (0 violacoes na base e no fix).
  Ordem desfavoravel (primeiro nome do grupo e um disco 2) e da TASK-0049.
- Tela (`BrowsePage.tsx::groupedGames`, linhas 1656-1704): nome sem membership vira lancamento proprio de 1 disco. Ate
  a TASK-0049/0050 (`depende_de`), o `(Disque 2)` do Oblivion France e o D1 `(Jimakuban)` do COD Ghosts Japan, que o
  catalogo unificado mostra, aparecem como versao avulsa; cada um enfileira o par certo (2 jobs, sem disco dobrado).
  E o objetivo das duas tasks seguintes, nao desta.
- Controles do teste novo (GTA V World, COD AW sem numero, ME3 Italy `(Rev 1)`, Halo 3) e os testes antigos de
  multidisco verdes.
- Concorrencia e bordas: funcao pura; `nameGroupPattern` e `regexp` compilado no pacote (seguro entre as goroutines do
  `enqueueCompanions`); `g[1:len(g)-1]` sempre tem os 2 delimitadores de 1 byte; titulo vazio sai antes (`[gameName]`).
- Base andou (`origin/main` = ec4ebcb0, TASK-0047): `CHANGELOG.md`, `local_resilient_test.go` e docs; nao toca
  `compat.go`/`compat_test.go`. `gofmt -d` sobre o conteudo commitado: `compat.go` limpo; o unico hunk do
  `compat_test.go` ja existe na base. Os 24 nomes do catalogo do teste existem nos caches, menos `Halo 3 (USA)`
  (controle sintetico, o teste antigo ja usa).
