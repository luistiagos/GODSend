---
resultado: passou
base: cb21aa9a9f7f1d991cd79700b6eca63e5a7577d3
---
# Aceitação de electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40

Lote 1 de Aceitação (pipeline 20270101-2216), 2027-01-02 03:31–03:58 (UTC-3). Ramo principal do lote `cb21aa9a`, com
TASK-0063 (`2babf26095`), TASK-0064 (`13fe9ee830`) e TASK-0065 (`3825d8a110`) integradas (as 3 conferidas com
`git merge-base --is-ancestor <sha> cb21aa9a`). O roteiro é a seção `## Roteiro E2E` do doc da demanda.

Evidência: `C:\projects\.pg-xbox360\evidencia\20270102-0331-aceitacao-servidor-cai\` (o script Playwright descartável
`e2e.cjs`; as pastas `base\`, `lane\` e `fila\`, cada uma com `run.log`, os prints da janela do app por
`page.screenshot`, o buffer do console da Home e `telemetria-recebida.jsonl`). As pastas `*-tentativa*` guardam
rodadas que pararam por seletor errado do script (tela de boas-vindas do modo simples, fila vazia, download XBLA que
terminou antes da queda); nenhuma delas chegou a uma afirmação de resultado.

## Preparo

- `config.json` de `%APPDATA%\xbox-360-companion-electron` copiado para `config.json.backup` antes e devolvido no fim
  (`cmp` igual). Durante o teste: `errorReportingEndpoint` = ouvinte HTTP local do script (nenhum relato foi à
  telemetria de produção) e `simpleMode: false`, porque no modo simples a Home não mostra o console do backend.
- O app foi dirigido por Playwright `_electron.launch` sobre a pasta `src/electron-app` de cada árvore. O servidor foi
  morto com `taskkill /F /PID <pid>`. O PID e o `Path` vêm de `Get-Process godsend-windows-x64`.
- Base: `deploy --at-base --bug TASK-0075` -> compilada em `C:\projects\.pg-xbox360\lanes\cache-4307eb30e049`
  (rc 0). Lane: `build --bug TASK-0075` do helper (rc 0) + `npx vite build` (o `renderer-dist` não existia na lane).
- `env-wait` -> `AMBIENTE LIVRE`. Antes de cada rodada `Get-Process godsend*,electron` vazio; depois de cada uma, vazio.

## 1. Controle positivo (base `4307eb30`): o sintoma aparece

`base\run.log`:
- O servidor abre pela base: `Path` = `C:\projects\.pg-xbox360\lanes\cache-4307eb30e049\dist\godsend-windows-x64.exe`.
  O Catálogo (Baixar Jogos) carrega 2710 cards.
- `taskkill /F /PID 1672` -> a Home mostra `[INFO] Process closed (code=1, signal=none)`. As linhas `[INFO] Starting:`
  são 1 antes e 1 depois: **nenhuma nova subida**. `Get-Process godsend-windows-x64` está vazio 15 s depois.
- Catálogo -> "Tentar de novo" -> "O programa ainda está terminando de carregar ou perdeu a conexão interna..."
  (`06-catalogo-depois-da-queda.png`).
- Ouvinte: **nenhum relato de queda**. Chegaram só 2 relatos, as consequências vistas em produção:
  `ECONNREFUSED ao contatar o servidor local em http://127.0.0.1:8082/browse/releases...` e `Falha ao carregar o
  catálogo ... ECONNREFUSED`.

O roteiro detecta o defeito.

## 2. T2 na lane: a queda religa, a fila continua e a queda é relatada

Rodada `fila\` (jogo na Fila pela UI: Baixar Jogos -> Xbox 360 -> 1º card -> versão "Grand Theft Auto 5" -> Pasta no
PC -> "Salvar em uma pasta…"; o diálogo nativo de pasta foi trocado por uma pasta da evidência; no `run.log` a linha diz "XBLA, 1o card" por texto fixo do script, mas o chip clicado nesta rodada foi Xbox 360):
- `Path` do servidor dentro da lane (`C:\projects\.pg-xbox360\lanes\wt-2\dist\godsend-windows-x64.exe`).
- A Fila mostra `Downloading: 0% (63/14700 MB) @ 17.9 MB/s` (`fila-antes.txt`, `04-fila-baixando.png`).
- `taskkill /F /PID 19724` durante o download. Em 0,4 s a Home mostra `[INFO] O programa interno do Xbox 360
  Companion parou sozinho e está sendo religado (tentativa 1 de 3)...`, depois `[INFO] Starting:`, o banner e
  `GODSEND_LISTEN_PORT=8082`. Um `godsend-windows-x64` novo (PID 2316, `Path` na lane) sobe em 3,4 s.
- O console do backend mostra `QUEUE RESUME: retomando "Grand Theft Auto 5" da sessao anterior`. A Fila segue com
  `1 tarefa, 1 ativa ... Downloading` (`fila-depois.txt`, `06-fila-depois.png`). O Catálogo carrega 2710 cards, sem
  "perdeu a conexão interna".
- Ouvinte: **um** relato, `backend exited unexpectedly after listening (code=1 signal=none)`, método `startGodsend`.
  Nos `logs` há uma entrada `mem total=32125MB free=16540MB` e uma com o trecho do stderr, que aqui é
  `(no stderr output)`: o `taskkill` não deixa stderr, ao contrário do `fatal error` real. O trecho do `fatal error`
  está coberto pelos testes de unidade da TASK-0063.
- Log do app (`%APPDATA%\xbox-360-companion-electron\logs\godsend-server-2027-01-02.log`):
  `APP_BACKEND unexpected exit code=1 signal=none; restarting (1/3)`.
- Fim: job removido pela Fila ("Remover da fila") antes de sair.

Observação, fora do que a demanda pede: a nova subida recomeçou o download do zero (`0/14700 MB`). Os 63 MB
baixados antes da queda não tinham `DOWNLOAD RESUME ... ja confirmados`. É o comportamento da retomada que já
existia, e o critério "a fila continua" passa.

## 3. Limite e aviso (rodada `lane\`)

- 1ª a 3ª queda (`taskkill` em cada PID novo, depois de abrir a porta): 3 novas subidas (PIDs 11432, 3616 e 2508,
  todos com `Path` na lane). Home: "tentativa 1 de 3", "2 de 3" e "3 de 3".
- 4ª queda: nenhum processo 15 s depois. A Home mostra `[ERROR] O programa interno do Xbox 360 Companion parou várias
  vezes seguidas e não conseguiu voltar. Isso costuma acontecer quando o computador fica sem memória. Feche outros
  programas abertos (navegador, jogos) e abra o Xbox 360 Companion de novo.` (`07-home-desistiu.png`).
- Diálogo: `dialog.showMessageBox` foi trocado por `electronApp.evaluate` para registrar a chamada (a alternativa do
  roteiro). Houve **uma** chamada, com a janela principal, `type: "error"`, `title: "Xbox 360 Companion"`, a mesma
  frase e `buttons: ["OK"]`.
- Log do app: `restarting (1/3)`, `(2/3)`, `(3/3)` e depois `crash restarts exhausted (3 restarts used; last exit
  code=1 signal=none)`. Ouvinte: 1 relato nas 4 quedas, porque a telemetria deduplica a mesma mensagem na sessão,
  como a revisão da TASK-0063 registrou.

## 4. Falta de memória vira mensagem de PC (TASK-0065)

Não se reproduz pela UI nesta máquina. A prova é o teste Go:
`go test -count=1 -run 'SystemResource|Memory|Memoria|LikelyLocalStorage|DoNotOverlap|LocalStaging' -v
./services/pipeline/` -> `--- PASS` em `TestLocalStagingMessageForSystemResources`, `TestLikelyLocalStorageError`,
`TestSystemResourcesErrorHaltsChainAsLocalStaging`, `TestExtractionErrorClassificationsDoNotOverlap`,
`TestLocalStagingMessageHidesRawDiskFullText` e `TestSystemResourcesErrorMatchesWindowsText`; `ok godsend/services/pipeline`.

## 5. T3: regressão direcionada

- "Reiniciar serviço" (barra de cima) com o servidor parado depois da desistência: sobe 1 processo (PID 12084).
  Com o servidor vivo: 1 processo novo (PID 3856), 1 porta aberta a mais, nenhuma linha "sendo religado" e nenhum
  relato novo.
- Configurações -> porta 8082 -> 8083 -> "Salvar": 1 processo (PID 2456). De volta a 8082: 1 processo (PID 24368).
  Nenhum relato novo desde o reinício.
- Parada pedida pelo IPC `godsend:stop` (`window.godsendApi.stopProcess()`; a UI não tem botão de parar, só
  "Reiniciar"): nenhum processo 8 s depois e nenhuma linha "sendo religado". `godsend:start` sobe 1 processo (PID 27472).
- Sair (`app.quit()`, o caminho do menu Sair), rodada `fila\`: nenhum `godsend-windows-x64` vivo e 0 relato novo.
  Reabrir logo depois: a porta abre e sobe 1 processo (PID 24272). Sair de novo: nenhum processo.
- Troca da pasta de dados (`config:set-app-data-dir`): fora do E2E, como o roteiro manda (migraria o `userData` do
  dono). A prova é o `git grep` da validação da TASK-0063.
- `go test -count=1 ./...` em `src/server` -> rc 0, 15 pacotes `ok` (`go-test.log`).
- `npm --prefix src/electron-app run test:safety` -> rc 0, `tests 841`, `pass 841`, `fail 0` (`test-safety.log`).
- Logs da janela de teste: fora das quedas provocadas, nenhum erro novo. As linhas `[ERROR] tools:ftp-upload-status:
  ECONNREFUSED` depois da 4ª queda são o esperado, com o servidor parado de propósito.

## Critérios para fechar (doc da demanda)

- [x] Servidor encerrado à força volta sozinho e a fila continua (itens 2 e 3).
- [x] A queda aparece na telemetria com o código de saída (item 2: `(code=1 signal=none)` + `mem total=`).
- [x] Falta de memória não vira mensagem de internet (item 4, teste Go; a UI não reproduz nesta máquina).

Falta para close (só no PC do cliente): a queda real por `fatal error: out of memory` (exit 2), com o trecho do
`fatal error` no relato. Aqui o sinal foi o `taskkill` (exit 1), e o trecho está provado nos testes de unidade da
TASK-0063.
