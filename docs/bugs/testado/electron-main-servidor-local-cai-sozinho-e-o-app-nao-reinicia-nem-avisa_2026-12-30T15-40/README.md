<!-- gerado por `pipeline.py gerar` (pipeline-global): não edite, o gerador reescreve este arquivo -->
# electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40

Bug em `testado/`. Doc: [electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40.md](electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40.md).

Tasks concluídas: 4/4.

| task | tipo | estado | commits |
|---|---|---|---|
| [TASK-0063](tasks/implementado/TASK-0063-reiniciar-servidor-apos-queda.md) | implementacao | implementado | `66ad47d` fix(backend): religa o servidor local que cai sozinho depois de aberto e reporta a queda (bug: electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40); `259eceb` validacao: test:safety 802/0, ramo revertido falha 5 testes novos (bug: electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40); `2babf26` revisao: rodada 1 aprovada |
| [TASK-0064](tasks/implementado/TASK-0064-avisar-quando-o-servidor-nao-volta.md) | implementacao | implementado | `8702912` fix(backend): avisa o cliente num dialogo quando o servidor local cai e nao volta (bug: electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40); `57ca50a` validacao: test:safety 819/1 (autoUpdate por carga, 28/0 sozinho), mutacao derruba 4 testes novos (bug: electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40); `13fe9ee` revisao: rodada 1 aprovada |
| [TASK-0065](tasks/implementado/TASK-0065-falta-de-memoria-do-pc-para-a-cadeia.md) | implementacao | implementado | `701de96` fix(pipeline): falta de memoria do PC na preparacao do jogo para a cadeia com mensagem de memoria, nao de internet (bug: electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40); `9e82713` validacao: go test pipeline+app verde, contraprova derruba 3 testes, build 0; `4426693` revisao: achados laterais (frase promete reaproveitar download apagado no FTP; memoria fora da cadeia culpa a internet); `774bae0` revisao: achado lateral FTP cita as linhas exatas da remocao da ISO; `9623d08` revisao: rodada 1 reprovada; `b76b602` fix(pipeline): 8/14 no texto real do Windows pt-BR tambem param a cadeia com a frase de memoria, com teste que le o FormatMessage (bug: electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40); `3825d8a` revisao: rodada 2 aprovada |
| [TASK-0075](tasks/implementado/TASK-0075-aceitacao.md) | prova | implementado | `c7434a4` Aceitacao de electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40 passou |

Aceitação: passou ([evidencias/aceitacao.md](evidencias/aceitacao.md)).
Fecha por: prova.
