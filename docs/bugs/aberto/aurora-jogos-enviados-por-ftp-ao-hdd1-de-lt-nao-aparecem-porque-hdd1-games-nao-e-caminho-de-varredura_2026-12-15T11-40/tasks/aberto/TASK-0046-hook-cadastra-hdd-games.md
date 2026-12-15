---
tipo: implementacao
demandas: [aurora-jogos-enviados-por-ftp-ao-hdd1-de-lt-nao-aparecem-porque-hdd1-games-nao-e-caminho-de-varredura_2026-12-15T11-40]
depende_de: []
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
