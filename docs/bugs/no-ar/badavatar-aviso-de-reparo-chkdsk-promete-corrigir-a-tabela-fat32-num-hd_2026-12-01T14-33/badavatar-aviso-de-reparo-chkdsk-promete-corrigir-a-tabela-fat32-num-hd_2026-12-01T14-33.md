---
movido_por: Luis Tiago - 2026-12-11 - "Migrar + init"
---
# Bug: na tela de preparo, o aviso "Sistema de arquivos com inconsistências" oferece o CHKDSK "para corrigir a tabela FAT32" num HD em NTFS, que o Xbox não lê de jeito nenhum

## Status

- **Status:** Em reteste (movido de `open/` para `retest/` em 2026-12-10).
- **Corrigido em:** 2.12.149 (`ecb0e05`).
- **Falta para `closed/`:** publicar a 2.12.149 e ver, num HD NTFS/exFAT com aviso de saúde do Windows, a tela sem
  o botão "Reparar (CHKDSK)", com o aviso de formatar e o rótulo "Precisa formatar para o Xbox 360".

---

- **Detectado em:** 2026-12-01 14:33 (chamado #473 do painel, sessão `26311540142175@lid`, `XBOX360_AGENT`)
- **Origem:** print do cliente + leitura de `src/electron-app/renderer/components/BadAvatarUsbPage.tsx` (L648 e L681-700)
- **Classe:** UI confusa (dois caminhos oferecidos e só um serve)
- **Severidade:** P3 - Baixo. O cliente travou na escolha (*"Qual dos dois escolho"*) e o agente resolveu certo em 1
  turno. Seguindo o aviso, ele faria um CHKDSK inútil e continuaria com um HD que o Xbox não lê.
- **Complexidade:** baixa (texto e condição na UI)
- **Reincidência:** primeira vez

## Sintoma

Às 16:46 UTC de 2026-11-29, Companion 2.12.134, o cliente manda o print da tela de preparo (modo RGH) com dois
círculos à mão e pergunta *"Qual dos dois escolho"* **[208041]**. A tela mostra, ao mesmo tempo:

- `D:\ - JMicron Generic (465.8 GB)` · **`NTFS`** · `381.4 GB livres` · **`Pronto para uso`**;
- o aviso âmbar *"Sistema de arquivos com inconsistências — Use "Reparar (CHKDSK)" para corrigir a tabela FAT32
  preservando seus jogos, perfil e saves."*, com o botão **Reparar**;
- a opção **Formatar antes** (*"Opcional. Apaga tudo do dispositivo..."*).

O agente respondeu certo: *"Se não tiver nada importante nesse HD, marque Formatar antes. O Xbox 360 precisa de FAT32 e
o seu está em NTFS."* **[208042]**

## Evidência

- `Wpp_proccess` **208041** (descrição do print acima) e **208042** (resposta do agente).
- `BadAvatarUsbPage.tsx` L681: o aviso aparece com `selectedDevice.needsRepair || healthStatus === "Warning" ||
  /Repair|Need|Corrupt/.test(operationalStatus)`, **sem olhar o sistema de arquivos**. Em L686-687 o texto fixo fala
  em "tabela FAT32" e em preservar "jogos, perfil e saves".
- `BadAvatarUsbPage.tsx` L648: o rótulo é `deviceAllowed ? "Pronto para uso" : "Não pode ser usado"`. Ele diz que o
  dispositivo pode ser escolhido, não que já está pronto para o Xbox, mas aparece ao lado de `NTFS`.

## Causa raiz

Lida no código, não medida: o aviso de reparo foi escrito para pendrive FAT32 (BadAvatar). Ele é mostrado para qualquer
volume com sinal de saúde ruim, inclusive NTFS/exFAT, que só têm um caminho: formatar. **Não verificado:** por que o
Windows marcou este volume NTFS como `needsRepair`/`Warning`. Isso não muda o defeito.

## Escopo — o que NÃO é este bug

- O preparo que veio depois (com "Formatar antes") deu certo às 16:51. Não há dano.
- Os preparos que falharam às 22:56/22:58 estão no bug do modal "Formate o disco" (`retest/`, evidência do #473).

## Tarefas propostas

| # | o quê | onde | teste que prova |
|---|---|---|---|
| T1 | Fora de FAT32, não mostrar o aviso de CHKDSK. Mostrar no lugar: *"Este HD está em NTFS/exFAT, que o Xbox 360 não lê. Para usar, marque Formatar antes (apaga tudo)."* | `BadAvatarUsbPage.tsx` L681-700 | teste de componente ou snapshot: dispositivo `fileSystem: "NTFS"` + `needsRepair: true` → sem botão Reparar, com o texto de formatar; `FAT32` + `needsRepair` → aviso atual |
| T2 | Ao lado de NTFS/exFAT, trocar "Pronto para uso" por algo como "Precisa formatar para o Xbox" | `BadAvatarUsbPage.tsx` L648 | mesmo teste |

`renderer-dist` é versionado: depois de mexer no renderer, rodar o `vite build` e commitar os arquivos novos.

## Análise para a correção (2026-12-10)

Símbolos abertos:

- `renderer/components/BadAvatarUsbPage.tsx::BadAvatarUsbPage` — `deviceAllowed = selectedDevice?.safety?.allowed === true`
  (L267). O rótulo de L648 e o aviso de L681-700 confirmados como descritos acima. O aviso só abre o
  `DriveRepairModal` (`setRepairModalOpen(true)`); não há outro uso da condição.
- `infrastructure/windowsUsbDeviceService.ts` (L505-523) — `needsRepair` = `HealthStatus` `Warning|Unhealthy` ou
  `OperationalStatus` `Repair|Need|Corrupt`, de `Get-Volume`, **qualquer sistema de arquivos**. `fileSystem` vem de
  `row.FileSystem` (L401): `FAT32`, `NTFS`, `exFAT`, `RAW` ou vazio.
- `services/preparedDeviceCopy.ts` — módulo dos textos do dispositivo, já importado pela página e testado por
  `tests/unit/preparedDeviceCopy.test.cjs` (via `services/preparedDeviceCopy.js` compilado pelo `npm run tsc`).
- `tests/electron/badavatar-prepare-e2e.cjs` — monta o `BadAvatarUsbPage.tsx` real no Electron com a listagem de USB
  mockada (`state.driveQueue`); 4 cenários; já tem fixtures exFAT/FAT32/NTFS. Nenhum procura "Pronto para uso".

Hipóteses descartadas:

- Teste de componente com React Testing Library: o projeto não tem (testes de renderer são E2E Playwright+Electron).
  Usar o E2E existente.
- Esconder o aviso só para NTFS: exFAT, RAW e vazio também não têm reparo que sirva ao Xbox. A regra fica "reparo só
  em FAT32".

Tasks:

| # | o quê | onde | teste |
|---|---|---|---|
| T1 | `isXbox360FileSystem(fs)` (só `FAT32`) e `NOT_FAT32_NOTICE(fs)`; aviso de CHKDSK só em FAT32, fora dele aviso de formatar | `preparedDeviceCopy.ts`, `BadAvatarUsbPage.tsx` L681-700 | unit `preparedDeviceCopy.test.cjs`; E2E cenário 5 (NTFS+`needsRepair` sem botão Reparar, com o texto; FAT32+`needsRepair` com o botão) |
| T2 | rótulo "Precisa formatar para o Xbox 360" (âmbar) quando o sistema de arquivos é conhecido e não é FAT32 | `BadAvatarUsbPage.tsx` L647-649 | E2E cenário 5 |

## Correção aplicada (2.12.149, `ecb0e05`)

- `services/preparedDeviceCopy.ts`: `isXbox360FileSystem(fs)` (só `FAT32`, sem diferenciar maiúsculas) e
  `notFat32Notice(fs)` (título + texto: formato atual, "o Xbox 360 só lê FAT32", "Formatar antes").
- `BadAvatarUsbPage.tsx`: condição de saúde ruim extraída para `deviceUnhealthy`; o aviso de CHKDSK só aparece com
  `deviceUnhealthy && FAT32`; com `deviceUnhealthy` fora de FAT32 aparece o `notFat32Notice` (sem botão). Rótulo:
  `needsXboxFormat` (sistema de arquivos conhecido e não FAT32) → "Precisa formatar para o Xbox 360" em âmbar.
- `docs/PRIMEIROS-PASSOS.md`: seção "Precisa formatar para o Xbox 360".

Verificação:

- `node --test tests/unit/*.test.cjs` → 536/536 (novo caso em `preparedDeviceCopy.test.cjs`).
- `tests/electron/badavatar-prepare-e2e.cjs` cenário 5 (NTFS+`needsRepair`: sem "Reparar (CHKDSK)", sem "Pronto para
  uso", com o aviso de formatar; depois FAT32+`needsRepair` pelo "Atualizar": botão de reparo e "Pronto para uso") →
  5/5 cenários passaram. **Obs.:** nesta máquina o E2E só passa com o `page.goto` acima de 15 s (Vite frio, cache em
  pasta temporária, ~80 s no total); a falha por timeout acontece antes do cenário 1 e não é desta mudança.

## Revisão 1 do `ecb0e05` (2026-12-10, `code-reviewer`)

Achados conferidos no código antes de corrigir:

| # | achado | prova no código | correção |
|---|---|---|---|
| R1 | O CHKDSK ainda era oferecido num NTFS pelo caminho de erro. Sem "Formatar antes", `requireCleanFileSystem` (bit de sujo, entradas ilegíveis) roda **antes** da checagem de FAT32. Um NTFS sujo voltava "Reparar (CHKDSK)", e a tela mostrava o aviso âmbar novo ("formatar") junto com o erro vermelho ("reparar") e o botão "Reparar Pendrive (CHKDSK) Agora" | `fixedBadAvatarPreparationService.ts::runFixedPreparation` L715-719 contra L767-769; `badAvatarPrepareError.ts` L183-187; botão em `BadAvatarUsbPage.tsx` (procura "Reparar (CHKDSK)" no erro) | sem formatar, conferir FAT32 primeiro (`requireFat32`, antes de `requireNoLegacyXbox360Container`). O erro passa a ser "ainda precisa ser formatado" (`badAvatarPrepareError.ts` L209-210). Teste: `fixedPreparationErasedByFormat.test.cjs`, NTFS sujo sem formatar → mensagem de FAT32, `isVolumeDirty` nunca chamado |
| R2 | O aviso manda marcar "Formatar antes" mesmo com a caixa desabilitada (sem `fat32format.exe` ou sem volumeGuid estável) | `safeFormattingAvailable` = `formatAvailable && deviceAllowed && hasStableVolumeIdentity`; o cartão da caixa já explica que está indisponível | `notFat32Notice(fs, canFormat)`: sem formatador, "use outro pendrive ou HD que já esteja em FAT32" |
| R3 | Dispositivo bloqueado recebia "Não pode ser usado" + "marque Formatar antes" + motivo do bloqueio | o aviso não olhava `deviceAllowed` | só mostrar com `deviceAllowed` |
| R4 | Rótulo (`needsXboxFormat`, exige fs conhecido) e aviso (`!isXbox360FileSystem`, inclui vazio) com regras diferentes | `BadAvatarUsbPage.tsx` | o aviso usa `needsXboxFormat`; o ramo de fs vazio do `notFat32Notice` sai (não tem mais quem chame) |
| R5 | HD `preparado-xenia` com saúde ruim mostrava dois avisos âmbar com a mesma instrução | `CROSS_CONSOLE_NOTICE.xeniaDriveInXbox360Flow` já diz "marque Formatar antes" | não mostrar o aviso de formatar quando `xboxOneSeriesState === "preparado-xenia"` |
| R6 | `preparedDeviceCopy.ts` citava `docs/bugs/open/…`, mas o doc foi movido | — | citar só o nome do arquivo |

Pontos sem achado (o revisor abriu o código): as três fontes de `fileSystem` (`DriveInfo.DriveFormat`, `Get-Volume`,
`Win32_LogicalDisk`) escrevem `FAT32` e passam por `asString` (trim). Nenhum FAT32 legítimo perde o botão de reparo.
Sem "Formatar antes", o backend recusa NTFS e nunca formata sozinho. O cenário 5 do E2E falha sem a correção.

Fora do escopo, para registro separado: `BLOCK_REASONS.MULTIPLE_MOUNTED_PARTITIONS` (`BadAvatarUsbPage.tsx` L73) manda
marcar "Formatar antes", mas esse código bloqueia o dispositivo (`deviceSafetyPolicy.ts` L163-168 → `allowed: false`),
e com ele a caixa fica desabilitada. Isso já existia antes deste bug.

### Correção da revisão 1

- R1 `fixedBadAvatarPreparationService.ts`: `requireFat32(device)` (a mesma checagem de antes, agora em função) roda no
  começo do bloco sem formatar e de novo depois da formatação. Teste novo em `fixedPreparationErasedByFormat.test.cjs`:
  rodado contra o `.js` compilado do `ecb0e05`, **falhou** com a mensagem "O sistema de arquivos do pendrive está
  danificado… Reparar (CHKDSK)…". Com a correção, passou.
- R2 a R6 em `BadAvatarUsbPage.tsx` e `preparedDeviceCopy.ts`, como na tabela acima.
- Verificação: `npm run tsc`, `renderer:typecheck`, `node --test tests/unit/*.test.cjs` → 538/538. E2E
  `badavatar-prepare-e2e.cjs`: 5/5 cenários, de novo com o `goto` de 180 s numa cópia temporária.
