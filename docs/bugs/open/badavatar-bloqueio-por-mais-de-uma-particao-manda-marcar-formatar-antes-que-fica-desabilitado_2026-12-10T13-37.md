# Bug: dispositivo com mais de uma partição é bloqueado, e a mensagem manda marcar "Formatar antes", que o próprio bloqueio desabilita

- **Detectado em:** 2026-12-10 13:37 (revisão do `ecb0e05`, bug
  `badavatar-aviso-de-reparo-chkdsk-promete-corrigir-a-tabela-fat32-num-hd-ntfs_2026-12-01T14-33.md`)
- **Origem:** leitura de código. Não houve chamado de cliente.
- **Classe:** UI confusa (instrução que não tem como ser seguida)
- **Severidade:** P3 - Baixo. O cliente fica sem saída na tela, mas não perde nada.
- **Complexidade:** baixa a média (depende da decisão abaixo)
- **Reincidência:** primeira vez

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
