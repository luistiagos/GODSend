---
fecha_por: dono
motivo: "Codigo ja corrigido (a108ebc, ae9cf2f) e publicado na 2.12.149, com teste do formato (root_content_test.go) e medicao de ponta a ponta em 2026-12-13 (Ready com os 4 PIRS do Disco 1); falta so o boot do GTA V Definitive 1.5.1 no console, que destrava com o teste do dono ou a confirmacao do cliente do chamado #473."
---
# Bug: rip XEX com `default.xex` na raiz do arquivo esconde o `Content/` ao lado e recusa o disco de instalação que veio junto

- **Detectado em:** 2026-10-16 (T4 de [pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console-reincidencia_2026-10-15T15-40](../pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40/pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40.md))
- **Origem:** `xbox-360-companion/pipeline`: `infrastructure/helpers/multi_disc.go::FindCompanionContentPayloads`, chamado com
  `excludeDir == extDir` por `services/pipeline/huggingface.go` (L68-73), `minerva.go` (L73-90, L217-222), `digital.go` (L194-221)
  e `pipeline.go` (L223-241)
- **Errors (serviço):** nenhum consultado
- **Classe:** fail (release válida recusada; e conteúdo copiado para dentro da pasta do jogo)
- **Severidade:** P2 - Médio. Para GTA V o job falha com mensagem errada depois de ~16 GB. Para um título fora de
  `mandatoryInstallDiscs`, o `Content/` vai parar dentro de `Games/<jogo>/`, onde o console não lê, sem erro nenhum.
- **Complexidade:** média
- **Versões:** 2.12.110 e 2.12.111 (código lido em `2d58c66`)

## Sintoma

A entrada `Grand Theft Auto V + MOD Definitive Edition 1.5.1 ( COPIA E COLA ).zip` (16,34 GiB, HuggingFace
`luisluis123/xboxrghgames`) traz o jogo inteiro: GTA V jogável em XEX na raiz e o Disco 1 em
`Content/0000000000000000/545408A7/00000002/`, com os nomes certos. Num destino sem os pacotes, a pipeline recusa com
`release incompleta: ... que nao veio no arquivo baixado nem esta no destino`. Isso é previsto pelo código; não foi reproduzido
de ponta a ponta.

## Evidência

Medido em T4 por HTTP Range (diretório central + primeiros 4 KiB de cada membro, scripts descritos na seção T4 do bug de
origem):

- raiz: `default.xex` XEX2 TitleID `0x545408A7`, MediaID `0x79E465C5`, disco **2/2**; `xbox360a.rpf`, `xbox360b.rpf`, `sfx/`,
  `common.rpf`, `nxeart`;
- `Content/0000000000000000/545408A7/00000002/545408A70000000[0-3]`: `PIRS`, TitleID `545408A7`, tipo `0x2`, `gtav - part0..3`,
  com tamanhos idênticos aos do Disco 1 Redump medido em T1; mais 12 DLC `LIVE`, `00009000/` (27 itens) e
  `000B0000/tu00000009_00000000` ("Definitive Edition 1.5.1 PT-BR");
- `Content/0000000000000000/545408A7/00000001/SGTA50001` (save).

## Causa raiz

**Comprovado pelo código:**

1. `helpers.FindXEXFolder(extDir)` (`helpers.go` L247-267) acha um único `default.xex`, o da raiz, e devolve `extDir`.
   `ripFolderName` (`companion_content.go` L45-50) já trata esse caso para o **nome** da pasta.
2. `installCompanionDiscContent(gameName, extDir, gameFolder=extDir)` → `FindCompanionContentPayloads(extDir, excludeDir=extDir)`
   (`multi_disc.go` L58-87). O primeiro diretório do walk é a própria raiz. `isWithinDir(raiz, excludeDir)` é verdadeiro e
   `utils.CompanionDiscFolders` (`companion_disc.go` L50-72) não acha outro `default.xex` com o mesmo TitleID, então volta
   `filepath.SkipDir` na raiz. Nenhum payload é encontrado.
3. `playableTitleID(extDir)` = `0x545408A7`, que está em `mandatoryInstallDiscs` → `requireInstallContent` (L192-225) com
   `delivered` vazio → lê o destino → `release incompleta`.
4. Para um título fora de `mandatoryInstallDiscs`, o passo 3 não age e `InstallXEXLocal(extDir, ...)` / `TransferXEX` copia a raiz
   inteira, `Content/` incluído, para `Games/<pasta>/Content/...`. O console não lê conteúdo ali, então DLC e TU do rip ficam sem
   efeito e sem aviso. Isso foi lido no código, não medido num rip real.

`excludeDir` serve para não tratar o próprio jogo como payload. Quando o jogo É a raiz, ele exclui o arquivo inteiro.

**Não provado:**

- Quantas entradas do catálogo têm `default.xex` na raiz e `Content/` ao lado. Só a Definitive foi vista (a PT-BR também tem
  esse formato, mas com Sleeping Dogs na raiz, e saiu do app em `2d58c66`).

## Hipóteses descartadas

- **Conjunto incompleto ou mal nomeado na Definitive:** descartada. São os 4 PIRS com os nomes canônicos e tamanhos idênticos
  aos do retail.

## Correção planejada

| # | o quê | onde | prova |
|---|---|---|---|
| T1 | Quando `excludeDir == dir`, excluir do walk só os arquivos do jogo, não a árvore inteira: procurar `Content/0000000000000000` também dentro da raiz | `helpers/multi_disc.go::FindCompanionContentPayloads` | teste: extDir com `default.xex` (GTA V disco 2/2) + `Content/.../545408A7/00000002/545408A70000000[0-3]` → 1 payload `545408A7/00000002`; contra o código atual, 0 |
| T2 | Não copiar `Content/` da raiz para dentro da pasta do jogo XEX depois de gravá-lo como payload | `InstallXEXLocal` / `TransferXEX` (abrir o filtro de cópia antes de desenhar) | teste: destino XEX não tem `Content/`, e `Content/0000000000000000/<TitleID>/...` está na raiz do destino |
| T3 | Conferir o mesmo formato no caminho Minerva/IA/digital (os quatro chamadores) | `minerva.go`, `digital.go`, `pipeline.go` | os mesmos testes passam pelos quatro, ou um teste no helper cobre todos |

## Tasks
| # | task | commit | estado | modelo | revisao |
|---|---|---|---|---|---|
| T1 | payloads dentro da raiz quando o jogo é a raiz | -- | -- | -- | -- |
| T2 | não duplicar `Content/` na pasta do jogo | -- | -- | -- | -- |
| T3 | cobrir os quatro chamadores | -- | -- | -- | -- |

## Evidência de campo — chamado #473 (2026-12-01)

Primeira reprodução de ponta a ponta, em cliente. A seção "Sintoma" dizia que a recusa era prevista e não reproduzida.

- **Cliente:** chamado **#473**, sessão `26311540142175@lid`, `XBOX360_AGENT`. Notebook Windows 10 19045, Companion
  **2.12.134**, HD externo de 500 GB (D:) recém-preparado como RGH, sem nada de GTA V nele.
- **Telemetria:** **15109** (`2026-11-29 17:34:10` UTC) e **15137** (`22:21:31`), `xbox-360-companion/pipeline`,
  `fallback.go::ProcessGameWithFallback`, `pipeline v2.12.134`: `huggingface: release incompleta: Grand Theft Auto V +
  MOD Definitive Edition 1.5.1 ( COPIA E COLA ) exige o conteudo de instalacao do Disco 1 em
  Content/0000000000000000/545408A7/00000002, que nao veio no arquivo baixado nem esta no destino (faltam
  545408A700000000, 545408A700000001, 545408A700000002, 545408A700000003)`. IA e Minerva não têm a entrada.
- **Conversa:** *"Deu esse erro"* **[208244]**, *"Nenhum jogo está baixando"* **[208653]**, *"Ele carrega e no final
  apar cê essa mesmo msg"* **[208668]**, e depois *"Soh aquele que não baixou / Consegui baixar outro"*
  **[208987, 208989]**.
- **Custo:** o cliente perdeu 2 downloads de ~16 GB, tentou refazer o preparo do HD 2 vezes com "Formatar antes" (as
  duas tentativas falharam) e abriu chamado. A
  Fila mostrou "confira a conexão USB" em vez da recusa. Esse problema de tradução é outro bug:
  [electron-renderer-fila-mostra-erro-de-usb-para-release-incompleta-porque-eio-casa-com-veio_2026-12-01T14-33](../electron-renderer-fila-mostra-erro-de-usb-para-release-incompleta-porque_2026-12-01T14-33/electron-renderer-fila-mostra-erro-de-usb-para-release-incompleta-porque_2026-12-01T14-33.md).
- **Código no HEAD:** `multi_disc.go::FindCompanionContentPayloads` L71 continua pulando a árvore inteira quando
  `excludeDir` é a raiz. T1-T3 continuam sem commit.
- **Enquanto T1 não entra:** a entrada falha para **todo** cliente com destino sem os 4 PIRS. Uma saída barata é tirar a
  entrada do catálogo do app ou marcá-la como indisponível. Isso é decisão do dono.

## Critérios para fechar
- [x] Definitive 1.5.1 instala num destino vazio, com os 4 PIRS em `Content/0000000000000000/545408A7/00000002/` (medido em 2026-12-13, seção abaixo)
- [x] Teste automatizado do formato "XEX na raiz + `Content/` ao lado" (`infrastructure/helpers/root_content_test.go`, `services/pipeline/root_content_manifest_test.go`, `services/pipeline/iso_root_content_test.go`, `infrastructure/ftp/transfer_xex_test.go`)
- [ ] Boot no console

## Correção aplicada — 2026-12-02 (sem versão publicada)

T1, T2 e T3 deste doc foram feitas juntas como a **T8** do bug de origem no digitalstoregamesproject
(`docs/modules/area-membros/bugs/2026-12-02-catalogo-xbox360-rgh-serve-gta5-so-com-disco-2-e-dois-gta-que-sao-sleeping-dogs-e-so-o-app-do-companion-filtra.md`,
seções "Análise T5" e "Execução T8"):

- `a108ebc`: `utils.NonGameFolders()` (disco aninhado + `Content/` ao lado do `default.xex`) vira a fonte única do que não é
  copiado com o jogo; `FindCompanionContentPayloads` desce até esse `Content/` (T1); `TransferXEX`, `buildLocalCopyManifest`,
  `CreateZipFromDir` e `findFileExceedingFAT32Limit` o pulam (T2); os quatro chamadores passam pelo mesmo helper (T3).
- `d9ebfc7`: no dispositivo local, payloads + pasta do jogo + discos irmãos conferem o espaço juntos antes do primeiro
  payload (`ensureLocalTreesFit`); sem isso ~8 GB de Disco 1 ficavam no destino quando o jogo não cabia depois.
- `f2d6eff`: `AGENTS.md` e `CHANGELOG.md` (`[Unreleased]`, Fixed).

Testes: `go test ./utils ./infrastructure/helpers ./services/pipeline` verdes; mutação (`GameRootContentDir` → `""` e a
conferência de espaço sem árvores) reprova os testes novos. Riscos que ficam: caminho ISO → XEX de `pipeline.go` não grava
payload (um `Content/` na raiz de uma ISO extraída como XEX deixa de ser copiado; `disc_layout.go` deveria classificá-la como
`content`, não provado); `TransferXEX` não tem teste próprio (o pacote `ftp` não tem testes).

2ª revisão (2026-12-02): `a0d1a09` conta uma vez só o arquivo que duas cópias do mesmo payload (ex.: `hdd1`) gravariam no
mesmo destino — a soma contava as duas e recusava uma entrega que cabia (teste `TestRepeatedPayloadCopyIsCountedOnceForSpace`,
reprovado pela mutação sem agrupar); `2d69af2` acerta o `CHANGELOG.md`/`AGENTS.md`. Mais dois riscos registrados:
a conferência de espaço vale só no XEX (GOD, content e ISO-content passam `folderName` vazio, e um GOD com disco ao lado ainda
pode deixar o payload sem o jogo, como antes); e todo pacote com TitleID real no `Content/` ao lado do `default.xex` agora vai
para `Content/0000000000000000/<TitleID>/` — na Definitive, 12 DLC, 27 itens de avatar, a TU 9 (`000B0000`) e um save de
terceiro (`00000001/SGTA50001`) no perfil zero, podendo trocar uma TU que o cliente já tenha.

Risco do caminho ISO → XEX fechado (2026-12-03): esse caminho **chegava** a este formato, por cinco portas (o padrão `xex`
de `LookupInstallType` em `ProcessLocalISO`, o disco que a tabela chama de `xex`, e o `isoXexDir` fora do `extDir` nos caminhos
IA, HF, Minerva e genérico), e desde `a108ebc` o `content/` ao lado do `default.xex` da ISO saía da cópia do jogo sem virar
payload: o job terminava `Ready` sem ele. A mitigação "`disc_layout.go` classifica como `content`" não valia. `ae9cf2f`:
`installCompanionDiscContent` procura também na pasta do jogo quando ela fica fora do extraído, e o ramo XEX de
`ProcessLocalISO` passa por ela; pasta sem `default.xex` (GOD, pacote) continua sem payload. Testes em
`iso_root_content_test.go`; a mutação (condição nova → `false`) reprova `TestLocalISOAsXEXWritesTheContentBesideItsDefaultXexAsPayload`
(job `Ready — Gravado no dispositivo!` sem o pacote em `Content/`) e `TestCompanionContentBesideAnISODiscOutsideTheExtraction`;
restaurada, os quatro testes do arquivo passam. `c375eaf`: `CHANGELOG.md` e `AGENTS.md`.

Critérios para fechar: os dois primeiros dependem de uma versão publicada com esses commits; o boot no console, de um teste
do dono. O doc fica em `open/`.

## Reincidência na máquina do dono (2026-12-04) — binário antigo, não falha da correção

- O dono reproduziu na máquina de desenvolvimento a mesma recusa, que a Fila mostrou como "deixou de responder... confira a conexão USB"
  (o bug de tradução `EIO`/"veio" segue aberto e sem commit). Log: `%APPDATA%\xbox-360-companion-electron\logs\godsend-server-2026-12-04.log`
  L561-622: HF 16727,8 MB, extração 57 arquivos, `14:11:30 FALLBACK ERROR: huggingface ... release incompleta ...`.
- **O backend que rodou não tinha a correção:** o log diz `Backend Server v2.12.134` (L28), e o Electron sobe
  `dist\godsend-windows-x64.exe`, com data `2026-11-26 21:21`. `a108ebc` é de `2026-12-02 20:42` e `ae9cf2f` de `2026-12-03 01:36`.
- **O código do HEAD (`a9c2804`) acha o Disco 1 na extração real** (`Temp\...( COPIA E COLA )_hf_ext`, preservada pelo STAGE CACHE).
  Teste temporário em `infrastructure/helpers` com `FindCompanionContentPayloads(d, d)` devolveu 4 payloads `545408A7`: `00000001`
  (save), **`00000002`** (Disco 1), `00009000`, `000B0000`. A v2.12.134 devolvia 0.
- Os "diversos usuários" estão em versões publicadas, todas anteriores a `a108ebc`: a correção está em `[Unreleased]` e o último
  número no código é 2.12.138. Para o cliente, nada muda até publicar uma versão.
- Falta medir: backend compilado do HEAD + o job de novo nesta máquina, retomando do stage cache, até `Ready` e com os 4 PIRS em
  `Content/0000000000000000/545408A7/00000002/` no destino. Depois disso, publicar e fazer o boot no console.

## Medição de ponta a ponta no código da 2.12.149 (2026-12-13)

**Resultado: a Definitive 1.5.1 instala num destino vazio e termina `Ready — Gravado no dispositivo!`, com os 4 PIRS do Disco 1.**

- **Como:** backend compilado de `d962383` (o `src/server` difere da 2.12.149 publicada, `ecb0e05`, só em `app/user_error.go`, tradução
  de erro, fora deste caminho), isolado: `GODSEND_HOME` no scratchpad, `GODSEND_PORT=18432`, `GODSEND_BIND_HOST=127.0.0.1`,
  `GODSEND_ERROR_REPORTING=0`; cache de catálogo = cópia de `cache/`. Destino = pasta vazia. Chamadas do Electron:
  `/register?...&mode=local&install_type=god&local_root=<pasta>` e `/trigger?...&source=huggingface&priority=huggingface,ia,minerva`.
  Download novo do HF (sem stage cache).
- **Log:** HF 16727,8 MB em 8m50s (31,6 MiB/s, 0 retries) → verificação 1m04s → extração 57 arquivos / 17695,7 MiB em 5m19s →
  `MULTI-DISC: 4 payload(s)` (`00000001`, `00000002` 18 arquivos 9,45 GB, `00009000` 26 itens de avatar, `000B0000` TU 0,24 GB) →
  `conteúdo de instalação do Disco 1 gravado neste job` → `LOCAL XEX: 11 arquivos (7.59 GB)` em `Games/Grand Theft Auto V + MOD Defini - 545408A7`
  → `=== Complete (HuggingFace XEX) ===` às 23:33:58 (19m22s do trigger). `/status` → `{"state":"Ready","message":"Gravado no dispositivo!"}`.
  Destino final: 18 GB.
- **Pacotes no destino (`00000002`), cabeçalho lido (magia, TitleID `0x360`, tipo `0x344`, nome STFS `0x411`):**
  `545408A70000000[0-3]` = `PIRS 545408A7 0x2 "gtav - part0..3"`, com 2.146.643.968 / 2.147.262.464 / 2.146.807.808 / 1.817.518.080 bytes
  (iguais aos do Redump em T1 e aos da DARK). As outras 14 são DLC `LIVE` com nome de hash de 42 dígitos. Isso confirma que o nome STFS
  `gtav - partN` também é o dos pacotes com nome canônico (chave usada pela correção da DARK, `ebad21d`).
- **Ponto de atenção já previsto na 2ª revisão de 02/12, agora visto:** `00000001/` no destino recebeu só o save de terceiro `SGTA50001`
  (327.680 bytes) no perfil zero. Não impede o boot.
- **Falta:** boot no console (ação do dono). Teste automatizado do formato já existe (`ae9cf2f`/`a108ebc`); o segundo critério fica para
  quem fechar o doc conferir.

## Planejamento (pipeline 20261214-1244, 2026-12-14)

**Veredito:** bloqueado — zero tasks: o código já está corrigido e publicado (2.12.149) e medido de ponta a ponta nesta máquina em 2026-12-13; o único critério aberto é o boot do jogo no console, que só o dono (ou o cliente do chamado #473) faz.
**Complexidade:** alta — pipeline de download/extração/gravação e multidisco (`src/server/services/pipeline/`, `infrastructure/helpers/multi_disc.go`), pelo critério de `docs/bugs/aberto/README.md`; nada a implementar nesta execução.
**Severidade:** medio — a recusa atingia só as entradas com `default.xex` na raiz e `Content/` ao lado (Definitive 1.5.1), com contorno (outra entrada de GTA V); P2 no doc.
**Arquivos a alterar (reserva da onda):** nenhum.

### Causa raiz (símbolos abertos)
A causa raiz e a correção estão nas seções acima ("Causa raiz", "Correção aplicada — 2026-12-02"). Conferido hoje no HEAD da worktree (`3f8c9e0`):
- `src/server/infrastructure/helpers/multi_disc.go::FindCompanionContentPayloads` (L63-) — com `excludeDir` igual à raiz, calcula `gameContent = utils.GameRootContentDir(excludeDir)` e continua o walk dentro desse `Content/` e na própria raiz (`sameDir(p, excludeDir)`), em vez do `filepath.SkipDir` da raiz que escondia o Disco 1. Em erro de walk, o callback devolve `nil` e segue: um diretório ilegível não derruba a busca.
- `src/server/services/pipeline/companion_content.go` L214-220 — o call-site único dos quatro caminhos (HF, IA, Minerva, digital): `FindCompanionContentPayloads(extDir, gameFolder)` e, quando a pasta do jogo fica fora do extraído (ISO → XEX), também `FindCompanionContentPayloads(gameFolder, gameFolder)`.
- Teste do formato (critério 2): `src/server/infrastructure/helpers/root_content_test.go::TestFindCompanionContentPayloadsFindsTheContentBesideTheRootGame` (raiz com `default.xex` GTA V disco 2/2 + `Content/0000000000000000/545408A7/00000002/545408A70000000[0-3]` → 1 payload `545408A7/00000002`), mais `...RootGameStillIgnoresOtherFolders` e `...FindsTheContentBesideAGameInASubfolder`; e `services/pipeline/iso_root_content_test.go` para o caminho ISO → XEX.

### Provas (comando literal -> resultado)
- `git merge-base --is-ancestor <c> HEAD` para `a108ebc`, `d9ebfc7`, `a0d1a09`, `ae9cf2f` → os quatro estão no HEAD.
- `git merge-base --is-ancestor a108ebc ecb0e05` → verdadeiro: o fix está na 2.12.149 publicada (`ecb0e05`, 2026-12-10). `src/server/main.go` já diz `appVersion = "2.12.150"`.
- `cd src/server && go test -count=1 -run 'RootGame|RootContent|ISO' ./infrastructure/helpers ./services/pipeline` → `ok godsend/infrastructure/helpers 2.117s`, `ok godsend/services/pipeline 1.362s`.
- Ponta a ponta (seção "Medição de ponta a ponta no código da 2.12.149", 2026-12-13): destino vazio → `Ready — Gravado no dispositivo!`, com os 4 PIRS `gtav - part0..3` em `Content/0000000000000000/545408A7/00000002/`.

### Hipóteses descartadas (e por quê)
- **Reabrir para implementar T1-T3:** descartada. Os três estão no código (`a108ebc`, `ae9cf2f`), com teste e mutação registrados no doc, e no binário publicado.
- **A reincidência de 2026-12-04 seria falha da correção:** descartada no próprio doc: o backend que rodou era a v2.12.134, anterior a `a108ebc`.
- **Criar uma task `prova` para a Aceitação:** não cabe. A prova que a máquina pode dar (T2 pelo caminho do cliente) já foi feita em 2026-12-13 e não mudou nada no caminho desde então; o que falta (boot no console) esta máquina não prova: não há console de teste (manual, seção Teste).

### Tarefas
- Nenhuma. Destino `bloqueado`: destrava com o **boot do GTA V Definitive 1.5.1 no console**, a partir de um destino gravado pela 2.12.149+ (dono), ou a confirmação do cliente do chamado #473 depois de atualizar. Com o boot confirmado, o lugar certo do doc é `no-ar/` → `concluido/` (o fix já está publicado); quem move é o dono.

### Plano de teste
- **Offline (sem slot):** os testes acima (`go test` em `infrastructure/helpers` e `services/pipeline`), já verdes hoje.
- **T2 reprodução como o usuário:** feita em 2026-12-13 (seção da medição): Fila/registro do HF com destino local vazio até `Ready`, com os 4 PIRS no destino. Não se repete nesta execução: não há task.
- **Controle positivo:** v2.12.134 (log do dono de 2026-12-04, `release incompleta ... faltam 545408A70000000[0-3]`) e telemetria 15109/15137 do cliente.
- **T3 regressão direcionada:** coberta pelos testes de `nested_disc_test.go`, `multi_disc_test.go` e `iso_root_content_test.go`.
- **Falta para close:** boot no console (dono). Atenção já registrada: o save de terceiro `00000001/SGTA50001` vai para o perfil zero do destino.

### Sessões seguintes
- dev: nenhuma (sem task).
- teste: nenhuma (sem task).

---

## Auditoria e fechamento dos riscos residuais — 2026-12-21 (v2.12.164)

Auditoria do código em HEAD sobre os riscos deixados em aberto pelas revisões de 2026-12-02/03 e pela medição de 2026-12-13 encontrou e corrigiu quatro defeitos/lacunas reais no código do backend Go:

1. **`TransferXEX` (`src/server/infrastructure/ftp/client.go`) nunca criava subdiretórios no FTP (`fc.MakeDir`) e não tinha teste automatizado:**
   - Diferente de `TransferGame` e `TransferContent`, o `filepath.Walk` de `TransferXEX` retornava `nil` em todo `info.IsDir()` sem chamar `fc.MakeDir(remote)`. Num rip como o GTA V Definitive 1.5.1 (que tem `sfx/` na raiz ao lado do `default.xex`), o `STOR /Hdd1/Games/.../sfx/...` falhava em qualquer servidor FTP que exige a pasta criada (como a Aurora).
   - **Correção:** `TransferXEX` passa a chamar `fc.MakeDir(base + "/" + rel)` para cada subdiretório real (`rel != "."`) após pular `utils.NonGameFolders(xexFolder)` (mantendo `Content/` e discos aninhados fora de `MKD` e `STOR`).
   - **Prova:** novo `src/server/infrastructure/ftp/transfer_xex_test.go` com servidor FTP local estrito (recusa `STOR` com `550` se o diretório pai não recebeu `MKD`), comprovando upload de `default.xex`, `xbox360a.rpf`, `sfx/resident.rpf` e `sfx/nested/voice.rpf` com criação de `sfx/` e `sfx/nested/`, sem criar nem enviar `Content/` nem `Disc2/`.

2. **Save de terceiro (`00000001/SGTA50001`) da Definitive 1.5.1 era copiado para o perfil zero (`Content/0000000000000000/545408A7/00000001/`):**
   - Ponto de atenção registrado na 2ª revisão (2026-12-02), confirmado na medição de ponta a ponta (2026-12-13) e listado no plano de teste (2026-12-14). Em Xbox 360, `00000001` (`XCONTENTTYPE_SAVEDGAME`) é save vinculado a um perfil específico (`E000...`), nunca conteúdo compartilhado sob `0000000000000000`.
   - **Correção:** `describePayload` em `src/server/infrastructure/helpers/multi_disc.go` descarta `00000001` (`savedGameContentTypeDir`), preservando `00000002` (Disco 1 + DLCs), `00009000` (itens de avatar), `000B0000` (TU 9) e demais conteúdos compartilhados; `utils.NonGameFolders` segue mantendo `Content/` fora de `Games/<jogo>/`, então o save de terceiro não vai nem para `Content/` nem para a pasta do jogo.
   - **Prova:** `TestFindCompanionContentPayloadsSkipsSavedGamesInProfileZero` (`root_content_test.go`) e `TestRootRipDefinitiveLayoutSkipsForeignSaveAndKeepsInstallAndTU` (`root_content_manifest_test.go`).

3. **Pacote GOD com disco complementar ao lado (`huggingface.go`) não incluía a árvore GOD na checagem prévia de espaço local (`ensureLocalTreesFit`):**
   - Risco registrado na 2ª revisão (2026-12-02): `installCompanionDiscContent` recebia `folderName = ""` e conferia apenas o espaço do payload, podendo gravar ~8 GB do Disco 1 e falhar na cópia do GOD em seguida.
   - **Correção:** extraído `localGODDir` em `local_install.go` e adicionado `installCompanionDiscContentWithExtraLocalTrees` em `companion_content.go`; o ramo GOD de `huggingface.go` passa a incluir `{filepath.Join(godDir, titleID): s.localGODDir(...)}` na conferência prévia de espaço.
   - **Prova:** `TestGODWithCompanionInstallDiscChecksCombinedSpaceBeforeWriting` (`root_content_manifest_test.go`).

4. **Paridade do caminho ISO genérico na Minerva (`src/server/services/pipeline/minerva.go`):**
   - O ramo ISO de `ProcessMinervaGeneric` não chamava `installCompanionDiscContent(gameName, extDir, "", "", xboxConn)` antes de `convertAndFinalizeGODResilient` (diferente de `digital.go` e `pipeline.go`). Alinhado agora.

### Limite explícito de validação (hardware Xbox 360)

- Todos os testes automatizados Go (`utils`, `infrastructure/helpers`, `infrastructure/ftp`, `services/pipeline`, `main_test.go`) e os builds do backend (`npm run build:server`, Windows x64 e 32-bit) foram executados e aprovados na `v2.12.164`.
- O critério 2 (*Teste automatizado do formato*) foi fechado; permanece aberto apenas o boot do GTA V Definitive 1.5.1 em console Xbox 360 físico (`fecha_por: dono`), razão pela qual a pasta permanece em `bloqueado/` até confirmação do dono ou do chamado #473.
