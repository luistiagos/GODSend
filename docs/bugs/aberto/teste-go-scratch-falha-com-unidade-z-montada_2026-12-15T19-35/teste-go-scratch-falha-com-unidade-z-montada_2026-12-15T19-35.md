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
