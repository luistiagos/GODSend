---
tipo: implementacao
demandas: [badavatar-pendrive-antigo-nunca-recebe-launch-ini-com-contpatch-e-licpatch_2026-12-14T13-00]
depende_de: []
integrado_em: e5daadf54a1a109384a14f27f1896d5e00587e87
---
# Marcar na lista de dispositivos o pendrive/HD preparado com configuracao de versao anterior (marcador ready-to-play-v<N> antigo)

Demanda: `docs/bugs/aberto/badavatar-pendrive-antigo-nunca-recebe-launch-ini-com-contpatch-e-licpatch_2026-12-14T13-00/` (leia a
secao `## Planejamento` do doc: causa raiz, provas e hipoteses descartadas).

## Objetivo

Hoje `preparedDeviceState.ts::preparedByThisApp` aceita qualquer `ready-to-play-v\d+.marker` e nada informa a UI que o
`launch.ini`/hook Lua do dispositivo e de versao anterior (sem `contpatch/xblapatch/licpatch`, que so entraram na v6;
a atual e `READY_TO_PLAY_CONFIGURATION_VERSION = "7"`). Esta task so DETECTA e expoe um booleano; a UI e a task
`avisar-e-atualizar-configuracao-antiga-na-ui`.

## O que mudar

1. `src/electron-app/services/preparedDeviceState.ts` — exportar
   `hasOutdatedReadyToPlayConfiguration(driveRoot: string): Promise<boolean>`:
   - `true` somente quando `.xbox-downloader/` tem ao menos um arquivo que casa `MARKER_PATTERN` **e** NAO tem o
     marcador atual (nome de arquivo de `READY_TO_PLAY_MARKER_PATH`, de `infrastructure/readyToPlayConfiguration.ts`,
     comparando sem diferenciar maiusculas — FAT32);
   - sem pasta, sem marcador, ou erro de leitura -> `false` (nunca lanca; a varredura roda a cada 5 s);
   - reaproveitar `deviceRoot`/`devicePath` do mesmo arquivo; um so `readdir`.
   - NAO alterar `detectPreparedDeviceState`, `MARKER_PATTERN` nem `canSkipPreparation` (invariantes do AGENTS.md:
     "qualquer versao do marcador conta" para o ESTADO; a desatualizacao e informacao a parte).
2. `src/electron-app/services/badAvatarUsbService.ts` — `UsbDriveInfo` ganha `readyToPlayOutdated?: boolean`; em
   `listFat32UsbDrives`, depois de `drive.preparedState = await detectPreparedDeviceState(...)`, preencher
   `drive.readyToPlayOutdated = await hasOutdatedReadyToPlayConfiguration(drive.rootPath)` **so** quando
   `preparedState` e `preparado-bloqueado-lt` ou `preparado-rgh` (nos demais, `false`). Comentario cita
   `[[badavatar-pendrive-antigo-nunca-recebe-launch-ini-com-contpatch-e-licpatch_2026-12-14T13-00]]`.
3. `src/electron-app/tests/unit/preparedDeviceState.test.cjs` — casos novos (padrao `temp(t)`/`write` do arquivo):
   so `ready-to-play-v5.marker` -> `true`; `v5` + marcador atual -> `false`; so marcador atual -> `false`; sem
   `.xbox-downloader` -> `false`; marcador atual em maiusculas (`READY-TO-PLAY-V7.MARKER`) -> `false`; arquivo
   `ready-to-play-v5.restart` sozinho (nao e marcador) -> `false`. Use a constante exportada para o nome atual, nao `v7`
   fixo, para o teste nao quebrar na v8.

## Teste que prova

`npm --prefix src/electron-app run test:safety` verde, com os casos acima no `preparedDeviceState.test.cjs`.

## Plano de teste da task

- Offline: os casos de unidade acima. Sem UI nesta task (o campo so aparece na tela na task seguinte); o E2E da demanda
  esta no `## Roteiro E2E` do doc.
- Regressao: os testes existentes de `preparedDeviceState.test.cjs`, `preparedUsbDetection.test.cjs` e
  `consoleCrashReportOnConnect.test.cjs` seguem verdes (o estado e o criterio de marcador do crashlog nao mudam).

## Fora do escopo

- Pendrive com perfil do exploit e sem marcador nenhum (pacote de terceiros): nao e marcado.
- CHANGELOG: entrada em `## [Unreleased]` / `### Fixed` so na task da UI (esta nao muda nada visivel); versao nao sobe.

## Correcao (pipeline 20261215-0214, rodada 1)

Commit `f82f5031`.
- `src/electron-app/services/preparedDeviceState.ts::hasOutdatedReadyToPlayConfiguration`: novo export. Um `readdir` de
  `.xbox-downloader/`; `true` so se ha arquivo que casa `MARKER_PATTERN` e nenhum com o nome de
  `READY_TO_PLAY_MARKER_PATH` (comparacao em minusculas). Erro/sem pasta -> `false`. `detectPreparedDeviceState`,
  `MARKER_PATTERN` e `canSkipPreparation` intocados. Import novo de `infrastructure/readyToPlayConfiguration` (que nao
  importa nada: sem ciclo).
- `src/electron-app/services/badAvatarUsbService.ts::UsbDriveInfo.readyToPlayOutdated?` e `listFat32UsbDrives`:
  preenchido so para `preparado-bloqueado-lt`/`preparado-rgh`; nos demais `false`.
- `src/electron-app/tests/unit/preparedDeviceState.test.cjs`: 6 casos novos (v5 -> true; v5+atual, so atual, sem pasta,
  atual em maiusculas, so `.restart` -> false), usando `READY_TO_PLAY_MARKER_PATH` exportado (sem `v7` fixo).

## Validacao

- `npm --prefix src/electron-app run test:safety` (tsc + renderer:typecheck verdes; `node --test`): **570 testes, 569
  pass, 1 fail**. Os 6 casos novos passam. A unica falha e
  `verifyGoBinaries.test.cjs` "expand('windows-all') expands to all present windows targets": `scripts/verify-go-binaries.js::expand`
  so inclui `windows-x64` se `dist/godsend-windows-x64.exe` existe, e a lane ainda nao tem `dist/` buildado (so
  `dist/tools`). Ambiente, nao o fix: o `entregar` builda antes dos testes. (`build --bug TASK-0033` do helper recusa
  com "bug desconhecido no ledger" no modo lote.)
- Regressao: `node --test tests/unit/preparedDeviceState.test.cjs tests/unit/preparedUsbDetection.test.cjs
  tests/unit/consoleCrashReportOnConnect.test.cjs` (em `src/electron-app`): 37 tests, 37 pass, 0 fail.

## Estado

Feito: codigo, testes, validacao. Falta: `entregar --bug TASK-0033` (o build dele gera o `dist/` que o teste do
`verifyGoBinaries` espera). CHANGELOG fica para a task da UI (fora do escopo desta).
