---
casador: {texto: "Riddick - Assault on Dark Athena", componente: "xbox-360-companion/pipeline"}
movido_por: agente - 2026-12-30 - "publicado/2.12.168 contem a correcao (7d17a08d); movido com a autorizacao do dono"
versao_minima: 2.12.168
---

# Bug: "Riddick - Assault on Dark Athena" do catálogo está incompleto na fonte e nunca instala

- **Detectado em:** 2026-12-23 13:36 (UTC-3) (telemetria de produção)
- **Origem:** `xbox-360-companion/pipeline`, catálogo do Hugging Face
- **Errors (serviço):** 15170, 16943, 17378 (3 ocorrências)
- **Classe:** falha funcional (acervo)
- **Severidade:** P3 - Baixo. Um título, com alternativa no catálogo.
- **Complexidade:** baixa (trocar ou bloquear uma entrada).
- **Versões:** 2.12.134, 2.12.150 e 2.12.155.
- **Reincidência:** mesma mensagem de [[catalogo-homebrew-emuladores-e-patches-xbox360-rgh-nunca-instalam-no_2026-11-06T16-40]],
  causa diferente: lá o pacote não é um jogo; aqui o jogo está cortado.

## Sintoma

```
Download falhou em todas as fontes para Riddick - Assault on Dark Athena ( XBOX 360 RGH _ XPLOIT ) (xbox360):
huggingface: No default.xex, .iso, GOD, or Content package found in HuggingFace archive
```

## Causa raiz

A mensagem do app está certa. O índice do zip publicado (4,46 GiB, lido por HTTP Range em 2026-12-23) tem 35 entradas:
5 pastas e 30 arquivos, de `Data0013` a `Data0042`, em `Content/0000000000000000/494707EE/00007000/6A242E391341CE1AA669.data/`.
Faltam `Data0000` a `Data0012` e o arquivo de cabeçalho `6A242E391341CE1AA669`. Sem eles o pacote GOD não abre.

O catálogo tem outra entrada do mesmo jogo, "Chronicles of Riddick Assault on Dark Athena"
(`mx360gcxpt1-x360-ztm`, 6,18 GiB). O conteúdo dela **não foi verificado**.

## Como reproduzir

Enfileirar o título no app. Para conferir só o índice: abrir o zip remoto com `zipfile` sobre leitura por Range.

## Próximos passos

- Subir um pacote completo no lugar, ou bloquear a entrada no catálogo e deixar a do ZTM.
- Conferir a entrada do ZTM antes de indicá-la.
- Fora deste bug: passar a skill `auditar-payloads-xbox360` no acervo atrás de outros GOD sem cabeçalho.

## Critérios para fechar

- [x] O título instala, ou não é mais oferecido

## Correção (2026-12-24, v2.12.167)

### Verificação das fontes

1. **Fonte quebrada reconfirmada via HTTP Range (`luisluis123/xboxrghgames`):**
   - `Riddick - Assault on Dark Athena ( XBOX 360 RGH _ XPLOIT ).zip` (`4.787.694.163 bytes` / `4,46 GiB`): 35 entradas no Diretório Central — apenas 5 pastas e 30 chunks `Data0013`–`Data0042` sob `Content/0000000000000000/494707EE/00007000/6A242E391341CE1AA669.data/`. Faltam o cabeçalho `6A242E391341CE1AA669` e `Data0000`–`Data0012` (~2,06 GiB faltando).
2. **Alternativa ZTM verificada antes de ser mantida (`mx360gcxpt1-x360-ztm`):**
   - `Chronicles.of.Riddick.Assault.On.Dark.Athena.USA.X360-ZTM.rar` (`6.637.596.750 bytes` / `6,18 GiB`, RAR4, autenticada no Internet Archive): inspecionada via listagem autenticada do Internet Archive — contém **720 arquivos** (`7.189.197.220 bytes` / `6,70 GiB` descompactados), `Chronicles.of.Riddick.Assault.On.Dark.Athena.USA.X360-ZTM/default.xex` (`12.726.272 bytes`), `nxeart` (`1.081.344 bytes`), `Content/` (com `AODAEndCredits.xcr`, `EFBBEndCredits.xcr`, texturas, diálogos, vídeos, mapas), `ExtraContent/` e `System/Xenon/`. Maior arquivo interno: `AllTextures.000.xtc.xt0` (`530,4 MiB`), **0 arquivos `>= 4 GiB`** (100% compatível com pendrives FAT32 e FTP para Hdd1).

### Alterações implementadas

- **Bloqueio no backend Go (`src/server/services/cache/huggingface.go`, `src/server/services/pipeline/huggingface.go`):**
  - Adicionado `"riddick - assault on dark athena ( xbox 360 rgh _ xploit ).zip": true` em `knownBadHuggingFaceFiles` (rejeitado no `Build`, na sanitização de caches já salvos em disco `sanitizeHuggingFaceCache` e antes do download em `ProcessHuggingFaceGameWithErr`).
  - Adicionado `findOrphanGODDataDir` em `pipeline/huggingface.go` para que qualquer pacote GOD futuro sem arquivo de cabeçalho falhe com diagnóstico explícito (`pacote HuggingFace corrompido ou incompleto: pasta GOD (<dir>) sem arquivo de cabecalho`) traduzido para português leigo em `user_error.go`.
- **Saneamento dos catálogos empacotados (5 arquivos):**
  - Removida a entrada quebrada de `cache/hf_xbox360.json`, `cache/hf_.json`, `cache/hf_games.json`, `src/server/cache/hf_xbox360.json` (`1824 -> 1823` jogos/entradas cada, mantendo `Chronicles of Riddick Assault On Dark Athena` do ZTM) e `cache/custom_covers.json` (`362 -> 361`).
- **Saneamento do banco `romsrepository` (`emuladores$Roms`, `console_id = 43321854`):**
  - Pré-checagem: `total = 1914`, `ROM_EQUIVALENCE` = `0` refs para `source_rom_id = 442081`, `INFO 453806` com `1` ref exclusiva.
  - Removidos por PK exata: `ROM rom_id = 442081` (`rows_affected = 1`) e `INFO info_id = 453806` órfão (`rows_affected = 1`).
  - Pós-checagem: `total = 1913`, `orphan_info = 0`, API viva `GET /api/rom/list?system=xbox360rgh&source_id=1` retorna `1913` itens e apenas a release completa ZTM para Riddick.
  - **Nota operacional:** o arquivo `.zip` truncado ainda existe no dataset Hugging Face `luisluis123/xboxrghgames`; se `feed_romsrepository_xbox360rgh.py` rodar novamente sem removê-lo do dataset, o banco precisaria da mesma exclusão (o app já continuará bloqueando via `knownBadHuggingFaceFiles`).
- **Correção da skill `auditar-payloads-xbox360` (`.claude/skills/auditar-payloads-xbox360/scripts/auditar_payloads.py`):**
  - `classify_zip_entries` antes marcava qualquer caminho com `/00007000/` como `OK_GOD` (dando falso positivo no Riddick). Agora exige arquivo de cabeçalho `00007000/<MediaID>` **e** `Data0000` dentro de `00007000/<MediaID>.data/`, classificando GOD sem cabeçalho ou sem `Data0000` como `BROKEN_INCOMPLETE_GOD`.

### Verificação (`v2.12.167`)

- `python -m unittest discover -s .claude/skills/auditar-payloads-xbox360/tests -v` (**12/12** PASS) + auditoria ao vivo da URL do Riddick via HTTP Range (`5,4 KiB`): `BROKEN_INCOMPLETE_GOD` (`GOD 494707EE/6A242E391341CE1AA669 missing header file (starts at data0013)`).
- Novos testes Go em `src/server/services/cache/refresh_safety_test.go` (`TestSanitizeAndBuildRejectIncompleteRiddickGODAndKeepZTM`), `src/server/services/cache/shipped_cache_seed_test.go` (`TestShippedHuggingFaceCachesCarryNoKnownBadRowsAndKeepCompleteRiddick`) e `src/server/services/pipeline/huggingface_e2e_test.go` (`TestHuggingFaceE2E_BlockedIncompleteRiddickGODURL`, `TestHuggingFaceE2E_IncompleteHeaderlessGODPackage`): **PASS**.
- `go -C src/server vet ./...`, `go -C src/server test -count=1 ./...` e `npm run build:server` (`windows/amd64` + `windows/386`): **PASS**.
