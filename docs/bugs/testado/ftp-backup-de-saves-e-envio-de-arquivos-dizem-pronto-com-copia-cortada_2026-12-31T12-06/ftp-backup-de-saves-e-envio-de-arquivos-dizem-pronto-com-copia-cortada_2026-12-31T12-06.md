---
fecha_por: dono
movido_por: agente - 2026-12-31 - "corrigido e testado fora do motor na 2.12.174; falta publicar"
---

# Bug: backup de saves, cópia de saves e envio pelo Gerenciador FTP dizem que deu certo com o arquivo cortado

- **Detectado em:** 2026-12-31 12:06 (UTC-3) (teste local, durante a correção de [[ftp-mover-jogo-apaga-a-origem-quando-a-copia-chega-incompleta_2026-12-31T01-55]])
- **Origem:** `src/server/infrastructure/ftp/manager.go::DownloadFile`, `::UploadSingleFile`, `::doUpload` e `::uploadDirRecursive`
- **Errors (serviço):** nenhum conhecido; a telemetria não foi consultada
- **Classe:** data-corruption
- **Severidade:** P0 pela matriz de `bug-triage.md` ("corrupção silenciosa de dados"). Pior caso: o usuário faz backup dos saves, recebe "pronto" com arquivo cortado e apaga o save do console. Sem caso
  conhecido em cliente
- **Complexidade:** alta pelo critério do `docs/bugs/aberto/README.md` (FTP com o console)
- **Versões:** código da 2.12.173, ainda não publicada. Corrigido na 2.12.174
- **Reincidência:** primeira vez neste caminho. Mesma causa de [[ftp-mover-jogo-apaga-a-origem-quando-a-copia-chega-incompleta_2026-12-31T01-55]], que corrigiu só mover e copiar

## Sintoma (reproduzido com servidor falso, não visto em cliente)

| Operação, com arquivo de 1000 bytes | Resultado para o app | Bytes gravados |
|---|---|---|
| enviar arquivo pelo Gerenciador FTP, destino cheio | `Ready` | 500 |
| enviar pasta pelo Gerenciador FTP, destino cheio | `Ready` | 500 |
| `UploadSingleFile`, destino cheio | sem erro | 500 |
| `DownloadFile`, download cortado | sem erro | 500 |

## Causa raiz

A Aurora responde `226` mesmo quando não leu ou não gravou tudo (medido no `FtpDll.xex`, ver o bug de origem). Estas funções só olham o erro do `Stor` ou do `io.Copy`, e `DownloadFile` ainda joga
fora o erro do `Close`.

Quem usa, pelos pontos de chamada:

- `DownloadFile`: `services/saves/saves.go` (baixar save, cópia entre perfis, backup de todos os perfis, KV e conta) e a rota de baixar arquivo em `handlers_ftp_manager.go`.
- `UploadSingleFile`: `saves.go` (gravar o save copiado no perfil de destino) e a rota de enviar arquivo.
- `doUpload` e `uploadDirRecursive`: rota `/ftp/upload`, do Gerenciador FTP.

Não medido: `runBatchOps` (`download` e `upload`), `content.go` e `companion_content.go`, que também chamam `Retr` ou `Stor` direto.

## Como reproduzir

`evidencias/outros_caminhos_test.go.txt`, copiado como `src/server/infrastructure/ftp/zz_probe_test.go` (usa o console falso de `move_game_test.go`):
`go test -count=1 -run TestZZOtherPaths ./infrastructure/ftp/ -v`.

## Análise antes da correção (2026-12-31)

Aberto na árvore com a 2.12.173 ainda sem commit (HEAD `43e0bbe9`).

### O que o código faz

- `manager.go::DownloadFile`: cria o arquivo final direto (`os.Create` zera o backup anterior), ignora o erro do `Close` e não compara tamanho.
- `saves.go::backupProfilePackage`: em erro, apaga o arquivo local. Se já havia um backup bom do perfil, ele some.
- `saves.go::backupTitleSaves`: arquivo que falha é pulado, só vai para o log, e o jogo conta como salvo. Falha ao listar a pasta, inclusive por queda da conexão, é lida como "jogo sem saves".
- `SettingsPage.tsx::handleBackupAllSaves`: mostra "Concluído" mesmo com falhas, com "(N ignorados — veja o log do backend)".
- `saves.go::DownloadSave` e `::CopySaveToProfile`: param no primeiro erro de `DownloadFile`/`UploadSingleFile`; basta essas funções acusarem o corte. O erro leva o nome do arquivo para a tela.
- `Manager.List`: embrulha o erro com `%v`, então quem chama não distingue pasta ausente (550) de conexão perdida.

### O que foi medido

Testes novos sobre o código sem correção (`go test -overlay`, nada na árvore):

| Cenário | Resultado hoje |
|---|---|
| `UploadSingleFile`, arquivo e pasta em `/ftp/upload`, destino cheio | sem erro, 500 de 1000 bytes no console |
| `DownloadFile` cortado (226 e 426) ou com 550 no fim | sem erro; o corte substitui o backup anterior |
| Backup geral, um save cortado | 0 falhas, 1 save, 3 arquivos; o backup bom anterior virou um arquivo cortado |
| Backup geral, pacote de perfil cortado | 0 falhas; idem |
| Backup geral, conexão perdida ao listar os saves | 0 falhas e 0 saves |
| Copiar save cortado para outro perfil | sucesso, 500 bytes gravados no outro perfil |

### Descartado

- Usar os tamanhos que `saves.go` já lista: KV, conta e perfil não listam. O `SIZE` depois do `RETR` serve a todos, e `remoteFileSize` já cai para o `LIST` quando o console não responde ao `SIZE`.
- Só apagar o arquivo cortado: perderia o backup anterior. Baixar em `<arquivo>.part` e trocar no fim preserva.
- Apagar do console o arquivo que chegou cortado: fora do pedido, como em [[ftp-mover-jogo-apaga-a-origem-quando-a-copia-chega-incompleta_2026-12-31T01-55]]. A mensagem avisa.

## Tarefas propostas

1. `UploadSingleFile`, `doUpload` e `uploadDirRecursive`: chamar `checkStoredSize` depois do `Stor`. Teste: `whole_file_test.go`, destino cheio e envio inteiro.
2. `DownloadFile`: baixar em `.part`, conferir `Close` e tamanho, só então trocar. Teste: `whole_file_test.go`, três cortes, com e sem backup anterior.
3. `backupTitleSaves` devolve erro quando falta arquivo ou a pasta não pôde ser lida (550 continua sendo "sem saves"); `backupProfilePackage` não apaga o backup anterior. Teste: `saves_backup_test.go`.
4. `SettingsPage.tsx`: com falhas, não dizer "Concluído". Textos novos do servidor chegam à tela sem nome de arquivo nem bytes. Teste: `userFriendlyError.test.cjs`.

## Correção (2026-12-31, 2.12.174)

As quatro tarefas, como planejadas, mais proteções de borda:

1. `manager.go::storeAndConfirm` encapsula `c.Stor` + `confirmStored` (`checkStoredSize`), registrando os bytes/erros no log e devolvendo `errFileNotStored` para a tela (mantendo `*os.PathError` para erros locais do PC). Usada em `UploadSingleFile`, `doUpload` (arquivo único) e `uploadDirRecursive` (pasta, agora propagando erros de leitura do `filepath.Walk` em vez de pular arquivos).
2. `manager.go::DownloadFile` grava em `<arquivo>.part`, confere `resp.Close()` e `f.Close()` (preservando erros locais do PC, como disco cheio) e valida o tamanho com `lookupRemoteFileSize` (com fallback para `LIST` case-insensitive e diferenciando tamanho indisponível de arquivo vazio `0`, evitando aceitar 0 bytes cortados com queda logo após `226`) antes de renomear para o destino final — preservando qualquer backup anterior.
3. `manager.go::List` embrulha erros com `%w` para preservar `*textproto.Error`; `saves.go::backupTitleSaves` trata apenas `550` como "sem saves" e devolve erro em falha de rede ou arquivo faltante; `backupProfilePackage` não apaga o backup anterior em falha; `DownloadSave` e `CopySaveToProfile` logam os detalhes e devolvem a mensagem pronta sem nome de arquivo, e `CopySaveToProfile` limpa o temporário `_copy_*` via `defer`.
4. `SettingsPage.tsx::handleBackupAllSaves` exibe `"Backup incompleto"` com o número de itens que falharam e orienta a não apagar os saves do console; `userFriendlyError.ts` passa a bloquear também respostas cruas de protocolo FTP (`426 Connection interrupted`, `550 Connection interrupted`, `RETR ...`); `userFriendlyError.test.cjs` garante que `errFileNotDelivered` e `errFileNotStored` chegam intactos nas áreas `saves`, `ftp` e `queue` e que respostas cruas de FTP nunca vazam.
5. (achada na revisão) `saves.go::backupProfilePackage` lista a pasta do pacote antes de baixar. Perfil com saves nesta unidade e sem o pacote não é falha; sem isso, todo backup dele diria "Backup incompleto". Teste: `TestBackupWithoutProfilePackageIsNotAFailure`.

### Verificação

- `whole_file_test.go`: `TestUploadSucceedsOnlyWhenTheConsoleKeptEveryByte` (arquivo, pasta e `UploadSingleFile`, com destino cheio `226`, queda `426 Connection interrupted` no `STOR` e envio inteiro), `TestDownloadFileNeverLeavesACutFile` (quatro falhas: corte com `226`, corte com `426`, `550` no fim e `0` bytes com `226` seguido de queda antes do `SIZE`/`LIST`, com e sem backup anterior, seguido de nova tentativa íntegra sem sobra de `.part`) e `TestDownloadFileFallsBackToListWhenSizeIsUnsupported` (fallback para `LIST` quando `SIZE` responde `502`).
- `saves_backup_test.go`: `TestBackupOfAllSavesReportsWhatWasNotCopied` (backup íntegro, um save cortado, pacote de perfil cortado e queda de conexão ao listar saves, confirmando preservação do backup anterior e ausência de falsos erros em títulos só com DLC) e `TestSaveDownloadAndCopyFailWhenAFileIsCut` (download e cópia entre perfis com arquivo cortado e destino cheio).
- `go vet ./...` e `go test -count=1 ./infrastructure/ftp/ ./services/saves/ ./interfaces/http/ .`: **PASS** (incluindo `main_test.go` validando `2.12.174`).
- `npm run build:server` (`windows/amd64` + `windows/386` verificados), `npm run tsc --prefix src/electron-app`, `npm run renderer:typecheck --prefix src/electron-app` e `node --test src/electron-app/tests/unit/userFriendlyError.test.cjs` (17/17): **PASS**.
- Rodada completa: `go test ./...` com os 15 pacotes que têm teste passando; depois do item 5, `vet` e testes repetidos em `ftp`, `interfaces/http`, `content` e raiz.
- Electron: 778 testes, 6 falhas em testes que abrem o PowerShell com prazo (5 em `autoUpdate`, 1 em `fat32FormatGuard`), com a máquina carregada. Cinco passaram ao repetir. **`rename-aside`
  (erro 17267) falhou 4 de 4**, com a CPU em 85%; os arquivos da atualização automática não mudaram aqui. Repetir com a máquina livre antes de publicar.

### O que não foi provado

- Nenhum console físico foi usado: os testes rodam contra o servidor FTP falso (`auroraConsole`) baseado nas respostas do `FtpDll.xex`.

### Ficou de fora

- Os envios/downloads em lote (`runBatchOps`) e chamadas diretas em `content.go` / `companion_content.go`: registrados separadamente em [[ftp-operacoes-em-lote-dizem-ok-com-arquivo-cortado_2026-12-31T14-00]].

## Critérios para fechar

- [x] Arquivo cortado termina em erro nos quatro casos da tabela (servidor falso)
- [x] Backup de saves completo continua funcionando (servidor falso)
- [ ] 2.12.174 publicada
