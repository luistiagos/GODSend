<!-- gerado por `pipeline.py gerar` (pipeline-global): não edite, o gerador reescreve este arquivo -->
# badavatar-preparo-com-formatar-para-em-22-scandir-da-raiz-enoent-depois-do-fat32_2026-12-13T13-50

Bug em `testado/`. Doc: [badavatar-preparo-com-formatar-para-em-22-scandir-da-raiz-enoent-depois-do-fat32_2026-12-13T13-50.md](badavatar-preparo-com-formatar-para-em-22-scandir-da-raiz-enoent-depois-do-fat32_2026-12-13T13-50.md).

Tasks concluídas: 3/3.

| task | tipo | estado | commits |
|---|---|---|---|
| [TASK-0031](tasks/implementado/TASK-0031-raiz-vazia-no-isolamento-de-conflitos.md) | implementacao | implementado | `6177dba` fix(badavatar): raiz FAT32 vazia (ENOENT do scandir) e raiz sem conflitos no isolamento a 22% (bug: badavatar-preparo-com-formatar-para-em-22-scandir-da-raiz-enoent-depois-do-fat32_2026-12-13T13-50); `373fbe0` validacao: build do helper rc 0, rootBootConflicts 11/0 (caso ENOENT vermelho sem o fix), test:safety 567/0 |
| [TASK-0032](tasks/implementado/TASK-0032-raiz-vazia-nao-e-entrada-ilegivel.md) | implementacao | implementado | `dae43a6` estado: analise de findBrokenEntries registrada; `4f211c9` fix(badavatar): raiz FAT32 vazia (readdir ENOENT) nao e entrada ilegivel na varredura do preparo sem formatar (bug: badavatar-preparo-com-formatar-para-em-22-scandir-da-raiz-enoent-depois-do-fat32_2026-12-13T13-50); `217e749` validacao: 3 testes novos verdes (caso 1 vermelho sem o fix), test:safety 567/567, build rc 0 |
| [TASK-0040](tasks/implementado/TASK-0040-aceitacao.md) | prova | implementado | `32dd119` Aceitacao de badavatar-preparo-com-formatar-para-em-22-scandir-da-raiz-enoent-depois-do-fat32_2026-12-13T13-50 passou |

Aceitação: passou ([evidencias/aceitacao.md](evidencias/aceitacao.md)).
Fecha por: dono.
