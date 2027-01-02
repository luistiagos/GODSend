---
tipo: implementacao
demandas: [xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55]
depende_de: [TASK-0070]
integrado_em: 7fa86bd6ac65d368277d106e99c33b394ac81510
---
# Cada erro do script NTFS do preparo Xbox One/Series chega à tela com a própria orientação

Demanda: [[xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55]] (tarefa 1 do doc).

## Objetivo

Quando o script elevado de `ntfsXboxFormat.ts` para, a tela do Xbox One/Series mostra sempre o texto geral de
`drive-maintenance` ("Feche todas as pastas abertas dele, desconecte e conecte em outra porta USB"). Cada parada que o
cliente pode resolver deve mostrar o que fazer naquele caso, em português simples, sem o texto do script como está.

## Como o erro chega (aberto no código)

- `ntfsXboxFormat.ts::buildGuardedWindowsNtfsXeniaScript`, `catch` (linha ~484): grava `($_ | Out-String)` no log e,
  por último, `Formatacao iniciada nesta tentativa: sim|nao`. O `Out-String` do PowerShell 5.1 pt-BR junta ao texto do
  `throw` a linha `No C:\Users\...\godsend_xenia_ntfs_<ms>.ps1:<linha> caractere:<n>`, `CategoryInfo` e
  `FullyQualifiedErrorId` (esta repete o texto do `throw`).
- `ntfsXboxFormat.ts::executeWindowsNtfsXeniaSetup`: com `code !== 0` lança `new Error(tail)`, `tail` = últimos 2500
  caracteres do log (pode ter saída do `diskpart`/`icacls` antes do erro).
- `ipc/xboxOneSeriesHandlers.ts`, `tools:xenia-prepare` e `tools:xenia-repair-permissions`: logam e mandam à telemetria
  a mensagem crua, e devolvem `formatErrorForUser(err, { area: "drive-maintenance", driveRoot: request?.driveRoot })`.
  Para disco sem letra, `driveRoot` vem vazio.
- `renderer/components/XboxOneSeriesUsbPage.tsx` mostra `res.error` como veio (`setError(err.message)`);
  `renderer/components/UsbGamesPage.tsx` (corrigir permissões) passa `res.error` **de novo** por `formatErrorForUser`:
  o texto novo tem de sair igual numa segunda passada.
- `userFriendlyError.ts::formatErrorForUser`: `hasTechnicalErrorLeak` acha `CategoryInfo`/`FullyQualifiedErrorId`/o
  caminho `C:\...`, e o texto cai no `defaultFallbackForArea("drive-maintenance")`. O único caso do script já
  traduzido é `CmdletizationQuery_NotFound_*` (linha ~282); siga o mesmo lugar e o mesmo estilo (só na área
  `drive-maintenance`, antes do `/530/` da linha ~297 e dos padrões genéricos, que casariam com o diagnóstico anexado).

## As 15 paradas do script (linha em `ntfsXboxFormat.ts`) e o que a tela deve dizer

A lista da tela (`deviceSafetyPolicy.ts::assessDeviceSafety`, textos em `XboxOneSeriesUsbPage.tsx::BLOCK_REASONS`)
já bloqueia disco não USB, somente leitura, offline e com mais de uma partição montada, e a tela força "Formatar" em
volume que não é NTFS (`formatRequired`). Então as paradas 1, 2, 4 e 11 só acontecem quando o dispositivo mudou depois
que a lista foi lida: a orientação certa é atualizar a lista (que então mostra o motivo), não formatar.

| # | linha | texto do script (início) | orientação |
|---|---|---|---|
| 1 | 180 | O destino não é um disco USB externo seguro (disco=, barramento=) | mudou/não é USB externo: Atualizar e escolher de novo; usar pendrive ou HD na entrada USB |
| 2 | 183 | O disco USB está offline, somente leitura ou possui mais de uma partição montada | Atualizar (a lista mostra o motivo); trava física; **não** mandar formatar (a checagem vem antes da formatação) |
| 3 | 187 | A capacidade da partição mudou antes da operação | dispositivo mudou desde a escolha: Atualizar e escolher de novo |
| 4 | 216 | (disco sem letra) O destino não é um disco USB externo seguro | como 1 |
| 5 | 223 | A identidade do disco USB #N mudou antes da formatação | como 3 |
| 6 | 227 | A capacidade do disco USB #N mudou antes da formatação | como 3 |
| 7 | 234 | O disco USB #N já possui letra montada: E:, ... | disco escolhido como "sem letra" está montado: Atualizar e escolher pela letra (a letra sai da mensagem; `driveRoot` vem vazio) |
| 8 | 257 | A unidade E: mudou antes do preparo. Esperado: <GUID>; atual: <GUID> | como 3 (é o erro 17165 da telemetria); nunca mostrar GUID |
| 9 | 340 | Não foi possível formatar o dispositivo em NTFS. Feche o Explorador... | fechar janelas/programas do dispositivo, pausar antivírus, reconectar; **nunca** dizer que nada foi apagado (o `clean` do diskpart já pode ter rodado; `formatStarted` é `true` aqui) |
| 10 | 364 | A formatação NTFS concluiu, mas o Windows não atribuiu uma letra | já formatado; desconectar e conectar, Atualizar e preparar de novo |
| 11 | 371 | O dispositivo em E: está em <FS>, e não em NTFS. Marque 'Formatar e preparar do zero'... | não está em NTFS: marcar "Formatar e preparar do zero (NTFS)" (nome da caixa em `XboxOneSeriesUsbPage.tsx:768`), avisando que apaga tudo |
| 12 | 378 | A unidade E:\ não está acessível após o preparo | reconectar, Atualizar |
| 13 | 411 | Falha ao aplicar permissões NTFS na raiz E:\ (icacls codigo N) | o Windows não deixou aplicar as permissões que o Xbox precisa: pausar antivírus, tentar de novo; se continuar, "Formatar e preparar do zero (NTFS)" |
| 14 | 445 | Falha ao aplicar permissões NTFS na pasta E:\Games (icacls codigo N) | como 13 |
| 15 | 475 | Sistema de arquivos final inesperado: X (esperado NTFS) | não ficou em NTFS: tentar de novo com formatação ou outro pendrive/HD |

Regras para o texto (AGENTS.md item 7): sem GUID, número de disco, código do `icacls`, caminho, nome de arquivo nem
"partição"/"NTFS" sem explicação; com a letra (`(E:)`) quando houver; "Esta tentativa não apagou nada" só com
`Formatacao iniciada nesta tentativa: nao` escrito no log (convenção do caso `CmdletizationQuery` já existente). Copie
o tom dos `BLOCK_REASONS` da tela. Agrupar casos com a mesma orientação numa regex só é o esperado.

**O mesmo texto aparece em duas telas** (revisão do plano, rodada 1): o script também roda, com `formatDrive: false`,
pelo botão "Corrigir permissões (Xenia)" da tela **Jogos Instalados** (`UsbGamesPage.tsx::handleRepairXeniaPermissions`,
IPC `tools:xenia-repair-permissions`), onde não existe a caixa "Formatar e preparar do zero (NTFS)". Por isso, todo
texto que manda marcar essa caixa (11, 13, 14, 15) diz onde ela fica: "na tela “Preparar USB (Xbox One / Series)”"
(nome da tela em `renderer/App.tsx`). "Atualizar" existe nas duas telas e dispensa isso.

**Parada 7, variante do Win32:** quando o `Get-Partition` não acha a letra, `$existingMounted` vem de
`Get-Win32DiskLetters` como `"F: (so o Win32 devolveu)"` (`ntfsXboxFormat.ts`, linha ~231). O texto da tela mostra só a
letra (`(F:)`), nunca "(so o Win32 devolveu)".

## Teste que prova

1. `src/electron-app/tests/unit/ntfsXboxFormat.test.cjs`, teste novo `onWindows`: lê `ntfsXboxFormat.ts`, extrai todos
   os `throw "..."` do script (`/^\s*throw (".*")\s*$/gm`: hoje 15), e para cada um roda no PowerShell 5.1, a partir de
   um arquivo chamado `godsend_xenia_ntfs_1798530892798.ps1` (com 530 de propósito), o mesmo `catch` real
   (`($_ | Out-String)` + `Formatacao iniciada nesta tentativa: nao`), com as variáveis do `throw` definidas
   (`$diskNo`, `$disk.BusType`, `$targetLetter='E'`, GUIDs, `$existingMounted=@('E:')`, `$curVol.FileSystem='exFAT'`,
   `$rootPath='E:\'`, códigos do icacls, `$itemPath`, `$finalVol.FileSystem`). Passa o texto por `formatErrorForUser`
   (`drive-maintenance`, `driveRoot: "E:\\"`; para o 4/5/6/7, também sem `driveRoot`) e confere, para cada um:
   diferente do texto geral, sem "senha"/"usuário", `hasTechnicalErrorLeak` falso, sem GUID/`#\d`/"icacls", igual numa
   segunda passada. Um `throw` novo sem tradução derruba o teste. Confira também a orientação de cada grupo
   (ex.: o 11 cita "Formatar e preparar do zero"; o 9 não diz "não apagou"; o 7 cita a letra E:).
   Para o 7, rode também com `$existingMounted = @('F: (so o Win32 devolveu)')` e confira "(F:)" sem "Win32". Para o
   11, 13, 14 e 15, confira que o texto cita a tela "Preparar USB (Xbox One / Series)".
2. `src/electron-app/tests/unit/userFriendlyError.test.cjs`: o texto literal do PowerShell 5.1 pt-BR para o 8 (com os
   dois GUIDs) e para o 11, como o teste "particao que o Windows nao devolve" já faz, para a regra valer fora do Windows.
3. **Pelo script real** (o teste 1 copia o `catch`; este prova o `catch` de verdade): no harness
   `runXeniaScript` de `ntfsXboxFormat.test.cjs` (script gerado inteiro, com dublês), que já devolve `r.screen`:
   - no subteste existente "dispositivo trocado durante a espera da validacao bloqueia o preparo" (parada 8, lançada
     de dentro de `Get-ValidatedVolumeGuid`), acrescente a asserção de `r.screen` com a orientação nova e sem GUID;
   - um subteste novo para a parada 11: `formatDrive: false` e, no `setup`,
     `function Get-Volume { [CmdletBinding()] param($DriveLetter) [pscustomobject]@{ FileSystem = 'exFAT' } }`:
     `r.status` 1, `r.trace` sem `diskpart`, `r.screen` com a orientação de "não está em NTFS" e "não apagou nada".
4. Contraprova: remover o bloco novo derruba os três testes.

Medição de 2027-01-01 (planning, `userFriendlyError.ts` transpilado em memória e PowerShell 5.1 desta máquina): os 15
`throw`, com esse `catch`, dão o texto geral 15 de 15; com `_1798530892798` no nome do script, o texto de senha do
Xbox 360 15 de 15.

## Plano de teste da task

- Offline: os testes acima, mais `xboxOneSeriesUsbService.test.cjs` e `badAvatarPrepareError.test.cjs` sem mudar.
- Regressão: o caso `CmdletizationQuery_NotFound_*` (teste "particao que o Windows nao devolve") continua igual; o
  Xbox 360 (`badAvatarPrepareError.ts`) não passa por este bloco (área própria).
- Nada de disco real: nenhuma parada precisa dele para ser provada (o roteiro E2E da demanda usa o pendrive de teste
  sem formatar).

## Estado

**2027-01-01 (dev, pipeline 20270101-2216) — analise concluida, implementacao a seguir.**

Simbolos abertos (alem dos do plano, que conferem):
- `userFriendlyError.ts::formatErrorForUser` (inteiro, 143-390): o bloco `CmdletizationQuery` esta na 282; o `\b530\b`
  da TASK-0070 ja esta na 298 (HEAD `2babf260` contem `2deea6e9`). Bloco novo entra logo depois do `CmdletizationQuery`.
- `ntfsXboxFormat.ts::buildGuardedWindowsNtfsXeniaScript`: 15 `throw` nas linhas do plano; `catch` 483-489.
- `fat32Format.ts::readLogTail` (1016): `trim` + linhas `trimEnd` sem vazias + ultimos N caracteres.
- `XboxOneSeriesUsbPage.tsx:431`: depois do erro a tela chama `refreshDevices(true)` sozinha; `formatRequired` (288)
  troca o rotulo da caixa para "Formatar em NTFS (obrigatorio)" (768) quando o volume listado nao e NTFS.
- `ipc/badAvatarHandlers.ts:178` (previa do Xbox 360) e o unico outro `drive-maintenance` perto de `fat32Format`, mas a
  previa nao roda o script de formatacao; o preparo do Xbox 360 usa `badAvatarPrepareError.ts`, que nao chama
  `formatErrorForUser` (so importa `hasTechnicalErrorLeak`).

Medicao (`node <jobtmp>/dump.cjs ntfsXboxFormat.ts`: cada `throw` no PowerShell 5.1 com o `catch` real, arquivo
`godsend_xenia_ntfs_1798530892798.ps1`): 15 textos; o `Out-String` **quebra a linha na coluna ~120**, inclusive no
meio de palavra na linha `FullyQualifiedErrorId` (ex.: #8 `...555555 \n   555555}`, #9 `...outro \n   s programas`).
Por isso as regras casam so o comeco de cada frase (primeiros ~60 caracteres da 1a linha).

Correcao do plano (o codigo desmente um detalhe): na parada 11 a tela, ao atualizar a lista, mostra a caixa como
"Formatar em NTFS (obrigatorio)" (volume nao NTFS), nao "Formatar e preparar do zero (NTFS)". O texto das paradas
11/13/14/15 cita os dois rotulos ("com a opcao de formatar marcada (“Formatar e preparar do zero (NTFS)” ou “Formatar
em NTFS (obrigatorio)”)"); o teste continua exigindo "Formatar e preparar do zero" e o nome da tela.

Hipoteses descartadas: casar a frase inteira do `throw` (a quebra de linha do `Out-String` a parte); usar o
`FullyQualifiedErrorId` (quebra no meio de palavra); rodar 15 processos PowerShell no teste (um script so, com um
`try/catch` por `throw`, da o mesmo texto: o `catch` e identico e o nome do arquivo tambem).

Proximo passo: `userFriendlyError.ts` — funcao `translateXeniaNtfsScriptError(raw, drive)` chamada na area
`drive-maintenance` logo depois do bloco `CmdletizationQuery`; testes 1-3 do "Teste que prova"; build do helper;
`node --test` dos dois arquivos + `xboxOneSeriesUsbService.test.cjs` + `badAvatarPrepareError.test.cjs`; contraprova.

## Correcao (pipeline 20270101-2216, rodada 1)

- `src/electron-app/infrastructure/userFriendlyError.ts::translateXeniaNtfsScriptError` (nova) — uma regra por grupo de
  parada, casando so o comeco da frase do `throw` (o `Out-String` quebra na coluna ~120): nao USB (1, 4); offline/somente
  leitura/dividido (2, manda Atualizar e nao formatar); dispositivo mudou (3, 5, 6, 8, sem GUID); "sem letra" montado
  (7, letras tiradas da propria mensagem, sem o sufixo "(so o Win32 devolveu)"); formatar falhou (9); formatado sem letra
  (10); fora de NTFS (11); unidade sumiu (12); permissoes (13, 14); formato final (15). "Esta tentativa nao apagou nada"
  so com `Formatacao iniciada nesta tentativa: nao` e nunca no 9 e no 10. 11/13/14/15 citam a tela "Preparar USB (Xbox
  One / Series)" e os dois rotulos da caixa (ver `## Estado`).
- `userFriendlyError.ts::formatErrorForUser` — chama a funcao na area `drive-maintenance` logo depois do caso
  `CmdletizationQuery` (antes do `\b530\b` e dos padroes genericos, que casariam com a saida do diskpart no tail).
- Testes: `ntfsXboxFormat.test.cjs` (os 15 `throw` + a variante Win32 do 7 num script PowerShell 5.1 chamado
  `godsend_xenia_ntfs_1798530892798.ps1`, com e sem `driveRoot`; parada 8 pelo script inteiro no subteste "dispositivo
  trocado..."; parada 11 pelo script inteiro, subteste novo) e `userFriendlyError.test.cjs` (texto literal do 8 e do 11).
- Plano de teste: sem ajuste; o passo 1 do Roteiro E2E ("citando Formatar e preparar do zero (NTFS)") continua valendo.

## Validacao

Tudo na lane `wt-2`, commit `54a9a119` (fix), 2027-01-01.

- `python pipeline.py --projeto ... build --bug TASK-0071` -> rc 0 (build:server x64/ia32, `tsc`, `renderer:typecheck`).
- `node --test tests/unit/ntfsXboxFormat.test.cjs tests/unit/userFriendlyError.test.cjs tests/unit/xboxOneSeriesUsbService.test.cjs tests/unit/badAvatarPrepareError.test.cjs`
  (em `src/electron-app`) -> `tests 64 / pass 64 / fail 0`. `git diff` de `xboxOneSeriesUsbService.test.cjs` e
  `badAvatarPrepareError.test.cjs`: vazio (sem mudar).
  - "cada throw do script NTFS, pelo catch do script no PowerShell..." — os 15 `throw` extraidos de `ntfsXboxFormat.ts`
    mais a variante `F: (so o Win32 devolveu)` do 7, rodados no PowerShell 5.1 num arquivo
    `godsend_xenia_ntfs_1798530892798.ps1`, com e sem `driveRoot`: nenhum da o texto geral, nenhum fala em senha/usuario,
    `hasTechnicalErrorLeak` falso, sem GUID/`#N`/icacls/Win32/caminho, igual na segunda passada; 11/13/14/15 citam a tela
    "Preparar USB (Xbox One / Series)"; 9 e 10 nunca dizem "nao apagou"; o 7 Win32 mostra so "(F:)".
  - script inteiro (`runXeniaScript`): parada 8 ("dispositivo trocado durante a espera...") e parada 11 (subteste novo,
    `formatDrive: false`, `Get-Volume` exFAT, sem `diskpart` no trace) dao a orientacao nova em `r.screen`.
- Texto de tela das 15 paradas (`node <jobtmp>/screens.cjs src/electron-app`, mesmo metodo da medicao do planning):
  `total=15 geral=0 senha=0` (antes: geral=15 com nome sem 530; senha=15 com `_1798530892798`).
- Contraprova: no `userFriendlyError.js` compilado, `const xenia = translateXeniaNtfsScriptError(raw, drive);` trocado
  por `const xenia = undefined;` -> `tests 46 / pass 41 / fail 5` nos dois arquivos (caem "dispositivo trocado durante a
  espera da validacao", "cada throw do script NTFS...", "corrigir permissoes num volume que nao esta em NTFS..." e
  "paradas do script do preparo Xbox One/Series chegam a tela..."); `.js` restaurado (`cmp` igual) -> 46/0; depois o
  build do helper o regenerou.

## Estado (atualizado)

**2027-01-01 — implementacao e validacao concluidas.** Fix em `54a9a119`; falta so o `entregar --bug TASK-0071`
(abre a revisao do codigo). Retomada por reprovacao: ler `## Revisao (rodada N)` e corrigir em
`userFriendlyError.ts::translateXeniaNtfsScriptError`.

## Revisao (rodada 1)

**Resultado:** aprovada — as 15 paradas (e a variante Win32 do 7), pelo script REAL gerado, chegam à tela com a própria
orientação, sem texto geral, senha, GUID, número de disco, icacls ou caminho, e iguais numa segunda passada; a contraprova
derruba os testes novos; sem regressão nos outros chamadores de `drive-maintenance`.

### Achados
- **menor** `src/electron-app/infrastructure/userFriendlyError.ts:157` — a parada 2 diz "Clique em Atualizar: a lista
  mostra o motivo", mas a tela Jogos Instalados ("Corrigir permissões (Xenia)", `UsbGamesPage.tsx:239`, lista do
  `toolsBadAvatarListDrives`) não mostra motivo de bloqueio. Lá a parada 2 só acontece se o disco mudar entre
  `requireSafeWindowsUsbTarget` (`xboxOneSeriesUsbService.ts:272`, que já recusa somente leitura/offline/mais de uma
  partição com "Operação bloqueada: ...") e o script, e a tentativa seguinte mostra o motivo por esse pré-check. É
  redação, não reprova.
- **menor** `src/electron-app/infrastructure/userFriendlyError.ts:162` — a parada 7 lê as letras só da primeira linha do
  `Out-String` (`[^\n]*`). Com várias letras e o sufixo "(so o Win32 devolveu)", a frase passa de 120 colunas e as letras
  depois da quebra saem do rótulo. Ao menos uma letra aparece sempre, e a orientação ("Atualizar e escolher pela letra")
  continua certa. Hipótese: não medi um disco "sem letra" com 3 letras ou mais.
- **menor** `src/electron-app/infrastructure/userFriendlyError.ts:175` — a parada 11 repete à mão "Na tela “Preparar USB
  (Xbox One / Series)”" em vez de usar `XENIA_PREPARE_SCREEN`. É só estilo: a frase começa com maiúscula.

### O que rodou
- `python pipeline.py --projeto ... build --bug TASK-0071` -> rc 0 (build:server x64/ia32, `tsc`, `renderer:typecheck`;
  `reports\TASK-0071-revisao\build.log`).
- Validação: `node --test tests/unit/ntfsXboxFormat.test.cjs tests/unit/userFriendlyError.test.cjs
  tests/unit/xboxOneSeriesUsbService.test.cjs tests/unit/badAvatarPrepareError.test.cjs` (em `src/electron-app`) ->
  `tests 64 / pass 64 / fail 0` (`validacao.log`). `git diff --stat origin/main...HEAD` dos dois últimos: vazio.
- Suíte unitária inteira, sem o `tsc` (já feito pelo helper): `node --test tests/unit/*.test.cjs` -> `tests 817 / pass
  817 / fail 0` (`suite-unit.log`).
- Sonda `reports\TASK-0071-revisao\probe-script-real.cjs`: gera o script com `buildGuardedWindowsNtfsXeniaScript`
  (JS compilado da lane), põe dublês depois das funções (SystemRoot vazio, nenhum diskpart, icacls ou New-Item real),
  chega a cada parada pelo caminho de verdade, com o que o script grava antes do throw (3 saídas de diskpart
  "Acesso negado" no 9, saída do icacls no 13 e no 14), num arquivo `godsend_xenia_ntfs_1798530892798.ps1`, e passa
  `readLogTail(log, 2500)` pelo `formatErrorForUser` da base (`origin/main`, transpilado) e da HEAD (`drive-maintenance`,
  `E:\` no volume e vazio no disco sem letra). 16 cenários (1-15 e 7 via Win32):
  - base: `geral=13`; os outros 3 (9, 13, 14) dão "O Windows ou o antivírus bloqueou o acesso..." (casa o "Acesso
    negado" do diskpart/icacls); `senha=0`, porque o `\b530\b` da TASK-0070 já está na base;
  - HEAD: `{"geral":0,"senha":0,"vaza":0,"instavel":0}`. "Não apagou nada" só nas paradas com
    `tentativa: nao`; o 9, o 14 e o 15 (`sim`) e o 10 não dizem isso; o 7 mostra "(G:)" e o 7 Win32 mostra "(H:)", sem
    "Win32"; o 11, o 13, o 14 e o 15 citam a tela "Preparar USB (Xbox One / Series)" (`probe-script-real.out.txt`).
- Sonda `reports\TASK-0071-revisao\largura\`: o mesmo `throw` do 8 lançado como o app faz (`Start-Process -PassThru -Wait
  -WindowStyle Hidden -File`, sem o `-Verb RunAs`) -> `BufferWidth=120`, linha mais longa 118, `Out-String` quebra o
  GUID no meio. As regras casam prefixos de até 64 caracteres da 1ª linha: valem em console de 80 colunas.
- Contraprova sem tocar a worktree: `reports\TASK-0071-revisao\contraprova-hook.cjs` troca na memória o
  `userFriendlyError.js` da lane pelo da base; `node --require <hook> tests/unit/<arquivo>.test.cjs`:
  - base: `ntfsXboxFormat` 26 testes, 4 falham ("dispositivo trocado..." e o pai, "cada throw...", "corrigir
    permissoes num volume que nao esta em NTFS..."); `userFriendlyError` 20 testes, 1 falha ("paradas do script...");
  - HEAD: 26/0 e 20/0.

### Regressao conferida
- O caso `CmdletizationQuery_NotFound_*` vem antes do bloco novo. "particao que o Windows nao devolve..." passa, e "validacao
  nunca acha" continua com "Reinicie o computador".
- Senha de FTP: "530 dentro de outro numero..." passa (`530 Login incorrect`, área `ftp`, continua pedindo usuário e
  senha); o bloco novo só roda em `drive-maintenance`.
- Xbox 360: os `throw` 1-3 também existem em `fat32Format.ts:711-718`, mas o preparo vai por
  `badAvatarHandlers.ts:143` -> `formatBadAvatarPrepareErrorForUser`, que só importa `hasTechnicalErrorLeak`
  (`badAvatarPrepareError.ts:8`). O `badAvatarUsbService.ts` tem `PREPARATION_WRITES_ENABLED = false`.
  `badAvatarPrepareError.test.cjs` passa.
- Outros chamadores de `drive-maintenance`: `driveMaintenanceHandlers.ts` (diagnóstico, chkdsk, teste de capacidade,
  ejetar), a prévia do BadAvatar (`badAvatarHandlers.ts:178`), `DriveRepairModal`, `FakeDriveProbeModal`, `HomePage:196`,
  a lista do Xbox One/Series e o ejetar. Procurei as 12 frases das regras em `src` e `aurora-scripts` (`.go`, `.ts`, `.tsx`
  e `.lua`): só `ntfsXboxFormat.ts` e `fat32Format.ts` produzem essas frases. `xboxOneSeriesUsbService.test.cjs` passa (o
  "Clique em Atualizar e selecione novamente" não mudou).
- Tradução repetida na tela: `UsbGamesPage.tsx:379-389` traduz `res.error` de novo, com a mesma área. As sondas e os
  testes conferem que o texto sai igual na segunda passada. `XboxOneSeriesUsbPage.tsx:430` mostra o texto como veio e
  chama `refreshDevices(true)`.
- Build de `matchAll`, do spread de `Set` e do renderer (o tradutor é compartilhado): `tsc` e `renderer:typecheck` verdes
  pelo helper.
- `CHANGELOG.md`: entrada em `## [Unreleased]` / `### Fixed`; versão não sobe (manual); o diff só toca arquivos da
  reserva, o `CHANGELOG.md` e o doc da task.
