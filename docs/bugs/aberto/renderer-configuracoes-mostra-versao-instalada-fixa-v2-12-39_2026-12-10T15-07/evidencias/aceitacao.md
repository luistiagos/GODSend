---
resultado: passou
base: 644c3963cf00f1485f6a227f97036dbc4783e98c
---
# Aceitacao de renderer-configuracoes-mostra-versao-instalada-fixa-v2-12-39_2026-12-10T15-07

Lote 1 de Aceitacao (execucao 20261211-1319). Tasks integradas: TASK-0003 (644c3963cf), TASK-0004 (e3f594544d,
ancestral de 644c396). Roteiro: `## Roteiro E2E` da demanda.

Evidencia: `C:\projects\.pg-xbox360\evidencia\20261211-1348-versao-instalada\` (spec Playwright
`aceitacao-versao-e2e.cjs`; por execucao: `resultado.json`, prints `page.screenshot` so da janela, `logs/`).

## Como o app rodou

- O projeto nao tem `deploy`: `deploy --at-base --bug TASK-0005` saiu com `ERRO: este projeto nao tem deploy no
  projeto.json` (rc 2), como o manual preve. Rodei o app pelo caminho do manual (Playwright `_electron.launch`):
  - **Base 4b0b93109b (controle positivo):** `git archive 4b0b931 src/electron-app` extraido em
    `C:\projects\.pg-xbox360\ac-base` (fora da lane), `node_modules` por junction da lane e `npm run tsc` nessa copia.
    O `renderer-dist` e o commitado da base. O backend e uma copia do `dist\godsend-windows-x64.exe` da lane:
    `git diff 4b0b931 644c396 -- src/server` e vazio, entao o backend e o mesmo.
  - **Ramo principal 644c396 (lane):** o JS compilado pelo build do helper (`ipc/updateHandlers.js` tem
    `update:get-current-version`; `services/autoUpdateService.js` tem 0 ocorrencias de `2.12.39`) e o `renderer-dist`
    commitado (`git status` limpo). `git diff 644c396 HEAD -- src` e vazio.
- Isolamento: modo portatil (`PORTABLE_EXECUTABLE_DIR`) com `userData` na pasta da evidencia, sem tocar em
  `%APPDATA%\xbox-360-companion-electron`. `config.json` com `autoCheckUpdates: false` e porta livre.
- Binario em execucao, conferido em cada rodada (`resultado.json`, campo `backendProcs`): banner
  `Xbox 360 Companion Backend Server` no console. Caminho na base: `...\ac-base\dist\godsend-windows-x64.exe`; no
  ramo principal: `C:\projects\.pg-xbox360\lanes\wt-1\dist\godsend-windows-x64.exe`.
- `version` de `src/electron-app/package.json`: `2.12.149`, igual na base e na lane.

## 1. Caminho do usuario (T2): Configuracoes -> "Atualizacoes do Aplicativo" -> "Versao Instalada"

Modo simplificado (padrao do cliente): Home -> "Abrir catalogo de jogos" -> "Configuracoes". Modo avancado: botao
"Configuracoes" da barra superior.

| Rodada | Texto do span `font-mono` irmao de "Versao Instalada" | `2.12.39` em `page.content()` | Print |
|---|---|---|---|
| base (simples) | **`v2.12.39`** (sintoma presente) | sim | `base\1-configuracoes-versao-instalada.png` |
| base (avancado) | **`v2.12.39`** | sim | `base-avancado\1-...png` |
| base-r2 e base-r3 (simples) | `v2.12.39` | sim | `base-r2\`, `base-r3\` |
| main (simples) | **`v2.12.149`** | nao | `main\1-configuracoes-versao-instalada.png` |
| main (avancado) | **`v2.12.149`** | nao | `main-avancado\1-...png` |
| main-r2 e main-r3 (simples) | `v2.12.149` | nao | `main-r2\`, `main-r3\` |

- **Controle positivo:** reproduziu. A base mostra `v2.12.39` com o `package.json` em 2.12.149.
- **Com o fix:** a tela mostra exatamente `v` + `version` do `package.json` e nao ha `2.12.39` em lugar nenhum da
  pagina, nem antes nem depois de "Verificar atualizacoes".

## 2. Verificar atualizacoes

- Configuracoes -> "Verificar atualizacoes": a mensagem e `Você já está na versão mais recente (v2.12.149).` na base e
  no main, nos dois modos (print `main\2-configuracoes-verificar-atualizacoes.png`). O modal nao abriu, porque o
  manifesto nao oferece versao mais nova. Em nenhum caso aparece `2.12.39`.
- `window.godsendApi.getAppVersion()`:
  - main: `{ "ok": true, "version": "2.12.149" }`;
  - base: a funcao nao existe, como esperado antes de TASK-0003.

## 3. Regressao direcionada (T3/T4)

- Home (modo simplificado) -> aviso "Verificação automática de atualizações desativada" -> "Verificar agora":
  `Você já está na versão mais recente (v2.12.149).`, igual na base e no main (print `main\0-home-verificar-agora.png`).
  O resultado vem de `res.currentVersion` do `autoUpdateService` sem o fallback (TASK-0004).
- Os demais campos de Configuracoes carregam (modo avancado, main): a pasta de armazenamento e a configurada, a porta
  e a do `config.json` e a caixa "Verificar atualizacoes automaticamente" esta desmarcada (`aria-checked=false`),
  refletindo `autoCheckUpdates: false`. Mesmos valores na base.
- `npm --prefix src/electron-app run test:safety` na lane: 550 tests, 550 pass, 0 fail, rc 0
  (`t3-test-safety.log`; a linha de base da execucao era 548, mais 2 testes novos da TASK-0003).
- `go test -count=1 ./...` em `src/server`: 12 pacotes `ok`, nenhum `FAIL`, rc 0 (`t3-go-test.log`).
- Logs do app dev (`<rodada>\logs\`): nenhuma linha de erro de `update:` em nenhuma rodada.
  - O unico `console error` comum a base e main e o CSP bloqueando o Google Fonts, que ja existia antes.
  - Numa das 5 rodadas do main (`main`, a primeira no modo simples) apareceu um erro de bootstrap do Electron,
    `sandboxed_renderer.bundle.js ... Cannot destructure property 'preloadScripts' of 'binding.startupData' as it is null`,
    antes da pagina carregar. Ele nao se repetiu em `main-r2`/`main-r3`/`main-avancado`, e o preload funcionou na
    mesma rodada (`getAppVersion` respondeu). Nao e atribuivel ao fix: ver `## Observacoes` da task.

## Veredito

O sintoma nao reproduz no ramo principal pelo caminho do usuario, e o controle positivo o reproduz na base. A versao
mostrada e a real, a verificacao de atualizacoes continua respondendo e nao ha regressao nos testes nem erro novo nos
logs. **passou.**
