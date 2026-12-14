# Pendrive preparado por versao antiga e declarado "desbloqueio detectado" e nunca recebe o launch.ini atual (sem contpatch/licpatch/xblapatch)

- **Origem:** achado lateral do pipeline em badavatar-jogos-xex-pedem-senha-do-xbox-live-ao-abrir-pela-aurora-e-god_2026-12-10T13-50 (execução 20261214-1244)

- **Origem:** achado lateral do pipeline em `badavatar-jogos-xex-pedem-senha-do-xbox-live-ao-abrir-pela-aurora-e-god_2026-12-10T13-50` (planning, execucao 20261214-1244)
- **Classe:** falha funcional (correcao publicada que nao chega a quem ja tinha o pendrive)
- **Severidade provisoria:** P2

## O que se viu

O cliente do chamado #546 preparou o pendrive em 2026-09-06 (layout sem `launch.ini`). Em 2026-12-07 baixou o
`xboxcompanion.exe` do dia, recebeu *"Pendrive com o desbloqueio BadAvatar detectado!"* e manteve o pendrive
antigo (`[225349]`, `[225351]`). Nada no app regrava a configuracao do console nesse caminho.

## Evidencia no codigo (HEAD da execucao 20261214-1244, 3f8c9e0e)

- `src/electron-app/services/preparedDeviceState.ts` (L23-27): *"Qualquer versao do marcador conta"*
  (`MARKER_PATTERN = /^ready-to-play-v\d+\.marker$/i`); `preparado-bloqueado-lt` depende so do perfil do exploit +
  `BadUpdatePayload/default.xex`. Um pendrive com o marcador v5 (ou sem `launch.ini`) e tratado como pronto e a UI
  oferece pular a preparacao (`canSkipPreparation()`).
- `generateReadyToPlayLaunchIni` (`infrastructure/readyToPlayConfiguration.ts`) so e chamada por
  `services/fixedBadAvatarPreparationService.ts` (L836, preparo) e `infrastructure/cleanDeviceImage.ts` (L62):
  `grep -rn "generateReadyToPlayLaunchIni" src --include=*.ts` (fora de tests) -> so esses dois call-sites. Nenhum
  caminho de download/gravacao de jogo atualiza o `launch.ini` de um pendrive ja preparado.
- A correcao de DLC da v2.12.131 (`docs/bugs/no-ar/badavatar-launch-ini-sem-contpatch-e-pipeline-dlc-expoe-0-1-mb-sem-ativar_2026-11-18T10-00/`)
  acrescentou `contpatch`/`xblapatch`/`licpatch = true` ao `launch.ini` (v6; hoje v7). Pelo `info_launch.ini` do
  DashLaunch embarcado (`assets/badavatar-1.3/apps/dash_launch_v3.21/info_launch.ini` L105-115), os tres tem padrao
  FALSE quando ausentes.

## Cenario

Cenario: pendrive preparado em versao <= 2.12.130 -> app atual diz "desbloqueio detectado", cliente pula a preparacao -> DLC/XBLA instalados seguem sem ativar porque o `launch.ini` do pendrive nao tem `contpatch`/`xblapatch`/`licpatch`, sem nenhum aviso.

Por que nao aqui: o bug de origem so se prova no console e nao tem causa medida (o `licpatch` e so hipotese para ele); este e outro defeito, provado no codigo, com conserto proprio.

Pendrive preparado em versao <= 2.12.130 (launch.ini v5 sem `contpatch`, ou sem `launch.ini`); cliente atualiza o
app, a Home diz "desbloqueio detectado" e ele pula a preparacao; instala DLC `00000002` pela aba DLC; no console a
DLC continua sem ativar, porque o `launch.ini` do pendrive segue sem `contpatch`/`licpatch`. O mesmo vale para XBLA
(`000D0000`, `xblapatch`). O cliente nao recebe nenhum aviso de que o pendrive esta com a configuracao antiga.

## Por que nao aqui

O bug de origem (jogos XEX pedem a senha do Xbox Live) so se prova no console e nao tem causa medida; ligar o
`licpatch` ao sintoma e hipotese. Este achado e outro defeito (configuracao desatualizada em pendrive ja
preparado), provado no codigo e com conserto proprio (avisar/oferecer atualizar a configuracao, ou regravar o
`launch.ini` quando o marcador e de versao anterior).
