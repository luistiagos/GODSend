---
fecha_por: dono
tasks: [TASK-0031, TASK-0032, TASK-0040]
versao_minima: 2.12.152
---
# Bug: na 2.12.149, o preparo com "Formatar antes" num HD de 500 GB formata em FAT32 e para em 22% com `ENOENT: scandir 'D:\'`, e a tela diz que o dispositivo "desconectou ou falhou"

- **Detectado em:** 2026-12-13 13:50 (chamado #585 do painel, sessão `182205548634238@lid`, `XBOX360_AGENT`)
- **Origem:** conversa de suporte + telemetria (erros 16427, 16499, 16540). Nenhum código aberto ainda.
- **Classe:** falha funcional (o preparo não termina)
- **Severidade:** P1 provisório. O cliente do #585 diz ter tentado *"umas 10 vezes"* e segue sem preparo; a mesma linha
  aparece em pelo menos dois outros aparelhos na 2.12.149 no mesmo dia.
- **Complexidade:** média a alta (causa não provada; envolve estado do volume logo após a formatação, só reproduz em hardware)
- **Reincidência:** defeito diferente de [[badavatar-modal-formate-o-disco-do-windows-no-preparo-acima-de-32gb_2026-11-28T23-20]]
  (ver Escopo).
- **Problema:** #58 (chamado #585)

## Sintoma, na ordem que o cliente viveu

- App **Xbox 360 Companion 2.12.149** (print `[235107]`), HD externo `D:\ — Mass Storage Device (465.8 GB)`.
- *"Já tentei transferir para o Hd umas 10 vezes mas não vai"* `[235064]`.
- Com "Formatar antes" marcada, a formatação termina (print `[235236]`: `FAT32 / 465.6 GB livres`), e o preparo para:
  *"A formatação já apagou o seu pendrive ou HD (D:), mas o preparo parou antes de terminar ... Não foi possível gravar
  no seu pendrive ou HD (D:) porque ele desconectou ou falhou no meio da cópia"* `[235237]`, `[235240]`. Cliente:
  *"Travou de novo"* `[235237]`.
- 2026-12-13 12:48 UTC, ainda sem solução: *"Conseguiram uma solução para a transferência para o Hd que está dando
  problema?"* `[236213]`.

## Evidência

- **Conta do cliente (2151):** sem erros na telemetria; não há log do aparelho dele.
- **Mesma assinatura em outros aparelhos, todos na 2.12.149** (relação com o #585 não provada):
  - `16427` (2026-12-12 20:20:48 UTC): `falha no preparo: modo=badavatar; formatar=true; unidade=D:\; fase=Verificando
    arquivos conflitantes na raiz do dispositivo… (22%); ENOENT: no such file or directory, scandir 'D:\'`. 0,3 s antes,
    `enumeracao fisica encontrou 1 unidade(s): D:\`, e antes `layout do disco: MBR ... tipo 12 ... FAT32, 500105740288
    bytes -> o Xbox 360 le`.
  - `16499` (2026-12-13 06:03:56 UTC): mesma linha, `unidade=D:\`, 22%.
  - `16540` (2026-12-13 15:08:41 UTC): mesma fase, `unidade=G:\`, depois de uma formatação cancelada por falta de
    elevação; pode ser outro caso.
- Mesma assinatura que o preparo 3 do chamado #473 (telemetria 15145, Companion 2.12.134), que na época foi anexado
  como evidência do bug do modal.

## Hipóteses — nenhuma verificada

1. Depois da formatação, o volume é desmontado e remontado (Windows/`ShellHWDetection` religado no `finally` do fix
   `dbade1f`, ou o próprio `fat32format`). A enumeração vê `D:\` e o `scandir` chega antes de o sistema de arquivos estar
   montado. Medir: o instante do `Resume-ShellHardwareDetection` contra o do `scandir` no log `APP_BADAVATAR` completo.
2. Um processo de fora (o diálogo do Windows, um antivírus, o Explorer) toma o volume no meio. Medir: o estado do volume
   (`Get-Volume`) no instante do erro.
3. Problema do HD ou do cabo/USB do cliente. Contra: 2 a 3 aparelhos com a mesma fase e a mesma porcentagem no mesmo dia.

O que falta: o log `APP_BADAVATAR` completo de uma falha real (de preferência do cliente do #585) e a reprodução num HD
> 32 GB com "Formatar antes".

## Escopo — o que NÃO é este bug

- Não é o modal "Formate o disco" desfazendo o FAT32: no #585 o volume ficou em FAT32 (`[235236]`), que é o que o fix
  `dbade1f` (2.12.138) promete. Por isso aquele doc não foi reaberto (a condição de reabertura dele é `lstat UNKNOWN` com o
  volume **fora** de FAT32).
- Não é o lado do agente: ele escalou corretamente depois do erro na 2.12.149 (`[235239]`, `[235242]`).

## Tarefas propostas / Próximos passos

- T1: obter o log `APP_BADAVATAR` de uma falha com a assinatura acima e provar a causa (hipóteses 1 e 2).
- T2: corrigir conforme a causa (ex.: esperar o volume ficar montado e legível antes do `scandir`, com nova tentativa).
- T3: a mensagem *"desconectou ou falhou no meio da cópia"* é imprecisa quando o HD continua listado; trocar pelo que a causa provar.
- T4: reproduzir num HD > 32 GB real com "Formatar antes" na versão corrigida, sem a falha a 22%.

## Planejamento (pipeline 20261215-0214, 2026-12-15)

**Veredito:** corrigir — 2 tasks `implementacao`: `raiz-vazia-no-isolamento-de-conflitos` (o bug) e
`raiz-vazia-nao-e-entrada-ilegivel` (ampliado para incluir o preparo SEM formatar no disco FAT32 vazio que a falha
deixa). Causa: listar a raiz VAZIA de um FAT32 no Windows devolve ENOENT; nao e disco desmontado nem cabo.
**Complexidade:** baixa por task (uma funcao, poucas linhas, cada uma com teste proprio); o modulo e de preparo de
disco (criterio "alta" do README), por isso o effort `high` na task do bug.
**Severidade:** alto — o preparo com "Formatar antes" para sempre que a raiz ainda esta vazia a 22%, e a nova
tentativa sem formatar e recusada como "danificado" (variante): o cliente do #585 tentou ~10 vezes sem contorno.
**Arquivos a alterar (reserva da onda):**
- `src/electron-app/infrastructure/rootBootConflicts.ts` + `src/electron-app/tests/unit/rootBootConflicts.test.cjs` — task 1
- `src/electron-app/services/driveRepairService.ts` + `src/electron-app/tests/unit/driveRepairService.test.cjs` — task 2

### Causa raiz (simbolos abertos)

- `services/fixedBadAvatarPreparationService.ts::runFixedPreparation` — com `formatDrive`, formata
  (`formatVolumeFat32`), espera o volume assentar (`waitForFormattedDevice`: 2 leituras iguais da enumeracao, FAT32,
  capacidade), confere layout (13%), monta o staging NO PC (17%), capacidade (20%), `revalidateTarget()` e, a 22%,
  `quarantineConflictingRootBootEntries(driveRoot, revalidateTarget)`. **Nada grava na raiz do dispositivo antes de
  22%**: a raiz ainda e a que o formatador deixou, vazia (a 1a escrita e o `.xbox-downloader/` do escritor, a 24%+).
- `infrastructure/rootBootConflicts.ts::quarantineConflictingRootBootEntries` — `assertTarget()` (revalidacao
  throttled: `fs.access(root)` + `lstat(root)` diretorio + `realpath`) PASSA, e logo depois
  `fs.readdir(root, { withFileTypes: true })` (linha ~129) lanca sem tratamento. Em erro: propaga ate o handler.
- `ipc/badAvatarHandlers.ts` (handler `tools:badavatar-prepare`) — reporta `falha no preparo: ...; fase=<ultimo
  progresso>` e a mensagem crua (`ENOENT: no such file or directory, scandir 'D:\'`), igual a telemetria 16427/16499.
- `infrastructure/badAvatarPrepareError.ts::formatErrnoMessage` — `ENOENT` cai no `default`: "desconectou ou falhou no
  meio da copia" (texto que o cliente viu).
- **Mecanismo (fora do repo, verificado na fonte):** a raiz de um volume nao tem as entradas `.` e `..` (MS-FSA
  2.1.5.6.3: elas nao sao exigidas quando `Open.File == File.Volume.RootDirectory`). Raiz vazia => a 1a
  `NtQueryDirectoryFile` devolve `STATUS_NO_SUCH_FILE`. O libuv `src/win/fs.c::fs__scandir` so aceita
  `STATUS_NO_MORE_FILES` como fim: qualquer outro status vai a `nt_error` -> `RtlNtStatusToDosError` ->
  `ERROR_FILE_NOT_FOUND` -> `UV_ENOENT`. `access`/`lstat`/`realpath` da mesma raiz funcionam (abrem o diretorio, nao o
  listam) — exatamente o que o fluxo mostra (passa o `assertTarget`, cai no `readdir`). O Go teve o mesmo defeito e o
  corrigiu tratando `ERROR_FILE_NOT_FOUND` como diretorio vazio (golang/go#61159, CL 507775).
- **Por que nem todo preparo com formatar falha:** quando o Windows ja criou `System Volume Information` (ou outra
  entrada) na raiz antes de 22%, o `readdir` lista algo e passa. Isso depende do tempo/maquina (servicos do Windows,
  `ShellHWDetection` suspenso durante a formatacao, disco lento); o HD de 500 GB do #585 e os 3 aparelhos do mesmo dia
  cairam no caso da raiz ainda vazia. O fix elimina a corrida em vez de esperar por ela.
- **Variante (task 2):** `services/driveRepairService.ts::findBrokenEntries` — 1o `readdir(rootPath)` na raiz vazia
  lanca ENOENT; `ENOENT` esta em `DAMAGED_ENTRY_CODES`, a reconferencia repete e falha igual, devolve
  `["D:\ (ENOENT)"]`; `fixedBadAvatarPreparationService.ts::requireCleanFileSystem` (preparo SEM formatar, 3%) recusa
  com "O sistema de arquivos do pendrive esta danificado ... entradas ilegiveis: D:\ (ENOENT)". O mesmo
  `findBrokenEntries` alimenta a saude do disco em `driveRepairService.ts` (~107).
- `infrastructure/rootBootConflicts.ts::listConflictingRootBootEntries` e
  `services/preparedDeviceState.ts::hasLegacyXbox360Container` engolem o erro do `readdir` da raiz (`catch -> []/false`):
  nao sao afetados.

### Provas (comando literal -> resultado)

- `grep -n "arquivos conflitantes" src/electron-app/services/fixedBadAvatarPreparationService.ts` -> `965:` o progresso
  "Verificando arquivos conflitantes na raiz do dispositivo…" 22%, seguido so de `quarantineConflictingRootBootEntries`
  (linha 966) — e a unica operacao da fase em que a telemetria parou.
- `grep -rn "readdir" src/electron-app/infrastructure src/electron-app/services` -> o unico `readdir` da raiz sem `catch`
  no caminho do preparo com formatar e `infrastructure/rootBootConflicts.ts:129`; no caminho sem formatar,
  `services/driveRepairService.ts:262` (dentro de `findBrokenEntries`, cujo `catch` classifica ENOENT como dano).
- libuv `v1.x` `src/win/fs.c::fs__scandir` (lido na fonte) -> verifica so `STATUS_INVALID_PARAMETER`,
  `STATUS_SUCCESS` com `Information == 0` e `STATUS_NO_MORE_FILES`; `STATUS_NO_SUCH_FILE` vai a `nt_error`.
- golang/go#61159 -> "Windows can also return ERROR_FILE_NOT_FOUND when a directory has no entries" (MS-FSA
  2.1.5.6.3); corrigido em `os` ignorando `ERROR_FILE_NOT_FOUND` na listagem.
- Telemetria (do doc): 16427 e 16499 `formatar=true`, fase 22%, `scandir 'D:\'`, 0,3 s depois da enumeracao achar `D:\`
  e do layout `FAT32 ... o Xbox 360 le` — o volume estava montado e FAT32 (contra a hipotese 1).

### Hipoteses descartadas (e por que)

1. **Volume ainda remontando depois da formatacao** — descartada: o `assertTarget()` imediatamente antes faz
   `access` + `lstat` + `realpath` da mesma raiz com sucesso, `waitForFormattedDevice` exigiu 2 leituras iguais em FAT32
   e o layout foi lido a 13%. Um volume desmontado falharia ja no `access`/`lstat` (o revalidador lanca "nao esta
   acessivel"), nao so no `readdir`. Esperar/repetir o `scandir` (T2 original do doc) nao resolveria: a raiz continua
   vazia e o ENOENT se repete.
2. **Processo externo (Explorer/antivirus) tomando o volume** — descartada: travamento da EBUSY/EPERM/EACCES, nao
   ENOENT, e nao explicaria a mesma fase/porcentagem em 3 aparelhos.
3. **HD/cabo do cliente** — descartada: mesma fase, mesma % e mesma mensagem em 2-3 aparelhos no mesmo dia, sempre
   logo apos a formatacao.
4. **Trocar a mensagem "desconectou ou falhou" (T3 original)** — fora do plano: com o fix o ENOENT da raiz nao chega mais
   a `formatErrnoMessage`; ver Observacoes.
5. **Esperar o `System Volume Information` aparecer** — descartada: nao e garantido (depende de servicos do Windows) e
   so trocaria a corrida por uma espera.

### Tarefas

- [ ] `raiz-vazia-no-isolamento-de-conflitos` (implementacao) — `infrastructure/rootBootConflicts.ts::
  quarantineConflictingRootBootEntries`: ENOENT do `readdir` da raiz com a raiz ainda diretorio (`lstat`) = raiz vazia,
  devolve `[]`; outros erros, ou `lstat` falhando, seguem lancando — teste em `tests/unit/rootBootConflicts.test.cjs`
  (mock de `fs.promises.readdir` lancando ENOENT: `[]`, vermelho sem o fix; `lstat` falhando e `EIO` continuam
  rejeitando).
- [ ] `raiz-vazia-nao-e-entrada-ilegivel` (implementacao) — **ampliado para incluir o preparo sem "Formatar antes" no
  disco FAT32 vazio** (o que a falha a 22% deixa, e o que a nova tentativa encontra): `services/driveRepairService.ts::
  findBrokenEntries` nao acusa a raiz de partida vazia (ENOENT + `lstat` diretorio); subpasta com ENOENT continua
  acusada — teste em `tests/unit/driveRepairService.test.cjs`.

### Plano de teste

- **Offline (sem slot):** os testes de unidade das duas tasks (vermelhos sem o fix) + `test:safety` e `go test` sem
  `fail` novo.
- **T2 reproducao como o usuario (E2E, no slot):** pendrive de teste (serial `247700023090`, lock do pendrive), tela
  BadAvatar USB, selecionar o pendrive, marcar "Formatar antes", Preparar. Sinal do sintoma: a tela para em 22% com a
  mensagem de "desconectou ou falhou" e o log `%APPDATA%\xbox-360-companion-electron\logs` (BADAVATAR) tem `falha no
  preparo: ... fase=Verificando arquivos conflitantes na raiz do dispositivo… (22%); ENOENT ... scandir`. Correto: o
  preparo passa de 22% e termina "Pronto". Depois, com o pendrive vazio em FAT32 (raiz sem entradas), preparar SEM
  "Formatar antes": sintoma = "O sistema de arquivos do pendrive esta danificado ... (ENOENT)"; correto = passa de 3%.
- **Controle positivo:** `deploy --at-base` + `npm start` na pasta da base, mesmo caminho. **Pode nao reproduzir**: se o
  Windows criar `System Volume Information` na raiz antes de 22%, a base passa. Antes de preparar, confira a raiz logo
  apos a formatacao (`Get-ChildItem -Force <letra>:\`); raiz com entrada = controle positivo indisponivel nesta maquina,
  registrar e apoiar a prova nos testes de unidade (que simulam exatamente o ENOENT do libuv).
- **T3 regressao direcionada:** preparo sem formatar num pendrive JA preparado (com `default.xex` solto na raiz:
  continua indo para a quarentena), `tests/unit/rootBootConflicts.test.cjs` e `driveRepairService.test.cjs` inteiros,
  pendrive desconectado no meio (continua falhando com "nao esta acessivel"), status do disco em Jogos Instalados.

### Sessoes seguintes

- `raiz-vazia-no-isolamento-de-conflitos`: dev effort high, ultrathink sim — preparo de disco; distinguir raiz vazia
  de unidade que sumiu sem afrouxar a revalidacao.
- `raiz-vazia-nao-e-entrada-ilegivel`: dev effort medium, ultrathink nao — mesma regra num laco ja testado.
- Aceitacao (lote): o roteiro E2E acima; HD > 32 GB nao ha (o pendrive prova o mecanismo, que nao depende do tamanho).

### Fecha por

`fecha_por: dono` ja estava no frontmatter (nao trocado). Sem `casador`: a mensagem na telemetria
(`ENOENT: no such file or directory, scandir '<letra>:\'`) so tem a fase no contexto, e o trecho sem letra casaria
qualquer `scandir` ENOENT do app (reabertura falsa).

### Observacoes

- `infrastructure/badAvatarPrepareError.ts::formatErrnoMessage` traduz QUALQUER ENOENT no disco como "desconectou ou
  falhou no meio da copia"; com o fix este caso some, mas o texto continua generico para ENOENT que nao e desconexao
  (estilo, sem cenario concreto restante: nao vira achado).

## Roteiro E2E

**Ambiente:** pendrive de teste `USB DISK 2.0` serial `247700023090` (confirmar com `Get-Disk | Where-Object SerialNumber -eq '247700023090'`; lock `C:\projects\.pendrive-teste-247700023090.lock`). Nenhum outro disco.

**Controle positivo (base, `deploy --at-base` + `npm start` na pasta impressa):**
1. BadAvatar USB -> selecionar o pendrive -> marcar "Formatar antes" -> Preparar.
2. Sinal do sintoma: progresso para em 22% ("Verificando arquivos conflitantes na raiz do dispositivo…"), tela com "desconectou ou falhou", e no log BADAVATAR (`%APPDATA%\xbox-360-companion-electron\logs`) `falha no preparo: ... (22%); ENOENT: no such file or directory, scandir '<letra>:\'`.
3. Ainda na base, com o pendrive FAT32 vazio que sobrou, preparar SEM "Formatar antes": sinal = recusa "O sistema de arquivos do pendrive está danificado ... entradas ilegíveis: <letra>:\ (ENOENT)".
4. Se a raiz ja tiver entrada logo apos formatar (`Get-ChildItem -Force <letra>:\` mostra `System Volume Information`), a base passa: controle positivo indisponivel nesta maquina; registrar e apoiar a prova nos testes de unidade das duas tasks (simulam o ENOENT do libuv), sem reprovar por isso.

**T2 (lane, `npm start`):** os mesmos passos 1 e 3. Correto: o preparo com formatar passa de 22% e termina "Pronto" (pendrive com `.xbox-downloader/` e `Aurora/`); antes do passo 3, deixar a raiz vazia de novo formatando (a interrupcao segura e cancelar logo apos a formatacao, ou repetir a falha na base) e preparar sem formatar: passa de 3% e termina. Sem `ENOENT ... scandir` no log.

**T3 regressao:** `npm --prefix src/electron-app run test:safety` e `go test -count=1 ./...` em `src/server` sem fail novo; preparo sem formatar num pendrive ja preparado com um `default.xex` solto na raiz -> o arquivo vai para `.xbox-downloader/quarantine/root-boot-conflicts-*`; status do disco em Jogos Instalados nao acusa reparo no pendrive sadio.
