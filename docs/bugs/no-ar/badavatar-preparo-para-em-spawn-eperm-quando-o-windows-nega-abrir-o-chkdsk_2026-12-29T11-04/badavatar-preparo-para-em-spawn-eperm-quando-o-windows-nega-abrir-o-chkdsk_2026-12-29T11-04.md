---
fecha_por: prova
casador: {texto: "spawn EPERM", componente: "xbox-360-companion/electron-main"}
movido_por: gerador - 2026-12-30 - "publicado/2.12.170 contem o movimento para testado/ e os commits que citam a demanda"
versao_minima: 2.12.170
---
# Bug: o preparo sem formatar para em "spawn EPERM" quando o Windows nega abrir o CHKDSK, uma checagem que deveria ser ignorada

- **Detectado em:** 2026-12-29 11:04 (chamado #687 do painel, sessão `28338211012707@lid`, conta 3844)
- **Problema:** #124
- **Origem:** telemetria + leitura de `src/electron-app/services/driveRepairService.ts::checkChkdskFatErrors`
- **Errors (serviço):** 18751 (este cliente), 16095, 16458, 16839
- **Classe:** falha funcional, causa provada
- **Severidade:** P2. Impede o preparo sem formatar de um pendrive já em FAT32; 4 ocorrências em 3 computadores
- **Complexidade:** baixa (um `try/catch` por ponto de `spawn`)
- **Versões:** 2.12.145, 2.12.151 e 2.12.166. A 2.12.168 é igual neste ponto; corrigido na 2.12.169, que não foi
  publicada, e completado na 2.12.170
- **Reincidência:** primeiro registro. Os 3 erros antigos foram fechados na triagem de 2026-12-23 como "acesso bloqueado pelo Windows ou
  antivírus (hipótese)", sem ver que o app deveria seguir adiante

## Sintoma

"Preparar pendrive/HD" sem "Formatar antes" para em "Conferindo o sistema de arquivos do pendrive… (3%)". Pelo código, a tela mostra
*"O Windows ou o antivírus bloqueou o acesso ao seu pendrive ou HD. Feche todas as pastas abertas dele..."*. O bloqueio foi no `chkdsk.exe` do
Windows, não no pendrive.

No #687 isso aconteceu às 18:55 (hora local) de 2026-12-28, na última tentativa registrada, depois de 14 falhas de outro bug:
[[badavatar-formatar-antes-falha-porque-o-windows-nao-devolve-a-particao-da-letra_2026-12-29T02-00]]. O cliente não relatou este erro na conversa.

## Evidência

Mesma pilha nas 4 ocorrências:

```
Error: spawn EPERM
    at ChildProcess.spawn (node:internal/child_process:441:11)
    at ...\services\driveRepairService.js
    at new Promise (<anonymous>)
    at checkChkdskFatErrors
    at async requireCleanFileSystem
    at async runFixedPreparation
```

| Erro | Data (UTC) | Versão | Modo | Computador |
|---|---|---|---|---|
| 16095 | 2026-12-08 21:11 | 2.12.145 | badavatar | A |
| 16458 | 2026-12-12 23:24 | 2.12.145 | rgh | A |
| 16839 | 2026-12-15 02:52 | 2.12.151 | badavatar | B |
| 18751 | 2026-12-28 21:55 | 2.12.166 | badavatar | C (#687) |

No 16095, o mesmo HD tinha sido preparado com sucesso no mesmo computador cerca de 28 minutos antes.

## Causa raiz (provada)

- O comentário de `checkChkdskFatErrors` promete devolver `null` com acesso negado, e `requireCleanFileSystem` trata `null` como "não deu para
  conferir, siga".
- A função só cobre o erro que chega por `child.on("error")` (`driveRepairService.ts:426`).
- No Node, `ChildProcess.spawn` só emite esse evento para `EACCES`, `EAGAIN`, `EMFILE`, `ENFILE` e `ENOENT`. Qualquer outro código, inclusive
  `EPERM`, é **lançado na hora**. Conferido no fonte do Node 24.19.0 (`ChildProcess.prototype.spawn.toString()`); a pilha de produção
  (Node 24.16.0 no Electron) mostra o mesmo.
- O lançamento acontece em `spawn(...)` (linha 358), antes de o `on("error")` existir. Dentro do `new Promise`, vira rejeição e derruba o preparo.
- `isVolumeDirty` (linha 218) tem o mesmo padrão com o PowerShell. Nenhuma ocorrência medida ali.
- **Reproduzido em 2026-12-29** com o código atual transpilado e um `spawn` que lança `EPERM`: `checkChkdskFatErrors` e `isVolumeDirty`
  rejeitam com `spawn EPERM`, em vez de devolver `null`.
- Os testes não pegam: "acesso negado ou falha antes de inspecionar FAT32 retorna null" usa um `spawn` falso que nunca lança.

## Não provado

Quem nega a abertura do `chkdsk.exe` (antivírus, política do Windows ou outro). A correção não depende disso.

## Escopo — o que NÃO é este bug

- `Get-Partition` sem a partição em "Formatar antes": outro bug, link acima.
- 16736 e 16737, agrupados como "eperm" em 2026-12-23: não contêm `spawn EPERM`; não foram abertos aqui.
- `repairDrive` (linha 480), botão "Reparar (CHKDSK)": ali o CHKDSK é a própria função, e parar com erro é o correto.

## Tarefas propostas

1. `driveRepairService.ts::checkChkdskFatErrors`: cobrir o `spawn` com `try/catch`, registrar no log do app e resolver `null`. Teste em
   `tests/unit/driveRepairService.test.cjs`: `childProcess.spawn` que **lança** `EPERM` devolve `null`; hoje rejeita.
2. `driveRepairService.ts::isVolumeDirty`: o mesmo tratamento e o mesmo teste.
3. `requireCleanFileSystem` com as duas checagens em `null` e nenhuma entrada ilegível: o preparo segue.

## Análise antes da correção (2026-12-29)

- `driveRepairService.ts::checkChkdskFatErrors` e `::isVolumeDirty`: `async`, devolvem `null` quando não conseguem conferir. O `spawn` fica
  dentro do executor da Promise, então o que ele lança vira rejeição da própria Promise.
- `fixedBadAvatarPreparationService.ts::requireCleanFileSystem`: com as duas em `null` e nenhuma entrada ilegível, retorna sem erro.
- `::diagnoseDrive` (linha 90) e `::repairDrive` (linha 480) têm o mesmo `spawn`, mas são ações pedidas pelo usuário. Ficaram como estão.
- **Descartado:** `try/catch` em volta de cada `spawn`. Um `.catch` na Promise cobre o mesmo caso sem mudar o corpo das funções.

## Correção (2026-12-29, v2.12.169)

- As duas funções ganharam `.catch`: gravam a falha no log do app e devolvem `null`.
- Consequência: quando o Windows nega o CHKDSK, um dano na FAT que só ele veria deixa de ser detectado antes do preparo. Já era assim para os
  outros motivos de `null` (acesso negado na saída, tempo esgotado).

### Verificação

Cópia isolada do commit `9e83718a`, porque havia outra sessão editando a árvore:

- Testes novos sem a correção: 3 falhas de 23 em `driveRepairService.test.cjs`, as três deste bug.
- Com a correção: 23/23.
- `tsc --noEmit`: sem erro.
- Suíte unitária (687 testes): 18 falhas na 1ª rodada, por arquivos que faltavam na cópia ou por tempo. Repetidos os 9 arquivos com a cópia completa,
  restaram 2, ambas em `autoUpdate.test.cjs` (39 s e 50 s, máquina com CPU em 100%). Esse teste não carrega `driveRepairService`. Não foi medido se
  elas passam com a máquina livre.
- Não testado: um Windows real negando o `chkdsk.exe`. A negação foi simulada no `spawn`.

## Ajuste antes de publicar (2026-12-29, v2.12.170)

A 2.12.169 não foi publicada. A revisão dela mostrou que a correção acima estava incompleta: faltava o `reg.exe`.

### Análise

- `driveRepairService.ts::checkChkdskFatErrors` espera `windowsAnsiCodePage.ts::windowsAnsiCodePage` (linha 352) **antes** da Promise protegida pelo
  `.catch`.
- `windowsAnsiCodePage` abre o `reg.exe` com `execFile` dentro de um `new Promise` sem `.catch`. O `execFile` do Node usa o mesmo `spawn`: `EPERM` é
  lançado na hora e a espera rejeita.
- A Promise fica guardada em `cachedCodePage`. Rejeitada uma vez, toda tentativa seguinte falha até o app ser fechado.
- `::repairDrive` (linha 483) espera a mesma função antes de abrir o CHKDSK e tem a mesma falha.

Reproduzido com `ChildProcess.prototype.spawn` lançando `EPERM` só para os programas escolhidos, com os módulos recarregados a cada caso e a letra `Q:`,
que não existe:

| O Windows nega | `checkChkdskFatErrors` na 2.12.169 |
|---|---|
| `chkdsk.exe` | `null`, o preparo segue |
| `reg.exe` | rejeita com `spawn EPERM`; a segunda chamada rejeita sem nem tentar abrir o `reg.exe` |
| os dois | rejeita com `spawn EPERM` |

- **Por que os testes não pegavam:** os três chamavam `windowsAnsiCodePage()` antes de simular a negação, e o valor já estava guardado.
- **Produção:** nenhuma das 4 ocorrências é este caso. A pilha das 4 sai de dentro de `checkChkdskFatErrors`, sem `windowsAnsiCodePage`.
- **Descartado:** tratar o erro nos dois chamadores (o próximo chamador esqueceria); não guardar o valor quando a leitura falha (abriria o programa negado
  a cada chamada, e a função já documenta 1252 para "não deu para ler").

**O que fazer**

1. `windowsAnsiCodePage.ts::windowsAnsiCodePage`: `.catch` que devolve `DEFAULT_ANSI_CODE_PAGE`. Teste em `tests/unit/windowsAnsiCodePage.test.cjs`:
   `reg.exe` negado devolve 1252; hoje rejeita.
2. `tests/unit/driveRepairService.test.cjs`: os testes deste bug passam a negar todos os programas, sem ler o valor antes.

### Correção e verificação

- `windowsAnsiCodePage` devolve 1252 quando o `reg.exe` não abre, e guarda essa resposta. Vale também para o "Reparar (CHKDSK)".
- Antes da correção: `windowsAnsiCodePage.test.cjs` 5 de 6, e os três testes deste bug 1 de 3, com `spawn EPERM`. Depois: 6 de 6 e 3 de 3.
- `driveRepairService.test.cjs` inteiro: 23 de 23.
- Suíte unitária completa numa cópia do commit `4052b0e6` com esta mudança: 758 de 759. A que falhou procura os programas do servidor já compilados, que
  ficam fora do git, e passa na pasta do projeto. `tsc`, `renderer:typecheck` e o teste de versão do Go: sem erro.
- Continua sem teste um Windows real negando os programas. A negação foi simulada no `spawn`.

## Critérios para fechar

- [x] Os testes das tarefas 1 e 2 falham antes da correção e passam depois
- [ ] Nenhum `spawn EPERM` novo do preparo em versão com a correção
