---
tipo: implementacao
demandas: [multidisco-release-com-disque-n-frances-nao-agrupa-os-discos_2026-12-14T13-10]
depende_de: []
integrado_em: fdc15d32bb27c7077b38455e27294af43ae7cec5
---
# Reconhecer o marcador frances "(Disque N)" como numero de disco em ExtractDiscInfo

Demanda: `docs/bugs/aberto/multidisco-release-com-disque-n-frances-nao-agrupa-os-discos_2026-12-14T13-10/` (leia o
doc, secao `## Planejamento (pipeline 20261215-0214, 2026-12-15)`).

## Objetivo

`models.ExtractDiscInfo("Mass Effect 2 (Canada) (Disque 2)")` deve devolver `DiscNumber 2`, `IsMultiDisc true`,
`ReleaseTitle "Mass Effect 2 (Canada)"`, para que `FindCompanionDiscs` agrupe o par `(Disque 1)`/`(Disque 2)`,
`enqueueCompanions` enfileire o outro disco e `recordReleaseCompleteness`/`handleBrowseReleases` avisem release
incompleta quando so ha um `(Disque N)`.

## O que mudar

`src/server/models/compat.go`, bloco `var (` (L65-69):

- `discTagPattern`: acrescentar `disque` na alternancia `(?:disco|disc|disk|dvd|cd)` -> `(?:disco|disque|disc|disk|dvd|cd)`.
- `discTrailingPattern`: a mesma alternancia, o mesmo acrescimo.
- Atualizar o comentario das duas linhas (citar `(Disque 1)`) e citar `[[multidisco-release-com-disque-n-frances-nao-agrupa-os-discos_2026-12-14T13-10]]`.

Nada mais. Nao mexer em `discSubtitlePattern` (ja tem `disque\s+de\s+jeu`; `(Disque de Jeu)` nao tem numero e
continua subtitulo), nem acrescentar `dysk` (ver "Hipoteses descartadas" no doc: no catalogo atual so criaria um
Disco 1 duplicado), nem `sur` no "of N" (nenhuma linha do catalogo usa).

## Teste que prova (`src/server/models/compat_test.go`)

1. Em `TestExtractDiscInfoAndReleaseTitle` (tabela), casos novos:
   - `Mass Effect 2 (Canada) (Disque 1)` -> rel `Mass Effect 2 (Canada)`, disc 1, multi true, sub "";
   - `Dragon Age - Inquisition (France) (En,Fr,De,Es,It,Pl,Ru) (Disque 2)` -> rel `Dragon Age - Inquisition (France) (En,Fr,De,Es,It,Pl,Ru)`, disc 2, multi true;
   - `Call of Duty - Ghosts (France) (Disc 1) (Disque de Jeu)` -> rel `Call of Duty - Ghosts (France)`, disc 1, sub `Disque de Jeu` (sem regressao do subtitulo);
   - `Call of Duty - Advanced Warfare (France) (Disque de Jeu)` -> disc 0, multi false, rel `Call of Duty - Advanced Warfare (France)` (sem numero nao vira multidisco).
2. Em `TestDiscNumberFromName`: `"Game Disque 3": 3` (ramo trailing).
3. Em `TestFindCompanionDiscs` (ou teste novo ao lado): catalogo com os dois `Mass Effect 2 (Canada) (Disque N)`;
   `FindCompanionDiscs("Mass Effect 2 (Canada) (Disque 2)", catalog)` devolve `[... (Disque 1), ... (Disque 2)]` nessa ordem;
   e `MissingDiscNumbers("Fallout - New Vegas - Ultimate Edition (France) (Disque 2)", []string{"Fallout - New Vegas - Ultimate Edition (France) (Disque 2)"})` devolve `[1]`.
4. Confirmar que o teste 1 FALHA sem a mudanca do regex (rodar antes de editar o `compat.go`).

## Validacao (modo lote)

- `go test -count=1 ./models/ ./interfaces/http/ ./services/cache/` em `src/server`: verde, inclusive
  `TestBrowseReleasesGroupsTheSameDiscsTheQueueEnqueues` e os testes de `release_completeness_test.go`.
- `go test -count=1 ./...` em `src/server` sem `FAIL` novo.
- `build` do helper sai 0.
- CHANGELOG: entrada em `## [Unreleased]` / `### Fixed` (porque, `models/compat.go::discTagPattern`, link do doc). Sem
  subir versao (manual do projeto).

## Plano de teste da task

- Offline: os testes acima.
- E2E (Aceitacao, roteiro no doc da demanda): Catalogo -> buscar "Mass Effect 2 (Canada)" -> o lancamento aparece
  agrupado com Disco 1 e Disco 2; instalar o Disco 1 com destino local -> a Fila recebe tambem o `(Disque 2)`.

## Correcao (pipeline 20261215-0214, rodada 1)

- `src/server/models/compat.go::discTagPattern` e `::discTrailingPattern`: `disque` na alternancia
  (`disco|disque|disc|disk|dvd|cd`), comentario cita `(Disque 1)` e `[[multidisco-release-com-disque-n-frances-nao-agrupa-os-discos_2026-12-14T13-10]]`.
  `discSubtitlePattern` intocado: `(Disque de Jeu)` nao tem numero, nao casa os dois regex e continua subtitulo.
- `src/server/models/compat_test.go`: 4 casos novos em `TestExtractDiscInfoAndReleaseTitle` (ME2 Canada Disque 1, Dragon Age
  Inquisition FR Disque 2, Ghosts FR `(Disc 1) (Disque de Jeu)`, AW FR `(Disque de Jeu)`), `"Game Disque 3": 3` em
  `TestDiscNumberFromName`, teste novo `TestFindCompanionDiscsGroupsFrenchDisqueN` (par ME2 Canada na ordem 1,2 e
  `MissingDiscNumbers` do Fallout NV UE FR Disque 2 = `[1]`).
- `CHANGELOG.md`: entrada em `[Unreleased]` / `### Fixed`. Sem subir versao (manual).
- Commit do fix: `83d6b546`.

## Validacao

- Antes do regex (testes ja escritos), `go test -count=1 ./models/` em `src/server`: **FAIL** —
  `TestDiscNumberFromName` ("Game Disque 3": got 0), `TestExtractDiscInfoAndReleaseTitle` (ME2 Canada Disque 1 e Dragon Age FR
  Disque 2: ReleaseTitle com o marcador, DiscNumber 0, IsMultiDisc false), `TestFindCompanionDiscsGroupsFrenchDisqueN`
  (companions so `[... (Disque 2)]`; MissingDiscNumbers `[]`). Os dois casos `(Disque de Jeu)` ja passavam (sem regressao a provar).
- Depois do regex: `go test -count=1 ./models/ ./interfaces/http/ ./services/cache/` -> `ok` nos tres (inclui
  `TestBrowseReleasesGroupsTheSameDiscsTheQueueEnqueues` e `release_completeness_test.go`).
- `go test -count=1 ./...` em `src/server` -> rc 0, 12 pacotes `ok`, nenhum `FAIL`.
- `build --bug TASK-0037` do helper: rc 0 (`build:server` + `tsc` + `renderer:typecheck`).

## Estado

- Feito: fix + testes + CHANGELOG (`83d6b546`), validacao acima. Falta: so `entregar --bug TASK-0037`.
