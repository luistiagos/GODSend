---
tipo: implementacao
demandas: [teste-go-scratch-falha-com-unidade-z-montada_2026-12-15T19-35]
depende_de: []
integrado_em: cf3de1ef58774279a7717f783d1cd289b06edfc9
---
# Testes de app/scratch_test.go: trocar o caminho "indisponivel" Z:\ por um caminho que nunca se cria (pasta sob um arquivo)

## Objetivo

Os 3 testes de `src/server/app/scratch_test.go` que simulam "volume de trabalho indisponivel" usam caminhos fixos em
`Z:\godsend-temp-unmounted*\...`, assumindo que a unidade Z: nao existe. Numa maquina com Z: montada (subst, VHD,
disco) o caminho e criavel, `EnsureWorkingVolume` nao reverte e os testes falham; e a rodada CRIA pastas no disco Z:
do usuario. Fazer o caminho indisponivel ser deterministico e ficar dentro do `t.TempDir()`.

Doc do bug: `docs/bugs/<estado>/teste-go-scratch-falha-com-unidade-z-montada_2026-12-15T19-35/` (secao Planejamento).

## O que mudar (so teste; nenhum codigo de producao)

`src/server/app/scratch_test.go`:
- `TestEnsureWorkingVolumeFallbackWhenUnavailable` (L100-125): `invalidTemp` e `a.TorrentTempDir` (L105-107);
- `TestAcquireGameJobTriggersEnsureWorkingVolume` (L127-145): `invalidTemp` e `a.TorrentTempDir` (L131-133);
- `TestEnsureWorkingVolumeRevertsReadyDir` (L166-181): `invalidReady` (L172).

Como: no inicio de cada teste, criar um ARQUIVO comum dentro do `root := t.TempDir()` (ex.: `blocker :=
filepath.Join(root, "volume-indisponivel")`, `os.WriteFile(blocker, []byte("x"), 0644)`, `t.Fatal` se falhar) e
montar os caminhos invalidos como subpastas dele (`filepath.Join(blocker, "proc")`, `filepath.Join(blocker,
"torrent-dl")`, `filepath.Join(blocker, "ready")`). Um helper pequeno no proprio arquivo de teste e aceitavel se
evitar repetir as 4 linhas nos 3 testes; nada alem disso. Comentario curto citando `[[teste-go-scratch-falha-com-unidade-z-montada_2026-12-15T19-35]]`.

Por que funciona (verificado no planning):
- `app/config.go::validateDirWritable` faz `os.MkdirAll(dir)` e depois grava um `.probe_*`; erro em qualquer um ->
  `EnsureWorkingVolume` trata o dir como indisponivel.
- Go 1.26 `os.MkdirAll(blocker\proc)`: `Stat` do caminho falha, recursa no pai `blocker`, cujo `Stat` da arquivo ->
  `PathError{mkdir, ENOTDIR}`. Falha sempre, em Windows e Linux, sem tocar fora do `t.TempDir()`.
- `app/app.go::EnsureWorkingVolume`: no 1o ramo reverte `TorrentTempDir`/`ReadyDir` so se
  `filepath.VolumeName(...)` for igual ao do `TempDir` que falhou. Com tudo sob `root`, o volume e o mesmo (C: no
  Windows, "" no Linux) -> `TorrentTempDir` continua revertido, como o teste 1 espera. O 3o teste cai no 2o ramo
  (`ReadyDir` valido-se-diferente-do-default), que nao olha volume.
- `failedDir` devolvido e o proprio `a.TempDir` (string), entao `failed != invalidTemp` continua valendo com o novo
  caminho.

Nao mexer em `app/app.go` nem em `app/config.go`: o comportamento de producao esta certo; o defeito e so do teste.

## Teste que prova

- `go test -count=1 ./app/` em `src/server`: ok, sem Z: e COM uma Z: montada (ver validacao).
- `grep -n 'Z:' src/server/app/scratch_test.go` -> nenhuma linha.

## Plano de teste da task (offline)

1. Sem Z: (`Test-Path Z:\` -> False): `go test -count=1 ./app/` -> `ok godsend/app`.
2. Com Z: montada, SO se a letra estiver livre: `$d = New-Item -ItemType Directory "$env:TEMP\zprobe-<pid>"`;
   `subst Z: $d`; `go test -count=1 -run 'TestEnsureWorkingVolume|TestAcquireGameJobTriggersEnsureWorkingVolume' -v ./app/`
   -> todos PASS; `Get-ChildItem $d` -> vazio (nenhuma `godsend-temp-unmounted*`); no `finally`: `subst Z: /D` e
   remover `$d`. Se Z: ja existir na maquina, nao use subst: rode so o passo 1 e registre que a Z: real ja e o
   cenario (o teste deve passar e nao criar nada em Z:).
3. `go test -count=1 ./...` em `src/server` -> rc 0.

## Correcao (pipeline 20261218-1325, rodada 1)

- `src/server/app/scratch_test.go::unavailableDir` (novo helper): cria o arquivo `volume-indisponivel` no `t.TempDir()` e devolve uma subpasta dele (nunca criavel: ENOTDIR).
- `TestEnsureWorkingVolumeFallbackWhenUnavailable`, `TestAcquireGameJobTriggersEnsureWorkingVolume`, `TestEnsureWorkingVolumeRevertsReadyDir`: `Z:\godsend-temp-unmounted*` trocado por `unavailableDir(t, root, "proc"|"torrent-dl"|"ready")`. Nenhum codigo de producao alterado.

## Validacao

Em `src/server`:
- `go test -count=1 ./app/` -> `ok godsend/app` (rc 0).
- `go test -count=1 ./...` -> todos os pacotes `ok` (rc 0).
- `grep -n 'Z:' app/scratch_test.go` -> nenhuma linha.
- Z: livre; `subst Z: %TEMP%\zprobe-<pid>`; `go test -count=1 -run 'TestEnsureWorkingVolume|TestAcquireGameJobTriggersEnsureWorkingVolume' -v ./app/` -> 4 PASS, `ok godsend/app`; itens na pasta do subst: 0; `subst Z: /D` e pasta removida no finally.

Verde nos tres.

## Estado

Feito: correcao e validacao. Proximo passo: `entregar --bug TASK-0054`.
