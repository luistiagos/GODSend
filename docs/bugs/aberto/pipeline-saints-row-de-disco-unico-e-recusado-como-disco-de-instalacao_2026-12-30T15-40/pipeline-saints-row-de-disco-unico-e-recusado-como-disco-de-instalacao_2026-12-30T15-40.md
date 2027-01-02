---
fecha_por: prova
casador: {texto: "(TitleID=5451086D disco=1)", componente: "xbox-360-companion/pipeline"}
tasks: [TASK-0069, TASK-0078]
---

# Bug: Saints Row The Third (edição comum, um disco) baixa inteiro e é recusado como se fosse disco de instalação

- **Detectado em:** 2026-12-30 15:40 (UTC-3) (telemetria de produção)
- **Origem:** `xbox-360-companion/pipeline` (`src/server/services/pipeline/disc_layout.go::resolveISOInstallType`, `src/server/models/compat.go::DiscCompatTable`)
- **Errors (serviço):** 17947, 18899 (Saints Row The Third, agora); 16043, 16051 (o mesmo jogo, 2.12.143) e 16045 (Saints Row IV Japão, 2.12.143). 5 ocorrências
- **Classe:** falha funcional
- **Severidade:** P2 - Médio. O jogo é oferecido no catálogo, baixa inteiro e nunca instala por essa fonte.
- **Complexidade:** alta pelo critério do `docs/bugs/aberto/README.md` (multidisco)
- **Versões:** 2.12.143, 2.12.166 e 2.12.168. O código citado é o do HEAD `aed1d591`.
- **Reincidência:** mesma mensagem de [[pipeline-disc-layout-forca-content-em-disco-jogavel-mgsv-disc-2_2026-11-17T22-26]], outro caso: lá o
  nome do jogo trazia o número do disco e a correção depende disso; aqui o nome não traz número nenhum.

A triagem de 2026-12-23 fechou 16043, 16045 e 16051 como "release sem o outro disco, recusa por design". Estava errado: a lista da raiz
do disco traz o executável do jogo e nenhum `content/`. Foram reabertos no painel.

## Sintoma

```
ia: disco de instalacao sem o conteudo que a tabela de compatibilidade espera (TitleID=5451086D disco=1):
contentExtract: no content/ dir in ISO; raiz da ISO: cache/, AvatarAssetPack (13799424 B), $SystemUpdate/, AvatarAwards (610304 B),
nxeart (729088 B), default.xex (15880192 B), videos/
```

Título no catálogo: "Saints Row - The Third (USA, Europe)", sem "(Disc N)". No 18899 as outras fontes também falharam (Hugging Face não
tem o jogo; Minerva sem semeadores), e o cliente ficou sem o jogo.

## Causa raiz

- `compat.go:50` marca `{5451086D, disco 1}` como `content`. A nota da linha diz que ela vale para a **Full Package**. A edição comum
  tem o mesmo TitleID e o executável também declara disco 1. `compat.go:51` faz o mesmo com `4B4D07F6` (Saints Row IV, National Treasure).
- `disc_layout.go::resolveISOInstallType` resolve `content` pela tabela e então confere a ISO. Sem `content/`, o jogo só é salvo como
  GOD se o **nome** trouxer um número de disco diferente do declarado. Com `nameDisc == 0`, cai no erro da l. 72.

O próprio `docs/reference/multi-disc-compatibility.md` diz que a tabela é só uma dica antes do download e que a estrutura da ISO decide.

**Não medido:** a ISO não foi baixada; a conclusão de que é jogável vem da lista da raiz (`default.xex` de 15,1 MiB, `cache/`,
`videos/`). O 16045 (Saints Row IV) tem a mesma estrutura, com `default.xex` de 17,6 MiB.

## Como reproduzir

ISO de teste com `default.xex` válido (TitleID `5451086D`, disco 1), sem `content/`, e nome "Saints Row - The Third (USA, Europe)":
`resolveISOInstallType` devolve o erro. Os geradores de ISO estão em `disc_layout_test.go`.

## Tarefas propostas

1. `resolveISOInstallType`: quando só a tabela disse `content`, a ISO não tem `content/`, o executável é válido e o nome não traz número
   de disco, resolver `god`. Teste com os dois TitleIDs.
2. Manter o erro para discos de instalação de verdade: nome com "(Disc 1)" ou "(Install)" e sem `content/` (MGSV e GTA V). Os testes atuais cobrem o MGSV.

## Critérios para fechar

- [ ] A edição comum de Saints Row The Third vira GOD e abre no console
- [ ] Full Package, MGSV Disc 1 e GTA V Disc 1 seguem como hoje

## Planejamento (pipeline 20270101-2216, 2027-01-01)

**Veredito:** corrigir — uma task `implementacao` (`disco-unico-sem-content-vira-god`): no ramo de falha cedo de
`resolveISOInstallType`, o disco com executavel valido, sem `content/` e cujo nome nao traz numero nem papel de disco
(edicao de um disco so no catalogo) sai GOD. Cobre Saints Row The Third (17947, 18899, 16043, 16051) e Saints Row IV
Japao (16045): mesmo simbolo, mesmo ramo, nao e ampliacao.
**Complexidade:** alta pelo criterio do `docs/bugs/aberto/README.md` (multidisco, `services/pipeline/`); a task e
`media`: um ramo de um simbolo, uma regex e testes com ISO sintetica.
**Severidade:** medio — o jogo baixa inteiro e nunca instala por ISO, mas so em quatro edicoes de um disco (Saints Row
The Third e Saints Row IV, USA/Europe, Germany, Japan, Korea, World); o resto do pipeline nao e afetado.
**Arquivos a alterar (reserva da onda):**
- `src/server/services/pipeline/disc_layout.go` — a saida `god` nova no ramo de falha cedo + a regex de papel de instalacao
- `src/server/services/pipeline/disc_layout_test.go` — fixture da raiz medida do Saints Row, casos god/erro, e o nome nu do MGSV que muda de lado
- `docs/reference/multi-disc-compatibility.md` — um item em "Playable continuation and special cases"

### Causa raiz (simbolos abertos)

- `services/pipeline/disc_layout.go::resolveISOInstallType(gameName, isoPath, requested) (string, error)` — le o XEX
  (`utils.ProbeISODiscInfo`; sem executavel segue com `ErrNoExecutable`), o layout (`utils.ProbeISOInstallLayout`: so
  `content/0000000000000000/<tid>/{00000002,FFFFFFFF}` com arquivo), e busca `models.DiscCompat(TitleID do XEX, disco do
  XEX)`. Com `content` pela tabela e sem arvore, chama `utils.ProbeISOContentSource`; em erro so sai `god` pela regra do
  MGSV (`nameDisc != 0`, `!= compatDiscNumber` e a linha do disco do nome nao e `content`). Com `nameDisc == 0` devolve
  `disco de instalacao sem o conteudo que a tabela de compatibilidade espera (TitleID=%08X disco=%d): %w` (l. 72).
  Chamadores (todos propagam o erro e o job vai a `Error`): `pipeline.go:89` (`ProcessLocalISO`, `LogStatus Error`),
  `pipeline.go:395`, `digital.go:216`, `minerva.go:155`, e testes.
- `models/compat.go::DiscCompatTable` — `{0x5451086D, 1}: content` ("Full Package Disc 1") e `{0x4B4D07F6, 1}: content`
  ("National Treasure Edition Disc 1"). A edicao comum tem o mesmo TitleID e o XEX tambem declara disco 1, entao casa a
  linha da outra edicao.
- `models/compat.go::ExtractDiscInfo` — `DiscNumber` por `discTagPattern` (`(Disc N)`, `[DVDN]`...) ou
  `discTrailingPattern`; `Subtitle` = primeiro grupo entre parenteses/colchetes com palavra de papel
  (`discSubtitlePattern`: disc, dlc, install..., bonus, campaign, multiplayer..., ou `(Play)`/`(Game)` inteiros), fora
  demo/beta. So enxerga papel DENTRO de parenteses.
- `models/compat.go::mandatoryInstallDiscs` — so GTA V (`545408A7`) e Alien: Isolation (`5345085E`): o GOD do Saints
  Row nao cai em `requireInstallContent`.
- `utils/iso2god.go::ProbeISOContentSource` — erro da extracao (`no content/ dir in ISO`) + a raiz listada; nada escrito.

### Provas (comando literal -> resultado)

- Nomes do catalogo dos titulos com linha `content` de disco 1 (Saints Row, MGSV, GTA V, Alien, BF4), em
  `C:\projects\Downloader-XBOX360-XEX-HDD-Games\cache` (so leitura):
  `grep -o -i -E '"[^"]*(saints row|metal gear solid v |phantom pain|grand theft auto v|alien[ :-]+isolation|battlefield 4)[^"]*"' <arquivo>`
  em `xbox360.json`, `games.json`, `hf_xbox360.json`, `hf_games.json`, `minerva_xbox360.json`, `minerva_games.json` ->
  TODO disco de instalacao traz numero: `... The Full Package (USA, Europe) (Disc 1) (DLC Installer)`,
  `... National Treasure Edition (USA, Europe) (Disc 1) (Installation Disc)`, `GTA V ... (Disc 1) (Install)`,
  `Alien - Isolation ... (Disc 1) (Installation Disc)`, `MGSV ... (Disc 1)`, `[RF][DVD1]`. As edicoes comuns nao trazem:
  `Saints Row - The Third (USA, Europe)`, `(Germany)`, `(Japan)`, `(Korea)`, `Saints Row IV (USA, Europe)`,
  `Saints Row IV - Ultra Super Ultimate Deluxe Edition (Japan)` (o 16045).
- Disco de instalacao SEM numero existe no catalogo (script python sobre `['games']` de cada JSON, regex de numero igual
  a `discTagPattern`/`discTrailingPattern`, nomes com `install|content` sem numero): `xbox360.json` 13, `minerva_xbox360.json`
  28, `games.json` 0 — ex.: `Call of Duty - Advanced Warfare (...) (Install Disc)`, `Dragon's Dogma - Dark Arisen (World) (Install Disc)`,
  `Mafia II (...) (Add-On Content Disc)`, `Mass Effect (...) (Bonus Content Disc)`, todos com linha `content` de disco 2 na tabela.
  Logo "nome sem numero" sozinho NAO basta.
- `Subtitle` (regex de `discSubtitlePattern` portada) pega os com papel entre parenteses, mas deixa passar 9
  (`xbox360.json`) / 14 (`minerva_xbox360.json`) com o papel FORA dos parenteses, ex.:
  `BioShock Infinite - The Complete Edition - Bonus Content Disc (USA)` (`{5454085D, 2}: content` na tabela),
  `Borderlands 2 - Add-On Installation Disc (USA)`, `Xbox 360 HD DVD Player Installation Disc (USA) ...`.
- Regra combinada (sem numero, `Subtitle` vazio e sem palavra inteira `install|installer|installation|content|bonus|dlc|add-on`)
  sobre os nomes: `xbox360.json` 3249 nomes, 2829 sem numero, 2762 passam, 67 bloqueados, nenhum disco de instalacao
  passando (o unico "vazamento" do filtro de conferencia foi `DreamWorks Shrek e Vissero Felici e Contenti (Italy)`,
  substring de "Contenti", que a regra de palavra inteira nao pega e que e jogo comum); `minerva_xbox360.json` 4369 /
  3813 / 3702 / 111, idem; `games.json` 1742 / 1539 / 1537 / 2; `hf_xbox360.json` 1823 / 1823 / 1805 / 18. Todos os
  nomes de Saints Row The Third / IV de edicao comum passam.
  **Corrigido na revisao do plano (rodada 1):** medido de novo com o `models.ExtractDiscInfo` real (sonda Go fora da
  worktree, `reports\<slug>-revisao-plano\probe`), a regra acima deixa passar os discos de DLC do Fallout 3 em frances
  e espanhol (`Fallout 3 - Extension de Jeu - ... (France)`, `Fallout 3 - Pack de Expansion del Juego - ... (Spain)`,
  4 nomes em `minerva_xbox360.json`; `{425307D5, 2}` e `content` na tabela), enquanto os mesmos discos em ingles
  (`Game Add-On Pack`) caem em `add-on`. A regex passa a ter `expansion|extension`. Contagens com a regex corrigida
  (total / sem numero / passam / bloqueados): `xbox360.json` 3249 / 2897 / 2828 / 69; `minerva_xbox360.json` 4369 /
  3881 / 3764 / 117; `games.json` 1742 / 1539 / 1537 / 2; `hf_xbox360.json` 1823 / 1823 / 1805 / 18 (o "sem numero"
  maior que o de cima: o `ExtractDiscInfo` so aceita disco 1-20, e `Official Xbox Magazine Game Disc 100` e parecidos
  nao tem numero de disco para ele).
- Lembre: a regra so roda no ramo que HOJE ja falha com certeza (tabela diz `content`, a ISO nao tem arvore, a sonda da
  extracao falha). Fora dele nada muda.
- Telemetria: nao consultei de novo; os ids, a mensagem e a raiz (`cache/, AvatarAssetPack (13799424 B), $SystemUpdate/,
  AvatarAwards (610304 B), nxeart (729088 B), default.xex (15880192 B), videos/`) vem da triagem registrada acima. O
  prefixo `ia:` mostra que o Internet Archive serviu a ISO inteira.
  **Medido na revisao do plano (rodada 1):** `python ~/.claude/skills/triagem-bugs-prod/scripts/telemetria.py todos
  --prefixo xbox-360-companion --desde 2026-11-01` (1851 erros) filtrado por `disco de instalacao sem o conteudo` -> 6
  erros: 16043, 16051, 17947, 18899 (`Saints Row - The Third (USA, Europe)`, `TitleID=5451086D disco=1`, raiz acima),
  16045 (`Saints Row IV - Ultra Super Ultimate Deluxe Edition (Japan)`, `TitleID=4B4D07F6 disco=1`, raiz `cache/,
  AvatarAssetPack (13799424 B), $SystemUpdate/, AvatarAwards (651264 B), nxeart (2232320 B), default.xex (18505728 B),
  videos/`) e 16400 (MGSV Disc 2, fechado, o bug antigo). Nenhum outro titulo da tabela caiu nessa mensagem no periodo.
  `disco=1` na mensagem prova que o XEX foi lido (`execErr == nil`): sem XEX, `compatDiscNumber` viria do nome, que e 0.

### Hipoteses descartadas (e por que)

- **So `nameDisc == 0` -> god** (o "Tarefas propostas" 1 do doc): medido acima, CoD AW, Dragon's Dogma, Mafia II e Mass
  Effect tem disco de instalacao sem numero no nome; um desses sem arvore (dump quebrado) viraria "jogo" GOD inutil.
- **So `Subtitle` vazio**: deixa passar BioShock Infinite "- Bonus Content Disc (USA)" (papel fora dos parenteses).
- **Usar o disc count do XEX (`info.DiscCount == 1`)**: nao medido para a edicao comum (a mensagem de erro nao traz o
  count) e o XEX do disco jogavel do MGSV declara 1 de 2; decidir por um campo nao medido arrisca nao corrigir nada.
- **Tirar as linhas `{5451086D,1}`/`{4B4D07F6,1}` da tabela**: a Full Package e a National Treasure tem `content/` de
  verdade (a `layout.HasInstallableContent` ja as pega), mas perderiam a falha cedo com a raiz listada quando o dump vem
  sem arvore, e `handleDiscInfo` perderia a dica. A regra pelo nome e mais estreita.
- **Caso especial por TitleID (como Blacklist)**: funciona para os dois Saints Row, mas a regra geral cobre qualquer
  edicao de um disco que compartilhe TitleID com um disco de instalacao, sem tocar nos que funcionam.
- **Manter o nome nu do MGSV como erro** (decisao do planejamento do bug MGSV, "nada medido diz que o XEX esta errado"):
  agora ha medida de que nome sem numero e sem papel e edicao de um disco no catalogo; sobre a ISO do disco jogavel do
  MGSV, `god` e o resultado certo. O teste existente muda de lado, de proposito (anotado na task).

### Tarefas

- [ ] `disco-unico-sem-content-vira-god` (`implementacao`) — `disc_layout.go::resolveISOInstallType`, ramo de falha
  cedo: com `execErr == nil`, nome sem numero de disco, `Subtitle` vazio e sem palavra de instalacao
  (`install|installer|installation|content|bonus|dlc|add-on|expansion|extension`) -> `god` + `Logf`; senao o erro de
  hoje — teste `disc_layout_test.go` com a raiz medida do Saints Row: as duas edicoes comuns -> `god` (vermelho antes);
  Full Package `(Disc 1) (DLC Installer)`, Dragon's Dogma `(Install Disc)`, BioShock Infinite `- Bonus Content Disc` e
  Fallout 3 `- Extension de Jeu - ... (France)` -> erro; GTA V, MGSV `(Disc 2)`, AC4 e Batman sem mudanca; nome nu do
  MGSV passa a `god`.

### Plano de teste

- **Offline (sem slot):** `go test -count=1 ./services/pipeline ./models ./utils` e `./...` em `src/server`; os casos das
  edicoes comuns vermelhos contra o codigo de antes; mutacoes "sem a palavra de instalacao" (BioShock vira god), "sem
  `expansion|extension`" (Fallout 3 France vira god) e "sem o numero" (o MGSV `(Disc 1)` do teste existente vira god;
  o Full Package nao pega essa, continua barrado pelo `Subtitle` e pela palavra) reprovam.
- **T2 reproducao como o usuario (E2E, no slot):** app da lane (`npm start`), Configuracoes com destino numa pasta local
  vazia (o bug nao depende de FAT32/USB). Catalogo, plataforma `xbox360`, `Saints Row - The Third (USA, Europe)` ->
  Instalar (metodo GOD); acompanhar na Fila ate terminar (download pelo Internet Archive; Hugging Face nao tem o jogo,
  Minerva costuma estar sem semeadores). Sinal: a tarefa termina `Ready`, o destino tem
  `Content/0000000000000000/5451086D/00007000/<hash>` e `<hash>.data/`, e o console do backend na Home mostra a linha
  `DISC LAYOUT [...]` da regra nova (`-> god`).
- **Controle positivo:** `deploy --at-base` e o mesmo caminho: a tarefa vai a `Error` com
  `disco de instalacao sem o conteudo que a tabela de compatibilidade espera (TitleID=5451086D disco=1): contentExtract: no content/ dir in ISO; raiz da ISO: cache/, ...`
  e nada e gravado no destino.
- **T3 regressao direcionada:** `disc_layout_test.go` inteiro (GTA V Disco 1 sem arvore continua erro, com arvore continua
  `content`; MGSV `(Disc 2)` god e `(Disc 1)` erro; AC4 Disc 2 xex; Batman content sem `default.xex`), `models`,
  `go test -count=1 ./...` em `src/server` e `npm --prefix src/electron-app run test:safety`, sem `fail` novo.
- **Falta para close (so o console prova):** o GOD da edicao comum abrir no console (criterio 1 do doc). Sem console de
  teste; fica para o cliente.

### Sessoes seguintes

- dev: effort high, ultrathink sim — pouco codigo, mas a regra decide o papel de disco de toda a tabela e o dev precisa
  pesar os casos medidos (manual: multidisco = `high`).
- teste (Aceitacao): download do IA da ISO inteira nas duas arvores (base e lane); IA fora do ar ou estagnado e
  ambiente, nao reprovacao.

## Revisao do planejamento (rodada 1)

**Resultado:** corrigida — diagnostico e task certos; a regex deixava passar discos de DLC em frances/espanhol e uma das duas mutacoes prometidas nao era pega pelo caso indicado.

### Correcoes
- Task `disco-unico-sem-content-vira-god`, regex de palavra de instalacao — deixava passar discos de DLC fora do
  ingles. Cenario: `Fallout 3 - Extension de Jeu - ... (France)` / `Fallout 3 - Pack de Expansion del Juego - ... (Spain)`
  (XEX `425307D5` disco 2, `{425307D5, 2}: content` na tabela) com dump sem arvore sairia GOD inutil, marcado pronto, em
  vez do erro de hoje; o plano afirmava "nenhum disco de instalacao passando". Prova: sonda Go com o
  `models.ExtractDiscInfo` real (`reports\<slug>-revisao-plano\probe`, `go run . <cache>`) -> os 4 nomes passam com a
  regex do plano (numero 0, `Subtitle` vazio) e os ingleses `Game Add-On Pack` nao; com `expansion|extension` os 4 caem
  e o que mais muda e so `Final Fantasy XI ... Expansion Pack` (sem linha na tabela, nunca chega ao ramo). Corrigido:
  regex `...|add-?on)\b` -> `...|add-?on|expansion|extension)\b`, caso de erro novo com o Fallout 3 (France) e a
  mutacao correspondente (rascunho, JSON `validacao`/`roteiro_e2e`, Tarefas e Provas do doc).
- Task `disco-unico-sem-content-vira-god`, mutacao "sem a checagem de numero" — o caso indicado nao a pega. Cenario: o
  dev tira a checagem de numero, o Full Package continua erro e a mutacao passa despercebida (teste que nao prova o que
  diz). Prova: sonda -> `Saints Row - The Third - The Full Package (USA, Europe) (Disc 1) (DLC Installer)` tem
  `disc=1 sub="DLC Installer" word=true`: barrado por `Subtitle` e pela palavra mesmo sem o numero; o
  `Metal Gear Solid V - The Phantom Pain (USA, Europe) (En,...,Ru) (Disc 1)` tem `disc=1 sub="" word=false`: so o numero
  o barra. Corrigido: "Full Package vira god" -> "o MGSV `(Disc 1)` do teste existente vira god; o Full Package nao pega
  essa" (rascunho, JSON `validacao`, Plano de teste do doc).
- Provas do doc — contagens refeitas com o `ExtractDiscInfo` real (o "sem numero" do planner contava
  `Official Xbox Magazine Game Disc 100` etc., que o parser recusa por ser > 20) e telemetria medida (o planner nao
  tinha consultado): 16045 e `TitleID=4B4D07F6 disco=1`, confirmando o TitleID que o teste usa. Sem efeito nas tasks.

### O que conferi
- `disc_layout.go::resolveISOInstallType` (l. 14-87) -> como o plano diz: ramo de falha cedo l. 61-77, erro da l. 72 com
  `nameDisc == 0`; fora do ramo nada muda. `disco=1` na mensagem so sai com o XEX lido (sem XEX `compatDiscNumber` vem
  do nome = 0), entao `execErr == nil` no caso real.
- Chamadores (`git grep resolveISOInstallType`): `pipeline.go:89` (ISO local), `pipeline.go:395` (IA), `digital.go:216`,
  `minerva.go:155`; todos propagam o erro; com `god` seguem para `requireInstallContentForISO` (Saints Row nao esta em
  `mandatoryInstallDiscs`) e conversao GOD. `gameName` e o nome do catalogo em todos (handler `/queue` e
  `FindLocalISO(gameName)`; a mensagem da telemetria traz o nome do catalogo).
- `models/compat.go` — linhas `{5451086D,1}`/`{4B4D07F6,1}`, `ExtractDiscInfo`, `discSubtitlePattern`: como o plano.
  `DiscCompat` tem mais um chamador que o plano nao cita, `helpers.go::isInstallDiscFolder` (pasta XEX): marca a pasta da
  edicao comum como disco de instalacao, mas com uma pasta so `FindXEXFolder` devolve `folders[0]` e
  `SiblingDiscFolders` pula a propria pasta: sem efeito para disco unico.
- Telemetria desde 2026-11-01 (comando nas Provas) -> so Saints Row (5) e o MGSV antigo (1) nessa mensagem.
- Catalogo: nenhum nome nu de MGSV, GTA V, Alien ou BF4 em `xbox360`/`minerva_xbox360`/`games.json` (todos com numero);
  nomes nus so no `hf_xbox360.json` (`Metal Gear Solid 5 The Phantom Pain`, `GTA 5`...), fonte que nao passa por
  `resolveISOInstallType`. A troca de lado do nome nu do MGSV (item 4 do rascunho) e coerente: a fixture e o disco jogavel.
- Checagem de `Subtitle`: na regra nova ela so barra sozinha papeis de disco jogavel (`(Game Disc)`, `(Disque de Jeu)`,
  `(Campaign)`; 42 entradas somando `xbox360`, `minerva_xbox360`, `games` e `hf_xbox360`), cujos XEX nao casam linha `content`; conservadora e sem caso de teste proprio, aceitavel.
- `go test -count=1 ./services/pipeline -run ResolveISOInstallType -v` na worktree -> 10 PASS (linha de base; nada
  escrito na worktree, `git status` so com docs de outros planners).
- Reserva: `disc_layout.go`, `disc_layout_test.go`, `docs/reference/multi-disc-compatibility.md` (secao "Playable
  continuation and special cases" existe, l. 105); sem rota/IPC/config; `CHANGELOG.md` fora da reserva pelo manual.
  Effort `high` + ultrathink bate com o manual (multidisco, `services/pipeline/`).

### Observacoes
- O `casador` do frontmatter (`(TitleID=5451086D disco=1)`) so reabre pela volta do Saints Row The Third; uma volta do
  Saints Row IV (`TitleID=4B4D07F6 disco=1`) nao reabre. Alargar ao texto comum da mensagem reabriria com os erros
  que continuam de proposito (disco de instalacao sem arvore). Fica como esta.
- `handlers.go::handleDiscInfo` (dica pre-download) continua mostrando `content` para a edicao comum (ja anotado pelo
  planner; sem falha medida).

## Roteiro E2E

**Caminho do usuario (T2):** app da lane (`npm start`); Configuracoes com destino numa pasta local vazia (o bug nao depende de FAT32/USB). Catalogo, plataforma `xbox360`, `Saints Row - The Third (USA, Europe)` -> Instalar com metodo GOD. Acompanhar na Fila ate terminar (download da ISO pelo Internet Archive; Hugging Face nao tem o jogo, Minerva costuma estar sem semeadores).

**Sinal do sintoma (controle positivo, `deploy --at-base`):** a tarefa vai para `Error` com `disco de instalacao sem o conteudo que a tabela de compatibilidade espera (TitleID=5451086D disco=1): contentExtract: no content/ dir in ISO; raiz da ISO: cache/, AvatarAssetPack ..., default.xex ..., videos/`; nada gravado no destino.

**Com o fix:** a tarefa termina `Ready`; o destino tem `Content/0000000000000000/5451086D/00007000/<hash>` e `<hash>.data/`; o console do backend na Home mostra a linha `DISC LAYOUT [...]` da regra nova (nome sem numero nem papel de disco, sem content/ -> god). Sem a mensagem de erro acima.

**Regressao direcionada (T3):** `go test -count=1 ./...` em `src/server` (em especial `services/pipeline/disc_layout_test.go`: GTA V Disco 1 `(Install)` sem arvore continua erro e com arvore continua content; MGSV `(Disc 2)` god e `(Disc 1)` erro; Full Package `(Disc 1) (DLC Installer)`, Dragon's Dogma `(Install Disc)`, BioShock Infinite `- Bonus Content Disc` e Fallout 3 `- Extension de Jeu - ... (France)` sem content/ continuam erro; AC4 Disc 2 xex) e `npm --prefix src/electron-app run test:safety`, sem fail novo.

**Ambiente / falta para close:** IA fora do ar, lento ou estagnado e ambiente, nao reprovacao (o maximo entao e o teste offline). O GOD abrir no console so o cliente prova (sem console de teste).
