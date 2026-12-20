---
tipo: prova
demandas: [torrent-teste-stall-sem-eta-estoura-3s-no-go-test-all_2026-12-15T22-20]
depende_de: [TASK-0055, TASK-0056, TASK-0057]
integrado_em: 65895ede2c8e5b44dd2b94a363c3687b4d231702
---
# Aceitação de torrent-teste-stall-sem-eta-estoura-3s-no-go-test-all_2026-12-15T22-20

Criada pelo motor do pipeline (execução 20261218-1325) quando a última task da demanda integrou (TASK-0055, TASK-0056, TASK-0057). Roda no ramo principal, com tudo integrado: o sintoma do doc da demanda não pode reproduzir pelo caminho do usuário. O resultado vai em `evidencias/aceitacao.md` da demanda (`resultado: passou` ou `reprovou`, `base: <sha testado>`); reprovada, o motor cria a task de correção na mesma demanda.

## Resultado (2026-12-18)

Passou. Base 22baf7f9 (controle positivo): `stall took too long: 3.7161328s` com duas suites em paralelo. Ramo principal
fb42ea91: 3 rodadas de duas suites em paralelo, 6/6 `ok` no pacote `torrent`; os tres testes PASS com `por 500ms`/`por
150ms`; regressao do pacote 10/10 PASS. Detalhe em `../../evidencias/aceitacao.md`.
