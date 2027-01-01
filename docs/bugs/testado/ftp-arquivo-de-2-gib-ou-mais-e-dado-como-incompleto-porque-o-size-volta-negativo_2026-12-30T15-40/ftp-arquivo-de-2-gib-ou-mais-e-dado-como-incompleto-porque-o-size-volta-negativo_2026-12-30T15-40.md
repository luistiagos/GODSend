---
casador: {texto: "destino tem -", componente: "xbox-360-companion/pipeline"}
movido_por: agente - 2026-12-30 - "corrigido e testado fora do motor na 2.12.172; falta publicar"
---

# Bug: por FTP, um arquivo de 2 GiB ou mais chega inteiro e o app diz "upload incompleto", porque o console responde o tamanho negativo

- **Detectado em:** 2026-12-30 15:40 (UTC-3) (telemetria de produção)
- **Origem:** `xbox-360-companion/pipeline` (`src/server/infrastructure/ftp/client.go::UploadFile`)
- **Errors (serviço):** 17988 (1 ocorrência)
- **Classe:** falha funcional
- **Severidade:** P2 - Médio. O jogo nunca termina de instalar por FTP, e cada tentativa envia os gigabytes duas vezes.
- **Complexidade:** alta pelo critério do `docs/bugs/aberto/README.md` (FTP com o console); a mudança em si é pequena.
- **Versões:** 2.12.166. O trecho continua igual no HEAD `aed1d591`. Corrigido na 2.12.172.
- **Reincidência:** primeira vez. Busca em `docs/bugs`, `docs/backlog` e `docs/features` por "destino tem -" sem resultado.

## Sintoma

"Tom Clancy's Splinter Cell Blacklist + DLC + Dublagem PT-BR", destino FTP:

```
huggingface: transferir disco de instalação (TitleID 555308B6): upload incompleto de EE6AD050002B5EEB981B7E5A0F7F7B6F90F85B8855:
destino tem -1262084096 bytes; esperado 3032883200
```

## Causa raiz

O tamanho respondido é o tamanho certo lido como inteiro de 32 bits com sinal:

```
-1262084096 + 4294967296 (2^32) = 3032883200 = tamanho esperado
```

- `client.go::UploadFile` (l. 224-230) chama `conn.FileSize` depois do `STOR` e compara com o tamanho local.
- A biblioteca (`github.com/jlaffaye/ftp@v0.2.0`, `ftp.go:820`) faz `strconv.ParseInt(msg, 10, 64)` do texto recebido. O sinal
  negativo já vem do servidor FTP do console.
- `client.go::UploadWithRetry` (l. 237-254) trata isso como falha de envio: reconecta e manda o arquivo inteiro de novo, com o mesmo fim.

Atinge qualquer arquivo de 2 GiB até 4 GiB enviado por `UploadFile`: além de `UploadWithRetry` (`client.go:429`, `477`, `540`), os
pacotes de `digital.go:496`, `content.go:1073` e `1183`, e `rom.go:129`. `manager.go::remoteFileSize` (l. 1140) usa o mesmo valor para o progresso.

**Não medido:** qual servidor FTP respondeu (a Aurora é a hipótese; o log do provedor não traz o banner) e se todos fazem o mesmo.

## Como reproduzir

Servidor FTP de teste (já existe um em `src/server/infrastructure/ftp/transfer_xex_test.go`) que responde ao `SIZE` com o valor em
`int32`. Enviar um arquivo esparso de 3 GiB, ou isolar a comparação numa função e testar só os números acima.

## Análise antes da correção (2026-12-30)

Aberto no HEAD `43e0bbe9`:

- `client.go::UploadFile`: única comparação de tamanho do envio. Diferente, devolve erro; em `UploadWithRetry` isso vira um segundo envio inteiro, e em `digital.go`,
  `content.go` e `rom.go` vira falha direta.
- `manager.go::Size` (rota `/ftp/size`), `::runBatchOps` (`op: size`) e `::remoteFileSize`: devolvem o valor cru. Não há outra chamada de `FileSize` em `src/server`.
- `op: size` é lido pelo Electron em `auroraLibraryHandlers.ts`, `autoSyncService.ts`, `auroraVisualService.ts` e `auroraAssetHandlers.ts`. Nos dois primeiros, tamanho
  menor que zero quer dizer "banco não encontrado" e dispara a busca da pasta da Aurora.

Resposta de um servidor FTP falso, lida pela `jlaffaye/ftp@v0.2.0` com as mesmas opções do app:

| Servidor diz | `FileSize` devolve | `List` devolve |
|---|---|---|
| `3032883200` | `3032883200` | o arquivo, com `3032883200` |
| `-1262084096` | `-1262084096`, sem erro | **o arquivo some da lista**, sem erro |
| `-1` | `-1`, sem erro | o arquivo some da lista, sem erro |

- **`-1` fica como está.** É o que o `GetFileSize` do Win32 devolve quando falha. Somar 2^32 faria um arquivo ausente parecer ter 4 GiB, e a busca da pasta da Aurora não
  rodaria. Custo: um arquivo de exatamente 4.294.967.295 bytes, o máximo do FAT32, continua recusado. Como a Aurora responde por arquivo ausente **não foi medido**.
- **Descartado:** comparar só os 32 bits baixos em `UploadFile`. Resolve o envio, mas deixa `manager.go` com o valor negativo.
- **Fora deste bug:** o `List`. É outro ponto (o parser da biblioteca), com outro efeito, e não se sabe se o console também manda negativo ali. Registrado em
  [[ftp-listagem-omite-arquivo-de-2-gib-ou-mais-investigacao_2026-12-30T23-57]].

## Tarefas

1. `client.go`: função única que lê o `SIZE` e soma 2^32 quando vier menor que -1; usar em `UploadFile`. Teste: arquivo de 3.032.883.200 bytes com o servidor respondendo
   em `int32` termina com um só `STOR`; `-1262084096` com outro tamanho esperado, `-1` e `0` continuam "upload incompleto".
2. `manager.go::Size`, `::runBatchOps` e `::remoteFileSize`: a mesma função. Teste: `-1262084096` vira `3032883200` nos três, e `-1` continua `-1`.

## Correção (2026-12-30, 2.12.172)

As duas tarefas, como planejadas. `client.go::ftpFileSize` lê o `SIZE` e soma 2^32 quando o valor é menor que -1. É a única chamada de `FileSize` em `src/server`, usada
por `UploadFile`, `Manager.Size`, `runBatchOps` e `remoteFileSize`.

### Verificação

- Testes novos em `signed_size_test.go`. Sem a correção os três falham, e o do arquivo de 3 GB repete a telemetria: `destino tem -1262084096 bytes; esperado 3032883200`,
  depois de dois envios inteiros. Com ela passam, com um envio só. Esse teste leva uns 7 s e grava 3 GB no Temp; `go test -short` o pula.
- Prova descartável por `TransferContent`, o caminho deste erro (`companion_content.go:291`), com o nome e o tamanho do arquivo do cliente: 1 envio, aceito. Com 512 MB a
  menos no console: `destino tem 2496012288 bytes; esperado 3032883200`, recusado.
- `go test -count=1 ./...` sem falha. `build:server`, `tsc` e `renderer:typecheck` com saída 0.
- Electron, que só mudou de versão: 776 testes em 89 arquivos. Um (`autoUpdate`, "diagnóstico em copy-failed") falhou com quatro partes ao mesmo tempo; o arquivo dele,
  sozinho, passou 28 de 28.

### O que não foi provado

Nenhum console foi usado: o servidor FTP é falso. Não se sabe qual servidor respondeu ao cliente nem o que ele responde por arquivo ausente.

## Critérios para fechar

- [x] Arquivo entre 2 e 4 GiB termina por FTP, com um só envio (servidor falso)
- [x] Envio cortado de verdade continua recusado (servidor falso)
- [ ] 2.12.172 publicada
- [ ] Um cliente ou o dono instala por FTP, num console, um jogo com arquivo de 2 GiB ou mais
