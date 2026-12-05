# Bug: minimizar ou fechar a janela a esconde na bandeja sem aviso, e o cliente leigo acha que o Companion "fechou completamente"

Prioridade: P2 — 1 conversa confirmada (com chamado #517), 0 reembolsos, última 2026-12-04, vivo na versão publicada (2.12.139: `app/window.ts` sem mudança desde 2026-11-25)

- **Detectado em:** 2026-12-04 (triagem geral do dia, chamado **#517**, `XBOX360_AGENT`)
- **Origem:** conversa de suporte + telemetria (erro **15619**, log anexo `seq=0`) + leitura de
  `src/electron-app/app/window.ts::createMainWindow` (handlers `minimize` e `close`)
- **Errors (serviço):** `15619` (`ElectronApp v2.12.134`, Windows 10 19045). O erro reportado é outro (ver
  [o bug do preparo](electron-main-preparo-com-formatar-antes-falha-em-dispositivo-mudou-desde-a-selecao-logo-depois-de-formatar_2026-12-04T20-09.md));
  o log anexo é o que prova este.
- **Classe:** UX / diagnóstico (o app não fecha, mas some sem dizer onde ficou)
- **Severidade:** P2 - Médio. O cliente perdeu ~1h15 reabrindo o programa, o agente de WhatsApp tratou como "o programa
  fecha sozinho" e abriu chamado, e o preparo foi feito com a tela sumindo e voltando.
- **Complexidade:** baixa

## Sintoma, na ordem que o cliente viveu

Horários em UTC (os de `Wpp_proccess` e os do log do app estão no mesmo relógio).

1. **18:56** o app sobe (`APP_LIFECYCLE app ready`, `pid=4632`, v2.12.134).
2. **18:59** na tela "Qual é o seu videogame Xbox?" o cliente escreve *"sumiu a tela"* **[218535]** e, perguntado,
   *"fechou completamente"* **[218538]**.
3. **19:01–19:13** abre de novo pelo `xboxcompanion.exe`, a tela aparece e some outra vez: *"apareceu isso, mas sumiu
   novamente"* **[218543]**, *"ela executa mas some depois"* **[218566]**. O agente aciona o suporte (**[218567]**).
4. **20:32**, depois do preparo: *"sumiu a tela e apareceu isso no pen drive"* **[218773]**.

## Evidência

- O processo **nunca fechou**: o mesmo `pid=4632` de 18:56 vai até a falha de 20:09:45.
- Cada "abrir de novo" do cliente aparece no log como
  `APP_LIFECYCLE second-instance event received; restoring and focusing window minimized=<x> visible=false crashed=false`:
  **27 vezes** entre 19:00:55 e 20:04:17, com `minimized=true` em 9 e `minimized=false, visible=false` nas demais. A
  janela não caiu (`crashed=false`): ela estava **escondida**.
- `app/window.ts::createMainWindow`:
  `mainWindow.on("minimize", () => mainWindow!.hide())` e
  `mainWindow.on("close", (event) => { if (!isQuitting) { event.preventDefault(); mainWindow!.hide(); } })`.
  Minimizar ou clicar no X tira a janela da tela **e da barra de tarefas** sem nenhuma mensagem. `minimized=true`
  bate com o primeiro handler e `minimized=false, visible=false` com o segundo.
- Os arquivos não mudam desde 2026-11-25 (`git log --since=2026-11-25 -- src/electron-app/app/window.ts` vazio): a
  versão publicada hoje (2.12.139) se comporta igual.

## Hipóteses — nenhuma verificada

- O cliente clica no X ou no "–" sem querer sair do app (ou para "voltar"), e o app vai para a bandeja. Não há print da
  barra de tarefas nem da bandeja para confirmar onde o ícone ficou.
- Não está provado se o Windows mostrou o ícone da bandeja: em Windows 10 ele costuma ficar escondido na setinha "^".

## Escopo — o que NÃO é este bug

- Não é a janela branca ao reabrir
  ([retest/electron-main-janela-branca-ao-reabrir-com-o-app-ja-aberto-sem-telemetria-do-renderer_2026-10-07T21-48](../retest/electron-main-janela-branca-ao-reabrir-com-o-app-ja-aberto-sem-telemetria-do-renderer_2026-10-07T21-48.md)):
  aqui a janela volta com o conteúdo.
- Não é crash: `crashed=false` em todas as 27 reaberturas.
- Conversa de 2026-12-03 de outro cliente (chamado #514) também tem *"Sumuo"/"Sumio"* na tela de preparar o pendrive, com
  a 2.12.134. **Não confirmado** pelo log (não há erro anexo daquela máquina); não entra na contagem.

## Tarefas propostas / Próximos passos

| # | o quê | onde | teste que prova |
|---|---|---|---|
| T1 | Decidir com o dono se fechar/minimizar deve ir para a bandeja. Se ficar, avisar na primeira vez ("O Companion continua aberto aqui na bandeja, perto do relógio") e não esconder ao **minimizar** (só ao fechar) | `app/window.ts::createMainWindow` | teste unitário do handler: `minimize` não chama `hide()`; `close` mostra o aviso uma vez |
| T2 | Durante um preparo ou download em andamento, fechar pede confirmação em vez de sumir | `app/window.ts` + estado do preparo | E2E: fechar com preparo ativo mostra o diálogo |

## Análise para a correção (2026-12-04)

Símbolos abertos:
- `app/window.ts::createMainWindow` — `minimize` → `hide()`; `close` sem `isQuitting` → `preventDefault()` + `hide()`.
  Nenhum aviso. `focusMainWindow` (usado no second-instance) já faz `restore()` + `show()`, então a reabertura funciona
  igual se a janela estiver só minimizada.
- `infrastructure/electronTray.ts::createTray` — cria o `Tray` (tooltip "GODsend", menu **"Open"/"Quit" em inglês**);
  `Open`/duplo clique fazem só `show()` + `focus()` (não restauram janela minimizada). O módulo não guarda referência ao
  tray, então ninguém mais consegue mostrar um aviso por ele.
- `app/bootstrap.ts` — `createMainWindow()` e logo depois `createTray(getMainWindow()!, { onQuit })`; `window-all-closed`
  não faz nada (a bandeja mantém o app vivo).
- A interface do app é só em pt-BR (sem i18n; `renderer/components/HomePage.tsx` tem "Qual é o seu videogame Xbox?").
- Os `.js` compilados não são versionados (`git ls-files app/window.js` vazio); os testes unitários
  (`tests/unit/*.test.cjs`) carregam o `.js` gerado pelo `tsc`.

Decisão tomada sem o dono (default reversível, T1): **minimizar** fica normal (barra de tarefas, sem `hide`); **fechar**
continua indo para a bandeja (downloads/preparo seguem rodando), mas na primeira vez da sessão o ícone da bandeja mostra o
balão "O Xbox 360 Companion continua aberto". Menu da bandeja em português, e "Abrir" restaura janela minimizada.

T2 (confirmação ao fechar com preparo ativo) **não entra nesta correção**: com o balão o cliente já sabe onde o app foi
parar e o preparo segue rodando; o diálogo depende de expor o estado do preparo no processo principal. Fica como task
separada para o dono decidir.

Teste que prova: `tests/unit/windowTray.test.cjs` — `minimize` não chama `hide()`; `close` sem quit chama
`preventDefault` + `hide` e avisa só na primeira vez; `close` com quit não faz nada.

## Status

- **T1 feita (2.12.143)** — `app/window.ts::attachCloseToTray` (minimizar não esconde; fechar esconde e avisa uma vez por
  sessão via `infrastructure/electronTray.ts::showTrayBalloon`; menu "Abrir"/"Sair"; abrir restaura janela minimizada).
  Prova: `node --test tests/unit/windowTray.test.cjs` (3 testes) e suíte unitária inteira 522/522 verde.
- **T2 aberta** — decisão do dono (ver "Análise para a correção").
- **Reteste pendente (máquina real, Windows 10 e 11):** minimizar → janela na barra de tarefas; X → balão aparece uma
  vez, clicar no balão ou no ícone reabre; segundo X sem balão; "Sair" no menu fecha o processo. Não testado ainda com o
  app empacotado (o balão depende do Windows / Assistente de foco).
