---
tipo: prova
demandas: [pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40]
depende_de: [TASK-0022, TASK-0023]
integrado_em: 40be74445c076423e1831af6a4a5c40579f2d735
---
# Aceitação de pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40

Criada pelo motor do pipeline (execução 20261214-1244) quando a última task da demanda integrou (TASK-0022, TASK-0023). Roda no ramo principal, com tudo integrado: o sintoma do doc da demanda não pode reproduzir pelo caminho do usuário. O resultado vai em `evidencias/aceitacao.md` da demanda (`resultado: passou` ou `reprovou`, `base: <sha testado>`); reprovada, o motor cria a task de correção na mesma demanda.

## Aceitacao (2026-12-14) — passou

Base testada `06e6c4f40c`. Caminho B do roteiro (pasta local; pendrive de teste ausente). Base (`cache-3f8c9e0e1275`): Disco 2
`Pronto` com o aviso mesmo depois de remover o Disco 1 (sintoma presente). Lane: Disco 2 vira `Erro` "Baixe também o Disco 1"
com `[JOB ERROR] ... release incompleta ... do Disco 1 em Content/...`. T3: testes novos 20 PASS, `test:safety` 557/0.
Detalhes: `evidencias/aceitacao.md`. Falta para close: Caminho A (pendrive) e boot no console.

## Observacoes

- `src/server/infrastructure/torrent` falhou 1x no `go test ./...` rodando junto com a conversao GOD; 6/6 `ok` depois e `ok` na
  base; pacote fora do lote. Intermitente sob carga, sem cenario de usuario.
- O `dist\godsend-windows-x64.exe` da lane estava velho (anterior a integracao das tasks): o `npm start` nao recompila o Go;
  foi preciso `build` do helper antes do Passo 4.
