---
motivo: "Hipotese refutada: no FtpDll.xex da Aurora que acompanha o app, o LIST imprime o tamanho sem sinal (%13u); so o SIZE imprime com sinal (%d). Com a linha crua da Aurora, o arquivo de 3 GB aparece na lista e acompanha o jogo ao mover. Nenhuma mudanca de codigo."
---

# Bug: por FTP, um arquivo de 2 GiB ou mais pode sumir da listagem, porque a biblioteca descarta em silêncio a linha com tamanho negativo (investigação)

- **Detectado em:** 2026-12-30 23:57 (UTC-3) (teste local, durante a correção de [[ftp-arquivo-de-2-gib-ou-mais-e-dado-como-incompleto-porque-o-size-volta-negativo_2026-12-30T15-40]])
- **Origem:** `github.com/jlaffaye/ftp@v0.2.0` (`parse.go::setSize`, `ftp.go::List`), usada por `src/server/infrastructure/ftp/manager.go`,
  `services/content/content.go` e `services/pipeline/companion_content.go`
- **Errors (serviço):** nenhum conhecido
- **Classe:** hipótese, **descartada em 2026-12-31**: a Aurora não manda tamanho negativo no `LIST`
- **Severidade:** P2 se confirmado. Mover um jogo entre unidades terminaria em "Done" com o arquivo grande faltando no destino
- **Complexidade:** alta pelo critério do `docs/bugs/aberto/README.md` (FTP com o console)
- **Versões:** código da 2.12.172
- **Reincidência:** primeira vez. Busca em `docs/bugs`, `docs/backlog` e `docs/features` por `ParseUint` e por listagem com tamanho negativo sem outro resultado

## Sintoma (previsto, não observado)

O arquivo está no console e o app age como se não estivesse, sem erro nenhum.

## Causa raiz

Provado: `setSize` usa `strconv.ParseUint`, que recusa `-1262084096`. `List` só guarda a linha quando não há erro e não avisa que descartou. Com um servidor falso que lista
`pequeno.bin` (100 bytes) e `grande.bin` (`-1262084096`), `List` devolve só `pequeno.bin`, com `err=nil`. Com `3032883200`, devolve os dois.

**Não medido até 2026-12-30:** o que o console escreve no `LIST`. Um console já respondeu assim ao `SIZE` (erro 17988), mas são comandos diferentes. Medido em seguida: ver
"Resultado".

Se for negativo também ali (efeitos lidos no código, não executados):

- `manager.go::doMoveGame`: `downloadDirTracked` pula o arquivo, o destino fica sem ele e o trabalho termina em `Ready`. A origem perde os outros arquivos; a falha ao apagar
  a pasta só vai para o log.
- `companion_content.go::ftpInstallSetProblem` (GTA V e Alien: Isolation): o pacote grande conta como ausente, e o disco jogável é recusado por falta do disco de instalação.
- `content.go::ScanInstalledContent`: tamanho e quantidade de DLC a menos.

## Como reproduzir

Num console com um arquivo de 2 GiB ou mais, listar a pasta pelo app (`/ftp/list`) e com um cliente FTP que mostre a resposta crua do `LIST`.

## Resultado (2026-12-31): o `LIST` da Aurora é positivo

Medido no servidor FTP da Aurora que o app grava no pendrive, `src/electron-app/assets/badavatar-1.3/Aurora/Plugins/FtpDll.xex` (200.704 bytes, sha256 `4546fcd1...6bfda6`,
igual à cópia de `apps/Aurora`). O XEX foi decifrado numa pasta temporária, e a tabela de comandos dele aponta para o código de cada um:

| Comando | Endereço | O que faz com os 32 bits baixos do tamanho |
|---|---|---|
| `SIZE` | `0x85012578` | imprime com `%d`, **com** sinal |
| `LIST` / `NLST` | `0x85010fa0` → `0x85010bb8` | imprime com `%13u`, **sem** sinal: `%c%c%c%c%c%c%c%c%c%c   1 root root %13u %s %s` |

Os dois trechos foram executados num interpretador de PowerPC, com o tamanho posto na memória e a resposta capturada na entrada do `send`:

| Tamanho | `SIZE` | `LIST` |
|---|---|---|
| 100 | `213 100` | `-rwxrwxrwx   1 root root           100 Dec 30 15:40 EE6AD050` |
| 2147483648 | `213 -2147483648` | `-rwxrwxrwx   1 root root    2147483648 Dec 30 15:40 EE6AD050` |
| 3032883200 | `213 -1262084096` | `-rwxrwxrwx   1 root root    3032883200 Dec 30 15:40 EE6AD050` |
| 4294967295 | `213 -1` | `-rwxrwxrwx   1 root root    4294967295 Dec 30 15:40 EE6AD050` |

O `-1262084096` é o número exato do erro 17988: a resposta daquele console bate com a deste servidor, cujo `LIST` é correto.

No app, com um servidor falso que manda essas linhas (`go test -overlay`, nada ficou na árvore):

| Linha do `LIST` | `Manager.List` | `remoteDirSize` | `doMoveGame` |
|---|---|---|---|
| da Aurora, sem sinal | os dois arquivos, o grande com 3032883200 | 3032883300 | os dois chegam ao destino |
| com sinal (a hipótese) | só o pequeno | 100 | o grande fica para trás, estado `Ready` |

A segunda linha mostra que o teste enxergaria o defeito. Ele só não acontece porque a Aurora não escreve assim.

- O app usa mesmo o `LIST`: o `FEAT` da Aurora só anuncia `XCRC`, `CDUP` e `UTF8`, e a biblioteca só troca para `MLSD` quando há `MLST`.
- Arquivo ausente no `SIZE` dá `550 File not found`. Neste servidor, `-1` só sai para um arquivo de 4.294.967.295 bytes.

### O que não foi medido

- Nenhum console ligado foi usado; o app nesta máquina não tem IP de console salvo.
- Outras versões da Aurora e outros painéis com FTP. Se aparecer um caso, reabrir com a linha crua do `LIST`.

### Achado separado

A tarefa 2 pedia que `doMoveGame` conferisse o destino antes de apagar a origem. Isso falta de verdade, por outro motivo:
[[ftp-mover-jogo-apaga-a-origem-quando-a-copia-chega-incompleta_2026-12-31T01-55]].

## Tarefas propostas

1. Obter a linha crua do `LIST` para um arquivo de 2 GiB ou mais. Se vier positiva, mover para `descartado/`. **Feita: positiva.**
2. Se vier negativa, tratar o tamanho antes do parser. **Não se aplica.**

## Critérios para fechar

- [x] Linha crua do `LIST` registrada aqui (do binário da Aurora executado, não de um console ligado)
- [x] Hipótese refutada: arquivo de 2 GiB ou mais aparece na listagem e acompanha o jogo ao mover (servidor falso com a linha da Aurora)
