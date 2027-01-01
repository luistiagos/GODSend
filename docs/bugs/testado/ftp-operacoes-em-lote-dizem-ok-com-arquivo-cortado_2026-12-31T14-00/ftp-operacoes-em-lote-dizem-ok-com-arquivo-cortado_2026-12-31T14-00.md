---
fecha_por: dono
movido_por: agente - 2026-12-31 - "corrigido e testado fora do motor na 2.12.176; falta publicar"
---

# Bug: operações de FTP em lote (`/ftp/batch`) dizem que deu certo com o arquivo cortado

- **Detectado em:** 2026-12-31 14:00 (UTC-3) (teste local, durante a correção de [[ftp-backup-de-saves-e-envio-de-arquivos-dizem-pronto-com-copia-cortada_2026-12-31T12-06]])
- **Origem:** `src/server/infrastructure/ftp/manager.go::runBatchOps`
- **Errors (serviço):** nenhum conhecido; a telemetria não foi consultada
- **Classe:** data-corruption
- **Severidade:** P2, a confirmar na triagem: atinge capas, imagens e a cópia local do banco da Aurora, não saves nem jogos
- **Complexidade:** alta pelo critério do `docs/bugs/aberto/README.md` (FTP com o console)
- **Versões:** 2.12.174, ainda não publicada. Corrigido na 2.12.176
- **Reincidência:** mesma causa de [[ftp-backup-de-saves-e-envio-de-arquivos-dizem-pronto-com-copia-cortada_2026-12-31T12-06]] e [[ftp-mover-jogo-apaga-a-origem-quando-a-copia-chega-incompleta_2026-12-31T01-55]], em outro caminho

## Sintoma (reproduzido com servidor falso, não visto em cliente)

Arquivo de 1000 bytes, console falso (`move_game_test.go`) que entrega e grava só metade e responde `226`: `download`, `download_base64`, `upload` e `upload_base64` devolvem `ok=true` com 500 bytes.

## Causa raiz

`runBatchOps` só olha o erro do `io.Copy`/`Stor`. O erro do `Close` é ignorado e o tamanho não é comparado.

Quem usa: `auroraLibraryHandlers.ts` e `autoSyncService.ts` (`download` de `content.db` e `settings.db`; `upload_base64`), `auroraAssetHandlers.ts` (`upload_base64` de capas), `auroraVisualService.ts` e
`xboxFtpHandlers.ts` (`download_base64`).

O que cada tela faz com o arquivo cortado e o custo do `SIZE` a mais: medidos abaixo.

## Análise antes da correção (2026-12-31)

Aberto na árvore com 2.12.172 a 2.12.175 ainda sem commit (HEAD `43e0bbe9`).

### O que o código faz

- `manager.go::runBatchOps`: `download` cria o arquivo final direto (zera a cópia anterior) e ignora o `Close`; `download_base64` ignora o `Close`; `upload` e `upload_base64` só olham o erro do `Stor`.
- `manager.go::DownloadFile` e `::UploadSingleFile` já fazem certo desde a 2.12.174, mas abrem a própria conexão. O lote usa uma conexão só, então o miolo delas precisa receber a conexão.
- `auroraLibraryHandlers.ts` (`xbox:list-aurora-library`): baixa `content.db` e `settings.db` por cima do cache. Se o tamanho no console não mudou, a próxima abertura usa o cache sem baixar de novo.
- `auroraVisualService.ts::syncAuroraTitleVisualAssets`: guarda os tamanhos do console em `_sourceFingerprints` mesmo quando um download falhou. Na próxima vez os tamanhos batem e ele sai cedo: a imagem não é buscada de novo, nem com atualização forçada (a imagem que falta não está em `_contentHashes`).
- `auroraAssetHandlers.ts` (`xbox:upload-asset-to-console`): ícone e banner moram no mesmo `GL<TitleID>.asset`. Ele baixa o arquivo, troca uma imagem e grava tudo de volta. Download que falha é lido como "arquivo ainda não existe", e a outra imagem é apagada do console.
- `userFriendlyError.ts`: `Download content.db failed` vira "Não foi possível se conectar ao Xbox 360", mesmo quando o motivo é arquivo cortado.
- `xbox:fetch-covers` (lote com todas as capas) não é chamado por nenhuma tela: `git grep fetchXboxCovers -- src/electron-app/renderer` não acha nada.

### O que foi medido

Sobre o código sem correção (`go test -overlay`, nada na árvore), arquivo de 1000 bytes:

| Operação | Console corta e responde 226 | Console corta e responde 426 |
|---|---|---|
| `download` | `ok`, 500 bytes, **cópia anterior perdida** | `ok`, 500 bytes, **cópia anterior perdida** |
| `download_base64` | `ok`, 500 bytes | `ok`, 500 bytes |
| `upload` | `ok`, 500 bytes no console | erro cru do protocolo |
| `upload_base64` | `ok`, 500 bytes no console | erro cru do protocolo |

- `content.db` com 200 jogos (110.592 bytes), cortado em 90%, 50% e 10%: `database disk image is malformed` nos três. A Biblioteca dá erro, não lista incompleta.
- `GL.asset` com ícone e banner (83.968 bytes), com **1 byte a menos**: o decodificador devolve só o ícone.

### Descartado

- Corrigir só o `manager.go`: a imagem cortada passaria a faltar para sempre no cache, e trocar o ícone com leitura cortada apagaria o banner (hoje apaga também, mas só quando o corte pega a imagem).
- Comparar com o tamanho que a tela já leu antes: nem todo chamador lê, e `lookupRemoteFileSize` já resolve com um comando.
- Apagar do console o arquivo cortado: mesma decisão dos dois bugs vizinhos. A mensagem manda tentar de novo, e a nova tentativa grava por cima.

## Tarefas

1. `manager.go`: tirar de `DownloadFile` e `UploadSingleFile` o miolo que recebe a conexão e usá-lo nas quatro operações do lote. Teste: `batch_whole_file_test.go`.
2. `auroraVisualService.ts`: não guardar o tamanho do arquivo cujo download falhou. Teste: `auroraCutTransfers.test.cjs`, a segunda sincronização busca de novo.
3. `auroraAssetHandlers.ts`: só seguir sem o `GL.asset` quando o console disser que ele não existe (550). Teste: `auroraCutTransfers.test.cjs`, nada é enviado depois de leitura cortada.
4. `userFriendlyError.ts`: o texto pronto do servidor chega à tela mesmo com prefixo técnico. Teste: `userFriendlyError.test.cjs`.

## Correção (2026-12-31, 2.12.176)

As quatro tarefas, como planejadas:

1. `manager.go`: `retrieveAndConfirm` (baixa e confere), `downloadFile` (`.part` e troca no fim) e `uploadFile` recebem a conexão. `DownloadFile`, `UploadSingleFile` e as quatro operações de `runBatchOps` usam essas funções e `storeAndConfirm`.
2. `auroraVisualService.ts::syncAuroraTitleVisualAssets`: o tamanho do arquivo que falhou fica vazio no manifesto, e a próxima sincronização o busca de novo.
3. `auroraAssetHandlers.ts` (`xbox:upload-asset-to-console`): pede `size` e `download_base64` do `GL.asset`. Só segue sem ele quando o `size` responde 550; qualquer outra falha termina em erro, sem gravar nada.
4. `userFriendlyError.ts`: reconhece os dois textos prontos do servidor, mesmo com prefixo ou repetidos.

### Verificação

- `batch_whole_file_test.go`: download com seis falhas (corte com 226, com 426 e sem `SIZE`; 550 no fim; arquivo ausente; 0 bytes com queda), sempre com a cópia anterior intacta e sem sobra de `.part`; envio com destino cheio e com 426; um arquivo ruim no meio do lote não atrapalha os seguintes. Contra o código anterior, os casos cortados falham e os inteiros passam.
- `auroraCutTransfers.test.cjs`: trocar o ícone com o arquivo atual cortado, sem abrir ou com a conexão perdida não envia nada; inteiro, preserva o banner; ausente, funciona. Imagem cortada é buscada de novo. Contra o código anterior, 5 de 7 falham.
- `userFriendlyError.test.cjs`: os textos chegam iguais em `library` e `assets`, inclusive com o prefixo `Download content.db failed`.
- Custo: um comando a mais por arquivo que existe e nenhum para os que não existem. Com 20 imagens (o maior lote de um jogo), de 44 para 64 comandos. No servidor falso, com 10 ms por comando, nas rodadas com a máquina mais livre: 557 e 579 ms antes, 787 e 835 ms depois, cerca de 12 ms por imagem. Num console, o custo é uma ida e volta da rede por arquivo; não foi medido.
- `go vet ./...` e `go test -count=1 ./...`: os 15 pacotes com teste passam. Compila para 32 bits. `tsc` e `renderer:typecheck` com saída 0.
- App: 791 testes, 5 falhas, nenhuma vinda dos trechos desta correção:
  - 3 em `usbSafeEject`: regressão da 2.12.174, registrada em [[electron-main-palavra-dele-vira-texto-tecnico-e-a-tela-manda-desconectar-o-hd-ao-ejetar_2026-12-31T20-51]].
  - 2 em `autoUpdate`, com a máquina ocupada por outra sessão. Repetidos sozinhos: `copy-failed` passou 1 de 2; `rename-aside` (erro 17267) falhou 2 de 2. Os arquivos da atualização automática não mudaram desde o HEAD. Não foi provado que é só carga: repetir com a máquina livre antes de publicar.
  - Refeito em 2027-01-01, com a CPU entre 35% e 65%: `copy-failed` e `rename-aside` passaram 4 de 4, e o `autoUpdate.test.cjs` inteiro passou, 28 de 28. Na rodada anterior, a 65%, falharam outros dois (prazo de 20 s e limpeza da pasta temporária), que passaram 3 de 3 ao repetir. As falhas mudam com a carga. As 3 de `usbSafeEject` foram corrigidas na 2.12.177.

### O que não foi provado

- Nenhum console foi usado: o servidor FTP é falso, com as respostas lidas no `FtpDll.xex`. O app também não foi aberto.
- Se a Aurora aumentar o `content.db` entre o download e a conferência, o app vai dizer que o arquivo não veio inteiro. Não foi medido se isso acontece; tentar de novo resolve.

### Ficou de fora

- A palavra "dele" virou "texto técnico" na 2.12.174. Corrigido na 2.12.177: [[electron-main-palavra-dele-vira-texto-tecnico-e-a-tela-manda-desconectar-o-hd-ao-ejetar_2026-12-31T20-51]].
- "Baixar capas" não mostra que falhou e depois pula a capa cortada: [[electron-main-baixar-capas-nao-mostra-falha-e-pula-a-capa-cortada_2026-12-31T20-30]].
- O envio dos scripts da Aurora não confere tamanho: [[ftp-envio-dos-scripts-da-aurora-diz-pronto-com-arquivo-cortado_2026-12-31T20-31]].
- `content.go` e `companion_content.go`, que o bug vizinho dizia estarem aqui: `readFTPHead` já exige os bytes todos; `writeContentMarker` grava sem conferir e está no registro dos scripts.
- Imagem que uma versão anterior já guardou cortada no PC continua lá, porque os tamanhos do console batem.
- O arquivo cortado continua no console. Tentar de novo grava por cima.

## Critérios para fechar

- [x] As quatro operações devolvem erro com arquivo cortado (servidor falso)
- [ ] 2.12.176 publicada
