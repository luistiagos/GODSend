---
resultado: passou
base: 644c3963cf00f1485f6a227f97036dbc4783e98c
---
# Aceitacao de renderer-cor-destructive-nao-existe-no-tailwind-erros-e-avisos-saem-sem_2026-12-10T15-07

Lote 1 (modo lote), execucao 20261211-1319. Tasks integradas: TASK-0001 (f511047cc7, `destructive`) e TASK-0002
(cd03f92f85, `card`/`popover`). Evidencia: `C:\projects\.pg-xbox360\evidencia\20261211-1406-aceitacao-cor-destructive\`.

## Como o app rodou

- `deploy --at-base` do helper -> saida 2 ("este projeto nao tem `deploy`": o manual manda rodar da worktree). Por isso o
  controle positivo foi feito no **app real da lane** (Playwright `_electron.launch` sobre `src/electron-app`, backend
  `C:\projects\.pg-xbox360\lanes\wt-2\dist\godsend-windows-x64.exe`, PID 50104) trocando, na janela aberta, a folha
  `renderer-dist/assets/index-D0O6kZ2u.css` do lote pela folha da base (`git show 4b0b931:src/electron-app/renderer-dist/assets/index-DstcGREg.css`,
  copia em `base-index-DstcGREg.css`), injetada inline (a CSP permite `'unsafe-inline'`). O defeito e o fix vivem so no
  CSS gerado (o diff base -> lote, fora de `docs/`, nao toca componente que use estas classes), entao o mesmo DOM com as
  duas folhas e o controle positivo exato. Scripts: `aceitacao.cjs` / `aceitacao2.cjs` (no scratchpad da sessao; a saida
  completa esta em `resultado.json` e `resultado-incompleto.json`).

## 1. Sonda de estilo calculado (roteiro passo 1) — `resultado.json`

| Classe | Base 4b0b931 (controle positivo) | Lote 644c396 |
|---|---|---|
| `text-destructive` (color) | `rgb(255, 255, 255)` herdado | `rgb(239, 68, 68)` |
| `bg-destructive/20` | `rgba(0, 0, 0, 0)` | `rgba(239, 68, 68, 0.2)` |
| `bg-destructive/10` + `border-destructive/40` | `rgba(0, 0, 0, 0)` / borda `rgb(229, 231, 235)` | `rgba(239, 68, 68, 0.1)` / `rgba(239, 68, 68, 0.4)` |
| `bg-popover` | `rgba(0, 0, 0, 0)` | `rgb(39, 39, 43)` |
| `bg-card` / `bg-card/60` | `rgba(0, 0, 0, 0)` / `rgba(0, 0, 0, 0)` | `rgb(39, 39, 43)` / `rgba(39, 39, 43, 0.6)` |
| `accent-destructive` (accentColor) | `auto` | `rgb(239, 68, 68)` |

Controle positivo reproduziu o sintoma (exatamente os valores previstos no roteiro); com o lote, todos corretos.

## 2. Menu "Ordenar por" da Biblioteca (roteiro passo 2)

Indisponivel nesta maquina: o botao "Biblioteca Xbox" so existe com `libraryAvailable || libraryLoading`
(`MainNav.tsx:199`), isto e, com console conectado; nao ha console de teste. Conforme o roteiro, `popover`/`card` ficam
provados pela sonda do passo 1 (que passou).

## 3. Aviso vermelho real (roteiro passo 3a) — `lote-incompleto.png`, `base-incompleto.png`, `resultado-incompleto.json`

Catalogo Online -> Xbox 360 -> filtro "Alien" -> "Alien Isolation" -> lista de versoes. A rota `/browse/releases` do
backend da lane devolveu 93 lancamentos com `missing_discs`; "Alien - Isolation (USA) (En,Fr,De,Es,It,Pt,Pl,Ru)" mostra o
selo "Incompleto — falta o disco 1" (`BrowsePage.tsx:1252-1254`, `text-destructive`).
- Lote: `color` = `rgb(239, 68, 68)`; no print o selo e o icone saem vermelhos.
- Base (mesmo DOM, folha da base): `color` = `rgba(255, 255, 255, 0.9)` (herdado de `text-foreground/90`); no print o
  selo sai branco, igual ao titulo — o sintoma do doc.
Sinal do sintoma AUSENTE no lote e comportamento correto PRESENTE.

## 4. Regressao direcionada (roteiro passo 4)

- Home: retrato de `color`/`backgroundColor`/`borderTopColor`/`accentColor` dos 124 elementos com a folha da base e com a do
  lote -> **0 diferencas** (`home-diff.json`); `base-home.png` e `lote-home.png` identicos byte a byte.
- Configuracoes: `base-Configura_es.png` e `lote-Configura_es.png` identicos byte a byte. Catalogo: prints equivalentes
  (diferem so pelas capas, que carregam de forma assincrona).
- `npm --prefix src/electron-app run test:safety` -> rc 0, tests 550 / pass 550 / fail 0 (`test-safety.log`).
- `go test -count=1 ./...` em `src/server`: 1a rodada (com o app da lane aberto ao mesmo tempo) FAIL em
  `godsend/services/pipeline` (nome do teste perdido no corte da saida); repeticao do pacote -> `ok`; suite inteira de
  novo, sem o app aberto -> rc 0, 12/12 pacotes `ok` (`go-test-2.log`). O lote nao muda nada em `src/server`
  (`git diff --stat 4b0b931 644c396`), entao a falha da 1a rodada nao e desta demanda (ver Observacoes da task).
- Logs do app dev (`%APPDATA%\xbox-360-companion-electron\logs\godsend-server-2026-12-11.log`, 17:07-17:12Z): nenhum erro
  novo atribuivel ao fix. Presentes: (a) CSP bloqueando o `@import` das Google Fonts — igual na base, registrado como
  achado `renderer-csp-bloqueia-google-fonts-e-loga-erro-a-cada-abertura`; (b) `window.godsendApi.getAppVersion is not a
  function` so nas cargas de 17:07, porque o `preload.js` compilado da lane (13:37) era anterior ao `preload.ts` da TASK-0003
  (13:46); depois do `tsc` do `test:safety` o erro sumiu nas cargas de 17:11. E ambiente desta etapa, de outra demanda.
- `config.json` do userData dev copiado antes (`config.json.bak`) e devolvido no fim (so `lastUpdateCheck` tinha mudado).
