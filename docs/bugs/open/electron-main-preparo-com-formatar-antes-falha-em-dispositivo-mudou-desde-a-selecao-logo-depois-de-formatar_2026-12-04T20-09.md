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
- **Relacionado:** [retest/badavatar-preparo-expoe-enoent-cru-na-tela-e-trava-em-dispositivo-mudou-sem-atualizar-lista_2026-11-16T21-35](../retest/badavatar-preparo-expoe-enoent-cru-na-tela-e-trava-em-dispositivo-mudou-sem-atualizar-lista_2026-11-16T21-35.md)
  (corrigido na 2.12.130). **Não é reincidência dele:** aquele corrigiu o `fingerprint` vencido que a **tela** mandava
  ao clicar de novo; aqui a tela mandou o certo, o preparo passou da formatação, e quem recusou foi a conferência
  **interna** do processo principal, contra o `fingerprint` que ele mesmo obteve depois de formatar.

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
3. Ligado a [retest/electron-main-hd-externo-estoura-12s-na-enumeracao-fisica-e-recuperacao-nativa-e-cega-para-fixed_2026-11-12T20-35](../retest/electron-main-hd-externo-estoura-12s-na-enumeracao-fisica-e-recuperacao-nativa-e-cega-para-fixed_2026-11-12T20-35.md)? Não conferido.

## Escopo — o que NÃO é este bug

- O texto da falha é tradução certa: o defeito é a recusa, não a mensagem.
- A janela sumindo durante a conversa é outro bug:
  [electron-main-minimizar-ou-fechar-esconde-a-janela-na-bandeja-sem-aviso-e-o-leigo-acha-que-o-app-fechou_2026-12-04T20-00](electron-main-minimizar-ou-fechar-esconde-a-janela-na-bandeja-sem-aviso-e-o-leigo-acha-que-o-app-fechou_2026-12-04T20-00.md).
- O agente dizer "o pendrive está pronto" sem a mensagem verde é falha do agente (caso candidato no
  digitalstoregamesproject), não deste app.

## Tarefas propostas / Próximos passos

| # | o quê | onde | teste que prova |
|---|---|---|---|
| T1 | Provar a hipótese 1 ou 2: logar `fingerprint`, `volumeGuid` e origem da enumeração nos dois pontos | `fixedBadAvatarPreparationService.ts::waitForFormattedDevice` e a conferência de 20% | log de um preparo com "Formatar antes" num pendrive real |
| T2 | Depois de formatar o próprio app, conferir o disco pela identidade **física** (mesma regra de `isSamePhysicalUsbSelection` da 2.12.130), não pelo `fingerprint` de volume | conferência de 20% em `prepareFixedBadAvatarDevice` | unitário: o mesmo disco com `volumeGuid` novo passa; outro disco na mesma letra continua recusado |
| T3 | Preparo que falha depois de formatar diz isso na tela ("o pendrive foi apagado e não ficou pronto; clique em Preparar de novo") | tradução do erro do preparo | unitário da mensagem |
