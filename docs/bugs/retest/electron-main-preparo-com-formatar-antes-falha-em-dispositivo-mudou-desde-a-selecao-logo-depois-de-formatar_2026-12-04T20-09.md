# Bug: preparo com "Formatar antes" formata o pendrive e logo depois falha com "O dispositivo mudou desde a seleção", e deixa só `.xbox-downloader` no pendrive

Prioridade: P2 — 1 conversa (com chamado #517), 0 reembolsos, última 2026-12-04, vivo na versão publicada (2.12.139: `fixedBadAvatarPreparationService.ts`, `deviceSafetyPolicy.ts` e `windowsUsbDeviceService.ts` sem mudança desde 2026-11-25)

- **Detectado em:** 2026-12-04 20:09 UTC (triagem geral do dia, chamado **#517**, `XBOX360_AGENT`)
- **Origem:** conversa de suporte + telemetria **15619** (`error_logs` seq 0-2) + leitura de
  `src/electron-app/services/fixedBadAvatarPreparationService.ts::prepareFixedBadAvatarDevice`,
  `::waitForFormattedDevice` e `src/electron-app/infrastructure/deviceSafetyPolicy.ts::assertDeviceStillMatches`
- **Errors (serviço):** `15619` — `ElectronApp v2.12.134`, Windows 10 19045, pendrive "Generic Flash Disk" 64 GB
- **Classe:** fail (preparo interrompido depois de formatar; o cliente fica com um pendrive vazio que parece pronto)
- **Severidade:** P2 - Médio. O agente leu o pendrive com rótulo `BADAVATAR` e só `.xbox-downloader` e disse
  *"o pendrive está pronto"* **[218772]**; o pendrive foi levado para o console de outra pessoa.
- **Complexidade:** média
- **Relacionado:** [retest/badavatar-preparo-expoe-enoent-cru-na-tela-e-trava-em-dispositivo-mudou-sem-atualizar-lista_2026-11-16T21-35](badavatar-preparo-expoe-enoent-cru-na-tela-e-trava-em-dispositivo-mudou-sem-atualizar-lista_2026-11-16T21-35.md)
  (corrigido na 2.12.130). **Não é reincidência dele:** aquele corrigiu o `fingerprint` vencido que a **tela** mandava
  ao clicar de novo; aqui a tela mandou o certo, o preparo passou da formatação, e quem recusou foi a conferência
  **interna** do processo principal, contra o `fingerprint` que ele mesmo obteve depois de formatar.

## Resolução (2.12.140) — aguardando reteste

- `waitForFormattedDevice` (exportada) só devolve o dispositivo quando duas leituras seguidas dão o mesmo
  `fingerprint`; enquanto oscila, loga `dispositivo formatado ainda assentando: <antes> -> <depois>` e, ao aceitar,
  `dispositivo formatado estavel: ...` (início do `fingerprint`, `volumeGuid`, tamanho, rótulo, origem).
- `requireSafeWindowsUsbTarget` loga `revalidacao recusou <raiz>: esperado ..., atual ...` antes de lançar o erro.
- Teste: `src/electron-app/tests/unit/waitForFormattedDevice.test.cjs` (2 casos; com o código antigo o 1º devolve a
  primeira leitura e reprova).
- Reteste: preparo com "Formatar antes" num pendrive real; no log, `dispositivo formatado estavel` antes de 13% e
  nenhuma `revalidacao recusou`. Se uma `revalidacao recusou` aparecer, o campo que mudou está na linha.
- Fica aberto: T3 (mensagem dizendo que o pendrive foi apagado quando o preparo falha depois de formatar).

## Sintoma, na ordem que o cliente viveu

Horários em UTC.

1. **19:29** a tela mostra `D:\ — Dispositivo USB removível (58.6 GB)`, FAT32, "Pronto para uso" **[218595]**.
2. **20:08:54** com "Formatar antes" marcado, o cliente clica em OK na confirmação *"Formatar D:\ e preparar para o
   Xbox 360?"* **[218730]**.
3. **20:09:45** o preparo falha em 20% ("Verificando espaço disponível…") com *"O dispositivo mudou desde a seleção.
   Atualize a lista e selecione novamente antes de continuar."* (telemetria 15619).
4. **20:31** o pendrive aparece no Windows como `BADAVATAR (D:)` com uma pasta só, `.xbox-downloader` **[218769]**:
   formatado, sem o pacote.

## Evidência

Log anexo ao 15619 (`seq=0`), mesmo `pid=4632`:

```
20:09:22.911Z APP_USB enumeracao nativa encontrou 1 unidade(s): D:\
20:09:35.119Z APP_USB enumeracao nativa encontrou 1 unidade(s): D:\
20:09:36.750Z APP_BADAVATAR layout do disco: MBR, 1 particao(oes), tipo 12, setor 512/512, FAT32, 62913511424 bytes, offset 1048576, "Generic Flash Disk" -> o Xbox 360 le
20:09:43.677Z APP_USB enumeracao nativa encontrou 1 unidade(s): D:\
20:09:45.400Z APP_BADAVATAR falha no preparo: modo=badavatar; formatar=true; unidade=D:\; fase=Verificando espaço disponível… (20%); O dispositivo mudou desde a seleção. ...
```

`seq=2` (pilha): `assertDeviceStillMatches` ← `requireSafeWindowsUsbTarget` (`windowsUsbDeviceService.js:729`) ←
`prepareFixedBadAvatarDevice` (`fixedBadAvatarPreparationService.js:602` no build; no fonte é a chamada de 20%,
`device = await requireSafeWindowsUsbTarget(request.driveRoot, effectiveDeviceFingerprint)`).

Fluxo no fonte (`prepareFixedBadAvatarDevice`):
- formata (`formatVolumeFat32`) e troca `device` pelo que `waitForFormattedDevice` devolve — o **primeiro** candidato
  da enumeração com a mesma letra, tamanho dentro de 1% e FAT32;
- `effectiveDeviceFingerprint = device.fingerprint` desse candidato;
- em 20% enumera de novo e exige `expectedFingerprint === current.fingerprint` (ou um dos `fingerprint` sintéticos de
  `assertDeviceStillMatches`). Foi aqui que recusou, 9 s depois do layout aprovado.

## Hipóteses — nenhuma verificada

1. O `fingerprint` do mesmo pendrive não é estável entre duas enumerações logo depois da formatação: uma devolve o
   disco pela enumeração física e outra pela "nativa"/sintética (o log só mostra "enumeracao nativa" a partir de
   20:09:22), e os dois `fingerprint` diferem. Medir: logar o `fingerprint` (e a origem física/nativa) em
   `waitForFormattedDevice` e em `requireSafeWindowsUsbTarget`.
2. O Windows ainda remontava o volume (rótulo novo `BADAVATAR`, `volumeGuid` novo) quando `waitForFormattedDevice`
   aceitou o primeiro candidato.
3. Ligado a [retest/electron-main-hd-externo-estoura-12s-na-enumeracao-fisica-e-recuperacao-nativa-e-cega-para-fixed_2026-11-12T20-35](electron-main-hd-externo-estoura-12s-na-enumeracao-fisica-e-recuperacao-nativa-e-cega-para-fixed_2026-11-12T20-35.md)? Não conferido.

## Escopo — o que NÃO é este bug

- O texto da falha é tradução certa: o defeito é a recusa, não a mensagem.
- A janela sumindo durante a conversa é outro bug:
  [electron-main-minimizar-ou-fechar-esconde-a-janela-na-bandeja-sem-aviso-e-o-leigo-acha-que-o-app-fechou_2026-12-04T20-00](../open/electron-main-minimizar-ou-fechar-esconde-a-janela-na-bandeja-sem-aviso-e-o-leigo-acha-que-o-app-fechou_2026-12-04T20-00.md).
- O agente dizer "o pendrive está pronto" sem a mensagem verde é falha do agente (caso candidato no
  digitalstoregamesproject), não deste app.

## Análise 2026-12-04 (sessão de correção)

Símbolos abertos:
- `fixedBadAvatarPreparationService.ts::waitForFormattedDevice` — enumera até 20× (500 ms entre falhas) e devolve
  o **primeiro** candidato na letra, `safety.allowed`, tamanho em 1% e FAT32. Não olha se a identidade do volume
  já assentou. Em erro, `explainSlowEnumeration(lastError)`.
- `::prepareFixedBadAvatarDevice` — `effectiveDeviceFingerprint = device.fingerprint` do candidato acima; usado
  na conferência de 20% (`requireSafeWindowsUsbTarget`), no `transactionId`, no plano e no revalidador da cópia.
- `windowsUsbDeviceService.ts::ENUMERATE_REMOVABLE_SCRIPT` (nativa) — linha com `DiskNumber=-1` e
  `DiskUniqueId=SerialNumber=VolumeGuid=` saída do `mountvol <raiz> /L`; se o `mountvol` não responde, cai em
  `'removable|'+raiz+'|'+TotalSize+'|'+VolumeLabel`. `SizeBytes=DriveInfo.TotalSize`.
- `deviceSafetyPolicy.ts::createDeviceFingerprint` — hash de disco/partição, `diskUniqueId`, `serialNumber`,
  `volumeGuid`, nome, barramento, `sizeBytes`, raiz. Numa linha nativa, tudo o que muda é **`volumeGuid`** e
  **`TotalSize`** (e o rótulo, se o `volumeGuid` for o de fallback).
- `::assertDeviceStillMatches` — exato ou sintético; em erro lança "O dispositivo mudou desde a seleção".
- `windowsUsbDeviceService.ts::requireSafeWindowsUsbTarget` — nativa → retry pela física
  (`planRevalidationRetry`); a física nunca reproduz um `fingerprint` nativo de `volumeGuid` de fallback. Em erro
  final lança o erro da 1ª tentativa **sem logar o que viu**.
- `fat32Format.ts` — os caminhos de formatação fazem `mountvol <letra> /D` e diskpart (`format ... label=`),
  e no fim `Set-Volume -NewFileSystemLabel` se o rótulo não pegou: o volume é desmontado/remontado e o rótulo pode
  chegar depois.
- `usbSelectionIdentity.ts::isSamePhysicalUsbSelection` (proposta da T2) — para linha nativa compara só o
  `volumeGuid`: **não resolve** se é o próprio `volumeGuid` que oscila logo depois da formatação. Descartada.

Linha do tempo do log (todas pela nativa): 20:09:22.9 tentativa reprovada; 20:09:35.1 (12 s depois — o volume
ocupado) aceita; 20:09:43.7 a conferência de 20% vê outro `fingerprint`. O volume ainda estava assentando quando
`waitForFormattedDevice` aceitou a primeira leitura.

Hipóteses:
- 2 (volume ainda remontando quando a 1ª leitura foi aceita) — **adotada**: a única entrada que difere entre duas
  linhas nativas do mesmo pendrive é `volumeGuid`/`TotalSize`/rótulo, e todas as três são o que a formatação acabou
  de mexer.
- 1 (física × nativa) — **descartada para este caso**: as três enumerações do log são nativas.
- Relaxar a conferência de 20% para "mesmo disco físico" — **descartada**: a linha nativa não tem identidade
  física, e afrouxar a conferência vale também para o revalidador da cópia inteira.

Correção (T2 revista): `waitForFormattedDevice` só devolve o candidato quando **duas leituras seguidas** dão o mesmo
`fingerprint`; enquanto oscila, loga `volumeGuid`/tamanho/rótulo das duas leituras. T1: `requireSafeWindowsUsbTarget`
loga o que viu quando recusa (início do `fingerprint` esperado e atual, `volumeGuid`, tamanho, origem), para o próximo
caso dizer qual campo mudou. Teste: `tests/unit/waitForFormattedDevice.test.cjs` (mock de
`enumerateSafeWindowsUsbDevices`). T3 (mensagem "o pendrive foi apagado") fica para depois.

## Tarefas propostas / Próximos passos

| # | o quê | onde | teste que prova |
|---|---|---|---|
| T1 | Provar a hipótese 1 ou 2: logar `fingerprint`, `volumeGuid` e origem da enumeração nos dois pontos | `fixedBadAvatarPreparationService.ts::waitForFormattedDevice` e a conferência de 20% | log de um preparo com "Formatar antes" num pendrive real |
| T2 | Depois de formatar o próprio app, conferir o disco pela identidade **física** (mesma regra de `isSamePhysicalUsbSelection` da 2.12.130), não pelo `fingerprint` de volume | conferência de 20% em `prepareFixedBadAvatarDevice` | unitário: o mesmo disco com `volumeGuid` novo passa; outro disco na mesma letra continua recusado |
| T3 | Preparo que falha depois de formatar diz isso na tela ("o pendrive foi apagado e não ficou pronto; clique em Preparar de novo") | tradução do erro do preparo | unitário da mensagem |
