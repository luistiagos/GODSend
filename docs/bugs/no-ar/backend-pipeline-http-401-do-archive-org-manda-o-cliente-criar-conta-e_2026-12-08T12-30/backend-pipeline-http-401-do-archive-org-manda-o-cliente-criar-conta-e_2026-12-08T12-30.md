---
movido_por: gerador - 2026-12-21 - "publicado/2.12.158 contem o movimento para testado/ e os commits que citam a demanda"
versao_minima: 2.12.158
---
# Bug: HTTP 401 do archive.org vira "crie uma conta" na tela do app, e o jogo fica sem nenhuma fonte

- **REABERTO em 2026-12-20** (triagem `triagem-bugs-prod`): 5 erros de telemetria em 2.12.145, 2.12.150 e 2.12.152, todos com `login_compartilhado=em_andamento`. Causa provável: corrida entre os segmentos do download. Ver "Reaberto 2026-12-20" no fim.
- **Status:** em `retest/` desde 2026-12-08. Corrigido na 2.12.145 (commit `7840c4a`) e **publicada em 2026-12-08** (HF + R2 + `version.json` conferidos, x64 e ia32: tamanhos e sha256 iguais aos locais). **Falta o reteste de campo**: o PC do cliente do #541 ainda não rodou a 2.12.145 e a causa do 401 nele segue não provada; se voltar, o erro de telemetria traz `IAAuthDiagnostic()` (cookie do usuário, sessão no jar, estado do login compartilhado) e mostra qual caminho falhou. O bug do agente (prompt) é outro doc, no `digitalstoregamesproject`, e **não** está corrigido.
- **Detectado em:** 2026-12-08 11:30 (UTC-3), chamado #541, sessão `118232245641292@lid`
- **Origem:** conversa de suporte + telemetria 16080 (com os 4 logs de provedor) + leitura de `user_error.go`, `fallback.go`, `ia_auth.go`, `ia.go`
- **Classe:** falha funcional (jogo sem fonte) + mensagem errada ao usuário
- **Severidade:** P1 proposta (o jogo não baixa e o cliente é mandado fazer um passo que não procede)
- **Complexidade:** média (a parte do texto é baixa; a causa do 401 com a conta compartilhada ainda não foi provada)
- **Decisão do dono (2026-12-08):** o XBOX Companion tem uma conta compartilhada que loga sozinha (mesma estratégia dos outros projetos). Pedir conta ao cliente não procede e "este erro jamais deveria ocorrer".

## Sintoma

`Sonic Adventure 2 (World) (XBLA)` (plataforma `digital`) falha com "O site onde o jogo está hospedado pediu login ou
bloqueou o download agora. Entre com sua conta gratuita do Internet Archive em “Configurações”...". O agente repetiu e
mandou o cliente criar conta no archive.org com um Google Docs.

## Evidência

- `Wpp_proccess` 227781 (print do erro) e 227785 (`XBOX360_AGENT` manda criar conta no archive.org). Versão do cliente
  2.12.144, a publicada.
- Telemetria 16080, `pipeline v2.12.144`, 4 logs de provedor, na ordem da cadeia:
  1. `huggingface: plataforma digital nao suportada no HuggingFace`
  2. `ia: Download failed: HTTP 401 — este item do Internet Archive exige conta logada...`
  3. `minerva: Minerva torrent failed: download muito lento, alternando para o próximo provedor`
  4. `minerva (retry): Minerva sem fontes ativas (peers: 56, seeders: 0) por 45s: download estagnado sem dados`

## Causa raiz (provada no código)

- **Do texto errado:** `fallback.go:106-121` (`recordError`) guarda como `reportedErr` o primeiro erro que não é "jogo não
  encontrado". Aqui foi o do `ia` (401). `fallback.go:278-281` passa só esse erro por `app.FormatErrorForUser`, e
  `user_error.go` (casamento por substring `401`/`403`/`unauthorized`) devolvia a frase de criar conta. A causa real, ficar
  sem fonte (IA recusou, Minerva sem seeders), nunca chegou ao usuário. O front tinha a mesma regra em
  `userFriendlyError.ts:280`.
- **Do agente:** `digitalstoregamesproject/.../prompts/fragments/sales_agent_base.md:216` afirma que "link de jogo que não
  abre = login do Internet Archive" (regra dos links manuais da planilha) e `instrucoes/xbox360.md:109-110` repete. O
  agente aplicou isso a um erro do app, que loga sozinho.

- (antes) `src/server/app/user_error.go`: 401/403 agora diz "recusou o download... Não precisa criar conta nem fazer login. Tente
  novamente em alguns minutos ou escolha outra versão".
- `src/electron-app/infrastructure/userFriendlyError.ts`: mesma troca. `renderer-dist` refeito (`index-D7tCXaH0.js`; o
  `index-DolDk6-H.js` saiu).
- `src/server/infrastructure/download/ia.go` (`iaHTTPError`): texto de log/telemetria sem instrução de login.
- `src/server/app/user_error_test.go`: caso novo, proíbe "conta gratuita", "Internet Archive", "Configurações". `go test`
  de `./app` (FormatErrorForUser) e de `./infrastructure/download` passa; `renderer:build` (com typecheck) passa.

## Por que a conta compartilhada tomou 401 (investigação de 2026-12-08)

**Provado (comandos rodados hoje, sem imprimir segredo):**

1. O item é restrito a login: `microsoft_xbox360_digital_part7` está na coleção `loggedin`, `access-restricted-item: true`
   (`curl https://archive.org/metadata/microsoft_xbox360_digital_part7`). Partes 1, 2, 3, 5 e 7 são restritas; 4 e 6, abertas.
   Os itens do catálogo HuggingFace (`mx360gcxpt1-x360-ztm`, `mx360gckx360-ztm`) também são `loggedin`.
2. Sem sessão, o archive.org responde exatamente `401` ao `Range: bytes=0-0` do arquivo. Logo, 401 = requisição anônima.
3. A conta compartilhada funciona: endpoint de credenciais 20/20 respostas 200 em ~0,45 s; login devolve `logged-in-sig`; o
   arquivo responde `206` (`Content-Range: bytes 0-0/1979927339`), tanto em Python quanto no caminho real do app
   (`LoadIAAuthFromEnv` → `EnsureIAAuthSession` → `ApplyArchiveOrgHeaders` → `IAHTTPClient`, com o redirect para `dnNNN.ca.archive.org`),
   e também depois de `RefreshIAAuthSession`. O login leva ~6 s.
4. Não é uma sessão derrubando a outra: com a mesma conta logada em duas sessões (A e B), A continuou `206` depois do login
   de B e 30 s depois.
5. Não é um cliente só: 22 erros 401/403 de `xbox-360-companion/pipeline` entre 2026-11-28 e 2026-12-08, versões 2.12.134 a
   2.12.144, fontes `ia` e `huggingface`, jogos diferentes (`errors` 15039 … 16080). A telemetria atual não traz o estado do
   login (só os `providerErrors`), então a causa em cada PC não é separável com os dados existentes.

**Caminhos no código que deixam o cliente anônimo (lidos, não reproduzidos no PC do cliente):**

- `config.go:720` `ApplyArchiveOrgHeaders`: `_ = a.EnsureIAAuthSession()` ignora a falha. Uma falha de login (credencial ou
  login lento/fora) vira `iaAutoLoginLastErr` e, por `ia_auth.go:222`, todo pedido nos 2 min seguintes sai sem sessão.
- `ia_auth.go:252-257` `RefreshIAAuthSession`: dentro do cooldown, sem cookie devolve o erro antigo (não tenta de novo) e com
  cookie devolve `nil` sem relogar, então o retry reusa a sessão que acabou de dar 401.
- `ia_auth.go:246` e `settingsService.ts:237-240`: se há cookie/Authorization salvo em Configurações, `IACookieHeader` fica
  preenchido, `EnsureIAAuthSession` considera a sessão pronta e `RefreshIAAuthSession` vira no-op. Um cookie pessoal
  vencido deixa o app anônimo para sempre e a conta compartilhada nunca é usada. O texto antigo mandava o cliente
  justamente para essa tela.
- Com o 401, a cadeia cai para a Minerva; nos itens `digital`, sem seeders, o jogo fica sem fonte.

**Ainda não provado:** qual desses caminhos ocorreu no PC do cliente do #541 (2.12.144, app recém-reiniciado às ~13:55).
Para decidir: pedir o log do app com as linhas `Internet Archive:` (`automatic shared-account login failed`, `session
refresh failed`, `Cookie header set`) ou esperar a próxima ocorrência, que agora traz o diagnóstico (abaixo).

## Auto-cura do 401 (feito em 2026-12-08, commit `7840c4a`)

`src/server/app/ia_auth.go` (+ campos em `app.go`, `ApplyArchiveOrgHeaders` em `config.go`):

1. **Login falho não trava mais por 2 min.** A trava longa (`archiveAutoLoginCooldown`) só vale depois de um login que deu
   certo. Depois de falha, a espera é `archiveAutoLoginRetryDelay` (5 s). `RefreshIAAuthSession` espera esse tempo e tenta
   `archiveAutoLoginAttempts` (2) vezes, em vez de devolver o erro antigo. `EnsureIAAuthSession` continua com 1 tentativa por
   pedido (roda também em leituras públicas de catálogo).
2. **Refresh paralelo dá um login só.** `iaLoginGen` (contador) faz quem esperou o mutex devolver o resultado de quem já tentou;
   8 workers com 401 juntos geram 1 login. Dentro de 2 min de um login bem-sucedido o Refresh não relogga (como antes).
3. **Cookie/Authorization pessoal recusado cai para a conta compartilhada.** `iaUserCredsRejected` (por execução): o valor salvo
   em Configurações não é apagado, só deixa de ser usado, e o `Authorization` deixa de ser enviado. O diagnóstico mostra
   `rejeitado`.

Provas: `app/ia_auth_refresh_test.go` (5 testes: retry após falha, volta depois da espera curta, desiste após as tentativas,
credencial rejeitada, 8 refreshes paralelos = 1 login) e `ia_auth_diag_test.go`; `go build`, `go vet` e `go test` de `app`,
`infrastructure/download`, `services/cache`, `services/pipeline` passam. Prova real no archive.org (programa temporário, já
apagado): cookie pessoal inválido → `401` no `Sonic Adventure 2` → Refresh → conta compartilhada → `206`.

Limite conhecido: não há `-race` nesta máquina (sem compilador C); a concorrência foi coberta pelo teste paralelo.

## Diagnóstico no erro 401 (feito em 2026-12-08, commit `7840c4a`)

- `ia_auth.go`: `App.IAAuthDiagnostic()` (sem segredo: cookie/authorization do usuário sim/não, sessão no jar sim/não, estado e
  último erro do login compartilhado; usa `TryLock` para não travar o relato). `ia.go`: `iaHTTPError` anexa o diagnóstico
  nos 401/403. Teste: `app/ia_auth_diag_test.go` (inclui que o cookie não vaza). `go build`, `go vet` e `go test` passam.

## Tarefas propostas

1. **Provar a causa no PC do cliente:** pedir o log local (linhas `Internet Archive:`) ou ler o diagnóstico na próxima
   telemetria 401. Teste: o download do Sonic Adventure 2 conclui nesse PC.
2. ~~Tornar o 401 auto-curável~~ **feito em 2026-12-08, commit `7840c4a`** (ver "Auto-cura do 401" abaixo). Falta só confirmar no PC
   do cliente do #541 depois de publicar.
3. **Cobertura do catálogo `digital`:** listar quantos títulos dependem só do `ia` (HF não serve `digital`) e podem falhar
   do mesmo jeito.
4. **Agente:** ver o doc irmão no `digitalstoregamesproject` (moratória de prompts: caso de eval e aprovação do dono).
5. ~~Bump, `CHANGELOG.md` e doc-sync~~ feitos na 2.12.145 (commit `7840c4a`); publicada em 2026-12-08.

## Reaberto 2026-12-20 — o 401 voltou com o fix, e o diagnóstico aponta uma corrida entre segmentos

Origem: triagem de telemetria de 2026-12-20 (`triagem-bugs-prod`). Erro triado e fechado: `17513`. Mesma assinatura,
ainda abertos fora do escopo pedido: `16470`, `16819`, `17396`, `17490`.

### Versão do cliente x fix

O fix `7840c4a` é de 2026-12-08 (2.12.145). Os 5 erros rodavam versões com ele (`user_agent` = `pipeline vX`):

| erro | data (UTC) | versão | diagnóstico anexado ao 401 |
|---|---|---|---|
| `16470` | 2026-12-13 00:14 | 2.12.145 | `cookie_do_usuario=nao authorization_do_usuario=nao sessao_no_jar=nao login_compartilhado=em_andamento` |
| `16819` | 2026-12-15 00:02 | 2.12.150 | idem |
| `17396` | 2026-12-19 23:32 | 2.12.152 | idem |
| `17490` | 2026-12-20 14:38 | 2.12.152 | idem |
| `17513` | 2026-12-20 18:25 | 2.12.152 | idem |

Medido no `all.json` do `telemetria.py open` (busca por `HTTP 401 from archive.org` na `message`, qualquer status): 5 erros,
os 5 acima. No `17513` o jogo (`Call of Duty - Advanced Warfare (Japan) (Game Disc)`) ficou sem fonte nenhuma: `huggingface:
jogo nao encontrado no catalogo`, `ia:` o 401 acima e `minerva: ... seeders: 0 por 45s`.

É a mesma falha que este doc diz ter corrigido ("o login compartilhado se refaz sozinho"): um 401 com a conta
compartilhada que derruba a fonte `ia`.

### O que o diagnóstico diz, lido no código

- `src/server/app/ia_auth.go::IAAuthDiagnostic` (linha 320): `login_compartilhado=em_andamento` sai quando
  `iaAutoLoginMu.TryLock()` falha, ou seja, **outro goroutine está com o login compartilhado em curso** no instante em
  que o erro é montado. Isso nos 5 de 5.
- `src/server/infrastructure/download/ia.go` (função dos segmentos, `authRefreshed *atomic.Bool`): no 401/403, só o
  segmento que ganha o `authRefreshed.CompareAndSwap(false, true)` (linha 1078) chama `RefreshIAAuthSession`. Os
  outros segmentos do mesmo download que também tomam 401 pulam o refresh e caem em
  `return nil, 0, iaHTTPError(status, originalURL, s.App.IAAuthDiagnostic())` (linha 1093). O terceiro valor de retorno é
  o erro **fatal** do segmento (o mesmo formato da linha 1062, `return nil, 0, wrapped`, quando as tentativas acabam).
- `ia_auth.go::RefreshIAAuthSession` segura `iaAutoLoginMu` durante `loginSharedWithRetryLocked`, que pode dormir
  `archiveAutoLoginRetryDelay` (5 s) e tentar `archiveAutoLoginAttempts` vezes.

Conclusão provável (não reproduzida): o segmento 1 está refazendo o login, o segmento 2 toma o mesmo 401, encontra o
`authRefreshed` já marcado e mata o download com erro fatal, antes de o login do segmento 1 terminar. O teste de
"8 refreshes paralelos = 1 login" (`app/ia_auth_refresh_test.go`) prova que o login não se repete, mas não que os
segmentos perdedores **esperam** o resultado dele.

`sessao_no_jar=nao` também nos 5: a primeira requisição já saiu sem sessão. `EnsureIAAuthSession` faz uma tentativa só
e o erro dela é ignorado em `config.go::ApplyArchiveOrgHeaders` (já descrito em "Por que a conta compartilhada tomou 401").
Por que o login inicial não deixou sessão no jar continua sem prova.

### O que deve ser feito

- ~~T-nova — o segmento que toma 401 com `authRefreshed` já marcado espera o refresh em curso (pela geração `iaLoginGen`
  ou um canal) e repete a requisição uma vez, em vez de devolver erro fatal. Prova: teste com servidor falso que
  devolve 401 a N segmentos simultâneos até o login terminar; hoje o download falha, depois conclui.~~ **feito em 2026-12-20 (2.12.157).**
- ~~Medir, no log do pipeline, se o login compartilhado inicial falha (linha `[WARN] Internet Archive: automatic
  shared-account login failed`) nesses clientes. O anexo do `17513` traz só uma linha por provedor.~~ **feito em 2026-12-20 (2.12.157):** eventos recentes sem segredo (`IAAuthRecentEvents`) anexados aos `logs` da telemetria em `fallback.go` quando há falha de `archive.org` / 401 / 403.

### Correção da corrida entre segmentos e telemetria de auth (feito em 2026-12-20, 2.12.157)

**Reprodução antes da correção:** `TestDynamicParallel401WaitsForInFlightSharedLoginAndCompletes` (4 workers paralelos batendo em 401 enquanto `LoginSharedFn` leva 150 ms) falhou com o erro exato dos 5 relatos de produção:
`HTTP 401 from archive.org: acesso recusado mesmo com a sessao da conta compartilhada (item restrito ou sessao nao autenticada) [cookie_do_usuario=nao authorization_do_usuario=nao sessao_no_jar=nao login_compartilhado=em_andamento]`, mesmo com o login concluindo 150 ms depois (`[INFO] Internet Archive: session refreshed after 401/403`).

**Alterações:**

- `src/server/app/app.go` e `src/server/app/ia_auth.go`:
  - `IALoginGeneration()` expõe a geração monotônica de rodadas de login compartilhado.
  - `RefreshIAAuthSessionSince(seenGen)` substitui a coordenação `authRefreshed` por um *singleflight* com canal `iaLoginWaitCh` (sem segurar `iaAutoLoginMu` durante rede/espera): todos os segmentos que chegam no 401/403 da mesma geração aguardam a mesma rodada de login (ou recebem o resultado já encerrado dela via caminho rápido em `iaAuthDiagMu`) sem disparar nova tentativa. Uma falha isolada de `EnsureIAAuthSession` (1 tentativa) não impede `RefreshIAAuthSessionSince` de tentar sua rodada de 2 tentativas.
  - `iaAutoLoginMu` passou a `sync.RWMutex` e `IAAuthDiagnostic()` usa `TryRLock()` + `iaLoginInProgress` (eliminando falso `em_andamento` quando múltiplos workers montam diagnóstico ao mesmo tempo) e, quando há login realmente em andamento, anexa o resultado anterior (`anterior=nunca_tentado|falhou_ha_...|ok_ha_...`).
  - `IAAuthRecentEvents()` mantém anel limitado (10 entradas, sem segredos) de eventos `ensure_login_failed`/`ensure_login_ok`/`refresh_attempt_N_failed`/`refresh_login_ok`/`user_creds_rejected`.
- `src/server/infrastructure/download/ia.go`:
  - `downloadDynamicParallel`/`fetchDynamicSegment`: removido o `authRefreshed atomic.Bool` único; cada segmento captura `reqAuthGen := s.App.IALoginGeneration()` após `applyDownloadHeaders`, chama `RefreshIAAuthSessionSince(reqAuthGen)` no 401/403, falha imediatamente se o refresh falhou (sem cair no fallback de `targetURL != originalURL` que abriria uma segunda rodada de login) e repete o segmento quando `refreshErr == nil && newGen > reqAuthGen` (inclusive para segmentos atrasados cujo 401 chega após o fim do refresh, ou expiração de sessão >1 h depois). Recusa permanente com a sessão já renovada (`newGen == reqAuthGen`) falha rápido sem laço.
  - `probeDownload`: executa `applyDownloadHeaders` antes de iniciar `probeTimeout` e medir `ttfb`, evitando que um login inicial lento estoure o prazo do probe ou distorça `stealPendingAfter`; usa `RefreshIAAuthSessionSince(reqAuthGen)`.
  - `iaDownloadSingleAttempt`: usa `RefreshIAAuthSessionSince(reqAuthGen)`.
- `src/server/services/pipeline/fallback.go`:
  - `appendIAAuthTelemetryLogs()` anexa `ia_auth: ...` (`App.IAAuthRecentEvents()`) nos `logs` enviados ao `telemetry.Report` quando o erro envolve `archive.org`, `HTTP 401` ou `HTTP 403`.

**Provas:**
- `src/server/infrastructure/download/ia_auth_race_test.go` (7 testes: colisão paralela de 401, recuperação após falha de `EnsureIAAuthSession`, segmento atrasado após fim do refresh, recusa permanente sem laço, falha do refresh reportando erro real em vez de `em_andamento`, nó redirecionado e `probeTimeout` com login lento) — rodados 10× (`-count=10`) sem falha.
- `src/server/app/ia_auth_refresh_test.go`, `ia_auth_diag_test.go` (10×) e `src/server/services/pipeline/fallback_test.go`.
- **E2E real no archive.org (`src/server/infrastructure/download/ia_auth_e2e_test.go`, `GODSEND_LIVE_IA_E2E=1`)** com `Sensible World of Soccer (World) (XBLA).zip` (`microsoft_xbox360_digital_part7`, `loggedin`, 33.778.841 bytes > `IAParallelThreshold`):
  1. Confirmado HTTP `401` anônimo no item real;
  2. `parallel_401_collision_expired_session`: 4 workers paralelos com cookie expirado colidem em 401 real → 1 único refresh compartilhado (`session refreshed after 401/403`) → 32,2 MB baixados em 7,5 s (4,3 MiB/s), tamanho exato, MD5 `55f25e6536e054e51625a...` e ZIP válidos (`sessao_no_jar=sim`, `refresh_login_ok`);
  3. `full_download_with_expired_user_cookie`: `DownloadWithProgress` com `GODSEND_IA_COOKIE` vencido rejeita o cookie pessoal (`cookie_do_usuario=rejeitado`), faz refresh compartilhado, sonda (`probe TTFB=811ms` em `dn721802.ca.archive.org`), baixa em paralelo (4 workers, 7,7 s) e finaliza com MD5/ZIP válidos.
- **E2E real com o binário compilado `dist/godsend.exe` (v2.12.157)**: iniciado com `GODSEND_IA_COOKIE` vencido, `/register` + `/trigger` (`priority=huggingface,ia,minerva`) para `Sensible World of Soccer (World) (XBLA)` → rejeitou cookie pessoal (401) → renovou sessão compartilhada → baixou 32,2 MB em 4 conexões paralelas (`dn721802.ca.archive.org`) → extraiu e gravou `\Content\0000000000000000\58410869\000D0000\057AC5DDAE9956CAD5D5AEB05A5ABCE0F5F13F3258` (71.708.672 bytes) → `status = Ready ("Gravado no dispositivo!")`.
- **Revisão adversarial pós-fix (6 lacunas endurecidas):**
  1. Worker acordando de `EnsureIAAuthSession` logo após um `Refresh` completo falhar (`wasRefresh=true`) não abre segunda rodada de refresh dentro de `ArchiveAutoLoginRetryDelay`, e `fetchDynamicSegment` checa `ctx.Err()` antes de `client.Do`.
  2. `RefreshIAAuthSessionSinceContext(ctx, seenGen)` usa `iaLoginCall` *singleflight* com `select` em `ctx.Done()` (cancelamento imediato sem travar `wg.Wait()`), e o watchdog `DownloadStallTimeout` em `downloadDynamicParallel` pausa enquanto `IsIALoginInProgress()` é verdadeiro.
  3. `EnsureIAAuthSession` grava `ensure_login_failed`/`ensure_login_ok` antes de `close(call.done)`, garantindo visibilidade imediata para waiters na telemetria.
  4. `services/content/content.go::downloadURLToFile` trocado de `http.Get` anônimo para `IAHTTPClient` + `ApplyArchiveOrgHeaders` + refresh no 401/403 (`services/content/content_ia_auth_test.go`).
  5. `iaDownloadSingleAttempt` respeita `ctx` via `RefreshIAAuthSessionSinceContext`.
  6. `NewDownloadHTTPClient` (`config.go`) pula `Cookie` no `CheckRedirect` quando há `CookieJar`, evitando duplicação/cookie obsoleto em redirects do `archive.org`.
- `go vet ./...`, stress tests 5× (`app`, `infrastructure/download`, `services/content`), reexecução do E2E real (`GODSEND_LIVE_IA_E2E=1`), `go test ./...` (todos os 14 pacotes verdes) e `npm run build:server`.


