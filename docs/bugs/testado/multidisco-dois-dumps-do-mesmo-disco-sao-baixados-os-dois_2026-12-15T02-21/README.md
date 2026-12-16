<!-- gerado por `pipeline.py gerar` (pipeline-global): não edite, o gerador reescreve este arquivo -->
# multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21

Bug em `testado/`. Doc: [multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21.md](multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21.md).

Tasks concluídas: 4/4.

| task | tipo | estado | commits |
|---|---|---|---|
| [TASK-0048](tasks/implementado/TASK-0048-multidisco-um-dump-por-disco.md) | implementacao | implementado | `45fafd3` estado: analise de FindCompanionDiscs gravada antes do codigo; `1b3e897` fix(multidisco): FindCompanionDiscs devolve um dump por disco, o mais parecido com o disco escolhido (bug: multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21); `c82c35b` validacao: go test models/http verde, mutacoes falham, go test ./... rc 0, build rc 0; `2e4fc37` revisao: rodada 1 aprovada |
| [TASK-0049](tasks/implementado/TASK-0049-browse-releases-marca-dump-alternativo.md) | implementacao | implementado | `e5d583e` estado: analise do primario canonico e dos alternates; `c053e2b` fix(multidisco): /browse/releases escolhe o dump relativo ao primeiro disco listado e marca os outros dumps como alternates (bug: multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21); `a254a56` validacao: go test http/models verde, 3 mutacoes falham, go test ./... rc 0 (flake conhecida do TestHandleQueueRetry na 1a rodada), build rc 0, catalogo real 291 lancamentos sem divergencia; `5e408e8` revisao: rodada 1 aprovada |
| [TASK-0050](tasks/implementado/TASK-0050-tela-nao-enfileira-dump-alternativo.md) | implementacao | implementado | `8e9121e` fix(multidisco): o Catalogo nao conta nem enfileira o dump alternativo cujo dump escolhido esta na tela (bug: multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21); `97b216b` validacao: test:safety 610/0, mutacao isRedundantAlternate=false falha o teste novo, build do helper rc 0 |
| [TASK-0052](tasks/implementado/TASK-0052-aceitacao.md) | prova | implementado | `bba6eed` Aceitacao de multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21 passou |

Aceitação: passou ([evidencias/aceitacao.md](evidencias/aceitacao.md)).
Fecha por: prova.
