# Release multidisco com dois dumps do mesmo disco no catalogo enfileira os dois (download dobrado do mesmo disco)

- **Origem:** achado lateral do pipeline em multidisco-release-com-disque-n-frances-nao-agrupa-os-discos_2026-12-14T13-10 (execução 20261215-0214)

Prioridade provisoria: P3 — download e gravacao repetidos (varios GB) do mesmo disco; o jogo nao quebra.

## O que se viu

`models.FindCompanionDiscs` (`src/server/models/compat.go`) junta toda linha do catalogo com o mesmo
`ReleaseTitle` e devolve todas, sem deduplicar por `DiscNumber`. `interfaces/http/handlers.go::enqueueCompanions`
enfileira cada nome diferente do primario (so pula o que ja esta em `JobQueue`, chave = nome). Quando o catalogo
tem dois dumps do mesmo disco com nomes diferentes, os dois sao baixados e gravados.

Simulacao do parser atual (regex de `compat.go` reproduzida em Python sobre `src/server/cache/xbox360.json`,
`minerva_xbox360.json`, `hf_xbox360.json`; 6278 nomes) — grupos com numero de disco repetido hoje:

- `Mass Effect 3 (Italy) (En,Ja,Fr,De,Es,It,Pl,Ru)`: `(Disc 1)`, `(Disco 1)`, `(Disc 2)`, `(Disco 2)`
- `Star Ocean - The Last Hope (Japan)`: `(Disc 01)`/`(Disc 1)`, `(Disc 02)`/`(Disc 2)`, `(Disc 03)`/`(Disc 3)`
- `Call of Duty - Ghosts (Japan)`: `(Disc 1) (Game Disc) (Fukikaeban)` e `(Jimakuban)`; `(Disc 2) (Install Disc)` e `(... ) (Fukikaeban)`

Com o conserto de `multidisco-release-com-disque-n-frances-nao-agrupa-os-discos_2026-12-14T13-10` (que passa a
reconhecer `(Disque N)`), entra mais um: `Elder Scrolls IV, The - Oblivion - Edition Jeu de L'Annee (France)` com
`(Disc 2)` e `(Disque 2)` na Minerva.

Cenario: Cliente escolhe "Mass Effect 3 (Italy) (En,Ja,Fr,De,Es,It,Pl,Ru) (Disc 1)" no catalogo; a fila recebe
tambem "(Disco 1)", "(Disc 2)" e "(Disco 2)" (log `TRIGGER MULTI-DISC: Auto-enqueuing companion disc` tres vezes),
baixa e grava cada disco duas vezes. A tela `/browse/releases` lista os quatro como discos do mesmo lancamento.

Por que nao aqui: o bug de origem e o parse do marcador frances `(Disque N)` no nome (regex de
`ExtractDiscInfo`); este e outra causa (falta de deduplicacao por numero de disco em `FindCompanionDiscs`), com
outro conserto (escolher um dump por disco, com regra de preferencia) que muda o comportamento de lancamentos que
o bug de origem nao toca.
