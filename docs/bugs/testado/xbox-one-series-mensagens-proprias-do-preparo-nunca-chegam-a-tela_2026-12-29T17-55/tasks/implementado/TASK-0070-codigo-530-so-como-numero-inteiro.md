---
tipo: implementacao
demandas: [xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55]
depende_de: []
integrado_em: 499a7b2907671bfa12f434d85acd1e8011e3e910
---
# O "530" da senha do FTP só casa como número inteiro no tradutor de erros do Electron

Demanda: [[xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55]] (tarefa 2 do doc).

## Objetivo

`formatErrorForUser` manda o cliente conferir "o usuário ou a senha" do Xbox 360 sempre que o texto do erro contém
"530" em qualquer lugar, inclusive dentro de outro número. No preparo do Xbox One/Series o erro leva o nome do
script temporário (`godsend_xenia_ntfs_<Date.now()>.ps1`); quando esse número tem 530, a tela fala em senha do
Xbox 360 num erro de pendrive. Também casa com GUID de volume, tamanho em bytes e nome de arquivo GOD em hexadecimal.

## O que mudar

- `src/electron-app/infrastructure/userFriendlyError.ts::formatErrorForUser`, linha 297:
  `/530|authentication|login incorrect|credenciais/i` passa a exigir o 530 como número solto (`\b530\b`).
  `\b` basta: `_`, dígitos e letras são caracteres de palavra, então `_1798530892798` e `F2A1B5309C` não casam e
  `530 Login incorrect` continua casando. Não mexa nos outros termos da regex.

## Teste que prova

Em `src/electron-app/tests/unit/userFriendlyError.test.cjs`:
- `"530 Login incorrect"` (área `ftp`) continua dando o texto de usuário/senha (o teste da linha 31 já cobre; mantenha).
- O texto real do PowerShell com `godsend_xenia_ntfs_1798530892798.ps1` **sem** nenhum caso próprio antes (use uma
  mensagem que não é do Xbox One, por exemplo um erro qualquer com esse caminho, área `drive-maintenance`) e
  `"FTP upload: STOR F2A1B5309C: 426 Connection interrupted"` (área `queue`) **não** falam em senha.
- Contraprova: voltar para `/530|.../` derruba o teste novo.

## Plano de teste da task

- Offline: o teste acima. Sem app, sem disco.
- Regressão: a suíte inteira de `userFriendlyError.test.cjs` continua verde (os casos de FTP de senha passam).

## Observacoes

- `src/electron-app/infrastructure/xboxFtpDiscovery.ts:262` tem o mesmo `/530|.../` sobre o `detailFallback` do teste
  de conexão FTP. Não há cenário concreto medido (o texto ali é resposta do teste de FTP, sem nome de arquivo nem
  GUID); fica fora desta task.

## Validacao

- `python pipeline.py --projeto ... build --bug TASK-0070`: rc=0 (build:server + tsc + renderer:typecheck).
- `node --test src/electron-app/tests/unit/userFriendlyError.test.cjs`: 19 pass / 0 fail, com o caso novo
  "530 dentro de outro numero (nome de script, hex de arquivo GOD) nao vira erro de senha do FTP".
- Contraprova: no `userFriendlyError.js` compilado, `\b530\b` voltou a `530`: 18 pass / 1 fail (o caso novo); restaurado: 19/0.

## Estado

Feito: regex em `userFriendlyError.ts::formatErrorForUser`, teste, CHANGELOG (commit b18ede4d), validacao. Falta: `entregar`.

## Revisao (rodada 1)

**Resultado:** aprovada — a regex `\b530\b` tira o falso "senha do Xbox 360" de nome de script, hex de GOD e Title ID, mantem o 530 real do FTP, e o teste novo cai sem o fix.

### Achados
- Nenhum bloqueante.
- **menor** `src/electron-app/infrastructure/xboxFtpDiscovery.ts:262` — o mesmo `/530|.../` continua la; ja registrado em `## Observacoes` pelo planning (sem cenario medido); nao reprova.

### O que rodou
- `python pipeline.py --projeto ... build --bug TASK-0070` -> rc=0 (build:server + tsc + renderer:typecheck).
- `node --test src/electron-app/tests/unit/userFriendlyError.test.cjs` -> 19 pass / 0 fail (inclui o caso novo).
- `node --test tests/unit/*.test.cjs` (em `src/electron-app`, depois do build) -> 796 pass / 0 fail; log em `C:\projects\.pg-xbox360\reports\TASK-0070-revisao\unit-all.log`.
- Contraprova: `reports\TASK-0070-revisao\ctr\` = o `userFriendlyError.js` compilado com `\b530\b` trocado de volta por `530` (unica diferenca do diff na funcao) + o teste da lane + `manager.go` -> 18 pass / 1 fail (o caso novo); o mesmo arranjo com o `.js` do fix -> 19/0.
- Sonda `reports\TASK-0070-revisao\sonda.cjs` (fix x base): `godsend_xenia_ntfs_1798530892798.ps1` (drive-maintenance), `STOR F2A1B5309C: 426` (queue), `Title 555308B6` (queue) -> base SENHA, fix outro texto; `530 Login incorrect`, `530-User cannot log in.`, `(530)`, `code=530`, `resposta 530.` -> SENHA nos dois (o 530 real do FTP, inclusive resposta multilinha com hifen, segue casando).

### Regressao conferida
- Textos de senha do FTP (`530 Login incorrect` e variantes com `-`, `(`, `=`, `.`) — sonda acima e o teste da linha 31 verdes.
- Demais casos da funcao (so a condicao da linha 298 mudou; ordem dos ramos igual) — suite `userFriendlyError.test.cjs` e as 796 de unidade do Electron verdes.
- Lado Go (`src/server/app/user_error.go:121`, `strings.Contains(lower, "530")`) — fora desta task; e a TASK-0073 da mesma demanda.
