---
movido_por: Luis Tiago - 2026-12-11 - "Migrar + init"
---
# Bug: pasta de armazenamento que não existe (ou não pôde ser criada) impede o backend de subir, e a tela mostra `spawn ...\godsend-backend.exe ENOENT`, como se o programa estivesse sem um arquivo

Prioridade: P2 — 1 conversa (com chamado #338), 0 reembolsos, US$ 0,51 em gerações, última 2026-11-10, vivo na versão publicada (2.12.139: `prepareWritableRuntime`, `ensureDirectory`, `config:set-storage-path` e o `proc.on("error")` de `startGodsend` sem mudança desde 2026-11-09)

- **Detectado em:** 2026-12-05 04:30 UTC (triagem geral dos candidatos B6/B11 da análise de 2026-12-03; chamado **#338**, sessão `161546672038116@lid`, `XBOX360_AGENT`) Problema: #33 (memória gravada em 2026-12-10).
- **Origem:** conversa de suporte + reprodução do erro no Node + leitura de
  `src/electron-app/services/backendClient.ts::startGodsend`,
  `src/electron-app/infrastructure/fileSystem.ts::prepareWritableRuntime` / `::ensureDirectory` / `::getWritableRuntimeRoot`,
  `src/electron-app/ipc/configHandlers.ts` (`config:set-storage-path`) e `src/electron-app/services/appDataPath.ts`
- **Errors (serviço):** nenhum. O `proc.on("error")` de `startGodsend` só escreve na tela e no log local; `reportError` não é chamado ali. Busca em `python telemetria.py todos --prefixo xbox-360-companion --desde 2026-11-01` (790 erros): zero linhas com `godsend-backend.exe ENOENT`, `-4058` ou `Failed to start process`.
- **Classe:** falha funcional / diagnóstico
- **Severidade:** P2 - Médio (matriz de `docs/agents/skills/bug-triage.md`). O app abre sem backend e nada funciona (catálogo, fila, preparo). A cliente perdeu o fim de semana de downloads. O agente diagnosticou antivírus e falta de espaço no C:, e as duas pistas estavam erradas. Só saiu quando baixou o `.exe` de novo.
- **Complexidade:** baixa/média — validar a pasta antes de aceitar e antes de subir o backend, e mandar a falha para a telemetria; o difícil é decidir o que a tela faz quando a pasta configurada sumiu (voltar ao padrão ou pedir outra).
- **Reincidência:** primeira vez. Não é [[release-portable-extrai-1-35-gb-no-temp-em-silencio-e-nao-abre-sem-avisar-o-motivo_2026-10-06T22-40]] (lá o app nem abre) nem [[electron-main-quit-deixa-backend-vivo-travando-runtime-na-reabertura_2026-11-12T20-35]] (lá o backend sobe e cai por lock). Aqui o backend nem chega a ser criado.

## Sintoma, na ordem que o cliente viveu

1. No fim de semana de 08–09/11, a cliente não conseguiu baixar Sniper Warriors 2 nem Toy Story 3. Segundo ela, as mensagens falavam em "arquivos temporários" e em demora, e uma vez a barra parou em 51% (`[174950]`).
2. Em 2026-11-10 21:59 UTC, mandou o print do Companion com `[ERROR] Failed to start process: spawn C:\Users\<usuário>\AppData\Local\Temp\<id>\godsend-backend.exe ENOENT` e `[INFO] Process closed (code=-4058, signal=none)` (`[175333]`).
3. Na mensagem seguinte, com o print de "Este Computador" (C:, D:, DVD E:, F:), ela escreveu: *"Eu tentei colocar nessa unidade D e depois na F"* (`[175335]`).
4. O agente culpou o antivírus (`[175338]`), mas ela não tinha antivírus (`[175339]`). Depois culpou o espaço no C:, que tinha 14,3 GB livres (`[175345]`). Por fim mandou baixar o `.exe` de novo (`[175346]`). Com o executável novo, o app abriu (`[175365]`), baixou e gravou os dois jogos, e eles rodaram no console (`[175522]`, `[175562]`, `[175598]`).

## Evidência

- `Wpp_proccess`: `[174950]`, `[175333]`, `[175335]`, `[175339]`, `[175345]`, `[175346]`, `[175365]`, `[175522]`, `[175598]`.
- **O executável existia.** `startGodsend` testa `fs.existsSync(godsendExePath)` antes do `spawn`. Se o arquivo faltasse, a tela mostraria `Backend binary not found at:` e nunca `Failed to start process`.
- **ENOENT com `code=-4058` sai quando a pasta de trabalho do `spawn` não existe**, com o executável presente. Reproduzido em 2026-12-05 (Node 24.19, Windows 11), com o script no scratchpad da sessão:
  `spawn("C:/Windows/System32/whoami.exe", [], { cwd: "Z:/nao/existe/runtime" })` → evento `error` `ENOENT -4058 spawn C:/Windows/System32/whoami.exe ENOENT` e `close -4058`. O mesmo comando com `cwd: "C:/Windows"` sai com `close 0`. A mensagem cita o executável, não a pasta, e por isso todo mundo (agente e cliente) procura o arquivo errado.
- **A pasta de trabalho do backend é a pasta de armazenamento:** `startGodsend` faz `cwd: writableRoot`, com `writableRoot = prepareWritableRuntime()` → `getWritableRuntimeRoot()`. Ela é a `storagePath` configurada ("Pasta de armazenamento local", `SettingsPage.tsx`), ou então `<userData>/runtime`.
- **Ninguém confere se essa pasta existe:**
  - `config:set-storage-path` grava o caminho escolhido em `config.json` sem testar escrita e chama `restartGodsendIfRunning()`.
  - `ensureDirectory` engole a falha do `mkdirSync` e só escreve `RUNTIME ensureDirectory failed` no log local.
  - O `spawn` sai então com uma pasta de trabalho que não existe, e o erro vai só para a tela.
- **Configuração por pasta do `.exe`:** no portátil, `userData` é `<pasta do .exe>/godsend-data` (`appDataPath.ts::getDefaultAppDataDir`). Um `.exe` baixado em outra pasta começa com `config.json` novo, sem a `storagePath` antiga. Isso explica por que baixar de novo resolveu, **se** o novo download caiu numa pasta diferente (não conferido).

## Causa raiz

**Provado (código + reprodução):** o Companion aceita e usa uma pasta de armazenamento sem conferir se ela existe e se dá para gravar nela. Quando a pasta falta, o backend não sobe, a mensagem aponta para o executável e nada vai para a telemetria.

**Não provado (falta o log do cliente):** por que a pasta faltou na máquina da cliente. A hipótese que casa com `[175335]` é que ela trocou a "Pasta de armazenamento local" para D: e depois para F:. D: é uma partição de 817 MB (`[80465]`, Gerenciamento de Disco, 21/08), e F: pode ser o HD externo de 465 GB, desconectado na hora do erro. Seria um volume sem permissão de gravação ou ausente. O `app.log` local (`CONFIG storagePath set to ...`, `RUNTIME ensureDirectory failed for ...`) confirma ou derruba a hipótese.

## Escopo — o que NÃO é este bug

- Não é antivírus: a cliente disse que não tinha (`[175339]`), e antivírus no `spawn` dá `UNKNOWN`/`EACCES`, que o próprio `startGodsend` já trata com outra dica.
- Não é falta de espaço no C: (14,3 GB livres, `[175345]`).
- Não é o lançador portátil apagando a pasta temporária: aí o `existsSync` falharia antes e a tela diria `Backend binary not found`.

## Tarefas propostas / Proximos passos

1. **Conferir a pasta antes de aceitar.** Em `config:set-storage-path`: criar a pasta e gravar e apagar um arquivo de teste. Se falhar, recusar com mensagem leiga ("Não consegui gravar em F:\...: escolha outra pasta") e não gravar o `config.json`. Teste unitário com uma pasta somente leitura e com uma unidade inexistente.
2. **Conferir antes de subir o backend.** Em `startGodsend`, se `writableRoot` não existir depois de `prepareWritableRuntime`, não chamar o `spawn`. A tela deve dizer qual pasta faltou e oferecer "voltar para a pasta padrão" (por exemplo, a unidade do HD externo que foi desconectado). Teste: `storagePath` numa unidade inexistente → mensagem com a pasta, sem `ENOENT` cru.
3. **Telemetria.** `reportError` no `proc.on("error")` de `startGodsend` e no `catch` do `spawn`, com o `writableRoot` mascarado e `fs.existsSync` do exe e da pasta. Hoje esse caminho não deixa rastro, e a única prova deste caso é um print.
4. Quando 1 e 2 forem implementados, rodar `node --test` da suíte de `backendLifecycle` e uma abertura real do portátil com `storagePath` apontando para um pendrive removido.

## Análise da correção (2026-12-10)

Símbolos abertos:
- `services/backendClient.ts::startGodsend` — `prepareWritableRuntime()` → testa só `existsSync(exe)` → `spawn(cwd: writableRoot)`. `proc.on("error")` escreve `[ERROR] Failed to start process` e chama `finishProcessLifecycle` (que faz `markBackendStopped`), sem `reportError`. O `catch` do `spawn` síncrono também não reporta. `startGodsendSafely` só reporta exceção lançada.
- `infrastructure/fileSystem.ts::ensureDirectory` — engole a falha do `mkdirSync` (só log local). `prepareWritableRuntime` retorna `writableRoot` mesmo se nada foi criado.
- `ipc/configHandlers.ts` `config:set-storage-path` — `writeConfig` + `restartGodsendIfRunning`, sem testar a pasta; devolve string.
- `renderer/components/SettingsPage.tsx::handleStorageBrowse` — ignora o retorno do IPC; `godsendApi` é `any` (`renderer/global.d.ts`), então mudar o formato do retorno não quebra tipo. Padrão `{ ok, error }` + linha de status já existe em `applyAppDataDir`/`appDataStatus`.
- `infrastructure/telemetry.ts::reportError` — já anexa o fim do `app.log`; dedup por `component|message`.
- Testes: `tests/unit/backendLifecycle.test.cjs` e `backendReadiness.test.cjs` mockam `fs.existsSync` devolvendo o mesmo valor para tudo, então o novo teste da pasta não quebra os atuais. Não há teste de `configHandlers`.

Decisão: quando a pasta configurada falta, **não** voltar ao padrão sozinho (o resto do app — `config:get-effective-storage-path`, Temp, Transfer — continuaria apontando para a pasta configurada e divergiria do backend). A tela diz qual pasta faltou e manda reconectar o HD/pendrive ou usar "Usar padrão" em Configurações, que já existe.

Hipótese descartada: usar `formatErrorForUser` para a mensagem da pasta — ele remove caminhos (`TECHNICAL_LEAK_PATTERN`), e aqui o caminho é justamente a informação útil.

Tasks:
- T1 `fileSystem.ts::checkWritableDirectory` (novo): cria a pasta, grava e apaga um arquivo de teste, devolve o erro ou `null`. Teste em `fileSystem.test.cjs`: pasta ok → `null`; caminho sob um arquivo → erro.
- T2 `config:set-storage-path`: testa com T1 antes de gravar; falha → `{ ok:false, error }` sem gravar `config.json`. `SettingsPage` mostra o erro abaixo do campo.
- T3 `startGodsend`: se `writableRoot` não existe após `prepareWritableRuntime`, não chama `spawn`; linha `[ERROR]` com a pasta e o que fazer; `reportError` sem caminho (só unidade e flags). Teste em `backendLifecycle.test.cjs`.
- T4 `reportError` no `proc.on("error")` e no `catch` do `spawn`, com `code` + `existsSync` do exe e da pasta (sem caminho na mensagem).

## Correção (2.12.148, 2026-12-10) — T1–T4 feitas, falta publicar e retestar

- T1 `fileSystem.ts::checkWritableDirectory`; T2 `config:set-storage-path` devolve `{ ok, path }` / `{ ok:false, error }` e não grava `config.json` na falha, `SettingsPage` mostra `storageStatus` abaixo do campo; T3 pré-checagem `fs.existsSync(writableRoot)` em `startGodsend` (mensagem `[ERROR] A pasta de armazenamento não existe...` + `reportError` `storage folder missing (drive=X:\)`); T4 `reportSpawnFailure` → `backend process error <code> (exeExists=… rootExists=…)`.
- Provas: `npm run tsc` e `npm run renderer:typecheck` limpos; `node --test tests/unit/*.test.cjs` → 534/534 (novos: `backendLifecycle.test.cjs` "pasta de armazenamento ausente…" e "erro do processo no spawn…", `fileSystem.test.cjs` "checkWritableDirectory…"). `renderer-dist` regerado.
- Não feito: abertura real do portátil com `storagePath` num pendrive removido (item 4) — fica para o reteste, junto com a publicação.
- Guia do agente de suporte (o "antivírus / espaço no C:" do #338): virou bug no digitalstoregamesproject, `docs/modules/chatbot-whatsapp/areas/prompt-kb/bugs/2026-12-10-agente-xbox360-culpa-antivirus-e-espaco-no-c-quando-o-companion-abre-mas-o-backend-nao-sobe.md` (commit `134fd7d9`), sob a moratória de prompts.

## Revisão do 224293f (2026-12-10, `code-reviewer`) e ajustes

1. **Corrigido:** o remédio que a mensagem indica não religava o backend. Com a pasta ausente não há processo, e `config:set-storage-path` só chamava `restartGodsendIfRunning()` (`if (!proc) return;`). Agora faz como `godsend:restart` em `bootstrap.ts`: `getProcess() ? restartGodsendIfRunning() : startGodsendSafely()`. Sem teste unitário, porque não há harness de `configHandlers`. Fica para o reteste: abrir o app com o pendrive ausente, clicar em "Usar padrão" e ver o backend subir.
2. **Registrado, não corrigido:** o campo `message` da telemetria não leva caminho, mas o fim do `app.log` que `reportError` anexa (`readLogTail`) leva, como em todos os outros reports. O comentário em `startGodsend` foi corrigido para dizer isso. Mascarar `Users\<nome>` em `readLogTail` é assunto separado.
3. **Corrigido:** quando a pasta ausente é a padrão (`storagePath` vazio), a mensagem manda escolher outra em "Procurar…" em vez de "Usar padrão". Teste: "pasta padrao ausente…".
4. **Corrigido:** saiu a asserção `!output.some(ENOENT)`, que passava também no código antigo. Quem prova é `spawnCalls.length === 0`.

`node --test tests/unit/*.test.cjs` → 535/535.

## Teste E2E (2026-12-10) — Electron real + backend Go real

`node src/electron-app/tests/electron/storage-folder-missing-e2e.cjs [pastaDosPrints]` (rodar com `env -u ELECTRON_RUN_AS_NODE`). Dados isolados por `PORTABLE_EXECUTABLE_DIR` numa pasta temporária, `errorReporting:false`, diálogo de pasta substituído por stub no processo main.

1. Abre com `storagePath` numa letra de unidade inexistente (`Q:\godsend-e2e\runtime`): o backend não é iniciado (`spawned pid=` ausente do log), o console mostra `[ERROR] A pasta de armazenamento não existe...` com a pasta e "Usar padrão", sem `ENOENT`/`Failed to start process`. **PASS**
2. Configurações → "Procurar…" → `Q:\outra-pasta`: aparece "Não consegui gravar na pasta Q:\outra-pasta..." abaixo do campo e o `config.json` não muda. **PASS**
3. Configurações → "Procurar…" → pasta válida: o backend parado é iniciado (`GODSEND_LISTEN_PORT=` no log), `browseGetGames` local responde `ok` e `Temp/` é criado na pasta nova. **PASS**. Prova o ajuste 1 da revisão.

Achado no E2E e corrigido: a mensagem de recusa saía branca porque `text-destructive` não está mapeado no `tailwind.config.js`. Troquei por `text-red-400`, como o resto do app. O mesmo defeito em `LibraryPage`/`BrowsePage` virou [[renderer-cor-destructive-nao-existe-no-tailwind-erros-e-avisos-saem-sem-vermelho_2026-12-10T15-07]]. Nos prints também apareceu "Versão Instalada v2.12.39", que virou [[renderer-configuracoes-mostra-versao-instalada-fixa-v2-12-39_2026-12-10T15-07]].

Não coberto: "Usar padrão", porque fora do build empacotado a pasta padrão é a raiz do repo. O handler é o mesmo do passo 3. Também não coberto: um pendrive real removido. A letra inexistente reproduz o mesmo `mkdir` com ENOENT.
