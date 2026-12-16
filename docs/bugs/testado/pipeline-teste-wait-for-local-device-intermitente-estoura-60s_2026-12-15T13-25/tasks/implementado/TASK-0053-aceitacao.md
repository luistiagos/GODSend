---
tipo: prova
demandas: [pipeline-teste-wait-for-local-device-intermitente-estoura-60s_2026-12-15T13-25]
depende_de: [TASK-0047]
integrado_em: b6a58349f834457bb194acc0666ecf652171da67
---
# Aceitação de pipeline-teste-wait-for-local-device-intermitente-estoura-60s_2026-12-15T13-25

Criada pelo motor do pipeline (execução 20261215-1901) quando a última task da demanda integrou (TASK-0047). Roda no ramo principal, com tudo integrado: o sintoma do doc da demanda não pode reproduzir pelo caminho do usuário. O resultado vai em `evidencias/aceitacao.md` da demanda (`resultado: passou` ou `reprovou`, `base: <sha testado>`); reprovada, o motor cria a task de correção na mesma demanda.

## Resultado (execucao 20261215-1901, lote 1)

**Passou** (base `97b216bf`). Controle positivo na base `d81c2234` (cache): `-count=300` -> 9 FAIL de 60 s com "nao
possui o identificador esperado" (o `-count=40` deu 40/40 PASS: intermitente). Ramo principal: `-count=50` 50/50 PASS e
`-count=300` 300/300 PASS, 0,27-0,52 s cada. T3: `test:safety` 610/0; `go test ./...` rc 1 so pelo
`TestDownloadViaTorrentStallsWhenAria2cOmitsETA`, igual na base (achado C
`torrent-teste-stall-sem-eta-estoura-3s-no-go-test-all_2026-12-15T22-20`). Detalhe em `../../evidencias/aceitacao.md`.
