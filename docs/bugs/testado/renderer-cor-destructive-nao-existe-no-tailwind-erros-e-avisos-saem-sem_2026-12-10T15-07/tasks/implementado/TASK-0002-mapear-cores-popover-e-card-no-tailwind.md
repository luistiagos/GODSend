---
tipo: implementacao
demandas: [renderer-cor-destructive-nao-existe-no-tailwind-erros-e-avisos-saem-sem_2026-12-10T15-07]
depende_de: [TASK-0001]
integrado_em: cd03f92f852b7a426f211a53551f238c9e92bcce
---
# Mapear as cores `popover` e `card` no Tailwind para os menus suspensos e os cartões do USB terem fundo

## Objetivo

Ampliação do bug `renderer-cor-destructive-nao-existe-no-tailwind-...` (mesmo mecanismo: nome de cor usado no `renderer/` e ausente de `tailwind.config.js::theme.extend.colors`, classe não gerada, sem aviso). Hoje `bg-popover` e `bg-card` não existem no CSS:

- `bg-popover`: `renderer/components/LibraryPage.tsx:2731` (menu "Ordenar por") e `:2763` (menu de filtro), `FTPManagerPage.tsx:477` (menu da área de transferência) e `:635` (menu de contexto) — menus `absolute`/`fixed` sobre a grade, com fundo TRANSPARENTE: o texto do menu se mistura com os jogos atrás;
- `bg-card`, `bg-card/60`, `hover:bg-card/90`: `UsbGamesPage.tsx:112` (cartão de jogo do USB) e `bg-card` em `:777` (modal "confirmar exclusão", fundo transparente sobre o `bg-black/70`).

Depois desta task, essas classes saem com o fundo de superfície do tema.

## O que mudar

- `src/electron-app/tailwind.config.js::theme.extend.colors` — acrescentar `card: "hsl(var(--surface))"` e `popover: "hsl(var(--surface))"`. `--surface` (`240 5% 16%`, `#28282e`) existe em `renderer/index.css` e é comentada como "card surfaces"; NÃO crie `--card`/`--popover` (não existem e não são necessárias). Nenhum componente muda.
- `src/electron-app/tests/unit/tailwindColorTokens.test.cjs` (criado pela task `mapear-cor-destructive-no-tailwind`) — acrescentar à lista de seletores: `.bg-popover`, `.bg-card`, `.bg-card\/60`, `.hover\:bg-card\/90:hover`.
- `src/electron-app/renderer-dist/` — `npx vite build` dentro de `src/electron-app` (não `renderer:build`: roda `tsc`); `claim` dos nomes novos com hash em `renderer-dist/assets/` antes do commit e commit da pasta inteira (o `renderer-dist` é versionado). Os nomes atuais serão os que a task anterior deixou: confira com `git ls-files src/electron-app/renderer-dist` e faça `claim` deles também se não estiverem na reserva.
- `CHANGELOG.md` `[Unreleased]` `### Fixed`.

## Teste que prova

- `node --test src/electron-app/tests/unit/tailwindColorTokens.test.cjs` verde; sem as chaves `card`/`popover`, vermelho nas 4 asserções novas (as de `destructive` seguem verdes).
- `grep -c "bg-popover" src/electron-app/renderer-dist/assets/index-*.css` > 0.

## Plano de teste da task

- **Offline:** os itens acima + `node --test src/electron-app/tests/unit/*.test.cjs` sem `fail` novo + `build` do helper verde.
- **E2E (na Aceitação, roteiro do doc):** Biblioteca -> "Ordenar por": o menu tem `getComputedStyle(menu).backgroundColor` opaco (`hsl(240 5% 16%)` ≈ `rgb(39, 39, 43)`); na base, `rgba(0, 0, 0, 0)` e o texto do menu sobre a grade.

## Estado

- Analise (2026-12-11): `src/electron-app/tailwind.config.js::theme.extend.colors` tem `surface` mas nao `card`/`popover`; `renderer/index.css:23` define `--surface: 240 5% 16%` ("card surfaces"). 6 usos de `bg-popover|bg-card` em `renderer/**/*.tsx`. Teste `tests/unit/tailwindColorTokens.test.cjs::SELECTORS` aceita novas linhas. `renderer-dist` atual: `index-Dnr65IV3.js`, `index-ojl-06RH.css` (claim necessario se o hash mudar).
- Proximo: acrescentar `card`/`popover` = `hsl(var(--surface))`, 4 seletores no teste, `npx vite build`, CHANGELOG, validacao, `entregar`.

## Validacao

- `node --test src/electron-app/tests/unit/tailwindColorTokens.test.cjs` -> 10 pass / 0 fail. Com o `tailwind.config.js` do HEAD anterior (sem `card`/`popover`): 4 fail (`.bg-popover`, `.bg-card`, `.bg-card\/60`, `.hover\:bg-card\/90:hover`), 6 de `destructive` verdes.
- `node --test src/electron-app/tests/unit/*.test.cjs` -> 548 pass / 0 fail.
- `npx vite build` (em `src/electron-app`) -> `renderer-dist/assets/index-D0O6kZ2u.css` + `index-DTQGbtLd.js` (JS so renomeado, conteudo igual); `grep -c bg-popover index-D0O6kZ2u.css` = 1. Nomes antigos e novos via `claim` (rc 0).
- `pipeline.py build --bug TASK-0002` -> rc 0.
- Estado: implementacao e validacao concluidas; proximo passo `entregar --bug TASK-0002`.
