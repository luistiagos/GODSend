---
fecha_por: dono
movido_por: Luis Tiago - 2026-12-16 - "sobre estes bloqueados vamos colocar como corrigido, pois todas dependem de testes do cliente"
---
# Bug: Far Cry 4 (release ZTM USA, baixada pela área de membros) abre, fica em tela preta e volta para a Aurora com "impossível ler o jogo" no pendrive de um Xbox 360 LT

> **2026-12-16 — em `no-ar/` por decisão do dono** (problema #71 marcado como `corrigido`; só o cliente consegue testar). Nenhuma mudança de código foi feita para este bug, e a causa não está provada. Reabrir se os arquivos estiverem com o tamanho certo e o jogo ainda fechar.

- **Detectado em:** 2026-12-15 12:30 (chamado #605 do painel, sessão `168956245577937@lid`)
- **Problema:** #71
- **Origem:** conversa de suporte + catálogo público (`/api/rom/list?system=xbox360rgh&source_id=1`) + leitura de
  `src/server/models/compat.go::UnsupportedMultiDiscReason`
- **Classe:** falha funcional / possível conteudo-acervo (causa não provada)
- **Severidade:** P2 provisória (matriz de `docs/agents/skills/bug-triage.md`): um título do catálogo não roda; outros
  jogos do mesmo pendrive rodam; o cliente desistiu do jogo (`[240909]` *"Vamos pular essa do farcry"*).
- **Complexidade:** média: primeiro medir o conteúdo do `.rar` (HTTP Range) e o `crashlog.txt` do pendrive
- **Reincidência:** primeira vez para Far Cry 4. Parente de
  [[badavatar-fatal-crash-intercepted-em-jogos-pesados-hd-externo_2026-11-17T22-26]] (em `bloqueado/`: jogo pesado que
  fecha no BadAvatar, bloqueado à espera de um `crashlog.txt`). Aqui o dispositivo é **pendrive** e a mensagem é outra.

## Sintoma, na ordem que o cliente viveu (UTC)

Console Xbox 360 bloqueado/LT, BadAvatar + Aurora pelo pacote `badavatar-1.3.zip` preparado **só pelo celular** (sem
PC, sem Companion). Jogos levam-se ao pendrive pelo cabo OTG (fluxo `lt-celular-otg`).

1. `[240563]` 2026-12-15 02:06: *"O farcry 4 tbm não funciona"*.
2. `[240583]` 02:11: *"Não, uma outra mensagem, mas não dá pra ler, aparece muito rápido e fecha o jogo"* (não é o
   "fatal crash intercepted" que o mesmo cliente viu no GTA V).
3. `[240585]` 02:12: *"Abre a tela, mas antes de carregar ele fecha"*.
4. `[240892]` 08:32: *"O jogo abre, e do nada fica tela preta e reinicia a aurora"*. Mandou vídeo (`[240889]`), que o
   bot não leu.
5. `[240894]`/`[240895]`: o agente achou que havia `.rar` sem extrair; o cliente extraiu de novo e `[240900]` *"Ainda
   fecha sozinho"*.
6. `[240903]` 08:59: *"Diz algo sobre limpar o disco"*; `[240905]`: *"Diz impossível ler o jogo quando fecha"*.
7. `[240919]` e `[240922]` (prints): pasta `Far.Cry.4.USA.X360-...` com `installation1`, `media`, `Output`,
   `UplayBrowser`, `UplayMedia`, `worlds`, `AvatarAssetPack`, `default.xex`, `game.xex`, `nxeart`, `sound*.dat/.fat`
   (EN, BR, FR, MX, ES), `SPLASH_720.PNG`, `UplayBrowser.dat/.xex`, `UplayMedia.dat`.

## Evidência

- `Wpp_proccess`, sessão `168956245577937@lid`: `[240563]`, `[240583]`, `[240585]`, `[240889]`, `[240892]`,
  `[240900]`, `[240903]`, `[240905]`, `[240919]`, `[240922]`.
- Telemetria da conta 3545: nenhum erro (o cliente nunca usou o Companion; o crash é no console).
- Catálogo público em 2026-12-15 (1.914 itens), entradas de Far Cry 4:

  | `path` | tamanho | origem |
  |---|---|---|
  | `Far Cry 4.rar` | 6,16 GiB | archive.org `mx360gcpt2-x360-ztm/Far.Cry.4.USA.X360-ZTM.rar` |
  | `Far Cry 4 7z` | 6272,18 MB | HF `luistiagos/xbx/Far Cry 4 (6.65).7z` |
  | `Far Cry 4 PT BR ( XBOX 360 RGH ).zip` | 12,60 GiB | HF `luisluis123/xboxrghgames` |

  O nome da pasta do print (`Far.Cry.4.USA.X360-...`) casa com a ZTM de 6,16 GiB. A entrada PT-BR tem o **dobro** do
  tamanho.

## Hipóteses — nenhuma verificada

1. **H1 — release de um disco só, faltando o `installation2`.** A pasta tem `installation1` e nenhum `installation2`.
   O Companion já recusa o mesmo padrão no Watch Dogs (`compat.go::UnsupportedMultiDiscReason`: *"Watch Dogs requer
   combinar os arquivos installation1/installation2 dos dois discos"*). A entrada PT-BR, com o dobro do tamanho, pode
   ser a que traz os dois discos. Não está provado que o Far Cry 4 de Xbox 360 tenha dois discos: medir listando o
   `.rar` da ZTM e o `.zip` PT-BR por HTTP Range (ver a memória "IA ZTM exige login; RAR por Range").
   "Impossível ler o jogo / limpe o disco" parece a mensagem de disco ilegível do console, que seria coerente com um
   dado de disco ausente (H1); o texto exato não foi visto (o cliente leu de relance; o vídeo não foi lido).
2. **H2 — arquivo acima de 4 GB truncado na cópia para o pendrive FAT32 pelo celular.** O pendrive do BadAvatar é FAT32;
   um arquivo maior que 4 GB não cabe. Medir pelo tamanho dos arquivos de `worlds/` e `installation1/` no `.rar`.
3. **H3 — o mesmo crash de console do doc irmão em `bloqueado/`.** Só o `crashlog.txt` da raiz do pendrive prova; o
   `launch.ini` do pacote grava `Dumpfile = Usb:\crashlog.txt`.

## Escopo — o que NÃO é este bug

- O GTA V do mesmo chamado: a causa provável é outra (os pacotes do Disco 1 ficaram dentro de `Disc2/` na pasta do jogo,
  e não em `Content/`). A evidência foi anexada a
  [[badavatar-fatal-crash-intercepted-em-jogos-pesados-hd-externo_2026-11-17T22-26]] e, do lado do agente, ao doc do DSG
  `docs/modules/chatbot-whatsapp/areas/prompt-kb/bugs/2026-11-22-agente-xbox360-manda-disco-1-do-gta-v-para-a-pasta-games-na-copia-manual.md`.
- Arquivo compactado sem extrair: descartado. O print `[240919]` mostra a pasta extraída, com `default.xex`.

## Tarefas propostas / Próximos passos

1. **Suporte (cliente do #605):** pedir o `crashlog.txt` da raiz do pendrive (pelo ZArchiver) e um print da mensagem
   (ou do vídeo) ao fechar o Far Cry 4. O mesmo arquivo serve ao doc irmão em `bloqueado/`.
2. Listar por HTTP Range o `Far.Cry.4.USA.X360-ZTM.rar` e o `.zip` PT-BR: existe `installation2`? Algum arquivo passa
   de 4 GB? Isso decide entre H1 e H2.
3. Se H1: tirar a entrada incompleta do catálogo (ação do dono no romsrepository) e acrescentar o título à barreira de
   multidisco do Companion (`compat.go`), como o Watch Dogs.

## Planejamento (pipeline 20261215-1901, 2026-12-15)

**Veredito:** bloqueado — zero tasks. O pacote que o cliente baixou está íntegro e é de um disco só (H1 e H2
derrubadas pela medição abaixo), e o Companion não participa do caminho: o cliente preparou o pendrive e copiou o jogo
só pelo celular. O que sobra é um crash no console, que só o `crashlog.txt` do pendrive, o vídeo ou a conferência dos
arquivos copiados resolvem.
**Complexidade:** média (mantida): a causa ainda não está provada; o próximo passo é coleta no cliente, não código.
**Severidade:** medio — um título não roda num único cliente; os outros jogos do mesmo pendrive rodam e o cliente
desistiu do jogo (`[240909]`).
**Arquivos a alterar (reserva da onda):** nenhum.

### Causa raiz (símbolos abertos)

Não determinada. O que se provou:

- `src/server/models/compat.go::UnsupportedMultiDiscReason`: só recusa um disco 2+ de Watch Dogs (`IsSecondaryDisc` +
  nome). Chamado em `src/server/interfaces/http/handlers.go:498` e `:561`, na fila do **Companion**. Não cobre o caso:
  o cliente nunca usou o Companion (conta 3545 sem telemetria), e o Far Cry 4 não tem segundo disco (abaixo).
- Catálogo do Companion (`cache/*.json` da árvore principal, `grep -i "far cry 4"`): as entradas Redump são
  `Far Cry 4 (USA)`, `(USA) (En,Fr,Es,Pt)`, `(Europe) (...)`, `(Russia)`: **nenhuma tem `(Disc N)`**. O jogo é de um
  disco; o `installation1/` é uma pasta do próprio disco, não metade de um par como no Watch Dogs.

### Provas (comando literal -> resultado)

1. `.zip` PT-BR (HF, público), lido por HTTP Range com `zipfile` sobre um arquivo remoto (5 requisições):
   `https://huggingface.co/datasets/luisluis123/xboxrghgames/resolve/main/Far%20Cry%204%20PT%20BR%20(%20XBOX%20360%20RGH%20).zip`
   -> 13.533.707.565 bytes, 118 entradas: a pasta XEX completa (raiz 3,17 GB + `installation1/` 3,81 GB + `worlds/`
   0,17 GB) **mais** um GOD do mesmo jogo em `Content/0000000000000000/555308CA/00007000/9E2C4FA4...` (44 partes de
   170 MB, 7,33 GB). Por isso o tamanho é o dobro do da ZTM; não traz disco a mais. Maior arquivo:
   `installation1/worlds/fcc_main/fcc_main.dat`, 2.233.553.801 bytes.
2. `.rar` ZTM (o que o cliente baixou: os idiomas BR/MX dos prints `[240919]`/`[240922]` só existem nele), com o login
   do app (`app/ia_auth.go::loginArchiveWithSharedCredentials`: credencial de `emuladores.pythonanywhere.com/api/credentials`,
   POST em `archive.org/account/login`) e os cabeçalhos RAR4 lidos por Range (73 requisições):
   `https://archive.org/download/mx360gcpt2-x360-ztm/Far.Cry.4.USA.X360-ZTM.rar`
   -> 6.611.527.392 bytes (bate com `/metadata/mx360gcpt2-x360-ztm`, md5 `2ac4252d43ec67c5115d14d5f31dd004`), RAR4, 69
   entradas, 7.141.279.975 bytes descompactados. Tem `installation1\` e **nenhum `installation2`**; maior arquivo o
   mesmo `fcc_main.dat` de 2.233.553.801 bytes. `default.xex` (1.163.264), `game.xex` (13.701.120) e todos os
   arquivos de `installation1\` têm o mesmo tamanho, byte a byte, nas duas releases.
3. Arquivos de referência para conferir a cópia do cliente (tamanho exato no RAR):
   `installation1\worlds\fcc_main\fcc_main.dat` 2.233.553.801; `sound.dat` 1.531.007.620;
   `installation1\worlds\multicommon\multicommon.dat` 1.244.757.936; `sound_brazilian.dat` 314.855.732;
   `default.xex` 1.163.264; `game.xex` 13.701.120.
4. A pasta `Output` do print do cliente **não** existe no RAR (nem no `.zip`): foi criada depois da extração (pelo jogo,
   pelo descompactador ou pelo cliente). Não decide nada sozinha.

### Hipóteses descartadas (e por quê)

- **H1 (release de um disco só, falta `installation2`)**: Far Cry 4 de Xbox 360 é de um disco (nenhuma entrada Redump
  com `(Disc N)`), e as duas releases independentes trazem só `installation1` com os mesmos tamanhos. Não há o que pôr
  na barreira de multidisco do `compat.go`, nem entrada incompleta a tirar do catálogo.
- **H2 (arquivo acima de 4 GB truncado no FAT32)**: o maior arquivo tem 2,08 GiB; tudo cabe em FAT32.
- **Entrada do catálogo corrompida/incompleta**: o tamanho do RAR bate com o metadata do IA e a lista interna é
  coerente com a outra release. (O CRC do conteúdo não foi conferido: exigiria baixar 6,6 GB e não mudaria o veredito,
  porque o que roda no console é a cópia do cliente, feita pelo celular.)

### Hipóteses que ficam (nenhuma verificável nesta máquina)

- **H3 — crash do jogo no console sob BadAvatar** (o mesmo mecanismo do doc irmão
  [[badavatar-fatal-crash-intercepted-em-jogos-pesados-hd-externo_2026-11-17T22-26]]): só o `crashlog.txt` prova.
- **H4 — cópia incompleta ou corrompida no pendrive.** A extração de um RAR de 6,6 GB pelo ZArchiver direto para um
  pendrive no OTG, e a cópia de arquivos de 1-2 GB pelo celular, são o ponto frágil do caminho; "Impossível ler o jogo /
  limpe o disco" é a mensagem que o console dá quando uma leitura de arquivo do jogo falha, coerente com um arquivo
  truncado. Prova: comparar no ZArchiver (Propriedades) o tamanho dos arquivos da Prova 3.

### Tarefas

Nenhuma (destino `bloqueado`). **O que destrava** (ação do suporte com o cliente do chamado #605, não do pipeline):

1. o `crashlog.txt` da raiz do pendrive (serve também ao doc irmão);
2. o tamanho, no ZArchiver, dos 6 arquivos da Prova 3 dentro da pasta `Far.Cry.4.USA.X360-ZTM` do pendrive: um
   tamanho diferente prova H4 (a correção é extrair de novo no PC ou copiar de novo, e a ação é do guia/agente do
   suporte, `digitalstoregamesproject`);
3. o vídeo `[240889]` ou um print da mensagem exata ao fechar.

Com os tamanhos certos e um `crashlog.txt` de exceção dentro do jogo, o caso se junta ao doc irmão (H3).

### Plano de teste

- **Offline (sem slot):** feito acima (listas por HTTP Range). Nada mais a provar aqui.
- **T2 reprodução como o usuário:** impossível nesta máquina: o caminho do cliente é celular + OTG + console LT com
  BadAvatar, sem o Companion; não há console de teste (manual, seção Teste).
- **Controle positivo:** não há (sem código a mudar).
- **T3 regressão direcionada:** não se aplica.

### Sessões seguintes

- dev: nenhuma (zero tasks).
- teste: nenhuma.

## Evidência adicional — 2026-12-16 (chamado #611): o texto exato da caixa de erro

O vídeo `[240889]` foi aberto quadro a quadro. Aos ~5 s, depois da tela "Carregando...", o console mostra por menos de 1 s:

> **Erro no Jogo** — Impossível ler o disco. 1. Limpe o disco com um pano macio 2. Reinicie o console.
> Para obter mais ajuda, visite www.xbox.com/support

É a caixa do próprio console para falha de leitura dos arquivos do jogo, não o "Fatal Crash Intercepted" do DashLaunch.
Isso enfraquece a H3 e é coerente com H1 (dado que falta na release) e com H2/cópia ruim (arquivo truncado no pendrive).
Não separa as duas: falta comparar os tamanhos no pendrive com os do `.rar` da ZTM. O doc fica em `no-ar/`: o critério de
reabertura (arquivos com o tamanho certo e o jogo ainda fechando) não foi cumprido.
