---
fecha_por: prova
tasks: [TASK-0054, TASK-0058]
versao_minima: 2.12.156
---
# Testes de app/scratch_test.go falham quando existe uma unidade Z: na maquina (usam Z:\ como caminho "indisponivel")

- **Origem:** achado lateral do pipeline em TASK-0047 (execução 20261215-1901)

Visto na validacao da TASK-0047 (execucao 20261215-1901, 2026-12-15 ~19:28 local), `go test -count=1 ./...` em
`src/server` da lane `wt-1` saiu rc 1 so no pacote `godsend/app`:

```
--- FAIL: TestEnsureWorkingVolumeFallbackWhenUnavailable (0.02s)
    scratch_test.go:111: expected failed volume Z:\godsend-temp-unmounted-device\proc, got
--- FAIL: TestAcquireGameJobTriggersEnsureWorkingVolume (0.02s)
    scratch_test.go:143: AcquireGameJob did not revert unavailable TempDir: got Z:\godsend-temp-unmounted\proc, want ...\Temp
--- FAIL: TestEnsureWorkingVolumeRevertsReadyDir (0.02s)
    scratch_test.go:179: EnsureWorkingVolume did not revert unavailable ReadyDir: got Z:\godsend-temp-unmounted\ready, want ...\Ready
FAIL	godsend/app
```

`go test -count=1 ./app/` repetido: mesma falha. Nenhuma task desta execucao mexe em `src/server/app/`.

Evidencia do ambiente: `Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='Z:'"` -> `DriveType 3` ("Disco Fixo
Local"); `Z:\` tem `.rbminerva`, `godsend-temp`, `roms` (criados ~19:20, de outro projeto/sessao). `scratch_test.go`
L105-107, L131-133, L172 usam `Z:\godsend-temp-unmounted*\...` assumindo que Z: nao existe: com Z: montada o caminho e
criavel, `EnsureWorkingVolume` nao reverte e o teste falha. Efeito colateral: a rodada criou `Z:\godsend-temp-unmounted`
e `Z:\godsend-temp-unmounted-device` (pastas vazias de teste) no disco Z: — a remocao foi barrada pela checagem de
seguranca da sessao; o dono pode apaga-las.

Cenario: maquina Windows com uma unidade Z: montada (subst, VHD, disco) roda `go test ./...` em `src/server` (Aceitacao,
T3) -> 3 testes de `app/scratch_test.go` falham sem defeito no codigo e o teste cria pastas no disco Z: do usuario.

Por que nao aqui: e outra area (`src/server/app/`, fora da reserva da TASK-0047) e outra demanda; o conserto pede
escolher um caminho "indisponivel" portavel conforme a semantica de `app/scratch.go::EnsureWorkingVolume` (nao aberto
nesta sessao), entao nao e um conserto pequeno e conhecido (A), e B exige a mesma demanda.

## Planejamento (pipeline 20261218-1325, 2026-12-18)

**Veredito:** corrigir — 1 task `implementacao` (`scratch-test-caminho-indisponivel-portavel`): o defeito e so do
teste; o codigo de producao (`EnsureWorkingVolume`) esta certo.
**Complexidade:** baixa — troca de 5 literais de caminho num arquivo de teste por um caminho que nunca se cria; nenhuma
logica de producao muda.
**Severidade:** baixo — nao atinge o usuario do app; falso `FAIL` no T3 (`go test ./...`) so em maquina com unidade Z:
montada, e efeito colateral de criar 2 pastas vazias na Z:.
**Arquivos a alterar (reserva da onda):**
- `src/server/app/scratch_test.go` — caminhos "indisponiveis" dos 3 testes passam a ser subpastas de um ARQUIVO dentro
  do `t.TempDir()`.

**Quem fecha:** `fecha_por: prova` — a Aceitacao reproduz nesta maquina (Z: por `subst`) e prova o teste verde sem
criar nada na Z:. Sem `casador`: nao gera erro na telemetria.

### Causa raiz (simbolos abertos)
- `src/server/app/scratch_test.go::TestEnsureWorkingVolumeFallbackWhenUnavailable` (L100-125),
  `::TestAcquireGameJobTriggersEnsureWorkingVolume` (L127-145), `::TestEnsureWorkingVolumeRevertsReadyDir`
  (L166-181) — simulam "volume indisponivel" com os literais `Z:\godsend-temp-unmounted-device\{proc,torrent-dl}`
  (L105, L107), `Z:\godsend-temp-unmounted\{proc,torrent-dl}` (L131, L133) e `Z:\godsend-temp-unmounted\ready` (L172).
  So sao indisponiveis se a letra Z: nao existir.
- `src/server/app/config.go::validateDirWritable` (L464) — `os.MkdirAll(dir)` e grava `.probe_<pid>_<ns>.tmp`; erro em
  qualquer um = indisponivel. Com Z: montada e gravavel, `MkdirAll` CRIA a pasta na Z: e devolve nil.
- `src/server/app/app.go::EnsureWorkingVolume` (L258-316) — 1o ramo: `TempDir` invalido e diferente do default ->
  reverte `TempDir` para `ToolsDir/Temp`, e `TorrentTempDir`/`ReadyDir` so se `filepath.VolumeName` for o mesmo do
  volume que falhou; devolve o `TempDir` antigo. 2o ramo (`TempDir` ok): reverte `TorrentTempDir` e `ReadyDir`
  invalidos sem olhar volume; devolve "". Com Z: valida nada reverte -> os 3 asserts falham (as mensagens do doc).
- `src/server/app/app.go::AcquireGameJob` (L318-330) — chama `EnsureWorkingVolume` sob o lock; o teste 2 so herda a
  falha.
- Go 1.26.6 `os.MkdirAll` (`$GOROOT/src/os/path.go`, lido): `Stat(path)` falha -> recursa no pai; pai existente que NAO
  e diretorio -> `PathError{mkdir, ENOTDIR}`. Logo `<arquivo>\proc` nunca e criavel, em Windows e Linux.

### Provas (comando literal -> resultado)
- `sed -n 100,181p src/server/app/scratch_test.go` -> os 5 literais `Z:\...` nas linhas acima.
- `Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='Z:'"` hoje (2026-12-18) -> vazio; `Test-Path
  'Z:\godsend-temp-unmounted'` -> False. A Z: do dia 15 (DriveType 3, com `.rbminerva`/`roms`, de outro projeto)
  sumiu; o bug continua: reaparece sempre que uma Z: existir (prova da falha no doc acima, rc 1 em `godsend/app`).
- `grep -rnE '"[A-Z]:(\\\\|/)' --include=*_test.go src` -> fora do `scratch_test.go`, so `queue_store_test.go`
  (D:/E: como string gravada na fila, sem acesso a disco), `staging_windows_test.go` (raizes falsas numa struct) e
  `services/pipeline/fat_directory_test.go` (`E:\Games\Jogo` so em calculo de manifesto). Nenhum depende da letra
  existir ou nao: nao ha variante irma.
- Planning NAO rodou `go test` (criaria pastas na Z: se ela existisse, e a regra da etapa e nao rodar).

### Hipoteses descartadas (e por que)
- **Corrigir em `EnsureWorkingVolume`** (detectar "volume desmontado" de outro jeito): descartada — com Z: real e
  gravavel o volume ESTA disponivel; reverter seria errado em producao. O defeito e a premissa do teste.
- **Procurar em tempo de teste uma letra livre (Z..D)**: descartada — continua dependente da maquina (corrida com
  montagem, letras todas ocupadas) e so vale no Windows; a pasta-sob-arquivo e deterministica e fica dentro do
  `t.TempDir()`.
- **`t.Skip` quando Z: existir**: descartada — esconde a cobertura justamente na maquina do pipeline.
- **Caminho UNC inexistente (`\\nao-existe\share`)**: descartada — `MkdirAll` em UNC faz rede/timeout (lento) e nao
  existe no Linux.

### Tarefas
- [ ] `scratch-test-caminho-indisponivel-portavel` (implementacao) — `src/server/app/scratch_test.go`: nos 3 testes,
  criar um arquivo `root/volume-indisponivel` e usar subpastas dele como `TempDir`/`TorrentTempDir`/`ReadyDir`
  invalidos — prova: `go test -count=1 ./app/` verde sem Z: e com `subst Z:`, e nada criado na Z:.

Limpeza das pastas `Z:\godsend-temp-unmounted*` do dia 15: nao e do pipeline (a Z: nem existe hoje); do dono, se
reaparecerem.

### Plano de teste
- **Offline (sem slot):** `go test -count=1 ./app/` e `go test -count=1 ./...` em `src/server` -> rc 0;
  `grep -n 'Z:' src/server/app/scratch_test.go` -> nada.
- **T2 reproducao como o usuario:** dispensada — o bug e do harness de teste Go, sem caminho de usuario nem UI. O
  "caminho de quem achou" e rodar o T3 numa maquina com Z: montada; ver Roteiro E2E.
- **Controle positivo:** com `subst Z: <pasta temporaria>` (so se a letra Z: estiver livre), na base sem o fix:
  `go test -count=1 -run 'TestEnsureWorkingVolume|TestAcquireGameJobTriggersEnsureWorkingVolume' -v ./app/` -> 3
  `--- FAIL` (mensagens do doc) e `godsend-temp-unmounted*` criadas na pasta do subst.
- **T3 regressao direcionada:** `go test -count=1 ./...` em `src/server` (os outros testes de `app/` e `pipeline/`
  nao mudam); `TestEnsureWorkingVolumeWhenValid` continua passando.

### Sessoes seguintes
- dev: effort low, ultrathink nao — troca mecanica de literais num arquivo de teste, com o porque ja verificado.
- teste (Aceitacao, lote): sem sessao de teste da task; a validacao e o `go test` acima.

## Roteiro E2E

Bug de harness de teste Go: nao ha caminho de usuario nem UI (T2 pela UI dispensada por isso). O caminho de quem achou e rodar o T3 numa maquina com uma unidade Z: montada.

**Preparo (so se a letra Z: estiver livre: `Test-Path Z:\` -> False; se existir, nao use subst e registre que a Z: real ja e o cenario):** `$d = New-Item -ItemType Directory "$env:TEMP\zprobe-$PID"`; `subst Z: $d`. Desfazer no fim, inclusive em erro: `subst Z: /D` e remover `$d`.

**Controle positivo (base sem o fix, pasta do `deploy --at-base`):** em `<cache>\src\server`: `go test -count=1 -run 'TestEnsureWorkingVolume|TestAcquireGameJobTriggersEnsureWorkingVolume' -v ./app/` -> 3 `--- FAIL` (`TestEnsureWorkingVolumeFallbackWhenUnavailable` 'expected failed volume Z:\godsend-temp-unmounted-device\proc, got', `TestAcquireGameJobTriggersEnsureWorkingVolume` 'did not revert unavailable TempDir', `TestEnsureWorkingVolumeRevertsReadyDir` 'did not revert unavailable ReadyDir') e `Get-ChildItem $d` mostra `godsend-temp-unmounted` e `godsend-temp-unmounted-device`. Apague essas duas pastas de `$d` antes do passo seguinte.

**Com o fix (lane):** o mesmo comando em `src\server` da lane -> todos PASS, e `Get-ChildItem $d` vazio (nada criado na Z:). `grep -n 'Z:' src/server/app/scratch_test.go` sem linhas.

**Regressao direcionada:** `go test -count=1 ./...` em `src\server` da lane, com a Z: do subst ainda montada e depois sem ela -> rc 0 nas duas; `npm --prefix src/electron-app run test:safety` sem fail novo (nao deveria mudar: so um _test.go mudou).

## Concluída pela prova em 2026-12-20

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.156 (tag `publicado/2.12.156`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Sem `casador`: nada a reabre sozinha; um erro novo vira bug novo na triagem.
