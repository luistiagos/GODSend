---
tipo: implementacao
demandas: [aurora-jogos-enviados-por-ftp-ao-hdd1-de-lt-nao-aparecem-porque-hdd1-games-nao-e-caminho-de-varredura_2026-12-15T11-40]
depende_de: []
integrado_em: 9a94aa077840057b1c55896fd7829d2058d31002
---
# Hook do pendrive cadastra `\Games` do HD interno como caminho de varredura da Aurora

## Objetivo

O jogo enviado por FTP ao HD interno (`Hdd1:\Games\...`, destino padrao de `src/server/infrastructure/ftp/client.go::TransferGame`
e `::TransferXEX`) tem de aparecer na Aurora do pendrive preparado pelo app sem o cliente cadastrar `Hdd1\Games` a mao no
Manage Paths. Hoje o hook `XboxCompanionReady.lua` so cadastra os caminhos do proprio pendrive. Leia a secao
"Planejamento" do doc do bug (causa raiz, provas, hipoteses descartadas) e, antes de editar o hook, `AGENTS.md` (item
`readyToPlayConfiguration.ts`) e `docs/READY-TO-PLAY-AURORA.md`.

## O que mudar

1. `src/electron-app/infrastructure/readyToPlayConfiguration.ts::generateAuroraReadyToPlayFilterLua`
   - Nova lista no Lua, ex. `HDD_GAME_PATHS = { { path = "\\Games", depth = 3 } }`, e uma funcao que percorre
     `FileSystem.GetDrives(false)` e devolve os drives cujo `MountPoint` em minusculas casa `^hdd%d+:` (pega `Hdd1:`,
     nunca `HddX:`/`System:`/`Flash:`) e tem `Serial` nao vazio.
   - Em `configureReadyToPlay()`, depois do laco de `READY_TO_PLAY_PATHS` (e so quando `findCompanionDrive()` achou o
     pendrive, como hoje), `ensureScanPath(path, <serial do HD>, depth)` para cada HD; mudanca soma em `pathsChanged`.
     Reusa `ensureScanPath`/`restartOnce`/guarda de reinicio sem alterar a logica deles: um reinicio so, mesmo com USB e
     HD mudando no mesmo boot; a mensagem de "caminhos recadastrados sem reiniciar" continua valendo.
   - Nao condicionar a existencia de `Hdd1:\Games\` (o FTP cria a pasta depois; caminho sem pasta e varredura vazia).
   - Lua 5.1 (sem `goto`, `//`, bit ops); comentario cita `[[aurora-jogos-enviados-por-ftp-ao-hdd1-de-lt-nao-aparecem-porque-hdd1-games-nao-e-caminho-de-varredura_2026-12-15T11-40]]`.
   - `READY_TO_PLAY_CONFIGURATION_VERSION` de `"7"` para `"8"` (obrigatorio: o conteudo gerado muda; e e o que leva o
     pendrive v7 a receber o aviso de configuracao antiga).
2. `src/electron-app/services/preparedDeviceCopy.ts::OUTDATED_CONFIGURATION_NOTICE.detail` — hoje diz so "DLCs e jogos
   Arcade podem nao funcionar"; com a v8, um pendrive v7 (que ja tem contpatch) receberia um motivo falso. Texto
   generico para leigo, ex.: "Alguns jogos podem nao aparecer ou nao funcionar no console (DLCs, jogos Arcade e os
   enviados pela rede para o HD do console) ate atualizar. Atualizar leva poucos minutos e nao apaga seus jogos: deixe
   “Formatar antes” desmarcado." Manter o que o teste exige (`nao apaga`, `Formatar antes`, `desmarcado`, sem
   "desbloqueio").
3. `src/server/infrastructure/ftp/client.go` — os dois comentarios "lands in the single folder Aurora scans by default"
   (em `TransferGame` e `TransferXEX`) passam a dizer a verdade: `Games` e a pasta que o hook do pendrive preparado
   cadastra no HD; Aurora sem esse hook precisa do caminho no Manage Paths. So comentario, nenhuma linha de codigo Go.
4. Doc-sync no mesmo commit: `AGENTS.md` (item `readyToPlayConfiguration.ts`: caminhos cadastrados agora incluem
   `\Games` depth 3 em cada `HddN:` com o serial do HD), `docs/READY-TO-PLAY-AURORA.md` (passo 4 da "Sequencia no
   console"; `v7` -> `v8` nos nomes de marca), `docs/features.md` linha ~91 ("the folder Aurora scans" -> o hook do
   pendrive cadastra). `CHANGELOG.md` `[Unreleased]` / `### Fixed` com o porque e o link do doc do bug. Sem subir versao
   do app.

## Teste que prova (harness ja existente: fengari + sql.js em `tests/unit/readyToPlayConfiguration.test.cjs`)

- Trocar `v7` por `v8` nas assercoes existentes.
- Tornar a lista de drives do console falso configuravel (hoje `GetDrives` devolve fixo `Game:`/`Usb0:`), sem mudar os
  cenarios antigos.
- Cenarios novos:
  1. `Hdd1:` com serial `HDD999` presente: 1o boot grava 3 linhas (`\games`, `\Content\...` do pendrive e `\Games`
     depth 3 com `DeviceId` `HDD999`) e reinicia 1 vez; 2o boot nao reinicia e nao duplica.
  2. Sem HD: exatamente as 2 linhas de hoje (o teste "grava profundidades 3 e 2" continua verde sem mudanca).
  3. `HddX:` e `Hdd1:` com serial vazio: nenhuma linha de HD.
  4. Linha manual do cliente `\Games` com o serial do HD e depth 7 (ou caixa diferente `\games`): vira depth 3, sem
     segunda linha.
  5. Pendrive nao identificado (sem marcador): nenhuma linha, nem do HD.
  6. Pendrive ja configurado (v8, USB ok) e o HD aparece depois: 1 reinicio so; se a linha do HD nao persistir, a guarda
     impede o laco (mesmo padrao de "cadastro que nao persiste nao reinicia em laco").
- `preparedDeviceCopy.test.cjs`: assercao de que o `detail` cita o envio pela rede/HD alem das exigencias atuais.
- Mutacao: tirar a chamada do HD em `configureReadyToPlay` tem de derrubar os cenarios 1, 4 e 6.

## Validacao (modo lote)

Na lane: `npm --prefix src/electron-app run test:safety` (tsc + renderer typecheck + `node --test tests/unit/*.test.cjs`)
sem `fail` novo (linha de base: 0 fail) e `go test -count=1 ./...` em `src/server` rc 0; build do helper rc 0; a mutacao
acima falhando. Conferir no Lua gerado (`node -e` sobre o `.js` compilado) que `luaparse` 5.1 aceita (ja e teste).

## Plano de teste da task

- Offline: os cenarios acima.
- E2E (Aceitacao): o `## Roteiro E2E` do doc do bug (preparo do pendrive de teste e o hook gravado nele executado no
  console falso; aviso de configuracao antiga para pendrive v7).
- Falta para close (so o console prova): FTP de um jogo ao `Hdd1:` de um LT e ele listar na Aurora apos o reinicio, sem
  Manage Paths. `fecha_por: dono`.

## Observacoes

- Quem roda a Aurora do proprio HD (RGH sem o pendrive do app) nao recebe hook: continua precisando do caminho no
  Manage Paths. Nao ha conserto previsivel aqui (o app nao sabe onde a Aurora do cliente esta).
- Jogo enviado com a Aurora ja aberta so aparece apos Scan Now ou reinicio (a Aurora varre no boot com AutoScan). O
  texto da fila/guia sobre isso e outro assunto.
- Num RGH com `Hdd1:\Games` cheio, o 1o boot com o pendrive v8 passa a varrer esses jogos tambem (depth 3, limitado).
- Sem `pcall` proprio em volta do trecho do HD: tudo o que ele usa (`FileSystem.GetDrives(false)`, os campos
  `MountPoint`/`Serial`, `ensureScanPath`) ja roda antes, em `findCompanionDrive()` e no laco do pendrive; um erro ali
  teria abortado antes. Se o revisor preferir o isolamento, e uma linha.
- Na sessao dev rodei `npx tsc -p .` direto uma vez (fora do helper, contra a regra do prompt) para compilar o `.js` do
  teste; so escreve os `.js` gitignored ao lado dos `.ts`. Dali em diante so `test:safety` e o `build` do helper.
- (revisao, rodada 1) Com `customGodPath`/`customXexPath` configurado em Configuracoes, o FTP grava fora de `Games`
  (`client.go::TransferGame`/`::TransferXEX`) e o hook continua cadastrando so `\Games`; nenhum relato de cliente LT com
  caminho personalizado, entao fica como nota, nao como achado.

## Correção (pipeline 20261215-1901, rodada 1)

- `src/electron-app/infrastructure/readyToPlayConfiguration.ts::generateAuroraReadyToPlayFilterLua`:
  - `HDD_GAME_PATHS = { { path = "\\Games", depth = 3 } }` e `findInternalHardDriveSerials()`: percorre
    `FileSystem.GetDrives(false)` e devolve o `Serial` de cada drive cujo `MountPoint` em minusculas casa `^hdd%d+:` e
    tem serial nao vazio (pega `Hdd1:`; `HddX:`, `System:`, `Flash:`, `Game:`, `Usb0:` ficam de fora).
  - `configureReadyToPlay()`: depois do laco de `READY_TO_PLAY_PATHS` (logo, so quando `findCompanionDrive()` achou o
    pendrive), `ensureScanPath(path, <serial do HD>, depth)` para cada HD; o resultado soma em `pathsChanged`.
    `ensureScanPath`, `restartOnce`, a guarda `.restart`, `ensureAutoScanEnabled` e `skipInterruptedTitleUpdateScan` nao
    mudaram: USB e HD mudando no mesmo boot reiniciam uma vez; cadastro do HD que nao persiste cai no
    "caminhos recadastrados sem reiniciar".
  - Nao depende de `Hdd1:\Games\` existir. Lua 5.1 (o teste `luaparse` 5.1 continua verde).
  - `READY_TO_PLAY_CONFIGURATION_VERSION` 7 -> 8 (marcador, `.restart` e `.tuscan` viram `v8`).
- `src/electron-app/services/preparedDeviceCopy.ts::OUTDATED_CONFIGURATION_NOTICE.detail`: "Alguns jogos podem nao
  aparecer ou nao funcionar no console ate atualizar (DLCs, jogos Arcade e os enviados pela rede para o HD do console).
  Atualizar leva poucos minutos e nao apaga seus jogos: deixe “Formatar antes” desmarcado." (o pendrive v7 ja tem
  contpatch; o texto antigo daria um motivo falso).
- `src/server/infrastructure/ftp/client.go::TransferGame` / `::TransferXEX`: so o comentario ("the single folder Aurora
  scans by default" -> o hook do pendrive cadastra `\Games` no HddN:; outra Aurora precisa do Manage Paths). Nenhuma
  linha de codigo Go.
- Doc-sync: `AGENTS.md` (item `readyToPlayConfiguration.ts`), `docs/READY-TO-PLAY-AURORA.md` (passo 4 da sequencia,
  passo 5 do roteiro de teste no console, `v7` -> `v8` nos nomes de marca, historico de escopo), `docs/features.md`
  (as duas frases "the folder Aurora scans", linhas 82 e 91), `CHANGELOG.md` `[Unreleased]` / `### Fixed`.
- Testes (`tests/unit/readyToPlayConfiguration.test.cjs`): `v7` -> `v8`; `GetDrives` do console falso le
  `console.drives` (padrao `Game:`/`Usb0:`, cenarios antigos intactos); assercoes estaticas de `\\Games` depth 3 e do
  padrao `^hdd%d+:`; cenarios novos 1, 3, 4 (`\Games` e `\games` depth 7, e a mesma linha de outro aparelho intacta),
  5 e 6 da task (o 2 e o teste antigo "grava profundidades 3 e 2", sem mudanca). `preparedDeviceCopy.test.cjs`: o
  `detail` cita "pela rede", "HD do console" e "nao aparecer".
- Ajuste ao plano de teste: nenhum. Os rows do pendrive sao gravados com o serial do `Game:` (`_ABC123`), como ja era;
  o teste novo compara com isso.

## Estado

- Feito: hook, versao 8, aviso, comentario Go, docs, CHANGELOG e testes (commit `17440d58`); validacao individual
  verde (abaixo).
- Proximo passo: `python <helper> entregar --bug TASK-0046` (abre a revisao xhigh). Reprovada, os achados vem em
  `## Revisao (rodada N)`.

## Validacao

Na lane `wt-2`, branch `bugfix/TASK-0046`, sobre `afb97587` + o fix `17440d58`:

- `python pipeline.py --projeto ... build --bug TASK-0046` -> **rc 0** (`build:server` x64/ia32 verificados, `tsc`,
  `renderer:typecheck`).
- `go test -count=1 ./...` em `src/server` -> **rc 0**, 12 pacotes `ok`.
- `npm --prefix src/electron-app run test:safety` -> **rc 0, 607 tests, 607 pass, 0 fail** (linha de base 0 fail).
  Inclui o `luaparse` 5.1 sobre o Lua gerado e os cenarios antigos do hook (TUScanAtBoot, ScanAutoStart, laco).
- `node --test tests/unit/readyToPlayConfiguration.test.cjs` -> 23 pass / 0 fail (5 cenarios novos de HD).
- **Mutacao** (no `.js` compilado, restaurado depois): trocar
  `if ensureScanPath(scanPath.path, hddSerial, scanPath.depth) then pathsChanged = true end` por um no-op ->
  **3 fail**, exatamente os cenarios 1 ("HD interno presente..."), 4 ("caminho do HD cadastrado a mao...") e 6
  ("HD que aparece num pendrive ja configurado..."). Outras duas: `^hdd%d+:` -> `^hdd` = 2 fail; sem
  `serial ~= ""` = 1 fail (cenario 3).
- Primeira rodada (antes do build): `test:safety` 1 fail em `verifyGoBinaries.test.cjs` (`expand('windows-all')`
  exige `dist/godsend-windows-x64.exe`, que a lane ainda nao tinha) e `go test` com 2 fail de tempo em
  `services/pipeline` (`TestDownloadViaTorrentStallsWhenAria2cOmitsETA` 3,9 s; `TestWaitForLocalDevice...` 60 s), com
  as duas suites rodando ao mesmo tempo. Isolados passaram em 0,5 s, e a rodada sequencial acima ficou toda verde.
  Nenhum dos dois toca codigo desta task (no Go so mudou comentario).

## Revisao (rodada 1)

**Resultado:** aprovada. Nenhum achado bloqueante. Rodei o hook da lane e o da base num console falso com o esquema real
da Aurora e os mounts reais do `debug.log`. A base nao cadastra o HD, que e o sintoma. A lane cadastra `\Games` depth 3
com o serial do HD, reinicia uma vez e fica estavel. Nao ha laco quando a linha nao persiste.

### Achados
- **menor** `src/electron-app/tests/unit/readyToPlayConfiguration.test.cjs:116` — o esquema falso do harness
  (`ScanPaths (Id, Path TEXT, DeviceId TEXT, ...)`) nao e o da Aurora. No `default.xex` 0.7b decifrado (string em
  `0x821482fc`) o esquema e `Path TEXT COLLATE NOCASE, DeviceId TEXT COLLATE NOCASE, ..., UNIQUE (DeviceId, Path)`, em
  `Config`. Isto nao muda nenhum resultado desta task: rodei os mesmos cenarios na sonda com o esquema real e deu o mesmo
  (abaixo), sem erro de `INSERT` nem com a linha manual minuscula. Alinhar o esquema do harness ao real e melhoria de
  teste; nao reprova.
- **menor** `src/electron-app/infrastructure/readyToPlayConfiguration.ts:142` (`ensureScanPath`, sem mudanca) — o
  casamento com a linha manual do cliente compara o `path` inteiro. Caixa nao importa, mas a barra final sim: se a
  Aurora guardar o caminho do Manage Paths como `\Games\` (o FreeStyle do pacote guarda `\games\`, em
  `apps/FreeStyle/Data/Databases/settings.db`), a v8 insere uma segunda linha `\Games` para o mesmo HD. A sonda T4
  mostra isso. Os itens da Aurora sao unicos por `(Directory, Executable, ScanPathId)` (`0x82147f54`), entao o efeito
  provavel seria o jogo listado duas vezes. **Nao provado:** o formato que a Aurora grava nao aparece em nenhum artefato
  daqui. O unico indicio da Aurora aponta para sem barra: a transcricao do print do cliente no doc do bug (`[237013]`)
  traz `Hdd1\Games` e `Usb0\games`, e esta ultima e a linha do hook, gravada sem barra. Por isso a frase "uma linha
  manual `Hdd1\Games` so tem a profundidade ajustada", no `docs/READY-TO-PLAY-AURORA.md` passo 4 e no CHANGELOG, vale
  para a linha sem barra final. Para o close no console: num cliente que cadastrou `Hdd1\Games` a mao, conferir que
  depois da v8 o Manage Paths mostra uma linha so. Se aparecerem duas, o conserto e comparar sem a `\` final.
- **menor** `src/electron-app/infrastructure/readyToPlayConfiguration.ts:57` — com `depth = 3`, a Aurora tambem entra
  nas pastas `<MediaID>.data\` do GOD enviado por FTP. O `client.go::TransferGame` grava
  `Games\<nome> - <TID>\00007000\<MediaID>`: o cabecalho fica no nivel 2 e os `Data0000...` no nivel 3. E o custo que o
  `AGENTS.md` evitou no `\Content` do USB com `depth = 2`. O planning escolheu 3 de proposito (o mesmo do `\games`,
  cobre XEX, multidisco e copias manuais no `Hdd1:\Games`), e o HD interno e SATA, nao USB 2.0. Fica como nota; nao
  reprova.

### O que rodou
- `python pipeline.py --projeto C:\projects\Downloader-XBOX360-XEX-HDD-Games build --bug TASK-0046` -> `BUILD_RC=0`
  (`build:server` x64/ia32 com `[verify]` ok, `tsc`, `renderer:typecheck`). Log:
  `C:\projects\.pg-xbox360\reports\TASK-0046-revisao\build.log`.
- `npm --prefix src/electron-app run test:safety` -> rc 0, `tests 607 / pass 607 / fail 0` (base 0 fail). Inclui o
  `luaparse` 5.1 sobre o Lua gerado e os cenarios antigos do hook. Log: `...\TASK-0046-revisao\test-safety.log`.
- `go test -count=1 ./...` em `src/server` (rodado depois do `test:safety`, nao junto) -> rc 0, 12 pacotes `ok`. Log:
  `...\TASK-0046-revisao\go-test.log`.
- **Mutacao** (copia fora da worktree, `...\TASK-0046-revisao\mut\`, com `NODE_PATH` no `node_modules` da lane): troquei
  `if ensureScanPath(scanPath.path, hddSerial, scanPath.depth) then pathsChanged = true end` por `local _ = scanPath` no
  `.js` compilado -> `tests 23 / pass 20 / fail 3`. Os 3 que falham sao "HD interno presente...", "caminho do HD
  cadastrado a mao..." e "HD que aparece num pendrive ja configurado...", ou seja, os cenarios 1, 4 e 6. A mesma copia
  sem a mutacao da 23/23.
- **Sonda do cenario** `...\TASK-0046-revisao\sonda_hdd.cjs` (saidas em `sonda-lane.txt` e `sonda-base.txt`). Roda o
  Lua gerado no fengari com `sql.js` e o esquema real (`Config.ScanPaths`, `NOCASE`, `UNIQUE (DeviceId, Path)`). Os
  drives sao os do `apps/Aurora/Data/Logs/debug.log.last`: `Hdd1:` `3353...2020`, `HddX:`, `SysExt:`, `OnBoardMU:`,
  `Flash:`, `System:`, `Usb0:`, e `Game:` com `_` apontando para `\Aurora`, de modo que o candidato e o `Usb0:`, como no
  console. Sao 5 boots, com o TU concluido depois do 2o. A base e o `.ts` de `afb97587`, transpilado so na pasta da
  sonda.
  - T1 (o caso do chamado: LT com HD, pendrive novo). A base grava so `\games`/`\Content` do USB, nenhuma linha do HD:
    e o sintoma. A lane grava as duas do USB e mais `\Games | HDD | 3`. Boots `b1:r1+G b2:r0 b3:r0 b4:r0 b5:r0`: um
    reinicio, e a marca some no 2o boot.
  - T2 (sem HD): a lane da exatamente as 2 linhas da base.
  - T3 (as linhas manuais do #607: `\Games` depth 7 e `\Games\Brazukas Prem`): `\Games` vira 3 sem segunda linha, e
    `Brazukas Prem` fica intacta. 1 reinicio.
  - T5 (`\games` minusculo manual no HD, depth 5): vira 3, sem erro de `UNIQUE`.
  - T6 (a linha do HD apagada antes de cada boot): `b1:r1+G b2..b6:r0+G`, sem laco. A marca fica, como no desenho de
    hoje para cadastro que nao persiste.
  - T4: o achado menor da barra final.
- **Sonda do aviso** `...\TASK-0046-revisao\sonda_aviso_v7.cjs` (`sonda-aviso-v7.txt`) sobre os `.js` da lane. Com so o
  `ready-to-play-v7.marker`, `hasOutdatedReadyToPlayConfiguration` da `true`; com v7 e v8 juntos, `false`. O `detail`
  novo cita a rede e o HD.
- **Formato do `deviceid` do HD.** Decifrei o `default.xex` com `...\TASK-0046-revisao\decrypt_aurora.cjs`, pelo
  procedimento do bug do #301. A Aurora junta `ScanPaths.DeviceId = MountedDevices.DeviceId` (`0x82149eec`). No
  FreeStyle do pacote, `MountedDevices` tem `('33533633...2020', 'Hdd1:')` e a `ScanPaths` do HD usa esse mesmo serial.
  O `debug.log` da Aurora no HD loga `Hdd1:` com o mesmo `3353...2020`. Logo, o `Serial` que o hook le de
  `GetDrives(false)` para o `Hdd1:` e o `deviceid` que a Aurora espera, pelo mesmo mecanismo que ja funciona em producao
  para o `Usb0:`.

### Regressao conferida
- Pendrive sem HD (os 2 caminhos do USB e as profundidades 3/2): teste antigo "grava profundidades 3 e 2" verde, e a
  sonda T2 da a mesma saida na lane e na base.
- Reinicio protegido, laco, `ScanAutoStart` e varredura de TU: os testes antigos do hook estao verdes no `test:safety`.
  A sonda T6 cobre o HD que nao persiste.
- Preparo que grava o hook: o call-site `fixedBadAvatarPreparationService.ts:882-925` grava o Lua e o marcador novos, e
  o escopo da transacao (`badavatar-`/`rgh-only-ready-to-play-v${VERSION}`) segue a versao. Por isso o diario do
  pendrive v7 nao recusa o plano novo, o mesmo caminho das subidas v4..v7.
- Aviso de configuracao antiga: o renderer so exibe o texto (`BadAvatarUsbPage.tsx:451/719`, `HomePage.tsx:967`), e
  os testes de `preparedDeviceState` (marcador antigo, atual e em maiusculas) estao verdes. A sonda do aviso confirma o
  v7.
- Backend Go: so mudaram comentarios em `client.go`, e o `go test` esta verde.
- Diff dentro da reserva (mais CHANGELOG e o doc da task). A versao do app nao subiu, como pede o manual.
