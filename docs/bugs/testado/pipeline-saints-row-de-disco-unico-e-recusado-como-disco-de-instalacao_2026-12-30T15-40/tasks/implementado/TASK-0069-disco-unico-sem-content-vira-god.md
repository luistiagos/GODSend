---
tipo: implementacao
demandas: [pipeline-saints-row-de-disco-unico-e-recusado-como-disco-de-instalacao_2026-12-30T15-40]
depende_de: []
integrado_em: 29f47bf0539185e53f4b07ab90a91f930369aa70
---
# Disco de edicao de um disco so, sem content/, sai GOD em vez de "disco de instalacao sem o conteudo"

Demanda: [[pipeline-saints-row-de-disco-unico-e-recusado-como-disco-de-instalacao_2026-12-30T15-40]] (leia a secao
"Planejamento" do doc: as medicoes do catalogo que justificam a regra estao la).

## Objetivo

`Saints Row - The Third (USA, Europe)` (TitleID `5451086D`, XEX disco 1) e
`Saints Row IV - Ultra Super Ultimate Deluxe Edition (Japan)` (`4B4D07F6`, disco 1: a mensagem do erro 16045 traz
`TitleID=4B4D07F6 disco=1`) baixam inteiros e falham com
`disco de instalacao sem o conteudo que a tabela de compatibilidade espera`, porque a linha da tabela
(`compat.go:50-51`) descreve o Disco 1 de OUTRA edicao (Full Package / National Treasure) com o mesmo TitleID. Com a
correcao, o disco sai `god`.

## O que mudar

`src/server/services/pipeline/disc_layout.go::resolveISOInstallType`, SO o ramo de falha cedo (hoje l. 61-77:
`resolved == "content" && !layout.HasInstallableContent` e `utils.ProbeISOContentSource` devolveu erro). Hoje ele so
sai `god` pela regra do MGSV (nome com disco diferente do XEX). Acrescentar a segunda saida `god`:

- `execErr == nil` (o disco tem executavel valido), **e**
- o nome nao traz numero de disco (`models.ExtractDiscInfo(gameName).DiscNumber == 0`), **e**
- o nome nao traz papel de disco (`ExtractDiscInfo(gameName).Subtitle == ""`), **e**
- o nome nao traz palavra de disco de instalacao em lugar nenhum: regex de pacote em `disc_layout.go`, palavras
  inteiras, sem caixa: `install`, `installer`, `installation`, `content`, `bonus`, `dlc`, `add-on`/`addon`,
  `expansion`, `extension`
  (ex.: `(?i)\b(?:install(?:er|ation)?|content|bonus|dlc|add-?on|expansion|extension)\b`).

O `Subtitle` sozinho nao basta: o catalogo tem disco de instalacao com o papel FORA dos parenteses
("BioShock Infinite - The Complete Edition - Bonus Content Disc (USA)", `{5454085D, 2}` e `content` na tabela;
"Borderlands 2 - Add-On Installation Disc (USA)"). Nome sem numero e sem papel = edicao de um disco so no catalogo.

`expansion`/`extension` (correcao da revisao do plano, rodada 1): os discos de DLC do Fallout 3 (`{425307D5, 2}` e
`content` na tabela) em ingles, `Fallout 3 - Game Add-On Pack - ... (USA, Europe)`, ja caem em `add-on`, mas os mesmos
discos em frances e espanhol, `Fallout 3 - Extension de Jeu - ... (France)` e
`Fallout 3 - Pack de Expansion del Juego - ... (Spain)` (`minerva_xbox360.json`), passavam pela regex sem essas duas
palavras (medido com o `models.ExtractDiscInfo` real: numero 0, `Subtitle` vazio).

Na saida nova, `s.App.Logf("DISC LAYOUT [%s]: TitleID=%08X disco=%d pela tabela, nome sem numero nem papel de disco, a ISO nao tem content/ -> god", ...)`
(texto livre, mas distinto do log do MGSV). Comentario cita `[[pipeline-saints-row-de-disco-unico-e-recusado-como-disco-de-instalacao_2026-12-30T15-40]]`.
Fora desse ramo nada muda: disco com `content/` de verdade (`layout.HasInstallableContent` ou a sonda acha a arvore)
continua `content`; a mensagem de erro continua a mesma quando a regra nao se aplica.

**Nao** mexer em `compat.go` (a linha vale para a Full Package, que traz "(Disc 1) (DLC Installer)" no nome e continua
erro) nem no `handleDiscInfo` (dica pre-download).

`docs/reference/multi-disc-compatibility.md`, secao "Playable continuation and special cases": um item dizendo que
Saints Row The Third e Saints Row IV tem edicao de um disco com o mesmo TitleID do Disco 1 de instalacao; sem
`content/`, com executavel e com nome sem numero nem papel de disco, a ISO decide: GOD
(`disc_layout.go::resolveISOInstallType`).

`CHANGELOG.md` `[Unreleased]` / `### Fixed` (regra do manual; nao sobe versao).

## Teste que prova (`src/server/services/pipeline/disc_layout_test.go`)

Reaproveitar `writeTestDirEntries`/`writeTestXEX2`/`testISODirEntry` (mesmo modelo de `buildMGSVPlayDiscISO`).

1. Fixture nova com a raiz medida na telemetria 17947: `cache/` (dir), `AvatarAssetPack`, `$SystemUpdate/` (dir),
   `AvatarAwards`, `nxeart`, `default.xex` (XEX2 com TitleID parametrizado, disco 1), `videos/` (dir); sem `content/`.
   O disc count do XEX real nao foi medido: rode o caso com count 1 e com count 2 (a regra nao depende dele).
2. **Vermelho antes do fix, verde depois:** `Saints Row - The Third (USA, Europe)` com `5451086D` -> `god`, sem erro;
   `Saints Row IV - Ultra Super Ultimate Deluxe Edition (Japan)` com `4B4D07F6` -> `god`.
3. **Continua erro** (mesma fixture ou variante): `Saints Row - The Third - The Full Package (USA, Europe) (Disc 1) (DLC Installer)`
   (`5451086D`, disco 1: numero no nome = disco do XEX); `Dragon's Dogma - Dark Arisen (World) (Install Disc)` com XEX
   `43430814` disco 2 (papel entre parenteses, sem numero); `BioShock Infinite - The Complete Edition - Bonus Content Disc (USA)`
   com XEX `5454085D` disco 2 (papel fora dos parenteses); `Fallout 3 - Extension de Jeu - Broken Steel et Point Lookout (France)`
   com XEX `425307D5` disco 2 (palavra `extension`, sem numero nem `Subtitle`). O erro traz
   `disco de instalacao sem o conteudo` e o TitleID.
4. **Mudanca deliberada de um teste existente:** `TestResolveISOInstallTypeMGSVWithoutConflictingNameDiscStillFailsEarly`
   espera erro tambem para o nome nu `Metal Gear Solid V The Phantom Pain` sobre a ISO do disco JOGAVEL do MGSV. Com a
   regra nova esse nome sai `god` (e o disco e jogavel: o resultado certo). Tire esse nome do teste de erro e ponha-o
   num caso `god`; o `(Disc 1)` continua no teste de erro. Diga isso na mensagem de commit.
5. Continuam verdes sem mudanca: GTA V Disco 1 `(Disc 1) (Install)` sem arvore (erro) e com arvore (`content`),
   MGSV `(Disc 2)` (`god`), AC4 Disc 2 (`xex`), Batman content sem `default.xex`, ISO corrompida.

Mutacoes que os testes devem pegar: tirar a checagem de palavra de instalacao -> o caso BioShock Infinite vira `god`
e reprova; tirar `expansion|extension` da regex -> o caso Fallout 3 (France) vira `god` e reprova; tirar a checagem de
numero -> o caso MGSV `(Disc 1)` do teste existente (item 4: numero 1, `Subtitle` vazio, nenhuma palavra de
instalacao) vira `god` e reprova. O Full Package NAO pega essa mutacao: sem a checagem de numero ele continua barrado
pelo `Subtitle` (`DLC Installer`) e pela palavra (`dlc`/`installer`); ele fica como caso de erro, nao como prova da
checagem de numero.

## Plano de teste da task (modo lote: o dev valida sozinho)

- `go test -count=1 ./services/pipeline ./models ./utils` e depois `./...` em `src/server` (via o que o roteiro do dev
  permite), sem `fail`; o caso 2 falhando contra o codigo de antes do fix (rode-o antes de editar o `disc_layout.go`).
- `npm --prefix src/electron-app run test:safety` nao e afetado (so Go), mas roda na regressao da Aceitacao.
- E2E: so na Aceitacao (roteiro no doc da demanda).

## Correcao (pipeline 20270101-2216, rodada 1)

- `src/server/services/pipeline/disc_layout.go::resolveISOInstallType`, ramo de falha cedo: o `if` unico virou um
  `switch` com as mesmas saidas de antes (sem executavel -> erro; regra do MGSV, condicao identica negada -> `god` com o
  log de sempre) e a saida nova `case isSingleDiscEditionName(gameName)` -> `god` com o log
  `DISC LAYOUT [...]: TitleID=%08X disco=%d pela tabela, nome sem numero nem papel de disco, a ISO nao tem content/ -> god`;
  o resto cai no `default`, com a mesma mensagem de erro de hoje. Fora do ramo nada mudou.
- `disc_layout.go::isSingleDiscEditionName` (novo): `ExtractDiscInfo(name).DiscNumber == 0`, `Subtitle == ""` e
  `!installDiscWordPattern.MatchString(name)`; `installDiscWordPattern` =
  `(?i)\b(?:install(?:er|ation)?|content|bonus|dlc|add-?on|expansion|extension)\b` (a regex do plano corrigido).
- `disc_layout_test.go`: fixture `buildSaintsRowSingleDiscISO(t, titleID, disc, discCount)` com a raiz medida
  (cache/, AvatarAssetPack, $SystemUpdate/, AvatarAwards, nxeart, default.xex, videos/; sem content/);
  `TestResolveISOInstallTypeSingleDiscEditionWithoutContentGoesGOD` (SR3 `5451086D` e SR IV Japan `4B4D07F6`, count 1 e 2
  -> god); `TestResolveISOInstallTypeInstallDiscNamesWithoutContentStillFailEarly` (Full Package, Dragon's Dogma,
  BioShock Infinite, Fallout 3 FR -> erro com `disco de instalacao sem o conteudo`, o TitleID e a raiz).
  **Mudanca deliberada de teste existente:** o nome nu `Metal Gear Solid V The Phantom Pain` saiu de
  `TestResolveISOInstallTypeMGSVWithoutConflictingNameDiscStillFailsEarly` (fica so o `(Disc 1)`) e foi para
  `TestResolveISOInstallTypeMGSVPlayDiscWithBareNameGoesGOD` (a ISO e o disco jogavel: `god` e o certo).
- `docs/reference/multi-disc-compatibility.md`, "Playable continuation and special cases": item do Saints Row.
- `CHANGELOG.md` `[Unreleased]` / `### Fixed` (sem subir versao, regra do manual).
- Plano de teste: sem ajuste.

## Estado

- 2027-01-01 (dev, execucao 20270101-2216). Simbolos abertos: `disc_layout.go::resolveISOInstallType` (l. 14-87,
  ramo de falha cedo l. 61-77 como o plano diz), `models/compat.go::ExtractDiscInfo` (l. 127-188: `DiscNumber` 1-20 por
  `discTagPattern`/`discTrailingPattern`; `Subtitle` so de grupo entre parenteses/colchetes), `DiscNumberFromName`
  (= `ExtractDiscInfo(...).DiscNumber`), `DiscCompat`, `utils/iso2god.go::ProbeISOContentSource` (erro
  `no content/ dir in ISO; raiz da ISO: ...`), e os helpers de teste `writeTestDirEntries`/`writeTestXEX2`.
- Testes escritos ANTES do fix (`disc_layout_test.go`): `buildSaintsRowSingleDiscISO` (raiz da telemetria 17947),
  `TestResolveISOInstallTypeSingleDiscEditionWithoutContentGoesGOD`, `...InstallDiscNamesWithoutContentStillFailEarly`,
  `...MGSVPlayDiscWithBareNameGoesGOD` (o nome nu saiu do teste de erro do MGSV). Contra o codigo de antes:
  `go test -count=1 ./services/pipeline -run 'SingleDiscEdition|BareName' -v` -> FAIL nos 4 casos Saints Row (SR3 e
  SR IV, count 1 e 2) e no MGSV nu, com `disco de instalacao sem o conteudo ... (TitleID=5451086D disco=1) ... raiz da
  ISO: cache/, AvatarAssetPack (4 B), $SystemUpdate/, AvatarAwards (4 B), nxeart (4 B), default.xex (512 B), videos/`;
  os 4 casos de erro (Full Package, Dragon's Dogma, BioShock, Fallout 3 FR) ja PASS (erro de hoje).
- Fix commitado (`87cb67f3`), validacao abaixo toda verde. Proximo passo: `entregar --bug TASK-0069` (abre a revisao).

## Validacao

Todos os comandos em `src/server` da lane, 2027-01-01.

- Vermelho antes do fix (testes ja escritos, `disc_layout.go` original):
  `go test -count=1 ./services/pipeline -run 'SingleDiscEdition|BareName' -v` -> FAIL em
  `TestResolveISOInstallTypeSingleDiscEditionWithoutContentGoesGOD` (4 de 4: SR3 USA/Europe `5451086D` e SR IV Japan
  `4B4D07F6`, count 1 e 2, todos `disco de instalacao sem o conteudo ... disco=1`) e em
  `TestResolveISOInstallTypeMGSVPlayDiscWithBareNameGoesGOD`.
- Verde depois: `go test -count=1 ./services/pipeline -run 'ResolveISOInstallType' -v` -> 13 PASS (entre eles GTA V
  `(Disc 1) (Install)` sem arvore erro e com arvore `content`, MGSV `(Disc 2)` god, MGSV `(Disc 1)` erro, AC4 Disc 2 xex,
  Batman content sem `default.xex`, ISO corrompida; Full Package, Dragon's Dogma, BioShock Infinite e Fallout 3 FR erro).
- Mutacoes (cada uma aplicada com `sed` sobre o `disc_layout.go` corrigido, rodando `-run 'ResolveISOInstallType'`, e
  o arquivo restaurado da copia, `cmp` igual):
  - sem `&& !installDiscWordPattern.MatchString(name)` -> FAIL `...InstallDiscNamesWithoutContentStillFailEarly`:
    `BioShock Infinite - The Complete Edition - Bonus Content Disc (USA): esperava falha cedo, veio "god"`;
  - regex sem `|expansion|extension` -> FAIL no mesmo teste:
    `Fallout 3 - Extension de Jeu - Broken Steel et Point Lookout (France): esperava falha cedo, veio "god"`;
  - sem `disc.DiscNumber == 0 &&` -> FAIL `...MGSVWithoutConflictingNameDiscStillFailsEarly`:
    `Metal Gear Solid V - The Phantom Pain (...) (Disc 1): esperava falha cedo, veio "god"`.
- `go test -count=1 ./services/pipeline ./models ./utils` -> 3 `ok`, rc 0.
- `go test -count=1 ./...` -> 15 pacotes `ok` (2 sem testes), rc 0.
- `python <helper> build --bug TASK-0069` -> rc 0 (build:server das 3 plataformas, `tsc`, `renderer:typecheck`).
- `gofmt` (sem o CR do checkout): so a linha em branco final do `disc_layout_test.go`, que ja existia antes.

## Observacoes

- `handlers.go::handleDiscInfo` (dica do Catalogo com a ISO local) usa a mesma busca `DiscCompat(TitleID, disco do XEX)`
  e pode mostrar "content" para a edicao comum; o pipeline reclassifica depois do download, entao nao ha falha concreta
  medida. Nao mexer aqui.

## Revisao (rodada 1)

**Resultado:** aprovada — a saida `god` nova so age no ramo que ja falhava com certeza, faz o que a task pede, e as provas
(vermelho na base, as 3 mutacoes pedidas, nomes reais do catalogo) confirmam.

### Achados
- **menor** `src/server/services/pipeline/disc_layout.go:114` — nenhum teste cobre a condicao `disc.Subtitle == ""` de
  `isSingleDiscEditionName`: sem ela, todos os testes do `ResolveISOInstallType` continuam verdes (sonda `mut_nosub`,
  rc 0). Nao ha cenario concreto: medido no catalogo (sonda `probe2`), o que so o `Subtitle` barra sao 17
  (`xbox360.json`), 24 (`minerva_xbox360.json`) e 0 (`games.json`) nomes de disco JOGAVEL (`(Game Disc)`, `(Campaign)`,
  `(Spieldisc)`, `(Disque de Jeu)`, `(Fukikaeban)`, `(Dysk Z Gra)`...), cujo XEX nao casa com nenhuma linha `content`. A
  task nao pediu essa mutacao, e a revisao do plano ja aceitou a checagem sem caso proprio. Nao reprova.
- **menor** `src/server/services/pipeline/disc_layout.go:84` — hipotese sem cenario: no ISO local (`ProcessLocalISO`), o
  `gameName` e o nome do arquivo na pasta Transfer (`local/scanner.go::ScanTransferFolder`, sem a extensao), nao o nome
  do catalogo, e medido com o `ExtractDiscInfo` real (sonda `probe3`) `gta5_disc1` e `GTAV-Disc1` saem com
  `disc=0 sub="" regra=true` (o `discTrailingPattern` exige espaco antes de `disc`). Um disco de instalacao com
  executavel e SEM a arvore `content/`, com um nome desses, sairia GOD em vez do erro. So acontece com dump sem a
  arvore, que a extracao ja recusaria (`utils/iso2god.go::locateXDVDFSContentDir` e a mesma navegacao da sonda e da
  extracao), e GTA V e Alien ainda passam por `requireInstallContent`. Nao reprova.

### O que rodou
- `go test -count=1 ./services/pipeline ./models ./utils` (em `src/server` da lane) -> 3 `ok`, sem `FAIL`.
- `go test -count=1 ./...` (em `src/server`) -> rc 0, 15 pacotes `ok` e 2 sem testes.
- `go test -count=1 ./services/pipeline -run 'ResolveISOInstallType|RootContent|LocalISO' -v` -> 15 PASS, entre eles os 3
  novos e os antigos (GTA V `(Disc 1) (Install)` sem arvore com erro e com arvore `content`; MGSV `(Disc 2)` god;
  MGSV `(Disc 1)` erro; AC4 `[DVD2]` xex; Batman `(Disco 2)` content sem `default.xex`; ISO corrompida; sem executavel).
- Base contra os testes novos, sem tocar na lane: `go test -count=1 -overlay <json> ./services/pipeline -run
  'ResolveISOInstallType'` com o `disc_layout.go` de `git show origin/main:` (`reports\TASK-0069-revisao\overlay\disc_layout_base.*`)
  -> FAIL em `...SingleDiscEditionWithoutContentGoesGOD` (4 de 4: SR3 `5451086D` e SR IV Japan `4B4D07F6`, disco 1 de 1
  e de 2, `disco de instalacao sem o conteudo ... raiz da ISO: cache/, AvatarAssetPack (4 B), $SystemUpdate/, AvatarAwards (4 B),
  nxeart (4 B), default.xex (512 B), videos/`) e em `...MGSVPlayDiscWithBareNameGoesGOD`; os 4 casos de erro passam
  (erro de hoje, como a task diz).
- Mutacoes pelo mesmo `-overlay` (copias em `reports\TASK-0069-revisao\overlay\mut_*.go`; a lane nao foi tocada):
  - `mut_noword` (sem `&& !installDiscWordPattern.MatchString(name)`) -> FAIL:
    `BioShock Infinite - The Complete Edition - Bonus Content Disc (USA): esperava falha cedo, veio "god"`;
  - `mut_noexp` (regex sem `|expansion|extension`) -> FAIL:
    `Fallout 3 - Extension de Jeu - Broken Steel et Point Lookout (France): esperava falha cedo, veio "god"`;
  - `mut_nonum` (sem `disc.DiscNumber == 0 &&`) -> FAIL:
    `Metal Gear Solid V - The Phantom Pain (...) (Disc 1): esperava falha cedo, veio "god"`;
  - `mut_nosub` (sem `&& disc.Subtitle == ""`) -> rc 0 (achado menor acima);
  - `disc_layout_fix` (o arquivo da lane, controle) -> rc 0.
- Sonda `reports\TASK-0069-revisao\probe` (`go run .`, modulo com `replace godsend => <lane>\src\server`, a regra copiada
  literalmente e o `models.ExtractDiscInfo` real) sobre o `cache\` da arvore principal (so leitura): `xbox360.json` 3249
  nomes, 2828 passam; `minerva_xbox360.json` 4369 / 3764; `games.json` 1742 / 1537; `hf_xbox360.json` e `hf_games.json`
  1823 / 1805; `minerva_games.json` 35 / 31 (batem com as contagens da revisao do plano). Dos que passam, os de jogo
  com linha `content` na tabela (fora do HF) sao edicoes comuns ou o disco do jogo (Saints Row The Third / IV / 2,
  BioShock, Fallout 3, Skyrim, Mass Effect, Mafia II, Dishonored...); nenhum disco de instalacao. Os que passam com palavra
  de disco/instalacao em qualquer lingua (157 nomes distintos, fora HF, beta e demo) sao Experience Disc, revistas, Track
  Pack, Triple Pack, Hard Drive Transfer Disc, `Batman - The Telltale Series - Season Pass Disc` etc., de jogos que nao
  tem linha na tabela.
- `python <helper> build --bug TASK-0069` -> rc 0 (`build:server`, `tsc`, `renderer:typecheck`;
  `reports\TASK-0069-revisao\build.out`).
- `gofmt -d` nas copias sem CR de `disc_layout.go` e `disc_layout_test.go` e nas da base -> so a linha em branco final do
  `_test.go`, que a base tambem tem.

### Regressao conferida
- Saidas antigas do ramo de falha cedo — o `switch` e a negacao exata do `if` de antes (`execErr != nil` -> erro; MGSV
  com `nameDisc != 0 && != compatDiscNumber && DiscCompat(...) != "content"` -> god com o log de sempre; `default` -> a
  mesma mensagem de erro). Provado pelos testes de GTA V, MGSV `(Disc 1)`/`(Disc 2)` e pelos 4 casos de erro novos, verdes.
- Alcance da regra — so roda com a tabela dizendo `content`, sem arvore no layout e com `ProbeISOContentSource` falhando;
  aberto `utils/iso2god.go`: a sonda e `ExtractXDVDFSContentToDirWithContext` usam o mesmo `locateXDVDFSContentDir`, entao
  antes esses discos falhavam de qualquer jeito na extracao; disco com `content/` de verdade continua `content`
  (`...KeepsTableContentWhenTheExtractionFindsATree`).
- Chamadores (`git grep resolveISOInstallType`): `pipeline.go:89` (`ProcessLocalISO`), `pipeline.go:395`
  (`processGameEntryWithErr`, IA), `digital.go:216` (`processGenericEntryWithErr`), `minerva.go:155`; todos propagam o
  erro e, com `god`, seguem para a conversao GOD; `requireInstallContentForISO` -> `models.RequiresMandatoryInstallDisc`
  so lista GTA V e Alien: Isolation, entao o GOD do Saints Row nao e barrado. O HF (`huggingface.go::ProcessHuggingFaceGameWithErr`)
  extrai a ISO como XEX e nunca chama `resolveISOInstallType`: os nomes nus do `hf_xbox360.json` nao chegam a regra.
- Fora da reserva — `git diff --stat origin/main...HEAD`: so `disc_layout.go`, `disc_layout_test.go`,
  `multi-disc-compatibility.md`, `CHANGELOG.md` (`[Unreleased]` / `### Fixed`, sem subir versao) e o corpo da task; `compat.go`
  e `handleDiscInfo` intactos, como a task pede. Sem rota, IPC, config ou servico novo (doc-sync: so o doc de referencia).
- Teste existente alterado — o nome nu do MGSV saiu do teste de erro e foi para `...MGSVPlayDiscWithBareNameGoesGOD`, com
  o motivo dito na mensagem do `87cb67f3`, como a task pediu.
