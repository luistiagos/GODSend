---
tipo: prova
demandas: [electron-renderer-tela-branca-travada-na-abertura_2026-12-14T23-29]
depende_de: [TASK-0035, TASK-0036]
integrado_em: d3741d6c75ca5d8249421b61fa4c4c375ef8b1b4
---
# Aceitação de electron-renderer-tela-branca-travada-na-abertura_2026-12-14T23-29

Criada pelo motor do pipeline (execução 20261215-0214) quando a última task da demanda integrou (TASK-0035, TASK-0036). Roda no ramo principal, com tudo integrado: o sintoma do doc da demanda não pode reproduzir pelo caminho do usuário. O resultado vai em `evidencias/aceitacao.md` da demanda (`resultado: passou` ou `reprovou`, `base: <sha testado>`); reprovada, o motor cria a task de correção na mesma demanda.

## Resultado (2026-12-15)

Passou. Base testada `4bdca834`; controle positivo na base da execucao `f295f84692` reproduziu o sintoma. Detalhe em
`../../evidencias/aceitacao.md`; evidencia em `C:\projects\.pg-xbox360\evidencia\20261215-aceitacao-TASK-0041\`.

## Observacoes

- Depois de toda recarga de renderer pos-crash (a automatica e a do "Recarregar a janela") o log do app traz
  `console error ... sandboxed_renderer.bundle.js script failed to run` / `Cannot destructure property
  'preloadScripts' of 'binding.startupData' as it is null`; igual na base `f295f84692`, sem efeito visivel
  (`window.godsendApi` presente, Home funciona). Ruido no log, sem cenario de falha concreto.
- O hang monitor do Chromium nao emitiu `unresponsive` real com laco JS + `sendInputEvent` em 30 s; o E2E usou o
  evento emitido pelo processo principal (como em 2026-10-12).
