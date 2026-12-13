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
