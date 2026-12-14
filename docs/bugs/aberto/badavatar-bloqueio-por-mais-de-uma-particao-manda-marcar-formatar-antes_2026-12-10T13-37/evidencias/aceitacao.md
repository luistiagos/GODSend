---
resultado: passou
base: 06e6c4f40ce556ec856bbdb9c825a3b04c064a1d
---
# Aceitacao de badavatar-bloqueio-por-mais-de-uma-particao-manda-marcar-formatar-antes_2026-12-10T13-37

Execucao 20261214-1244, lote 1 de Aceitacao. Task integrada: TASK-0016 (`f807b46b` fix + `c094c920` validacao). Lane `wt-1`
no HEAD `9ee67453` (= `06e6c4f4` + so o commit de docs do motor que criou a TASK-0026). Evidencia completa em
`C:\projects\.pg-xbox360\evidencia\20261214-1526-badavatar-particoes\` (prints so da janela do app, por `page.screenshot`).

## Como foi dirigido

O pendrive de teste (serial `247700023090`) **nao estava conectado** (`Get-Disk | Where SerialNumber -eq '247700023090'`
vazio), entao nao houve disco real dividido em duas unidades. A prova foi o **app real** (`npm start` da arvore, depois
Playwright `_electron.launch` sobre o `main.js` dela), pelo caminho do cliente no assistente da Home, com **uma unica peca
simulada**: a resposta do IPC `tools:badavatar-list-drives` no processo principal (trocada por `ipcMain.handle`), devolvendo
um dispositivo NTFS de 298,1 GB com `safety: { allowed: false, codes: ["MULTIPLE_MOUNTED_PARTITIONS"] }` — o mesmo veredito
que `assessDeviceSafety` da para um disco com duas unidades, e a mesma peca que o harness `badavatar-prepare-e2e.cjs`
simula. Script: `drive-app.cjs` na pasta da evidencia.

Caminho clicado (base e lane, iguais): Home "Iniciar preparação do pendrive/HD" -> "Se quer para Xbox 360 — clique aqui" ->
"Xbox Bloqueado ou Desbloqueio LT" -> "Avançar" -> "Gravar em um Pendrive ou HD" -> tela "Prepare seu pendrive ou HD" com o
dispositivo selecionado (prints `*-step-01..05-*.png`).

## Controle positivo (base da execucao `3f8c9e0e12`, `deploy --at-base` -> `lanes\cache-3f8c9e0e1275`)

- `npm start` na cache: `godsend-windows-x64` PID 35980 com Path
  `C:\projects\.pg-xbox360\lanes\cache-3f8c9e0e1275\dist\godsend-windows-x64.exe` (no run do Playwright: PID 21220, mesmo Path).
- **Sintoma reproduziu:** status "Não pode ser usado"; em vermelho *"Este dispositivo está dividido em mais de uma unidade.
  Marque “Formatar antes” para juntar tudo ou use outro pendrive ou HD."*; caixa "Formatar antes" **desabilitada** com
  *"…O formatador FAT32 não está disponível ou o dispositivo não passou na validação de segurança."*; "Preparar pendrive/HD"
  desabilitado. Identico ao print do chamado #569. Evidencia: `base-02-dispositivo-bloqueado.png`, `base-tela.txt`,
  `base-resultado.json`.

## T2 — ramo principal do lote (lane)

- `npm start` na lane: `godsend-windows-x64` PID 8632 com Path `C:\projects\.pg-xbox360\lanes\wt-1\dist\godsend-windows-x64.exe`
  (no run do Playwright: PID 31392, mesmo Path).
- **Sintoma ausente:** a pagina nao contem `Marque “Formatar antes”` (`textoMandaMarcarFormatarAntes: false`).
- **Comportamento certo presente:** mesmo status "Não pode ser usado"; texto vermelho *"Este pendrive ou HD está dividido em
  mais de uma unidade e, por segurança, o app não mexe nele. Use outro pendrive ou HD, ou junte tudo numa unidade só: no
  Windows, abra o Gerenciamento de Disco, exclua as unidades deste pendrive ou HD e crie uma unidade nova (isso apaga tudo o
  que está nele). Depois clique em Atualizar."* (cita outro pendrive/HD, Gerenciamento de Disco, o aviso de que apaga tudo e o
  botao "Atualizar", que existe na tela); a caixa "Formatar antes" e o botao "Preparar pendrive/HD" **continuam
  desabilitados** (o bloqueio de seguranca nao mudou). `pageErrors: []`. Evidencia: `lane-02-dispositivo-bloqueado.png`,
  `lane-tela.txt`, `lane-resultado.json`.

## T3 — regressao direcionada (na lane)

- `node tests/electron/badavatar-prepare-e2e.cjs` -> "E2E BadAvatar prepare flow verified across all 6 scenarios.", rc 0
  (cenarios 1-5: ENOENT, troca de disco, cancelar, erro do formatador, NTFS + reparo; nos 1 e 3 a caixa "Formatar antes" e
  clicavel num dispositivo permitido). `t3-harness.log`.
- `node --test tests/unit/*.test.cjs` -> tests 557, pass 557, fail 0 (inclui `deviceSafetyPolicy.test.cjs`). `t3-unit.log`.
- `go test -count=1 ./...` em `src/server` -> rc 0, 12 pacotes `ok`, nenhum FAIL. `t3-go.log`.

## T4 — logs

`%APPDATA%\xbox-360-companion-electron\logs\godsend-server-2026-12-14.log`, 15:26-15:39: a unica linha com "Erro" e
`QUEUE RESUME: "Grand Theft Auto V + MOD …" restaurado como Erro`, estado antigo da fila que aparece igual nas execucoes da
base e da lane: nao atribuivel ao fix. `config.json` do userData dev copiado antes e devolvido no fim (so o
`lastUpdateCheck` tinha mudado, gravado pelo proprio app). Todos os processos abertos pelo teste foram fechados.

## Falta para close

- Disco real: o pendrive de teste dividido em duas unidades (e de volta a uma unidade, "Pronto para uso"/"Precisa formatar"
  com a caixa habilitada) nao foi exercitado porque o pendrive nao estava conectado. O que o disco real acrescentaria e a
  deteccao de `MULTIPLE_MOUNTED_PARTITIONS` por `assessDeviceSafety`, que esta demanda nao alterou (coberta por
  `deviceSafetyPolicy.test.cjs`).
