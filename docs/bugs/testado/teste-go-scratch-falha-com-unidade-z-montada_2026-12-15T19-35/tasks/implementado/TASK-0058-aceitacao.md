---
tipo: prova
demandas: [teste-go-scratch-falha-com-unidade-z-montada_2026-12-15T19-35]
depende_de: [TASK-0054]
integrado_em: 8fd12cd7fe69802c0a390686c0f018619551a04d
---
# Aceitação de teste-go-scratch-falha-com-unidade-z-montada_2026-12-15T19-35

Criada pelo motor do pipeline (execução 20261218-1325) quando a última task da demanda integrou (TASK-0054). Roda no ramo principal, com tudo integrado: o sintoma do doc da demanda não pode reproduzir pelo caminho do usuário. O resultado vai em `evidencias/aceitacao.md` da demanda (`resultado: passou` ou `reprovou`, `base: <sha testado>`); reprovada, o motor cria a task de correção na mesma demanda.

## Resultado (2026-12-18): passou

Base `fb42ea91`. Controle positivo (base 22baf7f9ef + `subst Z:`): 3 `--- FAIL` com as mensagens do doc e 2 pastas
`godsend-temp-unmounted*` criadas na Z:. Ramo principal com a Z: montada: 4 PASS, nada criado na Z:; `go test ./...`
rc 0 com e sem Z:; `test:safety` 620/0. Detalhe em `../../evidencias/aceitacao.md`.
