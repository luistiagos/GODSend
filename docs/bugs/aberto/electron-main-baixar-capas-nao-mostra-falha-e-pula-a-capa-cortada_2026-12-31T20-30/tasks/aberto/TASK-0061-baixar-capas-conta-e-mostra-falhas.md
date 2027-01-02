---
tipo: implementacao
demandas: [electron-main-baixar-capas-nao-mostra-falha-e-pula-a-capa-cortada_2026-12-31T20-30]
depende_de: []
---
# "Baixar capas" conta o envio recusado como falha e a tela diz quantos jogos ficaram sem imagem

Bug: [[electron-main-baixar-capas-nao-mostra-falha-e-pula-a-capa-cortada_2026-12-31T20-30]] (leia a secao
"Planejamento" do doc do bug antes de comecar).

## Objetivo

Hoje, com o disco do console cheio, o botao "Baixar capas" (Biblioteca) termina com o aviso verde
"Atualize os dados no Aurora para as mudancas aparecerem", como se tudo tivesse dado certo. Depois desta task:

1. o handler conta o jogo com imagem recusada em `errors`, nao em `skipped`;
2. a tela mostra quantos jogos ficaram com imagem faltando, em portugues simples e com o que fazer
   (AGENTS.md, item 7: usuario leigo, nunca o erro cru);
3. `ok: false` do handler (ex.: IP nao configurado) e excecao do IPC tambem aparecem na tela, em vez do aviso
   de sucesso.

Fora desta task (e da task `baixar-capas-reenvia-capa-cortada`, que depende desta): apagar o arquivo cortado e
a classificacao 550/erro do `size`. Nao mexa nisso aqui.

## O que mudar

- `src/electron-app/ipc/auroraAssetHandlers.ts::register`, handler `xbox:download-all-covers` (hoje ~linhas
  707-855). No laco `for (const { assetType, slotKey } of missing)`, marque a falha do jogo (`let failed =
  false`) quando uma imagem FOI encontrada e nao chegou ao console: `rxeaEncodeImage` falhou (o `continue` do
  `[WARN] ... RXEA encode failed`), `upResults[1]?.ok` falso, ou excecao no `catch (assetErr)` depois de haver
  imagem. No fim do jogo: `if (failed) errors++; else if (didUpload) uploaded++; else skipped++;` (ordem a
  decidir pelo dev, mas jogo com falha nunca vai para `skipped`). Imagem nao encontrada na internet continua
  `skipped` (nao e falha de transferencia). Manter o formato do retorno `{ ok, uploaded, skipped, errors }`
  (sem canal IPC novo, sem mudar `preload.ts` nem `global.d.ts`).
- Novo `src/electron-app/infrastructure/downloadCoversFeedback.ts`, funcao pura
  `buildDownloadCoversFeedback(result: unknown): { text: string; tone: "success" | "warning" | "error" }`,
  no mesmo padrao de `infrastructure/browseQueueFeedback.ts` (o renderer a importa com
  `../../infrastructure/downloadCoversFeedback.ts`, como `BrowsePage.tsx` faz com `browseQueueFeedback`):
  - `result` nulo/indefinido/sem `ok` (excecao do IPC) -> `error`, texto generico ("Nao foi possivel baixar as
    capas. Confira se o Xbox 360 esta ligado e conectado e tente de novo.");
  - `ok: false` com `error` -> `error`, texto = `result.error` (ja vem pronto para o usuario);
  - `errors > 0` -> `warning`/`error`, texto com o numero ("1 jogo ficou sem imagem" / "N jogos ficaram sem
    imagem") e o que fazer, cobrindo as duas causas que chegam a `errors` (disco cheio e conexao: o
    `storeAndConfirm` do Go da a mesma mensagem para as duas, e a task `baixar-capas-reenvia-capa-cortada` tambem
    conta em `errors` o `size` que falhou por conexao). Ex.: "Confira se o Xbox 360 continua ligado na Aurora e
    se ha espaco livre no disco dele, e toque em Baixar capas de novo." Nao afirmar so "disco cheio": com o
    console desligado no meio, todos os jogos caem em `errors`; se `uploaded > 0`, dizer tambem quantos
    receberam;
  - `uploaded > 0` sem erro -> `success`, manter "Atualize os dados no Aurora para as mudancas aparecerem";
  - nada enviado e nada falhou -> `success`, texto de que nao havia imagem nova (nao o "Atualize...").
- `src/electron-app/renderer/components/LibraryPage.tsx::handleDownloadCovers` (~linha 2559): guardar o retorno
  de `downloadAllCovers`, passar a `buildDownloadCoversFeedback` (no `catch`, passar `null`) e mostrar o texto
  no aviso existente (`dlCoversToast`, ~linha 2809). O estado passa a guardar o tom; `warning`/`error` usam cor
  ambar/vermelha (tokens que o projeto ja usa, ver `tests/unit/tailwindColorTokens.test.cjs`) e ficam na tela
  mais que os 3 s de hoje (ao menos 10 s, ou ate o proximo clique). `setRxeaCovers({})` e `onRefresh?.()`
  continuam como estao.
- `CHANGELOG.md`, `## [Unreleased]` / `### Fixed`: entrada com o porque, `arquivo::simbolo` e o link do doc do
  bug (manual: sem bump de versao).
- Comentario no codigo cita `[[electron-main-baixar-capas-nao-mostra-falha-e-pula-a-capa-cortada_2026-12-31T20-30]]`.

## Teste que prova

- Novo `src/electron-app/tests/unit/downloadAllCovers.test.cjs` (carrega `ipc/auroraAssetHandlers.js` compilado
  com os colaboradores trocados, no molde de `tests/unit/auroraCutTransfers.test.cjs::load` e de
  `evidencias/baixar_capas.cjs.txt` na pasta do bug; o mock de `backendPost` decide pela URL em vez de
  exigir `/ftp/batch`, porque a task seguinte acrescenta `/ftp/delete`):
  - um jogo sem as 3 imagens, console que recusa todo `upload_base64` -> retorno `errors: 1, skipped: 0,
    uploaded: 0`;
  - imagem nao encontrada (`fetchHttpImage` devolve `null`) -> `skipped: 1, errors: 0`;
  - console que aceita -> `uploaded: 1, errors: 0`.
  Mutacao: voltar `skipped++` para o jogo com envio recusado faz o 1o caso falhar.
- Novo `src/electron-app/tests/unit/downloadCoversFeedback.test.cjs` (requer `infrastructure/downloadCoversFeedback.js`):
  os cinco casos acima; o caso `errors: 2` tem o numero 2 no texto e NAO tem "Atualize os dados no Aurora";
  nenhum texto tem termo tecnico (`FTP`, `550`, `upload`, `RXEA`). Mais uma assercao de fonte: `LibraryPage.tsx`
  importa e chama `buildDownloadCoversFeedback` (o aviso fixo de sucesso nao fica mais incondicional).

## Plano de teste da task (modo lote: o dev valida sozinho)

- `build` do helper verde (tsc + `renderer:typecheck`).
- `node --test tests/unit/downloadAllCovers.test.cjs tests/unit/downloadCoversFeedback.test.cjs
  tests/unit/auroraCutTransfers.test.cjs` em `src/electron-app`, depois do build: todos `pass`.
- `npm --prefix src/electron-app run test:safety`: sem `fail` novo.
- A tela com console real nao da para provar nesta maquina (nao ha console): fica no roteiro E2E como
  "falta para close" do dono.

## Correcao (pipeline 20270101-2216, rodada 1)

Commit `d3de51c1`.
- `src/electron-app/ipc/auroraAssetHandlers.ts::register`, handler `xbox:download-all-covers`: `let failed = false` por jogo; vira `true` quando `rxeaEncodeImage` falha, quando `upResults[1]?.ok` e falso e, no `catch (assetErr)`, quando ja havia imagem (`imgBuf` saiu para fora do `try`). Fim do jogo: `if (failed) errors++; else if (didUpload) uploaded++; else skipped++;`. Imagem nao encontrada continua `skipped`. Retorno inalterado `{ ok, uploaded, skipped, errors }`.
- `src/electron-app/infrastructure/downloadCoversFeedback.ts::buildDownloadCoversFeedback` (novo): sem `ok` booleano -> `error` generico; `ok: false` -> `error` com `result.error`; `errors > 0` -> "N jogos ficaram sem imagem" + "Confira se o Xbox 360 continua ligado na Aurora e se ha espaco livre no disco dele, e toque em Baixar capas de novo", tom `error` (nada enviado) ou `warning` (com "N jogos receberam as imagens"); `uploaded > 0` -> `success` "Atualize os dados no Aurora..."; nada -> `success` "Nenhuma imagem nova para baixar...".
- `src/electron-app/renderer/components/LibraryPage.tsx::handleDownloadCovers`: guarda o retorno (`null` no `catch`), estado `dlCoversToast` passa a `DownloadCoversFeedback`; cor por tom (emerald / `bg-amber-500/15 text-amber-300` / `bg-destructive/20 text-destructive`); some em 3 s no sucesso e 15 s no aviso/erro; timer em `useRef`, limpo no proximo clique.
- `CHANGELOG.md` `[Unreleased]` / `### Fixed`: entrada nova (sem bump, pelo manual).

## Validacao

- `python pipeline.py ... build --bug TASK-0061` -> exit 0 (build:server + `tsc` + `renderer:typecheck`).
- `node --test tests/unit/downloadAllCovers.test.cjs tests/unit/downloadCoversFeedback.test.cjs tests/unit/auroraCutTransfers.test.cjs` (em `src/electron-app`) -> `tests 18, pass 18, fail 0` (recusado -> `{ok:true, uploaded:0, skipped:0, errors:1}`; `errors: 2` -> texto com "2 jogos ficaram sem imagem" e sem "Atualize os dados no Aurora").
- Mutacao: no `.js` compilado, `if (failed)` -> `if (false)` (jogo recusado volta a `skipped`) -> o caso "console que recusa o envio..." falha (`pass 2, fail 1`); restaurado -> `pass 3`.
- `npm --prefix src/electron-app run test:safety` -> exit 0, `tests 806, pass 806, fail 0`.
- Tela com console real: nao ha console nesta maquina; fica no roteiro E2E ("falta para close" do dono).

## Estado

Feito: codigo, testes, CHANGELOG e validacao individual (acima). Falta: nada desta task. Proximo passo: `entregar --bug TASK-0061` (abre a revisao do codigo).
