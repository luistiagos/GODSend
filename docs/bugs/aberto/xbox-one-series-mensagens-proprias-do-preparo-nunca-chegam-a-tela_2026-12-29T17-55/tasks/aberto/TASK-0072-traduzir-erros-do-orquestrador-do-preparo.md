---
tipo: implementacao
demandas: [xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55]
depende_de: [TASK-0071]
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
