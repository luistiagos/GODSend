---
fecha_por: dono
movido_por: agente - 2026-12-31 - "corrigido e testado fora do motor na 2.12.173; falta publicar"
---

# Bug: mover um jogo entre unidades do Xbox apaga a origem mesmo quando a cópia chega incompleta

- **Detectado em:** 2026-12-31 01:55 (UTC-3) (teste local, durante a investigação de [[ftp-listagem-omite-arquivo-de-2-gib-ou-mais-investigacao_2026-12-30T23-57]])
- **Origem:** `src/server/infrastructure/ftp/manager.go::doMoveGame`, `::downloadSingleFileTracked` e `::uploadDirTracked`
- **Errors (serviço):** nenhum conhecido; a telemetria não foi consultada
- **Classe:** data-corruption (perda de dados)
- **Severidade:** P0 pela matriz de `bug-triage.md` ("corrupção silenciosa de dados"): o jogo é apagado da origem e a tela diz "Movimentação concluída". Sem caso conhecido em cliente
- **Complexidade:** alta pelo critério do `docs/bugs/aberto/README.md` (FTP com o console)
- **Versões:** código da 2.12.172, ainda não publicada; o trecho não mudou em relação ao HEAD `43e0bbe9`. Corrigido na 2.12.173
- **Reincidência:** primeira vez. Busca em `docs/bugs`, `docs/backlog` e `docs/features` por `doMoveGame`, `downloadSingleFileTracked` e `move-game` sem outro registro deste defeito

## Sintoma (reproduzido com servidor falso, não visto em cliente)

Na Biblioteca, mover um jogo para outra unidade termina com "Movimentação concluída.". O destino tem arquivos cortados e a origem já foi apagada.

## Causa raiz

Entre unidades diferentes o app baixa o jogo para o PC, envia para o destino e apaga a origem. Nenhuma das etapas confere tamanho:

- `downloadSingleFileTracked`: `defer resp.Close()` joga fora o erro final do servidor, e o total baixado não é comparado com o tamanho listado.
- `uploadDirTracked`: só olha o erro do `Stor`. `client.go::UploadFile` já confere o `SIZE` depois do envio; aqui não.
- `doMoveGame`: chama `removeDirRecursive` na origem sem conferir o destino. Nem ela nem o handler `xbox:move-game` (`ipc/toolsHandlers.ts`) olham o espaço livre.

Do lado do console, lido no `FtpDll.xex` da Aurora que acompanha o app (código lido, não executado):

- `STOR` (`0x85012698`): grava com `0x85015830` (ordinal 255 do kernel, `NtWriteFile` na tabela do Xenia), **não olha o resultado** e responde `226 File transferred`. HD de destino cheio ou com
  defeito vira sucesso.
- `RETR` (`0x85012160`): a leitura (`0x850159c0`) zera o contador antes de ler, e quem chama só olha o contador. Zero bytes, por fim de arquivo ou por erro, vira
  `226 File transferred`. Só a queda da conexão dá `550 Connection interrupted`.

Por isso tratar só o erro do `Close` não basta: é preciso comparar tamanhos.

## Como reproduzir

`evidencias/mover_incompleto_test.go.txt`, copiado como `src/server/infrastructure/ftp/zz_probe_test.go`: `go test -count=1 -run TestZZProbe ./infrastructure/ftp/ -v`. Dois
arquivos de 1000 bytes:

| Cenário | Estado | Erro | No destino | Origem |
|---|---|---|---|---|
| normal | `Ready` | nenhum | 1000 e 1000 | apagada |
| download cortado, servidor responde 426 | `Ready` | nenhum | **500 e 500** | **apagada** |
| destino sem espaço, servidor responde 226 | `Ready` | nenhum | **500 e 500** | **apagada** |

O outro cenário do arquivo (`LIST` com sinal) é da hipótese descartada em [[ftp-listagem-omite-arquivo-de-2-gib-ou-mais-investigacao_2026-12-30T23-57]].

## Análise antes da correção (2026-12-31)

Aberto na árvore com a 2.12.172 ainda sem commit (HEAD `43e0bbe9`).

### O que o código faz

- `manager.go::downloadSingleFileTracked`: chamada por `downloadDirTracked` e por `doCopy`. `io.Copy` devolve `nil` quando a conexão de dados fecha no meio, e o erro do `Close` se perde
  no `defer`.
- `jlaffaye/ftp@v0.2.0`, `Response.Close` e `StorFrom`: os dois passam por `checkDataShut`, que exige `226`. Um servidor que respondesse outro código já falharia no envio, então devolver o
  erro do `Close` não recusa console que hoje funciona.
- `manager.go::uploadDirTracked`: além de não conferir tamanho, o `filepath.Walk` ignora erro de arquivo local (`return nil`). Se a cópia temporária sumir do PC, nada é enviado e não há erro.
- `handlers.go::handleDataClear` (Configurações, "Limpar dados locais") apaga `Temp/` inteira, onde fica `godsend-move-*`. `handleDataStatus` não conta a mudança como tarefa ativa.
- `manager.go::remoteDirSize`: soma os tamanhos da origem antes de baixar. Hoje só alimenta a barra de progresso.
- `manager.go::doMoveGame`: `defer m.FTP.QuitConn(c)` guarda a conexão **antiga**. Depois do "Reconnecting for upload…", a nova nunca é fechada e a trava de FTP daquele console fica presa.
- `userFriendlyError.ts::formatErrorForUser`: usada pelas três telas que mostram o erro (Biblioteca, Fila, Gerenciador FTP). Só deixa passar texto sem termo técnico.

### O que foi medido

Teste novo `move_game_test.go` sobre o código sem correção (`go test -overlay`, nada na árvore). Jogo de três arquivos, 4000 bytes, um deles vazio e um em subpasta:

| Cenário | Estado | Arquivos que restam na origem |
|---|---|---|
| download cortado, console responde 426 | `Ready` | 0 |
| download cortado, console responde 226 | `Ready` | 0 |
| download inteiro, console responde 550 no fim | `Ready` | 0 |
| destino cheio, console responde 226 | `Ready` | 0 |
| `Temp/` limpa entre o download e o envio | `Ready` | 0, e **nada** no destino |
| a listagem do download vem sem um arquivo | `Ready` | 0 |

- `doCopy`, pasta e arquivo único, com download cortado ou destino cheio: `Ready` nos quatro casos.
- Trava: `BatchTry` com espera de 500 ms responde antes de mover; depois de uma mudança **completa**, dá `FTP busy on 127.0.0.1`, e o mesmo 3 s depois.
- Texto na tela: `destino tem 530 bytes` vira "O Xbox 360 recusou o usuário ou a senha" (a regra procura `530`). `550 Could not create file` vira "Não foi possível carregar ou atualizar as
  informações da biblioteca". Por isso tamanho e nome de arquivo ficam só no log.
- PC sem espaço durante o download já tem mensagem própria, que precisa continuar.

### Descartado

- Tratar só o erro do `Close`: não pega o 226 com arquivo cortado.
- Conferir o destino com `remoteDirSize`: ela devolve 0 em erro e soma o que já existia na pasta.
- Trocar `removeDirRecursive` por uma remoção guiada pela lista copiada: mudaria os comandos de apagar enviados ao console, que não dá para testar aqui.
- Apagar a cópia incompleta do destino: fora do pedido, e pode haver arquivo anterior do dono na mesma pasta.

## Tarefas propostas

1. `downloadSingleFileTracked`: devolver o erro do `Close` e comparar os bytes baixados com o tamanho do `LIST`, que na Aurora é correto até 4 GiB. Teste: os dois cortes acima
   (426 e 226) terminam em erro e nada é apagado.
2. `uploadDirTracked`: conferir cada arquivo com `ftpFileSize` depois do `Stor`, como `UploadFile`. Teste: destino que guarda metade e responde 226 termina em erro e a origem fica.
   Atenção: 4.294.967.295 bytes volta como `-1`.
3. `doCopy` usa as mesmas funções, sem apagar a origem: conferir que passa a acusar a cópia incompleta. O ramo de arquivo único faz o próprio `Stor` e precisa da mesma conferência.
4. A mensagem na tela diz, em português simples, que o jogo continua na unidade original e que vale conferir o espaço livre no destino.
5. (achada na análise) `uploadDirTracked` só termina bem se os bytes confirmados no destino somarem o total listado na origem. Teste: `Temp/` limpa e listagem incompleta terminam em erro e a
   origem fica.
6. (achada na análise) `doMoveGame` fecha a conexão que estiver aberta no fim, não a primeira. Entra aqui porque a mensagem nova manda tentar de novo, e a segunda tentativa ficaria presa. Teste:
   depois de cada falha, mover de novo termina.

## Correção (2026-12-31, 2.12.173)

As seis tarefas, como planejadas:

1. `manager.go::downloadSingleFileTracked` devolve o erro do `Close` e recusa o arquivo com menos bytes que o tamanho listado.
2. `client.go::checkStoredSize` (novo) lê o `SIZE` depois do `Stor` e compara. É usada por `uploadDirTracked`, pelo arquivo único de `doCopy` e por `UploadFile`, que tinha a mesma
   comparação escrita dentro dela. `ftpSizeMatches` aceita `-1` só quando o arquivo tem 4.294.967.295 bytes; com isso `UploadFile` também passa a aceitar esse tamanho.
3. `doCopy` acusa a cópia incompleta, em pasta e em arquivo único.
4. Dois textos fixos (`downloadIncompleteMsg`, `uploadIncompleteMsg`) vão para a tela; bytes e nomes de arquivo ficam no log (`FTP MOVE`/`FTP COPY`). `transferError` mantém o motivo quando a falha é
   do PC, como disco cheio, e deixa a contagem de bytes de fora.
5. `uploadDirTracked` recebe o total da origem e só termina bem se os bytes confirmados somarem esse total.
6. `doMoveGame` fecha a conexão em uso no fim.

### Verificação

- `move_game_test.go`: seis cortes ao mover (os da tabela acima), cada um seguido de nova tentativa que termina com o jogo inteiro no destino e a origem apagada; cópia de pasta e de arquivo. Contra
  o código da 2.12.172 os seis falham com 0 arquivos na origem. Com a correção, 5 repetições sem falha.
- O teste de `evidencias/` só serve para o código antigo: o servidor dele não responde `SIZE` e entrega 1000 bytes de arquivos listados com outro tamanho. O `move_game_test.go` o substitui.
- `userFriendlyError.test.cjs`: os dois textos, lidos do `manager.go`, chegam iguais às três telas.
- `go test -count=1 ./...`: todos os pacotes passaram, menos `torrent`, onde `TestDownloadViaTorrentStallsWhenAria2cOmitsETA` (limite de 500 ms) falhou com a CPU em 100%. Sozinho passou 3 de 3, e
  o pacote não usa o `ftp`.
- `tsc` e `renderer:typecheck` com saída 0.
- Electron, que só mudou de versão e ganhou um teste: 777 testes em 89 arquivos, 4 falhas na rodada completa, em `autoUpdate` (3) e `fat32FormatGuard` (1). São testes que abrem o PowerShell com prazo, e
  a CPU estava em 100% por outras sessões. O conjunto que falha muda a cada rodada, e cada um passou quando repetido; `rename-aside` (erro 17267) passou 2 de 3 sozinho. Repetir com a máquina livre
  antes de publicar.

### O que não foi provado

- Nenhum console foi usado: o servidor FTP é falso, com as respostas lidas no `FtpDll.xex`. O app também não foi aberto; o caminho foi testado do trabalho no servidor até o texto da tela.
- Não se sabe se a Aurora chega a mandar uma listagem incompleta. A conferência do total cobre o caso de qualquer jeito.

### Ficou de fora

- A cópia incompleta continua no destino e pode aparecer na Aurora como jogo repetido. Tentar de novo grava por cima.
- "Limpar dados locais" ainda não avisa que há uma mudança em andamento. Agora ela termina em erro, com o jogo intacto na origem.
- Os outros envios e downloads por FTP também não conferem tamanho: [[ftp-backup-de-saves-e-envio-de-arquivos-dizem-pronto-com-copia-cortada_2026-12-31T12-06]].

## Critérios para fechar

- [x] Download ou envio incompleto termina em erro e a origem continua intacta (servidor falso)
- [x] Mover completo continua apagando a origem (servidor falso)
- [ ] 2.12.173 publicada
- [ ] Validação num console: mover um jogo para uma unidade sem espaço suficiente
