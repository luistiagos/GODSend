# Backlog: pedir confirmação ao fechar o app com preparo ou download em andamento

- **Estado:** backlog, **não investigado**. Decisão do dono (2026-12-05): *"coloque isso para backlog e feche este bug"*.
- **Origem:** tarefa T2 do bug
  [`electron-main-minimizar-ou-fechar-esconde-a-janela-na-bandeja-sem-aviso-e-o-leigo-acha-que-o-app-fechou_2026-12-04T20-00.md`](../bugs/concluido/electron-main-minimizar-ou-fechar-esconde-a-janela-na-bandeja-sem-aviso-e_2026-12-04T20-00/electron-main-minimizar-ou-fechar-esconde-a-janela-na-bandeja-sem-aviso-e_2026-12-04T20-00.md)
  (chamado #517), que foi fechado com a T1 publicada na 2.12.143.

## Como é hoje (2.12.143)

Clicar no X esconde a janela na bandeja. Na primeira vez da sessão aparece o balão "O Xbox 360 Companion continua aberto".
O preparo ou o download **continua rodando** por trás, e nenhum diálogo aparece.

## O que mudaria

Com preparo de pendrive ou download em andamento, o X pergunta antes de esconder a janela (ex.: "Tem um preparo em
andamento. Quer mesmo fechar?"). Sem nada rodando, o X continua como hoje.

## Por que está no backlog e não foi feito

- Com o balão, o cliente já sabe onde o app foi parar, e o trabalho não se perde porque continua rodando.
- Só compensa se aparecer cliente que fecha o app achando que **cancelou** o preparo ou o download.
- Depende de o processo principal saber se há preparo ou download ativo. **Ainda não foi investigado** onde fica esse
  estado (preparo e fila de downloads).

## Quando for fazer

1. Abrir onde o processo principal guarda o estado do preparo e da fila de downloads (não planejar antes disso).
2. Passar um `isBusy()` para `attachCloseToTray` (`src/electron-app/app/window.ts`), que já recebe as dependências
   por parâmetro (`deps`).
3. Testar em `src/electron-app/tests/unit/windowTray.test.cjs`: fechar com o app ocupado mostra a pergunta; fechar sem
   nada rodando continua igual (esconde e avisa uma vez).
