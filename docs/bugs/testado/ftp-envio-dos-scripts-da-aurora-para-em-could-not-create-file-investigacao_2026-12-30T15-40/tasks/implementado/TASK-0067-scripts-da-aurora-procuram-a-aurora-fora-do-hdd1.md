---
tipo: implementacao
demandas: [ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40]
depende_de: [TASK-0066]
integrado_em: cb21aa9a9f7f1d991cd79700b6eca63e5a7577d3
---
# Envio dos scripts da Aurora: quando a pasta configurada nao existe, procurar a Aurora do console e enviar para ela

Demanda: [[ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40]] (leia a secao
`## Planejamento` do doc). Depende de `scripts-da-aurora-erro-diz-se-a-pasta-existe`, que poe no erro do job o sufixo
`[destino: pasta nao existe; unidades: ...]` ou `[destino: pasta existe; unidades: ...]`.

## Objetivo

O caminho padrao dos scripts e `/Hdd1/Aurora/User/Scripts/Utility/GODSend` (`settingsService.ts::getDefaultFtpScriptsPath`).
Num console que roda a Aurora do pendrive (o proprio app grava a Aurora na raiz do pendrive no preparo, inclusive no modo
RGH), essa pasta nao existe, e o cliente ve hoje, na Home: "Conectado ao Xbox 360, mas nao foi possivel enviar os arquivos
da loja para a Aurora: Nao foi possivel concluir a operacao no seu Xbox 360 pela rede. Confira se o videogame esta ligado
com a Aurora aberta..." (medido no doc), o que contradiz o "Conectado". Depois desta task:

1. se o job falhar com `[destino: pasta nao existe;`, o app procura a Aurora do console com a regra que ja existe,
   `services/auroraPathHelper.ts::discoverAuroraRoot` (a mesma da biblioteca; acha a Aurora pela pasta `Data/Databases`,
   que so existe numa Aurora que ja rodou), e, se achar outra raiz, envia **uma vez** de novo para
   `<raiz achada>` + o resto do caminho configurado depois da raiz (`/User/Scripts/Utility/GODSend`);
2. com o segundo envio `Ready`: grava `ftpScriptsPath` novo na config (`settingsService.ts::writeConfig`, sem reiniciar o
   backend: ele nao usa esse campo), registra no log (`appendAppEvent("FTP", ...)`, sem IP) uma linha com o texto cru do
   primeiro erro (com o sufixo `[destino: ...]`) e o caminho novo (o `## Roteiro E2E` confere as duas coisas no log) e devolve
   `{ ok: true, remotePath: <caminho novo> }`; a tela de Configuracoes mostra "Scripts enviados com sucesso para <caminho
   novo>." e o campo "Pasta de destino dos scripts (no Xbox)" passa a mostrar o caminho novo;
3. sem Aurora achada (ou achada na mesma raiz, ou segundo envio falhando): `fail` como hoje, com o texto cru do primeiro
   erro no inicio (o `casador` `upload GODSend.ini: 550` tem de continuar casando na telemetria) e, se houve segunda
   tentativa, ` | nova tentativa em <caminho novo>: <erro 2>` no fim;
4. a mensagem na tela, nos dois sufixos, deixa de ser a de rede:
   - `[destino: pasta nao existe;` -> algo como "O Xbox 360 conectou, mas a pasta da Aurora nao foi encontrada no HD
     do console nem no pendrive. Abra a Aurora no console pelo menos uma vez e tente de novo. Se a sua Aurora fica em
     outra pasta, informe o caminho em Configuracoes, no campo \"Pasta de destino dos scripts (no Xbox)\".";
   - `[destino: pasta existe;` -> algo como "O Xbox 360 nao deixou gravar os arquivos da loja na pasta da Aurora.
     Reinicie o console, abra a Aurora e tente de novo.".
   Portugues simples, sem termo tecnico (`hasTechnicalErrorLeak` tem de dar `false`), regra do produto no `AGENTS.md`.
   A mensagem passa **duas vezes** por `formatErrorForUser`: o handler devolve `error: formatErrorForUser(raw, ...)`, e
   `SettingsPage.tsx::handleFtpUpload` (l. 509) aplica `formatErrorForUser(r.error, { area: "ftp" })` de novo no texto ja
   traduzido. Ela tem de sair igual da segunda passada (nenhuma regra anterior a casa, e ela cai no
   `!hasTechnicalErrorLeak(raw)` que devolve o texto); se uma palavra dela casar uma regra, a tela de Configuracoes
   mostraria outra frase.

So cai no passo 1 quando o caminho configurado comeca pela raiz que `xboxAuroraRoot(remotePath)` devolve (comparacao sem
diferenciar maiusculas); caminho personalizado sem segmento `Aurora` nao e reescrito (so recebe a mensagem do passo 4).

## O que mudar

- `src/electron-app/ipc/xboxFtpHandlers.ts`, handler `xbox:ftp-scripts` (e `waitForScriptsJob`, se precisar devolver mais
  que o texto): passos 1 a 3. Importar `discoverAuroraRoot` e `xboxAuroraRoot` de `../services/auroraPathHelper` (o
  arquivo ja importa `xboxAuroraMediaDir` de la) e `writeConfig` de `../services/settingsService`. Falha do
  `discoverAuroraRoot` (excecao, `null`) cai no passo 3, nunca em erro novo.
- `src/electron-app/infrastructure/userFriendlyError.ts::formatErrorForUser`: as duas regras do passo 4, na area `ftp`,
  antes da rede de seguranca final. Confira que nenhuma regra anterior (ex.: `/FTP upload|Upload failed|FTP:/`) pega o
  texto antes.
- `src/electron-app/renderer/components/SettingsPage.tsx::handleFtpUpload`: com `r.ok` e `r.remotePath` diferente do campo,
  `setFtpScriptsPath(r.remotePath)`.
- `README.md`, passo 4 da secao dos scripts (l. 90, "The scripts are uploaded to the path you set"): dizer que, se a pasta
  nao existir no console, o app procura a Aurora e usa a que achar (doc-sync: funcao visivel ao usuario).
- `CHANGELOG.md` (`[Unreleased]`, `### Fixed`), sem subir versao.

## Teste que prova

- `src/electron-app/tests/unit/xboxFtpHandlers.test.cjs` (o harness `createFtpHandlersHarness` ja simula `/ftp/jobs` e
  aceita mocks de `../services/auroraPathHelper` e `../services/settingsService`; estenda-o para uma sequencia de jobs e
  para registrar `writeConfig`). Hoje o mock de `../services/auroraPathHelper` e `{}` e o de `settingsService` nao tem
  `writeConfig`; o `backendGet` do harness devolve sempre o job `id: 7`, entao os dois envios precisam de ids ou estados
  distintos. O mock de `auroraPathHelper` precisa de `discoverAuroraRoot` (o do caso) **e** de `xboxAuroraRoot` (use o
  real, `require("../../services/auroraPathHelper.js").xboxAuroraRoot`, para o teste conferir a regra de verdade):
  1. primeiro job `Error` com `[destino: pasta nao existe; unidades: Usb0]`, `discoverAuroraRoot` -> `/Usb0/Aurora`,
     segundo job `Ready` -> `ok: true`, `remotePath` `/Usb0/Aurora/User/Scripts/Utility/GODSend`, o segundo POST em
     `/ftp/upload-scripts` leva esse `remote_path`, `writeConfig` chamado com ele, nenhum `reportError`;
  2. mesmo erro, `discoverAuroraRoot` -> `null` -> `ok: false`, um `reportError` cuja mensagem comeca com
     `upload GODSend.ini: 550`, um POST so, `writeConfig` nao chamado, `r.error` com a mensagem da pasta nao encontrada;
  3. `discoverAuroraRoot` -> `/Hdd1/Aurora` (mesma raiz) -> igual ao caso 2;
  4. segundo envio tambem falha -> `ok: false`, reporte com os dois erros, `writeConfig` nao chamado;
  5. erro sem o sufixo (`530 Login incorrect`, teste que ja existe) -> `discoverAuroraRoot` nunca chamado;
  6. os testes de hoje do `xbox:ftp-scripts` continuam verdes.
- `src/electron-app/tests/unit/userFriendlyError.test.cjs`: os dois sufixos dao as mensagens novas na area `ftp`, sem
  vazamento tecnico (`hasTechnicalErrorLeak` falso), e `formatErrorForUser(<mensagem nova>, { area: "ftp" })` devolve a
  propria mensagem (a segunda passada do `SettingsPage.tsx`). O texto cru de hoje, sem sufixo
  (`upload GODSend.ini: 550 "Could not create file"`), continua dando a frase de rede (regressao: so o sufixo muda a
  mensagem).

## Plano de teste da task (modo lote: o dev valida sozinho)

- O build do helper (`build`: Go + `tsc` + `renderer:typecheck`) sai 0.
- Em `src/electron-app`, depois do build: `node --test tests/unit/xboxFtpHandlers.test.cjs tests/unit/userFriendlyError.test.cjs`
  verde, e `node --test tests/unit/*.test.cjs` sem falha nova.
- O caminho do cliente pela UI fica para a Aceitacao (`## Roteiro E2E` do doc).

## Observacoes

- Hipotese nao medida, fora do escopo: as capas (`ipc/auroraAssetHandlers.ts`, l. 262, 391, 617, 647, 715) e parte da
  biblioteca derivam a raiz da Aurora de `xboxAuroraRoot(getConfiguredFtpScriptsPath())`, que, com o caminho padrao,
  devolve `/Hdd1/Aurora` antes de olhar a raiz achada por `discoverAuroraRoot` (`auroraPathHelper.ts::xboxAuroraRoot`).
  Esta task reduz o efeito (grava o caminho achado na config), mas nao mede nem muda esses fluxos.
- *(revisão, rodada 1)* Hipótese não medida, fora desta task: um erro de conexão de dados do Go no formato
  `upload main.lua: read tcp <ip>:<porta>-><ip>:<porta>: wsarecv: An existing connection was forcibly closed by the remote host.`
  (formato montado na sonda, não visto em produção) sai cru na tela, com os IPs: `hasTechnicalErrorLeak` não o pega
  (`reports\TASK-0067-revisao\sonda-mensagens.cjs`, bloco "so o erro 2"). O texto cru do prazo de 60 s já tem demanda
  própria ([[electron-envio-dos-scripts-mostra-texto-cru-quando-passa-de-60-s_2027-01-02T00-37]]).
- *(dev, rodada 2)* Achado menor da revisão, não corrigido: na Home (`HomePage.tsx` l. 338 e 409, fora da reserva) a
  mensagem nova vem depois de "Conectado ao Xbox 360 (…), mas não foi possível enviar os arquivos da loja para a Aurora: ",
  e as duas frases repetem "conectou". É só redação; o texto veio do plano.

## Estado

*(2027-01-02, dev)* Análise antes de editar (símbolos abertos):
- `ipc/xboxFtpHandlers.ts::xbox:ftp-scripts` (l. 385) — `backendPost("/ftp/upload-scripts")`, `!r.ok` -> `fail`; `waitForScriptsJob(r.id)` devolve `null` (Ready) ou o texto do erro; exceção cai no `catch` -> `fail(err.message, stack)`. `fail` loga com `host=<IP>` e reporta o texto cru.
- `server/infrastructure/ftp/manager.go::scriptsDestDiagnosis` (TASK-0066) — sufixo exato ` [destino: pasta nao existe; unidades: X]` / ` [destino: pasta existe; unidades: X]`.
- `services/auroraPathHelper.ts::xboxAuroraRoot` — sem segmento `Aurora` devolve `_lastDiscoveredAuroraRoot` ou `/Hdd1/Aurora`; por isso a comparação do prefixo precisa de fronteira (`/Hdd1/AuroraScripts` começa com `/Hdd1/Aurora` como texto). `discoverAuroraRoot` pode lançar (o `backendPost` lança).
- `services/settingsService.ts::writeConfig` (l. 91) — grava parcial, síncrono.
- `userFriendlyError.ts::formatErrorForUser` — nenhuma regra até a 8 casa o texto com sufixo (sonda da revisão do plano); as regras novas entram antes da 9. Ordem: `pasta existe;` antes de `pasta nao existe;` (no texto combinado da nova tentativa, o sufixo do segundo envio é o mais recente; os dois textos não se contêm).
- `SettingsPage.tsx::handleFtpUpload` (l. 485) — `r.ok` mostra `r.remotePath`; falta `setFtpScriptsPath`.
- O `auroraPathHelper.js` real carrega no `node` sem Electron (`node -e require(...)` -> as 4 exportações), então o teste usa o `xboxAuroraRoot` real.

*(2027-01-02, dev, marco 2)* Feito: as 4 partes do `## O que mudar`, testes e validação (abaixo). Falta: só o `entregar`
(abre a revisão do código). Próximo passo numa retomada: ler `## Revisao (rodada N)` se houver.

*(2027-01-02, dev, marco 3 — revisão rodada 1 reprovada)* Corrigido o bloqueante e dois menores (ver `### Rodada 2` no fim).
Falta: só o `entregar` (a revisão confere o delta).

## Correcao (pipeline 20270101-2216, rodada 1)

- `src/electron-app/ipc/xboxFtpHandlers.ts::xbox:ftp-scripts` — o envio virou `uploadTo(path)` (mesmo `POST` + `waitForScriptsJob`).
  Com `[destino: pasta nao existe;` no erro, `::scriptsPathOnDiscoveredAurora` dá o caminho na Aurora achada; um segundo envio
  (exceção dele vira texto, para o primeiro erro continuar no começo do reporte); `Ready` -> `writeConfig({ ftpScriptsPath })`,
  linha `upload complete path=<novo> (Aurora found after: <erro 1 cru>)` sem IP, `{ ok: true, remotePath: <novo> }`; falha ->
  `fail("<erro 1> | nova tentativa em <novo>: <erro 2>")`. Sem caminho novo -> `fail(<erro 1>)` como antes.
- `::scriptsPathOnDiscoveredAurora` (novo) — só reescreve quando o caminho começa, com fronteira de segmento, pela raiz que
  `xboxAuroraRoot` devolve (sem a fronteira, `/Hdd1/AuroraScripts/...` passaria por `/Hdd1/Aurora`, o fallback do
  `xboxAuroraRoot`); exceção do `discoverAuroraRoot` -> log sem IP e `null`; raiz achada igual à de hoje -> `null`.
- `src/electron-app/infrastructure/userFriendlyError.ts::formatErrorForUser` — duas regras `area === "ftp"` logo antes da 9
  (`pasta existe;` primeiro: no texto da nova tentativa o sufixo do segundo envio é o mais recente).
- `src/electron-app/renderer/components/SettingsPage.tsx::handleFtpUpload` — `r.ok` com `r.remotePath` diferente do campo ->
  `setFtpScriptsPath(r.remotePath)`.
- `readme.md` (o git rastreia em minúsculas; a reserva diz `README.md`), passo 4 da seção 4 — a procura da Aurora; `CHANGELOG.md`, `[Unreleased]` `### Fixed`.
- Plano de teste: sem ajuste. Acrescentei dois casos além do rascunho: exceção no segundo envio e caminho personalizado
  (`/Hdd1/GODSend`, `/Hdd1/AuroraScripts/GODSend`) sem reescrita.

## Validacao

- `python <helper> build --bug TASK-0067` -> `rc=0` (`build:server` + `tsc` + `renderer:typecheck`).
- Em `src/electron-app`: `node --test tests/unit/xboxFtpHandlers.test.cjs tests/unit/userFriendlyError.test.cjs` -> todos `✔`,
  entre eles os 4 antigos do `xbox:ftp-scripts` e os novos: Aurora achada em `/Usb0/Aurora` (2 POSTs, `writeConfig` com o
  caminho novo, 0 reportes, linha do log com o erro cru e sem IP); `null` / mesma raiz / descoberta lançando (1 POST, reporte
  `=== 'upload GODSend.ini: 550 ... [destino: pasta nao existe; unidades: Usb0]'`, mensagem da pasta não encontrada);
  segundo envio falhando e lançando (reporte com os dois erros, sem `writeConfig`); caminho personalizado; erro sem sufixo
  (`discoverAuroraRoot` nunca chamado); as duas mensagens sem vazamento (`hasTechnicalErrorLeak` falso) e iguais na segunda
  passada; o texto sem sufixo continua na frase de rede.
- Contraprova: os mesmos dois arquivos de teste contra o `HEAD` (`xboxFtpHandlers.ts` e `userFriendlyError.ts` transpilados com
  `ts.transpileModule` numa cópia em `$CLAUDE_JOB_DIR/tmp/old`, com stub de `electron`) -> `fail 10`: os 8 casos novos + 2 que
  leem `../../../server/.../manager.go` por caminho relativo (ausente na cópia; passam na lane). O "erro sem sufixo" passa
  nos dois (guarda de regressão).
- `node --test tests/unit/*.test.cjs` -> `rc=0`, `tests 839`, `pass 839`, `fail 0`.

## Revisao (rodada 1)

**Resultado:** reprovada — o caminho feliz, o de sem Aurora e a regressão estão certos e provados, mas quando a nova tentativa falha sem o sufixo `[destino: ...]` a tela diz que a pasta da Aurora não foi encontrada, logo depois de o app tê-la achado.

### Achados
- **bloqueante** `src/electron-app/ipc/xboxFtpHandlers.ts:463` (o `fail` da nova tentativa) com `src/electron-app/infrastructure/userFriendlyError.ts:456` — a mensagem da falha da nova tentativa sai do sufixo do **primeiro** erro. O texto combinado `<erro 1> | nova tentativa em <caminho>: <erro 2>` sempre leva o `[destino: pasta nao existe;` do erro 1. Quando o erro 2 não tem sufixo nem regra anterior, a regra nova casa por ele. O comentário da regra diz "the retry's is the last word", mas isso só vale quando o erro 2 traz `pasta existe;`.
  - Cenário: console só com `Usb0` e a Aurora em `/Usb0/Aurora/Data/Databases`, caminho padrão. A descoberta acha `/Usb0/Aurora` e a nova tentativa passa dos 60 s do `waitForScriptsJob`, com o texto do próprio handler, `scripts job 8 still Processing after 60s` (o job segue no backend). A tela mostra então: "O Xbox 360 conectou, mas a pasta da Aurora não foi encontrada no HD do console nem no pendrive. Abra a Aurora no console pelo menos uma vez e tente de novo. Se a sua Aurora fica em outra pasta, informe o caminho em Configurações…". A frase afirma o contrário do que aconteceu (a Aurora foi achada no pendrive, e por isso houve a nova tentativa) e manda o cliente leigo digitar um caminho. Isso contraria o `AGENTS.md` l. 250 (a mensagem mostra exatamente o que fazer). Na Home, a frase vem depois de "Conectado ao Xbox 360 (…), mas não foi possível enviar os arquivos da loja para a Aurora: ".
  - O teste `com o segundo envio lancando excecao` (`xboxFtpHandlers.test.cjs:254`) passa por esse caminho, mas não confere `r.error`.
  - Prova:
    - `sonda-console.cjs`, cenário F (handler compilado da lane, `auroraPathHelper` e `userFriendlyError` reais, backend falso com `cd`/`pwd` e `LIST`/`MKD`/`STOR` como o Go): lane -> `ok: false` com essa frase, 2 POSTs (`/Hdd1/...`, `/Usb0/Aurora/...`), 1 lote de descoberta (45 ops), sem `writeConfig`, e reporte `<erro 1> | nova tentativa em /Usb0/Aurora/User/Scripts/Utility/GODSend: scripts job 8 still Processing after 60s`. Base -> frase de rede.
    - `sonda-mensagens.cjs`: mesma frase para o erro 2 do prazo e para uma conexão de dados caída (`read tcp … wsarecv`, formato não medido em produção). O erro 2 `dial tcp`, `530`, arquivo cortado ou com sufixo já tem mensagem certa.
  - Correção esperada: quando a nova tentativa falha, a mensagem da tela vem do **erro 2**.
    - Erro 2 com `[destino: ...]`: usar a regra dele, como hoje.
    - Erro 2 sem sufixo: usar uma frase em português simples que não negue a Aurora achada (por exemplo, a de rede da área `ftp`, ou uma própria que diga que a Aurora foi achada e o envio para ela não terminou). Ela não pode ser o texto cru: o do prazo é a demanda [[electron-envio-dos-scripts-mostra-texto-cru-quando-passa-de-60-s_2027-01-02T00-37]]. Tem de sair sem vazamento e igual na segunda passada do `SettingsPage.tsx::handleFtpUpload`.
    - O reporte (`reportError`) e a linha do log continuam com os dois erros crus, no formato de hoje.
  - Teste: em `xboxFtpHandlers.test.cjs`, segundo job `Error` com `scripts job 8 still Processing after 60s` deve dar `r.ok` falso, `r.error` que não casa `/não foi encontrada/` nem `/still Processing/`, `hasTechnicalErrorLeak(r.error)` falso, `formatErrorForUser(r.error, { area: "ftp" }) === r.error` e o reporte `=== \`${MISSING_DEST_ERROR} | nova tentativa em ${USB_SCRIPTS_PATH}: scripts job 8 still Processing after 60s\``. Os casos de hoje (inclusive `pasta existe` no erro 2 -> "não deixou gravar") continuam verdes, e o teste deve falhar no código atual.
- **menor** `src/electron-app/renderer/components/HomePage.tsx:338` e `:409` — com a mensagem nova, a Home fica redundante: "Conectado ao Xbox 360 (…), mas não foi possível enviar os arquivos da loja para a Aurora: O Xbox 360 conectou, mas a pasta da Aurora…" (`sonda-mensagens.cjs`, última linha). O texto veio do plano ("algo como"), e a Home está fora da reserva: não reprova.
- **menor** `src/electron-app/ipc/xboxFtpHandlers.ts:464` — se o `writeConfig` lançar depois da nova tentativa `Ready` (erro ao gravar a config em `%APPDATA%`), o `catch` de fora devolve falha e reporta, com os scripts já no console. É uma hipótese, sem caso medido.
- **menor** `src/electron-app/tests/unit/xboxFtpHandlers.test.cjs:259` — o `socket hang up` do teste não é o texto de produção: o `backendPost` rejeita com `networkError` ("… ao contatar o servidor local …", `backendHttp.ts:40`), que cai na regra 4 de `formatErrorForUser`. O reporte que o teste confere continua valendo.

### O que rodou
- `python "C:\projects\pipeline-global\skill\scripts\pipeline.py" --projeto "C:\projects\Downloader-XBOX360-XEX-HDD-Games" build --bug TASK-0067` -> `rc=0` (`build:server` x64/ia32, `tsc`, `renderer:typecheck`).
- Em `src/electron-app`: `node --test tests/unit/xboxFtpHandlers.test.cjs tests/unit/userFriendlyError.test.cjs` -> `tests 49`, `pass 49`, `fail 0`. Os 4 antigos do `xbox:ftp-scripts` e os 8 novos deram `✔`, inclusive o "o 550 dos scripts com o sufixo…".
- Em `src/electron-app`: `node --test tests/unit/*.test.cjs` -> `rc=0`, `tests 839`, `pass 839`, `fail 0`.
- Sondas em `C:\projects\.pg-xbox360\reports\TASK-0067-revisao\`:
  - `node transpile-base.cjs <lane>\src\electron-app base`: `xboxFtpHandlers.ts` e `userFriendlyError.ts` de `git show origin/main:…`, transpilados com o `typescript` da lane.
  - `node sonda-console.cjs <lane>\src\electron-app lane` -> `saida-lane.txt`, e `… base base` -> `saida-base.txt`. Por cenário (lane / base):
    - A (só `Usb0`, Aurora em `/Usb0/Aurora`) e A2 (em `/Usb0/Apps/Aurora`): a lane dá `ok: true` no caminho achado, 2 POSTs, `writeConfig` com ele, o campo com ele, os arquivos lá, nenhum reporte e a linha `upload complete path=… (Aurora found after: <erro 1 cru>)` sem IP; a base dá a frase de rede, sem arquivo.
    - B (sem Aurora) e B2 (Aurora nunca aberta, sem `Data/Databases`): a lane dá a mensagem da pasta não encontrada, 1 POST e o reporte `upload GODSend.ini: 550 … [destino: pasta nao existe; unidades: Usb0]`; a base dá a frase de rede.
    - C (Aurora em `/Hdd1`): nas duas, `ok: true` em `/Hdd1/...`, sem lote de descoberta e sem `writeConfig`.
    - D (personalizado `/Hdd1/GODSend`): sem descoberta, com a mensagem nova.
    - E (campo vazio): `ok` no padrão.
    - F: o bloqueante.
  - `node sonda-mensagens.cjs <lane>\src\electron-app` -> `saida-mensagens.txt`: a tela para cada erro 2 na nova tentativa, a segunda passada e a frase da Home.

### Regressao conferida
- Aurora em `/Hdd1` (o caso de hoje): sonda C, igual à base (1 POST, nenhuma descoberta, config sem mudança).
- Erro sem sufixo (`530`): sem descoberta, pelo teste `com erro sem o sufixo` e pelos 4 testes antigos do `xbox:ftp-scripts`, verdes. Backend caído ou job sumido saem como antes: `uploadTo` mantém o `r.message || r.error || "Upload failed"` e a exceção vai ao mesmo `catch`.
- Caminho personalizado (`/Hdd1/GODSend`, `/Hdd1/AuroraScripts/GODSend`): não reescreve, pelo teste e pela sonda D. A fronteira de segmento em `scriptsPathOnDiscoveredAurora` cobre o *fallback* `/Hdd1/Aurora` de `xboxAuroraRoot`.
- Home e Browse:
  - São quatro chamadas. Na Home: conexão automática (l. 281/323) e manual (l. 359/395). Na Browse: l. 953/993 e l. 1027/1061.
  - Cada uma lê `ftpScriptsPath` da config por `getXboxConnection` a cada conexão e grava a conexão **antes** do IPC, nunca depois. Com a config regravada pela nova tentativa, a conexão seguinte já vai ao caminho novo, e o `ok: true` mostra "Conectado com sucesso" (lido nos call-sites).
- Backend Go:
  - No primeiro envio, o job vira `Error` e o `defer QuitConn` solta o semáforo do IP (`client.go::acquireIP`/`releaseIP`).
  - A descoberta (`/ftp/batch` sem `lock_wait_ms` -> `manager.go::Batch` -> `ConnectToXboxFTP`, aquisição bloqueante) espera essa sessão e usa só o canal de controle (`cd`/`pwd`, `runBatchOps`).
  - A nova tentativa abre outra sessão, com o `LIST` antes do envio (TASK-0066).
- `SettingsPage.tsx:507`: com o campo vazio, depois de um envio normal o campo passa a mostrar o caminho usado (o padrão), e a config continua `""`. O efeito é o mesmo (sonda E); é o que a task pede ("diferente do campo").
- Mensagens novas sem vazamento e iguais na segunda passada, e o texto sem sufixo ainda na frase de rede (teste e `sonda-mensagens.cjs`). `patch state.lua: 550 … [destino: pasta existe; …]` também cai na regra nova.
- Telemetria: o `casador` `upload GODSend.ini: 550` continua no início do reporte em toda falha (testes, sondas B e F).
- Doc-sync: nenhuma rota, IPC, campo de config ou serviço novo. O passo 4 do `readme.md` foi atualizado. O `AGENTS.md` l. 163 só lista a rota. O `CHANGELOG.md` ganhou a entrada em `[Unreleased]`/`### Fixed`, sem versão.

### Rodada 2 — reprovada: com a nova tentativa falhando sem sufixo, a tela dizia que a pasta da Aurora não foi encontrada; correcao: a tela usa o erro 2

- **Bloqueante** — `src/electron-app/ipc/xboxFtpHandlers.ts::xbox:ftp-scripts`: quando a nova tentativa falha, `fail` recebe
  a mensagem da tela à parte (3º parâmetro novo `userError`), feita só do erro 2: `formatErrorForUser(erro 2, { area: "ftp" })`.
  Se ela voltar igual ao texto cru (nenhuma regra o traduz, como `scripts job 8 still Processing after 60s`; medido com
  `node -e` no `userFriendlyError.js` da lane: o do prazo e o `read tcp … wsarecv` voltam crus com `leak false`), entra
  `SCRIPTS_RETRY_FAILED_MSG` ("O programa achou a pasta da Aurora no Xbox 360, mas o envio dos arquivos da loja para ela
  não terminou. Confira se o console continua ligado com a Aurora aberta e tente de novo."). Reporte e log continuam com
  `<erro 1> | nova tentativa em <caminho>: <erro 2>`. O comentário da regra em `userFriendlyError.ts` foi corrigido (o
  handler não traduz mais o texto combinado).
- **Menor (writeConfig)** — `writeConfig` depois do `Ready` da nova tentativa em `try/catch`: se lançar, linha
  `upload scripts: could not save ftpScriptsPath: …` e o envio continua `ok: true` (os scripts já estão no console).
- **Menor (texto do teste)** — o teste da exceção usa o texto do `backendHttp.ts::networkError`
  (`ECONNREFUSED ao contatar o servidor local em …`) e confere `r.error` (a regra 4, não "não foi encontrada").
- **Menor (Home)** — não corrigido (fora da reserva, só redação): em `## Observacoes`.
- Testes novos em `xboxFtpHandlers.test.cjs`: `com o segundo envio estourando o prazo nao diz que a pasta da Aurora nao foi
  encontrada` (reporte `=== <erro 1> | nova tentativa em /Usb0/...: scripts job 8 still Processing after 60s`, `r.error`
  sem `/não foi encontrada/` nem `/still Processing/`, `hasTechnicalErrorLeak` falso, igual na segunda passada) e `com a
  config que nao grava depois da nova tentativa ainda diz sucesso`.

### Validacao (rodada 2)

- `python <helper> build --bug TASK-0067` -> `rc=0`.
- Em `src/electron-app`: `node --test tests/unit/xboxFtpHandlers.test.cjs tests/unit/userFriendlyError.test.cjs` ->
  `tests 51`, `pass 51`, `fail 0` (inclusive `pasta existe` no erro 2 -> "não deixou gravar").
- Contraprova: os mesmos testes contra o handler da rodada 1 (`git show ac968f98:…/xboxFtpHandlers.ts` transpilado com
  `ts.transpileModule` em `$CLAUDE_JOB_DIR/tmp/old`) -> `fail 2`: exatamente os dois testes novos.
- `node --test tests/unit/*.test.cjs` -> `rc=0`, `tests 841`, `pass 841`, `fail 0`.

## Revisao (rodada 2)

**Resultado:** aprovada — o bloqueante da rodada 1 está corrigido. A falha da nova tentativa agora mostra a mensagem do erro dela, ou uma frase própria que não nega a Aurora achada. O teste que prova isso falha no código da rodada 1, e o delta não quebrou nenhum caminho vizinho.

### Bloqueante da rodada 1, conferido
- **Corrigido** `src/electron-app/ipc/xboxFtpHandlers.ts:466-471`: a mensagem da falha da nova tentativa agora sai só do erro 2 (`formatErrorForUser(retryError, { area: "ftp" })`). Quando ela volta igual ao texto cru, entra `SCRIPTS_RETRY_FAILED_MSG`.
  - A comparação `shown === retryError.trim()` é segura: `userFriendlyError.ts::extractRawErrorMessage` (l. 76-77) faz `trim()` na string, e a regra 9 devolve esse `raw`. Por isso o texto cru com `\n\n` no fim (o multierror do jlaffaye) também cai na frase própria.
  - O reporte e a linha do log continuam com `<erro 1> | nova tentativa em <caminho>: <erro 2>` crus, e o `casador` `upload GODSend.ini: 550` continua no início.
  - Prova: `sonda-console.cjs`, com o handler compilado, o `auroraPathHelper` e o `userFriendlyError` reais e o backend falso. Lane -> rodada 1 (`r1/`, transpilado de `ac968f98`):
    - F, nova tentativa passa dos 60 s: "O programa achou a pasta da Aurora no Xbox 360, mas o envio dos arquivos da loja para ela não terminou…" -> "…a pasta da Aurora não foi encontrada…".
    - G2, conexão de dados caída (`1 error occurred:\n\t* write tcp … wsasend …\n\n`): a mesma frase própria -> "não foi encontrada".
    - Nos dois, sem vazamento (`hasTechnicalErrorLeak` falso), igual na segunda passada e sem `writeConfig`.
  - O teste novo `com o segundo envio estourando o prazo nao diz que a pasta da Aurora nao foi encontrada` confere o reporte, a ausência de `/não foi encontrada/` e de `/still Processing/`, o vazamento e a segunda passada. Contraprova (`r1tree/`): o `xboxFtpHandlers.test.cjs` da lane contra o handler de `ac968f98` dá `pass 27`, `fail 2`, exatamente os dois testes novos.

### Achados
- **menor** `src/electron-app/ipc/xboxFtpHandlers.ts:469` — se o próprio erro 2 trouxer `[destino: pasta nao existe;` (a pasta da Aurora achada não pôde ser criada), a tela diz "a pasta da Aurora não foi encontrada no HD do console nem no pendrive", logo depois de o app tê-la achado (sonda G6). Foi o que a rodada 1 pediu ("erro 2 com `[destino: ...]`: usar a regra dele"). O caso exige que o `MKD` falhe dentro de uma Aurora que existe e já rodou, e não há caso medido: não reprova.
- **menor** `docs/.../TASK-0067-…md` l. 210 e 230 — o `### Rodada 2 — …` e o `### Validacao (rodada 2)` do dev vieram logo depois da `### Regressao conferida` da revisão. Pelo nível do título, ficam dentro de `## Revisao (rodada 1)`. O lugar certo é a `## Correcao …`/`## Validacao` do dev, ou uma seção `##` própria. É só organização do doc.
- **menor** (da rodada 1, continua) Na Home (`HomePage.tsx:338`/`409`, fora da reserva), a frase fica redundante. O dev registrou em `## Observacoes`.

### O que rodou
- `python "C:\projects\pipeline-global\skill\scripts\pipeline.py" --projeto "C:\projects\Downloader-XBOX360-XEX-HDD-Games" build --bug TASK-0067` -> `rc=0` (3 binários `verify ✓`, `tsc`, `renderer:typecheck`).
- Em `src/electron-app`: `node --test tests/unit/xboxFtpHandlers.test.cjs tests/unit/userFriendlyError.test.cjs` -> `tests 51`, `pass 51`, `fail 0` (os 14 do `xbox:ftp-scripts` e o dos sufixos com `✔`).
- Em `src/electron-app`: `node --test tests/unit/*.test.cjs` -> `rc=0`, `tests 841`, `pass 841`, `fail 0`.
- Contraprova, em `C:\projects\.pg-xbox360\reports\TASK-0067-revisao\r1tree\`: os `.js` compilados da lane com o `ipc/xboxFtpHandlers.js` de `ac968f98`, rodados com `NODE_PATH=<lane>\src\electron-app\node_modules node --test tests/unit/xboxFtpHandlers.test.cjs` -> `tests 29`, `pass 27`, `fail 2` (os dois testes novos). Saída em `saida-contraprova-r1.txt`.
- `node sonda-console.cjs <lane>\src\electron-app lane|r1|base` (os 16 cenários). Saídas em `saida2-lane.txt`, `saida2-r1.txt` e `saida2-base.txt`.
  - A–D iguais aos da rodada 1 (`diff`).
  - Erro 2 da nova tentativa (G1–G7), como a lane mostra:
    - G1, `pasta existe`: "não deixou gravar".
    - G3, arquivo cortado: a frase do `errFileNotStored`.
    - G4, `backendPost` rejeitando com `networkError`: a regra 4.
    - G5, `530`: usuário e senha.
    - G7, `dial tcp`: "Não foi possível se conectar".
    - Todos sem vazamento e iguais na segunda passada, sem `writeConfig` e com o reporte dos dois erros.
  - H (nova tentativa `Ready` e `writeConfig` lançando) -> `ok: true` no caminho novo, nenhum reporte, a linha `upload scripts: could not save ftpScriptsPath: …` e a config sem mudança.

### Regressao conferida
- Outras chamadas de `fail` (`fail(jobError)` e o `catch` de fora): `userError` é `undefined`, então `formatErrorForUser(raw)` roda como antes. Isso vale para os testes antigos do `xbox:ftp-scripts`, os de sem Aurora / mesma raiz / descoberta lançando e o de erro sem sufixo (todos verdes), e para as sondas B, B2 e D.
- Aurora em `/Hdd1` (sonda C) e campo vazio (sonda E): iguais à rodada 1. C é igual à base (1 POST, sem descoberta, sem `writeConfig`).
- `userFriendlyError.ts`: o delta mudou só o comentário (`git diff ac968f98..HEAD`). Nenhum lugar traduz mais o texto combinado; o reporte e o log não passam por `formatErrorForUser`.
- `writeConfig` lançando (H): o envio fica `ok: true` e a config fica no caminho antigo. A Home e a Browse leem o caminho da config a cada conexão (l. 281/359 e 953/1027), então a conexão seguinte repete a falha no caminho antigo, a descoberta e a nova tentativa, sem perder o envio.
- O doc só ganhou texto no commit do dev (`git show 4522e8ba -- docs/`: 0 linhas removidas). A seção da rodada 1 ficou intacta.
