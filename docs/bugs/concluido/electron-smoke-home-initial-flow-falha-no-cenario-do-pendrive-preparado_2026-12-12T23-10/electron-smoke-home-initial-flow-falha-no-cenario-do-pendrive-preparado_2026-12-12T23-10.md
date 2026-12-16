---
fecha_por: prova
tasks: [TASK-0019, TASK-0027]
versao_minima: 2.12.151
---
# Bug: o smoke `home-initial-flow-smoke.cjs` falha no cenário 2: o título "Pendrive com o desbloqueio BadAvatar detectado!" não aparece em 15 s

- **Origem:** achado lateral do pipeline em TASK-0013 (execução 20261212-2225)

- **Detectado em:** 2026-12-12 (Aceitação TASK-0013, pipeline 20261212-2225)
- **Classe:** teste E2E quebrado (smoke desatualizado ou regressão da Home: não investigado)
- **Severidade:** P3 - Baixo
- **Complexidade:** baixa (a confirmar)

Cenario: em `src/electron-app`, `env -u ELECTRON_RUN_AS_NODE node tests/electron/home-initial-flow-smoke.cjs`.
O cenário 1 passa (`PASS: initial choice displays both flows and Catálogo de Jogos opens catalog directly`). No
cenário 2 (`mountHome` com `drives: [{ preparedState: "preparado-bloqueado-lt" }]`; clicar em `Catálogo de Jogos` e
depois em `Preparar Pendrive / HD`) o script sai com exit 1:

```
locator.waitFor: Timeout 15000ms exceeded.
  - waiting for getByRole('heading', { name: 'Pendrive com o desbloqueio BadAvatar detectado!', exact: true }) to be visible
    at main (tests/electron/home-initial-flow-smoke.cjs:146:111)
```

Reproduzido 2/2: na base da execução `0293cc84f8` (`lanes/cache-0293cc84f83a`, L146) e no ramo principal do lote
`1bccefc3a3` (lane wt-3, L147). O texto existe em `services/preparedDeviceCopy.ts:26`, então a falha está no fluxo:
depois de `catalogBtn.click()` o botão "Preparar Pendrive / HD" pode não estar mais na tela (o smoke clica num
locator obtido antes da navegação para o catálogo), ou a Home mudou o fluxo. Não verificado.
Logs: `C:\projects\.pg-xbox360\evidencia\20261212-aceitacao-TASK-0013\{base,lane}-home-initial-flow-smoke.log`.

Por que nao aqui: a demanda `testes-e2e-electron-estouram-o-goto-de-15s-com-o-vite-sem-cache_2026-12-10T13-37` trata
só do prazo do `page.goto`. O `goto` deste smoke passa nas duas árvores e a falha é numa espera posterior. Ela já
acontece na base, sem as tasks TASK-0007/TASK-0008, e a Aceitação não corrige código.

## Planejamento (pipeline 20261214-1244, 2026-12-14)

**Veredito:** corrigir — 1 task `implementacao` (`smoke-home-escolha-de-console`): o smoke está desatualizado em
relação à Home (a tela "Qual é o seu videogame Xbox?" entrou um dia depois do smoke); o produto está certo e não muda.
**Complexidade:** baixa — só o script de teste `tests/electron/home-initial-flow-smoke.cjs`; nenhum código do app.
**Severidade:** baixo — nenhum usuário é afetado; o que se perde é a cobertura do smoke da Home (ele sai 1 no
cenário 2 e os cenários 2 e 3 nunca rodam).
**Fecha por:** `prova` — o smoke roda nesta máquina e sai 0 com o fix (sem telemetria: o defeito não gera erro em
produção, então sem `casador`).
**Arquivos a alterar (reserva da onda):**
- `src/electron-app/tests/electron/home-initial-flow-smoke.cjs` — cenários 2 e 3 passam pela escolha de console e
  usam os textos atuais da Home.

### Causa raiz (símbolos abertos)

- `renderer/components/HomePage.tsx::startPreparationFlow` (L426) — o botão "Preparar Pendrive / HD" (L622) só faz
  `setWizardStep("console-choice")`; **não** chama `checkPreparedDevice` nem vai a `prepared-detected`.
- `HomePage.tsx`, passo `console-choice` (L702-L819) — título `<h2>` "Qual é o seu videogame Xbox?"; botões
  "Voltar" (→ `welcome-choice`), "Se quer para Xbox 360 — clique aqui" (`startXbox360Flow`) e "Se quer para Xbox One
  ou Xbox Series — clique aqui".
- `HomePage.tsx::startXbox360Flow` (L431) — `setWizardStep("checking-prepared")` + `checkPreparedDevice(false)`.
- `HomePage.tsx::checkPreparedDevice` (L140-L199) — chama `toolsBadAvatarListDrives` (o mock do smoke); com
  `ok: true` e `drives` array, `readPreparedUsbDetection` devolve o estado mais forte; o passo seguinte vem de
  `nextStepAfterPreparedUsbScan`. Em erro (catch L186): `checking-prepared` → `unlock`.
- `services/preparedUsbDetection.ts::nextStepAfterPreparedUsbScan` (L148) — de `checking-prepared`: `prepared-detected`
  se `canSkipPreparation(state, declaredRgh)` e não dispensado, senão `unlock`.
  `canSkipPreparation` (L81): `preparado-bloqueado-lt` → `true` sempre. `readPersistedRghDeclaration` (L116) lê
  `localStorage` (perfil temporário do smoke: vazio → `false`, irrelevante para `preparado-bloqueado-lt`).
- `HomePage.tsx`, passo `prepared-detected` (L926-L1000) — `<h1>{PREPARED_DEVICE_TITLE[preparedDeviceState]}</h1>`
  (= "Pendrive com o desbloqueio BadAvatar detectado!", `services/preparedDeviceCopy.ts:26`); o botão de volta agora é
  **"Voltar para a escolha de console"** (→ `console-choice`). "Voltar para a tela inicial" não existe mais em
  `renderer/` (grep vazio).
- `HomePage.tsx`, passo `unlock` (L1001-L1035) — título **"Modo de Instalação (Xbox 360)"** (o smoke espera
  "Modo de Instalação" com `exact: true`); "Voltar" → `prepared-detected` se `canSkipPreparation`, senão
  `console-choice` (com `drives: []` o estado é `sem-preparo` → `console-choice`).

Logo, o smoke (L146-L158) clica "Preparar Pendrive / HD", cai em `console-choice` e espera um título que só aparece
depois de escolher o Xbox 360: timeout de 15 s. O cenário 3 falharia do mesmo jeito (mesmo passo faltando, título
com "(Xbox 360)", volta em dois passos).

### Provas (comando literal → resultado)

- `git log --format='%h %ad %s' --date=short -- src/electron-app/tests/electron/home-initial-flow-smoke.cjs` → criado
  em `76ad645d` (2026-11-25); só mudou depois em `43e2012b` (prazo do `goto`).
- `git log --oneline -S'console-choice' -- src/electron-app/renderer/components/HomePage.tsx` → `044ff66f`
  (2026-11-26): a escolha de console, "Voltar para a escolha de console" e "Modo de Instalação (Xbox 360)" entraram
  todos nesse commit, um dia depois do smoke.
- `grep -rn "Voltar para a tela inicial" src/electron-app/renderer` → nada.
- Log da Aceitação `evidencia/20261212-aceitacao-TASK-0013/base-home-initial-flow-smoke.log` → cenário 1 `PASS`,
  depois `TimeoutError` esperando o título do `prepared-detected` (bate com a causa acima).

### Hipóteses descartadas

- **Locator obtido antes da navegação ficou velho** (hipótese do achado): não — o `onNavigateBrowse` do harness só
  conta a chamada; a Home continua em `welcome-choice` e o locator do Playwright é reavaliado a cada uso. O clique
  em "Preparar Pendrive / HD" acontece; o que falta é o passo `console-choice`.
- **Regressão da Home:** não — a Home faz o que o produto quer desde a 044ff66f (escolher o console antes, porque
  Xbox 360 e Xbox One/Series preparam o disco em formatos diferentes). O conserto é no teste.
- **Prazo do `page.goto`** (demanda `testes-e2e-electron-estouram-o-goto...`): não — o `goto` passa; a falha é
  numa espera posterior e reproduz na base.

### Tarefas

- [ ] `smoke-home-escolha-de-console` (implementacao) — `tests/electron/home-initial-flow-smoke.cjs::main`: nos
  cenários 2 e 3, depois de "Preparar Pendrive / HD", esperar "Qual é o seu videogame Xbox?" e clicar "Se quer para
  Xbox 360"; cenário 2 volta por "Voltar para a escolha de console" + "Voltar"; cenário 3 espera
  "Modo de Instalação (Xbox 360)" e volta por "Voltar" duas vezes; comentário do topo atualizado. Prova: o smoke sai
  0 com as três linhas `PASS`.

### Plano de teste

- **Offline (sem slot):** `cd src/electron-app && env -u ELECTRON_RUN_AS_NODE node tests/electron/home-initial-flow-smoke.cjs`
  → exit 0 com 3 linhas `PASS`. O smoke usa Vite + Electron headless (`show: false`) com perfil temporário e mock da
  API: não toca o `dist`, o backend, a porta nem o `config.json`.
- **T2 reprodução como o usuário:** dispensada — o defeito é do harness de teste, sem caminho de usuário (o app está
  certo). Complemento opcional: no app da lane, Home → "Preparar Pendrive / HD" mostra "Qual é o seu videogame
  Xbox?" (confirma que o smoke corrigido descreve a Home real).
- **Controle positivo:** o mesmo comando na base da execução (`deploy --at-base`) sai 1 com `TimeoutError` esperando
  "Pendrive com o desbloqueio BadAvatar detectado!" logo depois do 1º `PASS`.
- **T3 regressão direcionada:** `npm --prefix src/electron-app run test:safety` sem `fail` novo (o fix não toca o
  app; serve de sanidade).

### Sessões seguintes

- dev: effort low, ultrathink não — troca mecânica de passos/seletores num script de teste, com a causa já provada.
- teste: lote (o dev valida rodando o smoke; o E2E da Aceitação roda o smoke na base e na lane).

## Roteiro E2E

Bug do harness de teste, sem caminho de usuario (o app esta certo): a prova e o proprio smoke.

1. **Controle positivo (base, `deploy --at-base`):** na pasta da base, `cd src/electron-app && env -u ELECTRON_RUN_AS_NODE node tests/electron/home-initial-flow-smoke.cjs` -> sai 1: imprime `PASS: initial choice displays both flows...` e depois `TimeoutError` esperando o heading `Pendrive com o desbloqueio BadAvatar detectado!`.
2. **Ramo principal (lane):** o mesmo comando -> exit 0 com as tres linhas `PASS` (cenario 1, cenario 2 pendrive preparado via escolha Xbox 360 e volta, cenario 3 sem pendrive ate `Modo de Instalacao (Xbox 360)` e volta).
3. **Complemento (opcional, slot):** `npm start` na lane, Home -> `Preparar Pendrive / HD` mostra `Qual e o seu videogame Xbox?` (o smoke descreve a Home real).
4. **Regressao:** `npm --prefix src/electron-app run test:safety` sem `fail` novo.

## Concluída pela prova em 2026-12-16

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.151 (tag `publicado/2.12.151`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Sem `casador`: nada a reabre sozinha; um erro novo vira bug novo na triagem.
