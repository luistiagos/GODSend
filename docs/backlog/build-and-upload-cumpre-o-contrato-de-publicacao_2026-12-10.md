# Backlog: o `build-and-upload.ps1` cumpre o contrato de publicação (tag e verificação)

- **Estado:** implementado em 2026-12-16 (ver a revisão no fim). Falta a prova: a próxima publicação do dono.
- **Data:** 2026-12-10
- **Origem:** contrato de publicação (EARS-17, decisão D6 do dono) da change
  `docs/modules/chatbot-whatsapp/changes/2026-12-10-problema-corrigido-pela-publicacao/` do digitalstoregamesproject
  (T7). É a 4ª das 6 demandas da T7. As outras: pipeline-global (`7e9c0d7`), retrobatnew (`88ec3af6`), Lemuroid
  (`fffdae1`), PS2Companion e ARMSX2-forkv2.
- **Componente:** `build-and-upload.ps1` (PASSO 4/4 e RESUMO).

## Por que

A tela de problemas conhecidos do DSG (`admarea.digitalstoregames.com/whatsapp-problemas`) leva um problema a
`corrigido` com a versão quando o bug ligado a ele foi publicado. A verificação
(`.claude/skills/problemas-corrigidos/scripts/problemas_corrigidos.py` no DSG) acha a versão pela **menor tag
`publicado/<versão>` que contém todos os commits de código que citam o doc do bug** (`menor_tag_publicada`, `git tag
--contains`). Medido em 2026-12-10: este repositório não tem nenhuma tag `publicado/*` (`git tag` -> só
`arquivo/version2`). Hoje a versão sai da prosa do doc (`Corrigido em: 2.12.149`), que nem sempre existe e não prova que
a versão foi ao ar: o `package.json` está em `2.12.149` e o `version.json` público anuncia `2.12.145` (releaseDate
2026-12-09). Decisão do dono (D6): "Em qualquer lugar posso publicar por fora da skill de pipeline". Publicar deixa o
mesmo rastro em qualquer via.

## O contrato (EARS-17), na parte que vale para o layout antigo

QUANDO o `build-and-upload.ps1` termina uma publicação com sucesso, ele DEVE, nesta ordem:

1. pôr a tag anotada `publicado/<VERSION>` no commit publicado e enviá-la ao remoto (`origin`). Tag que já existe no
   mesmo commit: segue. Tag que existe noutro commit: aviso, e o passo 3 não roda (nunca se move tag publicada);
2. (não se aplica: sem pipeline aqui, não há gerador);
3. rodar `python "$HOME\.claude\skills\problemas-corrigidos\scripts\problemas_corrigidos.py" --executar --gatilho
   xbox360-companion`. Saída 0 = rodou; outra = aviso. Arquivo ausente: aviso "verificação não instalada nesta
   máquina: rode o `scripts/bootstrap-maquina.ps1` do retrobatnew", e a publicação segue.

A falha de (1) no push ou de (3) só gera aviso e nunca muda o código de saída da publicação, que já saiu. Publicação
que falhou não põe tag. `-DryRun` não põe tag nem roda a verificação.

## As três perguntas do D6, respondidas pela leitura do script (2026-12-10, `277a0eb`)

1. **Qual é o commit publicado, e o script já cria tag?** Não cria tag nem commita nada. Não há bump: `$VERSION` é lido
   do `package.json` (`.version`), e a versão sobe nos próprios commits de correção (ex.: `ecb0e05`, "(2.12.149, chamado
   #473)"). Então o commit publicado é o `HEAD` do build, desde que a árvore esteja limpa nos arquivos que entram no
   portable. O build compila a árvore de trabalho: código não commitado entra no `.exe` e não entra na tag. Isso só
   atrasa a versão de um fix (a tag seguinte o contém), nunca a adianta.
2. **De onde sai a versão?** Do `package.json` da raiz (`2.12.149` hoje), a mesma que vai no nome do portable e no
   `version.json`. A tag é `publicado/2.12.149`.
3. **Em que ponto a publicação já saiu?** No PASSO 4/4, depois do `Invoke-R2Rclone ... copyto` do `version.json` (as
   duas cópias) e do "OK: version.json publicado". Daí em diante todo app avisa a atualização. A conferência pela URL
   pública só **avisa** (cache de borda), não falha, então o contrato roda mesmo com ela em aviso. Com `-SkipR2` não há
   anúncio (PASSO 3 e 4 SKIPPED), e o contrato não roda: subir só ao HuggingFace não é publicar. Publicar só `-Arch
   ia32` é publicação: o x64 anunciado não muda, mas a versão do 32 bits sim; a tag é a mesma `publicado/<VERSION>`.

## Decisões do dono (2026-12-10)

- **A tag vai no `HEAD`.** O script não commita nada. Árvore suja (`git status --porcelain` com arquivo rastreado
  mudado) não impede a tag: ela sai no `HEAD`, e o aviso lista os arquivos. Código sem commit entra no `.exe` e não
  na tag, o que só atrasa a versão de um fix na verificação (a tag seguinte o contém), nunca a adianta.
- **A verificação se acha por caminho fixo, sem configuração por máquina** (nem `.env`, nem `build.properties`, nem
  variável de ambiente): `$HOME\.claude\skills\problemas-corrigidos`, uma junction para o DSG que o
  `scripts/bootstrap-maquina.ps1` do retrobatnew cria (demanda de lá:
  `docs/manutencao/aberto/bootstrap-liga-a-verificacao-de-problemas-do-dsg-no-perfil_2026-12-10/`, `242b4742`). Este
  script só confere se o arquivo existe.

## Perguntas para a sessão de implementação
- **`-SkipBuild` (republicar o mesmo portable):** a versão é a do `package.json` atual; se a tag já existe no `HEAD`,
  segue; se existe noutro commit, aviso e pula o passo 3.
- **Ordem de `-Arch all`:** x64 e ia32 saem no mesmo PASSO 4; uma tag só, depois dos dois.

## Tasks (sugestão)

- **T1 — implementação:** função pura que decide pelo estado do git (tag ausente / no mesmo commit / noutro commit,
  árvore limpa ou suja) entre "taguear", "seguir", "avisar"; chamada no fim do PASSO 4/4 só quando o anúncio saiu e
  sem `-DryRun`; depois, o passo 3 com aviso em erro. Casos negativos: `-SkipR2` e `-DryRun` não põem tag; tag noutro
  commit não move e pula a verificação; falha do push da tag ou da verificação não muda a saída.
- **Prova:** a primeira publicação real do dono: `git ls-remote --tags origin "publicado/<v>"` mostra a tag; o terminal
  mostra o resumo da verificação do DSG ("N mudaram, M divergencia(s)").

## Revisão de 2026-12-16 (dono aprovou a implementação)

O que mudou desde 2026-12-10: o repositório migrou para o layout do pipeline, então o passo 2 (gerador) passou a valer; e o
`build-and-upload.ps1` passou a subir a versão sozinho, então precisa commitar o número. Substitui "a tag vai no HEAD".

Símbolos abertos:
- `pipeline.py::gerar_docs` / `executar_movimentos`: `git mv` pela evidência das tags `publicado/*`, reescreve README/STATUS e
  nunca commita. `ledger_do_gerar`: execução aberta do pipeline -> saída 2 antes de escrever.
- `problemas_corrigidos.py::rodar`: lê as pastas do disco; saída 1 se algo falhou.

Desenho:
1. O número é commitado **antes do build** (só os 4 arquivos, por caminho, e só se estavam limpos). O commit publicado é o
   `HEAD` do início do build: outra sessão pode commitar durante o build, e a tag no `HEAD` do fim afirmaria uma correção
   que não está no `.exe`. Com `-SkipBuild`, é o último commit do `package.json` (o portable saiu dele ou de depois).
2. Depois do anúncio: tag `publicado/<v>` (noutro commit: avisa e para) -> gerador -> commit de `docs/` -> push da `main` e
   da tag -> verificação de problemas.
3. `docs/` com mudança não commitada: pula o gerador, para não levar trabalho de outra sessão no commit.
4. Fora da `main`: nada disso roda. Qualquer falha só avisa.

Tasks: T1 `build-and-upload.ps1::Get-ReleaseCommit`/`Complete-Release`; teste
`src/electron-app/tests/unit/publishContract.test.cjs` (repositório temporário com remoto local e ferramentas falsas). Prova:
a publicação da 2.12.152.
