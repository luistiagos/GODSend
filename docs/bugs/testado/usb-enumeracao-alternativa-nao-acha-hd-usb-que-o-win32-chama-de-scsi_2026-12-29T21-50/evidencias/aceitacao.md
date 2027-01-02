---
resultado: passou
base: cb21aa9a9f7f1d991cd79700b6eca63e5a7577d3
---
# Aceitacao de usb-enumeracao-alternativa-nao-acha-hd-usb-que-o-win32-chama-de-scsi_2026-12-29T21-50

Lote 1, execucao 20270101-2216, 2027-01-02. A tarefa integrada e a TASK-0068 (`f0721b69cf`). Comparei duas arvores:

- **base da execucao:** `4307eb30e049...`, compilada por `deploy --at-base` em `C:\projects\.pg-xbox360\lanes\cache-4307eb30e049`;
- **ramo principal do lote:** `cb21aa9a`, a lane `wt-6`. A lane recebeu depois so commits de `docs/` (`git log cb21aa9a..HEAD`) e foi compilada por `build --bug TASK-0079`, que saiu com `rc=0`.

A evidencia esta em `C:\projects\.pg-xbox360\evidencia\20270102-aceitacao-TASK-0079\`.

Tudo foi somente leitura, e nada gravou em disco: so houve consultas CIM e o app aberto e fechado.

## Estado de partida (roteiro, passo 1)

- `Get-Disk` (`estado-getdisk.txt`): disco 0 `WD Green SN350 2TB` NVMe, disco 1 `Patriot M.2 P320 512GB` NVMe, disco 2 `USB DISK 2.0` USB com serial `247700023090` (o pendrive de teste). Nenhum HD USB UASP esta plugado.
- `Win32_DiskDrive` (`estado-win32diskdrive.txt`): os dois NVMe aparecem com `InterfaceType = SCSI` e o pendrive com `USB`, `USBSTOR\DISK&VEN_&PROD_USB_DISK_2.0&REV_PMAP\270039F46C714702&0`, no `E:` (FAT32, `BADAVATAR`).
- Criei o lock do pendrive e o apaguei no fim. O `config.json` do userData dev foi copiado antes e continua igual depois (`cmp`).

## App da base e da lane (caminho do manual)

Abri o `npm start` de cada arvore e fechei so os PIDs que eu tinha aberto:

- **base, a partir da cache:** `godsend-windows-x64` com PID 24620 e `Path` `...\lanes\cache-4307eb30e049\dist\godsend-windows-x64.exe` (`base-processos.txt`);
- **lane:** `godsend-windows-x64` com PID 25784 e `Path` `...\lanes\wt-6\dist\godsend-windows-x64.exe` (`lane-processos.txt`).

O primeiro `npm start` da lane abriu sem backend, porque a lane ainda nao estava compilada e o `dist\` so tinha `tools`. Fechei esse app, compilei pelo helper e abri de novo. Com o Go no ar, as duas arvores listam `E:\:permitida` pela via normal: as janelas 25348 (base) e 12920 (lane) em `logs-app-janela-teste.txt`.

O sintoma nao tem caminho de UI. Ele exige o Go fora do ar, pela HTTP e pela linha de comando, e o Storage Management sem devolver a particao; o doc diz isso no Roteiro E2E. Por isso a prova e o roteiro abaixo, com o app fechado.

## T2, controle positivo na base (roteiro, passos 2 e 3)

O roteiro extrai o `ENUMERATE_USB_SCRIPT` do `.ts` da arvore para um `.ps1` na evidencia. Depois roda `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "& { function Get-Disk {}; . '<ps1>' }"`, com o CIM real. Comando: `node roteiro.cjs <arvore> <rotulo>`.

- **Roteiro** (`base-roteiro-saida.txt`): `rc=0`, a saida e `[]`, e o pendrive USB montado em `E:` **nao aparece** pelo ultimo recurso. O sinal do sintoma apareceu: falta a linha do disco USB no JSON do ultimo recurso.
- **Entrada publica do app** (`node app-entrada.cjs <cache> base E:\`, `base-app-entrada-saida.txt`): o `readWindowsUsbDiskLayout("E:\\")` e o `.js` que o `tsc` gerou na cache. Rodei em node puro: sem Go e sem backend ouvindo, e o mock de `spawn` poe `function Get-Disk {}` na frente do script. Resultado: `null`, com um spawn do PowerShell que saiu com `rc=0` e `[]`.
- **Limite do controle:** o controle usa o pendrive (`InterfaceType = USB`), e nao o HD UASP do dono, que nao esta nesta maquina. Na base, o pendrive tambem some por causa do escape `-replace '\\','\\'` da consulta `ASSOCIATORS OF` (nota ao plano da TASK-0068). E a mesma linha do ultimo recurso que o HD UASP precisa.

## T2, ramo principal na lane (roteiro, passo 4)

- **Roteiro** (`lane-roteiro-saida.txt`): `rc=0`, uma linha so: `RootPath` `E:\`, `DiskNumber -1`, `BusType USB`, `DiskPath \\.\PHYSICALDRIVE2` e serial `247700023090`. `C:` e `D:`, os NVMe, **ausentes**.
- **Consulta do passo 4**, no mesmo roteiro: `Win32_USBControllerDevice` devolveu **23** entradas. Os dois NVMe `SCSI\DISK&VEN_NVME...` deram `False` e o disco do pendrive `USBSTOR\...` deu `True`. A consulta nova respondeu, olhou os NVMe e os recusou. Na base a mesma consulta da igual (23, `False`, `False`, `True`), porque ela so le o CIM; quem usa o resultado e o filtro da lane.
- **Entrada publica do app** (`lane-app-entrada-saida.txt`): o `readWindowsUsbDiskLayout("E:\\")` da lane deu um objeto com `busType` `USB`, `diskNumber` `-1` e `diskPath` `\\.\PHYSICALDRIVE2`. `readWindowsUsbDiskLayout("C:\\")` deu `null` (`lane-C-app-entrada-saida.txt`), com a mesma saida do script, que so traz o `E:\`. O controle da ausencia e a presenca do `E:\` nessa mesma execucao.
- Resultado: o sinal do sintoma esta **ausente** e o comportamento certo esta **presente**. O disco USB aparece pelo ultimo recurso e os discos internos continuam fora.

## T3, regressao direcionada (roteiro, passo 5)

- `npm --prefix src/electron-app run test:safety` na lane (`lane-test-safety.log`): `tests 841`, `pass 841`, `fail 0`, `rc=0`.
- Os dois testes novos passaram:
  - `ultimo recurso: HD UASP (SCSI) na arvore do controlador USB entra; NVMe SCSI fora dela nao; pendrive USB continua`;
  - `ultimo recurso: com Win32_USBControllerDevice falhando vale so InterfaceType USB`.
- Os vizinhos (`usbFixedDriveMerge`, `xboxDiskLayoutPolicy`, `xboxOneSeriesUsbService`) estao na mesma suite, sem `fail`.
- O pendrive de teste continua aparecendo pelo ultimo recurso, e agora aparece de verdade (T2 acima).

## T4, logs

No `godsend-server-2027-01-02.log` do userData dev, filtrei os PIDs das minhas janelas (`logs-app-janela-teste.txt`):

- 25348 (base) e 12920 (lane): nenhuma linha de erro.
- 11632: os erros sao `Backend binary not found` e `ECONNREFUSED`, do primeiro `npm start` da lane, antes do build. Nao tem relacao com a correcao.

## Falta para close (fecha_por: dono)

- **HD USB UASP real** (`InterfaceType = SCSI`): com ele plugado, rodar o roteiro na lane. O esperado e a linha da letra dele no JSON e `True` para o `SCSI\DISK&...` dele na consulta do passo 4.
  - Nao ha HD UASP nesta maquina.
  - O que sustenta a correcao: o no de disco `USBSTOR\...`, neto do controlador, esta na arvore (medido aqui: `True`), que e a mesma posicao do `SCSI\DISK&...` do UASP (fixture Go `eject_test.go`). O teste de unidade cobre o HD `SCSI` na arvore.
