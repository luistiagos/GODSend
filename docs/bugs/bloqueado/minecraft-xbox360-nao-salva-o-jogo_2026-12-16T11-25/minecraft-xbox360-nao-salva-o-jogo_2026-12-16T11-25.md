---
fecha_por: dono
motivo: "So reproduz no console (gravar o save no Xbox 360) e nao ha console de teste; os 5 pacotes do catalogo sao de origens distintas e o launch.ini ja liga licpatch, entao nada no app foi ligado a falha. Destrava: o cliente responder perfil/tipo de console/modo avaliacao (chamado #575) ou o dono reproduzir num console com BadAvatar."
---
# Bug: Minecraft baixado pelo Xbox Companion roda no Xbox 360, mas não salva o jogo

- **Detectado em:** 2026-12-16 11:25 (chamado #575 do painel, sessão `45367823446171@lid`; mesma queixa em 2026-11-10)
- **Problema:** #80
- **Origem:** conversa de suporte; nenhum código aberto
- **Classe:** falha funcional, ainda sem causa (passada 1)
- **Severidade:** P2 provável: o jogo roda, mas as crianças perdem tudo a cada partida
- **Complexidade:** não estimada, depende da causa
- **Reincidência:** primeira vez (busca por `minecraft`, `salva` e `save` em todas as pastas de `docs/bugs/`)

## Sintoma

O cliente testou as cinco entradas de Minecraft do catálogo no Xbox 360. Todas abrem; nenhuma guarda o progresso. O CD
original dele, no mesmo console, salvava.

## Evidência (`Wpp_proccess`, UTC)

- `[174921]` 2026-11-10 17:13 *"O Minecraft disponível não funciona. Não salva."*
- `[175319]` 2026-11-10 21:09 *"Só não salva os jogos depois que as crianças jogam"* (o operador perguntou se havia
  mensagem de erro; a resposta não cita nenhuma)
- `[233230]` 2026-12-11 16:09 *"Eu tenho um cd do Minecraft que salvava."*
- `[233235]` 2026-12-11 16:11 *"Tem 5 cópias de Minecraft disponíveis no seu sistema, mas nenhum salva depois de jogado."*

As duas queixas ficaram sem resposta: em novembro o agente perguntou em qual aparelho; em dezembro o operador respondeu só
sobre copiar o CD para a pasta `games` (`[233460]`).

## Hipóteses — nenhuma verificada

1. Joga sem entrar em um perfil local: sem perfil, o Xbox 360 não grava. Seria lado do cliente, com lacuna no guia.
2. Nenhum dispositivo de armazenamento escolhido, ou pendrive sem área de conteúdo do Xbox para o save.
3. Defeito do pacote do catálogo ou da conversão do jogo.

O CD ter salvado no mesmo console pesa contra a 2 se o save ia para o HD interno, o que não se sabe.

## Próximos passos

1. Perguntar ao cliente: entra num perfil antes de abrir? O jogo pede onde salvar? Outros jogos baixados salvam?
2. Reproduzir num console com BadAvatar: Minecraft do catálogo, com e sem perfil local.
3. Conferir se as cinco entradas são versões distintas ou duplicatas.

Versão do Companion: não determinada.

## Planejamento (pipeline 20261218-1325, 2026-12-18)

**Veredito:** bloqueado — zero tasks: o defeito só se manifesta no console (gravar o save no Xbox 360), não há console de teste, e nada no app foi ligado à falha; destrava com as respostas do cliente ou o dono reproduzindo num console.
**Complexidade:** não estimada — depende da causa, que não está no PC.
**Severidade:** medio — o jogo roda, mas o progresso se perde; atinge um cliente (um jogo) e não há prova de que seja geral.
**Arquivos a alterar (reserva da onda):** nenhum.

### Causa raiz (símbolos abertos)

Não determinada. O que foi aberto para descartar o lado do app:

- `src/electron-app/infrastructure/readyToPlayConfiguration.ts::generateReadyToPlayLaunchIni` — gera o `launch.ini` do DashLaunch com `liveblock = true`, `contpatch = true`, `xblapatch = true`, `licpatch = true`. Ou seja: o preparo já pede ao DashLaunch o patch de licença que tiraria um jogo XBLA do modo de avaliação (em avaliação o Minecraft não salva). Chamado por `services/fixedBadAvatarPreparationService.ts:937` (preparo do pendrive) e `infrastructure/cleanDeviceImage.ts:62`; vale nos dois modos (RGH e travado/LT).
- Catálogo (`cache/*.json` e `src/server/cache/*.json`): as "5 cópias" que o cliente cita são **cinco pacotes de origens diferentes**, não duplicatas: `hf_xbox360.json` "Minecraft" e "Minecraft Ultimate Edition 2026 + TU + DLC ( XBOX 360 RGH )", `minerva_xbox360.json` "Minecraft - Xbox 360 Edition (World)" e "(World) (En,Ja,Fr,De,Es,It,Pt,Zh,Ko)" (disco), `minerva_xbla.json`/`xbla.json` "Minecraft - Xbox 360 Edition (World) (XBLA)".
- `AGENTS.md` (`preparedDeviceState.ts`, `exploitProfile.ts`): no console travado/LT o cliente entra no perfil do exploit `ABadAvatar` (`Content/<XUID>/` no pendrive) para abrir a Aurora; se ele joga dentro desse perfil, o save iria para esse perfil. Não há como saber daqui se o cliente é RGH ou travado/LT.

### Provas (comando literal -> resultado)

- `grep -rniI "minecraft" cache src/server/cache` (filtrando Story Mode, DLC, TU e capas) -> 5 entradas de jogo base em 4 fontes distintas (HF x2, Minerva disco x2, XBLA x1).
- `grep -n "licpatch" src/electron-app/infrastructure/readyToPlayConfiguration.ts` -> `"licpatch = true"` (e `xblapatch`/`contpatch`), contra o padrão `licpatch = false` de `assets/badavatar-1.3/apps/dash_launch_v3.21/info_launch.ini:115`.
- `grep -rn "generateReadyToPlayLaunchIni" src/electron-app` -> call-sites `fixedBadAvatarPreparationService.ts:937` e `cleanDeviceImage.ts:62`.

### Hipóteses descartadas (e por quê)

- **Defeito de um pacote do catálogo (hipótese 3 da passada 1):** improvável. Os cinco pacotes vêm de dumps diferentes (disco Minerva em dois idiomas, XBLA, dois repacks do HF) e todos falham igual; defeito de pacote não se repetiria em cinco origens independentes.
- **App deixa o XBLA em modo de avaliação (licença):** o `launch.ini` que o preparo grava já liga `licpatch`/`xblapatch`; além disso, as versões de disco não dependem de licença e também falham segundo o cliente. Não descartada no console (ver o que destrava), mas não há o que mudar no app.
- **Duplicatas no catálogo:** não são duplicatas (acima); nada a limpar.

### O que continua em aberto (precisa do console)

1. Perfil: o cliente entra num perfil local antes de jogar, ou joga sem perfil / dentro do perfil `ABadAvatar`?
2. Tipo do console: RGH, ou travado/LT com o pendrive BadAvatar? Tem HD interno?
3. O menu do Minecraft mostra "Versão de avaliação" / "Desbloquear jogo completo"? (se sim, o `licpatch` não está valendo nesse console)
4. Ao criar o mundo, o jogo pede para escolher o dispositivo de armazenamento? Aparece algum aviso de "salvamento desativado"?
5. Outros jogos baixados pelo app salvam no mesmo console?

### Tarefas

Nenhuma (destino `bloqueado`). Destrava: (a) o suporte faz as perguntas 1–5 ao cliente (chamado #575) — se a causa for o perfil, vira `sem-codigo` (guia/KB do suporte, `digitalstoregamesproject`); se for licença/avaliação ou armazenamento, volta ao planning com o dado; ou (b) o dono reproduz num console com BadAvatar: Minecraft do catálogo (uma entrada de disco e a XBLA), com e sem perfil local, e confere onde o save cai.

### Plano de teste

- **Offline (sem slot):** nada a provar no PC; o `launch.ini` gerado já tem `licpatch = true` (teste existente de `readyToPlayConfiguration`).
- **T2 reprodução como o usuário (E2E, no slot):** impossível nesta máquina — gravar o save é no console (sem console de teste, manual seção Teste). Vai para "falta para close".
- **Controle positivo:** não há (o sintoma não aparece no PC).
- **T3 regressão direcionada:** não se aplica (sem mudança de código).

### Sessões seguintes

- dev: não há (zero tasks).
- teste: não há (zero tasks).

## Evidência 2026-12-28 (chamado #685, outro jogo): a favor da hipótese do perfil

Sessão `63780532842695@lid`, conta 1133, console com LT, Companion 2.12.166. GTA IV avisou na tela que era preciso se conectar para salvar
(`[260001]`, `[260219]`, `[260232]`), e o progresso se perdeu (`[260213]`, `[260224]`). O cliente então entrou no próprio perfil e acha que
passou a salvar (`[260664]`); ele não confirmou depois.

Reforça a hipótese 1 (jogar sem perfil local) e mostra que a perda não é só do Minecraft. Não prova o caso do #575: lá ninguém disse qual
perfil estava em uso. Os guias não mandam entrar no próprio perfil depois que a Aurora abre; a lacuna está no doc do
`digitalstoregamesproject` `2026-11-19-agente-xbox360-improvisa-senha-no-controle-de-conteudo-apos-aurora-abrir-no-badavatar.md`.
