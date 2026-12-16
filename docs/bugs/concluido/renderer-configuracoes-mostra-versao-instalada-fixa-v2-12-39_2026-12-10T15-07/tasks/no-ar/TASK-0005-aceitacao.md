---
tipo: prova
demandas: [renderer-configuracoes-mostra-versao-instalada-fixa-v2-12-39_2026-12-10T15-07]
depende_de: [TASK-0003, TASK-0004]
integrado_em: 28d2fb5e4dddf5dd09f22aa687e1c0b793d9c8c4
---
# Aceitação de renderer-configuracoes-mostra-versao-instalada-fixa-v2-12-39_2026-12-10T15-07

Criada pelo motor do pipeline (execução 20261211-1319) quando a última task da demanda integrou (TASK-0003, TASK-0004). Roda no ramo principal, com tudo integrado: o sintoma do doc da demanda não pode reproduzir pelo caminho do usuário. O resultado vai em `evidencias/aceitacao.md` da demanda (`resultado: passou` ou `reprovou`, `base: <sha testado>`); reprovada, o motor cria a task de correção na mesma demanda.

## Resultado (2026-12-11)

**passou**, com base `644c3963cf`. Controle positivo na base 4b0b931: "Versao Instalada" mostra `v2.12.39`. No ramo
principal mostra `v2.12.149`, igual ao `package.json`, nos modos simplificado e avancado. "Verificar atualizacoes"
responde com a versao real. test:safety deu 550/550 e go test passou (rc 0). Detalhes em `../../evidencias/aceitacao.md`.

## Observacoes

- O prompt do lote manda `deploy --at-base`/`deploy`, mas o projeto nao tem `deploy` (rc 2). O controle positivo
  rodou de uma copia `git archive` da base fora da lane (`C:\projects\.pg-xbox360\ac-base`), pelo caminho do manual.
- Numa de 5 rodadas do main apareceu um erro de bootstrap do Electron no inicio (`sandboxed_renderer.bundle.js ...
  'preloadScripts' of 'binding.startupData' as it is null`), sem efeito: o preload respondeu na mesma rodada e o erro
  nao se repetiu. E hipotese de corrida do Playwright/Electron na largada, sem cenario de usuario.
