---
fecha_por: dono
versao_minima: 2.12.164
movido_por: agente - 2026-12-31 - "badavatar-1.3.zip v10 e publicado/2.12.164 no ar; falta confirmar em console real"
motivo: "Correcao offline completa e testada (v2.12.160, ready-to-play-v10), badavatar-1.3.zip republicado (2026-12-21 e 2026-12-29) e app no ar desde publicado/2.12.164; falta confirmar o 1o boot num console fisico."
---
# Bug: Aurora abre vazia ("No Titles Found", "0 of 0") no primeiro boot de pendrive preparado pelo celular com o `badavatar-1.3.zip`, sem o Street Fighter do pacote

## Status

- **Corrigido e publicado em:** 2026-12-21 (`v2.12.160`, `ready-to-play-v10`, `badavatar-1.3.zip` republicado em 2026-12-21 e atualizado em 2026-12-29; código do app no ar desde `publicado/2.12.164` até `publicado/2.12.171`).
- **Onde:** `src/electron-app/infrastructure/readyToPlayConfiguration.ts`, `src/electron-app/services/fixedBadAvatarPreparationService.ts`, `src/electron-app/services/preparedDeviceState.ts`, `src/electron-app/infrastructure/consoleCrashArtifacts.ts`, `src/electron-app/scripts/build-badavatar-mobile-zip.js`.
- **Evidência:** seção "Implementacao (2026-12-21 — v2.12.160, `ready-to-play-v10`)" abaixo (`readyToPlayConfiguration.test.cjs` com `fengari` + `sql.js` + `luaparse`, `preparedDeviceState.test.cjs`, `consoleCrashArtifacts.test.cjs`, `badAvatarMobileZip.test.cjs` e verificação HTTP Range do ZIP publicado).
- **Falta para `concluido/`:** validar em console Xbox 360 real um pendrive extraído no celular com extrator sem ZArchiver e confirmar que Street Fighter II' HF aparece no 1º boot da Aurora.

- **Detectado em:** 2026-12-16 23:55 UTC-3 (triagem da sessao `5527997939401`, sem chamado aberto no painel)
- **Origem:** conversa de suporte + indice do zip publicado lido por HTTP Range + leitura de `src/electron-app/infrastructure/readyToPlayConfiguration.ts::configureReadyToPlay` / `findCompanionDrive` (gerador do `XboxCompanionReady.lua`)
- **Errors (servico):** N/A (fluxo pelo celular nao passa pelo Xbox Companion, nao ha telemetria)
- **Classe:** falha funcional (primeiro boot do caminho pelo celular)
- **Severidade:** **P1 — Alto** (provisoria): o cliente do caminho pelo celular nao ve nenhum jogo na Aurora, nem o de teste, e nao tem como saber se errou o preparo. Contorno manual existe (cadastrar `\games` em Manage Paths), mas o cliente nao sabe que precisa.
- **Complexidade:** media — a causa depende do que o extrator do celular gravou no pendrive; sem o `debug.log` da Aurora do cliente ha tres caminhos possiveis (ver Hipoteses)
- **Reincidencia:** primeira vez registrada. Nao e [[aurora-jogos-novos-nao-aparecem-autoscan-desmarcado-e-fila-trava_2026-11-20T02-25]] (la o 1o boot listou o Street Fighter; caminhos existiam com AutoScan desmarcado, pendrive preparado pelo Companion no PC) nem [[aurora-jogos-enviados-por-ftp-ao-hdd1-de-lt-nao-aparecem-porque-hdd1-games-nao-e-caminho-de-varredura_2026-12-15T11-40]] (jogos no HD interno)

## Sintoma, na ordem que o cliente viveu

Horarios em UTC (`Wpp_proccess`, sessao `5527997939401`). Console: Xbox 360 **bloqueado** (dito pelo cliente em `[242138]`), pendrive de 64 GB, **so celular Android com cabo OTG** (sem PC, `[243432]`, `[243445]`).

1. **16/12 21:35** — compra aprovada (`[242915]`).
2. **Antes de 17/12 01:49** — cliente fez "o primeiro video" (preparo do pendrive pelo celular com o `badavatar-1.3.zip`): `[243430]` "Fiz o primeiro video", `[243440]` "Fiz a parte do pen-drive", `[243460]` "Fiz tudo nesse primeiro video".
3. O BadAvatar disparou e a Aurora abriu: `[243450]` (audio) "mostrou aquela parte la do [ABadAvatar] primeiro, ai nem mostrou aquela tela verde nao, ja foi logo direto para o Aurora e ja entrou nessa tela azul"; `[243442]`/`[243443]` "A aurora ja entrou direto qndo liga o console".
4. **A Aurora esta vazia:** print `[243423]` (01:50) "No Disc", "No Titles Found", "0 of 0"; `[243454]` "Nao tem jogos ta mostrando zero"; print `[243456]` (01:58) de novo "No Titles Found", "0 of 0".
5. O cliente esperava o jogo de teste: `[243452]` "Mas n era pra mostar o jogo street fither", e o agente confirmou que ele vem no pacote (`[243453]`).
6. **Extrator:** o ZArchiver (o que o guia manda) nao instala no celular dele: `[243470]` "Esse zarchiver meu celular nao suporta"; usa o **"Zip Extractor"** (print `[243479]`, `[243480]` "Usei esse"). A conversa nao diz com qual app ele extraiu o `badavatar-1.3.zip` no passo 2, mas o ZArchiver ele nao tinha.
7. **02:10** — mandou video do boot (`[243511]`, "ja entra direto ja sem da a tela com aquele monte de letras que mostra no video"); o bot nao conseguiu abrir o video (`[243531]`).

## Evidencia

- **Conversa:** `[242138]`, `[243423]`, `[243430]`, `[243440]`–`[243443]`, `[243450]`, `[243452]`–`[243456]`, `[243460]`, `[243470]`, `[243479]`, `[243480]`, `[243511]`.
- **O zip publicado esta completo** (`https://versions.digitalstoregames.com/XBOX360Companion/badavatar-1.3.zip`, 365.718.507 bytes, `Last-Modified: Fri, 04 Dec 2026 01:35:59 GMT`, 614 entradas, indice lido por HTTP Range em 2026-12-16):
  - `launch.ini` (`Default = Usb:\Aurora\default.xex`, `contpatch`/`xblapatch`/`licpatch = true`);
  - `Aurora/User/Scripts/Content/Filters/XboxCompanionReady.lua` (10.646 bytes, hook `v7`);
  - `.xbox-downloader/ready-to-play-v7.marker` (33 bytes, `xbox-companion-ready-to-play-v7`);
  - `games/Street Fighter II' HF/584107F4/000D0000/38AD647E68F9542F2F78C4EC1FEED0B5588DB87558` (51.093.504 bytes).
  Ou seja: extraido inteiro na raiz, o pendrive teria o jogo e o hook que cadastra `\games` (profundidade 3) e `\Content\0000000000000000` (2).
- **O hook desiste em silencio sem a marca** (`readyToPlayConfiguration.ts`, `findCompanionDrive` L78–106 e `configureReadyToPlay` L254–306): so aceita o dispositivo que tem `Aurora\default.xex` **e** `.xbox-downloader\ready-to-play-v7.marker`; sem candidato, `deviceId == ""` → `print("pendrive preparado nao identificado com seguranca.")` → `return`, sem cadastrar caminho nenhum. Erro dentro do hook cai no `pcall` (L308) e tambem so vira `print`. Nos dois casos o cliente ve exatamente "No Titles Found / 0 of 0" e nada mais.

## Hipoteses — nenhuma verificada

| # | Hipotese | O que a distingue |
|---|---|---|
| H1 | O extrator do celular (sem ZArchiver) **nao gravou a pasta oculta `.xbox-downloader`** (nome com ponto) → o hook nao acha a marca e nao cadastra os caminhos | Na Aurora, `Manage Paths` **vazio**; no pendrive (pelo celular, mostrando ocultos), **sem** `.xbox-downloader\`; `Aurora\Data\Logs\debug.log` com "pendrive preparado nao identificado com seguranca" |
| H2 | Caminhos cadastrados, mas o **Street Fighter nao foi extraido** (pasta com apostrofo `Street Fighter II' HF`, arquivo de 51 MB sem extensao) | `Manage Paths` com `\games` e `\Content\0000000000000000`; `games\` vazio ou sem o arquivo de 51.093.504 bytes |
| H3 | O hook rodou e reiniciou, mas a varredura nao terminou / AutoScan desligado / filtro de exibicao | `Manage Paths` com os caminhos e o arquivo presente; canto superior com "Procurando conteudo", ou filtro (Quick View) ativo |

O cliente tem celular com OTG: ele mesmo consegue abrir `Aurora\Data\Logs\debug.log` e listar a raiz do pendrive (com ocultos), e na Aurora abrir `Manage Paths`. Isso decide entre H1, H2 e H3 sem PC.

**Nao concluido:** se a abertura da Aurora "sem a tela verde" (`[243450]`, `[243511]`) e normal no BadAvatar ou indica outro caminho de boot. O video `[243511]` nao foi lido pelo bot.

## Escopo — o que NAO e este bug

- **Respostas do `XBOX360_AGENT` nesta conversa** (manda FTP/Wi-Fi a quem disse que usa OTG `[243444]`/`[243451]`; diz que o pacote traz o Street Fighter `[243453]` e logo depois que "esta vazio porque ainda nao colocou jogos" `[243461]`, sem investigar a falta do jogo de teste; repete "nao entre no ABadAvatar, espere a Aurora" com a Aurora ja aberta `[243508]`; manda ao cliente "Nao respondo a mensagens automaticas de ausencia." `[243533]`) sao do repositorio `digitalstoregamesproject` e foram listadas ao dono no registro da triagem, nao abertas aqui.
- O ZArchiver nao instalar no aparelho do cliente nao e defeito do produto; o que importa aqui e o pendrive sair incompleto sem nenhum aviso.

## Tarefas propostas / Proximos passos

1. **Coletar com o cliente (pelo celular OTG):** print de Aurora → `Manage Paths`; lista da raiz do pendrive com arquivos ocultos visiveis (existe `.xbox-downloader\`?); conteudo de `games\Street Fighter II' HF\584107F4\000D0000\`; o `Aurora\Data\Logs\debug.log`. Decide H1/H2/H3.
2. **Se H1:** o caminho pelo celular nao pode depender de pasta oculta. Opcoes a decidir: marca fora de pasta com ponto (ex.: `Aurora\User\xbox-companion-ready.marker`) aceita pelo hook, ou fallback do hook quando ha **um unico** dispositivo com `Aurora\default.xex` e o proprio `XboxCompanionReady.lua`. Teste: `src/electron-app/tests/unit/readyToPlayConfiguration.test.cjs` (Lua real via `fengari` + `sql.js`) com pendrive simulado sem `.xbox-downloader\`, esperando os dois `scanpaths` cadastrados.
3. **Se H2:** conferir o zip contra extratores Android sem ZArchiver; considerar nome de pasta sem apostrofo para o jogo de teste.
4. **Em qualquer caso:** o guia do celular (repositorio `digitalstoregamesproject`) precisa dizer o que fazer quando a Aurora abre com "0 of 0" (abrir `Manage Paths` e cadastrar `\games`), porque hoje o hook falha calado.

## Planejamento (pipeline 20261218-1325, 2026-12-18)

**Veredito:** bloqueado. Zero tasks: a causa depende do que o extrator do celular do cliente gravou no pendrive e do que a Aurora fez no console dele (H1/H2/H3 abaixo). Esta maquina nao tem console nem o pendrive do cliente, e o pacote publicado esta integro.
**Complexidade:** media. Depois de destravado, o conserto mais provavel (H1) e logica nova no hook Lua gerado (`readyToPlayConfiguration.ts`), com teste fengari, sem disco nem console.
**Severidade:** alto. Quem prepara o pendrive so pelo celular fica com a Aurora vazia e sem nenhum aviso; o contorno (cadastrar `\games` em Manage Paths) o cliente nao conhece.
**Arquivos a alterar (reserva da onda):** nenhum enquanto bloqueado.

### O que destrava (qualquer um dos dois)

1. **Dados do cliente** (pelo celular com OTG, sem PC), pedidos pelo suporte:
   - print de Aurora > `Settings` > `Content` > `Manage Paths`: vazio indica H1; com `\games` e `\Content\0000000000000000` indica H2 ou H3;
   - lista da raiz do pendrive com arquivos ocultos visiveis, para saber se a pasta `.xbox-downloader\` (com `ready-to-play-v7.marker` dentro) existe;
   - conteudo de `games\Street Fighter II' HF\584107F4\000D0000\` (arquivo de 51.093.504 bytes presente?);
   - o `Aurora\Data\Logs\debug.log`, para ver se ha a linha `Xbox 360 Companion: pendrive preparado nao identificado com seguranca.`;
   - o nome exato do app que extraiu o `badavatar-1.3.zip`.
2. **Reproducao pelo dono num console:** extrair o `badavatar-1.3.zip` publicado num pendrive FAT32 com um extrator Android que nao seja o ZArchiver (o "Zip Extractor" do print `[243479]`) e dar boot pelo BadAvatar. Antes do boot, conferir pelo celular se `.xbox-downloader\` existe.

Com o resultado, o proximo planning tem a seguinte tarefa pronta para planejar:
- **H1** (sem `.xbox-downloader\`): `implementacao` em `src/electron-app/infrastructure/readyToPlayConfiguration.ts::generateAuroraReadyToPlayFilterLua` (`findCompanionDrive`). Ou o hook aceita uma marca fora de pasta com ponto (ex.: `Aurora\User\xbox-companion-ready.marker`, que tambem teria de ser gravada pelo preparo do PC, com `READY_TO_PLAY_CONFIGURATION_VERSION` subindo), ou faz fallback para o dispositivo `Game:` em execucao quando ele tem `Aurora\default.xex` e o proprio `Aurora\User\Scripts\Content\Filters\XboxCompanionReady.lua`. A seguranca da escolha (por que a marca existe: nao cadastrar caminho em aparelho alheio) e decisao de design a registrar. Teste: `src/electron-app/tests/unit/readyToPlayConfiguration.test.cjs` (fengari + `sql.js`), com pendrive simulado sem `.xbox-downloader\` e os dois `scanpaths` cadastrados. Mais o `processo` do dono: remontar e republicar o zip (nao ha script no repo que o gere; ver Provas).
- **H2** (caminhos cadastrados, arquivo do Street Fighter ausente): testar o extrator contra o nome com apostrofo e o arquivo de 51 MB sem extensao. O conserto e no pacote (do dono), nao no codigo.
- **H3** (caminhos e arquivo presentes): varredura, AutoScan ou filtro. Cruzar com [[aurora-jogos-novos-nao-aparecem-autoscan-desmarcado-e-fila-trava_2026-11-20T02-25]] antes de abrir qualquer coisa.

### Causa raiz (simbolos abertos)

Ainda nao determinada. O que se sabe pelo codigo:
- `src/electron-app/infrastructure/readyToPlayConfiguration.ts::generateAuroraReadyToPlayFilterLua`, Lua `findCompanionDrive` (L78-106): so devolve dispositivo que tenha `Aurora\default.xex` **e** `.xbox-downloader\ready-to-play-v<N>.marker`, com `Serial` nao vazio; prefere o serial de `Game:`; com 0 candidatos, ou com 2 ou mais sem casar com `Game:`, devolve `"", ""`.
- Lua `configureReadyToPlay` (L254-306): com `deviceId == ""`, faz `print("... pendrive preparado nao identificado com seguranca.")` e `return`, sem cadastrar `scanpaths`. Nada aparece na tela; so o `print` (log da Aurora).
- `pcall(configureReadyToPlay)` (L308-311): qualquer erro dentro do hook tambem vira so `print`.
- Ou seja, se faltar a marca (H1), o resultado e exatamente "No Titles Found / 0 of 0", porque `\games` nunca e cadastrado. Isso explica o sintoma, mas nao prova que o pendrive do cliente estava sem a marca.
- O zip publicado tem hook e marca `v7`, enquanto o codigo esta na `v8` (que so acrescenta `HddN:\Games`). Hook v7 procura marca v7, entao o par e coerente e a diferenca de versao nao explica o sintoma.

### Provas (comando literal -> resultado)

- Indice do zip publicado lido por HTTP Range (script em `C:\Users\luist\.claude\jobs\356465fd\tmp\zipidx.py`, so leitura): `python -I zipidx.py "https://versions.digitalstoregames.com/XBOX360Companion/badavatar-1.3.zip"` -> `size 365718507`, `Last-Modified: Fri, 04 Dec 2026 01:35:59 GMT`, `entries 614`, `methods {8: 614}` (todas Deflate), `ver_needed {20: 614}`, sem ZIP64, sem entradas de diretorio, `host(made-by) {0: 614}`. Presentes: `.xbox-downloader/ready-to-play-v7.marker` (33 bytes), `launch.ini` (197), `Aurora/default.xex` (12.333.056), `games/Street Fighter II' HF/584107F4/000D0000/38AD647E68F9542F2F78C4EC1FEED0B5588DB87558` (51.093.504). Qualquer extrator de zip comum le esse pacote.
- `git grep` por `badavatar-1.3.zip` em scripts (`*.ps1`, `*.ts`, `*.py`, `*.js`, `*.json`) desta worktree e do `digitalstoregamesproject`: nenhum gerador. O zip e montado e publicado a mao pelo dono, entao conserto no hook so chega ao caminho do celular quando o dono republica o zip.

### Hipoteses descartadas (e por que)

- **Zip corrompido, truncado ou com metodo que extrator Android nao suporta (Deflate64, LZMA, ZIP64):** descartada pelo indice acima (614 entradas Deflate, versao 20, tamanho bate com o publicado).
- **Zip sem o hook ou sem a marca:** descartada, as duas entradas estao no indice (o hook, na leitura da triagem de 2026-12-16).
- **Hook e marca de versoes diferentes no zip (v7 x v8):** descartada, ambos sao `v7` no pacote.
- **Mesmo defeito de [[aurora-jogos-novos-nao-aparecem-autoscan-desmarcado-e-fila-trava_2026-11-20T02-25]]:** la o primeiro boot listou o Street Fighter, e aqui nem ele aparece.
- **Abrir agora uma task "defensiva" para H1:** recusada. Ela mexeria na porta de seguranca do hook (a marca existe para nao cadastrar caminho em aparelho alheio) sem prova de que a marca faltava, e so chegaria ao cliente do celular com o zip republicado a mao. Se o diagnostico der H2 ou H3, seria codigo que nao corrige nada.

### Tarefas

Nenhuma (bloqueado). As tarefas de cada hipotese estao em "O que destrava".

### Plano de teste (para quando destravar)

- **Offline (sem slot):** H1, com o Lua gerado executado em `tests/unit/readyToPlayConfiguration.test.cjs` (fengari + `sql.js`): pendrive simulado sem `.xbox-downloader\` cadastra `\games` (3) e `\Content\0000000000000000` (2); dois pendrives com Aurora e sem marca nao cadastram nada; `luaparse` 5.1 continua verde.
- **T2 reproducao como o usuario:** so no console (boot pelo BadAvatar com o pendrive extraido pelo celular). Nao ha console de teste: fica para o dono ou o cliente.
- **Controle positivo:** o mesmo teste fengari sem o fix (pendrive sem a marca, nenhum `scanpaths` cadastrado).
- **T3 regressao direcionada:** o resto de `readyToPlayConfiguration.test.cjs` (restart unico, TU scan, `HddN:\Games`, `normalizedSerial`) e `npm --prefix src/electron-app run test:safety`.

### Sessoes seguintes

- Nenhuma nesta execucao. No proximo planning, para H1: dev `high`, ultrathink sim (porta de seguranca do hook e laco de reinicio); teste `medium`.

### Relacionados

- O lado do agente e do guia deste mesmo episodio ja esta aberto no `digitalstoregamesproject`, com link para este doc: `docs/modules/chatbot-whatsapp/areas/prompt-kb/bugs/2026-12-17-agente-xbox360-diz-que-aurora-vazia-e-falta-de-jogo-quando-o-street-fighter-do-pacote-sumiu.md` (inclui o ramo "Aurora abriu sem o Street Fighter / 0 of 0" no guia LT pelo celular). Nao abri doc novo la.
- Observacao (sem cenario concreto, nao vira achado): o zip publicado ainda esta na configuracao `v7`, enquanto o app esta na `v8` (cadastro de `HddN:\Games` para jogos enviados por FTP). Cliente que so usa o celular nao recebe a `v8` enquanto o zip nao for republicado.

## Implementacao (2026-12-21 — v2.12.160, `ready-to-play-v10`)

**Status:** correção para H1 implementada e validada em testes automatizados (`fengari` + `sql.js` + `luaparse` Lua 5.1 + teste do gerador de ZIP); movido de `bloqueado/` para `implementado/`.

### Causa atacada (H1 — dependência da pasta oculta `.xbox-downloader/`)

No hook `v7`–`v9`, três arquivos essenciais no console dependiam da pasta iniciada por ponto `.xbox-downloader/`:
1. `MARKER_PATH` (`.xbox-downloader\ready-to-play-v<N>.marker`): se o extrator Android (ex.: "Zip Extractor") ou o gerenciador de arquivos do celular ao copiar para o USB OTG omitisse pastas ocultas com ponto, `findCompanionDrive()` desistia em silêncio (`pendrive preparado nao identificado com seguranca.`) e não cadastrava `\games` nem `\Content\0000000000000000`.
2. `RESTART_GUARD_PATH` (`.xbox-downloader\ready-to-play-v<N>.restart`) e `TU_SCAN_ATTEMPT_PATH` (`.xbox-downloader\ready-to-play-v<N>.tuscan`): mesmo se o drive fosse identificado sem `.xbox-downloader/`, `FileSystem.WriteFile` na Aurora não cria diretório pai inexistente, então `restartOnce` falharia ao gravar a trava de reinício e abortaria o `Aurora.Restart()` do 1º boot.

### Alterações aplicadas (`v2.12.160`)

1. **`src/electron-app/infrastructure/readyToPlayConfiguration.ts` (`READY_TO_PLAY_CONFIGURATION_VERSION` `"9"` → `"10"`):**
   - Novo marcador visível fora de pasta oculta: `READY_TO_PLAY_VISIBLE_MARKER_PATH = "Aurora/User/ready-to-play-v10.marker"` (mantendo `READY_TO_PLAY_MARKER_PATH = ".xbox-downloader/ready-to-play-v10.marker"` para compatibilidade).
   - `RESTART_GUARD_PATH` e `TU_SCAN_ATTEMPT_PATH` movidos para `Aurora/User/ready-to-play-v10.restart` e `Aurora/User/ready-to-play-v10.tuscan` — pasta garantidamente existente em qualquer pendrive onde o próprio `XboxCompanionReady.lua` roda.
   - `findCompanionDrive()` aceita qualquer um dos dois marcadores (`driveHasMarker`) e, se ambos estiverem ausentes, aplica fallback seguro para dispositivos com `Aurora\default.xex` + `Aurora\User\Scripts\Content\Filters\XboxCompanionReady.lua` (priorizando o serial correspondente ao mount `Game:`, ou aceitando apenas candidato único; dois pendrives ambíguos ou uma Aurora alheia sem marcador nem hook continuam recusados).
2. **`src/electron-app/services/fixedBadAvatarPreparationService.ts`, `preparedDeviceState.ts` e `infrastructure/consoleCrashArtifacts.ts`:**
   - Preparo no PC grava também `Aurora/User/ready-to-play-v10.marker`.
   - `preparedDeviceState.ts` (`detectPreparedDeviceState` / `hasOutdatedReadyToPlayConfiguration`) e `consoleCrashArtifacts.ts` (`collectConsoleCrashArtifacts`, preservando recusa de junctions via `resolveRealDirectory`) passam a reconhecer marcadores em `Aurora/User/` além de `.xbox-downloader/`.
3. **Gerador automatizado do ZIP móvel (`src/electron-app/scripts/build-badavatar-mobile-zip.js`, `npm run build:badavatar:zip`):**
   - Monta `dist/badavatar-1.3.zip` (Deflate padrão, sem ZIP64, sem estado residual de outro console via `isForeignConsoleStatePath`) com `launch.ini`, hook `v10` (incluindo `HddN:\Games` da `v8` e `PluginLoadAtBoot = '0'` da `v9`), marcador em `.xbox-downloader/` e cópia visível em `Aurora/User/`.
4. **Testes adicionados:**
   - `src/electron-app/tests/unit/readyToPlayConfiguration.test.cjs`: 6 novos cenários em `fengari` + `sql.js` cobrindo pendrive sem `.xbox-downloader/` (com `WriteFile` bloqueado nessa pasta), marcador visível, fallback via `XboxCompanionReady.lua`, desempate por `Game:`, recusa de dois pendrives ambíguos e recusa de Aurora alheia; `luaparse` Lua 5.1 verde.
   - `src/electron-app/tests/unit/preparedDeviceState.test.cjs` e `consoleCrashArtifacts.test.cjs`: reconhecimento do marcador visível e recusa de junction em `Aurora/User`.
   - `src/electron-app/tests/unit/badAvatarMobileZip.test.cjs`: geração do ZIP Deflate, exclusão de estado alheio e execução real do hook extraído do ZIP descartando todas as entradas iniciadas por `.`.

### O que falta para ir a `concluido/`

- [x] Executar `npm run build:badavatar:zip` e republicar o novo `badavatar-1.3.zip` em `https://versions.digitalstoregames.com/XBOX360Companion/badavatar-1.3.zip` (publicado em 2026-12-21 15:31 UTC, 365.430.223 bytes, 615 entradas Deflate, SHA-256 `fefa189514948e7536a63ce8cbdfaa4a4b7d89d54a360bed2786b92dc4a7c78f`, verificado via HTTP Range com hook `v10` e `Aurora/User/ready-to-play-v10.marker`).
- [ ] Validar em console Xbox 360 real um pendrive extraído no celular com extrator sem ZArchiver (ex.: Zip Extractor) e confirmar que Street Fighter II' HF aparece no 1º boot da Aurora. Caso o sintoma persista com o ZIP `v10`, coletar `Manage Paths`, conteúdo de `games/` e `Aurora/Data/Logs/debug.log` para investigar H2/H3.

## Evidência nova do mesmo cliente (2026-12-22, chamado #624)

A conversa seguiu depois da triagem de 16/12. Nada aqui valida o zip `v10`: o pendrive dele foi preparado em 16/12, com o zip antigo.

- **Contra H2:** a pasta `games/Street Fighter II' HF` já estava no pendrive desde 16/12 22:13 (`[245102]`, hora local = 17/12 01:13 UTC), antes do print "0 of 0" de 01:50 UTC (`[243423]`), e o jogo abriu em 18/12 (`[245395]`).
- **A favor do hook não ter cadastrado os caminhos (H1, ou erro dentro do hook):** os prints de `Manage Paths` (`[245385]`, `[245387]`) mostram só caminhos por jogo, com `Scan Depth` infinito, incluindo o do Street Fighter. Nenhum mostra `\games` com profundidade 3, que é o que o hook grava. A lista pode ter mais linhas fora da tela.
- **Não decide:** a listagem da raiz (`[245289]`) não mostra `.xbox-downloader`, mas o gerenciador pode estar ocultando pastas com ponto.

## Evidência 2026-12-28: outro cliente com a lista de caminhos vazia

`[189422]` (2026-11-19, sessão `105656447176945@lid`, pendrive preparado pelo celular com zip antigo): o print mostra *"There are currently
no scan paths"*. É o estado que a H1 prevê (o script não cadastrou os caminhos). É anterior ao zip `v10` e não o valida nem o reprova.

O caso em que os jogos aparecem primeiro e somem minutos depois (chamado #679, pendrive preparado no PC) tem doc próprio:
`docs/bugs/aberto/aurora-perde-os-caminhos-de-varredura-depois-de-listar-os-jogos_2026-12-28T17-15`.
