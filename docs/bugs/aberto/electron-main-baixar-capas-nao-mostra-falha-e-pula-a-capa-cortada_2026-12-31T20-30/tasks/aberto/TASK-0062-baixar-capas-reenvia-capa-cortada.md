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

## Analise do dev (pipeline 20270101-2216, 2027-01-01)

Simbolos abertos antes de editar (HEAD `2babf260`, ja com a TASK-0061):
- `ipc/auroraAssetHandlers.ts::register`, handler `xbox:download-all-covers` — `has* = ok && Number(data) > 0` (3 linhas), pulo antecipado antes de `missing`, laco com `failed` da TASK-0061 e `if (failed) errors++; else if (didUpload) uploaded++; else skipped++;`. `backendPost` ja importado (linha 45); `batchFtp` devolve `res.results || []` (resultado ausente = falha).
- `ftp/manager.go::runBatchOps` `case "size"` -> `{ok:false, error: err.Error()}` ou `{ok:true, data: sz}` (numero).
- `handlers_ftp_manager.go::handleFTPDelete` -> `Manager.Delete` (CWD pai + DELE do nome; falha -> `removeDirRecursive`) -> `jsonSuccess {state:"ok"}` / `middleware.go::jsonError {state:"Error", message}`; corpo `{ip, path}`, igual a `toolsHandlers.ts:223`.
- `backendHttp.ts::backendPost` -> resolve o JSON em qualquer status, rejeita so em rede/timeout: `try/catch` em volta.
- Nada desmente o Planejamento. Decisao: `ok` com `data` nao numerico fica `unknown` (nao apaga nem regrava), so `ok` com `0` e `absent`.

## Correcao (pipeline 20270101-2216, rodada 1)

- `src/electron-app/ipc/auroraAssetHandlers.ts::register`, handler `xbox:download-all-covers`: `hasCover`/`hasBackground`/`hasGL` viram `sizeState` por arquivo: `present` (`ok` e tamanho > 0), `absent` (`ok` e tamanho 0, ou `!ok` com `/^550\b/`), `unknown` (outro erro, ou `ok` com tamanho nao numerico). Pulo antecipado so com os 3 `present` (`skipped`); `missing` = so os `absent`; `unknown` escreve `[WARN] ... could not check <tipo> ...; not sending it.` e comeca o jogo com `failed = true` (vai a `errors`, nunca a `skipped`, inclusive com nada a enviar). Envio recusado (`upResults[1]?.ok` falso) de imagem `absent` -> `backendPost("/ftp/delete", { ip: xboxIp, path: remotePath })` em `try/catch`, resultado so no log (`state: "ok"` -> `[INFO] ... removed the incomplete ...`; senao/excecao -> `[WARN] ... could not remove ...`). Comentarios citam `[[electron-main-baixar-capas-nao-mostra-falha-e-pula-a-capa-cortada_2026-12-31T20-30]]`, o 550 e o porque de `/ftp/delete` no lugar do `remove` do lote.
- `src/electron-app/tests/unit/downloadAllCovers.test.cjs`: `load` aceita `ftpDelete` e registra os caminhos de `/ftp/delete`; `fakeConsole` guarda o tamanho de cada arquivo (cheio: grava metade e recusa; `remove` do lote -> `550 No such directory` sem apagar). 4 casos novos: 1a rodada apaga os 3 por `/ftp/delete` (nenhum `remove`, console vazio) e a 2a reenvia os 3; `GL` com `421` nao e enviado nem apagado (`errors: 1`); `GL` `421` com `GC`/`BK` presentes -> nada enviado, `errors: 1, skipped: 0`; 3 presentes -> `skipped: 1`, sem envio nem exclusao.
- `CHANGELOG.md` `[Unreleased]` / `### Fixed`: entrada nova, com os limites (imagem cortada por versao anterior; conexao caindo entre o envio e a exclusao) e o contorno (editor do jogo na Biblioteca).
- Plano de teste: sem ajuste.

## Validacao

Sobre o commit `c07f3f49` (lane `wt-4`):
- `python pipeline.py --projeto C:\projects\Downloader-XBOX360-XEX-HDD-Games build --bug TASK-0062` -> `exit=0` (build:server x64/ia32, `tsc`, `renderer:typecheck`).
- `node --test tests/unit/downloadAllCovers.test.cjs tests/unit/downloadCoversFeedback.test.cjs tests/unit/auroraCutTransfers.test.cjs` (em `src/electron-app`) -> `tests 22, pass 22, fail 0`.
- Harness do bug com as 3 mudancas do `## Roteiro E2E` (`C:\projects\.pg-xbox360\reports\TASK-0062-harness\baixar_capas.cjs`, fora da worktree): `node baixar_capas.cjs src/electron-app` ->
  - `1a vez: {"ok":true,"uploaded":0,"skipped":0,"errors":1} envios: 3 console: {}` (os 3 cortados apagados por `/ftp/delete`);
  - `2a vez: {"ok":true,"uploaded":0,"skipped":0,"errors":1} envios: 3 console: {}` (reenviados; o console do harness continua cheio, por isso `errors: 1` de novo).
- Mutacao (copia do teste `reports\TASK-0062-harness\downloadAllCovers.mutacao.test.cjs`, que le o `.js` de `MUTANTE`; mutantes na mesma pasta, gerados do `ipc/auroraAssetHandlers.js` da lane):
  - `m1_sem_delete` (`/ftp/delete` trocado por `{state:"ok"}`) -> `pass 6, fail 1` (caso "envio recusado apaga ... e a repeticao reenvia");
  - `m2_remove_do_lote` (`/ftp/delete` trocado pelo `remove` do `/ftp/batch`) -> `pass 6, fail 1` (o mesmo caso);
  - `m3_has_antigo` (todo `!ok` vira `absent`, como o `hasGL = ok && size > 0` antigo) -> `pass 5, fail 2` (os dois casos do `421`);
  - `m4_failed_false` (`unknown` nao marca falha) -> `pass 5, fail 2` (os dois casos do `421`);
  - sem mutante -> `pass 7, fail 0`.
- `npm --prefix src/electron-app run test:safety` -> `exit=0`, `tests 818, pass 818, fail 0` (nenhum `fail`; a TASK-0061 mediu 806 numa base anterior, e esta task acrescenta 4 casos: a origem do resto da diferenca nao foi medida).
- Tela com console real: nao ha console nesta maquina; fica no roteiro E2E ("falta para close" do dono).

## Estado

Feito: codigo, testes, CHANGELOG e validacao individual (acima). Falta: nada desta task. Proximo passo: `entregar --bug TASK-0062` (abre a revisao do codigo).

## Observacoes

- Nenhum achado lateral.
