---
movido_por: gerador - 2026-12-21 - "publicado/2.12.158 contem o movimento para testado/ e os commits que citam a demanda"
versao_minima: 2.12.158
---
# Bug: em PC lento o PowerShell passa do prazo fixo da enumeração USB e o preparo do pendrive/HD falha com "O Windows ainda está reconhecendo seu pendrive ou HD", com o dispositivo listado e liberado

## Status

- **CORRIGIDO E TESTADO em 2026-12-20 (2.12.158):** removida a dependência de `powershell.exe` / `mountvol.exe` / Storage Management no caminho principal de enumeração, revalidação e leitura de layout USB no Windows, substituída por enumeração Win32 nativa em Go (`src/server/infrastructure/usb/`, via `GET /tools/windows-usb-drives` e CLI one-shot `--enumerate-windows-usb`), com isolamento por letra e timeout individual. Ver "Correção aplicada (2.12.158, 2026-12-20)" no fim. Falta publicar e confirmar em campo.
- **REABERTO em 2026-12-20** (triagem `triagem-bugs-prod`, erros `17519`/`17520`, 2.12.152): com a 2.12.144 no PC, o teto de 30 s já é usado e o PowerShell continua estourando; a lista fica sem o pendrive. Ver "Reaberto 2026-12-20" no fim.
- **Em `retest/` desde 2026-12-08:** reabertura do #541 corrigida na 2.12.144, **publicada em 2026-12-08** (commit `0a985ac`; `version.json`, tamanhos e sha256 conferidos, x64 e ia32). Falta o reteste de campo. Ver "Correção aplicada (2.12.144)" no fim.
- **REABERTO em 2026-12-07** (chamado #541, 2.12.143): a mesma mensagem, com o pendrive presente em `D:`, e **nenhum** PowerShell termina no prazo — como o prazo só cresce depois de um sucesso, nessa máquina ele nunca cresce. Ver "Reaberto 2026-12-07" no fim.
- Movido de `open/` para `retest/` em 2026-10-12 a pedido do dono, depois da execucao 20261010-2242 do pipeline (planning: correcao ja em `origin/main`, sem codigo a mudar).
- **Corrigido em:** 2026-10-07 (2.12.108); **publicado** na 2.12.109 (x64 e ia32, `version.json` de 2026-10-08).
- **Commits:** `1ea25b6` fix(usb) (prazo da enumeracao acompanha PC lento).
- **Onde:** `src/electron-app/infrastructure/windowsUsbDeviceService.ts::enumerationTimeoutFor`/`enumerationTimeout`/`runPowerShell`/`recoverNativeListing`/`fillAllocationUnits`/`explainSlowEnumeration`; `services/fixedBadAvatarPreparationService.ts::waitForFormattedDevice`; `services/badAvatarUsbService.ts::setUsbPreparationActive`.
- **Evidencia:** secao "Correcao aplicada (2.12.108)" abaixo — `tests/unit/powershellSlowMachine.test.cjs` falha contra o codigo anterior e passa com a correcao; mutacoes derrubam cada teste; `test:safety` 255/255; smoke Electron com pendrive real `E:\` (so leitura); preparo real com PowerShell lento (secao "Prova ponta a ponta").
- **Falta para `closed/`:** confirmacao de campo — report de maquina lenta com `powershell (...) respondeu em N ms` e nenhum preparo falhando com a letra presente (cliente do chamado #157 / host `DESKTOP-1HAMO38`).

- **Detectado em:** 2026-10-07 20:40 (foto da tela enviada pelo dono + telemetria `9526`–`9530`)
- **Origem:** foto da tela BadAvatar (caixa vermelha com barra em ~12% abaixo de "Preparar pendrive/HD") + logs anexos dos reports `9527`, `9528`, `9529`, `9530` + leitura de `infrastructure/windowsUsbDeviceService.ts` (`runPowerShell`, `enumerateSafeWindowsUsbDevices`, `requireSafeWindowsUsbTarget`, `annotateRemovableHealth`), `services/badAvatarUsbService.ts` (`listFat32UsbDrives`, `listWindowsUsbDrivesOnVolumeChange`), `services/fixedBadAvatarPreparationService.ts` (`prepareFixedBadAvatarDevice`, `waitForFormattedDevice`, `createThrottledUsbTargetRevalidator`) e `renderer/components/BadAvatarUsbPage.tsx` (`handlePrepare`, `refreshDrives`)
- **Classe:** falha funcional (o preparo não anda) + mensagem que culpa o dispositivo errado
- **Severidade:** **P1 — Alto**: o preparo é a porta de entrada do produto e falha com o pendrive presente; reproduzido em 4 máquinas distintas em 2 dias, 2 delas já na 2.12.107
- **Versões:** visto na **2.12.107** (já com a correção da varredura síncrona, `9258bfe`/`426d4ff`/`91d20dc`) e na 2.12.106/2.12.97
- **Reincidência:** mesma **mensagem** de [`electron-main-varredura-sincrona-...`](../electron-main-varredura-sincrona-de-jogos-instalados-congela-a-janela-e_2026-10-05T17-25/electron-main-varredura-sincrona-de-jogos-instalados-congela-a-janela-e_2026-10-05T17-25.md) e de [`closed/enumeracao-usb-timeout-...`](../../concluido/enumeracao-usb-timeout-e-dispositivo-mudou-desde-a-selecao_2026-09-08T00-00/enumeracao-usb-timeout-e-dispositivo-mudou-desde-a-selecao_2026-09-08T00-00.md); **causa diferente** — aqui o loop de eventos NÃO está bloqueado, o PowerShell é que é lento de verdade

## Sintoma

Foto do cliente: BadAvatar, requisitos marcados, botão **"Preparar pendrive/HD"** habilitado (logo
o dispositivo foi listado e `safety.allowed === true`), e abaixo a caixa vermelha com a barra em
~12% e *"O Windows ainda está reconhecendo seu pendrive ou HD. Aguarde alguns instantes e clique
no botão 'Atualizar'..."*. O pendrive aparece no Windows.

A caixa vermelha com barra é a de `BadAvatarUsbPage.tsx::handlePrepare` (`setError` no `catch` de
`toolsBadAvatarPrepare`), não a de `refreshDrives` (`setLoadError`). Ou seja: **falhou o preparo**,
não a listagem.

## Evidência

### 1. Máquinas e versões (reports abertos com essa mensagem)

| report | versão | host | timeouts no log | listagens com unidade |
|---|---|---|---|---|
| `9530` | 2.12.107 | `DESKTOP-1HAMO38` | 16 | 9 |
| `9528` | 2.12.107 | `DESKTOP-1HAMO38` | 2 | 0 |
| `9527` | 2.12.107 | `DESKTOP-I631120` | 2 | 0 |
| `9529` | 2.12.106 | `DESKTOP-9H7UCVJ` | 307 | 17 |
| `9507` | 2.12.106 | `DESKTOP-9H7UCVJ` | 204 | 11 |
| `9458` | 2.12.106 | `DESKTOP-J8MNV7C` | 2 | 0 |

Comando: `python C:\Windows\Temp\triagem\telemetria.py logs <id>` e
`grep -a -c "excedeu o tempo\|fisica falhou"` / `grep -a -c "encontrou [1-9]"` em cada log.

### 2. O loop de eventos está livre — não é o bug da varredura síncrona

No `9530` (2.12.107, `pid=7832`), durante os timeouts as linhas `BACKEND_OUT` continuam chegando
normalmente e, depois que a lista sai, `lista enviada à interface` sai a cada 5 s cravados, sem
lacuna. A varredura de jogos loga `0 pasta(s) analisada(s)` em 25 931 ms — o tempo é só a espera
pela enumeração (5 + 0,75 + 7 + 12 s ≈ 25 s), não disco.

### 3. O PowerShell dessa máquina leva 5–8 s; os prazos são 3/5/7/12 s

Sequência típica no `9530` (UTC):

```
19:27:21.093 enumeracao nativa falhou (5 s)
19:27:28.938 recuperacao por enumeracao nativa falhou (0,75 + 7 s)
19:27:41.018 enumeracao fisica falhou (12 s)
19:27:41.021 falha ao listar unidades
... repete a cada ~25 s até ...
19:30:06.729 diagnostico de integridade indisponivel   (Get-Volume, 3 s — falha SEMPRE)
19:30:06.730 enumeracao nativa recuperada encontrou 1 unidade(s): D:\   (passou dentro dos 7 s)
19:38:38.521 enumeracao nativa falhou
19:38:46.413 enumeracao fisica encontrou 1 unidade(s): D:\     (~8 s, dentro dos 12 s)
```

O probe de integridade é só `Get-Volume` com prazo de 3 s e estoura **todas** as vezes; a nativa
às vezes passa nos 7 s da recuperação e nunca nos 5 s da primeira tentativa. A mesma máquina leva
15 s entre `app ready` e iniciar o backend. É PC lento (ou antivírus inspecionando cada
`powershell.exe`/`csc.exe`), não USB.

Medido nesta máquina de desenvolvimento, para comparação (4 execuções cada, `powershell.exe -File`):

```
script vazio           374/334/347/338 ms
só Add-Type            536/432/432/426 ms
ENUMERATE_REMOVABLE    515/515/688/542 ms
```

Na máquina do cliente a mesma coisa passa de 5 s: ~10× mais lenta. `Add-Type` custa +100–200 ms
aqui (compila C# com `csc.exe` a cada chamada); em máquina lenta com antivírus é candidato a ser o
maior pedaço — **não medido lá**.

### 4. Por que a lista aparece e o preparo falha

- **Lista** (`listFat32UsbDrives` → `enumerateSafeWindowsUsbDevices(true)`): tem a recuperação
  nativa de 7 s e, quando tudo falha, `listWindowsUsbDrivesOnVolumeChange` devolve
  `usbListLastGood` ("mantendo a ultima lista confiavel"). Uma vez listada, a unidade fica na tela.
- **Preparo** (`prepareFixedBadAvatarDevice`): chama `requireSafeWindowsUsbTarget` (linha 414, de
  novo na 519, e a cada 10 s em `createThrottledUsbTargetRevalidator`) e, com "Formatar antes",
  `waitForFormattedDevice` (20 tentativas). Todos usam `enumerateSafeWindowsUsbDevices()` com
  `includeHealth = false`, e `recoverNativeListing` retorna `null` logo na primeira linha quando
  `!includeHealth`. Então o preparo tem só **nativa 5 s → física 12 s → lança** o timeout. Sem
  recuperação e sem última lista confiável — corretamente, porque é checagem de segurança, mas
  aí precisa de prazo que caiba na máquina.
- Barra em ~12% na foto: coerente com falha depois da formatação (`formatVolumeFat32` limita o
  progresso a 12%, segue `waitForFormattedDevice`), mas não dá para afirmar só pela foto. O log não
  diz: o preparo não loga nem reporta a falha — é o bug aberto
  [`electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28.md`](../electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28/electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28.md).
- Durante o preparo a tela continua pedindo a lista (polling) e o contador de jogos também: em
  máquina lenta, mais `powershell.exe` concorrentes deixam cada um mais lento. No `9529` há linhas
  `enumeracao nativa falhou` e `enumeracao fisica falhou` intercaladas de duas enumerações ao mesmo
  tempo (19:57:40 / 19:57:42 / 19:57:45).

### 5. A mensagem manda o cliente fazer a coisa errada

"O Windows ainda está reconhecendo seu pendrive ou HD... reconecte em outra porta USB" — o Windows
já reconheceu (a unidade está no Explorer e na lista do app). O cliente troca de porta, reconecta,
e nada muda, porque o gargalo é o PowerShell.

## Causa raiz

Prazos fixos de `runPowerShell` (3/5/7/12 s) calibrados em máquina rápida (~0,5 s por script),
aplicados a máquinas em que um `powershell.exe` leva 5–8 s. Na listagem isso é mascarado pela
recuperação e pela última lista confiável; no preparo, que só tem nativa 5 s + física 12 s, vira
falha dura com a unidade presente. A mensagem atribui ao USB um atraso que é do PowerShell.

## Hipóteses descartadas

- **Loop de eventos bloqueado (bug da varredura síncrona):** descartado pelo log da 2.12.107 —
  sem lacunas, `BACKEND_OUT` fluindo durante os timeouts, varredura com 0 pastas.
- **Storage Management travado (motivo da enumeração nativa existir):** não explica a nativa
  (`DriveInfo` + `mountvol`, sem Storage Management) estourar 5 s, nem ela passar em 7 s logo em
  seguida. A física (Get-Disk) também passa às vezes em ~8 s.
- **USB/porta/dispositivo:** a unidade aparece `D:\:permitida` e o Explorer a vê; a falha
  acontece também com a unidade parada.
- **Várias instâncias do app competindo:** um `pid` por sessão nos logs.

## O que deve ser feito (não implementado)

- **T1 — prazo do preparo que caiba na máquina.** Em `requireSafeWindowsUsbTarget` /
  `enumerateSafeWindowsUsbDevices(false)`, quando a primeira nativa estoura, tentar de novo a
  nativa com prazo maior (como `recoverNativeListing`, mas sem o probe de integridade) antes de cair
  na física; ou prazo adaptativo: medir a duração da última enumeração bem-sucedida e usar
  `max(prazo atual, 3 × última duração)`, com teto. Prova: teste unitário com `powershell` falso que
  responde em 6 s — hoje lança, depois resolve; controle: filho que nunca responde continua
  expirando no teto.
- **T2 — tirar o `Add-Type` do caminho quente.** O único uso é `GetDiskFreeSpace` para
  `allocationUnitBytes`; o Node já entrega isso em `fs.promises.statfs(root).bsize` (libuv usa
  `GetDiskFreeSpaceW`: `bsize = bytesPerSector × sectorsPerCluster` — **conferir na fonte do libuv
  antes de usar**). Sem `Add-Type`, não há `csc.exe` por chamada. Prova: medir na máquina de dev
  (antes ~540 ms, esperado ~350 ms) e teste de que `allocationUnitBytes` continua igual ao de hoje
  num pendrive FAT32 real. O fingerprint (`deviceSafetyPolicy.ts::createDeviceFingerprint`) **não**
  usa `allocationUnitBytes` (conferido: disco, partição, ids, volumeGuid, fabricante, nome, bus,
  tamanho, raiz) — trocar a fonte não invalida seleções; o valor só alimenta `assessWriteCapacity`.
- **T3 — não enumerar em paralelo ao preparo.** Enquanto `preparationInProgress`, o polling da
  lista (`tools:badavatar-list-drives`) e o contador de jogos devolvem o cache/última lista sem
  abrir `powershell.exe`. Prova: teste de que, com preparo em curso, o handler da lista não chama
  `enumerateSafeWindowsUsbDevices`.
- **T4 — mensagem honesta.** Distinguir "PowerShell lento" de "dispositivo ainda montando": se a
  letra existe (`fs.promises.stat(root)` responde) e o script estourou, dizer que o computador está
  demorando para responder e que o app vai tentar de novo, sem mandar trocar de porta.
- **T5 — depende do bug de telemetria do preparo:** com a falha do preparo reportada (bug de
  2026-10-04), passar a logar a etapa/percentual em que o preparo caiu, para confirmar o ~12% da foto.

## O que falta medir

- Quanto do tempo na máquina do cliente é `Add-Type`/`csc.exe` vs. partida do `powershell.exe`.
  Uma linha de log com a duração de cada `runPowerShell` (sucesso ou não) responde isso no próximo
  report.
- Alcance real: os 19+ reports abertos dessa mensagem nas versões 2.12.10x precisam ser separados
  entre "loop bloqueado" (lacunas no log, bug de 2026-10-05) e "PowerShell lento" (este).

## Correção planejada (2026-10-07, antes de editar código)

### Conferido nesta passada

- `windowsUsbDeviceService.ts::recoverNativeListing` — a primeira linha é
  `if (!includeHealth || nativeRecoveryAttempted) return null`. O `!includeHealth` não protege
  nada do caminho de revalidação: `finishRemovableEnumeration(…, includeHealth)` já pula o probe
  `Get-Volume` quando `includeHealth` é falso. `git log -S` aponta só para `c859f97` (mensagem `*`),
  sem motivo registrado. Tirar o `!includeHealth` dá ao preparo a mesma 2ª tentativa nativa da lista.
- `runPowerShell` — prazo fixo recebido do chamador; em timeout mata o filho e rejeita com
  `code = USB_ENUMERATION_TIMEOUT`; não registra duração de nada (por isso o log não diz quanto o
  PowerShell levou).
- `requireSafeWindowsUsbTarget` — conhece a raiz; a enumeração lança o timeout sem tratar, e é essa
  mensagem que chega à caixa vermelha (`BadAvatarUsbPage.tsx::handlePrepare` → `setError`).
  `waitForFormattedDevice` guarda o último erro de 20 tentativas e lança o mesmo texto.
- `renderer/components/BadAvatarUsbPage.tsx:481` usa `/reconhecendo|atualizar/i` só para a cor do
  `loadError` da **lista**; o erro do preparo (`error`) não depende do texto.
- `deviceSafetyPolicy.ts::createDeviceFingerprint` — confirmado: não usa `allocationUnitBytes`.
  `writeCapacityPolicy.ts::validateStorageInfo` bloqueia `allocationUnitBytes` < 512, e
  `assessWriteCapacity` cai para 32 KiB nesse caso — então o valor importa e não pode virar 0.
- **libuv v1.52.1** (a do Node 24.19 / Electron 42), `src/win/fs.c::fs__statfs`:
  `f_bsize = SectorsPerAllocationUnit * BytesPerSector` de `FileFsFullSizeInformation` — o mesmo
  cluster que `GetDiskFreeSpace` devolve. Medido aqui (`scratchpad/compare-cluster.js`): C:\ e D:\
  NTFS, `GetDiskFreeSpace=4096`, `statfs.bsize=4096`, iguais. Não há pendrive FAT32 nesta máquina.
- `badAvatarUsbService.ts::listWindowsUsbDrivesOnVolumeChange` — `usbListLastGood` guarda a última
  lista que veio de enumeração bem-sucedida; `tests/unit/usbDriveListCache.test.cjs` já simula
  `enumerateSafeWindowsUsbDevices` por `t.mock.method` no objeto do módulo.
- `ipc/badAvatarHandlers.ts` — `preparationInProgress` é local ao handler; a lista e o contador de
  jogos (`localGameScannerService.ts:733`) não sabem dele.

### Tasks

- **T1 — prazos que acompanham a máquina** (`windowsUsbDeviceService.ts`). `runPowerShell` mede cada
  execução bem-sucedida e guarda as 5 últimas; as enumerações (nativa, recuperação, física e a
  revalidação de `requireSafeWindowsUsbTarget`) usam `max(prazo base, 3 × a mais lenta recente)`, com
  teto de 30 s. O probe de integridade (best-effort, 3 s) e a ejeção ficam fixos: esperar mais por
  eles atrasaria a lista sem proteger nada. `recoverNativeListing` vale também sem `includeHealth`
  (o preparo ganha a 2ª tentativa nativa) e o prazo da recuperação sobe de 7 para 12 s (a nativa
  levou 5–8 s no `9530`). Só sucesso alimenta a medida: timeout pode ser travamento de verdade.
  Prova: `tests/unit/powershellSlowMachine.test.cjs` com `child_process.spawn` substituído por um
  `node` que responde como o PowerShell lento — (a) nativa em 6 s e física que não responde:
  `requireSafeWindowsUsbTarget` resolve (hoje lança); (b) depois de um sucesso de 6 s o prazo da
  nativa passa de 5 s; (c) controle: filho que nunca responde continua expirando, no teto.
- **T2 — sem `Add-Type`** no `ENUMERATE_REMOVABLE_SCRIPT`; `allocationUnitBytes` = 0 vindo do
  script é preenchido em TS com `fs.promises.statfs(root).bsize`. Prova: tempo do script antes/depois
  nesta máquina; teste de que a linha nativa sai com o `bsize` do `statfs`.
- **T3 — sem enumeração concorrente ao preparo**: `setUsbPreparationActive()` em
  `badAvatarUsbService.ts`, ligado/desligado pelo handler `tools:badavatar-prepare`; com preparo em
  curso e uma última lista confiável, `listFat32UsbDrives` a devolve sem abrir `powershell.exe`.
  Prova: caso novo em `usbDriveListCache.test.cjs` contando as enumerações.
- **T4 — mensagem honesta**: no preparo (`requireSafeWindowsUsbTarget`, `waitForFormattedDevice`),
  timeout de enumeração com a letra respondendo a `fs.promises.stat(root)` vira "o pendrive está
  conectado, mas o computador está demorando para responder… não precisa trocar de porta… clique em
  'Preparar pendrive/HD' de novo". Sem a letra, mantém a mensagem atual. Prova: teste unitário.
- **T5** continua dependente do bug de telemetria do preparo (fora desta correção). A linha de log
  com a duração de cada PowerShell lento (≥ 2 s) e de cada prazo estourado entra no T1 e responde o
  "O que falta medir".

## Correção aplicada (2.12.108, 2026-10-07)

T1–T4 implementadas como planejado, sem desvio. Símbolos novos/alterados:

- `windowsUsbDeviceService.ts`: `enumerationTimeoutFor()` (exportada, pura) / `enumerationTimeout()`;
  `runPowerShell(script, timeoutMs, label, learnDuration = true)` mede sucesso, guarda as 5 últimas
  durações e loga `powershell (<label>) respondeu em N ms` (≥ 2 s) e `excedeu o prazo de N ms`;
  `recoverNativeListing` sem `!includeHealth`; `REMOVABLE_RECOVERY_TIMEOUT_MS` 7 → 12 s;
  `ENUMERATE_REMOVABLE_SCRIPT` sem `Add-Type`; `fillAllocationUnits()` (statfs) em todas as linhas
  com cluster 0, inclusive em `revalidateWithScript`; `explainSlowEnumeration()` (exportada) usada
  em `requireSafeWindowsUsbTarget`. Probe de integridade e ejeção com prazo fixo (ejeção não alimenta
  a medida).
- `fixedBadAvatarPreparationService.ts::waitForFormattedDevice` — último erro passa por
  `explainSlowEnumeration`.
- `badAvatarUsbService.ts::setUsbPreparationActive` + curto-circuito no início de
  `listWindowsUsbDrivesOnVolumeChange`; ligado/desligado em `ipc/badAvatarHandlers.ts`
  (`tools:badavatar-prepare`, no `try`/`finally`).

### Provas

- `node --test tests/unit/powershellSlowMachine.test.cjs` contra o código **anterior**: falha em
  17 074 ms com `O Windows ainda está reconhecendo...` (`timeoutMs: 12000`) — a foto do cliente.
  Com a correção: verde em 18,2 s (nativa 6 s → 2ª tentativa; depois revalidação numa tentativa só).
- Mutações no JS compilado, uma por vez, cada uma derruba o seu teste: devolver o `!includeHealth`
  (falha em 17 s), prazo fixo em `enumerationTimeout` (falha: duas tentativas), sem
  `fillAllocationUnits` (falha: cluster 0), sem o curto-circuito do preparo
  (`usbDriveListCache.test.cjs` falha: enumerou durante o preparo).
- `npm run test:safety` (tsc + typecheck do renderer + unitários): **255/255**.
- Script nativo, `powershell.exe -File`, 3 rodadas intercaladas de 5 nesta máquina: antes (com
  `Add-Type`) medianas 790/775/753 ms; depois 563/419/479 ms.
- `electron tests/electron/usb-enumeration-smoke.cjs` (Electron 42, PowerShell real): termina com
  `[]` e saída 0. **Sem pendrive nesta máquina** (C:\ e D:\ fixos; VHD não aparece como removível),
  então o caminho com dispositivo real e a igualdade `statfs.bsize` × `GetDiskFreeSpace` num FAT32
  ficam para o campo.
- `go build` do backend (banner 2.12.108) ok.

### Pendente

- Confirmação em campo: próximo report de máquina lenta deve trazer as linhas
  `powershell (...) respondeu em N ms` e nenhum preparo falhando com a letra presente.
- T5 continua dependente de
  [`electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28.md`](../electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28/electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28.md).

### Prova com pendrive real (2026-10-07, mesma sessão)

Pendrive `USB DISK 2.0` 15,5 GB em `E:\`, FAT32, rótulo `BADAVATAR` (Get-Disk nº 2, MBR). Só leitura —
nada foi gravado no dispositivo.

- Cluster: `GetDiskFreeSpace` (método antigo, via `Add-Type`) = **8192**; `fs.statfsSync('E:\').bsize`
  = **8192**; o script antigo devolvia `"AllocationUnitBytes":8192`. Igual (`scratchpad/compare-cluster.js`).
- `EXPECT_USB_ROOT=E: electron tests/electron/usb-enumeration-smoke.cjs` (Electron 42, PowerShell
  real): saída 0; `E:\`, `FAT32`, `allocationUnitBytes: 8192`, `safety.allowed: true`, e
  `requireSafeWindowsUsbTarget` revalidou com o mesmo fingerprint.
- Script nativo com o pendrive presente, 2 rodadas intercaladas de 5: antes 670/649 ms, depois
  525/483 ms (medianas).
- Não executado: o preparo completo (formata/grava o pendrive) — depende de autorização do dono.

### Prova ponta a ponta: preparo real com PowerShell lento (2026-10-07, autorizado pelo dono)

`electron scratchpad/e2e-prepare.cjs` sobre o código 2.12.108 compilado: cada `powershell.exe` **real**
só inicia depois de 6 s (o PC do cliente), a lista é listada como a tela faz ao abrir, e durante o
preparo a lista é consultada a cada 2 s, como o polling da Home. Preparo **sem formatar** (o dono não
estava como administrador; formatar abriria UAC), pendrive `E:\` FAT32 de 15,5 GB.

- Abertura da lista: `enumeracao nativa excedeu o prazo de 5000 ms` → `nova tentativa respondeu em
  6830 ms (prazo 12000 ms)` → `enumeracao nativa recuperada encontrou 1 unidade(s): E:\`. O probe de
  integridade estoura os 3 s, como esperado (prazo fixo, best-effort). É a sequência do `9530`, agora
  terminando com a unidade encontrada.
- Depois disso o prazo da nativa passou a 20–22 s (3 × 6,6–7,4 s). Todas as enumerações passaram,
  levando de 6,5 a 7,4 s cada; nenhuma estourou durante o preparo.
- Resultado: `100% Dispositivo preparado com sucesso.` em 804,8 s; release
  `1.1-autostart-aurora-freestyle-dashlaunch-xexmenu`, 620 arquivos (418 gravados, 202 reaproveitados).
  393 consultas da lista durante o preparo; os 41 `powershell.exe` abertos no período são as
  revalidações do próprio preparo (uma a cada ~17 s = 10 s de intervalo + ~7 s de PowerShell).
- No código 2.12.107 a primeira revalidação (`requireSafeWindowsUsbTarget`, nativa 5 s → física 12 s)
  estouraria nessa mesma máquina simulada — é o que `powershellSlowMachine.test.cjs` prova (falha em
  17 s).

**Observação fora do escopo:** num PC assim, cada revalidação de 10 s em 10 s custa ~7 s de
PowerShell, e o preparo fica bem mais lento (805 s aqui). Não falha mais, mas é candidato a
melhoria: espaçar a revalidação completa quando a enumeração é lenta, mantendo o `fs.access` barato
a cada chamada. Não implementado.

Não coberto: o caminho com "Formatar antes" (`waitForFormattedDevice`), que pede administrador.

## Evidência de campo: o host `DESKTOP-1HAMO38` é o cliente do chamado #157 (triagem de 2026-10-07)

Os reports `9528` e `9530` desta tabela (e `9535`/`9541`, abertos depois) vêm do notebook do
cliente do **chamado #157** (sessão `255490944716923@lid`, Xbox 360 bloqueado, 2.12.107).
A ligação foi feita pelo horário: o app sobe às 19:26:56 UTC e o cliente escreve "Tá carregando"
às 19:24 e manda o print da tela de instalação às 19:28. Depois, o PES 2015 entra na fila às
21:09:16 no log e o cliente escreve "adicionei a fila" às 21:09:51.

- [134253] 19:32:08: print do cliente com *"o Windows está reconhecendo um pendrive ou HD ... aguardar
  ou reconectar"* abaixo de **"Preparar pendrive/HD"**. É, muito provavelmente, a foto que abriu este doc.
- [134261] 19:34:56: depois de tentar de novo, aparece o UAC do PowerShell, ou seja, o preparo andou.
  [134271] 19:53:03: *"o notebook tá esquentando muito, e acabou desligando"*, no meio do preparo.
- `9541`, pid 4108: `recibo do preparo gravado: modo bloqueado-lt, pacote 1.1-autostart-aurora-freestyle-dashlaunch-xexmenu`
  às **20:55:44**, ainda na 2.12.107. [134386] 21:02:58: *"Pronto, o Xbox reconheceu o aurora"*.
- Depois disso, entre 21:13 e 22:01, a mesma máquina continua com `enumeracao nativa excedeu o tempo`,
  `recuperacao por enumeracao nativa falhou` e `mantendo a ultima lista confiavel` durante um download
  de 46 min para `D:\`.

Para a pendência do "não coberto" acima: o agente orientou **"Formatar antes" marcado**
([134254]/[134256]), mas o log não registra se a caixa estava marcada nem se a formatação rodou.
Não use este caso como prova do caminho `waitForFormattedDevice`.

## Planejamento (pipeline 20261010-2242, 2026-10-10)

**Veredito:** sem-codigo — a correção já está no código (`1ea25b6`, 2.12.108) e publicada (x64 e ia32 2.12.109 no `version.json` desde 2026-10-08); falta só mover o doc para `retest/` e a confirmação de campo, que não envolvem código.
**Complexidade:** alta — `windowsUsbDeviceService.ts`/`fixedBadAvatarPreparationService.ts` (preparo de disco), mas a parte de código já foi feita; não há mudança nova.
**Severidade:** alto — o preparo, fluxo principal, falhava sem contorno em PC lento (P1 no doc); hoje corrigido e publicado.
**Arquivos a alterar (reserva da onda):** nenhum.

### Causa raiz (simbolos abertos: `arquivo::simbolo` — faz X; em erro, Y)

A causa raiz e a correção estão nas seções acima e conferem com o código atual (`origin/main` em `d7bd9ad`):

- `infrastructure/windowsUsbDeviceService.ts::enumerateSafeWindowsUsbDevices` — nativa com
  `enumerationTimeout(REMOVABLE_ENUMERATION_TIMEOUT_MS)`; em timeout, `recoverNativeListing` (sem o
  antigo `!includeHealth`, linha 614) com `enumerationTimeout(REMOVABLE_RECOVERY_TIMEOUT_MS = 12_000)`;
  depois a física com `enumerationTimeout(USB_ENUMERATION_TIMEOUT_MS)`; em erro, lança o timeout.
- `...::requireSafeWindowsUsbTarget` — em erro da enumeração lança `explainSlowEnumeration(error, root)`
  (linha 773); a revalidação pela outra enumeração (`revalidateWithScript`, linha 829) também usa
  `enumerationTimeout`.
- `services/badAvatarUsbService.ts::setUsbPreparationActive` (linha 392) e o curto-circuito na
  linha 443; ligado/desligado em `ipc/badAvatarHandlers.ts` linhas 100/111.
- Commits posteriores que tocaram os mesmos arquivos **mantiveram** o prazo adaptativo: `0a719db`
  (HD externo: `finishNative` roda a física com `enumerationTimeout`, linha 590, e a falha dela só
  custa o HD) e `a6ac2df` (portão de layout: `readWindowsUsbDiskLayout`, linha 700, com
  `enumerationTimeout`; layout ilegível devolve `null` e passa). Prazos fixos restantes são os de
  propósito: probe de integridade (3 s, best-effort) e ejeção (10 s, `learnDuration = false`).

### Provas (comando literal -> resultado)

- `git merge-base --is-ancestor 1ea25b6 HEAD` -> `ancestor` (o fix está no fluxo principal).
- `git log --oneline 1ea25b6..HEAD -- <os 4 arquivos do fix e o teste>` -> só `0a719db`, `5c08a61`,
  `a6ac2df`; nenhum tirou `enumerationTimeout` (`grep -n "runPowerShell(\|enumerationTimeout(" infrastructure/windowsUsbDeviceService.ts`).
- `curl -s https://versions.digitalstoregames.com/XBOX360Companion/version.json` -> `"version": "2.12.109"`,
  `releaseDate 2026-10-08`, bloco `ia32` também 2.12.109: a correção (2.12.108) está publicada nas
  duas arquiteturas.
- `src/electron-app/package.json` `test:safety` = `tsc` + typecheck + `node --test tests/unit/*.test.cjs`,
  que inclui `powershellSlowMachine.test.cjs` e `usbDriveListCache.test.cjs`; linha de base do manual
  (2026-10-09, na lane): 258 pass / 0 fail. Não rodado aqui (planning não roda `tsc`).

### Hipoteses descartadas (e por que)

- **Ainda há código a fazer neste bug:** não. T1–T4 aplicadas e provadas (unitário com controle
  positivo, mutações, pendrive real, preparo ponta a ponta com PowerShell atrasado 6 s). T5 é do bug
  [`electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28`](../electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28/electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28.md).
- **Mandar para dev/teste (`corrigir`) só para mover o doc:** o dev não teria diff, e a T2 pela UI
  exige preparar um pendrive (disco real proibido no pipeline); o máximo sem disco já está feito
  (`powershellSlowMachine.test.cjs`).
- **Regressão pelos commits seguintes:** descartada acima (prazos conferidos linha a linha).
- **O "não coberto" (`waitForFormattedDevice`, com "Formatar antes") pede código:** não; ele usa a
  mesma `enumerateSafeWindowsUsbDevices()` (já com recuperação e prazo adaptativo) e passa o último
  erro por `explainSlowEnumeration`. O que falta é prova em campo/disco real, não correção.

### Tarefas

Nenhuma tarefa de código. Ações (sem código):

- [ ] **Dono:** `git mv` deste doc para `docs/bugs/retest/` com `## Status` no topo (README de
  `retest/`): fix `1ea25b6` (2.12.108), símbolos acima, provas da seção "Correção aplicada", publicado
  na 2.12.109 (x64 + ia32, 2026-10-08). Falta para `closed/`: campo.
- [ ] **Dono, na próxima triagem de telemetria** (`triagem-bugs-prod`, precisa do `JWT_SECRET_KEY`
  que esta sessão não tem): reports com versão ≥ 2.12.108 e `reconhecendo seu pendrive` devem ter
  as linhas `powershell (...) respondeu em N ms` / `excedeu o prazo de N ms`; nenhum preparo
  falhando com a letra presente fecha o bug. Reincidência devolve o doc a `open/`.

### Plano de teste

- **Offline (sem slot):** `npm --prefix src/electron-app run test:safety` na lane de teste (inclui
  `powershellSlowMachine.test.cjs`). Já feito na 2.12.108 e coberto pela linha de base do manual.
- **T2 reproducao como o usuario (E2E, no slot):** não se aplica nesta execução — o caminho do
  cliente é BadAvatar USB → "Preparar pendrive/HD" num pendrive real em PC lento; disco real está
  proibido no pipeline. Feito a mão em 2026-10-07 com autorização (seção "Prova ponta a ponta").
- **Controle positivo:** `powershellSlowMachine.test.cjs` contra a 2.12.107 falha em 17 s com a
  mensagem da foto (seção "Provas").
- **T3 regressao direcionada:** sem mudança, sem regressão a testar.

### Sessoes seguintes

- dev: effort low, ultrathink não — não há sessão de dev (sem código).
- teste: effort low, ultrathink não — não há sessão de teste.

### Achado lateral

- [`electron-main-preparo-em-pc-lento-para-a-copia-a-cada-revalidacao-usb-e-a-fisica-de-hd-entra-em-toda-revalidacao_2026-10-10T23-00`](../electron-main-preparo-em-pc-lento-para-a-copia-a-cada-revalidacao-usb-e-a_2026-10-10T23-00/electron-main-preparo-em-pc-lento-para-a-copia-a-cada-revalidacao-usb-e-a_2026-10-10T23-00.md)
  — a "observação fora do escopo" acima (preparo de 805 s), agravada por `0a719db`: com um D:
  interno, cada revalidação do preparo roda também a enumeração física. P3, perf.

## Reaberto 2026-12-07 — chamado #541: partida a frio, o prazo adaptativo nunca liga

Origem: triagem do chamado #541 (sessão `118232245641292@lid`, Xbox 360 RGH, Windows 10 `10.0.19044`, x64).
Versão do cliente: **2.12.143** (`latest=2.12.143, updateAvailable=false` no log), que contém o fix `1ea25b6`.

### Sintoma, como o cliente viveu (horários UTC)

- [224150] 12-06 19:01: print da tela "Prepare seu pendrive ou HD" com *"O Windows ainda está reconhecendo..."* e o
  botão **Preparar pendrive/HD** desativado.
- [224158] 19:06: o pendrive (32 GB) aparece no Windows como `D`.
- [224244]/[224246] 19:37: versão 2.12.143 confirmada na tela.
- [225865] 12-07 14:30 e [225897] 14:45: *"Continua o mesmo problema"*, *"ele reconhece no computador mas no programa
  de vocês não"*.

### Evidência (telemetria `xbox-360-companion/electron-main`)

Erros `15843`, `15929`, `15958`, `15959` (mesmo host, três redes diferentes). A ligação com o cliente do chamado:
a pasta `Downloads\Application\godsend-data` do `15843` é a que aparece no print [224233], e os horários batem com os
prints [224150] e [225865].

`python telemetria.py logs <id>` + `grep -ac 'respondeu em\|encontrou'` / `grep -ac 'excedeu o prazo'`:

| erro | enumerações com sucesso | estouros de prazo |
|---|---|---|
| `15843` | 0 | 3 |
| `15929` | 0 | 3 |
| `15958` | 0 | 3 |
| `15959` | 0 | 405 |

Cada rodada: nativa 5 s → nova tentativa 12 s → física 12 s → `falha ao listar unidades`.

Mesma sequência de três estouros, também na 2.12.143, em outras duas máquinas: `15932` e `15937`.
(`15947` é diferente: a nativa responde em ~2,5 s e só a física estoura.)

### Por que o fix de 2.12.108 não alcança

Símbolos abertos em 2026-12-07:

- `infrastructure/windowsUsbDeviceService.ts::runPowerShell` só grava duração em execução **bem-sucedida**;
  `enumerationTimeoutFor` é `max(base, 3 × mais lenta recente)`. Sem nenhum sucesso, os prazos ficam em 5/12/12 s e o
  teto de 30 s nunca é tentado.
- `...::enumerateSafeWindowsUsbDevices` só dá o teto direto quando `onlyPhysicalCanList`, o que exige a nativa ter
  respondido. `explainSlowEnumeration` (mensagem honesta) só entra nesse ramo e na revalidação do preparo; na
  **listagem** sai a mensagem que manda trocar de porta.
- `services/badAvatarUsbService.ts::listWindowsUsbDrivesOnVolumeChange` não tem `usbListLastGood` para devolver
  (nunca houve sucesso) e relança o erro. A tela fica sem dispositivo e o preparo nem começa.

### Hipóteses — nenhuma verificada

- Quanto o `powershell.exe` leva nesse notebook: não se sabe. Pode passar de 12 s por pouco ou travar (antivírus,
  política, perfil do Windows). O log só diz que não terminou no prazo. Medir antes de escolher a correção.
- Se só for lento: partida a frio com o teto (30 s) depois do primeiro estouro resolveria.
- Se travar: nenhum prazo resolve; a listagem precisaria de um caminho sem PowerShell (o próprio
  `readMountedVolumes` já enxerga as letras por `fs.stat`, mas não sabe dizer se o disco é USB — não é substituto
  direto da checagem de segurança).

- **Uma unidade travando o script** (o próprio pendrive, leitor de cartão, unidade de rede mapeada):
  `ENUMERATE_REMOVABLE_SCRIPT` consulta `IsReady` de toda unidade. O Explorer mostrar `D:` não descarta isso.

### Hipóteses descartadas

- **App desatualizado:** 2.12.143, `updateAvailable=false`.
- **PowerShell ausente ou fora do PATH:** o log traz `powershellNoDisco=true pathTemWindowsPowerShell=true`.
- **Loop de eventos bloqueado** (bug de 10-05): no `15958`, linhas `BACKEND_OUT` continuam entrando entre os estouros.

### Passagem para a sessão de correção (2026-12-07)

Estado: análise feita, **nenhum código alterado**, nada commitado. Este doc saiu de `retest/` com `mv` (sem `git mv`):
no commit entram o caminho antigo (apagado) e o novo. Não usar `git add` amplo neste repo.

- [x] **T1 — partida a frio ganha o teto.** `infrastructure/windowsUsbDeviceService.ts::enumerateSafeWindowsUsbDevices`,
  função interna `recoverNativeListing`: quando não há nenhuma medida de sucesso (`recentPowerShellDurationsMs` vazio),
  a nova tentativa usa `ENUMERATION_TIMEOUT_CEILING_MS` (30 s) em vez de `enumerationTimeout(REMOVABLE_RECOVERY_TIMEOUT_MS)`.
  A primeira tentativa continua em 5 s. Custo aceito se o script travar: a falha passa de ~30 s para ~48 s, também na
  revalidação do preparo (`readSingleUsbTarget`).
  **Prova:** teste novo em `tests/unit/`, no padrão de `usbFixedOnlyPhysicalDeadline.test.cjs` (`freshUsbDevices`, porque
  as medidas são estado do módulo; `fakePowerShell`): nativa responde em 13 s e física nunca → hoje rejeita, depois
  lista. Controle: nativa que nunca responde continua rejeitando com `code=USB_ENUMERATION_TIMEOUT`.
- [x] **T2 — a listagem para de mandar trocar de porta quando tudo estoura.** Mesmo símbolo, no `throw error` final
  (ramo da física). Sem raiz conhecida, `explainSlowEnumeration` não serve: precisa de texto próprio, que diga que o
  Windows não respondeu, **sem afirmar que o pendrive está bom**, e sugira retirar o pendrive e clicar em Atualizar.
  O texto novo precisa entrar em `infrastructure/badAvatarPrepareError.ts::SIMPLE_LIST_PASSTHROUGH_PREFIXES`; se contiver
  "Atualizar", a caixa em `renderer/components/BadAvatarUsbPage.tsx` segue âmbar (`/reconhecendo|atualizar/i`).
  **Prova:** o controle da T1 confere o texto; caso em `tests/unit/badAvatarPrepareError.test.cjs` para o prefixo.
- [x] **T3 — fechar a versão.** `npm --prefix src/electron-app run test:safety`; bump nos 4 lugares + `CHANGELOG.md`.
  Publicar só com OK do dono.
- [ ] **Campo, sem código:** com este cliente, (a) tirar o pendrive e clicar em Atualizar: se a mensagem sumir e aparecer
  "Conecte um pendrive ou HD USB", a unidade é que trava o script, e a T1 não resolve o caso dele; (b) quanto o
  PowerShell leva para abrir. Se for travamento, abrir análise de um caminho de listagem sem PowerShell.

### Correção aplicada (2.12.144, 2026-12-08)

- T1: `recoverNativeListing` dá `ENUMERATION_TIMEOUT_CEILING_MS` quando `recentPowerShellDurationsMs.size === 0`.
- T2: no `throw` final do ramo da física, o timeout sai como *"O Windows não respondeu à busca por pendrives e HDs.
  Retire o pendrive ou HD do computador e clique em “Atualizar”."* (mesmo objeto de erro, então `code`/`timeoutMs`
  ficam e `explainSlowEnumeration` segue valendo no preparo). Prefixo em `SIMPLE_LIST_PASSTHROUGH_PREFIXES`.
- T3: versão 2.12.144 nos 4 lugares + `CHANGELOG.md`. **Publicada** em 2026-12-08 com OK do dono.

Provas: `tests/unit/usbColdStartRecoveryDeadline.test.cjs` (nativa em 13 s; tudo travado) e o caso novo em
`badAvatarPrepareError.test.cjs` falharam antes (3 falhas, rejeição em ~30 s com o texto de trocar de porta);
`npm run test:safety` depois: 524/524. O PowerShell é simulado: **nada foi medido na máquina do cliente**.

Pendente: item "Campo, sem código" acima. Se o script travar de fato, esta correção não lista o pendrive,
só troca a mensagem.

Contorno para este cliente: o envio por rede (RGH + Aurora) funcionou — [224327] e [224663], jogando Limbo.

Fora desta correção (docs próprios): capa de PS4 no catálogo e o agente que insiste em "a versão nova corrige".

## Reaberto 2026-12-20 — com a 2.12.144, o teto de 30 s já liga e o PowerShell ainda não termina

Origem: triagem de telemetria de 2026-12-20 (`triagem-bugs-prod`). Erros triados e fechados: `17519` (sem log anexo) e
`17520` (`xbox-360-companion/electron-main`, `badAvatarHandlers.ts::tools:badavatar-list-drives`), os dois às
19:49 e 19:56 UTC, `ElectronApp v2.12.152`, Windows 10.0.19045 x64. Provavelmente a mesma máquina (mesmo build do
Windows e da app, 7 min de diferença; não há identificador de host nos dois).

### Versão do cliente x fix

2.12.152 contém o `0a985ac` (2.12.144, 2026-12-08) e o `1ea25b6` (2.12.108). A mensagem que o cliente recebeu já é a
nova (T2 do #541): `O Windows não respondeu à busca por pendrives e HDs. Retire o pendrive ou HD do computador e clique
em “Atualizar”.` (`17519`) e `Seu pendrive ou HD está conectado, mas o computador está demorando para responder à
verificação de segurança do Windows...` (`17520`, de `explainSlowEnumeration`).

A falha é a que este doc diz ter corrigido: em PC lento a listagem não traz o pendrive e o preparo não começa.

### Evidência (`17520`, `seq=0`, linhas `APP_USB`, UTC)

```
19:53:37  powershell (enumeracao nativa, nova tentativa) excedeu o prazo de 30000 ms
19:53:50  powershell (enumeracao fisica) excedeu o prazo de 12000 ms
19:53:50  falha ao listar unidades: O Windows não respondeu à busca por pendrives e HDs. ...
... (a mesma rodada se repete às 19:54, 19:55 e 19:55)
19:55:49  powershell (enumeracao nativa) excedeu o prazo de 5000 ms
19:56:07  powershell (enumeracao nativa, nova tentativa) respondeu em 16432 ms (prazo 30000 ms)
19:56:37  powershell (enumeracao fisica) excedeu o prazo de 30000 ms
19:56:37  falha ao listar unidades: Seu pendrive ou HD está conectado, mas o computador está demorando ...
```

`ambiente de execução: ... powershellNoDisco=true pathTemSystem32=true pathTemWindowsPowerShell=true` em todas as
rodadas: o PowerShell existe e está no PATH.

### O que isso responde das hipóteses de 2026-12-07

- **"Se só for lento: partida a frio com o teto (30 s) resolveria"**: refutada nesta máquina. A T1 funcionou (a nova
  tentativa já usa 30 s) e ainda assim 4 de 5 rodadas estouraram os 30 s. A única medida de sucesso é **16,4 s**,
  e a enumeração física seguinte, também com 30 s, estourou.
- **"Se travar: nenhum prazo resolve"**: é o que os dados sustentam. Fica a hipótese da unidade que trava o
  `IsReady` do `ENUMERATE_REMOVABLE_SCRIPT`, ou de um antivírus examinando cada `powershell.exe`; nenhuma das duas foi
  medida.

### Volume

Em `all.json` do `telemetria.py open` (2026-12-20, método `tools:badavatar-list-drives`, versão lida do `user_agent`):
32 erros "O Windows não respondeu à busca por pendrives e HDs" e 7 "Seu pendrive ou HD está conectado, mas..." em
versões >= 2.12.144, qualquer status. Quantas máquinas são, não medido (o reporte não traz host).

### O que deve ser feito

- Medir numa máquina afetada quanto o `ENUMERATE_REMOVABLE_SCRIPT` e o script físico levam, unidade por unidade
  (`IsReady` de cada letra), para separar "PowerShell lento" de "uma unidade trava".
- Caminho de listagem que não dependa do PowerShell terminar: as letras já vêm de `readMountedVolumes` (`fs.stat`); falta
  a checagem "é USB" por outra via (WMI por processo único reaproveitado, ou um utilitário nativo), sem afrouxar a regra
  de segurança de não listar disco interno.

## Correção aplicada (2.12.158, 2026-12-20)

Em vez de esticar mais um prazo do PowerShell (abordagem já derrotada na 2.12.108 e na 2.12.144), o caminho principal
de enumeração, revalidação e leitura de layout USB no Windows deixou de abrir `powershell.exe`, `mountvol.exe` e
Storage Management (`Get-Disk`/`Get-Volume`), passando a consultar diretamente a Win32 API (`kernel32.dll`) dentro do
backend Go já embarcado.

### O que mudou

- **Go Win32 nativo (`src/server/infrastructure/usb/` — `types.go`, `parse.go`, `runner.go`, `usb_windows.go`, `usb_other.go`):**
  - Enumera volumes USB sem privilégio de administrador (`IsAdmin=False` validado) via `GetLogicalDrives`,
    `GetDriveTypeW` (pulando `Network`/`CDRom`/`Ram` antes de qualquer I/O), `CreateFileW(..., DesiredAccess=0)`,
    `IOCTL_STORAGE_GET_DEVICE_NUMBER`, `IOCTL_STORAGE_QUERY_PROPERTY` (`StorageDeviceProperty` + `StorageAccessAlignmentProperty`),
    `IOCTL_DISK_GET_PARTITION_INFO_EX`, `IOCTL_DISK_GET_DRIVE_GEOMETRY_EX`, `IOCTL_DISK_GET_DRIVE_LAYOUT_EX`,
    `IOCTL_DISK_IS_WRITABLE`, `IOCTL_DISK_GET_DISK_ATTRIBUTES`, `GetVolumeNameForVolumeMountPointW`, `GetVolumeInformationW`
    (com `SetThreadErrorMode` para suprimir popups de mídia vazia), `GetDiskFreeSpaceExW`/`GetDiskFreeSpaceW` e
    `FSCTL_IS_VOLUME_DIRTY` (opt-in para `needsRepair`).
  - Segurança mantida intacta: `DRIVE_FIXED` exige prova positiva `BusType == BusTypeUsb (7)` (nunca lista NVMe/SATA/RAID/Virtual);
    `SystemDrive` e `systemDiskNumber` recebem `IsBoot=true`/`IsSystem=true`; partições montadas são contadas por `DiskNumber`;
    `PartitionOffset == 0` (superfloppy) é preservado no JSON (`*int64`) para `assessXboxLayout` reprovar; todas as structs
    Win32 são decodificadas por offsets fixos ABI (`binary.LittleEndian`), idênticos em `windows/amd64` e `windows/386`.
  - Isolamento por letra + diagnóstico de campo: cada letra roda em goroutine própria com timeout individual (`6 s` padrão,
    `1,5 s` para letras não-alvo na revalidação). Se uma unidade defeituosa (`G:\`) travar no kernel, as demais (`E:\`) ainda
    são listadas; `probeTracker` deduplica sondas `inFlight` por letra (sem acumular threads OS) e reaproveita a mesma sonda
    no retry de spin-up (`12 s`). O resultado traz `drives` com `durationMs`, `status` e `busType` por letra (sem PII).
- **Exposição Go (`src/server/interfaces/http/router.go`, `handlers_tools.go`, `src/server/main.go`):**
  - `GET /tools/windows-usb-drives` no backend HTTP já em execução (zero spawn).
  - Subcomando one-shot `godsend-backend.exe --enumerate-windows-usb` executado no topo de `main.go` antes de `SetupPaths`/`.godsend.lock`
    (para listagem durante o boot enquanto o backend limpa `Temp/`, ou com o backend parado).
- **Integração Electron (`src/electron-app/infrastructure/backendReadiness.ts`, `windowsUsbDeviceService.ts`):**
  - `backendReadiness.ts` passa a expor `isBackendListening()`.
  - `enumerateSafeWindowsUsbDevices()` e `readWindowsUsbDiskLayout()` tentam `Win32 HTTP` → `Win32 CLI one-shot` (guarda contra
    binário antigo que imprima `Backend Server v`) → fallback PowerShell.
  - No fallback PowerShell, `ENUMERATE_REMOVABLE_SCRIPT` passa a checar `$drive.DriveType` e `$systemRoot` **antes** de
    `$drive.IsReady`, impedindo travamentos em unidades de rede desconectadas mesmo no fallback.

### Provas

- **Unitários Go (`go test ./...`):** todos os pacotes verdes, incluindo `godsend/infrastructure/usb` (parsing ABI MBR/GPT/superfloppy,
  matriz de segurança `isUSBCandidateBus`, isolamento de letra travada + deduplicação `inFlight`, recuperação de spin-up com retry,
  contagem de partições montadas e `TestEnumerateWindowsUSBRealHost` no Windows real sem admin em **`550 µs`**),
  `TestHandleToolsWindowsUSBDrives` e `TestHandleOneShotCLICommandEnumerateWindowsUSB`.
- **Unitários Electron (`npm --prefix src/electron-app run test:safety`):** **627/627** verdes, incluindo o novo
  `tests/unit/usbNativeWin32Provider.test.cjs` (HTTP com `spawn` proibido, superfloppy `offset=0`, spin-up retry + unidade travada
  isolada, alvo travado na revalidação, CLI one-shot, degradação graciosa para PowerShell, `isBackendListening`) e todos os testes
  anteriores de fallback PowerShell intactos.
- **Build e provas reais ponta a ponta (Windows 10/11, `IsAdmin=False`):**
  - `npm run build:server` compilou e verificou `dist/godsend.exe`, `dist/godsend-windows-x64.exe` (PE32+) e `dist/godsend-windows-ia32.exe` (PE32).
  - CLI `godsend-windows-x64.exe --enumerate-windows-usb --health`: `wall=138 ms`, `internal=0 ms`, `C:\` e `D:\` corretamente `skipped_non_usb(NVMe)`.
  - CLI `godsend-windows-ia32.exe --enumerate-windows-usb --health`: `wall=169 ms`, `internal=0 ms`, saída idêntica à do x64.
  - HTTP E2E contra `dist/godsend.exe` real -> `windowsUsbDeviceService.js::enumerateSafeWindowsUsbDevices(true)` com `child_process.spawn` bloqueado: **`wall=11 ms`**, **zero PowerShell**.
  - Electron 42 real (`tests/electron/usb-enumeration-smoke.cjs` + prova com `child_process.spawn` bloqueado): saída 0, **`62 ms`**, **zero PowerShell**.

### Pendente para `concluido/`

- Publicar `2.12.158` (x64 e ia32) e confirmar na telemetria de campo o desaparecimento dos erros `O Windows não respondeu à busca por pendrives e HDs` em versões `>= 2.12.158`, além das novas linhas `enumeracao Win32 (backend|cli) encontrou ... em N ms` no log `APP_USB`.


