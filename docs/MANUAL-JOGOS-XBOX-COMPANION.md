# Guia Definitivo do Xbox 360 Companion 🎮

> **Aplicação:** Xbox 360 Companion  
> **Sistemas Suportados:** Xbox 360 (RGH / JTAG e Bloqueado / LT via BadAvatar) e Xbox One / Xbox Series X|S (Modo Desenvolvedor / Xenia)  
> **Dashboards / Emuladores Alvo:** Aurora Dashboard (Xbox 360) e Xenia Canary UWP (Xbox One / Series)  
> **Idioma:** Português (Brasil)  

---

## 1. Visão Geral

O **Xbox 360 Companion** é uma solução completa para computador que simplifica o download de jogos (inclusive direto para qualquer pasta do computador, sem exigir pendrive), a preparação de pendrives ou HDs externos para **Xbox 360** e para **Xbox One / Xbox Series X|S (Modo Desenvolvedor / Xenia)**, além do envio de jogos, DLCs e atualizações.

### 💡 Principais Recursos
* **Download direto no computador (sem pendrive):** Pelo **Catálogo de Jogos**, você pode baixar os arquivos dos jogos já preparados diretamente em qualquer pasta do seu PC (Downloads, Documentos, HD externo, etc.).
* **Suporte a dois mundos com segurança (Xbox 360 e Xbox One / Series):** Na preparação guiada, você escolhe na foto qual é o seu console — **Xbox 360** (FAT32 com Aurora/BadAvatar) ou **Xbox One / Series** (NTFS com permissões do Xenia). Um console nunca é confundido com o outro.
* **Zero necessidade de conversões manuais ou XboxMediaUSB:** O aplicativo baixa e prepara os jogos automaticamente (`GOD` ou `XEX`), formata o USB em **FAT32** (Xbox 360) ou **NTFS com permissões do Modo Desenvolvedor** (Xbox One / Series) e valida tudo antes de concluir.
* **Automação via Rede (FTP — Xbox 360 RGH):** Transfere arquivos diretamente do computador para o console Xbox 360 RGH com Aurora por Wi-Fi ou cabo de rede.

Na tela inicial do programa, você escolhe o que deseja fazer:
1. **Catálogo de Jogos (*Sem precisar de pendrive*):** Vai direto para a lista completa de jogos para baixar os arquivos **em qualquer pasta do seu computador** (ou em um pendrive já preparado).
2. **Preparar Pendrive / HD (*Passo a passo guiado*):** Primeiro pergunta **qual é o seu videogame Xbox** (*Xbox 360* ou *Xbox One / Xbox Series*) e guia todo o preparo do pendrive/HD (ou a conexão via Rede/FTP no Xbox 360 RGH).

---

## 2. Catálogo de Jogos: Baixando Direto em uma Pasta do PC (Sem Pendrive)

Use esta opção quando quiser apenas baixar os arquivos dos jogos de Xbox 360 para guardar no computador, em um HD externo ou organizar antes de passar para um pendrive.

### 🛠️ Passo a Passo:
1. Abra o **Xbox 360 Companion** no computador.
2. Na tela inicial, clique em **Catálogo de Jogos** (*Sem precisar de pendrive*).
3. Navegue pela lista ou use a barra de pesquisa no topo para localizar o jogo desejado.
4. Clique no jogo (se houver mais de uma região ou edição, escolha a versão desejada).
5. Na seção **Onde você quer salvar este jogo?**, escolha **Pasta no PC** (essa opção já vem marcada automaticamente quando não há pendrive conectado).
6. Clique em **Salvar em uma pasta…** (ou **Escolher pasta e baixar todos os N discos** em jogos multidisco).
7. A janela padrão do Windows abrirá: escolha ou crie a pasta onde deseja guardar os arquivos (por exemplo, dentro de *Downloads* ou *Documentos*) e confirme.
8. O download começará em segundo plano. Acompanhe na aba **Fila** lá em cima até aparecer **Pronto**.

---

## 3. Preparando o Pendrive ou HD Externo (USB)

Na tela inicial, clique em **Preparar Pendrive / HD** (*Passo a passo guiado*). O aplicativo mostrará a tela **"Qual é o seu videogame Xbox?"** com as fotos dos consoles para você escolher o fluxo exato:

---

### 🟢 Opção A: Para Xbox 360 (FAT32 · Aurora / BadAvatar)

Use esta opção para preparar o pendrive ou HD que carregará a dashboard alternativa **Aurora** e armazenará seus jogos para rodar direto no **Xbox 360**.

#### 📋 Requisitos para o USB (Xbox 360)
* Pendrive ou HD externo USB de no mínimo **8 GB** (recomendado 32 GB ou mais; limite máximo de **2 TB** por disco no Xbox 360).
* O aplicativo **Xbox 360 Companion** aberto no computador (Windows).

#### 🛠️ Passo a Passo da Preparação (Xbox 360):
1. Abra o **Xbox 360 Companion** no computador.
2. Na tela inicial, clique em **Preparar Pendrive / HD** (*Passo a passo guiado*).
3. Clique no cartão da esquerda: **Se quer para Xbox 360 — clique aqui** (*Xbox 360 · FAT32*).
4. Selecione o tipo de desbloqueio do seu console:
   * **Xbox Desbloqueado RGH:** Se o seu console inicia na tela azul do XeLL ao ligar pelo botão Eject. O aplicativo gravará a Aurora e a inicialização automática (`launch.ini`).
   * **Xbox Bloqueado ou LT:** Se o console for travado ou rodar jogos piratas apenas em DVD. O aplicativo configurará o **BadAvatar** (exploit temporário para iniciar a Aurora com segurança na versão de sistema 17559).
5. Clique em **Avançar** e escolha **Gravar em um Pendrive ou HD** (*Bloqueado / LT / RGH*).
6. Conecte o pendrive/HD externo no computador e clique em **Atualizar**. Selecione a unidade correspondente.
7. **Formatação Automática (Recomendado):** Marque a opção **Formatar antes** para apagar os dados antigos e formatar a unidade em **FAT32**.
   * *Nota:* Confirme a permissão de administrador (UAC) caso o Windows solicite para executar o formatador integrado.
8. Se escolheu o modo **Bloqueado / LT**, confirme que o console tem **armazenamento interno** (HD interno, memória interna de 4 GB ou Unidade de Memória oficial), que a dashboard é a versão **17559** e que os avatares dos perfis estão coloridos mesmo sem nenhum pendrive conectado.
9. Clique em **Preparar pendrive/HD** e aguarde até a conclusão.

#### 📺 Como Usar no Xbox 360:
* **No Console RGH:**
  1. Plugue o pendrive/HD preparado com o videogame desligado.
  2. Ligue o console. A dashboard **Aurora** carregará automaticamente!
* **No Console Bloqueado ou LT (BadAvatar):**
  1. Desconecte a internet (cabo de rede e Wi-Fi) — o console deve ficar **totalmente offline**.
  2. Se o console tiver login automático no seu perfil pessoal, faça **Logout/Sair**.
  3. Na tela de seleção de perfis, localize o perfil do exploit (ele possui uma senha/PIN proposital). **Não tente fazer login no perfil do exploit.**
  4. Permaneça na tela de seleção de perfis por 30s a 2 minutos enquanto o console lê o avatar modificado.
  5. A tela piscará e a **Aurora** carregará automaticamente.
  6. Dentro da Aurora, faça **Sign In** no seu perfil pessoal para jogar e salvar seu progresso.

---

### 🔵 Opção B: Para Xbox One ou Xbox Series X|S (Modo Desenvolvedor / Xenia)

Use esta opção se você tem um **Xbox One, Xbox One S/X, Xbox Series S ou Xbox Series X** já configurado com o **Modo Desenvolvedor** e o emulador **Xenia**. O aplicativo substitui completamente o `XboxMediaUSB` e configurações manuais de permissões no Windows.

#### 📋 Requisitos (Xbox One / Series)
* Console **Xbox One** ou **Xbox Series X|S** com o **Modo Desenvolvedor** ativado e o **Xenia** instalado.
* Pendrive ou HD/SSD externo USB (recomendado 32 GB ou mais; HDs acima de 2 TB — como 3 TB, 4 TB ou 8 TB — são formatados automaticamente em **GPT + NTFS** e aproveitam **100% da capacidade**!).
* O aplicativo **Xbox 360 Companion** aberto no **Windows**.

#### 🛠️ Passo a Passo da Preparação (Xbox One / Series):
1. Na tela inicial do **Xbox 360 Companion**, clique em **Preparar Pendrive / HD**.
2. Clique no cartão da direita: **Se quer para Xbox One ou Xbox Series — clique aqui** (*Xbox One / Series · Modo Desenvolvedor (Xenia)*).
   * *Se o seu HD já estiver preparado para Xenia, o aplicativo reconhece na hora e oferece abrir os Jogos Instalados ou ir direto para o catálogo do Xbox One / Series!*
3. Conecte o pendrive ou HD externo no computador e clique em **Atualizar**. Selecione o dispositivo na lista:
   * Se o HD já havia sido formatado antes pelo próprio Xbox em *"Jogos e Aplicativos"* (e sumiu do Meu Computador sem letra), ele aparece na lista como **HD/Pendrive USB (Sem letra / Formato Xbox)** e será recuperado automaticamente ao preparar.
   * Se você selecionar um pendrive que estava preparado para **Xbox 360**, o aplicativo exibirá um aviso claro antes de formatar.
4. Escolha o modo de preparo:
   * **Formatar e preparar do zero (NTFS):** Apaga tudo, formata em NTFS (MBR até 2 TB ou GPT acima de 2 TB), cria as pastas `Games` e `Content`, aplica as permissões universais do Xbox (`ALL APPLICATION PACKAGES`) e testa a gravação.
   * **Corrigir permissões (preservando jogos):** Se o seu HD **já está em NTFS** com jogos dentro e o Xenia não enxerga ou dá erro de permissão, basta **desmarcar** a caixinha *"Formatar e preparar do zero (NTFS)"*. O aplicativo reaplica todas as permissões sem apagar nenhum jogo!
5. Clique em **Formatar e preparar para Xbox One / Series** (ou **Corrigir permissões (preservando jogos)**) e confirme a janela de administrador (UAC) do Windows quando aparecer.
6. Ao concluir, clique em **Adicionar jogos (Xbox One / Series)** para baixar jogos direto para o HD (no modo Xbox One / Series, o catálogo oculta jogos de *Original Xbox*, que não rodam no Xenia, e oculta opções de FTP da Aurora) — ou clique em **Ejetar pendrive/HD com segurança** antes de tirar do PC.

#### 📺 Como Usar no Xbox One / Series (MUITO IMPORTANTE!):
1. Conecte o pendrive ou HD preparado na entrada USB do Xbox One / Series (de preferência USB 3.0) com o **Modo Desenvolvedor** aberto.
2. **ATENÇÃO MÁXIMA:** Quando aparecer uma mensagem na tela do Xbox perguntando o que fazer com o dispositivo, escolha sempre **"Usar para Mídia"** (ou aperte **B** para cancelar). **NUNCA clique em "Formatar dispositivo de armazenamento"**, senão o Xbox apagará os jogos e travará o HD para formato exclusivo de jogos originais!
3. Abra o **Xenia** no console, vá em abrir jogo e navegue até a unidade externa (geralmente `E:\Games\`).
4. **DLCs, XBLA e Disco 1 (ex.: GTA V):** O aplicativo grava esses pacotes automaticamente em `Content\0000000000000000\`. No Xenia, use a opção *Install Content* ou aponte a pasta de conteúdo para esses arquivos.
5. *Dica:* Se copiar jogos manualmente pelo Windows Explorer depois e o Xenia não enxergar, abra **Jogos Instalados** no aplicativo, selecione o HD NTFS e clique em **Corrigir permissões (Xenia)**.

---

## 4. Enviando Jogos via Rede (FTP — Xbox 360 com a Aurora)

Uma vez que a Aurora esteja rodando no Xbox 360, você pode transferir jogos diretamente pela rede local, sem preparar pendrive. No RGH/JTAG que já tem a Aurora funcionando (por exemplo, com jogos no HD interno), este é o primeiro caminho; o pendrive/HD fica para quando a rede não der certo. *(Nota: O envio por FTP não se aplica ao Xbox One / Series com Xenia, que usa apenas transferência direta para o pendrive/HD USB.)*

### 📋 Requisitos para a Rede
* Xbox 360 com a dashboard **Aurora** aberta na tela (o FTP só responde com ela aberta).
* Xbox na **mesma rede do PC**: cabo no mesmo roteador, ou Wi-Fi **2.4 GHz** (o Wi-Fi do Xbox 360 não pega rede 5G). O app só procura na faixa do PC: o IP do Xbox e o do PC começam com os mesmos três números (ex.: `192.168.1.`).
* Servidor FTP ligado na Aurora: nas configurações, **Módulos** (*Modules*) ➡️ **FTP Server** ➡️ **Módulo: Ativado** (porta 21), com o usuário e a senha padrão `xboxftp` / `xboxftp` (não trocar: o app conecta com eles).

### 🛠️ Passo a Passo da Transferência:
1. Na tela inicial do Xbox 360 Companion no PC ("O que você deseja fazer agora?"), clique em **Catálogo de Jogos**.
2. Clique no jogo e, em **"Onde você quer salvar este jogo?"**, clique em **Enviar via FTP**.
3. Na primeira vez abre a **Conexão Automática de Rede**: ela procura o Xbox na rede, testa o FTP, salva a conexão e envia os scripts para a Aurora sozinha. Se não encontrar, clique em **Tentar Novamente** ou em **Digitar IP** ➡️ **Endereço de IP do Xbox** (na Aurora, botão **Back** ➡️ painel *System* ➡️ **IP Address**) ➡️ **Conectar**.
4. Com a conexão feita, o destino aparece como **Console (FTP): Hdd1:** ➡️ clique em **Adicionar à fila**.
5. Acompanhe na **Fila** até **Pronto**. O jogo é gravado em `Hdd1:\Content\0000000000000000\<TitleID>\…`.

O outro caminho de rede (**Preparar Pendrive / HD** ➡️ **Xbox 360** ➡️ **Xbox Desbloqueado RGH** ➡️ **Avançar** ➡️ **Enviar direto para o Xbox (Rede)**, com o menu **Scripts** da Aurora) continua no app, mas não é necessário para enviar jogos.

---

## 5. Estrutura de Pastas e Configuração de Capas no Aurora (Scan Paths)

### 📁 Estrutura Automática de Armazenamento
O Xbox Companion salva cada tipo de jogo na pasta apropriada:
* **Formato GOD (Games On Demand):** Gravado em `Hdd1:\Content\0000000000000000\` ou `Usb0:\Content\0000000000000000\`.
* **Formato XEX (Extraído):** Gravado em `Hdd1:\Games\<NomeDoJogo>\` ou `Usb0:\Games\<NomeDoJogo>\`.

### 🖼️ Configurando o Escaneamento de Capas no Aurora (Scan Paths)
Para que os jogos instalados apareçam na sua biblioteca do Aurora com capas e informações:

1. No Aurora, pressione **Start** no controle.
2. Acesse **Content** (Conteúdo) ➡️ **Manage Paths** (Gerenciar Caminhos).
3. Pressione **Y** (**Add Path** / Adicionar Caminho).
4. Em **Change Path**, selecione a pasta onde os jogos estão salvos (`Hdd1:\Content\0000000000000000\`, `Usb0:\Content\0000000000000000\`, `Hdd1:\Games\` ou `Usb0:\Games\`).
5. Ajuste a **Scan Depth** (Profundidade de Busca) para **2** ou **3**.
6. Pressione **X** para salvar o caminho.
7. O Aurora realizará o escaneamento e baixará automaticamente as capas e sinopses via internet!

---

## 6. Resolução de Problemas (FAQ)

* **Os perfis/avatares no console travado estão cinzas (silhuetas):**
  * O exploit BadAvatar exige que o console tenha **armazenamento interno** (HD interno, memória interna de 4 GB ou Unidade de Memória oficial — confira em *Configurações > Sistema > Armazenamento* sem nenhum pendrive ligado) para guardar a atualização de avatares dentro do videogame; sem armazenamento interno o console não é compatível com o BadAvatar USB (os avatares somem ao tirar o pendrive da atualização e o BadAvatar não funciona com dois pendrives ligados ao mesmo tempo). Tendo armazenamento interno, instale a atualização oficial offline na versão 17559 (https://www.xbox.com/system-update-usb, link também na tela *Preparar dispositivo*), extraindo o ZIP na raiz de **outro** pendrive FAT32 de até 32 GB: a pasta `$SystemUpdate` fica na raiz, com o nome oficial, sem renomear, e **ligue o console pelo controle** para o aviso de atualização não sumir antes de aceitar.
* **O formatador avisa que não consegue formatar o pendrive:**
  * Feche o Windows Explorer ou qualquer programa que esteja acessando arquivos da unidade USB e tente novamente.
* **Transferência via rede lenta ou desconectando:**
  * A placa Wi-Fi original do Xbox 360 é antiga. Para transferências rápidas e estáveis de jogos grandes (mais de 8 GB), conecte o console ao roteador via **cabo de rede (RJ45)**.
* **Meu HD estava no Xbox One/Series e sumiu do Windows (aparece sem letra):**
  * Se o HD foi formatado antes pelo próprio Xbox para *"Jogos e Aplicativos"*, o Windows não mostra letra para ele. Entre em **Preparar Pendrive / HD** ➡️ **Xbox One ou Xbox Series**; ele aparecerá na lista como **Sem letra / Formato Xbox** e será recuperado e formatado em NTFS automaticamente.
* **O Xenia não encontra os jogos ou dá erro de acesso no Xbox One / Series:**
  * Abra **Jogos Instalados** no aplicativo, selecione seu HD NTFS e clique em **Corrigir permissões (Xenia)** (isso reaplica as permissões do Modo Desenvolvedor sem apagar seus jogos). E lembre-se: ao plugar o HD no console, escolha sempre **Usar para Mídia** e **nunca** clique em *Formatar dispositivo de armazenamento*.
* **Posso usar o mesmo pendrive no Xbox 360 e no Xbox One / Series?**
  * Não ao mesmo tempo: o Xbox 360 exige **FAT32** (limite de 2 TB por disco) e o Xbox One / Series (Xenia) exige **NTFS com permissões do Modo Desenvolvedor** (suportando HDs de 3 TB, 4 TB, 8 TB inteiros em GPT). O aplicativo detecta automaticamente de qual console é cada pendrive e avisa antes de formatar para o outro.
