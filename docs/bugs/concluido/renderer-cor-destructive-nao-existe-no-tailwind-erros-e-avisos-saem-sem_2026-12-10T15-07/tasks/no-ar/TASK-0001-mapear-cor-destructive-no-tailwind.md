---
tipo: implementacao
demandas: [renderer-cor-destructive-nao-existe-no-tailwind-erros-e-avisos-saem-sem_2026-12-10T15-07]
depende_de: []
integrado_em: f511047cc77c98fcadbaef67b50102d3335a0b08
---
# Mapear a cor `destructive` no Tailwind para as mensagens de erro e o aviso de jogo incompleto saírem em vermelho

## Objetivo

As classes `text-destructive`, `bg-destructive/10`, `bg-destructive/20`, `border-destructive/40`, `accent-destructive` e `hover:text-destructive` (usadas em `renderer/components/BrowsePage.tsx` e `LibraryPage.tsx`) passam a existir no CSS do `renderer-dist`. Hoje nenhuma é gerada: o aviso "Lançamento incompleto — falta o disco N", o selo "Incompleto" e as mensagens de erro da Biblioteca saem sem vermelho, sem fundo e sem borda. Diagnóstico e provas: seção "Planejamento" do doc do bug.

## O que mudar

- `src/electron-app/tailwind.config.js::theme.extend.colors` — acrescentar, no estilo das chaves vizinhas:
  ```js
  destructive: {
    DEFAULT: "hsl(var(--destructive))",
    foreground: "hsl(var(--destructive-foreground))",
  },
  ```
  As variáveis já existem em `src/electron-app/renderer/index.css` (`:root`, `--destructive: 0 84.2% 60.2%`, `--destructive-foreground: 210 40% 98%`). Nenhum componente muda.
- `src/electron-app/tests/unit/tailwindColorTokens.test.cjs` (novo, `node:test`) — gera o CSS com a config REAL e confere as classes. Esboço já testado no planning (resultado: base `0`, com o fix `1` para todas):
  ```js
  const path = require("node:path");
  const postcss = require("postcss");
  const tailwind = require("tailwindcss");
  const app = path.resolve(__dirname, "../..");
  const base = require(path.join(app, "tailwind.config.js"));
  // content ABSOLUTO e com "/" (o glob do Tailwind no Windows não aceita "\\"); o da config é relativo ao cwd
  const cfg = { ...base, content: [path.join(app, "renderer/**/*.{js,jsx,ts,tsx}").replace(/\\/g, "/")] };
  const css = (await postcss([tailwind(cfg)]).process("@tailwind utilities;", { from: undefined })).css;
  ```
  Asserções (seletor seguido de `{`): `.text-destructive`, `.bg-destructive\/10`, `.bg-destructive\/20`, `.border-destructive\/40`, `.accent-destructive`, `.hover\:text-destructive:hover`. Mensagem de falha que diga "a cor X é usada em renderer/ mas não está em tailwind.config.js theme.extend.colors". A task irmã (`mapear-cores-popover-e-card-no-tailwind`) acrescenta seletores ao mesmo arquivo: deixe a lista de seletores num array fácil de estender.
- `src/electron-app/renderer-dist/` (VERSIONADO; `app/window.ts:217` carrega `renderer-dist/index.html`) — regenerar com `npx vite build` dentro de `src/electron-app` (NÃO `npm run renderer:build`: ele roda `tsc --noEmit`, proibido fora do helper; o typecheck vem no `build` do helper). O `vite build` usa `emptyOutDir: true`: o CSS (e talvez o JS) muda de nome com hash. Antes do commit, `claim` dos nomes NOVOS em `renderer-dist/assets/` (os antigos `index-DstcGREg.css`/`index-CWEObMCA.js` e o `index.html` já estão na reserva); commite a pasta inteira (removidos + novos), senão o app abre em branco.
- `CHANGELOG.md` `[Unreleased]` `### Fixed` (fora da reserva, como manda o manual).

## Teste que prova

- `node --test src/electron-app/tests/unit/tailwindColorTokens.test.cjs` verde; com a chave `destructive` removida da config (mudança local, desfeita depois), vermelho nas 6 asserções.
- `grep -c "text-destructive" src/electron-app/renderer-dist/assets/index-*.css` > 0 depois do `vite build`.

## Plano de teste da task

- **Offline:** os dois itens acima + `node --test src/electron-app/tests/unit/*.test.cjs` sem `fail` novo + `build` do helper verde.
- **E2E (na Aceitação, roteiro do doc):** sonda `getComputedStyle` na janela do app da lane: `text-destructive` vermelho (`hsl(0 84.2% 60.2%)` ≈ `rgb(239, 68, 68)`), `bg-destructive/20` com alfa 0,2; na base, branco herdado e fundo transparente.

## Observacoes

- `SettingsPage.tsx:899` usa `text-red-400` (contorno deste bug, commit `3570766`); funciona e fica como está (trocar é gosto e poria o arquivo na reserva).

## Correcao (pipeline 20261211-1319, rodada 1)

- `src/electron-app/tailwind.config.js::theme.extend.colors.destructive` — `DEFAULT`/`foreground` apontando para `--destructive`/`--destructive-foreground` (ja em `renderer/index.css`).
- `src/electron-app/tests/unit/tailwindColorTokens.test.cjs` (novo) — gera o CSS com a config real; array `SELECTORS` extensivel para a task irma.
- `renderer-dist/` regenerado (`npx vite build`): `index-DstcGREg.css` -> `index-ojl-06RH.css`, `index-CWEObMCA.js` -> `index-Dnr65IV3.js` (conteudo do JS igual, so o hash), `index.html` atualizado. Novos nomes reservados por `claim`.
- `CHANGELOG.md` `[Unreleased]` `### Fixed`.

## Validacao

- `node --test src/electron-app/tests/unit/tailwindColorTokens.test.cjs` -> pass 6, fail 0.
- Mesma bateria com a chave `destructive` removida da config (temporario, restaurado; `git diff` limpo depois) -> pass 0, fail 6.
- `grep -c "text-destructive" src/electron-app/renderer-dist/assets/index-*.css` -> 1.
- `build --bug TASK-0001` do helper -> exit 0 (server x64/ia32, tsc, renderer:typecheck).
- `node --test src/electron-app/tests/unit/*.test.cjs` (apos o build, que gera os .js) -> tests 544, pass 544, fail 0. (Antes do build, 110 falhas de `Cannot find module ...js`: ausencia dos .js compilados, nao regressao.)

## Estado

Feito: fix, teste, renderer-dist, changelog, validacao. Falta: nada; proximo passo `entregar --bug TASK-0001`.
