# Capas do catálogo vindas do romsrepository

- **Estado:** análise feita e decisões D1–D3 tomadas (2026-12-10, ver "Respostas do dono"). Nada
  implementado. Próximo passo: R1/R2 numa sessão no repo `D:\projects\romsrepository`.
- **Origem:** pedido do dono depois do bug
  [`electron-app-catalogo-mostra-capa-de-ps4-em-jogos-de-xbox-360`](../bugs/open/electron-app-catalogo-mostra-capa-de-ps4-em-jogos-de-xbox-360_2026-12-07T17-45.md)
  (corrigido em 44d3da4): "o certo seria as capas virem de romsrepository e estarem corretas".
- **Projetos envolvidos:** este (o app lê as capas) e `D:\projects\romsrepository` (o banco tem as capas e
  precisa ser completado e limpo; regras de escrita em `D:\projects\romsrepository\AGENTS.md`).

## Como é hoje

- O app não consulta o romsrepository para capas. `ipc/browseHandlers.ts::fetchCover` resolve cada card pelo
  nome: XboxUnity → Microsoft Store → Wikipedia (a Wikipedia é que deu a capa de PS4).
- O romsrepository guarda a capa em `INFO.image_url`, ligada à ROM por `ROM.info_id`. A rota pública
  `GET https://emuladores.pythonanywhere.com/get_medias?system=<mnemonico>&source_id=<n>`
  (`mysite/flask_app.py::get_medias` → `dao.get_medias`) devolve `[{path, image, marquee, thumb, video}]`.
  `/api/rom/list` não traz capa.
- O romsrepository já tem um extrator em lote pelo XboxUnity (`extract_xbox_unity_covers.py`, com
  `--ingest`) para os consoles 145692 (Xbox 360), 144719 (Xbox Classic) e 43321854 (Xbox 360 RGH), mas o
  `xbox_covers_validated.jsonl` só tem 21 linhas: rodou como teste e não foi até o fim.

## Medições (2026-12-10)

`get_medias` (comando: `curl ".../get_medias?system=<s>&source_id=<n>"`):

| sistema / fonte | itens | com capa | hosts das capas |
|---|---|---|---|
| xbox360 / 1 | 358 | 273 (76%) | só XboxUnity |
| xbox360 / 2 | 2098 | 1441 (69%) | XboxUnity 1417, HF `luisluis123/xbox360cover` 20, mobygames 4 |
| xbox360rgh / 1 | 1914 | 1000 (52%) | XboxUnity 863, mobygames 64, outros sites ~70 |
| fontes 3 e 4 | 0 | – | – |

FIFA 18 e PES 2018 estão lá com a capa certa do Xbox 360 (XboxUnity 21642 e 21461). O item RGH
`PES 2018 7z` está sem capa.

Quanto do catálogo do app ganharia capa do romsrepository: script `match.py` no scratchpad, com chave =
nome sem extensão, sem `(...)`/`[...]`, só `[a-z0-9]`; as listas são as de `cache/*.json`:

| lista do app | títulos | existem no romsrepository | com capa lá |
|---|---|---|---|
| `xbox360.json` (archive.org) | 1836 | 60% | **44%** |
| `minerva_xbox360.json` | 1956 | 59% | **43%** |
| `games.json` | 1340 | 99% | **67%** |
| `hf_games.json` (RGH) | 1819 | 99% | **57%** |
| `xbla.json` | 741 | 19% | 1% |
| `digital.json` | 13986 | 2% | 1% |

### As capas do romsrepository não estão todas corretas

Baixei as 157 capas que não são do XboxUnity e varri com PIL (faixa azul no topo, imagem deitada):

- **Jogo errado:** `HALO 3 DUBLADO PT-BR` → capa do *Halo 3: ODST*; `FIFA STREET 24 VoltAFooTball` → miniatura
  do *007 Quantum of Solace* (coverproject).
- **Não é capa:** ~12 miniaturas do YouTube (`i.ytimg.com/.../maxresdefault.jpg`: FIFA 25, PES 2023, Chucky,
  MAME…), faixa de 712×62 (`BRASILEIRÃO EFOOTBALL`), fotos de anúncio (eBay, Mercado Livre), fotos deitadas.
- **Link quebrado:** 9 (mobygames de GTA 4, Ghost Recon FS, Halo 3; extremgamer; awsli; retroplace; dvdcover; box3).
- Capa de PS4: nenhuma. (`Fable The Journey` acusou azul, mas é a faixa do Kinect.)

As capas do XboxUnity (~3550) não foram varridas: são do Xbox 360 por natureza, mas algumas são enviadas por
usuários (`official: false`).

### Hipóteses descartadas

- **Trocar a fonte já, sem fallback:** cerca de metade dos cards dos catálogos principais ficaria sem capa, e
  XBLA/digital quase todos.
- **`/api/rom/list` como fonte:** não tem campo de capa.

## Proposta

**No romsrepository** (outra sessão, no repo dele, seguindo o AGENTS.md de lá):

- **R1.** Completar: rodar `extract_xbox_unity_covers.py --ingest --resume` para os 3 consoles. O TitleID vem
  da base do GODSend, a mesma que o app usa. Prova: rodar de novo a tabela "com capa" acima.
- **R2.** Limpar as capas que não são do XboxUnity: zerar `image_url` das miniaturas de YouTube, fotos
  deitadas e links quebrados; corrigir Halo 3 e FIFA Street 24. Prova: a varredura PIL não acusa nada.
- **R3.** Títulos do catálogo do app que nem existem no romsrepository (40% de `xbox360.json`, XBLA, digital):
  decidir se entram no banco (D2).

**No app** (este repo):

- **A1.** `coverArtService.ts`: ao abrir o catálogo, baixar uma vez `get_medias` dos sistemas `xbox360`
  (fontes 1 e 2) e `xbox360rgh` (fonte 1), montar o mapa chave→`image`, guardar em disco com validade
  (ex.: 24 h) e servir o último mapa salvo se o servidor estiver fora.
- **A2.** `browseHandlers.ts::fetchCover`: o mapa do romsrepository vem **antes** do XboxUnity. Sem entrada
  no mapa, segue o que D1 decidir.
- **A3.** Subir `COVER_CACHE_VERSION` para 4, para que as capas já salvas no disco sejam resolvidas de novo
  pela fonte nova.
- Testes: casamento de nome (Redump `FIFA 18 (USA)`, cena `FIFA 18 [NTSCU][ENG-PT-BR]`, RGH
  `FIFA 18.rar` → a mesma capa); servidor fora → usa o mapa salvo; título fora do mapa → fallback de D1.

## Decisões do dono

- **D1.** Título sem capa no romsrepository: (a) cai no XboxUnity/Microsoft Store como hoje, sem Wikipedia;
  (b) fica sem capa. Recomendação: (a), até R1 terminar.
- **D2.** XBLA e digital (quase ausentes do banco): entram no romsrepository ou ficam com o resolvedor atual?
- **D3.** Ordem: R1+R2 antes de A1–A3 (recomendado: o app passa a ler um banco já limpo), ou em paralelo.

## Respostas do dono (2026-12-10)

- **D1 → (a).** Título sem capa no romsrepository cai no XboxUnity/Microsoft Store; a Wikipedia sai da cascata
  (entra junto com A2).
- **D2.** Por enquanto o app segue com a busca atual para XBLA e digital. Mas o objetivo do romsrepository é
  ter **100% das capas, todas corretas**: toda capa do XboxUnity/Microsoft Store de **Xbox 360, XBLA e Xbox
  Clássico** deve ir para o banco.
- **D3.** Primeiro o romsrepository; **o app só passa a ler dele quando o banco estiver completo e correto**.
  Até lá, A1–A3 não começam.

## Critério para liberar o app (fim de R1/R2)

Medido com os mesmos comandos de "Medições":

1. Para cada sistema Xbox (360 de todas as fontes, RGH, XBLA, Clássico): todo item com `image_url`, exceto os
   sem capa em nenhuma fonte, listados um a um com o motivo (ex.: homebrew sem TitleID).
2. Varredura das capas: nenhuma deitada, de vídeo, de outro console, de outro jogo ou com link quebrado.
3. Tabela "com capa lá" das listas do app perto de 100% para os títulos que existem no banco.

## Próxima sessão (no romsrepository)

Abrir em `D:\projects\romsrepository` e ler: o `AGENTS.md` de lá e esta seção do doc. Tarefas:

- **R0.** Ver quais consoles do banco cobrem XBLA e Xbox Clássico (`MNEMONICO`/`CONSOLE`) e se o
  `extract_xbox_unity_covers.py` já os cobre (hoje: 145692, 144719, 43321854; XBLA não aparece).
- **R1.** Completar pelo XboxUnity (TitleID da base do GODSend) e, na falta dele, pela Microsoft Store
  (`catalog.xboxlive.com/.../CoverArt/<TitleID>`), com `--dry-run` antes e contagem antes/depois.
- **R2.** Limpar as capas erradas listadas em "As capas do romsrepository não estão todas corretas" e varrer
  também as do XboxUnity que forem `official: false`.
- Scripts da medição deste doc (`ps4scan.py`, `match.py`) estavam no scratchpad desta sessão e não foram
  guardados: refazer a partir da descrição em "Medições".
