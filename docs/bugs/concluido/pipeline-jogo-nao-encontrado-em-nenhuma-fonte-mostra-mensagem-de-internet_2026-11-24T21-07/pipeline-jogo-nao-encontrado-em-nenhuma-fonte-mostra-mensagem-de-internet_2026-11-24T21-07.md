---
fecha_por: prova
tasks: [TASK-0024, TASK-0025, TASK-0030]
versao_minima: 2.12.151
---
# Bug: pipeline — jogo que não foi encontrado em nenhuma fonte mostra "Verifique se sua internet está funcionando, pause VPN ou antivírus", e cliente e suporte vão atrás da causa errada

- **Detectado em:** 2026-11-24 21:07 (análise do fix da 2.12.132; caso do chamado #437)
- **Origem:** `xbox-360-companion/pipeline` — `src/server/services/pipeline/fallback.go::ProcessGameWithFallback` (`recordError`, `isCatalogMissError`) e `src/server/app/user_error.go::FormatErrorForUser`
- **Errors (serviço):** 14764, 14765 (mensagem mostrada ao cliente do #437)
- **Classe:** ux
- **Severidade:** **P3 — Baixo** pela matriz (mensagem confusa na UI). Custo real observado: no #437 o agente de suporte mandou o cliente conferir internet, VPN e antivírus três vezes (`[197283]`, `[197318]`, `[197324]`), e nada disso era a causa
- **Complexidade:** **baixa** para o item 1 (uma condição a mais em `user_error.go`, mensagem que já existe). **Média** se fizer o item 2 (combinar as mensagens por fonte em `fallback.go`)
- **Versões:** 2.12.131 e 2.12.132
- **Reincidência:** primeira vez registrada. Origem: [pipeline-original-xbox-colecoes-ia-…](../../no-ar/pipeline-original-xbox-colecoes-ia-c-d-m-n-o-s-t-divididas-em-part1-part2_2026-11-24T21-30/pipeline-original-xbox-colecoes-ia-c-d-m-n-o-s-t-divididas-em-part1-part2_2026-11-24T21-30.md)

## Sintoma

Fila do app, *Crash Nitro Kart (USA)*, Original Xbox:

> Erro — Não foi possível baixar o jogo pela internet agora. Verifique se sua internet está funcionando, pause VPN ou antivírus se estiver usando, e clique em tentar novamente.

Erros por fonte no mesmo download (logs do erro 14764):
- `huggingface: plataforma xbox nao suportada no HuggingFace`
- `ia: IA search failed: not found in Internet Archive: Crash Nitro Kart (USA)`
- `minerva: Minerva torrent failed: Minerva sem fontes ativas (peers: 52, seeders: 0) por 45s`

Nenhuma das três é problema de rede do cliente, e logo depois outro jogo baixou normalmente no mesmo PC (`[197347]`).

## Causa raiz

1. `fallback.go::recordError` guarda em `reportedErr` o **primeiro** erro que não é "ausência de catálogo". `isCatalogMissError` só reconhece `jogo nao encontrado no catalogo` e `nao suportada no HuggingFace`. `not found in Internet Archive` não está na lista, então o erro do IA vira o `reportedErr`.
2. A mensagem da fila vem de `app.FormatErrorForUser(reportedErr.Error())`. Em `user_error.go`, bloco "5. Network / Download / IA auth", `strings.Contains(lower, "ia search failed")` leva à mensagem de internet/VPN/antivírus. O texto `not found in internet archive` não é testado antes, ao contrário de `not found in minerva` e `not found in hugging face`, que levam a *"Este jogo não está disponível para download neste catálogo no momento"*.
3. O erro do Minerva (`sem fontes ativas`), que tem mensagem própria e mais útil, nunca chega à tela: o primeiro erro reportável vence.

## Como reproduzir

- Unitário: `app.FormatErrorForUser("IA search failed: not found in Internet Archive: X")` devolve a mensagem de internet/VPN/antivírus.
- Ponta a ponta: pedir um título Original Xbox que não existe no IA nem tem seeders no Minerva. A fila mostra a mensagem de internet.

## Resolução proposta

1. **`user_error.go`:** tratar `not found in internet archive` como título indisponível no catálogo (junto de `not found in minerva`), **antes** do bloco de rede.
2. **Mensagem para quando todas as fontes falharam:** quando nenhum erro é de rede/disco (só "não encontrado" e "sem seeders"), dizer isso ao usuário, por exemplo: *"Este jogo não foi encontrado nas fontes de download agora (nenhuma tem o arquivo disponível). Escolha outra versão na lista ou tente mais tarde."* Avaliar a combinação das mensagens por fonte em vez de só a do primeiro erro reportável.
3. **Não tirar o erro da telemetria:** `not found in Internet Archive` **não** deve entrar em `isCatalogMissError`. Foi esse reporte que revelou a coleção sumida no bug de origem. A mudança é só na mensagem ao usuário (`userMsg`), não em `reportable`/`reportedErr`.

## Testes Automatizados

- `user_error_test.go`: `IA search failed: not found in Internet Archive: X` → mensagem de catálogo indisponível, sem "internet", "VPN" nem "antivírus".
- `user_error_test.go`: `IA search failed: dial tcp ... i/o timeout` continua dando a mensagem de internet.
- `fallback_test.go`: HF não suportado + IA "not found" + Minerva sem seeders → `userMsg` sem a mensagem de rede, e a telemetria continua reportando o erro do IA.

## Critérios para fechar

- [ ] "Não encontrado em nenhuma fonte" mostra mensagem de disponibilidade, não de rede
- [ ] Falha real de rede continua mostrando a mensagem de internet/VPN
- [ ] Telemetria continua recebendo o erro `not found in Internet Archive`
- [ ] Testes unitários acima verdes

## Planejamento (pipeline 20261214-1244, 2026-12-14)

**Veredito:** corrigir — duas tasks `implementacao` independentes: `ia-nao-encontrado-vira-mensagem-de-catalogo` (`user_error.go`) e `fallback-mensagem-quando-nenhuma-fonte-tem-o-jogo` (`fallback.go`); a telemetria não muda.
**Complexidade:** baixa — texto ao usuário (`user_error.go`) e escolha de qual erro vira o texto da fila (`fallback.go`, sem tocar em download/extração/gravação nem no relato de telemetria).
**Severidade:** baixo — mensagem errada na fila, com contorno (outro jogo baixa normalmente); custo indireto em suporte (#437: três rodadas de "confira internet/VPN/antivírus").
**fecha_por:** `prova` — a Aceitação reproduz nesta máquina (título que nenhuma fonte tem → mensagem na Fila). Sem `casador`: o erro `not found in Internet Archive` continua indo à telemetria DE PROPÓSITO (Resolução, item 3), então casar com ele reabriria o bug sem defeito.
**Arquivos a alterar (reserva da onda, por task no plan.json):**
- `src/server/app/user_error.go`, `src/server/app/user_error_test.go` — task `ia-nao-encontrado-vira-mensagem-de-catalogo`
- `src/server/services/pipeline/fallback.go`, `src/server/services/pipeline/fallback_test.go`, `src/electron-app/tests/unit/userFriendlyError.test.cjs` — task `fallback-mensagem-quando-nenhuma-fonte-tem-o-jogo`
- `CHANGELOG.md` nas duas, fora da reserva (manual: `merge=union`).

### Causa raiz (símbolos abertos)

- `src/server/services/cache/ia.go::FindEntry` — procura no `GameEntryMap` (exato, depois fuzzy por `titleMatchScore`); sem acerto chama `LiveSearchIA`. **Qualquer** erro do `LiveSearchIA` vira `not found in Internet Archive: <título>`; se o erro for `errIACollectionUnavailable` acrescenta ` (coleção IA indisponível: <ids>)`.
- `src/server/services/cache/ia.go::LiveSearchIA` — busca nas coleções candidatas (estreitadas pela 1ª letra) via `DoIAMetaFetch`; coleção com erro ou vazia entra em `unavailable`. Todas indisponíveis (inclui falha de rede) → `errIACollectionUnavailable`; senão, sem acerto → `no match for '<título>'` (texto descartado pelo `FindEntry`).
- `src/server/services/pipeline/pipeline.go::ProcessGameWithErr` (e `digital.go::ProcessGenericGameWithErr`/`ProcessDigitalWithErr`) — embrulham como `IA search failed: %w`.
- `src/server/services/pipeline/fallback.go::ProcessGameWithFallback` — ordem padrão `huggingface, ia, minerva` (`interfaces/http/handlers.go::handleTrigger`, bloco Unified/Fallback, ~l.668-682). `recordError` guarda em `reportedErr` o 1º erro que não é `isCatalogMissError` (que só reconhece `jogo nao encontrado no catalogo` e `nao suportada no HuggingFace`). No fim `userMsg = app.FormatErrorForUser(reportedErr ?? lastErr)` e `telemetry.Report(... reportedErr ...)` se `reportable`. Em `isLocalStorageHalt` retorna antes por `haltOnLocalStorageFailure` (mensagem própria; fora do escopo).
- `src/server/app/user_error.go::FormatErrorForUser` — bloco 1 manda `not found in minerva`/`not found in hugging face`/`jogo nao encontrado no catalogo` para "Este jogo não está disponível para download neste catálogo..."; `not found in internet archive` não está lá, e o bloco 5 casa `ia search failed` → mensagem de internet/VPN/antivírus. `plataforma xbox nao suportada no HuggingFace` não casa nada e volta CRU (só chega à tela se for o único erro/o `lastErr`).
- `src/server/app/app.go::LogStatus` — com state `Error` roda `FormatErrorForUser` de novo (2º passe): toda frase nova tem de ser idempotente. Os caminhos sem fallback (`ProcessGame`/`ProcessGenericGame`/`ProcessDigital`, `handlers.go` ~750-754 e ~867) gravam `err.Error()` cru via `LogStatus`, então a task de `user_error.go` também os conserta.
- `src/electron-app/renderer/components/QueuePage.tsx` — mostra `formatErrorForUser(job.message, {area: "queue"})` (`infrastructure/userFriendlyError.ts`), 3º passe: frase portuguesa sem `TECHNICAL_LEAK_PATTERN` passa intacta (`if (!hasTechnicalErrorLeak(raw)) return raw`). A frase de catálogo já passa (é a do Minerva em produção).

### Provas (comando literal -> resultado)

- Programa descartável fora da worktree (`C:\Users\luist\.claude\jobs\e669d15b\tmp\proof`, `go.mod` com `replace godsend => <lane>/src/server`, base `3f8c9e0e`), `go run .` chamando `app.FormatErrorForUser`:
  - `IA search failed: not found in Internet Archive: Crash Nitro Kart (USA)` → "Não foi possível baixar o jogo pela internet agora. Verifique se sua internet está funcionando, pause VPN ou antivírus..." (**o sintoma**)
  - `IA search failed: not found in Internet Archive: X (coleção IA indisponível: microsoft_xbox_c)` → a mesma mensagem de internet
  - `plataforma xbox nao suportada no HuggingFace` → volta cru
  - `Minerva torrent failed: Minerva sem fontes ativas (peers: 52, seeders: 0) por 45s` → "Este jogo não tem fontes disponíveis no servidor Minerva no momento (sem seeders ativos)..."
  - a frase de catálogo → volta idêntica (idempotente)
- `grep -rn "not found in Internet Archive" src` → só `services/cache/ia.go:573,576` (origem) e testes de `cache`; nenhum ramo em `user_error.go`.

### Hipóteses descartadas (e por quê)

- **Pôr `not found in Internet Archive` em `isCatalogMissError`** — tiraria o erro da telemetria; foi esse relato que revelou as 7 coleções do Original Xbox divididas em `_part1/_part2` (CHANGELOG 2.12.132). Resolução item 3 proíbe.
- **Mapear todo `not found in internet archive` para catálogo** — o sufixo `coleção IA indisponível` aparece quando todas as coleções falharam no fetch, inclusive por rede; aí a mensagem de internet é a certa. A condição exclui esse sufixo.
- **Só a task de `user_error.go`** — resolve o #437 (mostraria a frase de catálogo), mas com IA "não achou" + Minerva falhando por rede a tela passaria a dizer "indisponível" em vez de "internet" (hoje acerta por acaso), e o HF cru ainda poderia vazar. Por isso a 2ª task escolhe o erro do usuário à parte do da telemetria.
- **Mexer no renderer (`userFriendlyError.ts`)** — o backend já entrega a frase traduzida; o renderer só precisa deixá-la passar, o que um caso de teste prova.
- **Reproduzir com Crash Nitro Kart** — não reproduz mais: a 2.12.132 corrigiu as coleções. O E2E usa um título que nenhuma fonte tem.

### Tarefas

- [ ] `ia-nao-encontrado-vira-mensagem-de-catalogo` (implementacao) — `src/server/app/user_error.go::FormatErrorForUser`: `not found in internet archive` sem `coleção ia indisponível` → frase de catálogo, antes do bloco de rede — `user_error_test.go` (caso #437, caso coleção indisponível e `dial tcp` continuam internet, idempotência).
- [ ] `fallback-mensagem-quando-nenhuma-fonte-tem-o-jogo` (implementacao) — `src/server/services/pipeline/fallback.go::ProcessGameWithFallback`: `userMsg` do 1º erro que não é indisponibilidade da fonte; todos de indisponibilidade → frase nova "nenhuma das fontes"; telemetria intocada — `fallback_test.go` (5 casos) + `userFriendlyError.test.cjs` (frase intacta na Fila).
- Sem dependência entre as duas (arquivos disjuntos; nenhum teste de uma precisa da outra). Sem variante irmã: os caminhos sem fallback (`ProcessGame`/`ProcessDigital`/`ProcessGenericGame`) são cobertos pela 1ª task, pelo `LogStatus`.

### Plano de teste

- **Offline (sem slot):** `go test -count=1 ./app/ ./services/pipeline/` e `go test -count=1 ./...` em `src/server`; `npm --prefix src/electron-app run test:safety` (linha de base 2026-10-09: Go rc 0; 258 pass / 0 fail).
- **T2 reprodução como o usuário (E2E, no slot):** app da lane (`npm start`), plataforma Original Xbox (`xbox`), prioridade de fontes padrão (HF, IA, Minerva). Enfileirar um título que **nenhuma** fonte tem — o Browse só lista títulos de catálogo e o caso real (Crash Nitro Kart) já não reproduz, então o enfileiramento usa a mesma rota do botão Baixar: `GET http://127.0.0.1:<serverPort>/trigger?game=Zzz%20Nothing%20Like%20It%20(USA)&platform=xbox` (complemento justificado; a parte do usuário é a Fila). Abrir a aba **Fila** e esperar o item ficar em Erro. **Sinal:** texto do item na Fila (screenshot da janela) e a linha `[JOB ERROR]` + `FALLBACK FAILED [...]` no console do backend na Home (que deve listar `ia: IA search failed: not found in Internet Archive: ...`; se o IA responder com `coleção IA indisponível`, a rede do IA falhou: refazer, isso não é o cenário).
  - Com o fix: a Fila mostra "Este jogo não foi encontrado em nenhuma das fontes de download agora..." (frase da task 2), sem "internet", "VPN" nem "antivírus".
- **Controle positivo:** o mesmo caminho na base (`deploy --at-base` → `npm start` na pasta `cache-<sha12>`): a Fila mostra "Não foi possível baixar o jogo pela internet agora. Verifique se sua internet está funcionando, pause VPN ou antivírus...".
- **T3 regressão direcionada:** (a) um jogo que existe (ex.: um Xbox 360 pequeno do catálogo HF) continua baixando com a prioridade padrão; (b) falha de rede real continua dando a mensagem de internet — provado offline pelos casos `dial tcp`/estagnado/`coleção IA indisponível` (desligar a rede da máquina de teste compartilhada não é aceitável); (c) telemetria: o `FALLBACK FAILED` do T2 continua listando o erro do IA e o código de `telemetry.Report` não muda no diff.

### Sessões seguintes

- dev `ia-nao-encontrado-vira-mensagem-de-catalogo`: effort low, ultrathink não — uma condição num `if` e casos de teste.
- dev `fallback-mensagem-quando-nenhuma-fonte-tem-o-jogo`: effort medium, ultrathink não — lógica pequena, mas precisa separar o erro do usuário do da telemetria sem mexer no relato e conferir a frase em três passes de tradução.
- Aceitação (lote): effort medium — o sinal é um texto na Fila; o cuidado é distinguir "IA não achou" de "coleção IA indisponível" no console.

## Roteiro E2E

**Caminho do usuário (T2).** App da lane com `npm start`; prioridade de fontes padrão (Configurações: HuggingFace, Internet Archive, Minerva). Enfileirar um título do Original Xbox que **nenhuma** fonte tem. O Browse só lista títulos de catálogo e o caso real (Crash Nitro Kart, chamado #437) não reproduz mais desde a 2.12.132, então o enfileiramento usa a mesma rota do botão Baixar: `GET http://127.0.0.1:<serverPort>/trigger?game=Zzz%20Nothing%20Like%20It%20(USA)&platform=xbox`. É só um complemento: o que o usuário vê é a aba **Fila**. Abrir a Fila e esperar o item ficar em Erro. Screenshot só da janela do app.

**Conferir no console do backend (Home):** a linha `FALLBACK FAILED [Zzz Nothing Like It (USA)]` precisa listar `ia: IA search failed: not found in Internet Archive: ...` **sem** `(coleção IA indisponível ...)`. Se aparecer `coleção IA indisponível`, a busca no IA falhou por rede: refazer. Se o HF ou o Minerva acharem algum jogo pelo nome, trocar o nome por outro sem sentido. Nos dois casos, isso não é o cenário do teste.

**Sinal do sintoma / controle positivo** (`deploy --at-base` → `npm start` na pasta `cache-<sha12>`): o item da Fila mostra *"Não foi possível baixar o jogo pela internet agora. Verifique se sua internet está funcionando, pause VPN ou antivírus se estiver usando, e clique em tentar novamente."*

**Com as correções** (lane do ramo principal): a Fila mostra *"Este jogo não foi encontrado em nenhuma das fontes de download agora..."* (a frase exata está em `fallback.go`), sem "internet", "VPN" nem "antivírus". O console continua com o erro do IA no `FALLBACK FAILED`: a telemetria não muda.

**Regressão direcionada (T3):**
- um jogo que existe continua baixando com a prioridade padrão (ex.: um título pequeno de Xbox 360 do catálogo HuggingFace, com destino numa pasta local);
- `go test -count=1 ./...` em `src/server` (os casos `dial tcp`, estagnado e `coleção IA indisponível` provam que falha real de rede continua dando a mensagem de internet; desligar a rede da máquina compartilhada não é aceitável) e `npm --prefix src/electron-app run test:safety` sem `fail` novo (linha de base: Go rc 0, 258 pass / 0 fail);
- o diff de `fallback.go` não muda `reportable`, `reportedErr` nem `telemetry.Report`.

## Concluída pela prova em 2026-12-16

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.151 (tag `publicado/2.12.151`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Sem `casador`: nada a reabre sozinha; um erro novo vira bug novo na triagem.
