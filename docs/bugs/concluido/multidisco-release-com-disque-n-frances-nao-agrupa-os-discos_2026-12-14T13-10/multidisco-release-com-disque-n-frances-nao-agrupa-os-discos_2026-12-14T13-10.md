---
fecha_por: prova
tasks: [TASK-0037, TASK-0042]
versao_minima: 2.12.152
---
# Release com marcador "(Disque N)" (frances) nao e reconhecida como multidisco: o Disco 2 nao e enfileirado junto e nao ha aviso de release incompleta

- **Origem:** achado lateral do pipeline em pipeline-xex-com-dois-discos-jogaveis-no-mesmo-arquivo-grava-so-o-disco-1_2026-10-29T18-19 (execução 20261214-1244)

Prioridade: P2 — o cliente instala so o Disco 1 de uma release francesa/canadense e o console pede o Disco 2.

- **Detectado em:** 2026-10-29 (registrado no bug `pipeline-xex-com-dois-discos-jogaveis-no-mesmo-arquivo-grava-so-o-disco-1_2026-10-29T18-19`, secao "Achado fora do escopo"); confirmado no codigo em 2026-12-14 (codigo da 2.12.150, `3f8c9e0e`).
- **Origem:** `src/server/models/compat.go::ExtractDiscInfo` — `discTagPattern` (L67) e `discTrailingPattern` reconhecem so `disco|disc|disk|dvd|cd`.
- **Classe:** fail (release multidisco entregue pela metade, sem aviso)
- **Complexidade:** media (regex + testes em `models`; consumidores do multidisco: `models.FindCompanionDiscs`, `interfaces/http/handlers.go::enqueueCompanions`, `recordReleaseCompleteness`)

## Sintoma

No catalogo (cache IA/Minerva, `src/server/cache/xbox360.json` e `minerva_xbox360.json`) ha releases nomeadas com o marcador frances:

```
Mass Effect 2 (Canada) (Disque 1) / (Disque 2)
Fallout ... New Vegas - Ultimate Edition (France) (Disque 2)
The Elder Scrolls V - Skyrim - Legendary Edition (France) (Disque 2)
... (Disque 1) (8 nomes distintos com "(Disque N)" nos dois caches)
```

Esses pares aparecem como jogos soltos: escolher o Disco 1 nao enfileira o Disco 2 e nao aparece o aviso de release incompleta.

## Evidencia (codigo)

`compat.go` L67:
`discTagPattern = (?i)\s*[\(\[]\s*(?:disco|disc|disk|dvd|cd)\s*([0-9]+)...`
`discTrailingPattern = (?i)\s+[-_]?\s*\b(?:disco|disc|disk|dvd|cd)\s*([0-9]+)\b`

Nenhum dos dois casa `(Disque 2)`. `ExtractDiscInfo("Mass Effect 2 (Canada) (Disque 2)")` sai com `IsMultiDisc == false`, `DiscNumber == 0`, entao `FindCompanionDiscs` nao acha companheiro e `recordReleaseCompleteness` retorna cedo. (`discSubtitlePattern` ja conhece `disque de jeu`, mas so como subtitulo.)

## Como reproduzir

1. Teste de unidade: `models.ExtractDiscInfo("Mass Effect 2 (Canada) (Disque 2)")` -> esperado `DiscNumber 2, IsMultiDisc true, ReleaseTitle "Mass Effect 2 (Canada)"`; hoje `IsMultiDisc false`.
2. No app: Catalogo, buscar "Mass Effect 2 (Canada) (Disque 1)", instalar com destino local -> a fila recebe so o Disco 1 (sem o Disco 2 nem aviso).

## Resolucao sugerida

Incluir `disque` nas alternativas de `discTagPattern` e `discTrailingPattern` (cuidando para nao casar `disque de jeu` como numero), com teste de tabela em `models` e conferencia de que `FindCompanionDiscs` agrupa o par do Mass Effect 2 (Canada).

Cenario: Cliente escolhe "Mass Effect 2 (Canada) (Disque 1)" no catalogo; o app grava so o Disco 1, termina "pronto" e o console pede o Disco 2.

Por que nao aqui: O bug de origem e de layout do arquivo (dois discos jogaveis no mesmo RAR, `helpers.FindXEXFolder`), ja corrigido na 2.12.119/120; este e outra causa (parse do nome do catalogo em `models/compat.go`), com outro conserto e outro teste.

## Planejamento (pipeline 20261215-0214, 2026-12-15)

**Veredito:** corrigir — 1 task `implementacao` (`reconhecer-disque-n`): acrescentar `disque` aos dois regex de numero de disco de `models/compat.go`.
**Complexidade:** media — o README poe "multidisco" em alta, mas a mudanca e uma palavra em dois regex de `models` com teste de tabela; os consumidores multidisco (`FindCompanionDiscs`, `enqueueCompanions`, `recordReleaseCompleteness`, `handleBrowseReleases`) nao mudam.
**Severidade:** medio — falha so num subconjunto (7 lancamentos franceses/canadenses no catalogo); o cliente recebe metade da release sem aviso, contorno = escolher o outro disco a mao.
**Arquivos a alterar (reserva da onda):**
- `src/server/models/compat.go` — `discTagPattern` e `discTrailingPattern` passam a aceitar `disque`.
- `src/server/models/compat_test.go` — casos `(Disque N)` em `TestExtractDiscInfoAndReleaseTitle`, `TestDiscNumberFromName`, `TestFindCompanionDiscs`/`MissingDiscNumbers`.

### Causa raiz (simbolos abertos: `arquivo::simbolo` — faz X; em erro, Y)

- `src/server/models/compat.go::discTagPattern` (L67) — `(?i)\s*[\(\[]\s*(?:disco|disc|disk|dvd|cd)\s*([0-9]+)...`: nao tem `disque`; `(Disque 2)` nao casa.
- `compat.go::discTrailingPattern` (L69) — mesma alternancia, mesmo buraco.
- `compat.go::discSubtitlePattern` (L86) — tem `disque\s+de\s+jeu` como papel; `\bdisc\b` nao casa "Disque" (o `q` impede a fronteira), entao `(Disque 2)` tambem nao e removido como subtitulo e fica no `ReleaseTitle`.
- `compat.go::ExtractDiscInfo` (L124-185) — sem casamento dos dois regex sai `DiscNumber 0`, `IsMultiDisc false`, `ReleaseTitle` = nome inteiro (com o `(Disque N)`); nao tem caminho de erro (funcao pura).
- `compat.go::FindCompanionDiscs` (L208) — agrupa por `ReleaseTitle` minusculo; com o `(Disque 1)`/`(Disque 2)` dentro do titulo os dois discos tem titulos diferentes -> `len(matches) <= 1` -> devolve so o primario.
- `compat.go::MissingDiscNumbers` (L270) — `!info.IsMultiDisc` -> `nil`: nenhum aviso de release incompleta.
- `interfaces/http/handlers.go::enqueueCompanions` (L801) — call-site do `/trigger`: `companions := models.FindCompanionDiscs(primaryGame, catalog)`; `len(companions) <= 1` -> `return` (nao enfileira o Disco 2). Antes, `recordReleaseCompleteness` (L880) retorna cedo por `!IsMultiDisc`.
- `handlers.go::handleBrowseReleases` (L308) — mesma funcao decide o agrupamento da tela; `len(members) < 2 && !IsMultiDisc` -> `continue`: o par aparece na tela como dois jogos soltos.
- Outros consumidores de `DiscNumberFromName`/`ExtractReleaseTitle` conferidos (melhoram ou nao mudam): `handlers.go` L195 (chave de dedupe do `/games` ganha `:discN`; as duas linhas ja eram distintas porque `disque` nao e token de metadado em `services/cache/matching.go::metadataTitleTokens`), `services/cache/matching.go::titleMatchScore` L46 (pedido com disco 2 deixa de casar bonus de outro disco), `pipeline/disc_layout.go` L35/L70 (so quando o XEX nao declara o disco; Skyrim/Fallout FR Disque 2 passam a achar a linha "content" da `DiscCompatTable`, igual ao `(Disc 2)`), `pipeline/companion_content.go` L37/L580 (pasta da release sem o marcador). Nenhum parser de disco paralelo no renderer: `BrowsePage.tsx` le `/browse/releases`; `localGameScannerService.ts::GENERIC_DISC_NAME_REGEX` e `helpers/multi_disc.go::genericDiscFolderName` sao nome de PASTA de rip, outro uso.

### Provas (comando literal -> resultado)

- `grep -oE '[(\[][A-Za-z]+ [0-9]+( [a-z]+ [0-9]+)?[])]'` sobre `src/server/cache/*.json`, normalizado -> marcadores: `(disc n)` 2352, `(rev n)` 615, `(disco n)` 105, **`(disque n)` 33**, `(volume n)` 18, `(dysk n)` 3, `(build n)` 3. So `disque` e `dysk` sao marcador de disco nao reconhecido.
- Simulacao do parser (regex de `compat.go` reproduzida em Python, `C:\Users\luist\.claude\jobs\b2ea288a\tmp\sim.py`, sobre `xbox360.json` + `minerva_xbox360.json` + `hf_xbox360.json`, 6278 nomes; sem `go build` por regra do pipeline) antes/depois de acrescentar `disque|dysk`: **9 nomes mudam**, todos com `(Disque N)`/`(Dysk N)`. Grupos depois do fix:
  - `Mass Effect 2 (Canada)` -> Disque 1 + Disque 2 (agrupa: corrige o sintoma);
  - `Dragon Age - Inquisition (France) (En,Fr,De,Es,It,Pl,Ru)` -> Disque 1 + Disque 2 (agrupa);
  - `Skyrim - Legendary Edition (France)`, `Fallout - New Vegas - Ultimate Edition (France)` -> so Disque 2 (passa a avisar "falta o Disco 1");
  - `Halo 4 (Canada) (...)` -> so Disque 1 (passa a avisar "falta o Disco 2");
  - `Oblivion - Edition Jeu de L'Annee (France)` -> Disc 1 + Disc 2 + **Disque 2** (dois dumps do Disco 2; ver Hipoteses e Observacoes);
  - `Call of Duty - Ghosts (Poland)` -> Disc 1 + Dysk 1 (so com `dysk`; descartado abaixo).
- Mesma simulacao: grupos com numero de disco repetido ja hoje = 3 (`Mass Effect 3 (Italy)` Disc/Disco, `Star Ocean - The Last Hope (Japan)` Disc 01/Disc 1, `Call of Duty - Ghosts (Japan)`); so com `disque` = 4 (+ Oblivion FR).

### Hipoteses descartadas (e por que)

- **Acrescentar `dysk` (polones) como variante irma:** no catalogo so existe `Call of Duty - Ghosts (Poland) (Dysk 1) (Dysk Z Gra)`, ao lado de `(Disc 1) (Dysk Z Gra)` — nao ha `Dysk 2`. Reconhecer `dysk` nao agrupa nenhum par: so juntaria dois dumps do Disco 1 (o segundo seria baixado em dobro). Ganho nulo, custo real; fora do plano.
- **`sur` no "of N" (`Disque 1 sur 2`):** nenhuma linha do catalogo usa; YAGNI.
- **Mexer em `discSubtitlePattern`:** nao precisa; `(Disque de Jeu)` nao tem numero e continua subtitulo (Ghosts FR `(Disc 1) (Disque de Jeu)` e AW FR `(Disque de Jeu)` nao mudam na simulacao).
- **Deduplicar por numero de disco em `FindCompanionDiscs` nesta demanda** (para o Oblivion FR nao baixar `(Disc 2)` e `(Disque 2)`): e outra causa, ja presente hoje em 3 lancamentos sem `Disque`, e o conserto (qual dump manter) muda lancamentos que este bug nao toca. Registrado como achado lateral `multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21`. Efeito do fix aqui: no Oblivion FR, escolher `(Disc 1)` passa a enfileirar tambem o `(Disque 2)` (dump repetido do Disco 2); escolher `(Disque 2)` passa a trazer o Disco 1 que hoje faltava.

### Tarefas

- [ ] `reconhecer-disque-n` (implementacao) — `src/server/models/compat.go::discTagPattern` e `::discTrailingPattern`: `disque` na alternancia — prova: casos `(Disque N)` em `compat_test.go` (`TestExtractDiscInfoAndReleaseTitle`, `TestDiscNumberFromName`, `TestFindCompanionDiscs`, `MissingDiscNumbers`), vermelhos antes do regex e verdes depois.

### Plano de teste

- **Offline (sem slot):** `go test -count=1 ./models/ ./interfaces/http/ ./services/cache/` em `src/server` (inclui `TestBrowseReleasesGroupsTheSameDiscsTheQueueEnqueues`, que compara a tela com o `FindCompanionDiscs` sobre o catalogo); `go test -count=1 ./...` sem `FAIL` novo.
- **T2 reproducao como o usuario (E2E, no slot):** app da lane (`npm start`), catalogo Xbox 360 padrao (caches empacotados). Catalogo/Browse -> buscar "Mass Effect 2" -> abrir o jogo: na lista de versoes, com o fix aparece **"Mass Effect 2 (Canada)" com "2 Discos incluidos"**; clicar nela -> o dialogo mostra **"Jogo Multidisco (2 Discos)"** com Disco 1 e Disco 2; escolher destino = pasta local da maquina e instalar -> a Fila recebe **os dois** `Mass Effect 2 (Canada) (Disque 1)` e `(Disque 2)`; o console do backend na Home mostra `TRIGGER MULTI-DISC: Auto-enqueuing companion disc 'Mass Effect 2 (Canada) (Disque 2)'`. Cancelar os downloads depois de ver os dois na fila (o jogo tem ~2 x 7 GB; nao precisa terminar). Complemento: `GET /browse/releases?platform=xbox360` traz o release `Mass Effect 2 (Canada)` com `disc_count`/`discs` 1 e 2 e `missing_discs` vazio; o release `Fallout - New Vegas - Ultimate Edition (France)` traz `missing_discs: [1]` e `warning`.
- **Controle positivo:** `deploy --at-base` + `npm start` na pasta da base: a lista de versoes mostra `Mass Effect 2 (Canada) (Disque 1)` e `Mass Effect 2 (Canada) (Disque 2)` como duas versoes soltas, sem "Discos incluidos"; instalar a `(Disque 1)` poe so ela na Fila, sem a linha `TRIGGER MULTI-DISC`; `/browse/releases` nao lista `Mass Effect 2 (Canada)`.
- **T3 regressao direcionada:** (a) "Batman - Arkham Origins (Brazil)" (`Disco N`) e "Lost Odyssey (USA)" (`Disc N`, 4 discos) continuam agrupados na lista de versoes; (b) "Call of Duty - Ghosts (France) (Disc 1) (Disque de Jeu)" continua com subtitulo "Disque de Jeu" e "Call of Duty - Advanced Warfare (France) (Disque de Jeu)" continua jogo de um disco (sem aviso de incompleto); (c) `go test ./...` + `npm --prefix src/electron-app run test:safety` sem `fail` novo. Esperado e conhecido (achado lateral, nao reprova): Oblivion FR passa a listar Disco 2 duas vezes (`(Disc 2)` e `(Disque 2)`).

### Sessoes seguintes

- dev: effort medium, ultrathink nao — troca mecanica de uma palavra em dois regex + testes de tabela; a analise do impacto ja esta aqui.
- teste (Aceitacao em lote): effort medium, ultrathink nao — caminho de UI curto, sinal objetivo (agrupamento na lista e duas entradas na fila).

### Observacoes

- Achado lateral aberto: `multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21` (FindCompanionDiscs nao deduplica por numero de disco; ja afeta ME3 Italy, Star Ocean JP, Ghosts JP; este fix soma o Oblivion FR).

## Roteiro E2E

**Caminho do usuario (T2), app da lane (`npm start`), catalogo Xbox 360 padrao:**
1. Catalogo/Browse -> buscar "Mass Effect 2" -> abrir o jogo.
2. Na lista de versoes: com o fix aparece **"Mass Effect 2 (Canada)" com "2 Discos incluidos"**. Clicar -> o dialogo mostra **"Jogo Multidisco (2 Discos)"** com Disco 1 e Disco 2.
3. Destino = pasta local da maquina; instalar -> a Fila recebe **os dois** `Mass Effect 2 (Canada) (Disque 1)` e `(Disque 2)`; o console do backend na Home mostra `TRIGGER MULTI-DISC: Auto-enqueuing companion disc 'Mass Effect 2 (Canada) (Disque 2)'`. Cancelar os downloads depois de ver os dois na fila (nao precisa terminar).
4. Complemento: `GET /browse/releases?platform=xbox360` traz `Mass Effect 2 (Canada)` com discos 1 e 2 e `missing_discs` vazio; `Fallout - New Vegas - Ultimate Edition (France)` traz `missing_discs: [1]` e `warning`.

**Controle positivo (base, `deploy --at-base` + `npm start` na pasta impressa):** a lista de versoes mostra `Mass Effect 2 (Canada) (Disque 1)` e `(Disque 2)` como duas versoes soltas, sem "Discos incluidos"; instalar a `(Disque 1)` poe so ela na Fila, sem a linha `TRIGGER MULTI-DISC`; `/browse/releases` nao lista `Mass Effect 2 (Canada)`.

**Regressao direcionada (T3):** (a) "Batman - Arkham Origins (Brazil)" (`Disco N`) e "Lost Odyssey (USA)" (4 discos) continuam agrupados; (b) "Call of Duty - Ghosts (France) (Disc 1) (Disque de Jeu)" segue com subtitulo "Disque de Jeu" e "Call of Duty - Advanced Warfare (France) (Disque de Jeu)" segue jogo de um disco, sem aviso de incompleto; (c) `go test -count=1 ./...` em `src/server` e `npm --prefix src/electron-app run test:safety` sem `fail` novo. Esperado e conhecido (achado lateral `multidisco-dois-dumps-do-mesmo-disco-sao-baixados-os-dois_2026-12-15T02-21`, nao reprova): Oblivion FR passa a listar o Disco 2 duas vezes (`(Disc 2)` e `(Disque 2)`).

## Concluída pela prova em 2026-12-16

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.152 (tag `publicado/2.12.152`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Sem `casador`: nada a reabre sozinha; um erro novo vira bug novo na triagem.
