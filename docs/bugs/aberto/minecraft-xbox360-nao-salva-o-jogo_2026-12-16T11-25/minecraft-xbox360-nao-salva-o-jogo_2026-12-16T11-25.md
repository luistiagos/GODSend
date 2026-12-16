---
fecha_por: dono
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
