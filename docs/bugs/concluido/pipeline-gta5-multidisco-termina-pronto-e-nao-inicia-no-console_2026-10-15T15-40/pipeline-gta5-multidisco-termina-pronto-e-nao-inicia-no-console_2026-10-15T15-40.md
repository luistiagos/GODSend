---
fecha_por: prova
tasks: [TASK-0022, TASK-0023, TASK-0029]
versao_minima: 2.12.151
---
# Bug: GTA V (2 discos) termina "Pronto" na fila e não inicia no console — reincidência depois da correção 2.12.102/2.12.105

- **Detectado em:** 2026-10-15 18:10 UTC (relato de cliente no WhatsApp, sessão `161091405496378@lid`)
- **Origem:** `xbox-360-companion/pipeline` — `services/pipeline/disc_layout.go::resolveISOInstallType`,
  `services/pipeline/companion_content.go::requireInstallContent` / `::pendingInstallDiscJob`,
  `utils/iso2god.go::ExtractXDVDFSContentToDir`, catálogo remoto `emuladores.pythonanywhere.com` (`xbox360rgh`)
- **Errors (serviço):** 10005, 10008, 10033 (Disco 1 Redump, versões antigas); nenhum da 2.12.110 na janela do cliente
- **Classe:** fail (entrega silenciosa de jogo que não dá boot)
- **Severidade:** P1 - Alto — o cliente recebe "Pronto" e o jogo não abre; é o título mais pedido do catálogo
- **Complexidade:** alta — pipeline multidisco + catálogo remoto
- **Versões:** cliente na 2.12.110 (build publicado em 13/10 17:46 UTC, contém `0230c7d` e `df3827c`)
- **Reincidência:** reincidente de [catalogo-gta5-hf-incompleto-sem-disco-instalacao-trava-boot_2026-09-26T01-05](catalogo-gta5-hf-incompleto-sem-disco-instalacao-trava-boot_2026-09-26T01-05.md).
  A correção anterior validou de ponta a ponta **só** o caminho HuggingFace "GTA 5" → release ZTM. O catálogo tem
  outras seis entradas de GTA V que nunca foram conferidas (abaixo), e o veredito "sem-codigo" de 2026-10-10 olhou só
  aquele caminho.

## Sintoma

Cliente comprador da Plataforma Xbox 360 (tx 63970, 13/10), Xbox bloqueado, HD externo de 500 GB preparado pelo
Companion, app baixado em 14/10 por `https://versions.digitalstoregames.com/xboxcompanion.exe`.

1. 14/10 13:57 UTC: baixou "Max Payne 3 + PT BR (XBOX 360 RGH)" (fonte `luisluis123/xboxrghgames`), que funciona.
2. 14/10 15:27 UTC (`Wpp_proccess` 142439): pediu "GTA". O agente orientou buscar GTA V no catálogo.
3. 15/10 18:10 UTC (143512): *"deu erro em uns jogos tipo alien isolation não abre e o GTA 5 também não"*.
4. 143514: *"O primeiro ali pede disco"*; 143516: *"GTA tá abrindo outro jogo"*; 143522: *"Max Paine e Batman deu beleza"*.
5. O agente pediu print da tela do console e da Fila do Companion; até 15/10 18:15 UTC o cliente não tinha enviado.

## Evidência

Coleta: skill `sessao-whatsapp` (`python .claude/skills/sessao-whatsapp/scripts/sessao.py 161091405496378@lid`, no repo
`digitalstoregamesproject`) e `/diag/query`. Horários do banco em UTC.

1. **Telemetria — Disco 1 Redump falha na extração do conteúdo, de forma determinística, em duas fontes:**
   ```sql
   SELECT id, time, user_agent, message FROM errors
   WHERE time BETWEEN '2026-10-14 14:00:00' AND '2026-10-15 19:00:00'
     AND (message LIKE '%GTA%' OR message LIKE '%Grand Theft%' OR message LIKE '%Alien%' OR message LIKE '%545408A7%')
   ```
   | id | time (UTC) | user_agent | mensagem | logs anexos (`error_logs`) |
   |---|---|---|---|---|
   | 10005 | 14/10 14:39 | `pipeline` | Download falhou em todas as fontes para `Grand Theft Auto V (World) (En,Fr,De,Es,It,Pt,Zh,Ko,Pl,Ru) (Disc 1) (Install)` | hf: não encontrado; ia: HTTP 500; **minerva: `contentExtract: no content/ dir in ISO`** |
   | 10008 | 14/10 16:03 | `pipeline` | idem | hf: não encontrado; **ia e minerva: `no content/ dir in ISO`** |
   | 10033 | 14/10 23:44 | `pipeline` | idem | idem |
   | 10074 | 15/10 17:52 | `pipeline` | `GTA 5` (huggingface/ZTM): espaço insuficiente (7,69 GB, 6,64 livres) | outro cliente, pendrive pequeno |

2. **Esses três erros não são do cliente.** Desde `df3827c` (12/10) o report do backend leva `user_agent = "pipeline v<versão>"`.
   O binário publicado (`xboxcompanion.exe`, `Last-Modified: Tue, 13 Oct 2026 17:46:24 GMT`, mesmo ETag nas duas URLs) é posterior a
   `ed5943b` (13/10 14:27 -03), e `git merge-base --is-ancestor` confirma `df3827c` e `0230c7d` em `ed5943b`. Reports sem versão vêm de
   builds anteriores. Em `errors` desde 10/10: 181 `pipeline` x 11 `pipeline v2.12.110`.
3. **O caso do cliente terminou sem erro.** `SELECT ... FROM errors WHERE user_agent IN ('pipeline v2.12.110','ElectronApp v2.12.110') AND time >= '2026-10-14 11:00:00'`
   → 13 linhas, nenhuma de GTA V ou Alien. A tarefa terminou em "Ready" e o jogo não abre.
4. **O Disco 1 retail tem a árvore que o leitor não achou.** A tabela do Iso2God (r4dius,
   https://github.com/r4dius/Iso2God): *"Grand Theft Auto V — Disk 1 — No GOD — Extract ISO and copy
   content\0000000000000000\545408A7\00000002 directory to HDD"*; Alien Isolation Disk 1 idem com `5345085E`.
5. **Catálogo remoto (`curl -s "https://emuladores.pythonanywhere.com/api/rom/list?system=xbox360rgh&source_id=1"`, 1.932 itens, 15/10)** —
   entradas de GTA V:
   | path | tamanho | conferida? |
   |---|---|---|
   | `Grand Theft Auto 5.rar` (ZTM, archive.org) | 14.36 GiB | sim, E2E em 28/09 (2.12.105) |
   | `GTA 5 7z` (`luistiagos/xbx`, só Disco 2) | 6758 MB | filtrada no app (`isKnownIncompleteHuggingFaceURL`), ainda na API |
   | `GTA 5 PT-BR + DLC + TU + SAVE 100 % .GOD ( XBOX 360 RGH ).zip` | 21.96 GiB | **não** |
   | `Grand Theft Auto V™ OG ONLINE + DLC FULL ( XBOX 360 RGH ).zip` | 4.98 GiB | **não** — pequena demais para o jogo |
   | `Grand Theft Auto V + MOD Definitive Edition 1.5.1 ( COPIA E COLA ).zip` | 16.34 GiB | **não** |
   | `GTA V MOD DARK V25 ( XBOX 360 RGH _ XPLOIT ).zip` | 16.61 GiB | **não** |
   Além delas, o catálogo Redump (`cache/xbox360.json` / `minerva_xbox360.json`) tem o par
   `Grand Theft Auto V (World) (...) (Disc 1) (Install)` + `(Disc 2) (Play)`, cujo Disco 1 é o dos erros acima.
   Alien Isolation: `ALIEN ISOLATION + DUBLAGEM PT BR + DLC ( XBOX 360 RGH ).zip` (10.67 GiB, não conferida), `Alien Isolation.rar`
   (ZTM, 8.48 GiB) e, no Redump, Disco 1 só como `(USA, Europe)` e Disco 2 como `(USA)`.
6. **O ISO Redump do Disco 1 não pôde ser lido nesta sessão:** `archive.org/download/microsoft_xbox360_g/...(Disc 1) (Install).zip`
   responde 401 sem login, e não há cópia local.

## Causa raiz

**Comprovado pelo código (abertos nesta sessão):**

1. `services/pipeline/disc_layout.go::resolveISOInstallType` (L37-51): `rec := models.DiscCompat(...)`; com
   `rec.InstallType == "content"` (`models/compat.go:46`, `{0x545408A7, 1}`; `:26` para Alien) o disco vira `content` **mesmo com
   `layout.HasInstallableContent == false`**, isto é, mesmo quando `utils.ProbeISOInstallLayout` não achou `content/0000000000000000/...`.
   O comentário da função diz que a ISO manda, mas o código deixa a tabela decidir. Depois disso,
   `utils/iso2god.go::ExtractXDVDFSContentToDir` (L1279-1281) devolve `contentExtract: no content/ dir in ISO`, e
   `pipeline/digital.go::processContentInstallFromISO` (L77-83) falha o job. O erro sai como "download falhou em todas as fontes",
   sem dizer o que a raiz da ISO tinha.
2. `services/pipeline/companion_content.go::requireInstallContent` (L210-224) + `::pendingInstallDiscJob` (L367-391): cada disco Redump
   é um job e eles rodam em qualquer ordem. Se o disco jogável roda antes, com a tarefa do Disco 1 ainda em `Queued`/`Processing`,
   ele é **entregue** e só ganha `IncompleteRelease.Store(gameName, "ATENCAO: o conteudo ... ainda sera gravado pela tarefa ...")`,
   anexado à mensagem de "Ready" em `app/app.go::LogStatus` (L145-150). Se o Disco 1 falha depois, nada reavalia o jogo já entregue:
   ele fica no dispositivo, a fila mostra "Pronto" com uma promessa que não vai se cumprir, e o jogo trava ou pede disco no console.
   Para os clientes dos erros 10005/10008/10033 (versões antigas), essa é a sequência provável.
3. As seis entradas de GTA V da tabela da Evidência 5 nunca foram conferidas.

**Não provado — o que falta medir:**

- **Qual GTA o cliente baixou.** Ele escolheu Max Payne da fonte `luisluis123` (PT-BR), então o candidato natural é
  `GTA 5 PT-BR + DLC + TU + SAVE 100 % .GOD`. O print da Fila resolve.
- ~~**Por que o leitor não vê `content/` no Disco 1 Redump.**~~ **Provado em T1:** é o defeito corrigido em `0230c7d`. A raiz
  começa por `disc1.rsn` (0 B), e o leitor antigo devolvia a raiz vazia. A 2.12.110 instala os quatro pacotes (seção T1).
- **"Pede disco" e "abre outro jogo".** Pode ser o Disco 1 (instalador) listado no Aurora como se fosse o jogo, ou o Disco 2 sem o
  conteúdo de instalação. Depende do item acima.
- **Alien Isolation.** Saiu de `mandatoryInstallDiscs` na correção anterior (conjunto de pacotes não verificado), e os discos Redump
  não se reconhecem como irmãos ([multi-disc-compatibility.md:46](../../../reference/multi-disc-compatibility.md)). Sem telemetria.

## Hipóteses descartadas

- **Defeito do agente de WhatsApp:** descartada. As respostas 143513-143525 pedem a evidência certa (print da tela e da Fila) e não
  mandam apagar nada.
- **Hardware, exploit ou HD do cliente:** descartada. Max Payne 3 e Batman, gravados no mesmo HD, abrem.
- **Os erros 10005/10008/10033 são do cliente:** descartada. `user_agent` sem versão = build anterior ao publicado em 13/10
  (Evidência 2), e o cliente instalou o app em 14/10.
- **Disco 1 retail sem `content/` (o instalador geraria os pacotes no HDD):** descartada pela tabela do Iso2God (Evidência 4) e pelo
  layout medido da release ZTM, cujo instalador traz `content/0000000000000000/545408A7/00000002/` com os quatro PIRS.
- **Diferença de maiúsculas em `Content`:** descartada. `utils/iso2god.go::findInDir` (L357-365) compara com `strings.ToLower`.
- **Partição XGD errada:** descartada em T1. A ISO é XGD3 e é detectada como XGD3. O `default.xex` "sumia" porque a raiz
  inteira vinha vazia no leitor antigo (`disc1.rsn` de 0 B em primeiro), não por causa de partição errada.

## Correção planejada

| # | o quê | onde | prova |
|---|---|---|---|
| T1 | Medir, sem código: enfileirar o par Redump `Grand Theft Auto V (World)` Disc 1 + Disc 2 na 2.12.110 (backend isolado, destino local vazio, login IA do app) | — | log `MULTI-DISC [...]: conteúdo de instalação do Disco 1 ...` + os quatro `545408A70000000[0-3]` no destino; se falhar, listar a raiz XDVDFS da ISO (`readXDVDFSDirTable`) e anexar aqui |
| T2 | Quando a tarefa do disco de instalação de uma release falha ou é cancelada, reavaliar o disco jogável entregue "com aviso": a fila e a telemetria passam a dizer que o jogo não inicia, em vez de "Pronto" | `companion_content.go::requireInstallContent` (onde grava o aviso) e o ponto onde o job do Disco 1 termina em `Error` (`app.go::LogStatus` / `persistJobState` — abrir antes de desenhar) | teste novo: Disco 2 entregue com o Disco 1 em fila → Disco 1 falha → status do Disco 2 deixa de ser "Ready" limpo e um report sai; falha contra o código atual |
| T3 | `resolveISOInstallType`: tabela diz `content` e a ISO não tem árvore → falhar logo, com mensagem que lista a raiz da ISO, em vez de deixar a extração dizer "download falhou em todas as fontes" | `disc_layout.go::resolveISOInstallType` | teste com ISO sintética sem `content/` para um TitleID da tabela: o erro traz as entradas da raiz |
| T4 | Conferir as entradas de GTA V não validadas (Evidência 5) e tirar da API/do app as que não trazem o conjunto do Disco 1. `OG ONLINE` (4,98 GiB) é suspeita imediata | catálogo remoto (ação do dono) + `services/cache/huggingface.go::isKnownIncompleteHuggingFaceURL` se for filtrar no app | inspeção de cada arquivo (`default.xex` disco N de M, pacotes PIRS 545408A7 tipo 0x2) |
| T5 | Alien Isolation: verificar o conjunto de pacotes do Disco 1 e decidir a volta a `mandatoryInstallDiscs` e o casamento de irmãos entre regiões | `models/compat.go::mandatoryInstallDiscs`, `models.ExtractReleaseTitle` | teste de irmãos com os nomes reais do catálogo |

Antes de T2-T5, pedir ao cliente o print da Fila e da tela do Aurora (ação do dono/suporte). Isso decide qual caminho o atingiu e
pode reordenar as tasks.

## T1 — medição do par Redump na 2.12.110 (2026-10-15)

**Resultado: na 2.12.110 o Disco 1 Redump instala os quatro pacotes. Os erros 10005/10008/10033 vêm do defeito do leitor
XDVDFS corrigido em `0230c7d`: a raiz desse disco começa por um arquivo de 0 byte.**

### Como foi medido

- Backend compilado de `ed5943b` (= fonte da 2.12.110 publicada, Evidência 2; `src/server` limpo no `git status`), rodando
  isolado: `GODSEND_HOME` no scratchpad, `GODSEND_PORT=18431`, `GODSEND_BIND_HOST=127.0.0.1`, `GODSEND_ERROR_REPORTING=0`
  (nenhum report saiu para a telemetria). Cache de catálogo = cópia de `cache/` do repo. Nenhum outro backend rodando.
- Destino = pasta vazia no papel do pendrive. Chamadas iguais às do Electron (`ipc/browseHandlers.ts::browse:queue-game`):
  `/register?...&mode=local&install_type=god&local_root=<pasta>` para os dois discos, depois
  `/trigger?game=<Disc 1 (Install)>&platform=xbox360&install_type=god&priority=huggingface,ia,minerva` (prioridade padrão).
- Login do IA: o automático da conta compartilhada (`ia_auth.go`), como no app: `automatic shared-account login succeeded`.

### O que o log mostrou (Disco 1)

```
19:28:06 FALLBACK ERROR: huggingface falhou ... (Disc 1) (Install): jogo nao encontrado no catalogo — alternando provedor
19:28:06 IA Download: ... (Disc 1) (Install).zip            -> 8220 MB, chunked, 16 conexões
19:28:11 TRIGGER MULTI-DISC: Auto-enqueuing companion disc '... (Disc 2) (Play)'
19:59:44 DOWNLOAD VERIFY [...]: concluido em 42.342s
20:03:34 DISC LAYOUT [... (Disc 1) (Install)]: pedido=god corrigido=content TitleID=545408A7 disco=1/2 conteudo=true
20:04:23 LOCAL Content: 4 arquivos (7.69 GB) -> <destino>\Content\0000000000000000\545408A7\00000002
20:05:25 FALLBACK SUCCESS: ia for ... (Disc 1) (Install)      -> estado Ready, "Gravado no dispositivo!"
```

`conteudo=true`: `ProbeISOInstallLayout` achou a árvore, então o `content` não veio só da tabela (`DiscCompat`). O Disco 2
ficou `Queued` ("Aguardando a tarefa anterior liberar o armazenamento temporario...") até o Disco 1 terminar, então nesta
rodada a ordem foi a boa (instalador antes do jogável).

### Pacotes no destino

Conferidos com o cabeçalho STFS (magia em `0x0`, tipo em `0x344`, tamanho declarado em `0x34C`, TitleID em `0x360`):

| arquivo | magia | TitleID | tipo | tamanho real − declarado |
|---|---|---|---|---|
| `545408A700000000` | `PIRS` | `545408A7` | `0x2` | 2.146.643.968 − 2.146.598.912 = 45.056 |
| `545408A700000001` | `PIRS` | `545408A7` | `0x2` | 2.147.262.464 − 2.147.217.408 = 45.056 |
| `545408A700000002` | `PIRS` | `545408A7` | `0x2` | 2.146.807.808 − 2.146.762.752 = 45.056 |
| `545408A700000003` | `PIRS` | `545408A7` | `0x2` | 1.817.518.080 − 1.817.473.024 = 45.056 |

Mesmo padrão (declarado + 45.056 B de cabeçalho) dos pacotes da release ZTM medidos em 28/09.

### Por que os builds antigos falhavam: a raiz da ISO

O `.zip` do Disco 1 foi preservado por hardlink antes de a pipeline apagá-lo, e a raiz XDVDFS foi lida direto do membro
`.iso` (8.738.846.720 B) por um script do scratchpad que repete `detectXGDPartition` (ordem XSF, XGD2, XGD1, XGD3),
`readXDVDFSVolDesc` e `parseDirSector` nas duas versões, a de antes e a de depois de `0230c7d`:

- partição **XGD3** (offset 0x2080000); raiz no setor 5209, 2.048 B (um setor);
- **regra antiga** (`if size == 0 { break }`): **0 entradas**, sem `content`;
- **regra atual** (`if nameLen == 0 { break }`): 10 entradas, em ordem: `disc1.rsn` (**0 B**), `common.rpf`, `common/`,
  `$SystemUpdate/`, `default.xex`, `content/`, `xbox360a.rpf`, `nxeart`, `install_music.wma`, `xbox360b.rpf`.

O primeiro arquivo da raiz tem 0 byte, então o leitor antigo devolvia a raiz vazia. Sem `default.xex`, o
`ProbeISODiscInfo` dava `ErrNoExecutable`, que o caminho `content` tolera. Sem `content/`, o layout vinha
`HasInstallableContent=false`, mas a tabela (`DiscCompat` `{0x545408A7, 1}` → `content`) forçava o tipo `content` mesmo assim
(Causa raiz, item 1). A extração então falhava com `contentExtract: no content/ dir in ISO`. Isso fecha três pontos que estavam em
aberto: a causa dos erros 10005/10008/10033; a hipótese "Partição XGD errada" (descartada: XGD3 detectada certo); e por que o
`default.xex` também "sumia".

**O que isso muda no plano:** o Disco 1 Redump funciona na versão que o cliente tem. Se o cliente baixou esse par na 2.12.110,
não foi este caminho que o atingiu. Os candidatos que sobram são as entradas de GTA V não conferidas (T4) e a ordem
jogável-antes-do-instalador com o Disco 1 falhando por outro motivo (T2). T3 continua valendo como diagnóstico, mas deixa de
ser urgente.

### Disco 2 (Play)

```
20:05:26 IA Download: ... (Disc 2) (Play).zip                -> 7391 MB (alguns HTTP 500 em chunks, recuperados no retry)
20:35:21 DOWNLOAD VERIFY [...]: concluido em 12.804s
20:37:19 MULTI-DISC [... (Disc 2) (Play)]: conteúdo de instalação do Disco 1 conferido no destino (Content/0000000000000000/545408A7/00000002)
20:38:07 LOCAL GOD: 51 arquivos (7.89 GB) -> <destino>\Games\GTA V - 545408A7
20:38:35 FALLBACK SUCCESS: ia for ... (Disc 2) (Play)        -> estado Ready, "Gravado no dispositivo!"
```

No destino: `Games/GTA V - 545408A7/00007000/79E465C5` (`LIVE`, TitleID `545408A7`, tipo `0x7000`, MediaID `79E465C5`, o
mesmo do disco jogável da ZTM, disco **2/2** em `0x366`/`0x367`) + `79E465C5.data` com 50 `Data` (8.476.164.096 B). Nenhum
`ATENCAO`/`incompleta` no log. Nos dois jobs, o estado final foi `Ready` sem aviso.

**Ressalva sobre a ordem:** nesta rodada o Disco 2 esperou o Disco 1 por causa da fila do armazenamento temporário
("Aguardando a tarefa anterior liberar..."), e não por uma regra de "instalador primeiro". A medição não cobre o caso de T2
(jogável antes, instalador falhando depois). Esse caso continua aberto.

**Limpeza:** backend parado; o destino, o `GODSEND_HOME` e o `.zip` preservado (≈ 24 GB no scratchpad) foram apagados. Para
repetir, são ~1 h de download (IA a 4–4,5 MB/s). O script que lê a raiz (`xdvdfs_root.py`: lê o `.iso` de dentro do `.zip` e
aplica as duas regras de `parseDirSector`) ficou só no scratchpad desta sessão. Se T3 precisar dele, reescrever a partir da
descrição acima.

## T4 — inspeção das entradas de GTA V do catálogo (2026-10-16)

**Resultado: "OG ONLINE" é Sleeping Dogs PT-BR inteiro, e a entrada PT-BR entrega Sleeping Dogs como se fosse GTA V (o
`default.xex` da raiz do zip é do Sleeping Dogs). Isso bate com o relato *"GTA tá abrindo outro jogo"* (143516). As duas
saem do app. DARK e Definitive trazem o conjunto do Disco 1, mas a pipeline as rejeita com erro (não em silêncio), por dois
defeitos de código que ficam registrados à parte.**

### Como foi medido

Nada foi baixado inteiro. Por HTTP Range, scripts do scratchpad desta sessão (`t4/zipls.py`, `t4/hdr.py`, `t4/rarls.py`):
leitura do diretório central de cada `.zip` (com zip64), depois dos primeiros 4 KiB de cada membro relevante (stored lido
direto; deflate descomprimido com `zlib` raw). Cabeçalho STFS: magia em `0x0`, tipo em `0x344`, MediaID em `0x354`, TitleID
em `0x360`, disco em `0x366/0x367`, nome em `0x411`. XEX2: cabeçalho opcional `0x00040006` (MediaID, TitleID, disco N/M).
O `.rar` dentro do zip OG foi listado andando pelos cabeçalhos RAR5. Catálogo: `curl -s
"https://emuladores.pythonanywhere.com/api/rom/list?system=xbox360rgh&source_id=1"` → 1.932 itens em 16/10, as mesmas
seis entradas de GTA V da Evidência 5 (todas de `luisluis123/xboxrghgames`, menos ZTM e `GTA 5 7z`).

### O que cada arquivo contém

| entrada | conteúdo medido | conjunto do Disco 1 (4 PIRS `545408A7` tipo `0x2`) | o que a pipeline faz (código aberto) |
|---|---|---|---|
| `Grand Theft Auto V™ OG ONLINE + DLC FULL` (4,98 GiB) | 1 membro, `sdfasdasdfas.rar` (stored, RAR5): 65 entradas, todas `SLEEPING DOGS PT-BR/...` + 4 atalhos `.url` "GorozinhoBR". **Nenhum arquivo de GTA V.** | não | instala Sleeping Dogs como XEX com o nome do GTA |
| `GTA 5 PT-BR + DLC + TU + SAVE 100 % .GOD` (21,96 GiB) | raiz = Sleeping Dogs PT-BR completo (`default.xex` XEX2 TitleID **`0x53510811`**, MediaID `0x76B40B17`, disco 1/1; `Game.big`, `data/movies/sleepingdogstitle.bik`...) + `Content/0000000000000000/545408A7/`: GOD `00007000/7AA7931FF6863459F017` (`LIVE`, `545408A7`, MediaID `79E465C5`, disco **2/2**, 49 `Data`); `00000002/` com os 4 PIRS `gtav - part0..3` sob **nomes de hash** (bytes idênticos aos de T1: 2.146.643.968 / 2.147.262.464 / 2.146.807.808 / 1.817.518.080) + 12 DLC `LIVE`; TU `000B0000/tu00000009_00000000`; save em `Content/E0002723BD60C9B5/` | sim, com nomes de hash | **entrega Sleeping Dogs como "Pronto"** (abaixo) |
| `GTA V MOD DARK V25` (16,61 GiB) | só `Content/`: o mesmo GOD 2/2 (`7AA7931FF6863459F017`, 51 `Data`, nome "Grand Theft Auto V DARK V25"), os mesmos 4 PIRS com nomes de hash, 12 DLC, TU, save | sim, com nomes de hash | caminho GOD: o conjunto é ignorado e o job falha com "release incompleta" se o destino ainda não tem os 4 PIRS |
| `Grand Theft Auto V + MOD Definitive Edition 1.5.1` (16,34 GiB) | raiz = GTA V jogável em XEX (`default.xex` TitleID `0x545408A7`, MediaID `79E465C5`, disco **2/2**; `xbox360a/b.rpf`, `sfx/`) + `Content/.../545408A7/00000002/` com os 4 PIRS nomeados **`545408A70000000[0-3]`** (`gtav - part0..3`) + DLC, `00009000`, TU "Definitive Edition 1.5.1 PT-BR" | sim, nomes certos | caminho XEX: o `Content/` da raiz não é visto, e o job falha com "release incompleta" se o destino ainda não tem os 4 PIRS |
| `GTA BRASIL PROJECT KAIZO 2.1` (2,54 GiB) | GOD de `545408B8` (não é GTA V) | — | fora do escopo de T4 |

### Caminho do PT-BR, provado pelo código

`services/pipeline/huggingface.go` (L68-119): `helpers.FindXEXFolder(extDir)` (`helpers.go` L247-267) acha um único
`default.xex`, o da raiz, e devolve `extDir`. `isInstallDiscFolder` não se aplica (`0x53510811` não está na tabela).
`installCompanionDiscContent(gameName, extDir, xexFolder=extDir)` → `helpers.FindCompanionContentPayloads(extDir,
excludeDir=extDir)` (`multi_disc.go` L58-87): a raiz está dentro de `excludeDir` e `utils.CompanionDiscFolders` não acha
outro `default.xex` com o mesmo TitleID, então dá `SkipDir` na raiz e não há payloads. `playableTitleID(extDir)` = `0x53510811`,
que não está em `mandatoryInstallDiscs`, então `requireInstallContent` não age. `InstallXEXLocal(extDir, ...)` copia a raiz
inteira (Sleeping Dogs + a árvore `Content/` do GTA dentro da pasta do jogo, onde o console não lê) para
`Games/<nome do GTA>`. O maior arquivo tem 2,02 GiB, então o corte FAT32 não pega. O job termina `Ready` sem aviso e nenhum
report sai, o que bate com a Evidência 3.

### Defeitos de código achados (fora do escopo de T4, para bug próprio)

1. **Conjunto de instalação conferido pelo nome do arquivo.** `models/compat.go::mandatoryInstallDiscs` lista
   `545408A70000000[0-3]`, e `helpers.LocalPackageProbe` (L243-258) procura por nome. Os mesmos pacotes com nome de hash
   (PT-BR, DARK) dão "faltam ...". `mandatoryPayloadProblem` ignora o conjunto e `requireInstallContent` falha o job.
   Falta saber se o console aceita esses pacotes com nome de hash. O nome que o instalador do disco grava não foi medido.
2. **`default.xex` na raiz esconde o `Content/` irmão.** Com `xexFolder == extDir`, `FindCompanionContentPayloads` pula a
   árvore inteira. Isso afeta a Definitive (conjunto completo e bem nomeado, rejeitado como "não veio no arquivo baixado") e
   qualquer rip com o jogo na raiz e o disco de instalação ao lado.

Os dois falham alto (erro na fila e na telemetria), não em silêncio, então ficam fora deste bug e do filtro.
Abertos em [pipeline-conjunto-de-instalacao-do-disco-1-conferido-pelo-nome-recusa-pacotes-com-nome-de-hash_2026-10-16T06-24](../pipeline-conjunto-de-instalacao-do-disco-1-conferido-pelo-nome-recusa_2026-10-16T06-24/pipeline-conjunto-de-instalacao-do-disco-1-conferido-pelo-nome-recusa_2026-10-16T06-24.md) (1) e [pipeline-xex-com-default-xex-na-raiz-do-arquivo-nao-ve-o-content-ao-lado-e-recusa-disco-de-instalacao-que-veio-junto_2026-10-16T06-24](../pipeline-xex-com-default-xex-na-raiz-do-arquivo-nao-ve-o-content-ao-lado_2026-10-16T06-24/pipeline-xex-com-default-xex-na-raiz-do-arquivo-nao-ve-o-content-ao-lado_2026-10-16T06-24.md) (2).

### O que T4 faz

- **App:** `services/cache/huggingface.go::isKnownIncompleteHuggingFaceURL` passa a reconhecer as entradas pelo nome do
  arquivo (último segmento da URL, decodificado, sem diferenciar maiúsculas) e inclui `Grand Theft Auto V™ OG ONLINE + DLC
  FULL ( XBOX 360 RGH ).zip` e `GTA 5 PT-BR + DLC + TU + SAVE 100 % .GOD ( XBOX 360 RGH ).zip`, além do `GTA 5 (7.61).7z`
  que já estava lá. Teste: `cache/refresh_safety_test.go`, com as duas URLs reais da API no `Build` e no
  `sanitizeHuggingFaceCache` (cache em disco), que falha contra o código atual.
- **Dono (catálogo remoto):** tirar da API a OG ONLINE (é Sleeping Dogs) e a PT-BR (ou republicar sem o Sleeping Dogs na
  raiz). Tirar também a `GTA 5 7z` (só Disco 2), que hoje só o app filtra.

## T3 — falhar cedo listando a raiz (2026-12-03)

Executada como T11 do bug de origem (`digitalstoregamesproject`,
`docs/modules/area-membros/bugs/2026-12-02-catalogo-xbox360-rgh-serve-gta5-so-com-disco-2-e-dois-gta-que-sao-sleeping-dogs-e-so-o-app-do-companion-filtra.md`,
seções "Análise T11" e "Execução T11").

- `utils/iso2god.go`: a navegação da extração (`content/0000000000000000/{TitleID|FFED2000|1ª pasta}/{00000002|1ª pasta}/`)
  virou `locateXDVDFSContentDir`, usada por `ExtractXDVDFSContentToDirWithContext` e pela nova `ProbeISOContentSource`, que devolve
  o mesmo erro da extração + `; raiz da ISO: <pasta>/, <arquivo> (N B), ...`.
- `services/pipeline/disc_layout.go::resolveISOInstallType`: só quando `content` veio da tabela sem `layout.HasInstallableContent`,
  chama `ProbeISOContentSource` com o TitleID de `compatTitleID` (o mesmo que `processContentInstallFromISO` usa); erro → o job
  falha já, com TitleID, disco e a raiz. A checagem não recusa nada que a extração aceite (pasta de tipo `00000001` continua `content`).
- Não muda tipo resolvido: o MGSV Disco 2 ([[pipeline-disc-layout-forca-content-em-disco-jogavel-mgsv-disc-2_2026-11-17T22-26]])
  continua falhando, agora com a raiz da ISO no erro. Cair para GOD quando há `default.xex` foi descartado: um Disco 1 de GTA V sem
  `content/` também tem `default.xex` (disco 1/2, raiz medida em T1) e viraria o instalador entregue como jogo.
- Testes: `utils/iso_content_source_test.go` e dois casos novos em `services/pipeline/disc_layout_test.go`. O de falha cedo falhou
  contra o código anterior (`"content", nil`); mutação "recusar sempre que a sonda de layout não acha árvore" reprova o de árvore
  `00000001`. `go test -count=1 ./utils ./services/pipeline ./infrastructure/helpers ./models` ok · `go build ./...` ok.

## Tasks
| # | task | commit | estado | modelo | revisao |
|---|---|---|---|---|---|
| T1 | reproduzir o par Redump GTA V na 2.12.110 (medição) | -- (sem código) | medido: par entregue (4 PIRS do Disco 1 + GOD disco 2/2), `Ready` sem aviso; causa dos erros antigos = `0230c7d` (seção T1) | claude-opus-5-5 | -- |
| T2 | reavaliar disco jogável entregue "com aviso" quando o Disco 1 falha | -- | -- | -- | -- |
| T3 | resolveISOInstallType falha cedo e lista a raiz quando a tabela diz content e a ISO não tem árvore | `95748a1` (+ `b63e6bd` CHANGELOG) | implementado (seção T3) | claude-opus-5-5 | -- |
| T4 | validar/remover entradas de GTA V não conferidas do catálogo | `2d58c66` | inspecionado (seção T4): OG ONLINE e PT-BR entregam Sleeping Dogs → filtradas no app; DARK/Definitive falham alto (defeitos de código à parte); remoção da API = ação do dono | claude-opus-5-5 | -- |
| T5 | Alien Isolation: conjunto do Disco 1 e irmãos entre regiões | -- | -- | -- | -- |

## Critérios para fechar
- [ ] Caminho que atingiu o cliente identificado (print da Fila) e coberto por uma das tasks
- [x] T1 medido: Disco 1 Redump instala na versão atual, ou causa isolada e corrigida (instala na 2.12.110; causa antiga = `0230c7d`)
- [ ] Nenhum caminho entrega GTA V como "Pronto" sem os quatro pacotes do Disco 1 no destino (teste automatizado)
- [ ] Entradas de GTA V do catálogo conferidas ou retiradas (conferidas e filtradas no app em `2d58c66`; falta o dono tirar OG ONLINE, PT-BR e `GTA 5 7z` da API)
- [ ] Boot no console (o cliente desta sessão é o candidato natural)

## Evidência de campo — chamado #586 (2026-12-13): cliente desatualizado, mesmo erro do Disco 1

- **Detectado em:** 2026-12-13 (triagem do chamado #586, sessão `157247376216230@lid`, `XBOX360_AGENT`). Problema: #44. Versão do cliente: **não determinada** (indícios abaixo).
- **Sintoma:** compradora da Plataforma Xbox 360 + Sony; no Companion, o GTA V entra na Fila como 4 tarefas. Três ficam `Pronto` (`GTA_V`, `Grand Theft Auto 5`, `Grand Theft Auto V (World) ... (Disc 2) (Play)`, esta com o aviso "o conteudo de instalacao do Disco 1 ainda sera gravado pela tarefa ...; o jogo so inicia depois que ela terminar") e o `(Disc 1) (Install)` fica em erro vermelho. Citação literal do cliente: *"O disco 1 do gta vai até o final e dá erro e fica vermelho"* **[235255]**; *"Sempre dá erro"* **[235297]**.
- **Mensagem do app (print `[235281]`, repetida em `[236501]`):** `Download falhou em todas as fontes. Erros: huggingface: jogo nao encontrado no catalogo | ia: content extract: contentExtract: no content/ dir in ISO | minerva: content extract: contentExtract: no content/ dir in ISO`, **sem** a lista "raiz da ISO: ..." que o T3 (`95748a1`) acrescentou ao erro.
- **Telemetria (sem `account_id`; atribuição por horário e texto, não provada):** `errors` 16420 (12/12 18:21 UTC), 16447 (12/12 21:40) e 16518 (13/12 14:00), `user_agent` **`pipeline` sem versão** — pela Evidência 2 deste doc, build anterior ao publicado em 13/10 (2.12.110) —, mensagem `... (Disc 1) (Install) (xbox360): ia: content extract: contentExtract: no content/ dir in ISO`. Os `pipeline` atuais mandam versão (16422: `v2.12.145`; 16426: `v2.12.149`).
- **Por que parece build antigo:** a cliente baixou o `xboxcompanion.exe` em 2026-10-11 **[138261]**, antes da 2.12.110; em 12-13 o app lhe pede para atualizar e ela diz que não consegue **[236503]**. O defeito de raiz (leitor XDVDFS, `0230c7d`) está corrigido na 2.12.110 (seção T1).
- **Classificação (regra da versão):** versão anterior ao fix → **evidência de cliente desatualizado; o doc fica em `aberto/`**. Se a cliente atualizar e o Disco 1 voltar a falhar, vira reincidência (reabrir não se aplica: o doc já está aberto) e a seção T3 passa a mostrar a raiz da ISO no erro.
- **O que o caso mostra para T2 (ainda `backlog`):** com o Disco 1 em erro, o Disco 2 `(Play)` ficou `Pronto` na fila (com o aviso anexado, que a cliente não leu como "não inicia"). É o cenário descrito na Causa raiz item 2.
- **Lado do agente (não é bug deste doc):** o agente mandou procurar um botão "atualizar catálogo" que o Companion não tem **[235288]**, **[235290]** e não pediu a versão do app nem mandou baixar o `.exe` novo (só em **[236504]**, 19 h depois). Registrado como caso candidato em `docs/modules/chatbot-whatsapp/casos-candidatos-pos-venda.md`.
- **Pendente:** versão real do app da cliente (print da tela "Sobre" ou do log de abertura), e se a atualização resolve o Disco 1.

## Análise da reincidência "GTA V não funciona" (2026-12-13)

Pedido do dono: clientes voltaram a reclamar que o GTA V não funciona. Varredura de 01/12 a 13/12 na telemetria (`errors`,
`user_agent LIKE 'pipeline%'`) e nas conversas (`Wpp_proccess`, `role='customer'`, texto com `gta`/`grand theft`), via `/diag/query`
(script `chamado.py` da skill `triagem-chamados`). **Conclusão: não é um bug só. São cinco caminhos diferentes, e nenhum é falha
de código da versão atual comprovada pela telemetria** (ver a correção de B logo abaixo da tabela).

### O que foi provado

1. **O erro "no content/ dir in ISO" do Disco 1 Redump vem só de builds antigos.** `SELECT id,time,user_agent ... WHERE time>='2026-11-01'
   AND user_agent LIKE 'pipeline%' AND message LIKE '%GTA%'...`: os 7 casos desde 20/11 (14386, 15055, 16098, 16174, 16420, 16447, 16518)
   têm `user_agent = 'pipeline'`, sem versão. `src/server/main.go` tem `const appVersion = "2.12.149"` e
   `infrastructure/telemetry/telemetry.go::buildReport` sempre escreve `pipeline v<versão>`, então um build atual não manda report sem
   versão. Builds antigos ainda reportam 0–5 vezes por dia (contra 2–34 dos versionados), no período de 20/11 a 13/12.
2. **O print do chamado #586 depois de "Atualizei e aconteceu a mesma coisa" não prova falha na versão nova.** A cliente escreveu às
   18:00 (236805) e mandou o print às 18:01 (236810). O Disco 1 tem 8,2 GB e leva cerca de 30 min para baixar (T1), então esse print é o
   erro antigo que ficou salvo na Fila. Também falta no print o `; raiz da ISO: ...` do T3. Nenhum erro de GTA com versão entrou depois
   das 14:00 de 13/12. O exe publicado é a 2.12.149: `version.json` → `2.12.149`, `xboxcompanion.exe` `Last-Modified 11/12 03:37 UTC`,
   589.598.116 B.
3. **Um par Redump funcionou hoje no app atual:** cliente `118232245641292@lid`, Disco 1 `Pronto` (237254) e Disco 2 em "Converting to
   GOD" (237365). O resultado no console ainda não foi confirmado.

### Os caminhos que levam a "GTA não funciona" hoje

| # | caminho | quem (lid / evidência) | dono | situação |
|---|---|---|---|---|
| A | **`GTA 5 (7.61).7z` (só o Disco 2) baixado pela planilha da área de membros** ("Jogos Xbox 360 (iso)" → listagem do dataset HF `luistiagos/xbx`). O jogo trava na tela de carregamento ou "sai direto" | `243349307031761` (233868/233887), `244237710917700` (223972), `...24@lid` (215411/215437) | dono — conteúdo | A API `rom/list?system=xbox360rgh` (1.914 itens em 13/12) **já não lista** essa entrada, nem OG ONLINE e PT-BR (o T4 do lado do dono foi feito). **O arquivo continua no dataset HF e na planilha**, e é por lá que esses clientes o encontram |
| B | **`Grand Theft Auto V + MOD Definitive Edition 1.5.1` sempre falha** com "release incompleta" (`default.xex` na raiz esconde o `Content/` ao lado) | telemetria 14241, 14906, 15094, 15109, 15137, 15560, 15581, 15602, 15625 (v2.12.134); chamado de `47352836567142` (217590) | código | bug [pipeline-xex-com-default-xex-na-raiz-do-arquivo-nao-ve-o-content-ao-lado](../pipeline-xex-com-default-xex-na-raiz-do-arquivo-nao-ve-o-content-ao-lado_2026-10-16T06-24/pipeline-xex-com-default-xex-na-raiz-do-arquivo-nao-ve-o-content-ao-lado_2026-10-16T06-24.md) **corrigido em `a108ebc`/`d9ebfc7`/`a0d1a09`/`ae9cf2f` (02–03/12), que já estão na 2.12.143 e na 2.12.149** (`git merge-base --is-ancestor`). Todos os erros listados são da v2.12.134. Na v2.12.139+ só aparece falta de espaço (15634, 16422), e isso já conta o Disco 1 como payload. Falta a medição de ponta a ponta e o boot |
| C | Cliente com **build antigo** (Disco 1 Redump "no content/ dir") | chamado #586 e os reports sem versão | suporte | corrigido em `0230c7d` (2.12.110). O agente deve pedir a versão e mandar reinstalar pelo `.exe` |
| D | **Espaço insuficiente** no PC (`C:\godsend-temp`, 14,4 GB do rar ZTM) ou no pendrive (7,69 GB do Disco 1) | 16248, 16252, 16269, 16206, 16422, 15683, 15686... | — | erro certo e claro. Não é bug |
| E | GTA V no **Xbox One/Series (Xenia UWP)**: Disco 1 com IA 401 e Disco 2 `Pronto`, e o jogo trava | `80136254836810` (227390, 228519) | outro produto | fora deste repo. O 401 foi corrigido em 2.12.145 (`7840c4a`) só no Companion |

Há também casos de **rar ZTM** que não fecham: `rardecode: bad file checksum` (16428, v2.12.143) e o travamento na extração
([pipeline-gta5-rar-ztm-trava-na-extracao-em-5450-mib-8-arquivos](../pipeline-gta5-rar-ztm-trava-na-extracao-em-5450-mib-8-arquivos_2026-11-14T03-46/pipeline-gta5-rar-ztm-trava-na-extracao-em-5450-mib-8-arquivos_2026-11-14T03-46.md),
ainda aberto). Um report isolado no período. Além disso, o catálogo do Companion mostra **quatro "GTA V"** ("Grand Theft Auto 5" com 2
Discos, "GTA 5", "Definitive", "DARK V25"), e os clientes perguntam qual é o certo (236497, 231661). Dois deles falham (B e o
conjunto com nome de hash do DARK).

**Correção da análise (mesma data, segunda passada):** a primeira versão desta seção dizia que B estava "sem correção". Estava
errado: o doc do bug B registra a correção de 02–03/12, e os quatro commits são ancestrais de `03e7f18` (2.12.143) e de `ecb0e05`
(2.12.149). O único defeito de código de GTA V que continua **sem nenhum commit** é o da DARK V25:
[pipeline-conjunto-de-instalacao-do-disco-1-conferido-pelo-nome-recusa](../pipeline-conjunto-de-instalacao-do-disco-1-conferido-pelo-nome-recusa_2026-10-16T06-24/pipeline-conjunto-de-instalacao-do-disco-1-conferido-pelo-nome-recusa_2026-10-16T06-24.md)
(os 4 PIRS com nome de hash são recusados porque o conjunto é conferido pelo nome do arquivo).

### Hipóteses descartadas nesta passada

- **A 2.12.149 regrediu o leitor XDVDFS:** descartada pela prova 1. Não há nenhum report versionado de "no content/ dir", e houve um par
  Redump `Pronto` hoje (prova 3).
- **O link de atualização serve um exe velho:** descartada pelo `version.json` e pelo `Last-Modified` (prova 2).
- **A entrada "GTA 5 7z" voltou para a API:** descartada. Ela não está na listagem de 13/12. O caminho A passa pela planilha e pelo HF.

### O que deve ser feito (por ordem de impacto)

1. **Dono, sem código:** tirar `GTA 5 (7.61).7z` do dataset HF `luistiagos/xbx` (ou renomear para "GTA 5 - SÓ DISCO 2 (NÃO USE)")
   e da planilha "Jogos Xbox 360 (iso)". Conferir também se a planilha não aponta para os zips OG ONLINE e PT-BR.
2. **Próxima sessão (passada ao dono em 13/12):** (a) medir a Definitive de ponta a ponta no código atual: é o passo que falta, descrito
   no fim do doc do bug B. **Não filtrar a Definitive**, porque a correção já está publicada. (b) Bug da DARK: T2b (gravar cada parte com o
   nome canônico `545408A70000000N`) não depende da medição no console. O nome canônico é o que o instalador retail grava, e serve
   tanto se o console aceitar nomes de hash quanto se não aceitar. Detalhes em "Passagem para a próxima sessão" no doc da DARK.
3. **Catálogo do Companion:** deixar um GTA V só (o par "Grand Theft Auto 5 / 2 Discos") ou rotular os outros. Precisa de decisão do
   dono.
4. **Agente/suporte:** diante de "GTA não abre" ou "trava no carregamento", perguntar de onde veio o arquivo (planilha × Companion) e a
   versão do app antes de qualquer outro passo.
5. T2 (Disco 2 entregue "Pronto" com o Disco 1 falhando depois) continua aberto, mas nesta passada nenhum cliente do Companion atual caiu
   nele. Na versão atual o Disco 2 sem o Disco 1 no destino falha alto (15684, 16208).

## Planejamento (pipeline 20261214-1244, 2026-12-14)

**Veredito:** corrigir — duas tasks `implementacao` para o que sobra de código deste bug (T2: o disco jogável entregue
"com aviso" continua "Pronto" quando a tarefa do Disco 1 termina sem gravar). T1, T3 e T4 já estão feitos (seções acima);
T5 (Alien Isolation) saiu como achado lateral.
**Complexidade:** alta — multidisco + `app.go::LogStatus`/lane de jobs (critério de `docs/bugs/aberto/README.md`).
**Severidade:** medio — só atinge um subconjunto (o disco jogável roda antes do Disco 1 e o Disco 1 termina mal); há
contorno (a tarefa do Disco 1 aparece em vermelho e pode ser repetida), mas a Fila diz "Pronto" para um jogo que não inicia.
**Fecha por:** `prova` — a Aceitação reproduz a Fila do chamado #586 nesta máquina. Sem `casador`: o defeito é silencioso
(não gera erro próprio na telemetria; o erro do Disco 1 já é reportado).
**Arquivos a alterar (reserva, por task no JSON):**
- `src/server/app/app.go` — vínculo "disco jogável → tarefa do Disco 1", assentado em `ReleaseGameJob`; `LogStatus` `Ready` com vínculo falho vira `Error`
- `src/server/services/pipeline/companion_content.go` — `requireInstallContent` registra/esquece o vínculo
- `src/server/services/pipeline/install_content_test.go`, `src/server/app/install_disc_wait_test.go` (novo) — testes
- `AGENTS.md` — invariante do `IncompleteRelease`/`pendingInstallDiscJob` (doc-sync)
- `src/server/interfaces/http/handlers.go` (`handleQueueRemove`) + `src/server/interfaces/http/queue_remove_install_disc_test.go` (novo) — 2ª task

### Causa raiz (símbolos abertos nesta sessão)

- `services/pipeline/companion_content.go::requireInstallContent` (L387-431) — conjunto no job ou no destino → apaga
  `IncompleteRelease` e entrega; senão, com `pendingInstallDiscJob` achando a tarefa do Disco 1 em `Queued`/`Processing`/
  `Pending FTP`, grava o aviso "ainda sera gravado pela tarefa %q" em `IncompleteRelease` e **entrega** (retorna `nil`);
  destino lido e incompleto → erro `release incompleta`. Não guarda nada que ligue o disco jogável à tarefa citada.
- `::pendingInstallDiscJob` (L570-597) — varre `JobQueue` pelo mesmo `ReleaseTitle` e número do disco; ignora suprimidos;
  só casa `Queued`/`Processing`/`Pending FTP`.
- `app/app.go::LogStatus` (L154-183) — `Error` → loga `[JOB ERROR]` e traduz com `FormatErrorForUser`; `Ready` → anexa o
  texto de `IncompleteRelease`; grava em `JobQueue` e `persistJobState`. **Nenhuma** transição de um jogo reavalia outro.
- `app/queue_store.go::persistJobState` (L169-193) — `Ready` apaga o registro durável; depois disso um `Error` do mesmo
  jogo não é persistido (`loadQueueJobLocked` falha). A troca de `Ready` para `Error` fica só em memória: não ressuscita o job.
- `app/app.go::AcquireGameJob`/`ReleaseGameJob` (L299-318) — um `sync.Mutex` serializa os jobs pesados; a ordem entre
  jobs que esperam não é garantida (dois goroutines: o `/trigger` de cada disco e o `enqueueCompanions`). `ReleaseGameJob`
  roda em `defer` depois do pipeline inteiro (`handlers.go:604`, `:833`, `queue_resume.go:88`) — é o fim real do job.
  Job cancelado ainda `Queued`: `AcquireGameJob` devolve `false` e o launcher retorna **antes** do `defer ReleaseGameJob`.
- `services/pipeline/digital.go::processContentInstallFromISO` (L77) e `pipeline.go`/`minerva.go` — `LogStatus(.., "Error")`
  **no meio** da cadeia de fallback (IA falha, `ProcessGameWithFallback` tenta o minerva). Por isso a reavaliação não pode
  ser em `LogStatus` a cada `Error`.
- `app/user_error.go::FormatErrorForUser` (ramo 1, `installDiscNumberRE` = `do Disco (\d+) em Content/`) — texto bruto com
  `release incompleta` vira "Esta versão do jogo só funciona com o conteúdo de instalação do Disco N … Baixe também o Disco
  N … e tente novamente". A mensagem nova reaproveita esse ramo; `user_error.go` e o renderer não mudam.
- `interfaces/http/handlers.go::handleQueueRemove` (L1070-1120) — cancela, apaga de `JobQueue`/fila durável/
  `IncompleteRelease` e suprime o jogo; não olha os discos que esperavam por ele.

### Provas (comando literal → resultado)

- `grep -rn "IncompleteRelease\|pendingInstallDiscJob" src/server --include=*.go` → gravado só em `companion_content.go:89,429`
  e `handlers.go:894,896`; lido só em `app.go:169` (anexo do `Ready`). Nada relê o aviso depois da entrega.
- `grep -n 'LogStatus(gameName, "Error"' src/server/services/pipeline/*.go` → 30+ pontos, inclusive `digital.go:77` dentro
  de provedor da cadeia de fallback (erro intermediário confirmado pelos erros 10005/10008: "ia: … | minerva: …").
- `grep -rn "ReleaseGameJob(\|AcquireGameJob(" src/server` → 3 launchers, todos `defer ReleaseGameJob` após o `Acquire`.
- Chamado #586 (seção acima): Disco 2 `Pronto` com o aviso "ainda sera gravado pela tarefa …" e Disco 1 em erro — o estado
  que a correção elimina.

### Hipóteses descartadas (e por quê)

- **Reavaliar em `LogStatus` a cada `Error` da tarefa do Disco 1:** descartada — `Error` sai no meio do fallback
  (`digital.go:77`); o disco jogável viraria erro e o minerva ainda poderia gravar o Disco 1.
- **Forçar a ordem "instalador primeiro" na fila:** descartada — o lane é um `sync.Mutex` sem fila ordenada; mudar a ordem
  mexe no agendamento de todos os jogos e ainda não cobre o Disco 1 que falha depois (espaço, rede, remoção).
- **Estado novo na Fila (ex.: "Incompleto"):** descartada — exige renderer + IPC; `Error` com o texto de release incompleta
  já existe, já tem tradução para leigo e já é o que o Disco 2 recebe quando roda depois do Disco 1 falhar.
- **Telemetria nova para a troca:** desnecessária — a falha do Disco 1 já sai como report com o nome do jogo.
- **Alien Isolation como variante irmã (T5):** não é previsível — o Alien não está em `mandatoryInstallDiscs` e o conserto
  depende de medir o conjunto de pacotes do Disco 1 (download com login). Virou achado lateral:
  `docs/bugs/aberto/pipeline-alien-isolation-disco-2-sem-conteudo-do-disco-1-pede-disco_2026-12-14T13-00/`.

### Tarefas

- [ ] `fila-disco-jogavel-vira-erro-se-o-disco-1-falha` (implementacao) — `app.go` (vínculo + assentar em `ReleaseGameJob`
  + `LogStatus` `Ready` com vínculo falho) e `companion_content.go::requireInstallContent` (registra/esquece) — teste novo em
  `install_content_test.go`/`app/install_disc_wait_test.go`: Disco 2 `Ready` com o Disco 1 `Queued`, Disco 1 termina `Error`
  → Disco 2 `Error`; erro intermediário seguido de `Ready` não vira; falha contra o código atual.
- [ ] `fila-remover-disco-1-reavalia-o-disco-jogavel` (implementacao, depende da anterior) — `handlers.go::handleQueueRemove`
  assenta o vínculo do jogo removido — teste novo `queue_remove_install_disc_test.go`.

Limitação aceita: depois de reiniciar o app o vínculo se perde (o `Ready` do disco jogável não é durável).

### Plano de teste

- **Offline (sem slot):** `go test -count=1 ./app ./services/pipeline ./interfaces/http` em `src/server` com os casos novos;
  `TestPlayableDiscDefersToAQueuedInstallDisc` e os vizinhos de `install_content_test.go` seguem verdes.
- **T2 reprodução como o usuário:** o roteiro E2E (gravado pelo motor como `## Roteiro E2E`). A ordem "Disco 2 antes do
  Disco 1" não é controlável pela tela de Busca (ela enfileira os dois discos do grupo e a ordem do lane é corrida), então só
  o enfileiramento do Disco 2 sozinho vai pela rota `/register` + `/trigger` do backend da lane (o mesmo que
  `browse:queue-game` chama, como o T1 fez); o resto — Fila, remover, mensagens — pela UI.
- **Controle positivo:** na base (`deploy --at-base`), o mesmo caminho termina com o Disco 2 `Pronto — ATENCAO: o conteudo de
  instalacao do Disco 1 ainda sera gravado pela tarefa …` e o Disco 1 vermelho (ou removido), como no print do chamado #586.
- **T3 regressão direcionada:** par na ordem boa (Disco 1 antes) termina com os dois `Pronto` e sem aviso; Disco 2 depois do
  Disco 1 falhar continua `release incompleta` (já é assim); "limpar tudo" na Fila não ressuscita nenhum job; `go test
  -count=1 ./...` em `src/server` e `npm --prefix src/electron-app run test:safety` sem falha nova.

### Sessões seguintes

- dev `fila-disco-jogavel-vira-erro-se-o-disco-1-falha`: effort high, ultrathink sim — estado compartilhado (`sync.Map`,
  lane de jobs) num ponto por onde passam todas as transições; o caminho de erro intermediário é sutil.
- dev `fila-remover-disco-1-reavalia-o-disco-jogavel`: effort medium, ultrathink não — chamada nova num handler com o
  método da task anterior; cuidado só com o "limpar tudo".
- Aceitação (lote): ~1 h de download do IA (Disco 2 ≈ 7,4 GB; Disco 1 ≈ 8,2 GB), com o pendrive de teste.

## Roteiro E2E

**Item:** o disco jogavel do GTA V (Redump `(Disc 2) (Play)`) entregue "Pronto" com o aviso "o conteudo de instalacao do Disco 1 ainda sera gravado pela tarefa ..." passa a `Erro` quando a tarefa do Disco 1 termina sem gravar (falha ou e removida da Fila). Chamado #586.

**Preparo (as duas rodadas, base e lane):** app em modo dev (`npm start`) no slot; copiar `%APPDATA%\xbox-360-companion-electron\config.json` para a evidencia e devolver no fim; login do Internet Archive automatico (conta compartilhada) ativo; espaco livre no PC para ~16 GB de scratch. Nomes exatos do catalogo: `Grand Theft Auto V (World) (En,Fr,De,Es,It,Pt,Zh,Ko,Pl,Ru) (Disc 1) (Install)` e `... (Disc 2) (Play)`.

**Por que o Disco 2 e enfileirado pela rota:** a tela de Busca enfileira os dois discos do grupo e a ordem de execucao no lane e corrida (no T1 de 15/10 o Disco 1 rodou primeiro). Para o Disco 2 rodar antes, enfileirar SO o Disco 2 com as mesmas chamadas do `browse:queue-game`: `GET /register?game=<Disco 2>&ip=&drive=Hdd1:&platform=xbox360&mode=local&install_type=god&local_root=<destino>` e `GET /trigger?game=<Disco 2>&platform=xbox360&install_type=god&priority=huggingface,ia,minerva` no backend da lane (porta `serverPort`). O `/trigger` auto-enfileira o Disco 1 (`TRIGGER MULTI-DISC: Auto-enqueuing companion disc`), que fica `Na fila` atras do Disco 2. Todo o resto e pela UI (tela Fila).

**Caminho A (principal, pendrive de teste `USB DISK 2.0` serial `247700023090`, lock em `C:\projects\.pendrive-teste-247700023090.lock`):**
1. Confirmar o disco pelo serial; esvaziar o pendrive (descartavel), deixando ~14,4 GB livres. Destino = raiz do pendrive.
2. Enfileirar o Disco 2 como acima. Na Fila: Disco 2 `Processando`, Disco 1 `Na fila`.
3. Esperar o Disco 2 (~30 min de IA). Sinal intermediario (igual na base e na lane): Disco 2 `Pronto` com "ATENCAO: o conteudo de instalacao do Disco 1 ainda sera gravado pela tarefa ..."; no console do backend `MULTI-DISC [... (Disc 2) (Play)]: ATENCAO ...`.
4. O Disco 1 roda e falha por falta de espaco (GOD do Disco 2 = 7,89 GB gravados; o conjunto do Disco 1 = 7,69 GB; sobram ~6,5 GB). Disco 1 em vermelho com a mensagem de espaco.
5. **Sinal do sintoma (base, controle positivo):** o Disco 2 continua `Pronto` com o aviso "ainda sera gravado pela tarefa ...", com a tarefa citada vermelha — a Fila do chamado #586.
6. **Lane (correcao):** assim que o Disco 1 termina em erro, o Disco 2 deixa de ser `Pronto` e fica `Erro` com "Esta versao do jogo so funciona com o conteudo de instalacao do Disco 1 ... Baixe tambem o Disco 1 deste jogo ...". No console do backend: `[JOB ERROR] ... (Disc 2) (Play): release incompleta: ... do Disco 1 em Content/0000000000000000/545408A7/00000002 ...`. Print da Fila (PrintWindow/`page.screenshot`).

**Caminho B (sem o pendrive, ou complemento barato):** destino = pasta local vazia (botao de pasta no computador). Passos 2-3 iguais. Com o Disco 1 `Processando` (baixando) ou ainda `Na fila`, remover a tarefa do Disco 1 na Fila (botao de remover). Base: o Disco 2 continua `Pronto` com o aviso que cita uma tarefa que nem existe mais. Lane: o Disco 2 vira `Erro` com a mesma mensagem do passo 6. Sem pendrive, o Caminho A vai para "falta para close" no `## Status`.

**Regressao direcionada (T3):**
- `go test -count=1 ./...` em `src/server` e `npm --prefix src/electron-app run test:safety` na lane: sem falha nova.
- Testes novos das duas tasks (`install_content_test.go`, `app/install_disc_wait_test.go`, `interfaces/http/queue_remove_install_disc_test.go`) verdes.
- Ordem boa coberta pelos testes de unidade (Disco 1 `Ready` antes/depois -> Disco 2 continua `Pronto`; erro intermediario de provedor seguido de sucesso nao vira o Disco 2). Se sobrar tempo no slot: par enfileirado pela Busca numa pasta local, Disco 1 primeiro -> os dois `Pronto`, sem aviso.
- Fila: "limpar tudo" com o Disco 2 `Pronto` e o Disco 1 `Na fila` -> Fila vazia, nada volta depois de alguns segundos nem ao reabrir o app.

**Falta para close (fora desta maquina):** boot no console (nao ha console de teste).

## Concluída pela prova em 2026-12-16

- `fecha_por: prova`: a Aceitação passou na máquina (`evidencias/aceitacao.md`) e a versão 2.12.151 (tag `publicado/2.12.151`) contém todas as tasks; conclui ao entrar no ar, sem esperar telemetria.
- Sem `casador`: nada a reabre sozinha; um erro novo vira bug novo na triagem.
