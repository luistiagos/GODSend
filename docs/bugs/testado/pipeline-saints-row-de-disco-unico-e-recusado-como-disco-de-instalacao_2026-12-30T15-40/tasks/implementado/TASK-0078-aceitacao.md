---
tipo: prova
demandas: [pipeline-saints-row-de-disco-unico-e-recusado-como-disco-de-instalacao_2026-12-30T15-40]
depende_de: [TASK-0069]
integrado_em: bcd90049ed669ad61523f1752580a04b07e5d9d1
---
# Aceitação de pipeline-saints-row-de-disco-unico-e-recusado-como-disco-de-instalacao_2026-12-30T15-40

Criada pelo motor do pipeline (execução 20270101-2216) quando a última task da demanda integrou (TASK-0069). Roda no ramo principal, com tudo integrado: o sintoma do doc da demanda não pode reproduzir pelo caminho do usuário. O resultado vai em `evidencias/aceitacao.md` da demanda (`resultado: passou` ou `reprovou`, `base: <sha testado>`); reprovada, o motor cria a task de correção na mesma demanda.

## Resultado (2027-01-02)

Passou, base `cb21aa9a`. Controle positivo (base `4307eb30e0`): a ISO do IA falhou com `disco de instalacao sem o
conteudo ... (TitleID=5451086D disco=1): contentExtract: no content/ dir in ISO; raiz da ISO: ...`, identico a
telemetria, e nada foi gravado. Lane: `DISC LAYOUT [...] -> god`, tarefa `Ready`, GOD em
`Games/Saints Row - The Third - 5451086D/00007000/4F438D81` + `.data/` (45 partes, 7,1 GB). `go test ./...` ok,
`test:safety` 841/0. Detalhes: `evidencias/aceitacao.md` da demanda.

## Observacoes

- O roteiro previa o GOD em `Content/0000000000000000/<tid>/00007000/`; para GOD em pasta o app grava em
  `Games/<nome> - <tid>/00007000/` (`local_install.go::localGODDir`), que e o caminho certo. So o roteiro estava impreciso.
- `console error ... sandboxed_renderer.bundle.js ... preloadScripts` no renderer aparece na base e na lane (e em log
  de 2026-12-16): anterior, sem cenario medido de falha.
- Achado lateral registrado: `app-erro-de-disco-de-instalacao-aparece-como-arquivo-danificado_2027-01-02T01-45`.
