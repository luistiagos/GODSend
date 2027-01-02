---
resultado: passou
base: cb21aa9a9f7f1d991cd79700b6eca63e5a7577d3
---
# Aceitacao de pipeline-saints-row-de-disco-unico-e-recusado-como-disco-de-instalacao_2026-12-30T15-40

Execucao 20270101-2216, lote 1 (modo lote), task `prova` TASK-0078, task integrada TASK-0069 (`29f47bf053`, ancestral
do HEAD da lane). Base testada = ramo principal do lote `cb21aa9a`; o HEAD da lane (`7e36b100`) so tem commits de
`docs/` depois dele. Sem `sync`.

Evidencia: `C:\projects\.pg-xbox360\evidencia\20270102-0116-saints-row-disco-unico\` (script `saintsrow.cjs`,
Playwright `_electron.launch` sobre o `main.js` da arvore, adaptado do `alien.cjs` da TASK-0045; prints so da
janela do app por `page.screenshot`).

Caminho do usuario (Roteiro E2E), igual nas duas arvores: Configuracoes -> Modo Simplificado desmarcado (para
escolher o metodo; a prioridade das fontes ficou a padrao HF, IA, Minerva) -> Baixar Jogos, filtro "Saints Row" ->
card "Saints Row - The Third" -> metodo **GOD** clicado -> Pasta no PC -> "Salvar em uma pasta..." (o dialogo nativo
devolve uma pasta local vazia) -> Fila ate terminar.

## 1. Controle positivo (base da execucao `4307eb30e0`, `deploy --at-base`)

- `deploy --at-base --bug TASK-0078` -> rc 0, base compilada em `lanes\cache-4307eb30e049`; `vite build` nela (parte
  do `npm start`). Binario em execucao: `Get-Process godsend-windows-x64` -> `Path :
  C:\projects\.pg-xbox360\lanes\cache-4307eb30e049\dist\godsend-windows-x64.exe`; log do app: `[INFO] Starting:
  ...cache-4307eb30e049\dist\godsend-windows-x64.exe`.
- Observado (`base-run.log`, `base-backend-log.txt` l. 219-220): download da ISO pelo IA (7619 MB), extracao, e entao
  `FALLBACK FAILED [Saints Row - The Third (USA, Europe)]: huggingface: jogo nao encontrado no catalogo | ia: disco de
  instalacao sem o conteudo que a tabela de compatibilidade espera (TitleID=5451086D disco=1): contentExtract: no
  content/ dir in ISO; raiz da ISO: cache/, AvatarAssetPack (13799424 B), $SystemUpdate/, AvatarAwards (610304 B),
  nxeart (729088 B), default.xex (15880192 B), videos/ | minerva: ... sem fontes ativas (peers: 70, seeders: 0)`.
  Mensagem e raiz identicas as da telemetria (17947/18899). Tarefa final `Error` (`base-queue-final.json`,
  `base-07-fila.png`). Destino: so `.xbox-downloader/xbox-companion-device-id`, nenhum jogo gravado
  (`base-dest-tree.txt`). **O sintoma apareceu.**

## 2. T2 — ramo principal do lote (app da lane)

- `build --bug TASK-0078` -> rc 0 (`lane-build.txt`; a lane nao tinha `dist\godsend*.exe`), `vite build` rc 0.
  Binario em execucao: `Path : C:\projects\.pg-xbox360\lanes\wt-5\dist\godsend-windows-x64.exe`; log: `[INFO]
  Starting: C:\projects\.pg-xbox360\lanes\wt-5\dist\godsend-windows-x64.exe`.
- Observado (`lane-run.log`, `lane-backend-log.txt`): HF `jogo nao encontrado no catalogo` -> IA, download 7619 MB,
  extracao, `DISC LAYOUT [Saints Row - The Third (USA, Europe)]: TitleID=5451086D disco=1 pela tabela, nome sem numero
  nem papel de disco, a ISO nao tem content/ -> god` (l. 146, a linha da regra nova), `Converting to GOD...`,
  `Gravando e verificando... (x/46)`, `FALLBACK SUCCESS: ia`. Tarefa final **`Ready`: "Gravado no dispositivo!"**
  (`lane-queue-final.json`, `lane-07-fila.png`). A mensagem `disco de instalacao sem o conteudo` nao aparece.
- Destino (`lane-dest-tree.txt`, `lane-dest-files.txt`): `Games/Saints Row - The Third - 5451086D/00007000/4F438D81`
  (45056 B, comeca com `LIVE`) + `4F438D81.data/` com 45 partes `Data0000..` (7,1 GB). O roteiro previa
  `Content/0000000000000000/5451086D/00007000/...`; o caminho certo para GOD em pasta e o de
  `services/pipeline/local_install.go::localGODDir` (`<raiz>/Games/<nome> - <TitleID>/`, l. 154-167): `Content/` e o
  de disco de instalacao (ex.: Alien na TASK-0045). O GOD (tipo `00007000`) esta la, como o criterio pede.
- **Sinal do sintoma ausente e comportamento certo presente.** O GOD abrir no console (criterio 1 do doc) fica para o
  cliente: nao ha console de teste (manual).

## 3. T3 — regressao direcionada

- `go test -count=1 ./...` em `src/server` da lane -> rc 0, 15 pacotes `ok`, 2 sem testes (`lane-go-test.txt`).
- `go test -count=1 ./services/pipeline -run 'ResolveISOInstallType' -v` -> rc 0, 13 PASS, 0 FAIL
  (`lane-go-test-disc-layout.txt`): entre eles GTA V `(Disc 1) (Install)` sem arvore erro / com arvore content
  (`...FailsEarlyNamingTheRoot...`, `...KeepsTableContent...`), MGSV `(Disc 2)` god e `(Disc 1)` erro, Full Package /
  Dragon's Dogma / BioShock Infinite / Fallout 3 FR erro (`...InstallDiscNamesWithoutContentStillFailEarly`), AC4 xex,
  Batman content sem `default.xex`, ISO corrompida. Cobre o criterio 2 ("Full Package, MGSV Disc 1 e GTA V Disc 1
  seguem como hoje").
- `npm --prefix src/electron-app run test:safety` -> 841 tests, 841 pass, 0 fail, rc 0 (`lane-test-safety.txt`). A
  1a rodada, antes do `build` da lane, deu 1 fail em `verifyGoBinaries.test.cjs` (`expand('windows-all')` sem
  `windows-x64` porque `dist\` nao tinha os binarios: `lane-test-safety-sem-dist.txt`); depois do `build`, 0 fail.
  Ambiente, nao regressao.

## 4. T4 — logs da janela de teste

- `lane-backend-log.txt` (159 linhas, so o PID do launch da lane): sem `panic`; o unico `ERROR` e o `FALLBACK ERROR`
  esperado do HF (jogo fora do catalogo HF). O `console error ... sandboxed_renderer.bundle.js ... preloadScripts` do
  renderer aparece tambem na base (`base-backend-log.txt`) e em log de 2026-12-16: anterior, e a correcao e so Go.

## Ambiente restaurado

- `pending_queue\e63712d1d9c4e8b1557b6086.json` (GTA 5 rastreado, que o app retomaria com destino `E:\`) tirado da
  cache e da lane durante o teste e devolvido; as entradas do Saints Row que o teste criou foram apagadas, com
  `Ready\`/`Temp\` do Saints Row na cache. Destinos de teste apagados.
- `%APPDATA%\xbox-360-companion-electron\config.json` (o do manual) nao foi tocado (`cmp` igual a copia). O launch
  pelo Playwright usa `%APPDATA%\Electron` (log: `userData=C:\Users\luist\AppData\Roaming\Electron`); nele o teste
  gravou `simpleMode: false`, e a chave foi tirada no fim (na 1a rodada, a da base, a tela mostrava o Modo Simplificado marcado: `base-run.log`, "antes: true"; na da lane
  ja vinha desmarcado pela rodada da base). Nao
  havia copia previa desse arquivo: o resto dele (`lastUpdateCheck`, `installId`) ficou como o app deixou.
