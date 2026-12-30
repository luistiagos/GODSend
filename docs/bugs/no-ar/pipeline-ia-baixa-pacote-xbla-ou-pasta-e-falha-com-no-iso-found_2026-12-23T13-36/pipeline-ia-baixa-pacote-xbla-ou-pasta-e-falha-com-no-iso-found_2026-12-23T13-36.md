---
casador: {texto: "Extract failed: no .iso found in archive", componente: "xbox-360-companion/pipeline"}
movido_por: agente - 2026-12-30 - "publicado/2.12.168 contem a correcao (7d17a08d); movido com a autorizacao do dono"
versao_minima: 2.12.168
---

# Bug: o Internet Archive entrega um pacote XBLA ou uma pasta de jogo, o app só procura ISO e falha com "no .iso found in archive"

- **Detectado em:** 2026-12-23 13:36 (UTC-3) (telemetria de produção)
- **Origem:** `xbox-360-companion/pipeline` (`ia.go::FindEntry`, `pipeline.go::ProcessGameWithErr`, `iso2god.go::ExtractISOWithContext`)
- **Errors (serviço):** 15863, 16209, 16478, 16526, 16755, 17500, 17563, 17719, 17815 (9 ocorrências)
- **Classe:** falha funcional
- **Severidade:** P2 - Médio. O jogo é oferecido, baixa inteiro e nunca instala por essa fonte.
- **Complexidade:** média (lógica no serviço de busca e/ou no pipeline Go).
- **Versões:** 2.12.143 a 2.12.158. As funções citadas continuam iguais na árvore atual.
- **Reincidência:** primeira vez como causa própria.

## Sintoma

7 dos 9 são "Minecraft - Xbox 360 Edition (World)"; os outros são "Max Payne 3" (16755) e "DiRT 3" (17719).

Log do cliente (anexo do 16530, erro de outra família da mesma sessão):

```
IA Download: Minecraft - Xbox 360 Edition (World) → Minecraft - Xbox 360 Edition (World) (XBLA).zip
EXTRACT END [Minecraft - Xbox 360 Edition (World)] (extract-iso): interrompido em 5ms (no .iso found in archive)
```

Anexo do 16803: `IA Download: Max Payne 3 → Max_Payne_3.rar`, e a extração para em 1 ms pelo mesmo motivo.

## Causa raiz

1. `src/server/services/cache/ia.go::FindEntry` recebe `platform`, mas só a usa na busca ao vivo (`LiveSearchIA`). O
   índice em memória (`GameEntryMap`) junta todas as plataformas, e nem o acerto exato nem o aproximado
   (`titleMatchScore`) filtram pela coleção. Um pedido `xbox360` pode receber um arquivo da coleção digital (XBLA) ou da
   coleção de jogos em pasta.
2. `services/pipeline/fallback.go` escolhe a rota pela plataforma **do pedido**, então chama `ProcessGameWithErr`, e não
   `ProcessDigitalWithErr`. O caso `minerva` da mesma função já corrige isso com `effPlatform = entry.Platform`; o `ia` não.
3. Com tipo de instalação diferente de `xex`, `ProcessGameWithErr` extrai só `.iso`
   (`utils/iso2god.go::ExtractISOWithContext`) e devolve `no .iso found in archive`.

Medido com o `titleMatchScore` do repositório contra `cache/digital.json` (14.364 entradas): "Minecraft - Xbox 360 Edition
(World)" casa com a entrada `(XBLA)` de `microsoft_xbox360_digital_part5`, pontuação 1003. "LIMBO", "Braid" e
"MEGA MAN 9" também casam com entradas XBLA: correm o mesmo risco.

**Não verificado:** qual arquivo foi servido no caso do DiRT 3 (17719). O erro veio sem log anexo; no `digital.json` o
título não casa com nada.

## Como reproduzir

`POST /trigger` de "Minecraft - Xbox 360 Edition (World)" com `platform=xbox360`, tipo GOD e `priority=ia`. Não executado
nesta triagem.

## Próximos passos

- `IAGameEntry` só tem `CollectionID` e `FileName`: derivar a plataforma da coleção e preferir, em `FindEntry`, a
  entrada da plataforma pedida.
- Se só houver entrada digital, seguir por `ProcessDigitalWithErr`, como o `minerva` já faz.
- Para pasta de jogo (Max Payne 3), tratar como XEX quando houver `default.xex` no pacote.
- Testes: `FindEntry` com o mesmo título em duas plataformas; pedido `xbox360` que só existe como XBLA.

## Critérios para fechar

- [x] Teste automatizado dos dois casos
- [x] "Minecraft - Xbox 360 Edition (World)" instala pelo caminho do Internet Archive

## Correção (2026-12-24, v2.12.167)

### Achados complementares na investigação

- O exame de `cache/dlc.json` esclareceu os dois casos restantes da telemetria: tanto `Max_Payne_3.rar` (`XBOX_360_DLC_2`, erro `16755`) quanto `DiRT_3.rar` (`XBOX_360_DLC_1`, erro `17719`) eram **pacotes de DLC sem tag `(DLC)` no nome** (há 751 entradas assim em `cache/dlc.json`). Como `GameEntryMap` misturava todas as plataformas do Internet Archive no mesmo mapa plano (com 3.968 colisões de chave exata entre `xbox360`/`xbox` e `xbla`/`dlc`), um pedido `xbox360` podia casar com DLCs ou ISOs de Xbox Original.
- Em `cache/digital.json` (14.364 entradas), 10.950 são `(Addon)`/`(DLC)`/`(Title Update)` e apenas os itens jogáveis (`(XBLA)`, `(GOD)`, `(XBLIG)`) servem como alternativa a um pedido de jogo `xbox360`.

### Alterações implementadas

- **Índice por plataforma e `FindEntry` com tiers (`src/server/app/app.go`, `src/server/services/cache/ia.go`, `src/server/services/content/content.go`):**
  - Adicionado `App.IAPlatformEntries` (por plataforma, sob `GameEntryMapMu`), eliminando sobrescritas entre plataformas na carga de `main.go` (ex.: `xbox` sobrescrevendo `xbox360` e `dlc` sobrescrevendo `xbla`), mantendo `GameEntryMap` compatível com testes e chamadores existentes. `discoverFromIA` (`content.go`) também passa a consultar `IAPlatformEntries` primeiro.
  - Adicionados `PlatformForCollection` / `IAService.PlatformForEntry` (derivando a plataforma a partir de `CollectionID`, incluindo coleções descobertas `microsoft_xbox360_*`, `microsoft_xbox_*` e `microsoft_xbox360_digital_*`) e filtros `isDigitalNonGameFile` / `isDigitalAddonOrTUFile`.
  - `IAService.FindEntry(gameName, platform)` agora busca por tiers ordenados: sempre prefere a plataforma pedida primeiro; em `xbox360`, pode cair para `games` e depois para entradas jogáveis de `digital`/`xbla`/`xblig` (como `Minecraft - Xbox 360 Edition (World) (XBLA).zip`), mas **nunca** casa com `dlc`, com `(Addon)`/`(DLC)`/`(Title Update)` de `digital` nem com `xbox` original. Assim, `DiRT 3` e `Max Payne 3` deixam de baixar pacotes de DLC e passam ao próximo provedor da cadeia.
- **Roteamento do pipeline IA e fallback para pacotes sem `.iso` (`src/server/utils/iso2god.go`, `src/server/services/pipeline/fallback.go`, `src/server/services/pipeline/pipeline.go`, `src/server/services/pipeline/digital.go`):**
  - Exportado sentinela `utils.ErrNoISOInArchive` em `ExtractISOWithContext`.
  - `ProcessGameWithFallback` (`case "ia"`), `ProcessGameWithErr` (`source=ia`) e `ProcessGenericGameWithErr` passam a derivar `effPlatform := s.IA.PlatformForEntry(entry)` e rotear automaticamente entradas digitais (`digital`/`xbla`/`xblig`/`dlc`) para `processDigitalEntryWithErr` e entradas `games` para `processGenericEntryWithErr` — alinhando o IA ao comportamento já usado no `minerva`.
  - Quando `ProcessGameWithErr` recebe um arquivo sem `.iso` (`errors.Is(err, utils.ErrNoISOInArchive)`), preserva o arquivo compactado, extrai o pacote completo e delega a `deliverExtractedNonISOArchive` (usado também no ramo GOD/XEX de `ProcessGameWithErr` e `ProcessGenericGameWithErr`): instala automaticamente pastas XEX soltas (`default.xex`, com checagem do limite FAT32 de 4 GB), pacotes GOD pré-prontos ou contêineres digitais jogáveis (`000D0000`/`00007000`/`00005000`/`00004000`/`00002000`), rejeitando pacotes só de DLC (`00000002`) para nunca marcar um jogo base como pronto sem executável.

### Verificação (`v2.12.167`)

- Novos testes unitários em `src/server/services/cache/ia_platform_lookup_test.go` (5 testes, incluindo validação sobre todos os catálogos empacotados em `cache/` na ordem exata do `main.go`: `Minecraft`, `LIMBO`, `Braid`, `MEGA MAN 9`, `Call of Duty 3`, `DiRT 3`, `Max Payne 3`): **PASS**.
- Novos testes ponta a ponta HTTP em `src/server/services/pipeline/ia_non_iso_routing_test.go` (6 suítes cobrindo `Minecraft - Xbox 360 Edition (World)` via `ProcessGameWithFallback` e `ProcessGameWithErr`, pasta XEX solta sem `.iso` em modo GOD e genérico, rejeição de pacote só de DLC com limpeza imediata do diretório extraído, XBLA embutido em coleção `xbox360`, pacote GOD pré-pronto sob `god`/`xex` e `ProcessGameWithFallback` pulando DLC sem baixar): **PASS**.
- `go vet ./...`, `go test -count=1 ./...` em todos os pacotes de `src/server` e `npm run build:server` (`windows/amd64` + `windows/386`): **PASS**.
