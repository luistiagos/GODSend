---
resultado: passou
base: 1bccefc3a37810979ae119c0c82876a8bbed61a5
---
# Aceitacao de electron-renderer-fila-mostra-erro-de-usb-para-release-incompleta-porque_2026-12-01T14-33

Execucao 20261212-2225, lote 1 (modo lote). Task integrada: TASK-0010 (`532edf0`, `1bccefc`). Roteiro: `## Roteiro E2E`
do doc da demanda. Evidencia (prints so da janela do app via `page.screenshot`, logs, roteiro Playwright descartavel
`aceitacao-e2e.cjs`): `C:\projects\.pg-xbox360\evidencia\20261212-2241-aceitacao-task-0011\`.

## Preparo

- ISO de teste `Grand Theft Auto V (World) (Disc 2) (Play).iso` (98 KB, TitleID `545408A7`) e os 4 pacotes
  `545408A70000000[0-3]` gerados por um `_test.go` temporario em `services/pipeline/` (`buildAc4Disc2XexISO` + troca do
  TitleID como em `TestPlayableGTAVISORequiresInstallContent`; `writeGTAVInstallSet`). Apagado logo depois; `git status`
  limpo.
- Cada rodada usa `APPDATA` proprio (config.json com `transferFolder` = `<rodada>\run\transfer` com a ISO, porta livre):
  o `%APPDATA%\xbox-360-companion-electron` do dono nao foi tocado. A janela nativa "Escolha a pasta" e respondida pelo
  roteiro (`dialog.showOpenDialog` no processo main) com `<rodada>\run\destino` (pasta local vazia).
- Caminho na UI (Playwright `_electron.launch` sobre o `main.js` da arvore): Baixar Jogos -> Biblioteca Local -> card
  "Grand Theft Auto V" -> "Pasta no PC" -> marca "Entendi e quero baixar assim mesmo" (aviso de multidisco incompleto
  do dialogo) -> "Salvar em uma pasta…" -> "Ir para a Fila" -> espera o job terminar.

## 1. Controle positivo (base da execucao 0293cc8, `deploy --at-base`)

- App rodando de `C:\projects\.pg-xbox360\lanes\cache-0293cc84f83a`: `godsend-windows-x64` PID 52756, `Path`
  `...\lanes\cache-0293cc84f83a\dist\godsend-windows-x64.exe`; banner do backend presente.
- **Sintoma reproduzido.** Job `Error`; a linha da Fila (DOM `p.text-red-300`) e o `GET /queue` mostram o texto
  tecnico cru: `release incompleta: Grand Theft Auto V (World) (Disc 2) (Play) exige o conteudo de instalacao do Disco 1
  em Content/0000000000000000/545408A7/00000002, que nao veio no arquivo baixado nem esta no destino (faltam
  545408A700000000, 545408A700000001, 545408A700000002, 545408A700000003)`.
- Evidencia: `base\03-fila-erro.png`, `base\run.log`, `base\fila-texto.txt`. App fechado (so o que o roteiro abriu).

## 2. T2 no ramo principal (lane wt-1, HEAD testado 1bccefc + docs)

- `build --bug TASK-0011` do helper (rc 0; `dist\godsend-windows-x64.exe` 23:06:45) + `npm run renderer:build` (rc 0).
- App da lane: `godsend-windows-x64` PID 47120, `Path` `C:\projects\.pg-xbox360\lanes\wt-1\dist\godsend-windows-x64.exe`;
  banner `Xbox 360 Companion Backend Server v2.12.149`.
- **Sintoma ausente, comportamento certo presente.** Job `Error`; a Fila mostra, identica ao `message` do `GET /queue`:
  `Esta versão do jogo só funciona com o conteúdo de instalação do Disco 1, que não veio no arquivo baixado e não está
  no pendrive ou HD. Baixe também o Disco 1 deste jogo para o mesmo pendrive ou HD, ou escolha outra versão do jogo na
  lista, e tente novamente.` Sem `release incompleta`, `Content/`, `545408A7`, `faltam` e sem `Confira a conexão USB`.
- Console do backend mantem o log tecnico: `[23:08:04] [JOB ERROR] Grand Theft Auto V (World) (Disc 2) (Play): release
  incompleta: ... (faltam 545408A700000000, ...)`.
- Evidencia: `lane\03-fila-erro.png`, `lane\run.log`, `lane\fila-texto.txt`.

## 3. Regressao direcionada

- **Disco 1 no destino:** os 4 pacotes em `<destino>\Content\0000000000000000\545408A7\00000002` e o mesmo caminho na
  UI de novo: console `MULTI-DISC [...]: conteúdo de instalação do Disco 1 conferido no destino`, `LOCAL GOD: 2 arquivos
  -> ...\destino\Games\GTA V - 545408A7`, job `Ready` / `Gravado no dispositivo!`, nenhuma linha de erro na Fila
  (`lane\04-regressao-fila.png`).
- `go test -count=1 ./...` em `src/server`: rc 0, 12 pacotes `ok`, nenhum `FAIL` (`t3-go-test.log`).
- `npm --prefix src/electron-app run test:safety` (tsc + renderer:typecheck + unit): rc 0, 552 tests, 552 pass, 0 fail
  (`t3-test-safety.log`). A falha de ambiente `verify-go-binaries` citada na TASK-0010 nao aparece (o `dist/` agora tem
  os binarios).
- T4, logs das janelas de teste (`<rodada>\run\appdata\Electron\logs`): na base, o erro de CSP das Google Fonts (corrigido
  pela TASK-0009, ausente na lane) e `ECONNREFUSED` do `data:status` no boot (backend ainda subindo; tambem na base). Na
  lane, alem do `ECONNREFUSED` do boot, uma linha `sandboxed_renderer.bundle.js script failed to run` do Electron no
  arranque sob Playwright; o app carregou e funcionou em seguida, e o fix (so `user_error.go` + testes) nao toca o
  Electron. Nenhum erro novo atribuivel ao fix.

## Fora do escopo (o que so o cliente prova)

- Pendrive/HD FAT32 real e console: o defeito e de texto, nao depende de FAT32/USB (destino local substitui, como o
  roteiro manda).
