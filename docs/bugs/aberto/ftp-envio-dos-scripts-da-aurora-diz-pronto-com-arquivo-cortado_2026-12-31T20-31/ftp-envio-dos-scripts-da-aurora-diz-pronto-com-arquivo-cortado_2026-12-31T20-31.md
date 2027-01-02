---
fecha_por: dono
tasks: [TASK-0060, TASK-0076]
---

# Bug: o envio dos scripts da Aurora por FTP diz "pronto" com os arquivos cortados

- **Detectado em:** 2026-12-31 20:31 (UTC-3) (teste local, durante a correção de [[ftp-operacoes-em-lote-dizem-ok-com-arquivo-cortado_2026-12-31T14-00]])
- **Origem:** `src/server/infrastructure/ftp/manager.go::doUploadScripts`, `::uploadDirSimple` e `::uploadPatchedStateLua`
- **Errors (serviço):** nenhum conhecido; a telemetria não foi consultada
- **Classe:** fail
- **Severidade:** P2, a confirmar na triagem: o script do app não abre na Aurora, e enviar de novo resolve
- **Complexidade:** alta pelo critério do `docs/bugs/aberto/README.md` (FTP com o console)
- **Versões:** 2.12.176, ainda não publicada; o trecho já era assim no HEAD `43e0bbe9`
- **Reincidência:** mesma causa de [[ftp-operacoes-em-lote-dizem-ok-com-arquivo-cortado_2026-12-31T14-00]], em outro caminho. Diferente de [[ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40]], em que o envio dá erro

## Sintoma (reproduzido com servidor falso, não visto em cliente)

Três arquivos de 1000 bytes, console que grava metade e responde `226`: o trabalho termina em `Ready`, sem erro, com 500 bytes em cada um (`main.lua`, `state.lua` e um arquivo de subpasta).

## Causa raiz

As três funções só olham o erro do `Stor`. O `226` da Aurora não prova que o arquivo foi gravado inteiro (ver `AGENTS.md`, `ftp/`). `uploadDirSimple` ainda ignora erro de leitura da pasta local.

Pelo código, `content.go::writeContentMarker` também grava o `.godsend.json` sem conferir. **Não medido:** o efeito disso na lista de conteúdo instalado.

## Como reproduzir

`evidencias/scripts_cortados_test.go.txt`, copiado como `src/server/infrastructure/ftp/zz_probe_test.go`: `go test -count=1 -run TestZZScriptsCut ./infrastructure/ftp/ -v`.

## Tarefas propostas

1. Usar `uploadFile` no arquivo solto e em `uploadDirSimple`, e `storeAndConfirm` em `uploadPatchedStateLua`.
2. `uploadDirSimple`: devolver o erro do `filepath.Walk`, como `uploadDirRecursive`.

## Critérios para fechar

- [ ] Script cortado termina em erro nos três caminhos
- [ ] Envio completo continua funcionando

## Planejamento (pipeline 20270101-2216, 2027-01-01)

**Veredito:** corrigir — uma task de implementação, `scripts-da-aurora-conferem-tamanho-no-console` (em `manager.go`): os três caminhos do envio dos scripts passam a conferir o tamanho gravado no console, e o erro do `Stor` chega à tela do mesmo jeito que hoje.
**Complexidade:** alta — critério do `docs/bugs/aberto/README.md`: FTP com o console. A mudança em si é pequena e fica num arquivo só.
**Severidade:** medio — o script cortado não abre na Aurora, e enviar de novo resolve. Só afeta quem usa "Enviar scripts do Aurora por FTP", ou o envio automático das telas Home e Browse.
**Arquivos a alterar (reserva da onda):**
- `src/server/infrastructure/ftp/manager.go` — `doUploadScripts`, `uploadPatchedStateLua`, `uploadDirSimple`
- `src/server/infrastructure/ftp/scripts_whole_file_test.go` (novo) — teste com o console falso
- `AGENTS.md` — linha do `ftp/`: incluir o envio dos scripts entre os caminhos que conferem o tamanho gravado

### Causa raiz (símbolos abertos)

- `manager.go::doUploadScripts` (l. 1084) — percorre `os.ReadDir(scriptsDir)`. Nos arquivos soltos usa `c.Stor` direto e só olha o erro dele (l. 1130). Para `state.lua`, com `serverIP`, chama `uploadPatchedStateLua`; para subpastas, `uploadDirSimple`. No fim marca `JobReady`. Em erro: `JobError` com `j.Error = "upload <nome>: <erro>"` ou `"patch state.lua: <erro>"`.
- `manager.go::uploadPatchedStateLua` (l. 1148) — `return c.Stor(remotePath, strings.NewReader(content))`: não confere o tamanho.
- `manager.go::uploadDirSimple` (l. 1494) — `filepath.Walk`. O callback devolve `nil` quando o `err` do Walk não é nulo, ou seja, pula em silêncio o que não conseguiu ler. Nos arquivos, `return c.Stor(remote, f)`, sem conferir. Só `doUploadScripts` a chama (`git grep -n uploadDirSimple -- src/server`: 2 linhas, a definição e a chamada).
- `manager.go::storeAndConfirm` (l. 298) — `Stor` + `confirmStored`. **Em erro do `Stor`:** registra no log e devolve `errFileNotStored`, a menos que seja `*os.PathError`. O texto cru (`550 ...`) não chega ao `j.Error`.
- `manager.go::confirmStored` (l. 287) — `checkStoredSize`. Se falhar, registra no log e devolve `errFileNotStored`.
- `client.go::checkStoredSize` (l. 203) — `SIZE` depois do envio, comparado por `ftpSizeMatches`. Se o `SIZE` falhar, é erro.
- `xboxFtpHandlers.ts` (`xbox:ftp-scripts`) — espera o job (`waitForScriptsJob`). Em `Error`, `fail(jobError)` faz `reportError` com o texto cru e devolve `formatErrorForUser(raw, {area: "ftp"})`.
- `userFriendlyError.ts::formatErrorForUser` (l. 153) — acha "O arquivo não chegou inteiro ao Xbox 360 ... tente de novo." mesmo com prefixo (`upload main.lua: ...`) e mostra só esse trecho. **O Electron não precisa mudar.**
- `SettingsPage.tsx::handleFtpUpload` — botão "Enviar scripts do Aurora por FTP". Em sucesso, mostra "Scripts enviados com sucesso para <pasta>."; em falha, `formatErrorForUser`.
- `client.go::ConnectToXboxFTP` — porta `ftpDialPort = app.FTPPort` (21). `xboxFtpDiscovery.ts::normalizeXboxFtpHost` aceita `127.0.0.1`, então um servidor falso local serve para o E2E.

### Provas (comando literal -> resultado)

- Sonda do doc (`evidencias/scripts_cortados_test.go.txt`) no HEAD `4307eb30` (2.12.178), por `-overlay`, sem escrever na worktree: `go test -count=1 -overlay <tmp>/overlay.json -run TestZZScriptsCut ./infrastructure/ftp/ -v` -> `scripts: estado=Ready erro="" main=500 state=500 sub=500 de 1000`, `PASS`. O sintoma continua no HEAD. `git status --porcelain` vazio depois.
- `git grep -n "\.Stor(\|\.Retr(" -- '*.go' ':!*_test.go'` em `src/server` -> os `Stor` sem conferência do envio dos scripts são as l. 1130, 1170 e 1512 do `manager.go`. As outras ocorrências já conferem (l. 299, 313, 933, 1416, `client.go:254`) ou ficam fora deste bug (Observações da task).
- Frontmatter do bug vizinho: `casador: {texto: "upload GODSend.ini: 550", ...}`. É o `casador` de [[ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40]], e casa com o `j.Error` cru que o `reportError` do Electron manda para a telemetria.

### Hipóteses descartadas (e por quê)

- **Usar `uploadFile`/`storeAndConfirm`, como as "Tarefas propostas" acima diziam:** os dois trocam o erro do `Stor` por `errFileNotStored`. Um `550 "Could not create file"` passaria a aparecer como "O arquivo não chegou inteiro... confira se há espaço livre", o que engana o cliente. E o bug vizinho perderia a prova: o `casador` `upload GODSend.ini: 550` não casaria mais, e a telemetria deixaria de mostrar a resposta do console que a investigação dele procura. Fica o `Stor` como está, seguido de `confirmStored`.
- **Mexer no Electron (`userFriendlyError.ts`, `xboxFtpHandlers.ts`):** já reconhecem o texto pronto com prefixo (l. 153).
- **Apagar do console o script cortado:** mesma decisão dos bugs vizinhos. A mensagem manda tentar de novo, e o novo envio grava por cima.
- **`content.go::writeContentMarker` como variante irmã:** os três chamadores descartam o erro (`_ = s.writeContentMarker`, l. 1063, 1173, 1187). Um marcador cortado só faz o `ScanInstalledContent` perder o nome bonito do item (o `json.Unmarshal` falha e o item fica com o nome do cabeçalho). Não há "pronto" falso para o cliente, e o efeito não foi medido. Vai para as Observações da task.

### Tarefas

- [ ] `scripts-da-aurora-conferem-tamanho-no-console` (implementação) — `manager.go::doUploadScripts`, `::uploadPatchedStateLua` e `::uploadDirSimple`: `Stor` seguido de `confirmStored` com o tamanho enviado; `uploadDirSimple` devolve o erro do `Walk`. Teste: `scripts_whole_file_test.go`, com os três caminhos cortados terminando em `Error`, o `uploadDirSimple` com pasta local inexistente devolvendo erro, o envio inteiro em `Ready` e o `550` do `Stor` mantendo o texto cru. Todo teste novo tem `Scripts` no nome (a validação roda `-run Scripts`).

### Plano de teste

- **Offline (sem slot):** `go test -count=1 -run Scripts ./infrastructure/ftp/ -v` em `src/server`, com o console falso `auroraConsole` de `move_game_test.go`. A saída lista os testes novos (`no tests to run` não é verde). Contra o código de hoje, os casos cortados e o do erro do `Walk` têm de falhar.
- **T2 reprodução como o usuário (E2E, no slot):** app da lane, Configurações, IP `127.0.0.1`, um servidor FTP falso em `127.0.0.1:21` que guarda metade do `STOR` e responde `226`, e o botão "Enviar scripts do Aurora por FTP". Sinal: o texto de status da tela e os arquivos que o servidor falso guardou. Detalhes no `## Roteiro E2E`.
- **Controle positivo:** o mesmo caminho na base (`deploy --at-base`) mostra "Scripts enviados com sucesso para /Hdd1/Aurora/User/Scripts/Utility/GODSend.", com os arquivos pela metade no servidor falso.
- **T3 regressão direcionada:** o servidor falso em modo inteiro mostra "Scripts enviados com sucesso", cada arquivo guardado menos o `state.lua` tem o tamanho do local, e o `state.lua` guardado tem `BRAIN_IP` com o IP do PC (o tamanho dele muda com o patch). Em modo `550`, a tela mostra o mesmo texto que a base. `go test -count=1 ./...` em `src/server` e `npm --prefix src/electron-app run test:safety`, sem falha nova.
- **Falta para close:** corte real da Aurora num console (não há console de teste), por isso `fecha_por: dono`.

### Sessões seguintes

- dev: effort high, ultrathink não — troca localizada, mas com uma escolha sutil no caminho de erro (manter o `550` cru).
- teste: no lote o E2E roda na Aceitação. O servidor FTP falso é a parte trabalhosa.

## Revisao do planejamento (rodada 1)

**Resultado:** corrigida — o diagnóstico e a correção estão certos (a correção, aplicada numa cópia do `manager.go`, fecha os três cortes e mantém o `550` cru); corrigi três provas que podiam sair verdes sem provar nada ou reprovar por engano.

### Correcoes
- Rascunho, `validacao` e Plano de teste offline — o nome do teste não estava fixado, e a validação roda `-run Scripts`. Cenário: o dev chama o teste de `TestUploadAuroraKeepsWholeFile`, e o `go test -run Scripts` sai `ok ... [no tests to run]`: a validação fica verde sem rodar um caso. Prova: `grep -rn "^func Test.*Scripts" src/server` -> nenhuma linha. Corrigido: "go test -run Scripts" -> "todo teste novo tem `Scripts` no nome, e a saída tem de listar os testes (`no tests to run` não é verde)".
- Rascunho, item 3(a) (`uploadDirSimple` passa a devolver o erro do `Walk`) — o plano dizia que não havia caso barato ("exige ACL; prove lendo o diff"). Cenário: a mudança iria sem teste, e a volta do `return nil` passaria despercebida. Prova: sonda `TestZZRevScriptsWalkErr` chamando `m.uploadDirSimple(c, <pasta inexistente>, "/Hdd1/S/sub")`: na base `err=<nil>` (FAIL), com a correção `err=GetFileAttributesEx ...: The system cannot find the file specified.` (PASS). Corrigido: "sem caso, prove lendo o diff" -> caso de teste com pasta local inexistente, que falha hoje e passa com a correção, no rascunho, na `validacao` e nas Tarefas.
- `## Roteiro E2E`, T3 modo `inteiro` — pedia que *cada* arquivo guardado tivesse o tamanho do local, inclusive o `state.lua`. Cenário: o `state.lua` é modificado antes do envio (`uploadPatchedStateLua` troca `BRAIN_IP        = "192.168.1.228"` da l. 9 de `aurora-scripts/state.lua` por `BRAIN_IP = "<IP>"`), o tamanho muda, e a Aceitação leria isso como regressão. Prova: `grep -n "BRAIN_IP\|^PORT" aurora-scripts/state.lua` -> l. 9 e 10 com alinhamento por espaços; o patch reescreve a linha inteira (`manager.go:1161` e `:1164`). Corrigido: "cada arquivo tem o tamanho do local" -> "cada arquivo menos o `state.lua`; o `state.lua` tem `BRAIN_IP`/`PORT` novos e o resto igual". O mesmo ajuste foi feito no T3 do Plano de teste do doc.
- `## Roteiro E2E`, modo `550` do servidor falso — não dizia *quando* responder o `550`. Cenário: um servidor que responde o `550` depois da conexão de dados produz `upload GODSend.ini: 1 error occurred:\n\t* 550 ...` (o `jlaffaye/ftp` v0.2.0 embrulha o erro), e não o `upload GODSend.ini: 550 "Could not create file"` de produção, que é o `casador` do bug vizinho. Prova: sonda `TestZZRevScripts550` com o `auroraConsole{storReply: "550 ..."}` (que responde depois dos dados) -> `erro="upload GODSend.ini: 1 error occurred:\n\t* 550 \"Could not create file\"\n\n"`; o log de produção citado no doc do bug vizinho é `upload GODSend.ini: 550 "Could not create file"`. Corrigido: o modo `550` responde logo, sem `150`, e o log esperado é `upload GODSend.ini: 550` (o `ReadDir` é alfabético e o `GODSend.ini` vem primeiro). No teste de unidade a asserção continua "prefixo + contém `550`", com a nota no rascunho de não comparar com o `casador` inteiro.

### O que conferi
- Sonda do doc refeita por `-overlay` (fora da worktree, em `reports/<slug>-revisao-plano/`), HEAD `4307eb30`: `go test -count=1 -overlay ... -run TestZZScriptsCut ./infrastructure/ftp/ -v` -> `scripts: estado=Ready erro="" main=500 state=500 sub=500 de 1000`. O mesmo resultado do planner.
- `manager.go::doUploadScripts` (l. 1084-1145), `::uploadPatchedStateLua` (l. 1148-1171), `::uploadDirSimple` (l. 1494-1514), `::storeAndConfirm` (l. 298), `::confirmStored` (l. 287), `::uploadDirRecursive` (l. 788, devolve o erro do `Walk`), `::uploadFile` (l. 387), `client.go::checkStoredSize` (l. 203) e `::ftpSizeMatches` (l. 197) — abertos: tudo o que o Planejamento diz deles bate. Em erro do `Stor`, o `storeAndConfirm` troca o erro por `errFileNotStored` (menos `*os.PathError`), o que confirma a hipótese descartada de usá-lo.
- Correção planejada aplicada numa cópia do `manager.go` (diff: `f.Stat()` + `confirmStored` no arquivo solto; `Stor` + `confirmStored(len(content))` no `state.lua`; `return err` e `Stor` + `confirmStored(info.Size())` no `uploadDirSimple`) e os casos do rascunho escritos como sonda. Na base: os 3 cortes `Ready` (FAIL), `Walk` `nil` (FAIL), inteiro e 550 PASS. Com a correção: os 3 cortes `Error` com `upload main.lua: O arquivo não chegou inteiro...`, `patch state.lua: ...` e `upload sub: ...`; inteiro `Ready` com `BRAIN_IP = "1.2.3.4"` e `PORT = "8080"`; 550 cru; `Walk` com erro — 4 PASS. `go test -count=1 -overlay <fix> ./infrastructure/ftp/ ./interfaces/...` -> `ok` nos dois pacotes. `git status --porcelain src` vazio depois.
- `git grep -n "\.Stor(\|\.Retr(" -- '*.go' ':!*_test.go'` em `src/server` -> as linhas que o planner citou. As l. 933 (`doCopy`, `checkStoredSize`) e 1304 (`downloadSingleFileTracked`, `ftpSizeMatches`) já conferem. `git grep -n uploadDirSimple` -> só a definição e a chamada na l. 1110. `writeContentMarker`: os três chamadores descartam o erro (`_ =`, l. 1063, 1173, 1187).
- Electron: `xboxFtpHandlers.ts::waitForScriptsJob` devolve `job.error` em `Error`; `xbox:ftp-scripts` faz `reportError` com o texto cru e devolve `formatErrorForUser(raw, {area: "ftp"})`; `userFriendlyError.ts::formatErrorForUser` extrai "O arquivo não chegou inteiro ao Xbox 360 ... tente de novo." mesmo com o prefixo `upload main.lua: ` ou `patch state.lua: `. `SettingsPage.tsx::handleFtpUpload` mostra "Scripts enviados com sucesso para ${r.remotePath}." (pasta padrão `/Hdd1/Aurora/User/Scripts/Utility/GODSend`, `settingsService.ts:191`). Home (`HomePage.tsx:323`, `:395`) e Browse (`BrowsePage.tsx:993`, `:1061`) usam o mesmo IPC e já tratam `ok: false`. O Electron não muda.
- Custo: 10 arquivos em `aurora-scripts/` (nenhum vazio), então são 10 `SIZE` a mais no envio, contra o prazo de 60 s do `SCRIPTS_JOB_TIMEOUT_MS`.
- Reserva: `manager.go`, o teste novo e `AGENTS.md` (l. 53, linha do `ftp/`). Sem rota, IPC, config nem texto do pendrive: nada mais a arrastar (manual, secao Planning). `CHANGELOG.md` fora da reserva, como o manual manda.
- Esforço: `complexity: alta` (README: FTP com o console) e `effort.dev: high` (manual: FTP é `high`). Não há concorrência nem lock novo, e a causa não é ambígua: `ultrathink` dev `false` serve.

### Observacoes
- O bug `ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40` está nesta execução (em planning agora) e também mexe em `doUploadScripts` (o `MkdirAll` antes do laço). A reserva comum do `manager.go` serializa os dois. Quem integrar depois faz rebase num trecho vizinho, e o `Stor` com o erro cru que este plano mantém é o que faz o `casador` dele casar.
- O `auroraConsole` de `move_game_test.go` responde o `storReply` depois da conexão de dados, e a Aurora responde o `550` antes. Com o `jlaffaye/ftp` v0.2.0, o texto do erro muda (`1 error occurred:` na frente). Não atrapalha este plano, mas um teste que compare com o `casador` inteiro precisaria de um modo do console falso que responda antes dos dados.

## Roteiro E2E

### Preparo

- Salve `%APPDATA%\xbox-360-companion-electron\config.json` na evidência e devolva-o no fim.
- Escreva, **fora da lane** (na pasta de evidência), um servidor FTP falso em Python só com a biblioteca padrão (`socket`), ouvindo em `127.0.0.1:21`, com um modo escolhido por argumento:
  - comandos: `USER`/`PASS` (230 para qualquer usuário), `SYST`, `FEAT` (211), `OPTS`, `TYPE`, `PWD`, `CWD`, `MKD` (257), `PASV` (227, a conexão de dados em outra porta local), `SIZE` (213 com o tamanho guardado, ou 550 se o arquivo não existir), `STOR`, `QUIT`; o resto responde 502;
  - modo `corta`: o `STOR` lê tudo, guarda só a primeira metade e responde `226`, como a Aurora com o disco cheio;
  - modo `inteiro`: guarda tudo e responde `226`;
  - modo `550`: o `STOR` responde `550 "Could not create file"` logo, sem `150` e sem aceitar a conexão de dados, como a Aurora (assim o log sai `upload GODSend.ini: 550 "Could not create file"`, o texto de produção; responder o `550` depois dos dados faz o `jlaffaye/ftp` embrulhar o erro em `1 error occurred`);
  - guarda os arquivos numa pasta da evidência e registra num log cada `STOR` e quantos bytes guardou.
- Se a porta 21 estiver ocupada, é ambiente: registre, não é reprovação.

### T2: o caminho do cliente (Configurações → "Enviar scripts do Aurora por FTP")

1. Servidor falso em modo `corta`. `npm start` na lane. Em Configurações, IP do Xbox `127.0.0.1`, usuário e senha quaisquer, pasta dos scripts padrão (`/Hdd1/Aurora/User/Scripts/Utility/GODSend`).
2. Clique em **Enviar scripts do Aurora por FTP**.
3. **Sinal com a correção:** o status da tela diz "O arquivo não chegou inteiro ao Xbox 360, e o que ficou lá está incompleto. Confira se há espaço livre na unidade de destino e tente de novo.", e **não** diz "Scripts enviados com sucesso". Em `/ftp/jobs`, o job `Upload Aurora Scripts` está em `Error`.

### Controle positivo (base, `deploy --at-base`)

Os mesmos passos 1 e 2 com o `npm start` na pasta `cache-<sha12>` que o helper imprime: a tela diz "Scripts enviados com sucesso para /Hdd1/Aurora/User/Scripts/Utility/GODSend.", e o log do servidor falso mostra os arquivos com metade dos bytes. Se a base não mostrar isso, o servidor falso está errado: conserte-o antes de julgar a lane.

### T3: regressão direcionada

- Servidor em modo `inteiro`, na lane: "Scripts enviados com sucesso para ...". Cada arquivo guardado, **menos o `state.lua`**, tem o tamanho do arquivo de `aurora-scripts/` da lane (inclusive os de `Icon/`). O `state.lua` é modificado pelo app antes do envio, então o tamanho dele muda: confira que ele tem `BRAIN_IP = "<IP do PC>"` e `PORT = "<porta do backend>"`, e que o resto do conteúdo é o da lane.
- Servidor em modo `550`, na lane e na base: a tela mostra o **mesmo** texto nas duas, e o log do app (`upload scripts failed ...`) traz `upload GODSend.ini: 550` (o `ReadDir` é alfabético e o `G` maiúsculo vem primeiro). A correção não troca o 550 pelo texto de arquivo cortado.
- `go test -count=1 ./...` em `src/server` e `npm --prefix src/electron-app run test:safety`: sem falha nova.

### Fecha o app e o servidor

Feche só os PIDs que você abriu (Electron, `godsend-windows-x64`, o Python do servidor) e devolva o `config.json`.

### Falta para close

Corte real da Aurora num console (não há console de teste): `fecha_por: dono`.
