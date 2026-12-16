---
resultado: passou
base: 06e6c4f40ce556ec856bbdb9c825a3b04c064a1d
---
# Aceitacao de pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40

Execucao 20261214-1244, lote 1, task `prova` TASK-0029. Tasks integradas: TASK-0022 (`7c801b17`/47e09ae6bb),
TASK-0023 (`85d68513`/06e6c4f40c). Evidencia completa: `C:\projects\.pg-xbox360\evidencia\20261214-aceitacao-TASK-0029\`.

**Caminho usado: Caminho B do `## Roteiro E2E`** (destino = pasta local). O pendrive de teste (serial `247700023090`)
nao estava conectado (`Get-Disk` listou so os 2 SSDs internos), entao o **Caminho A** (Disco 1 falhando por falta de espaco
no pendrive, que passa pelo `ReleaseGameJob` da TASK-0022) fica em **falta para close**; esse ramo esta coberto pelos testes
de unidade `TestPlayableDiscTurnsErrorWhenTheInstallDiscJobFails`/`TestProviderErrorMidFallbackDoesNotTurnThePlayableDisc`
(verdes, abaixo). Boot no console: falta para close (nao ha console de teste).

Preparo nas duas rodadas: `npm start -- --remote-debugging-port=9333` (o app real; Playwright so conecta por CDP para print e
clique), `config.json` do userData copiado antes e devolvido no fim (`{"lastUpdateCheck":..., "serverPort":8082}`). Disco 2
enfileirado sozinho pelas rotas do `browse:queue-game` (`/register?...&mode=local&install_type=god&local_root=<destino>` e
`/trigger?...&priority=huggingface,ia,minerva`); o `/trigger` auto-enfileirou o Disco 1 (`TRIGGER MULTI-DISC: Auto-enqueuing
companion disc`). Remocao do Disco 1 pelo botao "Remover da fila" da tela Fila, com o Disco 1 `Processando` (baixando).

## Controle positivo (base da execucao 3f8c9e0e12, `deploy --at-base` -> `lanes\cache-3f8c9e0e1275`)

- Binario: `godsend-windows-x64` PID 30708, Path `C:\projects\.pg-xbox360\lanes\cache-3f8c9e0e1275\dist\godsend-windows-x64.exe`.
- Passo 2: Disco 2 `Processando`, Disco 1 `Na fila` (`base-01-fila-disco2-processando.png`).
- Passo 3: Disco 2 `Pronto` com "ATENCAO: o conteudo de instalacao do Disco 1 ainda sera gravado pela tarefa ..."
  (`base-02-disco2-pronto-com-aviso.png`, `base-q1-disco2-terminou.json`; log `MULTI-DISC [... (Disc 2) (Play)]: ATENCAO ...`
  20:54:44Z).
- Remocao do Disco 1 `Processando` (log `QUEUE: removed job "... (Disc 1) (Install)"` 21:01:38Z).
- **Sinal do sintoma PRESENTE:** o Disco 2 continua `Pronto` com o aviso que cita a tarefa ja removida
  (`base-04-fila-depois-de-remover-disco1.png`, `base-q2-final.json`) — a Fila do chamado #586. Controle positivo OK.
- Rodada 1 da base descartada (`descartado-rodada-base-1/`): o primeiro localizador do meu script casou a linha do Disco 2
  (a mensagem dele cita o nome da tarefa do Disco 1) e removeu o Disco 2. Corrigido para titulo exato e refeito do zero.

## Ramo principal do lote (lane wt-4, base 06e6c4f40c)

- O `dist\godsend-windows-x64.exe` da lane era de 14:13 (antes das tasks, 15:21) e nao continha "terminou sem grava-lo";
  rodei `build --bug TASK-0029` do helper (rc 0) e conferi a string no binario novo (18:09). Base (cache) sem a string, lane com.
- Binario: PID 26444, Path `C:\projects\.pg-xbox360\lanes\wt-4\dist\godsend-windows-x64.exe` (`lane-processo.txt`).
- Passo 2 e 3 iguais a base (`lane-01-...png`, `lane-02-disco2-pronto-com-aviso.png`; log `MULTI-DISC ... ATENCAO` 21:28:22Z).
- Remocao do Disco 1 `Processando` as 21:30:15Z.
- **Sinal do sintoma AUSENTE e comportamento certo PRESENTE:** o Disco 2 passa a `Erro` com "Esta versão do jogo só funciona
  com o conteúdo de instalação do Disco 1, que não veio no arquivo baixado e não está no pendrive ou HD. Baixe também o Disco 1
  deste jogo para o mesmo pendrive ou HD, ou escolha outra versão do jogo na lista, e tente novamente."
  (`lane-03-logo-apos-remover-disco1.png`, `lane-04-fila-20s-depois.png`, `lane-q2-final.json`). Console do backend:
  `[JOB ERROR] ... (Disc 2) (Play): release incompleta: ... exige o conteudo de instalacao do Disco 1 em
  Content/0000000000000000/545408A7/00000002, e a tarefa "... (Disc 1) (Install)" que ia grava-lo terminou sem grava-lo`
  (`lane-log-trechos.txt`) — o passo 6 do roteiro.

## Regressao direcionada (T3) e logs (T4)

- Testes novos das duas tasks, `go test -count=1 -v -run 'InstallDisc|Settle|AwaitInstall|RemovingQueuedInstallDisc|ClearingTheQueue|PlayableDisc' ./app ./services/pipeline ./interfaces/http`
  -> 20 PASS, 3 `ok` (`lane-T3-testes-novos.txt`), inclusive a ordem boa (`TestInstallDiscReadyKeepsThePlayableDiscReady`) e o
  erro intermediario do fallback (`TestProviderErrorMidFallbackDoesNotTurnThePlayableDisc`).
- `go test -count=1 ./...` em `src/server`: todos `ok` menos `infrastructure/torrent` 1 vez, rodando junto com a conversao GOD
  do Disco 2; repetido 6x na lane -> 6 `ok`; passa na base; o lote nao toca `infrastructure/` (diff vazio). Intermitente sob
  carga, nao atribuivel (`lane-T3-go-test.txt`; ver Observacoes da task).
- `npm --prefix src/electron-app run test:safety` -> 557 pass / 0 fail (`lane-T3-test-safety.txt`).
- "Limpar tudo": a UI nao tem esse botao (so a rota `/queue/remove` sem `game`); pela rota, com o Disco 2 `Erro` na Fila ->
  `cleared 2`, Fila `null` 15 s depois e depois de fechar e reabrir o app (`lane-T3-limpar-tudo.txt`,
  `lane-05-fila-apos-limpar-e-reabrir.txt`). O cenario exato do roteiro (Disco 2 `Pronto` + Disco 1 `Na fila`) ficou no
  teste de unidade `TestClearingTheQueueResurrectsNothing` (verde), para nao gastar outro download de 7,4 GB no slot.
- T4: na janela da lane (21:11Z em diante), as linhas de erro do log sao so o fallback do HF ("jogo nao encontrado no
  catalogo", igual a base), o `[JOB ERROR]` da correcao e o cancelamento do Disco 1 pelo usuario (`lane-T4-erros-log.txt`).

## Falta para close

- Caminho A (pendrive de teste; Disco 1 falhando por falta de espaco -> `ReleaseGameJob`): pendrive ausente nesta janela.
- Boot do GTA V no console.
