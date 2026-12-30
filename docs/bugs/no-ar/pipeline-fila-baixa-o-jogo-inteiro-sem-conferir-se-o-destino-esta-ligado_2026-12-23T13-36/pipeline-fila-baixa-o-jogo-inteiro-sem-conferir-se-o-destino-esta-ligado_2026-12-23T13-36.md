---
movido_por: agente - 2026-12-30 - "publicado/2.12.168 contem a correcao (7d17a08d); movido com a autorizacao do dono"
versao_minima: 2.12.168
---
# Bug: com o pendrive/HD desligado ou trocado, a fila baixa cada jogo inteiro e só então falha, um atrás do outro

- **Detectado em:** 2026-12-23 13:36 (UTC-3) (telemetria de produção)
- **Origem:** `xbox-360-companion/pipeline` (`fallback.go::ProcessGameWithFallback`, `local_resilient.go::waitForLocalDevice`)
- **Errors (serviço):** 14094, 14103, 14104, 14115, 14119, 14233, 14234, 14235, 14236, 14237, 14238, 14239, 14240, 14325, 14334, 14335, 14358, 14359, 14368, 14374, 14402, 14403, 14406, 14562, 14564, 14565, 14663, 14665, 14667, 14689, 14691, 14693, 14694, 14698, 14703, 14704, 14708, 14715, 14719, 14732, 14735, 14738, 14909, 14910, 14911, 15204, 15208, 15209, 15212, 15215, 15217, 15219, 15220, 15225, 15227, 15243, 15251, 15252, 15255, 15257, 15259, 15261, 15262, 15263, 15264, 15265, 15266, 15269, 15272, 15273, 15275, 15276, 15278, 15503, 15504, 15507, 15509, 15526, 15531, 15536, 15546, 15555, 16236, 16240, 16246, 16261, 16277, 16316, 16318, 16319, 17169, 17177, 17185, 17188, 17196, 17201, 17215, 17216, 17218, 17219, 17226, 17227, 17229, 17233, 17234, 17238, 17240, 17241, 17245, 17253, 17270, 17298, 17317, 17326, 17327, 17406, 17407, 17419, 17466, 17470, 17471, 17472, 17473, 18519, 18524, 18528, 18529, 18531, 18533, 18534 (130 erros em 22 séries)
- **Classe:** falha funcional / UX
- **Severidade:** P2 - Médio. Horas de download e de fila perdidas, sem nenhum jogo gravado.
- **Complexidade:** média (conferência nova no início da tarefa e pausa da fila).
- **Versões:** de clientes sem versão (anteriores à 2.12.110) até a 2.12.152 nas séries. O código atual mantém o comportamento.
- **Reincidência:** primeira vez como causa própria. [[pipeline-mkdir-da-pasta-do-jogo-falha-com-caminho-nao-encontrado-e-o_2026-10-04T23-28]]
  trata do que acontece **durante** a gravação.

## Sintoma

Cliente na 2.12.129, noite de 2026-12-18 (UTC), destino `D:\`, sempre `o dispositivo montado em D:\ nao possui o
identificador esperado (outro pendrive ou formatado)`:

| Hora | Erro |
|---|---|
| 08:42 | 17226 |
| 09:42 | 17227 (Far Cry 4) |
| 10:45 | 17229 (Halo Combat Evolved Anniversary) |
| 11:50 | 17233 (Kingdoms of Amalur) |
| 12:49 | 17234 (Marvel Ultimate Alliance 2) |
| 13:44 | 17238 |
| 14:33 | 17240 |
| 15:13 | 17241 |
| 16:35 | 17245 |
| 17:49 | 17253 |

Dez falhas em 9 horas, uma a cada 40 a 82 minutos, com o dispositivo errado o tempo todo.

Séries encontradas (3 ou mais falhas da mesma versão e letra, com até 3 h entre elas). O erro do pipeline não traz
identificador de máquina, então "mesmo cliente" é inferência por versão, letra e sequência:

| Versão | Destino | Primeira (UTC) | Última (UTC) | Falhas |
|---|---|---|---|---|
| 2.12.129 | `D:` | 2026-12-18 03:51 | 2026-12-18 05:02 | 4 |
| 2.12.129 | `D:` | 2026-12-18 08:42 | 2026-12-18 17:49 | 10 |
| 2.12.123 | `D:` | 2026-11-17 13:23 | 2026-11-17 16:45 | 5 |
| 2.12.123 | `D:` | 2026-11-23 09:13 | 2026-11-23 10:41 | 3 |
| 2.12.129 | `E:` | 2026-11-18 17:10 | 2026-11-18 18:38 | 8 |
| sem versão | `H:` | 2026-11-20 19:30 | 2026-11-20 20:12 | 3 |
| 2.12.130 | `J:` | 2026-11-20 02:02 | 2026-11-20 02:26 | 3 |
| 2.12.130 | `J:` | 2026-11-20 12:51 | 2026-11-20 14:38 | 4 |
| 2.12.131 | `D:` | 2026-11-22 16:55 | 2026-11-22 17:28 | 3 |
| 2.12.131 | `D:` | 2026-11-23 19:37 | 2026-11-24 01:17 | 13 |
| 2.12.131 | `D:` | 2026-11-30 13:30 | 2026-11-30 19:45 | 28 |
| 2.12.134 | `F:` | 2026-11-27 02:53 | 2026-11-27 03:32 | 3 |
| 2.12.117 | `D:` | 2026-12-03 03:52 | 2026-12-03 05:56 | 4 |
| 2.12.117 | `D:` | 2026-12-03 20:56 | 2026-12-04 02:51 | 5 |
| 2.12.143 | `E:` | 2026-12-10 18:27 | 2026-12-11 00:08 | 5 |
| 2.12.143 | `D:` | 2026-12-17 21:55 | 2026-12-18 00:47 | 3 |
| 2.12.149 | `D:` | 2026-12-11 16:29 | 2026-12-11 16:40 | 3 |
| 2.12.152 | `D:` | 2026-12-18 00:12 | 2026-12-18 02:43 | 3 |
| 2.12.152 | `E:` | 2026-12-18 22:10 | 2026-12-19 03:23 | 5 |
| 2.12.152 | `E:` | 2026-12-20 00:42 | 2026-12-20 01:29 | 3 |
| 2.12.152 | `E:` | 2026-12-20 06:13 | 2026-12-20 11:02 | 5 |
| 2.12.166 | `E:` | 2026-12-27 18:26 | 2026-12-27 20:45 | 7 |

As falhas isoladas da mesma mensagem (57) foram tratadas como desconexão normal do dispositivo e fechadas.

**Série de 2026-12-27 (triagem do mesmo dia):** sete jogos seguidos, um a cada 16 a 30 minutos, todos com `tempo esgotado
aguardando reconexao do dispositivo em E:\`. O cliente roda a 2.12.166, anterior à correção (2.12.167, ainda não
publicada em 2026-12-27: a última tag é `publicado/2.12.166`). Não é regressão. Os erros ficam abertos no painel até a
publicação.

## Causa raiz

1. `src/server/services/pipeline/fallback.go::ProcessGameWithFallback` confere só o disco de trabalho do PC
   (`EnsureWorkingVolume`) antes de chamar o provedor. Não há chamada a `localDeviceMatches` antes do download.
2. Todas as chamadas de `localDeviceMatches` / `waitForLocalDevice` ficam na gravação ou depois dela
   (`local_resilient.go`, `pipeline.go:326-351`, `digital.go:394`, `companion_content.go`, `stage_checkpoint.go`).
3. `waitForLocalDevice` espera 60 s (`localDeviceWaitTimeout`) e devolve erro. A tarefa termina e a fila passa ao
   próximo jogo, que repete o ciclo inteiro.

O mesmo vale para o espaço livre: `ensureFreeSpace` só roda na gravação (`local_resilient.go:678`, `:901`,
`digital.go:408`, `companion_content.go:157`).

**Hipótese não verificada:** parte das trocas de identificador pode ser o mesmo pendrive, formatado pelo próprio app
depois de os jogos entrarem na fila. O identificador é um arquivo no dispositivo, e formatar o apaga.

## Como reproduzir

1. Enfileirar 3 jogos com destino num pendrive.
2. Tirar o pendrive durante o download do primeiro (ou trocar por outro com a mesma letra).
3. Observar que o segundo e o terceiro baixam por completo e falham só na gravação.

## Próximos passos

- Conferir o destino no início da tarefa local, antes do download. Se não bater, pausar a fila com aviso em português
  ("Conecte o pendrive/HD escolhido para continuar") em vez de falhar jogo a jogo.
- Decidir com o dono o caso do dispositivo formatado: oferecer "usar este dispositivo" para a fila inteira. Hoje só a
  nova tentativa explícita adota o identificador novo (`interfaces/http/queue_resume.go:46-62`).
- Teste: destino ausente antes do download não gera nenhuma requisição ao provedor.

## Critérios para fechar

- [x] Teste automatizado do destino ausente e do destino trocado
- [x] Fila com o pendrive desligado não baixa o próximo jogo

## Correção (2026-12-24, v2.12.167)

- **Verificação pré-download e pausa da fila no backend Go (`src/server/services/pipeline/local_resilient.go`, `fallback.go`, `pipeline.go`, `huggingface.go`, `minerva.go`, `digital.go`, `rom.go`):**
  - Adicionados `LocalDestinationState` (`ready`, `disconnected`, `device_mismatch`), `InspectLocalDestination(root, expectedID)` e `waitForLocalDestinationReady(gameName)`.
  - Todos os pipelines locais (`ProcessGameWithFallback`, `ProcessGameWithErr`, `ProcessHuggingFaceGameWithErr`, `ProcessMinervaGameWithErr`, `ProcessMinervaGenericGameWithErr`, `ProcessMinervaDigitalWithErr`, `ProcessGenericGameWithErr`, `ProcessDigitalWithErr`, `ProcessROM` e `ProcessLocalISO`) conferem o destino local **antes** de carregar `xboxConn` ou fazer qualquer consulta/download nos provedores.
  - Quando o dispositivo está ausente (`disconnected`) ou trocado/formatado (`device_mismatch`), a tarefa entra em `State: "Paused"` (`models.JobStatusPaused`) com mensagem em português leigo (*"Conecte o pendrive/HD escolhido..."* ou *"O pendrive/HD conectado em X: é outro dispositivo ou foi formatado. Reconecte o original ou clique em 'Usar este dispositivo' para continuar a fila."*), mantendo a pista serial (`gameProcessingMu`) pausada sem disparar downloads para o jogo atual nem para os próximos jogos da fila.
  - Assim que o dispositivo original é reconectado, a tarefa sai da pausa automaticamente e retoma o download. Também em `waitForLocalDevice` (durante gravação), o identificador é relido de `XboxConnections` e o laço escuta `App.LocalDeviceWaitCh()` para acordar imediatamente em adoção ou cancelamento.
- **Notificação imediata e adoção de dispositivo para a fila inteira (`src/server/app/app.go`, `queue_store.go`, `user_error.go`, `src/server/interfaces/http/handlers.go`, `queue_resume.go`, `router.go`):**
  - `App.LocalDeviceWaitCh()` / `App.NotifyLocalDeviceChange()` acordam imediatamente goroutines pausadas (inclusive em `CancelGameJob`), sem esperar o próximo ciclo de polling.
  - `GET /queue` passa a incluir `paused_reason` (`disconnected` | `device_mismatch`) e `local_root` em tarefas `Paused` (ordenadas logo após `Processing`), e `handleTrigger` reconhece `already_paused`.
  - Novo endpoint `POST /queue/adopt-device?local_root=...` (`adoptLocalDeviceForQueue`): grava/lê o identificador do dispositivo montado via `PrepareLocalDevice`, atualiza `LocalDeviceID` em `XboxConnections` e no registro durável `pending_queue/` (`App.UpdateQueueJobConnection`) para **todas** as tarefas locais daquele destino e acorda imediatamente a fila pausada.
  - `app.FormatErrorForUser` traduz explicitamente divergência de identificador e timeout de reconexão para português leigo sem vazar caminho de unidade.
- **Interface da Fila no Electron (`src/electron-app/ipc/browseHandlers.ts`, `preload.ts`, `renderer/components/QueuePage.tsx`):**
  - Novo canal IPC `xbox:adopt-queue-device` (`window.godsendApi.adoptQueueLocalDevice`) com validação de status HTTP e tradução amigável de falhas.
  - `QueuePage.tsx` exibe o estado **Pausado**, um banner de alerta claro quando a fila está pausada aguardando o pendrive/HD e, nos casos de dispositivo trocado ou formatado (`device_mismatch`), o botão **Usar este dispositivo** para adotar o dispositivo atual na fila inteira.

### Verificação (`v2.12.167`)

- **Testes Go novos:**
  - `src/server/services/pipeline/local_destination_gate_test.go` (**5/5** PASS): destino desconectado sem nenhuma requisição ao provedor + retomada automática ao reconectar; destino trocado/formatado sem requisições + retomada ao adotar; fila com múltiplos jogos sem baixar o próximo (inclusive ao cancelar o primeiro pausado); pipeline direto (`ProcessHuggingFaceGameWithErr`); mensagens leigas sem vazamento de caminho.
  - `src/server/interfaces/http/queue_adopt_test.go` (**3/3** PASS): `GET /queue` expondo `paused_reason`/`local_root`; `POST /queue/adopt-device` atualizando toda a fila em memória e em `pending_queue/` sem tocar outro disco e acordando a fila; HTTP 409 para destino ausente.
  - `src/server/app/user_error_test.go`: tradução leiga de divergência de identificador e timeout de reconexão sem vazamento de `D:\`.
- **Suíte Go completa e build:** `go vet ./...`, todos os pacotes em `go test -count=1 ./...` e `npm run build:server` (`godsend.exe`, `godsend-windows-x64.exe` e `godsend-windows-ia32.exe` verificados): **PASS**.
- **Electron:** `tsc`, `renderer:typecheck`, `renderer:build`, `browseHandlers.test.cjs` + `userFriendlyError.test.cjs` (**27/27** PASS): **PASS**.
