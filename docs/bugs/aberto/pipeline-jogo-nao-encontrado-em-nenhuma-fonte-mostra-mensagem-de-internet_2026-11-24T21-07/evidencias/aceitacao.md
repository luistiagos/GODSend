---
resultado: passou
base: 06e6c4f40ce556ec856bbdb9c825a3b04c064a1d
---
# Aceitação de pipeline-jogo-nao-encontrado-em-nenhuma-fonte-mostra-mensagem-de-internet_2026-11-24T21-07

Lote 1 de Aceitação (execução 20261214-1244), 2026-12-14. Tasks integradas: TASK-0024 (`1601c07da0`), TASK-0025
(`edc2efc0ed`), as duas ancestrais de `06e6c4f4` (`git merge-base --is-ancestor`). Roteiro: `## Roteiro E2E` da demanda.

Evidência: `C:\projects\.pg-xbox360\evidencia\20261214-1836-TASK-0030-aceitacao\` (prints só da janela do app, por
`page.screenshot` do Playwright; script `_electron.launch` com `args: ["."]` e `cwd` em `src/electron-app` da árvore, o
mesmo `electron .` do `npm start`). `config.json` do userData dev copiado antes e devolvido no fim (`serverPort` 8082).

## Controle positivo — base da execução `3f8c9e0e` (`deploy --at-base` → `lanes\cache-3f8c9e0e1275`)

- Binário em execução: `godsend-windows-x64` pid 44364, `Path` `C:\projects\.pg-xbox360\lanes\cache-3f8c9e0e1275\dist\godsend-windows-x64.exe` (`base-processo-backend.json`).
- `GET /trigger?game=Zzz%20Nothing%20Like%20It%20(USA)&platform=xbox` → `{"source":"unified","status":"triggered"}`; aba **Fila** aberta pela UI.
- Console do backend (`base-log-janela.txt`): `FALLBACK FAILED [Zzz Nothing Like It (USA)]: huggingface: plataforma xbox nao suportada no HuggingFace | ia: IA search failed: not found in Internet Archive: Zzz Nothing Like It (USA) | minerva: jogo nao encontrado no catalogo` — sem `coleção IA indisponível` (é o cenário).
- **Sintoma presente:** a Fila mostra *"Não foi possível baixar o jogo pela internet agora. Verifique se sua internet está funcionando, pause VPN ou antivírus se estiver usando, e clique em tentar novamente."* (`base-02-fila.png`, `base-fila.txt`). O roteiro detecta o defeito.
- App fechado (só o processo aberto); o registro `Zzz` que o trigger gravou em `cache-3f8c9e0e1275\pending_queue` foi apagado (a cache é de todas as Aceitações).
- Uma 1ª tentativa lançou `main.js` em vez de `.`: o Electron usou o userData `Electron` (porta 8080) e o trigger não conectou; arquivada em `tentativa1-userdata-errado\`, sem valor de prova.

## T2 — ramo principal do lote `06e6c4f4` (app da lane `wt-5`)

- Build pelo helper (`build --bug TASK-0030`, rc 0) + `npm --prefix src/electron-app run renderer:build` (a parte do `npm start` que o build do helper não faz: sem ela o Electron abre com `ERR_FILE_NOT_FOUND` em `renderer-dist/index.html`).
- Binário em execução: `godsend-windows-x64` pid 35608, `Path` `C:\projects\.pg-xbox360\lanes\wt-5\dist\godsend-windows-x64.exe` (`lane-processo-backend.json`).
- Mesmo caminho: trigger → **Fila**.
- **Sintoma ausente / comportamento certo presente:** a Fila mostra *"Este jogo não foi encontrado em nenhuma das fontes de download agora (nenhuma delas tem o arquivo disponível). Escolha outra versão do jogo na lista ou tente novamente mais tarde."*, sem "internet", "VPN" nem "antivírus" (`lane-02-fila.png`, `lane-fila.txt`; o script registrou `fila tem internet/VPN: false | nenhuma das fontes: true`).
- **Telemetria intacta:** o console traz o mesmo `FALLBACK FAILED` com `ia: IA search failed: not found in Internet Archive: Zzz Nothing Like It (USA)` (`lane-log-janela.txt`); o `[JOB ERROR]` agora traz a frase nova.

## T3 — regressão direcionada

- (a) Jogo que existe continua baixando com a prioridade padrão: `Cyberball 2072` (Xbox 360, 10 MB, catálogo HF) → `FALLBACK SUCCESS: huggingface`, Fila **Pronto** / "Ready to Install" (`t3a-02-fila.png`, `t3a-fila.txt`). Pasta `Ready\Cyberball 2072` apagada depois.
- (b) Falha real de rede continua dando a mensagem de internet: `go test -count=1 ./...` em `src/server` → rc 0, 12 pacotes `ok`, nenhum FAIL (`t3-go-test.txt`; inclui `TestFormatErrorForUserIANotFoundIsCatalogMessage` e `TestFallbackUserMessage`, com os casos `dial tcp`, estagnado e `coleção IA indisponível`). Não se desligou a rede da máquina compartilhada (roteiro).
- `npm --prefix src/electron-app run test:safety` → rc 0, **557 pass / 0 fail** (`t3-test-safety.txt`).
- (c) `git diff 3f8c9e0e 06e6c4f4 -- src/server/services/pipeline/fallback.go`: nenhuma atribuição de `reportable`, `reportedErr` ou `reportedProvider` e nenhum `telemetry.Report` mudou; só saiu a leitura `summaryErr = reportedErr` que montava o `userMsg` (agora `fallbackUserMessage(attemptErrs)`).

## T4 — logs

- `lane-log-janela.txt` (desde 21:53:50Z): nenhuma linha de error/panic/fail fora as esperadas do título `Zzz` do T2.

## Limpeza

- `config.json` do userData dev devolvido; `.godsend.lock` da lane restaurado; registros `Zzz` de `pending_queue` (lane e cache) apagados; nenhum processo `electron`/`godsend-windows-x64` ficou aberto.
