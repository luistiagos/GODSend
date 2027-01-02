---
resultado: passou
base: cb21aa9a9f7f1d991cd79700b6eca63e5a7577d3
---
# Aceitação de ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40

Lote 1, execução 20270101-2216, 2027-01-02 (UTC-3). Roteiro: `## Roteiro E2E` do doc da demanda. Evidência completa em
`C:\projects\.pg-xbox360\evidencia\20270102-0116-aceitacao-TASK-0077\` (`fakeftp.cjs`, o servidor FTP falso que responde
como o `FtpDll.xex`; `drive.cjs`, que dirige a UI por CDP no app aberto com `npm start -- --remote-debugging-port`; os logs
por sessão do falso, o `estado-<cen>.json`, os prints da janela e o trecho do log do app de cada passo).
O `config.json` do modo dev foi copiado antes (`config.original.json`) e devolvido no fim (`cmp` igual).

## Controle positivo (base 4307eb30e0, `deploy --at-base` -> `lanes\cache-4307eb30e049`)

- Binário: `godsend-windows-x64` com `Path` `C:\projects\.pg-xbox360\lanes\cache-4307eb30e049\dist\godsend-windows-x64.exe`.
- Cenário A (só `Usb0`, com `/Usb0/Aurora/Data/Databases`). Em Configurações (com o Modo Simplificado desmarcado, porque
  ele esconde a seção), IP `127.0.0.1`, `xboxftp`, "Usar padrão" -> "Salvar conexão" -> "Enviar scripts do Aurora por FTP".
- **O sintoma apareceu:** a tela mostrou "Não foi possível concluir a operação no seu Xbox 360 pela rede. Confira se o
  videogame está ligado com a Aurora aberta, conectado na mesma rede do computador, e tente novamente.". O `estado-A.json`
  ficou sem nenhum arquivo novo. No log do app: `upload scripts failed host=127.0.0.1
  path=/Hdd1/Aurora/User/Scripts/Utility/GODSend: upload GODSend.ini: 550 "\"Could not create file\""`, sem `[destino:`.
  Na sessão do falso: `MKD` x6 (`550`), `PASV`, `STOR .../GODSend.ini` (`550 "Could not create file"`), `QUIT`.
  (`ctrl/`)
- Rodada descartada (`ctrl/invalido-mkd-raiz/`): a 1ª versão do falso aceitava `MKD /Hdd1` (criava uma unidade na raiz),
  contra o roteiro ("unidade inexistente -> 550"). O falso foi corrigido e o controle refeito do zero.

## Ramo principal (lane `wt-4`, HEAD 8282caa2, sem diferença em `src/` desde a base testada cb21aa9a)

- **A 1ª rodada do T2 foi invalidada** (`lane/invalido-backend-antigo/`). O `dist/godsend-windows-x64.exe` da lane era de
  00:18:10, anterior ao commit da TASK-0066 (00:39:32), e o `npm start` não recompila o backend. O resultado foi igual ao
  controle (sem `LIST`, sem `CWD`, sem sufixo). Rodei `build --bug TASK-0077` do helper (exe de 02:56:58, com
  `pasta nao existe` no binário) e refiz tudo. O problema virou o achado
  `aceitacao-em-lote-roda-o-backend-antigo-da-lane_2027-01-02T03-15`.
- Binário da prova: `godsend-windows-x64` com `Path` `C:\projects\.pg-xbox360\lanes\wt-4\dist\godsend-windows-x64.exe`,
  iniciado às 02:58:36 (`lane/processo-backend.txt`).

### T2.1 — cenário A (o do cliente): passou

- Tela: "Scripts enviados com sucesso para /Usb0/Aurora/User/Scripts/Utility/GODSend.". Campo "Pasta de destino dos
  scripts (no Xbox)" antes `/Hdd1/...`, depois `/Usb0/Aurora/User/Scripts/Utility/GODSend` (`lane/T2A-drive.log`, prints
  `T2A-01`/`T2A-02`).
- `estado-A.json`: `GODSend.ini`, `main.lua`, `menu.lua`, `state.lua`, `http_client.lua`, `menu_system.lua`, `services.lua`
  e `Icon/` (3 arquivos) em `/Usb0/Aurora/User/Scripts/Utility/GODSend`; nada em `/Hdd1`. No `state.lua`:
  `BRAIN_IP` = o IPv4 da rede local do PC (conferido no `ipconfig`), e `PORT = "8082"` (`serverPort` da config).
- `config.json`: `ftpScriptsPath` = `/Usb0/Aurora/User/Scripts/Utility/GODSend`.
- Log do app: `upload complete path=/Usb0/Aurora/User/Scripts/Utility/GODSend (Aurora found after: upload GODSend.ini: 550
  "\"Could not create file\"" [destino: pasta nao existe; unidades: Usb0])`.
- Log do falso, sessão #10 (1º envio): `USER`, `PASS`, `FEAT`, `TYPE I`, `PASV`, **`LIST`**, `MKD` x6, `PASV`,
  `STOR .../GODSend.ini` (`550`), **`CWD /Hdd1/Aurora/User/Scripts/Utility/GODSend`**, `QUIT`. Há um `LIST` antes do
  primeiro `STOR` e, depois do `550`, só `CWD` e `QUIT`.

### T2.2 — cenário B (sem Aurora achável): passou

- Tela: "O Xbox 360 conectou, mas a pasta da Aurora não foi encontrada no HD do console nem no pendrive. Abra a Aurora no
  console pelo menos uma vez e tente de novo. Se a sua Aurora fica em outra pasta, informe o caminho em Configurações, no
  campo “Pasta de destino dos scripts (no Xbox)”." Sem a frase de rede e sem termo técnico.
- `estado-B.json`: só `/` e `/Usb0`, nenhum arquivo. `config.json`: `ftpScriptsPath` continua o padrão `/Hdd1/...`.
- Log do app: `upload scripts failed host=127.0.0.1 path=/Hdd1/Aurora/User/Scripts/Utility/GODSend: upload GODSend.ini: 550
  "\"Could not create file\"" [destino: pasta nao existe; unidades: Usb0]`. O texto do `casador`, `upload GODSend.ini: 550`,
  continua no início.

### T2.3 — Home, conexão manual, cenário A com o caminho padrão salvo: passou

- Caminho do cliente (Modo Simplificado): Início -> "Iniciar preparação do pendrive/HD" -> "Continuar para Xbox 360" ->
  "Preparar outro pendrive/HD" -> "Xbox Desbloqueado RGH" -> Avançar -> "Enviar direto para o Xbox (Rede)" -> "Procurar
  Xbox na Rede" ("Nenhum Xbox 360 foi encontrado na rede...") -> IP `127.0.0.1` -> Conectar. Só navegação: nada foi gravado
  em disco.
- Tela: "Conectado com sucesso ao Xbox 360 (127.0.0.1)!" (`lane/home/H8-8.txt`, print `H8-8.png`). `ftpScriptsPath` passou
  de `/Hdd1/...` para `/Usb0/Aurora/User/Scripts/Utility/GODSend`. Log: `upload complete path=/Usb0/...` com o primeiro erro
  e o sufixo `[destino: pasta nao existe; unidades: Usb0]`.

### T3 — regressão direcionada: passou

- Cenário C (`Hdd1` com `/Hdd1/Aurora/Data/Databases`, e `Usb0`), "Usar padrão" -> "Salvar conexão" -> "Enviar scripts":
  tela "Scripts enviados com sucesso para /Hdd1/Aurora/User/Scripts/Utility/GODSend.". As 11 entradas (10 arquivos e a pasta `Icon`) ficaram em
  `/Hdd1/...` e nada em `/Usb0/`. `config.json` igual antes e depois do envio (`cmp`). O falso não recebeu o lote de `cd`
  da descoberta (`grep -c "CWD Databases" ftp-C.log` = 0). (`lane/t3/`)
- `go test -count=1 ./...` em `src/server`: rc 0, 15 pacotes `ok`, nenhum `FAIL` (`lane/go-test.txt`). Linha de base do
  manual: 9 `ok`; hoje há mais pacotes com teste.
- `npm --prefix src/electron-app run test:safety`: 841 tests, 841 pass, 0 fail, rc 0 (`lane/test-safety.txt`).

### T4 — logs da janela de teste (`lane/app-log-janela.txt`, 05:58–06:12 UTC)

- Nada novo atribuível ao fix. Os erros que aparecem:
  - `Download content.db failed: RETR /Usb0/Aurora/Data/Databases/content.db: 550`: a biblioteca da Aurora lê o banco da
    raiz achada, e o falso não tem `content.db`;
  - `IA search failed: not found in Internet Archive: GTA 5`: um item da `pending_queue` da lane, outro caminho.

## Critérios para fechar

- "O erro diz se a pasta não existia ou se a escrita foi negada": provado nesta máquina, com o sufixo `[destino: pasta nao
  existe; unidades: Usb0]` no log e o texto próprio na tela (T2.2).
- "Causa provada com um caso novo": fica com o `casador` (`fecha_por: prova`). Se o erro voltar na versão com o fix, a
  telemetria traz o sufixo.
