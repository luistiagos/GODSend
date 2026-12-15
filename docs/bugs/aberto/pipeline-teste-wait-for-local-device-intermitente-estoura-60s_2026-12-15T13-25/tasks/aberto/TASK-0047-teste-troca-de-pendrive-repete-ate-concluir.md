---
tipo: implementacao
demandas: [pipeline-teste-wait-for-local-device-intermitente-estoura-60s_2026-12-15T13-25]
depende_de: []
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
