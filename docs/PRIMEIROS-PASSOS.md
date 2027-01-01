# Primeiros passos e solução de problemas

Guia para quem vai **usar** o aplicativo para preparar um pendrive ou HD para o
**Xbox 360** ou para o **Xbox One / Xbox Series X|S (Modo Desenvolvedor / Xenia)**. Não é necessário entender de programação.

## O que este aplicativo faz

Ele oferece dois caminhos logo na tela inicial:
1. **Catálogo de Jogos (*Sem precisar de pendrive*):** permite baixar jogos de Xbox 360 já convertidos diretamente para qualquer pasta do seu computador (ou para um pendrive já preparado).
2. **Preparar Pendrive / HD (*Passo a passo guiado*):** pergunta primeiro qual é o seu console:
   - **Xbox 360:** prepara um pendrive ou HD USB em **FAT32** com o **BadAvatar** e o **Aurora** já incluídos e configurados para rodar direto no Xbox 360 (ou conecta o PC ao console RGH pela rede).
   - **Xbox One / Xbox Series X|S (Modo Desenvolvedor / Xenia):** formata o pendrive ou HD em **NTFS** (ou apenas corrige as permissões preservando jogos já gravados), configura todas as permissões exigidas pelo Xenia sem precisar do `XboxMediaUSB`, recupera HDs sem letra formatados antes no Xbox e valida o acesso antes de concluir.

## O que ele **não** faz

- **Não desbloqueia o console de forma permanente.** O BadAvatar é temporário:
  toda vez que o Xbox liga ou reinicia, é preciso ativá-lo de novo pelo perfil.
- **Não modifica a memória interna do console.** Nada é gravado na NAND, na KV
  nem no MAC. Preparar o pendrive não tem como "brickar" o seu Xbox.
- **Não garante que o exploit vai funcionar** em todo console, nem de primeira.
  Às vezes leva algumas tentativas.

## Antes de começar

No **Xbox 360** que vai receber o pendrive:

1. O console precisa ter **armazenamento interno** (**Disco Rígido interno**, **memória interna de 4 GB** ou **Unidade de Memória oficial**, visível em *Configurações > Sistema > Armazenamento* sem nenhum pendrive conectado). Consoles sem nenhum armazenamento interno não conseguem guardar os dados de Avatar dentro do videogame e não são compatíveis com o BadAvatar USB.
2. O painel (dashboard) precisa ser a versão **17559** (`2.0.17559.0`).
3. Os **dados de Avatar** precisam estar instalados (avatares coloridos mesmo sem nenhum pendrive ligado).
4. O console deve ficar **sem internet** durante o uso: desconecte o **Wi-Fi** e
   o **cabo de rede**.
5. **Nunca tente logar ou entrar na Xbox Live com o perfil do exploit.** Ele possui uma senha/PIN proposital e serve apenas para disparar o exploit na tela de perfis.

No **computador** você vai precisar de:

- um **pendrive ou HD USB** (com pelo menos 1 GB);
- o aplicativo aberto no **Windows** (a preparação automática só funciona no
  Windows nesta versão).

## Passo a passo

### Para baixar jogos direto em uma pasta do PC (sem pendrive)

1. Na tela inicial, clique em **Catálogo de Jogos**.
2. Escolha o jogo desejado e, em **Onde você quer salvar este jogo?**, deixe marcada a opção **Pasta no PC**.
3. Clique em **Salvar em uma pasta…**, escolha a pasta no Windows e acompanhe o progresso na aba **Fila** até aparecer **Pronto**.

### Para preparar o pendrive/HD para Xbox 360 (BadAvatar ou Aurora)

1. **Conecte** o pendrive ou HD numa porta USB do computador.
2. Na tela inicial, clique em **Preparar Pendrive / HD** e clique em **Se quer para Xbox 360 — clique aqui**.
3. Escolha o tipo de desbloqueio do console e avance para a tela de preparação.
4. Em **"Dispositivo conectado"**, confira se o pendrive apareceu. Se
   não apareceu, clique em **Atualizar**.
5. (Opcional) Marque **"Formatar antes"** para apagar tudo e deixar o
   dispositivo em FAT32. O Windows vai pedir sua autorização antes de começar.
   > Formatar **apaga todos os arquivos** do dispositivo. Faça backup antes.
6. Marque a confirmação de que o console tem **armazenamento interno** (HD interno, 4 GB internos ou Unidade de Memória oficial), está no **dashboard 17559**, com os
   **dados de Avatar** e ficará **sem internet**.
7. Clique em **"Preparar pendrive/HD"** e aguarde a barra de progresso terminar.
8. Quando aparecer **"Pronto!"**, leve o dispositivo para o Xbox 360.

### Para preparar o pendrive/HD para Xbox One / Series (Modo Desenvolvedor / Xenia)

1. **Conecte** o pendrive ou HD numa porta USB do computador.
2. Na tela inicial, clique em **Preparar Pendrive / HD** e clique em **Se quer para Xbox One ou Xbox Series — clique aqui**.
3. Selecione o pendrive ou HD na lista (inclusive HDs sem letra que foram formatados antes no console como *"Jogos e Aplicativos"*).
4. Deixe marcada a opção **Formatar e preparar do zero (NTFS)** — ou desmarque-a caso o HD já esteja em NTFS e você queira apenas **Corrigir permissões (preservando jogos)**.
5. Clique em **Formatar e preparar para Xbox One / Series** e autorize a janela do Windows (UAC).
6. Ao terminar, clique em **Adicionar jogos (Xbox One / Series)** para baixar jogos direto para ele (ou em **Ejetar pendrive/HD com segurança**).
7. **Ao plugar no Xbox One / Series:** escolha sempre **Usar para Mídia** (ou aperte **B**). **Nunca** clique em *Formatar dispositivo de armazenamento* no videogame! Depois abra o **Xenia** no Modo Desenvolvedor e acesse `E:\Games\`.

## No Xbox 360

1. Conecte o pendrive/HD preparado e certifique-se de que o console está totalmente offline.
2. Acesse a **Tela de Escolha de Perfis** (se o console fez login automático em sua conta pessoal, saia dela primeiro).
3. Permaneça na tela de perfis sem fazer login. O console tentará renderizar o avatar do perfil do exploit (que possui um PIN/senha para evitar que você logue nele).
4. O exploit disparará sozinho após alguns segundos (a tela piscará e abrirá a Aurora).
5. Dentro da **Aurora**, faça login no seu perfil pessoal para jogar e ter acesso aos seus saves.
6. Lembre: ao desligar ou reiniciar, é preciso **ativar de novo** repetindo estes passos.

## Solução de problemas

### O pendrive não aparece na lista
- Confira se ele está conectado direto numa porta USB e clique em **Atualizar**.
- Tente outra porta USB (de preferência traseira, no PC de mesa).

### Aparece "não pode ser usado"
A mensagem na tela explica o motivo e o que fazer. Os casos mais comuns:

| Mensagem | O que significa / o que fazer |
|---|---|
| Não é um pendrive/HD USB | O disco escolhido não é USB. Use um pendrive ou HD externo USB. |
| Disco do sistema / unidade do Windows / disco principal | Por segurança o aplicativo nunca usa o disco do computador. Escolha o pendrive. |
| Protegido contra gravação | Desative a trava de proteção do pendrive e clique em Atualizar. |
| Offline | Coloque o disco "online" no Gerenciamento de Disco do Windows. |
| Identificador não reconhecido | Tente outra porta USB ou outro pendrive. |
| Capacidade menor que 1 GB | Use um dispositivo de pelo menos 1 GB. |
| Mais de uma partição | Use um pendrive com partição única **ou** marque "Formatar antes". |

### "O sistema de arquivos do pendrive está danificado"
O pendrive tem erros (por exemplo, depois de o console travar com ele conectado) e
gravar por cima pode falhar ou piorar o dano. Em **Jogos Instalados**, use
**Reparar (CHKDSK)**, que tenta preservar perfis e saves, e prepare de novo. Se o
reparo não resolver, marque **"Formatar antes"** (apaga tudo no pendrive).

### "Precisa formatar para o Xbox 360"
O pendrive ou HD está em NTFS, exFAT ou outro formato, e o Xbox 360 só lê FAT32. Reparar não
muda o formato, por isso a tela não oferece o CHKDSK nesse caso: marque **"Formatar antes"**
(apaga tudo no dispositivo) ou use outro que já esteja em FAT32.

### A opção "Formatar antes" está desabilitada
O formatador FAT32 não veio nesta instalação. Você pode formatar o pendrive em
FAT32 pelo próprio Windows antes de preparar.

### Preparei, mas o exploit não ativa no console
- Confirme o **dashboard 17559** e os **dados de Avatar**.
- Confirme que o console está **sem internet**.
- Se o exploit não disparar, volte para a tela de escolha de perfis e aguarde novamente — o exploit pode demorar um pouco ou falhar de primeira, necessitando de nova tentativa de renderização da tela.

### "Pronto" apareceu — o console já está desbloqueado?
Não. **"Pronto"** quer dizer que o pendrive está preparado para uma tentativa no
console. Não é um desbloqueio permanente: repita a ativação a cada vez que ligar
o Xbox.

## Segurança

- Cada arquivo gravado no dispositivo é verificado.
- O aplicativo não consegue escolher por engano o disco interno/sistema.
- Uma interrupção durante a cópia não destrói arquivos fora do plano.
- Nada é gravado na memória interna do console (NAND/KV/MAC).
