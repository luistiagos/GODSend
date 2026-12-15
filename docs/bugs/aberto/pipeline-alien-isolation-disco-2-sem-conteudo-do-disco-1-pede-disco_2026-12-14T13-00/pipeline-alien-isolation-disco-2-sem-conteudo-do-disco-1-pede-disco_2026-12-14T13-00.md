---
fecha_por: prova
tasks: [TASK-0038, TASK-0043, TASK-0044]
---
# Alien: Isolation: o disco jogavel e entregue sem conferir o conteudo de instalacao do Disco 1 e o console "pede disco"

- **Origem:** achado lateral do pipeline em pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40 (execução 20261214-1244)

- **Severidade:** P2 - Medio (um titulo; o cliente recebe "Pronto" e o jogo pede o disco no console)
- **Complexidade:** alta (multidisco)

## Sintoma

Cliente do bug de origem (sessao `161091405496378@lid`, 15/10, msg 143512/143514): *"alien isolation nao abre"*,
*"O primeiro ali pede disco"*. Nenhum erro de Alien na telemetria da versao dele (Evidencia 3 do doc de origem).

## O que se sabe (codigo e catalogo, 2026-12-14)

- `src/server/models/compat.go:26`: `{0x5345085E, 1}: {InstallType: "content"}` — o Disco 1 e tratado como disco de
  conteudo quando ele mesmo e baixado.
- `models/compat.go::mandatoryInstallDiscs` (L446) so tem o GTA V (`545408A7`). O Alien saiu dela na correcao
  2.12.102 porque o conjunto de pacotes nao foi verificado; o `AGENTS.md` proibe acrescentar titulo sem o conjunto
  exato. Sem a entrada, `requireInstallContent` nao confere nada e o Disco 2 do Alien vai a "Pronto" com ou sem o
  conteudo do Disco 1 no destino.
- Tabela do Iso2God (r4dius): *"Alien Isolation — Disk 1 — Extract ISO and copy content\0000000000000000\5345085E\00000002
  directory to HDD"*.
- Catalogos empacotados: `cache/minerva_xbox360.json` tem o par `Alien - Isolation (USA, Europe) (...) (Disc 1)
  (Installation Disc)` + `(Disc 2)`, e tambem `Alien - Isolation (USA) (...) (Disc 2)` sem Disco 1 da mesma regiao;
  `cache/xbox360.json` tem o `(USA) (Disc 2)`. Para o `(USA)`, `recordReleaseCompleteness` so avisa que falta o
  Disco 1 (`docs/reference/multi-disc-compatibility.md:46`). HuggingFace: `ALIEN ISOLATION + DUBLAGEM PT BR + DLC
  ( XBOX 360 RGH ).zip` (10,67 GiB) nunca foi inspecionado.

## Cenario

Usuario baixa o Alien: Isolation `(USA) (Disc 2)` (IA) ou o zip PT-BR do HuggingFace para o HD; o Companion termina
"Pronto" e grava so o disco jogavel; no console o jogo pede o disco (sem o `Content/0000000000000000/5345085E/00000002`
do Disco 1 no HD).

## O que falta (antes de qualquer codigo)

1. Medir o conjunto de pacotes do Disco 1 `(USA, Europe) (Installation Disc)`: nomes dos arquivos em
   `content/0000000000000000/5345085E/00000002`, TitleID/tipo/nome STFS (`0x360`, `0x344`, `0x411`) e tamanhos — como
   o T1 do bug de origem fez com o GTA V (ISO do IA exige login; o app tem o login compartilhado).
2. Inspecionar o zip PT-BR do HuggingFace por HTTP Range (traz o conteudo do Disco 1? o `default.xex` e do Alien?).
3. Com o conjunto verificado: voltar o Alien a `mandatoryInstallDiscs` (com `Titles`) e decidir o casamento do
   `(USA) (Disc 2)` com o Disco 1 `(USA, Europe)`.

## Origem / por que nao no bug de origem

Cenario: usuario baixa o Alien: Isolation `(USA) (Disc 2)` ou o zip PT-BR do HuggingFace para o HD; a Fila diz
"Pronto" e o console pede o disco.

Por que nao aqui: o bug de origem (GTA V) corrige a reavaliacao do disco jogavel quando a tarefa do
Disco 1 termina mal; o Alien nem chega a essa regra porque nao esta em `mandatoryInstallDiscs`, e o conserto depende
de medir um conjunto de pacotes que ninguem mediu (download de varios GB com login) — nao e previsivel o bastante
para entrar como variante irma no plano.

## Planejamento (pipeline 20261215-0214, 2026-12-15)

**Veredito:** corrigir — 1 task `implementacao` (`alien-isolation-em-mandatoryinstalldiscs`): o conjunto do Disco 1 que faltava medir foi medido nesta sessão, em duas fontes independentes, e o Alien volta a `mandatoryInstallDiscs`.
**Complexidade:** alta — multidisco (critério de `docs/bugs/aberto/README.md`), embora a mudança de código seja uma entrada de tabela mais testes.
**Severidade:** medio — um título; o cliente recebe "Pronto" e o console pede o disco. Há contorno: baixar o Disco 1 `(USA, Europe)` ou a release PT-BR.
**Arquivos a alterar (reserva da onda):**
- `src/server/models/compat.go`: entrada `0x5345085E` em `mandatoryInstallDiscs`
- `src/server/models/compat_test.go`: fixa o conjunto do Alien
- `src/server/services/pipeline/install_content_alien_test.go` (novo): Disco 2 sem conteúdo é recusado, release com o conteúdo é entregue, renomeação pelo nome STFS
- `AGENTS.md`, `docs/reference/multi-disc-compatibility.md`: doc-sync ("hoje só o GTA V")

### Causa raiz (símbolos abertos)

- `src/server/models/compat.go::mandatoryInstallDiscs` (L446): só tem `0x545408A7`. `RequiresMandatoryInstallDisc(0x5345085E)` devolve `ok=false`.
- `services/pipeline/companion_content.go::requireInstallContent` (L398): a primeira linha é `spec, ok := models.RequiresMandatoryInstallDisc(titleID); if !ok { return nil }`. Para o Alien, nada é conferido e o disco jogável é entregue. Os chamadores são `installCompanionDiscContent` (L296, caminhos XEX), `requireInstallContentForISO` (L379), `pipeline.go:317` e `stage_checkpoint.go::convertAndFinalizeGODResilient` (L501, **primeira linha da função, antes da conversão GOD**). Com a entrada, o Disco 2 sem conteúdo e sem tarefa do Disco 1 na fila (`pendingInstallDiscJob`, L579, que casa só pelo mesmo `ReleaseTitle`) cai no `default` e devolve `release incompleta: ... exige o conteudo de instalacao do Disco 1 em Content/0000000000000000/5345085E/00000002 ... (faltam ...)`. `app/user_error.go` (L39-45) traduz isso para "Baixe também o Disco 1 ...".
- `interfaces/http/handlers.go::recordReleaseCompleteness` (L873): para o `(USA) (Disc 2)`, `FindCompanionDiscs` não acha irmão (o Disco 1 só existe como `(USA, Europe)`). O código só grava o aviso genérico em `IncompleteRelease`, que `LogStatus` anexa ao "Pronto". Esse é o "Pronto" que o cliente vê.
- `companion_content.go::installCompanionDiscContent` (L213) → `nameInstallSet` + `mandatoryPayloadProblem` → `helpers.InstallSetProblem` (`infrastructure/helpers/multi_disc.go:322`): confere **só os nomes listados**. Os 8 DLC `LIVE` com nome de hash na mesma pasta da release PT-BR não atrapalham. `NameInstallSet` usa `Titles` para renomear um pacote que venha com outro nome de arquivo.
- `infrastructure/helpers/helpers.go::isInstallDiscFolder` (L363): com a entrada, um `default.xex` `5345085E` disco 1 também é reconhecido como instalador. Isso não muda nada, porque `DiscCompat {0x5345085E,1}` já dizia `content`.

### Provas (comando → resultado)

1. **Zip PT-BR do HuggingFace** (`luisluis123/xboxrghgames/.../ALIEN ISOLATION + DUBLAGEM PT BR + DLC ( XBOX 360 RGH ).zip`, 11.456.231.152 B, público, aceita Range): diretório central e cabeçalhos STFS lidos por Range (script `zipls.py` do scratchpad da sessão: EOCD64 → diretório central → início de cada membro, deflate inflado só no começo).
   - `DEFAULT.XEX` na raiz (stored): XEX2, execution info `media 7D5B2F26 tid 5345085E disc 2 / 2`;
   - `Content/0000000000000000/5345085E/00000002/`:

     | arquivo | tamanho | magia | tipo | TitleID | nome STFS (`0x411`) | real − declarado |
     |---|---|---|---|---|---|---|
     | `5345085E00000101` | 1.612.718.080 | PIRS | 0x2 | 5345085E | Alien: Isolation Disk Package 1 | 45.056 |
     | `5345085E00000102` | 1.665.073.152 | PIRS | 0x2 | 5345085E | Alien: Isolation Disk Package 2 | 45.056 |
     | `5345085E00000103` | 2.216.198.144 | PIRS | 0x2 | 5345085E | Alien: Isolation Disk Package 3 | 45.056 |
     | `5345085E00000104` |   286.470.144 | PIRS | 0x2 | 5345085E | Alien: Isolation Disk Package 4 | 45.056 |

     mais 8 `LIVE` tipo 0x2 com nome de hash de 42 caracteres (DLC: `Crew Expendable`, `Lost Contact`, `Trauma`, `Corporate Lockdown`, `The Trigger`, `Safe Haven`, `Season Pass`, `Last Survivor`) e um `TUTORIAL.txt`; o TU 2 fica em `dsfdffrqfvwe/TU/`.
   - Conclusão: esta release traz o Disco 1 inteiro ao lado do `default.xex`, no layout `GameRootContentDir`. Ela deve continuar "Pronto" depois do fix (regressão no Roteiro E2E).
2. **Release ZTM** (`archive.org/download/mx360gcxpt1-x360-ztm/Alien.Isolation.USA.X360-ZTM.rar`, 9.110.478.969 B, md5 `9e465a2f63392bba53510db2e98280fd` no `/metadata`; item restrito, lido com o login compartilhado do app, como em `app/ia_auth.go::loginArchiveWithSharedCredentials`, e cabeçalhos RAR5 por Range, script `rarls.py`): `Alien.Isolation.USA.X360-ZTM\Content\0000000000000000\5345085E\00000002\5345085E0000010{1,2,3,4}` com os **mesmos quatro tamanhos byte a byte**, sem DLC. Os membros são comprimidos (método 3), então o cabeçalho STFS não foi lido nesta fonte. Nome e tamanho idênticos numa release de cena independente confirmam o conjunto.
3. **ISO Redump do Disco 1** (`microsoft_xbox360_a_part1/Alien - Isolation (USA, Europe) (...) (Disc 1) (Installation Disc).zip`, 6.243.941.476 B): **não lida até o fim**. Com o login do app, o stream deflate por Range achou a partição **XGD2** (`MICROSOFT*XBOX*MEDIA` em `0xFD90000+0x10000`), mas o IA cortou a resposta (`http.client.IncompleteRead: 10088497 bytes read, 6688719 more expected`) antes da tabela da raiz. Como as provas 1 e 2 já batem byte a byte, a sessão não insistiu. O conjunto do Redump é provado no Roteiro E2E (o Disco 1 `(USA, Europe)` tem de terminar `Ready` com os 4 pacotes). Se os nomes de arquivo diferirem, `NameInstallSet` renomeia pelo título STFS. Se o **número** de pacotes diferir, o job do Disco 1 registra `disco de instalação ... ignorado` e a Aceitação reprova.
4. Catálogos empacotados (`src/server/cache/*.json`): `xbox360.json` tem o `(USA) (Disc 2)` e o `(USA, Europe) (Disc 1) (Installation Disc)`. `minerva_xbox360.json` tem esses dois e mais o `(USA, Europe) (Disc 2)`. `hf_xbox360.json` tem o zip PT-BR e o ZTM `Alien Isolation`. O doc dizia que `xbox360.json` só tinha o `(USA) (Disc 2)`: tem também o Disco 1 `(USA, Europe)`. `/metadata/microsoft_xbox360_a_part1`: Disc 2 `(USA)` = 6.563.075.479 B.

### Hipóteses descartadas

- **Casar `(USA) (Disc 2)` com o Disco 1 `(USA, Europe)` em `FindCompanionDiscs`:** fora desta correção. `recordReleaseCompleteness` e o `AGENTS.md` (`compat.go`, entrada 2.12.86/2.12.87) proíbem casar entre regiões, porque instalaria o disco errado em outros títulos. Com a entrada nova, o caso deixa de terminar "Pronto": vira erro com "Baixe também o Disco 1". O cliente enfileira o `(USA, Europe) (Disc 1)`, que o Companion grava no mesmo destino, e o `(USA) (Disc 2)` refeito passa por "conferido no destino". Uma regra de equivalência entre regiões seria outra demanda.
- **A release PT-BR é a causa do "pede disco" do cliente:** não é, porque ela traz o conjunto inteiro. Se o cliente a baixou numa versão anterior ao `GameRootContentDir` (entrada `[Unreleased]` "XEX com `default.xex` na raiz do arquivo" do bug de origem), o `Content/` ia para `Games/<jogo>/Content/`, e esse defeito já está corrigido. Qual release o cliente baixou continua sem prova (sem print da Fila).
- **Os DLC entram no conjunto obrigatório:** não. São opcionais e ausentes da ZTM, e exigi-los recusaria a ZTM e o Redump.
- **Variante irmã (MGS V `4B4E085E`, Battlefield 4 `454109BA`, Saints Row):** mesmo mecanismo, mas o conjunto de cada um não foi medido e nenhum cliente relatou. Sem cenário concreto, não entram como `ampliacao`; ficam em Observações. MGS V já tem bug próprio (`pipeline-disc-layout-forca-content-em-disco-jogavel-mgsv-disc-2_2026-11-17T22-26`).

### Tarefas

- [ ] `alien-isolation-em-mandatoryinstalldiscs` (`implementacao`): `models/compat.go::mandatoryInstallDiscs` recebe `0x5345085E` (Disco 1, `00000002`, pacotes `5345085E00000101..104`, títulos `Alien: Isolation Disk Package 1..4`). Testes em `models/compat_test.go` e no novo `services/pipeline/install_content_alien_test.go`, e doc-sync em `AGENTS.md` e `multi-disc-compatibility.md`. Prova: os testes novos falham sem a entrada e passam com ela; `go test ./...` fica sem fail novo.

### Plano de teste

- **Offline (sem slot):** testes de unidade da task (Disco 2 `5345085E` sem conteúdo → `release incompleta ... faltam 5345085E00000101...104`; layout PT-BR → entregue; nome de hash com título `Disk Package 3` renomeado; Disco 1 não cobrado pelo próprio conteúdo).
- **T2 (E2E, no slot):** ver `## Roteiro E2E`. Enfileirar `Alien - Isolation (USA) (...) (Disc 2)` para uma pasta local vazia: na base termina "Pronto" sem `Content/.../5345085E`; com o fix termina em erro, com "Baixe também o Disco 1".
- **Controle positivo:** `deploy --at-base` + `npm start` na `cache-<sha12>` com o mesmo passo, que termina `Ready` com o aviso genérico.
- **T3:** no mesmo destino, o par Redump `(USA, Europe)` Disc 1 + Disc 2 → os dois `Ready`, com os 4 pacotes gravados e o Disco 2 "conferido no destino". Depois, `(USA) (Disc 2)` de novo → `Ready`. Num destino novo, o zip PT-BR do HuggingFace → `Ready` com o conteúdo gravado no próprio job. Por fim, `go test ./...` e `test:safety`.

### Sessões seguintes

- dev: effort high, ultrathink sim. A mudança é uma entrada de tabela, mas os testes têm de reproduzir os caminhos de entrega do multidisco (XEX na raiz com `Content/`, ISO/GOD, renomeação), e errar o conjunto recusa releases boas.
- teste (Aceitação em lote): downloads longos (~6 GiB IA, ~10,7 GiB HF). O sinal é texto de estado e arquivos no destino, sem classificação sutil.

### Observações

- MGS V, Battlefield 4 e Saints Row (`DiscCompat` com Disco 1 `content`) seguem fora de `mandatoryInstallDiscs` pelo mesmo motivo que o Alien estava. Cada um precisa da mesma medição (zip/RAR/ISO por Range) antes de entrar.
- `fecha_por: prova`: a Aceitação reproduz nesta máquina o "Pronto" sem o conteúdo e o erro com o fix. O boot no console só o cliente prova. Não há `casador`, porque o defeito não gera erro na telemetria (a tarefa terminava "Pronto").

## Roteiro E2E

### Caminho do usuario (T2)

Estado de partida: app da lane em modo dev (`npm start`), destino **local** = pasta vazia (ex.: `C:\projects\.pg-xbox360\evidencia\<exec>-alien\destino`) registrada como pendrive/HD na tela de destino; nenhum outro job na Fila. O bug nao depende de FAT32/USB (a regra roda sobre o destino lido), entao pasta local substitui o pendrive.

1. Catalogo/Browse, plataforma Xbox 360: buscar `Alien - Isolation` e enfileirar **`Alien - Isolation (USA) (En,Fr,De,Es,It,Pt,Pl,Ru) (Disc 2)`** (IA/Minerva, ~6,1 GiB; Disco 1 da mesma regiao nao existe no catalogo, entao nenhum companheiro e enfileirado: log `MULTI-DISC INCOMPLETO [...]: faltando=[1]`).
2. Esperar o fim do job na Fila.

**Sinal do sintoma (base, controle positivo com `deploy --at-base` + `npm start` na pasta `cache-<sha12>`):** o job termina **`Ready`/"Pronto"** (com o aviso generico de release incompleta) e o destino ganha `Games/...5345085E.../00007000/...` **sem** `Content/0000000000000000/5345085E/00000002`; no console do backend nao aparece `MULTI-DISC [...]: ... release incompleta` nem `conteúdo de instalação do Disco 1`.

**Com a correcao (lane):** o job termina em **`Error`**; a Fila mostra "Esta versão do jogo só funciona com o conteúdo de instalação do Disco 1 ... Baixe também o Disco 1 ..."; o log do backend tem `release incompleta: ... Content/0000000000000000/5345085E/00000002 ... (faltam 5345085E00000101, 5345085E00000102, 5345085E00000103, 5345085E00000104)`; o destino **nao** recebe a pasta do jogo (a exigencia roda antes do laco GOD). `GET /status` (ou a rota da fila) confirma o estado `Error`.

### Regressao direcionada (T3)

Em ordem de prioridade:

1. **O conselho da mensagem funciona e o conjunto bate com o Redump (obrigatorio):** no MESMO destino do passo 1, enfileirar `Alien - Isolation (USA, Europe) (En,Fr,De,Es,It,Pt,Pl,Ru) (Disc 1) (Installation Disc)` (~5,8 GiB; o `(USA, Europe) (Disc 2)` do Minerva entra sozinho como companheiro, `TRIGGER MULTI-DISC`). Esperado: Disco 1 `Ready` com `Content/0000000000000000/5345085E/00000002/5345085E0000010{1,2,3,4}` (tamanhos 1612718080 / 1665073152 / 2216198144 / 286470144) e **nenhum** `disco de instalação ... ignorado` no log; Disco 2 `(USA, Europe)` `Ready` com `conteúdo de instalação do Disco 1 conferido no destino` (ou o aviso de tarefa pendente seguido de `Ready` se rodar antes do Disco 1). Disco 1 `ignorado`/`Error` aqui = o conjunto do Redump difere do medido: reprovar.
2. **`(USA) (Disc 2)` de novo no mesmo destino:** o `.zip` fica retido no cache local, sem novo download. Esperado: `Ready`, com `conteúdo de instalação do Disco 1 conferido no destino`.
3. **Release que traz o Disco 1 junto:** num destino NOVO e vazio, enfileirar `ALIEN ISOLATION + DUBLAGEM PT BR + DLC ( XBOX 360 RGH )` (HuggingFace, ~10,7 GiB; `default.xex` na raiz, disco 2/2, + `Content/0000000000000000/5345085E/00000002` com os 4 PIRS e 8 DLC). Esperado: `Ready`; log `conteúdo de instalação do Disco 1 gravado neste job`; os 4 pacotes no `Content/` do destino e o jogo em `Games/`. Se o tempo nao couber, vai para "falta para close" com o motivo.
4. `go test -count=1 ./...` em `src/server` e `npm --prefix src/electron-app run test:safety`: sem `fail` novo. Inclui os testes de GTA V em `services/pipeline/install_content_test.go`, que nao podem mudar.

O que so o console prova (o Alien dar boot sem pedir disco com os 4 pacotes no HD) fica fora: nao ha console de teste.
