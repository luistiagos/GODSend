---
resultado: passou
base: fb42ea91b8cf47a056b039e08a23a971813b729a
---
# Aceitacao de teste-go-scratch-falha-com-unidade-z-montada_2026-12-15T19-35

Lote 1, execucao 20261218-1325. Task integrada: TASK-0054 (cf3de1ef58, ancestral da base testada). A lane estava no
HEAD `cb468683` (`fb42ea91` + so um commit de docs, sem codigo). Evidencia bruta:
`C:\projects\.pg-xbox360\evidencia\20261218-1345-aceitacao-teste-go-scratch-unidade-z\` (`resumo.txt` e os arquivos
`1-` a `5-`).

Bug de harness de teste Go: sem caminho de usuario nem UI (T2 pela UI dispensada no planning); o roteiro e a secao
`## Roteiro E2E` da demanda.

## Preparo

`Test-Path Z:\` -> False (letra livre); `subst Z: %TEMP%\zprobe-36140` -> `Test-Path Z:\` = True. No fim:
`subst Z: /D`, `Test-Path Z:\` = False, pasta removida.

## Controle positivo (base da execucao 22baf7f9ef, `lanes\cache-22baf7f9efa9`, via `deploy --at-base`)

- `scratch_test.go` da base tem os 5 literais `Z:\godsend-temp-unmounted*` (L105, L107, L131, L133, L172).
- `go test -count=1 -run 'TestEnsureWorkingVolume|TestAcquireGameJobTriggersEnsureWorkingVolume' -v ./app/` -> rc 1,
  3 `--- FAIL` com as mensagens do doc: `expected failed volume Z:\godsend-temp-unmounted-device\proc, got`,
  `AcquireGameJob did not revert unavailable TempDir`, `EnsureWorkingVolume did not revert unavailable ReadyDir`
  (`1-base-controle-positivo.txt`).
- A pasta do subst ganhou `godsend-temp-unmounted` e `godsend-temp-unmounted-device` (o efeito colateral do bug).
  Apagadas antes do passo seguinte. **O sintoma reproduziu.**

## Ramo principal (lane, com TASK-0054)

- Mesmo comando com a Z: do subst montada -> rc 0, 4 `--- PASS` (`TestEnsureWorkingVolumeWhenValid`,
  `...FallbackWhenUnavailable`, `TestAcquireGameJobTriggersEnsureWorkingVolume`, `...RevertsReadyDir`), `ok godsend/app`
  (`2-lane-com-fix.txt`).
- Itens na pasta do subst depois: 0 (nada criado na Z:).
- Linhas com `Z:` no `src/server/app/scratch_test.go` da lane: 0.
- **Sinal do sintoma ausente e comportamento certo presente.**

## Regressao direcionada

- `go test -count=1 ./...` em `src\server` com a Z: montada -> rc 0, 12 pacotes `ok`; pasta do subst continua com 0
  itens (`3-go-test-all-com-Z.txt`).
- O mesmo sem a Z: (subst desfeito) -> rc 0, 12 pacotes `ok` (`4-go-test-all-sem-Z.txt`).
- `npm --prefix src/electron-app run test:safety` -> rc 0, 620 pass / 0 fail (`5-test-safety.txt`).
- T4 (logs do app): nao se aplica, o app nao foi aberto (a demanda so muda um `_test.go`).
