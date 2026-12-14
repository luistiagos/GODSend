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
