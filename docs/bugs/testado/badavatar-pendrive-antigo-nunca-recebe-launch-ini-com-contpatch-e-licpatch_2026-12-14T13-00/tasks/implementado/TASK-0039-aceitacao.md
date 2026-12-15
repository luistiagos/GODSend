---
tipo: prova
demandas: [badavatar-pendrive-antigo-nunca-recebe-launch-ini-com-contpatch-e-licpatch_2026-12-14T13-00]
depende_de: [TASK-0033, TASK-0034]
integrado_em: 20d3c4b87b9ab63210e26ccadde235130eedd9d5
---
# Aceitação de badavatar-pendrive-antigo-nunca-recebe-launch-ini-com-contpatch-e-licpatch_2026-12-14T13-00

Criada pelo motor do pipeline (execução 20261215-0214) quando a última task da demanda integrou (TASK-0033, TASK-0034). Roda no ramo principal, com tudo integrado: o sintoma do doc da demanda não pode reproduzir pelo caminho do usuário. O resultado vai em `evidencias/aceitacao.md` da demanda (`resultado: passou` ou `reprovou`, `base: <sha testado>`); reprovada, o motor cria a task de correção na mesma demanda.

## Resultado (2026-12-15)

**Passou** sobre `4bdca834`. Controle positivo na base `f295f846`: pendrive rebaixado a v5 -> "desbloqueio detectado"
sem aviso (sintoma reproduziu). Ramo principal: aviso ambar + botao "Atualizar a configuracao do pendrive" -> preparo
sem formatar -> `launch.ini` com `contpatch`/`xblapatch`/`licpatch = true`, marcador v7, arquivo de jogo de teste
preservado; aviso some com v7; RGH abre o preparo em modo RGH; Xenia sem aviso; `test:safety` 601/601. Detalhe e
caminhos: `../../evidencias/aceitacao.md`.

## Observacoes

- `go test ./...` teve 1 falha intermitente e anterior (`TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice`,
  falha igual na base): achado C `pipeline-teste-wait-for-local-device-intermitente-estoura-60s_2026-12-15T13-25`.
