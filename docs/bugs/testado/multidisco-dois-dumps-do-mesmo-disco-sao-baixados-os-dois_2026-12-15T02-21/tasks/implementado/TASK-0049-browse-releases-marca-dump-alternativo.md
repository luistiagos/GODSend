---
tipo: implementacao
demandas: [multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21]
depende_de: [TASK-0048]
integrado_em: 5e408e84e77817ac0c1da439928c4004bf248c51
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

## Estado

2026-12-15 (dev, pipeline 20261215-1901) — implementado e validado (commit do fix `c053e2ba`). Falta so o
`entregar --bug TASK-0049` (abre a revisao xhigh). Retomada por reprovacao: ler `## Revisao (rodada N)`, corrigir em
`src/server/interfaces/http/handlers.go::handleBrowseReleases` e repetir a `## Validacao`.

Analise (antes do codigo):

Simbolos abertos:
- `src/server/models/compat.go::FindCompanionDiscs` (ja com a TASK-0048 na base, `1b3e8979`) — pura; o
  `gameName` fica sempre com o proprio disco (`prefersDump`); linhas `DiscNumber == 0` todas mantidas; ordena por
  disco (0 conta como 1), empate pelo nome; com <= 1 casamento devolve `[gameName]` (nunca vazio).
- `src/server/interfaces/http/handlers.go::handleBrowseReleases` — agrupa por `ExtractReleaseTitle` (minusculo, a
  mesma chave do `FindCompanionDiscs`) e escolhe relativo a `names[0]` (ordem do catalogo).
- `handlers.go::handleTrigger` — CADA `/trigger` chama `enqueueCompanions(<aquele nome>)`, salvo se o nome ja esta
  no `JobQueue` como Queued/Processing/Ready (`RegisterGameJob` grava "Queued" de forma sincrona).
- `ipc/browseHandlers.ts` (`browse:queue-game`) — `/register` + `/trigger` para cada nome de `games`, em ordem.
- `models.MissingDiscNumbers(primary, companions)` — `nil` se o primario nao e multidisco; senao conjunto de
  numeros. `recordReleaseCompleteness` (a fila) usa o nome disparado como primario.

Descobertas:
- **Um recalculo so pode nao bastar.** `FindCompanionDiscs(P)[0]` nem sempre e `P`: com linha sem numero
  (conta como disco 1) o menor nome pode ser outro. Analise de convergencia (U = menor linha sem numero): o
  primeiro membro estabiliza em no maximo 2 recalculos. Caso sintetico que exige o 2o: `Foo (X) (Disco 2)`,
  `(Disco 1)`, `(Disc 1)`, `(Disc Install)`, `(Disc 2)`, `(Disc 2) (Disc Install)` -> `names[0]=Disco 2` da
  `[U, Disco 1, Disco 2]`; `U` da `[Disc 1, U, (Disc 2)(Disc Install)]`; `Disc 1` da `[Disc 1, U, Disc 2]`
  (fixo). Com um recalculo so, `FindCompanionDiscs(shown[0]) != shown`. Decisao: recalcular ATE o primeiro membro
  ser o proprio primario (limite `len(names)`, nunca trava).
- Trocar `names[0]` por `members[0]` em `MissingDiscNumbers`/`ExtractReleaseTitle` pode mudar o resultado quando
  um e numerado e o outro nao (o `IsMultiDisc` do primario decide o `nil`); com `members[0]` a tela bate com o
  `recordReleaseCompleteness` do primeiro `/trigger`, que e o que importa.

Hipoteses descartadas:
- Recalcular uma vez so (o plano): falha no caso sintetico acima; o laco custa o mesmo.

Proximo passo da analise (feito em `c053e2ba`): `handlers.go::handleBrowseReleases` (laco do primario + `Alternates`) e o teste novo
`TestBrowseReleasesKeepsOneDumpPerDiscAndListsTheOthers` em `release_completeness_test.go`.

## Correcao (pipeline 20261215-1901, rodada 1)

- `src/server/interfaces/http/handlers.go::handleBrowseReleases` — depois de `FindCompanionDiscs(names[0], names)`,
  reescolhe relativo a `members[0]` ATE o primeiro membro ser o proprio primario de que o conjunto saiu (laco com
  limite `len(names)`; converge em <= 2 passes). Esse primario (`primary := members[0]`) passa a valer tambem em
  `MissingDiscNumbers` e `ExtractReleaseTitle`. `discEntry` ganha `Alternates []string` (`json:"alternates,omitempty"`):
  os nomes do grupo fora de `members` com o mesmo `DiscNumber > 0`, na ordem do catalogo. Comentario da funcao cita
  `[[multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21]]`.
- Desvio do plano (nota): o plano pedia UM recalculo; um caso com linha sem numero (conta como disco 1 e pode ordenar
  antes do disco 1 escolhido) precisa de dois (ver Analise). O laco cobre os dois sem custo extra.
- `src/server/interfaces/http/release_completeness_test.go::TestBrowseReleasesKeepsOneDumpPerDiscAndListsTheOthers`
  (novo): Oblivion France em ordem desfavoravel (`(Disque 2)` primeiro), Mass Effect 3 Italy com os 4 nomes (`(Disc 2)`
  primeiro), o caso sintetico `Foo (X)` e o controle GTA V. Prova (a) `FindCompanionDiscs(shown[0], catalog) == shown`,
  (b) um disco por numero, (c) `alternates` do disco 2 do Oblivion = `[... (Disque 2)]` e os `(Disco N)` do ME3,
  (d) o JSON do GTA V nao traz a chave `alternates`.
- `docs/api-reference.md` (linha do `GET /browse/releases`), `AGENTS.md` (itens `compat.go` e `/browse/releases`),
  `CHANGELOG.md` `[Unreleased]`/`### Fixed`.

## Validacao

Em `src/server`, commit `c053e2ba`:

- `go test -count=1 ./interfaces/http/ ./models/` -> `ok godsend/interfaces/http 6.232s`, `ok godsend/models 1.351s`.
- Mutacoes (`go test -count=1 -run TestBrowseReleases ./interfaces/http/`, arquivo restaurado depois):
  - sem recalculo (`false &&` no laco) -> FAIL: Oblivion `tela=[(Disc 1) (Disque 2)] fila=[(Disc 1) (Disc 2)]` e
    `Foo (X)`;
  - recalculo unico (`i < 1`) -> FAIL so no `Foo (X)`: `tela=[Disc 1, Disc Install, (Disc 2) (Disc Install)]`
    `fila=[Disc 1, Disc Install, Disc 2]`;
  - sem alternates -> FAIL: `Oblivion disco 2: alternates esperado [... (Disque 2)], obtido []` e o ME3.
  - restaurado -> `ok godsend/interfaces/http 4.535s`.
- `go test -count=1 ./...` 1a rodada (em paralelo com o build do helper) -> `rc=1`, so
  `TestHandleQueueRetry`: `TempDir RemoveAll cleanup: ... pending_queue: The directory is not empty` — a mesma
  intermitencia ja registrada na TASK-0023 (escrita assincrona depois do fim do teste; teste e codigo nao tocados
  aqui). `go test -count=10 -run 'TestHandleQueueRetry$' ./interfaces/http/` -> ok; pacote 3x -> ok 3/3.
  2a rodada de `./...` -> `rc=0`, 12 pacotes `ok`, nenhum FAIL.
- `python pipeline.py build --bug TASK-0049 ...` -> `rc=0` (build:server + tsc + renderer:typecheck).
- Complemento offline (teste descartavel, nao commitado): os 3 caches reais (`cache/hf_xbox360.json`,
  `xbox360.json`, `minerva_xbox360.json`; 9447 nomes no `companionCatalog`) no `handleBrowseReleases` -> 291
  lancamentos; `FindCompanionDiscs(m, catalog)` (sem nomes identicos repetidos) == discos mostrados para TODO disco
  `m` de todo lancamento: 0 divergencias. `alternates` so nos 4 previstos: COD Ghosts (Japan) (mostra Fukikaeban,
  alternates Jimakuban D1 e `(Install Disc)` D2), Oblivion France (`(Disque 2)`), Mass Effect 3 Italy (mostra
  `(Disco N)`, alternates `(Disc N)`), Star Ocean Japan (mostra `(Disc N)`, alternates `(Disc 0N)`).

## Observacoes

- Cada disco que a tela lista recebe o proprio `/trigger`, e cada um chama `enqueueCompanions` relativo a si
  (`handleTrigger`; so pula se o nome ja esta no `JobQueue`). A consistencia tela x fila depende entao de o conjunto
  mostrado ser ponto fixo para TODO membro, nao so o primeiro. Hoje vale nos 291 lancamentos reais (acima); um
  conjunto instavel exige ordem/nomes que o catalogo nao tem (ex.: o Jimakuban D1 do COD Ghosts como primeiro nome
  do grupo). Sem cenario concreto: so anotado.
- `FindCompanionDiscs` devolve o mesmo nome sem numero duas vezes quando ele vem de dois provedores (IA e Minerva);
  inofensivo (a fila deduplica pelo nome e a rota deduplica antes de agrupar).
- (revisao, rodada 1) O caso acima foi medido por permutacao da ordem do grupo (sonda
  `C:\projects\.pg-xbox360\reports\TASK-0049-revisao\probe\zz_review_probe_test.go`, `TestReviewProbePermutations`):
  COD Ghosts (Japan) com o `(Jimakuban)` D1 como primeiro nome mostra `[Jimakuban D1, (Disc 2) (Install Disc)]`, e o
  `/trigger` do D2 escolhe o Fukikaeban D1 (disco 1 duas vezes, se a goroutine do D1 nao enfileirar o D2 antes):
  6 de 24 ordens na lane, 12 de 24 na base. Os tres caches sao gravados com `sort.Strings`
  (`services/cache/ia.go:491`, `minerva.go:289`, `huggingface.go:136`) e o IA tem os dois D1, entao hoje o Fukikaeban
  vem sempre primeiro: sem cenario concreto.

## Revisao (rodada 1)

**Resultado:** aprovada — a rota escolhe relativo ao primeiro disco escolhido, `FindCompanionDiscs(tela[0]) == tela`
vale em qualquer ordem de catalogo, `alternates` cobre todo nome do grupo que ficou de fora e, no catalogo real, a
resposta e identica a da base fora o `alternates`.

### Achados
- **menor** `src/server/interfaces/http/handlers.go:309-312` e `:363-366` (e a mesma frase em `docs/api-reference.md` e
  `AGENTS.md`) — o texto diz que o primeiro disco listado e "o `/trigger` que a tela dispara primeiro", mas
  `BrowsePage.tsx::groupedGames` mantem `disc_number` 0 (`membership?.discNumber ?? 1`, :1666) e ordena por numero
  (:1711): num lancamento com linha sem numero a tela dispara primeiro a linha sem numero. No `Foo (X)` do teste novo
  a tela dispararia `(Disc Install)`, cujo `FindCompanionDiscs` traz `(Disc 2) (Disc Install)` no lugar de
  `(Disc 2)`. Nenhum lancamento real junta disco numerado repetido e linha sem numero (sonda: `renderer-first-div=0`
  nos 291), entao nao ha cenario concreto; vale acertar a frase quando o trecho for tocado de novo. Nao reprova.

### O que rodou
- `go test -count=1 ./interfaces/http/ ./models/` (em `src/server`) -> `ok godsend/interfaces/http 6.436s`,
  `ok godsend/models 1.592s`.
- `go test -count=1 ./...` -> rc 0, 12 pacotes `ok`, nenhum FAIL (a intermitencia do `TestHandleQueueRetry` nao
  apareceu nesta rodada).
- Mutacoes por `go test -count=1 -overlay <json> -run TestBrowseReleases ./interfaces/http/` (copias de `handlers.go`
  em `C:\projects\.pg-xbox360\reports\TASK-0049-revisao\mut\`; worktree intocada):
  - sem recalculo (`false &&` no laco) -> FAIL: Oblivion e `Foo (X)` "a tela e a fila divergem", Oblivion com
    `(Disque 2)` na tela;
  - recalculo unico (`i < 1`) -> FAIL so no `Foo (X)`;
  - sem alternates -> FAIL: Oblivion disco 2 com `alternates` vazio e Mass Effect 3 (Italy);
  - sem mutacao -> `ok`.
- `python pipeline.py --projeto C:/projects/Downloader-XBOX360-XEX-HDD-Games build --bug TASK-0049` -> rc 0
  (godsend x64/ia32, `tsc`, `renderer:typecheck`).
- Sonda `C:\projects\.pg-xbox360\reports\TASK-0049-revisao\probe\zz_review_probe_test.go`, que entra no pacote `http`
  por `-overlay` (base = `git show origin/main:` de `handlers.go` e `release_completeness_test.go` em `...\base\`):
  - `TestReviewProbeRealCatalog` sobre os 3 caches do repo (`src/server/cache/hf_xbox360.json`, `xbox360.json`,
    `minerva_xbox360.json`; 9447 nomes no `companionCatalog`). Lane -> 291 lancamentos;
    `FindCompanionDiscs(m, catalogo)` == tela para TODO disco `m` (nao so o primeiro); o primeiro `/trigger` na ordem
    do renderer == tela; a uniao do que cada `/trigger` enfileira == tela; um dump por numero; `alternates` so em COD
    Ghosts (Japan), Oblivion (France), Mass Effect 3 (Italy) e Star Ocean (Japan); 0 nomes do grupo fora de
    `discs` + `alternates`. Base -> as mesmas 0 divergencias, mas 8 nomes perdidos (`(Disque 2)`, os `(Disc N)` do
    ME3, os `(Disc 0N)` do Star Ocean, o Jimakuban D1 e o `(Install Disc)` D2 do COD), que viravam versao avulsa.
  - Lista por lancamento (titulo, discos, `disc_count`, `missing_discs`, `warning`), base x lane: `diff` vazio nos
    291. A troca de `names[0]` por `members[0]` em `MissingDiscNumbers`/`ExtractReleaseTitle` nao muda nada no
    catalogo real.
  - `TestReviewProbePermutations` (todas as ordens do grupo, plataforma sem varredura da Transfer): lane ->
    `FindCompanionDiscs(tela[0]) == tela` em todas (Oblivion 6, COD 24, ME3 24, Star Ocean 720, Foo 720). Base ->
    Oblivion diverge em 2 de 6 ordens (`(Disque 2)` primeiro: tela `(Disc 1)+(Disque 2)`, fila `(Disc 1)+(Disc 2)`),
    COD 6/24, Foo 480/720. O sintoma 1 da task aparece na base e some na lane.

### Regressao conferida
- `TestBrowseReleasesGroupsTheSameDiscsTheQueueEnqueues` (Dragon's Dogma, COD Advanced Warfare sem numero, GTA V,
  Alien Disc 2 sozinho com aviso): passou nos dois `go test`.
- Aviso de disco faltando e titulo do lancamento: `diff` base x lane vazio no catalogo real (acima).
- Fila (`handleTrigger`, `enqueueCompanions`, `recordReleaseCompleteness`): fora do diff. Como cada disco que a tela
  lista recebe o proprio `/trigger` (`ipc/browseHandlers.ts`, `/register` + `/trigger` em sequencia), a sonda conferiu
  a uniao das escolhas de todos os discos: igual a tela nos 291.
- Renderer e IPC: `browse:get-release-groups` repassa `releases` cru (`ipc/browseHandlers.ts:103-107`) e
  `BrowsePage.tsx::loadDiscMembership` le so `name`/`disc_number`/`subtitle`, entao o campo novo fica ignorado ate a
  TASK-0050; `alternates` sai com `omitempty` (caso (d) do teste); build com `tsc` + `renderer:typecheck` rc 0.
- Laco do primario: por leitura, estabiliza em ate 2 recalculos (disco numerado no topo ja e ponto fixo; linha sem
  numero no topo leva ao disco 1 escolhido, menor que toda linha sem numero). Medido: `first-div=0` nas 1494
  permutacoes. O limite `len(names)` impede trava; grupo de 1 nome ou titulo vazio nao entra no laco.
- Sem `## Correções incidentais` nesta task.
