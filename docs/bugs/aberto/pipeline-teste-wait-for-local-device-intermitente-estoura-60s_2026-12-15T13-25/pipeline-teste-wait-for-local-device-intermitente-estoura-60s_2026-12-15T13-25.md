# Teste Go TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice falha de forma intermitente (estoura 60 s) e deixa o go test ./... vermelho

- **Origem:** achado lateral do pipeline em TASK-0039 (execução 20261215-0214)

- **Classe:** teste intermitente (flaky) no pacote `src/server/services/pipeline`
- **Severidade provisoria:** P3

## O que se viu

Na Aceitacao da TASK-0039 (execucao 20261215-0214, 2026-12-15 ~13:23 local), `go test -count=1 ./...` em `src/server`
da lane `wt-1` (HEAD `4bdca834`) saiu rc 1 com uma unica falha:

```
--- FAIL: TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice (60.03s)
    local_resilient_test.go:433: falha no dispositivo local: o dispositivo montado em ...\001\usb nao possui o
    identificador esperado (outro pendrive ou formatado)
FAIL	godsend/services/pipeline	81.951s
```

- Rodado isolado na lane (`go test -count=4 -run '...ResumesSameDevice$' ./services/pipeline/`): 4/4 `ok` (0,5 s).
- Rodado isolado na base da execucao (`C:\projects\.pg-xbox360\lanes\cache-f295f84692d7`, sem as tasks dela): **FAIL**
  igual (60,03 s). Nenhuma task desta execucao mexe em `local_resilient*.go`.
- O pacote `./services/pipeline/` inteiro, rodado de novo na lane: `ok` (19 s).
- Ja tinha sido visto uma vez na TASK-0023 (`docs/bugs/testado/pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40/tasks/implementado/TASK-0023-...md`,
  L85: "estourou 60 s uma vez, rodando em paralelo com o build do helper"), sem demanda propria.

Evidencia: `C:\projects\.pg-xbox360\evidencia\20261215-1309-aceitacao-TASK-0039\50-go-test.log`,
`52-go-test-flaky-rerun.log`, `53-go-test-pipeline-rerun.log`.

## Leitura do teste (hipotese, nao medida)

`local_resilient_test.go:401-439`: uma goroutine, depois de 40 ms, faz `os.RemoveAll(root)` e `os.Rename(parked, root)`
**ignorando os erros**, enquanto `waitForLocalDevice` faz polling a cada 10 ms no mesmo diretorio. No Windows, um
`RemoveAll`/`Rename` pode falhar com o diretorio aberto pelo polling (ou por antivirus/indexador); com o erro engolido,
o dispositivo original nunca volta e o teste so termina no timeout de 60 s.

Cenario: maquina Windows rodando `go test ./...` em `src/server` (o `testes`/`build` do helper no `entregar`/`publish`,
ou a T3 de qualquer teste E2E) -> o rename da goroutine do teste falha em silencio -> `TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice`
estoura 60 s e o `go test ./...` sai rc 1 sem defeito no codigo, podendo devolver ao dev uma task que nao mexeu no
pacote ou confundir a regressao de uma Aceitacao.

Por que nao aqui: a Aceitacao TASK-0039 prova a demanda do aviso de configuracao antiga do pendrive (so Electron);
o teste falha igual na base da execucao sem nenhuma task dela, e a Aceitacao nao corrige codigo.
