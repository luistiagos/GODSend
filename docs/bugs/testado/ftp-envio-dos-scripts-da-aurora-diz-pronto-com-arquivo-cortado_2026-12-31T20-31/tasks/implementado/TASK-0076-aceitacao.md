---
tipo: prova
demandas: [ftp-envio-dos-scripts-da-aurora-diz-pronto-com-arquivo-cortado_2026-12-31T20-31]
depende_de: [TASK-0060]
integrado_em: abdd6fe655fc48c9a31d1ddbe63e1ed2f798055b
---
# Aceitação de ftp-envio-dos-scripts-da-aurora-diz-pronto-com-arquivo-cortado_2026-12-31T20-31

Criada pelo motor do pipeline (execução 20270101-2216) quando a última task da demanda integrou (TASK-0060). Roda no ramo principal, com tudo integrado: o sintoma do doc da demanda não pode reproduzir pelo caminho do usuário. O resultado vai em `evidencias/aceitacao.md` da demanda (`resultado: passou` ou `reprovou`, `base: <sha testado>`); reprovada, o motor cria a task de correção na mesma demanda.

## Resultado (2027-01-02)

**Passou**, base `cb21aa9a`. Detalhes em `../../evidencias/aceitacao.md`.
- **Controle positivo** (base `4307eb30`): com o console falso que guarda metade de cada arquivo, a tela diz "Scripts enviados com sucesso", e os 10 arquivos ficam pela metade.
- **Ramo principal:** a mesma tela diz "O arquivo não chegou inteiro ao Xbox 360...", e o job fica em `Error`. Vale para o arquivo solto, o `state.lua` com patch e a subpasta `Icon/`.
- **Envio inteiro:** bytes iguais, e o `state.lua` só muda em `BRAIN_IP`/`PORT`.
- **`550`:** continua cru no `j.Error`.
- **Testes:** `go test ./...` rc 0, e `test:safety` 841/841.

## Observacoes

- O `dist\godsend-windows-x64.exe` da lane era o build da TASK-0060 (00:04), sem as TASK-0066/0067 do HEAD: o `npm start` não compila o backend Go. A Aceitação o recompilou com `build --bug TASK-0076` antes da prova.
- O texto da tela no `550` mudou em relação à base por causa da TASK-0067 (outra demanda), e não da TASK-0060.
