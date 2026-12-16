---
fecha_por: prova
tasks: [TASK-0001, TASK-0002, TASK-0006]
versao_minima: 2.12.151
---
# Bug: as classes `*-destructive` não existem no Tailwind, e mensagens de erro e avisos de jogo incompleto saem sem vermelho, iguais a texto comum

Prioridade: P3 — sem conversa de cliente associada; achado em teste local

- **Detectado em:** 2026-12-10 15:07 UTC (E2E de `docs/bugs/no-ar/electron-main-pasta-de-armazenamento-inexistente-derruba-o-backend-com_2026-12-05T04-30/electron-main-pasta-de-armazenamento-inexistente-derruba-o-backend-com_2026-12-05T04-30.md`: a mensagem de recusa da pasta saiu branca no print)
- **Origem:** `src/electron-app/tailwind.config.js` (`theme.extend.colors`) + usos em `renderer/components/LibraryPage.tsx` e `renderer/components/BrowsePage.tsx`
- **Errors (serviço):** N/A (visual, não gera exceção)
- **Classe:** ux
- **Versões:** 2.12.148 (código atual). O primeiro uso em `BrowsePage`/`LibraryPage` é de 2026-09-10 (`git log -S"text-destructive"` → `e29ddff`).
- **Reincidência:** primeira vez

## Sintoma

Texto e caixas que deveriam ser vermelhos saem com a cor herdada (branco ou cinza) e sem fundo nem borda. Erro e sucesso ficam visualmente parecidos.

## Causa raiz

- `renderer/index.css:24` define `--destructive: 0 84.2% 60.2%`, mas `tailwind.config.js` não mapeia `destructive` em `theme.extend.colors`. Lá só existem `border`, `input`, `ring`, `background`, `foreground`, `primary`, `secondary`, `muted`, `accent` e `surface`.
- Sem o mapeamento, o Tailwind não gera a classe e não avisa nada.
- Prova no bundle publicado (`src/electron-app/renderer-dist/assets/index-DstcGREg.css`): `text-destructive`, `bg-destructive`, `border-destructive` e `accent-destructive` têm **zero** ocorrências, contra `.text-red-400{` presente.

Usos afetados (classe que não existe → o que o usuário deixa de ver):

| Arquivo:linha | O que é |
|---|---|
| `BrowsePage.tsx:607-608`, `:625-626` | Caixa de aviso "release incompleta / agrupamento não chegou" no diálogo de enfileirar: sem fundo, sem borda e sem vermelho |
| `BrowsePage.tsx:644` | `accent-destructive` no checkbox de confirmação desse aviso |
| `BrowsePage.tsx:1253` | Selo "Incompleto — falta o disco N" na lista de versões |
| `LibraryPage.tsx:683`, `:1104`, `:1220`, `:1329`, `:1550` | Mensagens de status de erro (salvar, fila, etc.): `bg-destructive/20 text-destructive`, saem iguais às de sucesso, só sem o verde |
| `LibraryPage.tsx:1565`, `:2275` | Erro geral e erro ao mover jogo |
| `LibraryPage.tsx:1181`, `:1290`, `:1653` | `hover:text-destructive` nos botões de apagar |

O pior caso para o leigo é o aviso de release incompleta: o código existe justamente para avisar antes do download (comentário em `BrowsePage.tsx:620-621`), e hoje ele aparece como texto comum.

## Como reproduzir

1. `cd src/electron-app && npm run renderer:build`
2. `grep -c "text-destructive" renderer-dist/assets/*.css` → 0
3. Visualmente: provocar um erro de status na Biblioteca (ex.: mover jogo sem console conectado) e ver a mensagem sem vermelho.

## Hipóteses descartadas

- **Variável CSS ausente:** não é. `--destructive` existe em `index.css`. Falta só o mapeamento no Tailwind.
- **Purge removendo a classe:** não é. `content` cobre `./renderer/**/*.{js,jsx,ts,tsx}`, e as outras classes desses mesmos arquivos são geradas.

## Tarefas propostas

1. Em `tailwind.config.js` → `theme.extend.colors`, adicionar `destructive: { DEFAULT: "hsl(var(--destructive))", foreground: "hsl(var(--destructive-foreground))" }` (as duas variáveis já existem em `index.css:24-25`). Uma linha conserta todos os usos.
2. Rodar `npm run renderer:build` e conferir que o CSS contém `.text-destructive`, `.bg-destructive\/20`, `.border-destructive\/40` e `.accent-destructive`. Commitar o `renderer-dist` novo.
3. Conferir visualmente o aviso de release incompleta (`BrowsePage`) e uma mensagem de erro da Biblioteca (print antes e depois).
4. Opcional: `SettingsPage.tsx` (mensagem de recusa da pasta de armazenamento) usa `text-red-400` por causa deste bug e pode voltar para `text-destructive`.

## Planejamento (pipeline 20261211-1319, 2026-12-11)

**Veredito:** corrigir — 2 tasks `implementacao`: `mapear-cor-destructive-no-tailwind` (o bug) e `mapear-cores-popover-e-card-no-tailwind` (variante irmã, ampliado para incluir `bg-popover`/`bg-card`).
**Complexidade:** baixa — componente do `renderer/` + config do Tailwind (criterio de `docs/bugs/aberto/README.md`).
**Severidade:** baixo — cosmético; o texto aparece, só perde o vermelho (e, na variante, o fundo dos menus). Há contorno (ler o texto).
**Fecha por:** `prova` — o estilo calculado no app da lane (`getComputedStyle`) prova a cor nesta máquina; o defeito não gera erro na telemetria (sem `casador`).
**Arquivos a alterar (reserva da onda):** por task no plan.json —
- `src/electron-app/tailwind.config.js` — `theme.extend.colors` ganha `destructive` (task 1) e `card`/`popover` (task 2);
- `src/electron-app/tests/unit/tailwindColorTokens.test.cjs` (novo) — gera o CSS com a config real e confere as classes;
- `src/electron-app/renderer-dist/index.html` + `renderer-dist/assets/index-DstcGREg.css` + `renderer-dist/assets/index-CWEObMCA.js` — o `renderer-dist` é VERSIONADO (`git ls-files src/electron-app/renderer-dist` lista os 7 arquivos; `app/window.ts:217` carrega `renderer-dist/index.html`): o rebuild troca os nomes com hash, e os nomes novos pedem `claim` antes do commit.

### Causa raiz (simbolos abertos)
- `src/electron-app/tailwind.config.js::theme.extend.colors` — mapeia só `border, input, ring, background, foreground, primary, secondary, muted, accent, surface`; `plugins: []` (nenhum plugin acrescenta cores). Classe com nome de cor fora do mapa e da paleta padrão não é gerada, sem aviso.
- `src/electron-app/renderer/index.css` (`:root`, linhas 24-25) — `--destructive` e `--destructive-foreground` existem; `--card`/`--popover` **não** existem; `--surface` (`240 5% 16%`, comentado "card surfaces") existe.
- Usos de `destructive` conferidos (grep em `renderer/`): `BrowsePage.tsx:607,608,625,626,644,1253`; `LibraryPage.tsx:683,1104,1181,1220,1290,1329,1550,1565,1653,2275`. Contexto aberto: `BrowsePage.tsx:600-650` (aviso "Não foi possível verificar os discos" e "Lançamento incompleto", com o checkbox `accent-destructive`), `BrowsePage.tsx:1245-1256` (selo "Incompleto"), `LibraryPage.tsx:676-690` (`saveMsg` erro x sucesso), `LibraryPage.tsx:1545-1566` (`statusMsg` e `error` da seção de saves, `SaveGamesSection`).
- **Variante irmã (mesmo mecanismo):** `bg-popover` em `LibraryPage.tsx:2731` (menu "Ordenar por") e `:2763` (menu de filtro), `FTPManagerPage.tsx:477` (menu da área de transferência) e `:635` (menu de contexto `fixed z-[100]`); `bg-card`, `bg-card/60`, `hover:bg-card/90` em `UsbGamesPage.tsx:112` (cartão de jogo do USB) e `bg-card` em `UsbGamesPage.tsx:777` (modal de confirmar exclusão). Nenhum é gerado: os menus suspensos (`absolute`/`fixed` sobre a grade) ficam com fundo transparente e o texto deles se mistura com o conteúdo de baixo.
- `src/electron-app/vite.config.*` — `build.outDir: "renderer-dist"`, `emptyOutDir: true`: o `vite build` reescreve a pasta inteira.

### Provas (comando literal -> resultado)
- `grep -c "text-destructive\|bg-destructive\|accent-destructive\|border-destructive" src/electron-app/renderer-dist/assets/index-DstcGREg.css` -> `0`; `.text-red-400{...}` presente.
- `grep -c "bg-card\|bg-popover" src/electron-app/renderer-dist/assets/index-DstcGREg.css` -> `0`.
- Geração do CSS a partir do FONTE (não do bundle velho), com o Tailwind 3.4.19 da lane: script `node tw.cjs <lane>/src/electron-app` (postcss + `tailwindcss(config)` com `content` absoluto em barras `/`, sobre `@tailwind utilities;`):
  - config atual: `.text-destructive=0 .bg-destructive\/20=0 .bg-destructive\/10=0 .border-destructive\/40=0 .accent-destructive=0 .hover\:text-destructive:hover=0 .bg-popover=0 .bg-card=0 .bg-card\/60=0 .text-red-400=1`;
  - config + `destructive: {DEFAULT: "hsl(var(--destructive))", foreground: "hsl(var(--destructive-foreground))"}` + `card`/`popover: "hsl(var(--surface))"` em memória: todas `=1`. A correção de uma linha por token basta.
- `grep -rhoE "(text|bg|border|...)-(card|popover|success|warning|danger|error|info|chart|sidebar)..." renderer` -> só `bg-card` (3) e `bg-popover` (4): não há terceira variante.

### Hipoteses descartadas (e por que)
- **Variável CSS ausente (destructive):** `--destructive` está em `index.css:24`. Para `card`/`popover` a variável falta, mas o mapa do Tailwind falha antes: sem o mapa, nem a variável importaria. Por isso a task 2 mapeia para a `--surface` existente, sem criar variável.
- **Purge/`content`:** `content` cobre `./renderer/**/*.{js,jsx,ts,tsx}` e as demais classes dos mesmos arquivos saem; a geração em memória com o mesmo `content` produz as classes assim que o mapa existe.
- **Bundle desatualizado:** não. O CSS gerado do fonte atual também não tem as classes (prova acima).
- **Trocar os usos por `text-red-400`/`bg-zinc-*` em cada componente:** descartado. 15 + 7 pontos em 4 arquivos de UI (reserva maior, colide com outros bugs do renderer) contra 1 linha na config; o nome semântico já é o que o código usa.
- **Item 4 das "Tarefas propostas" (voltar `SettingsPage.tsx:899` de `text-red-400` para `text-destructive`):** fora do plano. `text-red-400` funciona; trocar é gosto, e poria `SettingsPage.tsx` na reserva (o bug irmão `renderer-configuracoes-mostra-versao-instalada-fixa-v2-12-39` mexe nesse arquivo).

### Tarefas
- [ ] `mapear-cor-destructive-no-tailwind` (implementacao) — `src/electron-app/tailwind.config.js::theme.extend.colors` ganha `destructive`; teste novo `tests/unit/tailwindColorTokens.test.cjs`; `npx vite build` e commit do `renderer-dist`.
- [ ] `mapear-cores-popover-e-card-no-tailwind` (implementacao, **ampliado para incluir `bg-popover`/`bg-card`**: menus suspensos e cartões/modal sem fundo, mesmo mecanismo) — `card` e `popover` -> `hsl(var(--surface))`; estende o mesmo teste; rebuild do `renderer-dist`. Depende da 1 (mesmos arquivos).

### Plano de teste
- **Offline (sem slot):** `node --test src/electron-app/tests/unit/tailwindColorTokens.test.cjs` verde com o fix e vermelho com a config da base (as classes não saem); `grep -c` das classes no CSS novo do `renderer-dist` > 0.
- **T2 reproducao como o usuario (E2E, no slot):** app da lane (`npm start` / Playwright `_electron.launch`), roteiro E2E abaixo: sonda de estilo calculado na janela real (lê o CSS do `renderer-dist` que o usuário recebe) + Biblioteca -> "Ordenar por" (menu suspenso) + print de um aviso/erro vermelho real se o caminho estiver disponível sem console.
- **Controle positivo:** na base, a sonda dá cor herdada (branca, `rgb(255, 255, 255)`) para `text-destructive` e fundo `rgba(0, 0, 0, 0)` para `bg-destructive/20`, `bg-popover` e `bg-card`.
- **T3 regressao direcionada:** `test:safety` (sem `fail` novo); a cor `primary`/`accent`/`surface` das telas continua igual (o fix só acrescenta chaves); prints de Home, Catálogo e Biblioteca sem mudança fora dos pontos listados.

### Sessoes seguintes
- dev: effort low, ultrathink não — troca mecânica de uma chave de config + teste de geração de CSS já esboçado.
- teste: effort medium, ultrathink não — sinal objetivo por `getComputedStyle`; o cuidado é achar um caminho real sem console.

## Roteiro E2E

App da lane em modo dev (`npm start`, ou Playwright `_electron.launch` sobre o `main.js` da lane), backend `godsend-windows-x64` com `Path` na lane. Prints so da janela (`page.screenshot`).

**1. Sonda de estilo calculado (sinal objetivo, le o CSS do `renderer-dist` que o usuario recebe).** Na janela principal, `page.evaluate`: inserir no `document.body` um `<span class="text-destructive bg-destructive/20">x</span>`, um `<div class="bg-popover">`, um `<div class="bg-card">` e um `<input type="checkbox" class="accent-destructive">`; ler `getComputedStyle` (`color`, `backgroundColor`, `accentColor`) e remover os elementos.
- **Controle positivo (base, sem o fix):** `color` = `rgb(255, 255, 255)` (herdado do `body`), `backgroundColor` = `rgba(0, 0, 0, 0)` nos tres fundos, `accentColor` = `auto`.
- **Com o fix:** `color` vermelho `hsl(0 84.2% 60.2%)` (~ `rgb(239, 68, 68)`), fundo do span = esse vermelho com alfa 0.2, `bg-popover`/`bg-card` opacos `hsl(240 5% 16%)` (~ `rgb(39, 39, 43)`), `accentColor` vermelho.

**2. Caminho do usuario - menu suspenso (task popover/card).** Biblioteca -> botao "Ordenar por" (icone de setas, `title="Ordenar por"`): o menu abre sobre a grade. Sinal: `getComputedStyle(menu).backgroundColor` do `div.bg-popover` aberto. Base: `rgba(0, 0, 0, 0)` e o texto do menu misturado com o que esta atras (print). Fix: fundo opaco e menu legivel (print). Se a Biblioteca sem console nao mostrar a barra com "Ordenar por", registrar isso e usar so a sonda do passo 1 para `popover` (o menu de contexto do Gerenciador FTP e os cartoes do USB pedem console/pendrive: "falta para close" so se a sonda tambem falhar).

**3. Caminho do usuario - aviso vermelho (task destructive), o que estiver disponivel nesta maquina:** (a) Catalogo -> jogo cuja versao mostre o selo "Incompleto - falta o disco N" (ou o dialogo de enfileirar com "Lancamento incompleto"): print, cor do texto vermelha e caixa com borda/fundo vermelhos; (b) Biblioteca -> um jogo -> secao de saves sem console conectado: a mensagem de erro em vermelho. Sem nenhum dos dois sem console/catalogo, a sonda do passo 1 e a prova; anotar o motivo.

**4. Regressao direcionada:** prints de Home, Catalogo, Biblioteca e Configuracoes antes/depois: verde `primary`, superficies e bordas iguais (o fix so acrescenta chaves de cor); mensagens de sucesso (`bg-emerald-500/15`) inalteradas; `npm --prefix src/electron-app run test:safety` sem `fail` novo; `go test -count=1 ./...` em `src/server` rc 0; logs do app dev sem erro novo.

## Concluída pela prova em 2026-12-16

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.151 (tag `publicado/2.12.151`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Sem `casador`: nada a reabre sozinha; um erro novo vira bug novo na triagem.
