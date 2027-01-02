---
tipo: implementacao
demandas: [pipeline-saints-row-de-disco-unico-e-recusado-como-disco-de-instalacao_2026-12-30T15-40]
depende_de: []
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

## Observacoes

- `handlers.go::handleDiscInfo` (dica do Catalogo com a ISO local) usa a mesma busca `DiscCompat(TitleID, disco do XEX)`
  e pode mostrar "content" para a edicao comum; o pipeline reclassifica depois do download, entao nao ha falha concreta
  medida. Nao mexer aqui.
