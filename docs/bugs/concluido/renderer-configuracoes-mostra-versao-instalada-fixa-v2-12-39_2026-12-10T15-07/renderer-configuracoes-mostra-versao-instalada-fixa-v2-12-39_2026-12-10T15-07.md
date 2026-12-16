---
fecha_por: prova
tasks: [TASK-0003, TASK-0004, TASK-0005]
versao_minima: 2.12.151
---
# Bug: Configurações mostra "Versão Instalada v2.12.39" em qualquer versão: o número está escrito fixo no código desde agosto

Prioridade: P3 — cosmético na tela, mas engana quem diagnostica (cliente e agente de suporte)

- **Detectado em:** 2026-12-10 15:07 UTC (prints do E2E da pasta de armazenamento, rodando o código 2.12.148)
- **Origem:** `src/electron-app/renderer/components/SettingsPage.tsx:791` (bloco "Atualizações do Aplicativo")
- **Errors (serviço):** N/A
- **Classe:** ux
- **Versões:** todas desde 2026-08-18 (`git log -S'v2.12.39' -- SettingsPage.tsx` → `978e128`, mensagem `*`). Continua no código atual (2.12.148).
- **Reincidência:** primeira vez

## Sintoma

Configurações → "Atualizações do Aplicativo" → "Versão Instalada" mostra **v2.12.39**, seja qual for a versão rodando. No print do E2E, com o código 2.12.148, aparece `v2.12.39`.

## Causa raiz

- `SettingsPage.tsx:789-792` renderiza o literal `v2.12.39`, sem ler a versão de lugar nenhum.
- O número não está na lista de versões a atualizar a cada release (`package.json`, `src/electron-app/package.json`, `src/server/main.go`, `aurora-scripts/main.lua`). Por isso parou em 2.12.39.
- O renderer não tem API para ler a versão: `preload.ts` não expõe `app.getVersion()`. A versão real só chega ao renderer em `checkForUpdates()` → `res.currentVersion` (`services/autoUpdateService.ts:174`, `app.getVersion()`), usado na mensagem "Você já está na versão mais recente (v…)" de `SettingsPage.tsx:252`.
- Restos do mesmo número como fallback: `SettingsPage.tsx:252` (`res.currentVersion || "2.12.39"`) e `autoUpdateService.ts:174` (`app.getVersion() || "2.12.39"`).

## Impacto

- Um cliente que lê a versão nessa tela para o suporte informa 2.12.39. O agente pode concluir que ele está desatualizado e mandar baixar de novo, ou descartar um bug que "já foi corrigido".
- `docs/ATUALIZACAO-AUTOMATICA.md:58` descreve essa seção como "exibição da versão instalada", e a documentação acredita no número.
- Não verifiquei se alguma conversa de suporte já foi enganada por ele. Busca sugerida: mensagens de cliente com "2.12.39" depois de 2026-09.

## Como reproduzir

Abrir o app de qualquer versão ≥ 2.12.40 → Configurações → ver "Versão Instalada v2.12.39". Ou `grep -n "v2.12.39" src/electron-app/renderer/components/SettingsPage.tsx`.

## Hipóteses descartadas

- **Efeito de rodar fora do instalador (dev):** descartado. É um literal no JSX, e o build empacotado mostra o mesmo texto.

## Tarefas propostas

1. Expor a versão ao renderer: canal `app:get-version` → `app.getVersion()` (registrar em `app/bootstrap.ts::registerIpcHandlers`, junto dos `godsend:*`) e `getAppVersion` em `preload.ts`. Atualizar `docs/api-reference.md` / `AGENTS.md` conforme `docs/agents/skills/doc-sync.md`, porque é canal IPC novo.
2. `SettingsPage.tsx`: estado `appVersion` carregado no mesmo `useEffect` que carrega os caminhos (perto da linha 158), renderizado em `:791`. Na linha 252, trocar o fallback `"2.12.39"` por esse estado.
3. `autoUpdateService.ts:174`: remover o fallback `|| "2.12.39"`, porque `app.getVersion()` sempre devolve a versão do `package.json`. Se o fallback ficar, usar algo que não pareça versão real.
4. Teste: smoke Electron (como `tests/electron/storage-folder-missing-e2e.cjs`) que abre Configurações e confere que o texto da versão é igual ao `version` de `src/electron-app/package.json`.

## Planejamento (pipeline 20261211-1319, 2026-12-11)

**Veredito:** corrigir — 2 tasks `implementacao`: `versao-instalada-real-nas-configuracoes` (canal IPC + Configurações) e `remover-fallback-de-versao-do-autoupdateservice` (ampliado para incluir o fallback `"2.12.39"` do processo principal).
**Complexidade:** media — canal IPC novo (`ipc/updateHandlers.ts` + `preload.ts`) e tela React com estado novo (critério de `docs/bugs/aberto/README.md`).
**Severidade:** baixo — cosmético, sem perda de função; engana o diagnóstico do suporte, mas não trava fluxo nenhum.
**Arquivos a alterar (reserva, por task no JSON):**
- `src/electron-app/ipc/updateHandlers.ts` — canal `update:get-current-version` → `{ ok: true, version: app.getVersion() }`
- `src/electron-app/preload.ts` — `getAppVersion: () => ipcRenderer.invoke("update:get-current-version")`
- `src/electron-app/renderer/components/SettingsPage.tsx` — estado `appVersion`; `:791` e `:252` usam o estado
- `src/electron-app/tests/unit/updateHandlers.test.cjs` (novo) — teste do canal e guarda contra versão literal
- `AGENTS.md` (lista de canais em `autoUpdateService.ts`, linha 81) e `docs/ATUALIZACAO-AUTOMATICA.md:55` — doc-sync do canal novo
- `src/electron-app/renderer-dist/index.html` + `assets/index-*.js`/`.css` — o `renderer-dist` é **rastreado** (`git ls-files src/electron-app/renderer-dist` → 7 arquivos; o manual diz gitignored, mas não é: os fixes de renderer o regeneram e commitam, ex. `3570766`, `f5b17d3`)
- `src/electron-app/services/autoUpdateService.ts` — task de ampliação: tirar `|| "2.12.39"` das linhas 131, 174 e 337

### Causa raiz (símbolos abertos)
- `renderer/components/SettingsPage.tsx` (JSX da seção "Atualizações do Aplicativo", `:789-792`) — renderiza o literal `v2.12.39`; nada lê versão.
- `SettingsPage.tsx::handleCheckUpdates` (`:236-259`) — no "já está na mais recente" usa `res.currentVersion || "2.12.39"`; em erro mostra `formatErrorForUser` (não toca a versão).
- `SettingsPage.tsx` `useEffect` de carga (`:156-200`, função `load`) — cadeia de `await` sequenciais sem `try`: se um `get*` lançar, os seguintes não rodam. Por isso a versão deve ser carregada **num `useEffect` próprio**, não no fim dessa cadeia.
- `preload.ts` (`exposeInMainWorld("godsendApi", …)`, bloco "Auto Update API" `:218-232`) — não expõe versão. `renderer/global.d.ts` tipa `godsendApi: any`: nenhuma tipagem a mudar.
- `ipc/updateHandlers.ts::register` — canais `update:*`; importa só `IpcMain, shell` de `electron`. Registrado em `app/bootstrap.ts:156` (`updateHandlers.register(ipcMain)`): call-site provado.
- `services/autoUpdateService.ts::checkForUpdates` (`:173-174`) — `app.getVersion() || "2.12.39"`; `fetchJson` (`:131`) e o download (`:337`) usam o mesmo fallback no `User-Agent`. `app.getVersion()` devolve o `version` do `package.json` do app (em dev, `electron .` sobre `src/electron-app`), nunca vazio.
- `renderer/components/HomePage.tsx:405` — mesma mensagem, mas sem fallback (omite o número se vier vazio): não é variante, já está certo.
- `infrastructure/serverLog.ts::getAppVersion` — lê o `package.json` do disco (devolve `"?"` em erro); é do processo principal (logs/telemetria), não do renderer. Não usado pelo fix: `app.getVersion()` é a mesma fonte que o atualizador compara.

### Provas (comando literal -> resultado)
- `Grep "2\.12\.39|getVersion|currentVersion" src/electron-app` (sem node_modules) → literal só em `SettingsPage.tsx:252`, `:791` e `autoUpdateService.ts:131,174,337` (+ testes de semver em `autoUpdate.test.cjs`, legítimos).
- `grep -n '"version"' package.json src/electron-app/package.json` → `2.12.149` nos dois (a tela mostra 2.12.39).
- `git ls-files src/electron-app/renderer-dist` → 7 arquivos rastreados.
- `grep -rln "exposeInMainWorld\|setAutoCheckUpdates" src/electron-app/tests` → nenhum teste fixa a superfície do preload (o canal novo não quebra teste existente).
- `docs/agents/skills/doc-sync.md:15` → canal IPC exposto no preload atualiza a lista "IPC handlers" do `AGENTS.md`.

### Hipóteses descartadas (e por quê)
- **Constante de build no Vite (`define: __APP_VERSION__` lida do `package.json`)**: dispensaria IPC, mas o `renderer-dist` é commitado e pode ficar de uma versão anterior ao bump do `chore(release)` (o dono sobe a versão nos 4 arquivos sem rebuildar o renderer) — voltaria a mostrar número velho. `app.getVersion()` é a mesma fonte do atualizador e não envelhece.
- **Acrescentar `version` na resposta de `update:get-auto-check`** (sem canal novo): mistura semânticas, e a chamada fica no fim da cadeia frágil do `load()`.
- **Usar `serverLog.ts::getAppVersion` via IPC**: lê arquivo e devolve `"?"` em erro; `app.getVersion()` é mais simples e é o que o update compara.
- **Efeito de dev**: já descartado no doc (literal no JSX).

### Tarefas
- [ ] `versao-instalada-real-nas-configuracoes` (implementacao) — `ipc/updateHandlers.ts::register` + `preload.ts` + `SettingsPage.tsx` + doc-sync + `renderer-dist` — teste `tests/unit/updateHandlers.test.cjs` (canal devolve `app.getVersion()` mockado; `SettingsPage.tsx` sem `2.12.\d+` literal).
- [ ] `remover-fallback-de-versao-do-autoupdateservice` (implementacao) — ampliado para incluir o fallback `|| "2.12.39"` do `autoUpdateService.ts` (`checkForUpdates`, `User-Agent` de `fetchJson` e do download) — mesmo número fixo, outro processo; prova: grep zero + `node --test tests/unit/autoUpdate.test.cjs` verde.

### Plano de teste
- **Offline:** `node --test src/electron-app/tests/unit/*.test.cjs` (o novo `updateHandlers.test.cjs` vermelho sem o canal / com o literal de volta); build do helper (`tsc` + `renderer:typecheck`).
- **T2 reprodução como o usuário (Aceitação):** app da lane em modo dev → Configurações → "Atualizações do Aplicativo" → texto sob "Versão Instalada". Sinal: deve ser `v` + `version` de `src/electron-app/package.json`. Depois "Verificar atualizações": mensagem "Você já está na versão mais recente (v<real>)" ou "Nova versão…" ou erro de rede — nunca `2.12.39`.
- **Controle positivo:** na base sem o fix, a tela mostra `v2.12.39` com o `package.json` em 2.12.149.
- **T3 regressão:** Home → "Verificar atualizações" continua igual; modal de atualização (`AppUpdateModal`, `currentVersion`) inalterado; demais campos de Configurações carregam (o `useEffect` novo não interfere no `load()`); `test:safety` e `go test` sem fail novo.

### Sessões seguintes
- dev (task 1): effort medium, ultrathink não — canal IPC trivial e estado React, mas três camadas + doc-sync + rebuild do `renderer-dist`.
- dev (task 2): effort low, ultrathink não — remoção mecânica de três fallbacks.
- teste: modo lote (Aceitação única pelo roteiro E2E).

## Roteiro E2E

App da lane em modo dev (`npm start`, ou Playwright `_electron.launch` sobre o `main.js` da lane, com `autoCheckUpdates: false` na config para o modal nao abrir sozinho), backend `godsend-windows-x64` com `Path` na lane. Prints so da janela (`page.screenshot`). Versao esperada: `version` de `src/electron-app/package.json` da lane (hoje 2.12.149).

**1. Caminho do usuario (T2).** Barra lateral -> "Configuracoes" -> secao "Atualizacoes do Aplicativo" -> texto sob "Versao Instalada".
- **Controle positivo (base, sem o fix):** o texto e `v2.12.39` com o `package.json` em 2.12.149 (print).
- **Com o fix:** o texto e exatamente `v<version do package.json>` (print + leitura do texto pelo seletor do span `font-mono` irmao de "Versao Instalada"). Sem `2.12.39` em nenhum ponto da pagina (`page.content()`).

**2. Verificar atualizacoes.** Na mesma secao, botao "Verificar atualizacoes". Sinal: a mensagem de status e "Voce ja esta na versao mais recente (v<versao real>).", ou "Nova versao v<X> disponivel!" (manifesto remoto mais novo: aceitavel), ou erro de rede em portugues simples. Em nenhum caso `2.12.39`. Complemento: `window.godsendApi.getAppVersion()` no `page.evaluate` devolve `{ ok: true, version: "<versao real>" }`.

**3. Regressao direcionada (T3).** Os outros campos de Configuracoes carregam como antes (pasta de armazenamento, porta, caixa "Verificar atualizacoes automaticamente" refletindo a config); Home -> "Verificar atualizacoes" continua mostrando a mensagem; se o manifesto oferecer versao nova, o modal de atualizacao mostra `v<versao real>` como atual. `npm --prefix src/electron-app run test:safety` sem `fail` novo; `go test -count=1 ./...` em `src/server` rc 0; logs do app dev (`%APPDATA%\xbox-360-companion-electron\logs\`) sem erro novo de `update:`.

## Concluída pela prova em 2026-12-16

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.151 (tag `publicado/2.12.151`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Sem `casador`: nada a reabre sozinha; um erro novo vira bug novo na triagem.
