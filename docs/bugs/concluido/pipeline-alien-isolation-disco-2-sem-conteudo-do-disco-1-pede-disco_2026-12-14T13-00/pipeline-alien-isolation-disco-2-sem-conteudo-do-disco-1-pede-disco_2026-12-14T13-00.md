---
fecha_por: prova
tasks: [TASK-0038, TASK-0043, TASK-0044, TASK-0045]
versao_minima: 2.12.152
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

### Nota (2026-12-15, TASK-0044): o T2 depende da prioridade de fontes

A Aceitacao TASK-0043 reprovou porque o controle positivo nao reproduziu. Com a prioridade de fontes padrao
(`huggingface, ia, minerva`), o `Alien - Isolation (USA) (...) (Disc 2)` casa no HF com a release ZTM completa
(`titleMatchScore` 989 contra a chave `alien isolation`), e o job entrega o Disco 1 junto, na base e na lane. O Disco 1
`(USA, Europe)` nao casa no HF (-1) e vai ao IA. A ZTM so entrou no `hf_xbox360.json` em `cc0606e5` (2026-10-22,
2.12.116), depois do relato do cliente (15/10). Na versao dele, o HF nao tinha a ZTM para casar, e o caminho provavel do
`(USA) (Disc 2)` era o IA, que entrega o ISO Redump sem o Disco 1 e terminava "Pronto" (inferencia: a release que o
cliente baixou segue sem prova). Hoje esse caminho so volta com o Internet Archive antes do Hugging Face na
prioridade (Configuracoes, fora do Modo Simplificado) ou com o HF indisponivel.

O fallback (`fallback.go::ProcessGameWithFallback`) trata o `release incompleta` como erro comum e passa ao proximo
provedor. Na lane, o sinal da correcao e o IA recusado antes da conversao GOD, seguido do HF entregando a ZTM com o Disco 1.
O `Error` com "Baixe tambem o Disco 1" so aparece quando todas as fontes se esgotam; ele tem prova de unidade da
TASK-0038. O `## Plano de teste` acima vale com este ajuste. Analise e provas: corpo da TASK-0044, `## Estado`.

## Roteiro E2E

*Reescrito pela TASK-0044 (2026-12-15), depois da Aceitacao TASK-0043, cujo controle positivo nao reproduziu (nota acima).*

### Caminho do usuario (T2)

**Estado de partida:**
- app em modo dev (`npm start`);
- `config.json` do `userData` (`%APPDATA%\xbox-360-companion-electron\config.json`) copiado para a evidencia: este
  roteiro muda `simpleMode` e `providerPriority`, e o original volta no fim;
- destino **local** = pasta vazia (`destino-A`), escolhida em "Pasta no PC";
- nenhum outro job na Fila.

O bug nao depende de FAT32/USB (a regra roda sobre o destino lido), entao a pasta local substitui o pendrive.

1. **Configuracoes**, secao "Modo de Operacao": desmarcar **"Modo Simplificado (Recomendado para usuários leigos)"**.
   Na secao **"Prioridade das Fontes de Download (Catálogo Online)"**, clicar **▲** na linha
   `2. Internet Archive (GOD / ISO)`. A lista fica assim:
   - `1. Internet Archive (GOD / ISO)`
   - `2. Hugging Face (XEX Descompactado)`
   - `3. Minerva Archive (Torrents rápidos)`

   No `config.json`: `"providerPriority": ["ia", "huggingface", "minerva"]`.
2. **Catalogo de Jogos**:
   1. buscar `Alien`;
   2. abrir o card "Alien Isolation";
   3. escolher a versao `Alien - Isolation (USA) (En,Fr,De,Es,It,Pt,Pl,Ru)` ("Incompleto — falta o disco 1");
   4. no aviso "Lançamento incompleto — falta o disco 1", confirmar "Entendi e quero baixar assim mesmo";
   5. escolher "Pasta no PC" e a `destino-A`.
3. Esperar o fim do job na Fila (`GET /queue`).

**Sinal comum (base e lane).** O backend registra, nesta ordem:
- `=== Fallback Pipeline: Alien - Isolation (USA) (En,Fr,De,Es,It,Pt,Pl,Ru) (Disc 2) (xbox360) ===`
- `FALLBACK: Trying provider 'ia' ...`
- `IA Download: ... → Alien - Isolation (USA) (En,Fr,De,Es,It,Pt,Pl,Ru) (Disc 2).zip` (~6,1 GiB)
- `MULTI-DISC INCOMPLETO [...]: faltando=[1]`

Se a primeira fonte tentada for `'huggingface'`, o passo 1 nao gravou: refazer, sem julgar.

**Sinal do sintoma (base: controle positivo com `deploy --at-base` + `npm start` na `cache-<sha12>`):**
- o backend registra `FALLBACK SUCCESS: ia`;
- o job termina `Ready` com "Gravado no dispositivo! — ATENCAO: faltou o disco 1 deste lancamento ..." (o aviso
  generico de release incompleta);
- a `destino-A` tem `Games/<...> - 5345085E/00007000/...` (o GOD do Disco 2) e **nao** tem
  `Content/0000000000000000/5345085E/00000002`.

E o "Pronto" que o cliente recebeu: no console, o jogo pede o disco.

**Com a correcao (lane), mesmo caminho:**
1. O IA baixa o mesmo ISO, e o job o recusa antes da conversao GOD: `FALLBACK ERROR: ia falhou para Alien - Isolation
   (USA) (...) (Disc 2): release incompleta: ... exige o conteudo de instalacao do Disco 1 em
   Content/0000000000000000/5345085E/00000002 ... (faltam 5345085E00000101, 5345085E00000102, 5345085E00000103,
   5345085E00000104) — alternando provedor`.
2. A cadeia passa ao Hugging Face, que entrega a release ZTM com o Disco 1. O backend registra
   `FALLBACK: Trying provider 'huggingface'`, depois
   `MULTI-DISC [...]: conteúdo de instalação do Disco 1 gravado neste job (Content/0000000000000000/5345085E/00000002)`
   e por fim `FALLBACK SUCCESS: huggingface`.
3. O job termina `Ready` com "Gravado no dispositivo!", **sem** o aviso de disco faltando.
4. A `destino-A` tem `Content/0000000000000000/5345085E/00000002/5345085E0000010{1,2,3,4}`, com os tamanhos
   1612718080 / 1665073152 / 2216198144 / 286470144. **Nao** tem pasta `00007000` do GOD do ISO recusado: o jogo vem da
   ZTM, como XEX em `Games/`.

**Reprovar se, na lane:**
- o `(USA) (Disc 2)` registra `FALLBACK SUCCESS: ia` e a `destino-A` fica sem o `Content/.../00000002` (o sintoma); ou
- o `Ready` final nao tem os 4 pacotes.

Pela UI, com o catalogo atual, o HF sempre resgata o Disco 2. O `Error` com "Baixe tambem o Disco 1" so aparece quando
todas as fontes se esgotam. Ele tem prova de unidade: `TestPlayableAlienDisc2WithoutInstallDiscIsRejected` e
`TestPlayableAlienISORequiresInstallContent`, em `services/pipeline/install_content_alien_test.go`.

### Regressao direcionada (T3)

Use a mesma prioridade do T2 (IA primeiro), salvo onde o passo diz outra. Em ordem de prioridade:

1. **O conselho da mensagem funciona e o conjunto bate com o Redump (obrigatorio).**
   - Num destino NOVO e vazio (`destino-B`), enfileirar
     `Alien - Isolation (USA, Europe) (En,Fr,De,Es,It,Pt,Pl,Ru) (Disc 1) (Installation Disc)` (~5,8 GiB). O HF nao casa
     o Disco 1, entao ele vem do IA.
   - O `(USA, Europe) (Disc 2)` entra sozinho como companheiro (`TRIGGER MULTI-DISC`). No IA ele casa por aproximacao
     com o ISO `(USA) (Disc 2)`; se vier de outra fonte, tambem serve.
   - Esperado no Disco 1: `Ready`, com os 4 pacotes em `destino-B/Content/0000000000000000/5345085E/00000002`, com os
     nomes e tamanhos do T2.
   - Esperado no Disco 2: `Ready` com `conteúdo de instalação do Disco 1 conferido no destino`. Se ele rodar antes de o
     Disco 1 terminar, vem primeiro o aviso `ainda sera gravado pela tarefa "...(Disc 1) (Installation Disc)"` e depois
     o `Ready`.
   - Reprovar se o Disco 1 terminar `Error` ou se os pacotes tiverem outros nomes ou tamanhos: o conjunto do Redump
     difere do medido.
2. **`(USA) (Disc 2)` de novo, na `destino-B`.** Esperado: `FALLBACK SUCCESS: ia`, com
   `conteúdo de instalação do Disco 1 conferido no destino`, e `Ready` sem aviso.
3. **Release que traz o Disco 1 junto (zip PT-BR).**
   - Antes, devolver a ordem padrao: **▼** no Internet Archive, para `huggingface, ia, minerva`.
   - Num destino NOVO (`destino-C`), enfileirar `ALIEN ISOLATION + DUBLAGEM PT BR + DLC ( XBOX 360 RGH )` (HF,
     ~10,7 GiB).
   - Esperado: `Ready`, `conteúdo de instalação do Disco 1 gravado neste job`, os 4 pacotes no `Content/` e o jogo em
     `Games/`.
   - Se nao houver tempo, este passo vai para "falta para close", com o motivo. A ZTM do T2 na lane ja prova o layout
     "release com o Disco 1 junto".
4. `go test -count=1 ./...` em `src/server` e `npm --prefix src/electron-app run test:safety`: sem `fail` novo. Inclui os
   testes de GTA V em `services/pipeline/install_content_test.go`, que nao podem mudar.

No fim, devolver o `config.json` original.

O que so o console prova (o Alien dar boot sem pedir disco, com os 4 pacotes no HD) fica fora: nao ha console de teste.

## Concluída pela prova em 2026-12-16

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.152 (tag `publicado/2.12.152`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Sem `casador`: nada a reabre sozinha; um erro novo vira bug novo na triagem.
