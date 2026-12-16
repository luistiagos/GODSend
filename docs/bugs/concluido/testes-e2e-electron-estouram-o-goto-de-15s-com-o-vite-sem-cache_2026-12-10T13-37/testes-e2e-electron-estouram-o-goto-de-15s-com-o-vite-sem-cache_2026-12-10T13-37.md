---
fecha_por: prova
tasks: [TASK-0007, TASK-0008, TASK-0013, TASK-0014, TASK-0015]
versao_minima: 2.12.151
---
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

## Planejamento (pipeline 20261212-2225, 2026-12-12)

**Veredito:** corrigir — 2 tasks `implementacao`: `goto-badavatar-prepare-e2e` (o arquivo do bug) e
`goto-smokes-vite` (ampliado para incluir os 4 smokes que sobem o Vite do mesmo jeito).
**Complexidade:** baixa — só arquivos de teste, uma opção de timeout por `page.goto`; nenhum código de produto.
**Severidade:** baixo — o produto não muda; o E2E não serve de verificação sem ajuste manual (P3).
**fecha_por:** `prova` — a Aceitação roda os 5 scripts nesta máquina e vê o `goto` passar sem cópia modificada.
**Arquivos a alterar (reserva da onda, por task no plan.json):**
- `src/electron-app/tests/electron/badavatar-prepare-e2e.cjs` — `page.goto(url)` ganha `{ timeout: 180_000 }`
- `src/electron-app/tests/electron/browse-errors-smoke.cjs`, `browse-queue-dialog-smoke.cjs`, `browse-sort-smoke.cjs`,
  `home-initial-flow-smoke.cjs` — idem (ampliação)

### Causa raiz (símbolos abertos)
- `tests/electron/badavatar-prepare-e2e.cjs::main` — L29 `fs.mkdtempSync(os.tmpdir()/xbox360-badavatar-e2e-)`; L35-38
  `createServer({ cacheDir: path.join(tempDir, "vite-cache"), ... })`: o cache de dependências otimizadas do Vite
  nasce vazio em toda rodada (a pasta temporária é apagada no `finally`), então a 1ª requisição do harness
  (`react`, `react-dom/client`, `BadAvatarUsbPage.tsx` + Tailwind/PostCSS) paga a otimização inteira. L164
  `page.setDefaultTimeout(15_000)`; L166 `await page.goto(url)` sem opção herda os 15 s e estoura (waitUntil `load`
  espera os módulos). Em erro: a exceção sobe de `main`, nenhum cenário roda.
- Os 4 smokes têm o MESMO mecanismo, conferido linha a linha (mkdtemp + `cacheDir: path.join(tempDir, "vite-cache")`
  + `setDefaultTimeout(15_000)` + `page.goto(url)` sem opção):
  `browse-errors-smoke.cjs` L51/61/111/113; `browse-queue-dialog-smoke.cjs` L70/79/129/131;
  `browse-sort-smoke.cjs` L61/70/120/122; `home-initial-flow-smoke.cjs` L63/72/122/124.
- Os outros E2E (`backend-lifecycle-and-update-e2e`, `storage-folder-missing-e2e`, `user-friendly-errors-e2e`,
  `security-smoke`, `badavatar-preview-smoke`, `usb-enumeration-smoke`) não sobem Vite (`grep createServer` só acha
  `net`/`http`), então ficam fora.
- Nenhum dos 5 está em script do `package.json` (`grep tests/electron package.json` só acha `test:electron-security`,
  que roda `security-smoke` e `badavatar-preview-smoke`): rodam à mão, como no Sintoma.

### Provas (comando literal -> resultado)
- `grep -n "goto\|setDefaultTimeout\|cacheDir" tests/electron/*.cjs` -> os 5 arquivos com `cacheDir` temporário,
  `setDefaultTimeout(15_000)` e `page.goto(url)` sem opção (linhas acima).
- Do Sintoma (detecção, 2026-12-10): 2/2 rodadas falham com `page.goto: Timeout 15000ms exceeded`; com o `goto` em
  180 s numa cópia, 5/5 cenários nas 2 rodadas, ~80 s no total.

### Hipóteses descartadas
- **Cache do Vite numa pasta fixa ignorada pelo git** (alternativa do doc): a 1ª rodada numa máquina/lane nova
  continua fria e estoura do mesmo jeito; cada lane do pipeline é nova, então o ganho só aparece da 2ª rodada em
  diante. Exigiria ainda uma entrada no `.gitignore`. O prazo próprio no `goto` resolve o caso frio, que é o do bug.
- **Subir o `setDefaultTimeout` para 180 s:** esconderia travamento real nas outras esperas (cliques, `waitForFunction`
  de cada cenário); o doc pede manter os 15 s nelas.
- **`waitForFunction` logo após o `goto` também estourar:** o `load` só dispara depois dos módulos executarem, então
  `window.mount*` já existe quando o `goto` volta; a rodada com 180 s só no `goto` passou 5/5.

### Tarefas
- [ ] `goto-badavatar-prepare-e2e` (implementacao) — `badavatar-prepare-e2e.cjs::main` L166:
  `await page.goto(url, { timeout: 180_000 })` com comentário citando `[[testes-e2e-electron-estouram-o-goto-de-15s-com-o-vite-sem-cache_2026-12-10T13-37]]`
  — prova: `env -u ELECTRON_RUN_AS_NODE node tests/electron/badavatar-prepare-e2e.cjs` sem modificação: exit 0, 5/5.
- [ ] `goto-smokes-vite` (implementacao) — ampliado para incluir os 4 smokes que sobem o Vite com cache temporário:
  a mesma linha em `browse-errors-smoke.cjs`, `browse-queue-dialog-smoke.cjs`, `browse-sort-smoke.cjs`,
  `home-initial-flow-smoke.cjs` — prova: cada um sem modificação, exit 0.

### Plano de teste
- **Offline (sem slot):** `grep -n "page.goto(url" tests/electron/*.cjs` mostra `{ timeout: 180_000 }` nos 5 e o
  `setDefaultTimeout(15_000)` intacto; `node --check` em cada arquivo.
- **T2 reprodução (E2E, no slot):** bug de harness, sem caminho de usuário no app (o produto não muda): a
  "reprodução" é rodar cada script como na detecção, em `src/electron-app` da lane, com o cache do Vite frio
  (o script já usa pasta temporária nova):
  `env -u ELECTRON_RUN_AS_NODE node tests/electron/<arquivo>.cjs`. Sinal do sintoma: `page.goto: Timeout 15000ms
  exceeded` e exit != 0. Correto: exit 0 e os cenários passando.
- **Controle positivo:** na base (`deploy --at-base` -> `cache-<sha12>`), o mesmo comando no
  `badavatar-prepare-e2e.cjs` falha com `Timeout 15000ms exceeded` no `goto` (reproduzido 2/2 na detecção). Os 4
  smokes não foram rodados na base; se passarem lá (máquina quente), registrar como "sem controle positivo" — o fix
  continua válido porque o mecanismo é o mesmo.
- **T3 regressão:** `npm --prefix src/electron-app run test:safety` (linha de base 258 pass / 0 fail) e
  `test:electron-security` (não tocados, devem continuar verdes).

### Sessões seguintes
- dev: effort low, ultrathink não — troca mecânica de uma linha por arquivo.
- teste (Aceitação): roda 5 scripts Electron; classificar timeout de ambiente vs. regressão é simples.

## Roteiro E2E

Bug de harness de teste: nao ha caminho de usuario no app (o produto nao muda), entao a Aceitacao roda os scripts como na deteccao.

**Caminho (T2):** em `src/electron-app` da lane, com o cache do Vite frio (cada script ja cria pasta temporaria nova), rodar um por vez:

```
env -u ELECTRON_RUN_AS_NODE node tests/electron/badavatar-prepare-e2e.cjs
env -u ELECTRON_RUN_AS_NODE node tests/electron/browse-errors-smoke.cjs
env -u ELECTRON_RUN_AS_NODE node tests/electron/browse-queue-dialog-smoke.cjs
env -u ELECTRON_RUN_AS_NODE node tests/electron/browse-sort-smoke.cjs
env -u ELECTRON_RUN_AS_NODE node tests/electron/home-initial-flow-smoke.cjs
```

(no PowerShell: `Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue` antes). Requer `npm run tsc` ja feito na lane (os scripts carregam `preload.js` e `ipc/*.js` compilados).

**Sinal do sintoma / controle positivo:** na base (`deploy --at-base` -> `cache-<sha12>`), o `badavatar-prepare-e2e.cjs` sai != 0 com `page.goto: Timeout 15000ms exceeded ... navigating to "http://127.0.0.1:<porta>/"` (2/2 na deteccao). Os 4 smokes nao foram rodados na base na deteccao: se passarem la, registrar "sem controle positivo" para eles (mesmo mecanismo, conferido no codigo).

**Correto com o fix:** os 5 saem com exit 0, sem a mensagem de timeout do goto; o badavatar-prepare roda os 5 cenarios.

**Regressao direcionada (T3):** `npm --prefix src/electron-app run test:safety` sem `fail` novo (base 258 pass / 0 fail); `grep -n setDefaultTimeout(15_000)` nos 5 arquivos continua presente (as outras esperas nao foram afrouxadas).

### Revisão do Roteiro (dev TASK-0014, 2026-12-12): gatilho reproduzível

A Aceitação TASK-0013 reprovou porque o controle positivo dependia da carga da máquina: com ela ociosa, o `goto` da base
passa dos 15 s sem estourar. **Esta revisão vale no lugar do controle positivo e do critério "os 5 com exit 0" acima.**

- **Gatilho:** `src/electron-app/tests/electron/goto-lento.cjs`, um preload `node -r` que atrasa em 20 s o `GET /` do servidor
  HTTP do processo de teste, o Vite do harness. Imita o Vite frio numa máquina carregada sem mudar nenhum script, então
  vale igual na base e na lane. Cada atraso escreve `[goto-lento] GET / atrasado 20000 ms` no log, que prova que o
  gatilho estava ativo.
- **Controle positivo** (em `cache-<sha12>\src\electron-app` do `deploy --at-base`), um por vez:
  `env -u ELECTRON_RUN_AS_NODE node -r <lane>/src/electron-app/tests/electron/goto-lento.cjs tests/electron/<script>.cjs`.
  Esperado: os 5 saem != 0 com `page.goto: Timeout 15000ms exceeded ... navigating to "http://127.0.0.1:<porta>/"`.
  Medido pelo dev em 2026-12-12: 5/5, entre 39 e 45 s cada.
- **T2 com o fix:** o mesmo comando em `src/electron-app` da lane. Esperado: o `goto` passa nos 5 e nenhum log tem
  `page.goto: Timeout`. Quatro saem com exit 0: o badavatar-prepare roda os 5 cenários, e os browse-* passam todos os seus
  `PASS`. O `home-initial-flow-smoke` sai com 1: o cenário 1 dá `PASS` e o 2 falha em `locator.waitFor` no heading
  `Pendrive com o desbloqueio BadAvatar detectado!`. Essa falha é a do achado
  `electron-smoke-home-initial-flow-falha-no-cenario-do-pendrive-preparado_2026-12-12T23-10`, igual com e sem o gatilho e
  na base, e não é desta demanda. Medido pelo dev: exatamente isso, com o badavatar em 86 s.
- **A rodada sem `-r`** continua como regressão: nenhum `page.goto: Timeout`.

## Concluída pela prova em 2026-12-16

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.151 (tag `publicado/2.12.151`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Sem `casador`: nada a reabre sozinha; um erro novo vira bug novo na triagem.
