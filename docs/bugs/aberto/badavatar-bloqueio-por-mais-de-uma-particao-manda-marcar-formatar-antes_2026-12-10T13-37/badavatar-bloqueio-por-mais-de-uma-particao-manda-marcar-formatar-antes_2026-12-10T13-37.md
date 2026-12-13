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
