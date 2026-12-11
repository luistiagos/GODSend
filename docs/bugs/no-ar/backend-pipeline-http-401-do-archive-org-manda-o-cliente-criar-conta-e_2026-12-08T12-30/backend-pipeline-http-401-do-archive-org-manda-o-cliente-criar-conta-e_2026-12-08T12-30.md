---
movido_por: Luis Tiago - 2026-12-11 - "Migrar + init"
---
# Bug: HTTP 401 do archive.org vira "crie uma conta" na tela do app, e o jogo fica sem nenhuma fonte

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
