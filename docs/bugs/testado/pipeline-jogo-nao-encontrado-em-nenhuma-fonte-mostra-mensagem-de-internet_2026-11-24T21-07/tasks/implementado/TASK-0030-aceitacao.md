---
tipo: prova
demandas: [pipeline-jogo-nao-encontrado-em-nenhuma-fonte-mostra-mensagem-de-internet_2026-11-24T21-07]
depende_de: [TASK-0024, TASK-0025]
integrado_em: 525a320eec76f4aec2a0d1f82ed81d2306bb1724
---
# Aceitação de pipeline-jogo-nao-encontrado-em-nenhuma-fonte-mostra-mensagem-de-internet_2026-11-24T21-07

Criada pelo motor do pipeline (execução 20261214-1244) quando a última task da demanda integrou (TASK-0024, TASK-0025). Roda no ramo principal, com tudo integrado: o sintoma do doc da demanda não pode reproduzir pelo caminho do usuário. O resultado vai em `evidencias/aceitacao.md` da demanda (`resultado: passou` ou `reprovou`, `base: <sha testado>`); reprovada, o motor cria a task de correção na mesma demanda.

## Resultado

Passou (base `06e6c4f4`): na base `3f8c9e0e` a Fila mostra a mensagem de internet/VPN/antivírus para um título que nenhuma
fonte tem; no ramo principal mostra "Este jogo não foi encontrado em nenhuma das fontes de download agora...", com o erro do IA
ainda no `FALLBACK FAILED`. Regressão: download real (Cyberball 2072) Pronto, `go test ./...` rc 0, `test:safety` 557/0.
Detalhe em `../../evidencias/aceitacao.md`.

## Observacoes

- O `build` do helper neste projeto roda `build:server` + `tsc` + `renderer:typecheck`, mas não o `vite build`: a lane fica sem
  `src/electron-app/renderer-dist/` e o Electron abre com `ERR_FILE_NOT_FOUND` até rodar `renderer:build` (o `npm start` do
  manual faz isso; quem lança o `main.js` direto pelo Playwright precisa rodar antes).
