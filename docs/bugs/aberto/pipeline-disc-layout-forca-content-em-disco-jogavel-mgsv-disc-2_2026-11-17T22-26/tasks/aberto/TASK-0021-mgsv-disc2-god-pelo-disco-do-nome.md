---
tipo: implementacao
demandas: [pipeline-disc-layout-forca-content-em-disco-jogavel-mgsv-disc-2_2026-11-17T22-26]
depende_de: []
---
# resolveISOInstallType: disco jogavel cujo XEX declara o disco errado vai para GOD pelo disco do nome, quando a tabela so casou pelo XEX e a ISO nao tem content/

## Objetivo

`Metal Gear Solid V - The Phantom Pain (USA, Europe) (En,Ja,Fr,De,Es,It,Pt,Ru) (Disc 2)` e o disco JOGAVEL, mas o
`Default.xex` dele declara `TitleID=4B4E085E disco=1` (medido na telemetria, erro `16400`, 2026-12-12, `pipeline v2.12.145`:
`disco de instalacao sem o conteudo que a tabela de compatibilidade espera (TitleID=4B4E085E disco=1): contentExtract: no
content/ dir in ISO; raiz da ISO: master/, AvatarAssetPack (13799424 B), $SystemUpdate/, Default.xex (36884480 B), nxeart
(577536 B), mgo_x360.xex (27475968 B)`). Como `resolveISOInstallType` usa o disco do XEX antes do disco do nome, ele casa a
linha `{0x4B4E085E, 1}: content` de `models.DiscCompatTable`, e o job falha depois de baixar ~7 GB. O jogo precisa sair GOD.

## O que mudar

`src/server/services/pipeline/disc_layout.go::resolveISOInstallType`, SO no ramo que hoje devolve o erro de falha cedo
(`resolved == "content" && !layout.HasInstallableContent` e `utils.ProbeISOContentSource` com erro):

- `nameDisc := models.DiscNumberFromName(gameName)`;
- se `execErr == nil` (ha executavel), `nameDisc != 0`, `nameDisc != compatDiscNumber` e
  `models.DiscCompat(compatTitleID, nameDisc).InstallType != "content"` -> `resolved = "god"` (nao devolve erro) e registra
  com `s.App.Logf` uma linha `DISC LAYOUT [<jogo>]: ... XEX declara disco=<N>, nome diz disco=<M>, a ISO nao tem content/ -> god`;
- em qualquer outro caso o erro de falha cedo continua igual (mensagem e conteudo).

Por que so nesse ramo: e o unico em que a classificacao pelo disco do XEX ja falharia com certeza (a tabela disse `content`
e a propria navegacao da extracao nao achou a arvore). Nada que hoje funciona muda de caminho. O Disco 1 de GTA V sem
`content/` (o caso que fez o doc de GTA V descartar "cair para GOD quando ha default.xex") continua falhando: nome e XEX
dizem disco 1, nao ha conflito. A arvore `00000001` que so a extracao aceita continua `content` (a sonda passa antes).

Nao mexer em `models/compat.go` (uma linha `{0x4B4E085E, 2}` nao muda nada: a busca usa o disco 1 do XEX), nem no
caso especial do Blacklist, nem em `handlers.go`/`helpers.go` (ver Observacoes).

`CHANGELOG.md`: entrada em `## [Unreleased]` / `### Fixed` com o porque, `disc_layout.go::resolveISOInstallType` e o link do
doc do bug. `docs/reference/multi-disc-compatibility.md`, secao "Playable continuation and special cases": uma linha dizendo
que o Disc 2 de MGSV declara disco 1 no XEX e que, sem `content/`, o disco do nome decide (GOD). Comentario no codigo cita
`[[pipeline-disc-layout-forca-content-em-disco-jogavel-mgsv-disc-2_2026-11-17T22-26]]`.

## Teste que prova

Em `src/server/services/pipeline/disc_layout_test.go`, com os helpers que ja existem (`writeTestXEX2`,
`writeTestDirEntries`, molde `buildGTA5InstallDiscISO`):

1. `buildMGSVPlayDiscISO`: raiz como a medida (`master/`, `AvatarAssetPack`, `$SystemUpdate/`, `Default.xex` com XEX2
   `0x4B4E085E` disco 1 de 2, `nxeart`, `mgo_x360.xex`), sem `content/`. Nome
   `Metal Gear Solid V - The Phantom Pain (USA, Europe) (En,Ja,Fr,De,Es,It,Pt,Ru) (Disc 2)`, pedido `god` ->
   `resolved == "god"`, `err == nil`. **Tem de falhar contra o codigo atual** (hoje: erro `disco de instalacao sem o conteudo`).
2. Mesma ISO com nome `(Disc 1)` -> continua erro de falha cedo com `4B4E085E` e a raiz (sem conflito, sem god).
3. Mesma ISO com nome sem marcador de disco (`Metal Gear Solid V The Phantom Pain`) -> continua erro (nao ha dado medido que
   desminta o XEX).
4. Os testes que ja existem continuam verdes, em especial
   `TestResolveISOInstallTypeFailsEarlyNamingTheRootWhenTheTableSaysContentAndTheISOHasNoTree` (GTA V Disco 1 sem arvore) e
   `TestResolveISOInstallTypeKeepsTableContentWhenTheExtractionFindsATree`.

Mutacao a conferir: trocar a condicao por "sempre god quando ha executavel" tem de reprovar o teste do GTA V (falha cedo).

## Validacao (modo lote: o dev roda sozinho)

- `go test -count=1 ./services/pipeline ./models ./utils` em `src/server`: verde, com o teste 1 vermelho antes da mudanca.
- `go test -count=1 ./...` em `src/server`: sem `fail` novo.
- `build` do helper: rc 0.

## Plano de teste da task

- **Offline:** os testes acima.
- **E2E (na Aceitacao):** o roteiro da demanda (`## Roteiro E2E` do doc): enfileirar o MGSV Disc 2 pelo Catalogo, destino
  pasta local; na base falha com `TitleID=4B4E085E disco=1`; com o fix termina `Ready` com o GOD em
  `Content/0000000000000000/4B4E085E/00007000/`.

## Observacoes

- `interfaces/http/handlers.go::handleDiscInfo` (rota `/disc-info`, dica do metodo na tela do Catalogo quando ha ISO na pasta
  Transfer) faz a mesma busca pelo disco do XEX e recomendaria `content` para essa ISO. Nao e falha: o pipeline reclassifica
  depois do download (`resolveISOInstallType` ignora o pedido, salvo `xex`), entao com este fix o job sai GOD mesmo com a dica
  errada. Fica fora desta task.
- `infrastructure/helpers/helpers.go::isInstallDiscFolder` tambem le o disco do `default.xex`; num rip XEX do MGSV o disco
  jogavel seria tido como "instalacao". Sem caso concreto reportado (com uma pasta so, `FindXEXFolder` devolve ela mesma).
