---
tipo: implementacao
demandas: [renderer-csp-bloqueia-google-fonts-e-loga-erro-a-cada-abertura]
depende_de: []
integrado_em: 7f3b135eed6db803412cef014744f450d88512b7
---
# Remover o @import das Google Fonts do renderer/index.css (bloqueado pela CSP, loga erro a cada abertura)

## Objetivo

`src/electron-app/renderer/index.css:1` importa `https://fonts.googleapis.com/css2?...` (Inter, Outfit, JetBrains Mono), mas a
CSP de `src/electron-app/index.html` (`style-src 'self' 'unsafe-inline'`, `font-src 'self' data:`) bloqueia a folha desde
`d4db121` (2026-06-25). Resultado: a UI sempre renderizou no fallback (Segoe UI / sans-serif) e cada carga da janela grava
`APP_RENDERER console error ... violates the following Content Security Policy directive` no log
(`app/window.ts::watchRendererHealth`, que gasta uma das 50 vagas de `MAX_CONSOLE_ERROR_LINES`). Remover o `@import`
elimina o erro sem mudar o que o cliente ve. **Nao** mexer na CSP e **nao** empacotar fontes (decisao no doc do bug,
"Hipoteses descartadas").

## O que mudar

- `src/electron-app/renderer/index.css` — apagar a linha 1 (`@import url('https://fonts.googleapis.com/...');`). Deixar a
  pilha de `font-family` do `body` e de `.font-display` como esta (sem o import, o efeito visual e o mesmo de hoje).
- `src/electron-app/tests/unit/rendererNoRemoteCss.test.cjs` (novo, `node --test`) — le `renderer/index.css` e falha se
  houver `@import` ou `url(...)` apontando para `http://`/`https://` (a CSP do renderer so permite `'self'` para estilo e
  fonte). Comentario citando `[[renderer-csp-bloqueia-google-fonts-e-loga-erro-a-cada-abertura]]`.
- `CHANGELOG.md` — entrada em `## [Unreleased]` / `### Fixed` (fora da reserva, `merge=union`), sem subir versao.

## Validacao (modo lote)

Em `src/electron-app`: `node --test tests/unit/rendererNoRemoteCss.test.cjs` verde; com a linha 1 restaurada, vermelho
(conferir e desfazer). `npm run test:safety` sem `fail` novo. Build do helper verde; o CSS gerado em
`renderer-dist/assets/*.css` nao contem `fonts.googleapis`.

## Plano de teste (Aceitacao)

- T2: `npm start` na lane, Home carrega, navegar Catalogo/Configuracoes, sair pelo tray; nas linhas novas de
  `%APPDATA%\xbox-360-companion-electron\logs\godsend-server-<data>.log` nenhuma `console error` com `fonts.googleapis.com`.
- Controle positivo: o mesmo caminho na `cache-<sha12>` da base (`deploy --at-base`) gera a linha.
- T3: Home e titulos `.font-display` iguais na base e na lane (print); `security-smoke.cjs` verde (CSP intacta).

## Estado

Feito (commit 962acb8): linha 1 de `src/electron-app/renderer/index.css` removida; teste novo
`src/electron-app/tests/unit/rendererNoRemoteCss.test.cjs`; entrada no `CHANGELOG.md` `[Unreleased]/### Fixed`.
Falta: so o `entregar --bug TASK-0009` (rebase + build + testes do projeto).

## Validacao

- `node --test tests/unit/rendererNoRemoteCss.test.cjs` (em `src/electron-app`) -> pass 1 / fail 0. Com o `index.css`
  de HEAD~ (linha 1 restaurada) -> pass 0 / fail 1; arquivo devolvido em seguida.
- `npm run renderer:build` -> rc 0; `grep -c fonts.googleapis renderer-dist/assets/index-Dt-zyeEu.css` -> 0.
- `npm run test:safety` -> 551 testes, 550 pass, 1 fail: `verifyGoBinaries.test.cjs` "expand('windows-all')"
  (exige `dist/godsend-windows-x64.exe`, que a lane nao tem: o build Go so roda pelo helper). Sem relacao com o CSS;
  nao e fail novo do fix. Numa 1a rodada `backendHttp.test.cjs` (recusa de conexao: `HPE_INVALID_CONSTANT` em vez de
  `ECONNREFUSED`, porta local ocupada) falhou e passou na 2a: ambiental.
- `build --bug TASK-0009` do helper -> saida 1 "bug desconhecido no ledger: TASK-0009" (no modo lote o ledger so
  conhece a demanda); o build roda no `entregar`.
