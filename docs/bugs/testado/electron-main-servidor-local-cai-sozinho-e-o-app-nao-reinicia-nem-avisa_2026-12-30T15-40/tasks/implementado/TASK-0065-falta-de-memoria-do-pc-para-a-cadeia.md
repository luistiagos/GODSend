---
tipo: implementacao
demandas: [electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]
depende_de: []
integrado_em: 3825d8a110c4c30b4376faaf82175966191a2008
---
# Falta de memória/recursos do Windows na preparação do jogo para a cadeia com mensagem de PC, não de internet

## Objetivo

No caso real (erro 18112), a conversão GOD falhou com `write ...\Data0039: Não existem recursos de sistema
suficientes para concluir o serviço solicitado.` (Win32 1450; 0,6 s depois o Go morreu com `errno=1455`, arquivo de
paginação pequeno). O texto não está em `isLikelyLocalStorageError`, a cadeia seguiu e
`fallback.go::fallbackUserMessage` mostrou o primeiro erro ("Download failed: ... muito lento" do `ia`) →
"Não foi possível baixar o jogo pela internet agora". Outra fonte não resolve falta de memória do PC: a cadeia tem de
parar como para com disco cheio (`ErrLocalStaging`), com uma frase que mande fechar programas.

## O que mudar

- `src/server/services/pipeline/local_resilient.go`: um predicado novo (ex. `isSystemResourcesError`) com os textos,
  em minúsculas e comparados como os outros, em português e inglês:
  - `insufficient system resources exist to complete the requested service` (1450, en) e
    `não existem recursos de sistema suficientes` / `nao existem recursos de sistema suficientes` (pt-BR);
  - `the paging file is too small for this operation to complete` (1455, en) e
    `o arquivo de paginação é muito pequeno` / `o arquivo de paginacao e muito pequeno` (pt-BR);
  - `not enough memory resources are available` / `não há recursos de memória suficientes` (8/14, en/pt).
  Chamado de dentro de `isLikelyLocalStorageError` (l. 322). Com isso, `classifyLocalStorageFailure` embrulha a fase
  `convert-god` (e `extract-*`/`download-*`, pelo `hostStagedPhase`) em `ErrLocalStaging` e a cadeia para em
  `fallback.go::haltOnLocalStorageFailure`.
- `src/server/services/pipeline/fallback.go::localStagingMessage` (l. 31): ramo antes do fim genérico, para o novo
  predicado: "O computador ficou sem memória enquanto preparava o jogo. Feche outros programas abertos (navegador,
  jogos) e clique em tentar novamente; o download já concluído é reaproveitado." — a frase é lida duas vezes
  (`LogStatus` chama `app.FormatErrorForUser` de novo): ela precisa sair **igual** dessa segunda passada (não pode
  conter `download:`, `download failed`, caminho, nem as palavras das outras seções de `app/user_error.go`). A Fila
  ainda passa o texto por `src/electron-app/infrastructure/userFriendlyError.ts::formatErrorForUser(area: "queue")`
  (`renderer/components/QueuePage.tsx` l. 124-126); a frase acima foi conferida pela revisão do plano e sai **igual**
  dele (sonda `node` sobre uma cópia do `.ts`). Se mudar a frase, confira de novo do mesmo jeito (o arquivo não entra
  nesta task).
- `CHANGELOG.md` `[Unreleased]` / `### Fixed`, com o id do bug `[[electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]]`.

Não mexer em `fallbackUserMessage` (escolha do primeiro erro é decisão registrada:
`[[pipeline-jogo-nao-encontrado-em-nenhuma-fonte-mostra-mensagem-de-internet_2026-11-24T21-07]]`).

## Teste que prova

- `src/server/services/pipeline/local_resilient_test.go`: em `TestLikelyLocalStorageError` (ou teste novo) as
  mensagens acima, inclusive a literal do log (`iso2god: part 39: write data: write C:\x\Data0039: Não existem recursos
  de sistema suficientes para concluir o serviço solicitado.`), são reconhecidas; em
  `TestExtractionErrorClassificationsDoNotOverlap` nenhuma delas é `isArchiveIntegrityError`;
  `classifyLocalStorageFailure(nil, "convert-god", err)` dá `errors.Is(_, ErrLocalStaging)`.
- `src/server/services/pipeline/fallback_test.go`: `localStagingMessage` dessa falha tem "sem memória" e não é a
  mensagem de internet (`internetMsg`, l. 62); `app.FormatErrorForUser(msg) == msg`.

## Plano de teste da task (validação do dev, modo lote)

`go test -count=1 ./services/pipeline/ ./app/` em `src/server` verde, e `build` do helper (compila o Go). Os testes
novos falham sem o predicado. A falta de memória real não se reproduz pela UI nesta máquina: a prova é o teste.

## Correcao (pipeline 20270101-2216, rodada 1)

- `src/server/services/pipeline/local_resilient.go::isSystemResourcesError` (novo): textos do Windows 1450, 1455 e 8/14
  em en e pt-BR (com e sem acento), em minusculas, por `strings.Contains`, como `isDiskFullError`. Chamado em
  `isLikelyLocalStorageError` logo apos `isDiskFullError`; com isso `classifyLocalStorageFailure` embrulha as fases
  `download-*`/`extract-*`/`convert-*` em `ErrLocalStaging` e `haltOnLocalStorageFailure` para a cadeia.
- `src/server/services/pipeline/fallback.go::localStagingMessage`: ramo `isSystemResourcesError` antes do texto generico,
  devolvendo a constante `systemResourcesMessage` (a frase do plano, sem mudanca; a sonda do renderer da revisao do
  plano continua valendo). `fallbackUserMessage` nao foi tocada.
- Testes: `local_resilient_test.go::TestSystemResourcesErrorHaltsChainAsLocalStaging` (as 9 mensagens, inclusive a
  literal do log 18112: storage sim, integridade nao, `ErrLocalStaging` em convert-god/extract/download; disco cheio nao
  e memoria), `TestExtractionErrorClassificationsDoNotOverlap` ganhou as 9 mensagens;
  `fallback_test.go::TestLocalStagingMessageForSystemResources` (frase tem "sem memória", nao e `internetMsg`, nao
  vaza caminho, `app.FormatErrorForUser(msg) == msg`).
- `CHANGELOG.md` `[Unreleased]` / `### Fixed`.

### Rodada 2 — reprovada: 8/14 no texto do Windows pt-BR nao eram reconhecidos; correcao:

- Medido nesta maquina (Windows 11 pt-BR, `[ComponentModel.Win32Exception]::new(n).Message`):
  8 = `Não há recursos de memória disponíveis suficientes para processar este comando`,
  14 = `Recursos de memória insuficientes disponíveis para concluir a operação`,
  1450 = `Não existem recursos de sistema suficientes para concluir o serviço solicitado`,
  1455 = `O arquivo de paginação é muito pequeno para que esta operação seja concluída`.
- `local_resilient.go::isSystemResourcesError`: os fragmentos pt inventados de 8 (`não há recursos de memória
  suficientes`, sem "disponíveis") sairam; entraram `recursos de memória disponíveis suficientes` (8) e `recursos de
  memória insuficientes` (14), com e sem acento.
- `local_resilient_test.go::systemResourcesMessages`: os textos pt de 8/14 passam a ser os literais do Windows, mais o 14
  em en e pt (com e sem acento).
- Novo `system_resources_windows_test.go::TestSystemResourcesErrorMatchesWindowsText` (reservado por `claim`): le o texto
  do `syscall.FormatMessage` em 0x0409 e 0x0416 para 8, 14, 1450 e 1455, embrulha em `*os.PathError` e exige
  `isSystemResourcesError` e `ErrLocalStaging` em `convert-god`; pula o idioma que nao estiver instalado.
- `CHANGELOG.md` ("8/14, em inglês e pt-BR") agora e verdade; sem mudanca.

## Estado

- Feito: codigo, testes, CHANGELOG (commit `86fdec80`), validacao (abaixo). Rodada 1 da revisao reprovada (8/14 em
  pt-BR nao casavam); corrigido na rodada 2 (abaixo).
- Falta: `entregar --bug TASK-0065` (a revisao confere o delta).

## Validacao

- `go test -count=1 ./services/pipeline/ ./app/` em `src/server`: `ok godsend/services/pipeline 18.608s`,
  `ok godsend/app 1.482s`. Com `-run 'SystemResources|LikelyLocalStorage|DoNotOverlap|LocalStaging|FallbackUserMessage' -v`:
  PASS em `TestSystemResourcesErrorHaltsChainAsLocalStaging`, `TestLocalStagingMessageForSystemResources`,
  `TestExtractionErrorClassificationsDoNotOverlap`, `TestLikelyLocalStorageError`, `TestLocalStagingMessageHidesRawDiskFullText`,
  `TestFallbackUserMessage`.
- Contraprova: `isSystemResourcesError` forcado a `false` (copia restaurada depois, `git diff` so com o fix): FAIL em
  `TestLocalStagingMessageForSystemResources`, `TestSystemResourcesErrorHaltsChainAsLocalStaging` e
  `TestExtractionErrorClassificationsDoNotOverlap` (72 linhas de assercao falhando).
- `python pipeline.py ... build --bug TASK-0065`: rc=0 (build:server + tsc + renderer:typecheck).

Rodada 2 (depois da revisao 1):
- `go test -count=1 ./services/pipeline/ ./app/` em `src/server`: `ok godsend/services/pipeline 16.444s`,
  `ok godsend/app 2.206s`; `-run 'SystemResources|LikelyLocalStorage|DoNotOverlap|LocalStaging|FallbackUserMessage' -v`:
  7 PASS, inclusive `TestSystemResourcesErrorMatchesWindowsText` (nao pulou: en-US e pt-BR instalados); `go vet` ok.
- Contraprova: `local_resilient.go` da HEAD anterior (`git show HEAD:...`, fragmentos antigos) e restaurado depois: FAIL em
  `TestLocalStagingMessageForSystemResources`, `TestSystemResourcesErrorHaltsChainAsLocalStaging`,
  `TestExtractionErrorClassificationsDoNotOverlap` e `TestSystemResourcesErrorMatchesWindowsText`, este com exatamente
  `pt-BR 8 nao reconhecido` e `pt-BR 14 nao reconhecido` (en-US, 1450 e 1455 passam).
- `python pipeline.py ... build --bug TASK-0065`: rc=0 (build:server + tsc + renderer:typecheck).

## Revisao (rodada 1)

**Resultado:** reprovada — 1450, 1451, 1452 e 1455 (pt e en) e 8/14 em inglês param a cadeia com a frase de memória, mas
8 e 14 no texto que o Windows em português produz não são reconhecidos e continuam virando "internet"; o teste passa com
um texto pt que o Windows não produz.

### Achados

- **bloqueante** `src/server/services/pipeline/local_resilient.go:337-338` — o fragmento pt-BR de 8/14
  (`não há recursos de memória suficientes` / `nao ha ...`) não casa com o texto real do Windows em português. Medido nesta
  máquina (Windows 11, build 26300, `FormatMessage` com langid 0x0416):
  - 8 = `Não há recursos de memória disponíveis suficientes para processar este comando.` ("disponíveis" entre "memória"
    e "suficientes");
  - 14 = `Recursos de memória insuficientes disponíveis para concluir a operação.` (nenhum fragmento casa).

  O Go usa esse texto no PC do cliente: `syscall.Errno.Error` (GOROOT `src/syscall/syscall_windows.go` l. 165-180) pede a
  mensagem em en-US e, sem ela, usa o idioma do sistema. Foi o que aconteceu no 18112: o 1450 veio em português
  (Provas da demanda, l. 519). Cenário: Windows só em pt-BR, a conversão GOD, a extração ou o download falha com
  ERROR_NOT_ENOUGH_MEMORY (8) ou ERROR_OUTOFMEMORY (14) -> `isLikelyLocalStorageError` dá false, a cadeia segue e a Fila
  mostra "Não foi possível baixar o jogo pela internet agora...". É o sintoma do bug, na parte "8/14, en/pt" que o
  "O que mudar" pede. O teste passa pelo motivo errado: `local_resilient_test.go:56-57` usam um texto pt inventado (sem
  "disponíveis"), e o 14 em pt não tem caso. `CHANGELOG.md` l. 30 diz "8/14, em inglês e pt-BR". Prova: sonda
  `TestProbeRevisaoTask0065` (abaixo), cópia da HEAD -> `8 [pt-BR] halt=false` e `14 [pt-BR] halt=false`, com a Fila na
  mensagem de internet. Na mesma sonda, `halt=true` com a frase de memória para 1450/1451/1452/1455 (go, pt-BR, en-US) e
  para 8/14 em go/en-US. Correção esperada: fragmentos que casem os dois textos reais (ex.:
  `recursos de memória disponíveis suficientes` e `recursos de memória insuficientes`, mais as variantes sem acento se
  quiser manter o padrão); em `systemResourcesMessages`, os textos literais do Windows pt-BR acima (com o ponto final) no
  lugar dos inventados, mais um caso para o 14 em pt; e a frase do CHANGELOG conferida. Opcional: um teste só para Windows
  que lê `syscall.FormatMessage` em 0x0416 e 0x0409 para 8, 14, 1450 e 1455 e pula quando o idioma não está instalado.
  Não medido: o texto em outras versões do Windows.

### O que rodou

- `go test -count=1 ./services/pipeline/ ./app/` em `src/server` (validação da task) -> `ok godsend/services/pipeline 18.867s`,
  `ok godsend/app 2.773s`, rc 0 (`C:\projects\.pg-xbox360\reports\TASK-0065-revisao\validacao-go-test.txt`).
- `python pipeline.py ... build --bug TASK-0065` -> rc 0 (build:server x64/ia32, tsc, renderer:typecheck; `build.txt`).
- `go test -count=1 ./...` em `src/server` -> 15 pacotes `ok`, rc 0 (`go-test-all.txt`).
- `[ComponentModel.Win32Exception]::new(<n>).Message` (PowerShell, UI pt-BR) para 8, 14 e 1450-1455 -> os textos pt acima.
- Sonda `C:\projects\.pg-xbox360\reports\TASK-0065-revisao\zz_probe_revisao_test.go`, `TestProbeRevisaoTask0065`, em cópias
  da HEAD `e2e877b9` (`head\`) e da base `7fa86bd6` (`base\`), tiradas por `git archive`:
  `go test -count=1 -run TestProbeRevisaoTask0065 -v ./services/pipeline/`. A sonda monta a cadeia da produção:
  `&os.PathError{write, C:\x\Data0039, <texto>}` -> `iso2god: part 39: write data: %w` ->
  `classifyLocalStorageFailure(nil, "convert-god", ...)` -> `GOD convert failed: %w`. Depois segue a decisão de
  `ProcessGameWithFallback` (`isLocalStorageHalt` -> `localStagingMessage`, senão `fallbackUserMessage` com os erros do
  18112) e passa o resultado por `FormatErrorForUser` (`LogStatus`). Base: `halt=false` e a mensagem de internet em todos os
  24 casos (sintoma reproduzido). HEAD: veja o achado (`sonda-head.txt`, `sonda-base.txt`).
- Contraprova numa terceira cópia da HEAD (`contraprova\`, `isSystemResourcesError` sempre false):
  `go test -count=1 -run 'SystemResources|LikelyLocalStorage|DoNotOverlap|LocalStaging|FallbackUserMessage' ./services/pipeline/`
  -> FAIL em `TestExtractionErrorClassificationsDoNotOverlap`, `TestLocalStagingMessageForSystemResources` e
  `TestSystemResourcesErrorHaltsChainAsLocalStaging`: os testes novos dependem do predicado.
- `node probe-renderer.mjs <lane>\src\server\services\pipeline\fallback.go` (cópia de `userFriendlyError.ts` da HEAD como
  `.mts`) -> `formatErrorForUser(systemResourcesMessage, { area: "queue" })` dá `IGUAL`.

### Regressao conferida

- Fluxos fora da cadeia (`ProcessLocalISO` `conversao GOD: %w`, `ProcessGame` `GOD convert failed: %w`, `ProcessROM`
  `Download: %v` / `Extract: %v`): `FormatErrorForUser` dá o mesmo texto na HEAD e na base para 1450 pt/en e 1455 en
  (sonda `TestProbeRevisaoTask0065DirectPaths`, `diff` de `sonda-direct-head.txt` com `sonda-direct-base.txt` vazio). O
  embrulho novo em `ErrLocalStaging` não muda a frase desses fluxos. Que eles ainda culpem a internet é anterior: achado C.
- Arquivo baixado íntegro não é apagado: as mensagens de memória não são `isArchiveIntegrityError`
  (`TestExtractionErrorClassificationsDoNotOverlap` e a sonda, `integridade=false`), então
  `archive_cache.go::invalidateDownloadedArchiveOnCorruptExtract` (l. 61) devolve o erro sem invalidar.
- Disco cheio continua com a frase de disco: `TestLocalStagingMessageHidesRawDiskFullText` passou, e `isDiskFullError` vem
  antes em `localStagingMessage`. "There is not enough space on the disk" não é memória (teste novo).
- Erro de rede não para a cadeia: `classifyLocalStorageFailure` sai antes do embrulho com `isNetworkError` (não foi mexido);
  `TestClassifyLocalStorageFailureIgnoresNetworkErrors` e `TestIsNetworkErrorSeparatesDiskFromSocket` passaram na suíte.
- Repetição da fase no modo local (`stage_checkpoint.go::runDirectoryStageWithContext`, `pipeline.go` l. 416): depende de
  `isLikelyLocalDeviceError`, que o diff não mexe.
- Único chamador de `isLikelyLocalStorageError`: `classifyLocalStorageFailure` (`grep` em `src/server`). Consumidores de
  `ErrLocalStaging`: só `fallback.go` (`isLocalStorageHalt`, `haltOnLocalStorageFailure`).
- Fila do renderer: a frase sai igual de `formatErrorForUser(area: "queue")` (sonda node acima).
- T3 da suíte: `go test -count=1 ./...` rc 0.

## Revisao (rodada 2)

**Resultado:** aprovada — o bloqueante da rodada 1 foi corrigido: 8 e 14 no texto real do Windows pt-BR agora param a
cadeia com a frase de memória, e o teste novo, que lê o texto do próprio Windows, derruba os fragmentos antigos.

### Achados

- Bloqueante da rodada 1 (`local_resilient.go`, 8/14 em pt-BR): **corrigido**. `local_resilient.go:338-341` troca o
  fragmento inventado por `recursos de memória disponíveis suficientes` (8) e `recursos de memória insuficientes` (14),
  com e sem acento. Os textos são comparados em minúsculas, como os outros, e casam os textos medidos na rodada 1.
  `local_resilient_test.go:59-62` usa os literais do Windows pt-BR (e o 14 em inglês). O novo
  `system_resources_windows_test.go::TestSystemResourcesErrorMatchesWindowsText` lê `syscall.FormatMessage` em 0x0409 e
  0x0416 para 8, 14, 1450 e 1455. O sufixo `_windows` no nome do arquivo o restringe ao Windows, onde `FormatMessage`
  existe, e o teste pula o idioma que não está instalado. Nesta máquina ele roda os dois. O `CHANGELOG.md` ("8/14, em
  inglês e pt-BR") agora é verdade.
- **menor** (doc, já resolvido nesta rodada): o commit `af33c70c` apagou o título `## Revisao (rodada 1)`, e o texto da
  rodada 1 ficou sem título, dentro de `## Validacao`. Restaurei o título neste commit (só o corpo da task). No
  `## Correcao`, o título `### Rodada 2 — reprovada: ...` descreve a correção feita depois da rodada 1 reprovada, não uma
  reprovação nova.

### O que rodou

- `go test -count=1 ./services/pipeline/ ./app/` em `src/server` (validação) -> `ok godsend/services/pipeline 18.347s`,
  `ok godsend/app 2.326s`, rc 0. O mesmo com
  `-run 'SystemResources|LikelyLocalStorage|DoNotOverlap|LocalStaging|FallbackUserMessage|MatchesWindowsText' -v` -> 7
  PASS, inclusive `TestSystemResourcesErrorMatchesWindowsText`, sem SKIP e sem linha "sem texto" (en-US e pt-BR
  presentes). Saídas em `C:\projects\.pg-xbox360\reports\TASK-0065-revisao\r2-validacao-go-test.txt` e `r2-validacao-v.txt`.
- `python pipeline.py ... build --bug TASK-0065` -> rc 0 (`r2-build.txt`).
- `go test -count=1 ./...` em `src/server` -> 15 pacotes `ok`, rc 0 (`r2-go-test-all.txt`).
- Sonda da rodada 1 (`zz_probe_revisao_test.go`, `TestProbeRevisaoTask0065`) numa cópia nova da HEAD `af33c70c` (`head2\`,
  via `git archive`) -> `halt=true` com a frase de memória em 8, 14, 1450, 1451, 1452 e 1455, nas três versões (go, pt-BR,
  en-US). 1453/1454 seguem `halt=false`: fora da task, como na Observação (`r2-sonda-head.txt`).
- Contraprova (`contraprova2\`: HEAD com o `local_resilient.go` de `e2e877b9`, o dos fragmentos antigos):
  `go test -count=1 -run 'TestSystemResourcesErrorMatchesWindowsText|TestSystemResourcesErrorHaltsChainAsLocalStaging|TestLocalStagingMessageForSystemResources|TestExtractionErrorClassificationsDoNotOverlap' -v ./services/pipeline/`
  -> rc 1, os 4 em FAIL. O do Windows acusa exatamente `pt-BR 8 nao reconhecido: "Não há recursos de memória disponíveis
  suficientes para processar este comando.\r\n"` e `pt-BR 14 nao reconhecido: "Recursos de memória insuficientes
  disponíveis para concluir a operação.\r\n"`, então o teste novo pega o defeito da rodada 1 (`r2-contraprova.txt`).
- `node probe-renderer.mjs head2\...\fallback.go` (cópia do `userFriendlyError.ts` da HEAD) -> `IGUAL`. `fallback.go` e
  `src/electron-app` não mudaram no delta (`git diff e2e877b9..HEAD --quiet`).

### Regressao conferida

- Falso positivo dos fragmentos novos: no `src` só aparecem no predicado e nos testes (`grep -i "recursos de mem"`). São
  textos de falta de memória do Windows, e erro de rede continua saindo antes do embrulho (`isNetworkError`, sem mudança).
- O delta não toca `fallback.go`, `isLikelyLocalDeviceError`, `classifyLocalStorageFailure` nem os chamadores: a
  regressão da rodada 1 (fluxos fora da cadeia iguais à base, integridade, disco cheio, rede, repetição no modo local)
  continua valendo.
- origin/main andou para `673b3572` depois da base da lane (`7fa86bd6`), mas só em `src/server/infrastructure/ftp/`
  (TASK-0060; `git diff --stat 7fa86bd6 origin/main -- src/server`): nada encosta no pipeline nem em `app/`.

## Observacoes

- Laterais C registrados e commitados (`920bd3af`):
  `pipeline-fila-promete-reaproveitar-download-que-o-modo-ftp-ja-apagou_2027-01-02T00-04` (a frase, igual à do disco
  cheio, promete "o download já concluído é reaproveitado", mas fora do modo `local` o arquivo e a ISO já foram apagados:
  `pipeline.go` l. 384 e 430-431) e `pipeline-falta-de-memoria-em-rom-e-iso-local-culpa-a-internet_2027-01-02T00-04`
  (ROM e ISO da pasta Transfer não passam pela cadeia, e `FormatErrorForUser` não tem regra de memória).
- 1453/1454 (`Não existem cotas suficientes...` / `Insufficient quota...`) continuam fora do predicado. Não estão na task, e
  não há caso deles na telemetria: hipótese.
- Com a parada nova, o relato de telemetria de uma falta de memória sai com o título "Falha de armazenamento local para
  ..." (`haltOnLocalStorageFailure`), com o erro cru junto. O nome engana na triagem, sem efeito para o cliente.
