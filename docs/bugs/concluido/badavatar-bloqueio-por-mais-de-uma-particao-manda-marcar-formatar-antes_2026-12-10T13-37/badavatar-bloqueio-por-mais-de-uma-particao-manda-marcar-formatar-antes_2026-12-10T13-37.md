---
fecha_por: prova
tasks: [TASK-0016, TASK-0026]
versao_minima: 2.12.151
---
# Bug: dispositivo com mais de uma partição é bloqueado, e a mensagem manda marcar "Formatar antes", que o próprio bloqueio desabilita

- **Detectado em:** 2026-12-10 13:37 (revisão do `ecb0e05`, bug
  `badavatar-aviso-de-reparo-chkdsk-promete-corrigir-a-tabela-fat32-num-hd-ntfs_2026-12-01T14-33.md`)
- **Origem:** leitura de código. Não houve chamado de cliente.
- **Classe:** UI confusa (instrução que não tem como ser seguida)
- **Severidade:** P3 - Baixo. O cliente fica sem saída na tela, mas não perde nada.
- **Complexidade:** baixa a média (depende da decisão abaixo)
- **Reincidência:** primeira vez
- **Problema:** #46 (chamado #569, 2026-12-13)

## Sintoma (esperado, não observado em campo)

Num pendrive ou HD com mais de uma partição montada, a tela de preparo mostra "Não pode ser usado" e, em vermelho, *"Este
dispositivo está dividido em mais de uma unidade. Marque “Formatar antes” para juntar tudo ou use outro pendrive ou
HD."*. A caixa "Formatar antes" está desabilitada, com o texto "O formatador FAT32 não está disponível ou o dispositivo
não passou na validação de segurança.".

## Evidência

- `infrastructure/deviceSafetyPolicy.ts` L163-168: com `mountedPartitionCount !== 1`, chama `reject("MULTIPLE_MOUNTED_PARTITIONS", …)`
  e o resultado é `allowed: false`.
- `renderer/components/BadAvatarUsbPage.tsx`:
  - L73: o `BLOCK_REASONS.MULTIPLE_MOUNTED_PARTITIONS` manda marcar "Formatar antes".
  - `safeFormattingAvailable = formatAvailable && deviceAllowed && hasStableVolumeIdentity`: com `allowed: false`, a caixa fica desabilitada.

## Causa raiz

A mensagem supõe que formatar está disponível para esse dispositivo, mas a política de segurança o bloqueia por
inteiro, inclusive a formatação.

## Tarefas propostas

| # | o quê | onde | teste que prova |
|---|---|---|---|
| T1 | Decidir com o dono: (a) só trocar o texto ("use outro pendrive ou HD, ou junte as partições no Gerenciamento de Disco do Windows"); ou (b) deixar formatar esse dispositivo. Antes da opção (b), abrir o `formatVolumeFat32` e confirmar que ele recria a tabela com uma partição só. | `BadAvatarUsbPage.tsx` L73, ou `deviceSafetyPolicy.ts` + `safeFormattingAvailable` | (a) E2E `badavatar-prepare-e2e.cjs` com `safety.codes: ["MULTIPLE_MOUNTED_PARTITIONS"]`: o texto não manda marcar a caixa desabilitada; (b) unit em `deviceSafetyPolicy.test.cjs` + E2E com a caixa habilitada |

## Observação em campo — 2026-12-13 (chamado #569, sessão `216560992014366@lid`)

Até aqui o doc dizia "esperado, não observado em campo". Foi observado. Comprador do pacote Xbox 360 (console bloqueado/LT), PC
Windows, Xbox 360 Companion **2.12.145** (print `[231473]` da barra "Xbox 360 Companion 2.12.145"), HD externo novo de 298,1 GB.

- `[231556]` 2026-12-10 18:25 UTC: a tela mostra o HD com **"Não pode ser usado"** e *"Este dispositivo está dividido em mais de uma
  unidade. Marque 'Formatar antes' para juntar tudo ou use outro pendrive ou HD."*.
- `[231565]` 18:27 UTC: a caixa "Formatar antes" está desabilitada, com *"O formatador FAT32 não está disponível ou o dispositivo
  não passou na validação de segurança."* O cliente: *"não ta me deixando selecionar o formatar"* (`[231569]`).
- O agente repetiu a instrução do app (`[231559]` "Marca a opção Formatar antes"), depois mandou baixar a versão nova do app
  (`[231568]`, o cliente já estava na 2.12.145) e pediu outro pendrive (`[231572]`). O cliente formatou no Windows duas vezes sem
  efeito (`[231575]`, `[231605]`) e só destravou **excluindo as partições** (`[231614]`; `[231617]` 18:42 UTC: "Pronto para uso",
  NTFS, 297,2 GB livres). Custo medido: ~17 min (18:25 → 18:42) e três instruções que não tinham como ser seguidas.
- Depois do desbloqueio, o preparo parou uma vez com *"não foi possível gravar ... porque ele desconectou ou falhou no meio da cópia"*
  (`[231629]`, 18:49 UTC) e terminou na segunda tentativa, em outra porta (`[231652]`, 19:00 UTC). Sem erro de telemetria da conta
  3486 (`chamado.py memoria 569` → `sem_erros`), então a causa da queda **não está provada**; não é parte deste doc.

O que isto muda: a Severidade P3 ("não perde nada") continua valendo para dados, mas o cliente leigo perdeu tempo e acionou o
atendimento. A T1 (decidir texto x formatar) segue sendo a correção; o texto da opção (a) deve citar o Gerenciamento de Disco
do Windows (excluir os volumes) como no caminho que funcionou. Doc **não** reaberto nem movido: continua em `aberto/`, sem correção publicada.

## Planejamento (pipeline 20261214-1244, 2026-12-14)

**Veredito:** corrigir — uma task `implementacao` (`texto-bloqueio-particoes`): opção (a) da T1, só o texto do bloqueio
muda; o bloqueio de segurança continua.
**Complexidade:** baixa — texto de UI num componente do `renderer/` (critério de `docs/bugs/aberto/README.md`).
**Severidade:** baixo — sem perda de dados; o cliente fica sem saída na tela e aciona o suporte (chamado #569, ~17 min),
mas há contorno (outro pendrive, ou excluir as partições no Windows).
**Fecha por:** `prova` — a Aceitação reproduz pelo caminho do usuário na tela BadAvatar USB (harness Electron com a
listagem simulada e, havendo, o pendrive de teste dividido em duas unidades); não depende de telemetria (é texto, não há
erro a casar).
**Arquivos a alterar (reserva da onda):**
- `src/electron-app/renderer/components/BadAvatarUsbPage.tsx` — texto de `BLOCK_REASONS.MULTIPLE_MOUNTED_PARTITIONS`
- `src/electron-app/tests/electron/badavatar-prepare-e2e.cjs` — cenário 6 (dispositivo bloqueado por partições)

### Decisão (a) x (b), tomada sem o dono (o pipeline roda sem ele)

Escolhida a **(a)**: trocar o texto. A (b) — deixar "Formatar antes" juntar as partições — mexe na política de segurança
de disco, e a decisão de afrouxá-la é do dono (registrada abaixo em "Hipóteses descartadas", para ele reabrir se quiser).

### Causa raiz (símbolos abertos)

- `src/electron-app/infrastructure/deviceSafetyPolicy.ts::assessDeviceSafety` (L123-171) — com `mountedPartitionCount !== 1`
  chama `reject("MULTIPLE_MOUNTED_PARTITIONS", "O disco precisa possuir exatamente uma partição montada para o fluxo
  automático.")`; devolve `allowed: codes.length === 0` → `false`. Não lança; é função pura.
- `deviceSafetyPolicy.ts::assertDeviceStillMatches` (L211-249) — além do fingerprint, lança `Operação bloqueada: …` se
  `!current.safety.allowed`. Chamada por `windowsUsbDeviceService.ts` L825/L869/L934 (`requireSafeWindowsUsbTarget`), que
  `fixedBadAvatarPreparationService.ts` (L701, L849), `badAvatarUsbService.ts` (L658/682/692) e
  `preparationPreviewService.ts` (L173) chamam antes de formatar/gravar: o veredito `allowed: false` bloqueia **também a
  formatação**, no backend do Electron, não só na tela.
- `src/electron-app/renderer/components/BadAvatarUsbPage.tsx`:
  - `BLOCK_REASONS` (L64-74) — mensagens por código; a de `MULTIPLE_MOUNTED_PARTITIONS` (L73) diz *"Marque “Formatar antes”
    para juntar tudo ou use outro pendrive ou HD."* ← **o defeito**.
  - `blockReason` (L76-80) — primeiro código com entrada em `BLOCK_REASONS`; só cai no `reasons[0]` técnico se nenhum
    tiver. Mostrado em L748-752 quando `selectedDevice && !deviceAllowed`.
  - `deviceAllowed` (L269) = `safety.allowed === true`; `safeFormattingAvailable` (L283) = `formatAvailable && deviceAllowed &&
    hasStableVolumeIdentity`; o `useEffect` (L284-286) zera `formatDrive`; a caixa (L775-791) fica `disabled` e mostra
    *"O formatador FAT32 não está disponível ou o dispositivo não passou na validação de segurança."*.
- `src/electron-app/renderer/components/XboxOneSeriesUsbPage.tsx` L72 — o mesmo código tem texto próprio, *"Use outro
  pendrive/HD ou remova as partições extras antes de preparar."*: **não** manda marcar caixa. Não é variante irmã.

### Provas (comando literal → resultado)

- `grep -n "MULTIPLE_MOUNTED\|BLOCK_REASONS\|safeFormattingAvailable…" renderer/components/BadAvatarUsbPage.tsx` → L73
  (texto), L269 (`deviceAllowed`), L283 (`safeFormattingAvailable`), L778 (`disabled={!safeFormattingAvailable …}`).
- `grep -rn "Formatar antes" --include=*.ts --include=*.tsx src/electron-app | grep -i "partiç\|unidade\|dividid"` → só
  `BadAvatarUsbPage.tsx:73`: não há outra tela com a mesma instrução.
- `grep -rn "safety.allowed\|assertDeviceStillMatches(" --include=*.ts src/electron-app` → o bloqueio vale no caminho de
  formatar/gravar (lista acima).
- Campo: chamado #569 (seção "Observação em campo"): mesma tela e texto na 2.12.145; o cliente só saiu excluindo as
  partições.

### Hipóteses descartadas (e por quê)

- **(b) Deixar "Formatar antes" juntar as partições.** O formatador conseguiria: `AGENTS.md` (`fat32Format.ts`) diz que
  `Get-XboxLayoutProblem` liga `$needsNewTable` com contagem de partições ≠ 1 e faz `clean` + `convert mbr`. Mas: (1) os
  códigos de `assessDeviceSafety` são, por desenho, os que **impedem formatar** (`AGENTS.md`, `xboxDiskLayoutPolicy.ts`: "fica
  fora de `assessDeviceSafety` de propósito: os códigos de lá impedem formatar"); (2) o `clean` apaga **as outras
  unidades** do disco (outras letras, que o cliente não escolheu na lista) — perda de dados de um volume que o usuário não
  selecionou, num HD externo que costuma ter partição de dados; (3) exigiria mudar `assessDeviceSafety`,
  `assertDeviceStillMatches`/`planRevalidationRetry` (a revalidação recusa `allowed: false`) e o gate da tela: complexidade
  alta, effort high, decisão de risco do dono. Fica como opção para o dono, não como achado (não há defeito concreto).
- **Mudar o `reason` técnico em `deviceSafetyPolicy.ts`.** Não aparece na tela quando o código tem entrada em
  `BLOCK_REASONS` (`blockReason`); só no log/`Operação bloqueada`. Fora do sintoma.
- **Variante no `XboxOneSeriesUsbPage.tsx`.** O texto de lá já é seguível (não cita caixa). Descartado.

### Tarefas

- [ ] `texto-bloqueio-particoes` (implementacao) — `BadAvatarUsbPage.tsx::BLOCK_REASONS.MULTIPLE_MOUNTED_PARTITIONS`: texto
  sem "Formatar antes", com as duas saídas (outro pendrive/HD, ou Gerenciamento de Disco do Windows: excluir as unidades e
  criar uma nova, avisando que apaga tudo; depois "Atualizar") — prova: cenário 6 do `badavatar-prepare-e2e.cjs`.

### Plano de teste

- **Offline (sem slot):** `node src/electron-app/tests/electron/badavatar-prepare-e2e.cjs` (monta o `BadAvatarUsbPage.tsx`
  real no Electron, listagem USB simulada) → 6/6 cenários; o 6 injeta `safety.codes: ["MULTIPLE_MOUNTED_PARTITIONS"]`,
  `allowed: false`.
- **T2 reprodução como o usuário (E2E):** app da lane (`npm start`) → Home → BadAvatar USB → "Xbox Bloqueado ou LT" →
  "Avançar" → selecionar um dispositivo com duas unidades montadas. Sinal do sintoma: em vermelho, *"Marque “Formatar antes”
  para juntar tudo…"* com a caixa "Formatar antes" desabilitada. Com o fix: status "Não pode ser usado", o texto novo cita
  "Gerenciamento de Disco" e outro pendrive/HD, **sem** "Formatar antes"; caixa e "Preparar pendrive/HD" continuam
  desabilitados. Dispositivo: o pendrive de teste (serial `247700023090`, regras e lock do manual) dividido em duas
  partições com letra (diskpart/Gerenciamento de Disco, só nele); sem o pendrive, o harness acima é a prova (a listagem é a
  única peça simulada) e o disco real vai para "falta para close".
- **Controle positivo:** na base (`deploy --at-base`), o cenário 6 falha na asserção do texto e o app mostra *"Marque
  “Formatar antes”"* com a caixa desabilitada.
- **T3 regressão direcionada:** cenários 1-5 do mesmo E2E (ENOENT, troca de disco, cancelar, erro do formatador, NTFS +
  reparo); `node --test src/electron-app/tests/unit/*.test.cjs` (inclui `deviceSafetyPolicy.test.cjs`, que segue exigindo o
  código com 2 partições); um pendrive normal (1 partição) continua "Pronto para uso"/"Precisa formatar" com a caixa
  habilitada.

### Sessões seguintes

- dev: effort low, ultrathink não — troca de texto + um cenário num E2E existente, sem lógica.
- teste: (modo lote, sem sessão de teste) — a Aceitação roda o roteiro E2E.

### Observações

- O texto da caixa "Formatar antes" desabilitada (*"O formatador FAT32 não está disponível ou o dispositivo não passou na
  validação de segurança."*) é genérico, mas com o texto vermelho novo acima dele deixa de ser instrução impossível. Sem
  mudança aqui.

## Roteiro E2E

**Caminho do usuario (T2).** App da lane (`npm start`) -> Home -> BadAvatar USB -> 'Xbox Bloqueado ou LT' -> 'Avançar' -> selecionar um dispositivo com DUAS unidades montadas. Dispositivo: o pendrive de teste (serial `247700023090`, com o lock `C:\projects\.pendrive-teste-247700023090.lock` e as regras do manual) dividido em duas particoes com letra, so nele; sem o pendrive, a prova e o harness `node src/electron-app/tests/electron/badavatar-prepare-e2e.cjs` (BadAvatarUsbPage real no Electron, so a listagem USB simulada; cenario 6) e o disco real vai para 'falta para close'.

**Sinal do sintoma / controle positivo (base, `deploy --at-base`).** Status 'Não pode ser usado' e, em vermelho, 'Este dispositivo está dividido em mais de uma unidade. Marque “Formatar antes” para juntar tudo…' com a caixa 'Formatar antes' desabilitada ('…não passou na validação de segurança.'). No harness da base, o cenario 6 falha na assercao do texto.

**Com o fix.** Mesmo status 'Não pode ser usado'; o texto vermelho cita outro pendrive/HD e o 'Gerenciamento de Disco' do Windows (excluir as unidades e criar uma nova, avisando que apaga tudo; depois 'Atualizar') e NAO contem 'Formatar antes'; a caixa 'Formatar antes' e o botao 'Preparar pendrive/HD' continuam desabilitados (o bloqueio de seguranca nao mudou). Harness: 6/6 cenarios.

**Regressao direcionada (T3).** Cenarios 1-5 do mesmo harness verdes; `node --test src/electron-app/tests/unit/*.test.cjs` sem fail novo (deviceSafetyPolicy.test.cjs segue exigindo MULTIPLE_MOUNTED_PARTITIONS com 2 particoes); `go test -count=1 ./...` em src/server sem fail novo; o pendrive de teste com UMA particao volta a aparecer como 'Pronto para uso' ou 'Precisa formatar para o Xbox 360', com a caixa 'Formatar antes' habilitada.

## Concluída pela prova em 2026-12-16

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.151 (tag `publicado/2.12.151`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Sem `casador`: nada a reabre sozinha; um erro novo vira bug novo na triagem.
