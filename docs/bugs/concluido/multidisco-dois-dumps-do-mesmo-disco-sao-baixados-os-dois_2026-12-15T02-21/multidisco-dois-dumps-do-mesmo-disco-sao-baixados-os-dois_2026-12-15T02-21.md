---
fecha_por: prova
tasks: [TASK-0048, TASK-0049, TASK-0050, TASK-0052]
versao_minima: 2.12.152
---
# Release multidisco com dois dumps do mesmo disco no catalogo enfileira os dois (download dobrado do mesmo disco)

- **Origem:** achado lateral do pipeline em multidisco-release-com-disque-n-frances-nao-agrupa-os-discos_2026-12-14T13-10 (execução 20261215-0214)

Prioridade provisoria: P3 — download e gravacao repetidos (varios GB) do mesmo disco; o jogo nao quebra.

## O que se viu

`models.FindCompanionDiscs` (`src/server/models/compat.go`) junta toda linha do catalogo com o mesmo
`ReleaseTitle` e devolve todas, sem deduplicar por `DiscNumber`. `interfaces/http/handlers.go::enqueueCompanions`
enfileira cada nome diferente do primario (so pula o que ja esta em `JobQueue`, chave = nome). Quando o catalogo
tem dois dumps do mesmo disco com nomes diferentes, os dois sao baixados e gravados.

Simulacao do parser atual (regex de `compat.go` reproduzida em Python sobre `src/server/cache/xbox360.json`,
`minerva_xbox360.json`, `hf_xbox360.json`; 6278 nomes) — grupos com numero de disco repetido hoje:

- `Mass Effect 3 (Italy) (En,Ja,Fr,De,Es,It,Pl,Ru)`: `(Disc 1)`, `(Disco 1)`, `(Disc 2)`, `(Disco 2)`
- `Star Ocean - The Last Hope (Japan)`: `(Disc 01)`/`(Disc 1)`, `(Disc 02)`/`(Disc 2)`, `(Disc 03)`/`(Disc 3)`
- `Call of Duty - Ghosts (Japan)`: `(Disc 1) (Game Disc) (Fukikaeban)` e `(Jimakuban)`; `(Disc 2) (Install Disc)` e `(... ) (Fukikaeban)`

Com o conserto de `multidisco-release-com-disque-n-frances-nao-agrupa-os-discos_2026-12-14T13-10` (que passa a
reconhecer `(Disque N)`), entra mais um: `Elder Scrolls IV, The - Oblivion - Edition Jeu de L'Annee (France)` com
`(Disc 2)` e `(Disque 2)` na Minerva.

Cenario: Cliente escolhe "Mass Effect 3 (Italy) (En,Ja,Fr,De,Es,It,Pl,Ru) (Disc 1)" no catalogo; a fila recebe
tambem "(Disco 1)", "(Disc 2)" e "(Disco 2)" (log `TRIGGER MULTI-DISC: Auto-enqueuing companion disc` tres vezes),
baixa e grava cada disco duas vezes. A tela `/browse/releases` lista os quatro como discos do mesmo lancamento.

Por que nao aqui: o bug de origem e o parse do marcador frances `(Disque N)` no nome (regex de
`ExtractDiscInfo`); este e outra causa (falta de deduplicacao por numero de disco em `FindCompanionDiscs`), com
outro conserto (escolher um dump por disco, com regra de preferencia) que muda o comportamento de lancamentos que
o bug de origem nao toca.

## Planejamento (pipeline 20261215-1901, 2026-12-15)

**Veredito:** corrigir — 3 tasks `implementacao`: (1) `FindCompanionDiscs` passa a devolver UM dump por numero de
disco; (2) `/browse/releases` lista so o dump escolhido e diz quais nomes sao dumps alternativos de cada disco;
(3) a tela de Catalogo para de enfileirar o dump alternativo que ela mesma mostra.
**Complexidade:** alta — multidisco (criterio de `docs/bugs/aberto/README.md`), atravessa backend + UI.
**Severidade:** medio — download e gravacao dobrados (varios GB) do mesmo disco, so em 4 lancamentos do catalogo;
o jogo nao quebra.
**fecha_por:** `prova` — a Aceitacao reproduz pela UI nesta maquina (contagem de jobs na Fila e linhas
`TRIGGER MULTI-DISC` no console do backend); nao ha erro na telemetria, entao sem `casador`.
**Arquivos a alterar (reserva por task, no JSON):**
- `src/server/models/compat.go`, `src/server/models/compat_test.go` — task 1
- `src/server/interfaces/http/handlers.go`, `src/server/interfaces/http/release_completeness_test.go`,
  `docs/api-reference.md`, `AGENTS.md` — task 2
- `src/electron-app/renderer/components/BrowsePage.tsx`, `src/electron-app/infrastructure/browseDiscMembership.ts`
  (novo), `src/electron-app/tests/unit/browseDiscMembership.test.cjs` (novo) — task 3

### Causa raiz (simbolos abertos)

O defeito tem DUAS portas de entrada, e as duas enfileiram o dump repetido:

- `src/server/models/compat.go::FindCompanionDiscs` — junta toda linha do catalogo cujo
  `strings.ToLower(ExtractDiscInfo(g).ReleaseTitle)` e igual ao do primario e ordena por disco (0 conta como 1,
  empate pelo nome). Nao ha deduplicacao por `DiscNumber`: dois nomes do mesmo disco voltam os dois. Sem erro
  possivel (funcao pura); com titulo vazio devolve `[gameName]`.
- `src/server/interfaces/http/handlers.go::enqueueCompanions` — goroutine; `companionCatalog(plat)` (uniao
  hf_ + IA + Minerva decodificada + ISOs da pasta Transfer, sem demos) -> `FindCompanionDiscs(primary, catalog)` ->
  `recordReleaseCompleteness` -> para cada nome != primario e fora do `JobQueue` (chave = NOME), enfileira
  (`TRIGGER MULTI-DISC: Auto-enqueuing companion disc '%s' for '%s'`). Dois nomes do mesmo disco = dois jobs.
- `src/server/interfaces/http/handlers.go::handleBrowseReleases` — agrupa `companionCatalog(platform)` por
  `ExtractReleaseTitle` e chama `FindCompanionDiscs(names[0], names)`: `names[0]` e o primeiro nome do grupo na
  ordem do catalogo, NAO necessariamente o disco 1. Devolve `discs` (nome, numero, subtitulo), `disc_count`,
  `missing_discs`, `warning`. Teste `release_completeness_test.go::TestBrowseReleasesGroupsTheSameDiscsTheQueueEnqueues`
  exige `FindCompanionDiscs(shown[0], catalog) == shown`.
- `src/electron-app/renderer/components/BrowsePage.tsx::loadDiscMembership` — mapeia CADA `disc.name` da resposta
  para o lancamento. `groupedGames` (useMemo) percorre os nomes do catalogo MOSTRADO (`/browse` unificado) e empurra
  em `rel.discs` todo nome com membership daquele lancamento. `QueueDialog::discsToQueue` = `rel.discs.map(rawName)`
  e `ipc/browseHandlers.ts` (`browse:queue-game`) faz `/register` + `/trigger` para CADA nome. Ou seja: se a tela
  mostra os dois dumps do mesmo disco, ELA MESMA enfileira os dois, alem do que o `enqueueCompanions` acrescenta.
- `handlers.go` (`/browse` unificado, `source == "unified"`) — dedup por
  `cacheService.NormalizeTitleForMatching(g) + ":disc%d"`; `disc`/`disk` sao tokens de metadado
  (`services/cache/matching.go::metadataTitleTokens`), `disco`/`disque`/`install`/`fukikaeban` NAO sao. Por isso
  `(Disque 2)` e `(Disc 2) (Install Disc) (Fukikaeban)` ganham chave propria e aparecem na tela ao lado do outro
  dump, enquanto `(Disc N)` do Mass Effect 3 (Italy) divide a chave com as outras regioes e some.
- `MissingDiscNumbers` / `DeclaredDiscCount` — usam conjunto de numeros e maximo de `of N`: nao sao afetados pelo
  dump repetido (nao contam dobrado).
- A UI manda `source=unified` (Catalogo Online) ou `local` (Biblioteca Local): `BrowsePage.tsx::SOURCES`. No
  unified o companheiro vai a `ProcessGameWithFallback` (todos os provedores pelo nome), entao qualquer dump
  escolhido e baixavel.

### Provas (comando literal -> resultado)

- `python -I C:\Users\luist\.claude\jobs\5c0b7968\tmp\sim_dups.py .` (em `src/server`; porta Python de
  `ExtractDiscInfo`, com o `(Disque N)` ja integrado, sobre os 3 caches) -> **4 lancamentos** com numero de disco
  repetido (>0):
  - `Call of Duty - Ghosts (Japan)`: D1 `(Game Disc) (Fukikaeban)` [ia, minerva] e `(Game Disc) (Jimakuban)`
    [ia, minerva]; D2 `(Install Disc)` [ia, minerva] e `(Install Disc) (Fukikaeban)` [minerva];
  - `Elder Scrolls IV, The - Oblivion - Edition Jeu de L'Annee (France)`: D1 `(Disc 1)`; D2 `(Disc 2)` [ia, minerva]
    e `(Disque 2)` [minerva];
  - `Mass Effect 3 (Italy) (En,Ja,Fr,De,Es,It,Pl,Ru)`: `(Disc 1)`/`(Disc 2)` [minerva] e `(Disco 1)`/`(Disco 2)`
    [ia, minerva];
  - `Star Ocean - The Last Hope (Japan)`: `(Disc 01..03)` [minerva] e `(Disc 1..3)` [ia, minerva].
- `python -I ...\sim_unified.py . ...\tmp` (chave do `/browse` unificado, prioridade hf, ia, minerva) -> a tela
  MOSTRA: Oblivion France `(Disc 1)`, `(Disc 2)` e `(Disque 2)` (3 discos na tela, 3 `/trigger`); COD Ghosts
  Japan `Fukikaeban D1`, `Jimakuban D1` e `D2 (Install Disc) (Fukikaeban)` (o D2 sem Fukikaeban divide a chave com o
  USA); Mass Effect 3 Italy so `(Disco 1)` e `(Disco 2)` (a tela diz 2 discos, mas o `enqueueCompanions` acrescenta
  `(Disc 1)` e `(Disc 2)` -> 4 jobs); Star Ocean Japan divide a chave com USA/Europe.

### Hipoteses descartadas (e por que)

- **So o backend (`FindCompanionDiscs`) basta** — nao: a tela enfileira cada nome de `rel.discs`
  (`browse:queue-game`), e no Oblivion France / COD Ghosts Japan os dois dumps estao no catalogo mostrado. Por isso
  a task 3.
- **Deduplicar na tela pela ordem do catalogo** (primeiro nome de cada disco) — nao: a escolha tem de ser a mesma
  do `/trigger`, senao a tela enfileira X e o `enqueueCompanions` enfileira Y do mesmo disco. A escolha fica so no
  backend e a tela le o que ele marcou.
- **Escolha que depende so do catalogo (ignorando o primario)** — nao: o cliente que clicou num dump tem de receber
  aquele dump; e o `(Jimakuban)` e o `(Fukikaeban)` sao versoes diferentes (legendado x dublado). A regra e
  relativa ao primario; a consistencia tela x fila vem de o `/browse/releases` usar como primario o primeiro disco
  ja escolhido (o mesmo nome que a tela dispara primeiro).
- **Deduplicar tambem as linhas sem numero de disco (`DiscNumber == 0`)** — nao: `(Install Disc)` e `(Game Disc)`
  do COD Advanced Warfare sao discos DIFERENTES sem numero; o teste
  `TestBrowseReleasesGroupsTheSameDiscsTheQueueEnqueues` (Dragon's Dogma, 3 linhas) fixa esse comportamento. Fora
  do escopo.
- **Preferir o dump que existe na pasta Transfer** — nao entra: `FindCompanionDiscs` e pura e o caso (ISO local de
  um dump e o outro nome no catalogo) nao tem cenario concreto; a regra de grafia ja escolhe a mesma familia do
  primario.

### Tarefas

- [ ] `multidisco-um-dump-por-disco` (implementacao) — `src/server/models/compat.go::FindCompanionDiscs`: um nome
  por `DiscNumber > 0`; o primario fica com o disco dele; para os outros discos, o dump mais parecido com o primario
  (regra no rascunho); linhas sem numero intocadas. Prova: `compat_test.go` com os 4 lancamentos reais.
- [ ] `browse-releases-marca-dump-alternativo` (implementacao, depende da anterior) —
  `handlers.go::handleBrowseReleases`: primario canonico = primeiro membro escolhido; cada `disc` ganha
  `alternates` (os nomes do grupo que a escolha deixou de fora, do mesmo numero). Prova:
  `release_completeness_test.go` (tela == fila com dump repetido; `alternates` preenchido).
- [ ] `tela-nao-enfileira-dump-alternativo` (implementacao, depende da anterior) — `BrowsePage.tsx` +
  `infrastructure/browseDiscMembership.ts`: o alternativo cuja escolha esta no catalogo mostrado fica no lancamento
  (nao vira "versao" solta) mas sai de `rel.discs` (nao e enfileirado nem contado). Prova:
  `tests/unit/browseDiscMembership.test.cjs`.

Sem `ampliacao`: as tres tasks sao o proprio bug (duas portas de entrada do mesmo sintoma).

### Plano de teste

- **Offline (sem slot):** `go test -count=1 ./models/ ./interfaces/http/` (tasks 1-2) e
  `npm --prefix src/electron-app run test:safety` (task 3); mutacao: tirar o dedup faz os testes novos falharem.
- **T2 reproducao como o usuario (E2E, no slot):** app da lane (`npm start`), Catalogo Online (unified),
  plataforma Xbox 360. Buscar "Mass Effect 3" -> escolher a versao `Mass Effect 3 (Italy) (En,Ja,Fr,De,Es,It,Pl,Ru)`
  -> destino pasta local -> Baixar. Sinal: a tela Fila mostra os jobs do lancamento (complemento: `GET /queue` e
  `GET /status` do backend da lane); o console do backend na Home mostra as linhas `TRIGGER MULTI-DISC:
  Auto-enqueuing companion disc`. Repetir com `Elder Scrolls IV ... Edition Jeu de L'Annee (France)` (o dialogo de
  versoes mostra "N Discos incluidos"). Remover os jobs pela Fila (ou `/queue/remove`) logo que aparecerem (nao
  baixar GBs).
- **Controle positivo (`deploy --at-base`):** na base, Mass Effect 3 Italy gera 4 jobs (`(Disco 1)`, `(Disco 2)`,
  `(Disc 1)`, `(Disc 2)`) e 2 linhas `TRIGGER MULTI-DISC` com `(Disc N)`; Oblivion France mostra "3 Discos
  incluidos" e gera 3 jobs (`(Disc 1)`, `(Disc 2)`, `(Disque 2)`). Com o fix: 2 jobs em cada, "2 Discos incluidos".
- **T3 regressao direcionada:** GTA V `(Disc 1) (Install)` + `(Disc 2) (Play)` continua 2 discos; COD Advanced
  Warfare `(Install Disc)` + `(Game Disc)` (sem numero) continua 2; Alien Isolation (USA) `(Disc 2)` sozinho
  continua com o aviso "falta o disco 1"; `go test -count=1 ./...` em `src/server` e `test:safety` sem `fail` novo.

### Sessoes seguintes

- task 1: dev effort high, ultrathink sim — regra de escolha com varios casos reais e invariantes de multidisco.
- task 2: dev effort high, ultrathink sim — consistencia tela x fila (primario canonico) e contrato da rota.
- task 3: dev effort medium, ultrathink nao — helper puro + um `continue` no agrupamento.
- Aceitacao (lote): roteiro no `## Roteiro E2E`.

### Observacoes

- `DeclaredDiscCount(companions)` le o `of N` so dos dumps escolhidos: se um dia o `of N` estiver so no dump
  descartado, a contagem declarada some. Nenhum dos 4 casos atuais tem `of N`; sem cenario concreto, nao entra.

## Roteiro E2E

Base de comparacao (controle positivo): `deploy --at-base` e `npm start` na pasta que ele imprime; depois `npm start` na lane da Aceitacao.

**Estado de partida:** app em modo dev, Configuracoes com a prioridade de provedores padrao (huggingface, ia, minerva), Fila vazia, destino = uma pasta local vazia da maquina (o bug nao depende de FAT32/USB). Catalogo Online (unified), plataforma Xbox 360, catalogo carregado.

**Caminho do usuario (T2):**
1. Catalogo -> buscar `Mass Effect 3` -> clicar no jogo -> no dialogo de versoes escolher `Mass Effect 3 (Italy) (En,Ja,Fr,De,Es,It,Pl,Ru)` -> destino pasta local -> Baixar.
2. Abrir a Fila e contar os jobs do lancamento; ler no console do backend (Home) as linhas `TRIGGER MULTI-DISC: Auto-enqueuing companion disc`. Complemento: `GET /queue` do backend da lane.
3. Remover os jobs pela Fila (ou `/queue/remove`) assim que aparecerem: nao baixar GBs.
4. Repetir com `Elder Scrolls IV, The - Oblivion - Edition Jeu de L'Annee (France)`: antes de baixar, anotar o selo do dialogo de versoes ("N Discos incluidos") e a lista de discos do dialogo de fila; baixar, contar os jobs, remover.

**Sinal do sintoma (na base, sem o fix):** Mass Effect 3 Italy gera 4 jobs (`(Disco 1)`, `(Disco 2)`, `(Disc 1)`, `(Disc 2)`) e linhas `TRIGGER MULTI-DISC` para `(Disc 1)`/`(Disc 2)`; Oblivion France mostra "3 Discos incluidos", lista `(Disc 1)`, `(Disc 2)` e `(Disque 2)` e gera 3 jobs.

**Com o fix (lane):** Mass Effect 3 Italy = 2 jobs, ambos `(Disco N)` (a familia do disco clicado), nenhuma linha `TRIGGER MULTI-DISC` para `(Disc N)`; Oblivion France = "2 Discos incluidos", dialogo com `(Disc 1)` e `(Disc 2)`, 2 jobs; o `(Disque 2)` nao aparece como versao avulsa no dialogo de versoes.

**Regressao direcionada (T3):**
- `Grand Theft Auto V` (versao com `(Disc 1) (Install)` + `(Disc 2) (Play)`): continua "2 Discos incluidos" e 2 jobs.
- `Call of Duty - Advanced Warfare (USA, Europe)` (`(Install Disc)` + `(Game Disc)`, sem numero): continua 2 discos.
- `Alien - Isolation (USA)` `(Disc 2)` sozinho: continua o aviso "Incompleto - falta o disco 1".
- `go test -count=1 ./...` em `src/server` e `npm --prefix src/electron-app run test:safety`: sem `fail` novo.
- T4: logs do app dev e console do backend sem erro novo atribuivel ao fix.

## Concluída pela prova em 2026-12-16

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.152 (tag `publicado/2.12.152`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Sem `casador`: nada a reabre sozinha; um erro novo vira bug novo na triagem.
