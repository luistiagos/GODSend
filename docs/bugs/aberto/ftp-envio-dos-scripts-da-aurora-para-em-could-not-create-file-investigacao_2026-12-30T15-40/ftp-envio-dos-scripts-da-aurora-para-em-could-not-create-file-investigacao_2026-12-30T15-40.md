---
casador: {texto: "upload GODSend.ini: 550", componente: "xbox-360-companion/electron-main"}
fecha_por: prova
tasks: [TASK-0066, TASK-0067, TASK-0077]
---

# Bug: enviar os scripts da Aurora por FTP para em `550 "Could not create file"` logo no primeiro arquivo (investigação)

- **Detectado em:** 2026-12-30 15:40 (UTC-3) (telemetria de produção)
- **Origem:** `xbox-360-companion/electron-main` (`src/electron-app/ipc/xboxFtpHandlers.ts`, `xbox:ftp-scripts`) e `src/server/infrastructure/ftp/manager.go::doUploadScripts`
- **Errors (serviço):** 18788, 18848; e 17151 (2.12.152, fechado na triagem anterior como caso avulso). 3 ocorrências
- **Classe:** inconclusivo
- **Severidade:** P3 - Baixo. Três ocorrências; envio de jogos por FTP é outro caminho.
- **Complexidade:** alta pelo critério do `docs/bugs/aberto/README.md` (FTP com o console)
- **Versões:** 2.12.152 e 2.12.166. A 2.12.168 revisou a conexão FTP automática, mas `doUploadScripts` ainda descarta o erro descrito abaixo.
- **Reincidência:** primeira vez como causa própria.

## Sintoma

Login aceito, e o primeiro arquivo da pasta falha:

```
FTP: Connected to <IP>
upload scripts failed path=/Hdd1/Aurora/User/Scripts/Utility/GODSend: upload GODSend.ini: 550 "Could not create file"
```

Os três usam o caminho padrão do app, `/Hdd1/Aurora/...` (`settingsService.ts:191`).

## Causa raiz

**Não provada.** Hipótese principal: a Aurora do cliente não está em `/Hdd1/Aurora` (console sem HD, ou Aurora no pendrive), a pasta não é
criada e o `STOR` falha.

O que está provado é por que o log não responde: `client.go::MkdirAll` (l. 172) ignora o retorno de cada `MakeDir`, e
`doUploadScripts` segue para o envio sem conferir se a pasta existe.

## Tarefas propostas

1. Antes de enviar, conferir se a pasta de destino existe depois do `MkdirAll`; se não, levar ao erro a resposta do `MKD` e a lista de
   unidades da raiz do FTP (sem IP).
2. Se a hipótese se confirmar, procurar a Aurora nas unidades listadas em vez de supor `Hdd1`, e dizer ao cliente onde ela está configurada.

## Critérios para fechar

- [ ] O erro diz se a pasta não existia ou se a escrita foi negada
- [ ] Causa provada com um caso novo

## Planejamento (pipeline 20270101-2216, 2027-01-01)

**Veredito:** corrigir — duas tasks de implementação: `scripts-da-aurora-erro-diz-se-a-pasta-existe` (Go: o erro do
`550` diz se a pasta de destino existe e quais unidades o FTP mostra) e `scripts-da-aurora-procuram-a-aurora-fora-do-hdd1`
(Electron: com a pasta inexistente, procura a Aurora com o `discoverAuroraRoot` que a biblioteca já usa, envia de novo
para ela e grava o caminho; sem Aurora achada, mensagem própria em vez da de rede).
**Complexidade:** alta — critério do `docs/bugs/aberto/README.md`: FTP com o console, e a segunda task atravessa IPC + UI.
**Severidade:** medio — o cliente com a Aurora fora do `Hdd1` não consegue enviar os scripts pelo app e recebe uma
mensagem que manda conferir a rede (que está funcionando). Há contorno (digitar o caminho certo em Configurações), e é um
subconjunto: 3 ocorrências em 3 clientes.
**Dependência:** depois de [[ftp-envio-dos-scripts-da-aurora-diz-pronto-com-arquivo-cortado_2026-12-31T20-31]], desta
mesma execução, que muda os mesmos três pontos de `manager.go::doUploadScripts`.
**Arquivos a alterar (reserva, por task, no plan.json):**
- `src/server/infrastructure/ftp/manager.go` — `doUploadScripts` + helper do diagnóstico (task 1)
- `src/server/infrastructure/ftp/move_game_test.go` — `auroraConsole` ganha unidades e `STOR`/`MKD` recusados em pasta que não existe (task 1)
- `src/server/infrastructure/ftp/scripts_dest_test.go` (novo) (task 1)
- `AGENTS.md` — linha do `ftp/`: o `MKD` da Aurora responde `550` também para pasta que existe; a prova é o `CWD` (task 1)
- `src/electron-app/ipc/xboxFtpHandlers.ts` — `xbox:ftp-scripts` (task 2)
- `src/electron-app/infrastructure/userFriendlyError.ts` — duas mensagens novas na área `ftp` (task 2)
- `src/electron-app/renderer/components/SettingsPage.tsx` — `handleFtpUpload` mostra o caminho novo no campo (task 2)
- `src/electron-app/tests/unit/xboxFtpHandlers.test.cjs`, `src/electron-app/tests/unit/userFriendlyError.test.cjs` (task 2)
- `README.md` — passo 4 da seção dos scripts (task 2, doc-sync)

### Causa raiz (símbolos abertos: `arquivo::simbolo` — faz X; em erro, Y)

**Provado:** o `550 "Could not create file"` é a Aurora não conseguindo criar o arquivo (`CreateFileA` falhou). **Não
provado, mas com evidência concreta num dos três clientes:** a pasta não existe porque a Aurora desse console não está em
`Hdd1` (ver Provas, cliente do erro 18848).

- `FtpDll.xex` (`src/electron-app/assets/badavatar-1.3/Aurora/Plugins/FtpDll.xex`, sha256 `4546fcd1...6bfda6`, o mesmo
  da investigação de [[ftp-listagem-omite-arquivo-de-2-gib-ou-mais-investigacao_2026-12-30T23-57]]), tabela de comandos em
  `0x85030f4c` (entradas de 12 bytes; `CDUP`, `CWD`, `DELE` antes do `FEAT` de `0x85030f70`):
  - `STOR` (`0x85012930`) — monta o caminho (`0x85010820`: absoluto se começa com `/`, senão `cwd + arg`), converte para
    dispositivo (`0x850107a0`: `/Hdd1/Aurora/x` -> `Hdd1:\Aurora\x`) e chama `0x85015320(path, 0x40000000, 0, 0, 2, 0, 0)`,
    a assinatura de `CreateFileA(GENERIC_WRITE, sem compartilhamento, CREATE_ALWAYS)`. **Em erro** (`-1`): responde `550`
    (`0x226`) `Could not create file`, sem o código do Windows. Falha quando a pasta ou a unidade não existe, e também
    com arquivo somente leitura, aberto por outro processo ou unidade protegida: a resposta não diferencia.
  - `MKD`/`XMKD` (`0x85010ff0`) — `0x85015b40(path, 0)` (`CreateDirectoryA`): ok -> `257 Directory created`; **em erro**
    -> `550 Cannot create directory`, inclusive para pasta que já existe. Por isso a resposta do `MKD` não serve de
    diagnóstico e `client.go::MkdirAll` ignorar o retorno está certo.
  - `CWD` (`0x85010970`) — `0x85015958(path)` (`GetFileAttributesA`): `-1` -> `550 No such directory`; sem o bit `0x10`
    -> `550 Not a directory`; senão `250 Current directory is %s`. **É a prova de que a pasta existe.** O argumento `/`
    tem ramo próprio (`0x8501098c`): `250 Current directory is /`, sem `GetFileAttributesA`.
  - `PASV` (`0x85011e58`) — se a sessão já tem socket de escuta (campo `+8` diferente de `-1`, `0x85011e78`), responde a
    mesma porta sem criar outro; o socket só é fechado no fim da sessão (`0x8501353c`). Com o `STOR` recusado (acima), a
    conexão de dados que o cliente já abriu fica na fila desse socket. *(acrescentado na revisão do plano)*
- `src/server/infrastructure/ftp/client.go::MkdirAll` (l. 172) — `MakeDir` de cada prefixo, retorno descartado.
- `src/server/infrastructure/ftp/manager.go::doUploadScripts` (l. 1084) — conecta, `MkdirAll(remotePath)`, percorre
  `os.ReadDir(scriptsDir)` (ordem por nome: `GODSend.ini`, `Icon/`, `http_client.lua`, ...; `GODSend.ini` é o primeiro,
  por isso é ele no erro). Arquivo solto: `c.Stor` direto; `state.lua`: `uploadPatchedStateLua`; subpasta:
  `uploadDirSimple`. **Em erro:** `JobError` com `upload <nome>: <erro>`, sem nada sobre a pasta.
- `github.com/jlaffaye/ftp@v0.2.0`, `ftp.go::StorFrom` -> `cmdDataConnFrom` — resposta diferente de 125/150 vira
  `&textproto.Error{Code, Msg}` **depois** de ler a resposta: a conexão continua usável para um `CWD` de diagnóstico.
- `src/electron-app/ipc/xboxFtpHandlers.ts`, `xbox:ftp-scripts` (l. 385) — `POST /ftp/upload-scripts`, espera o job
  (`waitForScriptsJob`, l. 196). **Em erro:** `fail(raw)`: `appendAppEvent`, `reportError` com o texto cru (o que o
  `casador` casa) e `formatErrorForUser(raw, {area: "ftp"})`.
- `src/electron-app/infrastructure/userFriendlyError.ts::formatErrorForUser` — o texto cru tem `could not`, cai na rede
  de segurança (`defaultFallbackForArea("ftp")`). Medido abaixo: a tela fala de rede.
- `src/electron-app/services/auroraPathHelper.ts::discoverAuroraRoot` — um lote `/ftp/batch` com `cd` em candidatos
  (`Hdd1/Aurora`, `Usb0/Apps/Aurora`, `Hdd1/Apps/Aurora`, `Usb0/Aurora`, `Usb1/...`, `HddX/Aurora`) + `Data/Databases` +
  `pwd`; devolve a primeira raiz cujo `pwd` confere, ou `null`. Já usado por `auroraLibraryHandlers.ts` (l. 101 e 303).
  `xboxAuroraRoot(caminho)` devolve o caminho até o segmento `Aurora`.
- `src/electron-app/services/settingsService.ts::getDefaultFtpScriptsPath` (l. 190) — `/Hdd1/Aurora/User/Scripts/Utility/GODSend`;
  `writeConfig` (l. 91) grava campos parciais; o backend não usa `ftpScriptsPath` (vai por requisição).
- `services/fixedBadAvatarPreparationService.ts` (l. 1160) — no modo RGH o preparo grava só os arquivos `Aurora/` do pacote
  na raiz do pendrive. O manifesto `assets/badavatar-1.3.manifest.json` não tem nada em `Aurora/Data/Databases/`
  (`grep -c` = 0): `discoverAuroraRoot` só acha uma Aurora que já rodou.
- Telas: `HomePage.tsx` (conexão automática e manual) e `BrowsePage.tsx` mandam `ftpScriptsPath` da config;
  `SettingsPage.tsx::handleFtpUpload` mostra "Scripts enviados com sucesso para <r.remotePath>".

### Provas (comando literal -> resultado)

- Decifrar o `FtpDll.xex` (script próprio em `$CLAUDE_JOB_DIR/tmp/xexdec.cjs`: cabeçalho XEX2, chave AES zerada,
  compressão "basic") -> `enc 1 comp 1 blocks 2 image 38000 MZ MZ load 85000000`.
- Tabela de comandos (`dis.py ftpdll.bin tab`, capstone PPC big-endian) -> `MKD 0x85010ff0 ... STOR 0x85012930 ...
  XMKD 0x85010ff0`; antes do `FEAT`: `CDUP 0x850108e0`, `CWD 0x85010970`, `DELE 0x85010a78`.
- Desmontagem de `STOR`, `MKD`, `CWD`, `0x85010820` e `0x850107a0` -> os trechos citados na Causa raiz (ex.: `85012a1c:
  li r4, 0x226` / `addi r5, r11, 0x3140 ; 'Could not create file'` no ramo `cmpwi cr6, r3, -1`).
- Logs dos três erros (`telemetria.py logs 18788 18848 17151`, só leitura) -> os três: versão 2.12.152 (17151) e 2.12.166
  (18788, 18848), `FTP: Connected`, e meio segundo depois `upload scripts failed path=/Hdd1/Aurora/User/Scripts/Utility/GODSend:
  upload GODSend.ini: 550 "Could not create file"`. Três clientes diferentes (pastas de usuário diferentes nos caminhos).
  Nenhum dos logs tem teste FTP com a lista de unidades (`grep -c "TEST\]"`: 0, 0 e 3, os 3 de 17151 com `i/o timeout`).
- Cliente do 18848, 2h45 antes do erro: `APP_BADAVATAR recibo do preparo gravado: modo rgh, pacote 1.3` num disco de
  125.829.120.000 bytes. No modo RGH o preparo grava a Aurora na raiz do pendrive (l. 1160): é a Aurora fora do `Hdd1`
  que a hipótese descreve. Os outros dois não têm preparo no log (0 linhas).
- O que o cliente vê hoje (transpilando `userFriendlyError.ts` com o `typescript` da lane, `fmt.cjs`) ->
  `formatErrorForUser('upload GODSend.ini: 550 "Could not create file"', {area: "ftp"})` = "Não foi possível concluir a
  operação no seu Xbox 360 pela rede. Confira se o videogame está ligado com a Aurora aberta, conectado na mesma rede do
  computador, e tente novamente." Na Home isso vem depois de "Conectado ao Xbox 360, mas não foi possível enviar os
  arquivos da loja para a Aurora: ".
- `grep -rln "doUploadScripts|upload-scripts|uploadPatchedStateLua|uploadDirSimple" docs/bugs` -> além deste, o bug do
  arquivo cortado (aberto, nesta execução, em revisão de plano) e dois em `no-ar/`. O do `Hdd1:\Games` não cita `550`
  (`grep -c` = 0). O [[electron-renderer-envio-pela-rede-diz-falhou-ao-enviar-os-scripts-do_2026-12-05T04-30]] (2.12.147)
  já registrava que "um `STOR` recusado (550) cai na frase genérica de FTP" e deixou como falta a "tarefa 4 (envio real
  com a Aurora fora de `Hdd1:\Aurora`)": é o caso que a task 2 cobre. Aquele bug não muda de pasta por este plano.

### Hipóteses descartadas (e por quê)

- **Levar ao erro a resposta do `MKD` (tarefa 1 proposta):** o `MKD` da Aurora responde `550 Cannot create directory`
  também quando a pasta já existe; a resposta não distingue. O `CWD` distingue (`No such directory`).
- **Senha/permissão de FTP:** o login foi aceito (`Connected`), e o `STOR` do `FtpDll.xex` vai direto ao `CreateFileA`, sem checagem de permissão.
- **Arquivo `GODSend.ini` travado pela Aurora:** o `CreateFileA` sem compartilhamento falharia assim, mas não há sinal
  disso; o diagnóstico da task 1 separa este caso (`pasta existe`) do outro, e a mensagem muda para ele também.
- **Procurar a Aurora em Go, no backend:** a regra já existe no Electron (`discoverAuroraRoot`), provada pela biblioteca;
  duplicá-la em Go criaria duas listas de candidatos.
- **Tentar a descoberta em qualquer falha:** erro de rede ou de login não tem a ver com a pasta; a descoberta só roda com
  `[destino: pasta nao existe;`.

### Tarefas

- [ ] `scripts-da-aurora-erro-diz-se-a-pasta-existe` (implementação) — `manager.go::doUploadScripts`: em `550` do console,
  sufixo `[destino: pasta nao existe|pasta existe; unidades: ...]` pelo `CWD` depois do `550` e pelo `LIST` da raiz lido
  **antes** do envio (nenhum canal de dados depois do `550`: ver a Revisão do planejamento), mantendo o início do texto de
  hoje e montando o texto antes de pôr o job em `Error`. Teste: `scripts_dest_test.go` com o `auroraConsole`.
- [ ] `scripts-da-aurora-procuram-a-aurora-fora-do-hdd1` (implementação, depende da anterior) — `xbox:ftp-scripts`: com
  `pasta nao existe`, `discoverAuroraRoot`, um segundo envio para a raiz achada, grava `ftpScriptsPath`; mensagens novas em
  `userFriendlyError.ts`; `SettingsPage.tsx` mostra o caminho novo. Teste: `xboxFtpHandlers.test.cjs` e
  `userFriendlyError.test.cjs`.

**Critérios para fechar, como ficam:** o primeiro ("o erro diz se a pasta não existia ou se a escrita foi negada") a
Aceitação prova nesta máquina, com um servidor FTP falso que responde como o `FtpDll.xex`. O segundo ("causa provada com
um caso novo") fica com o `casador`: se o erro voltar na versão com o fix, a telemetria reabre o bug, agora com o sufixo
que diz se a pasta existia e quais unidades o console mostra. Por isso `fecha_por: prova`.

### Plano de teste

- **Offline (sem slot):** `go test -count=1 -run Scripts -v ./infrastructure/ftp/` em `src/server`; `node --test
  tests/unit/xboxFtpHandlers.test.cjs tests/unit/userFriendlyError.test.cjs` em `src/electron-app` depois do build do helper.
- **T2 reprodução como o usuário (E2E, no slot):** app da lane, um servidor FTP falso em `127.0.0.1:21` que responde como
  o `FtpDll.xex` (detalhes no Roteiro E2E), Configurações -> IP `127.0.0.1` -> "Salvar conexão" -> "Enviar scripts do
  Aurora por FTP". Sinal: o texto de status na tela, o campo "Pasta de destino dos scripts (no Xbox)", os arquivos
  guardados pelo servidor falso e o `ftpScriptsPath` do `config.json`.
- **Controle positivo:** na base (`deploy --at-base`), com o falso só com `Usb0/Aurora`, a tela mostra "Não foi possível
  concluir a operação no seu Xbox 360 pela rede..." e o falso não guarda nenhum arquivo.
- **T3 regressão direcionada:** falso com `Hdd1/Aurora` -> envio para `/Hdd1/...` como hoje, `config.json` sem mudança;
  Home -> conexão manual com `127.0.0.1` -> "Conectado com sucesso ao Xbox 360 (127.0.0.1)!"; `go test -count=1 ./...` e
  `npm --prefix src/electron-app run test:safety` sem falha nova.

### Sessões seguintes

- dev (task 1): effort high, ultrathink não — troca localizada em Go, mas FTP com o console e um caminho de erro que não
  pode esconder o erro original nem mudar o início do texto (o `casador`).
- dev (task 2): effort high, ultrathink não — vários caminhos (descoberta, segundo envio, gravação da config, duas
  mensagens) num handler com teste de harness pronto.
- teste: no lote o E2E roda na Aceitação; a parte trabalhosa é o servidor FTP falso.

## Revisao do planejamento (rodada 1)

**Resultado:** corrigida — o diagnóstico e as duas tasks estão certos. Corrigi três pontos da task 1 que podiam prender o envio no console, esconder o sufixo da task 2 ou deixar o teste sem provar o caso de produção. Ajustei também a task 2 e o roteiro E2E, para o teste e a Aceitação provarem de verdade.

### Correcoes
- Task 1 (rascunho, `validacao`, Tarefas do doc): o plano lia as unidades com `CWD /` + `LIST` depois do `550`, na mesma sessão.
  - Cenário: no console, o `LIST` depois do `STOR` recusado pode receber do `accept` da Aurora a conexão de dados velha, que o cliente abriu para o `STOR` e fechou. O cliente fica lendo uma conexão que a Aurora nunca aceita. O `jlaffaye/ftp` v0.2.0 não põe prazo de leitura (`grep -n "Deadline" ftp.go`: o prazo do `Dial` (l. 125), o `shutTimeout` do fim da transferência (l. 910) e um `Response.SetDeadline` (l. 1136) que o `List` não chama; a conexão usa `DialWithTimeout`, que só vale para discar), então o job fica preso com o semáforo do console (`client.go::acquireIP`), e todo FTP com esse console espera até reiniciar o app. O erro que hoje aparece viraria um envio travado.
  - Prova no `ftpdll.bin` do planner (`dis.py`):
    - `PASV` `0x85011e78`: `lwz r11, 8(r31)` / `cmpwi r11, -1`. Com o socket de escuta já aberto, responde `Entering Passive Mode` com a mesma porta, sem criar outro.
    - O socket só é fechado no fim da sessão (`0x8501353c`, junto com os sockets de controle e de dados). O `accept` do socket de escuta fica em `0x850136e8`.
    - No `STOR` recusado (`0x85012a1c`), a Aurora só responde `550` e volta.
    - No `jlaffaye/ftp@v0.2.0`, `ftp.go::cmdDataConnFrom` disca a porta de dados (`openDataConn`, l. 608) antes de mandar o comando (l. 621).
  - Corrigido: "`c.ChangeDir("/")` e `c.List("")` depois do `550`" -> `c.List("")` logo depois de conectar, antes do `MkdirAll`. A lista fica guardada (`?` se falhar, sem falhar o envio), e depois do `550` só vai o `CWD`, do canal de controle. O teste confere `s.lists == 1`, e o roteiro confere no log do falso que, depois do `550`, só vêm `CWD` e `QUIT`. O `AGENTS.md` registra a regra.
- Task 1 (rascunho): o estado `Error` aparecia antes do sufixo.
  - Cenário: os três pontos de `doUploadScripts` fazem `j.State = JobError` antes de `j.Error = ...` (l. 1111-1112, 1119-1120 e 1133-1134). O `xboxFtpHandlers.ts::waitForScriptsJob` lê `/ftp/jobs` a cada 500 ms (`SCRIPTS_JOB_POLL_MS`) e devolve `job.error` assim que vê `Error`. Com o `CWD` do diagnóstico entre as duas linhas, o Electron pode ler o texto sem `[destino: ...]`: a task 2 não procura a Aurora e o cliente vê a frase de rede.
  - Corrigido: o rascunho não dizia a ordem -> "monte o texto inteiro, `j.Error = texto`, depois `j.State = JobError`".
- Task 1 (rascunho): o console falso dos testes e a detecção do `550`.
  - Cenário: o rascunho sugeria o `storReply` do `auroraConsole` para o caso "pasta existe". Esse campo responde depois da conexão de dados, e o `jlaffaye/ftp` embrulha o erro num `*multierror.Error` (`StorFrom`, l. 930-961). O texto sai `upload GODSend.ini: 1 error occurred:\n\t* 550 ...`, que não é o de produção: o teste provaria um caso que não acontece, e um `err.(*textproto.Error)` direto não o reconheceria.
  - Prova: `move_game_test.go::auroraConsole.serve` (`STOR`: `150`, `Accept`, e depois o `storReply`). A sonda `TestZZRevScripts550` da revisão do bug do arquivo cortado deu exatamente esse texto.
  - Corrigido:
    - campos opcionais novos (`strictDirs`, `storRefuse`) que respondem `550` antes do `150`, fechando o `dataLn` sem `Accept`; sem eles o falso se comporta como hoje;
    - detecção com `errors.As` e `Code == 550`;
    - `CWD` com erro que não seja `550` -> sem sufixo, no lugar de "erro -> pasta não existe", que chamaria de "pasta não existe" uma conexão caída;
    - caso 2 com um arquivo do falso dentro da pasta, para o `CWD` achá-la.
- Task 2 (rascunho): o harness do teste e a segunda passada da mensagem.
  - Cenário 1: o mock de `../services/auroraPathHelper` é `{}` e o de `settingsService` não tem `writeConfig` (`xboxFtpHandlers.test.cjs`, l. 38-53). Sem `xboxAuroraRoot` no mock, o handler novo dá `TypeError` no caminho do sufixo.
  - Cenário 2: `SettingsPage.tsx::handleFtpUpload` (l. 509) aplica `formatErrorForUser(r.error, { area: "ftp" })` de novo no texto que o handler já traduziu. Se uma palavra da mensagem nova casar uma regra, a tela de Configurações mostra outra frase.
  - Prova: sonda `fmt2.cjs` (`userFriendlyError.ts` transpilado com o `typescript` da lane, em `reports/<slug>-revisao-plano/`). As duas mensagens propostas dão `hasTechnicalErrorLeak` falso e saem iguais da segunda passada, e os dois textos com sufixo dão hoje a frase de rede (o teste novo falha contra o código de hoje).
  - Corrigido: o rascunho diz o que falta no mock (usar o `xboxAuroraRoot` real) e que os dois envios precisam de ids ou estados distintos no `backendGet`. O teste de `userFriendlyError` confere a segunda passada e que o texto sem sufixo continua dando a frase de rede. A linha de log do sucesso depois da nova tentativa leva o primeiro erro cru e o caminho novo, que o roteiro confere.
- `roteiro_e2e` (servidor FTP falso): faltava dizer como o falso responde a três coisas.
  - Cenário: o `discoverAuroraRoot` faz `cd /` e depois `cd Usb0`, `cd Aurora`, `cd Data`, `cd Databases` (caminhos relativos) e compara o `pwd` com `/Usb0/Aurora/Data/Databases` (`auroraPathHelper.ts`, l. 45-66). Um falso com `PWD` "como um servidor comum" fixo em `/`, ou com `CWD` só absoluto, não acha a Aurora, e a Aceitação reprovaria o cenário A com o fix certo.
  - Corrigido:
    - `CWD` relativo ao `cwd`, e `/` sempre existe;
    - `PWD` -> `257 "<cwd>"`, o formato que `ServerConn.CurrentDir` lê entre aspas;
    - `FEAT` sem `MLST`, para o cliente usar `LIST` (`ftp.go` l. 373), e comando desconhecido -> `502`;
    - `STOR` recusado responde antes do `150` e fecha o listener;
    - log por sessão, para conferir a ordem dos comandos.

### O que conferi
- `manager.go::doUploadScripts` (l. 1084-1145), `::uploadPatchedStateLua` (l. 1148), `::uploadDirSimple` (l. 1494), `::storeAndConfirm` (l. 298, troca o erro do `Stor` por `errFileNotStored`), `::ListDrives` (l. 401), `::runBatchOps` (`cd`/`pwd`, l. 688-700), `::Batch`/`::BatchTry` (l. 571-594), `client.go::MkdirAll` (l. 172, retorno descartado), `::connectToXboxFTPLocked` (EPSV e UTF8 desligados, semáforo por IP) -> o que o Planejamento diz deles bate.
- `jlaffaye/ftp@v0.2.0` (`ftp.go`): `cmdDataConnFrom` devolve `&textproto.Error{Code, Msg}` depois de ler a resposta (l. 627-634); `ChangeDir` é só canal de controle (l. 788); `List("")` manda `LIST` sem argumento (l. 692-696); `go-multierror@v1.1.1` tem `Unwrap`, então o `errors.As` acha o `textproto.Error` nos dois formatos.
- `FtpDll.xex`: `CWD` (`0x85010970`) responde `550 No such directory` quando `GetFileAttributesA` dá `-1`, e `CWD /` tem ramo próprio. `STOR` (`0x85012930`) chama o `CreateFileA` antes de abrir os dados e, em erro, só responde `550`. As provas do planner conferem, e a do `PASV` está nas Correções.
- Electron: `xboxFtpHandlers.ts` (`xbox:ftp-scripts`, l. 385; `waitForScriptsJob`, l. 196; já importa `xboxAuroraMediaDir` de `auroraPathHelper`), `auroraPathHelper.ts::discoverAuroraRoot`/`::xboxAuroraRoot`, `settingsService.ts::writeConfig` (l. 91, grava parcial, sem reiniciar o backend) e `configHandlers.ts` (`config:set-xbox-connection` só reinicia sem `skipRestart`).
- `HomePage.tsx` (l. 281-339 e 362-410) e `BrowsePage.tsx` (l. 956 e 1030) leem o `ftpScriptsPath` da config a cada conexão (`getXboxConnection`), gravam com `skipRestart` e chamam o IPC. Com a config regravada pela task 2, a conexão seguinte já vai ao caminho novo, então não precisam mudar.
- `userFriendlyError.ts::formatErrorForUser`: nenhuma regra antes da rede de segurança casa o texto com sufixo (sonda acima), então as regras novas são necessárias e podem entrar antes da regra 9.
- Reserva: task 1 = `manager.go`, `move_game_test.go` (o falso; o TASK-0060 do bug vizinho não a reserva), teste novo e `AGENTS.md`. Task 2 = handler, `userFriendlyError.ts`, `SettingsPage.tsx`, os dois testes e `README.md` (l. 90). Sem rota, IPC, campo de config ou serviço novo: nada mais a arrastar (manual, seção Planning). `CHANGELOG.md` fora, como o manual manda.
- Esforço: as duas são `alta`/`high` (FTP com o console, manual), e a revisão de código é automática para `complexity: alta`. A correção da task 1 deixou explícito o ponto sutil (canal de dados depois do `550`), então `ultrathink` dev `false` serve.
- Dependência: `depende_de` do topo = o bug do arquivo cortado (TASK-0060, mesmos três pontos de `doUploadScripts`). A task 2 depende da 1 (texto do sufixo).

### Observacoes
- Hipótese não medida, fora desta demanda: num console **com** `Hdd1` e Aurora no pendrive, o `MkdirAll` cria `/Hdd1/Aurora/User/Scripts/Utility/GODSend` e o envio termina "Scripts enviados com sucesso" numa pasta que a Aurora do pendrive não lê. Não gera erro nem telemetria. O plano só cobre o `550`.
- Hipótese não medida, fora desta demanda: o mesmo socket de escuta reaproveitado vale para um `RETR` recusado (`0x85012310`, `Could not open file`) seguido de outra transferência na mesma sessão (lotes de `runBatchOps` com `download` de arquivo que falta). O `auroraConsole` fecha o `dataLn` no `RETR` recusado (`missingPath`) e não reproduz isso.
- A observação do rascunho da task 2 sobre as capas (`xboxAuroraRoot(getConfiguredFtpScriptsPath())`) continua valendo: a task reduz o efeito e não mede esses fluxos.

## Roteiro E2E

### Preparo

- **Servidor FTP falso em `127.0.0.1:21`** (script descartavel na pasta de evidencia, por exemplo Node `net`), que responde como o `FtpDll.xex` da Aurora (provas no `## Planejamento`):
  - `220` de boas-vindas; `USER` -> `331`; `PASS` -> `230`; `FEAT` (sem `MLST`, para o cliente usar `LIST`), `TYPE`, `SYST`, `NOOP` como um servidor comum; comando desconhecido -> `502`; `PASV` -> `227` numa porta local;
  - guarda pastas e arquivos em memoria e os grava num `estado.json` ao fim de cada comando (e o que se confere depois);
  - registra num log cada comando recebido, com o numero da sessao (conexao de controle), para conferir a ordem dos comandos;
  - `LIST` lista a pasta atual (o `cwd`), ignorando o argumento; na raiz `/` lista so as unidades do cenario (pastas);
  - `CWD <p>`: caminho relativo resolvido a partir do `cwd` (a descoberta da Aurora, `auroraPathHelper.ts::discoverAuroraRoot`, faz `cd /` e depois `cd Usb0`, `cd Aurora`, ... um segmento por vez); `/` sempre existe; pasta existe -> muda o `cwd` e `250 Current directory is <p>`; nao existe -> `550 No such directory`;
  - `PWD` -> `257 "<cwd>" is current directory` (a descoberta compara esse caminho com `/<unidade>/Aurora/Data/Databases`; um `PWD` fixo faz a descoberta falhar e o cenario A reprovar por engano);
  - `MKD <p>`: pai existe e `p` nao -> cria e `257 Directory created`; senao (inclusive `p` ja existente, ou unidade inexistente) -> `550 Cannot create directory`;
  - `STOR <p>`: pasta pai existe -> `150`, recebe, guarda, `226`; pai nao existe -> `550 "Could not create file"` logo, antes de qualquer `150`, e fecha o listener do `PASV` sem aceitar (e o que a Aurora faz; responder depois dos dados muda o texto do erro para `1 error occurred:`);
  - `SIZE <p>` -> `213 <tamanho>` ou `550`; `QUIT` -> `221`.
- Cenario **A (o do cliente)**: unidades so `Usb0`, com as pastas `/Usb0/Aurora/Data/Databases` (Aurora que ja rodou, no pendrive); sem `Hdd1`.
- Cenario **B (sem Aurora achavel)**: unidades so `Usb0`, sem `Aurora`.
- Cenario **C (regressao)**: unidades `Hdd1` e `Usb0`, com `/Hdd1/Aurora/Data/Databases`.
- Copie o `config.json` de `%APPDATA%\xbox-360-companion-electron` para a evidencia antes e devolva no fim (manual, secao Teste).

### Controle positivo (base, `deploy --at-base`, `npm start` na pasta que o helper imprimir)

1. Falso no cenario A. No app: Configuracoes -> IP do Xbox `127.0.0.1`, usuario/senha `xboxftp`, pasta dos scripts no padrao (`/Hdd1/Aurora/User/Scripts/Utility/GODSend`, botao "Usar padrao") -> "Salvar conexao" -> "Enviar scripts do Aurora por FTP".
2. **Sinal do sintoma:** o status mostra "Nao foi possivel concluir a operacao no seu Xbox 360 pela rede. Confira se o videogame esta ligado com a Aurora aberta, conectado na mesma rede do computador, e tente novamente."; o `estado.json` do falso nao tem nenhum arquivo novo; no log do app (`%APPDATA%\xbox-360-companion-electron\logs\`), `upload scripts failed ... upload GODSend.ini: 550 "Could not create file"`, sem `[destino:`.

### T2 (lane com o fix, `npm start` na lane)

1. Cenario A, mesmos passos. **Esperado:** status "Scripts enviados com sucesso para /Usb0/Aurora/User/Scripts/Utility/GODSend."; o campo "Pasta de destino dos scripts (no Xbox)" mostra esse caminho; o `estado.json` tem `GODSend.ini`, `main.lua`, `menu.lua`, `state.lua` (com `BRAIN_IP` = IP do PC e `PORT` = porta do backend) e a pasta `Icon` em `/Usb0/Aurora/User/Scripts/Utility/GODSend`; o `config.json` tem `ftpScriptsPath` = esse caminho; o log do app tem a primeira falha com `[destino: pasta nao existe; unidades: Usb0]` e o envio concluido para o caminho novo; no log do falso, a sessao do primeiro envio tem um `LIST` antes do primeiro `STOR` e, depois do `550`, so `CWD` e `QUIT` (nenhum `PASV`/`LIST` depois do `550`: na Aurora isso pode prender o envio, ver a revisao do plano).
2. Cenario B (volte a pasta para o padrao com "Usar padrao" e "Salvar conexao"), "Enviar scripts do Aurora por FTP". **Esperado:** status com a mensagem nova da pasta da Aurora nao encontrada (sem a frase de rede, sem termo tecnico); nenhum arquivo guardado; `config.json` com o caminho padrao; no log, `upload GODSend.ini: 550 "Could not create file" [destino: pasta nao existe; unidades: Usb0]` (o `casador` `upload GODSend.ini: 550` continua no inicio).
3. Home -> conexao manual com `127.0.0.1`, cenario A, com o caminho padrao salvo. **Esperado:** "Conectado com sucesso ao Xbox 360 (127.0.0.1)!".

### T3 regressao direcionada

- Cenario C, caminho padrao, "Enviar scripts do Aurora por FTP": "Scripts enviados com sucesso para /Hdd1/Aurora/User/Scripts/Utility/GODSend."; arquivos em `/Hdd1/...`; `config.json` sem mudanca; o falso nao recebe o lote de `cd` da descoberta.
- `go test -count=1 ./...` em `src/server` e `npm --prefix src/electron-app run test:safety` na lane, sem falha nova.
- Feche so o que abriu (o falso e o app, pelo PID) e devolva o `config.json`.

### Falta para close

Nada que esta maquina nao prove sobre o fix. A causa nos consoles dos clientes so um caso novo mostra: se o erro voltar na versao com o fix, o `casador` reabre o bug com o sufixo `[destino: ...; unidades: ...]`.
