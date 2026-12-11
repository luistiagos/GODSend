---
movido_por: Luis Tiago - 2026-12-11 - "no-ar: 44d3da4 publicado na 2.12.149 (movimento no commit e91f892; carimbo gravado pela finalizacao 20261211-1319)"
---
# Bug: o catálogo mostra capa com arte de PS4 em jogos de Xbox 360

## Status (2026-12-11): no ar

- Correção no commit 44d3da4 (2026-12-09), em `services/coverArtService.ts::generateSearchCandidateEntries`
  (PES ↔ Pro Evolution Soccer), `ipc/browseHandlers.ts::fetchCover` (capa da Wikipedia não vai para o disco) e
  `COVER_CACHE_VERSION` "3". Testes: `node --test tests/unit/*.test.cjs` 531/531 (detalhes em "Status (2026-12-09)").
- Publicada na **2.12.149**: o `version.json` em `versions.digitalstoregames.com/XBOX360Companion/` está na
  2.12.149 (releaseDate 2026-12-11), e `git merge-base --is-ancestor 44d3da4 f5b17d3` confirma que o commit
  da 2.12.149 contém a correção.
- **Falta para `concluido/`:** reteste de campo na 2.12.149 (abrir o catálogo e ver FIFA 18 e PES 2018 com a capa
  do Xbox 360) ou o cliente do chamado #541 não relatar de novo.
- As capas gravadas no romsrepository ainda não chegam ao app: ler de lá é A1–A3 de
  `docs/backlog/capas-do-catalogo-vindas-do-romsrepository_2026-12-10.md`, bloqueadas pela D3 até o banco ficar
  completo e correto.

- **Detectado em:** 2026-12-06 22:24 UTC (chamado #541 do painel, sessão `118232245641292@lid`)
- **Origem:** conversa de suporte; código não investigado
- **Classe:** conteúdo-acervo / ux
- **Severidade:** P3 (matriz de `docs/agents/skills/bug-triage.md`): gera dúvida se o jogo é o certo; não impede o download
- **Complexidade:** a avaliar
- **Versões:** 2.12.143
- **Reincidência:** parente de `docs/bugs/no-ar/electron-app-catalogo-mostra-a-mesma-capa-para-jogos-diferentes-da-mesma_2026-10-09T20-45/electron-app-catalogo-mostra-a-mesma-capa-para-jogos-diferentes-da-mesma_2026-10-09T20-45.md`
  e de `docs/bugs/concluido/electron-browse-capa-de-outro-jogo-quando-a-busca-cai-no-titulo-sem-a_2026-09-26T11-24/electron-browse-capa-de-outro-jogo-quando-a-busca-cai-no-titulo-sem-a_2026-09-26T11-24.md`
  (capa errada por outra rota)

## Sintoma

[224861]: *"Tem uns jogos que está Que está Com imagem de PS4 e algum erro ou eu baixando funciona aqui?"*

## Evidência

Só o relato. O cliente não disse quais jogos nem mandou print.

## Análise (2026-12-09)

### Símbolos abertos

- `ipc/browseHandlers.ts::fetchCover`: cache em memória → cache em disco → capa custom → cascata
  **XboxUnity → Microsoft Store → Wikipedia**; a primeira que devolve imagem vence e é gravada em disco
  (`saveCoverToDisk`), qualquer que seja a fonte. Erro em qualquer passo → `{ ok: false }`, sem gravar nada.
- `services/coverArtService.ts::fetchWikipediaCover`: pega `originalimage` do resumo REST do artigo.
  Não olha a plataforma: o infobox de jogo multiplataforma costuma usar a capa de PS4.
- `services/coverArtService.ts::fetchXboxUnityCoverWithMeta`: `http://xboxunity.net/api/Covers/<termo>`;
  falha de rede e "nada encontrado" dão o mesmo `null`, e a cascata segue para a Wikipedia.
- `services/coverArtService.ts::generateSearchCandidateEntries`: expande GTA/COD/NFS, mas não **PES**.
- `services/coverArtService.ts::purgeCorruptedLegacyCoverCache` + `COVER_CACHE_VERSION` ("2"): o cache em
  disco nunca expira; trocar a versão apaga as capas salvas pelo usuário na próxima abertura.

### Provas

- Varredura da faixa do topo (azul de PS4) nas 304 capas embarcadas (`cache/covers`) e nas 234 do cache local
  (`%APPDATA%/Xbox 360 Companion/cache/covers`), com script PIL: **`fifa_18.png` e `pes_2018.png` têm a capa
  de PS4** (conferido abrindo a imagem). Nenhuma capa embarcada é de PS4.
- `curl .../api/rest_v1/page/summary/FIFA_18` → `FIFA18cover.png` (a de PS4); `PES_2018` →
  `Pro_Evolution_Soccer_2018_Cover_Art.png` (a de PS4).
- Resolvedor real (`generateSearchCandidateEntries` + `fetchXboxUnityCoverWithMeta`, compilado):
  - `FIFA 18` → candidatos `454109F8`, `FIFA 18`; os dois **acham** a capa no XboxUnity hoje. A capa de PS4
    no cache veio de uma vez em que o XboxUnity não respondeu; gravada em disco, ficou para sempre.
  - `PES 2018` → único candidato `PES 2018`; XboxUnity devolve `[]` → cai na Wikipedia **sempre**.
    `Pro Evolution Soccer 2018` acha no XboxUnity (TitleID 4A3007D3).

### Hipóteses descartadas

- Capa embarcada errada: a varredura não achou nenhuma.
- Microsoft Store: devolve a arte do catálogo do Xbox (`catalog.xboxlive.com`), nunca de PS4.
- Detectar a faixa de PS4 na imagem dentro do app: exige decodificar imagem no processo principal; caro para o
  ganho, as duas causas acima explicam os dois casos achados.

## Correção

1. `generateSearchCandidateEntries`: `PES` ↔ `Pro Evolution Soccer`, como já é feito com NFS/COD/GTA.
   Teste: `PES 2018` gera o candidato `Pro Evolution Soccer 2018`.
2. `fetchCover`: capa vinda da **Wikipedia** fica só no cache em memória, não vai para o disco: na próxima
   abertura o XboxUnity é tentado de novo, e uma falha momentânea dele não deixa a capa de PS4 para sempre.
3. `COVER_CACHE_VERSION` "2" → "3": apaga a `fifa_18`/`pes_2018` de PS4 já salvas nas máquinas dos clientes.
   Teste: o teste de versão existente usa a constante.

## Status (2026-12-09)

- Implementado no commit 44d3da4, sai na 2.12.147 (a outra sessão subiu a versão em 2c62b5e; a 2.12.146 nunca foi gerada). `node --test tests/unit/*.test.cjs`: 531/531.
  Casos novos: "PES titles also search as Pro Evolution Soccer" e "a cover saved under cache version 2 … is discarded".
- Resolvedor real depois da correção: `PES 2018` → `4A3007D3` primeiro, capa do Xbox 360 conferida abrindo a
  imagem; `PES 2017` → `4A3007D1`; `Pro Evolution Soccer 2016` → `4B4E0861`.
- Falta: publicar a 2.12.147 e o reteste de campo (abrir o catálogo e ver FIFA 18 e PES 2018).
  (2026-12-11: publicada na 2.12.149; ver o Status no topo.)
- Fora do escopo, não feito: um jogo que só exista na Wikipedia ainda pode mostrar a capa de outro console
  (agora só durante a sessão). Se aparecer um caso concreto, a saída é capa custom (`CUSTOM_COVER_URLS`).
