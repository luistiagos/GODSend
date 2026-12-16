---
fecha_por: prova
tasks: [TASK-0047, TASK-0053]
versao_minima: 2.12.152
---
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

## Planejamento (pipeline 20261215-1901, 2026-12-15)

**Veredito:** corrigir — 1 task `implementacao` (`teste-troca-de-pendrive-repete-ate-concluir`): so o teste muda; o
codigo de producao esta certo.
**Complexidade:** baixa — um teste, um arquivo `_test.go`, sem logica de produto.
**Severidade:** baixo (P3) — nenhum cliente e afetado; custa sessoes do pipeline (T3/`entregar` vermelho sem defeito,
task devolvida ao dev sem ter mexido no pacote).
**Arquivos a alterar (reserva da onda):**
- `src/server/services/pipeline/local_resilient_test.go` — `TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice`

### Causa raiz (simbolos abertos)

- `local_resilient_test.go::TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice` (L401-439) — prepara o
  pendrive original, estaciona-o em `original-usb`, cria um substituto em `usb` com OUTRO id; uma goroutine, apos
  40 ms, faz `_ = os.RemoveAll(root)` e `_ = os.Rename(parked, root)` **uma vez, engolindo os erros**. Em erro: nada
  tenta de novo e nada avisa.
- `local_resilient.go::waitForLocalDevice` (L292-323) — laco: cancelado -> `ErrJobCancelled`; `localDeviceMatches`
  -> `nil`; passado `localDeviceWaitTimeout` (60 s, o teste NAO o baixa) -> erro: `root` nao e pasta = "tempo esgotado
  aguardando reconexao", `root` e pasta = "**nao possui o identificador esperado**" (a mensagem da falha observada:
  logo, ao fim dos 60 s `usb` ainda existia como pasta); senao dorme `localDevicePollInterval` (10 ms no teste).
- `local_resilient.go::localDeviceMatches` (L144-147) — `os.ReadFile(root/.xbox-downloader/xbox-companion-device-id)` a
  cada volta do laco: abre e fecha o marcador do pendrive substituto a cada 10 ms.
- Go 1.26.6, `GOROOT/src/syscall/syscall_windows.go::Open` (L395) — `sharemode := FILE_SHARE_READ | FILE_SHARE_WRITE`,
  **sem `FILE_SHARE_DELETE`**: enquanto o `ReadFile` tem o marcador aberto, apagar o arquivo falha.

Sequencia: o `RemoveAll` cai na janela do `ReadFile` -> "The process cannot access the file because it is being used by
another process" -> `usb` (com o id errado) fica -> `Rename(original-usb, usb)` falha com "Access is denied" (destino
existe) -> o original nunca volta -> 60 s -> FAIL. Sob carga (build em paralelo, `go test ./...` com varios pacotes)
a janela cresce, por isso aparece no `./...` e quase nunca isolado. Antivirus/indexador abrindo o arquivo recem-criado
no `%TEMP%` produz o mesmo efeito.

Producao nao tem o problema: la quem troca o pendrive e o usuario (desconectar o USB nao depende de handle), e o
`ensureLocalDeviceIdentity` so faz `Remove`+`Rename` do marcador no preparo, sem leitor concorrente.

### Provas (comando literal -> resultado)

- Sonda fora da worktree (`C:\Users\luist\.claude\jobs\774c7735\tmp\probe\main.go`: 300 trocas `RemoveAll`+`Rename`
  com uma goroutine lendo o marcador em polling sem pausa), `go run main.go` -> `N=300 RemoveAll falhou=160 Rename
  falhou=160 ambos=160`; erros literais: `unlinkat ...\usb\.xbox-downloader\id: The process cannot access the file
  because it is being used by another process.` e `rename ...\original-usb ...\usb: Access is denied.` — toda falha
  do `RemoveAll` derruba o `Rename`, exatamente o estado que da a mensagem observada.
- Mesma sonda com a troca repetida a cada 10 ms ate 5 s (`RETRY=1 go run main.go`) -> `N=300 RemoveAll falhou=0
  Rename falhou=0 ambos=0`: a repeticao conclui sempre, mesmo com polling sem pausa.
- `grep -n FILE_SHARE $(go env GOROOT)/src/syscall/syscall_windows.go` -> L395 `sharemode := uint32(FILE_SHARE_READ |
  FILE_SHARE_WRITE)`.
- Bateria do teste atual, isolado, na worktree de planning:
  `go test -count=40 -timeout 9m -run 'TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice$' -v ./services/pipeline/`
  -> **3 FAIL / 37 PASS** (`--- FAIL ... (60.09s)`, `(60.15s)`, `(60.24s)`, todas com `nao possui o identificador
  esperado`; os PASS levam 0,11-0,45 s; pacote `FAIL ... 188.805s`). Taxa medida ~7,5% isolado, sem carga.
- Historico: falhou isolado na base `cache-f295f84692d7` e no `./...` da `wt-1` (evidencia
  `20261215-1309-aceitacao-TASK-0039/50-go-test.log`, `52-go-test-flaky-rerun.log`); TASK-0023 viu uma vez "rodando em
  paralelo com o build do helper".

### Hipoteses descartadas (e por que)

- **Defeito em `waitForLocalDevice` (producao):** a funcao faz o que deve (espera o id certo, recusa o errado); a falha
  vem da troca que o teste nao concluiu. Nao se mexe em `local_resilient.go`.
- **Baixar so o `localDeviceWaitTimeout` do teste:** troca os 60 s por 10 s, mas o teste continua vermelho de forma
  intermitente; sozinho nao conserta (entra como complemento: falhar rapido e com o motivo certo).
- **Trocar `RemoveAll` por `Rename` do substituto para outro nome:** renomear pasta com arquivo aberto sem
  `FILE_SHARE_DELETE` tambem falha no Windows; continua precisando de repeticao.
- **Variante irma:** `grep '_ = os\.(RemoveAll|Rename|Remove)\('` nos `_test.go` de `src/server` e as goroutines dos
  testes do pacote (`extraction_progress_test.go`, `install_content_ftp_test.go`, `local_install_marker_test.go`): nenhum
  outro troca arquivo/pasta concorrente a um leitor em polling. Sem ampliacao.

### Tarefas

- [ ] `teste-troca-de-pendrive-repete-ate-concluir` (`implementacao`) —
  `local_resilient_test.go::TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice`: troca repetida ate
  concluir (prazo ~5 s, erro final num canal), `localDeviceWaitTimeout` do teste em ~10 s com a mensagem da troca que
  falhou, e handle segurado no marcador do substituto durante a 1a tentativa (race deterministica no Windows). Prova:
  bateria de 50 verde + 2 mutacoes (rascunho da task).

### Plano de teste

- **Offline (sem slot):** tudo. Bateria `-count=50` do teste, as duas mutacoes da task e `go test -count=1 ./...` em
  `src/server`.
- **T2 reproducao como o usuario:** dispensada — o defeito e do harness de teste Go; nenhum cliente executa o teste e o
  codigo de producao nao muda.
- **Controle positivo:** na base (`deploy --at-base`), o mesmo teste isolado repetido ate 10x pode estourar 60 s; e
  intermitente, entao verde na base nao reprova. A prova deterministica do mecanismo e a sonda acima; na lane, o handle
  segurado faz a 1a tentativa falhar sempre no Windows, e o teste so passa pela repeticao (mutacao 1 da task).
- **T3 regressao direcionada:** `go test -count=1 ./...` em `src/server` rc 0; `test:safety` sem `fail` novo.

### Sessoes seguintes

- dev: effort medium, ultrathink nao — mudanca mecanica num teste, causa ja provada.
- teste: lote (sem sessao de teste); a Aceitacao roda o roteiro E2E (so `go test`).

## Roteiro E2E

Sem caminho de usuario: o defeito e do harness de teste Go (nenhum cliente executa o teste; o codigo de producao `local_resilient.go` nao muda). A T2 pela UI e dispensada por isso; o roteiro roda so `go test`.

1. **Controle positivo (base, `deploy --at-base`, na pasta `cache-<sha12>` que o helper imprime):** em `src/server`, `go test -count=40 -timeout 50m -run 'TestWaitForLocalDeviceIgnoresWrongReplacementAndResumesSameDevice$' -v ./services/pipeline/`, em background. Sinal do sintoma: alguma rodada `--- FAIL ... (60.0Xs)` com `nao possui o identificador esperado`. E intermitente (na base ja falhou isolado em 2026-12-15, evidencia `20261215-1309-aceitacao-TASK-0039/52-go-test-flaky-rerun.log`): no planning deu 3 FAIL em 40 rodadas (~7,5%), mas 40 rodadas verdes na base NAO reprovam a Aceitacao; registre a contagem. O mecanismo tem prova deterministica no doc (sonda: 160/300 trocas falham com leitura em polling).
2. **Ramo principal (lane):** o mesmo comando com `-count=50`: 50/50 `--- PASS`, nenhuma rodada perto de 10 s ou 60 s. No Windows a 1a tentativa da troca falha de proposito (handle segurado) e o teste so passa pela repeticao: e a prova de que o caminho que antes estourava agora conclui.
3. **Regressao direcionada (T3):** `go test -count=1 ./...` em `src/server` rc 0 (o pacote `services/pipeline` inteiro sem estouro de 60 s) e `npm --prefix src/electron-app run test:safety` sem `fail` novo (nada no Electron muda; so para a linha de base).
4. **T4:** sem app aberto; nada a conferir em log do app.

## Concluída pela prova em 2026-12-16

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.152 (tag `publicado/2.12.152`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Sem `casador`: nada a reabre sozinha; um erro novo vira bug novo na triagem.
