---
resultado: passou
base: 06e6c4f40ce556ec856bbdb9c825a3b04c064a1d
---
# Aceitacao de pipeline-disc-layout-forca-content-em-disco-jogavel-mgsv-disc-2_2026-11-17T22-26

Lote 1 de Aceitacao (execucao 20261214-1244), 2026-12-14. Task integrada: TASK-0021 (`7db2178f5a`, fix `de39eb98`).
Evidencia: `C:\projects\.pg-xbox360\evidencia\20261214-aceitacao-TASK-0028\` (driver Playwright descartavel
`aceitacao-e2e.cjs`; `base\` = controle positivo, `lane\` = ramo principal). Cada rodada usou um `APPDATA` isolado
(config propria: porta livre, destino local vazio), entao o `config.json` do dono nao foi tocado.

## Caminho do usuario (T2, roteiro `## Roteiro E2E`)

Pela UI do app, nas duas arvores: Baixar Jogos -> Catalogo Online / Xbox 360 -> filtro `Phantom Pain` -> release
`Metal Gear Solid V - The Phantom Pain (USA, Europe) ...` -> Pasta no PC -> metodo **GOD** -> "Escolher pasta e baixar
todos os 2 discos" (a janela nativa de pasta respondida com uma pasta local vazia) -> Fila. O Catalogo enfileira a
release inteira (Disc 1 + Disc 2); a Fila processa um disco por vez.

### Controle positivo — base da execucao `3f8c9e0e12` (sem as tasks), `deploy --at-base` -> `lanes\cache-3f8c9e0e1275`

- Binario em execucao: `godsend-windows-x64` PID 5600, `Path` em `C:\projects\.pg-xbox360\lanes\cache-3f8c9e0e1275\dist\`;
  banner `Xbox 360 Companion Backend Server` no console (`base\run.log`).
- O Disc 1 baixava do IA a 0,6 MB/s (~4 h), e o Disc 2 esperava por ele. Entao o Disc 1 foi removido da fila
  (`/queue/remove`, a mesma rota do botao "Remover da fila"; `base\notas.txt`) e o Disc 2 comecou na hora. O sinal e
  so do Disc 2.
- **Sintoma reproduzido** (`base\console-backend-trecho.txt`, `base\godsend-server.log` linha 292): o IA baixou a
  ISO inteira (7850 MB) e
  `FALLBACK ERROR: ia falhou para ... (Disc 2): disco de instalacao sem o conteudo que a tabela de compatibilidade espera (TitleID=4B4E085E disco=1): contentExtract: no content/ dir in ISO; raiz da ISO: master/, AvatarAssetPack (13799424 B), $SystemUpdate/, Default.xex (36884480 B), nxeart (577536 B), mgo_x360.xex (27475968 B)`;
  depois o Minerva ficou sem seeders e `[JOB ERROR] ... (Disc 2)`: a tarefa terminou em `Error`.
  O destino ficou sem `Content/` e sem GOD (so `.xbox-downloader/`).

### Ramo principal do lote — lane `wt-3` em `f5220059` (a base testada `06e6c4f4` + so docs do motor)

- O `dist\godsend-windows-x64.exe` da lane era de 14:18 (anterior a TASK-0022/0023, que tambem estao no ramo
  principal). A primeira rodada com ele foi abortada logo depois de enfileirar (`lane-abortada-binario-antigo\`),
  e a lane foi recompilada pelo `build --bug TASK-0028` do helper (rc 0, `lane-build.log`). Exe novo de 16:02,
  com as strings `nome diz disco` (TASK-0021) e `SettleInstallDiscWaits` (TASK-0023). O `renderer-dist` veio do
  `npm run renderer:build` (`lane-renderer-build.log`), e o `tsc` da lane estava atualizado.
- Binario em execucao: `godsend-windows-x64` PID 12708, `Path` em `C:\projects\.pg-xbox360\lanes\wt-3\dist\`;
  banner presente (`lane\run.log`).
- Caminho completo, sem remover nada: o Disc 1 baixou do IA (8142 MB) e saiu `content`
  (`DISC LAYOUT [... (Disc 1)]: pedido=god corrigido=content TitleID=4B4E085E disco=1/1 conteudo=true`, 4 pacotes,
  5,47 GB em `Content\0000000000000000\4B4E085E\00000002\`). O Disc 2 baixou do IA (`FALLBACK SUCCESS: ia`).
- **Comportamento certo presente:** o console do backend mostra
  `[17:04:08] DISC LAYOUT [Metal Gear Solid V - The Phantom Pain (USA, Europe) (En,Ja,Fr,De,Es,It,Pt,Ru) (Disc 2)]: TitleID=4B4E085E XEX declara disco=1, nome diz disco=2, a ISO nao tem content/ -> god`.
  As duas tarefas terminaram `Ready` / `Gravado no dispositivo!` (`lane\run.log`, `getQueue` as 20:07:09Z). O destino
  tem o GOD do Disc 2: `Games\METAL GEAR SOLID V - THE PHANTOM PAIN - 4B4E085E\00007000\1395B6F2` (45056 B) +
  `1395B6F2.data\Data0000..` (`lane\destino-arvore.txt`, 64 entradas).
- **Sinal do sintoma ausente:** nenhuma ocorrencia de `disco de instalacao sem o conteudo` no log do servidor da
  rodada (`grep -c` = 0), e nenhum `JOB ERROR`.
- Diferenca do roteiro (nao e falha): o roteiro esperava o GOD em `Content/0000000000000000/4B4E085E/00007000/`; o
  destino "Pasta no PC" grava o GOD em `Games\<TITULO> - <TitleID>\00007000\<hash>`. O hash e o `.data/` estao la.

## Regressao direcionada (T3)

- `go test -count=1 ./...` em `src/server` da lane: rc 0, 12 pacotes `ok` (incluindo `services/pipeline`, com os
  testes de `disc_layout_test.go`: GTA V Disco 1 sem arvore falha cedo, com arvore continua content, AC4 Disc 2 xex e
  os dois casos MGSV novos) -> `t3-go-test.log`.
- `npm --prefix src/electron-app run test:safety`: 557 pass / 0 fail (a linha de base do manual e 258/0, e nenhum
  passou a falhar) -> `t3-test-safety.log`.
- Regressao viva do multidisco: na lane, o Disc 1 de MGSV (disco de instalacao com `content/`) continuou `content` e
  foi gravado em `00000002`.

## Logs (T4)

O log do servidor da janela da lane (`lane\godsend-server.log`) so tem os 2 `data:status error: ECONNREFUSED` do
primeiro segundo, antes de o backend subir, e os `FALLBACK ERROR: huggingface ... jogo nao encontrado no catalogo`
esperados (o HF nao tem o titulo; na base acontece igual). Nenhum erro novo atribuivel ao fix.
