---
resultado: passou
base: cb21aa9a9f7f1d991cd79700b6eca63e5a7577d3
---
# Aceitacao de electron-main-baixar-capas-nao-mostra-falha-e-pula-a-capa-cortada_2026-12-31T20-30

Execucao 20270101-2216, lote 1, task `prova` TASK-0074. Ramo principal do lote `cb21aa9a` (contem TASK-0061
`a3b8fab385` e TASK-0062 `c9fc1b8a8d`: `git merge-base --is-ancestor` ok nas duas). Base da execucao (controle)
`4307eb30e049c0d0c3549309db2ed7c65ef8a095`. Roteiro: `## Roteiro E2E` do doc da demanda.

Evidencia: `C:\projects\.pg-xbox360\evidencia\20270102-0115-aceitacao-TASK-0074\`.

Harness: `baixar_capas.cjs` na pasta de evidencia = `evidencias/baixar_capas.cjs.txt` com as 3 mudancas do roteiro:
(a) `remove` do lote responde `550 No such directory` sem apagar; (b) `backendPost` do mock: `/ftp/delete` apaga
do console simulado, `envios` contado pelas operacoes `upload_base64`; (c) `envios` zerado antes de cada rodada e
impresso com o `console360` nas duas. Um jogo sem imagens; o console guarda metade de cada envio e responde
`ok: false`. O harness imprime o caminho do `.js` carregado.

## 1. Controle positivo (base) — o sintoma apareceu

- `deploy --at-base --bug TASK-0074` -> base compilada em `C:\projects\.pg-xbox360\lanes\cache-4307eb30e049`
  (`git rev-parse HEAD` = `4307eb30e049c0d0c3549309db2ed7c65ef8a095`; `grep -c "ftp/delete"` no handler compilado = 0).
- `node baixar_capas.cjs C:\projects\.pg-xbox360\lanes\cache-4307eb30e049\src\electron-app` (`base_harness.txt`):
  - 1a vez: `{"ok":true,"uploaded":0,"skipped":1,"errors":0}` `envios: 3`, console com `GC`, `BK` e `GL4D5307E6.asset`
    de 2048 bytes cada;
  - 2a vez: `{"ok":true,"uploaded":0,"skipped":1,"errors":0}` `envios: 0`, os 3 arquivos cortados ainda la.
  Igual ao sinal do roteiro (e a tabela do doc): a falha vira `skipped` e a repeticao pula a capa cortada.
- Tela da base: `LibraryPage.tsx:2575` da cache = `setDlCoversToast("Atualize os dados no Aurora para as mudanças aparecerem")`
  incondicional (sem `buildDownloadCoversFeedback`).
- App da base aberto pelo caminho do manual (`npm start` em `cache-4307eb30e049\src\electron-app`):
  `godsend-windows-x64` PID 16924 com `Path` `C:\projects\.pg-xbox360\lanes\cache-4307eb30e049\dist\godsend-windows-x64.exe`
  (`base_processos.txt`); fechado (so os PIDs com `Path` na cache) antes do passo 2.

## 2. Com a correcao (lane) — sintoma ausente, comportamento certo presente

- `build --bug TASK-0074` do helper -> rc 0 (`lane_build.log`; build:server, `tsc`, `renderer:typecheck`).
- `node baixar_capas.cjs C:\projects\.pg-xbox360\lanes\wt-1\src\electron-app` (`lane_harness.txt`):
  - 1a vez: `{"ok":true,"uploaded":0,"skipped":0,"errors":1}` `envios: 3` `console: {}` (os 3 cortados apagados
    por `/ftp/delete`; o `remove` do lote, que a Aurora recusa, nao foi o caminho: o console terminou vazio);
  - 2a vez: `{"ok":true,"uploaded":0,"skipped":0,"errors":1}` `envios: 3` `console: {}` (a capa e reenviada; o
    console simulado continua cheio, por isso `errors: 1` de novo).
  Esperado do roteiro: 1a `errors: 1`, `skipped: 0`, console vazio; 2a `envios: 3`. Confere.

## 3. Texto da tela

`node --test tests/unit/downloadCoversFeedback.test.cjs tests/unit/downloadAllCovers.test.cjs` em
`lanes\wt-1\src\electron-app` -> `tests 15, pass 15, fail 0` (`lane_unit.txt`). Inclui "jogos com falha dizem quantos
e o que fazer, sem o aviso de sucesso", "nenhum texto tem termo tecnico" e "a Biblioteca mostra o aviso calculado
pelo resultado". Fonte: `infrastructure/downloadCoversFeedback.ts:31` monta "1 jogo ficou sem imagem" /
"N jogos ficaram sem imagem"; "Atualize os dados no Aurora" so no ramo de sucesso (linha 42);
`LibraryPage.tsx:2580` chama `buildDownloadCoversFeedback(result)`.

## 4. Regressao direcionada (T3/T4)

- `npm --prefix src/electron-app run test:safety` na lane -> rc 0, `tests 841, pass 841, fail 0`
  (`lane_test_safety.txt`; inclui `auroraCutTransfers.test.cjs`, do editor individual de imagens). Go nao rodado:
  nenhuma das duas tasks toca `src/server` (`git log --grep="TASK-006[12]" 4307eb30..cb21aa9a` + `git show
  --name-only`: so `CHANGELOG.md`, os docs das tasks e 5 arquivos de `src/electron-app`).
- `npm start` na lane: `godsend-windows-x64` PID 7584 com `Path` `C:\projects\.pg-xbox360\lanes\wt-1\dist\godsend-windows-x64.exe`
  (`lane_processos.txt`); log do app com `Starting: C:\projects\.pg-xbox360\lanes\wt-1\dist\godsend-windows-x64.exe` e o
  banner `Xbox 360 Companion Backend Server v2.12.178`.
- UI pela lane com Playwright (`biblioteca_smoke.cjs`, `_electron.launch` sobre o `main.js` da lane): a tela inicial abre
  (`lane_01_inicio.png`), "Abrir catalogo de jogos" leva ao catalogo (`lane_01b_catalogo.png`), `pageerror` = `[]`,
  console do renderer sem `error`/`warning` (`lane_renderer_console.txt`). O botao "Biblioteca Xbox" nao aparece sem
  console: `MainNav.tsx:199` `showLibBtn = libraryAvailable || libraryLoading` (arquivo fora do diff das tasks, mesmo
  comportamento da base). E o limite que o roteiro ja previa ("a Biblioteca nao chega a `ready`").
- T4, logs da janela (`%APPDATA%\xbox-360-companion-electron\logs\godsend-server-2027-01-02.log` a partir de 06:18Z e o
  log do Playwright em `%APPDATA%\Electron\logs`): os unicos `ERROR` sao `IA search failed: not found in Internet Archive:
  GTA 5` do item que ja estava em `pending_queue/`, iguais na base (pid 9716) e na lane (pids 26412, 23480): nao e das
  tasks. Nenhum erro novo.
- Ambiente devolvido: `config.json` do userData dev restaurado da copia (`config.json.antes`; so `lastUpdateCheck` tinha
  mudado); `.godsend.lock` e `pending_queue/` da lane restaurados; nenhum processo do app aberto no fim.

## 5. Falta para close (dono, com console)

Biblioteca conectada a um console real, disco do console cheio, clicar "Baixar capas para todos os jogos sem imagem": o
aviso tem de dizer quantos jogos ficaram sem imagem (ambar/vermelho, nao o verde "Atualize os dados no Aurora").
Depois, com espaco livre, clicar de novo: a capa aparece depois de atualizar os dados no Aurora. Nao ha console nesta
maquina (manual, secao Teste).
