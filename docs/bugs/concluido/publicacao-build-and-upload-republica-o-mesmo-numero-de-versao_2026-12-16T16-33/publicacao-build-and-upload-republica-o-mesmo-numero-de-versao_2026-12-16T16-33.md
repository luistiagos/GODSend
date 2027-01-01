---
fecha_por: dono
versao_minima: 2.12.152
movido_por: agente - 2026-12-31 - "T1 (39ef2e78) e T2 (publicado/2.12.152 a 2.12.171) concluidas"
---
# Bug: `build-and-upload.ps1` publica de novo com o mesmo número de versão, e quem já tem esse número não recebe a atualização

- **Detectado em:** 2026-12-16 16:33 (relato do dono + `version.json` público)
- **Severidade:** P1. As correções publicadas não chegam a quem já está no número repetido, sem nenhum aviso.
- **Complexidade:** média (script de publicação)
- **Componente:** `build-and-upload.ps1`

## Status

- **T1 feita em 2026-12-16 (`39ef2e78`):** `build-and-upload.ps1::Resolve-PublishVersion`/`Set-ProjectVersion`. Testes: `publishVersionBump.test.cjs` (4/4) e `publishContract.test.cjs`.
- **T2 concluída em campo:** a publicação da `2.12.152` (`8ece42e0`, tag `publicado/2.12.152`) e as 11 versões seguintes até `publicado/2.12.171` rodaram com o fluxo novo sem repetir versão já publicada.

## Sintoma

A 2.12.151 saiu em 2026-12-14 23:13 (-03) e outro build, com correções novas, saiu em 2026-12-16 16:33 com o mesmo número.

## Análise

- `curl https://versions.digitalstoregames.com/XBOX360Companion/version.json`: antes, 2.12.151, `releaseDate` 2026-12-14,
  `size` 589619447; depois, 2.12.151, `releaseDate` 2026-12-16, `size` 589636477. Binários diferentes, mesmo número.
- `git merge-base --is-ancestor <sha> b63e0bcb` (commit que subiu para 2.12.151): `6177dba` (problema #58) e `ec6824e`
  (problema #70) estão **fora** dele e dentro do `HEAD` do dia 16/12.
- `build-and-upload.ps1`: `$VERSION` é só lido do `package.json`. Nada incrementa nem compara com o publicado.
  `Get-PublishedManifest` (em erro, avisa e devolve `$null`) só era chamado no PASSO 4, para mesclar e conferir.
- `src/electron-app/services/autoUpdateService.ts::isNewerVersion`: devolve `false` para versões iguais. O `sha256` não
  entra na decisão, então o app não oferece o build novo.
- Os quatro lugares da versão (`package.json`, `src/electron-app/package.json`, `src/server/main.go::appVersion`,
  `aurora-scripts/main.lua::scriptVersion`) estão em 2.12.151, com uma ocorrência cada, UTF-8 sem BOM e LF.

**Causa raiz:** o número só subia à mão, nos commits de correção. As correções do pipeline de 2026-12-15 não subiram a
versão, e o script não percebeu.

## Hipóteses descartadas

- **Cache de borda mostrando o manifesto antigo:** `size` e `releaseDate` são os novos.
- **Somar 1 em toda execução, sem olhar o publicado:** uma publicação que falha no meio pularia um número a cada nova
  tentativa, e o número já subido pelo commit da correção (o que o CHANGELOG cita) nunca sairia.

## O que fazer

- T1 — `build-and-upload.ps1`: antes do build, se a versão local não for maior que a publicada nas arquiteturas pedidas,
  subir o patch acima da maior e gravar nos quatro lugares. `-SkipBuild` nesse caso recusa (o `.exe` já tem o número
  dentro). Sem ler o `version.json`, recusa. `-DryRun` só mostra. `-SkipR2` não anuncia, então não sobe.
  Teste: `src/electron-app/tests/unit/publishVersionBump.test.cjs`.
- T2 — publicar a 2.12.152 (dono).

Commit da versão e tag `publicado/<versão>`: no mesmo script, com a análise em
(`docs/backlog/build-and-upload-cumpre-o-contrato-de-publicacao_2026-12-10.md`).
