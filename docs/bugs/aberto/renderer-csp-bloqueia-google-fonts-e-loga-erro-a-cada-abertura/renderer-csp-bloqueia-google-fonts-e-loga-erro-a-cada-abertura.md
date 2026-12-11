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
