---
tipo: implementacao
demandas: [renderer-configuracoes-mostra-versao-instalada-fixa-v2-12-39_2026-12-10T15-07]
depende_de: []
integrado_em: 644c3963cf00f1485f6a227f97036dbc4783e98c
---
# Configurações mostra a versão real do app (canal IPC update:get-current-version)

## Objetivo

Configurações → "Atualizações do Aplicativo" → "Versão Instalada" mostra `v2.12.39` em qualquer versão: é literal no
JSX. Passar a mostrar `app.getVersion()` (o `version` de `src/electron-app/package.json`), a mesma fonte que o
atualizador compara. Doc do bug: a demanda (seção "Planejamento" tem os símbolos abertos e as hipóteses descartadas).

## O que mudar

1. `src/electron-app/ipc/updateHandlers.ts::register` — novo canal
   `ipcMain.handle("update:get-current-version", async () => ({ ok: true, version: app.getVersion() }))`.
   Acrescentar `app` ao `import { IpcMain, shell } from "electron"`.
2. `src/electron-app/preload.ts`, bloco "Auto Update API" — `getAppVersion: () => ipcRenderer.invoke("update:get-current-version")`.
   (`renderer/global.d.ts` tipa `godsendApi: any`: nada a mudar lá.)
3. `src/electron-app/renderer/components/SettingsPage.tsx`:
   - estado `const [appVersion, setAppVersion] = useState("")`;
   - carregar num **`useEffect` próprio** (não no fim do `load()` de `:156`: aquela cadeia de `await` não tem `try` e
     um `get*` que lance pularia a versão): `window.godsendApi.getAppVersion().then(r => setAppVersion(r?.version || "")).catch(() => {})`;
   - `:791`: `{appVersion ? `v${appVersion}` : "—"}` no lugar de `v2.12.39`;
   - `handleCheckUpdates` (`:252`): `const v = res.currentVersion || appVersion;` e a mensagem
     `Você já está na versão mais recente${v ? ` (v${v})` : ""}.` (como `HomePage.tsx:405`). Nenhum número fixo.
4. doc-sync (`docs/agents/skills/doc-sync.md:15`, canal IPC novo): `AGENTS.md:81` (lista "Canais:" do
   `autoUpdateService.ts`: acrescentar `update:get-current-version`) e `docs/ATUALIZACAO-AUTOMATICA.md:55`.
5. `renderer-dist` é rastreado no git: regenerar (`npx vite build` em `src/electron-app`, ou `npm --prefix
   src/electron-app run renderer:build`) e commitar o `index.html` e os assets com hash novo (remover os antigos que o
   build trocou).
6. `CHANGELOG.md` `[Unreleased]` → `### Fixed` (sem bump de versão; manual do projeto). Comentário no código cita
   `[[renderer-configuracoes-mostra-versao-instalada-fixa-v2-12-39_2026-12-10T15-07]]`.

## Teste que prova

Novo `src/electron-app/tests/unit/updateHandlers.test.cjs`, no padrão de `tests/unit/toolsHandlers.test.cjs`
(`new Module` + `require` com mocks; `electron` mockado com `app: { getVersion: () => "9.8.7" }, shell: {}`;
mocks de `../services/autoUpdateService`, `../services/settingsService`, `../app/window`,
`../infrastructure/serverLog`, `../infrastructure/userFriendlyError` conforme o `require` real do arquivo):
- `update:get-current-version` devolve `{ ok: true, version: "9.8.7" }` (vermelho sem o canal);
- guarda: o fonte de `renderer/components/SettingsPage.tsx` não casa `/2\.12\.\d+/` (vermelho com o literal de volta).

## Plano de teste da task (modo lote: o dev valida)

- `node --test src/electron-app/tests/unit/updateHandlers.test.cjs` verde; vermelho ao recolocar `v2.12.39` no JSX.
- `node --test src/electron-app/tests/unit/*.test.cjs` sem fail novo.
- `renderer-dist` regenerado: `grep -c "update:get-current-version" src/electron-app/preload.ts` = 1 e o JS novo do
  `renderer-dist/assets/` contém `getAppVersion` e não contém `v2.12.39`.
- Build do helper verde (`tsc` + `renderer:typecheck`).
- E2E fica para a Aceitação (roteiro na demanda).

## Correção (pipeline 20261211-1319, rodada 1)

- `ipc/updateHandlers.ts::register` — canal `update:get-current-version` → `{ ok: true, version: app.getVersion() }`; `app` entrou no import de `electron`.
- `preload.ts` (bloco "Auto Update API") — `getAppVersion: () => ipcRenderer.invoke("update:get-current-version")`.
- `renderer/components/SettingsPage.tsx` — estado `appVersion`; carregado num trecho próprio do `useEffect` de montagem, logo depois de `load()` (fora da cadeia de `await` sem `try`), com `.catch(() => {})`; o span de "Versão Instalada" mostra `v<appVersion>` ou `—`; `handleCheckUpdates` usa `res.currentVersion || appVersion` e omite o número se vier vazio (como `HomePage.tsx:405`).
- doc-sync: `AGENTS.md` (lista "Canais:" do `autoUpdateService.ts`) e `docs/ATUALIZACAO-AUTOMATICA.md` (tabela de componentes).
- `renderer-dist`: `npx vite build` em `src/electron-app` → `index-DTQGbtLd.js` trocado por `index-CCDh6z9S.js` (o CSS `index-D0O6kZ2u.css` não mudou). A reserva do planning previa outros hashes (`index-CWEObMCA.js`, `index-DstcGREg.css`); os reais foram reservados com `claim` (rc 0).
- `CHANGELOG.md` `[Unreleased]` → `### Fixed`, sem bump.
- Ajuste ao plano: nenhum.

## Validação

- `python <helper> build --bug TASK-0003` → rc 0 (`build:server` + `tsc` + `renderer:typecheck`).
- `node --test src/electron-app/tests/unit/updateHandlers.test.cjs` → 2 pass / 0 fail.
  - Vermelho 1: `v2.12.39` de volta no JSX (sed, depois restaurado) → `✖ SettingsPage.tsx nao escreve numero de versao fixo`, 1 pass / 1 fail.
  - Vermelho 2: canal renomeado no `ipc/updateHandlers.js` compilado (depois restaurado) → `✖ update:get-current-version devolve a versao de app.getVersion()`, 1 pass / 1 fail.
- `node --test src/electron-app/tests/unit/*.test.cjs` → 550 tests, 550 pass, 0 fail (base 548 + 2 novos).
- `grep -c "update:get-current-version" src/electron-app/preload.ts` → 1; `grep -c getAppVersion renderer-dist/assets/index-CCDh6z9S.js` → 1; `grep -c "2\.12\.39"` no mesmo arquivo → 0.
- E2E fica para a Aceitação (roteiro na demanda).

## Estado

- Feito: código, teste, doc-sync, `renderer-dist`, CHANGELOG, validação individual verde.
- Falta: `entregar --bug TASK-0003`.
