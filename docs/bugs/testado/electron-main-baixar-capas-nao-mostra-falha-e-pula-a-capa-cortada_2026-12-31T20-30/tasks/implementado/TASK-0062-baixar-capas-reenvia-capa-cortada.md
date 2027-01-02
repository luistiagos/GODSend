---
tipo: implementacao
demandas: [electron-main-baixar-capas-nao-mostra-falha-e-pula-a-capa-cortada_2026-12-31T20-30]
depende_de: [TASK-0061]
integrado_em: c9fc1b8a8d27b4e92a212fb338be7c53a2b00212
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

## Revisao (rodada 1)

**Resultado:** aprovada — o `size` em 3 estados e o `/ftp/delete` depois do envio recusado fazem o que a task pede (sonda: 2a rodada reenvia os 3; `GL` com `421` fica intacto), sem regressao nos fluxos vizinhos; so achados menores.

### Achados
- **menor** `src/electron-app/tests/unit/downloadAllCovers.test.cjs` — nenhum caso fixa o ramo `ok` com tamanho `0` -> `absent` (item 1 do "O que mudar"). O codigo esta certo (sonda S3: os 3 com `size` 0 e console cheio sao enviados e apagados), mas o mutante `r1_zero_vira_unknown` (`n > 0 ? "present" : "unknown"`) passa nos 7 casos. Com ele, um `.asset` de 0 byte (que a versao anterior reenviava) viraria `unknown`: nunca reenviado e contado em `errors` a cada clique. Sugestao para uma proxima mexida: caso com `{ [GC]: 0, [BK]: 0, [GL]: 0 }` -> 3 envios (e 3 `/ftp/delete` com o console cheio). Nao reprova.
- **menor** `src/electron-app/ipc/auroraAssetHandlers.ts:859-872` — quando o `/ftp/batch` do envio volta sem `results` (backend com 400 ou resposta que nao e JSON: o envio nem rodou), o handler chama `/ftp/delete` para um arquivo que nao mandou e escreve `[WARN] ... could not remove the incomplete GC....asset: 550 File not found` (sonda S11). So uma linha de log enganosa; nada e apagado (o `size` tinha dado 550). Nao reprova.

### O que rodou
- `python "C:\projects\pipeline-global\skill\scripts\pipeline.py" --projeto "C:\projects\Downloader-XBOX360-XEX-HDD-Games" build --bug TASK-0062` -> `exit=0` (`godsend.exe`, `godsend-windows-x64.exe`, `godsend-windows-ia32.exe` verificados; `tsc`; `renderer:typecheck`).
- `node --test tests/unit/downloadAllCovers.test.cjs tests/unit/downloadCoversFeedback.test.cjs tests/unit/auroraCutTransfers.test.cjs` (em `src/electron-app`) -> `tests 22, pass 22, fail 0`.
- `npm --prefix src/electron-app run test:safety` -> `exit=0`, `tests 818, pass 818, fail 0`.
- Harness do roteiro: `node C:\projects\.pg-xbox360\reports\TASK-0062-revisao\baixar_capas_roteiro.cjs <lane>\src\electron-app` (copia do harness do dev; conferidas as 3 mudancas do `## Roteiro E2E`: `remove` do lote -> `550 No such directory` sem apagar, `/ftp/delete` apaga do console simulado, `envios` contado pelas operacoes `upload_base64` e zerado a cada rodada) -> 1a `{"ok":true,"uploaded":0,"skipped":0,"errors":1} envios: 3 console: {}`; 2a `envios: 3 console: {}`.
- Sonda `C:\projects\.pg-xbox360\reports\TASK-0062-revisao\sonda.cjs` (13 cenarios, console simulado que guarda o tamanho de cada arquivo). Base = `git show origin/main:src/electron-app/ipc/auroraAssetHandlers.ts` (2babf260) transpilado so para a sonda; lane = HEAD transpilado e o `.js` do build do helper (saida identica, `saida_lane.txt` = `saida_build.txt`). Saidas em `saida_base.txt` / `saida_lane.txt`:
  - S1 (console cheio; 2a rodada com espaco livre): base 1a `errors: 1`, console com os 3 `.asset` de 2048; 2a `skipped: 1`, `envios=[]` (o sintoma). Lane 1a `deletes` = GC, BK, GL, console `{}`; 2a `{"uploaded":1,...}`, console com os 3 de 4096.
  - S2b (`GL` existe com 8192, icone+banner, mas `size` responde `421 Timeout`; espaco livre): base regrava o `GL` com 4096 (so o icone: banner apagado); lane nao envia nem apaga o `GL` (continua 8192), envia GC/BK, `errors: 1`.
  - S2 (`GL` 421, GC/BK 550, cheio): lane envia e apaga so GC/BK; log `could not check icon on the console; not sending it.` e `missing: cover, background`.
  - S3 (`size` ok 0 nos 3, cheio): lane envia e apaga os 3.
  - S4 (`/ftp/delete` responde `{state:"Error"}`) e S5 (`/ftp/delete` rejeita, 2 jogos): sem excecao, `errors` 1 e 2, `[WARN] ... could not remove ...` no log; o 2o jogo e processado.
  - S6 (todo op com `FTP connect ... failed`): lane `errors: 1` sem buscar imagem nem enviar (base buscava as 3).
  - S7 (`/ftp/batch` do `size` sem `results`): lane `errors: 1`, nada enviado.
  - S8 (`GL` com `size` -1, GC/BK presentes): `unknown`, nada enviado, `errors: 1` (na Aurora do repo, -1 so sai para arquivo de 4.294.967.295 bytes: doc descartado `ftp-listagem-omite-arquivo-de-2-gib-ou-mais-investigacao_2026-12-30T23-57`).
  - S9 (GC presente, BK/GL 550, cheio): apaga so BK e GL; GC intacto.
  - S10 (jogo A com as 3 presentes + jogo B vazio, cheio): `skipped: 1, errors: 1`; `deletes` so nos caminhos do jogo B.
  - S12 (`GL` 421 e nenhuma imagem na internet): lane `errors: 1, skipped: 0` (base `skipped: 1`). S13 (so `GL` 550, livre): `uploaded: 1`.
- Mutacao (`C:\projects\.pg-xbox360\reports\TASK-0062-revisao\mutantes.cjs`, mutantes gerados do `.js` do build, rodados com a copia do teste do dev em `reports\TASK-0062-harness`, que difere do teste da lane so no caminho do `.js`): `r3_apaga_tambem_no_sucesso` -> `pass 5, fail 2`; `r4_unknown_entra_em_missing` -> `pass 5, fail 2`; `r1_zero_vira_unknown` -> `pass 7, fail 0` (achado menor acima); `r2_550_sem_ancora` -> `pass 7, fail 0` (sem cenario: o erro do goftp comeca pelo codigo). Os 4 mutantes do dev, reconferidos (diff de cada um contra o `.js` do build = 1 linha): `m1_sem_delete` 6/1, `m2_remove_do_lote` 6/1, `m3_has_antigo` 5/2, `m4_failed_false` 5/2, como o `## Validacao` diz.

### Regressao conferida
- Jogo com as 3 imagens presentes continua pulado, sem envio nem exclusao: caso "as 3 imagens presentes" e sonda S10.
- Editor individual (`xbox:upload-asset-to-console`): fora do diff; `auroraCutTransfers.test.cjs` (7 casos) pass.
- Contagem e tela da TASK-0061: os 3 casos antigos do `downloadAllCovers.test.cjs` e os 8 do `downloadCoversFeedback.test.cjs` pass. O retorno `{ ok, uploaded, skipped, errors }` nao mudou; chamador unico `preload.ts:72` -> `LibraryPage.tsx:2569`, com o botao travado por `dlCoversBusy` (2562, 2672), entao duas rodadas nao correm juntas.
- 550 do `size` nao e o falso `550 No such directory` do `DELE` absoluto: o `size` do lote manda `SIZE` com caminho absoluto (`manager.go::runBatchOps` -> `client.go::ftpFileSize` -> `conn.FileSize`), e um console real ja respondeu `213 -1262084096` a `SIZE /<drive>/Content/...` absoluto (erro 17988, `client.go::UploadFile` da 2.12.166; doc `ftp-arquivo-de-2-gib-ou-mais-e-dado-como-incompleto-porque-o-size-volta-negativo_2026-12-30T15-40`). Arquivo ausente responde `550 File not found` (doc descartado acima). Entao o `/ftp/delete` so vem depois de um 550 de arquivo ausente de verdade.
- `/ftp/delete`: `handlers_ftp_manager.go::handleFTPDelete` -> `Manager.Delete` (CWD no pai + `DELE` do nome; `{state:"ok"}` ou `jsonError` `{state:"Error", message}`). Se o `DELE` falha, `removeDirRecursive` -> `ChangeDir` num arquivo falha -> `RemoveDirRecur` (jlaffaye/ftp v0.2.0, `ftp.go:1012`) retorna no mesmo `ChangeDir`: nada e apagado. `backendPost` resolve o JSON em qualquer status e rejeita so em rede/timeout: o `try/catch` cobre (sonda S5; e o 1o caso antigo do teste, sem `ftpDelete` no mock, passa pelo `throw "rota inesperada"` e segue com `errors: 1`).
- Semaforo do FTP: o `/ftp/delete` pega a conexao por `Manager.connect` -> `ConnectToXboxFTP` (espera o semaforo do IP) so depois de o `/ftp/batch` do envio devolver, e o `QuitConn` do lote ja liberou o IP (`client.go:89-97`): em sequencia, sem travar.
- Dado de versao anterior: `.asset` com 0 byte chega como `{ok:true, data:0}` (o `Data interface{}` com `omitempty` de `BatchResult` nao omite um `int64(0)`: `encoding/json::isEmptyValue` -> `reflect.Value.IsZero` de `Interface` = `IsNil`, Go 1.26.6) e vira `absent`, como antes (reenviado). Imagem cortada com tamanho > 0 de versao anterior continua pulada: limite (a), registrado no CHANGELOG.
- Sem mudanca no Go nem em rota/IPC/servico (diff: `CHANGELOG.md`, o handler, o teste e a task): doc-sync nao se aplica; versao nao subiu (manual, secao Dev); entrada em `## [Unreleased]` / `### Fixed` com causa, correcao, limites e contorno.
- `test:safety` 818/0 (nenhum `fail`).
