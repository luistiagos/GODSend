---
fecha_por: dono
tasks: [TASK-0061, TASK-0062, TASK-0074]
---
# Bug: "Baixar capas" não mostra que falhou e, depois, pula a capa que ficou cortada no console

- **Detectado em:** 2026-12-31 20:30 (UTC-3) (teste local, durante a correção de [[ftp-operacoes-em-lote-dizem-ok-com-arquivo-cortado_2026-12-31T14-00]])
- **Origem:** `src/electron-app/ipc/auroraAssetHandlers.ts` (`xbox:download-all-covers`) e `src/electron-app/renderer/components/LibraryPage.tsx::handleDownloadCovers`
- **Errors (serviço):** nenhum conhecido; a telemetria não foi consultada
- **Classe:** fail
- **Severidade:** P2, a confirmar na triagem: capa quebrada na Aurora, sem perda de jogo nem de save
- **Complexidade:** alta pelo critério do `docs/bugs/aberto/README.md` (FTP com o console)
- **Versões:** 2.12.176, ainda não publicada; o trecho já era assim no HEAD `43e0bbe9`
- **Reincidência:** primeira vez. Busca em `docs/` por `download-all-covers` e `downloadAllCovers` sem outro registro

## Sintoma (reproduzido com console simulado, não visto em cliente)

Com o disco do console cheio, as capas chegam cortadas. A tela termina com "Atualize os dados no Aurora para as mudanças aparecerem", como se tivesse dado certo. Repetir não conserta.

## Causa raiz

- O handler conta jogo com envio recusado em `skipped`, não em `errors`.
- `handleDownloadCovers` ignora `uploaded`, `skipped` e `errors` e mostra sempre a mesma mensagem.
- O arquivo cortado fica no console com tamanho maior que zero. Na próxima vez, `hasCover` só olha `size > 0` e pula o jogo.

## Como reproduzir

`node evidencias/baixar_capas.cjs.txt src/electron-app` (renomear para `.cjs`; exige `npm run tsc` antes). Um jogo sem imagens, console que guarda só metade:

| Rodada | Resposta para a tela | Envios tentados |
|---|---|---|
| 1ª | `uploaded: 0, skipped: 1, errors: 0` | 3, todos recusados |
| 2ª | `uploaded: 0, skipped: 1, errors: 0` | 0 |

## Tarefas propostas

1. Contar envio recusado em `errors` e mostrar na tela quantas capas faltaram.
2. Fazer a repetição consertar a capa cortada. Cuidado: apagar o arquivo recusado só é seguro quando o `size` anterior respondeu 550; com a conexão instável, a capa podia existir.

## Critérios para fechar

- [ ] A tela diz quantas capas falharam
- [ ] Repetir envia de novo a capa que ficou cortada

## Planejamento (pipeline 20270101-2216, 2027-01-01)

**Veredito:** corrigir — 2 tasks de `implementacao`: `baixar-capas-conta-e-mostra-falhas` (contar o envio recusado em `errors` e a tela dizer quantos jogos ficaram sem imagem) e `baixar-capas-reenvia-capa-cortada` (apagar o `.asset` cortado pela rota `/ftp/delete` quando o `size` anterior deu 550, e nao regravar quando o `size` falhou por outro motivo), a segunda depois da primeira.
**Complexidade:** alta — FTP com o console (criterio do `docs/bugs/aberto/README.md`); por task: a 1a media (handler + tela com estado novo), a 2a alta (apaga arquivo no console).
**Severidade:** medio — falha com contorno (o editor de imagens do jogo sobrescreve o arquivo) e so com o disco do console cheio ou a conexao caindo no envio; sem perda de jogo nem de save.
**Quem fecha:** `fecha_por: dono` — nao ha console nesta maquina e o projeto nao tem reporter de `medida`; a parte do handler se prova aqui com o console simulado, a tela com o console real fica com o dono.
**Arquivos a alterar (reserva da onda):** por task, no JSON do plano:
- `src/electron-app/ipc/auroraAssetHandlers.ts` — as duas tasks (handler `xbox:download-all-covers`)
- `src/electron-app/renderer/components/LibraryPage.tsx` — 1a task (`handleDownloadCovers` e o aviso `dlCoversToast`)
- `src/electron-app/infrastructure/downloadCoversFeedback.ts` (novo) — 1a task (texto e tom do aviso, funcao pura testavel)
- `src/electron-app/tests/unit/downloadAllCovers.test.cjs` (novo) e `src/electron-app/tests/unit/downloadCoversFeedback.test.cjs` (novo)

Sem rota, canal IPC, servico, env var ou pasta nova: doc-sync nao se aplica (busca por `baixar capas`, `download-all-covers` e `downloadAllCovers` em `README.md`, `AGENTS.md`, `docs/features.md`, `docs/api-reference.md` e `renderer/global.d.ts`: sem ocorrencia).

### Causa raiz (simbolos abertos)

- `src/electron-app/ipc/auroraAssetHandlers.ts::register`, handler `xbox:download-all-covers` (linhas 707-855) — para cada jogo, um `/ftp/batch` com `size` de `GC`, `BK` e `GL<titleId>.asset`; `hasCover`/`hasBackground`/`hasGL = ok && Number(data) > 0` (751-753). Os tres presentes -> `skipped++`. Para cada ausente: busca a imagem, `rxeaEncodeImage`, `batchFtp([ensure_dir, upload_base64])`; `upResults[1]?.ok` falso so escreve `[WARN] ... upload failed` e segue. No fim do jogo `if (didUpload) uploaded++; else skipped++;` (836-837): **jogo com todos os envios recusados cai em `skipped`**. `errors++` so no `catch` externo (839-841), que o envio recusado nunca alcanca (o `catch (assetErr)` interno engole). Retorna sempre `{ ok: true, uploaded, skipped, errors }`.
- Mesmo handler — `size` com erro que nao e 550 (conexao caiu, timeout) tambem vira "falta" (`ok` falso -> `has* = false`) e o `GL` e regravado so com o icone, apagando o banner. E o que o `AGENTS.md` (secao `ftp/`) proibe: "so o `550` do `size` prova" que o arquivo nao existe. A classificacao 550/outro erro e a mesma que a task 2 precisa para saber quando pode apagar; por isso entra nela, nao como achado.
- `src/server/infrastructure/ftp/manager.go::runBatchOps`, `case "upload_base64"` -> `storeAndConfirm` (298-308) -> `confirmStored` -> `client.go::checkStoredSize` (203-213): o envio cortado volta `ok: false` com `errFileNotStored` (desde 4f40fb0a), mas o que ficou no console **nao e apagado**: o arquivo fica com tamanho > 0. Na proxima vez o `size` responde esse tamanho e o jogo e pulado para sempre.
- Para apagar, a rota `/ftp/delete` (`interfaces/http/handlers_ftp_manager.go::handleFTPDelete` -> `ftp/manager.go::Manager.Delete`: `CWD` na pasta e `DELE` so do nome; responde `{state: "ok"}` ou `{state: "Error", message}`), que o "Excluir" do gerenciador de arquivos (`ipc/toolsHandlers.ts`, `tools:ftp-delete`) usa em producao: sem mudanca no Go. **Nao** o `remove` do `/ftp/batch` (`runBatchOps`, `case "remove"` -> `c.Delete(p)` com o caminho absoluto): a Aurora responde `550 No such directory` a `DELE` absoluto (commit `8b9a311f`, v2.12.14, e o comentario de `Manager.Delete`), e esse `remove` nao tem chamador no Electron (corrigido na revisao do plano, rodada 1). `case "size"` devolve `err.Error()` do goftp, que comeca com o codigo (`550 ...`), o mesmo teste `/^550\b/` que `xbox:upload-asset-to-console` (linhas 281-284) ja usa.
- `src/electron-app/renderer/components/LibraryPage.tsx::handleDownloadCovers` (2559-2578) — `await downloadAllCovers(...)` sem guardar o retorno; `catch {}` vazio; sempre `setDlCoversToast("Atualize os dados no Aurora para as mudancas aparecerem")` por 3 s, num aviso verde (2809-2813). Tambem o `ok: false` (IP nao configurado, lista vazia) aparece como sucesso.
- Padrao para a funcao pura do aviso: `src/electron-app/infrastructure/browseQueueFeedback.ts::buildQueueSuccessFeedback`, importada pelo renderer (`BrowsePage.tsx:19`, `../../infrastructure/browseQueueFeedback.ts`) e testada por `tests/unit/browseQueueFeedback.test.cjs` sobre o `.js` do `tsc`.
- Teste de handler com colaboradores trocados ja existe: `tests/unit/auroraCutTransfers.test.cjs::load`, no mesmo molde do harness do bug (`evidencias/baixar_capas.cjs.txt`). O `test:safety` roda `node --test tests/unit/*.test.cjs` (`src/electron-app/package.json:14`): arquivo novo entra sozinho.

### Provas (comando literal -> resultado)

- `sed -n 700,856p src/electron-app/ipc/auroraAssetHandlers.ts` -> o fluxo acima (contagem 836-841, `has*` 751-753).
- `sed -n 2530,2600p src/electron-app/renderer/components/LibraryPage.tsx` -> `handleDownloadCovers` descarta o retorno e fixa o aviso.
- `grep -o "No Electron, download que falhou.\{0,600\}" AGENTS.md` -> "so o `550` do `size` prova isso, e regravar um `.asset` da Aurora sem ler o atual apaga a outra imagem dele."
- `git log -3 -- src/electron-app/ipc/auroraAssetHandlers.ts src/electron-app/renderer/components/LibraryPage.tsx` -> ultimo commit 4f40fb0a; o codigo lido e o do HEAD 4307eb30.
- Nao rodei o harness `evidencias/baixar_capas.cjs.txt` nesta sessao: ele exige o `.js` do `tsc`, e o planning nao compila. A tabela da secao "Como reproduzir" e a medicao de quem abriu o bug; a leitura do codigo acima da o mesmo resultado (envio recusado -> `skipped`; 2a vez `size` > 0 nos tres -> 0 envios).
- Duplicata: `ls docs/bugs/*/ | grep -i "capa\|cover"` -> so este bug trata de "Baixar capas" (os outros 4 sao capa errada no catalogo/Browse).

### Hipoteses descartadas (e por que)

- **Detectar o arquivo cortado na proxima vez, sem apagar:** o `/ftp/batch` nao le parte de arquivo e o tamanho certo do `.asset` so se sabe decodificando-o inteiro; baixar e decodificar os 3 arquivos de cada jogo a cada clique custaria muito. Apagar logo depois da falha e mais simples e cobre a repeticao.
- **Enviar com nome temporario e renomear:** o lote nao tem `rename`; exigiria operacao nova no Go e na rota. Desnecessario.
- **Apagar sempre que o envio falhar:** inseguro — se o `size` falhou por conexao, a imagem podia existir e estar boa (o proprio doc do bug avisa). So com 550 antes.
- **Mudar o backend para apagar o que `storeAndConfirm` deixou cortado:** afetaria todos os envios (saves, jogos, scripts), onde o arquivo anterior pode ter valor; o caso e so do lote de capas, que sabe que o arquivo nao existia.
- **Apagar com o `remove` do `/ftp/batch`** (o plano original): manda `DELE` com caminho absoluto, que a Aurora responde `550 No such directory` (commit `8b9a311f`); o teste com console simulado passaria e o arquivo cortado continuaria no console real. Usar `/ftp/delete` (revisao do plano, rodada 1).
- **Imagens cortadas por versoes anteriores:** continuam com tamanho > 0 e o lote continua a pula-las; nao ha como distingui-las sem decodificar (acima). Contorno: trocar pelo editor do jogo. Fica registrado como limite, nao como task.

### Tarefas

- [ ] `baixar-capas-conta-e-mostra-falhas` (implementacao) — `auroraAssetHandlers.ts` handler `xbox:download-all-covers` conta em `errors` o jogo com imagem encontrada que nao chegou ao console; `infrastructure/downloadCoversFeedback.ts::buildDownloadCoversFeedback` (novo) monta texto e tom; `LibraryPage.tsx::handleDownloadCovers` mostra o resultado (inclusive `ok: false` e excecao). Prova: `tests/unit/downloadAllCovers.test.cjs` (recusado -> `errors: 1, skipped: 0`) e `tests/unit/downloadCoversFeedback.test.cjs` (numero no texto, sem "Atualize..." quando falhou).
- [ ] `baixar-capas-reenvia-capa-cortada` (implementacao, depende da anterior) — mesmo handler: `size` em 3 estados (presente / 550 / outro erro); so o 550 entra na lista de faltas; envio recusado de imagem que deu 550 -> `/ftp/delete` do caminho (nao o `remove` do lote, que a Aurora recusa); outro erro -> nao envia e conta falha. Prova: `downloadAllCovers.test.cjs` (mock com `remove` do lote respondendo `550 No such directory`; 2a rodada reenvia os 3; `GL` com `421` nao e regravado).

### Plano de teste

- **Offline (sem slot):** os dois `.test.cjs` novos e o `auroraCutTransfers.test.cjs`; o harness do bug com as mudancas do `## Roteiro E2E` (`remove` do lote recusado como na Aurora, `/ftp/delete` apaga; 2a rodada: 3 envios).
- **T2 reproducao como o usuario (E2E, no slot):** o caminho do usuario e Biblioteca conectada ao console -> botao "Baixar capas para todos os jogos sem imagem" com o disco do console cheio -> aviso na tela; repetir com espaco livre -> a capa aparece. **Nao ha console nesta maquina** (manual, secao Teste): a Biblioteca nao chega a `ready` e o botao fica desabilitado. A Aceitacao prova o handler pelo harness (console simulado) na base e na lane, e abre o app da lane so para a regressao; a tela com o console real vai para "falta para close" (dono).
- **Controle positivo:** `deploy --at-base` + harness na base: 1a rodada `uploaded: 0, skipped: 1, errors: 0`, 2a rodada 0 envios.
- **T3 regressao direcionada:** pulo do jogo com as 3 imagens presentes (sem envio nem `remove`); o editor individual (`xbox:upload-asset-to-console`, coberto por `auroraCutTransfers.test.cjs`); `test:safety` sem `fail` novo.

### Sessoes seguintes

- dev `baixar-capas-conta-e-mostra-falhas`: effort medium, ultrathink nao — contagem e texto, localizado; o padrao da funcao pura e do teste de handler ja existem.
- dev `baixar-capas-reenvia-capa-cortada`: effort high, ultrathink sim — apaga arquivo no console; errar a condicao do 550 apaga imagem boa ou o banner do `GL`.
- teste: modo lote (sem sessao de teste por task); a Aceitacao segue o `## Roteiro E2E`.

## Revisao do planejamento (rodada 1)

**Resultado:** corrigida — a task 2 apagava o arquivo cortado com o `remove` do `/ftp/batch`, que a Aurora recusa; passa a usar a rota `/ftp/delete`, e o teste e o roteiro passam a reprovar o `remove` do lote.

### Correcoes
- `baixar-capas-reenvia-capa-cortada` (rascunho, `validacao` no JSON, Causa raiz e Tarefas do doc) — o plano apagava o `.asset` cortado com `batchFtp([{ op: "remove", path: remotePath }])`, dizendo que o `remove` "ja existe, o Electron so precisa chama-lo". Cenario: no console real o `DELE` com caminho absoluto volta `550 No such directory`, o arquivo cortado fica, a repeticao continua pulando o jogo (o bug segue igual), e o teste com console simulado e o harness passariam (o mock do plano apagava no `remove`). Prova: `src/server/infrastructure/ftp/manager.go::Manager.Delete`, comentario "Aurora's FTP server replies \"550 No such directory\" to absolute-path DELE / RMD, so we CWD to the parent first"; `git log -S "absolute-path" -- src/server/infrastructure/ftp/manager.go` -> `8b9a311f 2026-05-26 v2.12.14: fix "550 No such directory" on Aurora DELE / RNFR`; `runBatchOps` `case "remove"` -> `c.Delete(p)` com `p` absoluto; `git grep 'op: "remove"' -- src/electron-app/ipc src/electron-app/services src/electron-app/infrastructure` -> nenhum chamador; `/ftp/delete` -> `handleFTPDelete` -> `Manager.Delete` (CWD + DELE do nome) e o caminho de `tools:ftp-delete` (`ipc/toolsHandlers.ts:223`). Corrigido: "`remove` do lote" -> "`backendPost("/ftp/delete", { ip, path })`, `state: "ok"` = apagado, em `try/catch`"; no teste, o mock do lote responde `550 No such directory` ao `remove` sem apagar, e `/ftp/delete` apaga (a mutacao "trocar pelo `remove` do lote" faz o caso da 2a rodada falhar).
- `roteiro_e2e` (JSON) — o harness mudado pelo roteiro apagava no `remove` do lote (mesmo defeito acima) e contava envios pelas linhas de log com "upload" (conta a mais se a correcao escrever log novo com essa palavra). Cenario: a Aceitacao aprovaria uma correcao que nao funciona no console. Prova: sonda `C:\projects\.pg-xbox360\reports\electron-main-baixar-capas-nao-mostra-falha-e-pula-a-capa-cortada_2026-12-31T20-30-revisao-plano\baixar_capas_v2.cjs` (harness com as tres mudancas novas), sobre o handler da base transpilado so para a sonda (`typescript.transpileModule`, fora da worktree): base -> 1a `{"ok":true,"uploaded":0,"skipped":1,"errors":0}` `envios: 3`, 3 arquivos com 2048; 2a `envios: 0`. Copia com `remove` do lote depois do envio recusado -> 2a `envios: 0`, console com os 3 (reprova, como deve). Copia com `/ftp/delete` -> 1a console `{}`, 2a `envios: 3`. Corrigido: roteiro com `remove` respondendo `550 No such directory`, `/ftp/delete` no mock e `envios` contado pelas operacoes `upload_base64`; o passo 2 diz que console com os 3 arquivos depois da 1a rodada reprova.
- `baixar-capas-reenvia-capa-cortada` (rascunho, teste) — faltava o caso `GL` com `421` e `GC`/`BK` presentes. Cenario: com nada em `missing`, o pulo antecipado `if (hasCover && hasBackground && hasGL)` reescrito sem cuidado manda o `unknown` para `skipped` ou para nenhum contador. Prova: handler `xbox:download-all-covers`, linhas 751-759 (o pulo vem antes de montar `missing`). Corrigido: caso novo, `errors: 1, skipped: 0`, nenhum envio.
- `baixar-capas-conta-e-mostra-falhas` (rascunho) — o texto de falha sugerido dizia so "confira o espaco livre no disco". Cenario: com o console desligado no meio (o `Batch` sem conexao devolve o erro do `connect` em todas as operacoes, `manager.go` `Manager.Batch`), e com o `size` `unknown` que a task 2 conta em `errors`, a tela mandaria liberar espaco quem perdeu a conexao. Prova: `Manager.Batch` (erro do `connect` em cada resultado) e `storeAndConfirm` (falha de `Stor` por conexao -> o mesmo `errFileNotStored`). Corrigido: o texto cobre as duas causas ("continua ligado na Aurora e se ha espaco livre"). Tambem: o mock de `backendPost` do teste novo decide pela URL, para a task 2 acrescentar `/ftp/delete` sem reescrever o `load`.
- Causa raiz / Hipoteses descartadas / Plano de teste do doc e `summary` do JSON — alinhados com as correcoes acima (hipotese descartada nova: "apagar com o `remove` do `/ftp/batch`"); limite novo registrado no rascunho da task 2: conexao que cai entre o envio recusado e o `/ftp/delete` deixa o arquivo cortado.

### O que conferi
- `ipc/auroraAssetHandlers.ts` handler `xbox:download-all-covers` (707-855) -> como o plano diz: `has* = ok && Number(data) > 0`; `if (didUpload) uploaded++; else skipped++;`; `errors++` so no `catch` externo; `catch (assetErr)` interno engole.
- `xbox:upload-asset-to-console` (233-345) -> `/^550\b/.test(current[0]?.error)` na leitura do `GL`; `ASSET_SLOT_MAP` (223-231): `icon`/`banner` no mesmo `GL`.
- `ftp/client.go::ftpFileSize` -> `conn.FileSize` do jlaffaye/ftp v0.2.0 (`ftp.go:820`, `c.cmd` -> `textproto.Error`, texto `"%03d %s"`): o erro do `size` comeca com `550`, o teste `/^550\b/` funciona.
- `manager.go::storeAndConfirm`/`confirmStored` + `client.go::checkStoredSize` -> envio cortado volta `ok: false` com `errFileNotStored` e o arquivo fica no console, como o plano diz.
- `handlers_ftp_manager.go::handleFTPBatch` e `backendHttp.ts::backendPost` -> `backendPost` resolve o JSON em qualquer status HTTP e rejeita so em erro de rede/timeout; `/ftp/delete` responde `{state:"ok"}` ou `{state:"Error", message}` (`middleware.go::jsonError`).
- jlaffaye/ftp v0.2.0 `RemoveDirRecur` -> comeca com `ChangeDir(path)` e retorna no erro: o fallback de `Manager.Delete` num arquivo nao apaga nada.
- `LibraryPage.tsx::handleDownloadCovers` (2559-2578) e o aviso (2809-2813) -> retorno descartado, `catch {}` vazio, aviso verde fixo por 3 s; `text-amber-400`/`text-red-400` ja usados no arquivo.
- `infrastructure/browseQueueFeedback.ts` + `BrowsePage.tsx:19` + `tests/unit/browseQueueFeedback.test.cjs` -> padrao da funcao pura valido; `tsconfig.json` inclui `infrastructure/**/*.ts`; `test:safety` = `tsc` + `renderer:typecheck` + `node --test tests/unit/*.test.cjs`.
- Harness do bug refeito (sonda acima, base transpilada): 1a `uploaded: 0, skipped: 1, errors: 0`, 2a `envios: 0` -> igual a tabela do doc.
- Reserva: nenhuma rota, canal IPC, servico ou config nova (o `/ftp/delete` ja existe e o `backendPost` ja e importado no handler): `files` das duas tasks cobrem a mudanca; `depende_de` da task 2 na task 1 cobre o arquivo e o teste compartilhados; effort medium/high e `fecha_por: dono` coerentes.

### Observacoes
- O `remove` e o `remove_dir` do `/ftp/batch` mandam `DELE`/`RMD` com caminho absoluto, que a Aurora recusa (`8b9a311f`); hoje nao ha chamador no Electron, mas qualquer uso futuro falha no console. Nao e desta demanda.

## Roteiro E2E

Nao ha console Xbox 360 nesta maquina: a Biblioteca nao chega a `ready` e o botao "Baixar capas" fica desabilitado. O handler se prova com o console simulado (harness do bug); a tela com o console real fica para o dono.

**Harness:** copie `docs/bugs/<estado>/electron-main-baixar-capas-nao-mostra-falha-e-pula-a-capa-cortada_2026-12-31T20-30/evidencias/baixar_capas.cjs.txt` para a pasta de evidencia como `baixar_capas.cjs` e faca tres mudancas (a base nunca chama `/ftp/delete` nem `remove`: o controle continua valido; conferido na revisao do plano rodada 1): (a) no `reply`, antes do `return { ok: true }`: `if (op.op === "remove") return { ok: false, error: "550 No such directory" };` (e o que a Aurora responde a `DELE` com caminho absoluto, commit 8b9a311f; a correcao tem de apagar pela rota `/ftp/delete`); (b) declare `let envios = 0;` e troque o `backendPost` do mock por `async (u, b) => { if (u === "/ftp/delete") { if (!(b.path in console360)) return { state: "Error", message: "550 File not found" }; delete console360[b.path]; return { state: "ok" }; } envios += b.ops.filter((o) => o.op === "upload_base64").length; return { ok: true, results: b.ops.map(reply) }; }`; (c) zere `envios` antes de cada rodada e imprima `envios` e `console360` nas duas (no lugar da contagem por linha de log, que muda se a correcao escrever log novo). Um jogo sem imagens; o console guarda so metade de cada envio e responde `ok: false`.

1. **Controle positivo (base):** `deploy --at-base`; `node <evidencia>/baixar_capas.cjs <pasta da base>/src/electron-app`. Sinal do sintoma: 1a rodada `{"ok":true,"uploaded":0,"skipped":1,"errors":0}`, `envios: 3` e o console simulado com os 3 `.asset` pela metade (2048 bytes cada); 2a rodada `envios: 0` e os 3 ainda la.
2. **Com a correcao (lane):** o mesmo comando sobre `<lane>/src/electron-app` (depois do `build`). Esperado: 1a rodada `errors: 1`, `skipped: 0`, e o console simulado vazio (os 3 cortados apagados por `/ftp/delete`); 2a rodada `envios: 3` (a capa e reenviada). Console ainda com os 3 arquivos depois da 1a rodada = a correcao usou o `remove` do lote, que a Aurora recusa: reprovar.
3. **Texto da tela:** `node --test tests/unit/downloadCoversFeedback.test.cjs tests/unit/downloadAllCovers.test.cjs` em `<lane>/src/electron-app`: todos `pass`; o caso com falha tem o numero de jogos no texto e nao tem "Atualize os dados no Aurora".
4. **Regressao direcionada:** `npm --prefix src/electron-app run test:safety` na lane sem `fail` novo (inclui `auroraCutTransfers.test.cjs`, do editor individual de imagens); `npm start` na lane, abrir a Biblioteca sem console: a tela abre como antes, sem erro novo no console do Electron (T4).
5. **Falta para close (dono, com console):** Biblioteca conectada, disco do console cheio, clicar "Baixar capas para todos os jogos sem imagem": o aviso diz quantos jogos ficaram sem imagem (ambar/vermelho, nao o verde "Atualize os dados no Aurora"); liberar espaco e clicar de novo: a capa aparece depois de atualizar os dados no Aurora.
