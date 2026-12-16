---
tipo: implementacao
demandas: [renderer-configuracoes-mostra-versao-instalada-fixa-v2-12-39_2026-12-10T15-07]
depende_de: []
integrado_em: e3f594544d676a722973534a10051c428760c70f
---
# Tirar o fallback fixo "2.12.39" do autoUpdateService

## Objetivo

Ampliação do bug da versão fixa nas Configurações: o mesmo número parado em 2.12.39 aparece como fallback no
processo principal. `app.getVersion()` devolve o `version` do `package.json` do app e nunca vem vazio; o fallback só
serve para, um dia, reportar uma versão falsa (no `User-Agent` e no `currentVersion` que volta ao renderer).
Doc do bug: a demanda (seção "Planejamento").

## O que mudar

`src/electron-app/services/autoUpdateService.ts`:
- `fetchJson` (`:131`): `User-Agent: Xbox360Companion/${app.getVersion()}`;
- `checkForUpdates` (`:174`): `const currentVersion = app.getVersion();`;
- download (`:337`): `User-Agent` igual ao primeiro.

Nada mais muda (`isNewerVersion`, manifesto, troca do `.exe` intocados). `CHANGELOG.md` `[Unreleased]` → `### Fixed`
na mesma entrada do bug (sem bump de versão).

## Teste que prova

- `grep -c "2\.12\.39" src/electron-app/services/autoUpdateService.ts` → 0.
- `node --test src/electron-app/tests/unit/autoUpdate.test.cjs` verde (semver, manifesto, marcador pendente,
  script de troca: nada depende do fallback).

## Plano de teste da task (modo lote: o dev valida)

- Os dois itens acima; `node --test src/electron-app/tests/unit/*.test.cjs` sem fail novo; build do helper verde.
- Na Aceitação: "Verificar atualizações" nas Configurações continua respondendo (mensagem com a versão real ou erro
  de rede em português), sem regressão no modal de atualização.

## Estado

- Feito: `autoUpdateService.ts` `fetchJson`/`checkForUpdates`/download usam só `app.getVersion()`; CHANGELOG `[Unreleased]` → Fixed.
- Próximo: `entregar --bug TASK-0004` (build + testes do projeto).

## Validacao

- `grep -c "2\.12\.39" src/electron-app/services/autoUpdateService.ts` → `0`.
- `node --test src/electron-app/tests/unit/autoUpdate.test.cjs` na lane sem build → falha `Cannot find module '../../services/autoUpdateService.js'` (o teste carrega o JS compilado; a lane não tem `tsc` rodado). Idem a bateria `*.test.cjs`: 12 pass / 110 fail, todos por módulo compilado ausente, não pelo fix.
- `pipeline.py build --bug TASK-0004` → `ERRO: bug desconhecido no ledger: TASK-0004` (no modo lote o build é o do `entregar`). Build + testes do projeto ficam provados pelo `entregar`.
