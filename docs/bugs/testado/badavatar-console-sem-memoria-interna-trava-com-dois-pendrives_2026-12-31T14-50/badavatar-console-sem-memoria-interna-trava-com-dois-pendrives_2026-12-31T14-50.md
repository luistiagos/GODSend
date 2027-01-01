---
fecha_por: dono
movido_por: agente - 2026-12-31 - "corrigido e testado fora do motor na 2.12.175; falta publicar"
---
# Bug: em Xbox 360 sem memória interna, os avatares ficam no pendrive da atualização e o console trava com os dois pendrives

## Status

- **Corrigido e testado em:** 2026-12-31 (`v2.12.175`, ainda na árvore de trabalho local; falta publicar).
- **Onde:** `src/electron-app/services/preparedDeviceCopy.ts::BADAVATAR_INTERNAL_STORAGE_NOTICE`, `src/electron-app/renderer/components/HomePage.tsx` (passo `unlock`), `src/electron-app/renderer/components/BadAvatarUsbPage.tsx` (passos `unlock-selection` e `preparation`, ajuda "Como corrigir os avatares cinzas", ajuda de versão e item 7 de perfil ausente), `src/electron-app/infrastructure/badAvatarPrepareError.ts::describePrepareError`, `docs/SUPPORT_AGENT_KB.md`, `docs/BASE_CONHECIMENTO_SUPORTE_WHATSAPP.md`, `docs/tutorial_usuario_leigo.md`, `docs/MANUAL-JOGOS-XBOX-COMPANION.md`, `docs/PRIMEIROS-PASSOS.md` e `docs/features.md`.
- **Evidência:**
  - `T2/E2E` (Electron + Vite real): `node src/electron-app/tests/electron/home-initial-flow-smoke.cjs` e `node src/electron-app/tests/electron/badavatar-preview-smoke.cjs` aprovados (`exit 0`, renderizando seleção de desbloqueio e tela de preparo com os 2 checkboxes esperados).
  - `T3`: `tsc`, `renderer:typecheck`, `renderer:build`, `npm run build:server`, `go test -count=1 .` e **61/61** testes unitários (`badAvatarGreyAvatarHelp.test.cjs`, `preparedDeviceCopy.test.cjs`, `badAvatarPrepareError.test.cjs`, `driveRepairService.test.cjs`, `confirmDialog.test.cjs`, `navigationPolicy.test.cjs`) aprovados.
- **Falta para `concluido/`:** publicar a versão (`build-and-upload.ps1`) e validação opcional do dono em console físico sem armazenamento interno (Tarefa 1).

- **Detectado em:** 2026-12-31 14:50 (chamado #694 do painel, sessão `52475994321143@lid`, conta 3885)
- **Problema:** #126
- **Origem:** conversa de suporte + leitura de `BadAvatarUsbPage.tsx` (ajuda "Como corrigir os avatares cinzas") e de
  `docs/SUPPORT_AGENT_KB.md`, Módulo 5, item 1
- **Classe:** falha funcional + lacuna de orientação no app
- **Severidade:** P1. O cliente não abriu a Aurora nenhuma vez, depois de mais de 17 horas de tentativas
- **Complexidade:** média. Depende de teste em console real sem armazenamento interno
- **Reincidência:** caso novo. Confirma a hipótese H1 (nunca testada) de
  [badavatar-hd-preparado-nao-dispara-com-avatares-cinzas](../../no-ar/badavatar-hd-preparado-nao-dispara-com-avatares-cinzas-no-console-onde-o_2026-10-22T23-00/badavatar-hd-preparado-nao-dispara-com-avatares-cinzas-no-console-onde-o_2026-10-22T23-00.md):
  o dado de avatar pode morar num dispositivo removível. Aquele doc foi fechado por outra causa (tempo do exploit)

## Sintoma, na ordem que o cliente viveu (UTC)

Xbox 360 travado ou LT, painel 2.0.17559.0 (`[264618]`), *"não tem memória interna, não tem os 4 GB para uso interno"* (`[265159]`).
Pendrive de 64 GB preparado no Companion em 30/12; publicadas nesse dia: 2.12.170 e 2.12.171. A versão exata não aparece na conversa.

1. Só com o de 64 GB: `ABadAvatar` aparece, avatares cinzas, a Aurora não abre (`[264180]`, `[264185]`).
2. Com a atualização 17559 num pendrive de 32 GB, o pedido apareceu uma vez. O controle ainda não tinha ligado, a mensagem sumiu
   (`[264504]`) e não voltou nas quatro portas (`[264600]`).
3. Ligou o console na internet, e a atualização instalou (`[264827]`). O pendrive de 32 GB passou a ser a Unidade de Memória.
4. *"quando removi o pendrive perde a atualização"* (`[265110]`).
5. Com os dois pendrives, a tela de perfis congela: *"não mexe nada nem mesmo consigo desligar o console pela manete"* (`[265169]`).
   Apagar o perfil "teste" do pendrive de 32 GB não mudou nada (`[265229]`, `[265233]`).

| Pendrives ligados | Resultado | Mensagem |
|---|---|---|
| nenhum | liga normal | `[265236]` |
| só o de 32 GB (memória) | abre, sem nenhum perfil | `[265239]` |
| só o de 64 GB (BadAvatar) | avatares cinzas, a Aurora não abre | `[265004]`, `[265118]` |
| os dois | cinza e congelado | `[264849]`, `[265169]`, `[265233]` |

6. Tentou reservar no pendrive de 64 GB um espaço para o Xbox usar: os arquivos ficaram, mas o perfil `ABadAvatar` sumiu (`[264861]`).

## O que o app e a base de suporte dizem hoje

Os dois mandam instalar a 17559 com **outro** pendrive e depois voltar ao pendrive do BadAvatar. Nenhum pergunta se o console tem
memória interna ou HD, nem diz que, sem isso, o dado de avatar fica no pendrive que estiver servindo de memória. Seguindo o texto à
risca, este cliente volta sempre ao avatar cinza.

## Hipóteses — nenhuma verificada

- O travamento pode não depender dos dois pendrives juntos. Quando o agente mandou ligar só com o de 64 GB, o cliente respondeu
  *"Sim trava"*, com foto de avatares cinzas (`[265241]`). A mensagem não diz quais pendrives estavam ligados. Repetir a linha
  "só o de 64 GB" na bancada antes de culpar a combinação.
- O congelamento com os dois pendrives é o exploit falhando enquanto o console lê o dado de avatar do outro USB.
- Dois dispositivos com a pasta `Content` e perfis ao mesmo tempo confundem a tela de perfis.
- Um único pendrive com Unidade de Memória **e** BadAvatar funciona. O passo 6 sugere que não, ao menos na ordem que ele usou: o
  perfil some depois de reservar o espaço. Falta testar a ordem inversa (reservar, atualizar os avatares e só então preparar no
  Companion).

## Escopo — o que NÃO é este bug

- As orientações contraditórias do agente (um pendrive, dois pendrives, apagar perfil): lista de casos candidatos do
  `digitalstoregamesproject`.

## Tarefas propostas

1. Reproduzir num Xbox 360 sem HD e sem os 4 GB internos as quatro combinações da tabela e as duas ordens da última hipótese.
2. Com o resultado, escrever o caminho certo na ajuda do app e na base de suporte. Se só funcionar com HD interno ou Unidade de
   Memória oficial, dizer isso **antes** do preparo.
3. Na ajuda da 17559, avisar para ligar o console pelo controle: o pedido some se o controle não estiver ligado (`[264504]`).

## Critérios para fechar

Um console sem armazenamento interno abre a Aurora seguindo só o texto do app, ou o app avisa antes que ele não é compatível.

## Correção aplicada (2026-12-31, v2.12.175)

### O que foi confirmado no código vs. o que segue pendente de bancada

- **Confirmado no chamado e na arquitetura:** sem HD interno, sem os 4 GB internos (Slim/E) e sem Unidade de Memória oficial, a atualização 17559 grava os dados de avatar (`SysExt`) no pendrive configurado pelo console; ao retirar esse pendrive, os avatares voltam a ficar cinzas (`[265110]`).
- **Confirmado no código do Companion:** a "ordem inversa" (reservar espaço no pendrive, atualizar os avatares e depois preparar no Companion) **não funciona no fluxo atual do app**: reservar espaço cria a pasta oculta `Xbox360\` (`Data0000..`), que faz o console ignorar a `Content\` da raiz FAT32 (passo 6 `[264861]`). No app, `preparedDeviceState.ts::hasLegacyXbox360Container` rebaixa esse pendrive e `fixedBadAvatarPreparationService.ts::requireNoLegacyXbox360Container` recusa o preparo sem formatação — enquanto marcar "Formatar antes" apaga o `Xbox360\Data0000` com os avatares.
- **Pendente de bancada (hipóteses não verificadas em hardware real):** se o travamento do chamado `#694` depende exclusivamente dos dois pendrives ligados juntos ou se também ocorre só com o pendrive de 64 GB (repetir a linha "só o de 64 GB" na bancada), e confirmar em hardware real as quatro combinações da tabela.

### O que mudou (atende o critério "o app avisa antes que ele não é compatível" e a tarefa 3)

- **Antes do preparo (`src/electron-app/services/preparedDeviceCopy.ts`, `HomePage.tsx` e `BadAvatarUsbPage.tsx`):** constante compartilhada `BADAVATAR_INTERNAL_STORAGE_NOTICE` exibida ao selecionar *Xbox Bloqueado ou LT* (passo de escolha de desbloqueio em ambas as telas) e no topo da tela de preparo, além da caixa de confirmação de requisitos atualizada (mantendo exatamente 2 checkboxes na tela). O texto avisa claramente como conferir em *Configurações > Sistema > Armazenamento* (sem nenhum pendrive plugado) se o console tem **Disco Rígido** ou **Unidade de Memória**, e informa que consoles sem nenhum armazenamento interno não são compatíveis com o BadAvatar USB.
- **Ajuda "Como corrigir os avatares cinzas" (`BadAvatarUsbPage.tsx`):**
  - Bloco de pré-verificação de armazenamento interno antes dos passos da atualização 17559.
  - Passo 4 atualizado para avisar explicitamente para **ligar o console pelo botão central do controle** (ou já deixar o controle ligado), porque a mensagem de atualização some sozinha se o controle ainda não estiver conectado, além de desconectar o pendrive do BadAvatar durante a atualização e confirmar que os avatares continuam coloridos sem nenhum pendrive ligado depois.
  - Item 7 da ajuda "O perfil ABadAvatar não apareceu" e o bloco "Como verificar a versão do sistema" alinhados com a mesma explicação.
- **Mensagem de erro da pasta legada `Xbox360` (`src/electron-app/infrastructure/badAvatarPrepareError.ts`):** esclarece em linguagem leiga que formatar apaga também atualizações de avatar gravadas no pendrive configurado pelo console e que, em console bloqueado ou LT sem HD interno ou 4 GB internos, não dá para usar o mesmo pendrive como armazenamento do Xbox e como pendrive do BadAvatar.
- **Base de suporte e guias (`docs/SUPPORT_AGENT_KB.md`, `docs/BASE_CONHECIMENTO_SUPORTE_WHATSAPP.md`, `docs/tutorial_usuario_leigo.md`, `docs/MANUAL-JOGOS-XBOX-COMPANION.md`, `docs/PRIMEIROS-PASSOS.md`, `docs/features.md`):** requisito de armazenamento interno incluído nos requisitos obrigatórios, na atenção do atendente e na resposta pronta dos avatares cinzas, junto com o aviso de ligar o console pelo controle na instalação da 17559.
- **Testes:** novos testes unitários com fatiamento por seção em `src/electron-app/tests/unit/badAvatarGreyAvatarHelp.test.cjs` e `src/electron-app/tests/unit/badAvatarPrepareError.test.cjs`, smoke tests reais de Electron (`home-initial-flow-smoke.cjs` e `badavatar-preview-smoke.cjs`), `go test .`, `tsc`, `renderer:typecheck`, `renderer:build` e `build:server` aprovados.

### Pendente para o dono (`fecha_por: dono`)

- **Tarefa 1 (bancada em hardware real):** o teste em um Xbox 360 físico sem HD interno e sem os 4 GB internos não pode ser executado nesta máquina. Caso um teste futuro em hardware revele algum caminho funcional sem armazenamento interno, o texto do app e da KB pode ser ajustado para orientar esse caminho.
