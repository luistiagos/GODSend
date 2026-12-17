---
fecha_por: dono
---
# Bug: Aurora abre vazia ("No Titles Found", "0 of 0") no primeiro boot de pendrive preparado pelo celular com o `badavatar-1.3.zip`, sem o Street Fighter do pacote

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
