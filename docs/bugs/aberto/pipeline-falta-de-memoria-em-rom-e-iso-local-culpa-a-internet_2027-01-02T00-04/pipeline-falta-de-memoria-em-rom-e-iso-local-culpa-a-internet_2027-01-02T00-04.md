# Falta de memória do PC fora da cadeia de fontes (ROM do EdgeEmu, ISO da pasta Transfer) ainda aparece na Fila como problema de internet

- **Origem:** achado lateral do pipeline em TASK-0065 (execução 20270101-2216)

Visto na revisão da TASK-0065 (pipeline 20270101-2216). A TASK-0065 faz a falta de memória parar a cadeia
(`ProcessGameWithFallback` -> `haltOnLocalStorageFailure` -> `localStagingMessage`). Os fluxos que não passam pela cadeia
põem o erro cru em `LogStatus("Error", ...)`, que só aplica `app/user_error.go::FormatErrorForUser`, e essa função não tem
regra de memória.

Sonda (fora da worktree): `C:\projects\.pg-xbox360\reports\TASK-0065-revisao\zz_probe_revisao_test.go`,
`TestProbeRevisaoTask0065DirectPaths`, rodada numa cópia da HEAD `e2e877b9` e numa da base `7fa86bd6`
(`go test -count=1 -run TestProbeRevisaoTask0065DirectPaths -v ./services/pipeline/`). Saída igual nas duas
(`sonda-direct-head.txt`, `sonda-direct-base.txt`), para 1450 pt-BR, 1450 en e 1455 en:
- `rom.go::ProcessROM`, `Download: %v` (fase `download-http`) -> "Não foi possível baixar o jogo pela internet agora. Verifique se sua internet está funcionando...";
- `rom.go::ProcessROM`, `Extract: %v` -> "O arquivo baixado veio incompleto ou danificado...";
- `pipeline.go::ProcessLocalISO`, `conversao GOD: %w` -> "Não foi possível concluir a instalação deste jogo agora. Confira sua internet, o espaço livre...".

Cenario: PC sem memória (Win32 1450 "Não existem recursos de sistema suficientes...") ao gravar o zip de uma ROM do EdgeEmu
-> a Fila manda conferir a internet; na extração, diz que o arquivo veio danificado; numa ISO da pasta Transfer, a frase
genérica também fala em internet.

Conserto provável: uma regra de memória em `FormatErrorForUser` (os textos de `pipeline/local_resilient.go::isSystemResourcesError`,
antes das seções de download e extração), com a frase de `fallback.go::systemResourcesMessage`; teste em
`app/user_error_test.go`.

Por que nao aqui: a TASK-0065 é só a cadeia de fontes ("para a cadeia"); ROM e ISO local são outros fluxos, e
`app/user_error.go` está fora da reserva. A revisão não edita código.
