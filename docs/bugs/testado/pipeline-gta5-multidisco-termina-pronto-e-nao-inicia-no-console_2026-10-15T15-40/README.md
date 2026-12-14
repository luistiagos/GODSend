<!-- gerado por `pipeline.py gerar` (pipeline-global): não edite, o gerador reescreve este arquivo -->
# pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40

Bug em `testado/`. Doc: [pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40.md](pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40.md).

Tasks concluídas: 3/3.

| task | tipo | estado | commits |
|---|---|---|---|
| [TASK-0022](tasks/implementado/TASK-0022-fila-disco-jogavel-vira-erro-se-o-disco-1-falha.md) | implementacao | implementado | `6921705` estado: analise do dev gravada antes do codigo; `7c801b1` fix(multidisco): disco jogavel entregue "Pronto" a espera do Disco 1 vira Erro quando essa tarefa termina sem gravar (bug: pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40); `58aca23` validacao: go test app/pipeline/http e ./... verdes, base reprova casos 1 e 4, mutacoes M1-M5 reprovam, build rc 0; `47e09ae` revisao: rodada 1 aprovada |
| [TASK-0023](tasks/implementado/TASK-0023-fila-remover-disco-1-reavalia-o-disco-jogavel.md) | implementacao | implementado | `b37b1ab` estado: analise do dev gravada antes do codigo; `85d6851` fix(fila): remover da Fila a tarefa do Disco 1 tira o "Pronto" do disco jogavel que esperava por ela (bug: pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40); `06e6c4f` validacao: go test http/app/pipeline verdes, base reprova o caso 1 (M1), build rc 0 |
| [TASK-0029](tasks/implementado/TASK-0029-aceitacao.md) | prova | implementado | `40be744` Aceitacao de pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40 passou |

Aceitação: passou ([evidencias/aceitacao.md](evidencias/aceitacao.md)).
Fecha por: prova.
