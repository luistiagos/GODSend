---
tipo: implementacao
demandas: [pipeline-alien-isolation-disco-2-sem-conteudo-do-disco-1-pede-disco_2026-12-14T13-00]
depende_de: []
integrado_em: 607200e4370b74e9b29fa4fd9099f1fb9697af2d
---
# Correção: a Aceitação de pipeline-alien-isolation-disco-2-sem-conteudo-do-disco-1-pede-disco_2026-12-14T13-00 reprovou

Criada pelo motor do pipeline (execução 20261215-0214) porque a Aceitação (TASK-0043) reprovou no ramo principal `4bdca834f3`, com TASK-0038 integradas. Corrija o que ela viu e prove pelo mesmo caminho; a próxima Aceitação roda quando esta task integrar.

## O que a Aceitação registrou (`evidencias/aceitacao.md`)

> # Aceitacao de pipeline-alien-isolation-disco-2-sem-conteudo-do-disco-1-pede-disco_2026-12-14T13-00
>
> Execucao 20261215-0214, lote 1, TASK-0043. Evidencia: `C:\projects\.pg-xbox360\evidencia\20261215-aceitacao-TASK-0043\`
> (harness `alien.cjs`: Playwright `_electron.launch` sobre o `main.js` da arvore, dialogo de pasta stubado para uma pasta
> local vazia, acompanha `GET /queue` ate o job do Alien terminar).
>
> **Motivo: controle positivo nao reproduziu.** O caminho do usuario do `## Roteiro E2E` entrega, na BASE, o conteudo do
> Disco 1 no destino. O sinal do sintoma nao aparece, entao este roteiro nao detecta o defeito e nao prova a correcao.
>
> ## T2, controle positivo (base f295f846, `lanes\cache-f295f84692d7`)
>
> Caminho: Catalogo de Jogos -> filtro "Alien" -> card "Alien Isolation" (2 Discos) -> versao
> `Alien - Isolation (USA) (En,Fr,De,Es,It,Pt,Pl,Ru)` ("Incompleto — falta o disco 1") -> aviso "Lancamento incompleto —
> falta o disco 1" confirmado ("Entendi e quero baixar assim mesmo") -> Pasta no PC -> `dest-base`.
> Backend em execucao: `C:\projects\.pg-xbox360\lanes\cache-f295f84692d7\dist\godsend-windows-x64.exe` (`base-run.log`).
>
> - **Esperado (roteiro):** `Ready` e o destino **sem** `Content/0000000000000000/5345085E/00000002`.
> - **Observado:** `Ready` com "Gravado no dispositivo! — ATENCAO: faltou o disco 1 deste lancamento..." (o aviso
>   generico). Mas o destino **tem** `Content/0000000000000000/5345085E/00000002/5345085E0000010{1,2,3,4}` com os
>   tamanhos medidos (1612718080 / 1665073152 / 2216198144 / 286470144), e o jogo foi gravado em
>   `Games/Alien - Isolation (USA) (En,Fr, - 5345085E` como XEX (`base-dest-content.txt`, `base-dest-tree.txt`).
> - **Por que (`base-backend-log.txt`):** o job vai para o `Fallback Pipeline`, cujo primeiro provedor e `huggingface`.
>   No `src/server/cache/hf_xbox360.json`, a chave `alien isolation` aponta para
>   `https://archive.org/download/mx360gcxpt1-x360-ztm/Alien.Isolation.USA.X360-ZTM.rar` (8688,4 MiB). O titulo
>   `(USA) (Disc 2)` casa com ela pelo nome aproximado. O job baixa e extrai a release **ZTM**, que traz o Disco 1 inteiro:
>   `MULTI-DISC ...: 1 payload(s) de disco de instalação encontrados junto da pasta jogável Disc2` -> `LOCAL Content: 4
>   arquivos (5.38 GB)` -> `LOCAL XEX: 2944 arquivos` -> `FALLBACK SUCCESS: huggingface`. O ISO Redump do IA
>   (`(USA) (Disc 2)`, ~6,1 GiB, sem o Disco 1), que era a premissa do roteiro, nunca e baixado por este caminho.
>
> ## O mesmo caminho na lane (4bdca834, com TASK-0038), so informativo
>
> Backend: `C:\projects\.pg-xbox360\lanes\wt-5\dist\godsend-windows-x64.exe` (build do helper + `renderer:build`).
> Observado: `Ready` "Gravado no dispositivo!" (sem o aviso generico), os mesmos 4 pacotes em `dest-lane`
> (`lane-dest-content.txt`). O log (`lane-backend-log.txt`) tem `conteúdo de instalação do Disco 1 gravado neste job
> (Content/0000000000000000/5345085E/00000002)`. A entrada nova de `mandatoryInstallDiscs` esta ativa no app e nao recusa
> a release ZTM completa: e uma regressao boa, mas nao prova que o `Error` aparece quando o Disco 1 falta.
>
> ## O que nao rodou
>
> T3 (Disco 1 + Disco 2 `(USA, Europe)`, `(USA) (Disc 2)` de novo, zip PT-BR, `go test`, `test:safety`): nao rodou.
> Sem controle positivo, a Aceitacao ja reprova. A TASK-0038 registrou `go test ./...` verde e a mutacao (7 de 8 testes
> falham sem a entrada).
>
> ## Para a correcao (planning)
>
> O defeito existe no codigo da base: `RequiresMandatoryInstallDisc(0x5345085E)` era `false`, e a sonda da revisao da
> TASK-0038 entrega o Disco 2 real sem o Disco 1 com `err=nil`. Mas o roteiro precisa de um caminho de usuario que entregue
> um Disco 2 do Alien **sem** o `Content/` do Disco 1, e o card "Alien Isolation" -> `(USA)` cai na ZTM completa. A
> correcao tem de achar esse caminho e reescrever o T2 com ele (candidatos ainda nao provados: o `(USA, Europe) (Disc 2)`
> sozinho; uma release de Disco 2 que o provedor `huggingface` nao case; ou a fonte Minerva/IA quando o HF falha). Se nao
> houver caminho de usuario que reproduza, o planning decide como a demanda fecha.

## Modo lote

Esta task vai ao dev nesta mesma execução e a demanda volta ao próximo lote de Aceitação. Investigue antes de corrigir: a causa pode estar no commit de OUTRA demanda da execução (`git log --oneline f295f84692..HEAD`). Se estiver, não corrija aqui: abra um `achado` com a evidência e feche com `blocked --note` dizendo qual commit e de qual demanda.

## Estado

**2026-12-15, dev (execucao 20261215-0214), antes de qualquer edicao.** A causa da reprovacao e do roteiro, nao do
codigo: o fix da TASK-0038 continua certo e a causa nao e de outra demanda (`git diff --stat f295f84692..HEAD` sobre
`compat.go`, `companion_content.go`, `fallback.go`, `src/server/cache/`, `services/cache/`, `SettingsPage.tsx` e
`browseHandlers.ts`: so `compat.go`, que e a propria TASK-0038). Esta task nao muda codigo:
reescreve o `## Roteiro E2E` da demanda com um caminho de usuario que reproduz na base.

Simbolos abertos:
- `services/pipeline/fallback.go::ProcessGameWithFallback` (L127): tenta os provedores na ordem de `providers`. Erro
  comum (nao FAT32, nao `ErrLocalDelivery`/`ErrLocalStaging`, nao cancelamento) faz `recordError` e **segue para o
  proximo provedor** (L280-282); so termina em `Error` quando todos falham (L316-317). O `release incompleta` de
  `requireInstallContent` e erro comum (`companion_content.go` L431, `fmt.Errorf` sem sentinela).
- `interfaces/http/handlers.go::handleTrigger` (L667-683): `source` vazio/`unified` = fallback com
  `providers = strings.Split(priority, ",")`; o padrao e `huggingface, ia, minerva`. O renderer so manda `unified` ou
  `local` (`BrowsePage.tsx::SOURCES`, L38): nao ha seletor de fonte unica na UI.
- `ipc/browseHandlers.ts` (L186, `browse:queue-game`): manda `priority = getConfiguredProviderPriority()` a cada
  enfileiramento. `services/settingsService.ts::getConfiguredProviderPriority` (L78) le `providerPriority` do
  `config.json` (padrao `huggingface, ia, minerva`).
- `renderer/components/SettingsPage.tsx`: secao **"Prioridade das Fontes de Download (Catalogo Online)"** (L1248), com
  ▲/▼ por linha (`handleMoveProvider`, L533, grava na hora via `config:set-provider-priority`). Fica dentro de
  `{!simpleMode && (` (L864-1518): so aparece com **"Modo Simplificado (Recomendado para usuarios leigos)"** desmarcado
  (L770-780, grava `simpleMode` no mesmo `config.json`). Rotulos: `Hugging Face (XEX Descompactado)`,
  `Internet Archive (GOD / ISO)`, `Minerva Archive (Torrents rapidos)`.
- `services/cache/huggingface.go::FindHuggingFaceEntry` (L250) e `services/cache/ia.go::IAService.FindEntry` (L539):
  chave exata, senao o maior `matching.go::titleMatchScore` (>= 0).
- `services/pipeline/pipeline.go::ProcessGameWithErr` (L165, provedor `ia`): `IA.FindEntry` -> download -> ISO ->
  `resolveISOInstallType` -> `requireInstallContentForISO` (L317) antes do laco GOD.
- `services/pipeline/local_install.go::InstallGameLocal` (L148): GOD local vai para
  `<destino>/Games/<nome> - <TitleID>/00007000/...` (ou a pasta de jogos que ja existir); o conteudo do Disco 1, para
  `<destino>/Content/0000000000000000/<TitleID>/00000002/` (`InstallContentLocal`, L171).

Provas:
- Sonda de casamento (teste descartavel `services/cache/zz_scratch_alien_test.go`, apagado depois; copia e saida em
  `C:\projects\.pg-xbox360\reports\TASK-0044-validacao\`), `titleMatchScore(catalogo, pedido)`:

  | pedido | HF `alien isolation` (ZTM) | HF zip PT-BR | IA/Minerva exato |
  |---|---|---|---|
  | `(USA) (Disc 2)` | **989** | -1 | chave exata em `xbox360.json` |
  | `(USA, Europe) (Disc 1) (Installation Disc)` | -1 | -1 | chave exata em `xbox360.json` |
  | `(USA, Europe) (Disc 2)` | **988** | -1 | IA: so fuzzy, `(USA) (Disc 2)` = 1043; Minerva: exato |
  | `ALIEN ISOLATION + DUBLAGEM PT BR + DLC ( XBOX 360 RGH )` | -1 | exato | -1 nas chaves do Alien |

  Com a ordem padrao (HF primeiro), todo Disco 2 do Alien cai na ZTM completa: foi o que a Aceitacao viu. O Disco 1
  nunca casa no HF e vai ao IA (Redump).
- `git log -S"Alien.Isolation.USA.X360-ZTM" -- src/server/cache/hf_xbox360.json` -> `cc0606e5` (2026-10-22, versao
  2.12.116). O relato do cliente e de 15/10: na versao dele o HF nao tinha a ZTM e, pela regra
  de hoje, o `(USA) (Disc 2)` nao casaria no HF (o zip PT-BR da -1): o caminho provavel e o IA, que entrega o ISO
  Redump sem o Disco 1 e "Pronto" (inferencia; a release que o cliente baixou segue sem prova). Hoje esse caminho so se repete
  com o IA antes do HF na prioridade (ou com o HF fora do ar).

Hipoteses descartadas:
- Seletor de fonte unica na UI (`source=ia`): nao existe (`SOURCES` = `unified`, `local`); a rota aceita, mas chamar a
  rota direto nao substitui a UI (manual, T2).
- `(USA, Europe) (Disc 2)` sozinho como caminho do T2: com HF primeiro casa a ZTM (988), igual ao `(USA)`.
- Apertar o casamento do HF para o Disco 2 nao cair na ZTM: errado. A ZTM e completa e e o melhor resultado para o
  cliente (memoria do dono: regiao aproximada e aceitavel nos downloaders).
- Esperar `Error` na lane pela UI: com o fallback, o `release incompleta` do IA passa ao proximo provedor, e o HF entrega
  a ZTM completa. O sinal da correcao na lane e o `FALLBACK ERROR: ia ... release incompleta ... (faltam ...)` seguido de
  `FALLBACK SUCCESS: huggingface` com `conteudo de instalacao do Disco 1 gravado neste job`; o destino tem os 4
  pacotes e nenhum GOD do ISO incompleto. O `Error` com "Baixe tambem o Disco 1" so aparece com todas as fontes
  esgotadas, e isso ja tem prova de unidade (`TestPlayableAlienISORequiresInstallContent`, TASK-0038).

O que fazer:
1. Demanda, `## Roteiro E2E`: T2 com o passo de Configuracoes (desmarcar o Modo Simplificado, ▲ no Internet Archive ->
   `ia, huggingface, minerva`), sinal da base (`FALLBACK SUCCESS: ia`, "Pronto" com o aviso generico, GOD em
   `Games/<...> - 5345085E/00007000`, sem `Content/0000000000000000/5345085E/00000002`) e sinal da lane (acima). T3 num destino novo, com a
   mesma ordem; o zip PT-BR volta a ordem padrao. Nota datada no `## Planejamento`.
2. Validacao: sonda de casamento, `go test` do Alien com e sem a entrada (o caminho ISO do IA), `go test ./...`, build do
   helper.

Roteiro reescrito em `a4fa488e`; proximo passo: validacao (secao `## Validacao`).

## Correção (pipeline 20261215-0214, rodada 1)

Sem mudanca de producao: o fix da TASK-0038 (`models/compat.go::mandatoryInstallDiscs`, entrada `0x5345085E`) fica
como esta. O que reprovou foi o roteiro, que nao tinha caminho de usuario para o Disco 2 sem o Disco 1.

- `src/server/services/pipeline/install_content_alien_test.go`:
  - `TestAlienIncompleteReleaseFallsThroughToTheNextSource` (novo) prende o contrato de que o roteiro novo depende. A
    recusa do ISO `(USA) (Disc 2)` nao e `isLocalStorageHalt` nem `app.ErrJobCancelled`, entao
    `ProcessGameWithFallback` tenta a proxima fonte. Ela tambem nao e `isSourceUnavailableError`, entao, com as outras
    fontes em "jogo nao encontrado no catalogo", `fallbackUserMessage` da o conselho "Baixe também o Disco 1".
  - `alienDisc2ISO` extrai, sem mudar o comportamento, a montagem do ISO que `TestPlayableAlienISORequiresInstallContent`
    ja fazia.

- Demanda, nova `### Nota (2026-12-15, TASK-0044)` no fim do `## Planejamento`: explica por que o T2 depende da
  prioridade de fontes, que a ZTM entrou no HF depois do relato do cliente, e que o fallback passa o `release incompleta`
  ao proximo provedor.
- Demanda, `## Roteiro E2E` reescrito:
  - **T2:** Configuracoes, desmarcar o Modo Simplificado e clicar ▲ no Internet Archive (`ia, huggingface, minerva`);
    depois Catalogo -> Alien Isolation -> `(USA)` -> Pasta no PC.
  - **Sinal da base:** `FALLBACK SUCCESS: ia`, "Pronto" com o aviso generico, GOD em `Games/<...> - 5345085E/00007000`,
    sem `Content/.../00000002`.
  - **Sinal da lane:** `FALLBACK ERROR: ia ... release incompleta ... (faltam ...101..104)`, depois
    `FALLBACK SUCCESS: huggingface` com `gravado neste job`, os 4 pacotes no destino e nenhum GOD do ISO recusado.
  - **T3:** passa a usar destinos novos (`destino-B`, `destino-C`), porque a lane ja grava os 4 pacotes na `destino-A`;
    o zip PT-BR volta a ordem padrao; no fim, o `config.json` original volta.
- Ajuste ao Plano de teste: o "com o fix termina em `Error`" do T2 vale so com todas as fontes esgotadas. Pela UI, o HF
  resgata, e o sinal da correcao passa a ser o IA recusado mais os 4 pacotes no destino.

## Observacoes

- Com a ordem `ia, minerva, huggingface`, a lane baixaria o mesmo ISO Redump duas vezes (IA e torrent Minerva), as duas
  recusadas por `release incompleta`, antes de chegar a ZTM do HF. O fallback (`fallback.go::ProcessGameWithFallback`)
  nao distingue "esta fonte entrega uma release incompleta" de uma falha da fonte. E desperdicio de banda, sem resultado
  errado (o HF entrega a release completa no fim). O roteiro usa `ia, huggingface, minerva` para evitar isso.
- O ajuste fino da prioridade so aparece fora do Modo Simplificado. Na configuracao padrao (HF primeiro), o cliente leigo
  recebe hoje a ZTM completa para o `(USA) (Disc 2)`. O defeito so volta com o IA na frente ou com o HF fora do ar.

## Validacao

2026-12-15, lane `wt-1`, branch `bugfix/TASK-0044`. Saidas em `C:\projects\.pg-xbox360\reports\TASK-0044-validacao\`.

1. **Sonda de casamento** (a premissa do roteiro): `zz_scratch_alien_test.go` copiado para `src/server/services/cache/`,
   `go test -count=1 -run TestZZScratchAlienMatch -v ./services/cache/` -> rc 0 e 20 linhas `score=`
   (`sonda-casamento.txt`), depois apagado. O `(USA) (Disc 2)` da 989 no HF `alien isolation` (ZTM) e casa a chave
   exata no IA; o Disco 1 `(USA, Europe)` da -1 no HF; o zip PT-BR da -1 nas chaves Redump. Com o HF primeiro, o
   Disco 2 vai a ZTM, e com o IA primeiro, ao ISO Redump.
2. **O caminho do IA na lane:** `cd src/server && go test -count=1 ./models/ ./services/pipeline/ -run "Alien|MandatoryInstall" -v`
   -> rc 0, 9 PASS (`go-test-alien-lane.txt`). `TestPlayableAlienISORequiresInstallContent` e o ISO `(USA) (Disc 2)`
   com o destino vazio: o job devolve `release incompleta` antes do GOD.
3. **O mesmo caminho na base (mutacao):** a entrada `0x5345085E` foi tirada de `models/compat.go` com uma copia de
   seguranca. `go test -count=1 ./services/pipeline/ -run "TestPlayableAlienISORequiresInstallContent|TestPlayableAlienDisc2WithoutInstallDiscIsRejected" -v`
   -> rc 1, as 2 FAIL com "Disco 2 do Alien entregue sem o conteúdo do Disco 1" (`go-test-alien-mutacao.txt`). E o
   `FALLBACK SUCCESS: ia` sem `Content/` que o T2 espera na base. A copia foi restaurada e o `git diff` ficou limpo.
4. `cd src/server && go test -count=1 ./...` -> rc 0, 12 pacotes `ok`, nenhum `FAIL` (`go-test-all.txt`).
5. `python pipeline.py --projeto C:\projects\Downloader-XBOX360-XEX-HDD-Games build --bug TASK-0044` -> rc 0
   (`build:server`, `tsc`, `renderer:typecheck`; `build-helper.txt`).

Nao rodou: o E2E pela UI (download de ~6 GiB do IA mais 8,7 GiB do HF). E a proxima Aceitacao, pelo `## Roteiro E2E`
reescrito.

6. **Rodada 2: o teste novo** (o 1o `entregar` saiu 2, "nenhum commit de codigo no branch"; o contrato do fallback de que
   o roteiro depende nao tinha teste):
   - `go test -count=1 ./services/pipeline/ -run "Alien" -v` -> rc 0, 8 PASS (`go-test-alien-lane-r2.txt`); `gofmt -l` e
     `go vet ./services/pipeline/` limpos.
   - **Mutacao 1**, a entrada `0x5345085E` tirada: FAIL com "Disco 2 do Alien entregue sem o conteúdo do Disco 1"
     (`mutacao1-sem-entrada.txt`).
   - **Mutacao 2**, o `release incompleta` embrulhado em `ErrLocalDelivery` em `companion_content.go::requireInstallContent`
     (pararia a cadeia, e o HF nunca seria tentado): FAIL com "a recusa encerraria a cadeia de fontes ..."
     (`mutacao2-recusa-como-parada.txt`).
   - As duas copias foram restauradas; o `git status` so mostra o teste.
   - `go test -count=1 ./...` -> rc 0, 12 `ok` (`go-test-all-r2.txt`).

Proximo passo: `entregar --bug TASK-0044`.
