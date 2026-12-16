---
tipo: prova
demandas: [multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21]
depende_de: [TASK-0048, TASK-0049, TASK-0050]
integrado_em: bba6eed6dff21c437c4553f93097eecab8c50e73
---
# Aceitação de multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21

Criada pelo motor do pipeline (execução 20261215-1901) quando a última task da demanda integrou (TASK-0048, TASK-0049, TASK-0050). Roda no ramo principal, com tudo integrado: o sintoma do doc da demanda não pode reproduzir pelo caminho do usuário. O resultado vai em `evidencias/aceitacao.md` da demanda (`resultado: passou` ou `reprovou`, `base: <sha testado>`); reprovada, o motor cria a task de correção na mesma demanda.

## Resultado (2026-12-15, lote 1)

**Passou** — base testada `97b216bf`. Controle positivo na base `d81c2234`: Mass Effect 3 (Italy) = 4 jobs (`(Disco N)` +
`(Disc N)`, 2 linhas `TRIGGER MULTI-DISC` com `(Disc N)`), Oblivion France = "3 Discos" e 3 jobs (com `(Disque 2)`).
Ramo principal: ME3 Italy = 2 jobs `(Disco N)`, sem TRIGGER de `(Disc N)`; Oblivion France = "2 Discos", 2 jobs.
Regressao (GTA V World, COD AW sem numero, Alien USA disco 2 sozinho) identica a base; `go test ./...` rc 0;
`test:safety` 610/0. Detalhe em `../../evidencias/aceitacao.md`; evidencia em
`C:\projects\.pg-xbox360\evidencia\20261215-aceitacao-TASK-0052\`.

## Observacoes

- O erro `sandboxed_renderer.bundle.js ... Cannot destructure property 'preloadScripts'` (APP_RENDERER) apareceu na 1a
  abertura da lane sob Playwright; ja aparece nos logs de 2026-12-14/15, antes desta demanda, e nao voltou nas aberturas
  seguintes. Sem cenario de usuario (a UI carregou normal).
- COD Advanced Warfare (USA, Europe): a versao mostra 1 disco ("Salvar em uma pasta…") e o `(Install Disc)` so entra pela
  fila (`TRIGGER MULTI-DISC`); igual na base, fora do escopo desta demanda.
