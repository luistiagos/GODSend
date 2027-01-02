---
tipo: implementacao
demandas: [electron-main-baixar-capas-nao-mostra-falha-e-pula-a-capa-cortada_2026-12-31T20-30]
depende_de: [TASK-0061]
---
# "Baixar capas" apaga a imagem que o console guardou cortada e, na repeticao, a envia de novo

Bug: [[electron-main-baixar-capas-nao-mostra-falha-e-pula-a-capa-cortada_2026-12-31T20-30]] (leia a secao
"Planejamento" do doc do bug). Depende da task `baixar-capas-conta-e-mostra-falhas` (mesmo handler e mesmo
arquivo de teste; ela ja conta a falha em `errors`).

## Objetivo

Hoje, quando o console recusa a imagem (disco cheio), o `.asset` fica no console com parte dos bytes. Na
proxima vez, o `size` responde maior que zero e o handler considera a imagem presente: o jogo e pulado para
sempre. Depois desta task, repetir "Baixar capas" envia de novo a imagem que ficou cortada.

## Regra de seguranca (AGENTS.md, secao `ftp/`)

"download que falhou nao significa que o arquivo nao existe: so o `550` do `size` prova isso, e regravar um
`.asset` da Aurora sem ler o atual apaga a outra imagem dele". O `GL<titleId>.asset` guarda icone E banner.
Por isso:

- apagar o arquivo recusado so e seguro quando o `size` ANTES do envio respondeu `550` (nao havia arquivo: o que
  ficou la e nosso e esta cortado). Com a conexao instavel, a imagem podia existir e estar boa;
- `size` com outro erro (timeout, 421, conexao caiu) NAO e "falta": hoje o codigo trata como falta e regrava,
  o que no `GL` apaga o banner. Nesse caso nao enviar aquela imagem e contar o jogo em `errors` (a tela da task
  anterior ja diz para tentar de novo).

## O que mudar

`src/electron-app/ipc/auroraAssetHandlers.ts::register`, handler `xbox:download-all-covers`:

1. Trocar `hasCover`/`hasBackground`/`hasGL` (`sizeResults[i]?.ok && Number(sizeResults[i].data) > 0`) por uma
   classificacao de 3 estados por arquivo: `present` (`ok` e tamanho > 0), `absent` (`!ok` e
   `/^550\b/.test(error)`, como ja faz o handler `xbox:upload-asset-to-console` na leitura do GL, ou `ok` com
   tamanho 0: arquivo vazio, nada a perder) e `unknown` (qualquer outro erro). So `absent` entra em `missing`;
   `unknown` marca a falha do jogo e nao envia aquela imagem. Todos `present` continua `skipped`.
2. Quando o envio de uma imagem `absent` falhar (`upResults[1]?.ok` falso), apagar o arquivo cortado com
   `backendPost("/ftp/delete", { ip: xboxIp, path: remotePath })` (ja importado no arquivo), **nao** com o
   `remove` do `/ftp/batch`. Motivo: a Aurora responde `550 No such directory` a `DELE` com caminho absoluto
   (commit `8b9a311f`, v2.12.14; comentario de `src/server/infrastructure/ftp/manager.go::Manager.Delete`). O
   `remove` do lote (`runBatchOps`, `case "remove"` -> `c.Delete(p)`) manda exatamente esse `DELE` absoluto e nao
   tem chamador no Electron; a rota `/ftp/delete` (`handleFTPDelete` -> `Manager.Delete`) faz `CWD` na pasta e
   `DELE` so do nome, e e o caminho que o "Excluir" do gerenciador de arquivos (`tools:ftp-delete`,
   `ipc/toolsHandlers.ts`) usa em producao desde entao. Resposta: `{ state: "ok" }` no sucesso,
   `{ state: "Error", message }` na falha (`backendPost` resolve as duas; rejeita so em erro de rede/timeout:
   envolver em `try/catch`). O resultado vai so para o log (`addOutputLine`/`appendAppEvent`); o jogo continua
   em `errors`. A chamada vem depois de ler o resultado do envio (o `/ftp/batch` roda todas as operacoes, sem
   condicional) e abre outra conexao FTP, em sequencia, sem disputar o semaforo do lote. Se o `DELE` falhar,
   `Manager.Delete` tenta o caminho como pasta (`removeDirRecursive`): o `CWD` num arquivo falha e o
   `RemoveDirRecur` do jlaffaye/ftp v0.2.0 retorna nesse mesmo `CWD`, sem apagar nada (conferido na revisao).
3. Comentario no codigo citando `[[electron-main-baixar-capas-nao-mostra-falha-e-pula-a-capa-cortada_2026-12-31T20-30]]`,
   o porque do 550 e o porque de `/ftp/delete` no lugar do `remove` do lote.
4. `CHANGELOG.md`, `## [Unreleased]` / `### Fixed`: entrada (sem bump de versao).

Nao mexer no backend Go (o envio cortado ja volta `ok: false` desde `storeAndConfirm`, e `/ftp/delete` ja
apaga do jeito que a Aurora aceita) nem no handler individual `xbox:upload-asset-to-console` (la o usuario ve o
erro e o proximo envio sobrescreve).

Limites conhecidos, a registrar no CHANGELOG ou no doc do bug: (a) imagem que ficou cortada ANTES desta versao
continua com tamanho > 0 e o lote continua a pula-la; (b) se a conexao cair entre o envio recusado e o
`/ftp/delete`, o arquivo cortado fica e tambem passa a ser pulado. O contorno dos dois e trocar a imagem pelo
editor do jogo na Biblioteca (ele sobrescreve).

## Teste que prova

Em `src/electron-app/tests/unit/downloadAllCovers.test.cjs` (criado pela task anterior), com o console
simulado guardando o tamanho de cada arquivo. O mock de `backendPost` passa a responder pela URL (o `load` de
`auroraCutTransfers.test.cjs` so aceita `/ftp/batch`):

- `/ftp/batch`: `upload_base64` grava metade e responde `ok: false`; `size` responde `550 File not found` para o
  que nao esta no mapa; `remove` responde `{ ok: false, error: "550 No such directory" }` e NAO apaga (e o que a
  Aurora real faz com `DELE` absoluto);
- `/ftp/delete`: apaga `body.path` do mapa e responde `{ state: "ok" }` (ausente: `{ state: "Error", message:
  "550 File not found" }`); registrar os caminhos recebidos.

Casos:

- 1a rodada: `errors: 1`; `/ftp/delete` recebido para os 3 caminhos (`GC`, `BK`, `GL`) e o mapa termina vazio;
- 2a rodada: 3 novos `upload_base64` (hoje: 0). Mutacao: tirar o `/ftp/delete`, ou troca-lo pelo `remove` do
  lote, faz este caso falhar;
- `size` do `GL` com `421 Timeout` e os outros `550`: nenhum `upload_base64` nem `/ftp/delete` no caminho do
  `GL`, `errors: 1`. Mutacao: voltar `hasGL = ok && size > 0` faz este caso falhar;
- `size` do `GL` com `421 Timeout` e `GC`/`BK` presentes (nada a enviar): nenhum envio, `errors: 1`, `skipped: 0`
  (o pulo antecipado de hoje nao pode engolir o `unknown`);
- `size` com `ok` e tamanho > 0 nos 3: nenhum `upload_base64` nem `/ftp/delete`, `skipped: 1` (regressao do pulo).

## Plano de teste da task (modo lote: o dev valida sozinho)

- `build` do helper verde.
- `node --test tests/unit/downloadAllCovers.test.cjs tests/unit/downloadCoversFeedback.test.cjs
  tests/unit/auroraCutTransfers.test.cjs` em `src/electron-app`: todos `pass`.
- Harness do bug (`evidencias/baixar_capas.cjs.txt`, copiado para `.cjs` fora da worktree, com as mudancas
  descritas no `## Roteiro E2E` do doc do bug: `remove` do lote responde `550 No such directory`, `/ftp/delete`
  apaga do console simulado, envios contados pelas operacoes `upload_base64`): 1a rodada `errors: 1` e console
  vazio; 2a rodada `envios: 3`.
- `npm --prefix src/electron-app run test:safety`: sem `fail` novo.
