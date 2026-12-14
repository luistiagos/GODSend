---
resultado: passou
base: 06e6c4f40ce556ec856bbdb9c825a3b04c064a1d
---
# Aceitacao de electron-smoke-home-initial-flow-falha-no-cenario-do-pendrive-preparado_2026-12-12T23-10

Lote 1 de Aceitacao (execucao 20261214-1244). Task integrada: TASK-0019 (fix `9bf051a1`, validacao `6c6e5a8c93`),
ancestral da base testada `06e6c4f4`. O HEAD da lane (`9cb4cb5d`) difere da base so em `docs/`
(`git diff --stat 06e6c4f4 HEAD`: 5 arquivos, todos em `docs/bugs/`).

Evidencia: `C:\projects\.pg-xbox360\evidencia\20261214-aceitacao-TASK-0027\`.

## 1. Controle positivo (base da execucao, `deploy --at-base`)

`deploy --at-base --bug TASK-0027` -> base `3f8c9e0e12` compilada em `C:\projects\.pg-xbox360\lanes\cache-3f8c9e0e1275`
(`git -C <cache> rev-parse HEAD` = `3f8c9e0e12751b72256cf363c4ac6884249b7178`; o smoke dali nao tem o passo
"Qual é o seu videogame Xbox?").

`cd <cache>/src/electron-app && env -u ELECTRON_RUN_AS_NODE node tests/electron/home-initial-flow-smoke.cjs` ->
**exit 1**: `PASS: initial choice displays both flows...` e depois `TimeoutError` em `locator.waitFor` esperando o
heading `Pendrive com o desbloqueio BadAvatar detectado!` (L147). O sintoma da demanda reproduziu.
Log: `base-home-initial-flow-smoke.log`.

## 2. Ramo principal (lane wt-2)

O mesmo comando em `lanes\wt-2\src\electron-app` -> **exit 0**, com as tres linhas `PASS`:

```
PASS: initial choice displays both flows and Catálogo de Jogos opens catalog directly
PASS: Preparar Pendrive / HD asks the console, enters prepared flow and returns cleanly
PASS: Preparar Pendrive / HD without USB asks the console, enters unlock flow and allows going back
```

Sinal do sintoma (`TimeoutError` no `prepared-detected`) ausente; os cenarios 2 e 3 passam pela escolha de console.
Log: `lane-home-initial-flow-smoke.log`.

## 3. Complemento (opcional): nao rodado

Nao abri o `npm start` da lane. O smoke monta o componente real `renderer/components/HomePage.tsx` da lane
(`import HomePage from "/renderer/components/HomePage.tsx"`, servido pelo Vite) e passa por "Qual é o seu
videogame Xbox?" depois de clicar em "Preparar Pendrive / HD". Isso ja mostra que ele descreve a Home real. A demanda
nao tem caminho de usuario: o app nao mudou.

## 4. Regressao

`npm --prefix src/electron-app run test:safety` na lane -> exit 0, **557 tests, 557 pass, 0 fail**. A falha de
`verify-go-binaries` que o dev viu, por falta de binarios em `bin/`, nao apareceu aqui.
Log: `lane-test-safety.log`.

O smoke e headless e usa perfil temporario e API mockada: nao tocou o `config.json` do `userData`, o backend nem a
porta. Nenhum processo `electron`/`godsend` ficou aberto depois dos dois runs.
