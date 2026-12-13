---
tipo: prova
demandas: [renderer-csp-bloqueia-google-fonts-e-loga-erro-a-cada-abertura]
depende_de: [TASK-0009]
integrado_em: 6f22131a4d980d3a6c750166d88484c131ae299f
---
# Aceitação de renderer-csp-bloqueia-google-fonts-e-loga-erro-a-cada-abertura

Criada pelo motor do pipeline (execução 20261212-2225) quando a última task da demanda integrou (TASK-0009). Roda no ramo principal, com tudo integrado: o sintoma do doc da demanda não pode reproduzir pelo caminho do usuário. O resultado vai em `evidencias/aceitacao.md` da demanda (`resultado: passou` ou `reprovou`, `base: <sha testado>`); reprovada, o motor cria a task de correção na mesma demanda.

## Resultado

Passou (base 1bccefc). Controle positivo na `cache-0293cc84f83a`: 2 linhas `console error ... fonts.googleapis.com ...
Content Security Policy` (uma por carga). Lane: 0 linhas no mesmo caminho; fonte efetiva e prints iguais; `test:safety`
552/0, `security-smoke` verde. Detalhe em `../../evidencias/aceitacao.md`.

## Observacoes

- Intermitente, anterior a esta demanda (log de 2026-10-12 ja tem): na 1a carga do renderer, `console error
  sandboxed_renderer.bundle.js script failed to run` + `Cannot destructure property 'preloadScripts' of
  'binding.startupData' as it is null`. Visto aqui so sob Playwright `_electron.launch` (base pid 58364, lane pid 43336);
  a UI carregou normalmente depois. Sem cenario de usuario comprovado.
- Lancar o Playwright com `args: [main.js]` faz o Electron usar o userData `%APPDATA%\Electron` (nome padrao) e o log vai
  para la; `args: [<pasta do app>]` (igual ao `electron .` do `npm start`) usa `xbox-360-companion-electron`.
