---
tipo: implementacao
demandas: [pipeline-teste-wait-for-local-device-intermitente-estoura-60s_2026-12-15T13-25]
depende_de: []
integrado_em: ec4ebcb0e1daf1ee516a67672bd2d319cb538971
---
# Teste da troca de pendrive repete a troca ate concluir e falha rapido (sem estourar 60 s no Windows)

Demanda: `docs/bugs/aberto/pipeline-teste-wait-for-local-device-intermitente-estoura-60s_2026-12-15T13-25/` (leia a
secao `## Planejamento` do doc: causa raiz e provas).

## Objetivo

`TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice` deixa de falhar de forma intermitente no Windows.
So o TESTE muda; `local_resilient.go` (codigo de producao) nao muda.

## Causa (resumo; prova no doc)

A goroutine do teste faz `_ = os.RemoveAll(root)` e `_ = os.Rename(parked, root)` UMA vez, engolindo os erros, enquanto
`waitForLocalDevice` le `root\.xbox-downloader\xbox-companion-device-id` a cada 10 ms (`localDeviceMatches` ->
`os.ReadFile`). No Windows o `os.Open` do Go abre sem `FILE_SHARE_DELETE` (`syscall_windows.go`:
`sharemode := FILE_SHARE_READ | FILE_SHARE_WRITE`): se o `RemoveAll` cai na janela da leitura, falha com "being used by
another process", a pasta `usb` (com o id errado) fica, o `Rename` falha com "Access is denied", e o dispositivo original
nunca volta. O teste so termina no `localDeviceWaitTimeout` de 60 s com "nao possui o identificador esperado".

## O que mudar — `src/server/services/pipeline/local_resilient_test.go::TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice`

1. **Troca repetida ate concluir:** a goroutine executa a troca (`RemoveAll(root)`; se der certo, `Rename(parked, root)`)
   e, enquanto der erro, repete a cada ~10 ms ate um prazo (ex.: 5 s). O erro final (nil se trocou) vai num canal com
   buffer 1. A goroutine NAO chama `t.Fatal`/`t.Error`.
2. **Falha rapida e com o motivo certo:** o teste baixa `localDeviceWaitTimeout` (ex.: 10 s, restaurado no `defer`
   junto com `localDevicePollInterval`, como `TestWaitForLocalDeviceTimesOutWhenDeviceNotReconnected` faz). Depois do
   `waitForLocalDevice`, se ele devolveu erro, ler o canal: troca que falhou -> `t.Fatalf("a troca de pendrive do teste
   falhou: %v", swapErr)`; senao, o erro do `waitForLocalDevice`.
3. **Race deterministica no Windows:** antes de soltar a goroutine, abrir (`os.Open`) o marcador do pendrive SUBSTITUTO
   (`root/.xbox-downloader/xbox-companion-device-id`) e segurar o handle durante a 1a tentativa da troca; fechar logo
   depois dela (dentro da goroutine). No Windows a 1a tentativa falha sempre (e o mesmo bloqueio que a leitura do
   polling causa por acaso) e o teste so passa pela repeticao; no Linux a 1a tentativa passa e nada muda. Comentario no
   codigo explica o porque e cita `[[pipeline-teste-wait-for-local-device-intermitente-estoura-60s_2026-12-15T13-25]]`.

O que o teste prova continua igual: enquanto a troca nao termina, `root` tem o id errado (ou nenhum) e o
`waitForLocalDevice` tem de continuar esperando; ao final `localDeviceMatches(root, id)` e verdadeiro.

Sem helper novo: tudo dentro do teste, com `os`, `time` e canal (ja importados no arquivo; conferir os imports).

## Teste que prova

- `go test -count=50 -run 'TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice$' -v ./services/pipeline/`
  (em `src/server`): 50/50 `--- PASS`, cada uma em ~1 s ou menos (nenhuma perto de 10 s/60 s).
- **Mutacao 1 (a repeticao e o que conserta):** trocar o laco de repeticao por uma tentativa unica -> no Windows o teste
  FALHA sempre, rapido (<= ~10 s) e com a mensagem "a troca de pendrive do teste falhou". Desfazer.
- **Mutacao 2 (o teste ainda prova o produto):** em `local_resilient.go::waitForLocalDevice`, fazer o laco devolver
  `nil` sem checar `localDeviceMatches` -> o teste FALHA ("a retomada ocorreu antes do dispositivo original voltar").
  Desfazer (nada em `local_resilient.go` vai para o commit).
- `go test -count=1 ./...` em `src/server`: rc 0.

## Plano de teste da task (modo lote)

Sem caminho de usuario: o defeito e do harness de teste (nenhum cliente executa esse teste; o codigo de producao nao
muda). T2 pela UI dispensada por isso. A validacao do dev e a lista acima; a Aceitacao repete a bateria de 50 e o
`go test ./...` (roteiro E2E da demanda).

## Commit

`TASK-NNNN: fix(pipeline): teste da troca de pendrive repete a troca e falha rapido no Windows (bug:
pipeline-teste-wait-for-local-device-intermitente-estoura-60s_2026-12-15T13-25)`. Entrada no `CHANGELOG.md`
`[Unreleased]` / `### Fixed` (teste intermitente, sem efeito para o cliente), sem subir versao (manual do projeto).

## Correcao (pipeline 20261215-1901, rodada 1)

`src/server/services/pipeline/local_resilient_test.go::TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice`
(so o teste; `local_resilient.go` intacto):

- A troca (`RemoveAll(root)` e, se der certo, `Rename(parked, root)`) repete a cada 10 ms ate 5 s; o erro final vai
  num canal com buffer 1; a goroutine nao chama `t.Fatal`. Um `t.Cleanup` espera a goroutine terminar antes do
  `t.TempDir` apagar a pasta.
- `localDeviceWaitTimeout` = 10 s no teste (restaurado no `defer` com `localDevicePollInterval`). Se o
  `waitForLocalDevice` devolve erro e a troca falhou: `t.Fatalf("a troca de pendrive do teste falhou: %v", ...)`.
- `os.Open` no marcador do substituto antes da goroutine; fechado logo depois da 1a tentativa: no Windows a 1a
  tentativa falha sempre e o teste so passa pela repeticao.
- **Desvio do plano (2 ajustes, achados na mutacao 2):** (a) `service := &Service{App: app.NewApp()}` passou para
  ANTES da goroutine (antes vinha depois); (b) a espera da goroutine antes da troca passou de 40 ms para 200 ms. Com os
  40 ms originais a mutacao 2 passou 1 de 3 e depois 1 de 10 vezes: quando o processo para por mais de 40 ms entre soltar
  a goroutine e checar o id, a troca ja terminou e o `waitForLocalDevice` mutado acerta por acaso. Com os dois ajustes:
  30/30 FAIL. O teste continua levando ~0,3 s.

## Validacao

Em `src/server` (Windows, Go da maquina):

- `go test -count=50 -run 'TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice$' -v ./services/pipeline/`
  -> rc 0, **50 `--- PASS` / 0 `--- FAIL`**, cada uma entre 0,26 s e 0,34 s; `ok godsend/services/pipeline 14.599s`.
- **Mutacao 1** (condicao do laco trocada por `false && ...` = troca em tentativa unica), `-count=3` -> 3/3 `--- FAIL`
  em 10,05-10,10 s com `a troca de pendrive do teste falhou: unlinkat ...\usb\.xbox-downloader\xbox-companion-device-id:
  The process cannot access the file because it is being used by another process.` Desfeita.
- **Mutacao 2** (`local_resilient.go` L300: `if true || localDeviceMatches(...)` em `waitForLocalDevice`), `-count=30`
  -> 30/30 `--- FAIL` com `a retomada ocorreu antes do dispositivo original voltar`. Desfeita (`git checkout --`;
  `local_resilient.go` fora do commit).
- `go test -count=1 ./...` -> **rc 1**: 11 pacotes `ok` (`services/pipeline` incluso, sem estouro) e `FAIL godsend/app`
  com 3 testes de `app/scratch_test.go` (`TestEnsureWorkingVolumeFallbackWhenUnavailable`,
  `TestAcquireGameJobTriggersEnsureWorkingVolume`, `TestEnsureWorkingVolumeRevertsReadyDir`). Causa de ambiente, nao
  desta task: esta maquina tem uma unidade `Z:` montada (`Win32_LogicalDisk` `DriveType 3`) e esses testes usam
  `Z:\godsend-temp-unmounted*` como caminho "indisponivel". Esta task nao toca `src/server/app/`. Virou achado C
  `teste-go-scratch-falha-com-unidade-z-montada_2026-12-15T19-35` (commit `1b671c62`).
- `build --bug TASK-0047` do helper -> rc 0.

## Estado

Feito: correcao do teste, CHANGELOG, validacao acima, achado C commitado. Falta: `entregar --bug TASK-0047`.

## Observacoes

- A rodada de `go test ./...` criou `Z:\godsend-temp-unmounted` e `Z:\godsend-temp-unmounted-device` (pastas vazias de
  teste) no disco Z: da maquina; a sessao nao conseguiu remove-las (checagem de seguranca). Detalhe no achado C.
