---
tipo: prova
demandas: [pipeline-alien-isolation-disco-2-sem-conteudo-do-disco-1-pede-disco_2026-12-14T13-00]
depende_de: [TASK-0038, TASK-0044]
integrado_em: ad62f816966ac7d3123bf59a2ae313101e31cc77
---
# Aceitação de pipeline-alien-isolation-disco-2-sem-conteudo-do-disco-1-pede-disco_2026-12-14T13-00

Criada pelo motor do pipeline (execução 20261215-0214) quando a última task da demanda integrou (TASK-0038, TASK-0044). Roda no ramo principal, com tudo integrado: o sintoma do doc da demanda não pode reproduzir pelo caminho do usuário. O resultado vai em `evidencias/aceitacao.md` da demanda (`resultado: passou` ou `reprovou`, `base: <sha testado>`); reprovada, o motor cria a task de correção na mesma demanda.

## Resultado (2026-12-15)

Passou, na base `607200e4`. Controle positivo na base `f295f846`: o IA entrega o ISO e o job termina "Pronto" com o aviso
generico, sem `Content/`. Ramo principal: o IA e recusado com `release incompleta ... (faltam 5345085E00000101..104)` e o
HF entrega a ZTM com os 4 pacotes. Regressao direcionada: o Disco 1 Redump traz o mesmo conjunto; o `(USA) (Disc 2)` e
"conferido no destino"; o zip PT-BR termina `Ready`. `go test` rc 0 e `test:safety` 601/0. Detalhes em
`evidencias/aceitacao.md`.

## Observacoes

- O `userData` do app lancado por Playwright `_electron.launch` sobre o `main.js` e `%APPDATA%\Electron` (`config.json`
  ali), e nao o `%APPDATA%\xbox-360-companion-electron` que o manual (`projeto.md`, Teste) cita. Quem mexer na config
  pelo harness deve copiar e devolver o daquela pasta.
