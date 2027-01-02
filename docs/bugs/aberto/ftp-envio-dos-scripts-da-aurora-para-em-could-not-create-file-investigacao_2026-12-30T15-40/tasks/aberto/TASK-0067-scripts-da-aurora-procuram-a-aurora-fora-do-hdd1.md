---
tipo: implementacao
demandas: [ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40]
depende_de: [TASK-0066]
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
