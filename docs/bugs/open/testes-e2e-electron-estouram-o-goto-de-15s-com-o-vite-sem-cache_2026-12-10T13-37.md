# Bug: o E2E `badavatar-prepare-e2e.cjs` falha nesta máquina no `page.goto`, antes do primeiro cenário: o Vite sem cache passa dos 15 s

- **Detectado em:** 2026-12-10 13:37 (verificação do bug
  `badavatar-aviso-de-reparo-chkdsk-promete-corrigir-a-tabela-fat32-num-hd-ntfs_2026-12-01T14-33.md`)
- **Origem:** execução local
- **Classe:** teste instável (falha de ambiente, não de produto)
- **Severidade:** P3 - Baixo. O teste não serve como verificação sem ajuste manual.
- **Complexidade:** baixa
- **Reincidência:** primeira vez registrada

## Sintoma

`env -u ELECTRON_RUN_AS_NODE node tests/electron/badavatar-prepare-e2e.cjs` falhou duas vezes seguidas com:

```
page.goto: Timeout 15000ms exceeded.
  - navigating to "http://127.0.0.1:5173/", waiting until "load"
    at main (tests/electron/badavatar-prepare-e2e.cjs:166:16)
```

Com o `goto` em 180 s, numa cópia temporária do arquivo, os 5 cenários passaram nas duas rodadas, em cerca de 80 s no
total.

## Evidência

- `tests/electron/badavatar-prepare-e2e.cjs`:
  - L38: `cacheDir: path.join(tempDir, "vite-cache")`. O cache fica numa pasta temporária apagada no fim, então toda
    rodada otimiza as dependências do zero.
  - L164: `page.setDefaultTimeout(15_000)`.
  - L166: `await page.goto(url)` herda esses 15 s.
- O mesmo `page.goto(url)` aparece em `browse-errors-smoke.cjs`, `browse-queue-dialog-smoke.cjs`, `browse-sort-smoke.cjs`
  e `home-initial-flow-smoke.cjs`. **Não verificado** se eles têm o mesmo prazo e se falham do mesmo jeito.

## Tarefas propostas

| # | o quê | onde | teste que prova |
|---|---|---|---|
| T1 | Dar ao `goto` um prazo próprio e maior (por exemplo `{ timeout: 180_000 }`), mantendo os 15 s nas outras esperas. Alternativa: cache do Vite numa pasta fixa e ignorada pelo git. | `badavatar-prepare-e2e.cjs` L166 | rodar o E2E sem modificação nesta máquina: 5/5 |
| T2 | Abrir os outros 4 E2E listados e aplicar a mesma correção onde houver o mesmo prazo | `tests/electron/*.cjs` | rodar cada um sem modificação |
