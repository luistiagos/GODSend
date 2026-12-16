---
fecha_por: prova
tasks: [TASK-0010, TASK-0011]
versao_minima: 2.12.151
---
# Bug: a Fila de tarefas troca "release incompleta" (e outras mensagens com "veio"/"cheio") por "confira a conexão USB", porque o tradutor procura `EIO` sem fronteira de palavra

- **Detectado em:** 2026-12-01 14:33 (chamado #473 do painel, sessão `26311540142175@lid`, `XBOX360_AGENT`)
- **Origem:** conversa de suporte + telemetria (erros **15109** e **15137**) + leitura de
  `src/electron-app/infrastructure/userFriendlyError.ts::formatErrorForUser` (passo 8, linha 327) e
  `src/server/services/pipeline/fallback.go::ProcessGameWithFallback` (linhas 274-282)
- **Classe:** diagnóstico (o app diz a causa errada e manda o usuário mexer no lugar errado)
- **Severidade:** P2 - Médio. A mensagem errada enganou o cliente, o agente de WhatsApp **e** o operador humano
  ("é defeito no pendrive"). O cliente trocou de porta, reiniciou o notebook e **tentou preparar o HD de novo, duas
  vezes, com "Formatar antes"** (22:55 e 22:58 UTC). Os dois preparos falharam (ver "Escopo"). O jogo nunca ia funcionar naquele HD, com
  qualquer porta. O caso virou chamado de suporte humano.
- **Complexidade:** baixa. É regex na UI, com teste unitário já montado em `tests/unit/userFriendlyError.test.cjs`.
- **Reincidência:** primeira vez registrada. O defeito vale para toda mensagem da fila que tenha `eio`/`enoent`/
  `enodev`/`enxio` dentro de uma palavra.

## Sintoma, na ordem em que o cliente viveu

Notebook Windows 10 19045, Companion **2.12.134**, HD externo de 500 GB ("JMicron Generic", D:), preparado como
RGH às 16:51 UTC de 2026-11-29. Horários em UTC (os do `Wpp_proccess` e os da telemetria estão no mesmo relógio:
o log do app, em `Z`, bate com os prints do cliente).

1. **17:34** — o cliente põe na fila `Grand Theft Auto V + MOD Definitive Edition 1.5.1 ( COPIA E COLA )`. A
   pipeline recusa: `release incompleta: ... exige o conteudo de instalacao do Disco 1 em
   Content/0000000000000000/545408A7/00000002, que nao veio no arquivo baixado nem esta no destino (faltam
   545408A700000000, ..., 545408A700000003)` (telemetria **15109**).
2. **17:47** — o print do cliente mostra, na Fila de tarefas: *"Grand Theft Auto V + MOD Definitive Edition 1.5.1
   ( COPIA E COLA ) Erro — Um arquivo ou o dispositivo deixou de responder no meio da operação. Confira a conexão
   USB (tente outra porta) e tente novamente."* **[208244]**
3. O agente manda trocar de porta e fechar pastas **[208246]**. Às **22:21** a mesma recusa (telemetria **15137**).
   Às 22:28 o cliente escreve *"Nenhum jogo está baixando"* **[208653]**, *"Ele carrega e no final apar cê essa mesmo
   msg"* **[208668]**, *"Eu já fiz isso"* **[208671]**, *"Reiniciei tbm o notebook"* **[208675]**.
4. **22:55 e 22:58** — o cliente prepara o HD **de novo, com "Formatar antes"**, e os dois preparos falham
   (telemetria 15144 e 15145, ver "Escopo").
5. **00:37 (30/11)** — o operador humano lê a mesma tela: *"Este erro pelo que vi e referente ao seu pendrive/hd. O
   jogo baixa, mas na hora de enviar para o pendrive da erro... Se mesmo assim o erro continuar então e defeito no
   pendrive"* **[208946]**.
6. **00:46** — *"Soh aquele que não baixou"* / *"Consegui baixar outro"* **[208987, 208989]**: o HD grava outros jogos.
   O defeito nunca foi do HD.

## Evidência

| Fonte | O que prova |
|---|---|
| telemetria **15109** (`2026-11-29 17:34:10`) e **15137** (`22:21:31`), `xbox-360-companion/pipeline`, `fallback.go::ProcessGameWithFallback`, `pipeline v2.12.134`, `windows/amd64` | a causa real foi `release incompleta` nas duas vezes; logs `seq1`/`seq2`: IA *"not found in Internet Archive"*, Minerva *"jogo nao encontrado no catalogo"* |
| telemetria 15104/15105/15106/15144/15145 (mesmo `win32/x64/10.0.19045`, `ElectronApp v2.12.134`) | o log anexo traz `C:\Users\tatua\...`, `hostname: STUDIO-EDD-TATTOO` e `D:\` "JMicron Generic" 500105740288 bytes, o mesmo HD do print **[208041]**: é o cliente do chamado. Sem `account_id` (edição sem conta) |
| `Wpp_proccess` **208244** | o texto que a fila mostrou, sem letra de unidade (`ctx.driveRoot` vazio), igual ao ramo `ENOENT|ENODEV|ENXIO|EIO` |
| reprodução (abaixo) | a mensagem real da pipeline vira exatamente esse texto |

Reprodução, contra `src/electron-app/infrastructure/userFriendlyError.js` (o que os testes carregam):

```
node -e 'const {formatErrorForUser}=require("./infrastructure/userFriendlyError.js");
  console.log(formatErrorForUser("release incompleta: ... que nao veio no arquivo baixado nem esta no destino (faltam ...)",{area:"queue"}))'
-> Um arquivo ou o dispositivo deixou de responder no meio da operação. Confira a conexão USB (tente outra porta) e tente novamente.
```

Trocando só `nao veio` por `nao chegou`, a mesma chamada devolve a mensagem da pipeline intacta.

## Causa raiz

Provada no código e na reprodução:

1. `fallback.go::ProcessGameWithFallback` (L274-282) grava na fila `app.FormatErrorForUser(summaryErr.Error())`.
   Para `release incompleta: ...` o tradutor Go (`app/user_error.go::FormatErrorForUser`) não tem ramo e o
   `goTechnicalLeakRE` usa `\bEIO\b`, então devolve a frase em português intacta. Até aqui, certo.
2. A Fila (`renderer/components/QueuePage.tsx`, L114-116) traduz **de novo**:
   `formatErrorForUser(job.message, { area: "queue" })`.
3. Em `userFriendlyError.ts::formatErrorForUser`, o passo 8 (L327) testa `/ENOENT|ENODEV|ENXIO|EIO/i`: com `i` e sem
   `\b`, `EIO` casa com o **"v`eio`"** de *"que nao veio no arquivo baixado"*. Devolve o texto de USB (L331).
4. O passo 9 (L334-337: *"Multi-disc / incomplete release / already friendly Portuguese messages"*) existe para
   deixar passar essa frase, mas nunca é alcançado.

O mesmo passo 8 pega outras mensagens que o **próprio tradutor Go** já entregou em português (medido com o mesmo
`node -e`):

| Mensagem que a pipeline grava na fila | O que a Fila mostra |
|---|---|
| *"Esta versão do jogo **veio** com defeito do servidor de origem..."* (`pacote huggingface corrompido`, `user_error.go` L46) | "...deixou de responder... confira a conexão USB" |
| *"O arquivo baixado **veio** incompleto ou danificado..."* (`extract failed`/`corrupt`, L128) | "...deixou de responder... confira a conexão USB" |
| *"...o disco do computador ficou cheio..."* (L136) | "O arquivo baixado veio incompleto ou danificado..." (casou `rar` dentro de "prepa**rar**", passo 7, L289) |

O passo 7 tem o mesmo defeito: `/Extract failed|corrupt|invalid archive|7z|rar|unexpected EOF/i` casa `rar` em
"preparar", "comprar", "encontrar".

## Escopo — o que NÃO é este bug

- **A recusa da release `Definitive Edition 1.5.1 ( COPIA E COLA )`** é o bug aberto
  [pipeline-xex-com-default-xex-na-raiz-do-arquivo-nao-ve-o-content-ao-lado-e-recusa-disco-de-instalacao-que-veio-junto_2026-10-16T06-24](../pipeline-xex-com-default-xex-na-raiz-do-arquivo-nao-ve-o-content-ao-lado_2026-10-16T06-24/pipeline-xex-com-default-xex-na-raiz-do-arquivo-nao-ve-o-content-ao-lado_2026-10-16T06-24.md):
  o conteúdo do Disco 1 vem no arquivo e a pipeline não o enxerga. Este chamado foi anexado lá. Este doc trata só
  da **mensagem**: mesmo com aquele corrigido, qualquer frase com "veio"/"cheio"/"meio" continua virando "USB".
- **Os dois preparos que falharam às 22:56 e 22:58** (`ENOENT` no `rename` do staging e `scandir 'D:\'` com o D:
  ainda listado a cada 5 s) foram anexados como evidência ao bug do modal "Formate o disco"
  ([../retest/badavatar-modal-formate-o-disco-do-windows-no-preparo-acima-de-32gb-desfaz-o-pendrive_2026-11-28T23-20.md](../../no-ar/badavatar-modal-formate-o-disco-do-windows-no-preparo-acima-de-32gb_2026-11-28T23-20/badavatar-modal-formate-o-disco-do-windows-no-preparo-acima-de-32gb_2026-11-28T23-20.md)).
  Este bug só explica por que o cliente foi refazer o preparo.
- O agente de WhatsApp e o operador repetiram o que a tela dizia. Não há bug do agente **nesta** parte.

## Tarefas propostas / Próximos passos

| # | o quê | onde | teste que prova |
|---|---|---|---|
| T1 | Fronteira de palavra nos códigos de errno dos passos 7 e 8: `\b(?:ENOENT\|ENODEV\|ENXIO\|EIO)\b` e `\b(?:7z\|rar)\b` (conferir também `stall`, `corrupt` e os outros fragmentos curtos dos passos 6-8) | `infrastructure/userFriendlyError.ts::formatErrorForUser` (e recompilar o `.js` que os testes carregam) | `userFriendlyError.test.cjs`: a mensagem real do erro 15109, `"...veio com defeito..."`, `"...veio incompleto..."` e `"...ficou cheio..."` com `area: "queue"` **não** devolvem o texto de USB; `"ENOENT: no such file"` e `"EIO: i/o error"` continuam devolvendo |
| T2 | Frase leiga para `release incompleta` no tradutor Go, em vez do texto com `Content/0000.../545408A7/00000002`: algo como *"Esta versão do jogo precisa do conteúdo do disco de instalação, que não veio no arquivo. Escolha outra versão do jogo na lista (a que tem os 2 discos)."* | `src/server/app/user_error.go::FormatErrorForUser` | `user_error_test.go`: a mensagem do 15109 devolve a frase nova; e a frase nova passa pelo `formatErrorForUser` do renderer sem virar USB |
| T3 | Avaliar se a Fila precisa traduzir de novo o que o backend já traduziu (`QueuePage.tsx` L114-116). Não mudar sem T1: a dupla tradução também protege contra texto cru que escape do Go | `renderer/components/QueuePage.tsx` | decisão registrada aqui |

`renderer-dist` é versionado: mexeu no renderer, rodar o `vite build` e commitar os arquivos novos.

## Análise para execução da T1 (2026-12-04)

Reincidência: o dono viu a mesma tela nesta máquina em 2026-12-04, com o mesmo `release incompleta` (log do app, L613-622; a causa
da recusa está no doc da pipeline, seção "Reincidência na máquina do dono").

- `infrastructure/userFriendlyError.ts::formatErrorForUser` — passo 7 L283 (`stall` sem fronteira: casa com "in**stall**"), L289
  (`7z|rar` casa com "prepa**rar**"), passo 8 L327 (`EIO` casa com "v**eio**"/"ch**eio**"/"m**eio**"). O passo 9 (L335) devolve a frase
  intacta quando `hasTechnicalErrorLeak` é falso; o `TECHNICAL_LEAK_PATTERN` (L37-72) já usa `\b` nos errno e não casa com a
  mensagem de `release incompleta` (não tem `failed`/`missing`/caminho `X:\`).
- O `.js` que os testes carregam é gitignorado (`.gitignore:28`) e sai do `npm run tsc` em `src/electron-app`.
- Textos exatos do Go para o teste: `app/user_error.go` L46 ("veio com defeito"), L128 ("veio incompleto"), L136 ("ficou cheio").
- Fora da T1, registrado aqui e não mexido: `530` (passo 6, L253) casa com "1530 MB" e `4 GB` (passo 8, L300) casa com "14 GB".
  São números, não fronteira de palavra, e pedem outro desenho.

Execução: `\b` em `stall`, `7z|rar` e `ENOENT|ENODEV|ENXIO|EIO`. Teste em `tests/unit/userFriendlyError.test.cjs`: a mensagem do
15109 e as três frases do Go passam intactas com `area: "queue"`, enquanto `EIO: i/o error`, `ENOENT: no such file` e `Extract
failed: rar` continuam traduzidos. Mutação: tirar o `\b` do `EIO` deve reprovar o teste. `QueuePage.tsx` não muda, mas o renderer
importa o tradutor, então precisa do `vite build`.

## T1 executada (2026-12-04, 2.12.139)

- `userFriendlyError.ts`: `\bstall`, `\b(?:7z|rar)\b` e `\b(?:ENOENT|ENODEV|ENXIO|EIO)\b`.
- Teste novo em `userFriendlyError.test.cjs`, que **reprovou antes** da correção (a mensagem do 15109 virou o texto de USB). Depois
  de `npx tsc && node --test tests/unit/*.test.cjs`: 505/505. Mutação (tirar o `\b` do `EIO` no `.js`) reprova o teste novo, e
  restaurado ele volta a passar.
- `renderer-dist`: **não commitado**. Outra sessão tinha `renderer/` sem commit, e o build dela das 17:49 (`index-C1XebYQc.js`)
  pegou um estado intermediário meu, com a regex sem as barras (`b(?:ENOENT...)b`). O `npx vite build` refeito deixou na árvore
  `index-DolDk6-H.js` com as três regex certas. Esse bundle deve ser commitado junto com o renderer daquela sessão, e o
  `build:win` refaz o bundle de qualquer forma.
- Para fechar: versão publicada + uma recusa `release incompleta` aparecendo na Fila com o próprio texto. T2 (frase leiga no Go) e
  T3 continuam abertas.

## Planejamento (pipeline 20261212-2225, 2026-12-12)

**Veredito:** corrigir — 1 task `implementacao` (`go-frase-leiga-release-incompleta`, a T2 da tabela acima). A T1 já está no
`origin/main` (`d07b91a`, 2.12.139: `userFriendlyError.ts` L283/L289/L328 com `\b`, conferido nesta worktree). A T3 se
decide aqui, sem código (abaixo).
**Complexidade:** baixa — texto de mensagem num tradutor (um ramo em `user_error.go`) mais testes de unidade.
**Severidade:** medio — a mensagem errada mandou cliente, agente e operador mexerem no lugar errado; há contorno
(escolher outra versão) e atinge só releases recusadas por falta do disco de instalação (hoje GTA V).
**fecha_por:** `prova` — a Aceitação reproduz a recusa nesta máquina com uma ISO montada (TitleID de GTA V) na pasta
Transfer e destino numa pasta local (Roteiro E2E). Sem `casador`: o erro da telemetria (`release incompleta`, 15109) é a
recusa legítima da pipeline, não este defeito; casá-lo reabriria o bug a cada recusa correta.
**Arquivos a alterar (reserva da onda):**
- `src/server/app/user_error.go` — ramo `release incompleta` no grupo 1 de `FormatErrorForUser`
- `src/server/app/user_error_test.go` — caso com a mensagem do 15109 + idempotência
- `src/electron-app/tests/unit/userFriendlyError.test.cjs` — a frase nova passa intacta pelo renderer (`area: "queue"`)

### Causa raiz (símbolos abertos)
- `src/server/services/pipeline/companion_content.go::requireInstallContent` (L370-404) — com o destino lido e sem o
  conjunto de pacotes, devolve `release incompleta: <jogo> exige o conteudo de instalacao do Disco %d em
  Content/0000000000000000/<TID>/<tipo>, que nao veio no arquivo baixado nem esta no destino (<problema>)` (L397).
  Destino ilegível/sem conexão ou job irmão pendente não erram (aviso em `IncompleteRelease`). Só o TitleID `545408A7`
  está em `models/compat.go::mandatoryInstallDiscs` (L443-447).
- Chamadores: `companion_content.go` L295 (`installCompanionDiscContent`), `requireInstallContentForISO` (L351) a partir de
  `pipeline.go` L317 (archive IA) e `stage_checkpoint.go::convertAndFinalizeGODResilient` L501 (inclui
  `pipeline.go::ProcessLocalISO`, ISO da pasta Transfer).
- `src/server/services/pipeline/fallback.go::ProcessGameWithFallback` (L274-282) — `userMsg = app.FormatErrorForUser(summaryErr.Error())`
  e `s.App.LogStatus(gameName, "Error", userMsg)`.
- `src/server/app/app.go::LogStatus` (L155-181) — com `state == "Error"` loga o cru e chama `FormatErrorForUser` **de novo**
  (L163) antes de gravar no `JobQueue` e na fila durável. Logo a frase do Go é traduzida duas vezes no caminho do
  fallback: tem de ser idempotente.
- `src/server/app/user_error.go::FormatErrorForUser` (L24-157) — sem ramo para `release incompleta`; o texto não casa o
  `goTechnicalLeakRE` (sem `failed`, sem `X:\`, `EIO` com `\b`) e volta cru (L156). Os ramos L94 (`"530"`) e L108
  (`"401"`/`"403"`) testam dígitos sem fronteira: o ramo novo tem de vir antes deles.
- `src/electron-app/renderer/components/QueuePage.tsx` L114-116 — traduz de novo com `formatErrorForUser(job.message,
  {area:"queue"})`. `infrastructure/userFriendlyError.ts::formatErrorForUser` (L141-345): com T1, a frase crua passa
  pelo passo 9 (L335) intacta — hoje a Fila mostra o texto técnico com `Content/...` e `faltam 5454...`, não mais o de USB.

### Provas (comando literal -> resultado)
- `grep -n "EIO\|7z|rar\|stall" src/electron-app/infrastructure/userFriendlyError.ts` -> L283 `\bstall`, L289
  `\b(?:7z|rar)\b`, L328 `\b(?:ENOENT|ENODEV|ENXIO|EIO)\b` (T1 no main).
- `git log --oneline -5 -- src/electron-app/infrastructure/userFriendlyError.ts` -> `d07b91a fix(electron): Fila nao troca mais "release incompleta" ... (2.12.139) [T1]`.
- `grep -rn "release incompleta" --include=*.go src/server | grep -v _test` -> um produtor só, `companion_content.go:397`.
- Teste de unidade da T1 já tem o literal do 15109: `tests/unit/userFriendlyError.test.cjs` L91.

### Hipóteses descartadas (e por quê)
- **T3 — tirar a segunda tradução da Fila:** descartado. `QueuePage` junta jobs `pipeline` (já traduzidos no Go) e jobs
  `ftp` (`UnifiedJob.source`, L23), cujas mensagens vêm do Electron sem passar pelo Go; a tradução do renderer é a rede de
  segurança deles e do texto cru que escape do Go. Com T1 ela é segura para frases em português. Decisão: `QueuePage.tsx`
  não muda.
- **Traduzir no renderer em vez do Go:** descartado. O Go é quem conhece a mensagem (e a fila durável grava a frase já
  traduzida em `LogStatus`); traduzir só no renderer deixaria o texto cru na fila persistida e no `/status`.
- **`casador` de telemetria:** descartado (acima).
- **Variante irmã:** os ramos de dígitos (`530`, `401`/`403` no Go; `530`, `4 GB` no renderer) têm o mesmo mecanismo
  (substring sem fronteira), mas não se achou mensagem real que caia neles; sem cenário concreto, fica em
  `## Observações` da task, não vira ampliação nem achado.

### Tarefas
- [ ] `go-frase-leiga-release-incompleta` (`implementacao`) — `user_error.go::FormatErrorForUser` ganha o ramo
  `release incompleta` com frase leiga (Disco N, sem caminho/hexa, idempotente, intacta no renderer) — prova:
  `user_error_test.go` (caso 15109 + idempotência, reprovando antes) e `userFriendlyError.test.cjs` (frase intacta com
  `area: "queue"`).

### Plano de teste
- **Offline (sem slot):** `go test -count=1 ./app/... ./services/pipeline/...` em `src/server`; `npm --prefix
  src/electron-app run test:safety`. Mutação: sem o ramo novo, o caso Go reprova.
- **T2 reprodução como o usuário (E2E, no slot):** ver `## Roteiro E2E` (ISO de GTA V montada na Transfer, destino pasta
  local, a Fila mostra a frase).
- **Controle positivo:** na base (`deploy --at-base`), o mesmo caminho mostra na Fila o texto cru `release incompleta:
  ... Content/0000000000000000/545408A7/00000002 ... (faltam 545408A700000000, ...)`.
- **T3 regressão direcionada:** outras mensagens de erro da Fila continuam traduzidas (caso de rede
  `TestLogStatusTranslatesErrorForQueue`; `EIO: i/o error`/`ENOENT` ainda viram o texto de USB no renderer); job
  `Ready` com aviso `ATENCAO:` de `IncompleteRelease` (não passa pelo tradutor) inalterado.

### Sessões seguintes
- dev: effort medium, ultrathink não — um ramo de texto com restrições já listadas na task.
- teste (Aceitação): o E2E monta uma ISO de teste; detalhado no roteiro.

## Roteiro E2E

**Caminho do usuário:** o cliente põe na fila uma versão de GTA V que não traz o Disco 1 de instalação, com destino num pendrive/HD que também não o tem; a pipeline recusa e a Fila de tarefas mostra a mensagem. Aqui o destino é uma pasta local (o defeito não depende de FAT32/USB) e a release é uma ISO de teste pequena na pasta Transfer, para não baixar 16 GB.

**Preparo (descartável, nunca commitado):**
1. Monte a ISO de teste com o helper que os testes já usam: um `_test.go` temporário em `src/server/services/pipeline/` que chame `buildAc4Disc2XexISO(t)`, troque o Title ID como `install_content_test.go::TestPlayableGTAVISORequiresInstallContent` faz (`binary.BigEndian.PutUint32(image[0x22*2048+32+12:], gtaVTitleID)`) e copie o resultado para `Grand Theft Auto V (World) (Disc 2) (Play).iso` numa pasta da evidência. Rode só esse teste (`go test -run <Nome> ./services/pipeline/`) e apague o `_test.go` em seguida.
2. Copie a ISO para a pasta Transfer do app da lane (Configurações mostra o caminho efetivo).
3. Crie uma pasta de destino local vazia (ex.: `<evidência>\destino`).

**Passos na UI (`npm start` na lane, ou Playwright `_electron.launch`):**
1. Catálogo/Browse, lista local (pasta Transfer) -> o jogo `Grand Theft Auto V (World) (Disc 2) (Play)`.
2. Instalar no formato **GOD** com destino na pasta local criada.
3. Abrir a Fila de tarefas e esperar o job terminar em **Erro**.

**Sinal:**
- **Base (controle positivo, `deploy --at-base`):** a linha do job mostra o texto técnico `release incompleta: ... Content/0000000000000000/545408A7/00000002, que nao veio no arquivo baixado nem esta no destino (faltam 545408A700000000, ...)`.
- **Com a correção:** a linha mostra a frase leiga nova (cita o Disco 1, manda baixar o Disco 1 para o mesmo destino ou escolher outra versão), **sem** `release incompleta`, `Content/`, `545408A7`, `faltam` e **sem** o texto de USB (`Confira a conexão USB`). Complemento: `GET /status` (ou a rota da fila) devolve a mesma frase no `message` do job; o console do backend na Home mantém o `[JOB ERROR] ... release incompleta: ...` cru (log técnico preservado).
- Print da linha da Fila (`page.screenshot` da janela) nas duas rodadas.

**Regressão direcionada:**
- `go test -count=1 ./...` em `src/server` e `npm --prefix src/electron-app run test:safety`: sem `fail` novo.
- Pôr os 4 pacotes `545408A70000000[0-3]` (os do `writeGTAVInstallSet`, gerados pelo mesmo teste temporário) em `<destino>\Content\0000000000000000\545408A7\00000002` e repetir: o job não termina com a frase nova (passa da conferência do Disco 1; qualquer falha adiante, ex. a conversão GOD da ISO de teste, é outra mensagem e não é deste bug).

## Concluída pela prova em 2026-12-16

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.151 (tag `publicado/2.12.151`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Sem `casador`: nada a reabre sozinha; um erro novo vira bug novo na triagem.
