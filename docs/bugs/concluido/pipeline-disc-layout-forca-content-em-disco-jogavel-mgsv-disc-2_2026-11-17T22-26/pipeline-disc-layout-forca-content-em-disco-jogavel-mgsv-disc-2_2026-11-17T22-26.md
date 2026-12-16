---
fecha_por: prova
casador: {texto: "disco de instalacao sem o conteudo que a tabela de compatibilidade espera (TitleID=4B4E085E disco=1)", componente: "xbox-360-companion/pipeline"}
tasks: [TASK-0021, TASK-0028]
versao_minima: 2.12.151
---
# Bug: `resolveISOInstallType` classifica disco jogável (`Metal Gear Solid V: The Phantom Pain - Disc 2`) como `content` e falha com `no content/ dir in ISO`

- **Detectado em:** 2026-11-17 22:26 (triagem do chamado `#232` do painel, sessao `161091405496378@lid`, `cfmota418@hotmail.com`)
- **Origem:** `xbox-360-companion/pipeline` — `src/server/services/pipeline/disc_layout.go::resolveISOInstallType` e `src/server/models/compat.go::DiscCompatTable`
- **Errors (serviço):** `12520` (`2026-11-02T22:43:56`, `pipeline v2.12.123`) e `11420` (`2026-10-23T17:16:48`, `pipeline v2.12.116`)
- **Classe:** fail (rejeicao de disco jogavel apos download completo)
- **Severidade:** **P1 — Alto** (bloqueia por completo a instalacao de `Metal Gear Solid V - The Phantom Pain (USA, Europe) ... (Disc 2)` no Internet Archive e no Minerva depois de baixar gigabytes)
- **Complexidade:** média (`src/server/services/pipeline/disc_layout.go::resolveISOInstallType` + teste unitario com ISO sintetica)
- **Versões:** `v2.12.116` (`11420`) e `v2.12.123` (`12520`); o comportamento permanece identico no `HEAD` atual (`disc_layout.go` linhas 33–51)
- **Reincidência:** relacionado a [[pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console-reincidencia_2026-10-15T15-40]] (Causa raiz #1: `resolveISOInstallType` permite que `rec.InstallType == "content"` sobreponha `layout.HasInstallableContent == false`). Aquele doc trata de GTA V / Alien Isolation e sua T3 propoe falhar cedo quando a tabela diz `content` sem pasta `content/`, o que **manteria** o Disc 2 jogavel de MGSV quebrado em vez de instala-lo como `god`.

## Sintoma, na ordem que o cliente viveu (UTC)

1. **2026-11-02 22:47 (`[165585]`):** cliente do chamado `#232` enviou print da Fila de tarefas do Companion mostrando erro para `Metal Gear Solid V - The Phantom Pain (USA, Europe) (En,Ja,Fr,De,Es,It,Pt,Ru) (Disc 2)`:
   `Download falhou em todas as fontes. Erros: ia: content extract: contentExtract: no content/ dir in ISO | huggingface: jogo nao encontrado`
2. Na telemetria (`errors` + `error_logs`), 3 minutos antes do print (`2026-11-02T22:43:56`, `id=12520`, `pipeline v2.12.123`), o pipeline registrou a cadeia completa:
   - `seq=0`: `ia: content extract: contentExtract: no content/ dir in ISO`
   - `seq=1`: `huggingface: jogo nao encontrado no catalogo`
   - `seq=2`: `minerva: content extract: contentExtract: no content/ dir in ISO`
3. O mesmo erro ja havia ocorrido em `2026-10-23T17:16:48` (`id=11420`, `pipeline v2.12.116`), falhando em `ia`, `minerva` e `minerva (retry)` com `contentExtract: no content/ dir in ISO`.

## Evidência

- **Conversa (`Wpp_proccess`, sessao `161091405496378@lid`):** `[165585]` (02/11 22:47 UTC).
- **Telemetria (`errors` / `error_logs`):** `12520` (`2026-11-02T22:43:56`, `pipeline v2.12.123`) e `11420` (`2026-10-23T17:16:48`, `pipeline v2.12.116`).
- **Codigo aberto:**
  - `src/server/models/compat.go:49`: `DiscCompatTable` contem apenas `{0x4B4E085E, 1}: {InstallType: "content", Notes: "Metal Gear Solid V Disc 1 is the installation/content disc"}`. O Disco 2 (`{0x4B4E085E, 2}`) nao esta na tabela e retorna default `"god"`.
  - `src/server/services/pipeline/disc_layout.go:33-51`:
    ```go
    compatDiscNumber := info.DiscNumber
    if compatDiscNumber == 0 {
        compatDiscNumber = models.DiscNumberFromName(gameName)
    }
    rec := models.DiscCompat(compatTitleID, compatDiscNumber)
    ...
    } else if rec.InstallType == "content" || layout.HasInstallableContent {
        resolved = "content"
    }
    ```
  - `src/server/utils/iso2god.go:1368-1371` (`ProbeISOInstallLayout`) e `iso2god.go:1461-1463` (`ExtractXDVDFSContentToDirWithContext`): ambas procuram `"content"` na raiz XDVDFS via `findInDir`. Como `ExtractXDVDFSContentToDirWithContext` retornou `no content/ dir in ISO`, `layout.HasInstallableContent` era `false`.

## Causa raiz (parcialmente isolada)

**Comprovado no codigo (`disc_layout.go::resolveISOInstallType`):**
1. A linha 49 de `disc_layout.go` aceita `rec.InstallType == "content"` mesmo quando `layout.HasInstallableContent == false`, contrariando o comentario do proprio arquivo (`"The ISO structure probe remains authoritative"`).
2. Como `layout.HasInstallableContent` era `false`, `Metal Gear Solid V ... (Disc 2)` so entrou no ramo `"content"` porque `models.DiscCompat(compatTitleID, compatDiscNumber)` retornou `InstallType: "content"` — ou seja, `compatTitleID` resolveu para `0x4B4E085E` com `compatDiscNumber == 1` apesar de `gameName` declarar `(Disc 2)`.

**Hipótese — não verificada no binário da ISO:**
- O `default.xex` dentro da ISO de `Metal Gear Solid V - The Phantom Pain ... (Disc 2)` (Play Disc, ja que o Disc 1 e apenas instalador) provavelmente declara `DiscNumber = 1` no cabecalho XEX2. Como `disc_layout.go:33-36` prioriza `info.DiscNumber` sobre `models.DiscNumberFromName(gameName)` quando `info.DiscNumber != 0`, o Disc 2 jogavel cai na entrada `{0x4B4E085E, 1}` de `DiscCompatTable` e e forcado para `content` mesmo sem pasta `content/` e com `default.xex` valido (`execErr == nil`).

## Escopo — o que NAO e este bug

- As falhas por lentidao/estagnacao em `Dead Island` (`[165585]`, 02/11) e `Operation Flashpoint: Dragon Rising` (`[169183]`, 06/11) no mesmo chamado `#232`: ocorreram na `v2.12.123`, versao anterior ao fix da `v2.12.124` (`e6ea18d`), e ja estao documentadas em `docs/bugs/no-ar/pipeline-download-falha-em-todas-as-fontes-por-lentidao-e-estagnacao_2026-11-06T16-40/pipeline-download-falha-em-todas-as-fontes-por-lentidao-e-estagnacao_2026-11-06T16-40.md`.
- O bug `pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console-reincidencia_2026-10-15T15-40` (em `open/`): la a T3 trata de disco de instalacao sem `content/` (onde nao ha executavel jogavel e falhar cedo e desejavel); aqui o Disco 2 e jogavel e precisa ser instalado como `god`.

## Como reproduzir

1. Inspecionar o cabecalho XEX2 (`ProbeISODiscInfo`) e a arvore raiz XDVDFS da ISO `Metal Gear Solid V - The Phantom Pain (USA, Europe) (En,Ja,Fr,De,Es,It,Pt,Ru) (Disc 2)` do Internet Archive ou Minerva.
2. Ou enfileirar `Metal Gear Solid V - The Phantom Pain (USA, Europe) (En,Ja,Fr,De,Es,It,Pt,Ru) (Disc 2)` em `xbox360` com `install_type=god`.

## Resolução (vX.Y.Z)

*(Pendente — inspecionar o XEX2 do Disc 2 para confirmar `info.DiscNumber` e ajustar `resolveISOInstallType`: quando `layout.HasInstallableContent == false` e `execErr == nil` com disco jogavel identificado como `Disc 2` pelo nome/catalogo, nao forcar `content` e seguir para `god`)*

**2026-12-03 — efeito de `95748a1` (T3 do doc de reincidência):** o caso deste bug **não foi corrigido**, mas a falha agora sai
em `resolveISOInstallType`, antes da extração, como `disco de instalacao sem o conteudo que a tabela de compatibilidade espera
(TitleID=4B4E085E disco=N): contentExtract: no content/ dir in ISO; raiz da ISO: ...`. O `disco=N` e a raiz listada são a
medição que falta no primeiro critério abaixo: a próxima telemetria deste título diz se o XEX declara disco 1 e se a raiz é a
de um disco jogável. Cair para `god` quando há `default.xex` e não há `content/` **não** foi feito lá: um Disco 1 de GTA V sem
`content/` também tem `default.xex` e viraria o instalador entregue como jogo; a correção daqui precisa distinguir pelo dado
medido, não só pela presença do executável.

## Testes Automatizados

*(Pendente — adicionar teste unitario em `src/server/services/pipeline/disc_layout_test.go` cobrindo ISO jogavel `(Disc 2)` com `TitleID 0x4B4E085E`, `info.DiscNumber == 1` e sem `content/` resolvendo para `god`)*

## Critérios para fechar

- [ ] Confirmar `info.DiscNumber` e raiz da ISO real de MGSV Disc 2 (ou reproduzir com ISO sintetica)
- [ ] Corrigir `resolveISOInstallType` para nao forcar `content` em disco jogavel sem `content/`
- [ ] Teste unitario automatizado cobrindo o caso
- [ ] `go test -count=1 ./...` aprovado em `src/server`

## Planejamento (pipeline 20261214-1244, 2026-12-14)

**Veredito:** corrigir — uma task `implementacao` (`mgsv-disc2-god-pelo-disco-do-nome`): no ramo de falha cedo de
`resolveISOInstallType`, quando o disco do nome contradiz o do XEX e a linha da tabela pelo disco do nome nao e `content`,
o disco jogavel sai GOD em vez de falhar.
**Complexidade:** baixa — um simbolo (`disc_layout.go::resolveISOInstallType`, so o ramo que hoje ja falha) + teste com ISO
sintetica que reaproveita os helpers existentes.
**Severidade:** medio — o jogo (MGSV Disc 2, IA e Minerva) nao instala de jeito nenhum depois de ~7 GB de download, mas so
esse subconjunto de titulos; o resto do pipeline nao e afetado.
**Arquivos a alterar (reserva da onda):**
- `src/server/services/pipeline/disc_layout.go` — a regra nova no ramo de falha cedo
- `src/server/services/pipeline/disc_layout_test.go` — fixture `buildMGSVPlayDiscISO` e 3 casos
- `docs/reference/multi-disc-compatibility.md` — uma linha em "special cases"

### Causa raiz (simbolos abertos)

- `services/pipeline/disc_layout.go::resolveISOInstallType` — `compatDiscNumber := info.DiscNumber` e so cai em
  `models.DiscNumberFromName(gameName)` quando o XEX diz 0; `rec := models.DiscCompat(compatTitleID, compatDiscNumber)`; com
  `rec.InstallType == "content"` e sem `layout.HasInstallableContent`, chama `utils.ProbeISOContentSource` e, em erro, devolve
  `disco de instalacao sem o conteudo que a tabela de compatibilidade espera (TitleID=%08X disco=%d): ...` (falha cedo, desde
  `95748a1`). Chamadores: `pipeline.go:58` (`ProcessLocalISO`), `pipeline.go:305`, `digital.go:195`, `minerva.go:150` — todos
  propagam o erro e o job vai para `Error`.
- `models/compat.go::DiscCompatTable` — `{0x4B4E085E, 1}: content` (MGSV Disco 1 = instalacao); nao ha linha para o disco 2
  (`DiscCompat` devolve o default `god`). `models.GuessTitleIDFromMultiDiscName` conhece "phantom pain" -> `4B4E085E`.
- `models/compat.go::DiscNumberFromName` — `ExtractDiscInfo(name).DiscNumber`; `(Disc 2)` e `[DVD2]` dao 2.
- **Causa, agora medida:** o `Default.xex` do Disc 2 (o disco jogavel) declara `disco=1`. A tabela casa a linha do Disco 1
  (`content`), a ISO nao tem `content/`, e o job falha. A hipotese do doc ("o XEX declara DiscNumber = 1") esta confirmada.
- `requested` nao influi: `resolveISOInstallType` so respeita o pedido quando e `xex`; `ProcessLocalISO` com tipo `xex` nem
  chama a funcao.

### Provas (comando literal -> resultado)

- Telemetria (somente leitura, `chamado.q` da skill `triagem-chamados` do `digitalstoregamesproject`, `/diag/query`):
  `SELECT id, time, user_agent, LEFT(message,600) m FROM errors WHERE (message LIKE '%4B4E085E%' OR message LIKE '%Metal Gear Solid V%' OR message LIKE '%Phantom Pain%') ORDER BY id DESC`
  -> 4 linhas; a nova, `16400` (`2026-12-12T12:35:09`, `pipeline v2.12.145`, ja com a falha cedo):
  `ia: disco de instalacao sem o conteudo que a tabela de compatibilidade espera (TitleID=4B4E085E disco=1): contentExtract: no content/ dir in ISO; raiz da ISO: master/, AvatarAssetPack (13799424 B), $SystemUpdate/, Default.xex (36884480 B), nxeart (577536 B), mgo_x360.xex (27475968 B)`.
  Raiz de disco jogavel (executavel de 36 MB + `mgo_x360.xex` do Metal Gear Online), sem `content/`. Os outros: `12520`/`11420`
  (o sintoma antigo, `no content/ dir in ISO`) e `10668` (Disc 1, estagnacao no IA, outra causa).
- `SELECT * FROM error_logs WHERE error_id=16400` -> 3 linhas: hf "nao encontrado", ia (a acima), minerva "sem fontes ativas
  (seeders: 0)". O IA serve a ISO (o download completou e a sonda leu a raiz).
- Catalogo: `cache/xbox360.json` tem o Disc 2 em `microsoft_xbox360_m_part2`; `cache/minerva_xbox360.json` tambem.

### Hipoteses descartadas (e por que)

- **Cair para GOD sempre que ha `default.xex` e nao ha `content/`:** ja descartada no doc de GTA V (T3): o Disco 1 de GTA V sem
  `content/` tem `default.xex` (disco 1/2) e viraria o instalador entregue como jogo. A regra planejada exige o conflito
  nome x XEX, que o GTA V Disco 1 nao tem.
- **Acrescentar `{0x4B4E085E, 2}: god` na tabela:** nao muda nada — a busca usa o disco 1 que o XEX declara.
- **Preferir sempre o disco do nome ao do XEX:** muda a classificacao de todo disco (inclusive os que hoje funcionam, e nomes
  sem marcador ou com `[DVDn]` errado); a regra fica restrita ao ramo que hoje ja falha com certeza.
- **Caso especial so para MGSV (como o do Blacklist):** funciona, mas a regra geral cobre do mesmo jeito qualquer disco jogavel
  de Alien/BF4/Saints Row/GTA cujo XEX declare o disco errado, sem tocar nos que funcionam.

### Tarefas

- [ ] `mgsv-disc2-god-pelo-disco-do-nome` (`implementacao`) — `disc_layout.go::resolveISOInstallType`, ramo de falha cedo:
  `nameDisc := models.DiscNumberFromName(gameName)`; com `execErr == nil`, `nameDisc != 0`, `nameDisc != compatDiscNumber` e
  `models.DiscCompat(compatTitleID, nameDisc).InstallType != "content"` -> `god` + `Logf`; senao o erro de hoje — teste
  `disc_layout_test.go` com ISO MGSV sintetica (XEX `4B4E085E` disco 1, raiz medida): `(Disc 2)` -> `god` (vermelho antes),
  `(Disc 1)` e nome sem disco -> continua erro; teste do GTA V Disco 1 continua verde.

Nao ha variante irma com task: `handlers.go::handleDiscInfo` (dica da tela do Catalogo) e `helpers.go::isInstallDiscFolder`
(rip XEX) usam a mesma busca pelo disco do XEX, mas nenhum produz falha concreta (o pipeline reclassifica depois do download;
com uma pasta so, `FindXEXFolder` a devolve) — anotados em `## Observacoes` da task.

### Plano de teste

- **Offline (sem slot):** `go test -count=1 ./services/pipeline ./models ./utils` e `./...` em `src/server`; o caso `(Disc 2)`
  vermelho contra o codigo atual; mutacao "god sempre que ha executavel" reprova o teste do GTA V Disco 1.
- **T2 reproducao como o usuario (E2E, no slot):** app da lane (`npm start`), Configuracoes com destino numa pasta local (o bug
  nao depende de FAT32/USB); Catalogo `xbox360` -> `Metal Gear Solid V - The Phantom Pain (USA, Europe) (En,Ja,Fr,De,Es,It,Pt,Ru) (Disc 2)`
  -> Instalar (metodo GOD); acompanhar na Fila. Sinal: com o fix a tarefa termina `Ready` e o destino tem
  `Content/0000000000000000/4B4E085E/00007000/<hash>` (+ `<hash>.data/`); o console do backend mostra a linha
  `DISC LAYOUT [...]` com XEX disco=1 x nome disco=2 -> god.
- **Controle positivo:** `deploy --at-base` e o mesmo caminho na base: a tarefa vai para erro com
  `disco de instalacao sem o conteudo que a tabela de compatibilidade espera (TitleID=4B4E085E disco=1)` e a raiz listada.
- **T3 regressao direcionada:** os testes do `disc_layout_test.go` (GTA V Disco 1 com e sem arvore, AC4 Disc 2 -> xex,
  Batman content sem `default.xex`), `models` (tabela/nomes) e `go test ./...`; `test:safety` do Electron.

### Sessoes seguintes

- dev: effort high, ultrathink nao — logica pequena e localizada, mas no pipeline de classificacao de disco (manual: `high`).
- teste (Aceitacao): download de ~7 GB do IA nas duas arvores; IA fora do ar/estagnado = ambiente, nao reprovacao.

## Roteiro E2E

**Caminho do usuario (T2):** app da lane (`npm start`); Configuracoes com destino numa pasta local vazia (o bug nao depende de FAT32/USB). Catalogo, plataforma `xbox360`, `Metal Gear Solid V - The Phantom Pain (USA, Europe) (En,Ja,Fr,De,Es,It,Pt,Ru) (Disc 2)` -> Instalar com metodo GOD. Acompanhar na Fila ate terminar (download de ~7 GB pelo Internet Archive; Minerva costuma estar sem seeders).

**Sinal do sintoma (controle positivo, `deploy --at-base`):** a tarefa vai para erro com `disco de instalacao sem o conteudo que a tabela de compatibilidade espera (TitleID=4B4E085E disco=1): contentExtract: no content/ dir in ISO; raiz da ISO: master/, ... Default.xex ..., mgo_x360.xex ...`; nada gravado no destino.

**Com o fix:** a tarefa termina `Ready`; o destino tem `Content/0000000000000000/4B4E085E/00007000/<hash>` e `<hash>.data/`; o console do backend na Home mostra a linha `DISC LAYOUT [...]` dizendo XEX disco=1 x nome disco=2 -> god. Sem a mensagem de erro acima.

**Regressao direcionada (T3):** `go test -count=1 ./...` em `src/server` (em especial `services/pipeline/disc_layout_test.go`: GTA V Disco 1 sem arvore continua falhando cedo, com arvore `00000001` continua content, AC4 Disc 2 continua xex) e `npm --prefix src/electron-app run test:safety`, sem fail novo.

**Ambiente:** IA fora do ar, lento ou estagnado no download e ambiente, nao reprovacao; nesse caso o maximo e o teste offline.

## Concluída pela prova em 2026-12-16

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.151 (tag `publicado/2.12.151`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Rede: o `casador` continua vigiando; o erro casado na versão 2.12.151 ou maior devolve a demanda a `aberto/` (EARS-38).
