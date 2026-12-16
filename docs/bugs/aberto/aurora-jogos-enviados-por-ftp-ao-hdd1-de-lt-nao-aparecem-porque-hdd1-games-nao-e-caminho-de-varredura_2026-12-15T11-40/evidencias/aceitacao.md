---
resultado: passou
base: 97b216bff8d08d565a1a26e67f5d1fd3c294bc9a
---
# Aceitacao de aurora-jogos-enviados-por-ftp-ao-hdd1-de-lt-nao-aparecem-porque-hdd1-games-nao-e-caminho-de-varredura_2026-12-15T11-40

Lote 1 da execucao 20261215-1901, 2026-12-15 ~20:50-21:15 (UTC-3). Task integrada: TASK-0046 (`9a94aa07`). Roteiro: a
secao `## Roteiro E2E` do doc da demanda. Evidencia completa em
`C:\projects\.pg-xbox360\evidencia\20261215-2049-aceitacao-TASK-0051\`.

Ambiente: slot concedido, `env-wait` livre. Pendrive de teste `USB DISK 2.0` serial `247700023090` (disco 2, `E:`,
FAT32 MBR), lock `C:\projects\.pendrive-teste-247700023090.lock` criado e removido no fim. Prints so da janela do app
(`page.screenshot` via CDP). O app foi aberto com `npm start -- --remote-debugging-port=9333` em `src/electron-app` de
cada arvore (o mesmo script do `npm start` da raiz, que nao repassa a flag) e dirigido pelo Playwright
(`connectOverCDP`, `driver.cjs`). `config.json` do userData dev copiado antes e devolvido no fim (o app so mudou
`lastUpdateCheck`).

## Controle positivo: base `d81c22343a` (`deploy --at-base`, pasta `lanes\cache-d81c22343aa1`)

- Binario em execucao: `godsend-windows-x64` com `Path` `C:\projects\.pg-xbox360\lanes\cache-d81c22343aa1\dist\...`.
- **Passo 1:** Home > Iniciar preparacao > Xbox 360 > "Pendrive com o desbloqueio BadAvatar detectado!" **sem** aviso de
  configuracao antiga (`base-02-detectado.png`) > Preparar outro pendrive/HD > Xbox Bloqueado ou LT > Gravar em
  Pendrive > `E:\`, "Formatar antes" **desmarcado**, confirmacao do dashboard 17559 marcada > Preparar ate "Pronto! O
  pendrive esta preparado para o Xbox 360." (`base-04-pronto.png`). No pendrive: `ready-to-play-v7.marker`,
  `preparo.json` com `"readyToPlayVersion": "7"`, `XboxCompanionReady.lua` sem nenhuma ocorrencia de `hdd`, identico ao
  que o modulo da base gera (`base-passos-1-2.txt`; copia em `base-XboxCompanionReady.lua`).
- **Passo 2:** o Lua LIDO DO PENDRIVE executado no console falso (`console-falso.cjs`: fengari + sql.js, o molde de
  `tests/unit/readyToPlayConfiguration.test.cjs`; `FileExists` consulta o pendrive real, escrita so em memoria),
  `GetDrives` = `Game:` (`_SERIAL`), `Usb0:` (`SERIAL`), `Hdd1:` (`HDD999`), 3 boots: `scanpaths` so com `\games` (3)
  e `\Content\0000000000000000` (2) do pendrive, **0 linhas com `DeviceId = HDD999`**. **O sintoma aparece.**
- App da base fechado pelos PIDs que abri (electron principal + backend).

## Ramo principal do lote (`97b216bf`, a lane `wt-1`)

- Binario em execucao: `godsend-windows-x64` com `Path` `C:\projects\.pg-xbox360\lanes\wt-1\dist\godsend-windows-x64.exe`.
- **Passo 3:** com o pendrive v7 do passo 1: a tela de pendrive detectado (Home, `HomePage.tsx`) mostra "A configuracao
  deste pendrive e de uma versao antiga do app" com o texto novo, "... (DLCs, jogos Arcade e os enviados pela rede para
  o HD do console) ... deixe “Formatar antes” desmarcado." e o botao "Atualizar a configuracao do pendrive"
  (`lane-02-home-aviso.png`); a tela BadAvatar USB mostra o mesmo aviso no dispositivo `E:\` (`lane-03-badavatar-aviso.png`).
- **Passo 4:** "Atualizar a configuracao do pendrive" > "Formatar antes" desmarcado, confirmacao marcada > Preparar ate
  "Pronto!" (`lane-04-pronto.png`). No pendrive: `ready-to-play-v8.marker` presente (v5/v7 antigos ficam), `preparo.json`
  `"readyToPlayVersion": "8"`, `games\Street Fighter II' HF\584107F4\000D0000\...` intacto, `XboxCompanionReady.lua`
  regravado (21:04, sha256 `08e9ed70...`), identico ao gerado pela lane (`lane-passos-4-5.txt`).
- **Passo 5:** o Lua do pendrive no mesmo console falso: com `Hdd1:` -> 3 linhas, a terceira `\Games` depth 3 com
  `DeviceId = HDD999`; boot 1 reinicia 1 vez; boots 2 e 3 sem reinicio e sem linha duplicada. Sem `Hdd1:` ->
  exatamente as 2 linhas do pendrive, como na base. **Sinal do sintoma ausente e comportamento correto presente.**

## Regressao direcionada

- Aviso de configuracao antiga NAO aparece depois do passo 4 (pendrive v8): tela de detectado (`lane-06-home-sem-aviso-v8.png`,
  texto em `lane-06-home-sem-aviso-v8.txt`, 0 ocorrencias de "versao antiga") e lista da BadAvatar USB apos "Atualizar"
  (`lane-05-sem-aviso-v8.png`).
- `go test -count=1 ./...` em `src/server` -> rc 0, 12 pacotes `ok` (`t3-go-test.log`).
- `npm --prefix src/electron-app run test:safety` (depois do go test, nao junto) -> rc 0, `tests 610 / pass 610 / fail 0`,
  incluindo os cenarios antigos do hook (TUScanAtBoot, ScanAutoStart, laco de reinicio) e os novos de HD
  (`t3-test-safety.log`).
- Logs do app dev na janela do teste (`logs-app-janela-teste.txt`): preparo da lane com "verificacao fisica pos-gravacao
  concluida em E:\: 15/15" e "recibo do preparo gravado: modo bloqueado-lt"; nenhum erro novo. A unica linha de erro e
  o item antigo da fila ("Grand Theft Auto V ... restaurado como Erro"), que aparece igual na base.

## Falta para close (fecha_por: dono)

Num LT com BadAvatar v8, enviar um jogo por FTP para `Hdd1:` e, apos reiniciar a Aurora, ve-lo na lista sem tocar no
Manage Paths. Tambem do console: num cliente que cadastrou `Hdd1\Games` a mao, conferir que o Manage Paths fica com uma
linha so (achado menor da revisao da TASK-0046, a barra final).
