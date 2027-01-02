---
tipo: implementacao
demandas: [ftp-envio-dos-scripts-da-aurora-diz-pronto-com-arquivo-cortado_2026-12-31T20-31]
depende_de: []
integrado_em: 673b3572db8d4cd684fabb1c7842228e2b159d8f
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
- (revisão, rodada 1) Num servidor FTP sem `SIZE`, o envio dos scripts passa de `Ready` a `Error`, com o texto "O arquivo não chegou inteiro... confira se há espaço livre" (sonda `real folder, console without SIZE`). O upload não tem o fallback por `LIST` que o download tem: `client.go::checkStoredSize` usa só `SIZE`, e `manager.go::lookupRemoteFileSize` cai no `LIST`. Os outros uploads (`uploadFile`, `uploadDirRecursive`) já se comportam assim. O FtpDll.xex da Aurora que vem com o app tem o `SIZE` (handler `0x85012578`, em `docs/bugs/descartado/ftp-listagem-omite-arquivo-de-2-gib-ou-mais-investigacao_2026-12-30T23-57/`), e um console real já respondeu a ele (erro 17988). Não há console conhecido sem `SIZE`, por isso fica sem cenário.
- (revisão, rodada 1) Quando o `Walk` do `uploadDirSimple` falha porque a pasta local não existe, a tela mostra o texto genérico de rede ("Não foi possível concluir a operação no seu Xbox 360 pela rede..."), e o problema é no PC (sonda `msg_probe.cjs`). Com acesso negado, o texto vai para o do antivírus, que está certo. A pasta sumir entre o `ReadDir` e o `Walk` não tem gatilho real conhecido.
- (revisão, rodada 1) `scripts_whole_file_test.go:44`, `:65` e `:69` leem `s.files` sem o `s.mu`, e os helpers `has`/`count` de `move_game_test.go` usam o lock. O job já terminou quando o teste lê, então não há falha. Com `-race` a leitura poderia ser apontada, mas o detector não roda nesta máquina (`CGO_ENABLED=0`, sem gcc).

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

## Revisao (rodada 1)

**Resultado:** aprovada. Os três caminhos do envio dos scripts conferem o tamanho gravado, o `550` continua cru nos três, e o envio inteiro fica igual ao da base. Provado com a pasta `aurora-scripts/` real contra o fix e contra a base.

### Achados
- **menor** `scripts_whole_file_test.go:75`: o teste do erro cru do `Stor` cobre só o arquivo solto (`GODSend.ini`). Se o `Stor`+`confirmStored` do `state.lua` (`manager.go:1182-1185`) ou o da subpasta (`manager.go:1529-1532`) virar `storeAndConfirm`, o `550` dali passa a `errFileNotStored`, e os 4 testes continuam verdes (mutantes M3 e M4 em `mutantes.txt`). O código de hoje está certo nesses dois caminhos: a sonda mostra `patch state.lua: ...550...` e `upload Icon: ...550...` sem o texto do `errFileNotStored`. A task pedia o caso `550` só com o `GODSend.ini`, por isso o achado não reprova. Se o dev mexer de novo nesse trecho, vale acrescentar um subteste `550` com `state.lua` e outro com `sub/a.lua`.

### O que rodou
- `go test -count=1 -run Scripts ./infrastructure/ftp/ -v` (em `src/server`, a validação da task): os 4 testes e os 3 subtestes de corte dão `--- PASS`, `ok godsend/infrastructure/ftp 1.531s`. O log dos cortes mostra `FTP UPLOAD /Hdd1/S/<arquivo>: upload incompleto de <arquivo>: destino tem 500 bytes; esperado 1000` para `main.lua`, `state.lua` e `sub/a.lua`.
- Contraprova dos testes do dev contra a base: `go test -count=1 -overlay C:/projects/.pg-xbox360/reports/TASK-0060-revisao/overlay_base_only.json -run Scripts ./infrastructure/ftp/ -v`, com o `manager.go` de `origin/main` (`7fa86bd6`) por `git show`. Os 3 subtestes de corte falham com `state = Ready, error = ""; want Error (console kept 500 of 1000 bytes)`, e o do `Walk` falha com `uploadDirSimple on a missing local folder returned nil`. O inteiro e o `550` passam. Saída em `reports/TASK-0060-revisao/contraprova_base.txt`.
- Sonda `reports/TASK-0060-revisao/zz_rev_probe_test.go`, posta no pacote por `-overlay` (`overlay_fix.json` = lane; `overlay_base.json` = `manager.go` da base). Ela roda o `doUploadScripts` sobre uma cópia da `aurora-scripts/` real da lane: 10 arquivos, com `Icon/`, e o `state.lua` em CRLF. Saída em `sonda_saida.txt`.
  - Pasta real, console que guarda metade: com o fix, `Error` com `upload GODSend.ini: O arquivo não chegou inteiro...`. Na base, `Ready`, `error=""`, com os 10 arquivos cortados: é o sintoma do bug.
  - `state.lua` real sozinho, cortado: com o fix, `Error` com `patch state.lua: <errFileNotStored>`. Na base, `Ready`.
  - `Icon/` real sozinha, cortada: com o fix, `Error` com `upload Icon: <errFileNotStored>`. Na base, `Ready`.
  - Pasta real inteira: `Ready` nas duas versões, com os 9 arquivos byte a byte iguais. O `state.lua` mudou só em `BRAIN_IP = "192.168.0.10"` e `PORT = "8080"`.
  - `550 "Could not create file"` com `main.lua`, com `state.lua` e com `Icon/`: o mesmo texto cru nas duas versões (`upload main.lua: 1 error occurred: * 550...`, `patch state.lua: ...550...`, `upload Icon: ...550...`), sem o `errFileNotStored`.
  - Arquivo de 0 byte e pasta vazia: `Ready` nas duas versões.
  - Console sem `SIZE`: com o fix, `Error`; na base, `Ready`. Ver `## Observações`.
- Mutantes (`mutantes.txt`, cada um num `manager.go` do `reports/`, por `-overlay`):
  - M1, arquivo solto com `storeAndConfirm`: falha `TestUploadScriptsKeepsTheRawStorError`;
  - M2, `state.lua` conferido pelo tamanho local (`len(data)`): falha `TestUploadScriptsWholeIsReady`;
  - M3, `storeAndConfirm` no `state.lua`, e M4, `storeAndConfirm` na subpasta: os 4 testes passam (achado menor acima).
- `node reports/TASK-0060-revisao/msg_probe.cjs <lane>/src/electron-app/infrastructure/userFriendlyError.js`, com `env -u ELECTRON_RUN_AS_NODE`: o `formatErrorForUser` tira "O arquivo não chegou inteiro ao Xbox 360... tente de novo." com os prefixos `upload GODSend.ini: `, `patch state.lua: ` e `upload Icon: `. O `550` dá o mesmo texto genérico de rede de antes.
- `go vet ./...`: saída 0.
- `go test -count=1 ./...` (em `src/server`): saída 0, os 15 pacotes `ok` (`infrastructure/ftp` em 24.460s).
- `python C:\projects\pipeline-global\skill\scripts\pipeline.py --projeto C:\projects\Downloader-XBOX360-XEX-HDD-Games build --bug TASK-0060`: `exit=0`. O build-server x64/ia32 e o `godsend.exe` foram verificados, e o `tsc` e o `renderer:typecheck` passaram sem erro.
- `git status --porcelain` na lane ficou vazio depois de cada sonda.

### Regressao conferida
- Envio inteiro com os scripts reais (Configurações, Home e Browse usam o mesmo IPC `xbox:ftp-scripts` e o mesmo job): `Ready` e bytes iguais, nas duas versões (sonda).
- O `550` do console no `j.Error` e na telemetria (o `casador` `upload GODSend.ini: 550` do bug vizinho): o texto cru é o mesmo na base e no fix, nos três caminhos (sonda). O teste do dev cobre o arquivo solto.
- Chamadores (`git grep -n "uploadPatchedStateLua\|uploadDirSimple\|doUploadScripts\|UploadScripts("`):
  - `doUploadScripts` só tem o `UploadScripts` como chamador, e este só o `handleFTPUploadScripts` (`handlers_ftp_manager.go:386`);
  - `uploadPatchedStateLua` e `uploadDirSimple` só têm o `doUploadScripts`;
  - as assinaturas não mudaram.
  - No Electron, `xboxFtpHandlers.ts::waitForScriptsJob` devolve o `job.error` quando o job dá `Error`. O `fail` faz o `reportError` com o texto cru e devolve o `formatErrorForUser` (aberto).
- Os outros caminhos do `ftp/` (`storeAndConfirm`, `uploadFile`, `uploadDirRecursive`, `doMoveGame`, lote): o diff não toca neles, e os testes do pacote dão `ok`.
- Biblioteca `jlaffaye/ftp` v0.2.0 (aberta no cache de módulos):
  - `Login` passa para `TYPE I`, então o tamanho local e o gravado se comparam sem conversão de fim de linha;
  - `StorFrom` junta os erros em `multierror`, e isso explica o `1 error occurred` do console falso.
- `npm --prefix src/electron-app run test:safety` não rodou: o diff não toca em nenhum arquivo do Electron. O `tsc` e o `renderer:typecheck` do build passaram.
