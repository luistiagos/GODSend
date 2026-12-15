---
tipo: implementacao
demandas: [badavatar-preparo-com-formatar-para-em-22-scandir-da-raiz-enoent-depois-do-fat32_2026-12-13T13-50]
depende_de: []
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
