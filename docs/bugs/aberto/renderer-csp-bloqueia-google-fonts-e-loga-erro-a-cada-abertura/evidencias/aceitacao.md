---
resultado: passou
base: 1bccefc3a37810979ae119c0c82876a8bbed61a5
---
# Aceitacao de renderer-csp-bloqueia-google-fonts-e-loga-erro-a-cada-abertura

Lote 1 (execucao 20261212-2225). Task integrada: TASK-0009 (7f3b135eed). Evidencia completa:
`C:\projects\.pg-xbox360\evidencia\20261212-2242-aceitacao-task-0012\` (script `aceit-fonts.cjs`, `*-resultado.json`,
`*-log-novo.txt`, prints da janela pelo `page.screenshot`, `test-safety.log`, `security-smoke.log`).

Caminho (o `## Roteiro E2E`): Playwright `_electron.launch` com `args: [<src/electron-app>]` (= `electron .` do
`npm start`, depois de `renderer:build` + `tsc` naquela arvore), tamanho dos logs anotado antes; Home (tela de boas-vindas)
-> "Catalogo de Jogos" -> Configuracoes -> Inicio -> recarga da janela (2a carga do renderer) -> `app.quit()` no processo
principal (equivalente ao Quit do tray, que o Playwright nao clica). Lidas so as linhas novas de
`%APPDATA%\xbox-360-companion-electron\logs\godsend-server-2026-12-13.log` (data UTC).

## Controle positivo (base 0293cc84f8, `deploy --at-base` -> `lanes\cache-0293cc84f83a`)

- Backend em execucao: `C:\projects\.pg-xbox360\lanes\cache-0293cc84f83a\dist\godsend-windows-x64.exe` (PID 49136).
- `renderer-dist/assets/index-D0O6kZ2u.css` contem `fonts.googleapis`.
- **Sintoma presente:** 2 linhas novas no log, uma por carga da janela:
  `APP_RENDERER console error file:///.../cache-0293cc84f83a/.../renderer-dist/index.html?...:0 Loading the stylesheet
  'https://fonts.googleapis.com/css2?family=Inter...' violates the following Content Security Policy directive: "style-src
  'self' 'unsafe-inline'"` (01:47:54Z e 01:48:26Z); `page.on('console')` registrou os 2 erros; `document.styleSheets` tem
  o `@import` de `fonts.googleapis.com`. (`base-resultado.json`, `base-log-novo.txt`)

## T2 — ramo principal do lote (lane wt-2, HEAD 1bccefc + docs)

- Backend em execucao: `C:\projects\.pg-xbox360\lanes\wt-2\dist\godsend-windows-x64.exe` (PID 78648).
- `renderer-dist/assets/index-Dt-zyeEu.css`: 0 ocorrencias de `fonts.googleapis`; `document.styleSheets` sem `@import`.
- **Sintoma ausente:** o mesmo caminho (2 cargas) gerou **0** linhas `console error` com `fonts.googleapis.com`/`Content
  Security Policy` no log e 0 no `page.on('console')`. (`lote-resultado.json`, `lote-log-novo.txt`)
- **Comportamento certo presente:** Home, Catalogo (3007 titulos carregados), Configuracoes e a volta a Home renderizam
  normalmente (`lote-home.png`, `lote-catalogo.png`, `lote-configuracoes.png`, `lote-home-volta.png`).

## T3 — regressao direcionada

- Fonte efetiva igual: `getComputedStyle(document.body).fontFamily` = `Inter, -apple-system, BlinkMacSystemFont, "Segoe UI",
  Roboto, sans-serif` e `.font-display` = `Outfit, sans-serif` na base e na lane (a pilha nao mudou; nenhuma `@font-face`
  carregada em nenhuma das duas).
- Prints base x lane comparados pixel a pixel (PIL): Home, Configuracoes e a volta a Home **identicos** (0 pixel diferente).
  Catalogo difere so abaixo de y=181 porque na base a lista ainda estava "Carregando a lista de jogos..." no momento do
  print; cabecalho/navegacao (os titulos com a fonte) identicos.
- `npm --prefix src/electron-app run test:safety` na lane: rc 0, **552 tests / 552 pass / 0 fail** (inclui o novo
  `rendererNoRemoteCss.test.cjs`). (`test-safety.log`)
- `node tests/electron/security-smoke.cjs`: rc 0 (`hasApi:true`, `nodeRequireType:"undefined"`, CSP/isolamento intactos).
  (`security-smoke.log`)
- T4: as unicas linhas `console error` novas na lane foram `sandboxed_renderer.bundle.js script failed to run` /
  `Cannot destructure property 'preloadScripts' of 'binding.startupData' as it is null` (01:50:42Z), na 1a carga; a mesma
  dupla apareceu na base (1a tentativa, pid 58364, 01:43:44Z) e ja existe no log de 2026-10-12: anterior a esta demanda e
  nao atribuivel ao fix (ver `## Observacoes` da TASK-0012).
- `config.json` do userData dev: copiado antes (`config.json.bak`); so `lastUpdateCheck` mudou; devolvido ao fim.
