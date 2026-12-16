---
fecha_por: dono
movido_por: Luis Tiago - 2026-12-16 - "sobre estes bloqueados vamos colocar como corrigido, pois todas dependem de testes do cliente"
---
# Bug: no Xbox 360 LT com BadAvatar, jogos XEX pedem a "senha do Xbox Live" ao abrir pela Aurora (os GOD abrem), e ninguém sabe dizer por quê

> **2026-12-16 — em `no-ar/` por decisão do dono** (problema #39 marcado como `corrigido`; só o cliente consegue testar). Sem causa provada. Mudança relacionada na 2.12.152 (aviso para preparar de novo o pendrive de versão antiga). Reabrir se um cliente com a 2.12.152 e o pendrive preparado de novo ainda vir a senha.

Prioridade: P2 — o cliente joga a maior parte do catálogo, mas 5 jogos que ele quer não abrem, e o suporte não tem explicação

- **Detectado em:** 2026-12-10 13:50 (chamado #546 do painel, sessão `71472718598213@lid`) · Problema: #39
- **Origem:** conversa de suporte; KB dos agentes (`digitalstoregamesbackend/mysite/templates/prompts/fragments/guias/xbox360_badavatar.md`, `instructions/xboxcompanion_agents_guide.md`) sem nenhuma linha sobre o caso
- **Errors (serviço):** N/A
- **Classe:** falha funcional (diagnóstico pendente)
- **Versões:** versão não determinada. O pendrive/HD foi preparado em 2026-09-06 (layout antigo: `BadUpdatePayload`, `lhelper.xex`, `UsbdSecPatch.xex`, sem `launch.ini`, `[99168]`). Em 2026-12-07 o cliente baixou o `xboxcompanion.exe` do dia, recebeu *"Pendrive com o desbloqueio BadAvatar detectado!"* e **manteve** o pendrive antigo (`[225349]`, `[225351]`). Painel `K:2.0.17559.0` (`[99505]`).
- **Reincidência:** primeira vez (dedup abaixo)

## Sintoma, na ordem que o cliente viveu

1. `[225295]` 2026-12-07 01:39 UTC: abre a conversa com o print *"Digite a senha do Xbox Live."* (teclado de senha na TV) e "Boa noite".
2. `[225361]` 03:06: *"percebi que os jogos com GOD abre, já os com XEX pede a senha"*.
3. `[225372]`/`[225375]` 03:23: refez a ativação (passos 1 a 6 do agente), *"alguns jogos poedem senha"*.
4. `[225382]` 03:24: *"o aurora abre, alguns jogos abrem nomal, outros pedem senha"*. A ativação funcionou: a Aurora abre.
5. `[225386]` 03:28: os que pedem senha: **Call of Duty Black Ops II, PES 2018, Lego Batman, Lego Marvel, Forza Horizon**.

## Evidência

- Ids de `Wpp_proccess` acima, do chamado #546. Cliente com o produto desde 2026-09-06, Xbox 360 "destravado LT" (`[99151]`, `[106480]`).
- Em 2026-09-06 o mesmo console pediu outra senha, a do **Controle de Conteúdo** (4 dígitos), ao fazer backup de Title Update do *Revelations 2* (`[99253]`, `[99254]`), e o cliente a sabia. Em 2026-09-06 22:38 e 2026-09-10 01:42 pediu a **senha do Xbox Live** quando ele tentava entrar no perfil ABadAvatar (`[99565]`, `[103661]`).
- O cliente usa o perfil pessoal "Eder Black64" (`[99276]`), que deve ser vinculado à Xbox Live (hipótese 1).
- Dedup: `grep -rli "senha do xbox live|pede senha|pedem senha|pedindo senha|sign in"` em `docs/bugs/` → só o `retest/badavatar-primeiro-boot-da-aurora-...` (tela de senha num reboot, sem análise); `grep` por GOD+XEX → docs de pipeline/gravação, nenhum sobre senha ao abrir.

## Hipóteses — nenhuma verificada

1. **Perfil vinculado à Xbox Live, offline:** jogos com recurso online (CoD BO2, Forza Horizon, PES 2018) tentam entrar na Live ao iniciar e pedem a senha da conta do perfil. Medir: abrir um desses jogos com um perfil **local** (sem Live) e com o perfil do cliente.
2. **Caminho de lançamento XEX x GOD:** a Aurora abre o `default.xex` do jogo extraído de outro jeito que o contêiner GOD, e só o primeiro dispara o pedido. Medir: o mesmo jogo nos dois formatos, mesmo perfil.
3. **Controle de Conteúdo do console** (o mesmo de setembro), com classificação etária que bloqueia esses títulos. O texto da tela era "senha do Xbox Live", então é a menos provável.

## Escopo — o que NÃO é este bug

- O agente afirmou 5 vezes, sem lastro na KB, que esses jogos *"têm proteção de conta da Microsoft"* e *"abrem apenas com login original"* (`[225384]`, `[225387]`, `[225393]`, `[225396]`). Isso é do agente e foi registrado como caso candidato em `digitalstoregamesproject/docs/modules/chatbot-whatsapp/casos-candidatos-pos-venda.md` (2026-12-10, chamado #546).
- Capas que não baixam para parte dos jogos (`[227326]`): normal da fonte de artes da Aurora, sem relato de defeito.

## Próximos passos

- Reproduzir num LT com BadAvatar: um dos 5 jogos em XEX e em GOD, com perfil local e com perfil Live.
- Com a causa, decidir: o Companion grava esses jogos em GOD, ou o guia manda usar perfil local (e a KB dos agentes ganha a linha).
- O chamado #546 foi fechado pelo dono em 2026-12-09 sem resposta sobre isso. O cliente continua sem saber se os 5 jogos têm jeito.

## Planejamento (pipeline 20261214-1244, 2026-12-14)

**Veredito:** bloqueado — zero tasks: o sintoma (tela "Digite a senha do Xbox Live" ao abrir um jogo XEX pela Aurora) só acontece no console LT com BadAvatar, e nenhuma das hipóteses foi medida; não há console de teste (`.pipeline/projeto.md`, Teste: "nao ha console de teste"; Planning: `bloqueado` = "so reproduz no console (Aurora, DashLaunch, boot do jogo)").
**Complexidade:** — (sem task; a correção, se houver, depende da causa medida no console)
**Severidade:** medio — 5 jogos do catálogo não abrem para um cliente; o resto do catálogo (e os GOD) abre; há contorno provável (perfil local, ver abaixo), ainda não confirmado.
**Arquivos a alterar (reserva da onda):** nenhum.
**Quem fecha (`fecha_por`):** `dono` — só o console prova; nenhuma medida do app enxerga a tela de senha do dashboard.

### Causa raiz (símbolos abertos)

Não determinada. O que o código mostra sobre o pendrive do cliente:

- `src/electron-app/infrastructure/readyToPlayConfiguration.ts::generateReadyToPlayLaunchIni` — gera o `launch.ini` do DashLaunch: `liveblock = true`, `livestrong = false`, `contpatch`/`xblapatch`/`licpatch = true` (desde a v2.12.131, versão de configuração `"7"` hoje). Só é chamada no preparo (`services/fixedBadAvatarPreparationService.ts` L836) e em `infrastructure/cleanDeviceImage.ts` L62.
- `src/electron-app/services/preparedDeviceState.ts` (L23-27) — *"Qualquer versão do marcador conta"*: um pendrive preparado por versão antiga (o do cliente é de 2026-09-06, sem `launch.ini`) é `preparado-bloqueado-lt` e a Home diz "desbloqueio detectado" sem tocar na configuração. Ou seja, o pendrive do cliente roda com os **padrões** do DashLaunch.
- `src/electron-app/assets/badavatar-1.3/apps/dash_launch_v3.21/info_launch.ini` — padrões sem ini: `licpatch` FALSE (L113-115: *"used ... when XBLA is run extracted instead of from a container, spoofs replies from XamContentGetLicenseMask"*), `contpatch`/`xblapatch` FALSE, `liveblock` TRUE e `livestrong` TRUE quando não há ini nenhum (L170-178), `signnotice` FALSE (L194-198: *"attempts to disable popups related to signing in"*).
- Que o DashLaunch carrega no BadAvatar é indício, não prova: o banner *"Fatal Crash Intercepted"* (função do DashLaunch) aparece em clientes BadAvatar (`docs/bugs/aberto/badavatar-fatal-crash-intercepted-em-jogos-pesados-hd-externo_2026-11-17T22-26/`), e o pacote grava `lhelper.xex` (helper do DashLaunch) na raiz.

Hipótese nova (4), somada às 1-3 do doc: **configuração antiga do pendrive** — sem `launch.ini`, o DashLaunch fica com `licpatch = false`; um XEX rodado fora do contêiner consulta a licença (`XamContentGetLicenseMask`) e o dashboard pede ao perfil que entre na Live para confirmá-la, enquanto o GOD traz a licença no cabeçalho. Contra ela: `licpatch` é descrito para XBLA, e os 5 jogos são de disco. Contra a hipótese 1: *Lego Batman* e *Lego Marvel* não têm recurso online relevante e também pedem a senha.

### Provas (comando literal -> resultado)

- `grep -rn "generateReadyToPlayLaunchIni" src --include=*.ts` (fora de `tests/`) -> 2 call-sites: `fixedBadAvatarPreparationService.ts:836` e `cleanDeviceImage.ts:62`. Nenhum caminho de download/gravação atualiza o `launch.ini` de um pendrive já preparado.
- `grep -n -i "liveblock\|livestrong\|signnotice\|licpatch" .../info_launch.ini` -> padrões citados acima (L111-115, L170-178, L194-198).
- `ls src/electron-app/assets/badavatar-1.3/BadUpdatePayload` -> `XeUnshackleAutoStart.txt` vazio; o pacote não diz, por arquivo legível, se o XeUnshackle carrega o `launch.xex`.

### Hipóteses descartadas (e por quê)

- **Corrigir no app agora (ex.: gravar os 5 jogos em GOD, ou forçar `signnotice`/`licpatch`)**: sem a causa medida, qualquer mudança é chute num fluxo que só o console verifica; `signnotice` tem aviso explícito no `info_launch.ini` (*"OTHER THINGS DO USE THIS DIALOG"*).
- **Variante irmã neste plano**: não há defeito provado para ampliar. O pendrive antigo que nunca recebe o `launch.ini` atual é um defeito à parte, provado no código, com outro sintoma (DLC/XBLA sem ativar): registrado como achado lateral em `docs/bugs/aberto/badavatar-pendrive-antigo-nunca-recebe-launch-ini-com-contpatch-e-licpatch_2026-12-14T13-00/`.

### Tarefas

Nenhuma (bloqueado).

### O que destrava (quem faz)

Medição num Xbox 360 LT com BadAvatar (dono, ou o cliente do #546 guiado pelo suporte), com **um** dos 5 jogos (ex.: *Lego Batman*), anotando em cada linha se a tela de senha aparece:

1. Pendrive atual do cliente (sem `launch.ini`), perfil pessoal Live -> esperado: pede (é o sintoma).
2. Mesmo pendrive, **perfil local** (criado offline, sem Live) -> se não pede: hipótese 1 (perfil Live offline) e a resposta é de KB/guia (`sem-codigo`, `digitalstoregamesproject`).
3. Pendrive **re-preparado** na versão atual (com `launch.ini` v7: `licpatch`/`contpatch = true`), perfil pessoal -> se não pede: hipótese 4; o conserto é o achado lateral acima (levar a configuração nova a pendrives antigos).
4. O mesmo jogo em **GOD** no mesmo pendrive e perfil -> se só o XEX pede: hipótese 2 confirmada (formato), e a decisão passa a ser gravar esses títulos em GOD.

Com o resultado, reabrir este bug com o veredito certo. Enquanto isso, o suporte pode responder ao cliente com o teste 2 (perfil local), que é barato e não apaga nada.

### Plano de teste

- **Offline (sem slot):** nada a provar no app até a causa ser medida.
- **T2 reprodução como o usuário:** só no console (matriz acima); a máquina de teste não tem console.
- **Controle positivo:** não há fora do console.
- **T3 regressão direcionada:** n/a (sem mudança de código).
