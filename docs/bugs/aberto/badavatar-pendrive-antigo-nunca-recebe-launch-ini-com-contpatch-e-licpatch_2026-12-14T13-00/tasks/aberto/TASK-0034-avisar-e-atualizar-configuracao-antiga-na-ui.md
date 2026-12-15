---
tipo: implementacao
demandas: [badavatar-pendrive-antigo-nunca-recebe-launch-ini-com-contpatch-e-licpatch_2026-12-14T13-00]
depende_de: [TASK-0033]
---
# Avisar na Home e na tela BadAvatar USB que a configuracao do pendrive e antiga e levar ao preparo sem formatar

Demanda: `docs/bugs/aberto/badavatar-pendrive-antigo-nunca-recebe-launch-ini-com-contpatch-e-licpatch_2026-12-14T13-00/` (leia a
secao `## Planejamento` e o `## Roteiro E2E` do doc). Depende de `detectar-configuracao-antiga-no-pendrive`, que poe
`readyToPlayOutdated: boolean` em cada dispositivo de `tools:badavatar-list-drives` (`badAvatarUsbService.ts::listFat32UsbDrives`).

## Objetivo

O cliente do chamado #546 viu "Pendrive com o desbloqueio BadAvatar detectado!", pulou a preparacao e o `launch.ini`
antigo (sem `contpatch/xblapatch/licpatch`) ficou no pendrive para sempre. Com o campo novo, a UI deve:
(a) avisar, em portugues simples, que a configuracao do console no pendrive e de uma versao antiga do app e que DLCs e
jogos Arcade podem nao funcionar; (b) oferecer UM botao que leva ao preparo **sem formatar** (o "Preparar" que ja
existe regrava `launch.ini`, marcador e hook Lua pelo escritor transacional e nao apaga jogos — ver Causa raiz no doc).

## O que mudar

1. `src/electron-app/services/preparedDeviceCopy.ts` — constante nova (ex.: `OUTDATED_CONFIGURATION_NOTICE`
   `{ title, detail, action }`) no mesmo arquivo dos outros textos. Regras: nao afirmar "desbloqueio" (regra do topo do
   arquivo); dizer que NAO apaga os jogos e que NAO e para marcar "Formatar antes"; leigo (AGENTS.md item 7). Sugestao:
   titulo "A configuracao deste pendrive e de uma versao antiga do app"; detalhe "DLCs e jogos Arcade podem nao
   funcionar no console ate atualizar. Atualizar leva poucos minutos e nao apaga seus jogos: deixe "Formatar antes"
   desmarcado."; acao "Atualizar a configuracao do pendrive".
2. `src/electron-app/tests/unit/preparedDeviceCopy.test.cjs` — asserts: o texto existe, nao contem "desbloqueio", contem
   "nao apaga" (ou equivalente com acento) e cita "Formatar antes".
3. `src/electron-app/renderer/components/HomePage.tsx`, passo `prepared-detected` (L926-1000): quando o dispositivo
   Xbox 360 detectado (`detectedDrives`, o mesmo `find` de `preparado-bloqueado-lt | preparado-rgh` do botao "Ver Jogos
   Instalados") tem `readyToPlayOutdated === true`, mostrar o aviso ambar (mesmo visual dos avisos ambar do app) e um
   botao com o texto `action` que: define `selectedUnlockMode` pelo estado daquele dispositivo
   (`preparado-rgh` -> `true` = RGH; `preparado-bloqueado-lt` -> `false` = Bloqueado/LT) e vai para `wizardStep "usb"`
   (o `BadAvatarUsbPage` embutido com `startAtPreparation` + `initialIsRghOnly` abre direto no passo de preparo; o
   `formatDrive` comeca `false`). Confira `goToMethod` (L421) e o efeito de passo inicial do `BadAvatarUsbPage`
   (L213-224) antes de escolher o caminho; nao marque "Formatar antes" nem pule a confirmacao dos requisitos.
   O titulo verde "desbloqueio detectado" continua (o exploit esta la); o aviso vem abaixo do resumo.
4. `src/electron-app/renderer/components/BadAvatarUsbPage.tsx`: tipo `UsbDrive` ganha `readyToPlayOutdated?: boolean`;
   no passo `detect` (L421-460), se o dispositivo elegivel tem `readyToPlayOutdated`, mostrar o aviso (o botao
   "Preparar pendrive/HD" que ja existe e o caminho); no passo `preparation`, abaixo do selo `DEVICE_STATE_BADGE`
   (L679-695), mostrar o mesmo aviso quando `selectedDevice?.readyToPlayOutdated`.
5. `CHANGELOG.md` `## [Unreleased]` / `### Fixed`: o porque, os `arquivo::simbolo` das duas tasks e o link do doc. Versao
   NAO sobe (manual do projeto). Sem rota/IPC/servico novo: doc-sync nao se aplica, mas acrescente uma frase no item
   `preparedDeviceState.ts` do `AGENTS.md` sobre `hasOutdatedReadyToPlayConfiguration`/`readyToPlayOutdated` (o aviso e
   informacao, nao muda o estado nem o `canSkipPreparation`).

## Teste que prova

- `npm --prefix src/electron-app run test:safety` verde (inclui `tsc` + `renderer:typecheck` + o teste do texto).
- E2E da demanda (Aceitacao, `## Roteiro E2E` do doc): aviso aparece com marcador v5, some depois do preparo sem
  formatar, `launch.ini` regravado com os 3 patches, jogo de teste preservado.

## Plano de teste da task

- Offline: `test:safety` (acima).
- E2E: o `## Roteiro E2E` do doc (pendrive de teste serial `247700023090`), roda uma vez na Aceitacao.
- Regressao: pendrive com marcador atual nao mostra aviso; fluxo Xbox One/Series (Xenia) e `jogos-apenas` sem aviso.

## Fora do escopo

- Regravar a configuracao em segundo plano ou criar canal IPC novo (descartado no Planejamento).
- Mudar `canSkipPreparation`, `PreparedDeviceState` ou os textos existentes de "desbloqueio detectado".

## Estado

### Analise (dev, execucao 20261215-0214)

Simbolos abertos:
- `services/badAvatarUsbService.ts::UsbDriveInfo.readyToPlayOutdated` (L55) — da TASK-0033 (f82f5031), ja na base; so e `true` para `preparado-bloqueado-lt | preparado-rgh` (L530-533).
- `renderer/components/HomePage.tsx::checkPreparedDevice` — o poll de 5 s chama `setWizardStep(nextStepAfterPreparedUsbScan(current, ...))`; `services/preparedUsbDetection.ts::nextStepAfterPreparedUsbScan` (L148-162) so mexe em `checking-prepared` e `unlock`: no passo `usb` devolve `current`, entao o poll nao tira o cliente do preparo depois do clique.
- `HomePage.tsx::goToMethod` (L421) vai para `method` (escolha USB/Rede): NAO serve para o botao; o botao vai direto a `wizardStep "usb"`. O "Voltar" do passo `usb` (`backAction || goToMethod`) leva a `method`, como hoje.
- `BadAvatarUsbPage.tsx` efeito de passo inicial (L209-219): `startAtPreparation && initialIsRghOnly !== null` -> `preparation`; com `selectedUnlockMode` definido antes do clique, abre no preparo. `formatDrive` comeca `false` (L122); `requirementsAccepted` comeca `false` e `canPrepare` exige aceitar os requisitos em LT: nada e pulado.
- `BadAvatarUsbPage.tsx` selecao inicial (`refreshDrives`, L164-170): primeiro dispositivo `safety.allowed`. Nao ha prop de dispositivo inicial; com mais de um pendrive conectado pode vir outro selecionado (ver Observacoes); o aviso abaixo do selo e por `selectedDevice`, entao o cliente ve qual dispositivo tem a configuracao antiga.
- `preparedDeviceCopy.ts` — regra do topo: so `preparado-bloqueado-lt` afirma desbloqueio; o aviso novo vale para LT e RGH, entao nao cita "desbloqueio".

Plano: `OUTDATED_CONFIGURATION_NOTICE {title, detail, action}` em `preparedDeviceCopy.ts`; HomePage `prepared-detected`: aviso ambar + botao (define `selectedUnlockMode` pelo estado do dispositivo e vai a `usb`); BadAvatarUsbPage: tipo ganha o campo, aviso no `detect` e abaixo do selo; teste do texto; AGENTS.md item `preparedDeviceState.ts`; CHANGELOG.

Proximo passo: implementar e rodar `npm --prefix src/electron-app run test:safety`.
