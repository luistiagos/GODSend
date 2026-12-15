---
resultado: passou
base: 4bdca834f3bb6aa2617caddd2facda6ce707d178
---
# Aceitacao de badavatar-preparo-com-formatar-para-em-22-scandir-da-raiz-enoent-depois-do-fat32_2026-12-13T13-50

Lote 1 (pipeline 20261215-0214), 2026-12-15. Tasks integradas na base testada: TASK-0031 (`373fbe0419`) e TASK-0032
(`217e749001`), ancestrais de `4bdca834` (`git merge-base --is-ancestor`, rc 0). O HEAD da lane (`4ad3956b`) so soma docs
sobre a base.

Evidencia: `C:\projects\.pg-xbox360\evidencia\20261215-1250-badavatar-raiz-vazia-aceitacao\` (script Playwright
`drive-prepare.cjs`, sem nenhum mock: app real, IPC real, disco real; `*-run.log`, `*-resultado.json`, prints da janela
do app via `page.screenshot`, janelas do log `godsend-server-2026-12-15.log`).

## Ambiente

- Pendrive de teste `USB DISK 2.0`, serial `247700023090` (disco 2, `E:`, MBR/FAT32 14,4 GB), confirmado pelo serial
  antes de escrever; lock `C:\projects\.pendrive-teste-247700023090.lock` criado e removido no fim. `config.json` do
  userData dev copiado antes e devolvido no fim.
- Estado de partida do roteiro (FAT32 com raiz VAZIA, o que a formatacao deixa): a raiz de `E:` foi esvaziada
  (`Get-ChildItem -Force E:\` -> 0 entradas, sem `System Volume Information`).
- Mecanismo conferido nesta maquina (`mecanismo-readdir-raiz-vazia.txt`, node v24): `fs.readdirSync('E:\\')` ->
  `ENOENT: no such file or directory, scandir 'E:\'`; `lstat` -> diretorio; `access` -> ok. E exatamente a assinatura da
  telemetria 16427/16499.

## Limite: o caminho com "Formatar antes" nao foi dirigido

"Formatar antes" eleva o formatador por UAC (`fat32Format.ts`: `Start-Process -Verb RunAs`; nesta maquina UAC ligado,
`ConsentPromptBehaviorAdmin=5`, `PromptOnSecureDesktop=1`, sessao nao elevada). A sessao roda sem o dono e nao pode
aprovar o prompt na area de trabalho segura, entao o preparo com formatar nao foi executado nem na base nem na lane.
Substituto: o mesmo estado que a formatacao entrega (FAT32 com raiz vazia) montado esvaziando a raiz, e o preparo
SEM formatar, que na lane passa pelas duas leituras corrigidas: `findBrokenEntries` a 3% (TASK-0032) e
`quarantineConflictingRootBootEntries` a 22% (TASK-0031). Entre 3% e 22% nada grava na raiz do dispositivo (o staging e
no PC, `fixedBadAvatarPreparationService.ts::runFixedPreparation`), entao a raiz ainda esta vazia no `readdir` de 22%.
**Falta para close:** preparo com "Formatar antes" num HD > 32 GB real (cliente do #585, ou o dono aprovando o UAC).

## Controle positivo (base `f295f846`, `deploy --at-base` -> `lanes\cache-f295f84692d7`)

- Backend em execucao: `C:\projects\.pg-xbox360\lanes\cache-f295f84692d7\dist\godsend-windows-x64.exe` (`base-resultado.json`).
- Home -> assistente -> "Xbox Bloqueado ou LT" -> pagina de preparo -> `E:\ — Dispositivo USB removivel (14.4 GB)`,
  "FAT32 · Pronto para uso"; "Formatar antes" desmarcada, requisitos aceitos -> "Preparar pendrive/HD".
- **Sintoma presente:** para em 3% com "O seu pendrive ou HD (E:) esta com erros de gravacao ... Clique no botao
  'Reparar (CHKDSK)'" num pendrive vazio e sadio. Log (`base-log-janela.txt`):
  `15:53:44.460Z APP_BADAVATAR sistema de arquivos danificado em E:\: entradas ilegiveis: E:\ (ENOENT)` e
  `falha no preparo: modo=badavatar; formatar=false; unidade=E:\; fase=Conferindo o sistema de arquivos do pendrive… (3%)`.
  E o passo 3 do roteiro (variante da TASK-0032). O sintoma a 22% da base so aparece com formatar (limite acima); o
  ENOENT da raiz vazia que o causa esta provado pelo `readdir` direto e pelos testes de unidade da TASK-0031.

## T2 — o cliente de novo (lane = ramo principal `4bdca834`, `npm start` e Playwright)

- `npm start` na lane (build do renderer + tsc), fechado pelo PID; depois o Playwright sobre o `main.js` da lane.
  Backend em execucao: `C:\projects\.pg-xbox360\lanes\wt-2\dist\godsend-windows-x64.exe` (`lane-resultado.json`).
- Mesmo caminho, mesma raiz vazia. **Sintoma ausente, comportamento correto presente:** 3% -> 13% -> 17% -> 20% -> 24%
  (passou pela fase de 22%) -> 99% -> "Pronto! O pendrive esta preparado para o Xbox 360." (`lane-run.log`).
  Raiz depois: `.xbox-downloader`, `Aurora`, `BadUpdatePayload`, `Content`, `launch.ini`, ... Log da janela
  (`lane-log-janela.txt`): `verificacao fisica pos-gravacao concluida em E:\: 15/15` e `recibo do preparo gravado`; 0
  linhas com `ENOENT`, `scandir` ou `falha no preparo`.
- O ultimo print de pagina inteira (`lane-03-final.png`) estourou o tempo do Playwright depois do "Pronto" (so o print;
  o texto final esta no `lane-resultado.json`).

## T3 — regressao direcionada

- `npm --prefix src/electron-app run test:safety` na lane: 601 tests, 601 pass, 0 fail, rc 0 (`t3-test-safety.txt`).
- `go test -count=1 ./...` em `src/server`: 12 pacotes `ok`, rc 0 (`t3-go-test.txt`).
- Preparo sem formatar no pendrive JA preparado com um `default.xex` solto na raiz (lane): "Pronto", e o arquivo foi para
  `E:\.xbox-downloader\quarantine\root-boot-conflicts-WXxwfN\default.xex`; log
  `arquivos conflitantes na raiz isolados em quarentena (prevencao de E71): default.xex` (`t3-quarentena.txt`,
  `t3-log-janela.txt`). A quarentena continua funcionando com a raiz nao vazia.
- Nao refeitos pela UI: o status do disco em Jogos Instalados e o pendrive desconectado no meio; cobertos pelos casos de
  unidade das tasks (`lstat` falhando / `EIO` continuam rejeitando; subpasta com ENOENT continua acusada), verdes no
  `test:safety` acima.

## T4 — logs

Janela do teste (`base-log-janela.txt`, `lane-log-janela.txt`, `t3-log-janela.txt`): sem erro novo atribuivel ao fix;
`pageErrors` vazio nas execucoes.
