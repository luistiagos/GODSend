---
fecha_por: dono
tasks: [TASK-0070, TASK-0071, TASK-0072, TASK-0073, TASK-0080]
---
# Bug: as mensagens próprias do preparo para Xbox One/Series nunca chegam à tela; o cliente lê sempre "feche as pastas"

- **Detectado em:** 2026-12-29 (ao corrigir [[xbox-one-series-preparo-para-quando-o-windows-nao-devolve-a-particao-da-letra_2026-12-29T17-20]])
- **Origem:** `src/electron-app/infrastructure/userFriendlyError.ts::formatErrorForUser` com os erros de `ntfsXboxFormat.ts`
- **Errors (serviço):** 17165 (2026-12-17) é um caso deste fluxo: "A unidade D: mudou antes do preparo"
- **Classe:** ux
- **Severidade:** P3. O preparo para pelo motivo certo, mas a orientação na tela é errada
- **Complexidade:** baixa (texto)
- **Versões:** 2.12.169 (medido) e anteriores com o mesmo código

## Sintoma

O script para com um texto que diz o que fazer, por exemplo "O dispositivo em E: está em exFAT, e não em NTFS. Marque 'Formatar e preparar do zero'". A tela mostra:

> Não foi possível concluir a verificação do seu pendrive ou HD (E:). Feche todas as pastas abertas dele, desconecte e conecte em outra porta USB e tente novamente.

## Causa raiz

O `catch` do script grava `$_ | Out-String`, que junta `CategoryInfo` e `FullyQualifiedErrorId` ao texto. `hasTechnicalErrorLeak` reconhece essas palavras e
`formatErrorForUser` troca a mensagem inteira pelo texto geral de `drive-maintenance`.

Segundo efeito: o padrão `/530/` (senha de FTP) casa com o nome do arquivo temporário (`godsend_xenia_ntfs_<milissegundos>.ps1`), que aparece no erro. Quando o número
contém 530, a tela diz "O Xbox 360 recusou o usuário ou a senha da conexão".

## Medição (2026-12-29)

As 15 mensagens `throw` de `ntfsXboxFormat.ts`, lançadas no PowerShell 5.1 e passadas por `formatErrorForUser` com `{ area: "drive-maintenance", driveRoot: "E:\\" }`:
**15 de 15** viram o texto geral. Com `..._1798530892798.ps1` no erro, sai o texto da senha do Xbox 360.

## Tarefas propostas

1. Traduzir no `userFriendlyError.ts` os casos que o cliente pode resolver: dispositivo trocado, fora de NTFS, mais de uma partição ou somente leitura, sem letra
   depois de formatar, disco escolhido como "sem letra" que está montado, falha de permissão. Não mostrar o texto do script como está: alguns trazem GUID, número de disco e "icacls". Teste com o texto real de cada um.
2. Não deixar `/530/` casar dentro de outro número. Teste com o nome de arquivo acima.

## Critérios para fechar

- [ ] Cada caso da tarefa 1 mostra a própria orientação
- [ ] Nenhum erro de preparo de disco fala em usuário ou senha do Xbox

## Planejamento (pipeline 20270101-2216, 2027-01-01)

**Veredito:** corrigir — 4 tasks de `implementacao`, todas em tradutor de erro (texto), sem mudar o script nem o fluxo
do preparo: `codigo-530-so-como-numero-inteiro`, `traduzir-erros-do-script-ntfs-do-preparo`,
`traduzir-erros-do-orquestrador-do-preparo` (ampliação) e `codigo-530-so-como-numero-inteiro-no-go` (ampliação).
**Complexidade:** baixa — texto/mensagem (`userFriendlyError.ts`, `user_error.go`), pelo critério de `docs/bugs/aberto/README.md`.
**Severidade:** baixo — o preparo para pelo motivo certo e nada se perde; a orientação errada só aparece nas paradas
raras (a lista da tela já bloqueia a maior parte das causas antes do script).
**Arquivos a alterar (reserva, por task no JSON):**
- `src/electron-app/infrastructure/userFriendlyError.ts` — casos próprios do preparo Xbox One/Series; `\b530\b`
- `src/electron-app/tests/unit/userFriendlyError.test.cjs`, `src/electron-app/tests/unit/ntfsXboxFormat.test.cjs` — testes
- `src/server/app/user_error.go`, `src/server/app/user_error_test.go` — 530/401/403 só como número solto

### Causa raiz (símbolos abertos)

- `infrastructure/ntfsXboxFormat.ts::buildGuardedWindowsNtfsXeniaScript` — 15 `throw "..."` no script (linhas 180, 183,
  187, 216, 223, 227, 234, 257, 340, 364, 371, 378, 411, 445, 475); o `catch` grava `($_ | Out-String)` e por último
  `Formatacao iniciada nesta tentativa: sim|nao`, e sai 1.
- `infrastructure/ntfsXboxFormat.ts::executeWindowsNtfsXeniaSetup` — com `code !== 0`, `throw new Error(tail)`, `tail` =
  últimos 2500 caracteres do log; o nome do script é `godsend_xenia_ntfs_${Date.now()}.ps1` no `%TEMP%`.
- `ipc/xboxOneSeriesHandlers.ts` (`tools:xenia-prepare`, `tools:xenia-repair-permissions`) — loga e manda à telemetria
  o texto cru; devolve `formatErrorForUser(err, { area: "drive-maintenance", driveRoot })` (`driveRoot` vazio no disco sem letra).
- `renderer/components/XboxOneSeriesUsbPage.tsx` — mostra `res.error` como veio; `UsbGamesPage.tsx` (corrigir
  permissões) passa `res.error` de novo por `formatErrorForUser`: o texto novo precisa ser estável numa segunda passada.
- `infrastructure/userFriendlyError.ts::formatErrorForUser` — o único caso do script traduzido é
  `CmdletizationQuery_NotFound_*` (linha 282); os outros seguem até `/530|.../` (linha 297, casa dentro de qualquer
  número) e, se não casam, até `hasTechnicalErrorLeak` (acha `CategoryInfo`, `FullyQualifiedErrorId`, `C:\...`), que
  devolve `defaultFallbackForArea("drive-maintenance")`.
- `services/xboxOneSeriesUsbService.ts::prepareXboxOneSeriesDevice` — depois do script, `waitForDriveAccessible` (235),
  layout reprovado (358) e ACL não confirmada (386) passam pelo mesmo tradutor (ampliação).
- `infrastructure/deviceSafetyPolicy.ts::assessDeviceSafety` + `XboxOneSeriesUsbPage.tsx::BLOCK_REASONS`/`formatRequired`
  — a tela já bloqueia não USB, somente leitura, offline, mais de uma partição e força formatar volume não NTFS: as
  paradas 1, 2, 4 e 11 do script só acontecem se o dispositivo mudou depois da lista. Define a orientação certa
  (Atualizar, não formatar).
- `src/server/app/user_error.go::FormatErrorForUser` — `strings.Contains(lower, "530")` (121) e `"401"`/`"403"` (139):
  mesmo mecanismo na Fila (ampliação).

### Provas (comando -> resultado)

- Script de medição (fora da worktree): transpila `userFriendlyError.ts` em memória com o `typescript` 5.9.3 da lane,
  extrai de `ntfsXboxFormat.ts` os `throw` com `/^\s*throw (".*")\s*$/gm`, roda cada um no PowerShell 5.1 desta
  máquina a partir de `%TEMP%\godsend_xenia_ntfs_<n>.ps1` com o `catch` real e passa o texto por `formatErrorForUser`
  (`drive-maintenance`, `E:\`):
  - `n=1798000000001` -> `throws no script: 15`, `total=15 geral=15 senha=0`;
  - `n=1798530892798` -> `total=15 geral=0 senha=15`.
- Mesmo tradutor, frases do orquestrador: `waitForDriveAccessible` -> texto geral; ACL com `reasons` reais -> passa cru
  com "S-1-15-2-1"/"Deny"; `"FTP upload: STOR F2A1B5309C: 426 Connection interrupted"` (área `queue`) -> texto de senha.
- Go: não executado (a sessão não roda build); o caminho `content.go:1074` -> `ftp/client.go:255` (`STOR <nome>`) ->
  `user_error.go:121` foi lido no código, e nenhum caso anterior da função casa com esse texto.
  Medido depois, na revisão do plano (cópia de `user_error.go` fora da worktree, `go run`): o texto de senha sai para
  `STOR F2A1B5309C: 426 ...` e para `Title 555308B6 ... 14013`.
- `Get-ItemProperty HKLM:\...\Policies\System` -> `EnableLUA 1`, `ConsentPromptBehaviorAdmin 5`,
  `PromptOnSecureDesktop 1`; sessão não elevada: o preparo real pede UAC na área segura, que a sessão automática não aceita.

### Hipóteses descartadas

- Mudar o `catch` do script para gravar só `$_.Exception.Message`: o log e a telemetria perderiam a linha do script e o
  `FullyQualifiedErrorId` (AGENTS.md item 7 manda guardar o técnico completo). O conserto é no tradutor.
- Mostrar o texto do `throw` como está: alguns levam GUID, número de disco e código do `icacls`, e o 2 manda um leigo
  lidar com "partição montada".
- Mandar "Formatar e preparar do zero" nas paradas 1/2/4: a validação roda antes da formatação, então formatar não
  passa por elas; e a tela já força formatar quando o volume não é NTFS.
- Dividir o `throw` 2 em três: a lista da tela já mostra o motivo específico depois de Atualizar; dispensa mexer no script.

### Tarefas

- [ ] `codigo-530-so-como-numero-inteiro` (implementacao) — `userFriendlyError.ts::formatErrorForUser` linha 297, `\b530\b` — teste com o nome do script e com `STOR <hex>`
- [ ] `traduzir-erros-do-script-ntfs-do-preparo` (implementacao) — bloco `drive-maintenance` com as 15 paradas — teste que roda os 15 `throw` no PowerShell 5.1
- [ ] `traduzir-erros-do-orquestrador-do-preparo` (implementacao) — ampliado para incluir as paradas de `prepareXboxOneSeriesDevice` depois do script — teste com os `reasons` reais
- [ ] `codigo-530-so-como-numero-inteiro-no-go` (implementacao) — ampliado para incluir o tradutor da Fila (`user_error.go`, 530/401/403) — `go test ./app/`

As três do Electron mexem no mesmo arquivo e vão em série (`depende_de`).

### Plano de teste

- **Offline (sem slot):** os testes de cada task (`node --test` dos `.test.cjs` citados, `go test ./app/`), mais
  `test:safety` e `go test ./...` inteiros na Aceitação.
- **T2 reprodução como o usuário:** o caminho do cliente pela UI (Xbox One/Series -> escolher o dispositivo -> Preparar)
  só chega a estas paradas **depois** do UAC, que aparece na área segura (`PromptOnSecureDesktop 1`) e a sessão automática
  não aceita; e a lista da tela já bloqueia a maior parte das causas, que só acontecem se o dispositivo muda no meio.
  Por isso o T2 roda o script real gerado pelo código compilado da lane contra o pendrive de teste, sem elevar e com
  `diskpart`/`icacls`/`takeown`/`New-Item` trocados por funções que abortam (o mesmo método do bug
  [[xbox-one-series-preparo-para-quando-o-windows-nao-devolve-a-particao-da-letra_2026-12-29T17-20]]), e o texto passa
  pelo `formatErrorForUser` compilado, como o IPC faz. Receita no `## Roteiro E2E`.
- **Controle positivo:** na base (`deploy --at-base`), o mesmo roteiro dá o texto geral "Feche todas as pastas abertas
  dele..." (ou o de senha quando o nome do script tem 530).
- **T3 regressão direcionada:** caso `CmdletizationQuery_NotFound_*` igual; textos de senha de FTP (`530 Login incorrect`)
  iguais no Electron e no Go; a tela Xbox One/Series abre e lista os dispositivos no app da lane.

### Sessões seguintes

- dev `codigo-530-so-como-numero-inteiro`: effort low, ultrathink não — troca de uma regex.
- dev `traduzir-erros-do-script-ntfs-do-preparo`: effort high, ultrathink sim — a orientação de cada parada depende do
  ponto do script em que ela acontece (antes ou depois do `clean`, o que a tela já bloqueia) e o teste roda PowerShell real.
- dev `traduzir-erros-do-orquestrador-do-preparo`: effort medium, ultrathink não — três casos no bloco já criado.
- dev `codigo-530-so-como-numero-inteiro-no-go`: effort low, ultrathink não — regex no lugar de `strings.Contains`.
- teste (Aceitação em lote): o roteiro abaixo.

## Revisao do planejamento (rodada 1)

**Resultado:** corrigida — diagnóstico e tasks confirmados no código e nas medições; corrigidos o texto que manda
formatar numa tela onde a caixa não existe, uma variante do #7, a prova pelo script real, a redação da regex do Go e um
passo do roteiro que gravaria na pasta da base.

### Correcoes
- `traduzir-erros-do-script-ntfs-do-preparo` e `traduzir-erros-do-orquestrador-do-preparo` — os rascunhos tratavam só a
  tela Xbox One/Series, mas o mesmo script e o mesmo orquestrador rodam pelo botão "Corrigir permissões (Xenia)" da tela
  Jogos Instalados, e lá não existe a caixa "Formatar e preparar do zero (NTFS)". Cenário: o `icacls` falha (#13) ao
  corrigir permissões pela Jogos Instalados e a tela manda marcar uma caixa que o cliente não encontra. Prova:
  `UsbGamesPage.tsx:363-389` (`handleRepairXeniaPermissions` chama `toolsXeniaRepairPermissions` e traduz `res.error` de
  novo), `UsbGamesPage.tsx:475-485` (botão só em volume NTFS), `ipc/xboxOneSeriesHandlers.ts:96-110`
  (`prepareXboxOneSeriesDevice` com `formatDrive: false`), `renderer/App.tsx:27` (tela "Preparar USB (Xbox One /
  Series)"). Corrigido: "orientação com o nome da caixa" -> o texto que manda formatar (11, 13, 14, 15 e o do
  orquestrador) diz em que tela a caixa fica, com teste que confere; o roteiro E2E, passo 1, espera o nome da tela.
- `traduzir-erros-do-script-ntfs-do-preparo`, parada 7 — faltava a variante em que a letra vem da segunda via:
  `$existingMounted` = `"F: (so o Win32 devolveu)"`. Cenário: a tela mostraria "(so o Win32 devolveu)". Prova:
  `ntfsXboxFormat.ts:229-235` (`Get-Win32DiskLetters` com o sufixo). Corrigido: o teste roda o 7 também com essa
  variante e confere só a letra.
- `traduzir-erros-do-script-ntfs-do-preparo`, teste — o teste proposto roda cada `throw` solto, com uma cópia do `catch`;
  se o `catch` real mudar (a linha `Formatacao iniciada...`, o `Out-String`), o teste não percebe. Prova: já existe o
  harness `runXeniaScript` (`tests/unit/ntfsXboxFormat.test.cjs:199-291`) que roda o script gerado inteiro com dublês e
  devolve `r.screen`; o subteste "dispositivo trocado durante a espera da validacao" já chega ao #8 e só confere o log;
  `Get-Volume` só é chamado no caminho de falha do `TARGET_PARTITION_LOOKUP_PS` (`fat32Format.ts:130`), então um
  `Get-Volume` exFAT no `setup` com `formatDrive: false` chega ao #11. Corrigido: acrescentado o item 3 do teste (8 e 11
  pelo script real, conferindo `r.screen`); a `validacao` do JSON diz o mesmo.
- `codigo-530-so-como-numero-inteiro-no-go` — o rascunho dizia "regex ... compilada no nível do pacote como
  `goTechnicalLeakRE`", que é o nome da regex de vazamento que já existe (`user_error.go:11`, usada no passo 9 e em
  `stripTechnicalSuffix`). Cenário: dev em effort low redeclara ou troca essa variável; o build quebra ou a rede de
  segurança passa a casar só 530. Corrigido: duas variáveis novas ao lado dela (ex.: `ftpAuthCodeRE`, `httpAuthCodeRE`),
  sem mexer em `goTechnicalLeakRE`.
- `codigo-530-so-como-numero-inteiro-no-go`, teste — "555308B6 não dá o texto de download recusado" passa sem a
  correção, porque hoje esse texto dá o de **senha**. Prova: sonda abaixo (`Title 555308B6 falhou: arquivo 14013
  ausente` -> texto de senha). Corrigido: o caso confere que não sai nem o de senha nem o de recusado.
- Roteiro E2E, passo 4 — mandava um "teste descartável" Go para medir a base, o que grava um `_test.go` na pasta da base
  (`cache-<sha12>`), e o manual proíbe montar ou mexer na base à mão. Corrigido: copiar `user_error.go` da base para a
  evidência e `go run` ali (o método desta revisão). Passo 5: "aba Xbox One/Series" -> o nome real da tela.

### O que conferi
- Sonda `reports\<slug>-revisao-plano\probe.cjs` (transpila `userFriendlyError.ts` com o typescript 5.9.3 da lane,
  extrai `/^\s*throw (".*")\s*$/gm` de `ntfsXboxFormat.ts`, roda cada um no PowerShell 5.1 com o `catch` real num
  arquivo `godsend_xenia_ntfs_<n>.ps1` do `%TEMP%`) -> `throws no script: 15`; `n=1798000000001`:
  `total=15 geral=15 senha=0`; `n=1798530892798`: `total=15 geral=0 senha=15`. Igual à medição do planner.
- Mesma regex trocada em memória por `\b530\b` -> `530 Login incorrect` (ftp) continua senha; `STOR F2A1B5309C: 426 ...`
  (queue) dá "A transferência para o Xbox 360 foi interrompida..."; o nome com `_1798530892798` dá o texto geral.
- Orquestrador pelo tradutor atual: `waitForDriveAccessible` -> texto geral (o `E:\.` casa com `[A-Za-z]:\\[^\s]+`);
  layout reprovado e ACL -> passam crus com "MBR ou GPT", "S-1-15-2-1", "Deny"; ACL com `EPERM` -> texto de antivírus.
- Go (`reports\<slug>-revisao-plano\gosonda`, cópia de `user_error.go` em `package main`, `go run`, go1.26.6): hoje
  `STOR F2A1B5309C: 426 ...` e `Title 555308B6 ... 14013` -> senha; com `\b530\b` e `\b(?:401|403)\b`: o primeiro ->
  "Não foi possível enviar o jogo para o seu Xbox 360...", o segundo volta igual, `530 Login incorrect`,
  `STOR default.xex: 530 not logged in` e `HTTP 401` sem mudança. Caminho `content.go:1073-1074` ->
  `ftp/client.go:254-255` (`STOR <base>: <erro>`) -> `app.go:207` `FormatErrorForUser` lido.
- `formatErrorForUser` inteiro (`userFriendlyError.ts:143-389`): nada antes do caso `CmdletizationQuery` (linha 282)
  casa com os textos do script; o bloco novo no mesmo lugar vem antes de `/530/` (297) e de `/acesso negado/` (368), que
  o tail do #9 pode trazer na saída do `diskpart`.
- `ntfsXboxFormat.ts::executeWindowsNtfsXeniaSetup` (`tail` de 2500, nome `godsend_xenia_ntfs_${Date.now()}.ps1`) e o
  `catch` do script (483-490) conferem com o plano; `formatStarted` é `true` no #9 e no #10.
- `XboxOneSeriesUsbPage.tsx`: `setError(err?.message)` sem nova tradução (430); `formatRequired` (289-291) força
  formatar volume não NTFS; rótulo "Formatar e preparar do zero (NTFS)" (768); `BLOCK_REASONS` (72-82).
- Xbox 360: os `throw` 1-3 existem iguais em `fat32Format.ts:711-718`, mas o preparo do Xbox 360 traduz por
  `badAvatarPrepareError.ts::formatBadAvatarPrepareErrorForUser` (sem `formatErrorForUser`), e a prévia
  (`preparationPreviewService.ts`) não importa `fat32Format`: o bloco novo não alcança esse fluxo.
- Testes citados existem: `TestFormatErrorForUserTranslatesTechnicalErrors`, `TestLogStatusTranslatesErrorForQueue`
  (`user_error_test.go`), "particao que o Windows nao devolve" e o harness `runXeniaScript`.
- Tasks, `depende_de` (três do Electron em série no mesmo arquivo; Go independente), reservas, `effort` e modo lote
  (`validacao` em toda `implementacao`, `roteiro_e2e` presente) sem outro defeito.

### Observacoes
- `\b530\b` ainda casa com o número de linha do PowerShell (`...ps1:530 caractere:3`), medido na sonda. Hoje o script
  do Xbox One/Series gerado tem ~390 linhas (modelo 253 + `TARGET_PARTITION_LOOKUP_PS` 95 + o resto), então não chega à
  linha 530; só volta a ser risco se o script crescer ou outro script maior cair em `drive-maintenance`.
- `xboxFtpDiscovery.ts:262` tem o mesmo `/530|.../` (já registrado pelo planner no rascunho da task 1).

## Roteiro E2E

**Por que não pela UI inteira:** as paradas do script só acontecem depois do UAC (área segura, `PromptOnSecureDesktop 1`), que a sessão automática não aceita, e a lista da tela já bloqueia a maior parte das causas. O caminho do cliente é reproduzido com o script REAL gerado pelo código compilado e o texto passado pelo tradutor compilado, exatamente o que o IPC `tools:xenia-prepare` devolve à tela.

**Preparo:** rode o roteiro duas vezes: na pasta da base (`deploy --at-base`, controle positivo) e na lane (depois do build do helper). Pendrive de teste `USB DISK 2.0`, serial `247700023090` (lock `C:\projects\.pendrive-teste-247700023090.lock`; confirme a letra com `Get-Disk | Where-Object SerialNumber -eq '247700023090'`). Ele deve estar em FAT32 ou exFAT (não formate para isso; se estiver em NTFS, pule o passo 1 e registre). Nenhum passo escreve no pendrive.

1. **Fora de NTFS (parada 11), no pendrive real:** num script Node fora da worktree, `require` de `src/electron-app/infrastructure/ntfsXboxFormat.js` e `userFriendlyError.js` compilados da pasta em teste; gere o script com `buildGuardedWindowsNtfsXeniaScript({ target: { kind: "volume", driveLetter: <letra>, guard: { expectedVolumeGuid: <mountvol <letra>:\ /L>, expectedVolumeBytes: <Size da partição> } }, formatDrive: false, logPath })`, insira antes do `try {` funções que abortam para `Invoke-DiskpartScript`, `Invoke-SystemTool`, `New-Item` e `Set-Partition` (ex.: `function Invoke-SystemTool { throw 'abortado' }`), grave com `writePowerShellScript` num arquivo chamado `godsend_xenia_ntfs_1798530892798.ps1` no `%TEMP%` e rode com `powershell.exe -NoProfile -ExecutionPolicy Bypass -File`, SEM elevar. Pegue `readLogTail(log, 2500)` e passe por `formatErrorForUser(new Error(tail), { area: "drive-maintenance", driveRoot: "<letra>:\\" })`.
   - **Sinal na base (sintoma):** o log tem "está em FAT32/exFAT, e não em NTFS"; a tela dá o texto de usuário ou senha do Xbox 360 (o nome tem 530) — repita com `godsend_xenia_ntfs_1798000000001.ps1` e a tela dá "Não foi possível concluir a verificação do seu pendrive ou HD (<letra>:). Feche todas as pastas abertas dele...".
   - **Na lane (corrigido):** os dois nomes dão a orientação de "não está em NTFS", citando "Formatar e preparar do zero (NTFS)", a tela "Preparar USB (Xbox One / Series)" e a letra; sem "senha", sem `C:\`, sem `CategoryInfo`.
2. **As 15 paradas:** `node --test src/electron-app/tests/unit/ntfsXboxFormat.test.cjs src/electron-app/tests/unit/userFriendlyError.test.cjs` na lane: o teste novo roda os 15 `throw` no PowerShell 5.1 e todos passam. Na base, rode o mesmo laço dos 15 `throw` com o `userFriendlyError.js` compilado da base e registre `geral=15`.
3. **Orquestrador:** com o tradutor compilado, as frases de `waitForDriveAccessible`, layout reprovado e ACL não confirmada (com os `reasons` reais) dão orientação própria na lane, sem "S-1-15", "Deny" ou "GPT"; na base, o primeiro dá o texto geral e os outros passam crus.
4. **Fila (Go):** `go test -count=1 ./app/` em `src/server` da lane verde; na base, `FormatErrorForUser("FTP upload: STOR F2A1B5309C: 426 Connection interrupted")` dá o texto de senha. Meça sem gravar nada na pasta da base: copie `src/server/app/user_error.go` dela para a evidência, troque `package app` por `package main`, acrescente um `main.go` que imprime o resultado e rode `go run .` ali (o mesmo na lane, para comparar).
5. **App da lane (T3 de UI):** `npm start` na lane, tela “Preparar USB (Xbox One / Series)”: a tela abre, lista o pendrive de teste e mostra "Formatar em NTFS (obrigatório)" para ele (FAT32/exFAT). Não clique em Preparar.

**Regressão direcionada:** `npm --prefix src/electron-app run test:safety` e `go test -count=1 ./...` sem `fail` novo; o caso `CmdletizationQuery_NotFound_*` ("particao que o Windows nao devolve") continua igual; `formatErrorForUser("530 Login incorrect", { area: "ftp" })` continua pedindo para conferir usuário e senha. Logs do app dev sem erro novo.

**Falta para concluir (dono):** ver a tela real numa parada com UAC aceito (`fecha_por: dono`).
