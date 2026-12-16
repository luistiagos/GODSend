---
tipo: implementacao
demandas: [electron-smoke-home-initial-flow-falha-no-cenario-do-pendrive-preparado_2026-12-12T23-10]
depende_de: []
integrado_em: 6c6e5a8c937fc3a00a2c2a99c31491eabb13458a
---
# Smoke da Home passa pela escolha de console nos cenários 2 e 3

## Objetivo

Atualizar `src/electron-app/tests/electron/home-initial-flow-smoke.cjs` ao fluxo atual da Home (commit `044ff66f`,
2026-11-26): "Preparar Pendrive / HD" agora leva a `console-choice` ("Qual é o seu videogame Xbox?") antes da
detecção do pendrive. O app NÃO muda; só o smoke. Causa raiz e símbolos abertos: seção "Planejamento" do doc do bug.

## O que mudar (`tests/electron/home-initial-flow-smoke.cjs::main`)

Textos atuais (conferir no `renderer/components/HomePage.tsx` antes de escrever):
- `console-choice` (L702-L819): `<h2>` "Qual é o seu videogame Xbox?"; botões "Voltar" e
  "Se quer para Xbox 360 — clique aqui" (use regex `/Se quer para Xbox 360/i`; o nome acessível do botão inclui o
  `alt` da imagem e os parágrafos).
- `prepared-detected` (L926-L1000): `<h1>` "Pendrive com o desbloqueio BadAvatar detectado!"; volta =
  "Voltar para a escolha de console" (→ `console-choice`).
- `unlock` (L1001-L1035): `<h1>` "Modo de Instalação (Xbox 360)"; "Voltar" → `console-choice` quando o estado é
  `sem-preparo`.

1. Cenário 2 (L145-L150): `prepareBtn.click()` → esperar o heading "Qual é o seu videogame Xbox?" → clicar
   "Se quer para Xbox 360" → esperar "Pendrive com o desbloqueio BadAvatar detectado!" → clicar
   "Voltar para a escolha de console" → esperar "Qual é o seu videogame Xbox?" → clicar "Voltar" (exact) → esperar
   `welcomeHeading`. Ajustar a mensagem `PASS` se precisar.
2. Cenário 3 (L152-L159): depois de "Preparar Pendrive / HD", o mesmo passo de console (Xbox 360) → esperar
   "Modo de Instalação (Xbox 360)" (exact) → "Voltar" (exact) → esperar "Qual é o seu videogame Xbox?" → "Voltar"
   → `welcomeHeading`.
3. Comentário do topo (L7-L11): descrever o passo de escolha do console.
4. Comentário no código citando `[[electron-smoke-home-initial-flow-falha-no-cenario-do-pendrive-preparado_2026-12-12T23-10]]`.
5. `CHANGELOG.md`, `## [Unreleased]` → `### Fixed`: uma linha (smoke da Home desatualizado desde a escolha de
   console; `tests/electron/home-initial-flow-smoke.cjs`; link do doc). Não subir versão.

Não mexer no cenário 1 (passa), no harness/Vite nem no prazo do `goto`.

## Teste que prova

`cd src/electron-app && env -u ELECTRON_RUN_AS_NODE node tests/electron/home-initial-flow-smoke.cjs` → exit 0 com as
três linhas `PASS` e sem erro de página (`pageErrors` vazio). Headless, perfil temporário, API mockada: não precisa do
slot nem do backend.

## Plano de teste da task

- Antes do fix (controle): o comando acima sai 1 com `TimeoutError` no título do `prepared-detected`.
- Depois: exit 0, 3 `PASS`.
- Sanidade: `npm --prefix src/electron-app run test:safety` sem `fail` novo.

## Validacao

- `cd src/electron-app && env -u ELECTRON_RUN_AS_NODE node tests/electron/home-initial-flow-smoke.cjs` → exit 0, 3 linhas `PASS` (cenarios 2 e 3 agora passam por "Qual é o seu videogame Xbox?" → "Se quer para Xbox 360"), `pageErrors` vazio.
- `npm --prefix src/electron-app run test:safety` → 552 testes, 551 pass, 1 fail: `verify-go-binaries expand('windows-all') expands to all present windows targets`. Nao e desta task (o diff so toca o smoke e o CHANGELOG): o teste depende dos binarios Go presentes em `bin/`, que a lane nao tem antes do build do helper.

## Estado

- Feito: smoke atualizado e CHANGELOG (commit a71d6eda); validacao acima.
- Proximo passo: `entregar --bug TASK-0019`.
