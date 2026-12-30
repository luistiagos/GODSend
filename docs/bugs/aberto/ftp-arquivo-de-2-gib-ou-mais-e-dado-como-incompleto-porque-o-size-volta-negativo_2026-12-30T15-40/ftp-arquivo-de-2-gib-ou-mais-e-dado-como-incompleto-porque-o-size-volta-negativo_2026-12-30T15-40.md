---
casador: {texto: "destino tem -", componente: "xbox-360-companion/pipeline"}
---

# Bug: por FTP, um arquivo de 2 GiB ou mais chega inteiro e o app diz "upload incompleto", porque o console responde o tamanho negativo

- **Detectado em:** 2026-12-30 15:40 (UTC-3) (telemetria de produção)
- **Origem:** `xbox-360-companion/pipeline` (`src/server/infrastructure/ftp/client.go::UploadFile`)
- **Errors (serviço):** 17988 (1 ocorrência)
- **Classe:** falha funcional
- **Severidade:** P2 - Médio. O jogo nunca termina de instalar por FTP, e cada tentativa envia os gigabytes duas vezes.
- **Complexidade:** alta pelo critério do `docs/bugs/aberto/README.md` (FTP com o console); a mudança em si é pequena.
- **Versões:** 2.12.166. O trecho continua igual no HEAD `aed1d591`.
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

## Tarefas propostas

1. `client.go::UploadFile`: quando o `SIZE` vier negativo, somar 2^32 antes de comparar. Teste: `-1262084096` com esperado `3032883200` é
   aceito; `-1262084096` com esperado diferente continua "upload incompleto"; `0` continua erro.
2. Usar a mesma conversão em `manager.go` (l. 275, 548, 1141).

## Critérios para fechar

- [ ] Arquivo entre 2 e 4 GiB termina por FTP, com um só envio
- [ ] Envio cortado de verdade continua recusado
