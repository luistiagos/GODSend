---
tipo: implementacao
demandas: [badavatar-preparo-com-formatar-para-em-22-scandir-da-raiz-enoent-depois-do-fat32_2026-12-13T13-50]
depende_de: []
integrado_em: 217e749001690a187acbe9dbb96bfa1b76d745c6
---
# Varredura de entradas ilegiveis nao acusa a raiz FAT32 vazia como dano (preparo sem formatar)

## Objetivo

Variante irma do bug (mesmo mecanismo, outro caso): depois da falha a 22% o pendrive/HD fica em FAT32 com a raiz
VAZIA. Se o cliente tenta de novo SEM "Formatar antes", `services/fixedBadAvatarPreparationService.ts::
requireCleanFileSystem` (fase 3%) chama `services/driveRepairService.ts::findBrokenEntries(driveRoot)`, cujo primeiro
`fsPromises.readdir(directory)` (linha ~262) na raiz vazia lanca `ENOENT` (raiz sem `.`/`..`: MS-FSA 2.1.5.6.3 ->
`STATUS_NO_SUCH_FILE` -> libuv `ENOENT`; ver a task irma `raiz-vazia-no-isolamento-de-conflitos`). `ENOENT` esta em
`DAMAGED_ENTRY_CODES`, a reconferencia repete o mesmo `readdir` e falha igual, e o preparo e recusado com "O sistema de
arquivos do pendrive esta danificado ... entradas ilegiveis: D:\ (ENOENT)", mandando reparar/formatar um disco que
esta sadio e vazio. O mesmo `findBrokenEntries` alimenta a saude do disco em `driveRepairService.ts` (~linha 107), que
marcaria o disco vazio como "precisa de reparo".

Corrigir em `findBrokenEntries`: quando o `readdir` que falha com `ENOENT` e o do `rootPath` (a raiz de onde a
varredura parte) e `fsPromises.lstat(rootPath)` diz que e diretorio, tratar como raiz vazia (nenhum suspeito; seguir).
Subpasta com ENOENT continua sendo suspeita (subpasta tem `.`/`..`; la o ENOENT e dano de verdade). Comentario cita
`[[badavatar-preparo-com-formatar-para-em-22-scandir-da-raiz-enoent-depois-do-fat32_2026-12-13T13-50]]`. Entrada no
`CHANGELOG.md` (`### Fixed`), sem subir versao.

## Teste que prova

Em `src/electron-app/tests/unit/driveRepairService.test.cjs` (mesmo padrao de mock das linhas 127-160):

1. `readdir("E:\\")` lanca ENOENT, `lstat("E:\\")` devolve `{ isDirectory: () => true }` -> `findBrokenEntries("E:\\")`
   resolve `[]`. VERMELHO antes do fix (devolve `["E:\\ (ENOENT)"]`).
2. `readdir("E:\\Content")` lanca ENOENT (subpasta) -> continua acusada (`["E:\\Content (ENOENT)"]`).
3. `readdir("E:\\")` lanca ENOENT e `lstat("E:\\")` tambem -> a raiz continua acusada (nao some calado).
4. `requireCleanFileSystem` com `findBrokenEntries` real nao precisa de teste novo; os testes existentes seguem verdes.

## Plano de teste da task (modo lote)

- `npm --prefix src/electron-app run test:safety`: verde; caso 1 vermelho com o fix revertido.
- Build do helper rc 0.
- E2E na Aceitacao (`## Roteiro E2E`, passo do preparo sem formatar no pendrive vazio).

## Estado

- Analise (2026-12-15, dev): `src/electron-app/services/driveRepairService.ts::findBrokenEntries` aberto. O `readdir`
  de cada pasta (inclusive o `rootPath`) cai no `catch`; codigo em `DAMAGED_ENTRY_CODES` (inclui `ENOENT`) vira suspeito
  com `open` = o mesmo `readdir`, que a reconferencia repete e falha igual -> `"E:\\ (ENOENT)"`. Nenhum caso especial
  para a raiz. Imports: `fsPromises` (`fs.promises`) ja no topo; os testes mockam `fs.promises.readdir/lstat` via
  `t.mock.method`, entao `fsPromises.lstat` no fix e alcancado pelo mock.
- Plano confere com o codigo; nada a corrigir no Planejamento.
- Proximo passo: fix no `catch` do `readdir` (raiz + ENOENT + `lstat(rootPath).isDirectory()` -> `continue`), 3 testes
  novos em `tests/unit/driveRepairService.test.cjs`, entrada no `CHANGELOG.md`.

## Correção (pipeline 20261215-0214, rodada 1)

- `src/electron-app/services/driveRepairService.ts::findBrokenEntries`: no `catch` do `readdir`, se a pasta e o
  `rootPath`, o codigo e `ENOENT` e `fsPromises.lstat(rootPath).isDirectory()` e verdadeiro, a raiz conta como vazia
  (`continue`, sem suspeito). `lstat` que falha -> `false` -> segue o caminho antigo (raiz acusada). Subpasta inalterada.
- `src/electron-app/tests/unit/driveRepairService.test.cjs`: 3 testes novos (casos 1-3 do "Teste que prova").
- `CHANGELOG.md`: entrada em `[Unreleased] / ### Fixed`, sem subir versao.
- Commit `ddaaf167`.

## Validacao

- Vermelho antes do fix (testes ja escritos, fix ainda nao aplicado): `npm run tsc && node --test
  tests/unit/driveRepairService.test.cjs` em `src/electron-app` -> `✖ findBrokenEntries: raiz FAT32 vazia (readdir
  ENOENT, lstat diretório) não é dano`; casos 2 e 3 verdes.
- Depois do fix, o mesmo comando: `pass 20, fail 0`.
- `npm --prefix src/electron-app run test:safety` (tsc + renderer:typecheck + `node --test tests/unit/*.test.cjs`):
  rc 0, `tests 567, pass 567, fail 0`.
- `python pipeline.py --projeto ... build --bug TASK-0032`: rc 0.

## Estado (atualizado)

- Feito: fix, testes, CHANGELOG, validacao individual. Proximo passo: `entregar --bug TASK-0032`.
