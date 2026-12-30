# Bug: o servidor local (Go) cai no meio do uso e o app não o reinicia nem reporta a queda

- **Detectado em:** 2026-12-30 15:40 (UTC-3) (telemetria de produção)
- **Origem:** `xbox-360-companion/electron-main` (`src/electron-app/services/backendClient.ts`)
- **Errors (serviço):** 18111, 18112 (a mesma sessão, uma máquina)
- **Classe:** crash (sem recuperação) + diagnóstico
- **Severidade:** P2 - Médio. A fila e o catálogo param até o cliente fechar e abrir o app.
- **Complexidade:** média (ciclo de vida do processo)
- **Versões:** 2.12.166. O trecho continua igual no HEAD `aed1d591`.
- **Reincidência:** primeira vez como causa própria. A mensagem `ECONNREFUSED` em `browse:*` já apareceu antes e foi fechada como "servidor
  local já encerrado" (14577, 14578, 15031, 15037, 16739, 16740). Os logs desses não foram relidos agora: podem ser a mesma queda.

## Sintoma

A telemetria só mostra a consequência: `ECONNREFUSED ao contatar o servidor local em http://127.0.0.1:8080/browse`. O log anexo mostra a
queda, 2 h 30 min antes (UTC, caminhos encurtados):

```
02:17:29.796  ERROR [Call of Duty - Black Ops ...]: iso2god failed: part 39: write data: write ...\Data0039:
              Não existem recursos de sistema suficientes para concluir o serviço solicitado.
02:17:30.388  [ERR] runtime: VirtualAlloc of 8192 bytes failed with errno=1455
02:17:30.394  [ERR] fatal error: out of memory
02:17:31.070  BACKEND_END reason=process_exit exitCode=2 signal=none
02:26 a 04:47 xbox:get-queue error: connect ECONNREFUSED 127.0.0.1:8080   (repetido)
04:47:46      browse:get-games falhou: ECONNREFUSED                        (18112)
```

## Causa raiz

1. **Gatilho, no PC do cliente:** o Windows ficou sem memória virtual (1455 = arquivo de paginação pequeno demais). O Go não sobrevive a isso.
2. **Defeito nosso:** `backendClient.ts`, `proc.on("close")` (l. 415) registra a saída no log e chama `finishProcessLifecycle`, que só
   sobe o servidor de novo em dois casos: reinício pedido (`restartPending`) ou pasta travada por outra instância antes de o servidor
   abrir. Numa queda depois de aberto, só chama `markBackendStopped()`. Não há `reportError`, então a queda não chega à telemetria como tal.
3. **Mensagem errada no mesmo caso:** o erro de escrita "Não existem recursos de sistema suficientes" não está na lista de
   `local_resilient.go::isLikelyLocalStorageError` (l. 322), a cadeia seguiu e o cliente leu "Não foi possível baixar o jogo pela internet
   agora. Verifique se sua internet está funcionando".

**Não medido:** quanto da memória era do nosso servidor. Não há número de memória no log; pode ser outro programa.

## Como reproduzir

Com o app aberto e o servidor respondendo, encerrar `godsend-backend.exe` pelo Gerenciador de Tarefas: o app fica sem servidor.
(Previsto pela leitura do código; não executado nesta triagem.)

## Tarefas propostas

1. Queda não pedida (`!stopRequested`) depois de o servidor abrir: `reportError` com o código de saída e as últimas linhas `[ERR]`, e uma
   nova subida com limite de tentativas. A fila já é retomada na abertura (`QUEUE RESUME`). Teste em `tests/unit/backendLifecycle.test.cjs`.
2. Esgotadas as tentativas, aviso em português simples: o programa parou, feche outros programas e abra de novo.
3. Reconhecer o erro de falta de recursos do Windows como problema do PC, não da internet. Teste com a mensagem em português e em inglês.
4. Registrar a memória do servidor junto do erro, para saber se o consumo é nosso.

## Critérios para fechar

- [ ] Servidor encerrado à força volta sozinho e a fila continua
- [ ] A queda aparece na telemetria com o código de saída
- [ ] Falta de memória não vira mensagem de internet
