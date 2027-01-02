---
tipo: implementacao
demandas: [xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55]
depende_de: [TASK-0071]
integrado_em: d5747ca17b4e43ec25e8d1f21ac9cd82590ff8e2
---
# As paradas do orquestrador do preparo Xbox One/Series (depois do script) também chegam à tela com orientação própria

Demanda: [[xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55]]. Ampliação: o mesmo
defeito (a mensagem própria do preparo não chega à tela como orientação) nas paradas de
`services/xboxOneSeriesUsbService.ts::prepareXboxOneSeriesDevice`, que vêm depois do script e passam pelo mesmo
`formatErrorForUser(err, { area: "drive-maintenance" })` de `ipc/xboxOneSeriesHandlers.ts`.

## Objetivo e medição (2027-01-01, planning, `userFriendlyError.ts` transpilado em memória)

| parada (`xboxOneSeriesUsbService.ts`) | texto | o que a tela mostra hoje |
|---|---|---|
| `waitForDriveAccessible` (linha ~235) | `O Windows ainda não liberou o acesso à unidade E:\. Reconecte o dispositivo e tente novamente.` | o texto **geral** (o `E:\.` casa com o padrão de caminho `[A-Za-z]:\\[^\s]+` de `TECHNICAL_LEAK_PATTERN`) |
| layout reprovado (linha ~358) | `O dispositivo não ficou no formato NTFS esperado para o Xbox One / Series: <reasons de assessXboxOneSeriesLayout>` | passa cru, com os `reasons` de `xboxOneSeriesDiskLayoutPolicy.ts` (ex.: "precisa ser MBR ou GPT", "tabela GPT") |
| ACL não confirmada (linha ~386) | `As permissões do Xbox Modo Desenvolvedor não puderam ser confirmadas no dispositivo. <reasons de ntfsAclVerifier.ts>` | passa cru com "ALL APPLICATION PACKAGES (S-1-15-2-1)", "regra de negação (Deny)"; com o motivo "Não foi possível gravar o arquivo de teste...: EPERM ..." cai no texto de antivírus |

## O que mudar

- `src/electron-app/infrastructure/userFriendlyError.ts::formatErrorForUser`: no bloco `drive-maintenance` do Xbox
  One/Series (o que a task `traduzir-erros-do-script-ntfs-do-preparo` cria), um caso para cada parada acima, pelo
  início estável da frase (não pelos `reasons`, que mudam):
  - acesso não liberado: desconectar e conectar o dispositivo, Atualizar e tentar de novo (com a letra);
  - formato reprovado: o dispositivo não ficou no formato que o Xbox One/Series lê; tentar com "Formatar e preparar do
    zero (NTFS)" ou outro pendrive/HD;
  - permissões não confirmadas: o Windows não deixou conferir as permissões que o Xbox precisa; pausar o antivírus
    (inclui o "acesso controlado a pastas"), tentar "corrigir permissões"/preparar de novo; se continuar, formatar.
  Sem SID, "Deny", "ACL", "MBR/GPT", código de erro nem caminho. O log e a telemetria continuam com o texto técnico
  (o handler já loga `message` antes).
- **Duas telas** (revisão do plano, rodada 1): `prepareXboxOneSeriesDevice` também roda pelo botão "Corrigir
  permissões (Xenia)" da tela Jogos Instalados (`ipc/xboxOneSeriesHandlers.ts`, `tools:xenia-repair-permissions`,
  chamado por `UsbGamesPage.tsx::handleRepairXeniaPermissions`), onde não há a caixa de formatar. O texto que manda
  formatar diz onde: "na tela “Preparar USB (Xbox One / Series)”, marque “Formatar e preparar do zero (NTFS)”" (a mesma
  regra da task `traduzir-erros-do-script-ntfs-do-preparo`).
- Não mude os textos lançados em `xboxOneSeriesUsbService.ts` (eles vão assim para o log e a telemetria).

## Teste que prova

`src/electron-app/tests/unit/userFriendlyError.test.cjs`: as três frases, com `reasons` reais copiados de
`xboxOneSeriesDiskLayoutPolicy.ts` e `ntfsAclVerifier.ts` (inclusive o do probe com `EPERM`), área
`drive-maintenance`, `driveRoot: "E:\\"`: cada uma dá a própria orientação, `hasTechnicalErrorLeak` falso, sem
"S-1-15", "Deny", "GPT", e sai igual numa segunda passada (o `UsbGamesPage.tsx` traduz de novo); a que manda formatar
cita a tela "Preparar USB (Xbox One / Series)". Contraprova: tirar o caso derruba o teste.

## Plano de teste da task

- Offline: o teste acima e `xboxOneSeriesUsbService.test.cjs` sem mudar.
- Regressão: os casos da task anterior continuam verdes.

## Estado

2027-01-01 (dev, execucao 20270101-2216) — analise feita, implementacao a seguir.

Simbolos abertos:
- `services/xboxOneSeriesUsbService.ts::waitForDriveAccessible` (l.235) lanca `O Windows ainda não liberou o acesso à unidade ${driveRoot}. ...`;
  `prepareXboxOneSeriesDevice` l.358 lanca `O dispositivo não ficou no formato NTFS esperado para o Xbox One / Series: ${reasons}` e
  l.386 `As permissões do Xbox Modo Desenvolvedor não puderam ser confirmadas no dispositivo. ${reasons}` (log `appendAppEvent` antes).
- `infrastructure/xboxOneSeriesDiskLayoutPolicy.ts::assessXboxOneSeriesLayout` (reasons: NTFS, "precisa ser MBR ou GPT", "tabela GPT",
  particoes, superfloppy, setor); `infrastructure/ntfsAclVerifier.ts::evaluateNtfsAclAudits` (reasons com S-1-15-2-1, Deny, heranca,
  "Pastas obrigatórias ausentes ... E:\Games") e l.332 `Não foi possível gravar o arquivo de teste na pasta Games: <EPERM...>`.
- `infrastructure/userFriendlyError.ts::translateXeniaNtfsScriptError` (TASK-0071) e chamada no bloco `drive-maintenance` de
  `formatErrorForUser`, antes do 530 e dos padroes genericos (EPERM -> antivirus; caminho -> texto geral). Lugar dos 3 casos novos.
- Chamadores: `ipc/xboxOneSeriesHandlers.ts` (l.87/133, com `driveRoot`) e `renderer/components/UsbGamesPage.tsx::handleRepairXeniaPermissions`
  (traduz de novo, area `drive-maintenance`): a saida precisa ser idempotente. Rotulos reais: botao "Corrigir permissões (Xenia)", tela "Jogos Instalados".

Feito: os 3 casos e o teste (ver Correcao e Validacao). Proximo passo: `entregar --bug TASK-0072` (abre a revisao do codigo).

## Correção (pipeline 20270101-2216, rodada 1)

- `src/electron-app/infrastructure/userFriendlyError.ts::translateXeniaNtfsScriptError`: tres casos no inicio, pelo comeco estavel
  da frase (nunca pelos `reasons`): acesso nao liberado (reconectar, Atualizar; a letra vem do `driveRoot` ou, sem ele, da propria
  frase), formato reprovado (tentar de novo formatando na tela "Preparar USB (Xbox One / Series)" ou outro pendrive/HD) e permissoes
  nao confirmadas (antivirus e acesso controlado a pastas, "Corrigir permissões (Xenia)" da tela "Jogos Instalados", e se continuar
  formatar na tela do preparo). Os textos lancados em `xboxOneSeriesUsbService.ts` nao mudaram (log e telemetria seguem tecnicos).
- `src/electron-app/tests/unit/userFriendlyError.test.cjs`: teste novo com os reasons reais (layout: RAW/"precisa ser MBR ou GPT"/
  "tabela GPT"; ACL: S-1-15-2-1 + Deny; probe com `EPERM` e o nome real `.xbox-companion-acl-probe-<n>.tmp`).
- `CHANGELOG.md` `[Unreleased]/Fixed`: entrada nova.

## Validacao

- `python pipeline.py --projeto ... build --bug TASK-0072` -> rc=0 (build-server x64/ia32 verificados, `tsc`, `renderer:typecheck`).
- `node --test src/electron-app/tests/unit/userFriendlyError.test.cjs src/electron-app/tests/unit/xboxOneSeriesUsbService.test.cjs`
  -> 25 pass / 0 fail; segunda passada -> 25 pass / 0 fail. O teste tambem confere a idempotencia (traduzir de novo da o mesmo texto,
  como faz `UsbGamesPage.tsx`) e `hasTechnicalErrorLeak` falso, sem S-1-15/Deny/GPT/MBR/EPERM/caminho.
- Contraprova (no `.js` compilado, restaurado depois): tirando cada um dos 3 casos isoladamente, `userFriendlyError.test.cjs` da
  `fail 1` (sem o 1o: texto geral "Feche todas as pastas..."; sem o 2o e o 3o: o texto cru com os reasons). Restaurado: `fail 0`.

## Revisao (rodada 1)

**Resultado:** aprovada — os tres casos casam pelo comeco estavel das frases reais de `xboxOneSeriesUsbService.ts`, vem antes de todo padrao generico da area `drive-maintenance`, nao vazam SID/Deny/MBR/GPT/EPERM/caminho com nenhum `reason` real, sao idempotentes e o teste cai sem cada um.

### Achados
- **menor** `src/electron-app/infrastructure/userFriendlyError.ts:159` — o formato reprovado por setor logico (`SECTOR_SIZE`, `fixableByFormat: false` em `xboxOneSeriesDiskLayoutPolicy.ts::assessXboxOneSeriesLayout`) recebe a mesma orientacao de "tente de novo formatando": formatar nao resolve esse caso, mas o texto ja oferece "ou use outro pendrive ou HD"; nao reprova.

### O que rodou
- `python pipeline.py --projeto ... build --bug TASK-0072` -> rc=0 (build-server, `tsc`, `renderer:typecheck`; log em `reports/TASK-0072-revisao/build.log`).
- `node --test src/electron-app/tests/unit/userFriendlyError.test.cjs src/electron-app/tests/unit/xboxOneSeriesUsbService.test.cjs` duas vezes -> 25 pass / 0 fail nas duas.
- Sonda `reports/TASK-0072-revisao/sonda.cjs` (transpila em memoria a base `origin/main` e a HEAD, via `git show`): 9 frases reais (acesso com outra letra; layout NOT_NTFS, SECTOR_SIZE, PARTITION_COUNT+SUPERFLOPPY; ACL pastas ausentes com caminho, heranca+S-1-15, stderr do PowerShell com CategoryInfo/FullyQualifiedErrorId, "nao foi possivel ler", probe EPERM) x {com `driveRoot`, sem `driveRoot` (disco sem letra)}. Base: acesso, pastas ausentes e stderr davam o texto geral; layout, heranca e "ler" passavam crus (setor/particoes/S-1-15 vazando); probe dava o texto de antivirus. HEAD: 18/18 com a orientacao propria, sem vazamento, idempotentes (traduzir de novo com `driveRoot` da o mesmo texto) — `head com problema: 0`. Sem `driveRoot` o acesso usa a letra da propria frase.
- Contraprova `reports/TASK-0072-revisao/contraprova.cjs` (copia do `.js` compilado e do teste fora da lane, trocando cada regex por `false`): intacto fail 0; sem o caso de acesso fail 1; sem o de formato fail 1; sem o de permissoes fail 1.
- `node --test` dos 8 testes que importam `userFriendlyError` (badAvatarPrepareError, consoleCrashReportOnConnect, ntfsXboxFormat, updateHandlers, usbSafeEject, userFriendlyError, xboxFtpHandlers, xboxOneSeriesUsbService) -> 107 pass / 0 fail.

### Regressao conferida
- Origem das frases: `grep` em `src` (ts/tsx/go/ps1) acha as tres so em `xboxOneSeriesUsbService.ts` (l.235, 359, 387); nenhum outro fluxo da area `drive-maintenance` (Xbox 360/BadAvatar, ejetar) e capturado pelos casos novos.
- Ordem em `formatErrorForUser`: antes do bloco `drive-maintenance` so ha IP/FTP, backend/IPC e o `CmdletizationQuery_NotFound`, que nao casam com as frases (sonda acima, inclusive com o stderr do PowerShell).
- Chamadores: `ipc/xboxOneSeriesHandlers.ts` `tools:xenia-prepare` e `tools:xenia-repair-permissions` (l.87/133, `driveRoot` do pedido; no disco sem letra, vazio); `UsbGamesPage.tsx::handleRepairXeniaPermissions` traduz de novo (idempotencia provada); `XboxOneSeriesUsbPage.tsx::handlePrepare` mostra `res.error` sem traduzir de novo.
- Rotulos citados existem: `App.tsx` ("Preparar USB (Xbox One / Series)", "Jogos Instalados"), `UsbGamesPage.tsx:485` ("Corrigir permissões (Xenia)", visivel com a unidade em NTFS, que e o estado depois do script), `XboxOneSeriesUsbPage.tsx:768` (as duas opcoes de formatar).
- Letra: para volume o script reatribui a mesma letra (`ntfsXboxFormat.ts:323`, `assign letter=$targetLetter`), entao o `driveRoot` do pedido que o texto usa e o da frase coincidem.
- Textos lancados em `xboxOneSeriesUsbService.ts` sem mudanca (o diff nao toca o arquivo): log e telemetria seguem tecnicos.
