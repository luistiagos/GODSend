---
fecha_por: dono
casador: {texto: "release incompleta: GTA V MOD DARK V25", componente: "xbox-360-companion/pipeline"}
tasks: [TASK-0020]
versao_minima: 2.12.151
movido_por: agente - 2026-12-31 - "ebad21d e TASK-0020 (0069be3) em publicado/2.12.151; falta o boot da DARK no console"
---
# Bug: conjunto de instalação do Disco 1 é conferido pelo nome do arquivo e recusa os mesmos pacotes com nome de hash

## Status

- **Corrigido e publicado em:** 2026-12-13 (`ebad21d`, `v2.12.150`), medido ponta a ponta em 2026-12-14 (`TASK-0020`, `0069be3`) e publicado desde `publicado/2.12.151` até `publicado/2.12.171`.
- **Onde:** `src/server/models/compat.go::mandatoryInstallDiscs`, `src/server/infrastructure/helpers/multi_disc.go::NameInstallSet`, `src/server/services/pipeline/companion_content.go::nameInstallSet`.
- **Evidência:** seção "Medição de ponta a ponta da DARK V25 (2026-12-14, TASK-0020)" abaixo e `src/server/services/pipeline/install_set_names_test.go`.
- **Falta para `concluido/`:** confirmar o boot da DARK V25 em console real (T1).

- **Detectado em:** 2026-10-16 (T4 de [pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console-reincidencia_2026-10-15T15-40](../pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40/pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40.md))
- **Origem:** `xbox-360-companion/pipeline`: `models/compat.go::mandatoryInstallDiscs`,
  `infrastructure/helpers/multi_disc.go::InstallSetProblem` / `::LocalPackageProbe`,
  `services/pipeline/companion_content.go::mandatoryPayloadProblem` / `::requireInstallContent` / `::destinationInstallContentProblem`
- **Errors (serviço):** nenhum consultado
- **Classe:** fail (release válida recusada)
- **Severidade:** P2 - Médio. O job falha com mensagem errada ("não veio no arquivo baixado") depois de um download de ~16 GB.
  Não entrega jogo quebrado.
- **Complexidade:** média
- **Versões:** 2.12.110 e 2.12.111 (código lido em `2d58c66`)

## Sintoma

As entradas `GTA V MOD DARK V25 ( XBOX 360 RGH _ XPLOIT ).zip` (16,61 GiB) e `GTA 5 PT-BR + DLC + TU + SAVE 100 % .GOD`
(21,96 GiB) do catálogo HuggingFace (`luisluis123/xboxrghgames`) trazem os quatro pacotes do Disco 1 de GTA V. Num destino que
ainda não tem esses pacotes, a pipeline recusa a release com
`release incompleta: ... exige o conteudo de instalacao do Disco 1 em Content/0000000000000000/545408A7/00000002, que nao veio no arquivo baixado nem esta no destino (faltam 545408A700000000, ...)`.
Isso é previsto pelo código; não foi reproduzido de ponta a ponta.

A PT-BR saiu do app em `2d58c66`, porque o `default.xex` da raiz dela é do Sleeping Dogs. A DARK continua listada.

## Evidência

Medido em T4 por HTTP Range, lendo o diretório central do zip e os primeiros 4 KiB de cada membro (scripts `t4/zipls.py` e
`t4/hdr.py` no scratchpad daquela sessão, descritos na seção T4 do bug de origem):

| membro em `Content/0000000000000000/545408A7/00000002/` (DARK e PT-BR, idênticos) | magia | TitleID | tipo | nome STFS | bytes |
|---|---|---|---|---|---|
| `2EFC46BF02E0B126A64A81D0C915514661A2D5CD54` | PIRS | 545408A7 | 0x2 | `gtav - part0` | 2.146.643.968 |
| `03C98730D46C8F9CE6A79F6BA75802AC3C6DA21E54` | PIRS | 545408A7 | 0x2 | `gtav - part1` | 2.147.262.464 |
| `96CC1A6939BCD6EF4F0522A1E039EEBC294E354454` | PIRS | 545408A7 | 0x2 | `gtav - part2` | 2.146.807.808 |
| `85C21A6E9328BAB01B957E8FBD1C6A3B64E83FBA54` | PIRS | 545408A7 | 0x2 | `gtav - part3` | 1.817.518.080 |

Os tamanhos são idênticos, byte a byte, aos de `545408A70000000[0-3]` gravados pelo Disco 1 Redump em T1 e aos da release
Definitive, que usa os nomes `545408A70000000[0-3]`. Ao lado, na mesma pasta, ficam 12 DLC `LIVE` com nomes de hash do mesmo
formato.

## Causa raiz

**Comprovado pelo código:**

1. `models/compat.go::mandatoryInstallDiscs` (L443-447) descreve o conjunto por nome de arquivo:
   `"545408A700000000"` ... `"545408A700000003"`.
2. `helpers/multi_disc.go::InstallSetProblem` (L222-239) pergunta cada nome ao `probe`, e `::LocalPackageProbe` (L243-258) só
   acha arquivo com aquele nome (`strings.EqualFold(entry.Name(), name)`). Os pacotes com nome de hash dão `faltam ...`, mesmo
   que `InstallPackageProblem` (L187-214), que confere magia, TitleID, tipo e tamanho pelo cabeçalho, os aprovasse.
3. `pipeline/companion_content.go::installCompanionDiscContent` (L74-82): `mandatoryPayloadProblem` devolve esse problema e o
   payload inteiro é **ignorado**, inclusive as 12 DLC da mesma pasta. Depois, `requireInstallContent` (L192-225) não acha o
   conjunto em `delivered` e lê o destino. Se não estiver lá, `return fmt.Errorf("release incompleta: ...")`.

O comentário de `InstallPackageProblem` diz "Identity comes from the header, never from the file name". O conjunto, porém, é
endereçado por nome.

**Não provado:**

- **Se o console aceita os pacotes com nome de hash.** O que o instalador do disco grava é `545408A70000000x` (ZTM, Redump em
  T1, Definitive). Se o jogo abre o conteúdo por enumeração (`XContentCreateEnumerator`), o nome não importa. Se o jogo abre
  por nome, gravar com o nome de hash entrega um jogo que trava. Isso decide entre a correção A e a B abaixo e precisa ser
  medido antes de qualquer código.
- O que `destinationInstallContentProblem` faz com um destino que já tem os pacotes com nome de hash. Ele usa o mesmo probe
  por nome (abrir antes de corrigir).

## Hipóteses descartadas

- **Pacote truncado ou de outro jogo:** descartada. Cabeçalho `PIRS`, TitleID `545408A7`, tipo `0x2`, nome `gtav - partN` e
  tamanho idêntico ao do disco retail.

## Correção planejada

| # | o quê | onde | prova |
|---|---|---|---|
| T1 | Medir no console: com o GOD 2/2 instalado, o jogo abre com os 4 PIRS sob nomes de hash? | console do dono | boot passa da tela de carregamento, ou não |
| T2a | (se T1 abrir) identificar o conjunto pelo cabeçalho: um pacote do conjunto é qualquer arquivo da pasta com TitleID/tipo certos e nome STFS `gtav - partN`, N = 0..3 | `models/compat.go` (descrever as partes), `helpers/multi_disc.go::InstallSetProblem`/`LocalPackageProbe`, probe FTP do destino | teste com a pasta da DARK sintética (cabeçalhos reais, nomes de hash): o conjunto passa; contra o código atual dá `faltam` |
| T2b | (se T1 não abrir) gravar cada parte com o nome canônico `545408A70000000N`, escolhido pelo nome STFS | `installCompanionDiscContent` / `InstallContentLocal` / FTP `TransferContent` | teste: destino recebe `545408A70000000[0-3]` a partir dos nomes de hash |
| T3 | Não descartar as DLC da pasta quando o conjunto é recusado | `installCompanionDiscContent` | teste: payload com conjunto incompleto + DLC → DLC gravadas, ou documentar por que não |

## Tasks
| # | task | commit | estado | modelo | revisao |
|---|---|---|---|---|---|
| T1 | medir no console os PIRS com nome de hash | -- | -- | -- | -- |
| T2 | conjunto pelo cabeçalho (a) ou nome canônico na gravação (b) | `ebad21d` | feito (T2b), 2.12.150 | opus 5.5 | -- |
| T3 | DLC da pasta do conjunto recusado | -- | caso DARK resolvido por T2b; geral em aberto | -- | -- |

## Critérios para fechar
- [ ] T1 medido no console
- [ ] DARK V25 instala num destino vazio e dá boot (ou sai do catálogo, se T1 mostrar que não há como)
- [ ] Teste automatizado com os nomes de hash reais

## Passagem para a próxima sessão (2026-12-13)

Origem: a análise da reincidência "GTA V não funciona" de 13/12, no
[doc do GTA V multidisco](../pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40/pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40.md),
seção "Análise da reincidência", item 2 do "O que deve ser feito". O dono pediu para passar esse item a uma sessão nova.

**Estado em 13/12 (HEAD `7245e3d` + esta edição):**

- Este bug não tem nenhum commit. A DARK V25 continua no catálogo do app (`api/rom/list?system=xbox360rgh`, 13/12) e é um dos
  quatro "GTA V" entre os quais os clientes ficam em dúvida (conversas 236497, 231661).
- O bug irmão da Definitive (`default.xex` na raiz esconde o `Content/` ao lado) **já está corrigido e publicado** (`a108ebc`, `d9ebfc7`,
  `a0d1a09` e `ae9cf2f` são ancestrais de `ecb0e05`, a 2.12.149). Não refazer esse trabalho e não filtrar a Definitive.
- Na janela de 20/11 a 13/12 a telemetria não tem nenhum erro da DARK "release incompleta". Só há 15315 (espaço, build sem versão) e
  14402 (USB, build sem versão). O defeito continua previsto pelo código, sem reprodução de campo.

**Próximo passo exato, em ordem:**

1. **Definitive, medição (sem código):** fazer o passo que falta no fim do doc
   [pipeline-xex-com-default-xex-na-raiz...](../pipeline-xex-com-default-xex-na-raiz-do-arquivo-nao-ve-o-content-ao-lado_2026-10-16T06-24/pipeline-xex-com-default-xex-na-raiz-do-arquivo-nao-ve-o-content-ao-lado_2026-10-16T06-24.md):
   backend do HEAD isolado (mesma receita da seção T1 do doc do GTA V: `GODSEND_HOME` no scratchpad, porta própria,
   `GODSEND_ERROR_REPORTING=0`), job da Definitive até `Ready`, com os 4 PIRS em `Content/0000000000000000/545408A7/00000002/` no
   destino. São ~16,3 GiB de download e ~17,3 GB livres no destino. Registrar o resultado naquele doc.
2. **DARK, T2b (código), sem depender de T1:** o nome canônico `545408A70000000N` é o que o instalador retail grava (Redump em T1,
   ZTM, Definitive). Gravar com ele funciona qualquer que seja a resposta de T1, então T2b pode entrar antes da medição no console.
   Abrir antes de desenhar: `models/compat.go::mandatoryInstallDiscs`, `helpers/multi_disc.go::InstallSetProblem` /
   `::LocalPackageProbe` / `::InstallPackageProblem`, `pipeline/companion_content.go::installCompanionDiscContent` /
   `::mandatoryPayloadProblem` / `::requireInstallContent` / `::destinationInstallContentProblem`, e os gravadores (`InstallContentLocal`,
   FTP `TransferContent`). As linhas citadas acima são de `2d58c66` e podem ter mudado. Conferir também o caminho GOD da DARK (só
   `Content/`, sem `default.xex`), que é diferente do da Definitive.
   - Teste que prova: pasta sintética com os 4 PIRS com nomes de hash (cabeçalho real: `PIRS`, TitleID `545408A7`, tipo `0x2`, nome STFS
     `gtav - partN`) → o destino recebe `545408A70000000[0-3]` e o job não dá "release incompleta". Contra o código atual dá `faltam`.
   - T3 (DLC da pasta recusada) entra junto se sair barato. Se não, fica registrado.
3. Regras do repo para a parte operacional: bump de versão nos 4 lugares + `CHANGELOG.md` `[Unreleased]`; checklist doc-sync; commit
   por pathspec (nunca `git add`); `graphify update .` depois de mexer no código.

## Análise T2b (2026-12-13, HEAD `d962383`)

**Símbolos abertos:**

- `models/compat.go::mandatoryInstallDiscs` (L443): o conjunto continua descrito só por nome de arquivo (`Packages`).
- `helpers/multi_disc.go::InstallSetProblem` (L238) / `::LocalPackageProbe` (L259): probe por nome (`EqualFold`); sem achar, `faltam`.
  `::InstallPackageProblem` (L203) lê até `0x3AD` (magia, TitleID `0x360`, tipo `0x344`, tamanhos). O nome STFS fica em `0x411`
  (UTF-16BE, 0x80 bytes; mesmo offset que T4 usou para ler `gtav - partN` da DARK). Nada no repo lê esse campo hoje.
- `pipeline/companion_content.go::installCompanionDiscContent` (L213): para cada payload, `mandatoryPayloadProblem` (L302); com problema,
  `continue` (o payload inteiro, DLC inclusive, é ignorado); no fim `requireInstallContent` (L370) → `release incompleta` se o destino
  local/FTP também não tem o conjunto **pelo nome**.
- Gravadores: `local_install.go::InstallContentLocal` (L171) → `copyTreeLocal` pelo caminho relativo; `ftp/client.go::TransferContent`
  (L430) → `filepath.Walk` + nome relativo. Os dois gravam o nome que o arquivo tem na origem.
- Caminho da DARK (só `Content/`, sem `default.xex`): `huggingface.go` L188-197 → `FindGODPackage(extDir)` acha o GOD em `00007000`,
  `installCompanionDiscContent(gameName, extDir, godDir, "", conn)` → o `00000002` vira payload (fora do `godDir`) e cai no item acima.
- Todo `extDir`/`gameFolder` que chega a `installCompanionDiscContent` é scratch de extração (HF/IA/Minerva/digital: `extDir` do arquivo
  baixado; ISO → XEX: `outputRoot/<safe>_xex`). Nenhum chamador passa pasta do usuário.

**Desenho:** renomear no scratch, antes da conferência, cada pacote do conjunto que esteja com outro nome para o nome canônico, escolhido
pelo cabeçalho (magia `LIVE`/`PIRS`/`CON `, TitleID, tipo e **nome STFS** `gtav - partN`). Os dois gravadores, `requireInstallContent` e a
deduplicação passam a ver `545408A70000000N` sem mudar. Pacote canônico já presente não é tocado; dois candidatos para a mesma parte não
são renomeados (fica `faltam`, como hoje). As 12 DLC `LIVE` da mesma pasta seguem com o payload, que deixa de ser recusado: o caso da
DARK de T3 sai junto. T3 no geral (conjunto de fato incompleto + DLC) fica como está.

**Hipóteses descartadas:** (1) mapear por tamanho: os tamanhos batem com o retail, mas não são chave (uma DLC poderia coincidir);
(2) mapear no gravador (renomear no destino): exigiria o mapa em `copyTreeLocal`, `TransferContent` e `requireInstallContent`; renomear
na origem muda um ponto só; (3) aceitar nomes de hash no conjunto (T2a): depende de T1 no console.

**Teste que prova:** `services/pipeline`: pasta GOD sintética da DARK (`00007000` + `00000002` com 4 PIRS de nome de hash, nome STFS
`gtav - partN`, e uma DLC LIVE) → destino recebe `545408A70000000[0-3]` e a DLC, sem erro; contra o código atual, `faltam`.

## Correção aplicada — T2b (2026-12-13, 2.12.150, sem versão publicada)

- `helpers/multi_disc.go::NameInstallSet` (novo) + `installPackageIdentityProblem` (identidade extraída de `InstallPackageProblem`, sem
  mudar o comportamento) + `installPackageTitle` (nome STFS em `0x411`). `models/compat.go`: campo `Titles` (`gtav - part0..3`).
  `pipeline/companion_content.go::nameInstallSet` roda antes de `mandatoryPayloadProblem`; `mandatorySpec` é o lookup que os dois usam.
- Testes (`services/pipeline/install_set_names_test.go`): `TestInstallSetUnderHashNamesIsWrittenUnderTheInstallerNames` (GOD + 4 PIRS
  com os nomes de hash reais da DARK + 1 DLC LIVE → destino com `545408A70000000[0-3]` e a DLC, sem os nomes de hash) e
  `TestTwoCandidatesForOnePartAreNotGuessed`. **Mutação** (chamada de `nameInstallSet` comentada): o primeiro reprova com o erro de campo,
  `release incompleta: GTA V MOD DARK V25 exige ... (faltam 545408A700000000, ..., 545408A700000003)`. Restaurado: verde.
  `go test ./models ./infrastructure/helpers ./services/pipeline` verde; `go build ./...` ok.
- **Não medido:** a DARK de ponta a ponta (16,6 GiB) e o boot no console (T1). O destino que já tem os pacotes com nome de hash
  (`destinationInstallContentProblem`) continua conferido só pelo nome canônico, de propósito: o job grava o conjunto com o nome canônico.

**Execução da passagem (2026-12-13, mesma data):** passo 1 feito: a Definitive instala de ponta a ponta no código da 2.12.149 (`Ready`, 4 PIRS `545408A70000000N` com nome STFS `gtav - partN`; detalhes no doc dela, seção "Medição de ponta a ponta"). Passo 2 feito: T2b em `ebad21d` (2.12.150). Próximo: publicar a 2.12.150 (dono), medir a DARK de ponta a ponta no build novo (~16,6 GiB), e T1 / boot no console.

**Frase de abertura da sessão anterior:** "Leia a seção 'Passagem para a próxima sessão (2026-12-13)' de
`docs/bugs/aberto/pipeline-conjunto-de-instalacao-do-disco-1-conferido-pelo-nome-recusa_2026-10-16T06-24/` e execute os passos 1 e 2."

## Planejamento (pipeline 20261214-1244, 2026-12-14)

**Veredito:** corrigir, já corrigido em código — o T2b está no `origin/main` (`ebad21d`, 2.12.150, ancestral do HEAD `3f8c9e0`;
nenhum commit em `src/server` depois dele). Resta **uma task `analise`**, `medir-dark-v25-ponta-a-ponta`: medir a DARK de ponta a
ponta com o arquivo real e registrar aqui. Sem task de código: não há o que implementar (ver T3 abaixo).
**Complexidade:** média — medição do pipeline de download/extração/gravação (16,6 GiB), sem mudar código.
**Severidade:** médio — release válida recusada depois de ~16 GB de download, só nesta entrada do catálogo; não entrega jogo quebrado.
**Arquivos a alterar (reserva da onda):** nenhum (a task não muda código; escreve só este doc e a evidência).
**fecha_por:** `dono` — o último critério ("dá boot") só o console prova, e não há console de teste. A medição desta execução cobre o
"instala num destino vazio". `casador`: `release incompleta: GTA V MOD DARK V25` em `xbox-360-companion/pipeline` (a mensagem que
`fallback.go::ProcessGameWithFallback` reporta com o erro de `requireInstallContent`); a recusa da DARK numa versão com o fix reabre.

### Causa raiz (símbolos abertos no HEAD `3f8c9e0`)

- `pipeline/companion_content.go::installCompanionDiscContent` (L213): L229 chama `s.nameInstallSet` antes de
  `mandatoryPayloadProblem` (L230); com problema, `continue` (L236) e o payload inteiro é pulado; no fim, `requireInstallContent`
  (L398) → `release incompleta` (L425) se o destino lido não tem o conjunto.
- `::nameInstallSet` (L328) → `helpers/multi_disc.go::NameInstallSet` (L270): renomeia no scratch o único candidato por parte, pelo
  cabeçalho (identidade + nome STFS `titles[i]`); nome canônico presente não é tocado; dois candidatos = não renomeia. Em erro de
  `os.Rename`, devolve o erro e o chamador só loga: a conferência seguinte dá `faltam` (o comportamento antigo, sem jogo quebrado).
- `models/compat.go::mandatoryInstallDiscs` (L446): `Packages` + `Titles` (`gtav - part0..3`).
- Chamadores de `InstallSetProblem`/`LocalPackageProbe` (grep em `src/`): só `mandatoryPayloadProblem` (após o rename) e
  `destinationInstallContentProblem`/`ftpInstallSetProblem` (o destino, de propósito pelo nome canônico, que é o que o job grava).
  `helpers.go::isInstallDiscFolder` (L368) usa só `RequiresMandatoryInstallDisc` por TitleID/disco: não depende de nome. Nenhuma
  variante irmã a ampliar.
- O erro chega à telemetria: `fallback.go::recordError` marca `reportable` (não é ausência de catálogo) e L290 reporta
  `Download falhou em todas as fontes para <jogo> ...: <erro>`.

### Provas (comando literal -> resultado)

- `git merge-base --is-ancestor ebad21d HEAD` → ancestral; `git log --oneline ebad21d..HEAD -- src/server` → vazio.
- `grep -rn "InstallSetProblem\|LocalPackageProbe\|mandatoryPayloadProblem\|nameInstallSet\|RequiresMandatoryInstallDisc" src --include=*.go`
  → os chamadores listados acima, nada mais.
- `df -h /c` → 641 GB livres (a medição precisa de ~35 GB: zip + extração + destino).

### Hipóteses descartadas (e por que)

- **T3 geral como task de código** (conjunto de fato incompleto + DLC na mesma pasta → as DLC são puladas junto): não há release
  conhecida nesse formato (a DARK era o único caso, e o T2b o resolve; a PT-BR saiu em `2d58c66`), e o `continue` é de propósito
  (gravar um conjunto incompleto sobrescreveria uma instalação completa no destino). Sem cenário concreto: fica em `## Observações` da task.
- **Aceitar nomes de hash no destino** (`destinationInstallContentProblem`): depende de T1 no console; o app nunca gravou nome de hash.
- **Repetir o controle positivo baixando de novo na base:** a mutação do teste unitário (seção "Correção aplicada") já mostra o erro de
  campo sem o fix; outro download de 16,6 GiB não acrescenta.

### Tarefas

- [ ] `medir-dark-v25-ponta-a-ponta` (`analise`) — backend da lane isolado (`GODSEND_HOME`/`GODSEND_PORT`/`GODSEND_BIND_HOST`/
  `GODSEND_ERROR_REPORTING=0`), destino local vazio, `/register` + `/trigger` da DARK pelo HuggingFace → `Ready`, 4 PIRS
  `545408A70000000[0-3]` + 12 DLC `LIVE` no destino, 4 linhas `renomeado pelo cabeçalho` no log; registra a seção
  "Medição de ponta a ponta da DARK V25" neste doc.

### Plano de teste

- **Offline (sem slot):** `go test ./models ./infrastructure/helpers ./services/pipeline` (já verde em `ebad21d`, com mutação).
- **T2 reprodução como o usuário:** o caminho do cliente é baixar a DARK pela fila para um destino; a task o executa pelas rotas que o
  Electron chama (`/register` local + `/trigger` HuggingFace), com backend isolado, porque a task é `analise` (sem Aceitação nem slot) e o
  sinal é do backend (log, `/status`, arquivos no destino), não da UI. Sinal do sintoma: `release incompleta: GTA V MOD DARK V25 ...`
  no `/status`/log; sinal corrigido: `Ready` com os pacotes canônicos.
- **Controle positivo:** a mutação do teste unitário (sem `nameInstallSet`, o teste reprova com a mensagem de campo).
- **T3 regressão direcionada:** a Definitive 1.5.1 (nomes já canônicos) foi medida em 13/12 com `Ready`; o rename não toca nome
  canônico presente (`NameInstallSet` pula `present[...]`), coberto pelo teste existente.
- **Falta para fechar (dono):** publicar a 2.12.150 e o boot da DARK no console (T1).

### Sessões seguintes

- dev (`analise`): effort medium, ultrathink sim — execução de receita conhecida, mas uma falha num job de 16,6 GiB pede classificar
  a causa pelo log sem corrigir.

## Medição de ponta a ponta da DARK V25 (2026-12-14, TASK-0020)

**Resultado: a DARK V25 instala num destino local vazio e termina `Ready — Gravado no dispositivo!`. Os 4 PIRS do Disco 1 chegam
com o nome canônico `545408A70000000[0-3]`, sem `release incompleta`.**

- **Backend:** `dist/godsend-windows-x64.exe` da lane wt-4, gerado pelo `build --bug TASK-0020` do helper (rc 0, v2.12.150) sobre
  `6c6e5a8c`. `git merge-base --is-ancestor ebad21d HEAD` → ancestral. Depois de `ebad21d`, o `src/server` só recebeu `de39eb98`
  (TASK-0021, MGSV Disc 2, fora deste caminho). Isolado: `GODSEND_HOME=<scratch>\home` com cópia do `cache/` da lane,
  `GODSEND_PORT=18433`, `GODSEND_BIND_HOST=127.0.0.1`, `GODSEND_ERROR_REPORTING=0`. Destino: pasta local vazia em C:.
- **Catálogo:** `/browse?platform=xbox360&source=huggingface` lista `GTA V MOD DARK V25 ( XBOX 360 RGH _ XPLOIT )` (1824 jogos HF).
- **Chamadas (as do `ipc/browseHandlers.ts`):** `/register?game=<DARK>&ip=&drive=Hdd1:&platform=xbox360&mode=local&install_type=god&local_root=<dest>`
  → `registered`; `/trigger?game=<DARK>&platform=xbox360&install_type=god&source=huggingface&priority=huggingface,ia,minerva` →
  `triggered` às 14:15:31.
- **Tempos (log):** download HF 17006,4 MB em 8m50,9s (32,0 MiB/s, 4 conexões, 0 retries) → verificação 37s → extração
  73 arquivos / 17965,0 MiB em 5m15s (14:25:01-14:30:16) → gravação 14:30:37-14:35:22 (~4m45s: `00000002`, `000B0000`, GOD) →
  `=== Complete (HuggingFace GOD) ===` às 14:35:22, **~19m50s** do trigger.
- **Linhas de log (sinais):**
  ```
  MULTI-DISC [...]: 2 payload(s) de disco de instalação encontrados junto da pasta jogável _god_prepared
  MULTI-DISC [...]: pacote do disco de instalação renomeado pelo cabeçalho: 2EFC46BF02E0B126A64A81D0C915514661A2D5CD54 -> 545408A700000000
  MULTI-DISC [...]: pacote do disco de instalação renomeado pelo cabeçalho: 03C98730D46C8F9CE6A79F6BA75802AC3C6DA21E54 -> 545408A700000001
  MULTI-DISC [...]: pacote do disco de instalação renomeado pelo cabeçalho: 96CC1A6939BCD6EF4F0522A1E039EEBC294E354454 -> 545408A700000002
  MULTI-DISC [...]: pacote do disco de instalação renomeado pelo cabeçalho: 85C21A6E9328BAB01B957E8FBD1C6A3B64E83FBA54 -> 545408A700000003
  LOCAL Content: 17 arquivos (9.45 GB) -> <dest>\Content\0000000000000000\545408A7\00000002
  LOCAL Content: 1 arquivos (0.12 GB) -> <dest>\Content\0000000000000000\545408A7\000B0000
  MULTI-DISC [...]: conteúdo de instalação do Disco 1 gravado neste job (Content/0000000000000000/545408A7/00000002)
  LOCAL GOD: 52 arquivos (7.97 GB) -> <dest>\Games\GTA V - 545408A7
  ```
  `grep -E "incompleta|ignorado|WARN|ERRO"` no log → nenhuma linha. `backend.err.log` vazio.
- **`/status` final:** `{"state":"Ready","message":"Gravado no dispositivo!"}`.
- **Destino (18 GB), cabeçalho lido (magia, TitleID `0x360`, tipo `0x344`, nome STFS `0x411`):**
  - `Content/0000000000000000/545408A7/00000002/` (17 arquivos, 10.148.450.304 bytes):
    `545408A700000000` 2.146.643.968 / `...01` 2.147.262.464 / `...02` 2.146.807.808 / `...03` 1.817.518.080, todos
    `PIRS 545408A7 0x2 "gtav - part0..3"`; **13** DLC `LIVE 545408A7 0x2` com nome de hash (GTA Online: High Life, Festive Surprise,
    Business, Ill-Gotten Gains 1 e 2, Hipster, Heists, Valentines, Holiday Gift, Beach Bum, Flight School, Last Team Standing,
    Independence). Nenhum PIRS com nome de hash sobrou.
  - `Content/0000000000000000/545408A7/000B0000/tu00000009_00000000` (131.493.888 bytes, `LIVE 0xB0000`, Title Update).
  - GOD: `Games/GTA V - 545408A7/00007000/7AA7931FF6863459F017` (`LIVE 545408A7 0x7000 "Grand Theft Auto V DARK V25"`) + `.data`
    com 51 partes; 8.555.905.024 bytes.
- **Diferenças em relação aos sinais da task (não são falha):** (1) são 13 DLC, não 12: a contagem de T4 por Range errou por uma;
  todas foram gravadas. (2) O GOD fica em `Games/<nome> - 545408A7/00007000/`, não em `Content/.../00007000`: é o layout do gravador
  local de GOD (`LOCAL GOD`) para qualquer jogo, e o mesmo da Definitive em 13/12 (`Games/...`).
- **Evidência:** `C:\projects\.pg-xbox360\evidencia\20261214-1435-TASK-0020-medir-dark-v25-ponta-a-ponta\` (`backend.out.log`,
  `destino-listagem.txt`, `status-final.json`, `lsdest.py` que leu os cabeçalhos). Scratch (`GODSEND_HOME` + destino) apagado; backend
  (PID 24460, `Path` na lane) encerrado.
- **Falta (dono):** publicar a 2.12.150 e o boot da DARK no console (T1 / critério "dá boot"). O critério "instala num destino vazio"
  está medido.
