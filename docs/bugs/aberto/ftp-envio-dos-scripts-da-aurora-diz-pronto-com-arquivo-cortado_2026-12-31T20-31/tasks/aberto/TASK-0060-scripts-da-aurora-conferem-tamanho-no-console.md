---
tipo: implementacao
demandas: [ftp-envio-dos-scripts-da-aurora-diz-pronto-com-arquivo-cortado_2026-12-31T20-31]
depende_de: []
---
# O envio dos scripts da Aurora confere o tamanho gravado no console

Demanda: [[ftp-envio-dos-scripts-da-aurora-diz-pronto-com-arquivo-cortado_2026-12-31T20-31]]. Leia o `## Planejamento` do doc, que tem os símbolos abertos, as provas e o que foi descartado.

## Objetivo

Um script que chega cortado ao console termina o job `Upload Aurora Scripts` em `Error`, e não em `Ready`. O texto que a tela mostra é o `errFileNotStored`. O erro que o `Stor` já devolve hoje (ex.: `550 "Could not create file"`) continua chegando cru ao `j.Error`.

## O que mudar (`src/server/infrastructure/ftp/manager.go`)

1. `doUploadScripts`, arquivo solto (l. ~1122-1135): depois do `c.Stor` sem erro, `m.confirmStored(c, remotePath+"/"+entry.Name(), <tamanho do arquivo>)`. O tamanho vem do `f.Stat()` ou do `entry.Info()`. Em erro, `j.Error = fmt.Sprintf("upload %s: %v", entry.Name(), err)`, como hoje.
2. `uploadPatchedStateLua` (l. ~1148): `Stor` do conteúdo já modificado e depois `confirmStored` com `int64(len(content))`, e não com o tamanho do arquivo local, porque o patch muda o tamanho.
3. `uploadDirSimple` (l. ~1494): (a) quando o `Walk` passar um `err`, devolver esse erro em vez de `nil`, como faz o `uploadDirRecursive`; (b) nos arquivos, `Stor` e depois `confirmStored` com `info.Size()`.
4. **Não use `storeAndConfirm`/`uploadFile` nestes três pontos.** Eles trocam o erro do `Stor` por `errFileNotStored`. Com isso, o `550` viraria "confira se há espaço livre" e o `casador` `upload GODSend.ini: 550` do bug [[ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40]] deixaria de casar. Se usar um helper, ele faz `Stor` cru e depois `confirmStored`. Não mexa no `storeAndConfirm`, que outros caminhos usam.
5. Comentário no código citando `[[ftp-envio-dos-scripts-da-aurora-diz-pronto-com-arquivo-cortado_2026-12-31T20-31]]`.
6. `AGENTS.md`, linha do `ftp/` (l. 53): incluir o envio dos scripts (`doUploadScripts`) entre os caminhos que conferem o tamanho gravado, e registrar que ali o erro do `Stor` fica cru de propósito.
7. `CHANGELOG.md` `[Unreleased]` / `### Fixed` (não sobe versão).

## Teste que prova (`src/server/infrastructure/ftp/scripts_whole_file_test.go`, novo)

Use o `auroraConsole`, o `startAuroraConsole` e o `runJob` de `move_game_test.go`, como na sonda `evidencias/scripts_cortados_test.go.txt` do doc. **Todo teste novo tem `Scripts` no nome** (ex.: `TestUploadScriptsConfirmsTheStoredSize`): a validação roda `-run Scripts`, e hoje nenhum teste de `src/server` tem `Scripts` no nome. Com outro nome, o comando sai `ok` com `no tests to run` e não prova nada. Cada caso usa uma pasta de scripts **só com o arquivo do caminho testado**, porque o `ReadDir` é alfabético e o primeiro erro para o job:

- corte (`storeHalf: true`) só com `main.lua`; só com `state.lua` (serverIP `1.2.3.4`); só com `sub/a.lua`. Nos três: `j.State == JobError` e `j.Error` contém `errFileNotStored.Error()`;
- inteiro (console sem opções) com `main.lua`, `state.lua` (com as linhas `BRAIN_IP = "x"` e `PORT = "y"`) e `sub/a.lua`: `JobReady`, os bytes de `main.lua` e `sub/a.lua` iguais aos locais, e o `state.lua` guardado com `BRAIN_IP = "1.2.3.4"` e `PORT = "8080"`;
- `storReply: "550 Could not create file"` com um `GODSend.ini`: `JobError`, `j.Error` começa com `upload GODSend.ini: ` e contém `550`, e não contém o texto do `errFileNotStored`. Não compare com o texto inteiro do `casador`: o console falso responde o `550` depois da conexão de dados, e o `jlaffaye/ftp` v0.2.0 embrulha o erro (medido na revisão: `upload GODSend.ini: 1 error occurred:\n\t* 550 "Could not create file"`). A Aurora responde antes da conexão de dados, e em produção o texto sai `upload GODSend.ini: 550 "Could not create file"`;
- erro do `Walk` (item 3a): `m.uploadDirSimple(c, <pasta que não existe, dentro de t.TempDir()>, "/Hdd1/S/sub")`, com a conexão de `m.connect("127.0.0.1")` e `defer m.FTP.QuitConn(c)`, devolve erro. Hoje devolve `nil` (medido na revisão: `err=<nil>`), e com a correção devolve o `GetFileAttributesEx ...` do `Lstat`.

Contra o código de hoje, os três casos de corte e o caso do `Walk` têm de falhar (medido no planning: `estado=Ready ... main=500 state=500 sub=500 de 1000`; na revisão, os quatro falham na base e passam com a correção aplicada numa cópia do `manager.go`). O caso inteiro e o caso `550` têm de passar antes e depois.

## Plano de teste da task (modo lote: o dev valida sozinho)

- `go test -count=1 -run 'Scripts' ./infrastructure/ftp/ -v` em `src/server`: os casos acima. A saída tem de listar os testes novos (`--- PASS: TestUploadScripts...`); `no tests to run` não é verde.
- `go vet ./...` e `go test -count=1 ./...` em `src/server`: sem falha nova.
- `build` do helper com saída 0.
- O E2E pela tela é da Aceitação (`## Roteiro E2E` do doc).

## Observações

- `services/content/content.go::writeContentMarker` grava o `.godsend.json` com `conn.Stor`, sem conferir. Os três chamadores descartam o erro (`_ =`, l. 1063, 1173, 1187). Um marcador cortado só faz o `ScanInstalledContent` perder o nome, a fonte e o tamanho gravados pelo app: o `json.Unmarshal` falha e o item fica com o nome do cabeçalho. Não é "pronto" falso, e o efeito não foi medido. Fora desta task.
- `manager.go::downloadDirRecursive`/`::downloadSingleFile` usam `Retr` sem conferir, mas o único chamador de `downloadDirRecursive` é ela mesma (`grep -n "downloadDirRecursive(" manager.go`: l. 1443 e 1462). Parece código morto. Fora desta task.
- `doUploadScripts` ignora o retorno do `MkdirAll`. Isso é do bug `...could-not-create-file-investigacao_2026-12-30T15-40`: não mexa aqui.

## Correção (pipeline 20270101-2216, rodada 1)

Commit `6eefc91b`.

- `manager.go::doUploadScripts` (arquivo solto): `f.Stat()` antes do `c.Stor`. Depois do `Stor` sem erro vem `m.confirmStored(c, remotePath+"/"+nome, info.Size())`. Em erro: `j.Error = "upload <nome>: <erro>"`, como antes.
- `manager.go::uploadPatchedStateLua`: primeiro o `Stor` do conteúdo modificado, devolvendo o erro cru. Depois `confirmStored(..., int64(len(content)))`.
- `manager.go::uploadDirSimple`: o callback do `Walk` devolve o `err` em vez de `nil`. Nos arquivos, o `Stor` cru vem seguido de `confirmStored(..., info.Size())`.
- O código não usa `storeAndConfirm` nem `uploadFile`: o erro do `Stor` fica cru, de propósito. Também não mexe no `storeAndConfirm`. Os comentários citam `[[ftp-envio-dos-scripts-da-aurora-diz-pronto-com-arquivo-cortado_2026-12-31T20-31]]`.
- `AGENTS.md`, linha do `ftp/`: o envio dos scripts entra entre os caminhos que conferem o tamanho gravado. A linha registra também que o erro do `Stor` fica cru ali.
- `CHANGELOG.md`, `[Unreleased]` / `### Fixed`: entrada nova.
- `scripts_whole_file_test.go` (novo) tem quatro testes:
  - `TestUploadScriptsFailsWhenTheConsoleKeepsHalf`, com os subtestes `main.lua`, `state.lua` e `sub/a.lua`;
  - `TestUploadScriptsWholeIsReady`;
  - `TestUploadScriptsKeepsTheRawStorError`;
  - `TestUploadScriptsDirReportsWalkError`.

## Validacao

- `go test -count=1 -run Scripts ./infrastructure/ftp/ -v` (em `src/server`): os 4 testes dão `--- PASS`, e os 3 subtestes de corte também. `ok godsend/infrastructure/ftp 1.560s`. O log dos cortes mostra `FTP UPLOAD /Hdd1/S/state.lua: upload incompleto de state.lua: destino tem 500 bytes; esperado 1000`, e o mesmo para `main.lua` e `sub/a.lua`.
- Contraprova contra a base, por `-overlay` (o `manager.go` de `HEAD~1` numa pasta temporária, sem escrever na lane): `go test -count=1 -overlay <tmp>/overlay.json -run Scripts ./infrastructure/ftp/ -v`.
  - Os 3 cortes falham com `state = Ready, error = ""; want Error (console kept 500 of 1000 bytes)`.
  - O caso do `Walk` falha com `uploadDirSimple on a missing local folder returned nil`.
  - O caso inteiro e o `550` passam.
  - Depois, `git status --porcelain` só mostrava as mudanças do fix.
- `go vet ./...`: saída 0, sem mensagens.
- `go test -count=1 ./...` (em `src/server`): saída 0, os 15 pacotes `ok`.
- `python pipeline.py ... build --bug TASK-0060`: saída 0 (build-server x64/ia32 verificados, `tsc` e `renderer:typecheck` sem erro).

## Estado

- Feito: a correção, os testes, `AGENTS.md`, `CHANGELOG.md` e a validação individual, toda verde.
- Próximo passo: `entregar --bug TASK-0060`, que abre a revisão do código.
