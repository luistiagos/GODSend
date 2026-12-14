---
motivo: "A causa no app (o Aurora.Restart() do hook levaria ao painel sob BadAvatar) foi refutada: o binario mostra que Restart relanca o .xex (XamLoaderLaunchTitle), sem reiniciar o console, e em 4/4 consoles BadAvatar da telemetria a Aurora voltou em 1,1-1,5 s; a queda restante e instabilidade do exploit BadUpdate, sem conserto neste repo, e a KB do agente ja manda repetir a ativacao."
---
# Bug: no primeiro boot depois do preparo, a Aurora abre e uns 2 minutos depois o console volta ao painel normal da Microsoft

- **Detectado em:** 2026-11-23 21:50 (chamado #434 do painel, sessão `260854989750300@lid`)
- **Origem:** conversa de suporte + leitura de `src/electron-app/infrastructure/readyToPlayConfiguration.ts::restartOnce` e de `docs/READY-TO-PLAY-AURORA.md` ("Sequência no console", itens 5 e 6)
- **Classe:** falha funcional (ativação do BadAvatar), **passada 1** (causa não provada)
- **Severidade:** **P2 — Médio** (matriz de [`bug-triage.md`](../../../agents/skills/bug-triage.md)): a ativação acaba funcionando, mas custa ao cliente uma ou mais tentativas extras do exploit, e a queda para o painel normal parece com "o exploit não funciona". No #434 foram 3 tentativas e uma escalada para o suporte
- **Complexidade:** média. Prova barata pelo `debug.log` do pendrive; a correção (se for o reinício) mexe no hook do Aurora, que é P0 quando quebra (laço de reinício)
- **Reincidência:** primeira vez registrada. **Não é** [[badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20]] (lá a Aurora nunca abre) nem [[2026-09-05-fatal-crash-intercepted-pendrive-preparado]] (lá há o banner de crash e um laço; aqui é uma queda só, sem banner relatado)

## Sintoma, na ordem que o cliente viveu

Horários em UTC; ids `[n]` = `Wpp_proccess.id`.

1. Preparou um pendrive de 128 GB no Companion (provável 2.12.131, ver Evidência), baixou um jogo e levou o pendrive ao Xbox 360 travado na 17559, offline.
2. 20:01 `[196139]`: tela de logo e perfis. O agente mandou esperar sem entrar em nenhum perfil.
3. 20:02 `[196141]`: **"Aurora abriu"**.
4. 20:04 `[196143]`: **"Ele reiniciou sozinho"**. 20:05 `[196145]`: foto do painel normal (aba "início", "Conecte seu Xbox 360 à internet..."), sem Aurora.
5. 20:11 `[196148]`: segunda tentativa, **"Nada so fica ligado normal"**.
6. 20:31 `[196250]`: terceira tentativa, "Welcome to Aurora"; `[196259]` os jogos aparecem. Daí em diante o cliente jogou normalmente.

## Evidência

- Versão: o instalador foi baixado em 2026-11-22 22:22 UTC (`[195078]`), depois do commit da 2.12.131 (`376e011`, 2026-11-22 04:43 UTC). Sem print da versão.
- Raiz do pendrive `GAME (F:)` (`[196224]`): `.xbox-downloader`, `apps`, `Aurora`, `Content`, `games`, `lhelper.xex`, `UsbdSecPatch.xex`.
- Painel `2.0.17559.0` (`[196165]`); Armazenamento com "Dispositivo USB 107 GB livres" (`[196233]`).
- O intervalo entre "Aurora abriu" e "reiniciou sozinho" é de ~2 min (20:02:17 → 20:04:46, horários das mensagens, não do console).

## O que o código faz no primeiro boot (aberto, não suposição)

`readyToPlayConfiguration.ts`, Lua gerado em `XboxCompanionReady.lua`:

- `restartOnce(guardPath, deviceId, reason)`: grava `.xbox-downloader/ready-to-play-v7.restart` no pendrive, confere com `FileSystem.FileExists` e então chama `Aurora.Restart()`. Se a marca não ficar gravada, retorna sem reiniciar.
- `docs/READY-TO-PLAY-AURORA.md`, item 5: "Quando o banco muda, o hook grava `.xbox-downloader\ready-to-play-v7.restart` ... e só então reinicia o Aurora". Item 6: na segunda inicialização os caminhos já existem e não há novo reinício.

Num pendrive recém-preparado, o banco de `scanpaths` muda no primeiro boot. Então **o hook pede um `Aurora.Restart()` exatamente no primeiro boot**, e esse é o boot em que o cliente viu a queda. O desenho prevê que o Aurora volte sozinho; no #434 o console foi para o painel normal.

## Hipóteses — nenhuma verificada

1. **`Aurora.Restart()` sob BadAvatar não volta para a Aurora.** Num console RGH/JTAG o DashLaunch (`launch.ini`: `Default = Usb:\Aurora\default.xex`) devolve para a Aurora; num console travado ativado pelo BadUpdate, o reinício pode passar pelo painel padrão, e o exploit teria de ser disparado de novo. Bate com o momento (primeiro boot), com a queda única e com a terceira tentativa funcionando (o guard já existia, então sem reinício). **Falta medir.**
2. **Instabilidade do próprio BadUpdate** (o exploit cai depois de carregar). Explicaria a queda e também a segunda tentativa falha, sem relação com o hook.
3. O cliente apertou algo (botão guia → Xbox Home). Não há relato disso; menos provável, porque ele estava respondendo ao agente pelo celular.

## Como provar (barato, sem console nosso)

1. Pedir ao cliente do #434 o arquivo `Aurora\Data\Logs\debug.log` do pendrive (ou print da pasta `.xbox-downloader`):
   - `caminhos configurados; reiniciando Aurora.` logo antes do fim do log da primeira sessão ⇒ a queda coincide com o `Aurora.Restart()` (hipótese 1 ganha);
   - sem essa linha na primeira sessão ⇒ o hook não reiniciou, e a hipótese 1 cai.
   - `ready-to-play-v7.restart` presente ou ausente na `.xbox-downloader` hoje mostra se o segundo boot com Aurora chegou ao trecho que apaga a marca.
2. Em console travado de teste: preparar, ligar e cronometrar o primeiro boot; ver se ao `Aurora.Restart()` a tela vai para o painel normal.

## Escopo — o que NÃO é este bug

- O perfil `ABadAvatar` ausente (doc irmão): aqui o exploit disparou duas vezes em três.
- O resumo da escalada que afirma "perfil ABadAvatar não aparece" sem o cliente ter dito: é do agente de WhatsApp (`digitalstoregamesproject`), não deste repo.

## Tarefas propostas / Próximos passos

1. Coletar o `debug.log` (item 1 acima). É o que decide entre as hipóteses.
2. Se a hipótese 1 for confirmada: decidir entre (a) não reiniciar sob BadAvatar e pedir ao Content Manager um novo scan sem reiniciar, ou (b) manter o reinício e avisar na tela de "Pendrive pronto" e no guia do agente que o primeiro boot volta ao painel uma vez e é preciso repetir a ativação. Qualquer mudança no hook precisa do teste de laço de `READY-TO-PLAY-AURORA.md` (itens 5 a 7 do roteiro).
3. Enquanto isso, a KB do agente pode dizer que, se a Aurora abrir e o console voltar ao painel no primeiro boot, basta desligar e repetir a ativação (é o que o cliente fez, e funcionou).

## Planejamento (pipeline 20261214-1244, 2026-12-14)

**Veredito:** zero tasks, `descartado`. A única causa que estaria no app, a hipótese 1 (o `Aurora.Restart()` do hook, sob BadAvatar, cairia no painel), foi **refutada**: o binário mostra que `Aurora.Restart()` relança o `.xex` da Aurora, sem reiniciar o console, e em 4 de 4 consoles BadAvatar reais a Aurora voltou 1,1 a 1,5 s depois do reinício do hook. O que sobra (exploit BadUpdate instável, hipótese 2) não tem conserto neste repositório, e a KB do agente já manda repetir a ativação.
**Complexidade:** baixa (só análise; nada a implementar).
**Severidade:** medio (mantida: falha com contorno, que o próprio cliente usou).
**Arquivos a alterar (reserva da onda):** nenhum.

### Causa raiz (símbolos abertos)

- `src/electron-app/infrastructure/readyToPlayConfiguration.ts::generateAuroraReadyToPlayFilterLua` (lido inteiro, v7): o
  `restartOnce` grava `.xbox-downloader/ready-to-play-v7.restart`, confere com `FileExists` e chama `Aurora.Restart()`.
  Se a marca falhar, retorna sem reiniciar. `configureReadyToPlay` reinicia só quando o banco muda e a marca não existe.
  O boot seguinte com o banco correto apaga a marca. Em erro, o `pcall` externo só imprime. **Não há reinício do
  console em nenhum caminho do hook.**
- `Aurora/default.xex` 0.7b Rev1655 (`src/electron-app/assets/badavatar-1.3/`, decifrado como em "Como reproduzir a
  leitura do binário" do bug `badavatar-primeiro-boot-da-aurora-fica-mais-de-2-horas-varrendo-title_2026-10-30T21-43`):
  - tabela `luaL_Reg` do módulo `Aurora` em `0x82119d78`: `Restart` -> `0x8239d3f0` e `Reboot` -> `0x8239d3c0`;
  - `Restart` (`0x8239d3f0`): monta o caminho da própria Aurora (`0x82212ce8` + `0x82227a20`) e chama `0x82803c78(path, 0)`.
    Essa função compara o caminho com `XLNI_DET_MEDIA`/`XLNI_DASH_ARCADE`/`XLNI_DASH_NUIHUB` e salta para o thunk
    `0x82b6628c` = import `xam.xex` ordinal `0x1A4` (`XamLoaderLaunchTitle`, o `XLaunchNewImage`). **Relança o título; não
    reinicia o console**;
  - `Reboot` (`0x8239d3c0`) é diferente: `HalReturnToFirmware(6)` (thunk `0x82b6656c` = `xboxkrnl.exe` ordinal `0x28`). O
    hook **não** chama `Reboot`.
  - Sob o BadUpdate, o exploit dura até o console desligar, e a Aurora lança jogos pelo mesmo `XLaunchNewImage`. Relançar
    a Aurora pelo mesmo caminho não passa pelo painel.

### Provas (comando literal -> resultado)

1. Decifrar e desmontar (scripts fora da worktree, em `$CLAUDE_JOB_DIR/tmp`: `xexdec.py`, `dis.py` com capstone PPC32 BE):
   `python xexdec.py <lane>/src/electron-app/assets/badavatar-1.3/Aurora/default.xex aurora.img` -> `pe_off 0x3000 MZ`;
   `python dis.py aurora.img 8239d3f0 40` -> `bl 0x82803c78` com `li r4, 0`; `python dis.py aurora.img 82803d14 40` ->
   `b 0x82b6628c`; bytes do thunk `010001a4020001a4...` (biblioteca 0 = `xam.xex`, ordinal `0x1A4`); a lista de imports
   do cabeçalho `0x000103FF` é `[xam.xex, xboxkrnl.exe]`.
2. Telemetria de campo: `python ~/.claude/skills/triagem-bugs-prod/scripts/telemetria.py todos --prefixo xbox-360-companion --desde 2026-10-01`
   -> 1961 erros; 51 com `Pendrive preparado trouxe N registro(s) de falha do console` (o `reportError` de
   `fixedBadAvatarPreparationService.ts::reportConsoleCrashArtifacts`, que anexa o `debug.log` e o `debug.log.last` do
   pendrive no re-preparo). Logs baixados com `telemetria.py logs <ids>` e medidos com `gap.py`. Em cada reporte, a
   sessão `debug.log.last` termina na linha `caminhos configurados; reiniciando Aurora.`? Se sim, quanto tempo até a
   primeira linha do `debug.log` seguinte?

   | erro | console | kernel | linhas depois do reinício | intervalo até a Aurora seguinte | hook na sessão seguinte |
   |---|---|---|---|---|---|
   | 9274 | BadAvatar (perfil `ABadAvatar`) | 17559 | 0 | 1,128 s | `pronto para conectar e jogar.` |
   | 13795 | BadAvatar | 17559 | 0 | 1,255 s | idem |
   | 15295 | BadAvatar | 17559 | 0 | 1,494 s | idem |
   | 16094 | BadAvatar | 17559 | 0 | 1,291 s | idem |
   | 12022 | RGH (DashLaunch 3.07) | 16203 | 0 | 1,461 s | idem |

   Os outros 46 reportes não guardam mais a sessão do reinício, porque o `.last` guarda só uma sessão anterior. **Nenhum**
   reporte mostra reinício do hook seguido de sessão que começa minutos depois, que seria o sinal de queda no painel.
3. O reinício do hook acontece entre 0,1 e 2,4 s depois de `Loading User Filters`, na tela de carga (ex.: 9274,
   `10:33:30.684` -> `10:33:30.788`; 15295, `14:18:09.858` -> `14:18:12.233`). No #434, a queda veio cerca de 2 min
   **depois** de o cliente ver a Aurora aberta: não é o reinício do hook.
4. O #434 não chegou à telemetria: nenhum reporte com `debug.log` de 2026-11-23 a 25 (o cliente não re-preparou o pendrive).

### Hipóteses descartadas (e por quê)

- **H1 — `Aurora.Restart()` sob BadAvatar não volta à Aurora:** refutada pelas provas 1 e 2 (relança o `.xex`; 4/4
  consoles BadAvatar voltaram em cerca de 1 s) e pela prova 3 (o tempo não bate). Mexer no hook, não reiniciar sob
  BadAvatar ou avisar na tela "Pendrive pronto" corrigiria um defeito que não existe. Mexer no hook ainda custaria uma
  subida de `READY_TO_PLAY_CONFIGURATION_VERSION`, que obriga a re-preparar todos os pendrives.
- **H3 — o cliente apertou o botão guia:** não dá para provar nem há o que corrigir no app.
- **H2 — instabilidade do BadUpdate:** é a explicação que sobra. Bate com a segunda tentativa falha ("Nada so fica
  ligado normal"), que não envolve o hook. Não é código deste repositório (o exploit é o pacote `badavatar-1.3` de
  terceiros), e o contorno é o que o cliente fez: desligar e repetir a ativação.

### Tarefas

Nenhuma (`descartado`). O passo 3 de "Tarefas propostas" já está na KB do agente:
`digitalstoregamesbackend/mysite/templates/prompts/fragments/guias/xbox360_badavatar.md`, linhas 62 ("a Aurora pode
reiniciar uma vez para aplicar os caminhos") e 86-87 ("O exploit não é persistente ... repetir a ativação. Ela pode exigir
nova tentativa"). Por isso não abri bug no `digitalstoregamesproject`.

### Plano de teste

Não se aplica (sem código). Se o sintoma voltar com o `debug.log` do cliente, a leitura é a das provas 2 e 3: um
`debug.log.last` que termina em `reiniciando Aurora.` e um `debug.log` que começa minutos depois, e não cerca de 1 s
depois, reabre a H1. O achado lateral `badavatar-crashlog-do-console-so-e-coletado-no-proximo-preparo_2026-12-14T13-00`
(já aberto nesta execução por outro planner) é o que traria esse log sem depender do cliente.

### Sessões seguintes

Nenhuma.
