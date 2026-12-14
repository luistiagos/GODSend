---
tipo: implementacao
demandas: [pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40]
depende_de: []
---
# Disco jogavel entregue "com aviso" vira erro quando a tarefa do Disco 1 termina sem gravar

Bug: `pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40` (Causa raiz item 2; T2 da
tabela "Correcao planejada"; secao "Planejamento (pipeline 20261214-1244)").

## Objetivo

Hoje, quando o disco jogavel de um titulo de `mandatoryInstallDiscs` (GTA V, `545408A7`) roda ANTES da tarefa do
Disco 1 (instalador), `requireInstallContent` o entrega com o aviso "o conteudo de instalacao do Disco 1 ainda sera
gravado pela tarefa X" e ele fica `Ready` ("Pronto"). Se a tarefa X depois termina em erro, nada reavalia o disco
jogavel: a Fila continua dizendo "Pronto" com uma promessa que nao se cumpriu (chamado #586: Disco 2 `Pronto` com o
aviso, Disco 1 vermelho). Objetivo: quando a tarefa do Disco 1 TERMINA (nao a cada erro intermediario) sem ficar
`Ready`, o disco jogavel que esperava por ela deixa de ser `Ready` e passa a `Error`, com a mensagem de release
incompleta.

## O que mudar

1. `src/server/app/app.go` — estado novo no `App`: o vinculo "disco jogavel entregue -> tarefa do disco de
   instalacao que ainda vai grava-lo" (ex.: `sync.Map` playable -> struct{installJob string; discNumber byte; where
   string}), com metodos exportados para registrar, esquecer e "assentar" o vinculo (nomes a criterio do dev;
   comentario citando `[[pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40]]`).
   - **Assentar** (`settle(installJob)`): le o estado final de `installJob` em `JobQueue` (e `SuppressedJobs`):
     - `Ready` -> apaga os vinculos que apontam para ele (a promessa se cumpriu);
     - `Error`, entrada ausente ou suprimida -> para cada disco jogavel P vinculado a ele: se P esta `Ready` e nao
       suprimido, `a.LogStatus(P, "Error", fmt.Sprintf("release incompleta: %s exige o conteudo de instalacao do Disco
       %d em %s, e a tarefa %q que ia grava-lo terminou sem grava-lo", P, n, where, installJob))`; se P ainda nao esta
       `Ready` (ex.: `Pending FTP`), marca o vinculo como falho para o passo 3; apaga o vinculo nos dois casos;
     - `Queued`/`Processing`/`Pending FTP` -> nao faz nada (a tarefa ainda vai rodar ou retentar).
   - **Onde assentar:** em `App::ReleaseGameJob` (apos o pipeline inteiro do job retornar: `handlers.go:604`,
     `handlers.go:833`, `queue_resume.go:88` usam `defer ReleaseGameJob`). **NAO** em `LogStatus` a cada `"Error"`:
     o `Error` sai tambem no meio da cadeia de fallback — `digital.go::processContentInstallFromISO` (L77) loga
     `Error` "Content extract" quando o provedor IA falha e o `ProcessGameWithFallback` ainda tenta o minerva. Virar o
     P nesse ponto seria falso se o minerva gravar o Disco 1 depois.
   - O texto precisa conter `release incompleta` e `do Disco N em Content/`: e o que `app/user_error.go::
     FormatErrorForUser` (ramo 1, `installDiscNumberRE`) traduz para "Esta versao do jogo so funciona com o conteudo
     de instalacao do Disco N ... Baixe tambem o Disco N deste jogo ... e tente novamente". Nao mexer em
     `user_error.go` nem no renderer.
2. `src/server/services/pipeline/companion_content.go::requireInstallContent` — no ramo `case sibling != ""` (onde
   grava o aviso "ainda sera gravado pela tarefa"), registrar o vinculo `gameName -> sibling` com `spec.DiscNumber` e
   `where`. Nos dois ramos de sucesso (`containsInstallSet` e `checked && problem == ""`), esquecer o vinculo de
   `gameName` (junto do `IncompleteRelease.Delete` que ja existe). Nao mudar a decisao de entregar ou falhar.
3. `src/server/app/app.go::LogStatus`, ramo `state == "Ready"` — se P tem vinculo marcado como falho (o Disco 1
   terminou mal enquanto P estava em `Pending FTP`), trocar a entrega por `Error` com o mesmo texto do item 1, em vez
   de anexar o aviso velho de `IncompleteRelease`.

Cuidados: `LogStatus` ja ignora jogo suprimido (removido da Fila): manter o `LogStatus` como unico caminho da troca de
estado (`persistJobState` vem junto; o registro duravel de P ja foi apagado no `Ready`, entao a troca e so em
memoria — nao ressuscita o job no proximo boot). Nao chamar nada que trave `gameProcessingMu` de dentro do settle.
Limitacao aceita (escrever no comentario): apos reiniciar o app o vinculo se perde (o P `Ready` nao e duravel).

Doc-sync: atualizar em `AGENTS.md` (bloco `pipeline/`, frase "Destino ilegivel, pacote manual e tarefa do Disco 1
da mesma release ainda na fila (`pendingInstallDiscJob`) entregam com aviso em `IncompleteRelease`") o que acontece
quando essa tarefa termina sem gravar; e a frase do `app.go`/`LogStatus` no bloco `app/`. `CHANGELOG.md`
`[Unreleased]` `### Fixed` (sem subir versao).

## Teste que prova (falha contra o codigo atual)

- `src/server/services/pipeline/install_content_test.go` (ao lado de `TestPlayableDiscDefersToAQueuedInstallDisc`):
  Disco 2 `requireInstallContent` com o Disco 1 `Queued` -> `LogStatus(play, "Ready", ...)`; depois o Disco 1 vai a
  `Error` e o lane dele e liberado (`RegisterGameJob`/`AcquireGameJob`/`ReleaseGameJob` reais, ou o metodo de
  assentar) -> `JobQueue[play].State == "Error"` e a mensagem cita o Disco 1. Contra o codigo atual fica `Ready`.
- Mesma bateria: (a) Disco 1 `Error` intermediario seguido de `Ready` antes do release do lane -> P continua `Ready`
  (prova que nao vira no erro do meio do fallback); (b) Disco 1 `Ready` -> P continua `Ready` e o vinculo some;
  (c) P em `Pending FTP` quando o Disco 1 falha -> o `LogStatus(P, "Ready", ...)` seguinte vira `Error`; (d) P
  suprimido (removido) -> nada e recriado em `JobQueue`.
- Mutacao: assentar em `LogStatus` a cada `Error` deve reprovar o caso (a).

## Plano de teste da task

- Offline: `go test -count=1 ./app ./services/pipeline ./interfaces/http` em `src/server` (verde, com os casos novos)
  e o build do helper.
- E2E: fica para a Aceitacao (roteiro E2E do doc da demanda).
