---
resultado: passou
base: cb21aa9a9f7f1d991cd79700b6eca63e5a7577d3
---
# Aceitação de ftp-envio-dos-scripts-da-aurora-diz-pronto-com-arquivo-cortado_2026-12-31T20-31

Lote 1 (modo lote), execução 20270101-2216, em 2027-01-02. TASK-0060 (`673b3572db`) integrada. Evidência completa em
`C:\projects\.pg-xbox360\evidencia\20270102-0114-aceitacao-TASK-0076\`. Os prints são `page.screenshot` da janela do app.

## Como rodou

- **Console falso:** `fakeftp.py`, em Python só com a biblioteca padrão, em `127.0.0.1:21`. Tem os modos `corta` (guarda a primeira metade de cada `STOR` e responde `226`), `corta:<trecho>` (corta só o `STOR` cujo caminho contém o trecho), `inteiro` e `550` (responde `550 "Could not create file"` logo, sem `150`). O teste offline, na porta 2121, guardou 500 de 1000 bytes, `SIZE` respondeu 500, e o `550` chegou cru.
- **App:** `npm start -- --remote-debugging-port=9333` em `src/electron-app` da árvore testada (o `npm start` da raiz delega a esse script). `drive.cjs` (Playwright `connectOverCDP`) faz o caminho do cliente:
  - Configurações;
  - desmarca o Modo Simplificado, porque a seção "Conexão com o Xbox" fica oculta nele;
  - IP `127.0.0.1`, usuário e senha `xboxftp`, pasta `/Hdd1/Aurora/User/Scripts/Utility/GODSend`;
  - clica em **Enviar scripts do Aurora por FTP** e lê o status da tela.
- **Binário em execução:** `Get-Process godsend-windows-x64`.
  - Base: `C:\projects\.pg-xbox360\lanes\cache-4307eb30e049\dist\godsend-windows-x64.exe` (`base-corta-processo.txt`).
  - Lane: `C:\projects\.pg-xbox360\lanes\wt-3\dist\godsend-windows-x64.exe` (`lane-corta-processo.txt`, `lane-corta-icon-processo.txt`).
- **Binário da lane recompilado antes da prova.** O `dist\godsend-windows-x64.exe` da lane era de 00:04, o build do commit `c808ecb2` da TASK-0060. Não tinha o código das TASK-0066/0067 que está no HEAD: o envio não fazia o `LIST` do `scriptsDrives`, e `grep -c "could not list the drives"` no `.exe` deu 0. O `npm start` não compila o backend Go. Rodei `pipeline.py build --bug TASK-0076` (rc 0, `.exe` de 02:02:44; o `grep` deu 1) e refiz todos os cenários da lane. A rodada com o `.exe` antigo ficou em `primeira-rodada-lane-exe-antigo\`: mesmo resultado no corte e no envio inteiro.
- `config.json` do modo dev copiado antes (`config.json.original`) e devolvido no fim.

## Controle positivo (base 4307eb30, `deploy --at-base`): o sintoma aparece

- Servidor em modo `corta`. A tela diz **"Scripts enviados com sucesso para /Hdd1/Aurora/User/Scripts/Utility/GODSend."** (`base-corta-status.txt`, `base-corta-03-resultado.png`).
- `/ftp/jobs`: `Upload Aurora Scripts` em `"state":"Ready","progress":100` (`base-corta-ftp-jobs.json`).
- `base-corta-ftp.log`: os 10 arquivos com metade dos bytes, por exemplo `GODSend.ini recebeu=84 guardou=42`, `main.lua recebeu=1481 guardou=740`, `state.lua recebeu=3809 guardou=1904` e `Icon/frames.png recebeu=20168 guardou=10084`.

## T2: o caminho do cliente no ramo principal: sintoma ausente

- Servidor em `corta`, app da lane. A tela diz **"O arquivo não chegou inteiro ao Xbox 360, e o que ficou lá está incompleto. Confira se há espaço livre na unidade de destino e tente de novo."**, e não diz "Scripts enviados com sucesso" (`lane-corta-status.txt`, `lane-corta-03-resultado.png`).
- `/ftp/jobs`: `"state":"Error"`, com o erro `upload GODSend.ini: O arquivo não chegou inteiro...` (`lane-corta-ftp-jobs.json`).
- Log do backend: `FTP UPLOAD .../GODSend.ini: upload incompleto de GODSend.ini: destino tem 42 bytes; esperado 84`. O envio parou no primeiro arquivo cortado.
- **Os três caminhos da correção, pela tela** (critério "Script cortado termina em erro nos três caminhos"), com `corta:<trecho>`:
  - **Arquivo solto:** o `GODSend.ini` acima.
  - **`state.lua` com patch** (`corta:state.lua`): os 9 arquivos antes dele chegaram inteiros, e o `state.lua` ficou com `recebeu=3809 guardou=1904`. Na tela, o mesmo texto de arquivo incompleto. No log: `upload incompleto de state.lua: destino tem 1904 bytes; esperado 3809` e `patch state.lua: O arquivo não chegou inteiro...` (`lane-corta-state-*`). O tamanho conferido é o do conteúdo modificado (3809), e não o do arquivo local.
  - **Subpasta `Icon/`** (`corta:/Icon/`): `GODSend.ini` inteiro e `Icon/frames.png recebeu=20168 guardou=10084`. Na tela, o mesmo texto. No log: `upload incompleto de frames.png: destino tem 10084 bytes; esperado 20168` e `upload Icon: O arquivo não chegou inteiro...`. Em `/ftp/jobs`, o job 1 está em `Error` (`lane-corta-icon-*`, `lane-inteiro-ftp-jobs.json`).

## T3: regressão direcionada

- **Envio inteiro** (servidor `inteiro`, lane): a tela diz "Scripts enviados com sucesso para /Hdd1/Aurora/User/Scripts/Utility/GODSend.", e o job 2 está em `Ready`. Comparação com `cmp` contra `aurora-scripts/` da lane (`lane-inteiro-comparacao.txt`): os 9 arquivos menos o `state.lua` são iguais byte a byte, inclusive os 3 de `Icon/`. No `state.lua`, o `diff` muda só as linhas 9 e 10: `BRAIN_IP = "192.168.18.13"` (o IPv4 do PC no `ipconfig`) e `PORT = "8082"` (o `serverPort` da config). O resto é igual.
- **`550` do console** (servidor `550`):
  - **Base:** a tela diz "Não foi possível concluir a operação no seu Xbox 360 pela rede. ...", e o log traz `upload scripts failed ...: upload GODSend.ini: 550 "\"Could not create file\""`.
  - **Lane:** a tela diz "O Xbox 360 não deixou gravar os arquivos da loja na pasta da Aurora. Reinicie o console, abra a Aurora e tente de novo.". O log traz `upload GODSend.ini: 550 "\"Could not create file\"" [destino: pasta existe; unidades: Hdd1, Usb0]`, e o job 3 está em `Error` com o mesmo texto (`lane-550-*`).
  - **Leitura:** o roteiro pedia o mesmo texto na tela nas duas versões. O texto mudou por causa de outra demanda desta execução: a frase vem de `userFriendlyError.ts:454`, que o `git blame` atribui ao `6647e51f` (TASK-0067, bug `...could-not-create-file-investigacao`), e o sufixo `[destino: ...]` vem da TASK-0066. O que a TASK-0060 promete está provado: o `550` continua cru no `j.Error` e no log, com o prefixo `upload GODSend.ini: 550`, sem o texto do `errFileNotStored` (o de arquivo cortado). O `casador` `upload GODSend.ini: 550` do bug vizinho continua casando.
- `go test -count=1 ./...` em `src/server`: rc 0, os 15 pacotes `ok` (`t3-go-test.log`).
- `go test -count=1 -run Scripts ./infrastructure/ftp/ -v`: rc 0. Os 4 testes da TASK-0060 passam (`TestUploadScriptsFailsWhenTheConsoleKeepsHalf` com `main.lua`, `state.lua` e `sub/a.lua`, `TestUploadScriptsWholeIsReady`, `TestUploadScriptsKeepsTheRawStorError`, `TestUploadScriptsDirReportsWalkError`), e os `TestScripts*` da TASK-0066 também (`t3-go-test-scripts.log`).
- `npm --prefix src/electron-app run test:safety`: rc 0, 841 testes, 841 pass, 0 fail (`t3-test-safety.log`).

## T4: logs da janela de teste

`%APPDATA%\xbox-360-companion-electron\logs\godsend-server-2027-01-02.log`, entre 04:42 e 05:40 UTC, filtrado por `error|panic|fail|exception`:
- as falhas esperadas dos cenários;
- `Download content.db failed: RETR ... 550 "nao existe"`: o app lê o banco da Aurora ao ver o IP configurado, e o console falso não o tem;
- o GTA 5 da fila versionada (achado abaixo).

Nenhum erro novo atribuível à correção. As linhas do pid 11632 (`wt-6`, `ECONNREFUSED`) são de uma sessão anterior, fora da minha janela.

## Achado lateral

`docs/bugs/aberto/pipeline-fila-versionada-retoma-download-do-gta5-em-todo-e2e_2027-01-02T02-45/`: o `pending_queue/e63712d1d9c4e8b1557b6086.json` versionado no repo faz todo `npm start` de lane ou de cache retomar um download de 15 GB do GTA 5, com destino local `E:\`, que hoje é o pendrive de teste. Nada foi gravado no `E:`. Apaguei os dois `Ready\GTA 5` que os meus launches criaram (cache 01:42 e lane 01:55, pela `CreationTime`) e devolvi o item da fila e o `.godsend.lock` com `git checkout` na lane e na cache.

## Falta para close

O corte real da Aurora num console: não há console de teste, por isso `fecha_por: dono`.
