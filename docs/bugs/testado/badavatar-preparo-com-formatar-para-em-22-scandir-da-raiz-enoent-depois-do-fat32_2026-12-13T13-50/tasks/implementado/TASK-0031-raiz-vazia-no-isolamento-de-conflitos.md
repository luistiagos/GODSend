---
tipo: implementacao
demandas: [badavatar-preparo-com-formatar-para-em-22-scandir-da-raiz-enoent-depois-do-fat32_2026-12-13T13-50]
depende_de: []
integrado_em: 373fbe0419b8555f51a22c4b50e09dab721cb917
---
# Isolamento de conflitos na raiz aceita raiz FAT32 vazia (ENOENT do scandir) como raiz sem conflitos

## Objetivo

O preparo com "Formatar antes" para em 22% com `ENOENT: no such file or directory, scandir 'D:\'`. Logo depois da
formatacao a raiz do FAT32 esta VAZIA, e no Windows listar uma raiz vazia devolve "arquivo nao encontrado": a raiz
de um volume nao tem as entradas `.` e `..` (MS-FSA 2.1.5.6.3), o `NtQueryDirectoryFile` responde
`STATUS_NO_SUCH_FILE` e o libuv (`src/win/fs.c::fs__scandir`, que so aceita `STATUS_NO_MORE_FILES` como fim) o
converte em `ENOENT`. Mesma coisa que o Go corrigiu em golang/go#61159 (CL 507775). O CPython ja trata
`ERROR_FILE_NOT_FOUND` como diretorio vazio no `listdir`.

Corrigir em `src/electron-app/infrastructure/rootBootConflicts.ts::quarantineConflictingRootBootEntries`
(linha ~129, `const rootEntries = await fs.readdir(root, { withFileTypes: true });`): se o `readdir` da RAIZ lancar
`code === "ENOENT"` e a raiz continuar sendo um diretorio real (o `assertTarget()` logo antes ja fez `lstat` +
`realpath`; reconfira com `lstat(root).isDirectory()` depois do erro, para nao confundir com unidade que sumiu de
verdade), tratar como lista vazia e devolver `[]`. Qualquer outro codigo, ou `lstat` falhando, continua lancando
(drive que desconectou de fato tem de continuar falhando). Nao mexer em `listConflictingRootBootEntries` (ja engole
erro e devolve `[]`). Comentario no codigo cita
`[[badavatar-preparo-com-formatar-para-em-22-scandir-da-raiz-enoent-depois-do-fat32_2026-12-13T13-50]]`.

Fora do escopo: a mensagem "desconectou ou falhou" de `infrastructure/badAvatarPrepareError.ts::formatErrnoMessage`
(com o fix o ENOENT da raiz nao chega mais la). Nao suba versao; entrada em `## [Unreleased]` / `### Fixed` do
`CHANGELOG.md` com o porque e o link do doc do bug.

## Teste que prova

Em `src/electron-app/tests/unit/rootBootConflicts.test.cjs` (padrao de mock ja usado em
`tests/unit/driveRepairService.test.cjs:134`, `t.mock.method(fs.promises, "readdir", ...)`):

1. raiz real (fixture em tmp) + `readdir` da raiz mockado para lancar `Object.assign(new Error("ENOENT: no such file
   or directory, scandir"), { code: "ENOENT" })` -> `quarantineConflictingRootBootEntries(root, revalidate)` resolve
   `[]` e nao cria `.xbox-downloader/`. VERMELHO antes do fix (rejeita com ENOENT).
2. `readdir` lanca ENOENT e `lstat` da raiz tambem falha (ENOENT) -> continua rejeitando (unidade sumiu).
3. `readdir` lanca `EIO` -> continua rejeitando.
4. Os testes existentes do arquivo seguem verdes.

## Plano de teste da task (modo lote: o dev valida sozinho)

- `npm --prefix src/electron-app run test:safety` (ou `node --test` do arquivo) com os 3 casos acima: verde; o caso 1
  vermelho com o fix revertido.
- Build do helper rc 0.
- O E2E e o da Aceitacao (`## Roteiro E2E` do doc da demanda).

## Estado

- 2026-12-15 (dev, execucao 20261215-0214): analise conferida no codigo, sem divergencia do plano.
  - `src/electron-app/infrastructure/rootBootConflicts.ts::quarantineConflictingRootBootEntries` — `assertTarget()`
    (revalidador + `assertRegularDirectory(root)` = `lstat` diretorio e nao link + `realpath` igual) e, na linha 129,
    `fs.readdir(root, { withFileTypes: true })` sem `catch`: em erro propaga ao unico chamador,
    `services/fixedBadAvatarPreparationService.ts:966` (fase 22%).
  - `import { promises as fs } from "fs"` compila (tsconfig `module: commonjs`) para acesso `fs_1.promises.readdir` na
    hora da chamada: `t.mock.method(fs.promises, "readdir", ...)` no teste alcanca o codigo (o teste existente de
    `rename`/EBUSY ja usa esse padrao).
  - Decisao: o erro devolvido quando a reconferencia falha e o ENOENT ORIGINAL do `readdir` (mesma mensagem que a
    telemetria ja conhece para unidade que sumiu); a reconferencia usa o `assertRegularDirectory` ja existente (lstat
    diretorio e nao link), sem afrouxar nada do `assertTarget`.
- Feito (commit `f2e460b3`): fix, 3 testes, entrada no `CHANGELOG.md`. Validacao verde (abaixo).
- Proximo passo: `entregar --bug TASK-0031`. Se sair 18 (vermelho sobre a base atual), corrigir na lane, refazer a
  `## Validacao` e rodar `entregar` de novo; saida 4 = `sync --bug TASK-0031`, resolver e repetir.

## Correção (pipeline 20261215-0214, rodada 1)

- `src/electron-app/infrastructure/rootBootConflicts.ts::quarantineConflictingRootBootEntries` — o
  `fs.readdir(root, { withFileTypes: true })` da raiz ganhou `try/catch`: `code === "ENOENT"` e
  `assertRegularDirectory(root)` passando (lstat: diretorio, nao link) => raiz vazia, devolve `[]` sem criar
  `.xbox-downloader/`. Qualquer outro codigo relanca; ENOENT com a reconferencia falhando relanca o ENOENT ORIGINAL do
  `readdir` (unidade que sumiu continua parando o preparo com a mesma mensagem de antes). `assertTarget()` (revalidador +
  lstat + realpath) inalterado. Comentario cita `[[badavatar-preparo-...-2026-12-13T13-50]]`.
- `src/electron-app/tests/unit/rootBootConflicts.test.cjs` — helper `failRootReaddir` (mock de `fs.promises.readdir` so
  para a raiz; o resto vai ao original) e 3 casos: raiz vazia com ENOENT -> `[]`; ENOENT + `lstat` da raiz falhando
  depois do `readdir` -> rejeita `{ code: "ENOENT" }`; `EIO` -> rejeita `{ code: "EIO" }`.
- `CHANGELOG.md` — `## [Unreleased]` / `### Fixed`, com o porque e o link do doc da demanda. Versao nao sobe (manual).
- Plano de teste: sem ajuste; o E2E e o `## Roteiro E2E` da demanda, na Aceitacao.

## Validacao

- `python pipeline.py --projeto C:\projects\Downloader-XBOX360-XEX-HDD-Games build --bug TASK-0031` -> rc 0
  (`build:server` + `tsc` + `renderer:typecheck`). A 1a tentativa saiu 1 com "bug desconhecido no ledger: TASK-0031":
  o motor ainda nao tinha gravado a onda no `state.json`; repetida depois da gravacao, rc 0.
- `node --test tests/unit/rootBootConflicts.test.cjs` (em `src/electron-app`) -> 11 pass / 0 fail.
- Vermelho com o fix revertido (o `try/catch` tirado do `infrastructure/rootBootConflicts.js` compilado, depois
  restaurado): 10 pass / 1 fail, o que falha e `raiz FAT32 vazia (readdir da raiz da ENOENT no Windows) e raiz sem
  conflitos` (rejeita com ENOENT); os casos `lstat` falhando e `EIO` ficam verdes com e sem o fix (provam que nada
  afrouxou). Restaurado: 11 pass / 0 fail.
- `npm --prefix src/electron-app run test:safety` -> rc 0, 567 tests, 567 pass / 0 fail.
