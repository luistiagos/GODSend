---
tipo: implementacao
demandas: [electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]
depende_de: [TASK-0063]
---
# Avisar o cliente, em português simples, quando o servidor local caiu e não voltou depois das tentativas

## Objetivo

Depende de `reiniciar-servidor-apos-queda`. Quando as novas subidas automáticas se esgotam (3 quedas seguidas na
janela), o app hoje ficaria calado e o cliente só veria "perdeu a conexão interna" no Catálogo. Depois desta task,
aparece **um** aviso claro (regra do produto, `AGENTS.md` item 7: leigo, português, com o que fazer):

> O programa interno do Xbox 360 Companion parou várias vezes seguidas e não conseguiu voltar. Isso costuma
> acontecer quando o computador fica sem memória. Feche outros programas abertos (navegador, jogos) e abra o
> Xbox 360 Companion de novo.

## O que mudar

`src/electron-app/services/backendClient.ts`, no ponto único deixado pela task anterior (`onCrashRestartsExhausted()`).
Ele é chamado em dois casos, os dois da task anterior: esgotado o limite de novas subidas, **ou** a nova subida morreu
antes de abrir a porta (PC ainda sem memória). Os dois avisam igual:

- `addOutputLine("[ERROR] <a frase acima>")` na Home (aparece no console do backend da Home e no log);
- `dialog.showMessageBox` **não bloqueante** (`void`, sem `await` no caminho do `close`) sobre a janela principal
  (`mainWindowRef`, se não destruída; senão sem janela). Padrão do projeto para isso em teste: resolver o `dialog` na
  hora da chamada e aceitar injeção (veja `app/window.ts::watchRendererHealth`, dep `showDialog`, "Resolved at call
  time: tests (plain Node) have no `dialog`"). O mock de `electron` do harness só tem `BrowserWindow`: o aviso não pode
  lançar exceção quando `dialog` não existe.
- Um aviso por série de quedas (não repetir a cada `close`); não avisar quando o app está saindo (`stopRequested`).
- Botão único "OK"; nada de erro cru (código de saída fica no log e na telemetria da task anterior).
- doc-sync (`docs/agents/skills/doc-sync.md`; o aviso é comportamento visível, como o diálogo "parou de responder"
  já descrito em `docs/features.md`, seção "Desktop app (Electron) + backend", l. 20): em `docs/features.md`, na
  mesma linha **How**, uma frase: se o programa interno (backend) cair sozinho, o app o religa até 3 vezes e, se ele
  não voltar, mostra o aviso em português para fechar outros programas e abrir o app de novo. Em `AGENTS.md`, no
  bullet de `backendClient.ts` (que a task anterior completou), acrescente "e avisa o cliente num diálogo quando as
  novas subidas se esgotam".
- `CHANGELOG.md` `[Unreleased]` / `### Fixed`, com o id do bug.

## Teste que prova

`src/electron-app/tests/unit/backendLifecycle.test.cjs`: com o diálogo injetado/mocado,

1. quatro quedas seguidas depois de abrir a porta → o diálogo é chamado **uma** vez, com a frase em português
   (`/parou várias vezes/` e `/abra o Xbox 360 Companion de novo/`), e há uma linha `[ERROR]` com a mesma frase no
   `output`;
2. uma queda só (que religa) → nenhum diálogo;
3. queda depois de abrir a porta → nova subida → o 2º processo fecha sem `GODSEND_LISTEN_PORT` → o diálogo é chamado
   **uma** vez, com a mesma frase;
4. sem `dialog` disponível (mock atual de `electron`) → nada lança e a linha `[ERROR]` continua saindo;
5. parada pedida (`stopGodsendAndWait()`) → nenhum diálogo.

## Plano de teste da task (validação do dev, modo lote)

`npm --prefix src/electron-app run test:safety` verde. O diálogo real na janela fica para a Aceitação (Playwright pode
substituir `dialog.showMessageBox` por `electronApp.evaluate` e registrar a chamada, ou print da janela do diálogo por
PrintWindow).

## Estado

2027-01-01 (analise, antes do codigo):
- `backendClient.ts::onCrashRestartsExhausted` (l. 177) hoje so zera `crashRestarts` e grava `appendAppEvent`. Chamadores
  (os dois em `startGodsend` -> fim do `close`): limite esgotado (`crashRestarts >= MAX_CRASH_RESTARTS`, seguido de
  `return`, sem nova subida) e nova subida (`afterCrash`) que fecha sem `GODSEND_LISTEN_PORT`. Os dois ja exigem
  `!stopRequested` e nenhum agenda outra subida: a serie so chama o ponto uma vez, sem precisar de flag.
- `addOutputLine` (l. 91) grava no buffer da Home, em `appendAppLine` (o `output` do harness) e manda ao renderer.
- `app/window.ts::watchRendererHealth` resolve `dialog.showMessageBox` na hora da chamada. tsconfig `module: commonjs`
  + `esModuleInterop`: `import { dialog } from "electron"` vira `electron_1.dialog`, lido na chamada; no mock do harness
  (`electron: { BrowserWindow }`) ele e `undefined`.
- Plano: `onCrashRestartsExhausted` faz `addOutputLine("[ERROR] " + frase)` e abre `dialog.showMessageBox` (janela
  principal se viva, senao sem janela), `void` + `.catch`, dentro de `try`, pulando quando `dialog` nao existe. Teste:
  harness ganha a opcao `dialog` (entra no mock de `electron`); 5 casos da secao "Teste que prova".

2027-01-01 (codigo feito): implementacao e docs commitados; falta so `entregar`.

## Correcao (pipeline 20270101-2216, rodada 1)

- `src/electron-app/services/backendClient.ts::onCrashRestartsExhausted`: grava `[ERROR] <BACKEND_GAVE_UP_MESSAGE>` na Home
  (`addOutputLine`) e abre `dialog.showMessageBox` (tipo erro, botao unico "OK", sobre `mainWindowRef` se viva, senao sem
  janela), sem `await` (`void Promise.resolve(...).catch`) e dentro de `try`; `dialog` resolvido na chamada e pulado se
  ausente. Falha do dialogo vira `appendAppEvent("BACKEND", "crash warning dialog failed: ...")`.
  `BACKEND_GAVE_UP_MESSAGE` exportada com a frase do Objetivo.
- `tests/unit/backendLifecycle.test.cjs`: harness ganha a opcao `dialog` (entra no mock de `electron`); 6 testes `aviso:`
  (os 5 do plano + dialogo que lanca nao derruba o `close`).
- Docs: `AGENTS.md` (bullet `backendClient.ts`), `docs/features.md` (linha How do Desktop app), `CHANGELOG.md` Fixed.

## Validacao

- `npm --prefix src/electron-app run test:safety` (tsc + renderer:typecheck + node --test): 820 testes, 819 pass, 1 fail:
  `autoUpdate.test.cjs` "diagnóstico em copy-failed grava quem segura o arquivo" (32,9 s, arquivo nao tocado por esta
  task). Rodado sozinho: `node --test tests/unit/autoUpdate.test.cjs` -> 28 pass / 0 fail (falha por carga da suite).
  Os 6 testes `aviso:` passam.
- Mutacao: corpo de `onCrashRestartsExhausted` no `services/backendClient.js` compilado reduzido ao `appendAppEvent`
  original -> `node --test tests/unit/backendLifecycle.test.cjs` 18 pass / 4 fail (os 4 `aviso:` que exigem o aviso;
  os 2 que exigem ausencia continuam verdes, como devem). Restaurado -> 22 pass / 0 fail.

## Observacoes

- `autoUpdate.test.cjs` "diagnóstico em copy-failed..." falha sob a carga da suite inteira e passa sozinho (ja conhecido).
