---
movido_por: Luis Tiago - 2026-12-11 - "Migrar + init"
---
# Bug: minimizar ou fechar a janela a esconde na bandeja sem aviso, e o cliente leigo acha que o Companion "fechou completamente"

Prioridade: P2 — 1 conversa confirmada (com chamado #517), 0 reembolsos, última 2026-12-04, vivo na versão publicada (2.12.139: `app/window.ts` sem mudança desde 2026-11-25)

- **Detectado em:** 2026-12-04 (triagem geral do dia, chamado **#517**, `XBOX360_AGENT`) Problema: #36 (memória gravada em 2026-12-10).
- **Origem:** conversa de suporte + telemetria (erro **15619**, log anexo `seq=0`) + leitura de
  `src/electron-app/app/window.ts::createMainWindow` (handlers `minimize` e `close`)
- **Errors (serviço):** `15619` (`ElectronApp v2.12.134`, Windows 10 19045). O erro reportado é outro (ver
  [o bug do preparo](../../no-ar/electron-main-preparo-com-formatar-antes-falha-em-dispositivo-mudou-desde_2026-12-04T20-09/electron-main-preparo-com-formatar-antes-falha-em-dispositivo-mudou-desde_2026-12-04T20-09.md));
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
  ([retest/electron-main-janela-branca-ao-reabrir-com-o-app-ja-aberto-sem-telemetria-do-renderer_2026-10-07T21-48](../../no-ar/electron-main-janela-branca-ao-reabrir-com-o-app-ja-aberto-sem-telemetria_2026-10-07T21-48/electron-main-janela-branca-ao-reabrir-com-o-app-ja-aberto-sem-telemetria_2026-10-07T21-48.md)):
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

**Fechado em 2026-12-05 por decisão do dono** (*"coloque isso para backlog e feche este bug"*): T1 publicada na
2.12.143 e retestada em modo dev (ver "Reteste no app real"). T2 foi para o backlog:
[`docs/backlog/confirmar-ao-fechar-com-preparo-ou-download-em-andamento_2026-12-05.md`](../../../backlog/confirmar-ao-fechar-com-preparo-ou-download-em-andamento_2026-12-05.md).
Ficaram sem fazer, por esse fechamento: o reteste de campo (balão visto a olho, Windows 10, portable) e a resposta no
chamado #517.

Histórico:

- **T1 feita (2.12.143)** — `app/window.ts::attachCloseToTray` (minimizar não esconde; fechar esconde e avisa uma vez por
  sessão via `infrastructure/electronTray.ts::showTrayBalloon`; menu "Abrir"/"Sair"; abrir restaura janela minimizada).
  Prova: `node --test tests/unit/windowTray.test.cjs` (3 testes) e suíte unitária inteira 522/522 verde.
- **T2 aberta** — decisão do dono (ver "Análise para a correção").
- **Reteste pendente (máquina real, Windows 10 e 11):** minimizar → janela na barra de tarefas; X → balão aparece uma
  vez, clicar no balão ou no ícone reabre; segundo X sem balão; "Sair" no menu fecha o processo. Não testado ainda com o
  app empacotado (o balão depende do Windows / Assistente de foco).

## Reteste no app real — 2026-12-05 (modo dev, 2.12.143, Windows 11 10.0.26300)

Como foi feito: `npm run tsc` e `env -u ELECTRON_RUN_AS_NODE NODE_ENV=development npx electron --inspect=9239 .`.
Os passos foram disparados pelo inspetor do processo principal (`w.minimize()`, `w.close()`, `tray.emit(...)`) e o estado
da janela foi lido pela API do Windows (`IsWindowVisible`, `IsIconic`, `WS_EX_TOOLWINDOW` no HWND), não pelo Electron:
o `isVisible()` do Electron dá `false` numa janela só minimizada, então não serve para provar que ela está na barra.

| passo | resultado |
|---|---|
| minimizar | `IsWindowVisible=True IsIconic=True`: minimizada **na barra de tarefas** (antes sumia) ✅ |
| X (1ª vez) | `IsWindowVisible=False`, processo vivo; log `APP_LIFECYCLE window hidden to tray (close) notified=false` ✅ |
| balão | o ícone da bandeja existe (`Tray`, `getBounds` 32×48 na barra); balão de teste disparado pelo mesmo `showTrayBalloon` gerou `balloon-show` e, ~6 s depois, `balloon-closed` ✅ no Windows. **Não visto a olho**: um recorte do canto inferior direito não o mostrou (havia um navegador em tela cheia à frente, e o Windows segura notificações sobre app em tela cheia). Conferir com uma pessoa olhando a tela. |
| clique no balão | `balloon-click` → janela volta (`IsWindowVisible=True`) ✅ |
| X (2ª vez) | some de novo, log `notified=true`, nenhum `balloon-show` ✅ |
| duplo clique no ícone | janela volta ✅ |
| minimizar + "Abrir" | `IsIconic=True` → depois `IsIconic=False`, visível: restaurada ✅ (chamada a mesma função `open` ligada ao menu; o clique no item do menu em si não foi feito) |
| "Sair" | mesmo caminho do `onQuit` (`setIsQuitting(true)` + `app.quit()`): `electron.exe` e `godsend-backend` somem do `tasklist` ✅ |

Ainda não coberto: ver o balão na tela, clicar de verdade no menu da bandeja, app empacotado (portable) e Windows 10
(o cliente do #517 usa o 19045).

## Publicado — 2026-12-05

**2.12.143** publicada com o OK do dono por `build-and-upload.ps1` (padrão: x64 e ia32), a partir do `main` em `c349f1a`.
HuggingFace `XBOX360Companion/xbox-360-companion-Portable-2.12.143{,-ia32}.exe`, R2 `xboxcompanion.exe` /
`xboxcompanion32.exe`, e `version.json` conferido pela URL pública pelo próprio script (x64 sha256 `749bb5e2...`,
ia32 `f4f5eb86...`). Portables sem assinatura Authenticode (como nas versões anteriores).
Falta: responder no chamado #517 (o dono) e o reteste de campo (balão a olho, Windows 10, app empacotado).

## Passagem para a próxima sessão (2026-12-05)

Feito e commitado: `03e7f18` (2.12.143), sem push. Nada pendente na árvore deste bug.
**Atualização 2026-12-05:** passos 1 (reteste em modo dev, ver "Reteste no app real") e 2 (publicado, ver "Publicado")
feitos. Restam o reteste de campo com o portable, a resposta no #517, o passo 3 (T2, se o dono pedir) e o passo 4.

Próximos passos, nesta ordem:

1. **Reteste no app real (T1).** Rodar o app em modo dev
   (`cd src/electron-app && npm run tsc && env -u ELECTRON_RUN_AS_NODE npx electron .` — ver a memória
   ELECTRON_RUN_AS_NODE) ou gerar o portable (`npm run build:portable:x64`). Roteiro: minimizar → fica na barra de
   tarefas; X → some e o balão "O Xbox 360 Companion continua aberto" aparece uma vez; clicar no balão ou duplo clique
   no ícone → volta; segundo X → sem balão; minimizar e depois "Abrir" no menu → volta restaurada; "Sair" → processo
   termina (conferir no Gerenciador de Tarefas). Conferir no log do app as linhas
   `LIFECYCLE window hidden to tray (close) notified=false|true`. Se o balão não aparecer, checar o Assistente de foco
   antes de mexer no código. O ideal é testar no Windows 10 e no 11 (o cliente do chamado #517 usa Windows 10 19045).
2. **Publicar** pelo `build-and-upload.ps1` na raiz (HF + R2 + version.json). **Pedir o OK do dono antes**, porque
   publicar é para fora. Publica a versão que estiver no `main` naquela hora (2.12.143 ou acima, se outros commits
   subirem a versão). Depois de publicar, anotar a versão aqui e responder no chamado #517.
3. **T2 — só se o dono pedir:** pedir confirmação ao fechar com preparo/download em andamento. Ainda **não foi
   investigado** onde fica o estado do preparo e da fila no processo principal: abrir isso antes de planejar. O ponto de
   entrada é `attachCloseToTray` (`app/window.ts`), que já recebe as dependências injetadas (`deps`); um `isBusy()` entraria
   ali, com testes em `tests/unit/windowTray.test.cjs`.
4. Quando o reteste passar e estiver publicado: mover este doc para `docs/bugs/closed/` (e ajustar o link no doc do
   bug do preparo, `retest/electron-main-preparo-com-formatar-antes-...`, linha ~140).
