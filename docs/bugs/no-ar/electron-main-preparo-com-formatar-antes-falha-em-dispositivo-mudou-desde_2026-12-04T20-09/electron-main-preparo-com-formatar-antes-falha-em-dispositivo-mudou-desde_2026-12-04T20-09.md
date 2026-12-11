---
movido_por: Luis Tiago - 2026-12-11 - "Migrar + init"
---
# Bug: preparo com "Formatar antes" formata o pendrive e logo depois falha com "O dispositivo mudou desde a seleção", e deixa só `.xbox-downloader` no pendrive

Prioridade: P2 — 1 conversa (com chamado #517), 0 reembolsos, última 2026-12-04, vivo na versão publicada (2.12.139: `fixedBadAvatarPreparationService.ts`, `deviceSafetyPolicy.ts` e `windowsUsbDeviceService.ts` sem mudança desde 2026-11-25)

- **Detectado em:** 2026-12-04 20:09 UTC (triagem geral do dia, chamado **#517**, `XBOX360_AGENT`) Problema: #35 (memória gravada em 2026-12-10).
- **Origem:** conversa de suporte + telemetria **15619** (`error_logs` seq 0-2) + leitura de
  `src/electron-app/services/fixedBadAvatarPreparationService.ts::prepareFixedBadAvatarDevice`,
  `::waitForFormattedDevice` e `src/electron-app/infrastructure/deviceSafetyPolicy.ts::assertDeviceStillMatches`
- **Errors (serviço):** `15619` — `ElectronApp v2.12.134`, Windows 10 19045, pendrive "Generic Flash Disk" 64 GB
- **Classe:** fail (preparo interrompido depois de formatar; o cliente fica com um pendrive vazio que parece pronto)
- **Severidade:** P2 - Médio. O agente leu o pendrive com rótulo `BADAVATAR` e só `.xbox-downloader` e disse
  *"o pendrive está pronto"* **[218772]**; o pendrive foi levado para o console de outra pessoa.
- **Complexidade:** média
- **Relacionado:** [retest/badavatar-preparo-expoe-enoent-cru-na-tela-e-trava-em-dispositivo-mudou-sem-atualizar-lista_2026-11-16T21-35](../badavatar-preparo-expoe-enoent-cru-na-tela-e-trava-em-dispositivo-mudou_2026-11-16T21-35/badavatar-preparo-expoe-enoent-cru-na-tela-e-trava-em-dispositivo-mudou_2026-11-16T21-35.md)
  (corrigido na 2.12.130). **Não é reincidência dele:** aquele corrigiu o `fingerprint` vencido que a **tela** mandava
  ao clicar de novo; aqui a tela mandou o certo, o preparo passou da formatação, e quem recusou foi a conferência
  **interna** do processo principal, contra o `fingerprint` que ele mesmo obteve depois de formatar.

## Resolução (2.12.140 → 2.12.142) — aguardando reteste

Estado atual (2.12.142):
- **Espera depois de formatar** (`waitForFormattedDevice`): duas leituras seguidas com o mesmo `fingerprint` e, se o
  pendrive tinha GUID antes (a tela só libera "Formatar antes" nesse caso), só com o GUID de volta (2.12.140/141).
- **Toda revalidação** (`requireSafeWindowsUsbTarget`: início, 20%, cópia, prévia): se a linha vem sem GUID de volume
  (`mountvol` falhou) e não casa, relê a mesma unidade até 2× com 1 s de pausa antes de recusar, e loga
  `revalidacao de <raiz> sem GUID do volume (...); lendo de novo`. Aceitar continua exigindo o `fingerprint` exato (T4,
  2.12.142).
- **Tela** (T3, 2.12.142): erro lançado depois de a formatação terminar sai marcado (`markErasedByFormat`), e a
  mensagem começa com "A formatação já apagou o seu pendrive ou HD (X:), mas o preparo parou antes de terminar: ele
  ainda não está pronto para o Xbox 360." seguida da orientação de sempre.
- Testes: `waitForFormattedDevice.test.cjs` (7), `usbRevalidationMountvolReread.test.cjs` (4),
  `fixedPreparationErasedByFormat.test.cjs` (2), mais 1 caso em `badAvatarHandlers.test.cjs`. Cada regra tem um caso que
  reprova quando ela é removida do JS compilado (7 mutações na 2.12.141, 6 na 2.12.142). Suíte unitária: 519/519.

Histórico da 2.12.140 (o texto abaixo descreve a primeira versão; o log já não leva rótulo nem GUID cru):

- `waitForFormattedDevice` (exportada) só devolve o dispositivo quando duas leituras seguidas dão o mesmo
  `fingerprint`; enquanto oscila, loga `dispositivo formatado ainda assentando: <antes> -> <depois>` e, ao aceitar,
  `dispositivo formatado estavel: ...` (início do `fingerprint`, `volumeGuid`, tamanho, rótulo, origem).
- `requireSafeWindowsUsbTarget` loga `revalidacao recusou <raiz>: esperado ..., atual ...` antes de lançar o erro.
- Teste: `src/electron-app/tests/unit/waitForFormattedDevice.test.cjs` (2 casos; com o código antigo o 1º devolve a
  primeira leitura e reprova).
- Reteste: preparo com "Formatar antes" num pendrive real; no log, `dispositivo formatado estavel` antes de 13% e
  nenhuma `revalidacao recusou`. Se uma `revalidacao recusou` aparecer, o campo que mudou está na linha.
- ~~Fica aberto: T3~~ — feito na 2.12.142 (ver "Estado atual").

### Revisão de 7878143 (code-reviewer + conferência própria, 2026-12-04)

Provado:
- Mutação no JS compilado: "aceitar a 1ª leitura" reprova os 2 testes, e "sem zerar a contagem" reprova o 2º. O teste
  pega o que diz.
- `mountvol` manda o **erro para o stdout**: `((& $mountvol 'Q:\' '/L' 2>$null) -join '').Trim()` devolve
  `O sistema nao pode encontrar o arquivo especificado.` (e `C:\` devolve `\\?\Volume{...}\`). Então, quando o
  `mountvol` falha logo depois da formatação, a linha nativa não cai no fallback `removable|...`: o **texto do erro**
  vira `volumeGuid`, `DiskUniqueId` e `SerialNumber`. Duas leituras seguidas com o mesmo erro passam pela regra de
  7878143, e a conferência de 20% vê o GUID real e recusa. O retry pela física não salva: o `fingerprint` sintético usa
  o tamanho da partição/disco, e o nativo usa o `TotalSize` do FAT32.
- `explainSlowEnumeration` devolve sem mudança o que não é timeout. Em 7878143, a leitura boa e não confirmada
  sobrescrevia um `lastError` de timeout e o cliente perdia a mensagem de "computador lento".
- `formatBadAvatarPrepareErrorForUser` traduz `^O dispositivo (?:formatado ainda )?não voltou` como "desconectou ou não
  respondeu direito".
- O log de 7878143 gravava o **rótulo** do volume, e o GUID de fallback carrega o rótulo. O log vai cru para a
  telemetria (`telemetry.ts::readLogTail`), e nenhum log anterior gravava rótulo nem GUID.

Achados e o que muda (2.12.141):
1. (alta) Só conta como assentada a linha com GUID do gerenciador de montagem (`\\?\Volume{...}\`), quando o
   dispositivo de antes da formatação tinha um. Se o `mountvol` nunca respondeu nessa máquina, a regra não se aplica e
   o comportamento fica o de antes. A regra é `deviceSafetyPolicy.ts::isMountManagerVolumeGuid`, e o chamador passa o
   veredito do `device` anterior.
2. (média) Uma leitura que falha entre duas boas não zera mais a contagem: a igualdade do `fingerprint` já garante que é
   o mesmo volume. Se a 1ª leitura boa cair na última tentativa, há mais uma leitura para confirmar. Antes, 19 falhas e
   1 sucesso devolviam o pendrive, e em 7878143 lançavam erro.
3. (média) A leitura boa e não confirmada não mexe em `lastError`, então o timeout ainda vira a mensagem de "computador
   lento". Se nunca houve erro, o laço termina com a mensagem que já existia: "O dispositivo não voltou a ficar
   disponível após a formatação" ("desconectou ou não respondeu direito" na tela).

Testes (`waitForFormattedDevice.test.cjs`, 7 casos, relógio falso, 0,25 s): cada regra nova tem um caso que reprova
quando a regra é removida do JS compilado (sem a regra do GUID; zerando a contagem na falha; sem a leitura extra;
sobrescrevendo `lastError`). Suíte unitária inteira: 512/512. No reteste, o log também pode mostrar
`dispositivo formatado sem GUID do volume: ... guid=erro`, que é o mecanismo acontecendo e sendo esperado.
4. (baixa) `enumerateSafeWindowsUsbDevices(false, root)`: com um disco Fixed interno que não é o do sistema, cada
   leitura deixa de rodar a passada física de HD, que a leitura a mais tinha dobrado.
5. (baixa) O log usa `deviceSafetyPolicy.ts::describeVolumeIdentity`: início do `fingerprint`, tipo do GUID
   (`volume`/`fallback`/`erro`), tamanho e origem. Sem rótulo e sem o GUID cru.

Risco que continuava (fechado pela T4 na 2.12.142): uma falha passageira do `mountvol` **na conferência de 20% ou no
revalidador da cópia** também mudava o `fingerprint` e matava o preparo, porque o texto do erro entra na identidade.
Se ainda aparecer `revalidacao recusou ... guid=erro` depois de duas linhas `lendo de novo`, o `mountvol` ficou mais
de ~2 s sem responder, e a pausa precisa crescer.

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
3. Ligado a [retest/electron-main-hd-externo-estoura-12s-na-enumeracao-fisica-e-recuperacao-nativa-e-cega-para-fixed_2026-11-12T20-35](../electron-main-hd-externo-estoura-12s-na-enumeracao-fisica-e-recuperacao_2026-11-12T20-35/electron-main-hd-externo-estoura-12s-na-enumeracao-fisica-e-recuperacao_2026-11-12T20-35.md)? Não conferido.

## Escopo — o que NÃO é este bug

- O texto da falha é tradução certa: o defeito é a recusa, não a mensagem.
- A janela sumindo durante a conversa é outro bug:
  [electron-main-minimizar-ou-fechar-esconde-a-janela-na-bandeja-sem-aviso-e-o-leigo-acha-que-o-app-fechou_2026-12-04T20-00](../../concluido/electron-main-minimizar-ou-fechar-esconde-a-janela-na-bandeja-sem-aviso-e_2026-12-04T20-00/electron-main-minimizar-ou-fechar-esconde-a-janela-na-bandeja-sem-aviso-e_2026-12-04T20-00.md).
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

## Análise de T3 e T4 (2026-12-04)

Símbolos abertos:
- `windowsUsbDeviceService.ts::requireSafeWindowsUsbTarget` — uma enumeração (`enumerateSafeWindowsUsbDevices(false,
  raiz)`), exige uma linha só e chama `assertDeviceStillMatches`. Se recusa, tenta o **outro** script
  (`planRevalidationRetry`: nativa → física). Isso não salva um `mountvol` que falhou: a linha física nunca reproduz o
  `fingerprint` nativo. No fim loga e lança o erro da 1ª tentativa. Passam por ela a conferência do início, a de 20%, o
  revalidador da cópia (`createThrottledUsbTargetRevalidator`), a prévia e o fluxo One/Series.
- Os testes existentes (`usbFixedDriveMerge`, `powershellSlowMachine`, `usbFixedOnlyPhysicalDeadline`) usam GUID no
  formato real, então uma releitura que só dispara **sem** GUID não muda a ordem de scripts que eles fixam. O
  `fakePowerShell` (mock do `child_process.spawn`) devolve a mesma saída em toda chamada; a T4 precisa de uma variante
  que devolva uma sequência.
- `BadAvatarUsbPage.tsx:268/332` (`hasStableVolumeIdentity`) só deixa marcar "Formatar antes" quando o pendrive tem GUID
  `^\\?\Volume{...}\?$`. Então, com formatação, `requireVolumeGuid` de `waitForFormattedDevice` vale sempre.
  `isMountManagerVolumeGuid` passa a aceitar a barra final opcional, como a tela.
- `prepareFixedBadAvatarDevice` — a formatação termina em `formatVolumeFat32` (até 12%). Tudo o que lança depois disso
  (inclusive `waitForFormattedDevice`) já encontra o pendrive apagado. O corpo é longo e tem `try/finally` próprio, por
  isso a marca vai num invólucro: o corpo vira `runFixedPreparation(request, onProgress, formatted)` e
  `prepareFixedBadAvatarDevice` marca o erro quando `formatted.done`.
- `badAvatarPrepareError.ts::formatBadAvatarPrepareErrorForUser` — cadeia de `if` com retornos antecipados. Só importa
  `userFriendlyError` (sem ciclo com o serviço), e só `ipc/badAvatarHandlers.ts` a usa. O handler passa o **mesmo
  objeto** de erro (sem serialização). O corpo vira `describePrepareError`, e a função pública põe o prefixo quando o
  erro vem marcado.
- `BadAvatarUsbPage.tsx:926` só testa `error.includes("Reparar (CHKDSK)")`. Um prefixo não quebra isso, e o renderer
  não muda (sem `vite build`).

Achado fora do escopo (não é T3 nem T4): o backup preventivo de perfis e saves só volta ao pendrive a 97%
(`restoreUsbUserProfilesAndSaves`). Se o preparo falha depois de formatar, o backup fica só no PC, e o próximo preparo
não o restaura (`userContentBackupSnapshotDir` é local da execução). A confirmação da tela promete "restaurados
automaticamente após a formatação". Vai para um registro próprio.

## Tarefas propostas / Próximos passos

| # | o quê | onde | teste que prova |
|---|---|---|---|
| T1 (feito, 7878143/9af68a3) | Provar a hipótese 1 ou 2: logar `fingerprint`, `volumeGuid` e origem da enumeração nos dois pontos | `fixedBadAvatarPreparationService.ts::waitForFormattedDevice` e a conferência de 20% | log de um preparo com "Formatar antes" num pendrive real |
| T2 (feito com outra regra, ver Análise e Revisão) | Depois de formatar o próprio app, conferir o disco pela identidade **física** (mesma regra de `isSamePhysicalUsbSelection` da 2.12.130), não pelo `fingerprint` de volume | conferência de 20% em `prepareFixedBadAvatarDevice` | unitário: o mesmo disco com `volumeGuid` novo passa; outro disco na mesma letra continua recusado |
| T3 (feito, 2.12.142) | Preparo que falha depois de formatar diz isso na tela ("o pendrive foi apagado e não ficou pronto; clique em Preparar de novo") | `prepareFixedBadAvatarDevice` marca o erro lançado depois de `formatVolumeFat32` (não deduzir pelo `percent` do progresso no handler); `badAvatarPrepareError.ts::formatBadAvatarPrepareErrorForUser` acrescenta a frase quando marcado. Conferir se o `BadAvatarUsbPage.tsx` casa algum texto da mensagem antes de mudar | `badAvatarPrepareError.test.cjs`: erro marcado leva a frase, o não marcado não |
| T4 (feito, 2.12.142) | Falha passageira do `mountvol` na conferência de 20%, no revalidador da cópia e na prévia: quando `requireSafeWindowsUsbTarget` recusa por identidade e a linha atual não tem GUID de volume (`!isMountManagerVolumeGuid`), reler a mesma enumeração 1–2× com pausa curta antes de recusar. É seguro porque aceitar continua exigindo o `fingerprint` exato; só custa tempo no caminho de falha. Tratar o erro do `mountvol` como falha dentro dos scripts **não basta sozinho**: o fallback `removable|...` também difere do `fingerprint` real | `windowsUsbDeviceService.ts::requireSafeWindowsUsbTarget` | harness `fakePowerShell` de `usbFixedDriveMerge.test.cjs` (mock do `spawn`), estendido para devolver uma sequência por chamada: GUID com erro e depois real → passa; outro pendrive → recusa; recusa com GUID real → sem releitura |
| T5 | Provar o mecanismo: preparo com "Formatar antes" num pendrive **descartável** > 32 GB (o cliente usava um de 64 GB, ramo `fat32format`) e ler o log: `sem GUID do volume`/`ainda assentando` confirmam; `revalidacao recusou ... guid=volume` seria outro mecanismo | máquina do dono | log do preparo |
