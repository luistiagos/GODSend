---
casador: {texto: "IA service not initialized", componente: "xbox-360-companion/pipeline"}
movido_por: agente - 2026-12-30 - "publicado/2.12.168 contem a correcao (7d17a08d); movido com a autorizacao do dono"
versao_minima: 2.12.168
---

# Bug: os testes Go do backend enviam erros falsos para a telemetria de produção

- **Detectado em:** 2026-12-23 13:36 (UTC-3) (telemetria de produção)
- **Origem:** `xbox-360-companion/pipeline` (`fallback.go::ProcessGameWithFallback`)
- **Errors (serviço):** 13278, 14063, 14269, 14270, 14790, 14802, 14804, 16323, 16324, 16475, 16757, 16758, 16765, 16770, 16771, 16772, 16773, 16774, 16775, 16776, 16777, 16778, 16779, 16780, 16781, 16782, 16784, 16785, 16844, 16845, 16859, 16860, 16892, 16893, 16894, 16895, 16896, 16899, 16900, 16901, 16902, 16903, 16904, 16905, 16906, 16907, 16910, 16911, 16917, 17246, 17247, 17248, 17249, 17250, 17251, 17530, 17533, 17535, 17629, 17631, 17632, 17740, 17741, 17744, 17746 (65 abertos; 112 no universo, contando os já fechados)
- **Classe:** diagnóstico (ruído na telemetria)
- **Severidade:** P3 - Baixo. Nenhum cliente é afetado; suja o painel e a triagem.
- **Complexidade:** baixa. O padrão de correção já existe em `services/cache/ia.go`.
- **Versões:** sem versão no `user_agent` (o teste não chama `telemetry.Initialize`). Presente no código atual.
- **Reincidência:** primeira vez.

## Sintoma

```
Download falhou em todas as fontes para Test Game Retry (xbox360): ia: IA service not initialized
Download falhou em todas as fontes para Test Local Retry (xbox360): ia: IA service not initialized
```

Dos 65 abertos, 50 são "Test Game Retry" e 15 "Test Local Retry", de 2026-11-10 a 2026-12-22. "Test Game Retry" e
"Test Local Retry" são nomes de jogo que só existem em `src/server/interfaces/http/handlers_test.go`.

## Causa raiz

1. `src/server/infrastructure/telemetry/telemetry.go`: `enabled = true` e `endpoint` de produção são os valores iniciais
   do pacote. Só `main.go` chama `Initialize`; num `go test` ficam os padrões.
2. `src/server/interfaces/http/handlers_test.go:33` e `:95` exercitam o `/queue/retry` com `pipeline.Service{App: a}`,
   sem `IA`. O handler dispara o pipeline de verdade em segundo plano.
3. `services/pipeline/pipeline.go::ProcessGameWithErr` devolve `IA service not initialized` (`s.IA == nil`), e
   `services/pipeline/fallback.go::ProcessGameWithFallback` chama `telemetry.Report` direto, sem ponto de troca.

## Como reproduzir

Rodar `go test ./interfaces/http/` em `src/server` com rede: cada execução pode gerar erro novo no painel. **Não rodado
nesta triagem**, para não criar mais ruído.

## Próximos passos

- Fazer o pacote `telemetry` não enviar dentro de `go test` (`testing.Testing()`), o que cobre todos os pacotes de uma
  vez; ou repetir em `fallback.go` o ponto de troca `reportTelemetry` de `services/cache/ia.go:21-23`.
- Teste: `Report` dentro de um teste não faz nenhuma requisição ao endpoint padrão.
- Depois de corrigido, fechar os IDs acima.

## Critérios para fechar

- [x] `go test ./...` não gera linha nova no painel
- [x] Teste automatizado cobrindo o bloqueio

## Correção (2026-12-23, v2.12.167)

- **Bloqueio global em `src/server/infrastructure/telemetry/telemetry.go`:**
  - Extraída constante `defaultEndpoint` e adicionadas `shouldSuppress(isEnabled, targetEndpoint)` e `isLoopbackEndpoint(rawURL)` usando `testing.Testing()` (via gancho `isTesting = testing.Testing`).
  - Sempre que o binário está rodando sob `go test` (`testing.Testing() == true`), `Report` retorna imediatamente antes de gravar no `seenCache`, montar o payload ou disparar qualquer goroutine/requisição HTTP caso o `endpoint` não seja explicitamente um endereço loopback (`127.0.0.1`, `::1` ou `localhost`, usado por `httptest.Server` nos testes unitários do próprio pacote). Isso protege todos os pacotes Go (`interfaces/http`, `services/pipeline`, `services/cache`, `main`, etc.) de uma só vez sem exigir ganchos manuais em cada teste.
  - Em binários compilados com `go build` (`testing.Testing() == false`), o comportamento de produção permanece inalterado.
  - `targetEndpoint` e `httpClient` são capturados antes de `go send(...)` para evitar leitura concorrente de variáveis de pacote em envios assíncronos.
- **Testes automatizados (`src/server/infrastructure/telemetry/telemetry_test.go`):**
  - `TestReportDoesNotSendToDefaultEndpointDuringGoTest`: valida com `RoundTripper` espião que `Report` síncrono e assíncrono não dispara nenhuma requisição HTTP ao `defaultEndpoint` durante `go test`.
  - `TestReportDoesNotSendToRemoteEndpointDuringGoTest`: valida o bloqueio para endpoints remotos, domínios enganosos (`127.0.0.1.evil.test`, `localhost.evil.test`), `0.0.0.0`, vazio e URLs inválidas durante `go test`.
  - `TestReportSendsToDefaultEndpointOutsideGoTest`: valida que fora de `go test` (`isTesting = false`) o envio ao `defaultEndpoint` continua funcionando normalmente.
  - `TestReportPostsVersionedUserAgent`: continua validando o transporte HTTP real contra `httptest.Server` (loopback).

### Verificação (`v2.12.167`)

- `go test -v ./infrastructure/telemetry/... ./interfaces/http/...` (**7/7** em `telemetry` + todos os testes de `interfaces/http`, incluindo `TestHandleQueueRetry` e `TestHandleQueueRetryAdoptsMountedLocalDevice`): **PASS**.
- `go vet ./...` e `go test ./...` em `src/server`: **PASS** em todos os pacotes.
- `npm run build:server` (`windows/amd64` + `windows/386`): **PASS**.
- **Painel de telemetria:** fechados todos os 65 IDs listados no cabeçalho (`enviados=65 affected=65`, `AINDA_OPEN: nenhum — todos fechados` via `telemetria.py close` + `verify`).
