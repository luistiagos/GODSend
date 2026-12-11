---
movido_por: Luis Tiago - 2026-12-11 - "Migrar + init"
---
# Bug: "Enviar direto para o Xbox (Rede)" diz "Conectado ao IP X, mas falhou ao enviar os scripts do Aurora" sem dizer por quê, e quando diz "Conectado com sucesso" ainda não sabe se os scripts chegaram

Prioridade: P3 — 1 conversa (sem chamado), 0 reembolsos, US$ 0,88 em gerações, última 2026-11-05, vivo na versão publicada (2.12.139: `BrowsePage.tsx` descarta `uploadRes.error`; `xbox:ftp-scripts` e `/ftp/upload-scripts` sem `reportError`); causa da falha não determinada

- **Detectado em:** 2026-12-05 04:30 UTC (triagem geral dos candidatos B6/B11 da análise de 2026-12-03; sessão `17746972680353@lid`, sem chamado, `XBOX360_AGENT`)
- **Origem:** conversa de suporte + leitura de
  `src/electron-app/renderer/components/BrowsePage.tsx` (busca automática e `handleManualConnect`),
  `src/electron-app/ipc/xboxFtpHandlers.ts` (`xbox:ftp-test`, `xbox:ftp-scripts`, `getLocalIPAddress`),
  `src/electron-app/infrastructure/backendHttp.ts::backendPost`,
  `src/server/interfaces/http/handlers_ftp_manager.go::handleFTPTest` / `::handleFTPUploadScripts` e
  `src/server/infrastructure/ftp/manager.go::doUploadScripts`
- **Errors (serviço):** nenhum. Na telemetria do `xbox-360-companion` desde 2026-11-01 (790 erros), nada de FTP ou de scripts entre 04/11 e 05/11.
- **Classe:** diagnóstico
- **Severidade:** P3 - Baixo pela matriz (mensagem que não diz o motivo), com custo real: a conversa acabou sem o jogo no console (o último turno é de 05/11 00:55). O agente leu a mensagem como "FTP desligado" e passou 40 minutos procurando um menu de FTP na Aurora, mas o app já tinha entrado no FTP com usuário e senha.
- **Complexidade:** baixa — mostrar `uploadRes.error`, reportar a falha e, no sucesso, esperar o job.
- **Reincidência:** primeira vez. [[electron-browse-queue-game-erro-desconhecido-sem-motivo_2026-09-05T12-00]] é a mesma família (erro sem motivo), em outra tela (a fila).

## Sintoma, na ordem que o cliente viveu

1. Console RGH (Corona, Glitch2, Aurora 0.7b, DashLaunch), com HD interno e jogos nele. A Aurora mostrava o IP `192.168.18.177` (`[167581]`).
2. O Companion foi baixado de novo, porque não abria (`[167599]`). Em "Enviar direto para o Xbox (Rede)", a busca na sub-rede `192.168.18.X` achou o console (`[167607]`).
3. A tela respondeu: *"Conectado ao IP 192.168.18.177, mas falhou ao enviar os scripts do Aurora."* (`[167609]`).
4. O agente mandou ligar o FTP na Aurora por "Start > Settings > Network > Enable FTP Server" (`[167610]`). A cliente andou pelos menus da Aurora e do DashLaunch até 00:55 (`[167621]` a `[167711]`) e não achou a opção. A conversa parou aí.

## Evidência

- `Wpp_proccess`: `[167581]`, `[167599]`, `[167607]`, `[167609]`, `[167610]`, `[167646]`, `[167684]`, `[167711]`.
- **O FTP estava ligado e aceitou o login.** A busca automática (`BrowsePage.tsx`) só escreve "Conectado ao IP ..., mas falhou ao enviar os scripts" depois de `ftpTestConnection` com `xboxftp`/`xboxftp` devolver `ok` (senão a mensagem seria "o FTP recusou as credenciais padrão"). `handleFTPTest` chama `FTPMgr.Test(ip, user, password)`.
- **A falha veio antes do envio ao console.** `handleFTPUploadScripts` só agenda o job (`UploadScripts` → `go doUploadScripts`) e responde `{"ok": true, "id": ...}` na hora. `uploadRes.ok` só sai falso quando:
  - `xbox:ftp-scripts` não acha o IPv4 local (`getLocalIPAddress` → `null`) e devolve `ok: false` sem chamar o backend;
  - `backendPost` rejeita (backend fora ou ainda subindo, timeout) e cai no `catch`;
  - o backend devolve `jsonError` (400: campo vazio), sem `ok`.
  Qual dos três foi não dá para saber: o motivo está em `uploadRes.error`, que a tela descarta, e no `app.log` local (`FTP upload scripts failed` / `FTP error:`), que não chega a ninguém.
- **O sucesso também não confere o envio.** No caminho bom, a tela diz "Conectado com sucesso" e chama `onSuccess` assim que o job é aceito. Se `doUploadScripts` falhar depois (por exemplo, `Stor` recusado em `/Hdd1/Aurora/User/Scripts/Utility/GODSend`, que é caminho fixo), o erro fica só em `j.Error`, e a tela já disse que deu certo.

## Hipóteses — nenhuma verificada

1. Backend fora do ar ou reiniciando na hora do envio. A cliente tinha acabado de baixar o app de novo porque ele "não entrava" (`[167599]`), e o `ftp-test` imediatamente antes passou pelo mesmo backend, o que enfraquece a hipótese.
2. `getLocalIPAddress` devolve a primeira interface IPv4 não interna (pode ser VPN, Hyper-V ou VirtualBox). Isso não dá `null`, então não explica o `ok: false`, mas faz o `state.lua` receber um `BRAIN_IP` errado no caminho de sucesso. Medir à parte.
3. A versão do app na data é desconhecida. A telemetria de 04/11 22:42–22:51 UTC (`12670`, `12674`: "update aplicado mas a versão não mudou: 2.12.106 -> 2.12.123") pode ser desta máquina, mas não há `account_id` nem hostname que provem.

## Escopo — o que NÃO é este bug

- Não é FTP desligado na Aurora: o teste com login passou.
- Não é limite do console: o console é RGH com Aurora, o caso que a tela atende.
- O agente procurando o menu de FTP é falha do agente sobre um diagnóstico que a tela não deu. Ficou registrado como caso candidato em `digitalstoregamesproject/docs/modules/chatbot-whatsapp/casos-candidatos-pos-venda.md` (2026-12-05).

## Tarefas propostas / Proximos passos

1. `BrowsePage.tsx` (busca automática e `handleManualConnect`): mostrar `uploadRes.error` (já em linguagem leiga, via `formatErrorForUser`) no lugar da frase fixa. Teste de renderer: `ftpAuroraScripts` devolve `{ok:false, error:"X"}` → a tela mostra "X".
2. `xbox:ftp-scripts`: `reportError` quando `r.ok` for falso e no `catch`, com IP mascarado.
3. Sucesso de verdade: esperar o job de `/ftp/upload-scripts` (`GET /ftp/jobs`) até `done` ou `error` antes de dizer "Conectado com sucesso". Mostrar `j.Error` quando o job falhar. Teste Go com FTP falso que recusa `STOR`: o job termina em erro e a tela recebe o motivo.
4. Depois disso, um envio real num RGH com a Aurora fora de `Hdd1:\Aurora` (por exemplo, rodando do pendrive) para ver se o caminho fixo `/Hdd1/Aurora/User/Scripts/Utility/GODSend` é aceito.

## Análise para a correção (2026-12-09)

### Símbolos abertos

- `src/electron-app/ipc/xboxFtpHandlers.ts::xbox:ftp-scripts` — devolve `{ok, remotePath, error}`; `error` já passa por `formatErrorForUser(…, {area:"ftp"})`. Em `r.ok` devolve sucesso **só com o job aceito**: nunca consulta o job. Falhas vão para `appendAppEvent`, nunca para `reportError`. Em exceção: `catch` → `{ok:false, error}` (não propaga).
- `src/electron-app/infrastructure/backendHttp.ts::backendPost` — resolve com o JSON; corpo não-JSON vira `{error: data}`; rede/timeout rejeitam. `backendGet` devolve o corpo cru (string).
- `src/server/interfaces/http/handlers_ftp_manager.go::handleFTPUploadScripts` — 400 com `jsonError` se faltar campo; senão `{"ok":true,"id","name"}` na hora. `::handleFTPJobs` (`GET /ftp/jobs`) → `{"ok":true,"jobs":[ManagerJob…]}`.
- `src/server/infrastructure/ftp/manager.go::doUploadScripts` — falhas (connect, leitura da pasta, `Stor`, `state.lua`) gravam `j.State="Error"` e `j.Error`, **sem log**; sucesso `j.State="Ready"`. JSON do job: `id`, `state`, `error`.
- `src/electron-app/ipc/toolsHandlers.ts::xbox:move-game` — já tem o padrão de polling em `/ftp/jobs` (achar por `id`, `Ready`/`Error`).
- `src/electron-app/infrastructure/telemetry.ts::reportError(component, file, method, message, pageUrl, extraLogs, terminal)` — nunca lança; dedup por `component|message` (por isso o IP fica fora da mensagem).
- Chamadores de `ftpAuroraScripts`: `BrowsePage.tsx::XboxDiscoveryModal` (busca automática e manual — frase do cliente bate com este), `HomePage.tsx` (busca automática e manual: frase fixa "verifique espaço livre"/"tente em instantes", também descarta `error`), `SettingsPage.tsx` (já mostra `r.error`).

### Hipóteses descartadas

- Teste Go com FTP falso recusando `STOR`: `doUploadScripts` já grava `j.Error` corretamente em todo ramo; o defeito é o Electron não ler o job. Não precisa de mudança no Go.
- Teste de renderer: o app não tem infra de teste de componente (só `node --test` sobre o JS compilado). A mudança do renderer é trocar a frase fixa por `uploadRes.error`; fica coberta por typecheck. O teste fica no handler IPC, que é onde está a lógica.

### O que será feito

1. `xbox:ftp-scripts`: depois do `ok` do backend, consultar `GET /ftp/jobs` até o job `id` ficar `Ready` (sucesso) ou `Error` (devolve `formatErrorForUser(job.error)`), com prazo de 60 s (estourou → falha "não confirmou"). Job sumido da lista → falha. `reportError` em toda falha, sem IP na mensagem. Teste: `tests/unit/xboxFtpHandlers.test.cjs` (backend aceita + job `Error` → `ok:false` e reporte; job `Processing`→`Ready` → `ok:true`; backend rejeita → `ok:false` e reporte).
2. `BrowsePage.tsx` e `HomePage.tsx`: mostrar `uploadRes.error` no lugar da frase fixa.

## Status (2026-12-09)

- **Corrigido em 2.12.147, sem publicar.** Tarefas 1, 2 e 3 da lista proposta feitas como descrito em "O que será feito" (prazo do job: 60 s; job sumido = falha).
- Provas: `node --test tests/unit/xboxFtpHandlers.test.cjs` → 4/4; `npm run test:safety` (tsc + typecheck do renderer + unitários) → 529/529; `renderer-dist` refeito.
- O motivo mostrado ao cliente é o de `formatErrorForUser(…, {area:"ftp"})`; um `STOR` recusado (550) cai na frase genérica de FTP. O motivo técnico chega pela telemetria (`xbox-360-companion/electron-main`, método `xbox:ftp-scripts`) — é por lá que a causa do caso de 04/11 vai aparecer na próxima ocorrência.
- **Falta:** publicar; tarefa 4 (envio real com a Aurora fora de `Hdd1:\Aurora`); reteste de campo.
