---
fecha_por: dono
movido_por: agente - 2026-12-23 - "Correcao T1-T4 da v2.12.163 revisada e endurecida na v2.12.167 (credenciais/scriptsPath salvos preservados sem restart, telemetria sem vazar DIR/FILE ou usuario customizado, list_failed x not_xbox, QUIT+FIN polido, banner multi-linha >256 bytes, normalizacao IP:21); Go, 695 unit e 2 suites Electron E2E verdes"
---
# Bug: "Conexão Automática de Rede" diz que o FTP "recusou as credenciais padrão" para qualquer falha do teste, sem o motivo real, e conecta no primeiro IP com a porta 21 aberta sem conferir se é o Xbox

- **Detectado em:** 2026-12-21 16:19 (UTC-3) (chamado #652 do painel, sessão `58823989534771@lid`, `XBOX360_AGENT`)
- **Origem:** conversa de suporte + leitura de
  `src/electron-app/renderer/components/BrowsePage.tsx` (busca automática, linhas 930-997, e `handleManualConnect`, 999-1040),
  `src/electron-app/ipc/xboxFtpHandlers.ts` (`xbox:ftp-test`, 89-118; `xbox:ftp-scan`, 121-170),
  `src/server/interfaces/http/handlers_ftp_manager.go::handleFTPTest` e
  `src/server/infrastructure/ftp/manager.go::Manager.Test`
- **Telemetria:** conta 3699, nenhum erro (`chamado.py memoria 652` → `sem_erros itens=0`). Isso era esperado, porque o `xbox:ftp-test` que falha só grava `appendAppEvent` no log local e não chama `reportError`.
- **Classe:** diagnóstico
- **Severidade:** P2 - Médio. O envio pela rede (FTP ao Hdd1) ficou bloqueado para um cliente LT com BadAvatar já funcionando. Ainda há alternativa: baixar no pendrive ou num HD preparado. Custo medido: ~25 min de tentativas guiadas pelo agente (`[250119]` 18:31 a `[250159]` 18:53 UTC), o chamado aberto e o cliente esperando atendente.
- **Complexidade:** baixa. A mensagem deve vir de `r.log` (dial x login), e o IP achado deve ser conferido antes de conectar (ou todos os candidatos listados).
- **Reincidência:** primeira vez. É a mesma família de [[electron-renderer-envio-pela-rede-diz-falhou-ao-enviar-os-scripts-do_2026-12-05T04-30]] (em `no-ar/`), que corrigiu a etapa **seguinte** (envio dos scripts depois do login). Este bug é a etapa anterior, o `ftp-test`, que aquele doc não tocou.
- **Problema:** #85

## Sintoma, na ordem que o cliente viveu

1. Xbox 360 Super Slim travado, ativado com BadAvatar pelo pendrive de 32 GB preparado no Companion. A Aurora abre e os jogos rodam (`[250074]` "Testei 2 jogos e estão ok").
2. O agente ensinou a mandar jogos ao HD interno por FTP (`[250103]`, `[250104]`, fluxo `lt-ftp`). O cliente abriu "Enviar via FTP" e a busca rodou na sub-rede `192.168.0.X` (`[250119]`).
3. A tela respondeu: *"Xbox encontrado no IP 192.168.0.5, mas o FTP recusou as credenciais padrão."* (`[250122]`, de novo em `[250133]`).
4. Seguindo o agente, o cliente marcou "Ativado" no FTP Server da Aurora (`[250128]` mostrava desmarcado) e redigitou a senha `xboxftp`. Nada mudou: "Já ativei e nada" (`[250145]`), "Fiz isso e nada" (`[250149]`).
5. Pelo "Digitar IP" com `192.168.0.5`, a tela disse *"Falha na conexão FTP para 192.168.0.5. Verifique o IP e certifique-se de que a Aurora está aberta."* (`[250151]`). O agente concluiu que "o erro mudou", mas as duas telas vêm do **mesmo** resultado do backend (ver Causa raiz).
6. O PC do cliente termina em `.15` (`[250153]`), na mesma sub-rede. O agente escalou para o suporte (`[250154]`). Em nenhum momento alguém conferiu que `192.168.0.5` é o IP que a Aurora mostra.

## Evidência

- `Wpp_proccess`: `[250103]`, `[250104]`, `[250119]`, `[250122]`, `[250128]`, `[250133]`, `[250145]`, `[250149]`, `[250150]`, `[250151]`, `[250152]`, `[250153]`, `[250154]`, `[250155]`.
- Citações literais do cliente: "Ele não achou o xbox" (`[250133]`); "Já ativei e nada" (`[250145]`); "Uma coisa que notei é que são 7 dígitos a senha mas aparece 8 bolinhas" (`[250155]`).
- Versão do app: **não determinada pelo app**. O link `versions.digitalstoregames.com/xboxcompanion.exe` foi entregue em `[249572]` (2026-12-21 14:24 UTC) e o app foi instalado em seguida (`[249581]`), então é provavelmente a versão publicada naquele dia. As linhas citadas de `BrowsePage.tsx` não mudam desde `2c62b5e0` (2026-12-09, 2.12.147).

## Causa raiz (provada no código; a causa da falha de conexão no console do cliente não está provada)

1. **A mensagem afirma uma causa que o app não conhece.** `Manager.Test` devolve `OK=false` em dois pontos diferentes: no `goftp.Dial` (porta não responde ou conexão recusada, `[TEST] FAILED: ...`) e no `c.Login` (`[TEST] Login FAILED: ...`). `xbox:ftp-test` só repassa `ok` e um erro genérico (`formatErrorForUser("FTP test failed")`). O motivo fica em `r.log`, que só vai para o log local e para o canal de debug. Em `BrowsePage.tsx:965-968`, qualquer `!testRes.ok` vira "o FTP recusou as credenciais padrão". Em `:1011-1013`, o mesmo `!testRes.ok` vira "Falha na conexão FTP". Por isso a mesma falha muda de texto conforme o botão, e o agente leu isso como mudança de causa (`[250152]`).
2. **A busca pega o primeiro host com a porta 21 aberta.** `xbox:ftp-scan` só testa um `connect` TCP na porta 21 de `.1` a `.254`, e `BrowsePage.tsx:955` usa `scanRes.hosts[0]`. Ninguém confere se aquele host é um Xbox com Aurora (banner do FTP, por exemplo). Na sub-rede do cliente, `192.168.0.5` respondeu na porta 21 às 18:31 UTC, **antes** de ele marcar "Ativado" no FTP Server da Aurora (`[250128]`, 18:34). Se a descrição do print estiver certa, outro aparelho da rede (roteador, NAS, impressora) pode ter sido escolhido no lugar do Xbox. **Não verificado**: o IP que a Aurora mostra nunca foi pedido ao cliente.
3. A falha do `ftp-test` não vai para a telemetria (`xboxFtpHandlers.ts:108-110` não chama `reportError`), e por isso não há log remoto deste caso.

## Hipóteses — nenhuma verificada (o que impediu o FTP no console do cliente)

1. `192.168.0.5` não é o Xbox (item 2 acima). Para medir: pedir o "IP Address" da Aurora (Back na tela de capas) e comparar.
2. O FTP da Aurora não sobe sob BadAvatar até reiniciar a Aurora depois de marcar "Ativado". Para medir: repetir num console LT de teste, marcando o módulo e testando antes e depois de reiniciar.
3. Senha com caractere extra (as "8 bolinhas" de `[250155]`). Não verificado: não se sabe se o campo da Aurora mascara com tamanho fixo. A afirmação do agente em `[250156]` de que a 8ª bolinha "é um espaço" não tem lastro.

## Escopo — o que NÃO é este bug

- Não é o envio dos scripts depois do login ([[electron-renderer-envio-pela-rede-diz-falhou-ao-enviar-os-scripts-do_2026-12-05T04-30]]): aqui o login nem passou.
- Não é o caminho de varredura do Hdd1 ([[aurora-jogos-enviados-por-ftp-ao-hdd1-de-lt-nao-aparecem-porque-hdd1-games-nao-e-caminho-de-varredura_2026-12-15T11-40]]): nenhum jogo chegou a ser enviado.
- O que o agente afirmou ("o erro mudou", "8ª bolinha é espaço") é do lado do agente, no `digitalstoregamesproject`. Este doc só registra que a mensagem do app induziu o primeiro.

## Tarefas propostas

| # | task | teste que prova |
|---|---|---|
| T1 | `xbox:ftp-test` devolve o motivo (`dial` x `login`, a partir de `r.log` ou de um campo novo do `TestResult`), e `BrowsePage.tsx` escolhe a frase por ele nas duas telas | unit de `xboxFtpHandlers` com `/ftp/test` falso falhando no dial e no login, cada um com a frase certa |
| T2 | A busca automática confere o host (banner do FTP ou listagem com `Hdd1`/`Usb0`) antes de declarar "Xbox encontrado" e, com mais de um host, tenta os outros | unit do scan com dois hosts na porta 21, o primeiro não-Xbox |
| T3 | `reportError` na falha do `ftp-test`, com o motivo e sem IP | unit verificando a chamada |
| T4 | Mensagem leiga mandando conferir o IP que a Aurora mostra (Back → IP Address) | revisão do texto |

## Correção (2026-12-21, v2.12.163)

- **T1 (`Manager.Test` + `xbox:ftp-test` + `BrowsePage.tsx` / `HomePage.tsx`):**
  - `src/server/infrastructure/ftp/manager.go::Manager.Test` (`TestResult`) passou a preencher `failureStage` (`dial` | `login` | `not_xbox`), `error` (detalhe técnico), `isXbox` e `drives` (verificando drives Xbox 360 na raiz `/`: `Hdd0..9`, `HddX`, `Usb0..9`, `UsbMU0..9`, `IntMu`, `OnBoardMU`, `MemUnit0..9`).
  - `src/electron-app/infrastructure/xboxFtpDiscovery.ts` centralizou a inferência do motivo (`inferFtpTestFailure`, suportando `failureStage` explícito e fallback em `r.log`), a classificação de banners (`classifyFtpBanner`) e a formatação das mensagens leigas (`formatFtpTestErrorForUser`, `formatDiscoveryFailureMessage`).
  - `BrowsePage.tsx` e `HomePage.tsx` deixaram de culpar as credenciais padrão em qualquer `!testRes.ok`, escolhendo a frase pelo motivo real (`dial`, `login`, `not_xbox`, `backend`) tanto na busca automática quanto no "Digitar IP", além de remover o vazamento de `err.message` no `catch` de `BrowsePage.tsx`.
- **T2 (Verificação do host + fallback para os demais candidatos):**
  - `src/electron-app/ipc/xboxFtpHandlers.ts::xbox:ftp-scan` (`probeFtpHost`) passou a ler o banner FTP da porta 21 (pulando o IP do próprio PC), classificar cada host em `xbox` / `unknown` / `non-xbox`, ignorar banners reconhecidamente não-Xbox (vsFTPd, ProFTPD, FileZilla, roteadores, NAS, impressoras, serviços sem `220`) e ordenar hosts com banner Xbox primeiro.
  - `selectXboxCandidateFromScan` testa cada candidato em ordem até um passar no teste e ser confirmado como Xbox 360 (`isXbox: true` ou banner Xbox); se o primeiro host genérico falhar no login ou não listar `Hdd1`/`Usb0`, tenta o próximo em vez de parar em `hosts[0]`.
- **T3 (Telemetria no `xbox:ftp-test` sem IP):**
  - Toda falha em `xbox:ftp-test` agora chama `reportError("electron-main", "xboxFtpHandlers.ts", "xbox:ftp-test", "stage=<motivo>: ...", ...)` com todos os IPs mascarados para `<ip>` (`scrubIpAddresses`), preservando o detalhe completo com IP no log local (`appendAppEvent`).
- **T4 (Mensagem leiga com Back → IP Address):**
  - Todas as mensagens de falha (busca automática, conexão manual e `xbox:ftp-test`) e o rótulo/ajuda dos modais orientam apertar **Back** na tela de capas da Aurora para conferir o **IP Address**, e não afirmam "Xbox encontrado" quando o host tem banner genérico sem confirmação. Todas as frases são validadas com `hasTechnicalErrorLeak(msg) === false`.

### Verificação (`v2.12.163`)

- `go test -C src/server ./...` (incluindo `src/server/infrastructure/ftp/manager_test.go`, 5/5 cenários com servidor FTP falso local: `dial`, `login`, `not_xbox` sem `Hdd1`/`Usb0`, `LIST` com erro serializando `"isXbox":false` explicitamente, e Xbox confirmado com `Hdd1`/`Usb0`): **PASS**.
- `npm run build:server` (`godsend-windows-x64.exe` e `godsend-windows-ia32.exe` compilados e verificados): **PASS**.
- `npm --prefix src/electron-app run test:safety` (`tsc` + `renderer:typecheck` + **672/672** testes unitários, incluindo **15/15** em `tests/unit/xboxFtpHandlers.test.cjs`, com banners multi-linha RFC 959 `220-` via TCP loopback real, `jsonError` do backend e fallback quando `ok: true, isXbox: false`): **PASS**.
- `npm --prefix src/electron-app run renderer:build` (`tsc --noEmit -p renderer/tsconfig.json` + `vite build`): **PASS**.
- `node src/electron-app/tests/electron/user-friendly-errors-e2e.cjs` (Electron real + preload + IPC + backend Go compilado): **PASS**.
- `node src/electron-app/tests/electron/ftp-auto-discovery-e2e.cjs` (Electron 42 + `BrowsePage.tsx` + `HomePage.tsx` + `preload.js` + `xboxFtpHandlers.js` + backend HTTP local + `/logErr` local + log em disco; 5 cenários, `telemetry=3`, `pageErrors=0`): **PASS**.

## Revisão e endurecimento (2026-12-23, v2.12.167)

A auditoria crítica da correção de `v2.12.163` revelou e corrigiu 6 lacunas residuais:

1. **Credenciais e `ftpScriptsPath` de Configurações eram ignorados e sobrescritos:** `BrowsePage.tsx` e `HomePage.tsx` enviavam `xboxftp`/`xboxftp` fixos e gravavam `/Hdd1/Aurora/User/Scripts/Utility/GODSend` (sem `skipRestart: true`, matando o backend Go no meio de sessões ativas), contradizendo a orientação *"verifique usuário e senha do FTP na Aurora (ou em Configurações)"*. Agora ambos leem `getXboxConnection()`, testam e preservam usuário/senha/caminho configurados (passando `skipRestart: true` ao atualizar só o IP) e diferenciam a frase entre credenciais padrão e configuradas (`usingDefaultCreds`).
2. **Senha vazia explícita suportada ponta a ponta:** `xboxFtpHandlers.ts` (`typeof p.ftpPassword === "string"`) e `handlers_ftp_manager.go::handleFTPTest` (`Password *string`) / `Manager.Test` agora preservam `""` explícito (aceito pela Aurora) em vez de substituir por `"xboxftp"`.
3. **Privacidade na telemetria de `xbox:ftp-test`:** `sanitizeFtpTestLogForTelemetry` filtra `extraLogs` apenas para linhas diagnósticas `[TEST]` (nunca enviando nomes de pastas/arquivos `DIR`/`FILE` de servidores FTP não-Xbox) e mascara usuários customizados para `<user>` além dos IPs (`<ip>`).
4. **Erro em `LIST /` diferenciado de `not_xbox`:** `Manager.Test` (`TestResult.ListError`) e `xbox:ftp-test` (`listFailed`) distinguem falha ao listar pastas (ex.: firewall/PASV) de uma raiz confirmadamente não-Xbox, evitando chamar o próprio Xbox de *"não é o videogame"* quando `LIST /` falha em um único candidato genérico (mantendo o fallback para um 2º host confirmado).
5. **Sonda `probeFtpHost` e banners Xbox:** classificação movida para antes do corte de 256 bytes em banners multi-linha RFC 959 `220-`; desconexão polida via `sock.end("QUIT\r\n")` com timer `.unref()` de 200 ms em vez de `sock.destroy()` síncrono antes do flush (evitando TCP RST no `FtpDll.xex`); regex ampliada para `FreestyleDash`, `FSD3`, `AuroraFTP` e `XeXLoader`.
6. **Normalização de IP manual:** `normalizeXboxFtpHost` limpa `ftp://`, barra final e sufixo `:21` (`192.168.0.23:21` → `192.168.0.23`) e rejeita IPs/portas malformados com mensagem leiga (`invalid_ip`) antes de discar ou gerar ruído de telemetria.

### Verificação (`v2.12.167`)

- `go test -C src/server ./...` (incluindo 6/6 em `src/server/infrastructure/ftp/manager_test.go`): **PASS**.
- `npm run build:server` (`godsend.exe`, `godsend-windows-x64.exe` e `godsend-windows-ia32.exe`): **PASS**.
- `npm --prefix src/electron-app run test:safety` (`tsc` + `renderer:typecheck` + **695/695** testes unitários, incluindo **19/19** em `tests/unit/xboxFtpHandlers.test.cjs`): **PASS**.
- `npm --prefix src/electron-app run renderer:build`: **PASS**.
- `node src/electron-app/tests/electron/ftp-auto-discovery-e2e.cjs` (**6/6** cenários, `telemetry=3`, `pageErrors=0`): **PASS**.
- `node src/electron-app/tests/electron/user-friendly-errors-e2e.cjs` (Electron + backend Go compilado): **PASS**.


