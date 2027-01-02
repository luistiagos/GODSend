---
tipo: implementacao
demandas: [xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55]
depende_de: []
---
# O tradutor de erros do backend Go só reconhece 530 (e 401/403) como número inteiro

Demanda: [[xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55]]. Ampliação: o mesmo
mecanismo da tarefa 2 do doc (código de FTP casado dentro de outro número) no tradutor do backend, que escreve o texto
de erro da Fila.

## Objetivo

`src/server/app/user_error.go::FormatErrorForUser` (chamado por `app.go::LogStatus` em todo estado `Error`, e por
`services/pipeline/fallback.go`) usa `strings.Contains(lower, "530")` (linha ~121) e, mais abaixo,
`strings.Contains(lower, "401") || strings.Contains(lower, "403")` (linha ~140). Qualquer número, nome de arquivo em
hexadecimal ou Title ID que contenha esses dígitos troca a mensagem. Cenário lido no código (não executado em Go):
`services/content/content.go:1074/1184` e `services/pipeline/rom.go:131` gravam `FTP upload: %v`, e
`infrastructure/ftp/client.go:255` monta `STOR <nome do arquivo local>: <erro>`; um envio que cai no meio com um arquivo
de nome `F2A1B5309C...` passa por nenhum caso anterior e cai no do 530: a Fila diz "O Xbox 360 recusou o usuário ou a
senha da conexão" para uma queda de rede. O mesmo texto no Electron (`formatErrorForUser`, área `queue`, regex `/530/`)
deu o texto de senha na medição do planning (2027-01-01). Title IDs como `555308B6` (`models/compat.go`) também
contêm 530.

## O que mudar

- `user_error.go::FormatErrorForUser`: trocar os três `strings.Contains` de número por regex de número solto
  (`\b530\b` no caso da linha ~121; `\b(?:401|403)\b` no da linha ~139), em duas variáveis NOVAS de nível de pacote,
  declaradas ao lado de `goTechnicalLeakRE` (ex.: `ftpAuthCodeRE`, `httpAuthCodeRE`). **Não** reuse nem renomeie
  `goTechnicalLeakRE`: ela é a rede de segurança do passo 9 e de `stripTechnicalSuffix`. `regexp` já é importado. O
  comentário da linha ~36 ("trip the digit branches") continua verdadeiro; não mexa no caso da release incompleta.
- Medição da revisão do plano (cópia de `user_error.go` fora da worktree, `go run`, go1.26.6): hoje
  `"FTP upload: STOR F2A1B5309C: 426 Connection interrupted"` e `"Title 555308B6 falhou: arquivo 14013 ausente"` dão o
  texto de senha; com as duas regex acima, o primeiro dá "Não foi possível enviar o jogo para o seu Xbox 360..." e o
  segundo volta igual; `"530 Login incorrect"`, `"FTP upload: STOR default.xex: 530 not logged in"` e `"HTTP 401"`
  continuam como estão.

## Teste que prova

`src/server/app/user_error_test.go`, um teste novo:
- `"FTP upload: STOR F2A1B5309C: 426 Connection interrupted"` não fala em senha (cai no caso de FTP: "Não foi possível
  enviar o jogo para o seu Xbox 360...");
- `"530 Login incorrect"` e `"ftp: 530 not logged in"` continuam dando o texto de senha;
- um texto com `555308B6` não dá o texto de senha **nem** o de download recusado (hoje dá o de senha: só conferir
  "recusado" passaria sem a correção); um com `14013` não dá o de download recusado; `"HTTP 401"`/`"status 403"`
  continuam dando (o caso `TestFormatErrorForUserTranslatesTechnicalErrors` já cobre parte: mantenha).
- Contraprova: voltar para `strings.Contains` derruba o teste.

## Plano de teste da task

- Offline: `go test -count=1 ./app/` em `src/server`, e a suíte inteira `go test -count=1 ./...` sem `fail` novo.
- Regressão: `TestLogStatusTranslatesErrorForQueue` e os testes de release incompleta continuam verdes.

## Correcao (pipeline 20270101-2216, rodada 1)

- `src/server/app/user_error.go`: variaveis novas `ftpAuthCodeRE` (`\b530\b`) e `httpAuthCodeRE` (`\b(?:401|403)\b`) ao lado de `goTechnicalLeakRE` (intocada); `FormatErrorForUser` usa as duas no lugar dos tres `strings.Contains` de numero.
- `src/server/app/user_error_test.go::TestFormatErrorForUserAuthCodesOnlyAsWholeNumber`: os 7 casos do plano.

## Validacao

- `cd src/server && go test -count=1 ./app/` -> `ok godsend/app 2.812s`.
- `go test -count=1 ./...` -> todos `ok` (nenhuma linha fora de `ok`/`no test files`).
- Contraprova: com os `strings.Contains` de volta (sed temporario, arquivo restaurado), `go test -run AuthCodesOnly ./app/` teve 3 erros `must not contain` (F2A1B5309C->senha, 555308B6->senha, 14013->recusado).
- Build do helper: ver `## Estado`.

## Estado

- Feito: codigo, teste, CHANGELOG, validacao Go. Proximo: `build --bug TASK-0073` e `entregar --bug TASK-0073`.
