---
tipo: implementacao
demandas: [ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40]
depende_de: []
---
# Envio dos scripts da Aurora: o erro do console diz se a pasta de destino existe e quais unidades o FTP mostra

Demanda: [[ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40]]. Leia a secao
`## Planejamento` do doc antes de comecar (provas do `FtpDll.xex` e dos logs dos clientes), e tambem a secao
`## Revisao do planejamento (rodada 1)`, que explica por que a lista de unidades e lida ANTES do envio.

## Objetivo

Hoje, quando o console recusa o primeiro arquivo (`upload GODSend.ini: 550 "Could not create file"`), o erro nao diz se a
pasta de destino existia. Depois desta task, o `j.Error` do job de envio dos scripts continua comecando com o texto de hoje
(o `casador` do bug, `upload GODSend.ini: 550`, tem de continuar casando) e ganha no fim um sufixo fixo, em ASCII:

```
upload GODSend.ini: 550 "Could not create file" [destino: pasta nao existe; unidades: Usb0]
upload GODSend.ini: 550 "Could not create file" [destino: pasta existe; unidades: Hdd1, Usb0]
```

A task seguinte (`scripts-da-aurora-procuram-a-aurora-fora-do-hdd1`) depende desse texto **exato**
(`[destino: pasta nao existe;` e `[destino: pasta existe;`): nao mude a grafia sem mudar a dela.

## O que mudar

- `src/server/infrastructure/ftp/manager.go::doUploadScripts`:
  - **Logo depois de conectar, antes do `MkdirAll`**, ler as unidades com `c.List("")`. Depois do login a pasta atual da
    Aurora e a raiz, e ela ignora o caminho do `LIST` (`AGENTS.md`, `ftp/`); `ListDrives` e o teste de conexao ja leem a
    raiz assim. Guarde so os nomes das pastas (`goftp.EntryTypeFolder`), na ordem da listagem, separados por `, `. Se o
    `LIST` falhar, guarde `?` e **siga o envio**: essa leitura nunca faz o envio falhar.
  - **Nao leia as unidades depois do `550`.** O motivo esta no `FtpDll.xex`:
    - o `PASV` reaproveita o socket de escuta da sessao (`0x85011e78`: com o campo `+8` diferente de `-1`, responde a
      mesma porta sem criar outro), e esse socket so e fechado no fim da sessao (`0x8501353c`);
    - o `STOR` recusado responde `550` sem aceitar a conexao de dados que o cliente ja abriu (`0x85012a1c`). O
      `jlaffaye/ftp` disca a porta de dados antes de mandar o `STOR` (`ftp.go::cmdDataConnFrom`).

    Um `LIST` na mesma sessao depois do `550` pode receber do `accept` a conexao velha. O cliente ficaria lendo uma
    conexao que a Aurora nunca aceita, e o `jlaffaye/ftp` v0.2.0 nao poe prazo de leitura. O job ficaria preso com o
    semaforo do console (`client.go::acquireIP`), e todo FTP seguinte com esse console esperaria. Depois do `550`, so
    comandos do canal de controle.
  - Nos tres pontos que hoje poem `JobError` por falha de envio (arquivo solto, `state.lua` via `uploadPatchedStateLua`,
    subpasta via `uploadDirSimple`), quando o erro for uma resposta `550` do console, acrescente ao texto o sufixo de um
    helper novo, por exemplo `scriptsDestDiagnosis(c, remotePath, drives) string`:
    - deteccao com `errors.As(err, &tpErr)` (`*textproto.Error`) e `tpErr.Code == 550`. A Aurora responde o `550` antes da
      conexao de dados, e o `jlaffaye/ftp@v0.2.0` devolve esse tipo em `cmdDataConnFrom` depois de ler a resposta (a
      conexao de controle continua usavel). Uma resposta depois dos dados viria embrulhada num `*multierror.Error`
      (`1 error occurred:`), que o `errors.As` tambem desembrulha;
    - `c.ChangeDir(remotePath)`: ok -> `pasta existe`; erro `*textproto.Error` com `Code == 550` -> `pasta nao existe` (no
      `FtpDll.xex` o `CWD` chama `GetFileAttributesA` e responde `550 No such directory` quando ele falha, prova no doc).
      **Qualquer outro erro** (conexao caiu, resposta que nao e 550) -> sem sufixo, e o erro original sai como hoje. O
      diagnostico nunca troca nem esconde o erro original;
    - `unidades: <lista lida no inicio>` (ou `unidades: ?`).
  - **Monte o texto inteiro (com o sufixo) antes de por `j.State = JobError`.** Hoje os tres pontos poem o estado antes
    do texto (`manager.go`, l. 1111-1112, 1119-1120 e 1133-1134). O Electron (`xboxFtpHandlers.ts::waitForScriptsJob`) le
    `/ftp/jobs` a cada 500 ms e devolve `job.error` assim que ve `Error`. Com o `CWD` do diagnostico no meio, ele leria o
    texto sem o sufixo, e a task seguinte nao procuraria a Aurora. Ordem: calcule o texto, faca `j.Error = texto`, depois
    `j.State = JobError`.
- Nao use a resposta do `MKD`: no `FtpDll.xex` ele responde `550 Cannot create directory` tambem para pasta que ja existe
  (`CreateDirectoryA` falha com "ja existe"). Por isso `client.go::MkdirAll` ignora o retorno, e isso continua certo.
  Nao mude `MkdirAll` (outros chamadores).
- Sem IP no texto (vai para a telemetria pelo `reportError` do Electron).
- Esta task roda depois de [[ftp-envio-dos-scripts-da-aurora-diz-pronto-com-arquivo-cortado_2026-12-31T20-31]], que muda
  os mesmos tres pontos para `Stor` + `confirmStored`: parta do codigo que ela deixou e mantenha o texto cru do `550`. O
  erro do `confirmStored` (`errFileNotStored`) nao e `*textproto.Error` e nao ganha sufixo.
- `AGENTS.md`, linha do `ftp/`: registre tres coisas:
  - o `MKD` da Aurora responde `550` tambem para pasta que existe;
  - a prova de que a pasta existe e o `CWD`;
  - depois de um `STOR` recusado nao se abre outro canal de dados na mesma sessao, porque o `PASV` reaproveita o socket
    de escuta e a conexao que o cliente abriu para o recusado continua na fila dele.
- `CHANGELOG.md` (`[Unreleased]`, `### Fixed`), sem subir versao (manual do projeto).

## Teste que prova

O teste fica em `src/server/infrastructure/ftp/scripts_dest_test.go` (novo). Todo teste tem `Scripts` no nome, porque a
validacao roda `-run Scripts`. Ele usa o console falso `auroraConsole` de `move_game_test.go`, estendido com um modo
**opcional** (campo novo; sem ele o falso se comporta como hoje, que e o que os outros testes usam). Por exemplo:

- com `strictDirs`, o `STOR` cuja pasta pai nao existe (nenhum arquivo do falso dentro dela) responde
  `550 "Could not create file"` **antes** do `150`: fecha o `dataLn` sem `Accept` e nao guarda nada. Nao use o `storReply`
  de hoje para isso. Ele responde depois da conexao de dados, e o erro vira
  `upload GODSend.ini: 1 error occurred:\n\t* 550 ...` (prova na revisao do plano do bug do arquivo cortado), que nao e o
  texto de producao;
- um segundo campo (por exemplo `storRefuse`) faz todo `STOR` responder o mesmo `550` antes do `150`, para o caso da pasta
  que existe.

O `startAuroraConsole` ja poe os arquivos em `/Usb0/Games/Halo 3`, entao o `LIST` da raiz devolve `Usb0`. Casos:

1. Com `strictDirs`, envio para `/Hdd1/Aurora/User/Scripts/Utility/GODSend`: `JobError`, e o `j.Error` comeca com
   `upload GODSend.ini: 550` e termina com `[destino: pasta nao existe; unidades: Usb0]`. O falso recebeu um `LIST` so
   (`s.lists == 1`: o do inicio, nenhum depois do `550`).
2. Com `storRefuse` e um arquivo do falso dentro de `/Usb0/Aurora/User/Scripts/Utility/GODSend` (o `CWD` acha a pasta),
   envio para essa pasta: o texto termina com `[destino: pasta existe; unidades: Usb0]`.
3. Console que aceita tudo (sem os campos novos): `Ready`, sem sufixo, com os arquivos guardados (regressao).
4. Erro que nao e `550` (por exemplo o `STOR` respondendo `451` antes do `150`, ou a conexao cortada no `STOR`): o
   `j.Error` sai sem sufixo.

Contra o codigo de hoje os casos 1 e 2 tem de falhar (o sufixo nao existe).

## Plano de teste da task (modo lote: o dev valida sozinho)

- `go test -count=1 -run Scripts -v ./infrastructure/ftp/` em `src/server`: os quatro casos verdes e listados na saida
  (`no tests to run` nao e verde).
- `go test -count=1 ./...` em `src/server`: sem falha nova.
- O build do helper (`build`) sai 0.
- O caminho do cliente pela UI fica para a Aceitacao (`## Roteiro E2E` do doc).

## Estado

2027-01-02 (dev, execucao 20270101-2216):

- Aberto: `manager.go::doUploadScripts` (tres pontos de `JobError` por envio: arquivo solto com `Stor` + `confirmStored`,
  `uploadPatchedStateLua`, `uploadDirSimple`; hoje o estado vem antes do texto), `client.go::MkdirAll` (ignora o `MKD`),
  `manager.go::ListDrives`/`List` (raiz lida com `c.List`), `jlaffaye/ftp@v0.2.0 ftp.go::cmdDataConnFrom` (disca a porta
  de dados, manda o comando e, com resposta que nao e 125/150, fecha a conexao e devolve `*textproto.Error`) e
  `::ChangeDir` (`cmd(250, "CWD")`: resposta 550 vira `*textproto.Error`).
- Descoberta que o plano nao dizia: `net/textproto.Error.Error()` (Go 1.26.6) e `fmt.Sprintf("%03d %q", ...)`. O console
  manda `550 Could not create file` e o texto no job/log sai `550 "Could not create file"`: o falso novo responde sem aspas.
- Feito: `scripts_dest_test.go` (4 testes com `Scripts` no nome; caso 1 cobre os tres pontos) e, em `move_game_test.go`,
  os campos opcionais `strictDirs`/`storRefuse` + `auroraConsole::storRefusal` (recusa antes do `150`, fecha o `dataLn` sem
  `Accept`). Contraprova no codigo de hoje (`go test -count=1 -run Scripts -v ./infrastructure/ftp/`): caso 1 (3 subtestes)
  e caso 2 FALHAM (texto sem sufixo); casos 3 e 4 passam; os 4 testes antigos de scripts passam.
- (2027-01-02) Fix, docs e validacao feitos (secoes abaixo). Proximo: `entregar --bug TASK-0066` (abre a revisao).

## Correcao (pipeline 20270101-2216, rodada 1)

- `manager.go::doUploadScripts`: le as unidades (`scriptsDrives`) logo depois de conectar, antes do `MkdirAll`; os tres
  pontos de erro de envio passam pelo closure `fail`, que monta `texto + scriptsDestDiagnosis(...)` em `j.Error` e so
  depois poe `j.State = JobError` (o `waitForScriptsJob` do Electron devolve o erro assim que ve `Error`).
- `manager.go::scriptsDrives` (novo): `c.List("")` na raiz, so pastas, na ordem, separadas por `, `; `?` se o `LIST`
  falhar (loga e segue).
- `manager.go::scriptsDestDiagnosis` (novo): so para `*textproto.Error` 550 (`isFTPReply`, via `errors.As`); `CWD` ok ->
  `pasta existe`, 550 -> `pasta nao existe`, outro erro -> sem sufixo. So canal de controle depois do 550.
- `AGENTS.md` (linha do `ftp/`): MKD da Aurora responde 550 para pasta que existe; a prova e o `CWD`; nada de canal de
  dados novo depois de `STOR` recusado (PASV reaproveita o socket de escuta). `CHANGELOG.md`: entrada em `### Fixed`.

## Validacao

2027-01-02, lane wt-1, branch `bugfix/TASK-0066` (fix em `289b8a0a`):

- `cd src/server && go test -count=1 -run Scripts -v ./infrastructure/ftp/` -> `ok`, 8 testes / 18 resultados PASS, entre eles
  os quatro casos da task:
  1. `TestScriptsRefusedFileSaysTheFolderIsMissing` (`GODSend.ini`, `state.lua`, `sub/a.lua`): `j.Error` exato
     `upload GODSend.ini: 550 "Could not create file" [destino: pasta nao existe; unidades: Usb0]` (e `patch state.lua: ...`,
     `upload sub: ...` com o mesmo sufixo); `s.lists == 1` e `s.listsRefused == 0` (nenhum `LIST` depois do `STOR` recusado);
  2. `TestScriptsRefusedFileSaysTheFolderExists`: `... [destino: pasta existe; unidades: Usb0]`;
  3. `TestScriptsWholeUploadIsReadyWithoutDiagnosis`: `Ready`, `Error` vazio, arquivos guardados;
  4. `TestScriptsErrorThatIsNotA550HasNoDiagnosis` (`451` antes do `150`; console guarda metade -> `errFileNotStored`;
     `STOR` 550 com a conexao caindo no `CWD`): texto sem sufixo, igual ao de antes.
- Contraprova no codigo de antes (commit `c0bd9e6e`, antes do fix): casos 1 (3 subtestes) e 2 FALHAM (texto sem sufixo).
- Mutacoes (revertidas com `git checkout`): ler as unidades depois do `550` -> caso 1 falha (`1 LIST, 1 after the refused
  STOR`); tratar qualquer erro do `CWD` como `pasta nao existe` -> caso 4 `connection drops on CWD` falha. A primeira
  mutacao passava com o teste da contagem so (o falso abre um listener por `PASV`): o falso ganhou `refused`/`listsRefused`.
- `cd src/server && go test -count=1 ./...` -> rc 0, 16 pacotes `ok`, nenhuma falha (antes de `listsRefused`; depois dele,
  `go test -count=1 ./infrastructure/ftp/` -> `ok`, unico pacote que usa o falso).
- `python pipeline.py ... build --bug TASK-0066` -> rc 0 (`godsend*.exe` verificados, `tsc` e `renderer:typecheck` ok).
