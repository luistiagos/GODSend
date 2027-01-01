# Base de Conhecimento de Suporte ao Cliente — Xbox 360 Companion 💬

> **Público-Alvo:** Agentes de Suporte (Humano ou Bots de Atendimento via WhatsApp / Chat)  
> **Objetivo:** Fornecer roteiros de atendimento passo a passo, árvore de decisão por tipo de console e respostas prontas para resolução de problemas sem termos técnicos de programação.  
> **Aplicação:** Xbox 360 Companion  
> **Idioma:** Português (Brasil)  

---

## 📌 MÓDULO 1: Diretrizes de Atendimento e Triagem no WhatsApp

Ao atender um usuário no WhatsApp, mantenha uma linguagem **simples, amigável, didática e direta**. Evite termos computacionais avançados (como "CGO", "SQLite", "JNI", "IPC") e foque na experiência do usuário.

### 🔍 Perguntas de Triagem Inicial (Envie para identificar o caso do cliente):

> *"Olá! Para te ajudar a configurar o **Xbox 360 Companion** da forma correta, me responda essas 3 perguntinhas rápidas:"*
> 1. **Qual é o seu videogame?**
>    - ( ) **Xbox 360** — Travado de fábrica (Bloqueado)
>    - ( ) **Xbox 360** — Desbloqueado LT (Roda discos piratas em DVD)
>    - ( ) **Xbox 360** — Desbloqueado RGH / JTAG (Liga com tela azul do XeLL ou entra na Aurora direto)
>    - ( ) **Xbox One ou Xbox Series S / X** — com **Modo Desenvolvedor** e **Xenia**
> 2. **Onde você quer colocar os seus jogos?**
>    - ( ) Salvar os arquivos em uma pasta do computador (sem pendrive)
>    - ( ) Em um Pendrive ou HD Externo USB
>    - ( ) No HD Interno original do próprio Xbox 360 (apenas RGH)
> 3. **Você pretende baixar para uma pasta do PC, gravar direto no Pendrive/HD pelo computador ou passar pela rede (Cabo/Wi-Fi, apenas Xbox 360 RGH)?**

---

## 📌 MÓDULO 2: Matriz de Soluções por Tipo de Console / Desbloqueio

---

### 🟢 CENÁRIO A: Xbox 360 Travado de Fábrica ou com Desbloqueio LT 2.0 / LT 3.0

> **Explicação para o Cliente:** *"O Xbox 360 Companion permite rodar a dashboard Aurora e colocar jogos no seu Xbox mesmo ele sendo travado de fábrica ou LT, sem precisar abrir o videogame nem perder a garantia! Usamos a tecnologia **BadAvatar USB**."*

#### 📋 Requisitos Obrigatórios que o cliente deve confirmar:
1. O console precisa ter **armazenamento interno** (**Disco Rígido interno**, **memória interna de 4 GB** no Slim/E ou **Unidade de Memória oficial** — confirmar em *Configurações ➔ Sistema ➔ Armazenamento* **com todos os pendrives desconectados**). Consoles sem nenhum armazenamento interno não conseguem guardar a atualização de avatares dentro do videogame e não são compatíveis com o BadAvatar USB.
2. O console deve estar na versão de sistema (Dashboard) **17559**.
3. Os avatares dos perfis devem estar **coloridos** (mesmo sem nenhum pendrive ligado; se estiverem cinzas/silhuetas, veja o Módulo 5 de Solução de Problemas).
4. O console deve ser mantido **TOTALMENTE OFFLINE** (desconecte o cabo de rede e o Wi-Fi).

#### 🛠️ Passo a Passo para Enviar no WhatsApp:

1. **No Computador:**
   * Conecte um pendrive de no mínimo 8 GB (recomendado 32 GB ou mais) no computador.
   * Abra o aplicativo **Xbox 360 Companion** no PC.
   * Na tela inicial, clique em **Preparar Pendrive / HD**.
   * Na escolha do console, clique em **Se quer para Xbox 360 — clique aqui**.
   * Escolha a opção **Xbox Bloqueado ou LT**, clique em **Avançar** e escolha **Gravar em um Pendrive ou HD**.
   * Selecione a letra do seu pendrive na lista e marque a caixinha **Formatar antes** (o próprio app vai formatar em FAT32 sozinho).
   * Marque a confirmação dos requisitos e clique no botão **Preparar pendrive/HD**. Aguarde chegar a 100%.

2. **No Xbox 360:**
   * Com o videogame desligado e sem internet, espete o pendrive preparado na porta USB.
   * Ligue o videogame. Se o seu perfil pessoal entrar sozinho, faça **Logout / Sair** dele para voltar à tela de seleção de perfis do Xbox.
   * Na tela de escolha de perfis, você verá o perfil do exploit vindo do pendrive. **ATENÇÃO: Não tente fazer login no perfil do exploit!**
   * Apenas permaneça parado na tela de seleção de perfis. Entre 30 segundos e 2 minutos, a tela piscará e o menu **Aurora** carregará automaticamente!
   * Assim que a Aurora abrir, faça login no seu perfil pessoal para jogar e salvar seu progresso.

---

### 🟢 CENÁRIO B: Xbox 360 com Desbloqueio RGH ou JTAG (Chip / Softmod Definitivo)

> **Explicação para o Cliente:** *"Consoles RGH podem instalar a Aurora de forma permanente e aceitam transferência de jogos direto pela rede local (Wi-Fi ou cabo), sem precisar ficar tirando o pendrive do videogame!"*

#### 🛠️ Opção 1: Primeira Instalação da Aurora via USB
1. Conecte o pendrive no PC.
2. No Xbox Companion, clique em **Preparar Pendrive / HD** ➔ **Xbox 360** ➔ **Xbox Desbloqueado RGH** ➔ **Avançar** ➔ **Gravar em um Pendrive ou HD**.
3. Marque **Formatar antes** e selecione o pendrive.
4. Clique em **Preparar pendrive/HD**.
5. Coloque o pendrive no Xbox RGH e ligue: ele abrirá a Aurora automaticamente pelo arquivo `launch.ini`.

#### 🛠️ Opção 2: Se o cliente já tem a Aurora rodando no RGH
* Não precisa formatar nem regravar o pendrive! O cliente pode enviar jogos direto por **Rede (FTP)** ou copiar arquivos locais (veja o Módulo 3).

---

### 🔵 CENÁRIO C: Xbox One ou Xbox Series X|S (Modo Desenvolvedor / Xenia)

> **Explicação para o Cliente:** *"O Xbox 360 Companion também prepara o seu pendrive ou HD externo direto para rodar jogos de Xbox 360 no **Xbox One ou Xbox Series** pelo **Xenia** (Modo Desenvolvedor) — você não precisa mais baixar o `XboxMediaUSB` nem configurar permissões manualmente no Windows!"*

#### 📋 Requisitos que o cliente deve confirmar:
1. O console **Xbox One** ou **Xbox Series S/X** precisa estar com o **Modo Desenvolvedor** ativado e o **Xenia** instalado.
2. Pendrive ou HD/SSD externo USB (recomendado 32 GB ou mais, pois jogos de Xbox 360 ocupam ~6–8 GB cada; HDs acima de 2 TB funcionam com a capacidade **inteira** via GPT + NTFS!).
3. Computador com **Windows** (a preparação de permissões NTFS roda no Windows).

#### 🛠️ Passo a Passo para Enviar no WhatsApp:

1. **No Computador:**
   * Conecte o pendrive ou HD externo no PC.
   * Abra o **Xbox 360 Companion**, clique em **Preparar Pendrive / HD** e depois clique em **Se quer para Xbox One ou Xbox Series — clique aqui**.
   * Se o HD tinha sido formatado antes pelo próprio Xbox (em *"Jogos e Aplicativos"*) e sumiu do Meu Computador, ele vai aparecer na lista como **HD/Pendrive USB (Sem letra / Formato Xbox)** — pode selecionar normalmente que o app recupera sozinho!
   * Deixe marcada a opção **Formatar e preparar do zero (NTFS)** (ou **desmarque** se o HD já estiver em NTFS com jogos e você quiser apenas corrigir permissões sem apagar nada).
   * Clique em **Formatar e preparar para Xbox One / Series** e clique em **SIM** na janela de permissão do Windows (UAC).
   * Quando concluir, clique em **Adicionar jogos (Xbox One / Series)** para baixar seus jogos direto para o HD — ou clique em **Ejetar pendrive/HD com segurança** antes de desconectar.

2. **No Xbox One / Series (AVISO OBRIGATÓRIO!):**
   * Conecte o pendrive ou HD na entrada USB do console (de preferência USB 3.0) com o **Modo Desenvolvedor** aberto.
   * **⚠️ MUITO IMPORTANTE:** Quando o Xbox mostrar uma mensagem perguntando o que fazer com o dispositivo, escolha sempre **"Usar para Mídia"** (ou aperte **B**). **NUNCA clique em "Formatar dispositivo de armazenamento"** no console, senão ele apaga os jogos e trava o HD!
   * Abra o **Xenia**, vá em abrir jogo e navegue até a unidade externa (geralmente `E:\Games\`).
   * *(Se baixar DLCs, XBLA ou Disco 1 como o do GTA V, o aplicativo grava em `Content\0000000000000000\`; no Xenia use *Install Content* ou aponte a pasta de conteúdo.)*

> **⚠️ Nota sobre isolamento entre consoles:** Um pendrive de Xbox 360 (FAT32) não funciona no Xenia, e um HD do Xenia (NTFS) não é lido pelo Xbox 360. O aplicativo avisa automaticamente se o cliente tentar usar o dispositivo do console errado!

---

## 📌 MÓDULO 3: Métodos de Transferência e Download de Jogos

---

### 📁 Método 0: Baixar Direto em uma Pasta do Computador (Sem Pendrive)

> **Ideal para:** Quem quer baixar e preparar os arquivos dos jogos de Xbox 360 direto no computador (Downloads, Documentos, HD externo) sem precisar de pendrive conectado.

#### 🛠️ Passo a Passo para Enviar ao Cliente:
1. Abra o **Xbox 360 Companion** no PC e, na tela inicial, clique em **Catálogo de Jogos** (*Sem precisar de pendrive*).
2. Procure e clique no jogo desejado (escolha a versão se houver mais de uma).
3. Em **Onde você quer salvar este jogo?**, escolha **Pasta no PC** (já selecionada por padrão quando não há pendrive).
4. Clique em **Salvar em uma pasta…**, escolha qualquer pasta na janela do Windows e confirme.
5. O download entra na aba **Fila** automaticamente e salva os arquivos prontos na pasta escolhida.

---

### 📡 Método 1: Enviando Jogos pela Rede (Wi-Fi ou Cabo RJ45)

> **Ideal para:** Consoles RGH/JTAG que **já têm a Aurora funcionando** (por exemplo, com jogos no HD interno) — esse cliente **não precisa preparar pendrive**, começa por aqui. Também serve para consoles travados/LT com a Aurora já aberta via BadAvatar. Pendrive/HD (Método 2) só se a rede não der certo.

#### 🛠️ Passo a Passo para Enviar ao Cliente (um passo por vez, começando pelo Xbox):

1. **No Xbox 360, primeiro:**
   * Xbox na **mesma rede do PC**: cabo no mesmo roteador do computador, ou Wi-Fi na rede **2.4 GHz** (o Wi-Fi do Xbox 360 não pega rede 5G). Repetidor costuma ser outra rede. O app só procura o Xbox na faixa do PC: o IP do Xbox e o do PC começam com os mesmos três números (ex.: `192.168.1.`).
   * **Aurora aberta na tela** (o FTP só responde com ela aberta).
   * **FTP ligado:** nas configurações da Aurora, **Módulos** (*Modules*) ➡️ **FTP Server** ➡️ **Módulo: Ativado** (porta 21). Usuário e senha ficam os padrões, `xboxftp` / `xboxftp` — **não trocar**, porque o app conecta com eles.

2. **No Computador (Xbox Companion):**
   * Na tela inicial "O que você deseja fazer agora?", clique em **Catálogo de Jogos** ➡️ clique no jogo ➡️ em **"Onde você quer salvar este jogo?"**, clique em **Enviar via FTP**.
   * Na primeira vez abre a **Conexão Automática de Rede**: ela procura o Xbox, testa o FTP e envia sozinha os scripts para a Aurora.
   * Se aparecer "Nenhum console Xbox 360 foi encontrado na rede local": confira o passo 1 e clique em **Tentar Novamente**, ou em **Digitar IP** ➡️ campo **Endereço de IP do Xbox** com o IP do console (na Aurora, botão **Back** ➡️ painel *System* ➡️ **IP Address**) ➡️ **Conectar**.

3. **Enviar o jogo:**
   * Conectado, o destino fica **Console (FTP): Hdd1:** (HD interno) ➡️ **Adicionar à fila**.
   * Acompanhe na aba **Fila** até aparecer **Pronto**. Do segundo jogo em diante, o **Enviar via FTP** já usa o Xbox salvo.

> O outro caminho de rede do app (**Preparar Pendrive / HD** ➡️ **Xbox 360** ➡️ **Xbox Desbloqueado RGH** ➡️ **Avançar** ➡️ **Enviar direto para o Xbox (Rede)** + menu **Scripts** da Aurora) não é necessário: oriente pelo catálogo.

---

### 💾 Método 2: Cópia Direta no Pendrive/HD USB (Sem Usar a Rede)

> **Ideal para:** **Xbox One / Series (Xenia)**, consoles **Xbox 360 Travados/LT** ou quem tem internet Wi-Fi lenta no Xbox 360 RGH.

#### 🛠️ Passo a Passo para Enviar ao Cliente:
1. Espete o pendrive/HD USB (já preparado para o seu console) no computador.
2. No Xbox Companion no PC, clique em **Catálogo de Jogos** (ou **Baixar Jogos** no menu superior — se veio do fluxo *Xbox One / Series*, o catálogo já oculta jogos de *Original Xbox*, que não rodam no Xenia, e pré-seleciona o HD do Xenia).
3. Clique no jogo desejado, selecione **Pendrive (USB)** (ou **HD / Pendrive (Xenia)**), escolha a unidade do seu dispositivo na lista e clique em **Adicionar à fila**.
4. Os jogos serão baixados, convertidos e gravados diretamente no seu pendrive/HD externo!
5. Quando aparecer **Pronto** na aba **Fila**, use **Ejetar** antes de tirar a mídia e plugar no console. *(No Xbox One / Series, lembre de escolher **Usar para Mídia** ao plugar!)*

---

### 💿 Método 3: O Cliente Já Tem o Arquivo ISO no Computador

> **Explicação para o Cliente:** *"Você não precisa baixar o jogo de novo! O Xbox Companion converte o seu arquivo `.ISO` local e coloca no formato correto automaticamente."*

#### 🛠️ Passo a Passo:
1. Abra o Xbox Companion no PC.
2. No menu de ferramentas, selecione **ISO to GOD** ou **ISO to XEX**.
3. Clique em **Selecionar ISO** e escolha o arquivo do seu computador.
4. Escolha o destino: você pode enviar direto via Rede (FTP) para o Xbox ou salvar em uma pasta/pendrive no computador.
5. Clique em **Converter**. O aplicativo fará o processo nativamente sem precisar do Iso2God antigo!

---

### 🎮 Método 4: Jogos com 2 Discos (Multi-Disco)

> **Explicação para o Cliente:** *"Jogos de 2 discos (como GTA V, Red Dead Redemption, Skyrim, Call of Duty) funcionam perfeitamente no Xbox Companion sem complicação!"*

* **Como Funciona:**
  * **Disco 1 (Jogo Principal):** É instalado como **GOD** (Games On Demand) normal.
  * **Disco 2 (Conteúdo Obligatório / DLC):** O Xbox Companion identifica automaticamente e marca como **[Recomendado] (Content/DLC)**. Os arquivos do Disco 2 são salvos automaticamente na pasta interna de conteúdos (`Content\0000000000000000\<TitleID>\00000002\`).
* **Orientação ao Cliente:** Sempre escolha a opção marcada como **[Recomendado]** pelo aplicativo na hora de instalar o Disco 2!

---

## 📌 MÓDULO 4: Recursos Adicionais (Capas, Saves, DLCs e TUs)

### 🎨 1. Como Arrumar ou Trocar Capas de Jogos
Se um jogo estiver sem capa na Aurora:
1. No Xbox Companion no PC, vá na aba **Xbox Library** (Biblioteca Xbox).
2. Abra o jogo desejado e vá na seção **Editor de Artes (Asset Editor)**.
3. Clique em **Buscar** (o app busca capas em alta definição na internet) ou escolha uma foto do PC.
4. Clique em **Salvar no Console**. A capa aparecerá na TV imediatamente!

### 💾 2. Como Fazer Backup de Todos os Saves e Perfis
1. No Xbox Companion no PC, vá em **Xbox Library** ou **Configurações**.
2. Abra a opção **Save Game Backup** e clique em **Fazer Backup de Todos os Perfis**.
3. O app copiará todos os perfis e saves do videogame para o PC, organizados pelo nome de cada jogador (Gamertag).

### 🧩 3. Baixar DLCs e Atualizações (Title Updates - TUs)
1. Na **Xbox Library** no PC, abra o jogo.
2. Expanda a seção **DLC & Title Updates**.
3. Clique em **Instalar** no conteúdo desejado.
4. Para mudar a versão da atualização ativa do jogo, clique no botão **Ativo / Inativo** (o app renomeia as outras TUs com `.disabled` automaticamente para não dar conflito).

---

## 📌 MÓDULO 5: Resolução de Problemas no WhatsApp (FAQ & Troubleshooting)

Utilize as respostas prontas abaixo para enviar diretamente ao cliente quando ele relatar problemas:

---

#### ❓ 1. "Os perfis/avatares do meu console travado estão cinzas (silhuetas) e o BadAvatar não abre."

> **⚠️ Atenção do atendente (verificar ANTES de mandar instalar a 17559):**
> - Primeiro pergunte se o Xbox 360 tem **Disco Rígido interno**, **memória interna de 4 GB** ou **Unidade de Memória oficial**: peça para ir em *Configurações ➔ Sistema ➔ Armazenamento* **com todos os pendrives desconectados**.
> - **Se não aparecer nenhum armazenamento interno:** não mande o cliente instalar a 17559 em outro pendrive nem ficar tentando com dois pendrives. Sem armazenamento interno, os avatares ficam presos no pendrive da atualização (ao tirá-lo voltam a ficar cinzas), o BadAvatar exige estar sozinho no boot (usar dois pendrives pode travar a tela de perfis) e reservar espaço no pendrive do BadAvatar faz o perfil `ABadAvatar` sumir. Informe de forma clara que o BadAvatar USB exige HD interno, memória interna de 4 GB ou Unidade de Memória oficial no console.
> - **Ao orientar a atualização 17559:** sempre avise para **ligar o console pelo controle** (ou já deixar o controle ligado), porque a mensagem de atualização some sozinha se o controle não estiver conectado na hora.
>
> **Resposta Pronta:**
> *"Olá! Para o desbloqueio BadAvatar funcionar no Xbox travado, os avatares do videogame precisam estar atualizados e salvos na memória do próprio console.*
>
> **Antes de começar (conferência obrigatória):**
> *Desconecte todos os pendrives do Xbox 360 e vá em **Configurações ➔ Sistema ➔ Armazenamento**. Veja se aparece **Disco Rígido** ou **Unidade de Memória**.*
> - *Se **não aparecer nada** (console sem HD interno, sem 4 GB internos e sem Unidade de Memória oficial), o BadAvatar USB infelizmente não é compatível com esse console sem colocar um HD interno ou Unidade de Memória oficial — porque a atualização de avatares fica presa no pendrive, o BadAvatar não funciona com dois pendrives ligados ao mesmo tempo (pode travar na tela de perfis) e reservar espaço no pendrive do BadAvatar faz o perfil sumir.*
> - *Se **aparecer Disco Rígido ou Unidade de Memória**, siga os passos abaixo para instalar a atualização dos avatares:*
>
> **Como resolver:**
> 1. Baixe a atualização offline oficial da versão **17559** neste link da Microsoft: https://www.xbox.com/system-update-usb (arquivo `SystemUpdate_17559_USB.zip`, cerca de 110 MB). O Xbox Companion também abre esse link em *Preparar dispositivo > Como corrigir os avatares cinzas*.
> 2. Use **outro pendrive**, não o do BadAvatar: formatar apaga os jogos e o BadAvatar (quem só tem esse pendrive copia antes para o computador o que quer guardar). Formate-o em FAT32 (o Windows só formata FAT32 em pendrive de até 32 GB; acima disso oferece exFAT/NTFS, que o Xbox mostra como "Não Formatado") e extraia o ZIP **direto na raiz** dele. A pasta **`$SystemUpdate`** (com um cifrão, sem renomear) precisa ficar na raiz, e não dentro de outra pasta como `SystemUpdate_17559_USB`.
> 3. Desconecte a internet e outros pendrives (inclusive o do BadAvatar) do Xbox, insira apenas o pendrive da atualização e **ligue o console pelo botão central do controle** (ou já deixe o controle ligado, porque a mensagem de atualização some sozinha se o controle não estiver conectado na hora). Quando pedir para atualizar os avatares, selecione **Sim**.
> 4. Ao terminar, retire o pendrive da atualização e confirme que os avatares continuam **coloridos sem nenhum pendrive ligado**. Só então conecte o pendrive do BadAvatar (preparado no Xbox Companion)!"*

---

#### ❓ 2. "O programa deu erro dizendo que não conseguiu formatar o pendrive."

> **Resposta Pronta:**
> *"Esse aviso acontece quando o próprio Windows está usando o pendrive em segundo plano.
> 
> **Como resolver:**
> 1. Feche qualquer pasta do pendrive que esteja aberta no seu computador.
> 2. Quando você clicar em 'Preparar' no Xbox Companion, o Windows vai exibir uma janelinha perguntando se autoriza o aplicativo a fazer alterações (Aviso de Administrador/UAC). Clique em **SIM**.
> 3. Se persistir, retire o pendrive, insira em outra porta USB do computador e tente novamente!"*

---

#### ❓ 3. "O jogo foi transferido mas não está aparecendo na tela da Aurora no Xbox."

> **Resposta Pronta:**
> *"Não se preocupe! O jogo já está no seu HD, apenas precisamos mandar a Aurora procurar na pasta certa.
> 
> **Passo a passo no controle do Xbox:**
> 1. Na tela da Aurora, pressione o botão **Start** no controle.
> 2. Vá em **Content** (Conteúdo) ➡️ **Manage Paths** (Gerenciar Caminhos).
> 3. Pressione o botão **Y** para adicionar um novo caminho.
> 4. Escolha a pasta onde seus jogos foram salvos (exemplo: `Usb0:\Games\` ou `Hdd1:\Content\0000000000000000\`). Pressione **Y** para selecionar.
> 5. Altere a opção **Scan Depth** (Profundidade de busca) para o número **2** ou **3**.
> 6. Pressione **X** para salvar. A Aurora fará a varredura e o jogo aparecerá na tela com a capa!"*

---

#### ❓ 4. "A transferência pela rede está muito lenta ou caindo toda hora."

> **Resposta Pronta:**
> *"A placa de Wi-Fi original do Xbox 360 é antiga e costuma oscilar com arquivos grandes.
> 
> **Como resolver:**
> 1. Para jogos grandes (mais de 8 GB), conecte o Xbox 360 ao seu roteador usando um **cabo de rede (RJ45)**. A velocidade aumenta em até 5 vezes e não cai!
> 2. Caso só possa usar Wi-Fi, prefira usar o **Método de Cópia Direta no Pendrive** pelo computador, gravando o jogo direto no pendrive/HD USB sem usar a rede."*

---

#### ❓ 5. "O aplicativo diz que não encontrou o Xbox na rede."

> **Resposta Pronta:**
> *"Vamos conferir a conexão:
> 1. Certifique-se de que o computador e o Xbox 360 estão conectados na **mesma rede de Wi-Fi ou roteador**.
> 2. A tela da **Aurora deve estar aberta** no Xbox (o servidor FTP só funciona com a Aurora aberta).
> 3. Verifique o endereço de IP que aparece no canto inferior esquerdo da tela da TV e digite-o manualmente no campo de IP no aplicativo no PC."*

---

#### ❓ 6. "O jogo baixado pede o Disco 2 ao tentar iniciar no console."

> **Resposta Pronta:**
> *"Jogos de 2 discos precisam que o Disco 2 seja instalado na pasta de conteúdos.
> 
> **Como resolver:**
> Ao selecionar o Disco 2 no Xbox Companion, certifique-se de instalar com a opção **[Recomendado] (Content/DLC)**. O aplicativo enviará os arquivos de dados para a pasta correta do sistema e o jogo rodará perfeitamente ao abrir pelo Disco 1!"*

---

#### ❓ 7. "Formatei meu HD de 4 TB e ele ficou só com 2 TB. O programa estragou meu HD?"

> **⚠️ Atenção do atendente:** isto **não é defeito** — nem do HD, nem do programa. É limite
> do formato que o Xbox 360 consegue ler. Não existe conserto, não adianta reformatar, e
> criar uma segunda partição com o espaço restante **não funciona**. Se o cliente insistir,
> a explicação técnica está em `docs/CAPACIDADE-E-ESPACO.md`.
>
> A partir da **v2.12.80** o programa avisa disso na tela de seleção, antes de formatar: se o
> cliente está numa versão anterior, ele não teve como saber — vale sugerir a atualização.
>
> **Resposta Pronta:**
> *"Fica tranquilo, seu HD está perfeito e o programa funcionou certinho! 😊*
>
> *Se você preparou para **Xbox 360**: o Xbox 360 é um console de 2005 e só consegue ler HD no formato antigo (FAT32/MBR). Esse formato tem um limite de fábrica de **2 TB por disco** — não tem configuração que aumente isso, é limitação do próprio videogame, vale para qualquer programa. O espaço que 'sumiu' não foi perdido nem danificado: ele volta inteiro se você um dia formatar esse HD para usar no computador (2 TB já guardam cerca de 250 a 400 jogos de Xbox 360).*
>
> *Já se você usa **Xbox One ou Xbox Series (Modo Desenvolvedor / Xenia)**: ele lê discos acima de 2 TB inteiros usando **GPT + NTFS**! É só preparar escolhendo a opção **Xbox One ou Xbox Series** no aplicativo que os 4 TB voltam a aparecer completos."*

---

#### ❓ 8. "Baixei vários jogos (todos aparecem como 'Pronto' na Fila), mas só 1 jogo aparece no Xbox."

> **⚠️ Atenção do atendente:** antes de mandar configurar pasta na Aurora, olhe no print do cliente
> a barra superior do aplicativo: compare o número no botão **Fila** com o número no botão
> **Jogos Instalados**.
> - Se **Jogos Instalados** já mostra apenas **1** (enquanto a Fila mostra vários `Pronto`), o próprio
>   PC não está encontrando os outros jogos gravados na unidade conectada — quase sempre por
>   **pendrive/HD falsificado (capacidade adulterada)**, corrupção FAT32 (remoção sem ejetar) ou
>   por os jogos terem ido para outra unidade desconectada.
> - **Nunca** peça para clicar no botão de atualizar dentro da **Fila de tarefas** achando que isso
>   regrava os arquivos: aquele botão só atualiza a lista na tela.
> - Só parta para o passo da pergunta ❓ 3 (Scan Paths da Aurora) se **Jogos Instalados** no PC
>   já mostrar todos os jogos e o Explorer confirmar as pastas completas em `Games\` / `Content\0000000000000000\`.
>
> **Resposta Pronta:**
> *"Olhando a tela do seu aplicativo, dá para ver que até no computador a aba **Jogos Instalados** está mostrando menos jogos do que a fila (e aquele botão de atualizar na fila só atualiza a lista da tela, não regrava o pendrive).*
>
> *Normalmente isso acontece quando o pendrive/HD tem **capacidade falsa ou defeito** (o Windows aceita gravar, mas ao passar da memória real os jogos novos sobrescrevem os antigos e só sobra 1), quando o dispositivo é **removido sem ejetar**, ou quando parte dos jogos foi gravada em **outro pendrive/HD**.*
>
> **Como conferir agora com o pendrive/HD conectado no PC:**
> 1. *Abra a aba **Jogos Instalados** lá em cima no aplicativo.*
> 2. *Se aparecer algum aviso amarelo de erro no disco, clique em **Reparar Agora**.*
> 3. *Clique em **Testar Capacidade** e aguarde terminar para confirmar se a capacidade do pendrive/HD é real ou falsificada. Me mande foto do resultado.*
> 4. *Depois clique em **Abrir** (na mesma tela) e me mande foto do que aparece dentro das pastas **`Games`** e **`Content\0000000000000000`**.*
> 5. *(Dica importante: sempre clique em **Ejetar** no aplicativo antes de tirar o pendrive/HD do computador!)"*

---

#### ❓ 9. "Preparei o pendrive, liguei o Xbox 360 e apareceu a tela preta 'System Error — E 71' (com luz vermelha piscando)."

> **⚠️ Atenção do atendente:** o erro **E 71** (código secundário `1013`) **não é defeito físico nem console brickado** — é falha de inicialização do painel (`dash.xex`) ou de atualização do sistema.
> - **1º passo obrigatório (teste eliminatório):** pedir ao cliente para desligar o console, **retirar o pendrive** e ligar novamente.
>   - **Ligou normal sem o pendrive:** console 100% íntegro; a causa está na raiz do pendrive — quase sempre um arquivo **`default.xex` solto na raiz** (resto de pacote antigo/terceiro) ou pasta **`$SystemUpdate` / `$$ystemUpdate`** deixada na raiz em um preparo feito **sem marcar "Formatar antes"**, ou gravação corrompida por remoção sem **Ejetar**.
>   - **Continua em E 71 sem o pendrive:** o problema está no cache de atualização ou no HD interno do console (ex.: atualização `17559` interrompida ou aplicada em RGH). Orientar o reset de atualização segurando o botão **Sync** ao ligar; se persistir, testar ligando sem o HD interno.
> - Pedir **foto da raiz do pendrive no PC** e confirmar se o console é **Travado/LT** ou **RGH/JTAG** antes de mandar formatar.
> - Em versões atualizadas do Companion, o preparador detecta e isola automaticamente `default.xex` e `$SystemUpdate`/`$$ystemUpdate` da raiz em quarentena mesmo sem formatar — vale confirmar se o cliente está na versão mais recente.

> **Resposta Pronta:**
> *"Fica tranquilo! O erro **E 71** não estraga o videogame — ele acontece quando o Xbox 360 encontra algum arquivo antigo de inicialização ou de atualização na raiz do pendrive (como um `default.xex` solto ou a pasta `$SystemUpdate`) e trava antes de abrir o menu.*
>
> **Vamos testar e resolver rapidinho:**
> 1. *Desligue o Xbox 360, **retire o pendrive** da entrada USB e ligue o videogame sem nada plugado. Me diga se ele ligou normalmente.*
> 2. *Se ligou normal sem o pendrive, conecte o pendrive no computador, abra a pasta principal (raiz) dele e **me mande uma foto** do que aparece lá dentro.*
> 3. *Se houver algum arquivo **`default.xex`** solto direto na raiz ou uma pasta **`$SystemUpdate`** / **`$$ystemUpdate`**, apague esses itens da raiz — ou abra o **Xbox 360 Companion** atualizado e prepare o pendrive novamente (de preferência marcando **Formatar antes**, pois o app faz backup automático dos seus perfis e saves antes de formatar).*
> 4. *Ao terminar, clique em **Ejetar pendrive com segurança** antes de tirar do PC e teste novamente no Xbox 360!*
>
> *(Caso o erro **E 71** continue aparecendo mesmo **sem o pendrive** conectado: desligue o console, segure apertado o botão pequeno de **sincronizar controle (Sync)** na frente do Xbox e, mantendo ele segurado, aperte **Power** para ligar — só solte quando o console terminar de iniciar. Isso limpa atualizações travadas na memória.)"*

---

#### ❓ 10. "Meu HD estava no Xbox One/Series e sumiu do Meu Computador no Windows (não aparece letra nenhuma)!"

> **⚠️ Atenção do atendente:** quando o cliente conecta o HD no Xbox One/Series e clica em *"Formatar dispositivo de armazenamento"* (ou para *"Jogos e Aplicativos"*), o Xbox grava o formato proprietário **XboxFS**, que não tem letra nem partição legível pelo Windows Explorer. O preparador do Xbox One / Series detecta esse disco automaticamente via `listUnassignedXboxUsbDisks()`.

> **Resposta Pronta:**
> *"Fica tranquilo, seu HD não estragou! Quando o Xbox formata um HD para jogos originais da loja, ele coloca num formato fechado que o Windows esconde do Meu Computador.*
>
> **Como recuperar em 1 minuto pelo Xbox 360 Companion:**
> 1. *Deixe o HD conectado na porta USB do computador.*
> 2. *Abra o **Xbox 360 Companion**, clique em **Preparar Pendrive / HD** e escolha **Xbox One ou Xbox Series**.*
> 3. *Na lista de dispositivos, clique em **Atualizar**: o seu HD aparecerá como **HD/Pendrive USB (Sem letra / Formato Xbox)**.*
> 4. *Clique em **Formatar e preparar para Xbox One / Series** (aceite a janela do Windows). Isso apaga o formato bloqueado e devolve o HD pronto em NTFS para o Xenia!"*

---

#### ❓ 11. "Preparei o HD pro Xbox One/Series ou copiei jogos pro NTFS, mas o Xenia não enxerga a pasta / dá erro de permissão (ou o Xbox pediu pra formatar quando pluguei)."

> **⚠️ Atenção do atendente:** duas causas comuns: (1) o cliente copiou jogos manualmente pelo Windows Explorer depois e os arquivos ficaram sem herança da permissão `ALL APPLICATION PACKAGES` (`S-1-15-2-1`), ou (2) ao plugar no Xbox One/Series, o cliente clicou em *"Formatar dispositivo de armazenamento"* em vez de *"Usar para Mídia"*.

> **Resposta Pronta:**
> *"Vamos conferir os dois pontos rapidinho:*
> 1. **Se o HD ainda aparece no seu computador com os jogos dentro:** *abra a aba **Jogos Instalados** no aplicativo, selecione o seu HD na lista lá em cima e clique no botão **Corrigir permissões (Xenia)** (isso reaplica todas as permissões pro Xenia sem apagar nenhum jogo!).*
> 2. **Ao plugar o HD no Xbox One / Series:** *quando aparecer a tela perguntando o que fazer com o dispositivo, escolha sempre **Usar para Mídia** (ou aperte **B**). **Nunca** clique em 'Formatar dispositivo de armazenamento', porque isso apaga os jogos e trava o HD!"*

---

#### ❓ 12. "O app avisou que o pendrive está preparado para outro console (Xbox 360 vs Xbox One / Series)."

> **Resposta Pronta:**
> *"Cada console exige um formato diferente:*
> - *O **Xbox 360** lê apenas **FAT32** (com Aurora/BadAvatar);*
> - *O **Xbox One / Series (Xenia)** exige **NTFS** com permissões do Modo Desenvolvedor.*
>
> *Um mesmo pendrive não serve para os dois ao mesmo tempo. Se quiser transformar esse dispositivo para o outro console, basta deixar marcada a opção de formatar na tela de preparação (lembrando que isso apaga os arquivos do console anterior), ou usar um pendrive/HD separado para cada videogame!"*

---

#### ❓ 13. "Já coloquei o jogo no pendrive, como copio ele para o HD interno do Xbox 360 (sem PC e sem celular)?"

> **⚠️ Atenção do atendente:** **nunca** oriente copiar um jogo de `Usb0` para `Hdd1` pelo **File Manager Plus via FTP no celular** (pelo Wi-Fi é lento e costuma cair em jogos grandes). O caminho oficial é pelo **File Manager nativo da própria Aurora na TV**, 100% offline.

> **Resposta Pronta:**
> *"Dá para copiar direto na TV pela própria Aurora usando só o controle — sem PC, sem celular e sem internet! Fizemos esse vídeo passo a passo mostrando cada botão na tela:*
> *https://emulators.digitalstoregames.com/guias/xbox360/videos/tutorial-xbox360-aurora-copiar-pendrive-hd.mp4*
>
> *Resumo rápido no controle: na Aurora aperte **Back** ➔ **File Manager** ➔ **Usb0** ➔ **games** (ou `Content\0000000000000000`), marque a pasta do jogo com **X**, aperte a **seta para a esquerda** ➔ ícone de **Copiar** (duas folhas) ➔ **A**; depois aperte **RB**, abra **Hdd1** ➔ **Games** (ou crie com o 1º ícone **Nova Pasta +**), **seta para a esquerda** ➔ ícone de **Colar** (prancheta) ➔ **A** ➔ **Yes** e aguarde 100%. No fim, volte à Aurora (**B**), aperte **Start** ➔ **Content** ➔ **Manage Paths** (adicione `Hdd1\Games` com **Y** em Select e **Save**, se ainda não estiver) ➔ **Scan Now**!"*

---

## 📌 MÓDULO 6: Resumo de Decisão Rápida para o Atendente (Cheat Sheet)

```
                         ┌─────────────────────────────────────────┐
                         │    Qual o console/cenário do cliente?   │
                         └────────────────────┬────────────────────┘
                                              │
        ┌─────────────────────────┬───────────┴──────────────┬─────────────────────────────┐
        ▼                         ▼                          ▼                             ▼
 [Xbox 360 RGH/JTAG]      [Xbox 360 Bloqueado/LT]    [Xbox One / Series X|S]      [Só baixar no PC]
        │                         │                  (Modo Desenvolvedor / Xenia)          │
        ├─ Aurora Nativa          ├─ HD/4 GB/MU interno      │                             └─ Catálogo direto
        ├─ FAT32 (até 2 TB)       ├─ Dash 17559              ├─ NTFS + Permissões             ("Pasta no PC")
        ├─ Aceita FTP / USB       ├─ Avatares Coloridos      ├─ MBR ≤ 2TB / GPT > 2TB
        └─ HD Interno/USB         ├─ BadAvatar USB (FAT32)   ├─ Recupera HD XboxFS
                                  └─ Console Offline         └─ Usar para Mídia (NUNCA formatar no Xbox)
```

Com este guia de suporte, o agente possui 100% das respostas necessárias para resolver qualquer dúvida do cliente de forma humanizada, direta e eficiente!
