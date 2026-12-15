---
tipo: implementacao
demandas: [pipeline-alien-isolation-disco-2-sem-conteudo-do-disco-1-pede-disco_2026-12-14T13-00]
depende_de: []
integrado_em: 4bdca834f3bb6aa2617caddd2facda6ce707d178
---
# Alien: Isolation volta a mandatoryInstallDiscs com o conjunto medido do Disco 1

## Objetivo

O disco jogavel do Alien: Isolation (TitleID `5345085E`, Disco 2) so pode terminar "Pronto" quando o destino tem
(ou o mesmo job grava) os quatro pacotes do Disco 1 em `Content/0000000000000000/5345085E/00000002`. Hoje o titulo
esta fora de `mandatoryInstallDiscs`, entao `requireInstallContent` nao confere nada: o `(USA) (Disc 2)` do Redump
(IA/Minerva), que nao tem Disco 1 da mesma regiao no catalogo, termina "Pronto" (so com o aviso generico de release
incompleta) e o console pede o disco.

## Conjunto medido (planning, 2026-12-15; doc do bug, secao Planejamento > Provas)

| arquivo | tamanho (B) | magia | tipo | TitleID | nome STFS (`0x411`) |
|---|---|---|---|---|---|
| `5345085E00000101` | 1.612.718.080 | `PIRS` | `0x2` | `5345085E` | `Alien: Isolation Disk Package 1` |
| `5345085E00000102` | 1.665.073.152 | `PIRS` | `0x2` | `5345085E` | `Alien: Isolation Disk Package 2` |
| `5345085E00000103` | 2.216.198.144 | `PIRS` | `0x2` | `5345085E` | `Alien: Isolation Disk Package 3` |
| `5345085E00000104` |   286.470.144 | `PIRS` | `0x2` | `5345085E` | `Alien: Isolation Disk Package 4` |

Fontes independentes: zip PT-BR do HuggingFace (cabecalhos STFS lidos; tamanho real - declarado = 45.056 B, o
padrao retail) e o `Alien.Isolation.USA.X360-ZTM.rar` do archive.org (mesmos 4 nomes e tamanhos identicos).
A mesma pasta do zip PT-BR tem 8 DLC `LIVE` tipo `0x2` com nome de hash (`Crew Expendable`, `Season Pass`...):
NAO entram no conjunto (sao opcionais; `InstallSetProblem` so confere os nomes listados).

## O que mudar

1. `src/server/models/compat.go::mandatoryInstallDiscs` — nova entrada
   `0x5345085E: {TitleID: 0x5345085E, ContentType: 0x00000002, DiscNumber: 1, Packages: [os 4 nomes acima],
   Titles: ["Alien: Isolation Disk Package 1".."4"]}`, na mesma ordem. Atualizar o comentario da var (hoje diz so GTA V)
   citando `[[pipeline-alien-isolation-disco-2-sem-conteudo-do-disco-1-pede-disco_2026-12-14T13-00]]`.
2. `src/server/models/compat_test.go` — teste que fixa o conjunto do Alien (disco 1, `5345085E/00000002`, 4 nomes,
   4 titulos), como `TestMandatoryInstallDiscNamesEveryGTAVPackage`.
3. `src/server/services/pipeline/install_content_alien_test.go` (arquivo novo, para nao disputar o de GTA V) — usando
   os helpers de `install_content_test.go`/`root_content_manifest_test.go` (abrir antes):
   - Disco 2 do Alien (`default.xex` com TitleID `5345085E`, disco 2/2) sem `Content/` no arquivo e destino local vazio
     -> `requireInstallContent` devolve `release incompleta ... 5345085E/00000002 ... faltam 5345085E00000101, ...104`
     (falha contra o codigo atual, que devolve nil);
   - layout do zip PT-BR: `default.xex` na raiz + `Content/0000000000000000/5345085E/00000002/` com os 4 PIRS e um
     `LIVE` de DLC com nome de hash -> o conjunto e gravado e o job segue (log "gravado neste job");
   - pacote com nome de hash e titulo `Alien: Isolation Disk Package 3` e renomeado para `5345085E00000103`
     (`NameInstallSet`), como no teste do DARK V25;
   - Disco 1 (default.xex disco 1 do `5345085E`, ou pasta de pacotes) nao e cobrado pelo proprio conteudo.
4. Docs no mesmo commit: `AGENTS.md` (paragrafo de `compat.go`: "Hoje so o GTA V" -> GTA V e Alien: Isolation, com o
   conjunto e a fonte) e `docs/reference/multi-disc-compatibility.md` (tabela de discos de conteudo verificados: Alien
   Disco 1 com os 4 pacotes). `CHANGELOG.md` `[Unreleased]` `### Fixed` (nao reservado; sem subir versao).

**Fora de escopo (decisao do planning):** casar `Alien - Isolation (USA) (Disc 2)` com o Disco 1 `(USA, Europe)` em
`FindCompanionDiscs`. O codigo (`interfaces/http/handlers.go::recordReleaseCompleteness`) e o `AGENTS.md` proibem casar
entre regioes; com a entrada nova o `(USA) (Disc 2)` sozinho passa a falhar com "release incompleta", que
`FormatErrorForUser` traduz para "Baixe tambem o Disco 1" — o cliente nao recebe mais "Pronto".

## Validacao (modo lote)

- `go test -count=1 ./models/ ./services/pipeline/` em `src/server` verde, com os testes novos falhando contra o
  `compat.go` sem a entrada (conferir revertendo so a entrada);
- `go test -count=1 ./...` sem `fail` novo; build do helper sai 0.

## Plano de teste da task

Offline: os testes acima. E2E fica no Roteiro E2E da demanda (Aceitacao).

## Estado

**2026-12-15, dev (execucao 20261215-0214), antes da primeira edicao de codigo.** Plano conferido contra o codigo; nada o
desmente.

Simbolos abertos:
- `models/compat.go::mandatoryInstallDiscs` (L449) so tem `0x545408A7`; `MandatoryInstallDiscInfo` tem `TitleID`,
  `ContentType`, `DiscNumber`, `Packages`, `Titles`. Unicos leitores de `RequiresMandatoryInstallDisc`:
  `helpers.go::isInstallDiscFolder` (L368; para o Alien ja era `true` via `DiscCompat {0x5345085E,1}` = content, sem
  mudanca), `companion_content.go::mandatorySpec` (L317, usado por `nameInstallSet` e `mandatoryPayloadProblem`) e
  `companion_content.go::requireInstallContent` (L399; `!ok -> return nil`, por isso o Alien nunca era conferido).
- `requireInstallContent`: `delivered` contem o conjunto -> log "gravado neste job"; destino lido e completo ->
  "conferido no destino"; destino lido e incompleto, sem tarefa do Disco 1 na fila -> `release incompleta: ... do
  Disco 1 em Content/0000000000000000/5345085E/00000002 ... (faltam ...)`. `app/user_error.go` (L22, L39-42) traduz
  pelo `do Disco N em Content/`.
- `helpers/multi_disc.go::InstallSetProblem` confere so os nomes listados (DLC `LIVE` de hash nao atrapalham);
  `NameInstallSet` renomeia por TitleID+tipo+nome STFS `0x411`; `FindCompanionContentPayloads` pega o `Content/` ao
  lado do `default.xex` (`GameRootContentDir`), que e o layout do zip PT-BR.
- Disco 1 nao e cobrado: ISO do Disco 1 -> `disc_layout.go::resolveISOInstallType` da `content` (DiscCompat), e o
  caminho de conteudo passa a pasta de pacotes como `gameFolder`, onde `playableTitleID` da 0. Mesmo mecanismo ja
  testado para o GTA V (`DiscCompat {0x545408A7,1}` = content), entao o Alien herda os caminhos do GTA V.
- Helpers de teste: `install_content_test.go` (`newInstallContentService`, `localDestination`, `writeInstallPackage`,
  `installPackageBytes`, `warningOf`), `ztm_release_test.go::writeXEXDisc` (TitleID + numero do disco),
  `install_set_names_test.go::namedPackageBytes` (fixo no GTA V; o teste novo tem o proprio, com TitleID do Alien).

Proximo passo: (1) entrada em `compat.go::mandatoryInstallDiscs` + comentario; (2) `compat_test.go::TestMandatoryInstallDiscNamesEveryAlienIsolationPackage`;
(3) `services/pipeline/install_content_alien_test.go` (4 cenarios do "O que mudar" item 3); (4) AGENTS.md,
`multi-disc-compatibility.md`, CHANGELOG; (5) validacao (revertendo so a entrada) e `entregar --bug TASK-0038`.

## Correção (pipeline 20261215-0214, rodada 1)

- `src/server/models/compat.go::mandatoryInstallDiscs`: entrada `0x5345085E` (Disco 1, `00000002`, pacotes
  `5345085E00000101..104`, `Titles` `Alien: Isolation Disk Package 1..4`) e comentario citando o bug. Unica mudanca de
  producao: `requireInstallContent`, `nameInstallSet` e `mandatoryPayloadProblem` passam a valer para o Alien sem codigo
  novo, pelos mesmos caminhos ja testados do GTA V.
- `src/server/models/compat_test.go::TestMandatoryInstallDiscNamesEveryAlienIsolationPackage`: fixa disco, pasta,
  pacotes e titulos.
- `src/server/services/pipeline/install_content_alien_test.go` (novo), 8 testes:
  `TestPlayableAlienDisc2WithoutInstallDiscIsRejected` (XEX disco 2/2 sem `Content/` -> `release incompleta ... faltam
  ...101..104`, e `app.FormatErrorForUser` da "Baixe também o Disco 1"); `TestPlayableAlienISORequiresInstallContent`
  (o caminho do cliente: ISO `(USA) (Disc 2)` -> erro com destino vazio, passa com o conjunto no destino);
  `TestAlienDestinationMustHoldTheWholeSet` (3 pacotes + 1 DLC no destino -> `faltam ...104`);
  `TestAlienPTBRReleaseWritesTheInstallDiscInTheSameJob` (layout do zip PT-BR: `DEFAULT.XEX` na raiz,
  `helpers.FindXEXFolder` escolhe a raiz, 4 PIRS + DLC `LIVE` de hash gravados, aviso anterior limpo);
  `TestAlienPackageUnderAHashNameIsRenamedByItsTitle` (`Disk Package 3` sob nome de hash vira `5345085E00000103`);
  `TestAlienInstallDiscIsNotHeldToItsOwnContent` (ISO do Disco 1 antes da classificacao e pasta de pacotes como
  `gameFolder` nao sao cobradas); `TestAlienDisc2DefersToTheQueuedDisc1OfTheSameRelease` (com
  `(USA, Europe) (Disc 1) (Installation Disc)` na fila, o `(USA, Europe) (Disc 2)` entrega com o aviso que cita a
  tarefa: `ExtractReleaseTitle` casa os dois, o que o passo 1 do T3 da Aceitacao precisa).
- Docs: `AGENTS.md` (paragrafo de `compat.go`: GTA V e Alien), `docs/reference/multi-disc-compatibility.md` (secao
  nova "Install sets the playable disc requires", com os 4 pacotes e tamanhos), `CHANGELOG.md` `[Unreleased]`
  `### Fixed`.
- Plano de teste: sem ajuste. Nao testado de proposito: `default.xex` do Disco 1 como pasta jogavel (tipo XEX forcado
  nos companheiros) cai na exigencia; e a "Excecao conhecida" ja documentada no `AGENTS.md` para o GTA V, nao muda aqui.

## Validacao

2026-12-15, lane `wt-1`, branch `bugfix/TASK-0038`, sobre o commit `725f0d4b`.

1. `cd src/server && go test -count=1 ./models/ ./services/pipeline/ -run "Alien|MandatoryInstall" -v` -> os 2 testes
   de `models` e os 8 de `install_content_alien_test.go` PASS.
2. **Mutacao** (so a entrada `0x5345085E` removida de `mandatoryInstallDiscs`, via script, com copia de seguranca):
   `go test -count=1 ./models/ ./services/pipeline/` -> FAIL em `TestMandatoryInstallDiscNamesEveryAlienIsolationPackage`,
   `TestPlayableAlienDisc2WithoutInstallDiscIsRejected`, `TestPlayableAlienISORequiresInstallContent`,
   `TestAlienDestinationMustHoldTheWholeSet`, `TestAlienPTBRReleaseWritesTheInstallDiscInTheSameJob`,
   `TestAlienPackageUnderAHashNameIsRenamedByItsTitle`, `TestAlienDisc2DefersToTheQueuedDisc1OfTheSameRelease` (7 de 8).
   O 8o, `TestAlienInstallDiscIsNotHeldToItsOwnContent`, passa nos dois casos de proposito: guarda contra exigir demais,
   nao prova a entrada. Entrada restaurada (`git diff` limpo depois; `5345085E00000101` presente em `compat.go`).
3. `cd src/server && go test -count=1 ./...` -> rc 0, 12 pacotes `ok` (inclui os testes de GTA V em
   `install_content_test.go`, inalterados), nenhum `FAIL`.
4. `python pipeline.py --projeto C:\projects\Downloader-XBOX360-XEX-HDD-Games build --bug TASK-0038` -> rc 0
   (`build:server` x64/ia32 verificados, `tsc`, `renderer:typecheck`).

Proximo passo: `entregar --bug TASK-0038` (abre a revisao xhigh).

## Revisao (rodada 1)

**Resultado:** aprovada — com a entrada `0x5345085E`, o Disco 2 do Alien sem o Disco 1 falha com "Baixe também o
Disco 1". Os cabecalhos REAIS dos 4 PIRS do zip PT-BR passam pela checagem e pela renomeacao do codigo da lane; na base,
o mesmo Disco 2 real sai com `err=nil`.

### Achados

- Nenhum achado bloqueante. Nenhum achado menor no diff (achados fora do diff em `## Observacoes`).

### O que rodou

Sondas e saidas em `C:\projects\.pg-xbox360\reports\TASK-0038-revisao\`.

- `cd src/server && go test -count=1 ./models/ ./services/pipeline/` (lane) -> `ok` nos dois, rc 0
  (`go-test-models-pipeline.txt`).
- `cd src/server && go test -count=1 ./...` (lane) -> rc 0: 12 pacotes `ok`, 4 sem teste, nenhum `FAIL`
  (`go-test-all.txt`).
- `go test -count=1 ./models/ ./services/pipeline/ -run "Alien|MandatoryInstall|GTAV" -v` (lane) -> 14 PASS, 0 FAIL
  (8 do Alien no pipeline, os 2 `TestMandatoryInstallDiscNames*`, 4 de GTA V/GTA IV).
- `python pipeline.py --projeto C:\projects\Downloader-XBOX360-XEX-HDD-Games build --bug TASK-0038` -> rc 0
  (`build:server` x64/ia32 verificados, `tsc`, `renderer:typecheck`; `build-helper.txt`).
- **Mutacao independente:** `base-server\` e uma copia do `src/server` da lane com `models/compat.go` de
  `git show origin/main:src/server/models/compat.go`. Nela, `go test -count=1 ./models/ ./services/pipeline/ -run Alien -v`
  -> 7 FAIL / 1 PASS (`mutacao-base.txt`). Cada falha tem o motivo certo: `err` nil no Disco 2, `"aviso anterior"`
  mantido no PT-BR, `Disk Package 3` nao renomeado, aviso sem a tarefa do Disco 1. O PASS e
  `TestAlienInstallDiscIsNotHeldToItsOwnContent`, uma guarda contra exigir demais, como o dev declarou.
- **Sonda com cabecalhos reais:** `python -I scripts\hfzip_heads.py <url HF do zip PT-BR> hfzip` le por Range o EOCD64
  e o diretorio central, depois o inicio inflado de cada membro: 4 PIRS, 8 LIVE e `DEFAULT.XEX` (stored).
  `scripts\zz_revisao_probe_test.go` foi copiado para `lane-server\` (copia da lane) e para `base-server\`:
  - **lane** (`sonda-lane.txt`): PASS.
    - Os 4 PIRS reais: magia `PIRS`, TitleID `5345085E`, tipo `00000002`, cabecalho `0xAD0E`, SVOD 0, e declarado +
      `0xB000` = tamanho real.
    - `InstallPackageProblem` da `""` com o tamanho real e `truncado` com 1 byte a menos.
    - Os titulos STFS reais (`0x411`) sao identicos a `Titles`. `InstallSetProblem` do conjunto real da `""`.
    - `NameInstallSet` recebe os 4 sob nomes de hash, ao lado dos 8 DLC reais (todos `5345085E/00000002`: Season Pass,
      Trauma...). Renomeia exatamente os 4, cada um para o nome certo (bytes conferidos).
    - `DEFAULT.XEX` real = `5345085E` disco 2/2. `FindXEXFolder` = raiz. `FindCompanionContentPayloads` = 1 payload
      `5345085E/00000002`, aceito por `mandatorySpec`.
    - Disco 2 real sozinho, destino vazio -> `release incompleta ... (faltam 5345085E00000101, ...102, ...103, ...104)`.
      Na tela: "Esta versão do jogo só funciona com o conteúdo de instalação do Disco 1 ... Baixe também o Disco 1 deste
      jogo para o mesmo pendrive ou HD ...".
  - **base** (`sonda-base.txt`): FAIL, com o sintoma: `RequiresMandatoryInstallDisc(5345085E) = false` e "Disco 2 real
    entregue sem o conteudo do Disco 1 (err=nil, aviso="")".

### Regressao conferida

- **GTA V:** `install_content_test.go` (sem mudanca) e `TestMandatoryInstallDiscNamesEveryGTAVPackage` passam na lane.
- **`helpers.go::isInstallDiscFolder`** (`FindXEXFolder`, `SiblingDiscFolders`), por leitura:
  - disco 1 do `5345085E`: ja era `true` pelo `DiscCompat {0x5345085E,1}` = content;
  - disco 2: continua `false`, porque `mandatory.DiscNumber` e 1 e nao ha linha de disco 2.
  - `go test ./...` (helpers) passa.
- **ISO do Disco 1 do Redump** (`(USA, Europe) (Installation Disc)`): nos tres caminhos, `content` retorna por
  `processContentInstallFromISO` antes de `requireInstallContentForISO`/`convertAndFinalizeGODResilient`:
  - `pipeline.go:301-317`;
  - `minerva.go:146-164`;
  - `digital.go:190-254`.

  `digital.go::processContentInstallFromISO` grava a pasta de conteudo inteira (`InstallContentLocal`/`TransferContent`)
  sem `mandatoryPayloadProblem`, entao a entrada nova nao recusa nem pula o Disco 1 ali. O
  `installCompanionDiscContent` que roda antes do resolve recebe `gameFolder` `""`
  (`TestAlienInstallDiscIsNotHeldToItsOwnContent`).
- **Par Redump na fila, em qualquer ordem:** `TestAlienDisc2DefersToTheQueuedDisc1OfTheSameRelease` cobre a deferencia
  com `AwaitInstallDisc`. `app.go::SettleInstallDiscWaits` nao le a tabela: o Disco 1 `Ready` mantem o `Ready` do
  Disco 2.
- **Release PT-BR (completa):** a sonda com cabecalhos reais e `TestAlienPTBRReleaseWritesTheInstallDiscInTheSameJob`.
  O ZTM do archive.org tem os mesmos nomes e tamanhos (planning) e passa pela mesma checagem.
- **Destino FTP:** `ftpInstallSetProblem` usa o mesmo `spec`, sem codigo novo; os testes FTP de GTA V passam no `./...`.
- **Tipo XEX forcado no Disco 1:** e a "Excecao conhecida" do `AGENTS.md` (L59), ja documentada para o GTA V, e o Alien
  a herda. Esse caminho ja nao instalava o conteudo, entao o resultado no console nao muda.
- **Escopo:** 3 commits so com os arquivos reservados, o `CHANGELOG.md` (fora da reserva por regra do manual) e o doc da
  task. Sem subir versao, `git diff --check` limpo e a lane sem mudanca pendente.

## Observacoes

- (revisao) O Planejamento da demanda (Provas, item 3) diz que, se o conjunto do Redump tiver outro numero de pacotes, o
  job do Disco 1 registra `disco de instalação ... ignorado`. O codigo nao faz isso no caminho da ISO:
  `digital.go::processContentInstallFromISO` grava a pasta de conteudo inteira sem `mandatoryPayloadProblem`, e o
  Disco 1 termina `Ready` mesmo com outro conjunto. Na Aceitacao, o sinal de divergencia e outro: a listagem de nomes e
  tamanhos do T3.1 e o `conferido no destino` do T3.2. A linha `ignorado` nao aparece.
- (revisao) Se o cliente seguir o conselho e reenfileirar o `(USA) (Disc 2)` com o `(USA, Europe) (Disc 1)` ainda na
  fila, recebe o mesmo erro. `pendingInstallDiscJob` casa so pelo `ReleaseTitle`, que muda de uma regiao para outra (o
  planning deixou o casamento entre regioes fora). O reenvio passa depois que o Disco 1 termina (T3.2).
