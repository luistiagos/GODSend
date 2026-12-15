---
tipo: implementacao
demandas: [pipeline-alien-isolation-disco-2-sem-conteudo-do-disco-1-pede-disco_2026-12-14T13-00]
depende_de: []
---
# Correção: a Aceitação de pipeline-alien-isolation-disco-2-sem-conteudo-do-disco-1-pede-disco_2026-12-14T13-00 reprovou

Criada pelo motor do pipeline (execução 20261215-0214) porque a Aceitação (TASK-0043) reprovou no ramo principal `4bdca834f3`, com TASK-0038 integradas. Corrija o que ela viu e prove pelo mesmo caminho; a próxima Aceitação roda quando esta task integrar.

## O que a Aceitação registrou (`evidencias/aceitacao.md`)

> # Aceitacao de pipeline-alien-isolation-disco-2-sem-conteudo-do-disco-1-pede-disco_2026-12-14T13-00
>
> Execucao 20261215-0214, lote 1, TASK-0043. Evidencia: `C:\projects\.pg-xbox360\evidencia\20261215-aceitacao-TASK-0043\`
> (harness `alien.cjs`: Playwright `_electron.launch` sobre o `main.js` da arvore, dialogo de pasta stubado para uma pasta
> local vazia, acompanha `GET /queue` ate o job do Alien terminar).
>
> **Motivo: controle positivo nao reproduziu.** O caminho do usuario do `## Roteiro E2E` entrega, na BASE, o conteudo do
> Disco 1 no destino. O sinal do sintoma nao aparece, entao este roteiro nao detecta o defeito e nao prova a correcao.
>
> ## T2, controle positivo (base f295f846, `lanes\cache-f295f84692d7`)
>
> Caminho: Catalogo de Jogos -> filtro "Alien" -> card "Alien Isolation" (2 Discos) -> versao
> `Alien - Isolation (USA) (En,Fr,De,Es,It,Pt,Pl,Ru)` ("Incompleto — falta o disco 1") -> aviso "Lancamento incompleto —
> falta o disco 1" confirmado ("Entendi e quero baixar assim mesmo") -> Pasta no PC -> `dest-base`.
> Backend em execucao: `C:\projects\.pg-xbox360\lanes\cache-f295f84692d7\dist\godsend-windows-x64.exe` (`base-run.log`).
>
> - **Esperado (roteiro):** `Ready` e o destino **sem** `Content/0000000000000000/5345085E/00000002`.
> - **Observado:** `Ready` com "Gravado no dispositivo! — ATENCAO: faltou o disco 1 deste lancamento..." (o aviso
>   generico). Mas o destino **tem** `Content/0000000000000000/5345085E/00000002/5345085E0000010{1,2,3,4}` com os
>   tamanhos medidos (1612718080 / 1665073152 / 2216198144 / 286470144), e o jogo foi gravado em
>   `Games/Alien - Isolation (USA) (En,Fr, - 5345085E` como XEX (`base-dest-content.txt`, `base-dest-tree.txt`).
> - **Por que (`base-backend-log.txt`):** o job vai para o `Fallback Pipeline`, cujo primeiro provedor e `huggingface`.
>   No `src/server/cache/hf_xbox360.json`, a chave `alien isolation` aponta para
>   `https://archive.org/download/mx360gcxpt1-x360-ztm/Alien.Isolation.USA.X360-ZTM.rar` (8688,4 MiB). O titulo
>   `(USA) (Disc 2)` casa com ela pelo nome aproximado. O job baixa e extrai a release **ZTM**, que traz o Disco 1 inteiro:
>   `MULTI-DISC ...: 1 payload(s) de disco de instalação encontrados junto da pasta jogável Disc2` -> `LOCAL Content: 4
>   arquivos (5.38 GB)` -> `LOCAL XEX: 2944 arquivos` -> `FALLBACK SUCCESS: huggingface`. O ISO Redump do IA
>   (`(USA) (Disc 2)`, ~6,1 GiB, sem o Disco 1), que era a premissa do roteiro, nunca e baixado por este caminho.
>
> ## O mesmo caminho na lane (4bdca834, com TASK-0038), so informativo
>
> Backend: `C:\projects\.pg-xbox360\lanes\wt-5\dist\godsend-windows-x64.exe` (build do helper + `renderer:build`).
> Observado: `Ready` "Gravado no dispositivo!" (sem o aviso generico), os mesmos 4 pacotes em `dest-lane`
> (`lane-dest-content.txt`). O log (`lane-backend-log.txt`) tem `conteúdo de instalação do Disco 1 gravado neste job
> (Content/0000000000000000/5345085E/00000002)`. A entrada nova de `mandatoryInstallDiscs` esta ativa no app e nao recusa
> a release ZTM completa: e uma regressao boa, mas nao prova que o `Error` aparece quando o Disco 1 falta.
>
> ## O que nao rodou
>
> T3 (Disco 1 + Disco 2 `(USA, Europe)`, `(USA) (Disc 2)` de novo, zip PT-BR, `go test`, `test:safety`): nao rodou.
> Sem controle positivo, a Aceitacao ja reprova. A TASK-0038 registrou `go test ./...` verde e a mutacao (7 de 8 testes
> falham sem a entrada).
>
> ## Para a correcao (planning)
>
> O defeito existe no codigo da base: `RequiresMandatoryInstallDisc(0x5345085E)` era `false`, e a sonda da revisao da
> TASK-0038 entrega o Disco 2 real sem o Disco 1 com `err=nil`. Mas o roteiro precisa de um caminho de usuario que entregue
> um Disco 2 do Alien **sem** o `Content/` do Disco 1, e o card "Alien Isolation" -> `(USA)` cai na ZTM completa. A
> correcao tem de achar esse caminho e reescrever o T2 com ele (candidatos ainda nao provados: o `(USA, Europe) (Disc 2)`
> sozinho; uma release de Disco 2 que o provedor `huggingface` nao case; ou a fonte Minerva/IA quando o HF falha). Se nao
> houver caminho de usuario que reproduza, o planning decide como a demanda fecha.

## Modo lote

Esta task vai ao dev nesta mesma execução e a demanda volta ao próximo lote de Aceitação. Investigue antes de corrigir: a causa pode estar no commit de OUTRA demanda da execução (`git log --oneline f295f84692..HEAD`). Se estiver, não corrija aqui: abra um `achado` com a evidência e feche com `blocked --note` dizendo qual commit e de qual demanda.
