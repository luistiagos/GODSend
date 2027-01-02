---
resultado: passou
base: cb21aa9a9f7f1d991cd79700b6eca63e5a7577d3
---
# Aceitacao de xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55

TASK-0080, lote 1 de Aceitacao, execucao 20270101-2216, 2027-01-02. Roteiro: `## Roteiro E2E` do doc da demanda.
Ramo principal do lote `cb21aa9a` (TASK-0070 `499a7b2907`, TASK-0071 `7fa86bd6ac`, TASK-0072 `d5747ca17b`,
TASK-0073 `1f776ad0b0` conferidas com `git merge-base --is-ancestor`; de `cb21aa9a` ao HEAD da lane so muda `docs/`).
Base da execucao (controle positivo) `4307eb30e0`, compilada pelo `deploy --at-base` em
`C:\projects\.pg-xbox360\lanes\cache-4307eb30e049`.

Evidencia: `C:\projects\.pg-xbox360\evidencia\20270102-0358-aceitacao-TASK-0080\` (sondas `probe1.cjs`, `probe23.cjs`,
`passo5-ui.cjs`, `gosonda-*`; saidas em `base\`, `lane\` e nos `.log`/`.txt`).

## Binario em execucao

- Base: `npm start` em `cache-4307eb30e049\src\electron-app`; `Get-Process`: `electron.exe` e
  `godsend-windows-x64.exe` com `Path` em `C:\projects\.pg-xbox360\lanes\cache-4307eb30e049\...`. Fechado pelos PIDs (24752, 18312).
- Lane: `build --bug TASK-0080` do helper (rc 0; a lane nao tinha `dist\godsend-windows-x64.exe`) e app pelo `main.js`
  da lane (Playwright); `godsend-windows-x64` com `Path` `C:\projects\.pg-xbox360\lanes\wt-7\dist\godsend-windows-x64.exe`
  (`passo5-backend-em-execucao.txt`).

## Passo 1 — parada 11 (fora de NTFS) no pendrive real

Pendrive de teste serial `247700023090` = disco 2, `E:`, FAT32 (lock do pendrive criado e apagado). Script REAL de
`buildGuardedWindowsNtfsXeniaScript` (`formatDrive: false`, GUID de `mountvol E:\ /L`, tamanho da particao),
`Invoke-DiskpartScript`/`Invoke-SystemTool`/`New-Item`/`Set-Partition` trocados por funcoes que abortam, sem elevar,
`readLogTail(log, 2500)` -> `formatErrorForUser(..., { area: "drive-maintenance", driveRoot: "E:\\" })`. Nada foi gravado
no pendrive (log sem "abortado": o script parou na parada 11 antes de qualquer ferramenta).

| nome do script | base (sintoma) | lane |
|---|---|---|
| `godsend_xenia_ntfs_1798530892798.ps1` | "O Xbox 360 recusou o usuário ou a senha da conexão..." | "O seu pendrive ou HD (E:) não está em NTFS... Esta tentativa não apagou nada. Na tela “Preparar USB (Xbox One / Series)”, clique em Atualizar... (“Formatar e preparar do zero (NTFS)” ou “Formatar em NTFS (obrigatório)”)..." |
| `godsend_xenia_ntfs_1798000000001.ps1` | "Não foi possível concluir a verificação do seu pendrive ou HD (E:). Feche todas as pastas abertas dele..." | o mesmo texto de "não está em NTFS" |

Nos dois casos o log tem "e não em NTFS". Lane: sem "senha", sem `C:\`, sem `CategoryInfo`, cita a caixa, a tela e `(E:)`
(`base\passo1-*.json`, `lane\passo1-*.json`). **Controle positivo reproduziu; corrigido na lane.**

## Passo 2 — as 15 paradas

- Base (`probe23.cjs` com o `userFriendlyError.js` compilado da cache; os 15 `throw` de `ntfsXboxFormat.ts` no PowerShell
  5.1 com o `catch` real): nome sem 530 `total=15 geral=15 senha=0`; nome com 530 `total=15 geral=0 senha=15`
  (`base\passo2-3-base.txt`).
- Lane, mesma sonda: `total=15 geral=0 senha=0 vaza=0` nos dois nomes, cada parada com a orientacao do grupo dela
  (`lane\passo2-3-lane.txt`).
- Lane: `node --test tests/unit/ntfsXboxFormat.test.cjs tests/unit/userFriendlyError.test.cjs` -> tests 48 / pass 48 /
  fail 0, incluindo "cada throw do script NTFS, pelo catch do script no PowerShell, chega a tela com a propria orientacao"
  (`lane-passo2-node-test.log`).

## Passo 3 — orquestrador

Frases de `xboxOneSeriesUsbService.ts` com `reasons` reais (acesso nao liberado; layout com "precisa ser MBR ou GPT";
ACL com "Deny" e "S-1-15-2-1"):
- base: acesso -> texto geral; layout e ACL -> passam crus com MBR/GPT/Deny/S-1-15;
- lane: as tres com orientacao propria, sem S-1-15/Deny/GPT/MBR, iguais numa segunda passada (`passo2-3-*.txt`).

## Passo 4 — Fila (Go)

`user_error.go` copiado da base e da lane para `gosonda-base`/`gosonda-lane` na evidencia (`package main` + `main.go`),
`go run .` ali (nada gravado na pasta da base):
- base: `FTP upload: STOR F2A1B5309C: 426 Connection interrupted` e `Title 555308B6 falhou: arquivo 14013 ausente` ->
  texto de senha;
- lane: o primeiro -> "Não foi possível enviar o jogo para o seu Xbox 360...", o segundo volta igual;
  `530 Login incorrect`, `STOR default.xex: 530 not logged in` (senha), `HTTP 401`, `status 403` (download recusado)
  iguais a base (`gosonda-*.out.txt`).
- Lane: `go test -count=1 ./...` em `src/server` -> rc 0, 15 pacotes `ok`, nenhuma linha fora de `ok`/`no test files`
  (`lane-go-test-all.log`).

## Passo 5 — app da lane, tela “Preparar USB (Xbox One / Series)”

Playwright `_electron.launch` no `main.js` da lane (APPDATA isolado; o `config.json` compartilhado foi salvo e
restaurado depois dos `npm start`): menu "Mais opções e ferramentas" -> "Preparar USB (Xbox One / Series)". A tela
abre, lista "E: — USB DISK 2.0 (14.5 GB, rótulo "BADAVATAR") · FAT32 [Xbox 360]" e mostra "Formatar em NTFS
(obrigatório)". Preparar nao foi clicado (`passo5-tela-xbox-one-series.png`, print so da janela por `page.screenshot`;
`passo5-ui.json`).

## Regressao direcionada

- `node --test tests/unit/*.test.cjs` em `src/electron-app` (depois do `tsc` do helper) -> tests 841 / pass 841 / fail 0
  (`lane-unit-all.log`); `go test -count=1 ./...` verde (acima).
- `CmdletizationQuery_NotFound_*`: "particao que o Windows nao devolve no preparo do Xbox One/Series" e "particao que o
  Windows nao devolve: manda reiniciar..." passam.
- `formatErrorForUser("530 Login incorrect", { area: "ftp" })` na lane -> "O Xbox 360 recusou o usuário ou a senha da
  conexão..." (igual a base); `STOR F2A1B5309C` (area `queue`) na lane -> "A transferência para o Xbox 360 foi
  interrompida pela rede..." (base: senha).
- Logs (T4): o log do app da janela do passo 5 (`passo5-app.log`, 91 linhas) nao tem erro. O primeiro `npm start` da lane
  rodou sem `dist\godsend-windows-x64.exe` (so `ECONNREFUSED 127.0.0.1:8082`, backend ausente): ambiente, nao o fix;
  resolvido com o `build` do helper antes dos passos de app.

## Falta para concluir (dono)

Ver a tela real numa parada com UAC aceito (`fecha_por: dono`): o UAC vai para a area segura
(`PromptOnSecureDesktop 1`), que a sessao automatica nao aceita.
