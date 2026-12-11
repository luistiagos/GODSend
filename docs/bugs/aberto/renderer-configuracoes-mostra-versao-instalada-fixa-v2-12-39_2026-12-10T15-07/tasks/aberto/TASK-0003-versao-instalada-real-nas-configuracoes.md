---
tipo: implementacao
demandas: [renderer-configuracoes-mostra-versao-instalada-fixa-v2-12-39_2026-12-10T15-07]
depende_de: []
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
