---
fecha_por: prova
tasks: [TASK-0009, TASK-0012]
versao_minima: 2.12.151
---
# A CSP do renderer bloqueia o @import das Google Fonts: Inter/Outfit/JetBrains Mono nunca carregam e cada abertura loga erro de console

- **Origem:** achado lateral do pipeline em TASK-0006 (execução 20261211-1319)

Cenario: abrir o app (modo dev da lane, commit 644c396; o mesmo vale na base 4b0b931). `renderer/index.css:1` faz
`@import url('https://fonts.googleapis.com/css2?family=Inter...&family=Outfit...&family=JetBrains+Mono...')`, mas a CSP do
`renderer-dist/index.html` e `style-src 'self' 'unsafe-inline'` (sem `https://fonts.googleapis.com`; `font-src 'self' data:`
tambem nao libera `fonts.gstatic.com`). Esperado: a UI com as fontes declaradas. Observado: o Chromium bloqueia a folha e a
UI cai na fonte de fallback; o log `%APPDATA%\xbox-360-companion-electron\logs\godsend-server-2026-12-11.log` tem a cada
carga `APP_RENDERER console error ... Loading the stylesheet 'https://fonts.googleapis.com/css2?...' violates the following
Content Security Policy directive: "style-src 'self' 'unsafe-inline'"` (17:07:11Z, 17:07:19Z, 17:11:18Z, 17:11:43Z...).
O ruido tambem aparece em todo teste E2E que filtra erro de console.
Evidencia: C:\projects\.pg-xbox360\evidencia\20261211-1406-aceitacao-cor-destructive\resultado.json (`consoleErr`).
Provavel origem: a CSP entrou em `d4db121` (fundacao de seguranca) depois do @import (`3e5d59d`). Conserto a decidir:
empacotar as fontes localmente (sem rede, coerente com a CSP) ou remover o @import; afrouxar a CSP e a opcao menos segura.

Por que nao aqui: e anterior a esta demanda (a CSP e o index.css:1 sao iguais na base 4b0b931 e no lote 644c396) e nao
envolve o mapeamento de cores do Tailwind; a Aceitacao nao corrige codigo.

## Planejamento (pipeline 20261212-2225, 2026-12-12)

**Veredito:** corrigir — 1 task `implementacao` (`remover-import-google-fonts`): apagar o `@import` remoto da linha 1 de
`renderer/index.css`, mantendo a CSP como esta.
**Complexidade:** baixa — uma linha de CSS do `renderer/` mais um teste de unidade (criterio de `docs/bugs/aberto/README.md`).
**Severidade:** baixo — cosmetico/ruido: a UI funciona (no fallback, como sempre esteve desde 2026-06-25); o dano e a linha
de erro a cada carga, que gasta uma das 50 vagas de `MAX_CONSOLE_ERROR_LINES` por janela e suja todo E2E que filtra erro de
console.
**Arquivos a alterar (reserva da onda):**
- `src/electron-app/renderer/index.css` — remove a linha 1 (`@import url('https://fonts.googleapis.com/...')`)
- `src/electron-app/tests/unit/rendererNoRemoteCss.test.cjs` — teste novo (o `index.css` nao carrega nada de `http(s)://`)

### Causa raiz (simbolos abertos)
- `src/electron-app/renderer/index.css:1` — `@import url('https://fonts.googleapis.com/css2?family=Inter...&family=Outfit...&family=JetBrains+Mono...')`.
  O Vite mantem o `@import` externo no CSS do bundle; o Chromium o resolve em tempo de carga.
- `src/electron-app/index.html:6-9` — `<meta http-equiv="Content-Security-Policy">` com `style-src 'self' 'unsafe-inline'` e
  `font-src 'self' data:`: a folha remota e as fontes de `fonts.gstatic.com` sao bloqueadas. E a unica CSP do renderer
  (grep por `Content-Security-Policy|onHeadersReceived|style-src|font-src` em `src/electron-app` fora de `node_modules`
  so acha esta).
- `src/electron-app/app/window.ts::watchRendererHealth` (linhas 129-134) — o `console-message` de nivel `error` vira
  `log("RENDERER", "console error ...")` ate `MAX_CONSOLE_ERROR_LINES = 50` por janela; **so log**, nao chama `report`
  (nao vai a telemetria: por isso o doc nao leva `casador`).
- `src/electron-app/app/window.ts` (linha 217) — empacotado e modo dev carregam `renderer-dist/index.html` por `loadFile`,
  entao a mesma CSP vale para o cliente: **nenhum usuario viu Inter/Outfit desde `d4db121` (2026-06-25)**.
- Uso das fontes: `body` (`index.css:46`) `'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif` -> hoje
  renderiza Segoe UI; `.font-display` (`index.css:55-58`) `'Outfit', sans-serif` -> hoje renderiza o sans-serif padrao;
  JetBrains Mono nao e usada (`tailwind.config.js` `fontFamily.mono` = `Consolas, Courier New, monospace`).

### Provas (comando literal -> resultado)
- `grep -rn "https\?://" src/electron-app/renderer/index.css` -> so a linha 1 (o `@import`).
- `grep -rn "fetch(... https|new WebSocket|url(https|<link|<script" src/electron-app/renderer` -> nada: nao ha outra carga
  remota bloqueada pela CSP (sem variante irma).
- `git log -1 d4db121` -> `2026-06-25 checkpoint: fundacao de seguranca...` (CSP); `git log -1 3e5d59d` -> `2026-05-26` (@import).
- `ls src/electron-app/node_modules/@fontsource` -> nao existe (empacotar exigiria dependencia nova).
- Sintoma no log do app dev (doc acima): `APP_RENDERER console error ... Loading the stylesheet 'https://fonts.googleapis.com/css2?...'
  violates the following Content Security Policy directive: "style-src 'self' 'unsafe-inline'"`.

### Hipoteses descartadas (e por que)
- **Afrouxar a CSP** (`style-src https://fonts.googleapis.com`, `font-src https://fonts.gstatic.com`): abre o renderer a rede
  externa num app que a fundacao de seguranca fechou de proposito, e o app precisaria de internet so para fonte.
- **Empacotar Inter/Outfit localmente** (`@font-face` com woff2 em `renderer/assets` ou `@fontsource/*`): muda a aparencia de
  todas as telas para o cliente (que ha 6 meses ve Segoe UI), traz arquivos binarios/dependencia nova e so o dono julga o
  visual. E decisao de design, nao conserto do erro; fica em Observacoes.
- **Trocar a pilha de `font-family`** (tirar `'Inter'`/`'Outfit'`): fora do escopo; deixa-las e inocuo (sem o `@import`, o
  navegador so as usa se estiverem instaladas no Windows, que e o mesmo comportamento de hoje).

### Tarefas
- [ ] `remover-import-google-fonts` (implementacao) — `src/electron-app/renderer/index.css` linha 1 sai; teste novo
  `tests/unit/rendererNoRemoteCss.test.cjs` falha com a linha de volta e passa sem ela.

### Plano de teste
- **Offline (sem slot):** `node --test tests/unit/rendererNoRemoteCss.test.cjs` (em `src/electron-app`) verde; o mesmo teste
  com a linha restaurada fica vermelho. `npm --prefix src/electron-app run test:safety` sem `fail` novo; `vite build`
  (via `renderer:build`/build do helper) passa e o CSS gerado em `renderer-dist/assets/*.css` nao contem `fonts.googleapis`.
- **T2 reproducao como o usuario (E2E, no slot):** estado de partida: app fechado, anotar o tamanho do log do dia
  `%APPDATA%\xbox-360-companion-electron\logs\godsend-server-<AAAA-MM-DD>.log`. Acao: `npm start` na lane (o cliente so abre
  o app), esperar a Home carregar, navegar Home -> Catalogo -> Configuracoes -> Home (cada troca nao recarrega, mas a
  abertura sim), fechar pelo Quit do tray. Sinal: nas linhas novas do log, **nenhuma** `APP_RENDERER console error` com
  `fonts.googleapis.com` / `Content Security Policy`; a Home renderiza normalmente (print da janela pelo Playwright). Com
  Playwright `_electron.launch`, complemento: `page.on('console')` sem erro de CSP e
  `getComputedStyle(document.body).fontFamily` igual ao de antes (a pilha nao muda).
- **Controle positivo:** `deploy --at-base` -> `npm start` na pasta `cache-<sha12>`: o mesmo caminho gera a linha
  `APP_RENDERER console error ... fonts.googleapis.com ... violates the following Content Security Policy directive` a cada
  carga da janela.
- **T3 regressao direcionada:** a aparencia: print da Home e de uma tela com `.font-display` (Home, titulos) na base e na
  lane devem ser iguais (a fonte efetiva ja era o fallback); `test:safety` e o `security-smoke.cjs` (CSP intacta).
### Sessoes seguintes
- dev: effort low, ultrathink nao — remocao de uma linha e um teste de leitura de arquivo.
- teste: (modo lote: validacao pelo dev; E2E na Aceitacao) effort low — sinal objetivo no log.

### Observacoes
- Se o dono quiser as fontes de design (Inter/Outfit) de volta, o caminho compativel com a CSP e empacota-las localmente
  (`@font-face` com `src: url('./assets/fonts/...woff2')`, permitido por `font-src 'self'`); e feature visual, fora deste bug.

## Roteiro E2E

**Caminho do usuario (T2):** app fechado; anotar o tamanho de `%APPDATA%\xbox-360-companion-electron\logs\godsend-server-<AAAA-MM-DD>.log`. `npm start` na lane (Playwright `_electron.launch` sobre o `main.js` da lane serve), esperar a Home carregar, ir a Catalogo e Configuracoes, voltar a Home, sair pelo Quit do tray.

**Sinal do sintoma (controle positivo, base):** `deploy --at-base` e `npm start` na `cache-<sha12>`: as linhas novas do log trazem `APP_RENDERER console error ... Loading the stylesheet 'https://fonts.googleapis.com/css2?...' violates the following Content Security Policy directive: "style-src 'self' 'unsafe-inline'"` (e o `page.on('console')` registra o erro).

**Com a correcao (lane):** o mesmo caminho nao gera nenhuma linha `console error` com `fonts.googleapis.com`/`Content Security Policy`; a Home renderiza normalmente (print da janela).

**Regressao direcionada (T3):** `getComputedStyle(document.body).fontFamily` e a fonte efetiva da Home e de um titulo `.font-display` iguais na base e na lane (prints lado a lado: a fonte ja era o fallback); `npm --prefix src/electron-app run test:safety` sem fail novo; `node tests/electron/security-smoke.cjs` verde (CSP de `index.html` intacta).

## Concluída pela prova em 2026-12-16

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.151 (tag `publicado/2.12.151`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Sem `casador`: nada a reabre sozinha; um erro novo vira bug novo na triagem.
