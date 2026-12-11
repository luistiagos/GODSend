# Capas do catálogo vindas do romsrepository

- **Estado:** análise feita e decisões D1–D3 tomadas (2026-12-10, ver "Respostas do dono"). Nada
  implementado. R0 feita (ver "R0 — resultado"): XBLA está dentro do console 145692 e o extrator já o cobre;
  1354 ROMs sem INFO ficam fora do R1; pergunta D4 aberta. Próximo passo: R1 em `--dry-run`.
- **Origem:** pedido do dono depois do bug
  [`electron-app-catalogo-mostra-capa-de-ps4-em-jogos-de-xbox-360`](../bugs/aberto/electron-app-catalogo-mostra-capa-de-ps4-em-jogos-de-xbox-360_2026-12-07T17-45/electron-app-catalogo-mostra-capa-de-ps4-em-jogos-de-xbox-360_2026-12-07T17-45.md)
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

## R0 — resultado (2026-12-10)

Só leitura: `SELECT` via `GET /api/executeQuery?query=...&token=$EXECUTE_QUERY_TOKEN` (o token está no `.env`
do romsrepository; `SHOW`/`DESCRIBE` são recusados, a resposta não é JSON).

### Consoles

| mnemônico | console_id | o que é |
|---|---|---|
| `xbox360` | 145692 | Xbox 360, **inclusive XBLA** |
| `xbox` | 144719 | Xbox Clássico |
| `xbox360rgh` | 43321854 | Xbox 360 RGH |
| `xboxone` / `xboxseries` | 147459 / 183551 | fora do escopo |

- **XBLA não tem console nem mnemônico próprio.** Está dentro do 145692, quase todo na fonte 20, pasta
  `sto2.romsforever.co/0:/Xbox-360-Digital/`: 759 ROMs / 702 INFOs, nomes `... (XBLA).zip`.
- Então o `extract_xbox_unity_covers.py` **já cobre os três sistemas** (`CONSOLE_MAP`: 145692, 144719, 43321854;
  filtra `INFO.console_id`, e o XBLA entra pelo 145692). Não precisa de console novo no script.
- A base de TitleIDs do script (`TitleIdDatabase._load_datasets`) lê `src/server/data/iso2god_titles.jsonl`
  deste repo, que tem `TitleType` 360: 3425, **XBLA: 702**, **Xbox1: 693**, HomeBrew: 84; mais
  `cache/title_id_datasets/gist_title_ids.json` (5133) e `xboxdb_browse_pairs.json` (1736). XBLA e Clássico
  têm TitleID na base.

### Cobertura real (a tabela de "Medições" só via as fontes 1 e 2)

`SELECT r.console_id, r.source_id, COUNT(*), SUM(i.image_url<>''), SUM(r.info_id IS NULL) FROM ROM r LEFT JOIN
INFO i ON i.info_id=r.info_id WHERE r.console_id IN (145692,144719,43321854) GROUP BY 1,2`:

| console / fonte | ROMs | com capa | ROM sem INFO | hosts das capas |
|---|---|---|---|---|
| xbox360 / 1 (HF) | 358 | 273 | 0 | XboxUnity |
| xbox360 / 2 (archive redump) | 2098 | 1441 | 0 | XboxUnity 1417, HF 20 |
| xbox360 / 5 (archive GODSend) | 3881 | 2722 | **120** | XboxUnity 2619, HF 103 |
| xbox360 / 10 (HF `luisluis123/xbox360`) | 58 | 0 | **58** | – |
| xbox360 / 20 (romsforever) | 3794 | 3786 | 0 | XboxUnity 2106, HF 1680 |
| ↳ só XBLA (`Xbox-360-Digital`) | 759 | 754 | 0 | HF 709, XboxUnity 45 |
| xbox / 1 | 457 | 340 | 0 | hfsplay 251, github raw 50, HF 28, XboxUnity 11 |
| xbox / 5 | 2264 | 960 | **1176** | hfsplay 762, github raw 162, XboxUnity 23 |
| xbox / 20 | 2568 | 2568 | 0 | hfsplay 1735, HF 619, github raw 200, XboxUnity 14 |
| xbox360rgh / 1 | 1914 | 1000 | 0 | XboxUnity 863, mobygames 64, outros ~70 |

INFOs sem capa (`cover2d_url` vazio), alvo do extrator: 145692 = 1631 (1228 ligadas a ROM), 144719 = 521 (180),
43321854 = 1529 (914). `image_url` e `cover2d_url` andam juntos: 0 INFOs com um preenchido e o outro vazio,
nos três consoles; o filtro do script por `cover2d_url` equivale ao `image_url` que o `get_medias` serve.

### O que isso muda em R1/R2

1. **R1 não alcança 1354 ROMs** (xbox/5: 1176, xbox360/5: 120, xbox360/10: 58): não têm `info_id`, e o script
   trabalha sobre `INFO`. Para elas é preciso **criar/ligar INFO** antes (tarefa nova, R1b, com o risco de
   duplicar INFO de título que já existe em outra fonte: ligar à INFO existente pelo nome antes de criar).
2. **R2 é maior do que o doc dizia.** A varredura PIL cobriu 157 capas (fontes 1/2 e RGH). Não foram varridas:
   ~1800 capas do HF `luisluis123/xbox360cover` no 360 (709 delas são o XBLA), e as do Xbox Clássico, que vêm
   quase todas de hfsplay (2748), HF (660) e github raw (412) — XboxUnity só 48. Pela D2 ("todas corretas"),
   essas entram na varredura.
3. **Pergunta ao dono (D4):** a D2 diz que as capas devem vir do XboxUnity/Microsoft Store. As ~3800 capas
   já presentes de HF/hfsplay/github (360, XBLA e Clássico) devem ser **trocadas** pela do XboxUnity quando
   houver TitleID, ou só **varridas** e mantidas se estiverem certas? Hoje o script só preenche vazio.

### Hipóteses descartadas

- **XBLA como console separado a acrescentar no `CONSOLE_MAP`:** não existe console XBLA no banco
  (`SELECT ... FROM CONSOLE WHERE LOWER(name) LIKE '%xbox%' OR ... '%xbla%'` devolve só os 5 da tabela).
- **Divergência `cover2d_url` × `image_url` deixando capa de fora do extrator:** 0 casos.

### Próximo passo

R1 com `--dry-run --limit 30` nos três sistemas, contagem antes (a tabela acima) e depois; R1b e a varredura
ampliada de R2 dependem da resposta à D4.

## R1 — dry-run (2026-12-10)

Comando, um por sistema (no repo do romsrepository):
`python extract_xbox_unity_covers.py --dry-run --limit 30 --systems <s> --state-file <scratchpad>/state_dry_<s>.json`.

**Cuidado:** `--dry-run` não grava no banco, mas `main()` chama `state.mark_processed` e `state.save()` para cada
registro. Com o `--state-file` padrão (`state_xbox_unity.json`), um `--resume` depois **pularia** os registros
do teste sem nunca gravar a capa deles. Rodar o teste sempre com `--state-file` separado.

| sistema | avaliados (os 30 primeiros `info_id` sem capa) | capa achada | via TitleID | via texto |
|---|---|---|---|---|
| xbox360 | 30 | 17 (57%) | 17 | 0 |
| xbox | 30 | 0 | 0 | 0 |
| xbox360rgh | 30 | 0 | 0 | 0 |

Diagnóstico (testes diretos em `TitleIdDatabase.lookup_title_id` e em `GET http://xboxunity.net/api/Covers/<x>`):

- **A API está no ar** e responde por TitleID e por texto, inclusive para o Xbox Clássico (`4D530064` →
  Halo 2, oficial). Não é queda de serviço.
- **RGH: nome termina em ` 7z` sem ponto** (`0 Day Attack on Earth 7z`). `clean_game_name` só tira `.7z`, então a
  chave vira `0dayattackonearth7z` e não casa com `0dayattackonearth` (`584109B7`), que está na base. Pior:
  `generate_title_variations` troca o `7` por `VII` (`...VIIz`). São **334 das 1529** INFOs RGH sem capa
  (`SUM(name REGEXP ' (7z|rar|zip)$')`; 0 nos outros dois consoles).
- **Título fora da base ou com nome diferente:** `2014 FIFA World Cup Brasil` (na base é `EA SPORTS 2014 FIFA
  World Cup Brazil`), `50 Cent Blood On The Sand` (não está na base; a busca por texto devolve `[]`),
  `11eyes CrossOver`, `AFL Premiership`, `All-Star Baseball 2003` (a base só tem o 05).
- **A amostra é enviesada:** `--limit` pega os menores `info_id` (ordem alfabética: protótipos, só-PAL,
  só-Japão). O Xbox Clássico com 0/30 não prova que o Clássico não tem capa no XboxUnity (Halo 2 tem).

**Próximo passo:** (1) corrigir `clean_game_name` para tirar ` 7z`/` rar`/` zip` no fim sem ponto (registrar o
risco pelo AGENTS.md do romsrepository e provar com os 3 nomes RGH acima); (2) dry-run **completo** (3681
INFOs, só leitura: `SELECT` + GET no XboxUnity, ~1 h) gravando a saída num arquivo, para ter a taxa real e a
lista dos que não casam, antes de qualquer `--ingest`.

### Correção do sufixo — análise de risco (AGENTS.md do romsrepository)

- **Mudança:** em `extract_xbox_unity_covers.py::clean_game_name`, tirar também ` 7z`/` rar`/` zip` **sem ponto**
  no fim do nome.
- **Quem usa:** só o próprio script (`grep -rl clean_game_name` no repo). Alimenta `canonical_key` (chaves da base
  de TitleID e da consulta), `generate_title_variations`, `search_by_text` e `is_valid_unity_match`.
- **Banco:** nenhuma escrita. A mudança só afeta o casamento; a gravação continua atrás de `--ingest`.
- **Risco de falso casamento:** um título que termine de verdade com a palavra `Zip`/`Rar`/`7z` perderia essa
  palavra. Nenhum nome das bases de TitleID termina assim (conferir no teste). Os nomes dos outros consoles
  não têm o sufixo (0 casos).
- **Prova:** `0 Day Attack on Earth 7z` → `584109B7`; `3D Ultra MiniGolf Adventures 7z` e `Age of Booty 7z` casam;
  os 17 casamentos do xbox360 no dry-run continuam iguais.
- **Rollback:** reverter o commit (só código, sem dado).
- **Feito:** romsrepository `c4731a0`. Nenhum título das três bases de TitleID termina em ` 7z`/` rar`/` zip`
  (0). Dry-run dos mesmos 30: RGH **0 → 11** (`0 Day Attack on Earth 7z` → `584109B7`, `Alan Wake 7z` →
  `4D530805`, `Alien Breed 3 Descent 7z` → `58410AA3`...); xbox360 idêntico (17, `diff` dos `MATCH` vazio).

### Teste completo (em andamento)

Modo offline (sem `--dry-run` e sem `--ingest`: não grava no banco, grava os casamentos num `.jsonl`):
`python extract_xbox_unity_covers.py --systems xbox360,xbox,xbox360rgh --out <scratchpad>/full_matches.jsonl
--state-file <scratchpad>/state_full.json`. O `.jsonl` é a lista a revisar antes de um `--ingest`.

Resultado (2026-12-10, ~1 h, exit 0): **269 de 3681 (7,3%)**, 260 TitleIDs distintos.

| console | sem capa | achadas | official true / false |
|---|---|---|---|
| xbox360rgh | 1529 | 246 (243 TitleID + 3 texto) | 212 / 34 |
| xbox360 | 1631 | 23 | 18 / 5 |
| xbox | 521 | 0 | – |

- **Não é a API.** A ordem é por `info_id` (Clássico, RGH, xbox360). Os casamentos do xbox360 aparecem a partir do
  registro 1430 (`007 - Blood Stone`, `Ace Combat 6`), e o XboxUnity respondeu 200 com capa no fim do teste.
- **É o casamento de nomes.** Amostra de 14 não-casados do xbox360, testados um a um: nenhum acha TitleID na base,
  e a busca por texto do XboxUnity também devolve vazio. O casamento é por **chave exata** depois de
  `clean_game_name`, então ficam de fora:
  - ordem diferente: `Elder Scrolls V, The - Skyrim (Japan)` (a variação ", The" corta o subtítulo antes);
  - palavra diferente: `Kameo Element of Power` × `Kameo: Elements of Power`; `Biohazard` × `Resident Evil`;
  - tags de cena entre colchetes ou no fim: `[PAL]`, `[RF]`, `[NTSCU][ENG][MEX]`, `- Disc-2`, `(EU - AS)`;
  - fora da base: revistas (`Official Xbox Magazine Issue 100`), títulos só do Japão.
- Hipótese descartada: **rate limit/queda do XboxUnity no meio do teste**. Os casamentos não somem num ponto do
  tempo: somem nos trechos de nome em formato redump/cena, e a mesma consulta respondeu depois.

### Quanto um casamento aproximado recuperaria

Script `t5.py` (scratchpad): para cada um dos 3412 não-casados, tira `[...]` e `- Disc N`, aplica `canonical_key` e
pega a chave mais parecida da base (`difflib.get_close_matches`, 5198 chaves); números de sequência diferentes
derrubam a nota para 0,5 (o mesmo veto de `is_valid_unity_match`).

| console | ≥ 0,95 | 0,90–0,95 | 0,85–0,90 | < 0,85 |
|---|---|---|---|---|
| xbox360 | 62 | 50 | 51 | 1445 |
| xbox360rgh | 51 | 79 | 59 | 1094 |
| xbox | 3 | 5 | 8 | 505 |

- No máximo **~370** dos 3412 (≥ 0,85), e com **casamento errado já na faixa ≥ 0,95**: `Mahjong Dream C Club` →
  `Mahjong Dream Club`; na faixa de 0,85: `Agarest Senki - Re-appearance` → `Agarest Senki - Rapier Lance`.
  Aproximado só serve como lista para revisão humana, nunca direto para `--ingest`.
- Acertos baratos que aparecem nos exemplos: nomes da base com entidade HTML (`Command &amp; Conquer`,
  `Dark Messiah of Might &amp; Magic`) — falta `html.unescape` ao carregar a base; sufixos de cena sem
  parênteses no RGH (`GOTY`, `KOR`, `TWN`, `BR`).
- **O grosso (~3000, nota < 0,85) não é problema de normalização:** é nome regional (`007 - Ein Quantum Trost`,
  `Kvant Miloserdiya`, `Nagusame no Houshuu`, `Biohazard`), título que a base não tem (Japão, protótipos do
  Clássico, revistas) ou nome que diverge demais (`2014 FIFA World Cup Brasil` × `EA SPORTS 2014 FIFA World Cup
  Brazil`). A base de TitleIDs (5198 títulos) é o gargalo da R1.

### Opções para a R1 (decisão do dono, D5)

1. **Gravar já as 269** do `full_matches.jsonl` (casamento exato por TitleID), depois de varrer as 39
   `official: false`. Ganho pequeno, risco baixo.
2. **Correções baratas** no casamento (`html.unescape` na base, `[...]`, `- Disc N`, sufixos `GOTY`/`KOR`/`TWN`/`BR`)
   e rodar de novo. Estimativa: parte das ~250 da faixa ≥ 0,90.
3. **Fonte de TitleID melhor** (o grosso): investigar se há lista completa de títulos do XboxUnity ou do
   Xbox (com nomes regionais/alternativos), ou herdar o TitleID de outra INFO do mesmo jogo que já tem capa. É
   tarefa de investigação própria.

**Decisão do dono (2026-12-10): opção 1, depois opção 2.**

### Opção 1 — gravar as 269 (2026-12-10)

Análise antes da escrita (AGENTS.md do romsrepository):

- **Entrada:** `full_matches.jsonl` do teste completo (269 linhas, 269 `info_id` distintos; 266 por TitleID, 3
  por texto: `JOJO'S BIZARRE ADVENTURE 7z` → `... HD Ver.`, `Street Fighter II 7z` → `Street Fighter II' HF`,
  `The Simpsons Arcade 7z` → `The Simpsons Arcade Game` — os três certos).
- **Varredura das capas** (`scan.py`, scratchpad): GET das 269 `cover_url` → **269 × 200**, todas abrem no PIL
  e todas com proporção de capa (altura/largura entre 1,2 e 1,6). As **39 `official: false`** vistas uma a uma
  numa folha de contato: todas do jogo certo e com moldura do Xbox 360/XBLA; nenhuma de outro console, vídeo ou
  deitada. (`R-Type Dimensions` tem cabeçalho "Home Brew games" feito por usuário, mas é o jogo certo: fica.)
- **Estado antes:** as 269 INFOs têm `cover2d_url` e `image_url` **NULL** (269/269). INFOs sem capa:
  145692 = 1631, 144719 = 521, 43321854 = 1529.
- **Por que não `--ingest` do script:** refaria o casamento inteiro (~1 h) e o `_execute_ingest_chunk` não tem
  guarda (`UPDATE ... WHERE info_id IN (...)` sobrescreveria uma capa gravada nesse meio tempo). Em vez disso:
  `ingest269.py` (scratchpad) com o mesmo `UPDATE ... CASE`, lotes de 20, e `AND cover2d_url IS NULL AND
  image_url IS NULL` no `WHERE`.
- **Esperado depois:** 269 linhas afetadas; sem capa: 145692 = 1608, 144719 = 521, 43321854 = 1283.
- **Rollback:** `UPDATE INFO SET cover2d_url=NULL, image_url=NULL WHERE info_id IN (<269 ids do jsonl>)`.

**Feito:** `ingest269.py full_matches.jsonl <.env>` → 14 lotes, **269 linhas afetadas**. Conferência:
`SELECT info_id, cover2d_url, image_url ... WHERE info_id IN (<269>)` → 269 linhas, **0 divergentes** do jsonl.
Sem capa depois: 145692 = **1608**, 144719 = 521, 43321854 = **1283** (exatamente o esperado); total de INFOs
por console igual (7293 / 2031 / 3718). `get_medias?system=xbox360rgh&source_id=1`: com capa **1000 → 1244**
de 1914 (`Alan Wake.rar` → `boxartfront/24644`).

### Opção 2 — correções baratas no casamento (2026-12-10)

Análise: `near.py` (scratchpad) lista, para os 3412 ainda sem capa, a chave da base mais parecida (≥ 0,85):
844 pares. Padrões que dá para resolver **sem casamento aproximado** (continua chave exata, só mais variações):

1. **Entidade HTML na base** (`Tom Clancy&#039;s EndWar`, `Cabela&#039;s ...`, `Command &amp; Conquer ...`):
   `canonical_key` vira `tomclancy039sendwar`. Correção: `html.unescape` no nome ao carregar as três bases em
   `TitleIdDatabase._load_datasets`.
2. **` - Disc-N` no fim** (`Batman - Arkham Origins (BR) - Disc-1`): o corte de subtítulo (`\s+-\s+.*$`) corta
   no primeiro ` - ` e sobra `Batman`. Correção: variação sem ` - Disc[- ]N...` antes das outras.
3. **Artigo deslocado antes de subtítulo** (`Elder Scrolls V, The - Skyrim`, `Tour de France, Le`): variação
   `The X - Y`. Hoje o `, The` só é tratado no fim do nome.
4. **Tag de cena/região sem colchete no fim** (RGH: `Batman Arkham City GOTY`, `Dead Space 2 GER`, `Dynasty
   Warriors 8 ASiA`, `Magna Carta 2 KOR`, `Memories Off ... HKTW`, `METAL GEAR SOLID V ... PT BR`): variação sem
   `GOTY|GER|KOR|ASIA|HKTW|TWN|JPN|BR|PT BR` no fim. Fora: `HD`, `TUB`, `BIB`, `TFS` (mudam o jogo ou ambíguos).
5. **` 1` sobrando no fim** (RGH: `Crackdown 1`, `Mass Effect 1`, `Left 4 Dead 1`, `Call Of Duty Black Ops 1 7z`):
   variação sem o ` 1` final. O veto de sequência não entra aqui (é chave exata).
6. **Parêntese sem fechar** depois de tirar a extensão (`Evil Dead - A Fistful of Boomstick (Eu.iso`): tirar
   `\s*\([^)]*$` em `clean_game_name`.

Fica de fora (não é barato ou casaria errado): erros de digitação (`Colletion`, `Gerrilla`), numeração de cena
(`Call of Duty 10 Ghosts`), `PES 20xx` (a base não tem), `Amazing Spider Man 2` sem `The`.

- **Quem usa:** só o próprio script; as variações novas entram no **fim** de `generate_title_variations`, então
  quem já casava continua casando igual (a primeira chave achada vence).
- **Banco:** nenhuma escrita na mudança de código.
- **Prova:** (a) os 269 do `full_matches.jsonl`: `lookup_title_id` devolve o mesmo TitleID (0 diferenças nos 266
  por TitleID); (b) contar, nos 3412 sem capa, quantos passam a ter TitleID e revisar a lista inteira à mão.
- **Execução:** em vez do teste completo (~1 h), buscar capa no XboxUnity só para os que passaram a ter TitleID
  (o caminho por texto não muda), gerar um jsonl, varrer as capas como na opção 1 e gravar com a mesma guarda.
- **Rollback:** reverter o commit do script; dado: `UPDATE ... = NULL` pelos ids do jsonl novo.

**Feito (código):** romsrepository `e176140`, `extract_xbox_unity_covers.py` — `import html`; `html.unescape` nos três
loaders; `clean_game_name` tira parêntese sem fechar; `generate_title_variations` ganha, no fim, as variações
sem ` - Disc-N`, com artigo deslocado (`, The|A|An|Le|La|Les`), sem tag RGH no fim e sem ` 1` final.

Prova (`prova.py`, scratchpad; versão antiga = `git show HEAD:extract_xbox_unity_covers.py`):

- 269 já gravados: `lookup_title_id` igual nos 266 por TitleID (**0 diferenças**).
- 3412 sem capa: **257 passam a ter TitleID**, **0 trocam** de TitleID (xbox360rgh 164, xbox360 88, xbox 5).
  Lista inteira revisada à mão: todos do jogo certo (ex.: `Crackdown 1` → Crackdown, `Elder Scrolls V, The -
  Skyrim (Japan)` → Skyrim, `Batman - Arkham Origins (BR) - Disc-1`, `Tom Clancys EndWar` → `Tom Clancy&#039;s
  EndWar`, `Evil Dead - A Fistful of Boomstick (Eu.iso`, `Wall-E KOR` → `WALL€E`).
- `fetch2.py`: XboxUnity devolve capa para **256** (sem capa: `Memories Off Yubikiri no Kioku HKTW`, `535807D1`).
  Saída: `opt2_matches.jsonl` (scratchpad desta sessão,
  `C:\Users\luist\AppData\Local\Temp\claude\s\684216745329\scratchpad\opt2_matches.jsonl`).
- Varredura: 256 × 200, todas com proporção de capa; as **41 `official: false`** vistas na folha de contato:
  todas certas (Micro Machines com capa do Xbox Clássico).

**Feito (dado, 2026-12-10):** o dono rodou `python ingest269.py opt2_matches.jsonl D:/projects/romsrepository/.env`
→ 13 lotes, **256 linhas afetadas**. Conferência: 256 linhas, **0 divergentes** do jsonl. Sem capa depois:
145692 = **1520**, 144719 = **516**, 43321854 = **1120** (o esperado); total de INFOs por console igual.
`get_medias` com capa: xbox360rgh/1 **1244 → 1366** de 1914; xbox360/1 279 de 358; xbox360/2 1487 de 2098.
Rollback: `UPDATE INFO SET cover2d_url=NULL, image_url=NULL WHERE info_id IN (<256 ids do opt2_matches.jsonl>)`.

**Soma das opções 1 e 2:** 525 capas gravadas; INFOs sem capa 3681 → 3156. O resto (~3150) é a opção 3 (base
de TitleIDs: nomes regionais, títulos fora da base).

### Opção 3 — nomes regionais (início, 2026-12-10)

Pedido do dono: para os nomes regionais (`Psycho Break (Japan)` = The Evil Within, `Pate II, Der (Germany)` =
The Godfather II, `Shin Sangoku Musou` = Dynasty Warriors...; ~420 INFOs sem capa com país no nome), aplicar
**(1) base com nomes alternativos** e depois **(2) herdar o TitleID de outra INFO do mesmo jogo**.

Achados:

- `src/server/data/iso2god_titles.jsonl` **é a lista de títulos do próprio XboxUnity** (`TitleID`, `Name`,
  `TitleType`, `Covers`): só o nome em inglês. As outras duas bases (`gist_title_ids.json`,
  `xboxdb_browse_pairs.json`) também. Nenhuma fonte local tem nome regional.
- **Redump** (fonte dos nomes `(Japan)`/`(Germany)` do banco): `redump.org` recusou a conexão
  (`ECONNREFUSED 62.141.35.244:443`) na busca e em `/downloads/`. Não deu para ver se a página do disco tem
  TitleID ou título alternativo.
- O caminho (2) depende do (1): para herdar, é preciso saber que `Psycho Break` e `The Evil Within` são o mesmo jogo.
- **Alternativa sem nome (TitleID exato lido do arquivo):** as INFOs sem capa têm 2435 ROMs (1851 INFOs); quase
  todas no archive.org: 1317 `.zip` e 173 `.rar` (xbox360), 464 `.rar` (RGH), 156 `.iso` (xbox360), 126 `.zip`
  (Clássico); HF: 111 `.iso` (Clássico) e 83 `.7z/.rar` (RGH). O archive.org aceita Range
  (`HEAD` de `007 - Ein Quantum Trost (DE).iso`: `Accept-Ranges: bytes`, 7,8 GB). Num `.iso` dá para ler o
  `default.xex` (XDVDFS) e tirar o TitleID com poucos GETs de Range. Nos `.zip`/`.rar`, só se o membro estiver
  sem compressão (a conferir). Não testado.
- Nota: a INFO 387542 `Psycho Break (Japan) (En,Ja)` é do PS3 (console 91841); o banco tem INFO com o mesmo nome
  em consoles diferentes (a do 360 é a 426398).

**Decisão do dono (2026-12-10): TitleID lido do arquivo** (vale para todas as ~3150 INFOs sem capa, não só as
regionais). Caminhos (1) e (2) de nome ficam parados.

### Próxima sessão — TitleID lido do arquivo por Range

Estado: 525 capas gravadas (opções 1 e 2); sem capa: 145692 = 1520, 144719 = 516, 43321854 = 1120.
Script de casamento: romsrepository `e176140`. Regras de escrita: `D:\projects\romsrepository\AGENTS.md`
(análise de risco antes, contagem/amostra/rollback, conferência depois). Token do banco: `.env` do
romsrepository (`EXECUTE_QUERY_TOKEN`, `GET /api/executeQuery?query=...&token=...`).

Referência de formato já no repo (Go, só para consulta; a ferramenta nova pode ser Python no scratchpad ou no
romsrepository):

- `src/server/utils/iso2god.go::detectXGDPartition` — acha o offset da partição de jogo (`xgdPartitions`:
  XGD2 `0x0fd90000`, XGD1 `0x18300000`, XGD3 `0x02080000`; magic `MICROSOFT*XBOX*MEDIA`).
- `readXDVDFSVolDesc` / `readXDVDFSDirTable` / `parseDirSector` — raiz e entradas de diretório (achar
  `default.xex` na raiz).
- `parseXEX2` → `TitleExecInfo.TitleID` (só XEX2 = Xbox 360). **O Xbox Clássico usa `default.xbe`**: TitleID
  no certificado do XBE, não coberto por esse código.

Tasks, em ordem (parar e anotar no doc entre cada uma):

1. **Prova em `.iso` direto** (xbox360: 156 ROMs no archive.org; Clássico: 111 `.iso` no HF): função que lê por
   `Range` partição → raiz → `default.xex` (cabeçalho, ~primeiros 64 KB) → TitleID. Testar em 5 ISOs de TitleID
   conhecido (ex.: um dos já casados) e em `007 - Ein Quantum Trost (DE).iso`
   (`archive.org/download/CentralArquivista-XBOX360-part1/`). Medir GETs e bytes por jogo.
2. **`.zip` do archive.org** (1317 xbox360 + 126 Clássico): ler o diretório central (fim do arquivo por Range) e
   ver o método de compressão do membro `.iso`. Contar quantos são `stored` (0). Se stored: offset do membro +
   mesma leitura da task 1. Se `deflate`: ver se o archive.org serve o membro em
   `.../arquivo.zip/membro.iso` com Range (testar 1). Senão, ficam de fora.
3. **`.rar`** (173 xbox360 + 464 RGH no archive.org, 6 HF): o RGH vem como pasta extraída (`default.xex`
   solto, sem ISO); ler cabeçalhos RAR4/RAR5 por Range, achar o membro `default.xex` e ver se é stored. Mesma
   análise para os 76 `.7z` do HF (7z costuma ser sólido/comprimido: provável que fiquem de fora).
4. Rodar sobre todas as ROMs das INFOs sem capa (`SELECT i.info_id, i.console_id, r.link FROM INFO i JOIN ROM r
   ON r.info_id=i.info_id WHERE i.console_id IN (145692,144719,43321854) AND i.cover2d_url IS NULL`: 2435
   ROMs / 1851 INFOs; as outras ~1300 INFOs sem capa não têm ROM) → `info_id, TitleID` num jsonl;
   conferir que INFOs com várias ROMs dão o mesmo TitleID.
5. Capa: `XboxUnityClient.fetch_covers_by_title_id` (do script), varredura como nas opções 1/2 (`scan.py`:
   200 + proporção; folha de contato das `official: false`) e gravação com a guarda
   `cover2d_url IS NULL AND image_url IS NULL` (`ingest269.py`). A escrita em produção pede OK do dono (o
   classificador barrou da última vez; o dono rodou o comando).

#### Task 1 — feito (2026-12-10): TitleID lido de `.iso` por Range

Ferramenta: romsrepository `xbox_titleid_by_range.py` (só leitura de rede, sem banco). Porte do `iso2god.go`:
partição (`detectXGDPartition`, ordem XSF → XGD2 → XGD1 → XGD3, um GET de 28 B por candidato: magic + setor e
tamanho da raiz), raiz XDVDFS num GET só (`parseDirSector` por setor), `default.xex` (`parseXEX2`, chave
`0x40006`) ou `default.xbe` (`parseXBE`, certificado). Lê 4 KB do executável; se o execution-info cai além, um
segundo GET até o offset exato (o XEX das XGD2 tem cabeçalho de ~10–20 KB). `Range` exige 206, senão erro.
Saída: uma linha JSON por URL (`title_id`, `media_id`, `disc`, `xgd`, `gets`, `bytes` ou `error`).

Teste (`python xbox_titleid_by_range.py <10 urls>`, 39 s no total): **10/10 com TitleID**, todos certos.

| ROM | Fonte | XGD | TitleID | Gabarito | GETs | Bytes |
|---|---|---|---|---|---|---|
| Alien - Isolation (US - EU) Disc-1 | archive.org | XGD2 | 5345085E | jsonl opção 2 | 5 | 71 736* |
| Alien - Isolation (US) Disc-2 | archive.org | XGD2 | 5345085E | jsonl opção 2 | 5 | 16 460 |
| Batman - Arkham Origins (BR) Disc-1 | archive.org | XGD3 | 57520828 | jsonl opção 2 | 6 | 6 256 |
| Batman - Arkham Origins (US - EU) Disc-2 | archive.org | XGD3 | 57520828 | jsonl opção 2 | 6 | 6 256 |
| 007 - Ein Quantum Trost (DE) | archive.org | XGD2 | 415607FF | base: Quantum of Solace | 5 | 23 392 |
| Call of Duty 4 - Modern Warfare (IT) | archive.org | XGD2 | 415607E6 | base: Modern Warfare | 5 | 73 784* |
| Assassins Creed 4 - Black Flag (US - EU) Disc-1 | archive.org | XGD3 | 555308C2 | base: AC IV Black Flag | 6 | 6 256 |
| 007 - Agent Under Fire (Europe) | HF (Clássico) | XGD1 | 4541000D | base: 007 Agent Under Fire | 5 | 6 228 |
| 007 - Everything or Nothing (Europe) | HF (Clássico) | XGD1 | 45410042 | base: 007 everything or nothing | 5 | 6 228 |
| BDFL Manager 2003 (Germany) | HF (Clássico) | XGD1 | 434D0004 | **fora da base** | 5 | 6 228 |

\* medido na 1ª rodada com 2ª leitura de 64 KB (71 736 / 73 784 B); depois do ajuste para ler só até o offset,
os dois XGD2 re-medidos deram 16 460 e 23 392 B. "base" = `src/server/data/iso2god_titles.jsonl` (lista do
XboxUnity, 4905 títulos).

Achados:

- **Custo por jogo: 5–6 GETs e 6–24 KB.** ~4 s por ISO em série (latência do archive.org/HF, não banda).
  Para 156 + 111 ISOs: ~20 min em série; com 4–8 em paralelo, poucos minutos.
- O GET de partição é o maior custo fixo: XGD3 (o último candidato) gasta 4 GETs só para achar a partição. Dá
  para trocar a ordem (XGD2/XGD3 antes de XGD1 no 360; XGD1 antes no Clássico) se o volume pesar. Não feito.
- O HF (`resolve/main/...?download=true`) redireciona e honra `Range` (206) depois do redirect.
- Os discos 1 e 2 do mesmo jogo dão o **mesmo TitleID** (MediaID diferente, `disc` 1/2 e 2/2): uma INFO por
  disco herda a mesma capa.
- TitleID lido não garante capa: `434D0004` (BDFL Manager 2003) não está na base local; se o XboxUnity também não
  tiver capa para ele, a INFO continua sem. Medir na task 5.

Próximo passo: **task 2** (`.zip` do archive.org: diretório central por Range, contar membros `stored`).

#### Task 2 — feito (2026-12-10): `.zip` do archive.org ficam de fora

- **Login:** os itens redump do archive.org (`microsoft_xbox360_*`, `microsoft_xbox_*`, `XBOX_360_*`) respondem
  **401** sem login (`curl -I -L`: 302 → `dnNNN.ca.archive.org` → 401). Pelo proxy do projeto
  (`archive-proxy.emuladores-emuladores2.workers.dev/?url=`, que faz o login e repassa `Range`) dá 206.
  `xbox_titleid_by_range.py` passou a mandar todo link do archive.org pelo proxy (`fetch_url`).
- **Diretório central:** `zip_members(url)` lê os últimos 64 KB com um GET de sufixo (`Range: bytes=-65558`, que
  já traz o tamanho total no `Content-Range`), acha o EOCD/ZIP64 e lista os membros. Rodado nos **1443 `.zip`**
  das INFOs sem capa (8 em paralelo, 460 s, `zip_members.jsonl` no scratchpad): **0 erros, 1 GET cada**.
- **Compressão: 0 `stored`.** 1435 `.zip` têm um `.iso` só, todos **deflate** (1311 xbox360 + 124 Clássico,
  taxa ~70–90%); 8 são `.bin/.cue` de discos de sistema (HD DVD Player, Wireless Speed Wheel, Original Xbox
  Game Support...), sem jogo.
- **Membro servido pelo archive.org** (`.../arquivo.zip/membro.iso`, testado em `Rugby Challenge (USA,
  Europe)`): **ignora o Range**, responde 200 e despeja o `.iso` descomprimido desde o byte 0 (181 s sem
  terminar, nos dois testes: `bytes=0-99` e no offset da partição XGD2).
- **Descompressão em fluxo** desde o início do membro (`zipstream.py`, scratchpad) até o `default.xex/xbe`:
  `JSRF - Jet Set Radio Future (USA)` (Clássico, XGD1): TitleID `5345000A` certo, mas o `default.xbe` fica a
  **3,7 GB** do início → **2,5 GB baixados, 248 s**. Num xbox360 (`Dragon Age - Origins - Awakening`) passou de
  10 min e de 1 GB sem chegar ao executável (parado). Deflate não permite pular: precisa ler tudo até o offset.
  Para 1435 jogos seriam **terabytes**: inviável.

**Conclusão:** os 1435 `.zip` (≈1300 INFOs) não têm TitleID por Range. Ficam para o caminho por nome
(opção 3 (1)/(2), parada) ou outro espelho em `.iso` do mesmo jogo, se existir.

Próximo passo: **task 3** (`.rar` do archive.org e HF: 173 xbox360 + 464 RGH + 6 HF; `.7z` HF: 76).

#### Task 3 — parcial (2026-12-10): `.rar` funcionam, custo depende da posição do `default.xex`

`xbox_titleid_by_range.py`: `rar_members` percorre os cabeçalhos RAR4/RAR5 por Range (janela de 64 KB, então
arquivos pequenos vizinhos saem do mesmo GET; cada membro grande custa um GET) e para no primeiro
`default.xex/xbe` até um nível de pasta ou no primeiro `.iso`; `title_id_from_rar` lê o TitleID se o membro está
sem compressão, e um `.iso` sem compressão dentro do `.rar` vai para `title_id_from_iso(base=offset do membro)`.
`_get` ganhou nova tentativa em 5xx/erro de conexão (o proxy deu um 502 passageiro).

Amostra de 11 (5 RGH ZTM, 4 xbox360 `XBOX_360_*`, 2 RGH do HF), todos RAR4 menos `FABLE 3 PT-BR` (RAR5),
nenhum sólido nem com cabeçalho cifrado:

| ROM | Resultado | Posição do default | GETs | Tempo |
|---|---|---|---|---|
| F.E.A.R. EUR (ZTM) | 565507D9 = F.E.A.R. | 1º membro, stored | 3 | 5 s |
| Planet 51 USA (ZTM) | 5345082B = Planet 51 | 1º, stored | 3 | 7 s |
| Champion Jockey EUR (ZTM) | 4B5607D5 = Champion Jockey G1 & GR | 63º, stored | 59 | 63 s |
| Naval Assault USA (ZTM) | (achado sem teto) | 327º = último, stored | 50 | 47 s |
| Karaoke Revolution Glee 3 (ZTM) | (achado sem teto) | 754º = último, stored | 367 | 411 s |
| Banjo Kazooie N&B (HF) | (achado sem teto) | 463º = último, stored | 279 | 108 s |
| FABLE 3 PT-BR (HF, RAR5) | 4D5308D6 = Fable III | 287º, stored | 113 | 55 s |
| GRAW2 Legacy [RF][DVD1] (`XBOX_360_2`) | 555307F0 = TC's GRAW2 | `.iso` stored no `.rar` | 6 | 9 s |
| 50 Cent / Adidas MiCoach / FIFA WC 2010 (`XBOX_360_1_OTHER`) | **fora**: `.iso` comprimido (method 3) | — | 1 | 3–10 s |

TitleIDs conferidos na base local (`iso2god_titles.jsonl`): 5/5 certos. Nos RGH o `default.xex` vem sempre
**sem compressão** (o RAR guarda executável já comprimido como store), mas fica no começo ou no **fim** da lista
(ordem do empacotador), e no fim custa um GET por arquivo grande antes dele.

**Bloqueio — cota do proxy:** os itens `mx360gc*-x360-ztm` e `XBOX_360_*` também dão **401** sem login (`curl -r
0-99`: 401; `CentralArquivista` dá 206 direto). Pelo `archive-proxy` (plano gratuito: **100 mil pedidos/dia**,
divididos com os downloads dos clientes), os 637 `.rar` do archive.org a ~50–370 GETs cada (média estimada ~100)
dariam **~60 mil pedidos**. Opções para o dono:

1. Rodar pelo proxy em 2–3 dias, com teto diário (ex.: 25 mil pedidos/dia).
2. Login próprio do script no archive.org (mesma conta do proxy, senha na tabela `CREDENTIALS`): sem cota do
   proxy, roda numa vez só (estimativa: ~1–2 h com 8 em paralelo).
3. Só os baratos: teto de ~60 membros por `.rar` (pega os que têm o `default.xex` no começo), pelo proxy.

Falta medir: `.7z` do HF (76 RGH, provável sólido/LZMA → fora) e `.rar` restantes para estimar a média real.

**Decisão do dono (2026-12-10): opção 3** — teto de 60 membros por `.rar` do archive.org (`title_id_from_rar`:
60 quando passa pelo proxy, 3000 fora dele, que são os 6 do HF).

#### Task 4 — feito (2026-12-10): TitleID de todos os `.iso` e `.rar`

`runall.py` (scratchpad desta sessão, `C:\Users\luist\AppData\Local\Temp\claude\s\458787797724\scratchpad\`),
8 em paralelo, retomável; entrada `noc_all.json` (a query da task 4: 2435 ROMs / 1851 INFOs), saída
**`tid_all.jsonl`** (uma linha por ROM: `info_id`, `link`, `title_id` ou `error`, `gets`, `proxy`).

- 910 ROMs (`.iso` + `.rar`) em **1948 s** (32 min); **8914 GETs pelo proxy** (12 593 no total), bem abaixo da cota.
- **Com TitleID:** `.iso` 156 xbox360 + 111 Clássico (todos); `.rar` 310 RGH + 55 xbox360.
  → **632 INFOs, 0 com TitleIDs divergentes** entre ROMs da mesma INFO.
- **22 com `00000000`:** ISOs de disco de demonstração do Clássico (`Official Xbox Magazine`, `Xbox Game Demos`):
  XBE sem TitleID. Ficam de fora → **610 INFOs** com TitleID útil.
- **Sem TitleID:** 151 `.rar` sem `default.xex` nos primeiros 60 membros (149 RGH + 2 xbox360; teto da opção 3),
  116 `.iso` comprimidos dentro do `.rar` (xbox360), 11 RGH com `default.xex` comprimido.
- **Presença na base local** (`iso2god_titles.jsonl`): RGH 265/310, xbox360 194/211, Clássico só 22/89 (a base é
  quase toda 360). Fora da base não quer dizer sem capa no XboxUnity: medir na task 5.
- Amostra de 12 à mão: todas certas, inclusive nomes regionais que a opção 3 por nome não pegava
  (`Digimon World X (Japan)` → `42410002` Digimon World 4; `Far Cry [RF]` → `555307DC` FC Instincts Predator).

Próximo passo: **task 5** (capa por TitleID no XboxUnity, varredura, gravação com guarda — pede OK do dono).

Scripts desta sessão (podem sumir com limpeza do Temp):
`C:\Users\luist\AppData\Local\Temp\claude\s\684216745329\scratchpad\` — `scan.py`, `sheet.py`,
`ingest269.py`, `prova.py`, `fetch2.py`, `full_matches.jsonl` e `opt2_matches.jsonl` (ids para rollback).

#### Task 5 — capa por TitleID: análise antes da escrita (2026-12-10)

Scratchpad desta sessão: `C:\Users\luist\AppData\Local\Temp\claude\fde56c90789a2972\a381f34f-f497-466c-9a0a-2cb3a822d1c6\scratchpad\`.

- **`fetch5.py <tid_all.jsonl> <.env> task5_matches.jsonl`** (só leitura): agrupa o `tid_all.jsonl` por
  `info_id` (sem `00000000`) → **610 INFOs, 0 divergentes**; lê `name`/capa no banco → 610 achadas, **0 já com
  capa**; `XboxUnityClient.fetch_covers_by_title_id` (com 2ª tentativa sem cache: o cliente guarda `None` também
  em falha de rede) → **484 com capa**, 126 sem (`task5_matches.jsonl.miss.json`: Clássico 66, RGH 43, xbox360
  17). 116 s.
- **Varredura** (`scan.py` da sessão das opções 1/2): **484 × 200**, todas abrem, todas com proporção de capa,
  0 `info_id` repetido. Por console: RGH 267 (46 `official: false`), xbox360 194 (17), Clássico 23 (4).
- **Folha de contato das 67 `official: false`:** todas do jogo certo. Dois casos:
  - `FIFA 06 (Europe).iso` (`45410078`): o XboxUnity rotula como `Family Guy`, mas a **imagem é a capa do FIFA 06**
    (prefixo `4541` = EA). Fica.
  - `Love Tore Sweet` (395029, `324707D1`): a 1ª capa (`boxartfront/24334`) é **toda preta** (média 0, desvio 0;
    única assim nas 484, checado com `ImageStat`). Trocada à mão no jsonl pela `boxartfront/24335` (capa certa,
    Kinect NTSC-J).
- **19 `official: true` do Clássico** vistas também (o XboxUnity é quase todo 360): todas capas de Xbox Clássico
  do jogo certo (`Tenku 2` → Amped 2, `Senor de los Anillos` → LOTR Third Age, `Project Zero II` → Fatal Frame 2).
- **Nome × `matched_name`:** 169 pares com similaridade < 0,5, revisados: siglas (`GTA IV`, `MLB 2K11`, `PES
  2009`), nome japonês (`スーパーロボット大戦ＸＯ`), nome de outra região (`Winning Eleven 2007`, `Check vs Mate`,
  `Dragons 2`). `Hitman HD Trilogy [DVD2]` → `Hitman: Blood Money` (o disco 2 é o Blood Money): fica.
- **Estado antes** (`SELECT console_id, COUNT(*), SUM(cover2d_url IS NULL) ... GROUP BY console_id`): sem capa
  145692 = **1496**, 144719 = **509**, 43321854 = **1120** (total 7293 / 2031 / 3718). Desde a opção 2 caiu 24 e 7
  por escrita de outra origem; os 484 alvos continuam com `cover2d_url` e `image_url` NULL (484/484).
- **Escrita:** `ingest269.py task5_matches.jsonl <.env>` (mesmo `UPDATE ... CASE`, lotes de 20, guarda `AND
  cover2d_url IS NULL AND image_url IS NULL`).
- **Esperado depois:** 484 linhas afetadas; sem capa 145692 = **1302**, 144719 = **486**, 43321854 = **853**.
- **Rollback:** `UPDATE INFO SET cover2d_url=NULL, image_url=NULL WHERE info_id IN (<484 ids do task5_matches.jsonl>)`.

**Feito (dado, 2026-12-10, OK do dono):** `ingest269.py task5_matches.jsonl D:/projects/romsrepository/.env` →
25 lotes, **484 linhas afetadas**. Conferência: `SELECT info_id, cover2d_url, image_url ... WHERE info_id IN
(<484>)` → 484 linhas, **0 divergentes** do jsonl. Sem capa depois: 145692 = **1302**, 144719 = **486**, 43321854 =
**853** (exatamente o esperado); total por console igual (7293 / 2031 / 3718).

**Soma das opções 1, 2 e task 5:** 1009 capas gravadas. Sobram sem capa por TitleID lido: 126 INFOs sem capa no
XboxUnity (`task5_matches.jsonl.miss.json`), as do `.rar` além do teto de 60 membros (149 RGH + 2), os `.iso`
comprimidos dentro de `.rar` (116 ROMs) e os ~1300 `.zip` deflate (task 2).

### Próxima sessão — o que sobrou sem capa (plano aprovado pelo dono, 2026-12-10)

Estado: 1009 capas gravadas; sem capa 145692 = 1302, 144719 = 486, 43321854 = 853. Só **medir** primeiro (leitura,
sem banco); escrita só depois, com análise e OK do dono, como na task 5 (`ingest269.py` com guarda `IS NULL`).
**Nada abaixo foi testado ainda:** a existência dos repositórios/URLs é hipótese a provar.

Tasks, em ordem (parar e anotar entre cada uma):

1. **libretro-thumbnails por nome exato** (alvo: ~1300 INFOs de `.zip` redump + 66 Clássico do `miss.json` + os 116
   `.iso` comprimidos em `.rar`). Hipótese: os nomes do archive.org redump (`Rugby Challenge (USA, Europe)`) e do HF
   Clássico (`... (Europe).iso`) são os mesmos nomes do libretro (`Named_Boxarts/<nome>.png`, com `&*/:\`<>?\|"`
   trocados por `_`). Passos: confirmar que existem os repositórios do Xbox e do Xbox 360 no GitHub
   `libretro-thumbnails`; listar a árvore (`gh api repos/libretro-thumbnails/<repo>/git/trees/master?recursive=1`,
   1 chamada); cruzar com o nome da ROM (sem extensão) das INFOs sem capa; contar casamentos exatos por console;
   ver 20 à mão. Entrada: a query da task 4 sem o filtro `.iso/.rar` (pegar `r.link` e `i.name`).
2. **Marketplace por TitleID** (alvo: 60 do 360 no `task5_matches.jsonl.miss.json`, scratchpad da task 5). Testar
   primeiro com um TitleID conhecido (ex.: `4D5308D6` Fable III) o endereço
   `http://download.xbox.com/content/images/66acd000-77fe-1000-9115-d802<TitleID>/1033/boxartlg.jpg`; se der 200
   com capa, rodar nos 60 e varrer (`scan.py` + folha de contato).
3. **`.rar` além do teto de 60 membros** (151: 149 RGH + 2 xbox360, erro no `tid_all.jsonl` da task 4). Só se 1 e 2
   não cobrirem: rodar `title_id_from_rar` sem teto pelo proxy com teto diário (~15–30 mil pedidos em 1–2 dias,
   cota 100 mil/dia dividida com clientes) ou login próprio no archive.org (opção 2 da task 3). Decisão do dono.
4. Fora de alcance por arquivo: ~1300 INFOs sem ROM (só nome; reavaliar depois de 1).

Arquivos de entrada (Temp, podem sumir): `tid_all.jsonl` e `noc_all.json` em
`C:\Users\luist\AppData\Local\Temp\claude\s\458787797724\scratchpad\`; `task5_matches.jsonl` (+ `.miss.json`) em
`C:\Users\luist\AppData\Local\Temp\claude\fde56c90789a2972\a381f34f-f497-466c-9a0a-2cb3a822d1c6\scratchpad\`.
Se sumirem, refazer a query (sem capa agora) basta para 1 e 2.

#### Task 1 — feito (2026-12-10): libretro-thumbnails não serve (0 casamentos exatos)

Só leitura. Scratchpad: `C:\Users\luist\AppData\Local\Temp\claude\fde56c90789a2972\c44827bd-802e-4b5e-b4ed-9fcd9628239d\scratchpad\`
(`match1.py`, `noc_now.json`, `tree_xbox.json`, `tree_x360.json`, `m1.jsonl`).

- **Repositórios:** existem `libretro-thumbnails/Microsoft_-_Xbox` e `Microsoft_-_Xbox_360` (branch `master`; na
  organização não há outro com `xbox`). Árvores com `gh api .../git/trees/master?recursive=1`, `truncated: false`:
  - Xbox: **1324** `Named_Boxarts` (+ 952 snaps, 450 títulos).
  - Xbox 360: **12** `Named_Boxarts` no total (Bayonetta, Catherine, Portal 2, FF XIII...). **O libretro
    praticamente não tem Xbox 360**, então o alvo principal da task (~1300 `.zip` redump do 360 e os 116 `.iso`
    dentro de `.rar`) não tem de onde vir.
- **Entrada:** `SELECT i.info_id, i.console_id, i.name, r.link FROM INFO i LEFT JOIN ROM r ON r.info_id=i.info_id
  WHERE i.console_id IN (145692,144719,43321854) AND i.cover2d_url IS NULL AND i.image_url IS NULL` → 3137 linhas /
  **2641 INFOs** (= 1302 + 486 + 853, bate com o estado depois da task 5). Com ROM: 360 937, Clássico 149, RGH 281;
  sem ROM: 365 / 337 / 572.
- **Casamento** (`match1.py`): nome da ROM (basename do link, sem extensão) e `i.name`, com `&*/:\`<>?\|"` → `_`,
  contra o repositório do console (RGH e 360 → repositório 360). **Exato: 0. Sem diferenciar maiúsculas: 0**, nos três
  consoles, com e sem ROM. No repositório do outro console: 1 (diagnóstico, não aplicável).
- **Por que o Clássico dá 0** (486 INFOs × 1324 capas): o que sobrou sem capa é o que o libretro não tem. Amostra de
  15: discos de demo (`Official Xbox Magazine Game Disc 43`, `Xbox Demo Disk Version 3.0`), variantes regionais
  (`DreamWorks Shark Tale - Hajar som Hajar (Sweden)`, `Disneys Himmel und Huhn (Germany)`), protótipos. Título
  base (antes do 1º parêntese) presente no libretro: **2 de 486**, os dois com nome truncado no HF
  (`Ed, Edd n Eddy - The Mis-Edventures (U`, `F1 Career Challenge (Europe) (En,Fr,De`).
- **Casamento aproximado** (`difflib` ≥ 0,85, só para medir): 22 pares no Clássico; ~13 certos (`Xbox Exhibition
  Volume 2–6` → `Exhibition - Volume N`, `JSRF` → `Jet Set Radio Future`, `Capcom Classics Collection Vol. 2`,
  `Nickelodeon SpongeBob ...`, `Morrowind`, `Fatal Frame II` truncados) e ~6 errados (`Crash` → `Whiplash`,
  `FIFA Football 2005` → `Club Football 2005`, `R-Racing` → `World Racing`, `DTM Race Driver 3` → `TOCA Race Driver
  2`, `AFL Premiership` → `AFL Premiership 2005`). Rendimento máximo ~13 capas, só com lista à mão.
- **Hipótese descartada:** "os nomes redump do archive.org são os mesmos do libretro" — pode até ser, mas o
  libretro não tem as capas do 360 (12 no total) e as do Clássico que tem já foram cobertas pelas fontes anteriores.
  A task 4 da lista (~1300 INFOs sem ROM, "reavaliar depois de 1") também não ganha nada daqui.

Próximo passo: **task 2** (Marketplace por TitleID, 60 do 360 no `miss.json`). As ~13 do Clássico por
aproximação ficam como opção barata à mão, se o dono quiser (decisão do dono).

**Decisão do dono (2026-12-10):** as do Clássico por aproximação entram na mesma leva de escrita da task 2.

#### Task 2 — Marketplace por TitleID + Clássico do libretro: análise antes da escrita (2026-12-10)

Mesmo scratchpad da task 1. Arquivos: `cand2.jsonl`, `cov2/` (imagens, `scan.json`, `sheet_0..2.jpg`),
`task2_matches.jsonl` (46), `cand3.jsonl` + `cov3/` (17 do Clássico), **`lote_t2.jsonl`** (63, a leva) e
`lote_t2_ids.txt`.

- **Endereço:** `http://download.xbox.com/content/images/66acd000-77fe-1000-9115-d802<titleid>/1033/boxartlg.jpg`
  funciona **só com o TitleID em minúsculas** (`4D5308D6` → 404 com 10 bytes; `4d5308d6` → 200, 71 KB, capa do
  Fable III, 219×300). `boxartsm.jpg` com maiúsculas também 404 (a variante em minúsculas não foi testada). Resolução
  sempre **219×300** (menor que as do XboxUnity).
- **60 do 360/RGH do `miss.json`** (`scan.py`): 60 × 200, todas 219×300. Mas o 200 não prova nada: **14 são o
  placeholder "XBOX LIVE"** (fundo branco com ondas verdes; dois arquivos de bytes diferentes, grupos de 10 e 4 por
  md5). Entre elas, as 5 com `FFED2000`, que é o TitleID genérico do DVD de instalação/DVD2 (Saints Row 3 ×2,
  Bioshock Infinite / Dragon Age / GRAW 2 `[DVD2]`), e não o do jogo. As outras 9: Convenience Store 200X,
  Momotarou 16, N3 II ASiA/KOR, Nobunaga Tendou, Scene It CAN/ITA, Sharin no Kuni, Soldier of Fortune AUS, Winning
  Post 2010.
  - Outros idiomas (1041, 1042, 3081, 2057, 1031) para essas 9: 200 com o **mesmo placeholder** (md5 diferente por
    idioma, imagem igual, conferida). Não ajudam. **Hipótese descartada.**
- **Folha de contato das 46 reais:** todas do jogo certo (AquaZone, Clannad, Kane & Lynch JP, Saints Row IV,
  Witcher 2 EE, Hunted, 50 Cent JP, PowerGig, visual novels JP...). 46 INFOs: **RGH 32, xbox360 14**, 37 TitleIDs
  (o mesmo TitleID em INFOs repetidas do RGH, ex.: `434607D2` ×3).
- **Clássico do libretro (aproximação, decisão do dono):** 17 INFOs (13 títulos; Tak e outros com 2 INFOs). Fora os
  errados (`Crash`, `FIFA Football 2005`, `R-Racing`, `DTM Race Driver 3`, `AFL Premiership`). URL no mesmo formato
  das 412 capas do Clássico que já apontam para o libretro
  (`https://raw.githubusercontent.com/libretro-thumbnails/Microsoft_-_Xbox/master/Named_Boxarts/<nome codificado>.png`;
  o banco já usa capa USA em INFO Europe, ex.: `Bard's Tale, The (Europe)`). 17 × 200; folha `cov3/sheet_0.jpg`:
  todas do jogo certo (`FILA World Tour Tennis` → capa diz "FILA World Tour Tennis"; `Fatal Frame II - D` → capa
  Director's Cut). Aproximação: `Morrowind - G` (provável GOTY) recebe a capa da edição comum.
- **Estado antes:** as 63 com `cover2d_url` e `image_url` NULL (63/63: 144719 17, 43321854 32, 145692 14). Sem capa
  por console: 145692 = **1302**, 144719 = **486**, 43321854 = **853** (total 7293 / 2031 / 3718).
- **Escrita:** `ingest269.py lote_t2.jsonl D:/projects/romsrepository/.env` (mesmo `UPDATE ... CASE`, lotes de
  20, guarda `AND cover2d_url IS NULL AND image_url IS NULL`).
- **Esperado depois:** 63 linhas afetadas; sem capa 145692 = **1288**, 144719 = **469**, 43321854 = **821**.
- **Rollback:** `UPDATE INFO SET cover2d_url=NULL, image_url=NULL WHERE info_id IN (<63 ids de lote_t2_ids.txt>)`.

**Feito (dado, 2026-12-10, OK do dono):** `ingest269.py lote_t2.jsonl D:/projects/romsrepository/.env` → 4 lotes,
**63 linhas afetadas**. Conferência: `SELECT info_id, cover2d_url, image_url FROM INFO WHERE info_id IN (<63>)` →
63 linhas, **0 divergentes** do jsonl. Sem capa depois: 145692 = **1288**, 144719 = **469**, 43321854 = **821**
(exatamente o esperado); total por console igual (7293 / 2031 / 3718).

**Soma das opções 1, 2, task 5 e task 2:** 1072 capas gravadas. O que sobra com caminho conhecido: os 151 `.rar`
além do teto de 60 membros (task 3 da lista, decisão do dono: proxy com teto diário ou login próprio no
archive.org) e as 14 do placeholder (sem fonte; as 5 `FFED2000` precisariam do TitleID do disco 1).

#### Task 3 trocada por nome + revisão caso a caso (decisão do dono, 2026-12-11)

O dono perguntou por heurística de nome (com tradução do japonês) em vez de ler os 151 `.rar` até o fim.

- **Os 151 são nomes de cena em inglês** (`Blackwater.EUR.X360-ZTM.rar`, `Bigs.2.USA.X360-ZTM.rar`); japonês só ~10–15,
  já em romaji. Tradução literal não serve (nome japonês ≠ título ocidental: `Biohazard` = Resident Evil).
- **Medição — chave exata:** nome limpo (pontos → espaço, sem região/grupo/`X360`, sem ` 1`), alfanumérico minúsculo,
  contra `iso2god_titles.jsonl` (lista do XboxUnity, 4905 linhas, `html.unescape`): **1 de 151** (`Call of Duty :
  Ghosts`). Motivo: o XboxUnity grava nome abreviado/diferente (`Blackwater Kinect`, `Blacksite`, `BlazBlue` +
  `BLAZBLUE CS` + `BLAZBLUE CONTINUUM SHIFT EXTEND`). Casamento automático aproximado já errou com nota alta (seção
  "Quanto um casamento aproximado recuperaria").
- **Método decidido:** para cada um dos 151, os 5 títulos mais parecidos da base; escolha caso a caso (conhecimento
  do jogo; japonês pelo título conhecido) ou nenhum; capa pelo TitleID escolhido (`XboxUnityClient`); folha de
  contato de todas; escrita com `ingest269.py` (guarda `IS NULL`) e OK do dono. Sem pedidos ao archive.org. O que
  ficar sem candidato volta para a opção 2 (login).

**Análise antes da escrita (2026-12-11).** Scratchpad da task 1. Arquivos: `cands151.py` → `c151.json`/`c151.txt`
(top 5 por item: `difflib` e sobreposição de palavras, base filtrada em `TitleType` 360/XBLA); `picks151.py`
(escolhas, `*` = aproximação) → `picks151.jsonl`; `fetch5.py picks151.jsonl <.env> t3_matches.jsonl`; **`lote_t3.jsonl`**
(a leva), `lote_t3_ids.txt`, `cov4/` (imagens + `sheet_0..5.jpg`), `cov4m/` (Marketplace).

- **Escolhidos 120 de 151.** Sem candidato na base (31): Black College Football, Bolt, Brave (Pixar), Chaos;Head
  Love Chu Chu, Code 18, Cars 2, Dream C Club / Zero, FF XI, LOTR BFME 2, Memories Off 6 (×2), Moe Moe WW2, Persona 4
  Arena Ultimax, Nurarihyon no Mago, Pro Yakyuu Spirits 3, Price Is Right Decades, Sengoku Hime 2, Robotics;Notes,
  Steins;Gate Hiyoku / Senkei, Tiger Woods 12, Tetris TGM Ace, Tengai Makyo Ziria, Super/Ultra Street Fighter IV,
  WWTBAM 2012, World Snooker 2009 / 2011, Zegapain XOR / NOT. Ficam para a opção 2 (login).
- Casos não óbvios escolhidos pelo título conhecido: `Call of Juarez Bound in Blood` → `Call of Juarez 2`;
  `Transformers Revenge of the Fallen` → `Transformers 2`; `Dr Kawashima's Body & Brain` → `Body and Brain
  Connection`; `FIFA Street 4` → `EA SPORTS FIFA Street`; `Ken's Rage 1` → `Fist of the North Star`; `GRAW2 Legacy
  Edition` → `555307F0` (o TitleID lido na task 3); `11 Eyes CrossOver` → `465607D4` (task 2).
- **Aproximações (9, marcadas `*`):** Crash Time 1 (capa alemã `Alarm für Cobra 11`), Dragon Age Origins Awakening →
  capa do Origins, Oblivion GOTY → Oblivion, Farming Simulator 13 → `Farming Simulator`, Family Feud 2012 (capa
  diz 2012 Edition: certa), Hole in the Wall Deluxe → a do Kinect/Ubisoft, Tour de France 2011 → `Tour de France`
  (`464507D8`), Witcher 2 GOTY → Witcher 2 EE.
- **XboxUnity:** 117 com capa, 3 sem → **Marketplace** (TitleID em minúsculas): 11eyes, Memories Off Yubikiri ×2
  (capa chinesa `秋之回憶`, certa); nenhum placeholder (md5).
- **Varredura:** 120 × 200, proporção de capa, 0 `info_id` repetido. **Folha de contato das 120:** todas do jogo
  certo, menos **Gundam Operation Troy** (`boxartfront/22559` toda **preta**) → trocada pelo Marketplace
  (`424107d6`, capa certa). Tour de France 2011/2012/2014: arte parecida, arquivos diferentes (md5), um por TitleID.
- **Leva:** 120 INFOs (RGH 118, xbox360 2), 116 XboxUnity + 4 Marketplace. Estado antes: 120/120 com `cover2d_url`
  e `image_url` NULL; sem capa 145692 = **1288**, 144719 = **469**, 43321854 = **821**.
- **Escrita:** `ingest269.py lote_t3.jsonl D:/projects/romsrepository/.env`. **Esperado:** 120 linhas; sem capa
  145692 = **1286**, 144719 = **469**, 43321854 = **703**.
- **Rollback:** `UPDATE INFO SET cover2d_url=NULL, image_url=NULL WHERE info_id IN (<120 ids de lote_t3_ids.txt>)`.

**Feito (dado, 2026-12-11, OK do dono):** `ingest269.py lote_t3.jsonl D:/projects/romsrepository/.env` → 6 lotes,
**120 linhas afetadas**. Conferência: 120 linhas, **0 divergentes** do jsonl. Sem capa depois: 145692 = **1286**,
144719 = **469**, 43321854 = **703** (exatamente o esperado); total por console igual (7293 / 2031 / 3718).

**Soma geral:** 1192 capas gravadas (opções 1 e 2, tasks 5 e 2, nome revisado). Próximos caminhos, decisão do dono:
os 31 sem candidato (opção 2, login no archive.org, para ler o TitleID do `.rar`); o mesmo método de nome revisado
nas ~1300 INFOs sem ROM (item 4 da lista); as 14 do placeholder do Marketplace (sem fonte conhecida).


#### Nome revisado nas INFOs sem ROM: análise antes da escrita (2026-12-11)

Pedido do dono: o mesmo método da seção anterior, aplicado às INFOs sem capa e sem ROM. Só leitura até aqui.
Scratchpad: `C:\Users\luist\AppData\Local\Temp\claude\fde56c90789a2972\a047b739-39d9-4674-9f1b-88af10f1ce00\scratchpad\`
(`q.py`, `norom.json`, `withcov.json`, `cands.py` → `c.json`/`c.txt`, `group.py` → `g.json`/`g.txt`/`ns360.txt`,
`find.py`, `picks.py` → `picks.jsonl` + `sib.jsonl`, `fetch5.py` → `t4_matches.jsonl`, `scan4.py` → `cov5/`
(`scan.json`, `sheet_0..14.jpg`), **`lote_t4f.jsonl`** (a leva), `lote_t4f_ids.txt`, `ingest269.py`).

- **Entrada:** `SELECT i.info_id, i.console_id, i.name FROM INFO i WHERE i.console_id IN (145692,144719,43321854) AND
  i.cover2d_url IS NULL AND i.image_url IS NULL AND NOT EXISTS (SELECT 1 FROM ROM r WHERE r.info_id=i.info_id)` →
  **1264** (360 365, Clássico 327, RGH 572). São nomes redump/cena (`FIFA 13 (Russia) (Pl,Ru,Cs)`, `Fable 2 GOTY [RF][SPA]`).
- **Chave exata contra o XboxUnity: 3 de 1264** (nome sem `(...)`/`[...]`/`Disc N`, alfanumérico minúsculo). O XboxUnity
  grava nome abreviado (`FIFA Soccer 13`, `Toy Story 3`, `Cars: Mater-National`). Clássico contra `TitleType Xbox1`
  (693 títulos), 360/RGH contra `360`+`XBLA`.
- **Achado — INFO irmã:** 701 das 1264 têm outra INFO com o **mesmo nome limpo** (outra região, disco ou edição) que
  já tem capa no banco. Agrupando por nome limpo: **783 títulos**, 389 com irmã (capa da irmã = candidato; a mais usada,
  XboxUnity no empate; só hosts XboxUnity, HF `luisluis123`, Marketplace, libretro; 4 irmãs com `image_url = ''`
  descartadas; 2 do `db.hfsplay.fr` ficaram de fora) e 397 sem irmã (top 5 da base, com o mesmo score do `cands151.py`
  e penalidade quando os números do nome diferem, mais busca por termo com `find.py`).
- **Escolha caso a caso (sem irmã):** 197 de 397 títulos (297 INFOs; Clássico 37). Japonês/chinês/coreano/russo pelo
  título conhecido: `Shin Sangoku Musou 3` → Dynasty Warriors 4, `Zhen Sanguo Wushuang 5 Empires` → DW5 Empires,
  `Crash Bandicoot 4 Sakuretsu Majin Power` → Crash Twinsanity, `Red Seeds Profile` → Deadly Premonition, `Psycho Break`
  → The Evil Within, `007 Kvant Miloserdiya` → Quantum of Solace, `Novyj Chelovek-Pauk` → The Amazing Spider-Man,
  `Project Zero` → Fatal Frame, `Tenchu 3 Kaiki no Shou` → Tenchu Return from Darkness. Sem candidato: os ~110 discos de
  demo/revista/Experience Disc/Tenpo-you, `Konami Classics`, `Combat Wings`, `Persona 4 Arena Ultimax`, `FF XI Wings of
  the Goddess`, `Dance Evolution`, `PowerGig`, `Legends of WrestleMania`, `Moe Moe 2-ji Taisen 2`, Borderlands/Ubisoft
  Triple Pack e outros 70 (lista em `ns360.txt` menos `picks.py`). Aproximações (`*`): GOTY/edição → jogo base, região
  (`DTM Race Driver` → TOCA/V8 Supercars Race Driver), `Oblivion` (4 edições) → Oblivion.
- **XboxUnity:** 297 de 297 com capa por TitleID (0 sem capa, sem Marketplace).
- **Varredura:** 532 URLs distintas, 532 × 200, 0 `info_id` repetido. **19 URLs fora da proporção** de capa (fotos de
  disco/caixa de revista quadradas, `dtm-race-driver-live` deitada, `mx-superfly` frente+lombada, `hard-drive-transfer-disc`),
  todas de irmãs no HF → fora da leva (35 INFOs).
- **Folhas de contato (581 títulos, 15 folhas):** erradas e tiradas da leva:
  - escolhas minhas: `FF XI Seekers of Adoulin` (`535107D5` dá a capa do **FF XIII**) e `Red Dead Redemption GOTY`
    (`5454082B` dá **Undead Nightmare**);
  - irmãs com **capa errada já no banco** (11 títulos): Banjo-Kazooie Nuts & Bolts (capa do Banjo-Kazooie XBLA), Call of
    Juarez Bound in Blood (capa do 1º), FIFA 19 (capa de mod "NiKOLAN"), LEGO Star Wars Complete Saga (capa do Xbox
    clássico), Sherlock Holmes Crimes & Punishments (capa do vs. Jack the Ripper), South Park Stick of Truth (capa do
    Let's Go Tower Defense), Test Drive Ferrari (capa do Test Drive do Xbox), 4 Spider-Man (`boxartfront/27196` **preta**).
    São erro antigo das INFOs irmãs do RGH: **achado fora do escopo**, para a R2 (corrigir as irmãs).
  - Restante: todas do jogo certo (as GOTY/edição marcadas como aproximação).
- **Leva:** **936 INFOs** (RGH 528, xbox360 294, Clássico 114; 642 por irmã + 294 escolhidas; 62 aproximações); hosts:
  XboxUnity 805, HF `luisluis123` 117, Marketplace 13, libretro 1. **Estado antes:** 936/936 com `cover2d_url` e
  `image_url` NULL; sem capa 145692 = **1286**, 144719 = **469**, 43321854 = **703** (total 7293 / 2031 / 3718).
- **Escrita:** `ingest269.py lote_t4f.jsonl D:/projects/romsrepository/.env` (lotes de 20, guarda `IS NULL`).
  **Esperado:** 936 linhas; sem capa 145692 = **992**, 144719 = **355**, 43321854 = **175**.
- **Rollback:** `UPDATE INFO SET cover2d_url=NULL, image_url=NULL WHERE info_id IN (<936 ids de lote_t4f_ids.txt>)` (em lotes).
- **Hipótese descartada:** chave exata contra o XboxUnity (3 de 1264) e "o top 5 traz o jogo certo" — falha em números
  (FIFA 13 → top 5 com FIFA 12/14/15/18, sem `FIFA Soccer 13`): por isso a penalidade de número e a busca por termo.
- **Sobra sem capa depois:** ~328 INFOs sem ROM (demos/revistas sem fonte, 200 títulos sem candidato, 13 tirados da leva).

**Feito (dado, 2026-12-11, OK do dono):** `ingest269.py lote_t4f.jsonl D:/projects/romsrepository/.env` → 47 lotes,
**936 linhas afetadas**. Conferência: `SELECT info_id, cover2d_url, image_url FROM INFO WHERE info_id IN (<936>)` (em
lotes de 150) → 936 linhas, **0 divergentes** do jsonl. Sem capa depois: 145692 = **992**, 144719 = **355**,
43321854 = **175** (exatamente o esperado); total por console igual (7293 / 2031 / 3718).

**Soma geral:** 2128 capas gravadas (opções 1 e 2, tasks 5 e 2, nome revisado nos `.rar`, nome revisado sem ROM).
Próximos caminhos, decisão do dono: corrigir as 11 INFOs irmãs do RGH com capa errada (lista acima; entra na R2); os
31 `.rar` sem candidato (opção 2, login no archive.org); as ~328 sem ROM que sobraram (demos/revistas, 200 títulos sem
candidato na base); as 14 do placeholder do Marketplace.

### Próxima sessão — passagem de bastão (2026-12-11)

**Estado:** 2128 capas gravadas; sem capa 145692 = 992, 144719 = 355, 43321854 = 175 (de 7293 / 2031 / 3718). Tudo
com `ingest269.py` (guarda `IS NULL`) e conferido no banco. Nada pendente de escrita.

**Correção ao que foi dito acima:** as "irmãs com capa errada" **não são do RGH**: são INFOs redump do **xbox360
(145692)**; quem ficou sem capa por causa delas foram as INFOs do RGH. E a mesma URL às vezes serve também a um jogo
em que ela está **certa**, então a correção é por `info_id`, nunca por URL. Ids (de `withcov.json`):

| capa errada (`boxartfront/<n>`) | INFOs a corrigir (145692) | não mexer (capa certa) |
|---|---|---|
| 719 (Banjo-Kazooie XBLA) | as de `Banjo-Kazooie - Nuts & Bolts`/`Nuts and Bolts`: 423951–423954, 449163, 449164 e +8 (pegar pelo nome) | as do Banjo-Kazooie original |
| 139 (Call of Juarez 1) | 424279, 424280 e as `Bound in Blood` dos +3 | 424276–424278, 452062 (CoJ 1) |
| 23009 (FIFA 19 mod "NiKOLAN") | 394718 | – |
| 3982 (LEGO SW do Xbox clássico) | 425608, 425609 | – |
| 2521 (Sherlock vs Jack the Ripper) | 426648 | 395521 (vs Jack the Ripper) |
| 7400 (South Park Tower Defense) | 426751–426755 | – |
| 27196 (imagem **preta**) | 426763–426768 (Edge of Time, Friend or Foe ×2, Shattered Dimensions, Web of Shadows ×2) | – |
| 3633 (Test Drive do Xbox) | 426865 | – |

**Task A — corrigir essas INFOs (próximo passo):**
1. Refazer `withcov.json` (query abaixo) e listar por nome as INFOs de cada linha da tabela (os "+N").
   `SELECT info_id, console_id, name, image_url FROM INFO WHERE console_id IN (145692,144719,43321854) AND image_url IS NOT NULL`
   via `GET /api/executeQuery` (token `EXECUTE_QUERY_TOKEN` no `.env` do romsrepository; IN com >150 ids estoura a URL:
   usar lotes de 150).
2. TitleID certo por título com `find.py` (base `src/server/data/iso2god_titles.jsonl`) e capa via `XboxUnityClient`
   (`fetch5.py`); folha de contato (`scan4.py`). Candidatos já vistos na base: Call of Juarez 2 = Bound in Blood (usado
   na leva dos `.rar`), TDFRL/South Park/Sherlock C&P/Spider-Man: procurar.
3. **Escrita diferente das levas anteriores** (a INFO já tem capa): `UPDATE INFO SET cover2d_url=…, image_url=… WHERE
   info_id IN (…) AND image_url = '<url errada>'` — guarda pela URL antiga, não `IS NULL`. Script novo (derivar de
   `ingest269.py`), análise no doc e **OK do dono antes**. Rollback: o mesmo UPDATE com as URLs trocadas.
4. Depois, as INFOs do RGH que ficaram fora da leva por causa dessas irmãs (Banjo N&B ×2, CoJ BiB, FIFA 19 ×4, LEGO SW
   CS, Sherlock C&P, South Park ×2, Spider-Man ×6, TDFRL — ids nos grupos 48, 98, 209, 313, 561, 576–580, 615 de
   `g.json`) recebem a capa corrigida com a guarda `IS NULL` de sempre.

#### Task A — análise antes da escrita (2026-12-11)

Só leitura. Scratchpad: `C:\Users\luist\AppData\Local\Temp\claude\fde56c90789a2972\c0c2bd22-d499-4fcb-825e-9a388d15e634\scratchpad\`
(`withcov.json` refeito: 11520 INFOs com capa; `fetchA.py` → `tidA.json`; `sheetA.py` → `covA/sheet.jpg`; **`loteA1.jsonl`**,
**`loteA2.jsonl`**, `fixA.py`, `ingest269.py`, `rgh_now.json`).

- **Todas as INFOs que usam cada URL errada** (por regex `boxartfront/<n>$` em `withcov.json`; em todas `cover2d_url =
  image_url`). Correções à tabela acima: Banjo N&B são **13** (423951–423954, 449163–449165, 449520–449522,
  449877–449879); a de **FIFA 19 (394718) é do RGH (43321854)**, não do 145692; `394233 Banjo Kazooie 7z` (RGH) fica
  com a 719 (é o Banjo-Kazooie XBLA). **Achado novo:** `394387 Call of Juarez - Gunslinger 7z` (RGH) também usa a 139
  (capa do CoJ 1) — incluído na leva marcado `extra`; o dono pode tirar.
- **TitleID e capa** (`find.py` + `XboxUnityClient`, a capa que ele escolhe, salvo FIFA 19):
  N&B `4D5307ED` → 3881; CoJ BiB `5553081C` (CoJ 2) → 4988; Gunslinger `584112B0` → 19074; LEGO SW TCS `4C4107D7` →
  285; Sherlock C&P `464507DF` → 9017 (o `464507D3` é o vs. Jack the Ripper = a 2521 errada); Stick of Truth `555308C5`
  → 6424; Edge of Time `415608B2` → 28845; Friend or Foe `415607FA` → 3577; Shattered Dimensions `41560881` → 327;
  Web of Shadows `41560815` → 329; Test Drive Ferrari `455607DB` → 3785. **FIFA 19** (`454109F9`): a capa "official"
  que o cliente escolhe é justamente a 23009 (mod NiKOLAN) → escolhida a **23031** (oficial, Legacy Edition PEGI; a
  23057 é igual, a 23055/23056 são arte genérica azul).
- **Folha de contato** (`covA/sheet.jpg`, 24 imagens, todas 200 e 440×600): as 8 erradas confirmadas erradas e as 12
  novas do jogo certo.
- **Leva A1 — troca (32 INFOs):** 145692 = 30, RGH = 2 (FIFA 19, Gunslinger). Script `fixA.py loteA1.jsonl <.env>`: um
  UPDATE por URL antiga, `CASE info_id`, **guarda `cover2d_url = '<antiga>' AND image_url = '<antiga>'`**. Não muda a
  contagem de sem capa. **Esperado:** 32 linhas. **Rollback:** `fixA.py loteA1.jsonl <.env> --rollback` (troca as
  colunas, guarda pela URL nova). Ids: 423951–423954, 449163–449165, 449520–449522, 449877–449879, 424279, 424280,
  394718, 425608, 425609, 426648, 426751–426755, 426865, 426763–426768, 394387.
- **Leva A2 — RGH que ficou fora (19 INFOs, sem ROM, hoje `NULL`/`NULL`, conferido):** 450101/450102 → 3881; 450261 →
  4988; 450540–450544 → 23031; 450862 → 285; 451391 → 9017; 451437/451438 → 6424; 451445 → 28845; 451446/451447 →
  3577; 451448 → 327; 451449/451450 → 329; 451515 → 3785. Escrita: `ingest269.py loteA2.jsonl <.env>` (guarda `IS
  NULL`). **Estado antes** (query de contagem): sem capa 145692 = 992, 144719 = 355, 43321854 = **175**. **Esperado:**
  19 linhas; 43321854 = **156**, os outros iguais. **Rollback:** `UPDATE INFO SET cover2d_url=NULL, image_url=NULL WHERE
  info_id IN (<19 ids>)`.
- **Hipótese descartada:** "a capa `official` com maior rating do XboxUnity é a certa" — no FIFA 19 é a do mod; por
  isso a folha de contato continua obrigatória mesmo com TitleID exato.

**Feito (dado, 2026-12-11, OK do dono, Gunslinger incluído):** `fixA.py loteA1.jsonl` → 8 UPDATEs, **32 linhas**;
`ingest269.py loteA2.jsonl` → **19 linhas**. Conferência: `SELECT info_id, cover2d_url, image_url FROM INFO WHERE
info_id IN (<51>)` → 51 linhas, **0 divergentes** dos jsonl. Sem capa depois: 145692 = **992**, 144719 = **355**,
43321854 = **156** (exatamente o esperado); totais iguais (7293 / 2031 / 3718). **Soma geral:** 2147 capas gravadas
+ 32 corrigidas.

#### Os 31 `.rar` sem candidato — login próprio no archive.org (decisão do dono, 2026-12-11)

O dono autorizou a opção 2 da task 3: login com a conta padrão (tabela `CREDENTIALS`, `domain='archive.org'`; a
mesma do `archive-proxy`). Scratchpad desta sessão (acima): `ids31.txt` (c151 menos `lote_t3_ids.txt` = 31, todos RGH
43321854, todos `NULL`/`NULL`, links `mx360gc*-x360-ztm`), `r31.json`, **`run31.py`**, `probe.py`.

- `run31.py`: lê usuário/senha do banco em tempo de execução (não grava nem imprime), faz o mesmo POST do worker
  (`archive.org/account/login`, cookies semente, exige `logged-in-sig`), troca `x.fetch_url` por identidade (direto,
  sem proxy, sem a cota de 100 mil/dia) e chama `title_id_from_rar(..., max_members=3000)`, 8 em paralelo.
- **Prova:** com o login, `Range: bytes=0-99` → 302 → `dnNNN.ca.archive.org` → **206**, ~0,5 s por GET (sem login: 401).
- O 1º `.rar` sozinho passou de 300 s (muitos membros antes do `default.xex`, um GET cada).
- **1ª passada** (8 em paralelo, teto 3000): 10 com TitleID, 1 `default comprimido` (`FF XI Ultimate Collection`,
  394727, fica de fora), 3 no teto de 3000, 17 com erro de DNS da rede local (`getaddrinfo failed`, não do archive).
  **2ª** (4 em paralelo, teto 20 000): +13 com TitleID (`.rar` de até 2410 membros, 1150 GETs, 1000 s). 7 caíram em
  **401/403** no meio (sessão vencida / limitação do archive.org depois de horas de GETs); um login novo voltou a dar 206.
  **3ª** (os 7, 2 em paralelo, novo login e nova tentativa em 401/403): em andamento.
- **TitleID → capa:** 23 INFOs, 22 TitleIDs (SSF4 e USF4 = `434307FC`). XboxUnity: 12 TitleIDs (13 INFOs); sem capa no
  XboxUnity: 10 → **Marketplace** (`1033/boxartlg.jpg`, 219×300). Base local confere os 5 que conhece (Bolt, Brave,
  BFME II, Dream C Club, Pro Yakyuu Spirits 3).
- **Folha de contato** (`covA/sheet31.jpg`, 23): **2 placeholder "XBOX LIVE"** do Marketplace (Sengoku Hime 2
  `535907D2`, Steins;Gate Senkei `465607F3`; md5 `e497fc91`/7 KB) → fora. **Aproximações (2):** Price Is Right Decades
  → capa da 2010 Edition (mesmo TitleID `55530880`); Ultra SF4 → capa do Super SF4 AE (mesmo TitleID, o USF4 é
  atualização dele). O resto, do jogo certo.
- **Leva:** **`lote31.jsonl`** (`lote31_ids.txt`): **21 INFOs RGH**, 13 XboxUnity + 8 Marketplace, 2 aproximações.
  Estado antes: 21/21 `NULL`/`NULL`; sem capa 43321854 = **156**. Escrita: `ingest269.py lote31.jsonl <.env>` (guarda
  `IS NULL`). **Esperado:** 21 linhas; 43321854 = **135**. Rollback: `UPDATE INFO SET cover2d_url=NULL, image_url=NULL
  WHERE info_id IN (<lote31_ids.txt>)`.

**Feito (dado, 2026-12-11, OK do dono, com as 2 aproximações):** `ingest269.py lote31.jsonl` → **21 linhas**.
Conferência: 21 linhas, **0 divergentes** do jsonl. Sem capa depois: 145692 = 992, 144719 = 355, 43321854 = **135**
(o esperado); totais iguais. **Soma geral:** 2168 capas gravadas + 32 corrigidas. Pendentes deste grupo: os 7 da 3ª
passada (leva própria, OK à parte), FF XI (default comprimido), Sengoku Hime 2 e Steins;Gate Senkei (placeholder).

**Outras opções (decisão do dono, não começar sem pedir):** os 31 `.rar` sem candidato (login no archive.org); as ~328
sem ROM restantes (demos/revistas); as 14 do placeholder do Marketplace; as 19 imagens fora de proporção das irmãs no HF
(fotos de disco de revista — também candidatas à R2).

**Arquivos (Temp, podem sumir — se sumirem, as queries acima refazem tudo):**
`C:\Users\luist\AppData\Local\Temp\claude\fde56c90789a2972\a047b739-39d9-4674-9f1b-88af10f1ce00\scratchpad\` (`g.json`,
`withcov.json`, `find.py`, `fetch5.py`, `scan4.py`, `ingest269.py`, `q.py`, `lote_t4f.jsonl`). `fetch5.py` carrega
`D:/projects/romsrepository/extract_xbox_unity_covers.py` (classes `DatabaseBatchClient`, `XboxUnityClient`).
