---
movido_por: Luis Tiago - 2026-12-11 - "Migrar + init"
---
# Bug: `checkExistingXboxFolders` declara "já preparado" sem conferir o perfil do exploit, e o app convida a pular a preparação

- **Detectado em:** 2026-09-23 14:08 (desdobrado da investigação do chamado #66, sessão `264205349425314@lid`)
- **Origem:** leitura de `services/badAvatarUsbService.ts::checkExistingXboxFolders`, `services/preparedUsbDetection.ts`, `renderer/components/BadAvatarUsbPage.tsx` e `services/fixedBadAvatarPreparationService.ts::prepareFixedBadAvatarDevice`
- **Classe:** falha funcional (o app conduz o usuário a pular a única etapa que faz o produto funcionar) + diagnóstico
- **Severidade:** **P1 — Alto** (matriz de [`bug-triage.md`](../../../agents/skills/bug-triage.md)): bloqueio total da plataforma para console travado/LT, sem erro na tela
- **Complexidade:** **baixa** — tudo acontece no PC, é testável sem console, e a correção é local a três arquivos
- **Versões:** presente na 2.12.99 (versão lida); o código não mudou nas séries recentes
- **Reincidência:** primeira vez como doc próprio. É a causa provada dentro de [[badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20]], que continua aberto pelo resíduo não explicado

## Sintoma

O cliente conecta o pendrive, o app mostra uma tela verde de sucesso —

> ✅ **Dispositivo Xbox 360 detectado!**
> Já existe um desbloqueio ou pastas de jogos (Aurora, exploit ou Content) neste pendrive ou HD.
> **Você pode pular a preparação e baixar/instalar os jogos diretamente.**

— com **"Pular e ir para o catálogo de jogos"** como botão primário. Num console travado ou LT
isso é falso: se o perfil do exploit não está no dispositivo, pular a preparação garante que o
`ABadAvatar` **não vai aparecer** na tela de perfis e que a Aurora nunca vai abrir. O cliente
descobre isso horas ou dias depois, na frente da TV, sem nenhuma mensagem de erro.

## Evidência

### O que a checagem olha, e o que ela não olha

[`badAvatarUsbService.ts:340-361`](../../../../src/electron-app/services/badAvatarUsbService.ts#L340-L361):

```ts
function checkExistingXboxFolders(driveRoot: string): boolean {
  const indicators = [
    path.join(root, "Content", "0000000000000000"),
    path.join(root, "Aurora"),
    path.join(root, "Games"),
    path.join(root, "FSD"),
    path.join(root, "Freestyle"),
    path.join(root, "default.xex"),
    path.join(root, "launch.ini"),
  ];
  for (const item of indicators) if (fs.existsSync(item)) return true;
  return false;
}
```

Chamada para todo dispositivo enumerado em [`badAvatarUsbService.ts:497-499`](../../../../src/electron-app/services/badAvatarUsbService.ts#L497-L499):

```ts
for (const drive of drives) {
  drive.alreadyPrepared = checkExistingXboxFolders(drive.rootPath);
}
```

**Nenhum dos sete indicadores é exclusivo do modo Bloqueado/LT**, e o arquivo que decide não
está entre eles:

| indicador | também é produzido por |
|---|---|
| `Content/0000000000000000` | **o baixador de jogos, sozinho** — é onde o backend Go grava os GOD (`src/server/infrastructure/ftp/client.go:440`, `helpers/multi_disc.go:22`) e é o scan path do hook (`readyToPlayConfiguration.ts:41`) |
| `Aurora/`, `launch.ini` | **a preparação em modo RGH** — `isRghOnly` filtra `entries` para `startsWith("Aurora/")` e `replaceGeneratedEntry` **acrescenta** `launch.ini` e o marcador mesmo fora do plano filtrado (`fixedBadAvatarPreparationService.ts:442-470`) |
| `Games`, `FSD`, `Freestyle`, `default.xex` | pacotes de terceiros que o cliente já tinha no pendrive |

O que decide se o `ABadAvatar` aparece é o perfil do exploit:

```
Content/E0002FF78DFBDE7B/FFFE07D1/00010000/E0002FF78DFBDE7B
```

(presente em `src/electron-app/assets/badavatar-1.1/Content/`, gravado **só** quando
`isRghOnly !== true`). Ele **não é conferido em lugar nenhum**.

### O caminho do dano é a navegação, não só o texto

`alreadyPrepared` não é um aviso passivo: ele decide onde o assistente abre.

- [`BadAvatarUsbPage.tsx:163-172`](../../../../src/electron-app/renderer/components/BadAvatarUsbPage.tsx#L163-L172) —
  `const hasPrepared = drives.some(d => d.alreadyPrepared)` → `setStep("detect")`, pulando a
  tela que pergunta o modo do console;
- [`preparedUsbDetection.ts:9-29`](../../../../src/electron-app/services/preparedUsbDetection.ts#L9-L29) —
  `readPreparedUsbDetection` reduz tudo a um booleano e `nextStepAfterPreparedUsbScan` leva o
  assistente de `checking-prepared`/`unlock` para `prepared-detected`;
- [`BadAvatarUsbPage.tsx:281-317`](../../../../src/electron-app/renderer/components/BadAvatarUsbPage.tsx#L281-L317) —
  a tela `detect`, com "Pular e ir para o catálogo de jogos" como **botão primário** e
  "Preparar pendrive/HD" como secundário.

### Confirmado em campo

Cliente `232224620290076`, 2026-09-15. Leu a tela em voz alta para o agente (`[109709]`:
*"Dispositivos xbox 360 detectado ja existe um desbloqueio ou pastas de jogos nesse pen
driver/HD"*). Quarenta minutos depois, descrevendo a raiz do pendrive (`[109697]`):

> *"tem 3 pastas: xbox downloader, content e games… no content tem um pasta com um monte de 0"*

Sem `Aurora`, sem `apps`, sem `BadUpdatePayload`: **a preparação nunca tinha rodado ali** — só o
download de jogos, que sozinho criou `Content/0000000000000000` e disparou o "já preparado".
Refeita a preparação, funcionou (`[109744]`: *"agora tá o abadavatar e do lado meu nome"*).

O mesmo mecanismo alcança quem preparou em modo RGH num console travado — `88399251775584`
(`[74038]` *"Não marquei a opção de Lt"*) e `45367823446171` (`[103829]` *"Rgh"*).

## Causa raiz

A pergunta que o app precisa responder é **"este dispositivo tem o exploit?"**, e a função
responde outra: **"este dispositivo tem alguma pasta de Xbox?"**. As duas coincidem no caminho
feliz e divergem exatamente nos casos em que o cliente precisa de ajuda.

Agravante: o dispositivo **não guarda como foi preparado**.
[`generateReadyToPlayMarker()`](../../../../src/electron-app/infrastructure/readyToPlayConfiguration.ts#L27-L29)
grava uma linha, `xbox-companion-ready-to-play-v4`, sem modo, data, versão do app ou release do
pacote. Então nem o app, nem o suporte, nem o agente de IA conseguem responder a pergunta depois
— e o suporte passa a chutar (ver o bug irmão em `digitalstoregamesproject`).

## Escopo — o que NÃO é este bug

- **Não é** a falha de ativação do chamado #66: lá o print prova `BadUpdatePayload` e `apps` na
  raiz, ou seja, o perfil estava gravado. Aquele resíduo continua em
  [[badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20]].
- **Não é** defeito de gravação: o escritor transacional confere tamanho e SHA-256 de cada
  arquivo antes de reusar (`simulatedTransactionalWriter.ts::fileMatches`,
  `completedPlanStillMatchesTarget`).
- **Não é** o banner `Fatal Crash Intercepted!` de
  [[2026-09-05-fatal-crash-intercepted-pendrive-preparado]].

## Como corrigir — tudo no nosso lado, sem console

### 1. Uma função que responde a pergunta certa

Ao lado de `checkExistingXboxFolders`, uma que devolva **estado**, não booleano:

```
sem-preparo | jogos-apenas | preparado-rgh | preparado-bloqueado-lt
```

O discriminante é a existência do perfil do exploit. **Não embutir o XUID como constante em
`badAvatarUsbService.ts`:** ele pertence ao pacote e pode mudar em um `npm run payload:update`.
A fonte correta é o manifesto ativo, que já lista todos os caminhos com tamanho e SHA-256 — mas
`loadPackageIndex` e `loadManifest` são **privados** de `fixedBadAvatarPreparationService.ts`
(o arquivo só exporta `isForeignConsoleStatePath`, as três interfaces,
`inspectFixedPayloadReadiness` e `prepareFixedBadAvatarDevice`). Então o passo 1 inclui expor um
acessor — por exemplo `exploitProfileRelativePaths()` — ou mover a leitura do manifesto para um
módulo compartilhado. Conferir por `existsSync` + tamanho basta para a UI; hash não é preciso
aqui.

### 2. A navegação para de pular quando o perfil não está lá

`preparedUsbDetection.ts` passa a receber o estado em vez do booleano. Regra: só existe caminho
"pular para o catálogo" quando o estado é `preparado-bloqueado-lt` **ou** o usuário já declarou
console RGH. Nos demais, o assistente abre em `unlock-selection` — a pergunta do modo — que é
onde ele deveria ter aberto desde o começo.

### 3. O texto deixa de afirmar o que não foi conferido

- `preparado-bloqueado-lt` → "já tem o desbloqueio BadAvatar (perfil `ABadAvatar`); pode ir ao catálogo";
- `preparado-rgh` → "tem a Aurora para console RGH, mas **não** tem o perfil do exploit — se o seu Xbox é travado ou LT, prepare de novo em *Xbox Bloqueado ou LT*";
- `jogos-apenas` → "encontramos jogos aqui, mas este dispositivo **ainda não foi preparado**".

### 4. Um recibo do preparo — e por que ele NÃO deve entrar no marcador transacional

Tentação natural: enfiar modo, data e versão em `generateReadyToPlayMarker()`. **Isso quebra a
retomada de uma preparação interrompida**, e a armadilha é concreta:

- o marcador entra no plano via `replaceGeneratedEntry`, e `buildTransactionalWritePlan` deriva
  `entryId` de `relativePath + sha256 + sizeBytes` e `planHash` do plano inteiro
  ([`transactionalWritePlan.ts:118-126`](../../../../src/electron-app/infrastructure/transactionalWritePlan.ts#L118-L126));
- o `transactionId`, porém, vem de `bundleSha256 + fingerprint + scope` — **não** do conteúdo do
  plano;
- ao retomar, `verifyTransactionJournalAgainstPlan` compara `journal.planHash !== plan.planHash`
  e lança *"O diário transacional não pertence ao plano de escrita informado"*
  ([`transactionJournal.ts:130-137`](../../../../src/electron-app/infrastructure/transactionJournal.ts#L130-L137)).

Ou seja: qualquer byte volátil no marcador (um timestamp, a versão do app) faz toda retomada
falhar com erro incompreensível. Foi por isso que as mudanças anteriores no hook exigiram bumps
de `READY_TO_PLAY_CONFIGURATION_VERSION` (2→3 na 2.12.68, 3→4 na 2.12.92).

**Caminho sem risco:** escrever um recibo **fora** da transação, depois de
`executeTransactionalWriteToDevice` retornar — por exemplo `.xbox-downloader/preparo.json` com
modo, data, versão do app e release do pacote. Não toca no plano, não exige bump, e carrega o
que o suporte precisa ler. O estado do passo 1 continua sendo a verdade de campo (o perfil está
lá ou não); o recibo é a história.

### 5. Testes — todos sintéticos, nenhum precisa de hardware

- `badAvatarUsbService`/novo módulo: um caso por estado, com árvore de arquivos temporária —
  incluindo os dois que produziram o bug: **só `Content/0000000000000000`** (jogos) e
  **só `Aurora/` + `launch.ini`** (RGH) devem dar `jogos-apenas` e `preparado-rgh`, nunca
  "preparado".
- `preparedUsbDetection.test.cjs` (já existe, `node:test` + `.cjs` exigindo o `.js` compilado):
  acrescentar que `nextStepAfterPreparedUsbScan` **não** leva a `prepared-detected` quando falta
  o perfil.
- Renderer: um caso por texto, para não voltar a afirmar "existe desbloqueio" sem conferir.

## Tarefas propostas

| # | tarefa | estado |
|---|---|---|
| T1 | expor o acessor do manifesto e escrever a detecção de estado com testes por estado | ✅ feito |
| T2 | trocar o booleano pelo estado em `preparedUsbDetection` e na navegação do assistente | ✅ feito |
| T3 | reescrever os textos da tela `detect` por estado | ✅ feito |
| T4 | recibo `.xbox-downloader/preparo.json` fora da transação | ✅ feito |
| T5 | caso de regressão cobrindo "pendrive só com jogos baixados" e "pendrive preparado em RGH" | ✅ feito |

## Resolução (v2.12.99)

1. **A pergunta certa, e ela vem do manifesto (`infrastructure/exploitProfile.ts`,
   `services/fixedBadAvatarPreparationService.ts`)**: `isExploitProfilePath()` reconhece o perfil do
   exploit pela forma `Content/<XUID>/…` com XUID diferente de `0000000000000000`, e o novo acessor
   exportado `exploitProfileFiles()` devolve esses caminhos **do manifesto ativo, já validado** —
   nunca de uma constante, porque o XUID pertence ao pacote e muda num `npm run payload:update`.
   O resultado é memorizado: a Home pede a lista de dispositivos a cada 5 s e validar o manifesto
   relê e reconfere 643 entradas.
2. **Estado em vez de booleano (`services/preparedDeviceState.ts`)**:
   `detectPreparedDeviceState()` devolve `sem-preparo | jogos-apenas | preparado-rgh |
   preparado-bloqueado-lt`. O discriminante de `preparado-bloqueado-lt` é o perfil do exploit
   presente **com o tamanho do manifesto**; `preparado-rgh` é o marcador
   `.xbox-downloader/ready-to-play-v<N>.marker` (qualquer versão) ou `Aurora/default.xex` +
   `launch.ini` sem o perfil; os sete indicadores antigos passaram a distinguir apenas
   `jogos-apenas` de `sem-preparo`. Hash não é conferido aqui — isso decide qual tela aparece, não
   se a gravação será reaproveitada, e hashear o pacote a cada 5 s leria o pendrive inteiro com o
   app parado na Home.
   **Manifesto ilegível nunca produz `preparado-bloqueado-lt`**: sem poder conferir, o assistente
   pergunta o modo do console (`readExploitProfileFiles()` em `badAvatarUsbService.ts`, que loga
   uma vez por motivo).
3. **`alreadyPrepared` deixou de existir (`services/badAvatarUsbService.ts`,
   `services/preparedUsbDetection.ts`)**: `UsbDriveInfo.preparedState` substitui o booleano — duas
   verdades sobre o mesmo dispositivo era metade do defeito. `readPreparedUsbDetection()` devolve o
   estado mais preparado entre os dispositivos conectados, e um `preparedState` ausente ou de versão
   antiga cai em `sem-preparo`, jamais em "preparado".
4. **A navegação para de pular sem prova (`preparedUsbDetection.ts`, `HomePage.tsx`,
   `BadAvatarUsbPage.tsx`)**: `canSkipPreparation(state, declaredRghConsole)` é a única porta para o
   caminho "pular e ir para o catálogo" — aberta por `preparado-bloqueado-lt`, ou por
   `preparado-rgh` **com o console RGH declarado pelo usuário**. Nos demais estados o assistente
   abre em `unlock`/`unlock-selection`, a pergunta do modo do console.
   A varredura automática (`nextStepAfterPreparedUsbScan`) só desvia com prova no dispositivo; o
   caso RGH é lido no clique de **Avançar**, e não numa varredura de 5 s que trocaria a tela debaixo
   de quem acabou de escolher o modo do console.
5. **O texto deixou de afirmar o que não foi conferido (`services/preparedDeviceCopy.ts`)**: todo o
   texto por estado vive num módulo só, compartilhado pelas duas telas. `jogos-apenas` diz que o
   dispositivo **ainda não foi preparado**; `preparado-rgh` diz que tem a Aurora para RGH, **não**
   tem o perfil do exploit, e manda preparar de novo em *Xbox Bloqueado ou LT* se o console é
   travado ou LT — em alerta âmbar, não em verde de sucesso.
6. **Recibo do preparo, fora da transação (`infrastructure/preparationReceipt.ts`)**:
   `.xbox-downloader/preparo.json` com modo, data, versão do app, release do pacote e versão da
   configuração, gravado **depois** de `executeTransactionalWriteToDevice` retornar e com falha
   tratada como diagnóstico (uma linha de log, nunca uma preparação derrubada).
   **Deliberadamente não entrou no marcador transacional**: `entryId`/`planHash` saem do conteúdo do
   plano e o `transactionId` sai de `bundleSha256 + fingerprint + scope`, então qualquer byte
   volátil no plano faria toda retomada interrompida falhar com *"O diário transacional não pertence
   ao plano de escrita informado"*.

## Testes Automatizados

- `tests/unit/preparedDeviceState.test.cjs` (novo, 9 casos, árvore de arquivos temporária):
  um caso por estado, incluindo os dois que produziram o bug — **só `Content/0000000000000000` +
  `games`** dá `jogos-apenas`, e **`Aurora/` + `launch.ini` + marcador** dá `preparado-rgh`. Também:
  marcador de versão anterior ainda conta, perfil truncado não passa por perfil gravado, manifesto
  ilegível nunca declara desbloqueado, e o perfil do exploit sai do manifesto ativo (falha se um
  `payload:update` trocar o XUID sem atualizar nada).
  **Falha deliberada comprovada**: com a semântica antiga (qualquer indicador ⇒ preparado), os casos
  "pendrive só com os jogos baixados" e "pacote de terceiros na raiz" reprovam.
- `tests/unit/preparedUsbDetection.test.cjs` (reescrito): `canSkipPreparation` por estado e por
  declaração do console, e `nextStepAfterPreparedUsbScan` **não** levando a `prepared-detected`
  quando falta o perfil.
- `tests/unit/preparedDeviceCopy.test.cjs` (novo): nenhum estado sem o perfil pode afirmar que
  existe desbloqueio nem convidar a pular a preparação. **Falha deliberada comprovada** ao devolver
  a frase original a `jogos-apenas`.
- `tests/unit/preparationReceipt.test.cjs` (novo): o conteúdo do recibo, e a armadilha do passo 6 —
  um timestamp dentro do plano mantém o `transactionId` e muda o `planHash`, que é exatamente o par
  que faz `verifyTransactionJournalAgainstPlan` recusar a retomada.
- Suíte completa: `node --test tests/unit/*.test.cjs` → **216 testes, 0 falhas**; `npm run tsc`,
  `npm run renderer:typecheck` e `npm run renderer:build` limpos; `tests/electron/security-smoke.cjs`
  e `tests/electron/badavatar-preview-smoke.cjs` passam.

## Critérios para fechar

- [x] Reprodução confirmada e compreendida — os dois pendrives de campo reproduzidos como árvore de
      arquivos sintética
- [x] Causa raiz isolada e corrigida
- [x] Teste unitário automatizado cobrindo o caso limite, com falha deliberada comprovada
- [x] Validação em hardware real — **não se aplica**: tudo acontece no PC, e a decisão é sobre
      arquivos no dispositivo. O que **não** foi exercitado com pendrive físico é a aparência das
      telas novas; a lógica que as escolhe está coberta por teste, e o texto por estado também.
