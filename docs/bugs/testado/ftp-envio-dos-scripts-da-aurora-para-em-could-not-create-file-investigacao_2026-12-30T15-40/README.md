<!-- gerado por `pipeline.py gerar` (pipeline-global): não edite, o gerador reescreve este arquivo -->
# ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40

Bug em `testado/`. Doc: [ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40.md](ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40.md).

Tasks concluídas: 3/3.

| task | tipo | estado | commits |
|---|---|---|---|
| [TASK-0066](tasks/implementado/TASK-0066-scripts-da-aurora-erro-diz-se-a-pasta-existe.md) | implementacao | implementado | `c0bd9e6` estado: teste do diagnostico do 550 (falha no codigo de hoje nos casos 1 e 2) e console falso que recusa o STOR antes do 150; `289b8a0` fix(ftp): erro 550 do envio dos scripts da Aurora diz se a pasta de destino existe e quais unidades o FTP mostra (bug: ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40); `5095068` validacao: 4 casos verdes (1 e 2 falham antes do fix), go test ./... rc 0, build do helper rc 0; falso conta LIST depois do STOR recusado; `cbcf74a` achado lateral: envio dos scripts mostra o texto cru de timeout quando o job passa de 60 s; `0b5f268` revisao: rodada 1 aprovada |
| [TASK-0067](tasks/implementado/TASK-0067-scripts-da-aurora-procuram-a-aurora-fora-do-hdd1.md) | implementacao | implementado | `6647e51` fix(ftp): envio dos scripts da Aurora procura a Aurora do console quando a pasta configurada nao existe e envia para ela (bug: ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40); `ac968f9` validacao: build do helper rc 0, testes da task verdes (8 novos falham no HEAD), suite unitaria 839/839; `d2bae0e` revisao: rodada 1 reprovada; `4522e8b` fix(ftp): falha da nova tentativa dos scripts mostra o erro dela, nao 'pasta da Aurora nao encontrada'; config que nao grava nao vira falha (revisao rodada 1) (bug: ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40); `cb21aa9` revisao: rodada 2 aprovada |
| [TASK-0077](tasks/implementado/TASK-0077-aceitacao.md) | prova | implementado | `fd6124f` Aceitacao de ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40 passou |

Aceitação: passou ([evidencias/aceitacao.md](evidencias/aceitacao.md)).
Fecha por: prova.
