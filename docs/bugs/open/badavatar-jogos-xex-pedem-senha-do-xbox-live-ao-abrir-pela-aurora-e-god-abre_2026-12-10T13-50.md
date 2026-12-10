# Bug: no Xbox 360 LT com BadAvatar, jogos XEX pedem a "senha do Xbox Live" ao abrir pela Aurora (os GOD abrem), e ninguém sabe dizer por quê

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
