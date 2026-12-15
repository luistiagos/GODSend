---
resultado: passou
base: 4bdca834f3bb6aa2617caddd2facda6ce707d178
---
# Aceitacao de multidisco-release-com-disque-n-frances-nao-agrupa-os-discos_2026-12-14T13-10

Execucao 20261215-0214, lote 1 de Aceitacao, 2026-12-15. Task integrada: TASK-0037 (`fdc15d32bb`; fix `83d6b546`,
`disque` em `src/server/models/compat.go::discTagPattern`/`::discTrailingPattern`). Roteiro: `## Roteiro E2E` da demanda.

Evidencia (prints so da janela do app, por `page.screenshot` do Playwright; logs; JSON das rotas; spec descartavel `me2.cjs`):
`C:\projects\.pg-xbox360\evidencia\20261215-1233-aceitacao-TASK-0042\`.

Meio: Playwright `_electron.launch` sobre o `main.js` de cada arvore (manual, Teste E2E). O unico stub foi o dialogo
nativo de pasta (`dialog.showOpenDialog` devolve `...\dest-<rodada>`), o que o usuario escolheria em "Pasta no PC".
Antes de cada rodada dirigida, `npm start` na arvore (gera o `renderer-dist`) e conferencia do binario.

## Controle positivo (base da execucao f295f846, `deploy --at-base` -> `lanes\cache-f295f84692d7`)

- `npm start` na cache: `godsend-windows-x64` PID 16480 com `Path` `C:\projects\.pg-xbox360\lanes\cache-f295f84692d7\dist\godsend-windows-x64.exe`
  (`base-npmstart-processos.txt`), fechado pelo PID. Rodada dirigida: backend PID 47900, mesmo `Path` (`base-run.log`).
- Catalogo -> filtro "Mass Effect 2" -> card "Mass Effect 2" -> lista de versoes: `Mass Effect 2 (Canada) (Disque 1)` e
  `Mass Effect 2 (Canada) (Disque 2)` como **duas versoes soltas, sem "Discos incluidos"** (`base-03-versoes.png`).
- Versao `(Disque 1)` -> dialogo **sem** "Jogo Multidisco", botao "Salvar em uma pasta…" (`base-04-fila-dialogo.png`);
  Pasta no PC -> a fila duravel recebeu **so** `Mass Effect 2 (Canada) (Disque 1)` (`base-pending_queue-1d41f5ff.json`);
  log do backend: `REGISTER ... for Mass Effect 2 (Canada) (Disque 1)` e nenhum `Disque 2`/`TRIGGER MULTI-DISC`
  (`base-backend-log.txt`).
- `GET /browse/releases?platform=xbox360`: 286 lancamentos, **sem** `Mass Effect 2 (Canada)` nem
  `Fallout - New Vegas - Ultimate Edition (France)` (`base-rel-browse-releases.json`).
- **Sintoma reproduzido.** Download cancelado; o registro da fila e o scratch que criei na cache foram apagados.

## T2 — ramo principal do lote (lane wt-4, HEAD 27a5ea90 = base 4bdca834 + so docs)

- Backend da lane recompilado pelo `build --bug TASK-0042` do helper (rc 0; o binario anterior nao tinha o regex novo).
  `npm start` na lane: `godsend-windows-x64` PID 8948 `Path` `C:\projects\.pg-xbox360\lanes\wt-4\dist\godsend-windows-x64.exe`
  (`lane-npmstart-processos.txt`), fechado. Rodada dirigida: PID 40996, mesmo `Path` (`lane-run.log`).
- Lista de versoes: **`Mass Effect 2 (Canada)` com "2 Discos incluidos"**; nao ha mais `(Disque 1)`/`(Disque 2)` soltos
  (`lane-03-versoes.png`).
- Clicar nela: **"Jogo Multidisco (2 Discos)"**, Disco 1 = `Mass Effect 2 (Canada) (Disque 1)`, Disco 2 =
  `... (Disque 2)`, botao "Escolher pasta e baixar todos os 2 discos" (`lane-04-fila-dialogo.png`).
- Pasta no PC -> **a Fila recebeu os dois**: `(Disque 1)` Processando (download IA 6596 MB) e `(Disque 2)` Na fila
  (`lane-queue.json`, `lane-06-fila.png`); log: `REGISTER ... (Disque 1)` e `REGISTER ... (Disque 2)` (`lane-backend-log.txt`).
  Os dois cancelados por `/queue/remove?game=...` (`status: removed`).
- Linha `TRIGGER MULTI-DISC`: **nao sai pelo caminho da UI, e e o esperado.** O `BrowsePage` manda `games: [Disque 1, Disque 2]`
  (o dialogo ja montou o lancamento pelo `/browse/releases`) e `handlers.go::enqueueCompanions` pula o companheiro que
  ja esta no `JobQueue` (`if _, exists := d.App.JobQueue.Load(cGame); exists { continue }`) sem logar. O roteiro supos
  essa linha no caminho da UI; o sinal pedido (os dois discos na fila) esta presente.
  Complemento pelo caminho so-backend (o do console: `/trigger` com um disco): `GET /trigger?game=Mass Effect 2 (Canada) (Disque 1)&platform=xbox360`
  no backend da lane -> log `TRIGGER MULTI-DISC: Auto-enqueuing companion disc 'Mass Effect 2 (Canada) (Disque 2)' for 'Mass Effect 2 (Canada) (Disque 1)'`
  e `/queue` com os dois (`lane-trigger-backend-log.txt`, `lane-trigger-queue.json`); cancelados em seguida.
- `GET /browse/releases?platform=xbox360` (`lane-browse-releases.json`, 291 lancamentos): `Mass Effect 2 (Canada)` com
  discos 1 e 2 e `missing_discs: null`; `Fallout - New Vegas - Ultimate Edition (France)` com `missing_discs: [1]` e `warning`.
  Diferenca base -> lane: 5 lancamentos novos (ME2 Canada, Dragon Age Inquisition FR, Skyrim LE FR, Fallout NV UE FR,
  Halo 4 Canada), 1 alterado (Oblivion FR), nenhum removido — exatamente a simulacao do Planejamento.

**Sintoma ausente e comportamento correto presente.**

## T3 — regressao direcionada

- (a) `Batman - Arkham Origins (Brazil) (En,Es,Pt)` (Disco 1/2) e `Lost Odyssey` (USA, Europe / Europe, Asia / Japan; 4
  discos) agrupados e identicos na base e na lane.
- (b) `Call of Duty - Ghosts (France)`: disco 1 com `subtitle: "Disque de Jeu"`, identico na base e na lane.
  `Call of Duty - Advanced Warfare (France) (Disque de Jeu)` nao aparece em `/browse/releases` em nenhuma das duas
  (jogo de um disco, sem aviso de incompleto).
- Esperado e conhecido (achado lateral `multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21`, nao
  reprova): `Oblivion - Edition Jeu de L'Annee (France)` passa a ter `(Disc 2)` e `(Disque 2)` como disco 2.
- (c) `go test -count=1 ./...` em `src/server`: rc 0, 12 pacotes `ok`, 0 `FAIL` (`T3-go-test.txt`).
  `npm --prefix src/electron-app run test:safety`: 601 pass / 0 fail, rc 0 (`T3-test-safety.txt`).

## T4 — logs

Logs do backend das rodadas da lane (`lane-backend-log.txt`, `lane-trigger-backend-log.txt`): sem erro novo. Os unicos
erros sao o `FALLBACK ERROR: huggingface ... jogo nao encontrado` (igual na base), o `tarefa cancelada pelo usuario`
(meu cancelamento) e o `QUEUE RESUME` do registro antigo do GTA V (`pending_queue/8086f25f...`, anterior a este teste).

## Ambiente

`config.json` do userData dev copiado antes (`config.json.orig`) e devolvido no fim. Nenhum disco gravado: destino sempre
"Pasta no PC" na pasta de evidencia (o pendrive E: apareceu na lista e nao foi usado). Processos abertos por mim fechados pelo PID.
