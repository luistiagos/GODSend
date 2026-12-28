---
fecha_por: dono
---
# Bug: a Aurora lista os jogos no primeiro uso e, minutos depois, fica em "0 of 0" sem nenhum caminho de varredura

- **Detectado em:** 2026-12-28 17:15 (chamado #679 do painel, sessão `182029454962895@lid`, conta 3355)
- **Problema:** #114
- **Origem:** conversa de suporte + leitura de `readyToPlayConfiguration.ts::generateAuroraReadyToPlayFilterLua`
- **Classe:** falha funcional, ainda sem causa (passada 1)
- **Severidade:** P2. O cliente abre o console e não vê nenhum jogo; há contorno manual, mas ele levou cerca de 30 minutos para chegar a ele
- **Complexidade:** não estimada, depende da causa
- **Reincidência:** sintoma parecido com [aurora-vazia-no-primeiro-boot](../../implementado/), mas aqui os jogos apareceram antes e sumiram depois

## Sintoma, na ordem que o cliente viveu (2026-12-26, hora local)

Xbox 360 com LT, pendrive preparado no PC por volta das 22:50 com o Companion baixado naquele dia.

1. A Aurora abre e lista jogos: *"5 of 6"* (`[258529]`).
2. 23:08, reaberta pelo XeXMenu (`Usb0:\Aurora\default.xex`): *"1 of 6"* (`[258586]`).
3. O cliente entra no DashLaunch e volta para a Aurora.
4. 23:17: *"No Titles Found 0 of 0"*, com Show All (`[258624]`, `[258688]`). AutoScan aparece desmarcado (`[258692]`) e, em Manage Paths:
   ***"There are currently no scan paths."*** (`[258695]`).
5. Contorno: Manage Paths, Add, `\Xbox360\System\Usb0\games`, Scan Now. Os jogos voltaram (`[258699]` a `[258714]`).

Esperado: caminhos e AutoScan gravados uma vez continuam gravados, ou são refeitos sozinhos na abertura seguinte.

## Evidência

- Versão publicada em 2026-12-26: 2.12.166 (2026-12-22). **A versão exata do cliente não aparece na conversa.**
- O texto "no scan paths" só aparece em 2 mensagens de cliente desde a mensagem 150000: esta e `[189422]` (2026-11-19, pendrive preparado
  pelo celular, no primeiro uso, versão antiga).
- O cliente digitou profundidade 2 e a lista mostrou *Scan Depth: 3*, que é o valor do nosso script. É indício de que o script rodou de
  novo depois; não prova.

## O que o código faz

O script que preparamos (`ensureScanPath`, `ensureAutoScanEnabled`, `restartOnce`) grava os caminhos quando faltam e reinicia a Aurora uma
vez só. A trava é o arquivo `Aurora\User\ready-to-play-v10.restart`. Se a trava já existe, ele grava os caminhos, **não reinicia** e só
escreve no log: "caminhos recadastrados sem reiniciar; abra Content > Scan Paths se os jogos nao aparecerem".

## Hipóteses — nenhuma verificada

1. O banco da Aurora foi perdido ou recriado entre 23:08 e 23:17 e, como a trava do primeiro uso já existia, os caminhos só valeriam na
   abertura seguinte. Falta explicar por que o banco se perdeu (o console foi desligado ou o pendrive mudou de unidade no meio?).
2. O script não achou a unidade do pendrive, ou falhou antes de gravar, e o erro só foi para o log.

O que decide: `Aurora\Data\Logs\debug.log`, `settings.db` e o arquivo `.restart` do pendrive do cliente. O Companion recolhe os logs do
console quando o pendrive volta ao PC.

## Escopo — o que NÃO é este bug

- `implementado/aurora-vazia-no-primeiro-boot-de-pendrive-preparado-pelo-celular-...`: lá a lista nasce vazia, em pendrive montado pelo
  zip do celular.
- `no-ar/aurora-jogos-novos-nao-aparecem-autoscan-desmarcado-...`: lá os caminhos existiam.
- A senha de "Controle de Conteúdo" do mesmo chamado é do console, não do pendrive.
- O pendrive falso de 1,9 TB do mesmo cliente foi detectado certo pelo app.

## Tarefas propostas

1. Obter os logs do pendrive do cliente e decidir entre 1 e 2.
2. Reproduzir em console: Aurora com jogos, entrar no DashLaunch, voltar, conferir `settings.db`.
3. Se for a hipótese 1, permitir um novo reinício quando os caminhos sumirem depois do primeiro uso, com limite para não entrar em laço.
