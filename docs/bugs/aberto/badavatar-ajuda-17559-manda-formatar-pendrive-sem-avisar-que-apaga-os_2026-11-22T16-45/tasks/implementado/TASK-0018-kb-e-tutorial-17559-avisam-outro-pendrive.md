---
tipo: implementacao
demandas: [badavatar-ajuda-17559-manda-formatar-pendrive-sem-avisar-que-apaga-os_2026-11-22T16-45]
depende_de: []
---
# KB de suporte e tutorial do leigo: a instrução da 17559 avisa para usar outro pendrive e o limite de 32 GB

## Objetivo

Variante irmã do bug (ampliação): as docs de suporte e o tutorial deste repo repetem a instrução da ajuda do app
("extraia o ZIP na raiz de um pendrive formatado em FAT32") sem dizer que deve ser **outro** pendrive nem que o
Windows só faz FAT32 até 32 GB. Foram escritas junto com a ajuda na 2.12.118 (`CHANGELOG.md:324-327`). Ver o doc do
bug, Planejamento.

## O que mudar

- `docs/SUPPORT_AGENT_KB.md` e `docs/BASE_CONHECIMENTO_SUPORTE_WHATSAPP.md`, resposta pronta "❓ 1. Os
  perfis/avatares do meu console travado estão cinzas", passo 2 (linha ~221): usar **outro** pendrive, não o do
  BadAvatar (formatar apaga os jogos e o BadAvatar); o Windows só formata FAT32 até 32 GB (acima só exFAT/NTFS, que o
  Xbox mostra como "Não Formatado"); quem só tem o pendrive do BadAvatar copia antes para o computador o que quer
  guardar. Os blocos das linhas 200-240 dos dois arquivos são idênticos hoje e devem continuar idênticos. O passo 4
  ("execute o preparador do Xbox Companion novamente no pendrive") passa a dizer "no pendrive do BadAvatar", para não
  sugerir o pendrive da atualização.
- `docs/tutorial_usuario_leigo.md`, FAQ "Os perfis ou avatares do meu console travado estão cinzas" (linha ~116):
  mesma correção em uma frase.

Não escrever que dá para usar o mesmo pendrive sem formatar, nem formatar pelo "Formatar antes" do Companion ou pelo
Xbox (não provado; doc, Hipóteses descartadas). Entrada no `CHANGELOG.md` (`[Unreleased]`) pode ser a mesma da task da
ajuda, se já integrada, acrescentando os arquivos.

## Teste que prova

Sem código: a prova é textual.
- `grep -n "outro pendrive" docs/SUPPORT_AGENT_KB.md docs/BASE_CONHECIMENTO_SUPORTE_WHATSAPP.md docs/tutorial_usuario_leigo.md`
  -> uma linha em cada um;
- `grep -n "32 GB"` nos mesmos três -> uma linha em cada um;
- `diff <(sed -n 200,245p docs/SUPPORT_AGENT_KB.md) <(sed -n 200,245p docs/BASE_CONHECIMENTO_SUPORTE_WHATSAPP.md)` -> sem diferença.

## Plano de teste da task

Só os greps/diff acima (nenhum código, nenhum E2E próprio). A Aceitação não precisa repetir nada desta task.

## Correção (pipeline 20261214-1244, rodada 1)

- `docs/SUPPORT_AGENT_KB.md` e `docs/BASE_CONHECIMENTO_SUPORTE_WHATSAPP.md`, resposta pronta "❓ 1" (avatares cinzas): passo 2 manda usar **outro pendrive** (formatar apaga jogos e BadAvatar; copiar antes o que quer guardar), FAT32 só até 32 GB no Windows (acima exFAT/NTFS = "Não Formatado" no Xbox); passo 4 diz "no pendrive do BadAvatar".
- `docs/tutorial_usuario_leigo.md`, FAQ dos avatares cinzas: a mesma correção em uma frase.
- CHANGELOG não tocado (fora da reserva; a entrada da task da ajuda cobre o bug).

## Validacao

O grep literal do plano não dá "uma linha" porque já havia ocorrências fora do bloco (`outro pendrive/HD` na linha 321 das KBs; `recomendado 32 GB ou mais` nas linhas 46/85 das KBs e 31 do tutorial). Grep do texto novo:
- `grep -c 'outro pendrive,\|outro pendrive\*\*' <arq>` -> 1 / 1 / 1 (KB, BASE, tutorial)
- `grep -c 'até 32 GB' <arq>` -> 1 / 1 / 1
- `diff <(sed -n 200,245p docs/SUPPORT_AGENT_KB.md) <(sed -n 200,245p docs/BASE_CONHECIMENTO_SUPORTE_WHATSAPP.md)` -> vazio

## Estado

Feito: os 3 docs e a validação (e42c36b1). `entregar` recusou (saída 2): ver ## Bloqueio.

## Bloqueio

- Motivo: a task é `implementacao`, mas toda a correção está em `docs/` (os 3 arquivos reservados). `pipeline.py::conferir_branch` (exige_codigo=True no `entregar`) descarta `docs/` e recusa com "nenhum commit de codigo no branch"; `task-done` só aceita `analise`/`processo`. Não há arquivo fora de `docs/` para mexer.
- Tentado: `entregar --bug TASK-0018` -> saída 2 com a mensagem acima.
- O que destrava: nada no conteúdo; o `blocked` integra os docs, que são a correção inteira e já estão validados (## Validacao). Basta o dono/motor tratar a task como concluída (ou reclassificá-la como `processo` e rodar `task-done`). No planejamento, tasks só de `docs/` deveriam sair como `processo`.

## Conclusão

Dada por concluída pelo dono em 2026-12-14: a correção (só `docs/`) já está em origin/main desde 45b7a209 e foi validada (## Validacao).
