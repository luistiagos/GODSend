---
fecha_por: dono
---
# Bug: Far Cry 4 (release ZTM USA, baixada pela área de membros) abre, fica em tela preta e volta para a Aurora com "impossível ler o jogo" no pendrive de um Xbox 360 LT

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
