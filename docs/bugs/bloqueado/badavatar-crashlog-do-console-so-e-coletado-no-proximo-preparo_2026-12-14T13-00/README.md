<!-- gerado por `pipeline.py gerar` (pipeline-global): não edite, o gerador reescreve este arquivo -->
# badavatar-crashlog-do-console-so-e-coletado-no-proximo-preparo_2026-12-14T13-00

Bug em `bloqueado/`. Doc: [badavatar-crashlog-do-console-so-e-coletado-no-proximo-preparo_2026-12-14T13-00.md](badavatar-crashlog-do-console-so-e-coletado-no-proximo-preparo_2026-12-14T13-00.md).

**0 tasks**: Codigo ja corrigido (b63e0bcb) e publicado na 2.12.151, com testes (consoleCrashReportOnConnect.test.cjs, 19/19); falta so a prova de campo. Destrava: o primeiro erro xbox-360-companion/badavatar-console-crash com method = reportConsoleCrashesOnConnectedDevice na telemetria errors, de versao >= 2.12.151 (ou o dono ligar no PC um dispositivo preparado com crashlog.txt). Chegou: mover para concluido/..

Fecha por: dono.
Movida à mão: Luis Tiago - 2026-12-15 - "coloque o bug em bloqueado então, e quando chegar na telimetria ele vai para fechado, para o pipeline não acabar pegando ele por engano".
