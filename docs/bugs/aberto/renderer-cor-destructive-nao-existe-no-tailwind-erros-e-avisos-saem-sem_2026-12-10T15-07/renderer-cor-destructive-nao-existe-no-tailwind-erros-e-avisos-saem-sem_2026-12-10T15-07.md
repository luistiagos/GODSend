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
