---
fecha_por: dono
versao_minima: 2.12.151
movido_por: Luis Tiago - 2026-12-16 - "#56 pode fechar como corrigida, pois só o usuário consegue testar"
tasks: [TASK-0017, TASK-0018]
---
# Bug: ajuda "Como corrigir os avatares cinzas" manda formatar "um pendrive em FAT32" sem avisar que apaga o pendrive do BadAvatar nem que o Windows não faz FAT32 acima de 32 GB

- **Detectado em:** 2026-11-22 16:45 (análise da sessão de WhatsApp `9900050616500@lid`, pedido do dono; chamado `#426` do painel)
- **Origem:** conversa de suporte + leitura de `src/electron-app/renderer/components/BadAvatarUsbPage.tsx` (v2.12.131, `376e011`), bloco `<details>` "Como corrigir os avatares cinzas (instalar dados de avatar/Kinect)?", passo "Prepare o pendrive"
- **Classe:** diagnóstico / texto de ajuda que leva a perda de dados do cliente
- **Severidade:** **P3 — Baixo** (texto de UI); o custo medido neste caso foi alto: o cliente formatou o único pendrive (128 GB) e perdeu 12 jogos já baixados, e pediu cancelamento. Neste episódio quem conduziu foi o agente de WhatsApp, não a ajuda — ver "Escopo".
- **Complexidade:** baixa — só texto da ajuda (opcional: botão que prepara o pendrive de atualização, ver Tarefas)
- **Versões:** cliente na `v2.12.130`→`v2.12.131` (print `[194279]`); texto conferido na `v2.12.131`
- **Reincidência:** primeira vez registrada neste repositório

## Sintoma, na ordem que o cliente viveu (UTC)

1. **2026-11-19:** cliente (Xbox 360 Slim bloqueado) prepara pelo Companion um pendrive de 128 GB
   (117,2 GB) em "Xbox Bloqueado ou LT" com **Formatar antes**; o app formata em FAT32 e termina
   com "Pronto! O pendrive está preparado para o Xbox 360." (`[190311]`).
2. **2026-11-21:** baixa 12 jogos para esse pendrive pela fila do Companion (`[192984]`, `[193157]`).
3. **2026-11-22 14:25:** o perfil `ABadAvatar` não aparece; o agente de WhatsApp manda instalar a
   atualização 17559 por pendrive FAT32 (o mesmo procedimento desta ajuda).
4. O cliente só tem esse pendrive. Formata pelo Explorador do Windows: em 117 GB só há exFAT/NTFS
   (`[194050]`); o Xbox mostra o pendrive como "Não Formatado" (`[194128]`). Formata com programa
   externo, aplica a atualização e o console responde que **já está atualizado** (`2.0.17559.0`,
   `[194252]`, `[194258]`). Os jogos foram perdidos ("Não salvei", `[194264]`).

## Evidencia

- `BadAvatarUsbPage.tsx`, passo "Prepare o pendrive" (texto literal): "Formate um pendrive em
  **FAT32** e extraia o ZIP **direto na raiz** dele." Não diz que deve ser um pendrive diferente
  do preparado para o BadAvatar, nem que formatar aquele apaga os jogos, nem como conseguir FAT32
  acima de 32 GB no Windows (o formatador do Windows não oferece FAT32 nesse tamanho).
- O próprio Companion formata FAT32 acima de 32 GB ("Formatar antes", `[190256]` "Formatando para
  FAT32...", `[190311]` FAT32 em 117,2 GB) — a ajuda não aproveita isso.
- Um pendrive já preparado pelo Companion **já está em FAT32**: bastaria copiar `$SystemUpdate`
  para a raiz dele, sem formatar. *Não testado se o console aplica a atualização com os arquivos do
  BadAvatar no mesmo pendrive* — conferir antes de escrever isso na ajuda.
- A referência dos agentes de WhatsApp (`digitalstoregamesbackend/mysite/templates/prompts/instructions/xboxcompanion_agents_guide.md`)
  diz "Extrair em **outro** pendrive FAT32"; a ajuda do app não diz "outro".
- A ajuda "Como verificar a versão do sistema" está correta (ler ao lado de **Painel:**, exemplo
  `2.0.17559.0`). O `$$SystemUpdate` que existia numa versão antiga (`v2.12.26`) já foi trocado por
  "Mantenha o nome `$SystemUpdate`, com um cifrão" — não é este bug.

## Causa raiz

Provada pela leitura do texto: o passo "Prepare o pendrive" omite (a) usar outro pendrive ou o
efeito de formatar o do BadAvatar e (b) a limitação de FAT32 > 32 GB no Windows.

## Escopo — o que NAO e este bug

- O agente de WhatsApp concluir sem prova que o console não estava na 17559 e mandar formatar o
  pendrive com os jogos: `digitalstoregamesproject`,
  `docs/modules/chatbot-whatsapp/areas/prompt-kb/bugs/2026-11-22-agente-xbox360-conclui-dashboard-fora-da-17559-sem-ler-o-numero-e-manda-formatar-o-pendrive-com-os-jogos.md`.
- O perfil `ABadAvatar` não aparecer na tela de perfis com 17559, avatares coloridos, console
  offline e raiz correta (`BadUpdatePayload`, `apps`, `Aurora`, `Content`, `games` em `BADAVATAR (D:)`,
  `[193982]`): causa desconhecida, sem investigação neste doc.

## Tarefas propostas / Proximos passos

- **T1** — reescrever o passo "Prepare o pendrive": usar **outro** pendrive (formatar o do BadAvatar
  apaga os jogos); acima de 32 GB o Windows não oferece FAT32 — usar um pendrive de até 32 GB ou
  formatar pelo próprio Companion ("Formatar antes"). Prova: snapshot/teste do texto do componente.
- **T2** (opcional, feature) — botão "Preparar pendrive de atualização 17559" que formata em FAT32
  (qualquer tamanho), baixa `SystemUpdate_17559_USB.zip`, confere ~110 MB e extrai `$SystemUpdate`
  na raiz. Antes de T2, testar em console se `$SystemUpdate` convive com o BadAvatar no mesmo
  pendrive (se sim, o botão nem precisa formatar).

## Planejamento (pipeline 20261214-1244, 2026-12-14)

**Veredito:** corrigir — 2 tasks `implementacao`: `ajuda-17559-avisa-outro-pendrive-e-limite-32gb` (texto da
ajuda no app + teste + `docs/features.md`) e `kb-e-tutorial-17559-avisam-outro-pendrive` (ampliado para incluir a
mesma instrução nas docs de suporte e no tutorial do leigo deste repo). A "T2 opcional" do doc (botão que prepara
o pendrive da 17559) é feature e fica fora: depende de prova em console (ver Hipóteses descartadas).
**Complexidade:** baixa — só texto de componente do `renderer/` e docs (critério de `docs/bugs/aberto/README.md`).
**Severidade:** medio — o texto leva o cliente a apagar o único pendrive (perda dos jogos baixados), mas só no
subconjunto "avatares cinzas + um pendrive só"; há contorno (outro pendrive ≤ 32 GB).
**fecha_por:** `prova` — o defeito é o texto da tela; a Aceitação o lê no app da lane, sem disco nem console.
Sem `casador`: o defeito não gera erro na telemetria.
**Arquivos a alterar (reserva, por task no plan.json):**
- `src/electron-app/renderer/components/BadAvatarUsbPage.tsx` — passo "Prepare o pendrive" do `<details>` dos avatares cinzas
- `src/electron-app/tests/unit/badAvatarGreyAvatarHelp.test.cjs` — teste novo do texto
- `docs/features.md` — linha "Grey avatars on a stock/LT console" (doc-sync: texto visível ao usuário)
- `docs/SUPPORT_AGENT_KB.md`, `docs/BASE_CONHECIMENTO_SUPORTE_WHATSAPP.md`, `docs/tutorial_usuario_leigo.md` — task de ampliação

### Causa raiz (símbolos abertos)

- `src/electron-app/renderer/components/BadAvatarUsbPage.tsx::BadAvatarUsbPage` (1040 linhas), passo 3 "Preparation
  Page" (`return` final, linha ~556): o bloco `{!isRghOnly && (<> ... </>)}` (linha 796) renderiza quatro `<details>`;
  o terceiro, "Como corrigir os avatares cinzas (instalar dados de avatar/Kinect)?" (linhas 837-867), tem no `<li>`
  "Prepare o pendrive" (linha 860) o texto literal *"Formate um pendrive em FAT32 e extraia o ZIP direto na raiz
  dele..."*. Nada nele diz para usar OUTRO pendrive, que formatar o pendrive do BadAvatar apaga os jogos e o
  BadAvatar, nem que o Windows não oferece FAT32 acima de 32 GB. O bloco não depende de `selectedDevice`: aparece
  na tela de preparo com "Xbox Bloqueado ou LT" escolhido, sem pendrive selecionado (ver T2).
- O link do passo 2 é `XBOX360_SYSTEM_UPDATE_USB_URL` de `src/electron-app/infrastructure/navigationPolicy.ts`
  (linhas 1-4; testado em `tests/unit/navigationPolicy.test.cjs`). Não muda.
- O mesmo texto (sem o aviso) está, como variante irmã, em `docs/SUPPORT_AGENT_KB.md:221` e
  `docs/BASE_CONHECIMENTO_SUPORTE_WHATSAPP.md:221` (blocos 200-240 idênticos entre os dois) e
  `docs/tutorial_usuario_leigo.md:116`. Foram escritos juntos com a ajuda na 2.12.118 (`CHANGELOG.md:324-327`).
- Padrão de teste existente para texto de componente: `tests/unit/confirmDialog.test.cjs:23-38` lê o `.tsx` com
  `fs.readFileSync(path.resolve(__dirname, "../../renderer/components/<arquivo>"))` e faz `assert` por regex; o
  `test:safety` (`src/electron-app/package.json:13`) roda `node --test tests/unit/*.test.cjs`, então o teste novo entra
  sozinho na bateria.

### Provas (comando literal -> resultado)

- `grep -n "Prepare o pendrive" src/electron-app/renderer/components/BadAvatarUsbPage.tsx` -> linha 860, texto acima,
  sem "outro" nem "32 GB".
- `grep -rn "Formate um pendrive\|SystemUpdate_17559\|avatares cinzas" (repo sem node_modules)` -> só o componente,
  as 2 KBs (linha 221), o tutorial (linha 116), `docs/features.md:156` e docs de bug; nenhum outro texto do app.
- `diff <(sed -n 200,240p docs/SUPPORT_AGENT_KB.md) <(sed -n 200,240p docs/BASE_CONHECIMENTO_SUPORTE_WHATSAPP.md)` ->
  iguais (as duas têm de mudar juntas).

### Hipóteses descartadas (e por quê)

- **Dizer "o pendrive do BadAvatar já está em FAT32, copie só o `$SystemUpdate` nele, sem formatar":** não provado
  que o console aplica a atualização com os arquivos do BadAvatar no mesmo pendrive (o próprio doc pede conferir
  antes). Não há console de teste; fica fora do texto.
- **Mandar formatar o segundo pendrive pelo "Formatar antes" do Companion:** esse caminho formata E grava o BadAvatar
  (`fixedBadAvatarPreparationService`), caindo no mesmo caso não provado acima. Fora do texto.
- **Mandar formatar o segundo pendrive pelo próprio Xbox 360:** o Xbox formata FAT32 em qualquer tamanho, mas não há
  prova de que a atualização offline seja lida desse pendrive. Fora do texto.
- **Botão "Preparar pendrive de atualização 17559" (T2 opcional do doc):** é funcionalidade nova (feature, com
  download, formatação e prova em console), não conserto deste texto.
- **O agente de WhatsApp ter mandado formatar:** é do `digitalstoregamesproject`, já registrado lá (ver Escopo). Não
  é deste plano.

### Tarefas

- [ ] `ajuda-17559-avisa-outro-pendrive-e-limite-32gb` (implementacao) — `BadAvatarUsbPage.tsx`, `<li>` "Prepare o
  pendrive": usar OUTRO pendrive; formatar o do BadAvatar apaga tudo (jogos e BadAvatar); o Windows só formata FAT32
  até 32 GB (acima mostra só exFAT/NTFS, que o Xbox mostra como "Não Formatado"); se só tiver o pendrive do
  BadAvatar, não formate antes de copiar para o computador o que quer guardar. Mantém o resto do passo (raiz,
  `$SystemUpdate` com um cifrão). Atualiza `docs/features.md:156`. Prova: `tests/unit/badAvatarGreyAvatarHelp.test.cjs`.
- [ ] `kb-e-tutorial-17559-avisam-outro-pendrive` (implementacao) — **ampliado para incluir** a mesma instrução em
  `docs/SUPPORT_AGENT_KB.md`, `docs/BASE_CONHECIMENTO_SUPORTE_WHATSAPP.md` (passo 2 da resposta pronta dos avatares
  cinzas, igual nas duas) e `docs/tutorial_usuario_leigo.md` (FAQ dos avatares cinzas). Prova: grep + diff dos blocos.

### Plano de teste

- **Offline (sem slot):** `node --test src/electron-app/tests/unit/badAvatarGreyAvatarHelp.test.cjs` verde com o fix e
  vermelho na base (o texto da base não tem "outro pendrive" nem "32 GB"); `npm --prefix src/electron-app run
  test:safety` sem `fail` novo (inclui `renderer:typecheck`).
- **T2 reprodução como o usuário (E2E, no slot):** `npm start` na lane. Home > **Preparar Pendrive / HD** > Xbox 360
  (ou o menu **BadAvatar USB**). Na tela de detecção, se aparecer, **Preparar pendrive/HD**; escolher **Xbox Bloqueado
  ou LT** > **Avançar**. Na tela de preparo (não precisa selecionar pendrive), abrir o `<details>` **"Como corrigir os
  avatares cinzas (instalar dados de avatar/Kinect)?"** e ler o passo 3 "Prepare o pendrive". Sinal: com o fix, o
  passo diz para usar **outro** pendrive, que formatar o do BadAvatar **apaga** os jogos, e o limite de **32 GB** do
  Windows; `page.screenshot` do bloco aberto na evidência.
- **Controle positivo:** `deploy --at-base` + `npm start` na pasta da base: o mesmo passo mostra só *"Formate um
  pendrive em FAT32 e extraia o ZIP direto na raiz dele"*, sem "outro" nem "32 GB".
- **T3 regressão direcionada:** os outros três `<details>` da tela (Como funciona, versão do sistema, perfil não
  apareceu) seguem abrindo; o link do passo 2 continua abrindo no navegador (`navigationPolicy.test.cjs` verde); o
  fluxo RGH (`isRghOnly`) continua sem esses blocos; `test:safety` sem `fail` novo.

### Sessões seguintes

- dev (ajuda): effort medium, ultrathink não — troca de texto localizada, mas a redação para o leigo pede cuidado.
- dev (KB/tutorial): effort low, ultrathink não — troca de texto em docs.
- teste: lote; Aceitação lê o texto na tela, sem disco.

## Roteiro E2E

**T2 — caminho do usuario (app da lane, `npm start`, sem pendrive):** Home > **Preparar Pendrive / HD** > Xbox 360 (ou menu **BadAvatar USB**). Na tela de deteccao, se aparecer, **Preparar pendrive/HD**. Escolher **Xbox Bloqueado ou LT** > **Avancar**. Na tela de preparo (nao precisa selecionar dispositivo), abrir o bloco **"Como corrigir os avatares cinzas (instalar dados de avatar/Kinect)?"** e ler o passo 3 "Prepare o pendrive". `page.screenshot` do bloco aberto na evidencia.

**Sinal do sintoma (controle positivo, `deploy --at-base` + `npm start` na pasta da base):** o passo 3 diz so *"Formate um pendrive em FAT32 e extraia o ZIP direto na raiz dele"*, sem dizer para usar **outro** pendrive, sem avisar que formatar o do BadAvatar **apaga** os jogos e sem o limite de **32 GB** do Windows.

**Com o fix (lane):** o passo 3 diz para usar outro pendrive (formatar o do BadAvatar apaga os jogos e o BadAvatar), que o Windows so formata FAT32 ate 32 GB (acima mostra exFAT/NTFS, que o Xbox nao le), e mantem extrair na raiz com `$SystemUpdate` (um cifrao). Nao promete usar o mesmo pendrive sem formatar.

**Regressao direcionada:** os outros `<details>` da tela (Como funciona, versao do sistema, perfil nao apareceu) abrem; o link do passo 2 abre no navegador; escolhendo **Xbox Desbloqueado RGH** os blocos do BadAvatar nao aparecem; `go test -count=1 ./...` em `src/server` e `npm --prefix src/electron-app run test:safety` sem `fail` novo; `grep -n "outro pendrive"` nas 2 KBs e no tutorial.
