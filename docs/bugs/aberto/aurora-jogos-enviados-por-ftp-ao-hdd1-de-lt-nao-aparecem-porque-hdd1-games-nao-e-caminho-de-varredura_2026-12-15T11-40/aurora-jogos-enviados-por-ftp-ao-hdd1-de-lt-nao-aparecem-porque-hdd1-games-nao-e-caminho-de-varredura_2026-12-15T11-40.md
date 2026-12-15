---
fecha_por: dono
---
# Bug: no Xbox 360 LT com BadAvatar, o jogo enviado por FTP vai para `Hdd1\Games`, mas a Aurora do pendrive só varre os caminhos do USB, e o jogo "Pronto" não aparece

- **Detectado em:** 2026-12-15 11:40 (chamado #607 do painel, sessão `108551741648896@lid`)
- **Problema:** #70
- **Origem:** conversa de suporte + leitura de `src/server/infrastructure/ftp/client.go` (destino GOD/XEX do FTP) e
  `src/electron-app/infrastructure/readyToPlayConfiguration.ts::READY_TO_PLAY_PATHS` / `ensureScanPath`
- **Classe:** falha funcional (o jogo transferido com sucesso não fica jogável sem configuração manual)
- **Severidade:** P2 provisório (matriz de `docs/agents/skills/bug-triage.md`): o caminho documentado no guia
  `?fluxo=lt-ftp` termina em "Pronto" sem jogo na tela. O cliente só viu o primeiro jogo depois de **55 min** e de
  instruções manuais de Manage Paths. Dois dias depois, ainda sem os outros jogos na lista, ele abriu o chamado.
- **Complexidade:** baixa/média: cadastrar `Hdd1\Games` como caminho de varredura (depth 3) no fim do envio por FTP,
  ou no `XboxCompanionReady.lua` quando houver `Hdd1`. É preciso decidir onde, porque no LT o `settings.db` vive
  no pendrive.
- **Reincidência:** primeira vez registrada. Perto de
  [[aurora-jogos-novos-nao-aparecem-autoscan-desmarcado-e-fila-trava_2026-11-20T02-25]] (`no-ar`), mas lá os jogos
  estavam em `Usb0\games`, que já é caminho cadastrado, e a causa era o AutoScan/profundidade. Aqui o caminho
  nem existe.

## Sintoma, na ordem que o cliente viveu

Horários em UTC (cliente em UTC-3). Xbox 360 Slim **travado (LT)**, dashboard 17559, BadAvatar num pendrive de
3,7 GB preparado pelo Companion em 2026-12-13 (`[236508]` "Pronto! O pendrive está preparado"). Como o pendrive era
pequeno, o agente levou o cliente ao envio por rede para o HD interno (fluxo `lt-ftp` do guia, `[236690]`).

1. **13/12 17:02–17:56:** FTP ligado na Aurora (`[236645]`), IP `192.168.1.94` (`[236684]`), Companion enviando para
   o HD (`[236769]`). O primeiro jogo ficou **Pronto** (`[236774]`, print da fila `[236796]`).
2. **18:13–18:38:** na Aurora, só os itens do pendrive (Street Fighter II' HF, XEX-MENU, NO COVER, `[236861]`).
   O cliente: *"Ah eu quero ver o jogo que eu baixei que eu mandei para cá para o Xbox ... Battlefield o Forza
   futebol tudo que eu mandei para cá cadê"* (`[236952]`), *"Meu amigo eu sei cadê os jogos que eu mandei para cá
   meu amigo cadê"* (`[236964]`).
3. **18:43:** o agente mandou adicionar `Hdd1\Games` no Manage Paths (`[236967]`, `[236968]`). **18:51:** o Forza
   apareceu (`[236973]`). Foi o primeiro jogo enviado a aparecer, 55 min depois do "Pronto".
4. **18:53–20:02:** os 4 envios estavam concluídos no Companion (`[236988]`). O Manage Paths mostrava
   `Usb0\games`, `Usb0\Content\0000000000000000` e os dois caminhos adicionados à mão, `Hdd1\Games` e
   `Hdd1\Games\Brazukas Prem` (`[237013]`). A pasta `Hdd1\Games` tinha `Battlefield 4 (6.30) - 454109BA`,
   `Brazukas Premium 2026 Atualizad - 4B4E084C`, `Forza.Horizon.2.Presents.Fast.& - 4D530AB5` e
   `Skate 3 (5.41) - 454108E6` (`[237244]`). Mesmo assim, só o Forza listava (`[237017]`, `[237235]` "1 de 7").
   Durante esse tempo, a Aurora recarregou fazendo *"Fazendo backup Karaoke Title Update..."* (`[237212]`).
5. **20:07:** ao abrir o Forza, *"Não abriu pede para insia"* (`[237255]`), presumivelmente "inserir disco". O
   agente pediu o texto exato (`[237258]`) e o cliente não mandou. Não está provado (ver Escopo).
6. **15/12 12:33–13:14:** o cliente diz que refez o pendrive no PC (`[241232]`). A Aurora mostra *"Nenhum título
   encontrado / 0 de 0 / Inativo"* (`[241225]`, `[241290]`, `[241307]`), sem nem os itens do USB. `Hdd1\Games`
   agora tem 7 jogos (`[241302]`: ACE COMBAT 6, Battlefield 4, Blur, Brazukas, EA FC 26, FIFA 17, Forza). O
   agente repetiu Manage Paths/Scan Now ~7 vezes e escalou (`[241334]`). O cliente: *"Eu acho que o Aurora tá com
   defeito"* (`[241316]`).

## Evidência

- `Wpp_proccess` do chamado #607: `[236690]`, `[236769]`–`[236796]`, `[236952]`–`[236973]`, `[236988]`,
  `[237013]`, `[237017]`, `[237133]`, `[237212]`, `[237235]`, `[237244]`, `[237255]`, `[241225]`, `[241232]`,
  `[241240]`, `[241256]`, `[241290]`, `[241302]`, `[241307]`, `[241316]`.
- **Destino do FTP**: `src/server/infrastructure/ftp/client.go`, GOD
  (`base := fmt.Sprintf("/%s/%s/%s - %s", drive, godSubPath, folderID, titleID)`, com `godSubPath := "Games"`), e
  XEX (`xexSubPath := "Games"`). O destino padrão é o `Hdd1:` (guia dos agentes, `xbox360_companion.md`: "o destino
  fica **Console (FTP): Hdd1:**"). O comentário do código diz *"lands in the single folder Aurora scans by
  default"*. **A Aurora não varre essa pasta por padrão.**
- **Caminhos que o preparo cadastra**: `readyToPlayConfiguration.ts::READY_TO_PLAY_PATHS` =
  `{ "\games", depth 3 }` e `{ "\Content\0000000000000000", depth 2 }`, relativos ao `driveRoot(mountPoint)` da
  mídia onde roda o `XboxCompanionReady.lua`, ou seja, o **USB** do BadAvatar (`Usb0`). Nenhum `Hdd1`.
- **Ninguém mais grava `scanpaths`**: `grep -rniE "scanpaths|insert into scan|Sql\.Execute"` em `src/` (Go, Lua, TS,
  sem testes) só acha o `readyToPlayConfiguration.ts` e a leitura em `auroraLibraryService.ts`. O
  `ftp/manager.go::doUploadScripts` só sobe os scripts do GODSend, sem SQL.
- Versão do Companion do cliente: **não determinada** pelos prints. O `.exe` foi baixado em 2026-12-13
  (`[236308]`), e o HEAD do repo é a 2.12.151. A lacuna existe no HEAD, então a versão não muda o veredito.

## Causa raiz (provada pela leitura do código)

Para console LT com BadAvatar, a Aurora roda do pendrive e usa o `settings.db` do pendrive. O preparo cadastra só
`Usb0\games` e `Usb0\Content\0000000000000000`. O envio por FTP grava em `Hdd1\Games\<nome> - <TitleID>` e nunca
cadastra esse caminho. Por isso todo jogo enviado pela rede a um LT termina "Pronto" e não aparece na Aurora até
alguém adicionar `Hdd1\Games` à mão no Manage Paths. No RGH com Aurora no HD interno, o caminho depende da
instalação do cliente, e o mesmo vale.

## Hipóteses — nenhuma verificada

- **H1, os outros 3 jogos de 13/12 não listaram mesmo com `Hdd1\Games` cadastrado:** a fila de varredura pode ter
  ficado ocupada pelo backup de Title Updates do primeiro boot (`[237212]`, o mesmo mecanismo de
  [[badavatar-primeiro-boot-da-aurora-fica-mais-de-2-horas-varrendo-title_2026-10-30T21-43]]), ou a profundidade
  digitada à mão (o cliente pôs 7 em `[237133]` e criou um caminho por jogo). Falta o `debug.log` da Aurora.
- **H2, "0 de 0" em 15/12, inclusive sem os itens do USB:** a lista some por inteiro, até XeXMenu, DashLaunch e
  Street Fighter, que estão no USB. Isso aponta para **filtro de exibição (Quick View)** e não para varredura. Em
  13/12 o agente mandou mexer no filtro de categoria (`[236869]`). É a classe do problema #66 (lado do agente, no
  `digitalstoregamesproject`). Outra possibilidade: banco da Aurora recriado no repreparo do pendrive. As fotos não
  mostram o nome do filtro no canto, então isso não foi provado.

## Escopo — o que NÃO é este bug

- O "pede para inserir disco" do Forza (`[237255]`): sem o texto exato, não há como separar jogo multidisco,
  pacote GOD incompleto ou outra coisa. Fica pendente até o cliente mandar a mensagem.
- A lista vazia de 15/12 e a orientação do agente (Manage Paths/Scan Now em laço, profundidade 5, caminho por jogo):
  lado do agente, evidência anexada a
  `digitalstoregamesproject/docs/modules/chatbot-whatsapp/areas/prompt-kb/bugs/2026-12-15-agente-xbox360-fixa-quick-view-homebrew-esconde-todos-os-jogos-e-nao-sabe-desfazer.md`.
  Este doc sobrevive sozinho: mesmo com o agente perfeito, o jogo "Pronto" não aparece sem configuração manual.

## Tarefas propostas / Próximos passos

1. No fim de uma transferência FTP para `HddN`, garantir o caminho de varredura `\Xbox360\System\HddN\Games`
   (depth 3) no `settings.db` da Aurora que está rodando. Uma opção é subir pelo FTP um script Lua do mesmo molde do
   `ensureScanPath`. A alternativa é gravar `Hdd1\Games` no `XboxCompanionReady.lua` quando o `Hdd1` existir. É
   preciso decidir qual dos dois, porque o Lua do preparo roda no boot e o FTP roda com a Aurora já aberta.
2. Corrigir o comentário de `client.go` ("the single folder Aurora scans by default").
3. Teste: com `settings.db` sem `Hdd1`, um envio FTP deixa `scanpaths` com `\Xbox360\System\Hdd1\Games`, sem
   duplicar se já existir.
4. Validação em console LT real: enviar um jogo por FTP e vê-lo na Aurora sem tocar no Manage Paths.
