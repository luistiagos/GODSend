# Changelog

All notable changes to Xbox 360 Companion are documented here.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Added
- **Preparação guiada e catálogo isolado para Xbox One / Xbox Series X|S em Modo Desenvolvedor (Xenia Canary UWP) (`src/electron-app/renderer/components/HomePage.tsx`, `src/electron-app/renderer/components/XboxOneSeriesUsbPage.tsx`, `src/electron-app/services/xboxOneSeriesUsbService.ts`, `src/electron-app/services/xboxOneSeriesDeviceState.ts`, `src/electron-app/infrastructure/ntfsXboxFormat.ts`, `src/electron-app/infrastructure/ntfsAclVerifier.ts`, `src/electron-app/infrastructure/xboxOneSeriesDiskLayoutPolicy.ts`, `src/electron-app/infrastructure/xeniaPreparationReceipt.ts`, `src/electron-app/infrastructure/catalogConsolePolicy.ts`, `src/electron-app/ipc/xboxOneSeriesHandlers.ts`)**
  - Fluxo guiado com seletor visual de console (`console-choice`) logo após **Preparar Pendrive / HD**, isolando completamente o fluxo **Xbox 360** (FAT32/MBR) do fluxo **Xbox One / Series** (NTFS com ACLs do Modo Desenvolvedor via SIDs numéricos universais `*S-1-15-2-1`, `*S-1-15-2-2`, `*S-1-1-0`, `*S-1-5-32-544`, `*S-1-5-18`, MBR `≤ 2 TiB` / GPT `> 2 TiB` e recuperação de discos USB sem letra / XboxFS).
  - Verificação real pós-preparo via `ntfsAclVerifier.ts` (auditoria de ACLs + arquivo probe sincronizado em `Games/`) antes de gravar os marcadores exclusivos `.xbox-downloader/xenia-devmode-v1.marker` e `.xbox-downloader/preparo-xenia.json`.
  - Proteção cruzada em `preparedDeviceState.ts`, `xboxOneSeriesDeviceState.ts`, `BrowsePage.tsx` (`catalogConsolePolicy.ts`: oculta Original Xbox e FTP Aurora no modo `xbox-one-series`, bloqueia envio para o pendrive do console errado dentro dos fluxos guiados, mantendo o acesso direto em **Catálogo de Jogos** independente) e botão **Corrigir permissões (Xenia)** em `UsbGamesPage.tsx`.
  - Documentação atualizada em `docs/MANUAL-JOGOS-XBOX-COMPANION.md`, `docs/tutorial_usuario_leigo.md`, `docs/PRIMEIROS-PASSOS.md`, `docs/SUPPORT_AGENT_KB.md`, `docs/BASE_CONHECIMENTO_SUPORTE_WHATSAPP.md`, `AGENTS.md`, `docs/agents/llm_functionality_guide.md`, `docs/features.md` e `docs/CAPACIDADE-E-ESPACO.md`.
- **Fluxo inicial em duas opções (*Catálogo de Jogos* e *Preparar Pendrive / HD*) e opção *Pasta no PC* para salvar jogos do catálogo direto em qualquer pasta do computador (`src/electron-app/renderer/components/HomePage.tsx`, `src/electron-app/renderer/components/BrowsePage.tsx`, `src/electron-app/services/preparedUsbDetection.ts`, `src/electron-app/ipc/browseHandlers.ts`, `src/electron-app/preload.ts`, `src/electron-app/infrastructure/browseQueueFeedback.ts`, `src/electron-app/infrastructure/userFriendlyError.ts`)**
  - `HomePage.tsx` / `preparedUsbDetection.ts`: a tela inicial no Modo Simplificado abre em `"welcome-choice"` com explicações detalhadas para usuários leigos escolherem entre ir direto ao **Catálogo de Jogos** (sem precisar de pendrive) ou iniciar **Preparar Pendrive / HD** (que segue o fluxo normal de verificação/preparo/rede).
  - `browseHandlers.ts` / `preload.ts` / `BrowsePage.tsx`: novo canal `browse:choose-folder` abre o diálogo padrão do Windows para escolher uma pasta e enfileira o jogo (ou todos os discos) na fila padrão via `destinationType: "local"` (`destinationKind: "folder"`), sem exigir pendrive conectado; `Pasta no PC` passa a ser o destino inicial quando não há dispositivo USB conectado.
  - `browseQueueFeedback.ts` / `userFriendlyError.ts`: mensagens pós-enfileiramento e traduções de erro adaptadas para o contexto de pasta no computador (`destinationKind: "folder"` / `isFolder`).
  - Testes: novos casos em `preparedUsbDetection.test.cjs`, `browseQueueFeedback.test.cjs`, `browseHandlers.test.cjs`, `browse-queue-dialog-smoke.cjs` e `home-initial-flow-smoke.cjs`.
- **Ordenação padrão por popularidade no catálogo, com jogos sem capa sempre por último e alternância para ordem alfabética (`src/electron-app/infrastructure/browseCatalogSort.ts`, `src/electron-app/services/coverArtService.ts`, `src/electron-app/ipc/browseHandlers.ts`, `src/electron-app/preload.ts`, `src/electron-app/renderer/components/BrowsePage.tsx`)** (2.12.134)
  - `browseCatalogSort.ts`: classifica títulos do catálogo por popularidade (títulos curados Xbox 360 / Original Xbox / XBLA / favoritos PT-BR, franquias populares, quantidade de versões/regiões, pista de capa/TitleID e rebaixamento de addons/itens de avatar), mantendo títulos confirmados sem capa sempre no fim da lista em ambos os modos.
  - `coverArtService.ts` / `browseHandlers.ts` / `preload.ts`: novo canal `browse:get-cover-hints` para identificar sem chamadas de rede capas já em cache no disco/memória, falhas confirmadas na sessão e títulos com TitleID/capa personalizada.
  - `BrowsePage.tsx`: inicia no modo **Mais populares** com seletor no cabeçalho para alternar para **Ordem alfabética** e vice-versa, reagrupando automaticamente títulos sem capa para o final conforme as capas carregam.
  - Testes: `src/electron-app/tests/unit/browseCatalogSort.test.cjs`, `src/electron-app/tests/unit/coverArtService.test.cjs`, `src/electron-app/tests/unit/browseHandlers.test.cjs` e smoke test Electron `src/electron-app/tests/electron/browse-sort-smoke.cjs`.

### Fixed
- **Tela de preparo não oferece mais o CHKDSK "para corrigir a tabela FAT32" num HD em NTFS/exFAT, e não diz "Pronto para uso" ao lado de um formato que o Xbox 360 não lê (2.12.149) (`src/electron-app/renderer/components/BadAvatarUsbPage.tsx`, `src/electron-app/services/preparedDeviceCopy.ts`)**
  - Caso (chamado #473): HD em NTFS marcado pelo Windows como "precisa de reparo" mostrava ao mesmo tempo "Pronto para uso", o aviso de CHKDSK e "Formatar antes", e o cliente não sabia qual escolher.
  - O aviso de reparo (CHKDSK) só aparece em FAT32. Fora dele, o aviso diz o formato atual, que o Xbox 360 só lê FAT32 e que o caminho é "Formatar antes". Se a caixa estiver desabilitada, o aviso manda usar outro pendrive ou HD em FAT32. O aviso não aparece em dispositivo bloqueado nem no HD preparado para Xbox One / Series, que já têm aviso próprio. O rótulo ao lado de NTFS/exFAT passa a ser "Precisa formatar para o Xbox 360".
  - Preparo sem "Formatar antes" (`fixedBadAvatarPreparationService.ts`): o formato é conferido antes da saúde do volume. Um NTFS/exFAT sujo agora recebe "precisa ser formatado", e não mais "Reparar (CHKDSK)" com o botão de reparo.
  - Testes: `preparedDeviceCopy.test.cjs`, `fixedPreparationErasedByFormat.test.cjs` e cenário 5 do E2E `tests/electron/badavatar-prepare-e2e.cjs`.
- **Pasta de armazenamento que sumiu (HD externo ou pendrive desconectado) não aparece mais como `spawn ...\godsend-backend.exe ENOENT` (2.12.148) (`src/electron-app/services/backendClient.ts`, `src/electron-app/infrastructure/fileSystem.ts`, `src/electron-app/ipc/configHandlers.ts`, `src/electron-app/renderer/components/SettingsPage.tsx`)**
  - Caso (chamado #338): com a "Pasta de armazenamento local" numa unidade ausente, o `spawn` do backend falhava por pasta de trabalho inexistente, e a mensagem citava o executável. O suporte culpou antivírus e espaço em disco.
  - Configurações recusa uma pasta onde não dá para gravar (cria, grava e apaga um arquivo de teste) e mostra o motivo abaixo do campo, sem salvar.
  - Ao iniciar, se a pasta não existe, o backend não sobe e a tela diz qual pasta faltou e o que fazer (reconectar a unidade ou "Usar padrão"; se a ausente já é a padrão, escolher outra em "Procurar…"). Trocar a pasta em Configurações liga o backend mesmo quando ele estava parado por causa disso.
  - Falha ao iniciar o backend agora vai para a telemetria (código e se exe/pasta existem, sem caminho na mensagem).
  - Testes: `backendLifecycle.test.cjs`, `fileSystem.test.cjs` e E2E `tests/electron/storage-folder-missing-e2e.cjs` (Electron + backend reais).
- **Envio dos scripts da Aurora pela rede agora diz o motivo da falha, e "Conectado com sucesso" só aparece depois que os scripts chegaram ao console (2.12.147) (`src/electron-app/ipc/xboxFtpHandlers.ts`, `src/electron-app/renderer/components/BrowsePage.tsx`, `src/electron-app/renderer/components/HomePage.tsx`)**
  - Caso: a tela dizia "Conectado ao IP X, mas falhou ao enviar os scripts do Aurora" sem motivo, e o suporte mandou ligar um FTP que já estava ligado. No caminho bom, o sucesso saía assim que o backend aceitava o job, antes do envio.
  - `xbox:ftp-scripts` espera o job de `/ftp/upload-scripts` em `GET /ftp/jobs` terminar (`Ready` ou `Error`, prazo de 60 s) e devolve o motivo traduzido; toda falha vai para a telemetria (sem o IP na mensagem).
  - As telas de busca do Xbox (catálogo e início) mostram esse motivo no lugar da frase fixa.
  - Teste: `src/electron-app/tests/unit/xboxFtpHandlers.test.cjs`.
- **Catálogo não mostra mais capa de PS4 em jogo de Xbox 360 (2.12.147) (`src/electron-app/services/coverArtService.ts`, `src/electron-app/ipc/browseHandlers.ts`)**
  - Caso (chamado #541): FIFA 18 e PES 2018 apareciam com a capa de PS4. A cascata de capas termina na Wikipedia, cuja imagem do artigo é a capa de PS4; a capa era gravada no cache em disco e servida para sempre.
  - `PES 2018` não achava nada no XboxUnity: os candidatos de busca passam a incluir `Pro Evolution Soccer <ano>` (e o inverso), como já se fazia com NFS/COD/GTA; PES 2018 agora acha o TitleID 4A3007D3 e a capa do Xbox 360.
  - FIFA 18 é achado no XboxUnity, mas numa vez em que ele não respondeu a capa da Wikipedia ficou gravada. Capa vinda da Wikipedia agora fica só na memória: na próxima abertura o XboxUnity é tentado de novo.
  - `COVER_CACHE_VERSION` 2 → 3: apaga as capas já salvas no cache dos clientes na próxima abertura.
  - Testes: 2 casos novos em `tests/unit/coverArtService.test.cjs`.
- **Download de item restrito do archive.org não falha mais com "crie uma conta": o app volta a logar sozinho com a conta compartilhada, e o cliente nunca é mandado criar conta (2.12.145) (`src/server/app/ia_auth.go`, `src/server/app/app.go`, `src/server/app/config.go`, `src/server/app/user_error.go`, `src/server/infrastructure/download/ia.go`, `src/electron-app/infrastructure/userFriendlyError.ts`)**
  - Caso (chamado #541, telemetria 16080, 2.12.144): `Sonic Adventure 2 (World) (XBLA)` está em `microsoft_xbox360_digital_part7`, da coleção `loggedin` (os itens do catálogo `digital` e os do HuggingFace são restritos a login). A requisição saiu sem sessão (HTTP 401), HuggingFace não serve `digital` e a Minerva estava sem seeders, então o jogo ficou sem fonte; a tela mostrou só o erro do archive.org e o agente mandou o cliente criar conta, o que não procede. Foram 22 erros 401/403 entre 28/11 e 08/12, em várias versões.
  - Sessão: um login compartilhado que falhava travava os 2 minutos seguintes, e `ApplyArchiveOrgHeaders` seguia sem sessão. Agora, depois de falha, o app espera 5 s e o `RefreshIAAuthSession` tenta o login 2 vezes (a trava de 2 minutos só vale depois de um login bem-sucedido); vários 401 ao mesmo tempo geram um login só (`iaLoginGen`).
  - Cookie/Authorization salvo em Configurações: antes era confiado para sempre, e um cookie vencido deixava o app anônimo sem nunca usar a conta compartilhada. Agora, se der 401/403, é descartado nessa execução e a conta compartilhada assume (o valor salvo não é apagado).
  - Mensagem: `FormatErrorForUser` e `userFriendlyError.ts` trocam "Entre com sua conta gratuita do Internet Archive" por "Não precisa criar conta nem fazer login. Tente novamente em alguns minutos ou escolha outra versão". O erro de telemetria passa a levar `IAAuthDiagnostic()` (cookie/Authorization do usuário, sessão no jar, estado do login compartilhado; sem segredo), para a próxima ocorrência mostrar qual caminho falhou.
  - Testes: `app/ia_auth_refresh_test.go` (5), `app/ia_auth_diag_test.go`, caso novo em `app/user_error_test.go` e em `tests/unit/userFriendlyError.test.cjs`. E2E real no archive.org com o mesmo arquivo restrito (26 MB): com cookie pessoal inválido o código antigo falha com o erro do cliente e o novo baixa o arquivo inteiro.
- **Pendrive volta a ser listado em PC em que o PowerShell passa do prazo já na primeira busca (2.12.144) (`src/electron-app/infrastructure/windowsUsbDeviceService.ts`, `src/electron-app/infrastructure/badAvatarPrepareError.ts`)**
  - O prazo adaptativo só aprende com buscas bem-sucedidas; num app recém-aberto em que a primeira já passava de 12 s, nada era medido e a lista falhava para sempre (chamado #541). Agora, sem nenhuma medida, a nova tentativa pela enumeração nativa espera até 30 s. Se o Windows realmente não responder, a falha leva ~48 s em vez de ~30 s.
  - Quando todas as tentativas estouram, a tela deixa de mandar trocar de porta USB e passa a dizer que o Windows não respondeu à busca, pedindo para retirar o pendrive ou HD e clicar em "Atualizar".
- **Fechar a janela não some mais sem aviso, e minimizar fica na barra de tarefas (2.12.143) (`src/electron-app/app/window.ts`, `src/electron-app/infrastructure/electronTray.ts`)**
  - Antes, minimizar ou clicar no X escondia a janela na bandeja sem nenhuma mensagem, e o cliente leigo achava que o app tinha fechado (chamado #517: 27 reaberturas em 1h, com o mesmo processo vivo). Agora minimizar é o minimizar normal do Windows; o X continua mandando o app para a bandeja (downloads e preparo seguem rodando), mas na primeira vez da sessão o ícone mostra o balão "O Xbox 360 Companion continua aberto" explicando onde ele está e como sair. Menu da bandeja em português ("Abrir"/"Sair"), e "Abrir", o duplo clique e o clique no balão restauram também a janela minimizada.
- **Preparo com "Formatar antes" não falha mais em "O dispositivo mudou desde a seleção" logo depois de formatar, e a falha depois da formatação avisa que o pendrive foi apagado (2.12.140 a 2.12.142) (`src/electron-app/services/fixedBadAvatarPreparationService.ts`, `src/electron-app/infrastructure/windowsUsbDeviceService.ts`, `src/electron-app/infrastructure/deviceSafetyPolicy.ts`, `src/electron-app/infrastructure/badAvatarPrepareError.ts`)**
  - Caso (chamado #517, telemetria 15619, 2.12.134): o pendrive foi formatado e o preparo parou em 20% com "O dispositivo mudou", deixando só `.xbox-downloader` no pendrive. O cliente levou ao console um pendrive vazio com rótulo BADAVATAR achando que estava pronto. `waitForFormattedDevice` aceitava a primeira leitura depois da formatação, com o Windows ainda remontando o volume, e a conferência de 20% leu outro `fingerprint` para o mesmo pendrive. O `mountvol` manda o erro para o stdout, então, quando ele falha, a linha nativa recebe o texto do erro como `volumeGuid`, e esse texto se repete de uma leitura para a outra.
  - Correção (2.12.140/141): `waitForFormattedDevice` só devolve o dispositivo quando duas leituras seguidas dão o mesmo `fingerprint` e, se o pendrive tinha GUID de volume antes da formatação (`isMountManagerVolumeGuid`), só quando o GUID voltou. Uma leitura que falha no meio não zera a contagem, um pendrive que só volta na última tentativa ganha a leitura que o confirma, o timeout continua virando a mensagem de "computador lento", e a enumeração passa `targetRoot`. `requireSafeWindowsUsbTarget` loga o que viu quando recusa (`describeVolumeIdentity`: início do `fingerprint`, tipo do GUID, tamanho, origem — sem rótulo nem GUID cru, porque o log vai para a telemetria).
  - Correção (2.12.142): a mesma falha passageira do `mountvol` na conferência de 20%, no revalidador da cópia e na prévia já não derruba o preparo. `requireSafeWindowsUsbTarget` relê a unidade até 2× (1 s de pausa) quando a linha vem sem GUID e não casa, e aceitar continua exigindo o `fingerprint` exato. E um erro lançado depois de a formatação terminar sai marcado (`markErasedByFormat`): a tela começa com "A formatação já apagou o seu pendrive ou HD (X:), mas o preparo parou antes de terminar: ele ainda não está pronto para o Xbox 360." e segue com a orientação de sempre.
  - Testes: `tests/unit/waitForFormattedDevice.test.cjs` (7), `tests/unit/usbRevalidationMountvolReread.test.cjs` (4), `tests/unit/fixedPreparationErasedByFormat.test.cjs` (2) e 1 caso em `tests/unit/badAvatarHandlers.test.cjs`.
- **A Fila de tarefas deixa de mostrar "Um arquivo ou o dispositivo deixou de responder... Confira a conexão USB" para recusas que não têm nada a ver com USB (`src/electron-app/infrastructure/userFriendlyError.ts`) (2.12.139)**
  - Caso (chamado #473, telemetria 15109/15137, e de novo em 2026-12-04 na máquina do dono): `release incompleta: ... que nao veio no arquivo baixado` virava o texto de USB, porque o tradutor da Fila procurava `EIO` sem fronteira de palavra e casava com o "v**eio**". Cliente e suporte trocaram de porta, reformataram o HD e culparam o dispositivo.
  - Correção: `\b` nos códigos `ENOENT|ENODEV|ENXIO|EIO`, em `7z|rar` (casava com "prepa**rar**") e em `stall` (casava com "in**stall**"). Frases que o backend já traduziu com "veio", "cheio" ou "preparar" agora chegam intactas.
  - Testes: `tests/unit/userFriendlyError.test.cjs` (a mensagem do 15109 e três frases de `app/user_error.go` passam intactas; `EIO:`, `ENOENT:`, `rar` e `7z` continuam traduzidos). Tirar o `\b` do `EIO` reprova o teste.
- **XEX com `default.xex` na raiz do arquivo e o disco de instalação em `Content/` ao lado deixa de ser recusado como `release incompleta`, e o `Content/` não é mais gravado de novo dentro da pasta do jogo (`src/server/utils/companion_disc.go`, `src/server/infrastructure/helpers/multi_disc.go`, `src/server/infrastructure/ftp/client.go`, `src/server/services/pipeline/companion_content.go`, `src/server/services/pipeline/huggingface.go`, `src/server/services/pipeline/local_resilient.go`, `src/server/services/pipeline/local_install.go`, `src/server/services/pipeline/pipeline.go`, `src/server/utils/iso2god.go`)**
  - Caso (chamado #473, 2.12.134, telemetria 15109/15137): `Grand Theft Auto V + MOD Definitive Edition 1.5.1` traz os 4 PIRS do Disco 1 com os nomes certos em `Content/0000000000000000/545408A7/00000002/`, mas `FindCompanionContentPayloads` pulava a árvore inteira quando o jogo era a raiz. Todo cliente sem os PIRS no destino perdia ~16 GB de download e recebia a recusa.
  - Correção: `utils.NonGameFolders()` vira a fonte única do que não é copiado com o jogo (disco aninhado + `Content/` ao lado do `default.xex`); `FindCompanionContentPayloads` desce até esse `Content/`; as quatro funções de cópia (`buildLocalCopyManifest`, `TransferXEX` com seus dois percursos, `CreateZipFromDir` e `findFileExceedingFAT32Limit`) usam a mesma função. No dispositivo local, `installCompanionDiscContent()` confere o espaço de payloads + jogo + discos irmãos antes do primeiro payload (`ensureLocalTreesFit()`), contando uma vez só o arquivo que duas cópias do mesmo payload (ex.: `hdd1`) gravariam no mesmo destino. Vale só no caminho XEX: GOD, content e ISO-content passam `folderName` vazio, a soma leva só os payloads, e um GOD com disco de instalação ao lado ainda pode deixar o payload no destino sem o jogo (como antes desta correção).
  - Efeito: todo pacote com TitleID real no `Content/` ao lado do `default.xex` vai para `Content/0000000000000000/<TitleID>/`, a mesma regra do layout de discos lado a lado. Na Definitive isso inclui 12 DLC, 27 itens de avatar, a TU 9 (`000B0000`) e um save de terceiro (`00000001/SGTA50001`) no perfil zero; antes, fora de `mandatoryInstallDiscs`, iam para `Games/<jogo>/Content/`, onde o console não lê.
  - Testes: `root_content_test.go`, `root_content_manifest_test.go`, `companion_disc_test.go` (payload achado, cópia e zip sem `Content/`, XEX comum inalterado, pasta sem `default.xex` intocada, recusa antes de gravar quando payload + jogo não cabem).
  - ISO extraída para XEX: o mesmo `content/` ao lado do `default.xex` também sai da cópia do jogo quando o disco vem de uma ISO (padrão `xex` de `LookupInstallType` em `ProcessLocalISO`, disco que a tabela chama de `xex`), mas a busca de payload só percorria o arquivo extraído, e a pasta do disco (`<jogo>_xex`) fica ao lado dele, não dentro; `ProcessLocalISO` nem procurava payload. Com a correção acima esse `content/` não ia para lugar nenhum, e o job terminava `Ready`. Agora `installCompanionDiscContent()` procura também na pasta do jogo quando ela está fora do extraído (cobre IA, HF, Minerva e o genérico), e o ramo XEX de `ProcessLocalISO` passa por ela. Pasta sem `default.xex` (GOD, pacote) continua sem payload. Testes: `iso_root_content_test.go` (ponta a ponta de `ProcessLocalISO` e a busca fora do extraído; os dois reprovam com a condição nova desligada).
- **Disco que só a tabela de compatibilidade chama de instalação e não traz a árvore `content/` passa a falhar logo, dizendo o que a raiz da ISO tem, em vez de "download falhou em todas as fontes ... `no content/ dir in ISO`" depois da extração (`src/server/services/pipeline/disc_layout.go`, `src/server/utils/iso2god.go`)**
  - `resolveISOInstallType` decidia `content` pela tabela (`DiscCompat`: Disco 1 de GTA V, Alien Isolation, MGSV...) mesmo quando `ProbeISOInstallLayout` não achava a árvore, e a falha só vinha na extração, sem pista do conteúdo do disco (erros 10005/10008/10033 do GTA V, 11420/12520 do MGSV Disco 2).
  - Correção: quando o `content` veio só da tabela, `utils.ProbeISOContentSource` confere a árvore com a **mesma** navegação da extração (`locateXDVDFSContentDir`, agora fonte única de `ExtractXDVDFSContentToDir`) e com o TitleID que `processContentInstallFromISO` usará; sem árvore, o job falha com TitleID, disco e a raiz da ISO (pastas com `/`, arquivos com tamanho). A checagem nunca recusa o que a extração aceitaria (pasta de tipo fora de `00000002`/`FFFFFFFF` continua instalando).
  - Não muda o tipo resolvido: o MGSV Disco 2 continua falhando (agora com a raiz no erro, que é a medição que falta no bug dele); cair para GOD foi descartado porque um Disco 1 de GTA V sem `content/` também tem `default.xex` e viraria o instalador entregue como jogo.
  - Testes: `utils/iso_content_source_test.go` (raiz listada; árvore `00000001` aceita pela checagem e pela extração) e `services/pipeline/disc_layout_test.go` (GTA V Disco 1 sem `content/` falha com a raiz; com árvore que a extração aceita continua `content`).
- **BadAvatar/RGH USB: o modal do Windows *"Formate o disco na unidade X:"* deixa de ficar aberto depois do preparo acima de 32 GB, onde um clique em "Formatar disco" reformatava o pendrive pronto em exFAT/NTFS (`src/electron-app/infrastructure/fat32Format.ts`, `src/electron-app/tests/unit/fat32FormatGuard.test.cjs`, `src/electron-app/scripts/vhd-format-test/`)** (2.12.138)
  - Caso (chamado #464, pendrive de 117 GB, 2.12.134): o modal apareceu nos 2 preparos com formatação e continuou aberto 1h18 depois do "Pronto". Um clique trocou o FAT32 por exFAT. No segundo preparo, a formatação NTFS do Windows correu junto com a cópia da Aurora (telemetria 15067, `lstat ... ES-ES.xzp`), e o app disse que o pendrive "desconectou". A partição crua que o `fat32format` exige (2.12.88) é o gatilho, e a "ressalva assumida" de que o modal era ruído não vale.
  - Correção: no ramo > 32 GB o script elevado suspende o serviço `ShellHWDetection` antes da partição crua e o religa no `finally`, também quando a formatação falha (adota sobra de execução morta, como a liberação do Defender). Como parar o serviço não basta em todo Windows, `Close-FormatPrompt` fecha o modal depois de cada tentativa do `fat32format` e no fim: acha o diálogo pelo texto do próprio shell32 (ids 4097/4126, em qualquer idioma) e manda Cancelar. O status "Formatando para FAT32…" diz para clicar em Cancelar se o Windows pedir para formatar.
  - Testes: `fat32FormatGuard.test.cjs` (ordem suspensão → partição crua → religar no `finally`, adoção da sobra, fechamento após cada tentativa e um teste que fecha uma `MessageBox` real de outro processo pelo texto do modal, sem tocar na de outra letra). A bateria VHD (`run-elevated.ps1` + `generate.cjs --verify`) passa a exigir `ShellHWDetection` em `Running` depois de cada cenário e a linha de suspensão em S4/S5; roda elevada.
- **Caixas de confirmação passam a exibir o título `XboxCompanion` em vez de `xbox-360-companion-electron` (`src/electron-app/app/bootstrap.ts`, `src/electron-app/infrastructure/confirmDialogOptions.ts`, `src/electron-app/preload.ts`, `src/electron-app/renderer/lib/confirmDialog.ts`, `src/electron-app/renderer/components/BadAvatarUsbPage.tsx`, `src/electron-app/renderer/components/XboxOneSeriesUsbPage.tsx`, `src/electron-app/renderer/components/SettingsPage.tsx`)**
  - Substituídas as chamadas diretas a `window.confirm()` (que exibiam o nome do pacote `xbox-360-companion-electron` na barra de título nativa do Chromium) pelo canal IPC `ui:confirm` usando `dialog.showMessageBox` com `title: "XboxCompanion"` (preservando compatibilidade com stubs `window.confirm` em testes E2E).
- **BadAvatar/RGH USB: prevenção do erro `E 71` no Xbox 360 isolando automaticamente `default.xex` e `$SystemUpdate`/`$$ystemUpdate` soltos na raiz durante o preparo e documentando o troubleshooting na base de suporte (`src/electron-app/infrastructure/rootBootConflicts.ts`, `src/electron-app/services/fixedBadAvatarPreparationService.ts`, `src/electron-app/services/preparedDeviceState.ts`, `src/electron-app/infrastructure/badAvatarPrepareError.ts`, `docs/BASE_CONHECIMENTO_SUPORTE_WHATSAPP.md`, `docs/SUPPORT_AGENT_KB.md`)**
  - Motivação: ao preparar um pendrive **sem marcar "Formatar antes"** (padrão da tela), arquivos residuais na raiz como `default.xex` (de pacotes antigos/terceiros) ou pastas `$SystemUpdate`/`$$ystemUpdate` (de tentativas anteriores da atualização 17559) permaneciam na raiz do USB e podiam disparar o erro de boot **`E 71`** (`1013`) no console; além disso, `detectPreparedDeviceState` ainda podia classificar o pendrive como pronto e oferecer pular a preparação.
  - Correção: `rootBootConflicts.ts` (`quarantineConflictingRootBootEntries`) move atomicamente essas entradas da raiz para `.xbox-downloader/quarantine/root-boot-conflicts-<id>/` (com revalidação do dispositivo, recusa de symlinks/junctions e falha explícita traduzida em `badAvatarPrepareError.ts` caso não possam ser movidas), preservando jogos e subpastas legítimas (`Aurora/default.xex`, `BadUpdatePayload/default.xex`, `games/*/default.xex`); `preparedDeviceState.ts` rebaixa o estado para `jogos-apenas` quando esses conflitos existem na raiz; adicionada a entrada FAQ ❓ 9 sobre **Erro E 71** nas bases de conhecimento de suporte.
  - Testes: `src/electron-app/tests/unit/rootBootConflicts.test.cjs` e novos casos em `preparedDeviceState.test.cjs` e `badAvatarPrepareError.test.cjs`.
- **Internet Archive: coleção que só a descoberta trouxe e veio vazia deixa de contar como falha, de refazer o rebuild do Xbox 360 a cada 6 h e de mandar "Coleção IA sumiu" à telemetria; `*.attempt.json` fica fora do instalador (`src/server/services/cache/ia.go`, `src/server/models/types.go`, `src/electron-app/package.json`, `.gitignore`)** (2.12.137)
  - Caso: na 2.12.136, `microsoft_xbox360_r_part1` aparece no `advancedsearch`, mas o único `.zip` dela foi apagado (está em `history/`). O rebuild gravava `cache/xbox360.attempt.json` com ela em `failed`, reportava `Coleção IA sumiu` e, passadas as 6 h, `LoadCacheFromDisk` pedia o rebuild completo de novo. A letra R nunca deixou de baixar: vem de `microsoft_xbox360_r`.
  - Correção: `Build` pula, sem falha e sem telemetria, a coleção vazia que **não** está em `app.IACollections`. Ela continua na lista gravada (`collections`), para a descoberta seguinte ver a mesma lista, e vai também em `empty_collections`, que `LoadCacheFromDisk` trata como coberta. Coleção **configurada** vazia continua como antes: falha, registro de tentativa e alerta. O filtro do `extraResources` de `cache` passa a excluir `*.attempt.json`, e o `.gitignore` também.
  - Efeito na primeira abertura: um cache gravado pela 2.12.136 com a `_part1` vazia ainda pede um rebuild (não tem `empty_collections`); o rebuild seguinte já grava o campo e o ciclo para.
  - Testes: `src/server/services/cache/ia_discovery_test.go` (`TestIABuildSkipsEmptyDiscoveredCollectionWithoutFailure`, `TestIABuildConfiguredEmptyCollectionStillFails`, `TestLoadCacheFromDiskIgnoresEmptyMarkOnConfiguredCollection`).
  - Bug: [docs/bugs/retest/cache-ia-colecao-descoberta-vazia-conta-como-falha-e-refaz-rebuild-a-cada-6h_2026-11-25T10-35.md](docs/bugs/retest/cache-ia-colecao-descoberta-vazia-conta-como-falha-e-refaz-rebuild-a-cada-6h_2026-11-25T10-35.md).
- **Internet Archive: a lista de coleções do Original Xbox e do Xbox 360 é descoberta no archive.org, o rebuild do cache deixa de ser tudo-ou-nada e uma coleção fora do ar não refaz o rebuild a cada abertura (`src/server/services/cache/ia.go`, `src/server/services/cache/ia_discovery.go`, `src/server/main.go`, `src/server/app/app.go`, `src/server/models/types.go`, `src/server/interfaces/http/handlers.go`)** (2.12.136)
  - Caso: na divisão de `microsoft_xbox_{c,d,m,n,o,s,t}` em `_part1`/`_part2` (2.12.132), todos os títulos dessas letras falharam até sair versão nova, e o cache do Original Xbox nunca mais se reconstruiu. Em 2026-11-25 o IA já tinha `microsoft_xbox360_r_part1` ao lado de `microsoft_xbox360_r`.
  - Causa: `IACollections` é uma lista compilada no binário. `Build` não publicava nada se uma coleção em 34 falhasse. Com o cache incompleto, `LoadCacheFromDisk` pedia rebuild, o rebuild falhava pela mesma coleção, e isso se repetia em toda abertura.
  - Correção: para `xbox` e `xbox360`, `Build` consulta `advancedsearch.php` e usa, letra a letra, as coleções encontradas (`<prefixo><letra>[_partN]`, `numberssymbols`; `devkit_hdds`, `digital`, `title-updates` e `TRAD_BR` ficam de fora). Letra que a busca não devolve usa a config, e busca com erro usa a última lista conhecida. A lista vai gravada no cache (`collections`). Com o cache carregado, uma busca por abertura reconstrói se o IA mudou a lista. O rebuild publica as coleções que responderam. Coleção com erro de rede mantém as entradas antigas, e coleção sumida (404, `{}`, sem arquivos) perde as suas. Título repetido durante a divisão de uma letra entra uma vez, apontando para a `_partN`. Um rebuild incompleto grava `cache/<plataforma>.attempt.json`, e a abertura não repete o rebuild sobre a mesma lista por 6 h.
  - Testes: `src/server/services/cache/ia_discovery_test.go`, `src/server/services/cache/refresh_safety_test.go` (o teste que fixava o tudo-ou-nada foi trocado pela garantia nova: entrada antiga da coleção que falhou não some).
  - Bug: [docs/bugs/retest/cache-ia-lista-fixa-de-colecoes-quebra-quando-o-archive-renomeia-e-rebuild-e-tudo-ou-nada_2026-11-24T21-07.md](docs/bugs/retest/cache-ia-lista-fixa-de-colecoes-quebra-quando-o-archive-renomeia-e-rebuild-e-tudo-ou-nada_2026-11-24T21-07.md).
- **Telemetria: coleção do Internet Archive que some passa a gerar um erro próprio, e o "não encontrado" por título diz qual coleção está fora do ar (`src/server/services/cache/ia.go`)** (2.12.135)
  - Caso: erros de telemetria 14566, 14764 e 14765. As 7 coleções do Original Xbox que o IA dividiu em `_part1`/`_part2` só apareceram como `not found in Internet Archive: <título>`, um erro por título e igual aos "não existe no IA" legítimos. O P1 da 2.12.132 levou de 2026-11-22 a 2026-11-24 para ser notado.
  - Causa: nada em `services/cache` chamava `telemetry.Report`. O `archive.org/metadata/<id>` de item inexistente responde 200 `{}`, e `DoIAMetaFetch` tratava isso como sucesso sem arquivos. `LiveSearchIA` pulava coleção com erro ou vazia, e `FindEntry` trocava qualquer erro por `not found`.
  - Correção: `DoIAMetaFetch` marca 404 e `{}` com `errIACollectionGone`, e `FetchIACollectionEntries` não repete esse erro. `Build` reporta `Coleção IA sumiu: <id> (<plataforma>): <motivo>` (componente `cache`), uma vez por coleção e sessão. Timeout e 5xx não são reportados. Quando todas as coleções candidatas estão mortas, `LiveSearchIA` devolve `coleção IA indisponível: <ids>` e `FindEntry` mantém o prefixo, ficando `not found in Internet Archive: <título> (coleção IA indisponível: <ids>)`. A mensagem ao usuário não muda.
  - Testes: `src/server/services/cache/ia_gone_test.go`.
  - Bug: [docs/bugs/retest/telemetria-colecao-ia-que-some-nao-gera-alerta-proprio-so-erros-por-titulo_2026-11-24T21-07.md](docs/bugs/retest/telemetria-colecao-ia-que-some-nao-gera-alerta-proprio-so-erros-por-titulo_2026-11-24T21-07.md).
- **BadAvatar: eliminação de caches de console doador (`ContentCache.pkg` + 155 MiB), detecção de superfloppy/FAT32 CHS, releitura física sem cache (`FILE_FLAG_NO_BUFFERING`) com limpeza de atributos DOS, endurecimento de estado e ejeção segura na tela de preparo (`src/electron-app/infrastructure/foreignConsoleState.ts`, `src/electron-app/infrastructure/fat32Format.ts`, `src/electron-app/infrastructure/xboxDiskLayoutPolicy.ts`, `src/electron-app/infrastructure/windowsUsbDeviceService.ts`, `src/electron-app/infrastructure/simulatedTransactionalWriter.ts`, `src/electron-app/infrastructure/physicalFlashVerifier.ts`, `src/electron-app/services/fixedBadAvatarPreparationService.ts`, `src/electron-app/services/preparedDeviceState.ts`, `src/electron-app/renderer/components/BadAvatarUsbPage.tsx`)** (2.12.133)
  - Caso: chamados `#66`, `#426`, `#434`, `#437` e relatos de clientes em versões `>= 2.12.130` — pendrive preparado em modo **Xbox Bloqueado ou LT** é montado pelo console 17559 com avatares coloridos (*Dispositivo USB — X GB livres*), mas aparece com `0 KB` em todas as categorias de Armazenamento e o perfil `ABadAvatar` não aparece na tela de perfis.
  - Causas encontradas no código:
    1. **Contaminação de cache XAM do console doador (~155 MiB):** o pacote `badavatar-1.3` (e `1.1`) copiava `Content/0000000000000000/FFFE07DF/00040000/ContentCache.pkg` (pacote `CON ` assinado contendo `CDIs.bin` do console/dispositivo doador com índices antigos de `E0002FF78DFBDE7B`), `asset_refresh_cookie` (Editor de Avatar do doador), `MicArrayCalibrate.mec`, `XlfsUploadCache.dat` (150 MiB), `JanusDatastore.dat`, save `CONTENTFILE` do Netflix e `BadUpdatePayload/OriginalMACAddress.bin` — contaminando o cache de conteúdo/avatar do console destino e provocando ~155 MiB extras de gravação em flash.
    2. **Ponto cego para pendrives superfloppy (`Offset == 0`) e FAT32 CHS (`MbrType 11`) em volumes `> 8 GB`:** nem `xboxDiskLayoutPolicy.ts` nem `fat32Format.ts` verificavam `Partition.Offset` (onde o `fat32format.exe` pula `IOCTL_DISK_SET_PARTITION_INFO` quando `HiddenSectors == 0`) nem rejeitavam `MbrType = 11` (`0x0B` CHS) em volumes acima de 8 GB.
    3. **Ilusão do Page Cache do Windows na verificação pós-gravação e `sync()` fora de ordem:** `simulatedTransactionalWriter.ts::copyAndVerify` rodava `fileMatches()` **antes** de `handle.sync()`, e nenhuma releitura sem cache (`FILE_FLAG_NO_BUFFERING`) ocorria após concluir os ~570+ MiB — permitindo que pendrives com capacidade falsificada (wrap-around) ou falha física passassem lendo da RAM enquanto `ABadAvatar` chegava corrompido na flash; além disso `preparationReceipt.ts` e `restoreUsbUserProfilesAndSaves` não chamavam `sync()`.
    4. **Atributos DOS (`+H/+S/+R`) residuais e brechas na detecção de estado:** preparar sem formatar preservava atributos `Hidden`/`System`/`ReadOnly` pré-existentes em `Content/`; `hasLegacyXbox360Container` engolia erros de leitura dentro de `Xbox360/` como `false`; `detectPreparedDeviceState` não checava `ContentType == 0x00010000` (Perfil STFS) nem exigia `BadUpdatePayload/default.xex` antes de oferecer "pular a preparação".
    5. **Falta de ejeção segura e guia de diagnóstico na tela de conclusão:** `BadAvatarUsbPage.tsx` concluía sem oferecer botão de ejeção segura (`toolsDriveEject`) nem instruções claras sobre porta USB frontal, desligar Login Automático, troca de porta/reinício ou teste de capacidade falsa.
  - Correção:
    1. `foreignConsoleState.ts` exclui (e põe em quarentena em pendrives antigos) os 7 arquivos de estado do console doador (33 exclusões no manifesto `badavatar-1.3`, reduzindo ~155 MiB de gravações);
    2. `windowsUsbDeviceService.ts`, `xboxDiskLayoutPolicy.ts` (`SUPERFLOPPY`) e `fat32Format.ts` (`Get-XboxLayoutProblem` + `Get-Fat32MbrTypeProblem`) detectam `Offset <= 0` e `MbrType 11` em volumes `> 8 GB`, forçando recriação de tabela MBR limpa com `MbrType 12` (`0x0C` FAT32 LBA);
    3. `simulatedTransactionalWriter.ts` chama `handle.sync()` antes de `fileMatches()` e corrige a transição `planned -> staging -> committing -> completed` ao adotar um diário `completed` de um plano anterior cuja lista de arquivos encolheu (antes lançava `Transição de transação inválida: staging -> completed.` ao repreparar sem formatar); `preparationReceipt.ts` e `usbUserContentBackup.ts` sincronizam antes de fechar/renomear; novo `physicalFlashVerifier.ts` (chamado no fim de `prepareFixedBadAvatarDevice`) limpa atributos DOS `Hidden|System|ReadOnly` em toda a árvore crítica e relê perfil `ABadAvatar`, `BadUpdatePayload/*`, `launch.ini` e `Aurora/default.xex` com `CreateFileW(FILE_FLAG_NO_BUFFERING)` sem `Add-Type`/`csc.exe`, falhando o preparo com mensagem amigável (`badAvatarPrepareError.ts`, que também deixa de expor erros internos de transição de transação na UI) se qualquer byte divergir na mídia física;
    4. `preparedDeviceState.ts` valida `ContentType === 0x00010000`, trata erro de leitura dentro de `Xbox360/` de forma conservadora e suporta `requirePayloadDir: true` (passado por `badAvatarUsbService.ts`) exigindo `BadUpdatePayload/default.xex`;
    5. `BadAvatarUsbPage.tsx` passa a exibir o botão **"Ejetar pendrive com segurança"** na tela de conclusão e o guia recolhível **"O perfil ABadAvatar não apareceu no Xbox 360? Veja o que conferir"**.
  - Testes: `physicalFlashVerifier.test.cjs` (novo — testa `FILE_FLAG_NO_BUFFERING` real no Windows, limpeza de `+H/+S/+R`, detecção de corrupção de 1 byte/truncamento/ausência), `foreignConsoleState.test.cjs` (tripwire 33 + 7 arquivos doadores), `fat32FormatGuard.test.cjs` (superfloppy `Offset=0` e CHS `MbrType=11` `> 8 GB` no PowerShell real), `xboxDiskLayoutPolicy.test.cjs`, `preparedDeviceState.test.cjs` e `badAvatarPrepareError.test.cjs`.
  - Bug: [docs/bugs/open/badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20.md](docs/bugs/open/badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20.md).
- **Original Xbox: coleções do Internet Archive das letras C, D, M, N, O, S e T viraram `_part1`/`_part2` e o app ainda buscava os nomes antigos (`src/server/app/config.go`, `src/server/services/cache/ia.go`)** (2.12.132)
  - Caso: chamado `#437` e erros de telemetria 14764, 14765 e 14566 (`Crash Nitro Kart (USA)`, `Crash Tag Team Racing (USA)`, `Crash Bandicoot - The Wrath of Cortex (USA)`): *"Não foi possível baixar o jogo pela internet agora"*, com `IA search failed: not found in Internet Archive`.
  - Causa: o IA dividiu `microsoft_xbox_{c,d,m,n,o,s,t}` em `_part1`/`_part2` (as antigas respondem `{}`/404). `IACollections["xbox"]` ainda listava as 7 antigas, então `LiveSearchIA` só procurava na coleção morta. Além disso, `LoadCacheFromDisk` aceitava qualquer cache em disco e a inicialização nunca o reconstruía. O `cache/xbox.json` empacotado (2026-04-03) não tem nenhuma entrada dessas letras.
  - Correção:
    1. `IACollections["xbox"]` passa a listar as 14 coleções `_part1`/`_part2` (as 34 coleções do Original Xbox respondem com arquivos).
    2. `LoadCacheFromDisk` descarta entradas de coleções que saíram da config (URL 404). Se descartou alguma, ou se alguma coleção configurada não tem entrada no cache, carrega o restante e devolve `false`, e `main.go` dispara o `Build`. Quem já instalou passa a ter o catálogo completo do Original Xbox depois do primeiro rebuild bem-sucedido.
  - Testes: `src/server/services/cache/ia_collections_test.go` (cache com coleção aposentada, cache sem coleção configurada, cache completo) e o teste de rede opt-in `TestRemoteIACollectionsExist` (`GODSEND_REMOTE_CATALOG_AUDIT=1`), que confere se toda coleção de `IACollections` ainda existe.
  - Bug: [docs/bugs/retest/pipeline-original-xbox-colecoes-ia-c-d-m-n-o-s-t-divididas-em-part1-part2-e-o-app-ainda-busca-o-nome-antigo_2026-11-24T21-30.md](docs/bugs/retest/pipeline-original-xbox-colecoes-ia-c-d-m-n-o-s-t-divididas-em-part1-part2-e-o-app-ainda-busca-o-nome-antigo_2026-11-24T21-30.md).
- **Watchdog de estagnação (`0 B/s`), parser sem `ETA:`, resolução de entidades HTML e diagnóstico claro de ausência de seeders no downloader Minerva (`src/server/infrastructure/torrent/torrent.go`, `src/server/services/pipeline/fallback.go`, `src/server/app/user_error.go`)** (2.12.131)
  - Caso: chamado `#225` (`Midnight Club 3 - DUB Edition (USA)`, `Need for Speed - Underground 2 (USA)`) e novo relato de cliente (`Tony Hawk's Pro Skater 4 (Europe)` e outros títulos `Tony Hawk` exclusivos de `cache/minerva_xbox.json`) presos por mais de 30 minutos em `Torrenting (Minerva): starting...`.
  - Causa: (1) `summaryRe` exigia `ETA:` na linha do `aria2c`, ignorando resumos reais em `0 B/s` (`[#bef21c 0B/6.3GiB(0%) CN:50 SD:0 DL:0B]`): o status na fila nunca saía de `starting...` e `lowSpeedStart` nunca iniciava; (2) `DownloadViaTorrent` não tinha watchdog independente de `DownloadStallTimeout` nem verificava cancelamento enquanto o `aria2c` estivesse silencioso, travando a fila e `gameProcessingMu`; (3) `fallback.go` incluía `ErrDownloadStalled` em `slowProviders`, reiniciando um torrent morto em `0 B/s` com `SetSpeedCheckBypass(true)` sem utilidade; (4) o pós-download e a checagem de cache local comparavam o arquivo contra `entry.FileName` cru (`Tony Hawk&#39;s ...`) em vez do nome decodificado/casado no `.torrent`.
  - Correção:
    1. `parseAria2cSummary` e `formatAria2cStatus` tratam `ETA:` como opcional, capturam `CN:`/`SD:`/`DL:` e publicam na fila o andamento real (`peers`, `seeders`, `0B/s`) com deduplicação de repetições;
    2. `DownloadViaTorrent` usa `exec.CommandContext` com watchdog periódico independente que checa cancelamento e dispara `app.ErrDownloadStalled` (enriquecido com `peers`/`seeders`) após `app.DownloadStallTimeout` sem bytes recebidos, só desarmando ao atingir `100%`; `fallback.go` mantém o retry `SetSpeedCheckBypass(true)` restrito a `ErrDownloadTooSlow`, e `user_error.go` explica claramente ao usuário quando o Minerva está sem seeders ativos;
    3. Pós-download e reuso de cache passam a usar o basename casado no `.torrent` (`matchedTorrentBase` / `torrentBasenameMatches`, ignorando `.aria2`).
  - Testes: `src/server/infrastructure/torrent/torrent_test.go`, `src/server/services/pipeline/fallback_test.go`, `src/server/app/user_error_test.go` e `go test -count=1 ./...` em `src/server`.
  - Bug: [docs/bugs/retest/torrent-minerva-trava-em-starting-quando-aria2c-sem-eta_2026-11-17T22-26.md](docs/bugs/retest/torrent-minerva-trava-em-starting-quando-aria2c-sem-eta_2026-11-17T22-26.md).
- **Profundidades de varredura exatas (`\games` = 3, `\Content\0000000000000000` = 2) e autorreparo de `ScanAutoStart` no hook da Aurora (`src/electron-app/infrastructure/readyToPlayConfiguration.ts`)** (2.12.131)
  - Caso: chamado `#398` — após gravar novos jogos em `\games`, o cliente não via os títulos novos na Aurora, via `AutoScan` (`Análise automática`) desmarcado e enfrentava a fila do scanner presa em *"Procurando conteúdo"* / *"A fila do escaneamento está atualmente ocupada"*.
  - Causa (provada na desmontagem de `Aurora/default.xex` 0.7b Rev1655):
    1. `ScanAutoStart` (`ManagePathGroup\AutoscanEnabledCheck`, padrão `"1"` em `0x823b7df8`; distinto de `TUScanAutoStart`, que compartilha o rótulo `"Análise automática"` e nasce em `"0"` em `0x823b8088`) controla o `ContentManager::StartScan()` automático 3 s após `LOADCOMPLETE` (`LoadingEngine`, `0x8237fc94`). Se desmarcado (`"0"`), novos jogos deixam de ser escaneados no boot, e `XboxCompanionReady.lua` nunca o restaurava;
    2. `READY_TO_PLAY_PATHS` cadastrava `\games` com `depth = 6` e `\Content\0000000000000000` com `depth = 5`. No scanner recursivo (`0x82321820`), `depth = 5` em `\Content\0000000000000000` entra nas subpastas `<MediaID>.data\` (nível 3) e abre/analisa todos os chunks `Data00xx` de cada jogo GOD no USB 2.0 a cada boot; e `depth = 6` em `\games` faz qualquer pasta sem `default.xex` na raiz (ex.: pacote quebrado ou cópia interrompida antes de `orderEntryPointsLast`) descer 6 níveis abrindo todos os assets, mantendo `904(ContentManager) = 1` (*"Procurando conteúdo"* / *"A fila do escaneamento está atualmente ocupada"*).
  - Correção:
    1. `READY_TO_PLAY_CONFIGURATION_VERSION` sobe para `"7"`;
    2. `READY_TO_PLAY_PATHS` reduz as profundidades para `\games` = `3` (cobre XEX em nível 1, multidisco em 2 e `Street Fighter II' HF` em `584107F4\000D0000\` em 3) e `\Content\0000000000000000` = `2` (varre todos os arquivos em `<TitleID>\00007000`/`000D0000` e para antes de `.data\`), com atualização automática em bancos antigos via `UPDATE scanpaths SET depth=`;
    3. `ensureAutoScanEnabled()` restaura `ScanAutoStart` de `'0'` para `'1'` via `UPDATE SystemSettings SET Value = '1' WHERE Name = 'ScanAutoStart';` (preservando `Id` e emitindo motivo próprio de log) com reinício único protegido por `RESTART_GUARD_PATH`, sem tocar bancos virgens nem `TUScanAutoStart`.
  - Testes: `src/electron-app/tests/unit/readyToPlayConfiguration.test.cjs` (profundidades 3/2, migração de 6/5, reparo de `ScanAutoStart = '0'` sem laço, preservação de banco virgem, tolerância a falhas de `Sql` e validação de sintaxe Lua 5.1 com `luaparse`).
  - Bug: [docs/bugs/retest/aurora-jogos-novos-nao-aparecem-autoscan-desmarcado-e-fila-trava_2026-11-20T02-25.md](docs/bugs/retest/aurora-jogos-novos-nao-aparecem-autoscan-desmarcado-e-fila-trava_2026-11-20T02-25.md).
- **Confirmação clara após enfileirar jogo no catálogo, sem `"Status: triggered"` nem botão `"Concluído"` (`src/electron-app/infrastructure/browseQueueFeedback.ts`, `src/electron-app/renderer/components/BrowsePage.tsx`, `src/electron-app/renderer/App.tsx`)** (2.12.131)
  - Caso: chamado `#286` — após clicar em **Adicionar à fila**, o modal exibia `"Na fila! Status: triggered"` e o botão **"Concluído"**, induzindo o usuário a achar que a gravação já havia terminado e a desconectar o pendrive antes do download concluir.
  - Causa: `QueueDialog` em `BrowsePage.tsx` interpolava diretamente `result.status` (`"triggered"`) e rotulava o botão de fechamento como **"Concluído"**.
  - Correção: extraído `buildQueueSuccessFeedback` em `browseQueueFeedback.ts` e atualizado `QueueDialog` para exibir `"Adicionado à fila!"` (ou `"Todos os N discos foram adicionados à fila!"`), orientar o usuário a acompanhar na aba **Fila** até aparecer **"Pronto"** (com alerta explícito para não desconectar o pendrive antes disso nos envios USB), trocar o botão de fechamento para **"Entendi"** e oferecer o atalho **"Ir para a Fila"** (`onNavigateQueue`).
  - Testes: `src/electron-app/tests/unit/browseQueueFeedback.test.cjs` e `src/electron-app/tests/electron/browse-queue-dialog-smoke.cjs`.
  - Bug: [docs/bugs/retest/electron-browse-modal-enfileiramento-exibe-status-triggered-e-botao-concluido_2026-11-18T09-15.md](docs/bugs/retest/electron-browse-modal-enfileiramento-exibe-status-triggered-e-botao-concluido_2026-11-18T09-15.md).
- **Orientação explícita para RGH no aviso de pendrive preparado e persistência da declaração RGH entre aberturas (`src/electron-app/services/preparedDeviceCopy.ts`, `src/electron-app/services/preparedUsbDetection.ts`, `src/electron-app/renderer/components/HomePage.tsx`, `src/electron-app/renderer/components/BadAvatarUsbPage.tsx`)** (2.12.131)
  - Caso: chamado `#286` — usuário RGH com pendrive já preparado caía na tela **Modo de Instalação** a cada abertura e, ao clicar em **"Verificar pendrive preparado novamente"**, recebia apenas o aviso voltado a Xbox Bloqueado/LT, sem instruir como avançar para os jogos.
  - Causa: `PREPARED_DEVICE_NOTICE["preparado-rgh"]` omitia a instrução para selecionar **"Xbox Desbloqueado RGH"** e clicar em **"Avançar"**, e `HomePage.tsx` não persistia a confirmação explícita de console RGH entre sessões/navegações.
  - Correção:
    1. `PREPARED_DEVICE_NOTICE["preparado-rgh"]` passa a orientar usuários RGH a selecionar **"Xbox Desbloqueado RGH"** e clicar em **"Avançar"** para ir aos jogos, mantendo o alerta de que o dispositivo não tem o perfil do exploit (ABadAvatar) caso o console seja travado ou LT;
    2. `preparedUsbDetection.ts` (`readPersistedRghDeclaration`, `writePersistedRghDeclaration`, `nextStepAfterPreparedUsbScan`) e `HomePage.tsx` / `BadAvatarUsbPage.tsx` persistem a declaração explícita de RGH confirmada no botão **"Avançar"** (limpando-a ao escolher **"Xbox Bloqueado ou LT"**), levando usuários RGH já declarados direto à tela `prepared-detected` ao reabrir com o pendrive conectado sem enfraquecer a proteção inicial para consoles travados/LT.
  - Testes: `src/electron-app/tests/unit/preparedDeviceCopy.test.cjs` e `src/electron-app/tests/unit/preparedUsbDetection.test.cjs`.
  - Bug: [docs/bugs/retest/electron-renderer-modo-rgh-aviso-verificar-pendrive-confunde-e-nao-orienta-avancar_2026-11-18T09-15.md](docs/bugs/retest/electron-renderer-modo-rgh-aviso-verificar-pendrive-confunde-e-nao-orienta-avancar_2026-11-18T09-15.md).
- **Ativação de DLCs/XBLA no `launch.ini`, instalação de todos os STFS de pacotes de DLC e eliminação de cards duplicados de 0,1 MB em Jogos Instalados (`src/electron-app/infrastructure/readyToPlayConfiguration.ts`, `src/server/services/pipeline/digital.go`, `src/server/services/pipeline/minerva.go`, `src/electron-app/services/localGameScannerService.ts`)**
  - Caso: chamado `#393` — cliente instalou `Call of Duty: Black Ops II` e DLCs pela aba `DLC`; as DLCs não destravavam no console, pacotes multi-STFS paravam no primeiro arquivo e a tela **Jogos Instalados** exibia um segundo card de `0.1 MB` do mesmo `TitleID` (`415608C3`).
  - Causa: (1) `generateReadyToPlayLaunchIni` omitia `contpatch`, `xblapatch` e `licpatch` (padrão `FALSE` no DashLaunch), bloqueando pacotes `LIVE`/`PIRS` de DLC/XBLA; (2) `ProcessDigitalWithErr` e `ProcessMinervaDigitalWithErr` abortavam `filepath.Walk` com `io.EOF` no primeiro cabeçalho STFS válido encontrado; (3) `parseContentTitleFolder` aceitava `00000002`, `000B0000`, `00040000` e qualquer subpasta `000*` como jogo `god` independente em `Content/0000000000000000/<TID>/`.
  - Correção:
    1. `generateReadyToPlayLaunchIni` inclui `contpatch = true`, `xblapatch = true` e `licpatch = true` em `[Settings]` e `READY_TO_PLAY_CONFIGURATION_VERSION` sobe para `"6"`;
    2. `collectDigitalContentPackages` e `deliverDigitalContent` (usados por `ProcessDigitalWithErr` e `ProcessMinervaDigitalWithErr`) coletam e instalam todos os containers STFS válidos preservando `TitleID`/`typeDir` (`00000002` vs `000B0000`) por arquivo no FTP, na gravação local (com checagem prévia de espaço combinado em `ensureDigitalContentFitsLocal`) e no empacotamento manual (`type=content`);
    3. `parseContentTitleFolder` restringe o reconhecimento em `Content/` a `PLAYABLE_CONTENT_TYPES` (`00007000`, `000D0000`, `00005000`, `00004000`, `00080000`, `00020000`), ignorando pastas apenas de DLC/TU/cookies.
  - Testes: `readyToPlayConfiguration.test.cjs` (atualizado para `v6` + patches de licença), `localGameScannerService.test.cjs` (pastas apenas `00000002`/`000B0000`/`00040000` não listadas) e `src/server/services/pipeline/digital_content_test.go` (coleta multi-STFS, entrega local, empacotamento manual e checagem de espaço).
  - Bug: [docs/bugs/retest/badavatar-launch-ini-sem-contpatch-e-pipeline-dlc-expoe-0-1-mb-sem-ativar-dlcs_2026-11-18T10-00.md](docs/bugs/retest/badavatar-launch-ini-sem-contpatch-e-pipeline-dlc-expoe-0-1-mb-sem-ativar-dlcs_2026-11-18T10-00.md).
- **Encerramento pelo tray (`Quit`) aguardando saída real do backend Go e retomada segura na reabertura (`src/electron-app/app/bootstrap.ts`, `src/electron-app/app/quitLifecycle.ts`, `src/electron-app/services/backendClient.ts`)**
  - Caso: telemetria IDs `13719` e `13721` (v2.12.128) — após fechar pelo tray (`Quit`), o `godsend-backend.exe` anterior continuava vivo segurando `.godsend.lock` em `GODSEND_HOME` e fazia o novo backend abortar no `SetupPaths` ao reabrir o app.
  - Causa: `before-quit` chamava `stopGodsend()` em fire-and-forget (`proc.kill()` sem esperar o término efetivo nem encerrar a árvore no Windows), permitindo que o Electron terminasse antes do processo filho liberar o lock.
  - Correção: `createBeforeQuitHandler` intercepta o primeiro `before-quit` (`event.preventDefault()`) quando há backend ativo e aguarda `stopGodsendAndWait()` (com fallback `taskkill /F /T /PID` no Windows após período de graça) antes de concluir `app.quit()`. Na inicialização, caso `godsend-backend` ainda encontre `is locked by another instance of godsend` antes de abrir a porta, `backendClient.ts` mantém o gate de readiness fechado e retenta brevemente antes de falhar.
  - Testes: `src/electron-app/tests/unit/backendLifecycle.test.cjs` (interceptação de `before-quit`, espera de saída, fallback `taskkill /F /T /PID`, morte real de subprocesso e retry de lock na reabertura).
  - Bug: [docs/bugs/retest/electron-main-quit-deixa-backend-vivo-travando-runtime-na-reabertura_2026-11-12T20-35.md](docs/bugs/retest/electron-main-quit-deixa-backend-vivo-travando-runtime-na-reabertura_2026-11-12T20-35.md).
- **Disparo do auto-updater isolado de Job Objects (`Win32_Process.Create`) com confirmação `started` antes de `app.quit()` e fallback em batch puro (`src/electron-app/services/autoUpdateService.ts`)**
  - Caso: reincidência na v2.12.118 atualizando para v2.12.123 (IDs `12439`, `12441`) — o app fechava sem registrar resultado em `update-result.txt`.
  - Causa: `cmd.exe /d /s /c "start ..."` ainda herdava Job Objects `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` (de navegadores/descompactadores), morrendo assim que Electron/launcher encerravam; além disso `startReplaceScript` resolvia no evento `spawn` sem confirmar que o script havia gravado `started`.
  - Correção: `startReplaceScript` dispara primeiro via WMI `Win32_Process.Create` (`buildWmiLaunchScript`, fora de qualquer Job Object da árvore do app), aguarda `started` em `update-result.txt` antes de permitir `app.quit()`, e oferece fallback em cadeia (`buildReplaceLaunch` com `cmd.exe` + `start` e `buildCmdFallbackScript` em `.cmd` puro sem PowerShell usando variáveis de ambiente UTF-16). Se nenhum disparador confirmar `started`, o erro volta para o modal sem fechar o app.
  - Testes: `src/electron-app/tests/unit/autoUpdate.test.cjs` (incluindo sobrevivência dentro de Job Object `KILL_ON_JOB_CLOSE`, fallback `.cmd` puro e rejeição quando `resultFile` não é criado).
  - Bug: [docs/bugs/retest/electron-main-updater-script-substituicao-interrompido-sem-resultado_2026-09-30T22-58.md](docs/bugs/retest/electron-main-updater-script-substituicao-interrompido-sem-resultado_2026-09-30T22-58.md).
- **Mensagens amigáveis explícitas para falhas no pendrive/HD e atualização automática da lista ao preparar o dispositivo (`src/electron-app/infrastructure/badAvatarPrepareError.ts`, `src/electron-app/infrastructure/usbSelectionIdentity.ts`, `src/electron-app/ipc/badAvatarHandlers.ts`, `src/electron-app/renderer/components/BadAvatarUsbPage.tsx`)** (2.12.130)
  - Caso: sessão WhatsApp `554196398337` / chamado `#373` (`errors` id `13809` e `14053`) — cliente recebeu erro técnico cru na tela (`ENOENT: no such file or directory, open 'D:\.xbox-downloader\staging\...\nxeart.partial'`) e depois ficou preso em *"O dispositivo mudou desde a seleção"* porque a tela mantinha o sistema de arquivos e `fingerprint` antigos após falha pós-formatação.
  - Causa: (1) `badAvatarHandlers.ts::tools:badavatar-prepare` devolvia `err.message` cru para a UI em erros de I/O do Node, verificações internas de staging e traces PowerShell/`fat32format`/`diskpart`; (2) `BadAvatarUsbPage.tsx::handlePrepare` não re-enumerava o dispositivo antes de preparar nem atualizava a lista após falha pós-formatação (`catch`), deixando o `fingerprint` obsoleto travar cliques seguintes.
  - Correção:
    1. `badAvatarPrepareError.ts::formatBadAvatarPrepareErrorForUser` traduz erros brutos (`ENOENT`, `UNKNOWN`, `EIO`, `ETIMEDOUT`, `EROFS`, `ENOSPC`, `EPERM`/`EACCES`/`EBUSY`, traces `fat32format`/`diskpart`/PowerShell e falhas de verificação de cópia) para mensagens em português que deixam explícito quando o problema está no pendrive ou HD do usuário, preservando mensagens já amigáveis (inclusive o gatilho de `Reparar (CHKDSK)`). `badAvatarHandlers.ts` mantém a mensagem técnica bruta intacta no log local (`appendAppEvent`) e na telemetria (`reportError`).
    2. `BadAvatarUsbPage.tsx::handlePrepare` atualiza a lista (`refreshDrives(true)`) no próprio clique de "Preparar pendrive/HD" e após falhas de preparo; `usbSelectionIdentity.ts::isSamePhysicalUsbSelection` valida que o disco físico no mesmo caminho é o mesmo (aceitando mudança de `volumeGuid`/sistema de arquivos por formatação, e bloqueando com segurança caso outro dispositivo físico tenha sido conectado na mesma letra).
  - Testes: `src/electron-app/tests/unit/badAvatarPrepareError.test.cjs`, `src/electron-app/tests/unit/badAvatarHandlers.test.cjs` e E2E Electron/Playwright `src/electron-app/tests/electron/badavatar-prepare-e2e.cjs` cobrindo tradução de erros, preservação de logs/telemetria, atualização automática no botão de preparo e bloqueio de troca de dispositivo físico.
  - Bug: [docs/bugs/retest/badavatar-preparo-expoe-enoent-cru-na-tela-e-trava-em-dispositivo-mudou-sem-atualizar-lista_2026-11-16T21-35.md](docs/bugs/retest/badavatar-preparo-expoe-enoent-cru-na-tela-e-trava-em-dispositivo-mudou-sem-atualizar-lista_2026-11-16T21-35.md).
- **Fechadas as brechas do gate de readiness do backend que ainda permitiam `ECONNREFUSED` concorrente em `/browse` e `/browse/releases` (`src/electron-app/infrastructure/backendReadiness.ts`, `src/electron-app/infrastructure/backendHttp.ts`, `src/electron-app/services/backendClient.ts`, `src/electron-app/app/bootstrap.ts`, `src/electron-app/ipc/browseHandlers.ts`)**
  - Caso: reincidência confirmada em produção na v2.12.118 e v2.12.123 ([docs/bugs/retest/electron-main-catalogo-falha-com-econnrefused-enquanto-o-backend-ainda-limpa-o-temp-antes-de-abrir-a-porta_2026-10-09T18-46.md](docs/bugs/retest/electron-main-catalogo-falha-com-econnrefused-enquanto-o-backend-ainda-limpa-o-temp-antes-de-abrir-a-porta_2026-10-09T18-46.md), IDs 12067/12068, 12529/12530, 12532/12533, 12549/12550, 12553/12554).
  - Causa: (1) `waitForBackendListening(120000)` expirava aos 120 s mesmo com o processo ainda vivo limpando `Temp`, liberando `/browse` e `/browse/releases` direto para `ECONNREFUSED`; (2) `restartGodsendIfRunning()` usava `stopGodsend()` (que zerava o gate no `close`) e um `setTimeout(..., 400)` fixo, abrindo janela sem proteção e abortando o restart quando a saída passava de 400 ms; (3) `bootstrap.ts` só iniciava o backend em `did-finish-load` em vez de `app.whenReady()`; (4) `stdout` do backend dividia linhas por chunk sem buffer, podendo perder `GODSEND_LISTEN_PORT=`.
  - Correção:
    1. `backendReadiness.ts` expõe `isBackendStarting()`; `backendHttp.ts` (`backendGetWithStatus`/`backendPost`) aguarda até 600 s enquanto o backend está subindo e re-espera caso `ECONNREFUSED` ocorra durante um reinício em curso (`withReadinessRetry`);
    2. `backendClient.ts` mantém o gate fechado continuamente em `restartGodsendIfRunning()`, reinicia no evento `close`/`error` do processo antigo sem timer cego de 400 ms, libera o gate em falhas de spawn/binário ausente e faz buffer de linha no `stdout`/`stderr` para não partir `GODSEND_LISTEN_PORT=`;
    3. `bootstrap.ts` inicia o backend logo em `app.whenReady()` e `browseHandlers.ts` atualiza a porta efetiva no diagnóstico de erro de `browse:get-games`.
  - Testes: `src/electron-app/tests/unit/backendReadiness.test.cjs` ampliado (concorrência `/browse` + `/browse/releases`, `ECONNREFUSED` durante reinício, encerramento > 400 ms em `restartGodsendIfRunning`, `GODSEND_LISTEN_PORT` partido entre chunks e binário ausente).
- **Extração passa a emitir logs de início/heartbeat/fim com volume e espaço livre, expõe o drive na fila e detecta stalls de leitura/escrita sem apagar downloads (`src/server/utils/archive_progress.go`, `src/server/utils/iso2god.go`, `src/server/services/pipeline/extraction_progress.go`, `src/server/services/pipeline/stage_checkpoint.go`)**
  - Caso: bug [docs/bugs/retest/pipeline-extracao-sem-log-diagnostico-nem-detector-de-stall_2026-11-14T03-46.md](docs/bugs/retest/pipeline-extracao-sem-log-diagnostico-nem-detector-de-stall_2026-11-14T03-46.md) (Chamado `#371`, `DESKTOP-H1NAROL` / `v2.12.128`, `errors` `13720`/`13721`/`13726`).
  - Causa: a etapa de extração só atualizava `JobQueue` em memória com `"Extraindo arquivos: ..."` sem indicar o drive escolhido por `bestFixedVolume()`, sem emitir logs no `BACKEND_OUT` (`App.Logf`), sem rastrear a entrada ou operação de I/O em curso e sem detector de stall para degradação/travamento em `0 B/s`.
  - Correção:
    1. `ExtractionProgress` e `ContextWithExtractionTracker` (`archive_progress.go`, `iso2god.go`) rastreiam com segurança concorrente a entrada ativa (`CurrentFile`), bytes da entrada e operação em curso (`read`, `write`, `sync`, `rename`, `crc-reuse`, `rar-next`, `rar-skip`);
    2. `runMonitoredExtraction` (`extraction_progress.go`, `stage_checkpoint.go`) registra `EXTRACT START` e `EXTRACT END` com origem, destino, volume, espaço livre e resultado em `App.Logf`, além de heartbeat periódico (`30s`) com taxa em `MiB/s`, entrada atual e `op=`;
    3. `startExtractionMonitor` detecta estagnação após `extractionStallTimeout` (`5m`), registra `EXTRACT STALL`, inclui diagnóstico não-destrutivo na fila mantendo `"Processing"` e reporta telemetria uma vez por episódio sem remover nem invalidar o arquivo baixado; `archiveExtractionProgressForDir` exibe o volume (ex.: `(D:)`) na fila preservando `(N%)`.
  - Testes: `TestExtractionTrackerReportsCurrentFileAndActiveOp`, `TestExtractionTrackerReflectsBlockedReadAndWriteOps`, `TestExtractionProgressMessageIncludesVolumeWhenAvailable`, `TestExtractionLogsStartHeartbeatAndVolumeFreeSpace` e `TestExtractionStallDetectorReportsOpAndPreservesDownloadedArchive`; suíte `cd src/server; go test -count=1 ./...` 100% verde.
- **Cancelamento na fila agora interrompe extrações e verificações de checkpoint em andamento e libera `gameProcessingMu` (`src/server/utils/archive_progress.go`, `src/server/utils/iso2god.go`, `src/server/services/pipeline/stage_checkpoint.go`, `src/server/services/pipeline/archive_cache.go`, `src/server/services/pipeline/rom.go`)**
  - Caso: bug [docs/bugs/retest/pipeline-cancelamento-na-fila-nao-interrompe-extracao-e-prende-a-lane_2026-11-14T03-46.md](docs/bugs/retest/pipeline-cancelamento-na-fila-nao-interrompe-extracao-e-prende-a-lane_2026-11-14T03-46.md) (Chamado `#371`, máquina `DESKTOP-H1NAROL` / `v2.12.128`).
  - Causa: `runDirectoryStage` só consultava `IsGameJobCancelled` fora de `action()`, e `ExtractArchiveWithProgress`, `ExtractISOWithProgress` e `extractFileAtomically` executavam `io.CopyBuffer` e loops de `.zip`/`.7z`/`.rar` sem cancelamento cooperativo, segurando o arquivo fonte e a lane `gameProcessingMu` até concluir toda a extração.
  - Correção:
    1. `utils` passa a expor `ExtractArchiveWithContext`, `ExtractISOWithContext`, `RunIso2GodNativeWithContext`, `ExtractXEXFolderFromISOWithContext` e `ExtractXDVDFSContentToDirWithContext`, checando `ctx.Err()` entre entradas, partições/subpartições GOD e arquivos/blocos XDVDFS, e a cada leitura/escrita em `extractFileAtomically` (via `cancelReader` e `extractionProgressWriter`, inclusive sem callback e na reutilização por CRC32), fechando handles e removendo `.xbox-companion-part`/parciais **antes** de qualquer `out.Sync()`;
    2. `stage_checkpoint.go` deriva `jobCancelContext(gameName)` para extração de arquivo/ISO/XEX/content (`extractArchiveResilient`, `extractISOResilient`, `extractXEXResilient`, `extractContentResilient`), conversão GOD (`convertGODResilient`) e hashing SHA-256 (`hashStageFileWithContext`), retornando `app.ErrJobCancelled` imediatamente antes de esperar dispositivo local, retentar ou classificar erro de armazenamento;
    3. `archive_cache.go` e `rom.go` preservam `app.ErrJobCancelled` sem invalidar download íntegro nem marcar a tarefa como `"Error"`.
  - Testes: `TestExtractFileAtomicallyCancelsMidCopyAndRemovesPartial`, `TestExtractArchiveAndISOWithContextCancelAcrossFormats`, `TestXDVDFSExtractFileCancelsMidCopyAndRemovesPartial`, `TestISOHelpersWithCancelledContextReturnImmediately`, `TestResilientExtractionCancelsQuicklyAndReleasesProcessingLane` e `TestStageCheckpointHashAbortsOnContextCancel`; suíte `cd src/server; go test -count=1 ./...` 100% verde (12 pacotes com testes aprovados).
- **HD externo USB sem pendrive deixa de falhar com "O Windows ainda está reconhecendo..." na lista de dispositivos (`src/electron-app/infrastructure/windowsUsbDeviceService.ts`)** (2.12.129)
  - Caso: bug [docs/bugs/retest/electron-main-hd-externo-estoura-12s-na-enumeracao-fisica-e-recuperacao-nativa-e-cega-para-fixed_2026-11-12T20-35.md](docs/bugs/retest/electron-main-hd-externo-estoura-12s-na-enumeracao-fisica-e-recuperacao-nativa-e-cega-para-fixed_2026-11-12T20-35.md) (telemetria 13677, 13720, 13721 — HD `BADAVATAR (E:)` aberto no Explorer e a tela "Prepare seu pendrive ou HD" sem listá-lo).
  - Causa: um HD USB é `Fixed` e só a enumeração física (`Get-Disk`) o encontra. Num processo novo ela começava com prazo de 12 s, a máquina do cliente passava disso, e a recuperação caía na enumeração nativa — que nunca lista `Fixed` — terminando no erro que manda trocar de porta. Além disso, a janela única de 5 durações deixava 5 enumerações nativas rápidas expulsarem a medição lenta da física, devolvendo o prazo dela a 12 s.
  - Correção:
    1. Quando a nativa responde sem pendrive mas com um disco `Fixed` não-sistema montado, a física recebe já o teto de 30 s; se mesmo assim travar, não repete a nativa cega e o erro passa por `explainSlowEnumeration` ("está conectado... não é preciso trocar de porta");
    2. histórico de duração do PowerShell separado por script (5 amostras cada), com o prazo pela mais lenta entre todos.
  - Testes: `src/electron-app/tests/unit/usbFixedOnlyPhysicalDeadline.test.cjs` (física de 13 s lista o HD; física travada dá a mensagem de "conectado" sem 2ª nativa; 5 nativas rápidas não derrubam o prazo do layout) — vermelhos contra o código anterior, verdes agora.
- **Detecção e bloqueio de contêiner legado `Xbox360/` no preparo BadAvatar e rebaixamento de estado na detecção de dispositivos (`src/electron-app/services/preparedDeviceState.ts`, `src/electron-app/services/fixedBadAvatarPreparationService.ts`)** (2.12.128)
  - Caso: bug [docs/bugs/open/badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20.md](docs/bugs/open/badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20.md) (chamados #66 e #73 — cliente com console travado prepara o pendrive no modo Bloqueado/LT e o perfil `ABadAvatar` não aparece na tela de perfis do console).
  - Causa: Quando o usuário preparava um pendrive que já havia sido configurado no Xbox 360 como armazenamento oficial (criando a pasta oculta de sistema `Xbox360/` com arquivos `Data0000`..`Data0003`) sem marcar "Formatar antes", a dashboard original do console (17559) dava precedência absoluta ao formato do contêiner `Xbox360/` e ignorava totalmente a pasta `Content/` na raiz FAT32. Com isso, o pendrive aparecia em Armazenamento como "Dispositivo USB", porém com 0 KB em todas as categorias e o perfil `ABadAvatar` nunca era listado na tela de seleção de perfis.
  - Correção:
    1. `hasLegacyXbox360Container` em `preparedDeviceState.ts` inspeciona a raiz FAT32 e detecta se há a pasta `Xbox360` com arquivos de dados internos;
    2. `detectPreparedDeviceState` rebaixa dispositivos com o contêiner legado para `"jogos-apenas"`, prevenindo que a UI exiba que o dispositivo já possui desbloqueio BadAvatar e impedindo pular o preparo;
    3. `requireNoLegacyXbox360Container` em `fixedBadAvatarPreparationService.ts` bloqueia preparações sem formatação quando a pasta `Xbox360` for detectada, emitindo mensagem clara e acionável para o usuário realizar backup se necessário e formatar o pendrive ou usar "Remover Armazenamento do Xbox" no console;
  - Testes: `src/electron-app/tests/unit/preparedDeviceState.test.cjs` com testes cobrindo detecção de `hasLegacyXbox360Container` e rebaixamento de estado; `src/electron-app/tests/unit/driveRepairService.test.cjs` com teste de recusa de preparo sem formatação; suíte `npm run test:safety` 100% verde (405 testes).
  - Bug: [docs/bugs/open/badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20.md](docs/bugs/open/badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20.md).
- **Salvaguarda e restauração preventiva de perfis e saves no pendrive, atalho direto de reparo FAT32 com CHKDSK no preparo BadAvatar, detecção do dirty bit em `diagnoseDrive`, recuperação resiliente de diário transacional órfão e tradução de corrupção FAT32 no backend (`src/electron-app/infrastructure/usbUserContentBackup.ts`, `src/electron-app/services/fixedBadAvatarPreparationService.ts`, `src/electron-app/services/driveRepairService.ts`, `src/electron-app/infrastructure/simulatedTransactionalWriter.ts`, `src/electron-app/renderer/components/BadAvatarUsbPage.tsx`, `src/server/services/pipeline/fat_directory.go`)** (2.12.128)
  - Caso: bug [docs/bugs/retest/badavatar-fatal-crash-no-meio-do-jogo-deixa-o-pendrive-ilegivel-e-leva-perfil-e-saves_2026-10-20T13-28.md](docs/bugs/retest/badavatar-fatal-crash-no-meio-do-jogo-deixa-o-pendrive-ilegivel-e-leva-perfil-e-saves_2026-10-20T13-28.md) (chamados #18, #233 e telemetria: erros 9226, 9274, 9284, 9298, 9772, 10078, 10708, 10715, 11001, 11005, 11394, 11624, 11786, 11844, 11846, 12022, 12363, 12985).
  - Causa 1: Quando ocorria um fatal crash durante o jogo no Xbox 360 e a partição FAT32 ficava suja ou com entradas corrompidas, o usuário marcava "Formatar antes" para recuperar o pendrive no PC, e o formatador apagava os perfis pessoais (`Content/<ProfileID>`) e saves (`00000001`) que ainda estavam legíveis no Windows;
  - Causa 2: `BadAvatarUsbPage.tsx` não oferecia botão para o modal de reparo CHKDSK, orientando o usuário a ir até "Jogos Instalados"; por conveniência, os usuários marcavam "Formatar antes" na mesma tela e perdiam seus dados;
  - Causa 3: `diagnoseDrive` dependia unicamente de `Get-Volume` do PowerShell, que reportava `HealthStatus: "Healthy", OperationalStatus: "OK"` mesmo com o dirty bit do FAT32 ligado (`FSCTL_IS_VOLUME_DIRTY === 1`);
  - Causa 4: `simulatedTransactionalWriter.ts::loadOrCreateJournal` falhava fatalmente com "O diário transacional não pertence ao plano de escrita informado" quando havia um diário não-concluído ou corrompido de um plano anterior no pendrive;
  - Causa 5: Ao tentar gravar jogos em um pendrive com estrutura FAT32 danificada pós-crash, o backend Go devolvia erros brutos do Windows (`ERROR_FILE_CORRUPT` 1392, `ERROR_DISK_CORRUPT` 1393, `ERROR_INVALID_NAME` 123 ou `ERROR_FILENAME_EXCED_RANGE` 206) sem orientar o reparo.
  - Correção:
    1. Criado `usbUserContentBackup.ts`: varre e valida cabeçalhos STFS (`CON `, `LIVE`, `PIRS` >= 0x370 bytes) de perfis pessoais e saves legíveis, salvando backup automático em `<saveBackupFolder>/usb-recovery/` antes de qualquer formatação ou reparo CHKDSK, e restaurando-os automaticamente no pendrive pós-formatação;
    2. Integrado `DriveRepairModal` diretamente em `BadAvatarUsbPage.tsx`, adicionando o botão "Reparar (CHKDSK)" tanto no alerta de sistema de arquivos com inconsistências quanto no aviso de erro do portão de integridade;
    3. `diagnoseDrive` em `driveRepairService.ts` passa a consultar `isVolumeDirty` e `findBrokenEntries`, sinalizando `needsRepair: true`, `isCorrupted: true`, `healthStatus: "Warning"` e `operationalStatus: "Dirty"` mesmo quando `Get-Volume` for cego ao dirty bit;
    4. `loadOrCreateJournal` em `simulatedTransactionalWriter.ts` trata diários divergentes ou corrompidos limpando com segurança o staging/backup antigo e iniciando uma transação nova em vez de abortar com erro fatal;
    5. `localWriteErrorText` em `fat_directory.go` traduz erros Win32 1392, 1393, 123 e 206 em volumes FAT, orientando o usuário a abrir `Jogos Instalados > Reparar (CHKDSK)`.
  - Testes: `src/electron-app/tests/unit/usbUserContentBackup.test.cjs` com 3 testes unitários cobrindo validação STFS, filtragem de perfis do exploit/DLCs/GODs e ciclo completo de backup/restauração com integridade; `src/electron-app/tests/unit/driveRepairService.test.cjs` com teste comprovando detecção de `FSCTL_IS_VOLUME_DIRTY` em `diagnoseDrive`; `src/electron-app/tests/unit/simulatedTransactionalWriter.test.cjs` com teste de repreparo sobre diário transacional órfão/divergente; `src/server/services/pipeline/fat_directory_test.go` com testes para erros de corrupção e sintaxe Win32; suíte `npm run test:safety` 100% aprovada (403 testes); suíte Go `go test ./...` 100% aprovada.
  - Bug: [docs/bugs/retest/badavatar-fatal-crash-no-meio-do-jogo-deixa-o-pendrive-ilegivel-e-leva-perfil-e-saves_2026-10-20T13-28.md](docs/bugs/retest/badavatar-fatal-crash-no-meio-do-jogo-deixa-o-pendrive-ilegivel-e-leva-perfil-e-saves_2026-10-20T13-28.md).
- **Normalização de erros do backend Go no Gerenciador FTP do Electron, deduplicação no verify de binários Windows, suporte ao banner Companion nos smoke tests e infraestrutura para assinatura digital Authenticode (`src/electron-app/ipc/toolsHandlers.ts`, `src/electron-app/renderer/components/FTPManagerPage.tsx`, `scripts/verify-go-binaries.js`, `build-and-upload.ps1`, `src/electron-app/package.json`)** (2.12.127)
  - Caso: bugs em aberto (`electron-main-gerenciador-ftp-descarta-o-motivo-do-backend-ao-listar-enviar-e-mover-jogo`, `build-verify-go-binaries-windows-verifica-o-ia32-que-nao-foi-construido-e-duplica-linhas`, `testes-smoke-wine-e-specs-playwright-esperam-banner-godsend-backend-server-que-nao-existe-mais`, `release-xboxcompanion-exe-sem-assinatura-barrado-no-download-pelo-smartscreen-do-edge`).
  - Causa 1: `toolsHandlers.ts` devolvia respostas cruas sem converter `message` (emitido pelo `jsonError` em HTTP 400/502) para `error` nos canais `tools:ftp-list`, `tools:ftp-upload` e `xbox:move-game`, fazendo o frontend descartar o motivo real do backend e exibir erros genéricos;
  - Causa 2: `verify-go-binaries.js::expand` tratava `"windows"` igual a `"windows-all"`, forçando a verificação de `godsend-windows-ia32.exe` mesmo em builds `--x64` e duplicando linhas no log do build de todas as arquiteturas;
  - Causa 3: o smoke test do Wine e dois specs do Playwright procuravam a string legada `"GODSend Backend Server v"` em vez de `"Xbox 360 Companion Backend Server"`;
  - Causa 4: os scripts de release e o `package.json` tinham `signAndEditExecutable: false` e não possuíam integração para assinatura Authenticode, gerando executáveis sem assinatura que ativam alertas do Windows Defender SmartScreen ("fornecedor desconhecido").
  - Correção:
    1. `toolsHandlers.ts` aplica `normalizeBackendResp` aos handlers `tools:ftp-list`, `tools:ftp-upload` e `xbox:move-game`, garantindo contrato `{ ok: false, error: ... }` para qualquer falha e repassando o motivo do backend ao renderer; `FTPManagerPage.tsx` atualizado para exibir feedback de erro no upload, exclusão e criação de pastas;
    2. `verify-go-binaries.js` separa o alvo `"windows"` (somente `godsend.exe`) de `"windows-all"`, e `main()` deduplica chaves via `Set`, eliminando linhas duplicadas e inspeção indevida de binários não compilados;
    3. `verify-go-binaries.js`, `icon-banner-fix.spec.ts` e `export-aurora-db.spec.ts` atualizados para reconhecer o banner moderno `"Xbox 360 Companion Backend Server"` preservando compatibilidade legada com `"GODSend Backend Server"`;
    4. `build-and-upload.ps1` implementa `Invoke-AuthenticodeSign` com suporte a `signtool.exe`, certificado PFX (`SIGNING_CERT_PATH`), variáveis de ambiente/`build.properties` e timestamping RFC 3161 Digicert, executado automaticamente nos binários Go e portables antes do upload via ferramenta nativa do Windows SDK.
  - Testes: `src/electron-app/tests/unit/toolsHandlers.test.cjs` com 22 testes unitários cobrindo todos os canais de ferramentas e FTP; `src/electron-app/tests/unit/verifyGoBinaries.test.cjs` com 5 testes cobrindo expansão de alvos, deduplicação e regex de banners; `src/electron-app/tests/unit/authenticodeSigning.test.cjs` com 4 testes cobrindo configuração de assinatura e inspeção de cabeçalho PE; `node scripts/build-server.js --x64` e `node scripts/build-server.js` executados e verificados de ponta a ponta (E2E); suíte de testes de segurança `npm run test:safety` 100% verde (398 testes).
  - Bugs: [docs/bugs/retest/electron-main-gerenciador-ftp-descarta-o-motivo-do-backend-ao-listar-enviar-e-mover-jogo_2026-10-12T19-00.md](docs/bugs/retest/electron-main-gerenciador-ftp-descarta-o-motivo-do-backend-ao-listar-enviar-e-mover-jogo_2026-10-12T19-00.md), [docs/bugs/retest/build-verify-go-binaries-windows-verifica-o-ia32-que-nao-foi-construido-e-duplica-linhas_2026-10-13T05-20.md](docs/bugs/retest/build-verify-go-binaries-windows-verifica-o-ia32-que-nao-foi-construido-e-duplica-linhas_2026-10-13T05-20.md), [docs/bugs/retest/testes-smoke-wine-e-specs-playwright-esperam-banner-godsend-backend-server-que-nao-existe-mais_2026-10-12T18-57.md](docs/bugs/retest/testes-smoke-wine-e-specs-playwright-esperam-banner-godsend-backend-server-que-nao-existe-mais_2026-10-12T18-57.md), [docs/bugs/open/release-xboxcompanion-exe-sem-assinatura-barrado-no-download-pelo-smartscreen-do-edge_2026-10-06T17-49.md](docs/bugs/open/release-xboxcompanion-exe-sem-assinatura-barrado-no-download-pelo-smartscreen-do-edge_2026-10-06T17-49.md).
- **Pacote BadAvatar atualizado para v1.3 com Stage 2 assíncrono e tolerância a HD externo mecânico (`src/electron-app/assets/badavatar-package.json`, `src/electron-app/assets/badavatar-1.3.manifest.json`)** (2.12.126)
  - Caso: chamados #254, #232 e telemetria — em consoles bloqueados ou LT, dispositivos do tipo HD externo mecânico USB preparados pelo Companion para BadAvatar sofriam stall frequente no boot (tela de perfis com avatares em silhuetas cinzas estáticas *Grey Silhouette Fallback* e travamento da carga do exploit).
  - Causa: o pacote embutido `badavatar-1.1` (derivado do ABadAvatar 1.0) operava em janela estrita de temporização de corrida (*race condition*) entre o parsing do item de avatar e a injeção do Stage 2 em memória (taxa de sucesso de ~30%-40%). Em HDs externos mecânicos, a latência de spin-up, o pico de consumo USB e a concorrência de I/O na FAT32 com dezenas de pastas de jogos atrasavam a leitura do payload, fazendo a rotina `gamerprofile.xex` abortar e o console desativar o renderizador de avatares permanentemente naquela sessão.
  - Correção: incorporado o release **ABadAvatar v1.3-beta** (bibarub / BadUpdate 1.3 de Grimdoomer) com carregamento dinâmico assíncrono do Stage 2, `GamerProfile.xex` com tratamento contra quedas de fallback e suporte tolerante a latências de I/O em USB/HDD/Mu0 (taxa de sucesso de ~85%–90%+). O pacote foi importado via `scripts/update-fixed-payload.js` para `badavatar-1.3` (manifesto com 644 arquivos, SHA-256 `6c634df097ab2938826c0babbbe7ebf0b733aa4586fa3bb1e3181da023e04e2e`), mantendo a integração ao XeUnshackle (`XeUnshackleAutoStart.txt` com `0.00`) e auto-start da Aurora via `launch.ini`. O `.gitignore` foi ajustado para ignorar `src/electron-app/assets/badavatar-*/` de forma limpa, e `foreignConsoleState.test.cjs` foi atualizado para carregar dinamicamente o manifesto ativo indicado em `badavatar-package.json`.
  - Testes: `npm run test:safety` executado com 369/369 testes unitários aprovados; `security-smoke.cjs` e `badavatar-preview-smoke.cjs` (Playwright) 100% aprovados; suíte Go (`go -C src/server test ./...`) 100% aprovada.
  - Bug: [docs/bugs/retest/badavatar-atualizar-pacote-para-versao-estavel-com-suporte-otimizado-a-hd-externo_2026-11-06T18-10.md](docs/bugs/retest/badavatar-atualizar-pacote-para-versao-estavel-com-suporte-otimizado-a-hd-externo_2026-11-06T18-10.md)
- **Emuladores e homebrews do Hugging Face falhavam com "No default.xex ... found" e itens corrompidos/incompatíveis eram ofertados (`src/server/infrastructure/helpers/helpers.go::FindXEXFolder`, `src/server/services/pipeline/huggingface.go`)** (2.12.125)
  - Caso: chamado #232 e telemetria — 14 reportes de 6 títulos marcados "( XBOX 360 RGH )" no catálogo do Hugging Face falhando invariavelmente com `No default.xex, .iso, GOD, or Content package found in HuggingFace archive` em todas as versões (2.12.110 a 2.12.123).
  - Causa: emuladores independentes (Snes360, MAME, FBANext) possuem executáveis próprios (`Snes360.xex`, `mame_0.72.xex`, `FBANext.xex`), enquanto `FindXEXFolder` procurava estritamente por `default.xex` (convenção de jogos retail), descartando o pacote extraído. Além disso, 3 releases remotas no Hugging Face eram corrompidas ou incompatíveis: `N64 MUPEN` contém binário XeLL ELF (`xenon.elf`) sem executável de dashboard, e `BOMBA PATCH 2023` / `PES 2018 Patch` contêm um RAR aninhado que na verdade traz `SLEEPING DOGS PT-BR`.
  - Correção: `FindXEXFolder` agora possui fallback para homebrews/emuladores: quando não há `default.xex`, localiza o executável `.xex` principal da aplicação (filtrando plugins e DLLs secundárias) e cria uma cópia `default.xex` ao lado dele. Isso garante a descoberta pela dashboard Aurora, o fechamento atômico de gravação (`orderEntryPointsLast`) e o reconhecimento pelo scanner do Electron. As 3 releases falsas/incompatíveis foram incluídas na blacklist `knownBadHuggingFaceFiles`, bloqueadas antecipadamente no pipeline antes de iniciar download e purgadas dos catálogos JSON.
  - Testes: `src/server/infrastructure/helpers/homebrew_xex_test.go` (6 testes unitários cobrindo fallback, profundidade, precedência por nome e preservação de `default.xex` pré-existente); `src/server/services/cache/refresh_safety_test.go` (filtragem e purga das releases corrompidas); `src/server/services/pipeline/companion_content_test.go` (resolução de nome de destino XEX); `src/server/services/pipeline/huggingface_e2e_test.go` (4 testes ponta a ponta simulando download, extração, fallback e instalação atômica local em pendrive). Suíte Go (`go -C src/server test ./...`) e Electron (`npm run test:safety` com 369 testes + `test:electron-security`) 100% aprovadas.
  - Bug: [docs/bugs/retest/catalogo-homebrew-emuladores-e-patches-xbox360-rgh-nunca-instalam-no-default-xex-no-pacote-hf_2026-11-06T16-40.md](docs/bugs/retest/catalogo-homebrew-emuladores-e-patches-xbox360-rgh-nunca-instalam-no-default-xex-no-pacote-hf_2026-11-06T16-40.md)
- **Download de jogo grande falhava "em todas as fontes" na primeira queda de conexão e o parcial era apagado (`src/server/infrastructure/download/ia.go::DownloadWithProgress`)** (2.12.124)
  - Caso: chamado #232, 13 títulos de um cliente que nunca baixam; 101 reportes `Download falhou em todas as fontes` em 25 dias. Dos 56 que chegaram à retomada sem checagem de velocidade, 43 morreram em interrupção transitória (26 estagnações de 45 s, 15 `stream error ... PROTOCOL_ERROR`, 2 conexões derrubadas), um deles depois de 6,5 GB.
  - Causa: nem o download chunked (estagnação devolvida sem nova tentativa) nem o single (uma retentativa) retomavam no lugar. Na 1ª passada a estagnação virava troca de provedor, que apaga o parcial; na retomada irrestrita, que é uma tentativa só, virava "falhou em todas as fontes", que também apaga.
  - Correção: `DownloadWithProgress` retoma do arquivo parcial depois de estagnação, reset de stream, conexão derrubada, `unexpected EOF` ou HTTP 5xx, enquanto cada tentativa acrescentar bytes duráveis (tamanho do arquivo no single, segmentos confirmados no chunked); desiste depois de 3 tentativas seguidas sem progresso. `download muito lento`, cancelamento, 4xx e erros locais não mudam: chegam à cadeia de fallback na primeira vez, como antes.
  - Testes: `go test ./infrastructure/download/`: 4 novos (single que estagna duas vezes termina íntegro em 3 pedidos; chunked que estagna termina sem rebaixar o segmento confirmado; fonte sem nenhum byte desiste em 3 tentativas; erro não transitório não é retentado). Sem o laço, os dois primeiros falham. `go test ./...` verde.
  - Bug: [docs/bugs/retest/pipeline-download-falha-em-todas-as-fontes-por-lentidao-e-estagnacao-cliente-perde-13-titulos_2026-11-06T16-40.md](docs/bugs/retest/pipeline-download-falha-em-todas-as-fontes-por-lentidao-e-estagnacao-cliente-perde-13-titulos_2026-11-06T16-40.md)
- **O hook do BadAvatar mandava, a cada scan path cadastrado, uma query que sempre falhava (`src/electron-app/infrastructure/readyToPlayConfiguration.ts`)** (2.12.123)
  - Causa: a primeira query de `insertScanPath` gravava `optionsflags = 1`, mas a coluna da Aurora é `OptionsFlag`; o cadastro sempre caía na segunda query, sem a opção. O `1` entrou sem motivo registrado, a tela de scan path da Aurora não tem essa opção e o binário não dá significado provado ao bit `1`.
  - Correção: a query morta saiu. O cadastro acerta na primeira query e grava o mesmo de antes (`OptionsFlag` vazio, lido como `0`).
  - Testes: `node --test tests/unit/readyToPlayConfiguration.test.cjs`: 13 verdes; o teste novo falha com a query antiga de volta (4 `INSERT` em vez de 2). Suíte `tests/unit/*.test.cjs`: 369 verdes.
- **`docs/READY-TO-PLAY-AURORA.md` dizia que a sintaxe Lua 5.1 do hook gerado era testada, e nenhum teste fazia isso (`src/electron-app/tests/unit/readyToPlayConfiguration.test.cjs`)** (2.12.122)
  - Causa: a linha entrou no doc em 2026-08-18 sem teste. Desde a 2.12.121 o hook é executado no fengari, que é Lua 5.3 e aceita `//`, operadores de bit e `goto`; a Aurora é 5.1, então um erro desses passaria no teste e deixaria os pendrives preparados sem cadastro de jogos.
  - Correção: teste novo `hook gerado e Lua 5.1 valido` analisa o hook com `luaparse` (nova devDependency, MIT, sem dependências) em modo 5.1, e confere que o mesmo parser recusa `//`, `&`, `~`, `<<` e `goto` em 5.1 e os aceita em 5.3. O doc agora diz que o teste confere só a sintaxe: função de biblioteca que não existe na 5.1 (`table.unpack`, `utf8.*`) não é pega. Nenhuma mudança no app nem no hook.
  - Testes: `node --test tests/unit/readyToPlayConfiguration.test.cjs`: 12 verdes. Com `local x = 7 // 2` enxertado no hook, só o teste novo falha; os testes que executam o hook no fengari continuam verdes.
  - Bug: [docs/bugs/open/ready-to-play-aurora-md-afirma-teste-de-sintaxe-lua-5-1-que-nao-existe_2026-10-31T12-27.md](docs/bugs/open/ready-to-play-aurora-md-afirma-teste-de-sintaxe-lua-5-1-que-nao-existe_2026-10-31T12-27.md)
- **Primeiro boot da Aurora pelo BadAvatar podia ficar horas varrendo Title Updates do HD interno e recomeçar a cada desligamento (`src/electron-app/infrastructure/readyToPlayConfiguration.ts::generateAuroraReadyToPlayFilterLua`, hook `ready-to-play-v5`)** (2.12.121)
  - Caso: chamado #301. Console usado e cheio; a Aurora abriu pelo exploit e ficou mais de 2 horas em *"Scanning \Xbox360\System\Hdd1\Content\...\000B0000\"* / *"Backing up ... Title Update"*, voltando à mesma tela a cada reinício. Terminou em pedido de reembolso.
  - Causa (lida no `Aurora/default.xex` 0.7b do pacote): toda Aurora nova nasce com `TUScanAtBoot = "1"`; no boot ela copia cada TU do HD interno para o pendrive e só grava `0` quando a varredura termina. Desligar antes do fim faz recomeçar. O hook do Companion roda antes dessa etapa e nunca mexia nela.
  - Correção: o hook só age depois de uma tentativa interrompida. O boot que vai varrer grava `.xbox-downloader\ready-to-play-v5.tuscan`; quando a varredura termina, nada muda. Se o boot seguinte ainda encontra `TUScanAtBoot = 1` com a marca, grava `0` (`INSERT OR REPLACE`), apaga a marca e reinicia uma vez pela mesma proteção de reinício que já existia (com a marca de reinício presente, grava o `0` sem reiniciar). Apagar a marca antes do reinício impede laço se o `0` não persistir. Falha de `Sql` ou de escrita deixa a varredura como hoje. *Procurar agora* continua funcionando; `TUScanAutoStart` não é tocado. Escopo da configuração sobe de `v4` para `v5`, então pendrives antigos recebem o hook novo ao preparar de novo sem formatar.
  - Risco aberto (sem console para testar): um jogo cuja TU ficou fora da tabela da Aurora pode não aplicá-la pelo lançador; acompanhar em campo (T2 do bug).
  - Testes: `src/electron-app/tests/unit/readyToPlayConfiguration.test.cjs` passa a **executar** o Lua gerado (fengari, nova devDependency; Lua 5.3, a Aurora é 5.1) contra um console falso com SQLite (`sql.js`, `SystemSettings` anexado como `Config`), boot a boot: pendrive novo, varredura interrompida, `0` que não persiste, marca de reinício presente, cadastro que não persiste, falhas de `Sql.Execute`/`ExecuteFetchRows`/escrita. Sem a chamada nova, 5 dos 6 cenários falham; sem apagar a marca de tentativa, 3 falham. `node --test tests/unit/*.test.cjs`: 367 verdes.
  - Bug: [docs/bugs/retest/badavatar-primeiro-boot-da-aurora-fica-mais-de-2-horas-varrendo-title-updates-do-hd-interno_2026-10-30T21-43.md](docs/bugs/retest/badavatar-primeiro-boot-da-aurora-fica-mais-de-2-horas-varrendo-title-updates-do-hd-interno_2026-10-30T21-43.md)
- **Rip XEX de dois discos jogáveis podia deixar só o Disco 2 no dispositivo local quando o Disco 1 não cabia (`src/server/services/pipeline/companion_content.go::ensureXEXDiscsFitLocal`)** (2.12.120)
  - Caso: continuação da 2.12.119 (Mass Effect 2 + PT-BR + DLC). O Disco 2 é gravado antes do Disco 1, e a conferência de espaço e do limite de 4 GB do FAT32 era feita uma árvore por vez, no momento de gravar cada uma.
  - Causa: com espaço para um disco só, o Disco 2 era gravado e o Disco 1 falhava por espaço, deixando meia release no dispositivo. Com um arquivo de 4 GB ou mais no Disco 1 num pendrive FAT32, o Disco 2 ficava gravado e a entrega trocava de provedor (ISO/GOD), deixando uma pasta XEX órfã.
  - Correção: no destino local, antes de gravar o primeiro disco, `installSiblingDiscs` confere todas as árvores (discos irmãos e principal): nenhum arquivo acima do limite do FAT32 e espaço para a soma do que falta gravar, descontando o que já está no destino (retomada). O resto é extraído do `copyTreeLocal` sem mudar o comportamento (`fat32SizeError`, `localPendingBytes`, `localXEXDir`). Com outro dispositivo na mesma letra, a conferência fica para o `copyTreeLocal`, que espera o dispositivo certo. Rip de um disco não muda. O FTP continua sem conferência de espaço, que também não existe para o disco principal.
  - Testes: `src/server/services/pipeline/sibling_discs_test.go`: espaço para um disco só falha com `ErrLocalDelivery` sem gravar nada; o Disco 1 já no destino (retomada) entra na conta; o Disco 1 acima do limite do FAT32 falha com `ErrFAT32FileSizeLimit` sem gravar o Disco 2. Os dois testes de defeito falham sem a correção. `go vet ./...` e `go test ./...` do servidor verdes.
  - Bug: [docs/bugs/open/pipeline-xex-com-dois-discos-jogaveis-no-mesmo-arquivo-grava-so-o-disco-1_2026-10-29T18-19.md](docs/bugs/open/pipeline-xex-com-dois-discos-jogaveis-no-mesmo-arquivo-grava-so-o-disco-1_2026-10-29T18-19.md)
- **Rip XEX com os dois discos jogáveis no mesmo arquivo gravava só o Disco 1, e o console pedia o Disco 2 (`src/server/services/pipeline/companion_content.go::installSiblingDiscs`, `src/server/infrastructure/helpers/helpers.go::SiblingDiscFolders`/`XEXDiscFolderName`)** (2.12.119)
  - Caso: chamado de suporte por WhatsApp. O cliente instalou "Mass Effect 2 + PT-BR + DLC" (HD interno, XEX) e o jogo parou na troca de disco. O único "Disco 2" que ele achou no app era de outra release (Canadá).
  - Causa: o RAR de 15 GB traz `MASS EFFECT 2/DISCO 1` e `DISCO 2` lado a lado, mais a DLC. `FindXEXFolder` devolve uma pasta só (a primeira em ordem léxica), e os 5 ramos XEX gravavam só ela. A DLC chegava porque vira `Content`; o Disco 2 é pasta de jogo e ia embora com o scratch. Os cabeçalhos dos dois `default.xex` do rip real, lidos por HTTP Range, dizem TitleID `454108CE`, disco 1/2 e 2/2.
  - Correção: nos ramos XEX de HuggingFace, Minerva (2), Internet Archive digital e Redump, depois do conteúdo de instalação e antes do disco principal, cada outro disco jogável do mesmo TitleID é gravado pelo mesmo caminho (FTP ou dispositivo local) em pasta própria, `<release> - Disco N - <TitleID>`, com o nome encurtado para o número do disco caber nos 42 caracteres do FATX. Falha num disco falha o job. Sem destino (pacote manual, que leva uma pasta só) a entrega avisa que o outro disco ficou de fora.
  - Testes: `src/server/services/pipeline/sibling_discs_test.go` (o Disco 2 do extraído sintético vai para `Games/... - Disco 2 - 454108CE` no destino local; sem destino fica o aviso; rip de um disco não grava nada a mais), `src/server/infrastructure/helpers/xex_folder_name_test.go` (nome longo mantém `- Disco 2`) e os testes de `SiblingDiscFolders` em `nested_disc_test.go`. `go test ./infrastructure/helpers/ ./utils/ ./services/pipeline/` verde.
  - Bug: [docs/bugs/open/pipeline-xex-com-dois-discos-jogaveis-no-mesmo-arquivo-grava-so-o-disco-1_2026-10-29T18-19.md](docs/bugs/open/pipeline-xex-com-dois-discos-jogaveis-no-mesmo-arquivo-grava-so-o-disco-1_2026-10-29T18-19.md)
- **Com os avatares cinzas, o app não dava o arquivo da atualização 17559 e mandava renomear para `$$SystemUpdate` no fluxo de console bloqueado/LT (`src/electron-app/renderer/components/BadAvatarUsbPage.tsx`, `src/electron-app/infrastructure/navigationPolicy.ts::isAllowedExternalLink`)** (2.12.118)
  - Caso: chamado #261. O cliente procurou o arquivo por ~45 min no site da Microsoft, onde o link fica numa seção recolhida, só achou pelo celular, e levou três dias para chegar à Aurora.
  - Causa: o passo "Baixe a atualização oficial" só nomeava o arquivo. O app nem conseguiria abrir um link: a janela nega toda janela nova e não havia `shell.openExternal`. O mesmo bloco, que só aparece em "Xbox Bloqueado ou LT", mandava renomear a pasta para `$$SystemUpdate` ("Importante para RGH"), e a pasta que o console travado lê é a oficial `$SystemUpdate`.
  - Correção: o passo 2 tem o link oficial `https://www.xbox.com/system-update-usb` (redireciona para `SystemUpdate_17559_USB.zip`, 115.992.188 bytes) e o tamanho esperado. O passo 3 manda extrair na raiz e manter `$SystemUpdate`. O passo de renomear saiu. A janela abre no navegador só as URLs exatas de `ALLOWED_EXTERNAL_LINKS`. As docs do atendimento (`SUPPORT_AGENT_KB.md`, `BASE_CONHECIMENTO_SUPORTE_WHATSAPP.md`, manual e tutorial) diziam o mesmo `$$SystemUpdate` e foram corrigidas.
  - Testes: `src/electron-app/tests/unit/navigationPolicy.test.cjs` (a URL exata é aceita; `http:`, outro caminho, outro host, `javascript:` e `file:` são recusados). No app real (Playwright + Electron), o clique no link chamou `shell.openExternal` com a URL oficial, sem janela nova e sem tirar o app da página. `test:safety`: 361 pass / 0 fail.
  - Bug: [docs/bugs/retest/badavatar-avatares-cinzas-sem-link-da-atualizacao-17559-cliente-garimpa-o-site-da-microsoft_2026-10-26T16-30.md](docs/bugs/retest/badavatar-avatares-cinzas-sem-link-da-atualizacao-17559-cliente-garimpa-o-site-da-microsoft_2026-10-26T16-30.md)
- **Preparo com "Formatar antes" morria em "Set-Partition : Not Supported" em pendrives e HDs reais, sem saída para o cliente (`src/electron-app/infrastructure/fat32Format.ts::buildGuardedWindowsFat32Script`)** (2.12.117)
  - Caso: chamado #254 e telemetria — 17 falhas de 4 clientes em 6 dispositivos (SanDisk, Kingston, um HD Toshiba de 320 GB) na 2.12.110. Sem formatar, o app dizia "A partição está marcada com o tipo 4… Marque 'Formatar antes'". Com a opção marcada, o preparo falhava no `Set-Partition`. Um cliente só saiu do beco formatando com outro programa.
  - Causa: o dispositivo chegava MBR com 1 partição de tipo 4. O script só recriava a tabela para GPT ou para contagem de partições ≠ 1, então formatava no lugar, e `Format-Volume`/`fat32format` mantinham o tipo 4. No fim, o `Set-Partition -MbrType 12` era recusado pelo Windows e o erro encerrava o script.
  - Correção: tipo fora de FAT32 (11/12) na chegada passa a recriar a tabela (`diskpart clean` + `convert mbr`), caminho que já sai com tipo 12. Na conferência final, se o `Set-Partition` recusar, o tipo é gravado pelo `diskpart set id=0C override`. Se ainda assim falhar, a mensagem manda usar outro pendrive ou HD, e não mais "Formatar antes".
  - Testes: `src/electron-app/tests/unit/fat32FormatGuard.test.cjs`, executando no PowerShell a decisão de recriar (chegada com tipo 4) e `Repair-Fat32MbrType` com um `Set-Partition` que recusa. Os 3 testes afetados falham com o `fat32Format` da 2.12.116. Cenários VHD S8 (chegada tipo 4) e S9 (`Set-Partition` recusado) em `scripts/vhd-format-test/`. `test:safety`: 360 pass / 0 fail.
  - Bug: [docs/bugs/retest/badavatar-dispositivo-preparado-aparece-como-nao-formatado-no-xbox-360_2026-10-08T17-09.md](docs/bugs/retest/badavatar-dispositivo-preparado-aparece-como-nao-formatado-no-xbox-360_2026-10-08T17-09.md)
- **"Verificando os discos deste jogo…" travava o botão de baixar em todos os jogos com um HD/pendrive usado no console conectado (`src/server/services/local/scanner.go::resolveTitleNames`)** (2.12.116)
  - Caso: sessão `32822140117221@lid`. Com o HD recém-preparado conectado, todo jogo aberto no catálogo ficava com o botão girando em "Verificando os discos deste jogo…", e o cliente não conseguia pôr nada na fila.
  - Causa: a verificação de discos (`/browse/releases`) varre as unidades a cada carga do catálogo. Para cada pasta de TitleID em `Content/0000000000000000`, ela consultava o nome no XboxUnity e no XboxDB, uma pasta por vez, sem guardar a resposta. Cada consulta pode esperar até 20 s. Com algumas pastas e a rede lenta, a resposta passava dos 120 s do app, e "Tentar novamente" repetia tudo.
  - Correção: os TitleIDs da varredura agora são consultados em paralelo (até 8 por vez), e o nome resolvido fica guardado enquanto o app estiver aberto. Quando a consulta falha, o nome não é guardado e a próxima varredura tenta de novo.
  - Testes: `src/server/services/local/scanner_test.go`, que prova a consulta em paralelo, o nome guardado e a nova tentativa depois de falha. Os dois testes falham quando a concorrência cai para 1 e quando o nome deixa de ser guardado. Medição com a rede real, numa unidade virtual com 8 TitleIDs: 1ª varredura de 1,75 s para 0,76 s; 2ª de 1,30 s para 2 ms. `go test ./...` verde.
  - Telemetria: a falha de `browse:get-release-groups` (`src/electron-app/ipc/browseHandlers.ts`) só ia para o log local. Agora também é reportada, como já acontecia com `browse:get-games`. Teste em `src/electron-app/tests/unit/browseHandlers.test.cjs`, que falha sem o report. `test:safety`: 358 pass / 0 fail.
  - Bug: [docs/bugs/open/electron-browse-verificando-os-discos-segura-todos-os-jogos-e-falha-de-browse-releases-nao-chega-a-telemetria_2026-10-21T17-49.md](docs/bugs/open/electron-browse-verificando-os-discos-segura-todos-os-jogos-e-falha-de-browse-releases-nao-chega-a-telemetria_2026-10-21T17-49.md)
- **HD preparado em "Xbox Bloqueado ou LT" voltava do console acusado de RGH sem o perfil do exploit (`src/electron-app/services/preparedDeviceState.ts::hasCompleteProfilePackage`)** (2.12.115)
  - Caso: sessão `32822140117221@lid` — o cliente preparou um HD em modo BadAvatar, jogou no console e, de volta ao PC, o Companion disse "tem a Aurora para console RGH, mas não tem o perfil do exploit". Seguindo o aviso, ele formatou e perdeu os jogos.
  - Causa: a detecção exigia que o perfil do exploit tivesse exatamente o tamanho do manifesto. O perfil é um pacote STFS `CON ` que o console regrava e aumenta ao usar o perfil.
  - Correção: o perfil conta como presente quando é um pacote STFS que contém todos os blocos que o próprio cabeçalho declara. Isso aceita o perfil regravado e recusa a cópia truncada, em qualquer tamanho. Sem console de teste: a fórmula do cabeçalho dá exatamente os 335.872 bytes do perfil do pacote.
  - Testes: `src/electron-app/tests/unit/preparedDeviceState.test.cjs` (perfil aumentado em um bloco, truncado, arquivo não-STFS com o tamanho do manifesto, perfil real do pacote). Com a regra antiga, os casos do perfil aumentado e do aumentado-e-truncado falham. `test:safety`: 357 pass / 0 fail.
  - Bug: [docs/bugs/retest/badavatar-hd-preparado-em-modo-bloqueado-acusado-como-rgh-depois-de-usado-no-console_2026-10-21T17-49.md](docs/bugs/retest/badavatar-hd-preparado-em-modo-bloqueado-acusado-como-rgh-depois-de-usado-no-console_2026-10-21T17-49.md)
- **Preparo sem "Formatar antes" gravava por cima de um FAT32 danificado (`src/electron-app/services/fixedBadAvatarPreparationService.ts::requireCleanFileSystem`)** (2.12.114)
  - Caso: chamados #18 e #233 — um "fatal" no meio do jogo deixou o pendrive ilegível no Xbox (perfil e saves estavam nele). O cliente preparou de novo por cima, sem formatar, e as gravações seguintes de jogo falharam no dispositivo; o Windows não conseguia apagar entradas ("nome inválido ou muito longo"). Só o formatar resolveu.
  - Causa: o preparo só conferia FAT32, layout e espaço; nada olhava a integridade do sistema de arquivos. A causa do crash no console continua sem prova (falta o `crashlog.txt`); esta entrada é só a reação do app ao volume danificado (tarefa 3a do bug).
  - Correção: sem "Formatar antes", antes de gravar, o preparo para se o Windows marcou o volume como sujo (`driveRepairService.ts::isVolumeDirty`, FSCTL_IS_VOLUME_DIRTY sem admin) ou se há entrada listada que não abre (`findBrokenEntries`, reconferida antes de acusar). A mensagem manda usar "Reparar (CHKDSK)" em "Jogos Instalados" ou marcar "Formatar antes". Consulta sem resposta não bloqueia.
  - Testes: `src/electron-app/tests/unit/driveRepairService.test.cjs` (`findBrokenEntries`: pasta íntegra, entrada quebrada × erro de acesso, falha passageira, limite). Prova num pendrive FAT32 real de 15,5 GB sem admin: bit consultado (`false`, 1,4 s), varredura de 10.942 arquivos sem falso positivo (~12 s). Falta o controle positivo num pendrive sujo de verdade.
  - Bug: [docs/bugs/open/badavatar-fatal-crash-no-meio-do-jogo-deixa-o-pendrive-ilegivel-e-leva-perfil-e-saves_2026-10-20T13-28.md](docs/bugs/open/badavatar-fatal-crash-no-meio-do-jogo-deixa-o-pendrive-ilegivel-e-leva-perfil-e-saves_2026-10-20T13-28.md)
- **Preparo do pendrive BadAvatar recomeçava depois de chegar ao fim, várias vezes seguidas (`src/electron-app/renderer/components/BadAvatarUsbPage.tsx::canPrepare`)** (2.12.113)
  - Caso: chamado #18 — a barra ia até o fim, ficava verde e voltava do começo por ~11 min; o cliente não sabia se podia tirar o pendrive.
  - Causa: depois de um preparo concluído, o botão "Preparar pendrive/HD" voltava habilitado no mesmo lugar, e qualquer acionamento que chegasse (clique repetido, Enter, clique enfileirado com a janela travada) iniciava um preparo novo sem pergunta. Não há retentativa no serviço nem no escritor transacional.
  - Correção: com o preparo concluído, o botão fica desabilitado e mostra "Pendrive pronto"; escolher outra unidade na lista libera de novo.
  - Teste: Electron real com os handlers USB falsos — antes, 3 acionamentos depois do verde geravam 3 preparos novos; depois, nenhum (evidência em `C:\projects\.bugfix-xbox360\evidencia\20261020-1500-badavatar-preparo-recomeca-sozinho-depois-de-chegar-ao-fim_2026-10-20T13-28\`). `test:safety`: 345 pass / 0 fail.
  - Bug: [docs/bugs/retest/badavatar-preparo-recomeca-sozinho-depois-de-chegar-ao-fim_2026-10-20T13-28.md](docs/bugs/retest/badavatar-preparo-recomeca-sozinho-depois-de-chegar-ao-fim_2026-10-20T13-28.md)
- **Extração enchia o disco do PC no meio do caminho, depois do download inteiro, e a fila mostrava a mensagem crua meio em inglês (`src/server/utils/iso2god.go::ArchiveSpaceNeeded`, `src/server/services/pipeline/local_install.go::ensureScratchSpace`, `src/server/services/pipeline/fallback.go::localStagingMessage`)**
  - Caso: FIFA 18 (`.rar` do HuggingFace) baixou e falhou ao gravar `data3.big` com "There is not enough space on the disk", numa frase que repetia "falha no armazenamento de trabalho do PC".
  - Correção: antes de extrair (`extractArchiveResilient`, `extractISOResilient`), o tamanho descompactado é lido do índice do `.zip`/`.7z`/`.rar` (sem descompactar), descontando o que já foi extraído, e comparado com o espaço livre do volume. Se não couber, a tarefa para antes de gravar o primeiro byte. Quando o disco fica cheio, a fila mostra só uma frase em português com o volume (e os GB necessários/livres, na checagem prévia); o erro cru continua no log e na telemetria.
  - Testes: `src/server/utils/archive_space_test.go` (`TestArchiveSpaceNeeded`), `src/server/services/pipeline/scratch_space_test.go` (`TestExtractionStopsBeforeWritingWhenPCVolumeIsTooSmall`, `TestExtractionRunsWhenPCVolumeFits`, `TestLocalStagingMessageHidesRawDiskFullText`).
  - Bug: [docs/bugs/retest/pipeline-extracao-enche-o-disco-do-pc-no-meio-sem-conferir-espaco-antes_2026-10-20T01-45.md](docs/bugs/retest/pipeline-extracao-enche-o-disco-do-pc-no-meio-sem-conferir-espaco-antes_2026-10-20T01-45.md) (T1, T3)
- **Duas entradas de GTA V do catálogo HuggingFace entregavam Sleeping Dogs (`src/server/services/cache/huggingface.go::isKnownIncompleteHuggingFaceURL`)**
  - Caso: "Grand Theft Auto V™ OG ONLINE + DLC FULL" é um `.rar` só com Sleeping Dogs PT-BR. Em "GTA 5 PT-BR + DLC + TU + SAVE 100 % .GOD", o `default.xex` da raiz do zip é do Sleeping Dogs (TitleID `53510811`), e o caminho XEX o instalava como o jogo, com estado "Pronto". O cliente via "GTA abre outro jogo".
  - Correção: o filtro de releases conhecidas reconhece a entrada pelo nome do arquivo na URL (decodificado, sem diferenciar maiúsculas) e passa a incluir essas duas, além do `GTA 5 (7.61).7z`. O cache já salvo em disco também é limpo.
  - Testes: `src/server/services/cache/refresh_safety_test.go` (`TestHuggingFaceBuildRejectsGTA5ReleasesThatShipSleepingDogs`, `TestSanitizeHuggingFaceCacheRemovesGTA5ReleasesThatShipSleepingDogs`).
  - Bug: [docs/bugs/open/pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console-reincidencia_2026-10-15T15-40.md](docs/bugs/open/pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console-reincidencia_2026-10-15T15-40.md) (T4)
- **Nome de pasta XEX sem TitleID com mais de 42 caracteres não era cortado para o limite FATX do HD do console (`src/server/infrastructure/helpers/helpers.go::XEXFolderName`)**
  - Caso: homebrews e emuladores sem cabeçalho opcional de execução 0x40006 (como "EMULADOR MASTER SYSTEM + 376 ROMS ( XBOX 360 RGH )", 51 caracteres) eram enviados via FTP ou preparados com nome excedendo os 42 caracteres permitidos pelo sistema de arquivos FATX do HD interno do console (`Hdd1:`).
  - Causa: em `XEXFolderName`, a guarda para títulos sem TitleID (`titleID == ""` ou `SystemTitleID`) e títulos que já terminavam em TitleID (`strings.HasSuffix`) retornava `folderName` imediatamente sem aplicar o corte em `fatxMaxNameLen` (42 caracteres).
  - Correção: `XEXFolderName` agora aplica o truncamento em 42 caracteres (com remoção de espaços e pontos finais que o Windows descarta) também para nomes sem TitleID ou com `SystemTitleID`. Para nomes que já terminam em TitleID mas excedem 42 caracteres, a base é truncada preservando o TitleID único no final e garantindo que o nome resultante caiba no limite de 42 caracteres.
  - Testes: `src/server/infrastructure/helpers/xex_folder_name_test.go` (`TestXEXFolderNameFitsFATXNameLimitWithoutTitleID`, `TestXEXFolderNameFitsFATXNameLimitWithSystemTitleID`, `TestXEXFolderNameFitsFATXNameLimitWhenTitleIDAlreadyPresent`) e atualização em `src/server/services/pipeline/companion_content_test.go` (`TestXexDestinationNameNamesARootRipAfterTheReleaseNotTheScratchDir`).
  - Bug: [docs/bugs/retest/pipeline-nome-de-pasta-xex-sem-titleid-com-mais-de-42-caracteres-nao-e-cortado-para-o-hd-fatx_2026-10-12T19-15.md](docs/bugs/retest/pipeline-nome-de-pasta-xex-sem-titleid-com-mais-de-42-caracteres-nao-e-cortado-para-o-hd-fatx_2026-10-12T19-15.md)
- **Backend Go Windows saía sem identidade (`VERSIONINFO` vazio) e com hash que mudava a cada build, mesmo sem mudança no Go (`scripts/build-server.js`, `scripts/build-go-all.js`, `src/server/winres.json`, `src/server/rsrc_windows_*.syso`)**
  - Causa: o `go build` carimbava o commit (`vcs.*`) e embutia caminhos locais (`C:/Users/...`, a pasta do checkout), e nenhum passo gerava recurso de versão. Antivírus com reputação por hash tratavam cada backend como executável nunca visto, sem nome de produto.
  - Correção: os builds Windows passam `-trimpath -buildvcs=false` (binário reprodutível); `winres.json` (go-winres) gera os `.syso` commitados com `ProductName` `Xbox 360 Companion`, empresa, descrição, `OriginalFilename` `godsend-backend.exe` e o ícone do app. Versão do recurso fixa `1.0.0.0` de propósito.
  - Bug: [docs/bugs/open/release-backend-go-sem-identidade-e-com-hash-novo-a-cada-release-vira-desconhecido-para-antivirus_2026-10-11T00-14.md](docs/bugs/open/release-backend-go-sem-identidade-e-com-hash-novo-a-cada-release-vira-desconhecido-para-antivirus_2026-10-11T00-14.md)
- **Em PC lento o preparo do pendrive BadAvatar parava a cópia a cada revalidação USB, e com um D: interno montado toda revalidação abria também a enumeração física de HD (`src/electron-app/services/fixedBadAvatarPreparationService.ts::createThrottledUsbTargetRevalidator`, `::revalidationIntervalFor`, `src/electron-app/infrastructure/windowsUsbDeviceService.ts::enumerateSafeWindowsUsbDevices`, `::requireSafeWindowsUsbTarget`)**
  - Caso: na prova da 2.12.108 com cada `powershell.exe` atrasado 6 s, o preparo de um pendrive de 15,5 GB levou 804,8 s, com 41 revalidações de ~7 s (uma a cada ~17 s): ~40% do tempo era espera.
  - Causa: a cópia espera cada revalidação completa, e o intervalo fixo de 10 s só começa a contar quando ela termina; e com qualquer unidade `Fixed` não-sistema montada a enumeração nativa dispara também a física de HD USB (Storage Management), cujas linhas para uma raiz que a nativa já listou são descartadas — um `powershell.exe` a mais por revalidação, sem efeito.
  - Correção: o intervalo passa a ser 4 × a duração da última revalidação completa, entre 10 s e 30 s (PC rápido continua a cada 10 s); `requireSafeWindowsUsbTarget` passa o alvo e a física é pulada quando a nativa já listou essa raiz. A lista da UI (sem alvo) e a revalidação de um HD USB continuam rodando a física; o `fs.access` a cada chamada, que pega o pendrive removido, não muda.
  - Testes: `src/electron-app/tests/unit/preparationRevalidationInterval.test.cjs` (intervalo puro; revalidador com validação de 7 s e de 0,5 s, chamadas simultâneas, pendrive inacessível) e `usbFixedDriveMerge.test.cjs` (revalidação do pendrive com D: montado roda só a nativa; a do HD e a lista continuam com a física).
  - Bug: [docs/bugs/open/electron-main-preparo-em-pc-lento-para-a-copia-a-cada-revalidacao-usb-e-a-fisica-de-hd-entra-em-toda-revalidacao_2026-10-10T23-00.md](docs/bugs/open/electron-main-preparo-em-pc-lento-para-a-copia-a-cada-revalidacao-usb-e-a-fisica-de-hd-entra-em-toda-revalidacao_2026-10-10T23-00.md)
- **Report de telemetria do backend Go não dizia a versão do app, e o backend ignorava o endpoint de telemetria configurado (`src/server/infrastructure/telemetry/telemetry.go::buildReport`, `::Initialize`, `src/server/main.go::appVersion`, `src/server/app/config.go::SetupPaths`)**
  - Caso: na triagem do bug do `mkdir` da pasta do jogo não deu para saber se os reports de 2026-09-25 eram de antes ou depois da 2.12.95; os reports do backend chegavam com `user_agent = '<componente>'` e nada mais.
  - Causa: o `ErrorReport` não tinha origem de versão; a versão só existia como literal nos dois banners de `main.go`, já divergentes (`v2.12.110` e `v2.12.109`). E `SetupPaths` nunca lia `GODSEND_ERROR_REPORTING_ENDPOINT`, que o Electron manda quando o `config.json` tem `errorReportingEndpoint`.
  - Correção: constante única `appVersion` em `main.go` alimenta os dois banners e o `telemetry.Initialize`; o report leva `user_agent = "<componente> v<versão>"` (mesmo formato do `ElectronApp v<versão>`; o `/logErr` descarta campo novo, por isso vai no `user_agent`). O backend passa a respeitar o endpoint configurado. Subir a versão agora é trocar `appVersion` (AGENTS.md, CONTRIBUTING.md e docs-source-of-truth atualizados).
  - Testes: `infrastructure/telemetry/telemetry_test.go` (versão no `user_agent`, sem versão fica só o componente, cortes de mensagem/logs, POST recebido por `httptest`) e `main_test.go` (`appVersion` igual ao `package.json`).
  - Bug: [docs/bugs/open/pipeline-report-de-telemetria-do-backend-nao-carrega-versao-do-app_2026-10-10T23-30.md](docs/bugs/open/pipeline-report-de-telemetria-do-backend-nao-carrega-versao-do-app_2026-10-10T23-30.md)
- **"ISO para XEX" / "ISO para GOD" mostravam check verde quando o servidor local recusava a ISO (`src/electron-app/ipc/toolsHandlers.ts`: `tools:iso2xex`, `tools:iso2god`, `tools:probe-iso`)**
  - Causa: o backend responde erro como `{"state":"Error","message":...}` (`jsonError`), sem `error`; os handlers so tratavam `r.error` como falha, entao toda recusa virava sucesso, sem motivo e sem pasta de saida.
  - Correcao: sucesso so com o sinal positivo de cada rota (`ok:true` na conversao, `titleId` no probe); qualquer outra resposta vira falha com o `message` do backend, que a tela mostra em vermelho.
  - Teste: `src/electron-app/tests/unit/toolsHandlers.test.cjs`.
  - Bug: [docs/bugs/open/electron-main-ferramentas-iso-mostram-sucesso-quando-o-backend-responde-erro_2026-10-11T13-55.md](docs/bugs/open/electron-main-ferramentas-iso-mostram-sucesso-quando-o-backend-responde-erro_2026-10-11T13-55.md)
- **Jogo XEX cujo arquivo traz o `default.xex` na raiz era gravado numa pasta com o sufixo de extração (`<jogo>_hf_ext`) (`src/server/services/pipeline/companion_content.go::ripFolderName`, `::xexDestinationName`)**
  - Caso: "EMULADOR MASTER SYSTEM + 376 ROMS ( XBOX 360 RGH )" (catálogo HF) ia para `Games\EMULADOR MASTER SYSTEM + 376 ROMS ( XBOX 360 RGH )_hf_ext` no pendrive e em "Jogos Instalados".
  - Causa: o nome da pasta de destino vinha de `filepath.Base(xexFolder)`; com o `default.xex` na raiz, `xexFolder` é a própria pasta de extração. Mesmo padrão nos cinco caminhos XEX de arquivo extraído: HF (`huggingface.go`), Internet Archive (`pipeline.go`), genérico (`digital.go`) e Minerva (`minerva.go`, dois), com os sufixos `_hf_ext`, `_ext`, `_mext`, `_mgext`.
  - Correção: `ripFolderName` devolve vazio quando a pasta do `default.xex` é a pasta de extração, e `xexDestinationName` nomeia esse rip pelo título da release (sem tag de disco), como já fazia com a pasta "Disc2"; o TitleID continua sendo acrescentado quando o executável tem um. Pastas já gravadas com o sufixo não são migradas.
  - Testes: `companion_content_test.go` (`TestXexDestinationNameNamesARootRipAfterTheReleaseNotTheScratchDir`, `...AddsTheTitleIDToARootRip`, `...DropsTheDiscTagFromARootRip`, `TestRipFolderNameKeepsTheRipsOwnFolder`).
  - Bug: [docs/bugs/open/pipeline-xex-com-default-xex-na-raiz-do-arquivo-grava-pasta-com-sufixo-hf-ext_2026-10-12T14-56.md](docs/bugs/open/pipeline-xex-com-default-xex-na-raiz-do-arquivo-grava-pasta-com-sufixo-hf-ext_2026-10-12T14-56.md)
- **Build do backend só ia32 falhava no verify exigindo o `godsend.exe` x64; `--all` não compilava nada (`scripts/build-server.js`)**
  - O verify recebia sempre `windows-all`, que exige `godsend.exe`; agora recebe só as arquiteturas desta execução (ia32 só se o binário existir). `--all` passa a ser aceito (antes nenhuma arquitetura era marcada e o verify passava sobre binários antigos).
  - Docs: [build-build-server-ia32-sozinho-falha-no-verify-exigindo-o-godsend-exe-x64_2026-10-10T23-30](docs/bugs/open/build-build-server-ia32-sozinho-falha-no-verify-exigindo-o-godsend-exe-x64_2026-10-10T23-30.md), [build-build-server-win-all-nao-compila-nenhuma-arquitetura-e-verifica-binarios-antigos_2026-10-12T19-20](docs/bugs/open/build-build-server-win-all-nao-compila-nenhuma-arquitetura-e-verifica-binarios-antigos_2026-10-12T19-20.md)
- **Jogo XEX com dezenas de milhares de arquivos levava mais de 10 horas para gravar num pendrive FAT32 (`src/server/services/pipeline/local_resilient.go::copyLocalEntry`, `::orderEntryPointsLast`)**
  - Caso: EA FC 26 Legacy Edition, 144.851 arquivos / 12,25 GB, num pendrive USB 2.0: 34% em quase 2 h, projeção de 10 a 16 h. O gargalo é o pendrive (40-100 escritas de metadado por segundo), não o programa.
  - Causa: desde a 2.12.110 todo arquivo era gravado na staging `.xbox-downloader/copy-staging` e depois renomeado para a pasta do jogo: por arquivo, uma entrada criada e apagada em outra pasta, o destino apagado e um rename entre pastas, além da gravação em si.
  - Correção: o arquivo que o console só alcança por um ponto de entrada gravado por último (tudo atrás do `default.xex` na raiz; os blocos de `<cabeçalho>.data/` do GOD) vai direto para o nome final, com o mesmo `Sync`, a conferência de tamanho e o SHA-256 na retomada; se a cópia parar no meio, o arquivo é reescrito no lugar. `default.xex`, o cabeçalho GOD, os pacotes de conteúdo soltos (DLC, title update) e a cópia avulsa continuam pela staging: o console nunca vê nenhum deles pela metade. A pasta do jogo continua recebendo só nomes finais (sem a fragmentação da 2.12.110). O ganho em pendrive real é medido pela variante `staging` × `atual` do `TestFAT32LocalCopyBench`; a ordem de grandeza continua sendo do dispositivo.
  - Testes: `local_resilient_test.go` (`TestCopyLocalEntryDirectWritesFinalNameWithoutStaging`, `TestCopyTreeLocalRewritesWrongDirectFileInPlace`, `TestCopyTreeLocalResumesDirectFileCutShortByRemovedDevice`), `local_install_marker_test.go` (`TestOrderEntryPointsLastWritesDirectOnlyBehindAnEntryPoint` e quem vai direto no teste da marca); os testes em FAT32 real (`GODSEND_FAT32_TEST_DIR`) passam a gravar a pasta grande pelo caminho direto.
  - Bug: [docs/bugs/retest/pipeline-jogo-xex-com-145-mil-arquivos-leva-mais-de-10-horas-para-gravar-em-pendrive-fat32_2026-10-09T19-40.md](docs/bugs/retest/pipeline-jogo-xex-com-145-mil-arquivos-leva-mais-de-10-horas-para-gravar-em-pendrive-fat32_2026-10-09T19-40.md)
- **No Windows 7/8/8.1 o `xboxcompanion.exe` "nem abria": extraía 1,3 GB, iniciava um app que morre no carregamento e não mostrava nem registrava nada (`src/electron-app/build/portable.nsi::checkWindowsVersion`, chamada no `.onInit`)**
  - Caso: chamado #27, cliente com notebook Windows 7.
  - Causa: o app (Electron 42, backend Go 1.24) exige Windows 10, mas o `check64BitAndSetRegView` do template do electron-builder só recusa até o Vista. No Windows 7 o `CreateProcess` do `Xbox360Companion.exe` retorna sucesso e o processo morre no loader, então nenhum caminho de falha do launcher disparava.
  - Correção: antes de gravar qualquer coisa, o launcher confere o build do Windows (mínimo 10240) e, abaixo dele, mostra "O Xbox 360 Companion precisa do Windows 10 ou do Windows 11" com a versão encontrada e grava `windows-antigo versao=... build=... minimo=...` no `launcher-failures.log` (lido pelo suporte na pasta `godsend-data`; o app nunca sobe nesse Windows para reportar). `XBOX360COMPANION_LAUNCHER_MIN_WINDOWS_BUILD` eleva o mínimo, para ver o aviso num Windows 10/11.
  - Testes: `tests/unit/portableLauncher.test.cjs` ("Windows anterior ao 10 recusa antes de extrair", que também confere que esta máquina lê build ≥ 10240).
  - Bug: [docs/bugs/open/electron-app-incompativel-windows-7-executavel-nao-abre_2026-09-23T02-45.md](docs/bugs/open/electron-app-incompativel-windows-7-executavel-nao-abre_2026-09-23T02-45.md)
- **Pendrive que o Xbox 360 mostra como "Não Formatado" depois de um preparo concluído não deixava nenhum dado do layout do disco para o suporte (`src/electron-app/infrastructure/preparationReceipt.ts::buildPreparationReceipt`, `src/electron-app/services/fixedBadAvatarPreparationService.ts::requireXboxReadableLayout`)**
  - Caso: chamado #153 e um segundo caso com o mesmo print; a causa do primeiro segue sem prova, e o único jeito de saber o layout era pedir PowerShell ao cliente.
  - Causa: o portão `requireXboxReadableLayout` lia o layout (estilo, partições, tipo, setor) e o descartava; o recibo `.xbox-downloader/preparo.json` só guardava modo, data, versão e release.
  - Correção: o portão devolve o veredito (`ok`/`unknown`) e a linha de onde leu o layout (a física, quando houve leitura), e o recibo ganha `diskLayout` com esses campos, se formatou, unidade de alocação, modelo e fabricante — sem o serial. Continua fora da escrita transacional e dentro do `try` que nunca derruba o preparo; `schemaVersion` fica 1 (campo aditivo, sem leitor no app).
  - Testes: `tests/unit/preparationReceipt.test.cjs` (recibo com `diskLayout`, sem serial) e `tests/unit/xboxDiskLayoutPolicy.test.cjs` (portão devolve a linha física com `ok` e a recebida com `unknown`).
  - Bug: [docs/bugs/retest/badavatar-dispositivo-preparado-aparece-como-nao-formatado-no-xbox-360_2026-10-08T17-09.md](docs/bugs/retest/badavatar-dispositivo-preparado-aparece-como-nao-formatado-no-xbox-360_2026-10-08T17-09.md)
- **Download do Internet Archive que chegou a 100% era jogado fora se o app fechasse durante a conferência final; na volta recomeçava do zero (`src/server/infrastructure/download/ia.go::finalizeDownload`, `::DownloadWithProgress`, `resume.go::finishedResume`)**
  - Caso: chamado #157 / report `9541`: PES 2015, 7,6 GB em 46 min, ficou 5 min 44 s parado em 99,8% sem nenhuma linha no log; o cliente fechou o app e, ao reabrir, a fila recomeçou em 0,0%.
  - Causa: `IADownloadChunkedParallel` (e `iaDownloadSingleAttempt`) apagava o mapa de retomada no fim do download, antes de `DownloadWithProgress` gravar o `.complete`, que exige o SHA-256 do arquivo inteiro (minutos num arquivo grande). Fechar o app nessa janela deixava o arquivo íntegro sem nenhum marcador, e a volta truncava o arquivo e baixava tudo de novo. A promoção que fecha essa janela só existia para o modo single.
  - Correção: `finalizeDownload` grava o `.complete` e só depois apaga o mapa; se a conferência falhar, o mapa fica. `finishedResume` (era `finishedSingleResume`) promove também o download chunked com todos os segmentos confirmados, sem nenhuma requisição. Durante a conferência a fila mostra "Conferindo o arquivo baixado..." e o log traz `DOWNLOAD VERIFY [...]` com a duração.
  - Testes: `infrastructure/download/ia_test.go` (6 casos; 4 falham no código anterior).
  - Bug: [docs/bugs/retest/pipeline-download-chunked-concluido-perdido-ao-fechar-durante-o-hash-final-recomeca-do-zero_2026-10-07T21-48.md](docs/bugs/retest/pipeline-download-chunked-concluido-perdido-ao-fechar-durante-o-hash-final-recomeca-do-zero_2026-10-07T21-48.md)
- **Mensagens do formatador FAT32 elevado chegavam com acentos corrompidos ("FormataÃ§Ã£o"), e com perfil do Windows acentuado o log nem era gravado (`src/electron-app/infrastructure/fat32Format.ts::writePowerShellScript`, `::formatWindowsFat32`)**
  - Causa: o `.ps1` elevado era gravado em UTF-8 sem BOM; o Windows PowerShell 5.1 lê `-File` sem BOM na página ANSI, então cada letra acentuada do script virava duas — nas mensagens de `throw` que vão ao usuário e nos caminhos embutidos (`$log`, `$exePath` sob `%TEMP%`), que deixavam de existir para o PowerShell (HD > 32 GB não achava o `fat32format.exe` do portátil).
  - Correção: o script passa a ser gravado com BOM (`writePowerShellScript`); o harness `scripts/vhd-format-test/run-elevated.ps1` grava a cópia de teste com BOM também. Teste roda o PowerShell 5.1 real numa pasta com acento.
  - Bug: [docs/bugs/retest/electron-main-mensagens-do-formatador-elevado-chegam-com-acentos-corrompidos_2026-10-08T21-40.md](docs/bugs/retest/electron-main-mensagens-do-formatador-elevado-chegam-com-acentos-corrompidos_2026-10-08T21-40.md)
- **Gravar no pendrive/HD falhava ao criar a pasta do jogo com "O sistema não pode encontrar o caminho especificado", sem diagnóstico e com texto que sugeria desconexão (`src/server/services/pipeline/fat_directory.go::localWriteErrorText`, `src/server/services/pipeline/local_resilient.go::copyTreeLocal`)**
  - Caso: chamado #144 e 10 reports da telemetria (2 máquinas), `mkdir D:\Games\<jogo>` com o dispositivo presente (identificador da mídia conferido) e a pasta `D:\Games` existindo; cliente e agente de suporte leram "Falha no dispositivo local" como pendrive desconectado.
  - Causa: o erro 3 do Windows (ERROR_PATH_NOT_FOUND) com a pasta-pai presente é compatível com estrutura de diretório danificada no volume, e o app só repassava o texto cru do Windows. Desde a marca de instalação em andamento, a pasta do jogo é criada por `writeInstallInProgressMarker`, cujo erro saía como "marcar instalacao em andamento" sem conferir o dispositivo.
  - Agora: o erro 3 sai em português com o caminho, o estado da pasta-pai, o sistema de arquivos e a ação (Verificar o disco no Windows ou Jogos Instalados > Reparar (CHKDSK)); a falha ao criar a pasta do jogo confere o dispositivo (ausente: espera a reconexão, como no laço de arquivos; presente: "criar a pasta do jogo em ...").
  - Testes: `fat_directory_test.go::TestLocalWriteErrorTextExplainsPathNotFound`, `local_install_marker_test.go::TestCopyTreeLocalExplainsGameFolderThatCannotBeCreated` e `::TestCopyTreeLocalWaitsForDeviceThatLeavesWhenGameFolderIsCreated`.
  - Bug: [docs/bugs/open/pipeline-mkdir-da-pasta-do-jogo-falha-com-caminho-nao-encontrado-e-o-dispositivo-presente_2026-10-04T23-28.md](docs/bugs/open/pipeline-mkdir-da-pasta-do-jogo-falha-com-caminho-nao-encontrado-e-o-dispositivo-presente_2026-10-04T23-28.md)
- **Reparo CHKDSK acusava "excedeu o tempo limite de 5 minutos" com o chkdsk ainda rodando até o fim (`src/electron-app/services/driveRepairService.ts::repairDrive`, `::summarizeChkdskExit`)**
  - Caso: pendrive FAT32 com 65.912 arquivos; o `chkdsk /f /x` levou 16 min. O diálogo mostrava o relatório completo ("Nenhuma ação necessária") e, embaixo, o erro de tempo limite.
  - Causa: o `setTimeout` de 5 min chamava `child.kill()`, que no Windows mata só o `cmd.exe` de `cmd /c "echo Y | chkdsk ..."`; o chkdsk seguia escrevendo no pipe, o `close` chegava com `code null` e o `code ?? 0` gravava no log um "código 0, reparado: true" inventado. O handler `tools:drive-repair` também liberava um segundo reparo na mesma unidade aos 5 min.
  - Agora: sem prazo (interromper um `/f` no meio da gravação da FAT pode corromper o volume); `code null` vira falha ("O CHKDSK foi interrompido", `exitCode -1`); o log traz a duração e o código real (`finalizado em 16m 12s (código 0, ...)`). O `DriveRepairModal.tsx` avisa que pode passar de 15 minutos e que a unidade não deve ser removida. Teste: `tests/unit/driveRepairService.test.cjs` (`repairDrive` com `spawn` e relógio falsos).
  - Bug: [docs/bugs/retest/electron-main-reparo-chkdsk-acusa-tempo-limite-de-5-min-mas-o-chkdsk-continua-rodando_2026-10-09T22-50.md](docs/bugs/retest/electron-main-reparo-chkdsk-acusa-tempo-limite-de-5-min-mas-o-chkdsk-continua-rodando_2026-10-09T22-50.md)
- **ISO com arquivo de 0 byte virava pasta XEX incompleta sem erro, ou "não é jogo" (`src/server/utils/iso2god.go::parseDirSector`)**
  - Caso: na raiz do EA FC 26 Legacy Edition (`patch.big`/`patch.bh` com 0 byte), `ExtractXEXFolderFromISO` terminava com sucesso e 41 de 49 arquivos; um arquivo vazio antes do `default.xex` no mesmo setor fazia `ProbeISODiscInfo` responder `no game executable (default.xex / default.xbe) found in ISO root`.
  - Causa: o leitor da tabela de diretório XDVDFS parava no primeiro registro com `size == 0`, tomando arquivo vazio legítimo pelo fim do setor; tudo o que vinha depois dele no setor de 2048 bytes sumia.
  - Correção: o leitor para só no marcador `0xFFFF` ou num registro zerado (`nameLen == 0`) e aceita arquivo vazio, que a extração já gravava com 0 byte. `maxXDVDFSUsedPrefix` (corte do GOD) ignora extent de 0 byte, cujo setor pode apontar para qualquer lugar e acusaria "ISO truncada".
  - Testes: `utils/xdvdfs_dir_test.go` (4 casos falham no código anterior; o de setor preenchido com zeros garante a parada antiga).
  - Relato e análise: [`docs/bugs/retest/backend-iso2god-leitor-xdvdfs-para-no-primeiro-arquivo-vazio-…`](docs/bugs/retest/backend-iso2god-leitor-xdvdfs-para-no-primeiro-arquivo-vazio-e-extrai-iso-incompleta-sem-erro_2026-10-09T20-20.md).
- **Falha no preparo do pendrive/HD (BadAvatar/RGH) agora chega à telemetria (`src/electron-app/ipc/badAvatarHandlers.ts::tools:badavatar-prepare`)**
  - Antes: o `catch` do handler só devolvia `{ ok: false, error }` e a tela mostrava a mensagem; erro capturado não passa pelos hooks de `bootstrap.ts`, então um `mkdir UNKNOWN` que a cliente via "toda hora" deu 0 reportes.
  - Agora: o handler grava `APP_BADAVATAR falha no preparo: …` no log e chama `reportError` com o modo (`badavatar`/`rgh`), `formatar`, a unidade, a última fase do progresso e o stack. O texto mostrado ao usuário e o "preparação em andamento" (que não reporta) não mudam. Teste: `tests/unit/badAvatarHandlers.test.cjs`.
  - Doc: [docs/bugs/retest/electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28.md](docs/bugs/retest/electron-main-falha-no-preparo-do-pendrive-nao-chega-a-telemetria_2026-10-04T23-28.md)
- **Janela branca do app sem nenhum rastro no log; renderer caído deixava a janela branca ao reabrir pela bandeja ou clicando de novo no executável (`src/electron-app/app/window.ts::watchRendererHealth`, `src/electron-app/app/bootstrap.ts::bootstrapApp`)**
  - Caso: chamado #157 / report `9541`: com o app aberto e baixando, a janela reaberta ficou branca por ~15 min; o log tinha só `second-instance event received` e nenhuma linha do renderer, então não dá para saber se ele caiu, travou ou só não pintou.
  - Causa: a janela principal não ouvia `render-process-gone`, `unresponsive`, `did-fail-load` nem `console-message`, o app não ouvia `child-process-gone` (GPU), e `focusMainWindow` mostra a janela sem olhar se o renderer está vivo. Os erros do React iam à telemetria como report separado, nunca ao arquivo de log.
  - Correção: novo `watchRendererHealth` loga em `APP_RENDERER` a queda do renderer (motivo e exitCode), travamento e volta (com a duração), falha de carga do frame principal e até 50 erros de console por sessão; queda e travamento vão à telemetria (`electron-main`). Na queda (fora de `clean-exit`/Quit) a página é recarregada, no máximo uma vez a cada 60 s; recarregar não reinicia o backend. `bootstrapApp` registra queda do processo GPU e o `second-instance` passa a logar `minimized/visible/crashed/loading` da janela.
  - Testes: `tests/unit/rendererHealth.test.cjs`.
  - Relato e análise: [`docs/bugs/open/electron-main-janela-branca-ao-reabrir-…`](docs/bugs/open/electron-main-janela-branca-ao-reabrir-com-o-app-ja-aberto-sem-telemetria-do-renderer_2026-10-07T21-48.md).
- **Atualização in-app fechava o app e não trocava nada, sem resultado gravado (`src/electron-app/services/autoUpdateService.ts::applyUpdateAndRestart`, `::buildReplaceLaunch`, `::startReplaceScript`)**
  - Caso: reports 8758, 8759 e 8839 (2 máquinas, 2.12.101/2.12.103): o log mostra "Replace script started", o app fecha e não volta sozinho, e no boot seguinte vem `o script de substituição não registrou resultado`.
  - Causa: o PowerShell da troca era criado com `detached: true` (`DETACHED_PROCESS`). Em algumas máquinas (medido no Windows 11 26200 com Kaspersky) esse PowerShell sai com código 0 sem iniciar o engine. A hipótese de Job Object do launcher foi descartada: o `portable.nsi` não usa job.
  - Correção: o script vai para `<userData>/update-replace.ps1` (UTF-8 com BOM) e um `cmd.exe` destacado faz `start "" /min` do PowerShell com `-ExecutionPolicy Bypass -WindowStyle Hidden -File`, com `cwd` fora da pasta extraída do portable. O script grava `started` antes de esperar, e o boot passa a dizer "não chegou a rodar" ou "começou mas não terminou". Também cobre o `spawn EPERM` de `-WindowStyle Hidden` com o script inline.
  - Testes: `tests/unit/autoUpdate.test.cjs` (o disparo conclui a troca com o processo que o lançou já encerrado; com o disparo antigo, falha sem resultado).
  - Bug: [docs/bugs/retest/electron-main-updater-script-substituicao-interrompido-sem-resultado_2026-09-30T22-58.md](docs/bugs/retest/electron-main-updater-script-substituicao-interrompido-sem-resultado_2026-09-30T22-58.md)

### Changed
- **Contador da busca do catálogo conta cada versão, não o card agrupado (`src/electron-app/renderer/components/BrowsePage.tsx::totalReleases`)**
  - Antes: "Filtrar N títulos…" usava `uniqueBaseTitles.length`, ou seja, um por grupo de `groupedGames` (chave `getComparisonKey(getBaseTitle(...))`, que tira `(USA)`, `(Europe)` etc.). Um jogo com EU, JP e USA contava 1.
  - Agora: soma `item.releases.length` de todos os grupos. Cada região/versão conta 1; um lançamento de vários discos continua contando 1, porque é um único download. A lista de cards e o filtro não mudam.

## [2.12.110] - 2026-10-09

### Fixed
- **Jogo cuja gravação no pendrive falhou aparecia em "Jogos Instalados" e com selo "Baixado" na "Biblioteca Local" (`src/electron-app/services/localGameScannerService.ts`, `src/server/services/pipeline/local_resilient.go::copyTreeLocal`)**
  - Caso: EA FC 26 Legacy Edition parou no meio da gravação (ver a entrada abaixo) e a pasta `E:\Games\EA FC 26 Legacy Edition - 454109F4`, sem `default.xex`, aparecia como jogo GOD de 3,81 GB pronto.
  - Causa: o scanner aceitava a pasta só pelo TitleID do nome, que o instalador cria antes do primeiro arquivo; e a gravação não deixava no destino nada que dissesse que ficou pela metade.
  - Correção: `copyTreeLocal` grava `.xbox-companion-installing` na pasta antes do primeiro arquivo e só apaga depois do último; `default.xex` e o cabeçalho GOD vão por último, para o console também não listar meio jogo. O scanner pula pasta marcada (inclusive `Content/<TID>/<tipo>`) a cada varredura e exige estrutura de jogo (`default.xex`, `godsend.ini`, pasta de tipo de conteúdo, subpasta de TitleID ou pacote STFS na raiz). A pasta parcial gravada por versão anterior, sem marca, também deixa de aparecer.
  - Testes: `tests/unit/localGameScannerService.test.cjs` (3 casos novos, falham no código anterior), `TestCopyTreeLocalMarksFolderUntilLastFileAndWritesEntryPointsLast`, `TestCopyTreeLocalKeepsMarkerWhenCopyFails`.
  - Relato e análise: [`docs/bugs/retest/pipeline-jogo-com-gravacao-interrompida-…`](docs/bugs/open/pipeline-jogo-com-gravacao-interrompida-aparece-como-instalado-e-baixado_2026-10-09T19-30.md).
- **Jogo XEX com pasta de ~13 mil arquivos falhava no pendrive FAT32 com "rename … The directory or file cannot be created" (`src/server/services/pipeline/local_resilient.go::copyLocalEntry`)**
  - Caso: EA FC 26 Legacy Edition, pasta `data/sceneassets/faces` (13.147 arquivos), parava sempre no arquivo nº 12.572, e tentar de novo falhava no mesmo arquivo.
  - Causa: o temporário `<nome>.xbox-companion-part` ficava na pasta do jogo. O FAT do Windows prefere espaço nunca usado aos buracos, e o rename para o nome final pede outro número de entradas de 32 bytes; os buracos deixados não servem aos nomes seguintes, e a pasta chegava ao teto de 65.536 entradas do driver (`ERROR_CANNOT_MAKE`) com milhares desperdiçadas. Como nomes finais, a pasta precisa de 58.495.
  - Correção: o temporário vai para `.xbox-downloader/copy-staging/<CRC32>.TMP` no mesmo dispositivo e é promovido por rename entre pastas; a pasta do jogo só recebe nomes finais. Sobras `.xbox-companion-part` antigas são apagadas. A retomada continua promovendo temporário íntegro (tamanho e SHA-256).
  - Testes: `TestCopyLocalEntryKeepsTemporaryOutOfDestinationFolder`, `TestCopyLocalEntryPromotesValidStagedFileOnResume` e, com `GODSEND_FAT32_TEST_DIR` num volume FAT32, `TestFAT32LegacyPartSuffixExhaustsDirectory` (controle) e `TestFAT32CopyTreeLocalFitsLargeDirectory`.
  - Pendrive que já ficou com a pasta fragmentada (gravado pela 2.12.109 ou anterior): ao receber `ERROR_CANNOT_MAKE` numa pasta FAT, `copyTreeLocal` apaga os arquivos do jogo nessa pasta e a regrava desde o primeiro arquivo dela, uma vez por pasta e só se os nomes finais couberem (`rebuildSaturatedFATFolder`, contador em `fat_directory.go`). Arquivos de outras pastas só são reconferidos por hash; arquivos que não são do jogo ficam. Testes: `TestCopyTreeLocalRebuildsSaturatedFATFolderOnce`, `TestCopyTreeLocalGivesUpWhenRebuiltFATFolderStillFull`, `TestFATDirentCount`.
  - Pasta que não cabe no FAT32 nem como nomes finais é recusada **antes de gravar** com `ErrFAT32DirectoryLimit` (nomeia a pasta e a contagem), que troca para provedor ISO/GOD como o limite de 4 GB (`fallback.go::isFAT32LimitError`). O erro 82 restante aparece em português com a causa, em vez de "The directory or file cannot be created". Testes: `TestCheckFATDirectoryLimits`, `TestCopyTreeLocalRejectsOversizedFATFolderBeforeWriting`, `TestLocalWriteErrorTextTranslatesCannotMake`.
  - Relato e análise: [`docs/bugs/open/pipeline-gravacao-local-fragmenta-pasta-fat32-…`](docs/bugs/open/pipeline-gravacao-local-fragmenta-pasta-fat32-ate-o-limite-de-65536-entradas-e-o-rename-falha_2026-10-09T12-00.md).
- **Catálogo mostrava "Falha ao carregar o catálogo … ECONNREFUSED" logo depois de abrir o app, com o backend saudável (`src/electron-app/infrastructure/backendHttp.ts`)**
  - Causa: o backend apaga o `Temp` deixado por uma execução interrompida antes de abrir a porta; com a extração do EA FC 26 (~20 mil arquivos) isso levou 78 s, e o catálogo pediu a lista aos 12 s.
  - Correção: novo `infrastructure/backendReadiness.ts`. Enquanto o backend que o app iniciou não imprime `GODSEND_LISTEN_PORT=`, `backendGetWithStatus`/`backendPost` esperam (até 120 s) e só então leem a porta. Processo encerrado ou prazo vencido liberam a requisição, que mostra o erro real.
  - O backend passa a avisar no log quando começa a limpeza, e o total diz quantos arquivos e quanto tempo levou (`src/server/app/config.go::cleanupStaleScratchDir`).
  - Testes: `tests/unit/backendReadiness.test.cjs` (com controle sem a espera) e prova com o backend real limpando 60 mil arquivos: sem a correção `ECONNREFUSED` em 1,5 s; com ela, HTTP 200 aos 18,5 s.
  - Relato e análise: [`docs/bugs/open/electron-main-catalogo-falha-com-econnrefused-…`](docs/bugs/retest/electron-main-catalogo-falha-com-econnrefused-enquanto-o-backend-ainda-limpa-o-temp-antes-de-abrir-a-porta_2026-10-09T18-46.md).

## [2.12.109] - 2026-10-07

### Added
- **Versão 32 bits publicada (`xboxcompanion32.exe`)** — chamado #157: cliente com Windows 32 bits recebia "Requer Windows 64 bits" e não havia outro link.
  - `build-and-upload.ps1` gera e envia também o portátil `ia32`: `XBOX360Companion/xboxcompanion32.exe` (e na raiz) no R2, `xbox-360-companion-Portable-<versão>-ia32.exe` no HuggingFace. Parâmetros novos `-Arch x64|ia32|all` (padrão `all`) e `-DryRun`.
  - O `version.json` ganha o bloco `ia32` e passa a ser **mesclado** com o publicado: publicar só uma arquitetura preserva o bloco da outra; publicar só `ia32` sem conseguir ler o publicado é recusado (os campos de topo, lidos por todo app x64, viriam vazios).

### Fixed
- **Cópia 32 bits se atualizaria para o x64** (`services/autoUpdateService.ts::selectManifestBuild`): o atualizador usava o link único do `version.json`, que é o x64. Agora a cópia `ia32` só atualiza pelo bloco `ia32`; sem ele, não atualiza. O x64 continua lendo os campos de topo, sem mudança para quem já está instalado.
  - Relato e análise: [`docs/bugs/open/release-companion-32-bits-nao-publicado-e-atualizador-trocaria-pelo-x64_2026-10-07T23-30.md`](docs/bugs/retest/release-companion-32-bits-nao-publicado-e-atualizador-trocaria-pelo-x64_2026-10-07T23-30.md)

## [2.12.108] - 2026-10-07

### Fixed
- **Preparo do pendrive/HD falhava em PC lento com "O Windows ainda está reconhecendo seu pendrive ou HD", com o dispositivo listado e liberado (`infrastructure/windowsUsbDeviceService.ts`, `services/badAvatarUsbService.ts`, `services/fixedBadAvatarPreparationService.ts`, `ipc/badAvatarHandlers.ts`)**:
  - Reports `9527`–`9530` (4 máquinas, 2 já na 2.12.107): nesses PCs cada `powershell.exe` leva 5–8 s (aqui, ~0,5 s), e os prazos da enumeração USB eram fixos (nativa 5 s, física 12 s). A lista sobrevivia graças à nova tentativa e à última lista confiável; o preparo, que só tinha nativa 5 s → física 12 s, falhava com o pendrive presente. O loop de eventos estava livre — não é o bug da varredura síncrona da 2.12.107.
  - **Prazo que acompanha a máquina:** `runPowerShell` mede cada execução bem-sucedida e as enumerações passam a esperar `max(prazo base, 3 × a mais lenta das 5 últimas)`, com teto de 30 s. Só sucesso conta: timeout pode ser travamento de verdade. O probe de integridade (best-effort) e a ejeção ficam com prazo fixo.
  - **Nova tentativa nativa também no preparo** (antes só a lista tinha), com prazo de 12 s em vez de 7 s.
  - **Sem `Add-Type` na enumeração nativa:** o cluster (`allocationUnitBytes`) passa a vir de `fs.promises.statfs` — no Windows o libuv calcula `bsize` com os mesmos números do `GetDiskFreeSpace` (conferido na fonte da v1.52.1 e medido igual em C:\ e D:\). Sem compilar C# a cada chamada, o script caiu de ~770 para ~480 ms nesta máquina. Linhas do fallback `Win32_DiskDrive`, que vinham com cluster 0 e travavam no "unidade de alocação inválida", também ganham o valor.
  - **Sem PowerShell concorrente ao preparo:** enquanto ele roda, a lista da Home e o contador de jogos devolvem a última lista confiável.
  - **Mensagem honesta:** no preparo, prazo estourado com a letra da unidade respondendo diz que o pendrive está conectado e o computador está demorando, sem mandar trocar de porta.
  - **Log:** PowerShell que leva 2 s ou mais grava `powershell (<script>) respondeu em N ms`, e prazo estourado grava `excedeu o prazo de N ms` — o próximo report diz quanto cada máquina leva.
  - **Testes:** `tests/unit/powershellSlowMachine.test.cjs` troca o `powershell.exe` por um processo que responde em 6 s: na 2.12.107 o teste falha em 17 s com a mensagem da foto do cliente; com a correção o preparo encontra o pendrive, e depois de um sucesso lento a revalidação passa numa tentativa só. `usbDriveListCache.test.cjs` prova que a lista não abre PowerShell durante o preparo. Cada correção revertida isoladamente derruba o seu teste.
  - Relato e análise: [`docs/bugs/open/electron-main-powershell-lento-…`](docs/bugs/retest/electron-main-powershell-lento-estoura-prazo-fixo-da-enumeracao-usb-e-preparo-falha-com-pendrive-presente_2026-10-07T20-40.md).

## [2.12.107] - 2026-10-07

### Fixed
- **O portátil (`xboxcompanion.exe`) diz por que não abriu, mostra progresso enquanto prepara o app e precisa de 1,3 GB a menos no disco (`src/electron-app/build/portable.nsi`, `scripts/portable-launcher-hook.js`, `scripts/build-portable.js`, `services/portableLauncherReport.ts`, `app/bootstrap.ts`)**:
  - Chamado #148: cliente com Windows 10/11 baixou o arquivo completo, passou pelo SmartScreen e nada abriu — sem janela, sem mensagem, sem processo, sem telemetria. Foram 1 h 30 de suporte humano sem diagnóstico, e o cliente pediu reembolso.
  - Medido na 2.12.106: o launcher que o electron-builder gera a partir do template dele roda em silêncio e ocupa **3.083 MB** do `%TEMP%` durante todo o uso do app: grava o pacote `.7z` (503 MB), extrai numa pasta intermediária (1.290 MB) e copia tudo de novo para o destino (1.290 MB). O plugin de extração não devolve erro e a única caixa de erro do template tem resposta silenciosa: sem espaço no disco do `%TEMP%` — o C:, mesmo com o `.exe` salvo em outro disco — nada aparece.
  - **Launcher próprio** (`build/portable.nsi`): confere o espaço antes de gravar qualquer coisa e, se faltar, avisa em português quanto está livre, quanto é preciso e quanto liberar; mostra uma janela com barra de progresso desde o primeiro segundo e só a esconde quando a janela do app aparece; extrai o app uma vez, direto no destino, e apaga o pacote em seguida; confere o tamanho extraído e avisa quando o arquivo baixado está danificado ou quando o Windows não consegue iniciar o app.
  - **Números** (mesma máquina, segunda abertura de cada `.exe`): pico no `%TEMP%` de 3.083 para 1.793 MB; com o app aberto, de 3.083 para 1.290 MB; janela do app de 21,1 para 12,2 s. Com o `%TEMP%` num disco de verdade com 782 MB livres, como o do cliente, a 2.12.106 sai sem mostrar nada e a 2.12.107 avisa em 0,3 s, antes de gravar qualquer coisa; com ~1.950 MB livres a 2.12.107 abre normalmente e a 2.12.106 só abre depois de uma segunda extração silenciosa.
  - **Registro no painel:** cada falha grava uma linha em `<pasta do .exe>\godsend-data\launcher-failures.log`; na abertura seguinte, `portableLauncherReport.ts` envia à telemetria (`xbox-360-companion/portable-launcher`) e apaga o arquivo.
  - **Build:** o electron-builder não tem opção para trocar o script do portátil. `scripts/build-portable.js` roda `portable-launcher-hook.js` no lugar do CLI dele; o gancho entrega o nosso script e recusa o build se o template do electron-builder mudar.
  - **Testes:** `tests/unit/portableLauncher.test.cjs` compila o launcher sobre um app de mentira e prova abrir o app repassando o código de saída, a recusa por falta de espaço, o pacote danificado e o app que o Windows não inicia; com as checagens removidas, os três últimos falham. `tests/unit/portableLauncherReport.test.cjs` cobre a leitura do registro.
  - Relato e validação: [chamado #148](docs/bugs/retest/release-portable-extrai-1-35-gb-no-temp-em-silencio-e-nao-abre-sem-avisar-o-motivo_2026-10-06T22-40.md).

### Added
- **Adicionado EA FC 26 Legacy Edition ao catálogo do Xbox 360 Companion com capa dedicada (`cache/hf_xbox360.json`, `cache/hf_.json`, `cache/covers/ea_fc_26_legacy_edition.jpg`, `src/electron-app/services/coverArtService.ts`, `src/electron-app/ipc/browseHandlers.ts`)**:
  - **Catálogo HuggingFace:** Incluído o título `EA FC 26 Legacy Edition` apontando para `https://huggingface.co/datasets/luisluis123/xboxrghgames/resolve/main/EA%20FC%2026%20Legacy%20Edition.zip` (10.98 GiB) nos manifestos locais e em produção na API remota (`emuladores.pythonanywhere.com`).
  - **Capa Customizada:** Como se trata de modificação/lançamento de comunidade indisponível nas fontes oficiais do XboxUnity/Microsoft Store, foi adicionada a resolução e download direto da capa oficial fornecida (`https://down-br.img.susercontent.com/file/br-11134207-820li-mo2rdptzkiyp5c`), persistida em cache local/empacotada em `cache/covers/` e associada ao TitleID curado do FIFA 19 Legacy Edition (`454109F9`).

### Fixed
- **Janela "Não está respondendo" com HD externo cheio, e o falso "O Windows ainda está reconhecendo seu pendrive ou HD" que vinha junto (`localGameScannerService.ts`, `windowsUsbDeviceService.ts`)**:
  - Trata o chamado #133 (reports `9324`/`9325`, v2.12.106): com um HD de biblioteca grande conectado, o processo principal ficava mudo 70–105 s em ciclos, 77% da sessão.
  - **Causa:** a varredura de jogos instalados (`browse:get-installed-games`, consultada a cada 5–7 s pela Home e pelo contador do menu) era toda `fs.*Sync` no processo principal, medindo cada arquivo de cada jogo, e o resultado valia só 15 s. Com o loop de eventos bloqueado, o timer da enumeração de USB vencia antes de o Node entregar a saída do PowerShell que já tinha terminado — reproduzido: filho que termina em 0,4 s, loop bloqueado 6 s, timeout em 2 de 2.
  - **Correção:** a varredura passa a usar `fs.promises` (numa biblioteca sintética de 30 jogos × 1500 arquivos, a maior travada do loop caiu de 5,9 s para 9 ms); a análise de cada jogo e o mapa de nomes são reaproveitados por 10 min (a segunda varredura caiu de 5,5 s para 1 ms), mas a listagem é refeita a cada consulta, então jogo copiado ou apagado aparece em até 15 s como antes; `runPowerShell` dá 1 s de folga a um timer que disparou atrasado antes de declarar timeout. Varredura que levar 1 s ou mais grava `APP_BROWSE` com duração, contagens e a pasta mais lenta.
  - **Não use `fs.*Sync` em `localGameScannerService.ts`.** Relato e análise: [`docs/bugs/open/electron-main-varredura-sincrona-…`](docs/bugs/retest/electron-main-varredura-sincrona-de-jogos-instalados-congela-a-janela-e-gera-falso-timeout-de-usb_2026-10-05T17-25.md).

## [2.12.106] - 2026-09-30

### Fixed
- **FIFA 18 e 86 títulos ZTM acelerados de 85 KB/s para >20 MB/s via dataset HuggingFace CDN e detecção de stall de conexão (`cache/hf_xbox360.json`, `cache/hf_.json`, `src/server/services/cache/rgh_files.go`, `src/server/services/cache/huggingface.go`, `src/server/services/pipeline/huggingface.go`, `src/server/app/config.go`, `src/server/infrastructure/download/progress.go`, `src/server/infrastructure/download/ia.go`, `src/server/services/pipeline/fallback.go`)**:
  - Trata o chamado de lentidão e stall: cliente com FIFA 18 baixando a mais de 12 horas e travado em 62%.
  - **Diagnóstico matemático:** A entrada do catálogo ZTM (`mx360gcpt3-x360-ztm`) apontava para o Internet Archive (`archive.org/download/...`). O Archive.org estrangula conexões diretas em ~80–85 KB/s, levando precisamente 20 horas para baixar os 5,82 GiB do FIFA 18 (e atingindo exatamente 62% em 12 horas). Paralelamente, o dataset HuggingFace oficial `luistiagos/rgh` já continha a release idêntica servida pela CDN global da CloudFront em 20–50 MB/s (concluindo o download em 2 a 4 minutos).
  - **Catálogo e Normalização Canônica:** Criado catálogo embutido `rgh_files.go` mapeando todos os 110 arquivos do dataset `luistiagos/rgh`. Atualizadas as 86 entradas ZTM em `cache/hf_xbox360.json` e `cache/hf_.json` para apontar diretamente para a CDN do HuggingFace. A função `NormalizeHuggingFaceDownloadURL` higieniza qualquer URL de entrada (inclusive vindas da API remota `emuladores.pythonanywhere.com` ou caches salvos em disco) no rebuild, no sanitizador e em tempo de download.
  - **Detecção de Stall de Conexão (Stall Detection):** Adicionado `DownloadStallTimeout = 45 * time.Second` e `ErrDownloadStalled`. As conexões de download (`iaDownloadSingleAttempt` e `IADownloadChunkedParallel`) monitoram a inatividade através de `LastActivity` atômico em `progress.go`. Se uma conexão passar 45s sem transmitir bytes, o contexto HTTP é cancelado com `ErrDownloadStalled` e a transferência é retomada via cabeçalho `Range: bytes=N-` ou alternada pelo fallback (`fallback.go::isDownloadTooSlowError`), impedindo que stalls silenciosos de TCP mantenham a fila bloqueada indefinidamente.
  - Relato e validação: [FIFA 18 download lento e stall no Archive.org](docs/bugs/closed/backend-pipeline-fifa18-ztm-download-lento-stall-archive-org_2026-09-30T14-50.md).

## [2.12.105] - 2026-09-28

### Fixed
- **O GTA V do catálogo volta a ser entregue: disco jogável escolhido pelo executável e disco de instalação aninhado reconhecido (`infrastructure/helpers/helpers.go`, `infrastructure/helpers/multi_disc.go`, `utils/companion_disc.go`, `services/pipeline/local_resilient.go`, `infrastructure/ftp/client.go`, `utils/iso2god.go`, `services/pipeline/huggingface.go`)**:
  - Medido com a 2.12.103 sobre o arquivo real (`Grand.Theft.Auto.5.EUR.X360-ZTM.rar`, 15,4 GB): o job terminava em *"release incompleta"* e nenhum cliente recebia o GTA 5. A release guarda o disco jogável (2 de 2) na raiz e o disco de instalação (1 de 2) numa pasta chamada `Disc2`, **dentro** do jogo, com os quatro pacotes em `Disc2/content/0000000000000000/545408A7/00000002`.
  - `FindXEXFolder` pegava o primeiro `default.xex` em ordem lexical, e `Disc2` vem antes de `default.xex`: o instalador era tomado pelo jogo, e a busca de conteúdo, que pula a pasta do jogo, nunca via os pacotes. Agora, havendo mais de um `default.xex`, vence o que **não** é disco de instalação conhecido (`DiscCompat`/`mandatoryInstallDiscs`, pelo TitleID e número de disco do próprio executável). Com um só candidato, nada muda.
  - Uma pasta dentro do jogo que traz **outro disco do mesmo título** (`utils.CompanionDiscFolders`: mesmo TitleID, outro número de disco) deixa de ser copiada junto com o jogo — na gravação local, no FTP, no pacote manual e na checagem do limite de 4 GB do FAT32 — e passa a ser procurada pelo conteúdo de instalação. Sem isso, o pendrive receberia os ~8 GB do instalador também em `Games`.
  - O teste da 2.12.102 montava os pacotes ao lado do jogo (`hdd1/content`), como a descrição do item no Archive.org sugeria; o arquivo real não é assim. Os testes novos usam o layout medido e falham no código anterior.
  - O banner em caixa do log (`main.go`) estava parado em "v2.12.101"; passa a acompanhar a versão.
  - Relato e validação: [o chamado #85](docs/bugs/open/catalogo-gta5-hf-incompleto-sem-disco-instalacao-trava-boot_2026-09-26T01-05.md).

## [2.12.104] - 2026-09-27

### Fixed
- **Prevenção de capas de outros jogos em títulos com prefixo de marca e normalização de TitleID local (`src/electron-app/services/coverArtService.ts`, `src/electron-app/ipc/browseHandlers.ts`, `src/electron-app/renderer/components/UsbGamesPage.tsx`)**:
  - Corrige [o bug do catálogo](docs/bugs/closed/electron-browse-capa-de-outro-jogo-quando-a-busca-cai-no-titulo-sem-a-marca_2026-09-26T11-24.md) onde "LEGO The Lord of the Rings" exibia a capa de *The Lord of the Rings: War in the North* e "LEGO Marvel Avengers" exibia a de *Marvel Avengers: Battle for Earth*.
  - **Guarda de marca removida:** Candidatos gerados por `stripBrands` agora carregam `requiredBrand`. Em `isValidUnityCoverMatch`, títulos devolvidos por termos com marca removida (ex: `The Lord of the Rings` derivado de `LEGO The Lord of the Rings`) devem estritamente conter a marca original (`"lego"`). Retornos de outras franquias externas são sumariamente descartados. O metadado também protege as buscas de fallback da Microsoft Store e Wikipedia.
  - **Normalização de artigos e possessivos nos datasets locais:** A busca de TitleID local (`iso2god_titles.jsonl`, `xboxdb_browse_pairs.json`, `gist_title_ids.json`) normaliza artigos (`the`, `a`, `an`), sufixos possessivos (`'s` / `s`), entidades HTML (`&#039;`, `&amp;`) e símbolos especiais (`®`, `™`). Com isso, `LEGO The Lord of the Rings` resolve diretamente para `5752081D` e `LEGO Marvel Avengers` para `5752084F`, alocando o TitleID exato no topo dos candidatos (`candidates[0]`) antes de qualquer consulta textual.
  - **Jogos instalados (`UsbGamesPage`):** O componente prefere o TitleID exato da pasta do jogo no pendrive/HD para consultar a capa, recorrendo ao nome do jogo apenas se não houver TitleID ou se a consulta pelo ID falhar.
  - **Purga de cache legado:** Adicionadas chaves de capas previamente corrompidas (`lego_the_lord_of_the_rings`, `lego_lord_of_the_rings`, `lego_marvel_avengers`, `lego_marvel_s_avengers`) a `LEGACY_CORRUPTED_CACHE_PREFIXES` para limpeza automática em disco na inicialização.
  - **Medição ampla de marcas:** Avaliadas todas as 65 entradas de marcas do catálogo contra o XboxUnity. Confirmado que marcas de autores/estúdios (como *Peter Jackson's* e *Sid Meier's*) e publicadores (*Disney*, *Adidas*) necessitam da remoção para casar com os nomes oficiais registrados sem o prefixo (*King Kong*, *Civilization Revolution*, *G-Force*, *miCoach*), ao passo que títulos *LEGO* são 100% adaptações onde a marca é obrigatória. Consultas curtas (ex: `MMA`) também receberam verificação de limites de palavra inteira (`\bMMA\b`) para não casar substrings alheias como *Supreme Commander*.
  - Testes com fixtures reais do XboxUnity e 239 testes de segurança unitários aprovados sem regressões.

## [2.12.103] - 2026-09-26

### Fixed
- **Progresso visível durante a extração de arquivos (`utils/iso2god.go`, `services/pipeline/stage_checkpoint.go`)**:
  - Corrige a fila parada em “extraindo” por vários minutos. ZIP e 7z publicam bytes descompactados e porcentagem; RAR publica bytes e arquivos concluídos sem inventar um total. A contagem avança durante a escrita de um único arquivo grande e usa o formato de porcentagem que a fila já reconhece.
  - Atualizações limitadas a uma por segundo, com início e conclusão garantidos. O estado permanece `Processing`, via `LogStatus`, e 100% só aparece após a validação e gravação dos arquivos. Retentativas reiniciam o contador e arquivos completos reaproveitados também contam.
  - A extração filtrada de ISO usa o mesmo progresso. A conferência SHA-256 dos checkpoints informa os bytes verificados, para não deixar a fila presa na mensagem de extração concluída enquanto relê arquivos grandes.
  - Testes com ZIP, 7z e RAR pequenos, progresso dentro de um arquivo grande, CRC inválido, ISO ausente, total filtrado, retomada e integração com a fila.
  - Relato e validação: [extração sem progresso](docs/bugs/closed/backend-pipeline-extracao-sem-progresso-parece-travada_2026-09-26T11-24.md).

## [2.12.102] - 2026-09-26

### Fixed
- **O disco jogável do GTA V deixa de ser entregue sem o conteúdo de instalação do Disco 1 (`models/compat.go`, `infrastructure/helpers/multi_disc.go`, `services/pipeline/companion_content.go`, `services/cache/huggingface.go`) - v2.12.102**:
  - Trata [o chamado #85](docs/bugs/open/catalogo-gta5-hf-incompleto-sem-disco-instalacao-trava-boot_2026-09-26T01-05.md): a entrada "GTA 5" do catálogo HuggingFace apontava para `GTA 5 (7.61).7z`, que traz só o disco jogável. O job terminava como gravado e o console parava para sempre na tela de carregamento, porque o GTA V não inicia sem os quatro pacotes que o Disco 1 grava em `Content/0000000000000000/545408A7/00000002` (`545408A700000000` a `…0003`).
  - **Catálogo.** A URL incompleta é descartada no rebuild e ao carregar um cache salvo, e "GTA 5" passa a apontar para `Grand.Theft.Auto.5.EUR.X360-ZTM.rar` (Archive.org; exige conta logada, como as demais releases ZTM do catálogo). A descrição do item confirma a árvore `hdd1/content/0000000000000000/545408A7` no arquivo.
  - **Pipeline.** Toda entrega do disco jogável de um título com disco de instalação obrigatório (pasta XEX ou GOD de um arquivo, ISO→GOD, ISO→XEX local) exige o conjunto inteiro no destino. Cada pacote é conferido pelo nome, com TitleID e tipo de conteúdo lidos do cabeçalho e o tamanho comparado ao declarado, o que pega até 1 byte a menos nos pacotes retail. Um arquivo qualquer na pasta, um pacote de outro título ou um conjunto parcial não bastam mais. Um conjunto parcial vindo no arquivo não é gravado por cima do destino, e uma segunda cópia do mesmo conjunto no arquivo (a do disco e a de `hdd1`) não é gravada de novo. Sem o conjunto, o job falha com `release incompleta` e o fallback de provedores segue adiante. A entrega continua, com aviso, quando o destino não pode ser lido, quando é pacote manual ou quando a tarefa do Disco 1 da mesma release ainda está na fila: cada disco Redump é um job separado e eles rodam em qualquer ordem.
  - **No console por FTP, só conta o que o console mostra.** A leitura segue o que `services/content` já tinha aprendido com o Aurora: `CWD` na pasta e `LIST` sem caminho, porque o Aurora ignora ou recusa caminho absoluto, `RETR` pelo nome, pausa entre canais de dados e prazo total de 30 s. Pasta inexistente (550 no `CWD`), pacote fora da listagem e cabeçalho de outro título ou truncado falham o job. Qualquer pedido sem resposta deixa a conferência em aberto e a entrega segue com aviso, sem prender a fila de jobs nem o console. No modo local, outro pendrive montado na mesma letra também deixa a conferência em aberto.
  - **O disco de instalação nunca é cobrado pelo próprio conteúdo.** A exigência só vale para uma pasta com `default.xex` ou estrutura GOD e, nos caminhos de ISO, só depois de `resolveISOInstallType` classificar o disco como jogável. O TitleID vem do executável, nunca do nome do catálogo. A exceção é o tipo XEX forçado, que extrai a ISO do Disco 1 sem classificá-la. Esse caminho já não instalava o conteúdo.
  - **O palpite de TitleID pelo nome passou a casar palavras inteiras.** Por substring, o "v" de "IV", de "Rev 1" e de "DVD1" levava GTA IV, San Andreas e Advance GTA para o GTA V. A mesma troca corrigiu quatro palpites antigos: um addon do Forza 3 tomado pelo Forza 4 por causa do "4" do hexadecimal, BioShock e Borderlands GOTY tomados pelas sequências por causa do "2" de "DVD2", e Mafia III tomado por Mafia II.
  - MGS V e Alien: Isolation ficaram fora da lista de títulos obrigatórios. Sem o conjunto de pacotes verificado, a checagem teria de aceitar qualquer arquivo, que é justamente o defeito corrigido aqui.
  - Regressões: `services/pipeline/install_content_test.go`, `services/pipeline/install_content_ftp_test.go` (servidor FTP falso que se comporta como o Aurora, incluindo `LIST` sem canal de dados e `RETR` que nunca termina), `models/compat_test.go` e `services/cache/refresh_safety_test.go`.
- **Encerramento formal e diagnóstico comprovado de `Fatal Crash Intercepted!` (`docs/bugs/closed/2026-09-05-fatal-crash-intercepted-pendrive-preparado.md`)**:
  - Fecha formalmente o bug com base nos artefatos de telemetria coletados de consoles reais em produção (relatórios 8238, 7734, 7704 e 7608 via `collectConsoleCrashArtifacts`).
  - O pipeline de inicialização, DashLaunch e o hook `XboxCompanionReady.lua` foram comprovados 100% estáveis na carga do Aurora (zero ocorrências de `crashlog.txt` na raiz dos pendrives e logs de inicialização completos).
  - Os crash dumps isolados observados em sessões posteriores decorreram de fatores não relacionados (abertura física da bandeja de DVD pelo usuário e lançamento de contêiner multidisco danificado), e os 26 arquivos de estado estranho do console doador foram eliminados na v2.12.74 (`isForeignConsoleStatePath`).

## [2.12.101] - 2026-09-24

### Added
- **O pendrive preparado entrega sozinho o vestígio da falha do console (`infrastructure/consoleCrashArtifacts.ts`, `services/fixedBadAvatarPreparationService.ts`) - v2.12.96**:
  - Trabalha o passo bloqueante de `docs/bugs/closed/2026-09-05-fatal-crash-intercepted-pendrive-preparado.md`. A 2.12.68 fez o vestígio **existir** — `Dumpfile = Usb:\crashlog.txt` no `launch.ini`, em vez de despejar a exceção só na UART —, mas a chegada dele continuava dependendo de pedir a quem reportou que localizasse dois caminhos à mão e os enviasse. Nenhuma reprodução real chegou assim, e sem dump não dá para dizer sequer **qual** manipulador desenha o banner *Fatal Crash Intercepted!*, quanto mais qual exceção ocorreu.
  - **Agora quem lê é o aplicativo.** Quando o pendrive volta ao PC e uma preparação começa, `collectConsoleCrashArtifacts()` recolhe o `crashlog.txt` da raiz (caminho DashLaunch) e o conteúdo de `Aurora\Data\Logs` (caminho Aurora — `.crash.log`, `.callstack`, `debug.log`), registra o achado no log da sessão e anexa o conteúdo a um reporte de telemetria. O dispositivo é apenas lido: nada é movido, alterado ou apagado.
  - **A leitura roda antes da formatação, e a posição é o ponto todo.** Quem marca **Formatar antes** apagaria o dump antes de ele ser lido, e essa é exatamente a situação de quem está tentando reproduzir a falha. Por isso o manifesto do pacote passou a ser carregado antes do passo de formatação — falhar num manifesto inválido antes de apagar o disco do usuário também é a ordem certa por si só.
  - **Uma cópia do pacote nunca é reportada como reprodução do usuário.** O BadAvatar foi capturado de um console real e traz nove crash dumps daquela máquina; confundi-los com o dump de quem reportou foi o que atrasou este diagnóstico desde o começo. Cada candidato é conferido contra o manifesto por tamanho e SHA-256: o que ainda confere é contado em `bundledCopiesSkipped` e descartado. A checagem é refeita aqui em vez de confiar na quarentena da 2.12.74, que só roda durante uma preparação e só move o que ainda confere.
  - **O arquivo que o console alterou é recolhido de propósito.** O `debug.log` do pacote recebe as linhas do hook a cada boot, então deixa de conferir com o manifesto — e é ele que separa "a divergência de `deviceid` continua viva" (`caminhos recadastrados sem reiniciar`) de "o console está reiniciando sozinho". Por isso `debug.log`/`debug.log.last` são cortados pelo **fim**, e os dumps pelo **começo**, onde ficam o endereço e o módulo da exceção.
  - **Duas portas, porque o conteúdo lido sai da máquina.** Como a varredura roda antes da recusa de sistemas de arquivos que não sejam FAT32, um volume removível em NTFS chega até ela. (a) Nada é lido sem o marcador `.xbox-downloader\ready-to-play-v<N>.marker` — `crashlog.txt` nunca está no manifesto, então a conferência por hash jamais o descartaria, e sem essa porta um pendrive alheio com um arquivo desse nome teria o conteúdo enviado; aceita-se qualquer versão do marcador porque quem tem um dump para entregar preparou o pendrive numa versão anterior. (b) Cada pasta do caminho é conferida antes de ser aberta, então uma junction apontando para fora do dispositivo é recusada em vez de seguida até o disco local — a mesma defesa que `foreignConsoleState.ts` já fazia na mesma árvore.
  - Tetos abaixo dos da telemetria (64 KB por arquivo, 512 KB no total, 12 artefatos, os mais recentes primeiro) e respeito ao kill-switch `errorReporting`: desligado, nada sai da máquina e o log da sessão continua nomeando os arquivos. Diagnóstico nunca interrompe uma preparação — qualquer falha de leitura vira uma linha de log.
  - Coberto por `tests/unit/consoleCrashArtifacts.test.cjs`. **O bug continua aberto**: isto não identifica a causa, apenas faz o artefato que falta chegar sem depender de instrução manual.

### Fixed
- **Falhas do catálogo agora mostram a causa e geram diagnóstico (`BrowsePage.tsx`, `browseHandlers.ts`, `backendHttp.ts`) - v2.12.101**:
  - Fecha [o relato do chamado #73](docs/bugs/closed/browse-falha-comunicacao-backend-oculta-erro-sem-telemetria_2026-09-24T21-30.md): a tela preserva o erro retornado pelo backend, incluindo código, endereço/porta ou status HTTP, e permite tentar novamente. Rejeições IPC também saem do carregamento com mensagem; a biblioteca local não transforma falha do catálogo em lista vazia.
  - `browse:get-games` registra `APP_BROWSE` e envia telemetria pelo serviço existente (respeitando a configuração e a deduplicação), com plataforma, fonte, endpoint e stack. Respostas HTTP de erro não viram nomes de jogos; catálogo vazio e progresso de cache continuam válidos.
  - GET e POST do cliente HTTP usam `127.0.0.1`, coerente com o listener IPv4 do Go. Timeouts e respostas interrompidas preservam diagnóstico e encerram a tentativa.
  - Regressões: `tests/unit/backendHttp.test.cjs`, `tests/unit/browseHandlers.test.cjs` e `tests/electron/browse-errors-smoke.cjs`.
- **A atualização in-app nunca chegava à versão nova: o script desistia de sobrescrever o `.exe` e reabria a versão antiga, sem aviso (`services/autoUpdateService.ts`, `ipc/updateHandlers.ts`, `preload.ts`, `app/bootstrap.ts`, `renderer/components/AppUpdateModal.tsx`, `renderer/App.tsx`) - v2.12.101**:
  - Fecha [`docs/bugs/closed/electron-main-atualizacao-in-app-reabre-a-versao-antiga-sem-aviso_2026-09-24T15-18.md`](docs/bugs/closed/electron-main-atualizacao-in-app-reabre-a-versao-antiga-sem-aviso_2026-09-24T15-18.md) (chamado #72; 11 de 11 aplicações observadas na telemetria voltaram na versão antiga).
  - **A espera era por relógio, e o arquivo é do launcher.** No portable o `xboxcompanion.exe` é o launcher NSIS, que só sai depois do Electron fechar **e** de apagar a pasta extraída de ~1,3 GB. O script esperava 1,5 s + 20 × 500 ms a partir do pedido de saída e relançava o alvo mesmo sem ter copiado. Agora ele espera o pid do Electron e todo processo rodando do próprio alvo (até 180 s), e só então copia. Reproduzido em teste: com o "launcher" vivo por ~14 s, o script antigo esgota as 20 tentativas e deixa o `.exe` antigo; o novo troca o arquivo.
  - **Falha deixou de ser silenciosa.** O script grava `update-result.txt`; antes de fechar, o app grava `update-pending.json`. No boot seguinte, se a versão não mudou, o evento vai para a telemetria (hoje esse defeito tinha zero reports) e o modal abre em erro com o motivo, o botão **Mostrar arquivo baixado** e os passos da atualização manual.
  - **O modal passou a ler o `ok` do `update:apply`.** Uma falha antes do `app.quit()` (ex.: `spawn EPERM`, PowerShell bloqueado) deixava o botão em "Reiniciando..." para sempre. O app agora só fecha depois de o PowerShell realmente iniciar.
  - **Alvo inválido é recusado.** Build empacotada sem `PORTABLE_EXECUTABLE_FILE` e com o exe dentro de `%TEMP%` (a cópia extraída pelo portable, aberta por atalho) não é sobrescrita: o modal orienta a atualização manual.
  - **Limite:** a correção vale a partir desta versão. Quem está numa versão anterior ainda roda o script antigo ao aplicar a 2.12.101 e precisa atualizar manualmente uma vez.
- **O app dizia "já existe um desbloqueio" e convidava a pular a preparação sem nunca conferir o perfil do exploit (`services/badAvatarUsbService.ts`, `services/preparedDeviceState.ts`, `services/preparedUsbDetection.ts`, `services/preparedDeviceCopy.ts`, `services/fixedBadAvatarPreparationService.ts`, `infrastructure/exploitProfile.ts`, `infrastructure/preparationReceipt.ts`, `renderer/components/HomePage.tsx`, `BadAvatarUsbPage.tsx`) - v2.12.99**:
  - Fecha [`docs/bugs/closed/badavatar-usb-service-declara-ja-preparado-sem-conferir-o-perfil-do-exploit_2026-09-23T14-08.md`](docs/bugs/closed/badavatar-usb-service-declara-ja-preparado-sem-conferir-o-perfil-do-exploit_2026-09-23T14-08.md), a causa provada de 3 dos 6 clientes de [`docs/bugs/open/badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20.md`](docs/bugs/open/badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20.md).
  - **A pergunta estava errada, não a resposta.** `checkExistingXboxFolders` respondia "este dispositivo tem alguma pasta de Xbox?" com sete indicadores — e **nenhum** deles é exclusivo do modo Bloqueado/LT: `Content/0000000000000000` é criado pelo baixador de jogos sozinho, `Aurora/` e `launch.ini` saem também de um preparo em modo RGH, e `Games`/`FSD`/`Freestyle`/`default.xex` vêm de pacotes de terceiros. O arquivo que decide se o `ABadAvatar` aparece na tela de perfis — o perfil do exploit, `Content/<XUID>/…` — não era conferido em lugar nenhum. Um cliente leu a tela verde em voz alta para o agente e descobriu 40 minutos depois que a preparação nunca tinha rodado naquele pendrive.
  - **O dano era a navegação, não só o texto.** Com o booleano em `true` o assistente abria em `detect`/`prepared-detected`, pulando a pergunta do modo do console, e oferecia "Pular e ir para o catálogo de jogos" como botão primário. Num console travado ou LT, pular garante que a Aurora nunca vai abrir — sem nenhuma mensagem de erro, e a descoberta acontece na frente da TV.
  - **Estado em vez de booleano.** `UsbDriveInfo.preparedState` (`sem-preparo | jogos-apenas | preparado-rgh | preparado-bloqueado-lt`) substitui `alreadyPrepared`. `preparado-bloqueado-lt` exige o perfil do exploit presente e com o tamanho do manifesto; `preparado-rgh` é o marcador `.xbox-downloader/ready-to-play-v<N>.marker` (qualquer versão) ou `Aurora/default.xex` + `launch.ini` sem o perfil; os sete indicadores antigos passaram a distinguir apenas "tem jogos aqui" de "está vazio".
  - **O XUID vem do manifesto, nunca de uma constante.** `exploitProfileFiles()` expõe os caminhos do perfil a partir do manifesto ativo já validado, porque o XUID pertence ao pacote e muda num `npm run payload:update`. A lista é memorizada (a Home pede os dispositivos a cada 5 s, e validar o manifesto relê 643 entradas), e **manifesto ilegível nunca produz "preparado"**: sem poder conferir, o assistente pergunta o modo do console.
  - **Pular a preparação passou a exigir prova.** `canSkipPreparation()` só abre esse caminho para `preparado-bloqueado-lt`, ou para `preparado-rgh` **com o console RGH declarado pelo usuário** — e esse segundo caso é lido no clique de Avançar, não na varredura de 5 s, que trocaria a tela debaixo de quem acabou de escolher o modo do console.
  - **Os textos deixaram de afirmar o que não foi conferido.** Um só módulo guarda o texto por estado: `jogos-apenas` diz que o dispositivo ainda não foi preparado; `preparado-rgh` diz que tem a Aurora para RGH mas **não** tem o perfil do exploit, e manda preparar de novo em *Xbox Bloqueado ou LT* — em alerta âmbar, não em verde de sucesso.
  - **Recibo do preparo (`.xbox-downloader/preparo.json`)**: modo, data, versão do app e release do pacote, que o marcador de uma linha nunca guardou — é o que faltava para o suporte responder **como** um pendrive foi preparado. Gravado **fora** da escrita transacional e depois dela, de propósito: `planHash` sai do conteúdo do plano e o `transactionId` não, então um timestamp dentro do plano faria toda retomada interrompida falhar com "O diário transacional não pertence ao plano de escrita informado".
  - Coberto por `tests/unit/preparedDeviceState.test.cjs`, `preparedDeviceCopy.test.cjs`, `preparationReceipt.test.cjs` e pelo `preparedUsbDetection.test.cjs` reescrito — com falha deliberada comprovada nos dois casos de campo (pendrive só com jogos baixados, e pendrive preparado em RGH) e no texto original.
- **Discos multi-disco No-GOD (como Assassin's Creed IV Disc 2) eram rejeitados quando solicitados como GOD (`src/server/services/pipeline/disc_layout.go`, `disc_layout_test.go`) - v2.12.99**:
  - Fecha [`docs/bugs/closed/backend-pipeline-disco-no-god-rejeitado-quando-pedido-god_2026-09-22T09-08.md`](docs/bugs/closed/backend-pipeline-disco-no-god-rejeitado-quando-pedido-god_2026-09-22T09-08.md) (erro 8181 na telemetria de produção).
  - **Auto-promoção transparente para XEX**: Quando um disco está catalogado na tabela de compatibilidade com `rec.InstallType == "xex"` (ex: Assassin's Creed IV Disc 2, cujo disco multiplayer não é compatível com o formato GOD), o backend verificava `requested != "xex"` e retornava um erro impeditivo (`este disco nao e compativel com GOD; selecione instalacao XEX`), cancelando o download após baixar até 8 GB de dados.
  - A validação agora confere a integridade do executável e promove automaticamente `resolved = "xex"`, idêntico ao comportamento já existente para discos de conteúdo (`content`), gravando no log da aplicação a resolução automática e procedendo com a extração XEX sem interrupção.
  - Coberto pelo teste unitário `TestResolveISOInstallTypePromotesNoGodDiscToXex` em `disc_layout_test.go`.
- **Navegação para abas BadAvatar e Jogos USB forçava reenumeração física e causava timeout no Windows (`renderer/components/BadAvatarUsbPage.tsx`, `UsbGamesPage.tsx`) - v2.12.99**:
  - Complementa a resolução de [`docs/bugs/closed/enumeracao-usb-timeout-e-dispositivo-mudou-desde-a-selecao_2026-09-08T00-00.md`](docs/bugs/closed/enumeracao-usb-timeout-e-dispositivo-mudou-desde-a-selecao_2026-09-08T00-00.md) (62 erros na telemetria, sendo 21 na v2.12.98).
  - As páginas `BadAvatarUsbPage` e `UsbGamesPage` chamavam `toolsBadAvatarListDrives({ fresh: true })` no mount (`useEffect`), descartando o cache de volumes do backend e disparando scripts do PowerShell com sondagem profunda de integridade a cada troca de tela.
  - Alterado para passar `{ fresh: false }` no mount (aproveitando o cache rápido via `stat()`), reservando `{ fresh: true }` estritamente para o clique manual do usuário nos botões "Atualizar" e "Verificar novamente".
- **Build do Electron não checava tipos do renderer e deixava ReferenceError chegar a produção (`package.json`, `src/electron-app/package.json`, `renderer/components/BadAvatarUsbPage.tsx`, `MainNav.tsx`, `UsbGamesPage.tsx`, `tests/unit/rendererBuildTypecheck.test.cjs`) - v2.12.99**:
  - Fecha `docs/bugs/closed/electron-renderer-build-sem-typecheck-deixa-referenceerror-chegar-a-producao_2026-09-17T02-22.md` (9 crashes na telemetria causados por identificadores não declarados no renderer, como `onOpenUpdateModal`).
  - **O processo de build transpilava sem validar tipagem.** `renderer:build` executava `vite build` diretamente, e `tsc` na raiz do app excluía a pasta `renderer/`. Com isso, `test:safety` e todos os comandos de empacotamento (`build:*`) passavam com sucesso mesmo com erros `TS2304` e incompatibilidades de tipos nos componentes React.
  - **6 erros preexistentes de tipagem zerados no renderer**:
    - `BadAvatarUsbPage.tsx`: adicionados campos opcionais preenchidos pelo processo Main (`needsRepair?`, `healthStatus?`, `operationalStatus?`) à interface `UsbDrive`.
    - `MainNav.tsx`: removida comparação morta `currentPage === "home"` em bloco condicional `{!onHome}` e simplificada atribuição para `variant="default"`.
    - `UsbGamesPage.tsx`: ajustado `variant="default"` no botão de confirmação de exclusão (estilização preservada via classes Tailwind).
  - **Checagem de tipos obrigatória em testes e empacotamento**: criado o script `renderer:typecheck` (`tsc --noEmit -p renderer/tsconfig.json`), integrado como pré-requisito antes de `vite build` em `renderer:build` e como etapa de validação em `test:safety`.
  - Coberto por `tests/unit/rendererBuildTypecheck.test.cjs` e validação de aceitação (falha deliberada comprovada em tempo de build/teste caso haja identificador não declarado).
- **App parado na Home abria PowerShell sem parar e piscava janelas de terminal (`services/badAvatarUsbService.ts`, `ipc/badAvatarHandlers.ts`, `ipc/driveMaintenanceHandlers.ts`, `preload.ts`, `renderer/components/HomePage.tsx`, `BadAvatarUsbPage.tsx`, `UsbGamesPage.tsx`) - v2.12.98**:
  - A Home consulta o pendrive a cada 5 s e o contador de jogos instalados a cada 7 s, inclusive com a janela em segundo plano. No Windows cada consulta de `listFat32UsbDrives()` rodava a enumeração completa: dois ou três `powershell.exe`, mais `csc.exe`/`cvtres.exe` do `Add-Type` e `mountvol.exe`, sem deduplicar chamadas simultâneas (foram medidos quatro PowerShells no mesmo segundo). Em algumas máquinas cada um desses processos pisca uma janela de console, então o app ocioso enchia a tela de terminais.
  - **A lista agora é reaproveitada até um volume montado mudar.** A assinatura é a letra e o número de série de cada raiz, lidos com `stat()` (`dev` é o serial do volume; 26 letras em ~4 ms, sem abrir processo). Formatar gera serial novo e ejetar tira a letra, então os dois reenumeram sozinhos. Só letra inexistente (`ENOENT`) sai da assinatura: um pendrive RAW (novo, ext4, FAT corrompida) tem letra mas `stat` falha, e continua contando — senão ele nunca apareceria para ser formatado. Chamadas simultâneas dividem uma única enumeração, mas quem chega depois de uma invalidação não pega carona na enumeração anterior. O relógio do assentamento é monotônico (`performance.now()`), para um ajuste de hora para trás não religar o polling.
  - **Ação do usuário continua reenumerando.** `tools:badavatar-list-drives` aceita `{ fresh: true }`, enviado só por "Atualizar" (BadAvatar e Jogos no USB, inclusive depois de preparar, ejetar, excluir e reparar) e pela verificação manual da Home. Trava de gravação desligada por software ou uma sonda de integridade que estourou o tempo não mudam letra nem serial, e a mensagem de bloqueio manda justamente clicar em Atualizar. Os polls de 5 s e 7 s continuam no cache.
  - **Volume recém-mudado continua sendo reenumerado por 15 s.** O Windows mostra a letra alguns segundos antes de o Storage Management listar o disco (no log de eventos, a chegada do disco antecede a detecção em ~4 s); guardar essa primeira resposta vazia esconderia o pendrive até reconectar.
  - **Espaço livre e "já preparado" continuam frescos.** `freeBytes` é relido por `statfs` a cada chamada (bate byte a byte com `Get-Volume`), porque downloads para o pendrive não mudam o serial, e `alreadyPrepared` já era recalculado por chamada. O reparo (chkdsk) não muda o serial, então o handler `tools:drive-repair` invalida a lista para o aviso de reparo sumir.
  - A segurança da gravação não muda: preparação, prévia e a revalidação de 10 s continuam chamando `enumerateSafeWindowsUsbDevices` sem cache e conferindo a impressão digital do dispositivo.
  - Coberto por `tests/unit/usbDriveListCache.test.cjs`: falha no código anterior (5 enumerações onde se esperam 3), e também se o volume RAW sair da assinatura ou se uma chamada pós-invalidação reaproveitar a enumeração antiga. Medido no app: 90 s parado na Home, 18 pedidos da lista e nenhum `powershell.exe` (antes, 34 em 100 s).
- **Discos de conteúdo sem executável na raiz da ISO eram recusados antes da checagem de compatibilidade (`src/server/utils/iso2god.go`, `services/pipeline/disc_layout.go`, `digital.go`, `models/compat.go`, `infrastructure/helpers/multi_disc.go`, `interfaces/http/handlers.go`) - v2.12.97**:
  - Fecha `docs/bugs/closed/backend-pipeline-disco-de-conteudo-sem-default-xex-recusado_2026-09-15T11-40.md` (erros 6699 e 6726 na telemetria, falha com `validar tipo do disco: no game executable (default.xex / default.xbe) found in ISO root`).
  - **Diferenciação entre falta de executável e corrupção (`utils/iso2god.go::ErrNoExecutable`)**: `extractExecInfo` agora retorna o erro sentinela `ErrNoExecutable` quando não há `default.xex`/`default.xbe` na raiz. Erros de partição XGD ou descritor de volume XDVDFS continuam sendo tratados como corrupção estrutural da imagem.
  - **Resolução de instalação de conteúdo sem executável (`services/pipeline/disc_layout.go`)**: `resolveISOInstallType` trata `ErrNoExecutable` com `info` inicial vazio e permite que `ProbeISOInstallLayout` + `GuessTitleIDFromMultiDiscName` + `DiscNumberFromName` decidam. Se a tabela de compatibilidade ou o layout do disco indicarem `content`, a ISO é aceita como disco de conteúdo. A recusa por falta de executável é mantida caso o disco não traga conteúdo instalável nem registro de compatibilidade como `content`, e pedidos explícitos de `xex` são bloqueados.
  - **Suporte end-to-end e resiliência a ponteiro nulo (`services/pipeline/digital.go`, `utils/iso2god.go`)**: `processContentInstallFromISO` aceita `ErrNoExecutable`, derivando Title ID do conteúdo ou do nome da mídia e populando `info.DiscNumber`/`info.DiscCount`. `ProbeISOInstallLayout`, `ExtractXDVDFSContentToDir` e `ProbeContentPackageTitleID` foram tornados seguros contra `info == nil` e `info.TitleID == 0`.
  - **Reconhecimento de `(Disco N)` em Português/Espanhol (`models/compat.go`, `infrastructure/helpers/multi_disc.go`)**: `discTagPattern`, `discTrailingPattern`, `discSubtitlePattern` e `genericDiscFolderName` agora aceitam `(Disco N)` e `(Disco N de M)`. Títulos como `Batman - Arkham Origins (Brazil) (En,Es,Pt) (Disco 2)` agora resolvem `DiscNumber = 2`, agrupam-se com o Disco 1 e casam com a tabela de compatibilidade.
  - Coberto por testes automatizados em `compat_test.go`, `god_validate_test.go` e `disc_layout_test.go`.
- **Os cinco pontos restantes de extracao nunca invalidavam o arquivo corrompido, e a telemetria titulava o defeito com a mensagem errada (`services/pipeline/rom.go`, `minerva.go`, `fallback.go`) - v2.12.97**:
  - Fecha `docs/bugs/closed/backend-pipeline-arquivo-corrompido-reaproveitado-do-cache_2026-09-12T12-24.md`. A 2.12.94 tinha ligado `invalidateDownloadedArchiveOnCorruptExtract` em HuggingFace, IA generico, IA digital e Redump/ISO, mas cinco chamadas de `extractArchiveResilient` ficaram de fora — e nelas o mesmo arquivo ruim continuava sendo reaproveitado a cada tentativa.
  - **ROM/EdgeEmu tinha o defeito identico ao do bug original.** Em modo local `zipPath` e `Ready/<jogo>/.source_rom.zip`, baixado por `DownloadWithProgress` (que grava o marcador de conclusao com o SHA-256 do proprio arquivo) e retido sem `defer os.Remove`. Um `zip: checksum error` devolvia o erro direto, entao o ZIP corrompido ficava no cache com hash que batia consigo mesmo.
  - **Minerva e pior que o cache de HTTP: reaproveita por tamanho.** `DownloadViaTorrent` aceita `destDir/<arquivo>` quando so o `os.Stat` bate com `fileSize` (`torrent.go:396`) — nem hash existe —, e em modo local `cleanupTorrentScratchAfterRun` preserva o `torrentDir` enquanto o job nao chega a `Ready`. Os quatro pontos de extracao do Minerva (XEX, ISO, generico, digital) agora invalidam o arquivo em erro de integridade, o que basta para o proximo `os.Stat` falhar e o aria2c rebaixar.
  - **O titulo da telemetria escondia a causa em vez de mostra-la.** O reporte usava `lastErr`, que e quase sempre o ultimo provedor da cadeia dizendo `jogo nao encontrado no catalogo`. Foi assim que quatro ocorrencias de `rardecode: bad file checksum` no HuggingFace foram arquivadas sob a mensagem do Minerva, agrupadas pela mensagem errada. O titulo passa a citar o primeiro erro que **nao** e ausencia de catalogo, com o nome do provedor; `providerErrors` continua indo integral nos logs.
  - Coberto por `TestExtractionErrorClassificationsDoNotOverlap`, que trava a invariante de que a correcao depende: nenhuma mensagem de integridade pode ser lida como falha de armazenamento (viraria halt de dispositivo, preservando o arquivo ruim para sempre) e nenhuma mensagem de armazenamento pode ser lida como integridade (apagaria um download integro de varios GB por causa de disco cheio).
- **Download em modo local ignorava o volume mais folgado e estourava a partição do sistema (`src/server/app/app.go`, `config.go`, `services/pipeline/workspace.go`, `huggingface.go`, `pipeline.go`, `digital.go`, `rom.go`, `minerva.go`, `content.go`, `services/local/scanner.go`, `interfaces/http/handlers.go`) - v2.12.96**:
  - Fecha `docs/bugs/closed/2026-09-06-fallback-abortado-por-erro-classificado-como-dispositivo-local.md` (item 7, o último item em aberto do incidente de classificação de dispositivo local).
  - **Alocação de staging no volume com mais espaço livre (`App.ReadyDir` / `GetReadyDir`)**: em modo local (USB/pendrive), o `archivePath` do download de arquivos grandes (.source* de 5 a 10 GB) era derivado de `ToolsDir/Ready/<jogo>`, fixo no drive do aplicativo (`C:`). Quando `C:` tinha pouco espaço livre, o download falhava com falso erro de espaço insuficiente no armazenamento temporário, mesmo com centenas de GBs livres em outro volume fixo (`D:`). O diretório `ReadyDir` agora acompanha a auto-seleção de `bestFixedVolume()` e passa a residir em `godsend-temp/ready` na partição mais folgada.
  - **Preservação de retenção e resiliência local**: a retenção de downloads concluídos fora do scratch transiente (`cleanupGameScratch`), a sobrevivência do arquivo baixado íntegro em caso de falha de escrita no USB (`State == "Error"`), a limpeza pontual nos 28 locais com `os.RemoveAll(gameDir)` e a limpeza de diretórios vazios (`CleanupEmptyReadyDirs`) permanecem totalmente garantidas.
  - **Retrocompatibilidade e tolerância a falhas**: `resolveLocalSourceArchive()` reutiliza downloads completos pré-existentes na pasta legada `ToolsDir/Ready`; `EnsureWorkingVolume()` reverte `ReadyDir` para `ToolsDir/Ready` se o volume secundário for desconectado durante a sessão; `handleFileServe` serve arquivos com fallback para a pasta legada.
  - Coberto por novos testes automatizados em `scratch_test.go` (`TestGetReadyDirDefaultsAndExplicit`, `TestEnsureWorkingVolumeRevertsReadyDir`) e `local_resilient_test.go` (`TestResolveLocalSourceArchivePrefersActiveReadyDir`).
- **Volume de trabalho auto-selecionado sumia e derrubava o backend ou todos os jobs da sessão (`src/server/app/staging_windows.go`, `staging_other.go`, `config.go`, `app.go`, `services/pipeline/fallback.go`, `pipeline.go`, `rom.go`) - v2.12.95**:
  - Fecha `docs/bugs/closed/backend-volume-temp-autoselecionado-indisponivel-derruba-backend_2026-09-13T15-59.md` (11 reports de produção, crash de boot com `os.Exit(1)` e 10 jobs falhando em sequência).
  - **Exclusão de barramentos USB na auto-seleção de volume (`staging_windows.go`, `staging_other.go`)**: `isExternalOrUSBBus()` consulta `IOCTL_STORAGE_QUERY_PROPERTY` para `STORAGE_DEVICE_DESCRIPTOR` (verificando `BusTypeUsb`, `BusType1394`, `BusTypeSd`, `BusTypeMmc` e `removable`). O Windows reporta HDs/SSDs externos USB como `DRIVE_FIXED`, o que burlava o filtro anterior; `bestFixedVolume()` agora ignora estritamente qualquer volume em barramento USB, evitando que discos externos que podem dormir ou ser desconectados sejam escolhidos como scratch.
  - **Tolerância a falhas no boot (`app/config.go::SetupPaths`)**: se um volume auto-selecionado falhar na marcação de dono (`markScratchOwner`, ex.: disco removido ou com `The device is not ready`), `SetupPaths` não aborta com erro fatal: registra aviso e reverte imediatamente `TempDir` e `TorrentTempDir` para `ToolsDir/Temp`. Apenas falhas no próprio disco do app (`ToolsDir`) ou em caminhos explicitamente definidos pelo usuário (`GODSEND_TORRENT_TEMP`) são fatais.
  - **Revalidação de volume de trabalho por job (`app/app.go::EnsureWorkingVolume`, `AcquireGameJob`, `services/pipeline/`)**: se um volume temporário for desconectado durante a sessão, `EnsureWorkingVolume()` testa a escrita no início de cada job (`AcquireGameJob`, `ProcessGameWithFallback`, etc.) e reverte para `ToolsDir/Temp` com aviso, impedindo que a queda de um disco derrube todos os jobs subsequentes da fila.
  - Coberto por testes automatizados em `staging_windows_test.go` e `scratch_test.go`.
- **Múltiplas instâncias do aplicativo abriam simultaneamente e conflitavam por USB, fila, scratch e binários (`src/electron-app/main.ts`, `app/bootstrap.ts`, `app/window.ts`, `package.json`, `src/server/app/homelock.go`, `homelock_windows.go`, `homelock_other.go`, `config.go`, `queue_resume.go`, `main.go`) - v2.12.95**:
  - Fecha `docs/bugs/closed/electron-main-multiplas-instancias-sem-single-instance-lock_2026-09-15T14-44.md` (184 erros reportados na telemetria, pico de até 17 instâncias simultâneas na mesma máquina). O usuário fechava no X (indo para a bandeja) e abria o executável de novo, ou clicava várias vezes no executável portátil durante a descompactação silenciosa, gerando múltiplos processos concorrentes.
  - **Trava de instância única no Electron (`main.ts`, `bootstrap.ts`, `window.ts`)**: `main.ts` agora solicita `app.requestSingleInstanceLock()` imediatamente após fixar `userData`. Se outra instância já estiver rodando, o processo encerra imediatamente via `app.quit()`. Na instância primária, o evento `second-instance` invoca `focusMainWindow()`, que restaura a janela caso minimizada, desoculta-a caso oculta na bandeja (`close-to-tray`) e dá foco no primeiro plano.
  - **Trava exclusiva sobre `GODSEND_HOME` no backend Go (`app/homelock.go`, `homelock_windows.go`, `homelock_other.go`)**: para proteger contra execuções manuais ou instâncias antigas sem trava, `*App.AcquireHomeLock()` cria e trava exclusivamente `.godsend.lock` via `LockFileEx` no Windows (offset 4096 com `LOCKFILE_EXCLUSIVE_LOCK | LOCKFILE_FAIL_IMMEDIATELY`) e `syscall.Flock` no POSIX. O kernel do SO libera a trava automaticamente mesmo em crash. `SetupPaths()` recusa inicialização se o diretório já estiver travado, informando o PID ativo; `ResumeQueuedJobs()` e o restore de FTP checam `HasHomeLock()`.
  - **Posse de scratch não é mais roubada de processo ativo (`app/config.go::markScratchOwner`)**: `markScratchOwner` confere se `.godsend-owner.pid` existe e aponta para um processo ainda vivo (`processIsRunning(pid)` e `pid != os.Getpid()`). Se estiver vivo, a posse não é sobrescrita, impedindo que a limpeza stale apague os arquivos de trabalho de um backend ativo.
  - **Isolamento de extração no portátil (`src/electron-app/package.json`)**: alterado `unpackDirName` para `true` no alvo `portable`. Evita o defeito do electron-builder onde `false` definia uma pasta com ksuid fixo em `%TEMP%`, garantindo que cada execução descompacte em `$PLUGINSDIR\app` isolado e que uma instância ao fechar ou abrir não apague binários (`aria2c.exe`) de outra.
  - Coberto por `tests/unit/singleInstance.test.cjs` no Electron e `app/homelock_test.go` no backend Go.
- **Falha ao criar a pasta de logs derrubava o app e impedia o backend de subir (`infrastructure/serverLog.ts`, `app/bootstrap.ts`) - v2.12.95**:
  - Fecha `docs/bugs/closed/electron-main-falha-na-pasta-de-logs-impede-backend-de-subir_2026-09-13T15-59.md` (errors 6274/6275 e 6642/6643, duas maquinas em dois dias). O usuario via o dialogo "GODsend crashed" e o backend **nunca era iniciado** - porque nao deu para escrever uma linha de log.
  - **`getLogInfo()` fazia I/O.** Ele chamava `ensureLogDir()`, que e um `fs.mkdirSync` puro, e deixava a excecao subir. As funcoes de gravacao (`appendLine`, `appendBackendSessionStart`, `appendBackendSessionEnd`, `openLogsFolder`) sempre protegeram o `mkdir` com `try/catch`; so o getter de caminhos nao protegia. Agora `getLogInfo()` e um getter puro: devolve `logsDirectory` e `currentLogFile` sem tocar no disco, e a criacao da pasta fica com quem grava - que ja tolera a falha.
  - **Por isso uma pasta opcional parava o app.** `startGodsend()` chamava `getLogInfo().logsDirectory` so para imprimir a linha `[INFO] Server logs: ...`, **antes** do `spawn` do backend; como ele roda dentro de `webContents.once("did-finish-load")`, a excecao virava `uncaughtException`. O mesmo `getLogInfo()` ainda aparecia no `app ready` (`bootstrap.ts`), no handler `logs:get-info` (que repassava o erro ao renderer, virando um `unhandledrejection` em `main.tsx`) e dentro do proprio handler de crash, que tentava citar o arquivo de log no dialogo e lancava de novo.
  - **A causa ambiental continua sendo ambiental.** `mkdirSync(..., { recursive: true })` so da `ENOENT` numa pasta ja existente se um componente do caminho sumiu naquele instante (`Downloads` redirecionado para um volume que caiu, sincronizacao em nuvem, limpeza de terceiros) - e o mesmo processo tinha chamado `getLogInfo()` com sucesso segundos antes. Nao da para impedir que o volume caia; da para nao derrubar o aplicativo por causa disso.
  - **Subir o backend passou a ter um unico ponto de entrada protegido** (`services/backendClient.ts`). `startGodsendSafely()` registra a excecao no log, reporta a telemetria e mostra `[ERROR] Could not start the backend: ...` no painel de saida, em vez de matar o processo principal com o backend parado. `startGodsend()` deixou de ser exportado, entao nao ha como chamar a versao desprotegida de fora.
  - **O `did-finish-load` nao era o unico chamador desprotegido.** `restartGodsendIfRunning()` chamava `startGodsend()` dentro de um `setTimeout` - e excecao em callback de timer tambem e `uncaughtException` fatal -, e as 16 opcoes de configuracao que reiniciam o backend (`ipc/configHandlers.ts`) passam por ali. Os handlers IPC `godsend:start` e `godsend:restart` tinham o mesmo furo, com o erro virando `unhandledrejection` no renderer. Os quatro agora passam pelo guard.
  - Coberto por `tests/unit/serverLogResilience.test.cjs`: com `fs.mkdirSync` lancando `ENOENT`, `getLogInfo()` devolve os caminhos, nenhuma funcao de gravacao lanca e `openLogsFolder()` reporta o erro no retorno.
- **Arquivo baixado corrompido ficava preso no cache e falhava igual em toda tentativa (`infrastructure/download/ia.go`, `services/pipeline/archive_cache.go`, `huggingface.go`, `digital.go`, `pipeline.go`) - v2.12.94**:
  - Fecha `docs/bugs/closed/backend-pipeline-arquivo-corrompido-reaproveitado-do-cache_2026-09-12T12-24.md`. Quando a extracao prova corrupcao de integridade (`rardecode: bad file checksum`, CRC/ZIP/7z invalido, arquivo extraido incompleto), o pipeline agora remove o arquivo retido, o marcador `.xbox-companion-complete.json` e o checkpoint de resume. A proxima tentativa baixa de novo em vez de reutilizar bytes ruins que tinham hash de si mesmos.
  - A limpeza e deliberadamente estreita: erro de disco cheio, permissao, I/O local ou destino desconectado continua preservando o download, porque outro download nao corrige armazenamento local.
  - O mesmo mecanismo vale para HuggingFace, IA generico, IA digital e Redump/XEX/ISO em modo local, todos os pontos que preservam `.source*` fora do scratch transiente.
  - Um marcador `.corrupt-redownloaded` limita a uma rebaixada: se o arquivo baixado novamente falhar igual, a mensagem passa a apontar origem possivelmente corrompida no catalogo, e o arquivo invalido tambem e removido para nao virar loop de cache.
  - Coberto por testes que garantem a remocao de arquivo + markers em erro de integridade e a preservacao do download em erro de armazenamento.
- **Disco cheio do PC era relatado como "Falha no dispositivo local", e so parava a fila em modo pendrive (`services/pipeline/local_resilient.go`, `stage_checkpoint.go`, `fallback.go`) - v2.12.93**:
  - Fecha os itens 3, 6 e 8 de `docs/bugs/closed/2026-09-06-fallback-abortado-por-erro-classificado-como-dispositivo-local.md`. Os itens 1, 2, 4 e 5 ja tinham sido fechados na 2.12.73; o item 7 continua aberto, agora com medicao nova (ver abaixo), e por isso o arquivo fica em `open/` (movido para `closed/` na 2.12.96, quando o item 7 fechou).
  - **Extracao e conversao GOD tambem rodam no disco do PC, e tambem diziam "dispositivo local".** `outputRoot()` devolve `s.App.TempDir` incondicionalmente, e foi confirmado que **todo** `godDir` e `extDir` do projeto sai dali (`pipeline.go:137,297`, `digital.go:254`, `minerva.go:155,200`) - a conversao GOD, o passo que mais consome disco, incluida. So a fase `download-*` era marcada como falha do PC; nas outras o usuario era mandado conferir o pendrive por causa de um disco cheio em `C:`. A classificacao agora cobre `download-*`, `extract-*` e `convert-*`.
  - **Em modo FTP o mesmo disco cheio nao parava nada.** A classificacao exigia `Mode == "local"` logo na primeira linha, entao em modo FTP o erro caia no `recordError` e a cadeia seguia para `ia` e `minerva` - enchendo o **mesmo** disco mais duas vezes antes de falhar igual. Nenhum dos dois comportamentos tinha sido decidido de proposito. O volume de trabalho e o mesmo nos dois modos, entao a cadeia agora para em todos eles.
  - **E a mensagem parou de culpar hardware que nao existe.** `ErrLocalStaging` nao vem mais embrulhado em `ErrLocalDelivery`: em modo FTP nao ha dispositivo local nenhum, e "falha no dispositivo local" era simplesmente falso. Quem decide a parada e `isLocalStorageHalt`, que aceita as duas sentinelas - o disco do PC e o dispositivo de destino continuam parando a fila, cada um com o seu texto.
  - **`%v` deixou de achatar o erro original.** As duas construcoes de `classifyLocalStorageFailure` e as duas de `runDirectoryStage` passaram para `%w`. Com `%v`, qualquer sentinela abaixo da classificacao ficava invisivel para `errors.Is` - hoje `ErrJobCancelled` nao casa nenhum fragmento de armazenamento, mas bastaria uma mensagem carregar "acesso negado" para um cancelamento do usuario ser relatado como disco cheio, e `fallback.go` decide pelo `errors.Is`, nao pelo texto.
  - **`os.MkdirAll` com disco cheio e a falha identica vinda de `action()` seguiam caminhos diferentes.** `stage_checkpoint.go` construia `ErrLocalDelivery` a mao em dois pontos, sem passar pelo classificador - entao o filtro de rede da 2.12.73 tambem nao valia ali. Os dois pontos agora chamam `classifyLocalStorageFailure`, e a ramificacao redundante que so existia para o modo local saiu.
  - Coberto por quatro testes: a simetria entre modos, as quatro fases que rodam no disco do PC, a sobrevivencia das sentinelas ao `errors.Is`/`errors.As`, e a fase de extracao apontando o disco certo. `TestIsNetworkErrorSeparatesDiskFromSocket` continua travando a armadilha do filtro de rede.
  - **Item 7 (`archivePath` do modo local ignora o volume mais folgado) segue aberto**, com a estimativa corrigida no arquivo do bug: nao sao os 2 pontos de troca de caminho que o relatorio original contava, e sim 5 (`huggingface.go`, `pipeline.go`, `digital.go` x2, `rom.go`), e tirar o arquivo de `ToolsDir/Ready` exige mexer nos 28 `os.RemoveAll(gameDir)` que hoje o limpam - `ProcessHuggingFaceGame` e `ProcessDigital` nao passam por `cleanupCompletedLocalScratch`. Alem disso `protectedScratchPaths` nao protege job em estado `Error`, que e exatamente o estado em que esta falha deixa a fila: mover o arquivo para `TempDir` faria o download de varios GB ser apagado no proximo boot do aplicativo.
- **O hook do Aurora podia reiniciar o console a cada boot do pendrive preparado (`infrastructure/readyToPlayConfiguration.ts`) - v2.12.92**:
  - Trabalha o candidato 2 de `docs/bugs/closed/2026-09-05-fatal-crash-intercepted-pendrive-preparado.md`. O `Aurora.Restart()` do `XboxCompanionReady.lua` e deliberado - os scan paths so valem na inicializacao seguinte -, mas ele era disparado por `changed`, e nada garantia que `changed` fosse falso no boot seguinte. Um cadastro que se repetisse virava reinicio a cada boot: para o usuario, o console reiniciando ou travando logo ao inserir o pendrive.
  - **Uma divergencia estava documentada no proprio pacote.** Em `Aurora/Data/Logs/debug.log`, o mesmo dispositivo e montado como `\??\Usb0:` com o serial fisico e como `\??\Game:` com esse serial prefixado por `_`. O script ja tinha `normalizedSerial` e o usava para correlacionar o mount `Game:`, mas comparava `deviceid` por igualdade crua em `ensureScanPath` - inconsistencia dentro do mesmo arquivo, que fazia a linha ja gravada parecer de outro aparelho. A comparacao agora e normalizada.
  - **O laco deixou de ser possivel, nao so improvavel.** Antes de reiniciar, o hook grava `.xbox-downloader/ready-to-play-v4.restart` no pendrive e confere a gravacao relendo o arquivo; se o cadastro se repetir no boot seguinte - por essa causa ou por outra ainda desconhecida -, a marca ja existe e ele desiste do reinicio, registrando `caminhos recadastrados sem reiniciar` no `debug.log`. Um boot que encontra o banco correto apaga a marca, devolvendo o direito a um reinicio caso o Aurora recrie o banco. O pior caso passa a ser "os jogos podem nao aparecer sem um reinicio manual", com rastro no log.
  - Nada disso prova que o laco causava o banner **Fatal Crash Intercepted!**: o bug continua aberto e ainda depende de um dump de reproducao real. O que mudou e que o `debug.log` agora separa "a divergencia existe" de "o console esta reiniciando sozinho".
  - **`READY_TO_PLAY_CONFIGURATION_VERSION` passa de `3` para `4`**, pelo mesmo motivo da 2.12.68: os bytes gerados mudaram e `verifyTransactionJournalAgainstPlan` recusaria o diario antigo do pendrive sob o mesmo `transactionId`. O marcador gravado passa a ser `.xbox-downloader/ready-to-play-v4.marker`; o `v3` de uma preparacao anterior fica no dispositivo sem uso.
- **Fallback e Catalogo Online entregavam a release de outro pais, e juntavam jogos diferentes numa entrada so (`services/cache/matching.go`, `interfaces/http/handlers.go`) - v2.12.91**:
  - Fecha o que restava no codigo do bug `docs/bugs/closed/2026-08-09-fallback-huggingface-archive-minerva.md`. A cadeia `huggingface -> ia -> minerva` ja resolvia todo titulo publicado (sonda sobre os caches empacotados: nenhum titulo sem provedor, nenhum provedor que tem o jogo e nao resolve o nome disparado), mas o casamento de variantes introduzido la tinha defeitos proprios.
  - **Pedido sem regiao caia na release de um pais so.** O nome que o HuggingFace publica nao tem regiao ("Red Dead Redemption"); quando o HF falhava, IA e Minerva escolhiam a variante com **menos tags** - `(Japan)`, `(Russia)`, `(Germany)` - com `(USA, Europe) (En,...)` no mesmo catalogo. Medido: 226 titulos no IA e 269 no Minerva. Agora um pedido que nao fixa regiao nem idioma prefere release em ingles ou portugues - pela lista de idiomas quando ela existe (`(Europe) (It,Pl,Ru)` nao conta como ingles), pela regiao so quando nao ha lista - sem trocar de disco. Pedido que nomeia a regiao continua com ela.
  - **Demo, beta e promo nao ganham mais do jogo retail** quando o pedido nao os pede. Continuam alcancaveis quando sao a unica variante.
  - **O Catalogo Online listava a primeira variante em ordem alfabetica**, e `(Japan)`/`(Russia)` vem antes de `(USA)`. Como o nome listado e o que o `/trigger` recebe, o jogo era listado e baixado na versao de outro pais (115 titulos). Agora, dentro do provedor dono do titulo, fica a variante que o fallback baixaria; o dono continua sendo o primeiro provedor da prioridade.
  - **Titulo com ponto era cortado no ultimo ponto.** `filepath.Ext` tratava `. Raw 2011 (USA, Europe)` como extensao, e `WWE SmackDown vs. Raw 2007...2011` viravam uma chave so - assim como `F.E.A.R. 2`/`3`, os quatro `MX vs. ATV`, `Plants vs. Zombies` e `Garden Warfare`, `L.A. Noire` e a `Complete Edition`: 19 chaves fundindo jogos diferentes. O catalogo mostrava um e escondia os outros, e o fallback pontuava todos como igualdade exata e podia baixar outro jogo. Agora so `.zip`, `.7z`, `.rar` e `.iso` sao removidos.
  - Medicao final sobre os caches empacotados:
    - pedido sem regiao caindo em release de outro pais com a release em ingles no mesmo provedor: 226 -> 0 no IA e 269 -> 0 no Minerva;
    - listagem na variante errada dentro do provedor: 115 -> 0;
    - chaves que fundiam jogos diferentes: 19 -> 0, e o Catalogo Online passou de 2964 para 2986 titulos (22 jogos que estavam escondidos);
    - os 9 jogos do print resolvem em todos os provedores que os tem, e `Aliens vs Predator`, que nao casava no HuggingFace, agora casa.
  - Regressoes em `matching_test.go` e `browse_unified_test.go`. O teste do browse foi verificado por mutacao: sem a guarda de provedor no merge, ele falha.
- **Midia de demo era baixada e instalada junto com o jogo, sem ninguem pedir (`models/compat.go`, `compat_test.go`) - v2.12.90**:
  - `discSubtitlePattern` casa uma palavra-chave de papel de disco em **qualquer lugar** do grupo entre parenteses. `(Multiplayer Demo)` contem `Multiplayer`, entao era removido como se fosse papel de disco: `NBA 2K (USA) (Multiplayer Demo)` virava `NBA 2K (USA)`, o mesmo titulo de release da linha retail. Dai em diante o demo era um irmao legitimo para o `FindCompanionDiscs`, e o `enqueueCompanions` - que nao tem filtro nenhum - baixava e instalava a midia junto com o jogo.
  - Medido antes da correcao: `FindCompanionDiscs("NBA 2K (USA)", [retail, demo])` devolvia **as duas linhas**. Depois, devolve so a retail.
  - **Correcao:** grupo que nomeia midia nao-retail (`demo`, `beta`, `trial`, `preview`) deixa de ser tratado como papel de disco e **sobrevive no titulo**, que e o que distingue as duas linhas. `beta`/`trial`/`preview` entraram junto porque sao o mesmo defeito, nao escopo novo: `(Multiplayer Beta)` falhava exatamente como `(Multiplayer Demo)`.
  - Um `(Demo)` sozinho **nunca teve o bug** e continua igual: sem palavra-chave de papel, o grupo ja sobrevivia ao titulo. So a combinacao com papel de disco quebrava.
  - **O demo nao sumiu do catalogo.** Ele continua navegavel e baixavel por si; o que mudou e que parou de entrar de carona na release e de contar para o conjunto de discos.
  - Coberto por dois testes que se equilibram: um prova que a midia nao-retail nao vira disco companion, o outro prova que o corte de papel de disco de que as releases multi-disco reais dependem continua funcionando (`(Disc 1) (Install)` e `(Disc 2) (Play)` do GTA V ainda colapsam no mesmo titulo, e `(Triple Pack)` continua sobrevivendo).
- **O Defender barrava a formatacao antes de ela comecar: "Alteracoes nao autorizadas bloqueadas ... impediu \Device...\fat32format.exe de fazer alteracoes na memoria" (`fat32Format.ts`, `fat32FormatGuard.test.cjs`) - v2.12.89**:
  - Print de um cliente, na tela da Seguranca do Windows. **Nao e o mesmo bloqueio da 2.12.88**: ali a causa era nossa (a pre-formatacao NTFS entregue ao `fat32format`), aqui e o **acesso controlado a pastas** - a protecao contra ransomware do Defender, que barra aplicativo nao confiavel de escrever setores direto num volume. O `fat32format.exe` e binario de terceiro sem assinatura conhecida do Defender e faz exatamente isso. O sintoma que chega ao nosso codigo e o mesmo `GetLastError()=5`, e por isso o conserto da 2.12.88 sozinho nao destravaria a maquina deste cliente.
  - **A formatacao passou a se desbloquear sozinha.** Antes de formatar, o script elevado le `(Get-MpPreference).EnableControlledFolderAccess`; nos modos que realmente bloqueiam (1 = ligado, 3 = so bloqueio de disco; 2 e 4 sao auditoria e deixam a escrita passar) ele poe o caminho do `fat32format.exe` em `ControlledFolderAccessAllowedApplications` e **retira ao final**. O cliente nao precisa achar a tela da Seguranca do Windows nem saber o que e acesso controlado a pastas.
  - **A liberacao e temporaria de verdade, inclusive quando a formatacao falha.** A retirada fica num `finally` porque o `catch` do script faz `exit 1`; foi verificado nesta maquina que o PowerShell roda o `finally` antes de efetivar esse `exit` (script de prova: imprimiu `FINALLY RODOU` e preservou o codigo de saida 7). Sem isso, uma formatacao malsucedida deixaria um executavel de terceiro permanentemente liberado na protecao contra ransomware do usuario - o tipo de coisa que ninguem lembra de desfazer.
  - **Nada e desligado globalmente, e uma sobra de execucao anterior e adotada em vez de virar permanente.** `Set-MpPreference` nao e chamado em lugar nenhum: a protecao continua ligada e so o nosso executavel e excecionado. O flag `$script:cfaAllowlistAdded` vive so no processo elevado, entao uma execucao morta antes do `finally` (queda de energia, processo derrubado) deixaria a entrada na lista - e, pior, toda execucao seguinte a veria como preexistente e nunca a retiraria, exatamente o cenario que esta correcao existe para evitar. Por isso, encontrar o nosso `fat32format.exe` ja na lista faz o script **adotar** a entrada e retira-la no fim: o estado final e sempre “fora da lista”. A contrapartida assumida: quem tiver liberado esse mesmo caminho a mao perde a liberacao - e nao precisa mais dela, porque agora e automatica.
  - **Defender gerenciado por politica deixou de ser beco sem saida.** Quando o `Add-MpPreference` falha (tipico de maquina com GPO/Intune), a mensagem de acesso negado passa a nomear o acesso controlado a pastas e a ditar o caminho - Seguranca do Windows > Protecao contra virus e ameacas > Protecao contra ransomware > Permitir um aplicativo - ja com o caminho do `fat32format.exe` daquela instalacao. O log de diagnostico tambem passou a registrar o modo do acesso controlado, ao lado do estado do disco e da politica de escrita em removiveis que a 2.12.88 acrescentou.
  - **Limite do que foi verificado:** as funcoes geradas foram executadas contra o Defender desta maquina e o caminho de no-op esta provado (modo 0 detectado, nenhuma alteracao feita, nenhum ruido no log), assim como nomes e tipos dos parametros (`Add-MpPreference`/`Remove-MpPreference` aceitam `ControlledFolderAccessAllowedApplications` como `String[]`; `EnableControlledFolderAccess` e `Byte`, dai o cast `[int]`). O ciclo completo de adicionar e retirar **com o acesso controlado ligado** nao foi reproduzido: ele esta desligado aqui e liga-lo mudaria a postura de seguranca da maquina. Ler a lista de permitidos exige elevacao - sem admin o `Get-MpPreference` devolve o texto `N/A: Must be an administrator to view exclusions` - e o script so roda elevado; se um dia rodar sem admin, o efeito e degradar para a mensagem manual, nao para uma remocao errada.
- **Formatacao FAT32 de HD grande falhava com `Failed to write ... GetLastError()=5: Acesso negado` (`fat32Format.ts`, `fat32FormatGuard.test.cjs`) — v2.12.88**:
  - Print do usuario: um HD de 2 TB (`2199GB 4294965248 sectors`) chegando ate `Clearing out 1048416 sectors for Reserved sectors, fats and root cluster...` e morrendo na primeira escrita, cinco tentativas seguidas, terminando no conselho errado *"Feche qualquer programa ou janela do Explorer e tente novamente"*.
  - **A causa era nossa, e estava documentada como melhoria.** A 2.12.62 acrescentou `format fs=ntfs quick` antes do `assign letter` nos caminhos de `diskpart` **para suprimir o modal "Formate o disco na unidade X:"**. O efeito colateral: acima de 32 GB o `fat32format` recebe uma particao **com NTFS montado**, e ele escreve setores direto em `\\.\X:`. O Windows so libera escrita bruta num volume sem sistema de arquivos montado; com NTFS ali, a gravacao volta `ERROR_ACCESS_DENIED`. Uma correcao cosmetica quebrou a funcional.
  - Confirmado no binario, nao por suposicao: o `fat32format.exe` empacotado e a **versao 1.07**, e a ordem real do codigo (deduzida das referencias em `.text`) e `CreateFile` → `FSCTL_ALLOW_EXTENDED_DASD_IO` → `FSCTL_LOCK_VOLUME` → `zero_sectors`. O log do usuario tem o `FSCTL_ALLOW_EXTENDED_DASD_IO OK` e **nao** tem `Failed to lock device`, entao abrir, elevar e travar o volume funcionaram — o que sobrou foi a permissao de escrita no volume montado.
  - **Correcao:** acima de 32 GB a particao entregue ao `fat32format` e criada **sem sistema de arquivos** (`create partition primary` + `assign letter`, sem `format fs=ntfs`). O `convert mbr` continua, pelo motivo de sempre. Abaixo de 32 GB nada muda: ali quem formata e `Format-Volume`/`format.com`, que sao API de sistema de arquivos e nao sofrem o bloqueio.
  - **Ressalva assumida:** o modal *"Formate o disco na unidade X:"* volta a ser possivel por alguns segundos entre o `assign letter` e o fim do `fat32format`. E ruido; formatar e o que o usuario pediu, e ficar sem formatar nao e. *(Desmentida pelo chamado #464: o modal fica aberto depois do preparo e desfaz o pendrive; tratado na 2.12.138.)*
  - **A falha nao deixa mais o HD em RAW:** quando fomos nos que removemos o sistema de arquivos e a formatacao FAT32 ainda assim falha, a particao volta para NTFS antes do erro subir, em vez de devolver um HD de 2 TB que o Windows pede para formatar.
  - **Acesso negado parou de ser repetido cinco vezes.** Repetir so fazia sentido para `GetLastError()=32` (handle preso, que pode ser liberado); com o `=5` o volume ja tinha sido aberto e travado, entao a repeticao identica gastava ~10 s para reproduzir o mesmo erro. Agora a primeira ocorrencia interrompe o laco e anexa ao log o estado real do disco (`IsReadOnly`, `IsOffline`, `BusType`, modelo) e se a politica **"Discos removiveis: negar acesso de escrita"** esta ativa — as tres causas que sobram quando o bloqueio nao e handle preso.
  - **A mensagem parou de mentir.** O texto de acesso negado nao fala mais em fechar o Explorer: aponta chave fisica de protecao no gabinete, politica de bloqueio de escrita e antivirus. E a saida nativa passa a ser convertida com `ForEach-Object { [string]$_ }` antes do `Out-String` — sem isso o `2>&1` entrega `ErrorRecord` e o log despeja `NativeCommandError`/`CategoryInfo`/`FullyQualifiedErrorId` por cima da mensagem, que foi exatamente o paredao ilegivel do print.
  - **Verificacao do remount deixou de ser uma espera unica de 500 ms.** O `fat32format` desmonta o volume no fim e quem remonta e o Windows; com a particao vindo de RAW, meio segundo era pouco e a checagem final acusava *“sistema de arquivos resultante foi indeterminado”* num disco que tinha formatado certo. Agora insiste ate 5 s pelo FAT32 antes de desistir.
  - **Limite do que foi verificado:** o diagnostico e do log e do binario, nao de reproducao — nao ha HD de 2 TB com o bloqueio aqui. A pre-formatacao NTFS e a unica coisa **sob nosso controle** que contraria a receita conhecida do `fat32format`, e sai; se na maquina do usuario a causa for protecao de escrita ou politica, o log agora diz qual das duas, em vez de mandar fechar o Explorer.
- **`badavatar-preview-smoke` nao passava, travado em timeout de 30 s (`tests/electron/badavatar-preview-smoke.cjs`, commit `787f065`)**: tres defeitos no proprio teste, nenhum no aplicativo, e nenhuma asserticao de conteudo precisou ser afrouxada.
  - O botao do `MainNav` em modo avancado tem `aria-label="Mais opcoes e ferramentas"`; o teste procurava `"Mais opcoes"` com `exact: true` e nunca casava. Falha **deterministica** — era 100% das execucoes. Diagnosticado subindo o aplicativo e listando os botoes reais, o que de passagem provou que o `config.json` escrito pelo teste funciona e o modo avancado e aplicado.
  - No menu, `"Jogos e downloads"` nao existe mais em lugar nenhum do renderer: virou `"Baixar Jogos"` (`MainNav.tsx:93`). O item tambem era contado no mesmo tick do clique, antes de o dropdown montar.
  - `BadAvatarUsbPage` tem um efeito que **sai sozinho** do passo `detect` quando uma revarredura deixa de reportar o dispositivo como preparado, entao o handle do botao resolvido ali podia estar morto quando o clique chegava — e o clique ficava 30 s esperando um elemento que sumiu. Trocado por um laco que mira o passo de modo e insiste no CTA, com prazo de 60 s; o prazo estourado passou a dizer **o que estava na tela**, que e o diagnostico inteiro e desaparece antes de alguem olhar.
  - Verificado por repeticao, porque uma passada nao prova nada num teste que era flaky: 8 execucoes diretas e 6 pelo `npm run test:electron-security`, 14 seguidas sem falha. Resta uma intermitencia rara e anterior a esta correcao, ~2 falhas em ~20 execucoes completas, cuja assinatura nao foi capturada; se voltar, a mensagem agora nomeia o passo que travou.
  - Sem bump de versao: mudanca so de teste, sem efeito no que o usuario recebe.


## [2.12.87] - 2026-09-10

### Fixed
- **Jogo de dois discos continuava baixando so um disco: a tela de navegacao tinha o proprio agrupador, e ele estava atrasado em relacao ao backend (`BrowsePage.tsx`, `browseHandlers.ts`, `preload.ts`, `handlers.go`, `router.go`, `compat.go`)**:
  - Relato: *"muitos jogos de 2 discos estao baixando separados quando deveriam baixar juntos, esta sendo possivel baixar somente um disco ou pior jogos que so tem o disc 2, sendo impossivel jogar"*. As 2.12.85 e 2.12.86 mexeram no backend; o defeito principal estava do outro lado.
  - **Havia dois analisadores de disco independentes.** `models.ExtractDiscInfo` (Go) e `parseDiscGame` (renderer) decidiam separadamente quais linhas do catalogo sao discos do mesmo lancamento, e quem manda no botao *"Baixar todos os N discos"* e o do renderer. Medido sobre os catalogos empacotados (`hf_xbox360` + `xbox360` + `minerva_xbox360`, 6219 nomes deduplicados, 488 linhas com tag de disco): o backend deixava **91** lancamentos com um disco so, o renderer deixava **172** — quase o dobro. Duas causas, as duas so no renderer: `DISC_SUBTITLE_REGEX` era lista fechada e exigia a palavra literal `Disc` **dentro** do grupo, entao `(Install)` e `(Play)` nao casavam; e `DISC_TAG_REGEX` so aceitava parenteses, nunca colchetes, entao `[DVD2]`/`[Disc 2]` — o formato do `games.json` — nao eram vistos como multidisco.
  - **Correcao: o renderer parou de analisar nome de disco.** Novo `GET /browse/releases?platform=<p>` devolve o agrupamento pronto, calculado por `models.FindCompanionDiscs` — exatamente a funcao que o `/trigger` usa para enfileirar companheiros, entao a tela nao consegue mais listar um disco que a fila nao buscaria, nem separar dois que ela juntaria. `parseDiscGame` e seus quatro regexes foram removidos; `getBaseTitle`/`getComparisonKey`, que agrupam **versoes** do mesmo jogo para exibicao, continuam no renderer porque nao tem nada a ver com disco. Nao ha caminho offline que justifique um segundo analisador: o catalogo na tela veio desse mesmo servidor.
  - **`(Play)` e `(Game)` sozinhos passaram a contar como papel de disco (`compat.go`).** O GTA V no Redump e `(Disc 1) (Install)` + `(Disc 2) (Play)`: o ramo de palavra-chave tirava `(Install)` e deixava `(Play)`, entao as duas metades produziam titulos diferentes e so a clicada baixava — o jogo que motivou a 2.12.85 continuava chegando pela metade por outro motivo. O padrao ganhou um segundo ramo que exige a palavra como **grupo inteiro**. Conferido sobre os 49419 nomes de todos os catalogos empacotados: so `(Play)` (3 linhas, todas GTA V) e `(Game)` (3 linhas, Resident Evil 6 e uma demo) casam. Os nomes que apenas **contem** as palavras — `(Sega Game Toshokan)`, `(Game no Kanzume Vol. 1)`, `(Xbox 360 Game Bundle)`, `(Required for Play)` — continuam intactos, e ha teste dos dois lados; funde-los enfileiraria dois produtos diferentes como discos um do outro. Lancamentos com um disco so no catalogo xbox360: **91 -> 85**.
  - **O veredicto de completude parou de depender de qual disco foi clicado.** `MissingDiscNumbers` (extraida de `recordReleaseCompleteness`) le o `of N` de **qualquer** linha do lancamento, via `DeclaredDiscCount`, e nao so da linha primaria: o Redump declara `(Disc 1 of 3)` numa linha e `(Disc 2)` na outra, entao o mesmo lancamento era completo ou incompleto conforme a metade clicada. A tela de navegacao precisa do veredicto **antes** de o usuario escolher um disco, o que tornou a divergencia visivel.
  - **Aviso antes do download, nao depois.** Restam 73 linhas cujo disco companheiro nao existe em catalogo compativel — 39 so em outra regiao (casar instalaria o disco errado) e 34 em lugar nenhum. A 2.12.86 avisava na entrega, ou seja, depois de baixar varios gigabytes. Agora `/browse/releases` devolve `missing_discs` e o texto do aviso, o dialogo de download mostra o bloco vermelho com o disco que falta e **o botao fica desabilitado ate a confirmacao explicita** (`handleQueue` recusa tambem, para o caso de o botao ser contornado). O seletor de versoes marca a linha incompleta, que costuma estar ao lado de uma completa. O aviso vem de `incompleteReleaseWarning`, o mesmo que o `LogStatus` anexa na entrega, com teste comparando os dois textos — quem confirma antes nao pode ser informado de outra coisa horas depois.
  - **O que continua sem cobertura, de proposito:** discos que so diferem pela tag de idioma (7 linhas: Call of Duty Ghosts, Dragon's Dogma, Dishonored, Metal Gear Solid HD Collection, Dead Space 2). Ignorar o idioma no casamento faria o Dishonored (Europe) achar **dois** candidatos a Disc 2 em idiomas diferentes e baixar os dois — trocar meia release por um download redundante de varios gigabytes nao e melhoria. Esses casos caem no aviso. `(Volume 1)`/`(Volume 2)` (Kinect Nat Geo) e `(Rev 1)` (Oblivion GOTY USA) tambem ficam de fora: sao marcadores que **distinguem** lancamentos em geral, e remove-los quebraria o outro lado.
  - **Achados da revisao, corrigidos antes do commit:** (1) o handler IPC captura o proprio erro e responde `{ ok: false }` em vez de lancar, entao o `catch` do renderer nunca rodava e uma falha de `/browse/releases` virava "todo jogo tem um disco so" — sem aviso, com o botao liberado; agora ha estado `loading`/`ready`/`failed`, o botao so libera em `ready` e a falha aparece com "Tentar novamente". (2) `companionCatalog` chama `ScanTransferFolder`, que no Windows faz `os.Stat` de D: a Z:, e o renderer esperava por isso antes de mostrar a lista — um HD externo dormindo ou unidade de rede morta segurava o catalogo inteiro; a lista nao espera mais, so o botao. (3) O endpoint filtrava por `IsMultiDisc` antes de agrupar, mas o `FindCompanionDiscs` do `/trigger` casa **so pelo titulo do lancamento**: linha sem `(Disc N)` sob o mesmo titulo — `Call of Duty - Advanced Warfare (USA, Europe) (Game Disc)` + `(Install Disc)`, e as duas linhas soltas do Dragon's Dogma, 10 lancamentos nos catalogos empacotados — era enfileirada pela fila e escondida da tela; o filtro saiu e o teste passou a comparar contra o `FindCompanionDiscs` sobre o catalogo **inteiro**, com mutacao provando que ele pega o defeito. (4) `discEntry` nao levava o `Subtitle` que o `models.DiscInfo` ja calcula, entao o painel de discos imprimia o mesmo nome truncado duas vezes em vez de "Install"/"Play". (5) `ExtractDiscInfo` nao checava faixa do `of N`: `byte(300)` virava 44 e `of 255` fazia o laco `1..N` de `MissingDiscNumbers` estourar o `byte` e nunca terminar — agora vale 1..20, como o numero do disco.
  - **Encontrado e nao corrigido, por precisar de decisao:** com a tela espelhando a fila, dois excessos **pre-existentes** do `/trigger` deixaram de ser invisiveis. (a) `fukikaeban`/`jimakuban` (dublado/legendado) entraram na lista de papeis de disco de `discSubtitlePattern` na 2.12.86, entao `(Fukikaeban)` e `(Jimakuban)` colapsam no mesmo titulo e a fila **ja** baixava os dois — sao versoes de audio, nao discos; sao **5** lancamentos, todos Call of Duty japoneses. (b) Quando dois catalogos listam o mesmo disco com nomes diferentes (`(Disc 1) (Game Disc)` do Redump e `(Game Disc)` do outro provedor), os dois entram no mesmo lancamento e a fila baixa o disco duas vezes: **4** lancamentos em 275 (Dragon's Dogma, Star Ocean The Last Hope, dois Call of Duty). Nos dois casos a fila se comporta hoje como sempre se comportou; o que mudou e que a tela passou a dizer quantos discos ela vai buscar, em vez de mostrar um numero menor. Corrigir qualquer um dos dois altera o **enfileiramento**, com risco de regressao no sentido oposto (deixar de baixar um disco de verdade), e ficou fora deste commit de proposito.
  - Testes: `compat_test.go` ganhou os pares GTA V/Resident Evil 6 no teste de agrupamento, tres pares que **nao** podem fundir no teste inverso, e dois testes novos para `MissingDiscNumbers`/`DeclaredDiscCount` (invariancia ao disco primario, e os extremos completo/disco solto). `release_completeness_test.go` ganhou a cobertura do endpoint: agrupamento igual ao da fila, jogo de um disco ausente da resposta, `missing_discs` do disco solto, igualdade entre o aviso do browse e o da entrega, e 400 sem `platform`. Suites: Go build/vet/test sem falhas, `tsc` limpo, Electron 168 testes, 0 falhas.


## [2.12.86] - 2026-09-09

### Fixed
- **Auditoria de completude: multidisco tinha mais tres formas de chegar pela metade (`compat.go`, `handlers.go`, `app.go`, `huggingface.go`, `pipeline.go`, `minerva.go`, `digital.go`, `stage_checkpoint.go`)**:
  - A 2.12.85 consertou o caminho XEX. Varrendo os cinco pipelines e os catalogos empacotados atras da promessa *"jogo de dois ou mais discos tem de vir sempre completo"*, apareceram tres buracos independentes.
  - **1. O disco de instalacao so era recuperado no ramo XEX.** `installCompanionDiscContent` foi acrescentado aos ramos **GOD**, **ISO** e **content package** dos quatro pipelines de arquivo — o mesmo defeito da 2.12.85 morava neles. `extractISOResilient` passou a devolver tambem o diretorio da extracao, que os chamadores nao tinham: sem ele nao havia como enxergar o que veio ao lado da ISO. No ramo GOD a chamada vem **depois** de `FindGODPackage`, que move (`os.Rename`) o pacote para `_god_prepared/`; antes dela o proprio jogo seria instalado duas vezes, uma como jogo e outra como conteudo.
  - **2. Dois discos do mesmo lancamento nao se reconheciam.** `FindCompanionDiscs` agrupa por titulo da release, e `discSubtitlePattern` era uma lista fechada de frases exatas. Os catalogos reais trazem texto livre: `(Single-Player Campaign)`, `(Install-Multiplayer)`, `(Single-Play)`, `(Multiplay-COOP)`, `(Campaign Part 1 & Multiplayer)`, `(Additional Content Packs Install Disc)`, `[DLC]`. Nenhuma casava, entao o Disc 1 e o Disc 2 produziam titulos diferentes e so o disco clicado era baixado — Battlefield 3, Battlefield Hardline, Borderlands GOTY e Borderlands 2 GOTY entre eles. O padrao passou a casar **palavra-chave de papel em qualquer posicao** dentro do grupo. Medido com o proprio codigo Go sobre os catalogos empacotados: lancamentos multidisco que nao agrupavam cairam de **25→19** (`games.json`), **83→63** (`xbox360.json`) e **113→87** (`minerva_xbox360.json`) — 52 lancamentos recuperados. Os grupos que **distinguem** releases (`(USA, Europe)`, `(En,Fr,De)`, `(Triple Pack)`, `(Volume 1)`) nao contem nenhuma dessas palavras e continuam no titulo; ha teste para os dois lados.
  - `ExtractDiscInfo` passou a ler o subtitulo do nome **sem** a tag de numero: `(Disc 1)` tambem e um grupo que nomeia papel de disco, entao com o padrao novo o numero do disco viraria o papel.
  - **3. O que sobra nao tem conserto por codigo — e passou a ser dito.** Mesmo depois do agrupamento, 169 lancamentos continuam com um disco so: o companheiro **nao existe** em catalogo nenhum sob titulo compativel. `Alien - Isolation (USA) (Disc 2)` so tem Disc 1 como `(USA, Europe)`; `Call of Duty - Ghosts (France) (Disc 1)` so tem Disc 2 como `(Japan)`. Casar entre regioes instalaria o disco errado. Novo `recordReleaseCompleteness` confere, no enfileiramento, se os numeros de disco formam 1..N; quando nao formam, grava o aviso em `App.IncompleteRelease` para **todos** os discos daquele lancamento, e `LogStatus` o anexa a mensagem de entrega. Como `LogStatus` e o funil unico de todos os pipelines, nenhum caminho de entrega — GOD, XEX, content, FTP ou local — consegue reportar "pronto" sobre meia release em silencio. Mensagens de progresso nao sao alteradas.
  - Um `Disc 1` sozinho conta como incompleto igual a um `Disc 2` sozinho: linha de catalogo rotulada "Disc 1" nunca e lancamento de um disco. O aviso e removido quando o job sai da fila.
  - **O que continua sem cobertura, de proposito:** arquivo unico com **duas ISOs** dentro — `extractISOResilient` usa a primeira e as outras seguem ignoradas; converter cada uma exigiria nome e pasta proprios por disco, que e a decisao que o catalogo normalmente ja toma em linhas separadas. E busca de disco companheiro **entre catalogos** por titulo normalizado, que resolveria boa parte dos 169 (o `Alien Isolation [RF][DVD2]` de `games.json` supre o `(USA)` que falta no Redump), mas so com regra de equivalencia de release que ainda nao existe. Os dois casos hoje caem no aviso em vez de passarem em silencio.
  - Testes: tres em `compat_test.go` travam o agrupamento (seis pares reais que nao agrupavam, tres pares que **nao** podem fundir, e a ordem de leitura do subtitulo) e sete em `release_completeness_test.go` cobrem a deteccao e o anexo no `LogStatus`. O anexo foi conferido por mutacao: removido o bloco do `LogStatus`, falha ele e so ele. Suites: Go sem falhas, Electron 168 testes, 0 falhas.

## [2.12.85] - 2026-09-09

### Fixed
- **Jogo de dois discos chegava ao console pela metade e com o nome do disco (`multi_disc.go`, `companion_content.go`, `huggingface.go`, `minerva.go`, `pipeline.go`, `digital.go`, `handlers.go`, `localGameScannerService.ts`)**:
  - Relato: em **Jogos instalados**, o GTA V aparecia so com o Disc 2 e chamado "Disc 2". O pedido em aberto e o oposto — jogo de dois ou mais discos tem de chegar **completo e pronto para jogar**.
  - **O disco de instalacao era jogado fora.** O rip do GTA V no catalogo HuggingFace e um unico arquivo de 15,4 GB (`Grand.Theft.Auto.5.EUR.X360-ZTM.rar`) que traz a release inteira: o disco jogavel **e** o disco de instalacao, que e o que o GTA V precisa para dar boot. `helpers.FindXEXFolder` devolve a **primeira** pasta com `default.xex` e para ali (`io.EOF`); os cinco caminhos de instalacao XEX gravavam so essa pasta e o resto do arquivo extraido ia junto com a limpeza do scratch. Vale para toda release do genero — Metal Gear Solid V, Battlefield 4, Alien: Isolation, Forza Motorsport 3 e 4.
  - **Correcao:** `FindCompanionContentPayloads` varre o extraido atras de arvores `Content/0000000000000000/<TitleID>/<tipo>` **fora** da pasta jogavel, e `installCompanionDiscContent` grava cada uma no destino antes do jogo — local (`InstallContentLocal`) ou FTP (`TransferContent`) — as duas passaram a receber o tipo de conteudo em vez de assumir `00000002`. O TitleID sai do **cabecalho do pacote**, nao do nome da pasta: instalador de fabrica endereca a propria arvore como `FFED2000` e o console procura pelo ID real do jogo. Pacotes assinados sob o titulo de sistema (`FFFE07DF` — Kinect, voz, dashboard) sao descartados, senao dado de painel iria parar onde se espera um jogo.
  - **A gravacao do conteudo vem antes da do jogo**, de proposito: assim uma falha para o job enquanto o fallback ainda pode procurar uma release que caiba no destino, em vez de deixar meio jogo gravado e reportado como pronto. Num pendrive FAT32 cujo pacote de instalacao passe de 4 GB, `copyTreeLocal` recusa antes de escrever qualquer byte e a cadeia troca de provedor atras de uma versao GOD.
  - **O nome vinha da pasta de dentro do arquivo.** Rip de multidisco chama a pasta raiz de `Disc2`, entao o destino virava `Disc2 - 545408A7` e a biblioteca listava "Disc2". `xexDestinationName` troca esse marcador pelo titulo da release (`Grand Theft Auto 5 - 545408A7`) e deixa intacto o nome de rip que ja identifica o jogo (`Gears.of.War.1.USA.X360-ZTM`), que a lista de instalados ja sabe limpar.
  - **Pastas ja gravadas nao sao migradas** — mesma ressalva da 2.12.81. Para elas, `localGameScannerService` passou a tratar `Disc2`/`DVD 1`/`Game Disc` como ausencia de nome e resolver o titulo pelo TitleID, entao a instalacao que o usuario ja tem passa a aparecer como **GTA V** sem reinstalar. O jogo continua incompleto: so uma nova instalacao traz o disco que faltou.
  - **Disco companheiro nao era enfileirado no caminho padrao (`handlers.go`)**: `/trigger` so chamava `enqueueCompanions` nos ramos `source=huggingface` e Internet Archive. O ramo **unificado** — o default do aplicativo e do Aurora, que e por onde quase todo download passa — retornava sem enfileirar nada, assim como o Minerva explicito e a ISO local da pasta Transfer. Quando os discos sao entradas separadas do catalogo, so vinha o disco clicado. A promessa registrada na 2.12.66 (*"o endpoint /trigger enfileira automaticamente os discos companheiros"*) valia para dois dos cinco ramos; agora vale para os cinco. Duplicata nao ocorre: `RegisterGameJob` guarda um token por nome e o lancamento mais novo invalida o anterior.
  - **Fora do escopo:** sem destino registrado (`/trigger` sem `/register`) o job so empacota a pasta jogavel para instalacao manual — o `godsend.ini` tem uma secao e um tipo so, e um manifesto `xex` nao tem onde nomear destino de conteudo. Fica registrado no log do job.
  - Testes: oito casos em `multi_disc_test.go` (disco de instalacao ao lado da pasta jogavel, placeholder `FFED2000` resolvido pelo cabecalho, pasta do jogo ignorada, pacote de sistema descartado, pasta de tipo ausente, arquivo solto nao enderecado, pacote de sistema que vem antes do real na ordem do `ReadDir`, e o marcador de disco separado de titulos como `Discworld Noir`), tres em `companion_content_test.go` para o nome do destino e dois em `localGameScannerService.test.cjs`. Dois foram conferidos por mutacao e falham eles e so eles: o de `Disc2` no scanner (revertendo a condicao no `.js` compilado) e o da ordem do `ReadDir` (voltando a aceitar o primeiro pacote lido). Suites: Go sem falhas, Electron 168 testes, 0 falhas.

## [2.12.84] - 2026-09-09

### Security
- **`%SystemRoot%` deixou de decidir sozinho qual binário de System32 e elevado (`windowsSystemExecutables.ts`)**:
  - A 2.12.83 tirou o `%PATH%` da escolha do interpretador que vai para o `Start-Process -Verb RunAs`. Sobrou o segundo lever com a mesma natureza: `system32Exe()` montava o caminho com `windowsSystemRoot()`, que le `%SystemRoot%`/`%windir%`. Sao variaveis de ambiente, e um usuario comum consegue semear uma para os proprios processos futuros — `<plantado>\System32\WindowsPowerShell1.0\powershell.exe` existe, e absoluto, e passa pelo `isResolvedSystemExe`. A correcao da 2.12.83 ficava incompleta enquanto esse caminho continuasse aberto.
  - **O que nao deu para fazer:** o primitivo correto e `GetSystemDirectoryW`, que nao tem binding no Node e exigiria um modulo nativo — o projeto nao carrega nenhum (sem `ffi`, sem `node-gyp`, sem leitura de registro). **Toda** fonte do diretorio do sistema visivel ao Node e variavel de ambiente, entao "fixar" aqui so pode significar candidato fixo, nao consulta ao SO.
  - **Correcao:** `systemRootCandidates()` poe `C:\Windows` fixo na frente e so recorre ao `%SystemRoot%` quando o arquivo nao esta no lugar padrao. Numa maquina que mantem o Windows onde o Windows se instala — praticamente todas — o binario elevado sai do alcance da variavel. Numa instalacao legitima fora do padrao nao ha `C:\Windows\System32\<ferramenta>` para achar, entao ela cai na variavel e continua funcionando; ambos os casos tem teste.
  - **Limite conhecido, registrado de proposito:** uma maquina com Windows fora de `C:\Windows` que ainda carregue um `C:\Windows` de instalacao anterior usaria a ferramenta daquela copia. Continua sendo binário de System32 assinado pela Microsoft — risco de versao velha, nao de seguranca. Foi preferido a alternativa, que seria rejeitar o `%SystemRoot%` legitimo e quebrar essas instalacoes.
  - `describeWindowsExecutableEnvironment()` ganhou `system32Fonte=padrao|env|nenhum`, que separa na triagem a instalacao fora do lugar padrao da variavel adulterada; `powerShellMissingMessage()` passou a listar os dois caminhos procurados.
  - O teste novo foi verificado contra a versao antiga da funcao: com o comportamento anterior ele falha apontando o caminho plantado. Suite: 166 testes, 0 falhas.

## [2.12.83] - 2026-09-09

### Security
- **`%PATH%` deixou de decidir qual `powershell.exe` o aplicativo executa como administrador (`windowsSystemExecutables.ts`, `fat32Format.ts`)**:
  - A 2.12.78 inverteu a ordem de resolucao para `%PATH%` → `System32` a pedido, para que um admin pudesse apontar a maquina para outra instalacao, e registrou a exposicao que isso reintroduzia: *"um PATH de usuario e gravavel sem elevacao, entao isso converte 'escrever no PATH do usuario' em 'obter elevacao pelo nosso prompt'"*. A mesma entrada dizia como desfazer: *"a volta e uma linha em `system32Exe()`"*. Esta versao faz essa volta — a exposicao pesou mais que a flexibilidade.
  - Cadeia de ataque concreta: qualquer pasta gravavel pelo usuario que apareca no `%PATH%` (`%LOCALAPPDATA%\Microsoft\WindowsApps` e instaladores de ferramentas por usuario sao as comuns) recebe um `powershell.exe` qualquer; `powerShellExe()` o elege; `runPs1Elevated` o passa para `Start-Process -Verb RunAs`. O usuario aprova o UAC acreditando ser a formatacao do pendrive e o binario plantado ganha administrador. Escrita sem privilegio vira execucao com privilegio, sem nenhum aviso que denuncie a troca. Vale tambem para `cmd.exe`, `net.exe` e `chkdsk.exe`, que passam pelo mesmo `system32Exe()`.
  - **Correcao:** `system32Exe()` le direto `%SystemRoot%\System32\<relativo>` e so cai no nome simples quando o arquivo nao esta la. O bug de ENOENT que originou toda essa sequencia (2.12.76) continua corrigido: naquelas maquinas o PowerShell **esta** no disco — `powershellNoDisco=true` no diagnostico — e apenas a entrada do PATH sumiu, entao o caminho canonico resolve sozinho, sem consultar o PATH. `resolveOnPath()` foi removido: nao havia mais chamador.
  - **Defesa em profundidade:** `isResolvedSystemExe()` e o novo guarda de `runPs1Elevated`, que recusa elevar um nome simples. So o caminho absoluto verificado chega ao `Start-Process -Verb RunAs`; caso contrario a formatacao para com a mensagem de PowerShell ausente em vez de deixar o processo elevado refazer a busca no `%PATH%`. Isto **nao** substitui a correcao da ordem — como a 2.12.78 ja observava, fixar so o `Start-Process` interno nao resolveria, porque o pai ja seria o interpretador sequestrado.
  - **O que se perde:** apontar a maquina para outro PowerShell pelo `%PATH%` deixou de funcionar. Era a flexibilidade pedida em 2.12.78 e e exatamente o mesmo mecanismo do ataque — nao da para manter um sem o outro.
  - `powerShellMissingMessage()` parou de mandar o usuario conferir o `%PATH%`, conselho que agora nao resolve nada: se o ENOENT aparece, o arquivo realmente nao esta em System32. O texto pede restaurar o PowerShell do Windows e diz por que o PATH nao e consultado.
  - Testes: o caso que fixava a ordem antiga foi trocado por um que planta um `powershell.exe` numa pasta temporaria no inicio do `%PATH%` e exige que a resolucao devolva o de System32 (mesmo para `net.exe`), mais um para o guarda de elevacao. Suite: 164 testes, 0 falhas.

## [2.12.82] - 2026-09-09

### Fixed
- **Fechar o aplicativo no meio de um download apagava a fila inteira (`app.go`, `queue_store.go`, `config.go`, `queue_resume.go`, `handlers.go`, `fallback.go`, `main.go`)**:
  - Relato: HD preparado, catalogo aberto, download do GTA V iniciado; ao fechar e reabrir o aplicativo a fila estava vazia e nada baixava.
  - A fila so existia em memoria. `App.JobQueue` e um `sync.Map`, e junto com ela `XboxConnections` (o destino escolhido) e `InstallTypeMap` (GOD/XEX/content) tambem morriam com o processo. O Electron encerra o backend com `godsendProcess.kill()`, sem desligamento gracioso, entao nao havia sequer o momento de gravar nada — o unico trabalho que sobrevivia a um reinicio era o de FTP pendente, que ja tinha o proprio `pending_ftp/`.
  - A camada de download **ja sabia retomar**: `resume.go` mantem offset e hashes de segmento em `<arquivo>.xbox-companion-resume.json` e `DownloadWithProgress` reaproveita o parcial. O que faltava era alguem re-emitir o job depois do reinicio — e o arquivo parcial continuar existindo quando isso acontecesse.
  - Dois caminhos apagavam esse parcial. `cleanupStaleScratchDir` limpa o scratch de um backend que nao esta mais rodando e so preservava a origem de jobs de FTP pendentes; e `ProcessGameWithFallback` chamava `cleanupGameScratch` **antes de cada** tentativa de provedor, inclusive a primeira, o que zerava o download que estava sendo retomado.
  - **Correcao:** novo registro durável por jogo em `GODSEND_HOME/pending_queue/` (destino, tipo de instalacao, prioridade de provedores e caminho do parcial). O registro nasce no lancamento e e atualizado por `LogStatus` — o unico funil por onde passam todas as transicoes de estado de todos os pipelines, entao nenhum caminho pode esquecer de reportar. Mensagens de progresso reusam o mesmo estado e nao gravam. Na inicializacao, `ResumeQueuedJobs` restaura destino e tipo de instalacao e relanca cada job inacabado pelo mesmo despacho do botao **Tentar novamente** (`relaunchGame`, extraido de `handleQueueRetry`); um job que ja tinha falhado volta como **Erro**, com a mensagem original, em vez de tentar sozinho para sempre.
  - A limpeza de inicializacao agora preserva o parcial de todo job ainda na fila junto dos dois marcadores, e o `cleanupGameScratch` do fallback passou a rodar so **ao trocar** de provedor — que e o caso em que o arquivo pela metade da fonte anterior realmente nao serve. Estagios de extracao que sobrem sao seguros: `runResilientStage` compara tamanho e mtime da origem e descarta o estagio que nao corresponde.
  - O registro e apagado quando o jogo e entregue (`Ready`), quando passa para a fila de FTP pendente (`Pending FTP`, que tem a propria retomada e transferiria o jogo duas vezes) e quando o usuario remove o job — que e tambem o que devolve o parcial para a limpeza da proxima inicializacao, em vez de guarda-lo para sempre.
  - O registro guarda tambem a **URL** do download, porque a ordem de provedores importa na retomada: com a prioridade padrao `huggingface,ia,minerva`, um download de IA interrompido seria precedido pelo HuggingFace, que falha por nao ter o titulo no catalogo — e a limpeza entre provedores apagaria justamente o arquivo que estava sendo retomado. `resumePriority` poe na frente o provedor dono do parcial e preserva o resto da ordem escolhida pelo usuario.
  - `PrepareLocalDevice` adota o dispositivo que estiver montado no caminho; para relancar um job isso e perigoso, porque outro pendrive pode ter herdado a mesma letra. `relaunchGame` agora usa `VerifyLocalDevice`, que confere contra o ID com que o job foi registrado e, na divergencia, mantem o ID antigo para a guarda de dispositivo do pipeline esperar o correto. Vale tambem para o botao **Tentar novamente**, que tinha a mesma exposicao.
  - `/data/clear` passou a apagar os registros junto com `Ready/` e `Temp/`: sem isso, "Limpar dados" seria desfeito na inicializacao seguinte, rebaixando tudo o que o usuario acabara de descartar.
  - Fora do escopo: a fila de DLC/TU (`/content/queue`) continua so em memoria, e downloads via torrent do Minerva retomam pelo controle do proprio aria2c, nao por este registro.

## [2.12.81] - 2026-09-09

### Fixed
- **Dois jogos de discos diferentes gravados na mesma pasta, um sobrescrevendo o outro (`helpers.go`, `pipeline.go`, `minerva.go`, `digital.go`, `huggingface.go`)**:
  - Relato: seis tarefas na fila marcadas **"Pronto — Gravado no dispositivo!"**, mas a tela **Jogos Instalados** mostrava só parte delas. Os downloads estavam certos; o destino da gravação é que era ambíguo.
  - `folderName` para instalação XEX saía de `filepath.Base(xexFolder)`, ou seja, **o nome da pasta que veio dentro do arquivo baixado**. Rips de jogos de dois discos trazem a pasta raiz chamada `Disc2` — e tanto Forza Motorsport 3 quanto GTA 5 são jogos de dois discos. Como `InstallXEXLocal` montava o destino como `<root>/<xexSub>/<folderName>` **sem TitleID** (diferente de `InstallGameLocal`, que sempre usa `"%s - %s"` com o TitleID), os dois títulos resolviam para `E:\games\Disc2`.
  - `copyTreeLocal` mescla no destino existente e trata arquivo de mesmo tamanho como já gravado — semântica de retomada, correta para reinstalar o mesmo jogo, que aqui tornava a fusão **silenciosa**. No pendrive do relato, GTA 5 gravou 7,69 GiB às 22:11–22:17 e Forza Motorsport 3 gravou 1,88 GiB na mesma pasta às 23:03–23:04, sobrescrevendo `default.xex` e `nxeart` às 23:04:50. Os dois jogos ficaram inutilizáveis, e as duas tarefas relataram sucesso.
  - **Correção:** novo `helpers.XEXFolderName(xexFolder, folderName)` acrescenta o TitleID ao nome vindo do arquivo, replicando o layout `"<nome> - <TitleID>"` que o caminho GOD já produzia. O TitleID vem de `FindTitleIDInDir`, que a mesma função já chamava — **depois** da gravação, em `LogLocalComplete` — para reportar a conclusão: o dado necessário já existia, era usado tarde demais.
  - Aplicado nos **seis** pontos de derivação de `folderName` (`pipeline.go` ×2, `minerva.go` ×2, `digital.go`, `huggingface.go` ×2), e não em cada função de gravação, porque corrigir na origem cobre também o **FTP** — `ftp/client.go` monta `/<drive>/<xexSub>/<folderName>` com a mesma ambiguidade, e a mesma colisão aconteceria no HD do console.
  - Nome que já termina em TitleID não é duplicado; TitleID indeterminável mantém o nome anterior, sem regressão.
  - **Ressalvas:** a correção impede colisões **novas** — pastas já gravadas mantêm o nome antigo, e não há migração. Uma pasta já fundida (`Disc2` com dois jogos) não é recuperável separando arquivos, porque o `default.xex` do primeiro jogo foi sobrescrito; o caminho é apagar e regravar. Instalar de novo um jogo XEX que já estava no dispositivo cria a pasta com o novo nome ao lado da antiga.

- **Jogo íntegro sumindo de "Jogos Instalados" por causa dos pacotes Kinect que ele carrega (`localGameScannerService.ts`)**:
  - `probeStfsTitleId` varre a pasta do jogo e adota o TitleID do **primeiro** container STFS que encontra, sem verificar se ele pertence ao jogo. Vários jogos embarcam pacotes de fala e Kinect (`Database.xmplr`, `NuiIdentity.bin.be`, `NuiHeadOrientation.bin.be`, `nuisp*`) que a Microsoft assina sob o título de **sistema** `FFFE07DF` — no Forza Horizon 2 Presents Fast & Furious são 19 deles, na raiz da pasta.
  - A pasta herdava `FFFE07DF`, e aí o guarda "pular dados de system update" descartava o **jogo inteiro** — mesmo com `default.xex` na raiz, que prova ser jogo e não dado de sistema. Confirmado executando o scanner real contra o pendrive: `titleId = FFFE07DF` → `REJEITADO`.
  - **Correção:** `FFFE07DF` entra na mesma lista de IDs que o probe já ignorava (`00000000`, `FFFFFFFF`) — nunca é o TitleID de um jogo. O guarda continua valendo para pastas que **declaram** ser de sistema (nome, subpasta hex ou `godsend.ini`), que é o caso legítimo que ele existe para cobrir; `E:\Content\0000000000000000\FFFE07DF` segue ignorado.
  - Efeito colateral favorável: sem parar no primeiro pacote de sistema, o probe continua a varredura e encontra o container real do jogo. O Forza Horizon 2 F&F passou a ser listado **com o TitleID correto (`4D530AA4`)**, não apenas listado.

- **Tamanho de jogo subnotificado em ordens de grandeza (`localGameScannerService.ts`)**:
  - `getDirectorySizeBytes` parava em `depth > 3` e devolvia `0` para o que estivesse abaixo. Árvores de jogo Xbox são mais fundas que isso (`media/tracks/<pista>/<asset>`, `Content/0000000000000000/<TitleID>/<tipo>/`), então o corte não aproximava o tamanho — descartava a maior parte dele.
  - Medido no pendrive do relato: pasta de **9,65 GiB** exibida como **71,5 MB**. Limite elevado para `MAX_SIZE_SCAN_DEPTH = 16`; a mesma pasta passou a reportar 9,65 GiB.
  - Consequência que motivou a investigação: **"Ocupado"** na `UsbGamesPage` é a soma dos jogos escaneados, enquanto **"Livre"** vem do sistema operacional. Todo jogo descartado ou subnotificado saía também do total, e foi a diferença entre os dois números (33,88 GiB realmente em uso contra 21,51 GiB somados) que denunciou os três defeitos.

- **Simetria entre os dois lados da mesma regra, apontada em revisão**: a exclusão do título de sistema existia só no scanner (TypeScript). No Go, `FindTitleIDInDir` não tinha guarda nenhuma e varre em ordem lexical — `Database.xmplr` vem antes de `default.xex` —, então um `default.xex` que a extração de TitleID não conseguisse ler faria a instalação virar `Games\<nome> - FFFE07DF`, uma pasta que o próprio scan recém-corrigido descarta como dado de sistema. `XEXFolderName` passou a ignorar `SystemTitleID` e manter o nome do arquivo, aceitando o risco (bem mais raro) de colisão em vez do jogo invisível garantido.
  - Ainda em revisão: excluir o título de sistema dentro de `probeStfsTitleId` tornava **inalcançável** o guarda que descarta dados de dashboard. O probe agora prefere o container do próprio jogo e só devolve o de sistema quando é o único que existe; e o guarda deixou de ser incondicional — dado de sistema não tem executável próprio, então uma pasta com `default.xex` ou `godsend.ini` é jogo que apenas **embute** pacotes Kinect, e o que se descarta é o TitleID enganoso, não o jogo. Sem isso, um jogo cujos únicos containers fossem pacotes Kinect voltaria a sumir da lista.
  - **Limite de nome FATX**: o sufixo acrescenta 11 caracteres, e o sistema de arquivos do HD interno do console corta em 42. Como `TransferXEX` descarta o resultado de `MkdirAll`, um nome recusado viraria um job de FTP falhando igual em toda retentativa, sem dizer a causa. `XEXFolderName` corta a base preservando o TitleID — que é justamente o que garante a unicidade — e apara espaço ou ponto finais, que o Windows descartaria do nome da pasta.

- **Ressalva conhecida (não corrigida)**: `getDirectorySizeBytes` roda síncrono no processo principal do Electron, e subir o corte de 3 para 16 aumenta o trabalho numa árvore grande. Não foi imposto teto de arquivos ou de tempo **de propósito**: qualquer um dos dois devolve tamanho errado em silêncio, que é exatamente a classe de defeito corrigida aqui. A solução correta — tirar a varredura do processo principal — é refatoração, não conserto de bug. O risco fica limitado pelos predicados de entrada de `scanDriveRoot` e pelo cache de 15 s do scan.

- **Verificação**: `XEXFolderName` coberto por seis testes em `xex_folder_name_test.go` — incluindo dois rips `Disc2` de títulos diferentes resolvendo para destinos distintos, o título de sistema ignorado e o corte FATX preservando o TitleID. Cinco testes novos em `localGameScannerService.test.cjs`, com containers STFS sintéticos, fixam os defeitos do scanner nos dois sentidos: jogo com pacotes de sistema é listado, dados de dashboard continuam descartados. Os três primeiros foram conferidos por mutação (revertendo as duas linhas no `.js` compilado, falham eles e só eles). Suítes: Go sem falhas, Electron 163 testes, 0 falhas. Os três defeitos foram confirmados e as correções revalidadas executando o scanner real contra o pendrive do relato.

## [2.12.80] - 2026-09-08

### Added
- **Aviso na seleção quando o disco passa de 2 TB (`BadAvatarUsbPage.tsx`)**: fecha a lacuna registrada na 2.12.79.
  - O cliente que abriu o chamado formatou um HD de 4 TB, ficou com 2 TB e perguntou se o programa tinha estragado o disco. Nada na tela dizia que aquilo ia acontecer: `assessDeviceSafety` tem piso (`INVALID_CAPACITY`) e nenhum teto, então um disco acima de 2 TiB era aceito em silêncio e a perda só aparecia depois da formatação — tarde demais para devolver o HD à loja.
  - Selecionado um disco com `sizeBytes` acima de 2 TiB, o card **Dispositivo conectado** passa a mostrar uma faixa âmbar com os números reais daquele disco: quanto ele tem, quanto sobra inacessível e por quê. O texto diz explicitamente que **não é defeito e que uma segunda partição não recupera o espaço** — as duas conclusões erradas que o cliente tirou sozinho — e que a capacidade volta inteira se o disco for reformatado para uso no computador.
  - **É aviso, não bloqueio.** O disco continua selecionável e preparável: 2 TB funcionam normalmente e o usuário pode ter feito essa escolha de propósito. Por isso o teto ficou fora de `assessDeviceSafety`, cujos códigos são todos impeditivos (`allowed: false`) — colocá-lo lá recusaria um disco que funciona.
  - A checagem usa `sizeBytes`, que no caminho de enumeração física é o tamanho do **disco** (`Get-Disk .Size`), não o da partição. É o que permite avisar mesmo quando o HD de 4 TB já chega particionado em 2 TiB e o volume, sozinho, não denunciaria nada.
  - `formatBytes()` ganhou a faixa de TB. Antes o teto era GB, então um HD de 4 TB aparecia na lista de unidades como **"3725.3 GB"** — ilegível justamente na classe de dispositivo que o aviso trata.
  - Limiar conferido nos tamanhos comerciais: HD de "2 TB" tem 1,82 TiB e **não** dispara o aviso (cabe inteiro); 4 TB mostra "3.6 TB" com 1.6 TB inacessíveis; 8 TB, 5.3 TB. Sem falso positivo no tamanho que a documentação recomenda comprar.
  - A tela conta em potências de 2 e rotula "TB", como o Windows; o anúncio da loja conta em potências de 10. O mesmo HD é "4 TB" na caixa e "3.6 TB" na tela, e a perda é "1,8 TB" ou "1,6 TB" conforme a unidade. `docs/CAPACIDADE-E-ESPACO.md` ganhou a tabela de conversão para que atendimento e tela não citem números diferentes do mesmo disco — que era exatamente o risco no aviso criado para encerrar esse chamado.
  - **Ressalva:** o aviso está só na tela de preparação (`BadAvatarUsbPage`), que é onde a formatação é escolhida. `UsbGamesPage` mostra a mesma classe de dispositivo e não recebeu a faixa. O `renderer/` está fora do `tsconfig` e não tem suíte de testes neste repositório, então a verificação foi build do Vite mais conferência do limiar e da aritmética fora da tela.

## [2.12.79] - 2026-09-08

### Fixed
- **"O Windows demorou demais para listar os dispositivos USB" e "O dispositivo mudou desde a seleção" em rajada, no mesmo cliente (`windowsUsbDeviceService.ts`)**:
  - Duas mensagens, um mecanismo só. O relato ("toda hora dá essa mensagem, depois deu essa outra") descreve o **vaivém entre os dois caminhos de enumeração**, não duas falhas independentes.
  - `ENUMERATE_REMOVABLE_SCRIPT` existe, segundo o próprio comentário acima dele, porque *"Storage Management pode bloquear indefinidamente depois de uma desconexão USB instável"* — e então **chamava `Get-Volume`**, que é Storage Management, uma vez por unidade listada, dentro do laço. O fallback dependia exatamente do serviço do qual ele era o fallback. Medido nesta máquina, saudável e com cache quente: `Get-Volume` na primeira chamada = **1248 ms** de um orçamento de 5000 ms (`DriveInfo` = 2 ms, `mountvol` = 44 ms, `Add-Type` = 187 ms). Na máquina do cliente, com o serviço travado, ele consome o orçamento inteiro → *timeout* → cai para `ENUMERATE_USB_SCRIPT`, que é 100% Storage Management e estoura os 12 s → **primeira mensagem**.
  - Quando só um dos dois lados falha, o caminho de enumeração **troca entre a listagem e a revalidação**, e os dois caminhos descrevem o mesmo pendrive com identidades diferentes (o nativo não tem número de disco, serial nem modelo). O fingerprint de um nunca é reproduzido pelo outro → **segunda mensagem**, acusando o usuário de ter trocado um pendrive que nunca saiu da porta.
  - A tolerância que deveria cobrir isso (`createSyntheticRemovableFingerprint`) tenta `partitionSizeBytes` e `sizeBytes` do dispositivo **atual**, mas o fingerprint sintético carrega `DriveInfo.TotalSize`, que não é nenhum dos dois. Medido em volumes reais: `Get-Partition.Size` menos `DriveInfo.TotalSize` = 3072 e 4096 bytes (NTFS; em FAT32 a diferença é maior, porque `TotalSize` exclui FATs e setores reservados). Num SHA-256, 3 KB de diferença é o mesmo que 3 TB. **O teste que cobria essa transição passava porque usava o mesmo número dos dois lados** — combinação que não ocorre em disco real.
  - **Correção 1:** o script nativo não chama mais Storage Management. As dicas de integridade saíram dele para `annotateRemovableHealth()`, um processo próprio com teto de 3 s, `try/catch` e resultado descartável: serviço travado passa a degradar o aviso *"sistema de arquivos com inconsistências"* em vez de derrubar a lista de dispositivos. Health/repair não entram em `createDeviceFingerprint` nem em `assessDeviceSafety` — custam uma sugestão, não uma verificação de segurança. A sonda é **opt-in** (`enumerateSafeWindowsUsbDevices(true)`, só a partir de `listFat32UsbDrives`): a mesma função é o caminho de revalidação, que `createThrottledUsbTargetRevalidator` dispara **a cada 10 s durante toda a gravação**, e ligá-la ali recolocaria o `Get-Volume` no caminho quente — cerca de 120 sondas numa preparação de 20 minutos, exatamente o que a correção existe para evitar.
  - **Correção 2:** `requireSafeWindowsUsbTarget` já reexecutava o script físico quando a revalidação sintética falhava; agora existe também o sentido inverso, mas **deliberadamente assimétrico**, na nova política pura `planRevalidationRetry()`. Linha nativa → sempre reexecuta o físico, que só pode apertar o veredito (ele traz `isReadOnly`, `isOffline`, `isBoot`/`isSystem` e contagem de partições reais). Linha física → só reexecuta o nativo se o veredito físico foi `allowed` **e** a unidade é `Removable`. As duas condições têm motivos distintos: o script nativo fixa aquelas flags no valor permissivo e a contagem de partições em 1, então resgatar depois de um bloqueio devolveria como segura uma unidade recém-recusada (pendrive com trava de gravação, ou com uma segunda partição montada); e como o nativo pula tudo que não é `Removable`, para um HD USB (`Fixed`) a retentativa não produziria linha nenhuma — só um processo e um timeout antes do mesmo erro. Uma troca real de pendrive continua recusada nos dois sentidos: um fingerprint físico carrega serial e modelo reais e nunca é igual a um hash sintético.
  - Reproduzido em código antes da correção: listado nativo → revalidado físico e listado físico → revalidado nativo, ambos com os tamanhos reais de um pendrive de 64 GB, dão a mensagem do print. Em `deviceSafetyPolicy.test.cjs`, um teste novo fixa esse comportamento e explica por que o resgate por reexecução é necessário, e mais quatro cobrem `planRevalidationRetry()` — incluindo os dois casos em que a retentativa é recusada. Verificado por mutação: inverter a decisão de caminho derruba 4 testes. O teste antigo ganhou o aviso de que seus tamanhos iguais são artificiais. Suíte: 158 testes, 0 falhas.
  - **Ressalva:** sem pendrive removível conectado, o script físico continua sendo executado sempre — HDs USB aparecem como `Fixed`, não `Removable`, e só o caminho físico os encontra. Numa máquina com Storage Management travado *e* nenhum pendrive na porta, a primeira mensagem continua possível; ela deixa de aparecer com o dispositivo conectado, que é o cenário do relato. Detalhamento, com as medições, em [`docs/bugs/closed/enumeracao-usb-timeout-e-dispositivo-mudou-desde-a-selecao_2026-09-08T00-00.md`](docs/bugs/closed/enumeracao-usb-timeout-e-dispositivo-mudou-desde-a-selecao_2026-09-08T00-00.md).

### Added
- **Teto de 2 TiB por disco USB documentado (`docs/CAPACIDADE-E-ESPACO.md`, `README.md`, `docs/features.md`, `AGENTS.md`, as duas bases de suporte)**:
  - Relato de suporte: cliente formatou um HD de 4 TB e ficou com 2 TB, perguntando se o programa havia estragado o disco. Não havia **uma linha sequer** sobre isso em nenhum documento do projeto — nem no README, nem no `features.md`, nem nas bases de atendimento —, então cada ocorrência virava um chamado investigado do zero.
  - Não é defeito nem otimização pendente: **dois limites independentes caem no mesmo número**. A entrada da tabela MBR guarda a contagem de setores em 32 bits (2³² × 512 B = 2 TiB) e o campo `BPB_TotSec32` do FAT32 também é de 32 bits. Um HD de "4 TB" tem 3,64 TiB; sobram ~2,2 TB decimais, que o Windows rotula como 2,00 TB. Criar uma segunda partição com o resto **não funciona** — o MBR não consegue endereçar além de 2 TiB, o espaço não fica livre, fica fora do que o esquema descreve.
  - Os quatro caminhos de `diskpart` em `fat32Format.ts` usam `convert mbr` **de propósito**: o Xbox 360 lê FAT32 em MBR, e trocar por GPT devolveria a capacidade no Windows ao custo de tornar o disco ilegível no console. Registrado em `AGENTS.md` como invariante, para que a próxima leitura do código não trate o MBR como bug a corrigir.
  - Documentado também o caminho exato que produz o sintoma: acima de 32 GB o fluxo principal formata a **partição existente** e só cai no `diskpart` quando o `fat32format` falha — que é o que acontece com um HD de 4 TB chegando em GPT com partição de 3,64 TiB.
  - Nova pergunta 7 no MÓDULO 5 das duas bases de suporte, com resposta pronta em linguagem de cliente e um aviso ao atendente de que não há conserto. Recomendação de compra registrada: 2 TB é o teto útil por disco; acima disso, dois discos.
  - **Lacuna deixada em aberto, deliberadamente:** o app continua sem avisar nada. `assessDeviceSafety` só tem piso (`INVALID_CAPACITY`, abaixo de 1 GB) e nenhum teto, então um disco maior que 2 TiB é aceito em silêncio e o usuário só descobre a perda depois de formatar. Um aviso na seleção resolveria a categoria inteira de chamado; está registrado nos quatro documentos, mas não implementado nesta versão.

## [2.12.78] - 2026-09-06

### Changed
- **Ordem de resolução dos executáveis do sistema invertida: %PATH% primeiro, `System32` como fallback (`windowsSystemExecutables.ts`, `fat32Format.ts`)**:
  - A 2.12.76 tinha fixado o contrário (System32 primeiro). Invertido a pedido: o %PATH% volta a ser autoritativo, e quem apontar a máquina para outra instalação continua mandando; o caminho canônico só entra quando a busca não acha nada.
  - A busca é feita **sem gastar um `spawn` que falha**: `resolveOnPath()` varre as entradas do `%PATH%` com `existsSync` e devolve o caminho absoluto encontrado — mesmo resultado que o `spawn` teria, mas observável e registrável em log. É o padrão que o backend Go já usa para o `aria2c` (`torrent.go:142`). A varredura ignora o diretório atual, que o `CreateProcess` também consultaria; a diferença só aparece com um `powershell.exe` largado no cwd, e ignorá-lo é preferível.
  - Cadeia final: `%PATH%` → `%SystemRoot%\System32\…` → nome simples (que ainda cobre o caso do cwd e o não-Windows). A regra que originou a correção **não mudou**: nunca passar nome simples direto para `spawn`, porque aí o ENOENT é a única resposta possível quando o PATH está quebrado.
  - **Ressalva de segurança, registrada porque a inversão a reintroduz:** com o %PATH% na frente, um `powershell.exe` plantado numa pasta anterior da lista é executado no nosso lugar — inclusive em `runPs1Elevated`, que pede UAC. Um PATH de usuário é gravável sem elevação, então isso converte "escrever no PATH do usuário" em "obter elevação pelo nosso prompt". Fixar só o `Start-Process` interno **não** resolveria: o pai já seria o interpretador sequestrado. Se essa exposição pesar mais que a flexibilidade, a volta é uma linha em `system32Exe()`.
  - `POWERSHELL_EXE_PS_EXPRESSION` foi removido. No lugar, `buildElevationScript(ps1Path, psExe)` recebe o interpretador **já resolvido pelo processo pai** e o cita literal — o `Start-Process` aninhado não repete a busca por conta própria, então pai e filho elevado são sempre o mesmo PowerShell.
  - Esse script de elevação não tinha teste nenhum. Agora tem: caminho do interpretador citado literal, aspas simples escapadas (`It''s Here`) e sintaxe validada pelo `[Parser]::ParseInput` do próprio PowerShell, o mesmo validador que o `buildGuardedWindowsFat32Script` já usava.
  - Verificado nos três cenários: PATH normal → resolve pelo PATH; PATH com uma cópia própria antes do System32 → a cópia vence; PATH quebrado (`C:\NaoExiste`) → cai no System32 e os quatro call sites reais (PowerShell, `net session`, `cmd`+`chkdsk`, enumeração de USB) continuam funcionando. Suíte: 153 testes, 0 falhas.

## [2.12.77] - 2026-09-06

### Added
- **Falha ao listar dispositivos passa a reportar telemetria, com diagnóstico de PATH junto (`badAvatarHandlers.ts`, `windowsSystemExecutables.ts`)**:
  - O `spawn powershell.exe ENOENT` da 2.12.76 chegou até nós como **uma foto de um monitor**, e isso não foi acaso: a telemetria só dispara em `uncaughtException`/`unhandledRejection` (`bootstrap.ts:25,55`) e no `window.onerror` do renderer. A falha da enumeração é capturada pelo `try/catch` de `badAvatarHandlers.ts` e devolvida como `{ ok:false }` — comportamento correto, que por isso mesmo passava longe do reporte. Qualquer falha futura dessa tela seria igualmente invisível.
  - `tools:badavatar-list-drives` agora chama `reportError` no `catch`. Respeita o kill-switch `getConfiguredErrorReporting()`, é deduplicado por `component|message` (clicar **Atualizar** dez vezes gera um reporte, não dez) e `reportError` é documentadamente incapaz de lançar — o handler não fica mais frágil por causa disso.
  - Novo `describeWindowsExecutableEnvironment()` grava no log e vai junto do reporte a linha que **decide entre as hipóteses** do bug anterior: `powershellNoDisco` separa "arquivo removido" (Windows debloatado) de "arquivo presente, PATH sem a pasta"; `pathTemSystem32`/`pathTemWindowsPowerShell` confirmam o segundo caso; e `pathChars` perto de 1024 ou 2047 aponta truncamento (`setx`, caixa de diálogo antiga) em vez de edição manual. `arch` responde se é build `ia32` sobre Windows 64-bit, onde o `System32` é redirecionado para o `SysWOW64` — pergunta que ficou em aberto na 2.12.76.
  - **O PATH sai com a pasta do perfil mascarada** (`%USERPROFILE%`): o nome da conta do Windows costuma ser o nome real da pessoa, o log completo já é anexado a todo reporte (`telemetry.ts:31`) e isso vai para um serviço externo. `arch` e build do Windows não precisaram ser adicionados — o campo `platform` já os carrega.
  - **Ressalva:** o reporte cobre *todas* as falhas de enumeração, inclusive o timeout de USB, que é comum e recuperável pelo usuário. Foi deliberado — filtrar por palpite foi exatamente o que deixou o ENOENT invisível — mas se o painel encher de timeout, o filtro certo é excluir só essa mensagem.
  - Testes: `windowsSystemExecutables.test.cjs` cobre o PATH quebrado (`pathTemSystem32=false` com `powershellNoDisco=true`, que é a assinatura do print) e o mascaramento do perfil. Suíte completa: 152 testes, 0 falhas.

## [2.12.76] - 2026-09-06

### Fixed
- **`spawn powershell.exe ENOENT` derrubava a lista de dispositivos em "Prepare seu pendrive ou HD" (novo `windowsSystemExecutables.ts`, `windowsUsbDeviceService.ts`, `badAvatarUsbService.ts`, `fat32Format.ts`, `driveRepairService.ts`, `fakeDriveProbeService.ts`, `autoUpdateService.ts`)**:
  - Print do usuário: o card **Dispositivo conectado** exibindo `spawn powershell.exe ENOENT` no lugar da lista, com o seletor de unidade vazio e o "Formatar antes" desabilitado.
  - Todo `spawn`/`spawnSync` do app passava o **nome simples** `"powershell.exe"`, que o Windows resolve pelo `%PATH%`. Em máquinas cujo PATH perdeu `%SystemRoot%\System32\WindowsPowerShell\v1.0` — editado à mão, truncado no limite de 2047 caracteres ou removido por imagem "debloatada" do Windows, comum no público que instala RGH — a chamada falha antes de executar qualquer script. Reproduzido com `PATH=C:\NaoExiste`: nome simples → `spawnSync powershell.exe ENOENT`; caminho absoluto → `OK`.
  - `enumerateSafeWindowsUsbDevices` engole a falha da enumeração nativa (`try/catch` que só registra em log) e **propaga** a da enumeração física; `badAvatarHandlers.ts:41` devolve `err.message` cru e o `BadAvatarUsbPage` mostra esse texto como `loadError`. Daí a mensagem interna do Node ter chegado à tela sem tradução.
  - O novo `infrastructure/windowsSystemExecutables.ts` resolve o interpretador em `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe` (e `cmd.exe`, `net.exe`, `chkdsk.exe` em `System32`), mantendo o nome simples como último recurso — fora do Windows, ou quando o arquivo realmente não existe, o comportamento é o de antes, e não uma falha num caminho inventado. Os scripts `.ps1` deste repositório já resolviam `diskpart.exe`, `mountvol.exe` e `format.com` por `$env:SystemRoot` pelo mesmo motivo; faltava o próprio interpretador.
  - O `Start-Process powershell -Verb RunAs` **dentro** do script de elevação do formatador tinha a mesma exposição ao PATH e agora usa `Join-Path $env:SystemRoot`.
  - Corrigido junto: `isRunningAsAdmin()` chamava `net session` pelo nome, então nas mesmas máquinas o `tools:badavatar-is-admin` rejeitava e a disponibilidade do formatador FAT32 ficava indefinida em silêncio (o `Promise.allSettled` do `refreshDrives` absorve a rejeição).
  - Quando o PowerShell realmente não existe, a listagem passa a dizer o que falta e onde foi procurado, em vez de repetir `spawn powershell.exe ENOENT`.
  - No `repairDrive`, o caminho do `chkdsk` entra **sem aspas** na linha do `cmd /c`: o Node escapa um `"` interno como `\"`, que o `cmd` recusa com *"não é reconhecido como um comando interno ou externo"*. A primeira versão desta correção usava aspas e teria quebrado o reparo CHKDSK em toda máquina, inclusive nas que funcionam hoje — verificado empiricamente antes de ficar no diff.
  - Testes: `tests/unit/windowsSystemExecutables.test.cjs` — caminho absoluto existente e igual ao esperado, fallback para o nome simples quando o arquivo não existe, barras preservadas na expressão de elevação e tradução do ENOENT. Suíte completa: 150 testes, 0 falhas. Detalhamento em [`docs/bugs/closed/electron-main-spawn-powershell-enoent-lista-dispositivos_2026-09-06T12-00.md`](docs/bugs/closed/electron-main-spawn-powershell-enoent-lista-dispositivos_2026-09-06T12-00.md).

## [2.12.75] - 2026-09-06

### Added
- **Aviso de atualização na home para quem desligou a verificação automática (`HomePage.tsx`, `App.tsx`)**:
  - Complemento do crash corrigido na 2.12.72. Com `autoCheckUpdates` desligado, `checkForUpdates(false)` retorna cedo (`autoUpdateService.ts:141`) e o modal automático **nunca** aparece — a única rota até uma versão nova era o botão dentro de Configurações, justamente o que quebrava. Quem estava nessa combinação ficava sem nenhum caminho dentro do app.
  - Agora, quando a verificação automática está desativada, a home mostra uma barra âmbar dizendo isso, com **Verificar agora**. O botão chama `checkForUpdates(true)` — o `force` ignora tanto a preferência desligada quanto o intervalo de 12 h — e abre o mesmo `AppUpdateModal` pelo callback `onOpenUpdateModal`, já usado pelo `SettingsPage`. Nenhum canal IPC novo.
  - A barra só aparece com a preferência desligada, e a checagem só sai da máquina quando o usuário clica: a escolha de não verificar sozinho continua valendo.
  - **Ressalva registrada:** isto não resgata quem já está travado nas v2.12.43/2.12.58 — como a correção da 2.12.72, o código novo só existe depois de atualizar. O que salva esse grupo é o modal automático (`App.tsx`, 3,5 s após abrir), que nunca passou pelo `SettingsPage` e segue íntegro nas builds antigas. Para quem tem o auto-check desligado *e* está numa build antiga, a única saída continua sendo reinstalar manualmente.

## [2.12.74] - 2026-09-06

### Fixed
- **Atualização BadAvatar USB sem formatar preservava estado do console de origem**: a exclusão introduzida na 2.12.68 só filtrava a cópia e deixava dumps e bancos antigos no pendrive. A preparação agora compara tamanho e SHA-256 com o manifesto validado e move somente cópias idênticas para `.xbox-downloader/quarantine/foreign-console-state-<id>/`. Logs e bancos modificados, jogos, perfis e saves são preservados. A migração roda mesmo com diário concluído, retoma após interrupção e não sobrescreve quarentenas anteriores; no modo RGH, limita-se a `Aurora/`.
- Testes cobrem atualização de um plano já concluído, preservação de dados do usuário, interrupção, repetição e rejeição de caminhos inseguros. O bug **Fatal Crash Intercepted!** permanece aberto: a causa da exceção ainda depende de dumps do console afetado e validação física.

## [2.12.73] - 2026-09-06

### Fixed
- **Erro de rede era classificado como "Falha no dispositivo local" e abortava o fallback (`local_resilient.go`, `fallback.go`)**:
  - Print do usuário: *"Army of Two 2 The 40th Day — Erro — Falha no dispositivo local. O download concluído foi preservado para nova tentativa: HuggingFace download failed: fa…"*. O `fa` cortado é o começo de `falha no dispositivo local`, o texto de `ErrLocalDelivery` (o corte é da foto; `QueuePage.tsx` já quebra linha em erros desde a 2.12.71).
  - `huggingface.go:52` passa **todo** erro de download por `classifyLocalStorageFailure`, que marcava como `ErrLocalDelivery` bastando duas coisas: `connection.Mode == "local"` **e** o texto do erro conter um dos ~30 fragmentos de `isLikelyLocalStorageError`/`isLikelyLocalDeviceError`. `fallback.go` então escrevia o status e **retornava**, descartando `ia` e `minerva` — e a ordem padrão é `["huggingface", "ia", "minerva"]`, ou seja, o **primeiro** provedor derrubava a cadeia inteira.
  - O casamento é `strings.Contains` sobre a mensagem já concatenada, sem nenhuma noção de **onde** a falha ocorreu. No Windows um socket abortado aparece como `wsarecv: The specified network name is no longer available.` (ERROR_NETNAME_DELETED), que casa o fragmento `network name is no longer available`; `iaDownloadRange` devolve isso como `read after N bytes: %w` e `iaDownloadSingleAttempt` como `request failed: %w`. Uma queda de conexão com o provedor passava a abortar tudo — justamente a falha que outro provedor resolveria. Agora `isNetworkError` filtra esses erros antes da classificação, e eles caem para o próximo provedor.
  - O filtro testa os **tipos concretos** `*net.OpError`, `*net.DNSError` e `*url.Error` — **nunca a interface `net.Error`**. No Windows `syscall.Errno` declara `Timeout()`/`Temporary()`, então um `*os.PathError` de disco cheio *também* satisfaz `net.Error`; a primeira versão desta correção usava a interface e teria desligado a classificação de armazenamento inteira, deixando a cadeia baixar mais gigabytes no mesmo disco cheio e sem telemetria. Achado na revisão e confirmado empiricamente (`Errno(112)` dentro de `*os.PathError`: `net.Error` → `true`, tipos concretos → `false`). `TestIsNetworkErrorSeparatesDiskFromSocket` trava exatamente isso e falha com a versão de interface.
  - **A mensagem culpava o hardware errado.** Na fase `download-http` nada tocou o dispositivo de destino ainda: em modo local o arquivo vai para `ToolsDir/Ready/<nome>/.source_hf.<ext>` (`huggingface.go:44-47`, idem `pipeline.go:179-183`), sempre no drive do executável. O disco cheio é o **do PC**, e o usuário era mandado conferir o pendrive. Novo `ErrLocalStaging`, embrulhado junto de `ErrLocalDelivery` nas fases `download-*`, faz a mensagem nomear o disco certo e pedir espaço livre. O job continua parando — outro provedor também não cabe num disco cheio.
  - **"O download concluído foi preservado" era falso** nessa fase: nada concluiu. O parcial de fato sobrevive (nenhum cleanup roda nesse `return`, e `loadSingleResume` retoma depois), mas o texto sugeria uma falha *posterior* a um download bem-sucedido. Agora só a fase de gravação no destino — onde o download realmente concluiu — usa esse texto.
  - **Este caminho escapava da telemetria.** Os dois `return` de `ErrLocalDelivery` (`fallback.go:140` e `:172`) acontecem **antes** do `telemetry.Report` que a 2.12.71 adicionou no fim de `ProcessGameWithFallback` — por isso só restava a foto da tela, sem nenhum log. Ambos passam por `haltOnLocalStorageFailure`, que reporta levando `providerErrors` mais o erro do provedor que parou a cadeia.
  - Contexto que só apareceu na investigação: o catálogo "HuggingFace" é **80% archive.org** (1345 links contra 343 do `huggingface.co`) — `validHuggingFaceDownloadURL` valida só esquema e extensão, nunca o host. O título do print é um `.rar` de **5,22 GiB no archive.org**, então o download usa o caminho chunked paralelo e a label "HuggingFace" na mensagem de erro aponta a fonte errada. Registrado em [`docs/bugs/open/2026-09-06-fallback-abortado-por-erro-classificado-como-dispositivo-local.md`](docs/bugs/open/2026-09-06-fallback-abortado-por-erro-classificado-como-dispositivo-local.md), junto do defeito **não corrigido** aqui: em modo local o `archivePath` ignora a seleção do volume mais folgado (`bestFixedVolume`) e fica preso ao drive do app, porque é assim que ele sobrevive ao `cleanupGameScratch` entre tentativas de provedor.
  - **Não corrigido nesta versão** (registrado no doc do bug): as fases `extract-*` e `convert-god` também rodam no `TempDir` do PC — `outputRoot()` devolve `s.App.TempDir` incondicionalmente — mas continuam dizendo "Falha no dispositivo local", porque `stage_checkpoint.go:287,296` constroem `ErrLocalDelivery` direto, sem passar por `classifyLocalStorageFailure`. Também segue aberta a assimetria entre modos (em modo FTP o mesmo disco cheio não interrompe a cadeia).
  - Testes: `TestIsNetworkErrorSeparatesDiskFromSocket`, `TestClassifyLocalStorageFailureStillHaltsOnRealDiskError`, `TestClassifyLocalStorageFailureIgnoresNetworkErrors` e `TestClassifyLocalStorageFailureSeparatesStagingFromDevice`.

## [2.12.72] - 2026-09-06

### Fixed
- **Crash do renderer ao verificar atualizações (`SettingsPage.tsx`)**:
  - `Uncaught ReferenceError: onOpenUpdateModal is not defined` derrubava a interface inteira em Configurações. Achado na triagem da telemetria: eram os **3 únicos erros com status `open`** do projeto (ids **4850**, **4660**, **4361**), o mais recente em 2026-09-06 04:37, atingindo tanto a v2.12.43 quanto a v2.12.58 — ou seja, presente há pelo menos três releases.
  - A prop `onOpenUpdateModal` estava declarada na interface `SettingsPageProps` (linha 56), era passada por `App.tsx` (linha 391) e usada em três pontos (244, 245 e 784), mas **nunca foi desestruturada** dos props do componente. Em tempo de execução o identificador ficava livre, e ler um identificador não declarado lança `ReferenceError` — inclusive dentro da guarda `onOpenUpdateModal && onOpenUpdateModal(...)` da linha 784, que parece defensiva mas não protege contra isto (só protegeria se fosse uma propriedade `undefined`).
  - Consequência prática: o usuário clicava em *Verificar atualizações*, e **se houvesse uma versão nova** (o único caminho que chega à linha 244) a tela quebrava — justamente quem mais precisava atualizar não conseguia.
  - O `tsc` já acusava os quatro `TS2304: Cannot find name 'onOpenUpdateModal'`, mas o build do renderer usa Vite/esbuild, que **não faz checagem de tipos** — o erro passou direto para produção. Correção: uma linha, acrescentando `onOpenUpdateModal` à desestruturação.

## [2.12.71] - 2026-09-06

### Added
- **Falha definitiva de download passa a ser reportada à telemetria (`fallback.go`)**:
  - Relato de usuário com print: *"Download falhou em todas as fontes. Erros: HuggingFace: jogo nao encontrado no catalogo | Internet Archive: GOD conv…"* — cortado exatamente onde começaria a causa. O usuário afirmou que **todo** jogo falhava, e não havia como saber o porquê: a telemetria não tinha nenhum ponto de captura para este caminho.
  - Os 5 pontos de captura do backend Go cobriam só **pânico** (`middleware.go::RecoverMiddleware`, `handlers.go::handleTrigger.launcher`) e **falha de boot** (`main.go`: `SetupPaths`, `Listen`, `Serve`). Todo erro de pipeline — download, extração, conversão GOD, FTP, gravação local — é um `error` **tratado**, então nunca vira pânico, então nunca era reportado. `ProcessGameWithFallback` terminava em `LogStatus(gameName, "Error", message)`, que é apenas um `JobQueue.Store` num `sync.Map` alimentando a tela ([`app.go`](src/server/app/app.go)). A causa morria ali e no stdout da máquina do usuário.
  - Agora o funil único por onde passa toda falha definitiva de download reporta como `pipeline` / `fallback.go::ProcessGameWithFallback`, levando `providerErrors` como `logs` — cada entrada é o erro **integral** de um provedor, sem o truncamento da tela. O `Report` já é não-bloqueante (`terminal=false` envia em goroutine), guardado por `recover()`, com dedup por `component|message` e cap de 4000 chars.
  - **Miss de catálogo não é reportado.** `isCatalogMissError()` filtra `jogo nao encontrado no catalogo` e `plataforma X nao suportada no HuggingFace`: é o resultado *normal* de sondar um provedor que não tem o título, não um defeito. Só há reporte quando ao menos um provedor falhou por outro motivo — caso contrário o painel encheria de não-bugs.

### Fixed
- **A causa do erro na fila era ilegível (`QueuePage.tsx`)**:
  - `job.message` era renderizado com a classe `truncate` (uma linha, sem quebra, cortado com reticências). Numa mensagem agregada como a do fallback, o que sobrava na tela era a parte **inútil** (o miss de catálogo do HuggingFace) e o que sumia era a parte que importa (a falha real do Internet Archive). O texto completo só existia no atributo `title` — tooltip de hover, inacessível em tela grande ou sem mouse.
  - Mensagens de estado `Error` agora quebram linha (`whitespace-pre-wrap break-words`) e usam a cor de erro. Mensagens de progresso continuam truncadas — são curtas e a truncagem ali é desejável.
  - Mesma classe de defeito corrigida na 2.12.70 para o *"Erro desconhecido"*: erro que existe, mas não chega ao usuário.

### Changed
- **Política de privacidade passa a descrever a telemetria que sempre existiu (`docs/privacy.html`)**:
  - A página afirmava, em três lugares (o `<meta name="description">`, o `og:description` e o corpo): *"The app does **not** phone home, send crash reports, beacon usage events, or contact any server we operate. **There is no telemetry of any kind.**"* e *"GODsend 360 doesn't collect anything."*
  - Isso **já era falso** antes desta versão: o reporte de erros está em `enabled = true` por padrão ([`config.go`](src/server/app/config.go), opt-out por `errorReporting` no `config.json`) e envia pânicos e falhas de boot para `digitalstoregames.pythonanywhere.com/logErr` desde que a telemetria foi introduzida. A mudança desta versão amplia o que sai da máquina — passa a incluir o nome do jogo e o erro de cada provedor —, o que tornaria a página ainda mais incorreta.
  - Nova **seção 2, "Automatic error reports"**, declarando: o endpoint, os dois gatilhos (crash e falha de download em todas as fontes), os campos enviados, e o fato — não documentado até aqui — de que **relatórios de crash anexam os últimos 256 KB do log do dia** (`readLogTail`, `MAX_LOG_BYTES` em `infrastructure/telemetry.ts`), que pode conter caminhos locais, letras de unidade e nomes de jogos. Também o que **não** é enviado e como desligar (`"errorReporting": false` no `config.json`, que o Electron repassa ao backend como `GODSEND_ERROR_REPORTING=0`).
  - Seções 2–7 renumeradas para 3–8; data de "Last updated" atualizada.

## [2.12.70] - 2026-09-05

### Fixed
- **"Erro desconhecido" ao adicionar um jogo à fila (`browseHandlers.ts`, `backendHttp.ts`, `BrowsePage.tsx`)**:
  - O diálogo *Destino do jogo* podia recusar a inclusão exibindo apenas **"Erro desconhecido"**, sem nenhuma pista do motivo. Eram três defeitos somados no mesmo caminho:
  - **1. A recusa do backend era invisível.** `middleware.go::jsonError` responde `{"state":"Error","message":"…"}` com status 4xx/5xx, mas `browse:queue-game` só testava `reg.error`/`trig.error` — chave que essa resposta **nunca** tem. Toda recusa de `/register` e `/trigger` passava batido: 400 (parâmetro ausente), 409 (`O dispositivo local nao esta pronto ou foi desconectado` — o pendrive/HD selecionado não aceitou o marcador de identidade), 422 (multidisco bloqueado) e 500 (pânico capturado). O app respondia `{ ok: true, status: "triggered" }` e o jogo simplesmente não entrava na fila. Mesma cegueira para as respostas 200 de "não achei" (`local_unavailable`, `minerva_unavailable`, `hf_unavailable`), que traziam o motivo em `message` e eram exibidas como *"Na fila! Status: hf_unavailable"*.
  - **2. `backendGet()` descartava o código HTTP.** Resolvia com o corpo cru independentemente do status, então nem o chamador mais cuidadoso conseguia separar resposta de recusa. Agora existe `backendGetWithStatus()` devolvendo `{ status, body }`; `backendGet()` continua entregando só o corpo para os 15 chamadores que não precisam do status. As rejeições também deixaram de ser o literal `"Timeout"`: agora nomeiam o código do erro, a URL e o limite de 120 s.
  - **3. Nada garantia uma explicação.** O `catch` do handler devolvia `err.message` puro — vazio ou `undefined` quando o que foi lançado não era um `Error` com mensagem — e a `QueueDialog` preenchia a lacuna com o literal `"Erro desconhecido"`. Pior: `handleQueue` não tinha `try/catch`, então uma rejeição do IPC deixava o botão travado em *"Enfileirando…"* para sempre, sem nunca chamar `setQueuing(false)`.
  - Agora `backendFailureReason()` (novo `infrastructure/backendFailure.ts`, sem dependência do Electron e coberto por `tests/unit/backendFailure.test.cjs`) reconhece as três formas de falha do backend, e `errorMessage()` garante texto não vazio para qualquer valor lançado. `handleQueue` ganhou `try/catch/finally` — o botão sempre volta ao estado normal — e o literal `"Erro desconhecido"` saiu do diálogo. Se ainda assim chegar uma resposta sem motivo, a mensagem mostra a resposta recebida e o caso é reportado à telemetria (`electron-renderer`/`handleQueue`), em vez de morrer na tela do usuário.

- **Pânico no pipeline deixava de dizer o que quebrou, e não era reportado (`handlers.go`)**:
  - O `recover()` do `launcher` em `handleTrigger` gravava na fila do usuário o literal `"Server crashed during processing"` — a mensagem vai crua para a tela (`QueuePage.tsx` renderiza `job.message`), então o usuário via um jogo em erro sem nenhuma pista do motivo. Diferente do `RecoverMiddleware`, esse `recover()` também **não** chamava `telemetry.Report`, de modo que o pânico só existia no log da máquina do usuário.
  - Encontrado no log local de 2026-09-02: `PANIC processing Grand Theft Auto 5: runtime error: invalid memory address or nil pointer dereference`, com stack em `pipeline.(*Service).ProcessGameWithFallback` (`fallback.go:54`) — o mesmo caminho `source=unified` usado pelo Catálogo Online. A função foi reescrita em 2026-09-03 (90 inserções / 107 remoções); **não está confirmado** se o nil deref sobreviveu à reescrita.
  - Agora a fila mostra `Erro interno ao processar: <pânico>` e o caso é reportado como `http-server` / `handlers.go::handleTrigger.launcher`, com a stack anexada.

### Changed
- **Mensagem de IP do Xbox traduzida**: `"No Xbox IP configured. Check Settings → Xbox connection."` passa a *"Nenhum IP do Xbox configurado. Verifique Configurações → conexão com o Xbox."*, alinhada ao resto do diálogo.
- **Banner do backend Go**: `main.go` anunciava `v2.12.66` no `[INFO]` inicial e `v2.12.69` no banner — as duas linhas agora acompanham a versão do release.

## [2.12.69] - 2026-09-05

### Changed
- **Revertida a remoção do `Aurora.Restart()` em `XboxCompanionReady.lua` (`readyToPlayConfiguration.ts`)**:
  - A remoção partia da suspeita de que reiniciar a dashboard durante a fase `ContentScripts` do próprio boot pudesse ser a origem do banner *Fatal Crash Intercepted!*. A suspeita estava errada quanto ao efeito: a chamada é deliberada e necessária. [`docs/READY-TO-PLAY-AURORA.md`](docs/READY-TO-PLAY-AURORA.md) descreve a sequência — os scan paths inseridos durante a carga dos Content Filters só valem na inicialização seguinte, *"quando os caminhos já existem antes de o Content Manager carregar a biblioteca"*. Sem o reinício, o usuário teria que desligar e religar o console à mão para a biblioteca aparecer.
  - O mesmo documento aponta [XboxUnity/AuroraScripts](https://github.com/XboxUnity/AuroraScripts) como a referência de API usada no projeto, e ela documenta `Aurora.Restart()`, `Sql.Execute()` e `Sql.ExecuteFetchRows()`. A justificativa original apoiava-se em `Aurora.Restart` não constar de [`docs/reference/aurora.md`](docs/reference/aurora.md) — literal, porém enganoso: aquele arquivo é uma referência condensada, não a fonte usada para esta API.
  - `READY_TO_PLAY_CONFIGURATION_VERSION` volta a `3`; o conteúdo gerado é de novo o da 2.12.68.
  - A hipótese de **laço de reinício** continua de pé e não foi descartada: se `ensureScanPath` voltar a reportar mudança a cada boot (divergência de `deviceid`, por exemplo), o reinício "uma única vez" se repete indefinidamente. Fica registrada em [`docs/bugs/closed/2026-09-05-fatal-crash-intercepted-pendrive-preparado.md`](docs/bugs/closed/2026-09-05-fatal-crash-intercepted-pendrive-preparado.md), em vez de justificar quebrar o recurso. O sinal do laço não está no `crashlog.txt` e sim em `Aurora\Data\Logs\debug.log`: mais de uma ocorrência de `Xbox 360 Companion: caminhos configurados; reiniciando Aurora.` por preparação.

## [2.12.68] - 2026-09-05

### Fixed
- **Diagnóstico do "Fatal Crash Intercepted!" no console (`readyToPlayConfiguration.ts`)**:
  - O banner *Fatal Crash Intercepted!* aparece ao ligar o Xbox com o pendrive preparado. **A autoria do texto não foi confirmada**: a string não existe em nenhum dos 643 arquivos do pacote (os executáveis do Aurora e do DashLaunch são comprimidos, então isso não a descarta). Dois manipuladores de crash rodam nesse ambiente e qualquer um poderia emiti-lo — o `exchandler` do DashLaunch, ligado por padrão quando ausente do `launch.ini`, e o do próprio Aurora, que é quem gera os `Data\Logs\*.crash.log`. O que os dois têm em comum: **algo lançou uma exceção não tratada**.
  - Investigar era impossível pelo lado do DashLaunch, porque o `launch.ini` gerado pelo app não definia `Dumpfile` e, sem ele, o texto da exceção sai **apenas pela UART**.
  - Adicionado `Dumpfile = Usb:\crashlog.txt` à seção `[Paths]`. Na próxima ocorrência o endereço da falha e o módulo ficam legíveis em `crashlog.txt`, na raiz do próprio pendrive. Ressalvas do DashLaunch: com mais de um dispositivo USB o arquivo pode cair no primeiro enumerado, e o caminho só é resolvido no boot — no BadAvatar o pendrive já está presente ao ligar.

### Removed
- **Estado do console de origem deixa de ser replicado no pendrive (`fixedBadAvatarPreparationService.ts`)**:
  - O pacote BadAvatar foi capturado de um console real e 26 dos seus 643 arquivos (536 KB) eram estado daquela máquina, gravados byte a byte em todo pendrive preparado: 9 crash dumps do Aurora com os respectivos `.callstack`, os `debug.log`/`debug.log.last` do Aurora e do FreeStyle, e os bancos `content.db`/`settings.db` do FreeStyle — este último descrevendo 68 jogos, 10 títulos recentes e 5 seriais de dispositivo de um **HD interno** (`Hdd1:`) que não existe no pendrive do usuário.
  - Nada disso tem função no destino e o Aurora e o FreeStyle recriam o que precisam no primeiro boot. Os próprios crash dumps replicados documentam um loop de travamento durante o scan de USB naquele console (`ProfileMonitor: 0(0) - Corrupted profile!` → `Starting ScanPath: ...Usb0\JOGOS GOD e XEX` → exceção `0xc0000025`, repetida três vezes), ou seja, o app entregava ao usuário o diagnóstico de outra máquina como se fosse dele.
  - O perfil corrompido em `Content/E0002FF78DFBDE7B/` **continua sendo gravado**: ele é o vetor do exploit BadAvatar, não lixo de estado.

### Changed
- **`READY_TO_PLAY_CONFIGURATION_VERSION` passa de `2` para `3`**: o diário transacional vive em `<pendrive>/.xbox-downloader/transactions/` e é identificado por um `transactionId` derivado do escopo `badavatar-ready-to-play-vN`. Como o conteúdo do plano mudou (novo `launch.ini`, 26 arquivos a menos), manter a versão faria `verifyTransactionJournalAgainstPlan` recusar o diário antigo com *"O diário transacional não pertence ao plano de escrita informado"* ao repreparar um pendrive já usado.

## [2.12.67] - 2026-09-04

### Fixed
- **Carregamento Instantâneo do Catálogo Online e Otimização do Scanner de Jogos Locais (`BrowsePage.tsx`, `localGameScannerService.ts`, `handlers.go`)**:
  - **Desacoplamento do Carregamento Online**: O catálogo online agora é exibido instantaneamente (< 50ms) a partir da memória/cache local sem esperar pelo scan síncrono de discos e pendrives USB do PC.
  - **Varredura Local em Background e Paralela**: A detecção de jogos locais instalados (para exibição de selos "Baixado") roda em segundo plano para o catálogo online e em paralelo (`Promise.all`) para a aba de biblioteca local, eliminando o congelamento da tela no spinner *"Carregando a lista de jogos..."*.
  - **Cache em Memória e Deduping de Varredura**: Implementado cache de 15 segundos (`SCAN_CACHE_TTL_MS`) com reuso de promessas em voo no `scanUsbAndLocalGames`, evitando reexecução repetida de scripts PowerShell e sondagens WMI ao alternar rapidamente entre abas de plataformas.
  - **Limite de Profundidade em `getDirectorySizeBytes`**: Limitada a recursão de cálculo de tamanho para evitar travamentos de I/O em pendrives FAT32 lentos ou diretórios com milhares de arquivos.
  - **Preservação de Discos Secundários na Mesclagem Unificada (`handlers.go`)**: A chave de deduplicação de provedores agora inclui o número do disco (`:discN`), garantindo que lançamentos multidisco mantenham todos os discos disponíveis no catálogo unificado.

## [2.12.66] - 2026-09-04

### Added
- **Agrupamento Automático e Download em Lote para Jogos Multidisco (`BrowsePage.tsx`, `browseHandlers.ts`, `compat.go`, `handlers.go`)**:
  - **Agrupamento Visual no Catálogo**: Jogos com múltiplos discos (ex: `(Disc 1)`, `(Disc 2)`, `(Disc 1 of 4)`, `(Installation Disc)`, `(Game Disc)`) agora são consolidados em um único card de jogo na visualização da biblioteca/loja, exibindo um badge indicativo com o total de discos (ex: `2 Discos`, `4 Discos`).
  - **Seleção de Versões Enriquecida**: No seletor de versões/edições regionais, jogos multidisco exibem o selo indicando a quantidade de discos inclusos na versão selecionada.
  - **Download e Enfileiramento Completo de Todos os Discos**: Ao clicar para baixar ou enfileirar um jogo multidisco, todos os discos complementares pertencentes à mesma versão são adicionados à fila de download e instalados sequencialmente no destino escolhido (pendrive USB ou console via FTP).
  - **Suporte Nativo no Backend HTTP & Scripts Aurora**: O endpoint `/trigger` do servidor Go enfileira automaticamente os discos companheiros do catálogo ativo, garantindo que instalações disparadas pelo Aurora Dashboard ou via API HTTP também baixem todos os discos de forma consistente sem duplicações de tarefas.
  - **Extração Robusta de Título de Release (`models/compat.go`)**: Implementada lógica pura de parsing para extração de `DiscInfo`, `ExtractReleaseTitle`, `FindCompanionDiscs` e detecção de discos secundários (`IsSecondaryDisc`), suportando variações de nomenclaturas numéricas (1 a 9) e funcionais (Installation, Bonus, Data, Play, Single-player, Multiplayer).

## [2.12.65] - 2026-09-03

### Fixed
- **Formatação Resiliente em Cascata para Pendrives e Mídias USB Removíveis (`fat32Format.ts`, `fat32FormatGuard.test.cjs`)**:
  - Corrigido o erro `StorageWMI 40000: Not enough available capacity` que ocorria ao tentar recriar partição em pendrives pequenos (<= 32 GB) via PowerShell WMI (`New-Partition`).
  - Implementado particionamento e limpeza direta via `diskpart` (`clean` + `convert mbr` + `create partition primary` + `active`), contornando limitações do subsistema WMI do Windows em mídias USB removíveis.
  - Implementada estratégia em cascata resiliente: tenta `Format-Volume`, em seguida `fat32format.exe`, seguido de `format.com /FS:FAT32` e, se o sistema de arquivos anterior estiver danificado (ex: FAT16, mídia inválida ou trilha 0 defeituosa), recria a tabela MBR limpa via `diskpart` e formata em FAT32.
  - Expandida a busca pelo executável `fat32format.exe` para cobrir pastas de desenvolvimento, distribuição e aplicativos empacotados.

## [2.12.64] - 2026-09-03

### Fixed
- **Resolução de Conflitos de Bloqueio (`GetLastError()=32` / Acesso Negado) e Formatação FAT32 Nativa (`fat32Format.ts`, `fat32FormatGuard.test.cjs`)**:
  - Eliminada a dependência frágil de scripts de texto do `diskpart` (que gerava erros de *Acesso negado* em partições MBR lógicas e ignorava sub-erros).
  - Implementada formatação nativa de alta performance e compatibilidade via cmdlets de armazenamento do PowerShell (`Format-Volume -FileSystem FAT32`) para pendrives e cartões de memória de até 32 GB (ex: 2 GB, 4 GB, 8 GB, 16 GB, 32 GB), com fallback automático de reestruturação de partição caso o sistema de arquivos anterior esteja corrompido.
  - Adicionado fechamento proativo de janelas do Explorador de Arquivos (`explorer.exe`) no início e durante todas as etapas da formatação, liberando handles e impedindo o erro de bloqueio de compartilhamento (`ERROR_SHARING_VIOLATION` / `GetLastError()=32`) no `fat32format.exe` para unidades maiores que 32 GB.
  - Implementado loop resiliente de retentativas com backoff exponencial para liberação de dispositivos USB em uso pelo sistema antes de abortar.

### Fixed
- **Supressão do Prompt do Windows e Fechamento Automático do Explorador de Arquivos na Formatação de USB (`fat32Format.ts`)**:
  - Adicionada pré-formatação rápida em NTFS (`format fs=ntfs quick`) no script de particionamento com `diskpart` antes da atribuição da letra de unidade (`assign letter`). Com isso, a partição nunca entra no estado RAW perante o Shell do Windows, eliminando a exibição da janela modal nativa do sistema operacional (*"Formate o disco na unidade X: para poder usá-lo"*).
  - Implementado fechamento automático e silencioso de qualquer janela do Explorador de Arquivos (`explorer.exe`) aberta pelo AutoPlay para a unidade do pendrive durante a formatação FAT32 e remount.

## [2.12.62] - 2026-09-03

### Added
- **Diagnóstico de Saúde e Reparo Automático de FAT32 com CHKDSK (`driveRepairService.ts`, `DriveRepairModal.tsx`, `driveMaintenanceHandlers.ts`, `windowsUsbDeviceService.ts`, `preload.ts`)**:
  - Implementado serviço de diagnóstico de integridade do volume que inspeciona `HealthStatus`, `OperationalStatus` e inconsistências estruturais no FAT32 de pendrives e HDs conectados.
  - Adicionado banner visual de alerta na aba *Jogos Instalados* e na tela de *Preparar Dispositivo* quando a unidade apresentar status `Warning`, `Full Repair Needed` ou necessidade de reparo.
  - Integrado botão e modal interativo **"Reparar (CHKDSK)"** com execução não interativa do utilitário CHKDSK (`/f /x`), exibição de logs em tempo real em console embutido e restauração de tabelas FAT e diretórios danificados em 1 clique.

- **Testador de Autenticidade e Capacidade Real contra Pendrives Falsificados (`fakeDriveProbeService.ts`, `FakeDriveProbeModal.tsx`, `fakeDriveProbeService.test.cjs`)**:
  - Criada ferramenta integrada para detecção de pendrives falsificados com chips de memória reprogramados (ex: 8/16 GB reportando 64/128 GB).
  - Executa testes estratégicos com blocos determinísticos assinados com hash SHA-256 ao longo de checkpoints de capacidade e monitora ativamente o bloco sentinela zero (`wrap-around detection`), alertando com precisão a capacidade física real estimada antes que o usuário perca arquivos e jogos.

- **Ejeção Segura e Flush de Buffers de Volume no Windows (`freespace_windows.go`, `local_resilient.go`, `windowsUsbDeviceService.ts`)**:
  - Implementada função nativa `FlushVolumeBuffers` no backend Go que aciona `FlushFileBuffers` no handle do volume físico (`\\.\X:`) ao concluir a transferência local de jogos, garantindo que toda a cadeia de clusters FAT32 seja gravada no chip de memória antes do desmonte.
  - Adicionado botão **"Ejetar"** na interface para desmontagem e descarregamento seguro de pendrives no Windows.

## [2.12.61] - 2026-09-03


### Fixed
- **Filtro Defensivo contra Corrupção no Scanner de Jogos Locais/USB (`localGameScannerService.ts`, `localGameScannerService.test.cjs`)**:
  - Implementada função `isCorruptedFolderName` para detectar e ignorar diretórios e arquivos contendo caracteres de controle ASCII (`\x00` a `\x1F`, `\x7F` a `\x9F`), caracteres de substituição Unicode (`\uFFFD`) e nomes vazios resultantes de corrupção do sistema de arquivos FAT32.
  - Validação estrutural estrita: diretórios escaneados só são reconhecidos como jogos legítimos se possuírem assinatura de executável (`default.xex`), estrutura de contêiner GOD (`00007000`, `000D0000`, `.data`), contêiner STFS LIVE/PIRS válido com Title ID, ou manifesto `godsend.ini`.
  - Eliminado o fallback permissivo que rotulava qualquer pasta corrompida ou vazia de 0 MB como formato GOD com caracteres ilegíveis na aba *Jogos Instalados*.

## [2.12.60] - 2026-09-03

### Added
- **Botão de Retry (Tentar Novamente) na Fila de Tarefas (`QueuePage.tsx`, `handlers.go`, `router.go`, `browseHandlers.ts`, `preload.ts`)**:
  - Adicionado botão de Retry com ícone `RotateCcw` e destaque visual nas tarefas da fila em estado de erro, permitindo ao usuário reiniciar ou retomar instantaneamente o processo a partir da interface.
  - Criado endpoint HTTP `GET/POST /queue/retry?game=GameName` no backend Go, que limpa o status de erro e reexecuta o pipeline reaproveitando os arquivos baixados mantidos em cache.
  - Implementada revalidação automática de identidade do pendrive/disco local (`PrepareLocalDevice`) ao tentar novamente caso o dispositivo USB tenha sido reconectado pelo usuário.
  - Adicionado handler IPC `xbox:retry-queue-item` e exposto `window.godsendApi.retryQueueItem` no preload do Electron.

### Fixed
- **Resiliência a Travas Temporárias na Renomeação Atômica Local (`local_resilient.go`)**:
  - Implementada micro-retentativa defensiva com backoff em `copyLocalEntry` ao renomear arquivos recém-gravados (`os.Rename`), prevenindo erros transitórios de travamento causados por antivírus, Windows Defender ou indexadores de arquivo.

## [2.12.59] - 2026-09-02

### Fixed
- **Resiliência de Downloads e Prevenção de Falhas por Velocidade Baixa (`fallback.go`, `config.go`, `progress.go`, `ia.go`, `torrent.go`, `settingsService.ts`)**:
  - **Amortecimento de Carência e Inicialização:** Aumentado o período de carência de monitoramento de velocidade de 15s para 45s (`LowSpeedGracePeriod`) e duração sustentada de 10s para 20s (`LowSpeedSustainedDuration`), impedindo falsos positivos causados por conexões em estágio inicial (handshakes TLS, redirecionamentos de CDN do HuggingFace e alocação de faixas).
  - **Medição Apenas Após Primeiro Byte:** Adicionado `FirstByteTime` no `ProgressWriter` e no download chunked do Internet Archive para que o tempo decorrido seja medido apenas após o início da transferência efetiva de dados, evitando divisão prematura por tempo de espera de resposta HTTP.
  - **Fallback Não-Destrutivo com Retomada Irrestrita:** Caso todos os provedores operem abaixo da velocidade esperada ou ocorra timeout de velocidade, o pipeline de fallback não descarta o jogo; ele seleciona a fonte preferencial e retoma o download aproveitando os checkpoints existentes (`.part`/markers) com monitoramento de velocidade liberado (`SetSpeedCheckBypass`), garantindo a conclusão de downloads em conexões mais lentas ou servidores congestionados.
  - **Configuração de Velocidade Mínima Personalizável (`GODSEND_MIN_DOWNLOAD_SPEED`):** Adicionado suporte para configuração da taxa mínima ou desativação completa (`0`) via variável de ambiente e configuração no Electron.
  - **Redução do Threshold Padrão:** Ajustado o threshold padrão de velocidade mínima de 1.0 MB/s para 512 KB/s (`MinDownloadSpeedThreshold = 512 KB/s`).

## [2.12.58] - 2026-09-02

### Performance
- **Otimização e Aceleração da Gravação e Verificação em Dispositivos USB e Locais (`local_resilient.go`, `local_install.go`, `local_resilient_test.go`)**:
  - **Manifesto Instantâneo sem Pré-Leitura:** Refatorada a função `buildLocalCopyManifest` para obter caminhos e tamanhos em milissegundos sem realizar pré-leitura completa de gigabytes do disco apenas para calcular hashes antes da cópia.
  - **Streaming Hash (Cálculo em Tempo Real):** O hash SHA-256 da origem agora é calculado em fluxo contínuo durante a transmissão de bytes para o pendrive (`io.MultiWriter`), com custo zero de I/O adicional.
  - **Buffers de E/S Ampliados (4 MB):** Buffer de cópia aumentado de 1 MB para `app.CopyBufferSize` (4 MB), aumentando a vazão do barramento USB e reduzindo o overhead de chamadas de sistema no Windows.
  - **Verificação Atômica Rápida:** Implementada validação pós-gravação rápida baseada em confirmação de flush do sistema de arquivos (`Sync()`), integridade de descritor e verificação exata de tamanho em bytes, dispensando a releitura completa do jogo a partir do pendrive USB (com suporte a verificação profunda via `GODSEND_FULL_VERIFY`).
  - **Progresso Granular em Tempo Real:** Atualização contínua de status em bytes para arquivos grandes, evitando travamentos visuais de porcentagem na interface durante a gravação.

## [2.12.57] - 2026-09-02

### Fixed
- **Detecção e Listagem de Jogos no Pendrive e Dispositivos Locais (`localGameScannerService.ts`, `huggingface.go`, `helpers.go`)**:
  - Corrigida a detecção de jogos no pendrive e unidades conectadas para suportar todos os tipos de subpastas e pacotes Xbox 360 (`00007000`, `000D0000`, `00000002`, `00004000`, `00080000`, `00020000`, `00040000` e arquivos com diretórios `.data`).
  - Implementado escaneamento abrangente de pastas de jogos (`Games`, `games`, `Jogos`, `jogos`, `Xbox360`, `apps`, etc.) e suporte a pastas de jogos na raiz da unidade (ex: `E:\Gears of War 3 - 4D5308AB\`).
  - Isolamento defensivo com `try/catch` individual por pasta escaneada, impedindo que entradas corrompidas ou temporárias abortem o escaneamento do pendrive.
  - Implementado suporte nativo a pacotes GOD e conteúdos STFS no pipeline de downloads do HuggingFace (`huggingface.go`), permitindo extração e instalação direta de pacotes GOD na pasta `Games/` ou via FTP para o console sem falhas de formato.
  - Adicionado helper `helpers.FindGODPackage` no backend Go para identificar e estruturar pacotes GOD mesmo em arquivos aninhados.

## [2.12.56] - 2026-09-01

### Fixed
- **Prevenção de Panic por Nil Pointer no Pipeline de Provedores com Fallback (`fallback.go`)**:
  - Corrigido bug crítico onde a verificação de limite de tamanho de arquivos FAT32 (`strings.Contains(lastErr.Error(), ...)`) no caso do provedor HuggingFace era executada antes da verificação `if lastErr == nil`, resultando em desreferenciamento de ponteiro nulo (`nil pointer dereference panic`) quando o download e extração eram concluídos com 100% de sucesso.
  - Implementadas funções auxiliares defensivas (`isFAT32LimitError` e `isDownloadTooSlowError`) com verificação estrita de `err == nil` para todos os provedores do fallback (HuggingFace, Internet Archive e Minerva), impedindo falhas em cascata.
  - Adicionada suíte de testes unitários para resiliência a ponteiros nulos no pipeline (`fallback_test.go`).

## [2.12.55] - 2026-09-01

### Fixed
- **Resolução e Busca de Capas de Jogos Populares (GTA 5, GTA 4, Skyrim, Minecraft, CoD, etc.) (`coverArtService.ts`, `browseHandlers.ts`)**:
  - Corrigido falso positivo por prefixo no XboxUnity onde buscas por `Grand Theft Auto V` retornavam `Grand Theft Auto Vice City` (`5454000F`).
  - Corrigido truncamento destrutivo de palavras em `generateSearchCandidates` que reduzia `Grand Theft Auto IV` para `Grand Theft Auto` (fazendo com que caísse na capa do GTA 3).
  - Implementada indexação local em memória de bases de Title IDs (`xboxdb_browse_pairs.json`, `gist_title_ids.json`, `iso2god_titles.jsonl` e dicionário curado), permitindo resolver Title IDs exatos (ex: `545408A7` para GTA V / GTA 5, `545407F2` para GTA IV / GTA 4 / EFLC, `545408B8` para GTA San Andreas, `425307E6` para Skyrim, etc.) e priorizá-los nas consultas de capas.
  - Implementada conversão bidirecional de algarismos romanos para arábicos (`V` <-> `5`, `IV` <-> `4`, `III` <-> `3`, etc.) e expansões de franquias (`GTA` <-> `Grand Theft Auto`, `COD` <-> `Call of Duty`, `MW3` <-> `Modern Warfare 3`, etc.).
  - Adicionado tratamento para erros ortográficos comuns (`Grand Thief Auto` -> `Grand Theft Auto`).
  - Implementada validação de falsos positivos no retorno da API do XboxUnity para buscas textuais (filtrando itens com nomes de jogos diferentes dentro da mesma franquia).
  - Implementada purga automática de arquivos de cache em disco legados/corrompidos (`purgeCorruptedLegacyCoverCache`) para garantir que capas previamente gravadas de forma incorreta sejam substituídas pelas artes autênticas.

### Added
- **Suite de Testes Unitários para Resolução de Capas (`coverArtService.test.cjs`)**:
  - Testes cobrindo normalização de títulos, remoção de idiomas/regiões compostas, geração de candidatos e resolução determinística de Title IDs para franquias populares (GTA 5, GTA 4, Grand Thief Auto, Skyrim, Minecraft, Call of Duty, Bully, Far Cry, etc.).

## [2.12.54] - 2026-09-01

### Added
- **Rótulos e Badges em Todos os Itens da Barra Superior (`MainNav.tsx`, `App.tsx`, `HomePage.tsx`, `LibraryPage.tsx`)**:
  - Adicionados rótulos de texto descritivos em todos os botões de navegação da barra superior (Início, Jogos Instalados, Fila, Baixar Jogos, Configurações, Biblioteca Xbox, Terminal, Ferramentas e Reconectar), padronizando a experiência visual iniciada no botão "Jogos Instalados".
  - Ícones com acentuação de cor temática (Início em azul celeste, Jogos Instalados em esmeralda, Fila em âmbar, Baixar Jogos em azul, Biblioteca em roxo, Ferramentas em laranja, Configurações em ardósia).
  - Badge em pílula integrado no botão "Fila" para exibir a quantidade de tarefas em processamento em tempo real.
  - Sincronização completa das propriedades de navegação entre `App.tsx`, `HomePage.tsx` e `LibraryPage.tsx`.

## [2.12.53] - 2026-09-01

### Fixed
- **Carregamento e Exibição das Capas 2D dos Jogos Instalados (`UsbGamesPage.tsx`, `coverArtService.ts`, `browseHandlers.ts`)**:
  - Corrigida a propriedade de leitura da capa no retorno da IPC `browseFetchCover` em `UsbGamesPage.tsx` (estava lendo `cRes.cover` em vez de `cRes.dataUrl`), fazendo com que as capas nunca fossem renderizadas.
  - Implementado carregamento sob demanda com `IntersectionObserver` e debounce para cada card de jogo instalado (`InstalledGameCard`), garantindo fluidez e renderização imediata das artes oficiais 2D em proporção 3/4 idêntica ao catálogo (`BrowsePage.tsx`).
  - Adicionado suporte a busca dupla de capas (por nome amigável e fallback por Title ID hexadecimal no XboxUnity).
  - Adicionada etapa `stripVersion` em `coverArtService.ts` (`generateSearchCandidates`) para remoção de sufixos numéricos de versão (ex: `DashLaunch 3.21` ➔ `DashLaunch`), possibilitando encontrar as capas de homebrews no XboxUnity com 100% de sucesso.
  - Identificação aprimorada de arquivos internos em pastas GOD (`scanContentDirectory`): quando o nome for o código hex, descobre automaticamente nomes amigáveis embutidos (ex: identifica `DashLaunch` para `10102001`).

### Changed
- **Renomeação de "Jogos no Pendrive" para "Jogos Instalados" (`MainNav.tsx`, `App.tsx`, `HomePage.tsx`, `UsbGamesPage.tsx`)**:
  - Atualizado o rótulo do botão na barra superior (`MainNav.tsx`) para "Jogos Instalados".
  - Atualizado o título da rota em `App.tsx` (`PAGE_TITLES`) para "Jogos Instalados".
  - Atualizado o cabeçalho e descrições na página `UsbGamesPage.tsx` para "Jogos Instalados".
  - Atualizado o botão de ação na tela inicial (`HomePage.tsx`) para "Ver Jogos Instalados (X)".

## [2.12.52] - 2026-09-01

### Added
- **Aba dedicada "Jogos no Pendrive" (`UsbGamesPage.tsx`, `MainNav.tsx`, `App.tsx`)**:
  - Implementada aba permanente "Jogos no Pendrive" na barra de navegação principal (`MainNav.tsx`), visível tanto no Modo Simples quanto no Modo Avançado, independente de conexão FTP com o console.
  - Exibe badge com contador dinâmico de jogos instalados na unidade USB detectada (ex: 7 jogos).
  - Desenvolvida a página `UsbGamesPage.tsx` com visual 3D em caixas de Xbox 360 (`XboxBoxCover.tsx`), listando todos os jogos nos formatos XEX e GOD presentes no pendrive.
  - Adicionado seletor de unidades USB com métricas de espaço ocupado, espaço livre e sistema de arquivos (FAT32).
  - Incluídos filtros por formato (`Todos`, `XEX`, `GOD`), ordenação (Nome, Tamanho, Formato) e campo de busca em tempo real por título ou Title ID.
  - Adicionadas ações rápidas por jogo: botão para abrir a pasta do jogo diretamente no Windows Explorer (`tools:open-folder`) e botão de exclusão segura com modal de confirmação (`tools:delete-local-game`).
  - Na tela inicial (`HomePage.tsx`), quando um pendrive preparado com jogos é detectado, um botão de destaque "Ver Jogos no Pendrive (X)" direciona o usuário imediatamente para a visualização dos títulos instalados.

### Enhanced
- **Resolução e Detecção Avançada de Jogos Instalados (`localGameScannerService.ts`, `auroraLibraryService.ts`)**:
  - `localGameScannerService.ts`: Adicionada inspeção recursiva de cabeçalhos STFS/LIVE/PIRS/CON em subpastas de jogos GOD para identificação precisa do Title ID (ex: reconhece `4D5308AB` para Gears of War 3).
  - Adicionada detecção de Title ID em subdiretórios hexadecimais (ex: `Street Fighter II' HF/584107F4`).
  - Adicionado cálculo recursivo do tamanho em bytes de cada pasta de jogo (`sizeBytes`), exibido formatado em MB/GB nos cards.
  - Sanitização automática de nomes de releases de cena (ex: `Gears.of.War.1.USA.X360-ZTM` formatado para `Gears of War 1`).
  - `auroraLibraryService.ts`: `xboxBuildGameNameMap` agora inclui os bancos de dados estendidos `title_id_datasets/gist_title_ids.json` e `title_id_datasets/xboxdb_browse_pairs.json`, garantindo tradução imediata de Title IDs hexadecimais (como `C0DE9999` para Xexmenu e `394707D1` para Netflix) para títulos amigáveis.

## [2.12.51] - 2026-09-01

### Fixed
- **Isolamento de staging temporário no PC e conversão de ISOs para XEX (`workspace.go`, `huggingface.go`, `app.go`)**:
  - `workspace.go`: Atualizado `outputRoot` para utilizar sempre `s.App.TempDir` (no PC, em volume NTFS/exFAT com suporte a arquivos grandes e alta velocidade). Nenhuma extração de arquivo compactado intermediário ou conversão ocorre mais diretamente dentro da pasta temporária oculta do pendrive (`.xbox-360-companion-temp`), prevenindo falhas de gravação em pendrives FAT32.
  - `huggingface.go`: Quando o arquivo compactado do HuggingFace contiver um arquivo `.iso` (como no caso de Battlefield Bad Company 1), a estrutura XEX é extraída diretamente da ISO via `extractXEXResilient` (`ExtractXEXFolderFromISO`) para a pasta de destino (`Games/`), garantindo que a ISO seja convertida para XEX conforme requerido.
  - `app.go`: O padrão de `LookupInstallType` agora é `"xex"`, garantindo que downloads e conversões de mídias ISO sejam processados diretamente para o formato XEX legível pela dashboard Aurora.
- **Tratamento de arquivos maiores que 4 GB no FAT32 e continuidade de fallback (`local_resilient.go`, `fallback.go`, `huggingface.go`)**:
  - `local_resilient.go`: Adicionada verificação preventiva do limite de 4 GB (`4.294.967.295 bytes`) de unidades FAT32 em `copyTreeLocal` e `copyLocalEntry`. Se um jogo em formato XEX contiver um arquivo individual $\ge 4\text{ GB}$ (como `data1.big` de ~4,58 GB no FIFA 19), o sistema emite um erro explícito informando a limitação do FAT32.
  - `fallback.go`: Erros decorrentes da limitação de arquivo de 4 GB do FAT32 no formato XEX agora são tratados como incompatibilidade do formato do provedor atual (e não como falha de hardware do dispositivo local), permitindo que o fallback continue automaticamente para outros provedores disponíveis no catálogo (como Internet Archive e Minerva) para obtenção em formato compatível (GOD).
  - `helpers/freespace_windows.go`: Adicionadas funções `VolumeFileSystem` e `IsFATVolume` via API Win32 (`GetVolumeInformationW`) para inspeção precisa do sistema de arquivos das unidades de destino.

## [2.12.50] - 2026-09-01

### Fixed
- **Detecção e exibição de jogos instalados no pendrive na pasta Games e Content (`localGameScannerService.ts`, `scanner.go`, `BrowsePage.tsx`, `HomePage.tsx`)**:
  - Implementado o serviço `localGameScannerService` no Electron e enriquecido o escaneador nativo em Go para inspecionar unidades USB e pastas locais.
  - Reconhece jogos no formato GOD (`Games/<Nome> - <TitleID>/00007000`, `Games/<TitleID>/00007000` e `Content/0000000000000000/<TitleID>/00007000`) e formato XEX (`Games/<Nome>/default.xex`), além de manifestos `godsend.ini`.
  - No **Catálogo Online**, os jogos gravados no pendrive conectado agora exibem o selo `✓ Baixado` e destaque visual de confirmação.
  - Na aba **Biblioteca Local**, os jogos do pendrive USB agora aparecem na grade com capas, formato (`GOD` / `XEX` / `ISO`) e indicação da unidade.
  - No diálogo de enfileiramento (`QueueDialog`), caso o destino selecionado já possua o jogo gravado, um aviso amigável é exibido e o botão se adapta para "Adicionar à fila novamente".
  - Na tela inicial (**HomePage**), o assistente informa a contagem de jogos já gravados na pasta Games do pendrive.
  - Adicionados testes unitários em `localGameScannerService.test.cjs` cobrindo a detecção de estruturas GOD, XEX, Content, manifestos e ISOs.

## [2.12.49] - 2026-09-01

### Fixed
- **Cross-provider fallback for multilingual catalog titles (`matching.go`)**:
  - Recognizes every two-letter language code currently used by the packaged Xbox 360 catalogs, including Japanese (`Ja`) and Chinese (`Zh`).
  - Treats the Minerva selection `Forza Horizon 2 (Europe) (...,Ja,...,Zh,...) (En,Ja,Pl,Ru)` as the same release as the Internet Archive entry without the redundant final language group, allowing the faster fallback to resolve instead of ending after Minerva's low-speed abort.
  - Added an exact Forza regression test and a catalog-wide audit of 9,444 packaged entries that fails when a multilingual metadata group contains an unrecognized language code.

## [2.12.48] - 2026-08-31

### Fixed
- **All-title GOD/content safety audit (`compat.go`, `disc_layout.go`, `iso2god.go`)**:
  - Removed a corrupted compatibility table in which 18 of 36 IDs were absent from the bundled title catalog and several existing IDs belonged to unrelated games.
  - Rebuilt the table as disc-specific, source-backed exceptions and changed unknown continuation discs from the unsafe `Content` assumption to `GOD`.
  - Made the downloaded ISO authoritative: populated XDVDFS `00000002`/`FFFFFFFF` installer trees are detected automatically, regardless of title, region, revision, or catalog filename.
  - Resolves the destination Title ID from embedded STFS packages and now stops instead of writing unresolved placeholder content to `FFED2000`.
  - Added the documented TGM ACE padding exception so full trimming cannot make that title unbootable.
  - Added post-upload FTP size verification and catalog-wide tests covering every Disc 2+ row in all three packaged Xbox 360 catalogs.
  - Routes Assassin's Creed IV's No-GOD multiplayer disc to XEX and blocks Watch Dogs' unsupported isolated-disc layout before it can produce a non-bootable result.

## [2.12.47] - 2026-08-31

### Fixed
- **Forza Disc 2 installation and unreadable GOD prevention (`compat.go`, `god_validate.go`)**:
  - Corrected the real Title IDs for Forza Motorsport 2, 3, and 4 and now recommends `Content` for their bonus/content-install discs instead of presenting Disc 2 as a playable GOD.
  - Added filename-based recognition for the Forza NTSC/PAL catalog names used before a local ISO is available.
  - Added full semantic validation of generated GOD packages, including the LIVE header digest, declared block/part counts, every SHT data-block hash, the inter-part MHT chain, and the root hash.
  - Rejects truncated ISOs whose XDVDFS file extents point beyond the available image and trims unused disc padding using the same safe default as the reference converter.
  - Invalid or incomplete GOD output can no longer be checkpointed and reported as ready for the USB; old conversion checkpoints are invalidated and rebuilt once.
  - Added focused tests for valid/corrupt GOD packages and Forza multi-disc recommendations.

## [2.12.46] - 2026-08-30

### Fixed
- **BadAvatar USB device fingerprint reconciliation (`deviceSafetyPolicy.ts`, `windowsUsbDeviceService.ts`)**:
  - Implemented `createSyntheticRemovableFingerprint()` to reconcile initial USB volume selection (from fast `System.IO.DriveInfo` / `mountvol` enumeration where `diskNumber = -1`) with subsequent physical disk revalidation (from WMI `Get-Disk` / `Get-Partition`).
  - Resolved spurious `"O dispositivo mudou desde a seleção. Atualize a lista e selecione novamente antes de continuar."` errors when preparing USB drives on Windows.
  - Preserved strict anti-TOCTOU safety protections: device substitutions across different volume GUIDs, differing capacities, or unsafe/system drives remain strictly rejected.
  - Added fallback in `requireSafeWindowsUsbTarget` to query physical WMI enumeration if native fast enumeration returned a synthetic device and expected a physical fingerprint.
  - Added automated unit test suite in `deviceSafetyPolicy.test.cjs` validating seamless synthetic-to-physical device transitions and rejection of swapped devices.

## [2.12.45] - 2026-08-26

### Fixed
- **BadAvatar UI ambiguous login instruction (`BadAvatarUsbPage.tsx`)**:
  - Replaced ambiguous message `"Abra o BadAvatar pelo perfil no console"` with explicit instruction `"Ligue o Xbox com o pendrive conectado e fique parado na tela de escolha de perfis, sem entrar em nenhum perfil. Em até 2 minutos a Aurora abrirá sozinha."`.
  - Updated `"Como funciona e o que esperar"` help drawer to instruct remaining on the profile selection screen without logging into any profile.
  - Aligned UI instructions with knowledge base and chatbot prompt guidance, preventing users from attempting Xbox Live / password login on the `ABadAvatar` exploit profile.

## [2.12.44] - 2026-08-20

### Fixed
- **Go Backend localized Windows TCP port bind / in-use recognition (`listen.go`)**:
  - Enhanced `IsTCPAddrInUse` to reliably extract underlying `syscall.Errno` from nested error trees (`*net.OpError` -> `*os.SyscallError` -> `syscall.Errno`).
  - Added support for Windows Winsock error codes (`10048` `WSAEADDRINUSE`, `10013` `WSAEACCES`, `10049` `WSAEADDRNOTAVAIL`, `5` `ERROR_ACCESS_DENIED`, `32` `ERROR_SHARING_VIOLATION`) as well as POSIX errnos (`EADDRINUSE`, `EACCES`, `EPERM`).
  - Added multi-language localized string fallback matching for Windows OS error messages in Portuguese (e.g. `"Foi feita uma tentativa de acesso a um soquete de uma maneira que é proibida pelas permissões de acesso"`, `"Normalmente é permitida apenas uma utilização de cada endereço de soquete"`), Spanish, French, German, and Italian.
  - Resolved fatal server startup aborts on machines with non-English Windows locales, enabling seamless port hopping (e.g. 8080 -> 8081).
  - Added comprehensive automated test suite in `listen_test.go` covering wrapped syscall errors, Windows error codes, localized string variants, and dynamic port collision hopping.

## [2.12.43] - 2026-08-20

### Fixed
- **Electron Main `fs.copyFileSync` / `EBUSY` fatal crash on startup cache sync (`fileSystem.ts`)**:
  - Wrapped `copyFileIfMissing` and `copyDirectoryContentsIfMissing` in defensive `try / catch` blocks with up to 3 automatic retries and exponential backoff.
  - Handled transient file locks (`EBUSY`, `EPERM`, `EACCES`, `EEXIST`) safely when bundled cache files (e.g. `digital.json`, `xbox360.json`) are locked by concurrent reads, indexers, or antivirus during `prepareWritableRuntime()`.
  - Added non-fatal logging via `appendAppEvent("RUNTIME", ...)` to preserve application startup without throwing uncaught exceptions to `bootstrap.ts`.
  - Enhanced `appDataPath.ts` (`copyDirRecursive` and `migrateAppData`) with defensive try-catch guards around all file copy and migration steps.
  - Added unit test suite `fileSystem.test.cjs` covering recursive directory creation, copy idempotency, recursive content copying, and EBUSY lock recovery.

## [2.12.42] - 2026-08-20

### Fixed
- **Electron Portable `sql-wasm.js` missing fatal crash on startup (`sql.js`)**:
  - Restricted `asarUnpack` in `package.json` to `"**/node_modules/sql.js/dist/*.wasm"`, preventing JavaScript entrypoints (`sql-wasm.js`, `sql-wasm-browser.js`) from being unpacked outside `app.asar`.
  - Resolved `ENOENT: no such file or directory, open '.../app.asar.unpacked/node_modules/sql.js/dist/sql-wasm.js'` fatal exceptions occurring in portable builds where temporary directory extraction does not retain the unpacked directory.
  - Implemented multi-candidate defensive fallback path lookup in `sqlHelper.ts` (`resolveWasmBinaryPath()`) with automatic `opts.wasmBinary` buffer instantiation.
  - Added automated unit test suite for `sqlHelper` verifying WASM initialization, SQLite database operations, and date conversions.

## [2.12.41] - 2026-08-20

### Fixed
- **FAT32 formatting on large drives (>200 GB / 2 TB)**:
  - Fixed a `System.Int32` overflow exception (`MethodArgumentConversionInvalidCastArgument`) in the Windows elevated FAT32 formatting guard script (`fat32Format.ts`).
  - The script's capacity tolerance calculation previously passed an untyped 16 MB literal to `[Math]::Max`, prompting PowerShell to select the `Int32` overload and attempt casting 1% of the disk capacity (e.g. ~20.9 GB for a 2 TB disk) to `Int32`.
  - Added explicit `[double]` casting to ensure standard 64-bit floating-point math for any drive capacity up to multi-terabyte drives.
  - Added unit test coverage verifying tolerance calculation and PowerShell script execution for 2 TB+ storage devices.

### Added
- **Full Windows 32-bit (ia32 / x86) Support**:
  - Added Go backend cross-compilation target for Windows 32-bit (`GOARCH=386` -> `dist/godsend-windows-ia32.exe`).
  - Automated dual downloading of `aria2c.exe` for both 64-bit (`dist/tools/aria2c-x64.exe`) and 32-bit (`dist/tools/aria2c-ia32.exe`).
  - Enhanced binary verifier (`scripts/verify-go-binaries.js`) with COFF Machine header validation (`IMAGE_FILE_MACHINE_I386` vs `IMAGE_FILE_MACHINE_AMD64`) and PE32 / PE32+ magic bytes check.
  - Configured `electron-builder` with dynamic `${arch}` extraFiles interpolation and multi-architecture packaging scripts:
    - `build:electron:win:ia32` (NSIS installer 32-bit)
    - `build:electron:win:portable:ia32` (Portable executable 32-bit)
    - `build:electron:win:x64` (NSIS installer 64-bit)
    - `build:electron:win:portable:x64` (Portable executable 64-bit)
    - `build:win:all` (Complete build pipeline for all Windows architectures)
  - Updated NSIS installer script (`installer.nsh`) with conditional 32-bit / 64-bit registry and `$PROGRAMFILES` / `$PROGRAMFILES64` path selection.
  - Added `-Arch` parameter to `build-portable-local.ps1` (`x64`, `ia32`, `all`).

## [2.12.39] - 2026-08-17

### Added
- **In-App Auto and Manual Update System** - Complete update mechanism for the Desktop Electron application, similar to the Lemuroid reference architecture:
  - Remote manifest announcement (`version.json`) hosted on Cloudflare R2 and HuggingFace.
  - Automatic background check on startup (with 12-hour throttle and "Remind Me Later" version dismissal).
  - Manual update check button in the Settings page ("Atualizações do Aplicativo") with real-time status and version badges.
  - Smooth in-app download flow with progress tracking (speed, downloaded MB / total MB, progress percentage).
  - Mandatory SHA-256 integrity verification before update application to ensure no corrupted binaries are executed.
  - Detached helper process for atomic replacement of Windows portable/installed executables and automatic relaunch.
  - Publishing pipeline integration in `build-and-upload.ps1` and `upload-r2.ps1` to calculate hashes, generate `version.json`, upload sidecars, and purge Cloudflare edge cache.

### Tests
- Added unit tests in `src/electron-app/tests/unit/autoUpdate.test.cjs` covering semver comparison, SHA-256 validation, and 12-hour background throttling logic.

### Fixed
- **Elevated formatter preserves Windows paths correctly** - the generated PowerShell now uses a raw JavaScript template, retaining the backslashes in `System32\mountvol.exe` and `<drive>:\`. This fixes the observed `System32mountvol.exe is not recognized` failure before formatting began.

### Tests
- The exact generated elevated script is checked for preserved paths and parsed through the PowerShell AST without execution. Its non-destructive identity preflight was also executed successfully against the observed `F:\` device; the `diskpart` block was deliberately excluded.

## [2.12.37] - 2026-08-10

### Fixed
- **Native USB fallback now reports the real FAT32 cluster size** - `GetDiskFreeSpaceW` supplies sectors-per-cluster and bytes-per-sector without depending on the stalled Windows Storage Management provider. The observed `F:\` volume is now validated as FAT32 with a 32 KiB allocation unit instead of being rejected as “invalid or unknown”.
- **Reformatting is available for safely identified fallback devices** - the checkbox is enabled when the removable volume has an allowed safety assessment and a stable Windows volume GUID, even if the quick path has no physical disk number.
- **Fallback formatting remains destructive-action safe** - immediately before `diskpart clean`, the elevated formatter rechecks the selected volume GUID, maps it to the physical disk, and rejects disk 0, non-USB, boot/system, offline, read-only, multi-mounted or capacity-mismatched targets.
- **Post-format identity is rebased safely** - because rebuilding the partition changes its volume GUID, the preparation waits for a safe FAT32 device of the same expected capacity and uses its new fingerprint for the transactional plan and every subsequent revalidation.

### Tests
- Extended the real Electron USB smoke test to require a valid allocation unit and volume GUID. Added guard tests for accepted and rejected destructive-format identities.

## [2.12.36] - 2026-08-10

### Fixed
- **The welcome wizard now follows USB reconnections** - prepared-device detection is repeated every five seconds while the simple interface is open. A pendrive mounted after startup automatically changes the screen from console-mode selection to “Pendrive Xbox 360 detectado”.
- **Prepared USB detection can be retried explicitly** - the console-mode screen now includes “Verificar pendrive preparado novamente” and reports whether Windows has not mounted the device yet, instead of implying that its Xbox preparation was lost.
- **Intentional preparation of another device is preserved** - after choosing that action, background scans no longer interrupt the new-device wizard even if the old prepared drive remains connected.

### Tests
- Added state-transition coverage for initial detection, delayed reconnection, invalid enumeration responses and the explicit “prepare another device” path.

## [2.12.35] - 2026-08-10

### Fixed
- **Pendrives remain detectable when Windows Storage Management hangs** - the USB list first uses a bounded `DriveInfo`/`mountvol` path for mounted removable media, then falls back to physical `Get-Disk` enumeration for USB HDDs. The observed FAT32 `F:\` device is returned without waiting on the blocked WMI/Storage Management provider.
- **Fallback enumeration remains fail-safe for formatting** - a removable volume discovered without a physical disk number can receive verified transactional files, but destructive FAT32 formatting is blocked until Windows supplies the physical identity.
- **USB detection is now diagnosable** - enumeration method, discovered roots, safety decision and IPC failures are written to the daily application log.

## [2.12.34] - 2026-08-10

### Fixed
- **Resilience now covers every local-install phase** - HTTP downloads persist either a byte offset or a verified segment map, archive and XDVDFS extraction commit files atomically, and GOD/XEX/Content stages publish SHA-256 checkpoints before the pipeline advances.
- **Interrupted downloads resume instead of restarting** - single-stream HTTP uses `Range`/`If-Range`; parallel Internet Archive downloads reuse only segments whose persisted SHA-256 still matches; completed HTTP sources remain cached until local delivery succeeds.
- **Storage failures no longer masquerade as provider failures** - disk-full, read-only, permission, CRC and disconnected-device errors during download, extraction or conversion stop fallback and retain the recoverable source. Resume and completion metadata is flushed before being published.
- **Minerva torrents survive process and destination failures** - aria2 uses a deterministic resume directory with continuation metadata, partial capacity is included in the free-space calculation, and a completed torrent artifact is reused on a retriggered job.
- **Extraction and conversion can be replayed without network access** - ZIP/7Z/RAR and XDVDFS files are written through `.xbox-companion-part`; ZIP/7Z CRC32 and XDVDFS source bytes reject same-size corruption, completed stage manifests are revalidated, and a lost or invalid GOD staging tree is rebuilt from the retained ISO up to a bounded retry limit.
- **Incomplete local stages survive job exit and restart** - extraction/XEX/content directories are retained until the job reaches `Ready`; a durable source-identity marker allows the same source to resume while forcing incompatible residue to be cleared when the source changes.
- **Content-disc failures now propagate correctly** - DLC/content extraction or local-write errors no longer return false success or delete the only recoverable ISO before the stage reaches `Ready`.

### Tests
- Added interruption coverage for HTTP offset resume, verified parallel-segment resume and repair, atomic archive extraction, persistent stage checkpoints, removable-device identity, local file repair and retained Minerva staging.

## [2.12.33] - 2026-08-09

### Fixed
- **Local USB/HDD installs now survive accidental disconnects** - each selected device receives a persistent identity, a running job waits for that exact device to return, and a replacement mounted under the same drive letter is rejected.
- **Interrupted writes resume without redownloading** - files are written to a temporary sibling, flushed, SHA-256 verified and atomically committed. Already valid files are reused, while only the interrupted or corrupt file is copied again.
- **Completed Internet Archive downloads are reusable recovery sources** - local jobs keep the archive and a URL/size/SHA-256 completion marker until installation succeeds. A retry or application restart reuses the verified archive instead of downloading it again.
- **Destination errors no longer trigger provider fallback** - local storage failures are typed separately from provider failures, preserving downloaded and converted material and reporting an actionable device error.

### Documentation
- Added `docs/RESILIENT-LOCAL-INSTALL.md` with the incident diagnosis, recovery contract, generated metadata and automated validation strategy.

## [2.12.32] - 2026-08-09

### Fixed
- **Aurora ready-to-play setup now runs from a verified boot hook** - preparation preserves the bundled `Main.lua` and installs `XboxCompanionReady.lua` under `Aurora\User\Scripts\Content\Filters`, a directory whose automatic loading is demonstrated by the bundled Aurora logs. The hook no longer depends on the undocumented `Content.StartScan()` call; it persists scan paths before the normal Content Manager startup and restarts Aurora only after a database change.
- **The prepared USB is selected without guessing a drive index** - a versioned Companion marker is correlated with the physical serial behind the running `Game:` mount. A single marked-device fallback is allowed when that mapping is unavailable, while ambiguous multiple candidates fail closed. Existing scan paths owned by other devices are preserved.
- **Completed USB preparations repair later damage** - completed transaction journals now revalidate every planned target by size and SHA-256. Missing or changed files reset only that transaction's journal and are restored while intact games and payload files are reused.

### Documentation
- Added `docs/READY-TO-PLAY-AURORA.md` with the diagnosed causes, generated files, boot sequence, update instructions for existing USB devices, automated coverage and the required physical-console QA checklist.

## [2.12.31] - 2026-08-09

### Fixed
- **BadAvatar USB now completes the promised ready-to-play flow** - both locked/LT BadAvatar and RGH preparation always generate the canonical root `launch.ini`, so the in-memory DashLaunch configuration can open `Usb:\Aurora\default.xex` automatically.
- **Aurora discovers games without manual path setup** - preparation installs an idempotent Aurora startup bootstrap that finds the physical USB serial on the console, creates or repairs the `\games` and `\Content\0000000000000000` scan paths, restarts Aurora once when its database changes, and starts the content scan. The staging step uses hard links when available to avoid duplicating the bundled payload on the PC.

## [2.12.30] — 2026-08-09

### Fixed
- **Large catalog downloads no longer poison the temporary-drive selector after interruption** — startup removes orphaned archive/extraction scratch only when its recorded backend PID is no longer alive, while preserving source directories referenced by pending FTP jobs. Free-space selection therefore sees reclaimed capacity instead of choosing a nearly-full system drive because an earlier preallocated download was abandoned.
- **Heavy game jobs now share one storage-aware processing lane** — queued catalog downloads run sequentially so multiple 5–10 GB archives cannot reserve the entire scratch volume at once. Cancellation tokens prevent a removed queued job from starting later, stop a download already in progress, and remove its partial file. HTTP downloads report an actionable free-space error before `truncate` fails.
- **Local FAT32 installs use the destination for compatible output** — compressed archives and full ISOs stay on NTFS/exFAT scratch, while loose XEX extraction and split GOD/content output can use `.xbox-360-companion-temp` on the selected local device. This removes the archive-plus-output space spike that blocked `Batman Arkham City GOTY` despite 57 GB being free on the target.
- **GOTY fallback aliases resolve consistently** — `GOTY`, `Game of the Year`, and `Game of the Year Edition` normalize to the same edition key without conflating the base game. Minerva multi-disc matches deterministically prefer Disc 1, and final local-install failures are returned to the fallback pipeline instead of being reported as success.
- **Packaged Xbox 360 catalogs are validated before publication** — HuggingFace entries now require a valid HTTP(S) archive URL and are sanitized when caches are loaded. An invalid pseudo-game named `path` whose filename was `link` was removed, and a regression audit verifies that every published HuggingFace, Internet Archive, and Minerva title resolves to a structurally valid provider entry.
- **Catalog refresh includes the primary provider** — refreshing Xbox 360 or all caches now rebuilds HuggingFace together with Internet Archive and Minerva, so the first fallback source cannot remain stale while only the later providers are updated.
- **Minerva refresh follows the current catalog links without erasing good data** — the scraper now accepts the provider's current `/rom?id=...` anchors as well as legacy name-based links. A successful refresh replaces stale platform entries, while an empty scrape preserves the previous memory and disk cache instead of publishing and saving zero games.
- **Catalog refreshes are atomic and artifact-aware** — Internet Archive keeps the previous complete cache if any configured collection fails or returns no archives; HuggingFace likewise preserves the live catalog on an empty/invalid response and now publishes successful refreshes to memory immediately. Minerva compares every scraped filename with the actual collection torrent and excludes page-only entries before publication.
- **Opt-in exhaustive remote catalog audit** — `GODSEND_REMOTE_CATALOG_AUDIT=1 go test ./services/cache -run TestRemoteXbox360CatalogArtifacts -v` verifies every packaged Xbox 360 Archive and HuggingFace artifact against the providers' current indexes, probes every direct HuggingFace URL, and compares every Minerva entry with its download torrent.

## [2.12.29] — 2026-08-09

### Fixed
- **Unified source fallback title matching** — the unified catalog and download lookup now use one normalized title key, preserving the priority `HuggingFace -> Internet Archive -> Minerva` while matching regional/language variants such as `007 Legends (USA, Europe) (En,Fr,De)`. Valid Minerva schema-2 caches are migrated locally instead of being discarded during startup, and a final failure reports the result from every attempted provider instead of showing only the Minerva error.

## [2.12.28] — 2026-08-03

### Fixed
- **Minerva torrent match platform scoping & title normalization** — fixed `file "..." not found in torrent` error during Minerva downloads. Previously, `FindEntry` searched a global cross-platform map without platform scoping or normalized title comparison, occasionally matching a game from the Digital No-Intro torrent (such as XBLA's *Teenage Mutant Ninja Turtles: Out of the Shadows*) when processing an Xbox 360 Redump ISO. This caused `DownloadViaTorrent` to search inside the wrong torrent file (the Redump 360 ISO torrent) and fail with "file not found in torrent". `MinervaEntry` now tracks its source `Platform`, `FindEntry` performs normalized title comparison and platform scoping, and `DownloadViaTorrent` uses the entry's source platform to fetch the matching `.torrent` collection file.

### Added
- **Local portable build script** - `build-portable-local.ps1` generates the Windows portable executable locally without upload steps or release credentials.
- **Unified build+upload script** — `build-and-upload.ps1` builds the portable and uploads to HuggingFace (versioned) + R2 (unversioned `xboxcompanion.exe`). Credentials stored in `build.properties` (gitignored); see `build.properties.example`.

### Changed
- **Game processing now auto-runs on the roomiest internal drive (Windows)** — the entire per-game working set (torrent download → archive extraction → ISO→GOD conversion) is relocated off a cramped app/`GODSEND_HOME` partition. At startup the backend picks the fixed **NTFS/exFAT** drive with the most free space and runs both the download staging (`<drive>\godsend-temp\torrent-dl`) and processing scratch (`<drive>\godsend-temp\proc`) there. Removable and FAT32 volumes are skipped so multi-GB files never land on a pendrive or trip FAT32's 4 GB per-file limit; only the final split GOD/XEX files are written to the destination. Because download and processing now share one volume, the finished download no longer copies across drives. Falls back to `GODSEND_HOME/Temp` when no other drive is roomier (or on non-Windows). An explicit `GODSEND_TORRENT_TEMP` / Settings override still wins for the download staging.
- **Simple-mode setup wizard now asks unlock type before transfer method** - The USB/network choice moved into the guided flow, so users first choose the console unlock type, then choose between USB preparation and direct network transfer with back navigation between steps. When a prepared USB device is already connected, the wizard offers a direct jump to the game catalog instead.

### Fixed
- **Minerva torrent failures now report a real cause instead of "aria2c: exit status 9"** — aria2c's numeric exit codes are translated to human-readable reasons (exit 9 → "not enough disk space available", plus network/timeout/disk-I/O/torrent-parse codes). Previously the queue only showed `aria2c: exit status N`, and the captured "last output" was flooded by aria2c's periodic `*** Download Progress Summary ***` block, which buried the actual error line. The diagnostic tail now drops that summary noise so the surviving lines explain the failure.
- **Settings shows the real temp locations** — the *Temporary directories* screen now reports the paths the backend actually resolved (exposed via `GET /config` as `temp_dir` / `torrent_temp_dir`), so when processing auto-relocates to a roomier drive the UI reflects the true location instead of the stale app-drive default. Falls back to the computed default when the backend is unreachable.
- **Pre-flight disk-space check before torrent downloads** — the download now fails immediately with a clear message naming the *staging* volume and the setting to change (`torrent download temp` / `GODSEND_TORRENT_TEMP`) when that volume can't hold the selected file, instead of downloading for minutes and dying with the opaque exit-9. The check targets the drive the download actually writes to — which is **not** the destination shown in the UI, since games stage on the app/`GODSEND_HOME` drive and only the final split files reach the destination.
- **BadAvatar USB preparation no longer spends hours re-enumerating Windows drives** — the transactional writer was revalidating the USB identity through PowerShell at many file-operation checkpoints, causing hundreds or thousands of slow `Get-Disk`/CIM passes during a 643-file payload write. Preparation now performs a full identity check periodically while using a lightweight root-access check between those intervals, and the initial USB listing timeout is more tolerant of slow Windows disk enumeration.
- **Simple-mode USB preparation scrolls at the page level** — the embedded preparation flow no longer creates its own vertical scrollbar inside the main card; the simple-mode window handles vertical scrolling so users do not have to discover a hidden inner scroll region.

## [2.12.26] — 2026-07-14

### Fixed
- **RGH BadAvatar device preparation path validation** — Fixed a bug where preparing an RGH-only USB device failed with the error `entries[219].sourcePath está fora do staging confiável.`. When filtering the payload to keep only the Aurora dashboard files and generating a custom `launch.ini`, the temporary `launch.ini` file was written directly to the system temp directory, which resides outside the trusted BadAvatar package folder (the source root). This violated the transactional write plan safety verification. To resolve this, all filtered Aurora files and the generated `launch.ini` are now staged together inside a temporary staging folder within the system temp directory, and that folder is used as the single trusted source root.
- **Staging folder cleanup** — Added cleanup logic to delete the temporary staging folder after the USB device preparation process finishes (or fails).

## [2.12.25] — 2026-07-06

### Changed
- **Rebranding** — Renamed the application to **Xbox 360 Companion** across the codebase (including Electron build configurations, tray window HTML title, home page, main Go server banner, and Aurora Lua script title).

## [2.12.24] — 2026-06-18

### Added
- **Settings: torrent download temp** — new **Temporary directories** section in Settings explains processing temp (`GODSEND_HOME/Temp`) vs torrent download temp (`GODSEND_HOME/Temp/torrent-dl` by default). Torrent temp is configurable via Browse; backed by `GODSEND_TORRENT_TEMP`. Replaces the old hard-coded Windows `%TEMP%` staging for Minerva/aria2c downloads.

### Fixed
- **Minerva torrent failed across drives on Windows** — when Local storage path was on D: (or another volume), aria2c downloaded to `%TEMP%` on C: and `rename` to the configured `Temp` folder failed with “cannot move the file to a different disk drive”. Default torrent staging now lives under `GODSEND_HOME/Temp/torrent-dl`; cross-drive moves fall back to copy+delete.

## [2.12.23] — 2026-06-01

### Fixed
- **Files written to `AppData\Local\Temp` instead of the configured data directory** — FTP Manager copy/move staging and save-game keyvault/account downloads were all calling `os.TempDir()` (which resolves to the system temp on Windows) instead of the user-configured `ToolsDir/Temp`. Fixed in `infrastructure/ftp/manager.go` (`doCopy`, `doMove`) and `services/saves/saves.go` (`downloadAndParseKV`, `ResolveProfileName`); all four now use `filepath.Join(App.ToolsDir, "Temp", ...)` so temporary data stays inside the configured storage path for both the installer and portable builds.

## [2.12.22] — 2026-05-27

### Fixed
- **Root cause of the Windows install crash from 2.12.21: `build:server` wasn't cross-compiling.** The root `package.json` script ran `go build -C src/server -o ../../dist/godsend.exe .` **without** setting `GOOS=windows GOARCH=amd64`. Run on a macOS dev box, that produced a **Mach-O** binary named `godsend.exe`, which electron-builder happily packaged as `godsend-backend.exe` in the Windows installer. Windows refused to load it with `ERROR_BAD_EXE_FORMAT` ("The specified executable is not a valid application for this OS platform"), which Node surfaces as the synchronous `spawn UNKNOWN` we saw on the user's installer. The 2.12.21 try/catch is still correct defence-in-depth, but the actual fix is here. `build:server` now sets `GOOS=windows GOARCH=amd64 CGO_ENABLED=0` explicitly. The same pattern (with the right target) is applied to `build:server:mac`, `build:server:linux`, and their per-arch variants. Every one of those scripts now calls `scripts/verify-go-binaries.js` after build to fail loudly if the output binary's magic bytes don't match the target OS — so this can't ship again unnoticed. `scripts/build-go-all.js` runs the verifier across all five targets at the end of its cross-build.

## [2.12.21] — 2026-05-27

### Fixed
- **"A JavaScript error occurred in the main process" on Windows install** — `spawn UNKNOWN` is thrown *synchronously* by Node when antivirus (Defender, Avast, Norton, etc.) quarantines or blocks the unsigned Go backend executable. The previous code called `spawn(godsendExePath, ...)` without a try/catch and only registered `.on("error", ...)` *after* the spawn, so the synchronous throw bypassed that handler and propagated to the uncaughtException dialog, killing the app on first launch. `services/backendClient.ts` now:
  1. `fs.existsSync` checks the binary path first and surfaces "Backend binary not found" if missing.
  2. Wraps the `spawn(...)` call in try/catch.
  3. On `spawn UNKNOWN` / `EACCES` (Windows), shows an actionable message: "antivirus quarantined or blocked the backend executable. Whitelist `<path>` and restart GODsend."
  4. Logs the failure to the daily log and ends the backend session cleanly so the UI stays usable instead of crashing.

  Stack reported by user: `Error: spawn UNKNOWN at ChildProcess.spawn (...) at startGodsend (...backendClient.js:85:48)`.

## [2.12.20] — 2026-05-27

### Fixed
- **Save game "Copy to…" dropdown now shows gamertags, not XUIDs** — two bugs combined to make every entry render as a raw 16-hex XUID. (1) The backend's `DiscoverSaves` populated `ProfileID` and `SaveCount` but left `ProfileName` empty (only `ListAllProfiles` was filling it in). It now calls `ResolveProfileName` for each discovered profile, same as `ListAllProfiles`. (2) The renderer's copy-target `<option>` was using `displayName(p.profile_id)` (looks at user-set labels then falls back to the XUID) instead of `displayNameForProfile(p)` (labels → resolved gamertag → XUID). The dropdown now matches the profile rows above it.

### Added
- **Main-process crash logging** — `process.on("uncaughtException")` and `process.on("unhandledRejection")` handlers in `app/bootstrap.ts` write the full stack to the daily log file (`logs/godsend-server-YYYY-MM-DD.log`) and pop a dialog that points the user at the log path. Previously a fatal error in the main process showed only Electron's generic "A JavaScript error occurred…" dialog with no way to recover the stack after the fact, making Windows install crash reports impossible to triage.



### Added
- **Large-volume FAT32 formatting for BadAvatar USB** — Windows uses bundled Ridgecrop `fat32format.exe` (via `scripts/download-fat32format.js` → `dist/tools/`); macOS uses `newfs_msdos` / `diskutil`; Linux uses `mkfs.vfat` / `mkfs.fat`. Removes the prior 32 GB Windows limit. USB picker now lists external/USB drives on any filesystem.

### Changed
- **Windows release builds** — `build:server`, `build-go-all.js`, and godsend-release-keeper `build-win.sh` fetch `fat32format.exe` before packaging so BadAvatar USB works in shipped installers.

## [2.12.18] — 2026-05-26

### Added
- **BadAvatar USB tool** — new Toolbox entry that formats a FAT32 USB (optional, on by default) and installs BadUpdate BadAvatar payload files from [BadStick](https://github.com/LxcyDr0p/BadStick) release packages. Optional Proto, FreestyleDash, and Aurora (XeUnshackle build) are included by default; overwrite-existing and skip-format toggles are also on by default. Backed by `badAvatarUsbService`, `tools:badavatar-*` IPC channels, and `BadAvatarUsbPage` in the renderer.

## [2.12.17] — 2026-05-26

### Added
- **Back up all profiles and saves** — new Settings → Save Game Backup button bulk-pulls every profile package (`/Content/<XUID>/FFFE07D1/00010000/<XUID>`) and every per-game save (content type `00000001`) from the connected Xbox into the local backup folder. Backed by new `saves.BackupAllProfiles` service, `POST /saves/backup-all` HTTP route, and `saves:backup-all` IPC channel. Per-title game names are resolved via the existing `services.LookupTitleName` chain (XboxUnity → XboxDB → embedded iso2god-rs list); failures are collected per profile/title rather than aborting the whole run.

### Changed
- **Save backup folder layout is now profile-first** — downloads are written to `<localDir>/Saves/<gamertag> (<XUID>)/<gameName> - <titleID>/<files>` (was `<localDir>/Saves/<gameName> - <titleID>/<XUID>/<files>`). One folder per gamertag means the bulk-backup flow groups all of a profile's saves together, and matches how users actually think about save data. The profile STFS package itself lands at `<localDir>/Saves/<gamertag> (<XUID>)/Profile/<XUID>`. Profile names with filesystem-unsafe characters (`/\:*?"<>|`) are sanitised.

## [2.12.16] — 2026-05-26

### Changed
- **Profile gamertag extraction is now authoritative** — `saves.ResolveProfileName` previously scanned the account STFS package for the first plausible-looking ASCII run, which misidentified or missed gamertags on many real profiles. (On a real test profile the old heuristic returned `m|5=pb6` — actually three SHA-1 hash bytes that happened to land in the printable ASCII range.) The new path walks the STFS file table (with header rounded up to the next 0x1000 boundary, accounting for L1/L2 hash tables), locates the embedded `Account` blob, derives an RC4 key via `HMAC-SHA1(RETAIL_KEY, file[0:0x10])`, decrypts the 0x184 payload, skips the 8-byte confounder + 8-byte flags, and reads the UTF-16BE gamertag at decrypted offset `0x10` (length 0x20). Matches the algorithm used by Velocity (`hetelek/Velocity`) and py360 (`arkem/py360`). Both retail and devkit keys are tried; the ASCII-scan heuristic is kept as a last-resort fallback, and `CON ` magic is now accepted alongside `PIRS`/`LIVE`. Verified end-to-end against a live Xbox profile — gamertag resolves correctly.

## [2.12.15] — 2026-05-26

### Added
- **Save games management** — new backend service (`saves.Service`), HTTP routes (`/saves/discover`, `/saves/list`, `/saves/download`, `/saves/delete`), and frontend `SaveGamesSection` component. Users can now list, download (backup to local), and delete per-game save files from the Xbox console, grouped by profile ID.

### Changed
- **Collapsible game detail sections** — Library Database, Asset Editor, Move to Drive, and DLC & Title Updates sections now use a reusable `DetailSection` wrapper with Radix UI Collapsible. Each section lazy-loads its content on first expand, reducing initial page weight.
- **UI design overhaul** — applied OLED dark theme (`#020617` background, `#22C55E` green accent), Orbitron headings and JetBrains Mono body font via Google Fonts, smooth CSS transition tokens, and improved interaction states (cursor-pointer, focus-visible rings, hover transitions) across the app. MainNav now highlights the active page with a green accent ring.

## [2.12.14] — 2026-05-26

### Fixed
- **`tools:ftp-delete` no longer returns "550 No such directory"** — Aurora's FTP server rejects absolute paths in `DELE` / `RNFR` (same quirk we hit earlier with `LIST`). `FTPMgr.Delete` now `ChangeDir`s into the file's parent folder first and then runs `DELE <leaf>` relatively. `FTPMgr.Rename` got the same treatment, as did `content.SetTUActive`'s sibling-disable renames.

### Fixed
- **"Delete failed: Unknown error" now surfaces the real reason** — the Go backend returns `{state:"Error", message:"..."}` on FTP failures, but the Electron IPC handlers (`tools:ftp-delete`, `tools:ftp-mkdir`, `tools:ftp-rename`, `tools:ftp-copy`) passed the body through unchanged. The renderer checked `r.ok` (undefined → falsy) and `r.error` (the backend uses `message`), so every FTP-side failure surfaced as a generic "Unknown error" — masking real causes like 550-permission or wrong-path errors. The IPC handlers now normalise to `{ok, error}`, mapping `state==="ok"` → `ok:true` and lifting `message` into `error`.
- **Half-uploaded DLC / TU is now dedup'd against its Minerva / IA source** — the `.godsend.json` marker was written *after* a successful upload, so an aborted transfer left the partial file on the Xbox with no source metadata. The scan then saw a hash-named file it couldn't match to the original Minerva catalog entry, and the same DLC appeared in the UI twice (an "Installed" hash row plus an unrelated "Not installed" Minerva row). Both queue paths (`queueViaTorrent` for Minerva, the direct-URL path for XboxUnity TUs / IA) now write the marker **before** the upload starts so a stalled or failed transfer still leaves a breadcrumb tying the partial file back to its catalog entry.
- **Per-file marker enrichment in the scan** — `ScanInstalledContent` previously matched markers only against `fileNames[0]`, then copied that single enriched item into every per-file row. A folder with multiple DLC / TU files would have all rows share the first file's display name and source URL. The scan now indexes markers by filename and applies each per-file row's own marker entry.

## [2.12.12] — 2026-05-26

### Fixed
- **Installed DLC no longer hides every Minerva / IA candidate** — `containsDLC` previously contained a "weak" dedup rule: any installed DLC of the same content type for the same TitleID was treated as a duplicate of *every* candidate of that content type. Since Xbox 360 bundles every DLC for a title into a single `00000002` folder, the moment one DLC was installed all 80+ Minerva / IA candidate rows vanished from the game's DLC list, leaving just the single installed row. The weak rule is removed; dedup now happens at the filename / display-name / source-url level.
- **One row per DLC file in the scan output** — the scan used to pick `fileNames[0]` per `00000002` folder, so a folder with multiple installed DLC files showed only one. It now emits one `ContentItem` per file, mirroring the per-file model already used for Title Updates.
- **Delete / Move / Make-Active now target the correct drive** — `handleDelete`, `handleMove`, and `handleToggleActive` built the FTP path using `defaultDrive || game.sourceDrive`. When a game lived on `Usb0` but the user's default drive was `Hdd1`, the resulting FTP `DELE` / `RNFR` / `RNFR` ran against the wrong drive and failed with a generic "Unknown error". The scan now records the drive each item lives on (new `Drive` field on `ContentItem`), and the renderer prefers `item.drive`, falling back to `game.sourceDrive`, then `defaultDrive`.

### Fixed
- **Silently-dead FTP upload no longer freezes the app** — Aurora's FTP server occasionally drops the data connection mid-transfer without sending FIN/RST. The Go `STOR` call's `Write` to the half-open TCP socket then blocked indefinitely, the upload goroutine never released the per-IP FTP semaphore, and every other FTP op (Aurora library refresh, opening a game's DLC page, cover prefetch) queued behind it forever. `UploadFile` now runs a stall watchdog: if no bytes have moved for 60 s the watchdog closes the FTP control connection, `STOR` returns with an error, and the semaphore is released so the rest of the app keeps working.
- **TCP keepalive on FTP control connections** — `ConnectToXboxFTP` now dials via a `net.Dialer` with `KeepAlive: 30s`. A dead Xbox FTP control socket is now detected by the kernel within ~75 s (default OS keepalive parameters) rather than hanging the goroutine forever.

### Added
- **`/ftp/batch` accepts an optional `lock_wait_ms`** — passes through to a new `FTPMgr.BatchTry`, which acquires the per-IP semaphore with a bounded wait via `Service.TryConnectToXboxFTP`. If the lock isn't available within the deadline the response is `{ok: false, busy: true}` so callers can fall back to cached data.
- **Aurora library background poll falls back to cache when FTP is busy** — the unforced `xbox:list-aurora-library` poll now passes `lock_wait_ms: 5000`. On `busy=true`, the renderer serves the previously-cached `content.db` / `settings.db` and notes "Xbox FTP busy — serving last known state" in the log instead of spinning on a backend that's holding the lock for a multi-minute upload. Forced (user-initiated) refresh still waits.

### Fixed
- **Minerva Store DLC tab now surfaces `(DLC)`-tagged entries** — No-Intro's Xbox 360 (Digital) collection mixes DLC tagged `(Addon)` (~17 k entries, the bulk) with DLC tagged `(DLC)` (~4.7 k entries, a newer alternative) plus a handful of `(Addon for XBLA)` variants. The Minerva scraper used a single substring filter that only accepted `(Addon)`, so the `(DLC)`-tagged add-ons were silently dropped and could not be browsed in the Store's DLC tab or surfaced as candidates on a game's library page. `MinervaTagFilters` is now `map[string][]string` and the `dlc` platform accepts `(Addon)`, `(DLC)`, and `(Addon for XBLA)`. `ScrapeMinervaPage` does any-of matching across the list.
- **Minerva platform caches auto-rebuild when filter rules change** — `MinervaPlatformCache` now carries a `Schema` field; `LoadCacheFromDisk` rejects caches built with an older schema and lets `Build` repopulate them. Bumping `MinervaCacheSchema` (currently `2`) is the documented hook for invalidating on-disk caches when filtering rules change in a way users would notice — like the DLC tag expansion above. The user's existing `cache/minerva_dlc.json` will be regenerated automatically on next startup.

## [2.12.9] — 2026-05-26

### Added
- **Activate / deactivate Title Updates from the library page** — each installed TU row now has a toggle button that flips the file between active (`<file>`) and inactive (`<file>.disabled`) via FTP RENAME. Activating one TU automatically renames every other non-`.disabled` TU file in the same content-type folder to `.disabled`, so only a single TU is active per folder at a time. Backend endpoint: `POST /content/set-active`.

### Fixed
- **Title Updates installed via the queue no longer stay "Not installed" in the UI** — `/content/discover` returns the installed TU manifest (including freshly uploaded files), but the renderer's split-endpoint loader was *overwriting* that list with `/content/tu`'s candidate list and discarding the installed entries. The renderer now keeps both halves and merges them, with installed taking precedence (deduped by filename and version).
- **`ScanInstalledContent` recovers from Aurora FTP's "second-PASV stall"** — Aurora's FTP server deterministically hangs the `List` call on the second consecutive subfolder within one session (observed on BioShock's `00005000` TU folder). The scan now wraps each subfolder `List` in an 8-second timeout, and on timeout drops the poisoned connection and reconnects — the first `List` on a fresh connection always succeeds. A 150 ms breather between subfolder iterations also nudges Aurora to release its previous data port.
- **Each TU file is now its own row in the UI** — previously the scan picked a single representative file per content-type folder, so a folder containing both an active TU and a `.disabled` sibling collapsed into one row. The scan now emits one `ContentItem` per TU file with its own `Active` flag, enabling per-file activation controls.

### Fixed
- **DLC & Title Updates no longer load indefinitely** — the renderer awaited a single `Promise.all` of both the DLC scan (`/content/discover`) and the TU scan (`/content/tu`), so the entire section stayed on "Scanning Xbox and online sources…" until the slowest of the two finished. The two requests are now issued independently with their own loading state, so the TU list appears as soon as XboxUnity responds, and the DLC list appears as soon as the FTP scan returns.
- **`ScanInstalledContent` no longer issues a `RETR` per subfolder for missing markers** — the scan was calling `ftpReadFile(".godsend.json")` for every content subfolder regardless of whether the marker existed, paying one FTP roundtrip per folder for nothing. It now only attempts the read when the directory listing actually contains the marker file.
- **Per-IP FTP semaphore in `ftp.Service`** — clicking a game fired up to four concurrent FTP sessions to the same console (content scan + RXEA asset batch + drive list + Aurora library refresh). Aurora's FTP server mishandles concurrent PASV data channels and one of the sessions would stall on `List`/`RETR`. The service now serialises all FTP sessions per IP via a one-permit semaphore acquired in `ConnectToXboxFTP`/`ConnectWithRetry` and released in a new `QuitConn`. Every `defer c.Quit()` callsite was updated to `defer …QuitConn(c)`. `UploadWithRetry`'s in-flight reconnect releases the broken conn first to avoid self-deadlock.
- **TU folder data now reused from the parent FTP listing** — `ScanInstalledContent` already calls `List ""` on each content subfolder, so doing a second `ChangeDir` + `List` on the TU folder (the previous `scanTUFolder` / `resolveTUName` + `isTUActive` pair) was redundant and triggered a stall in Aurora's FTP server on consecutive data-channel opens. The display name and active flag are now derived from the entries the parent loop already fetched via a pure `tuMetaFromFiles` helper — zero extra FTP roundtrips per TU.

### Added
- **XboxUnity Title Update source** — `DiscoverContent` now queries XboxUnity's `TitleUpdateInfo.php` endpoint to fetch available title updates for a TitleID. Each TU is listed with its version, size, and a direct download link via `TitleUpdate.php?tuid=<ID>`. This provides an additional source alongside Minerva and Internet Archive.

### Fixed
- **TU deduplication now version-specific** — `containsTU` was treating ALL title updates as duplicates when any TU was already installed for the same TitleID. It now only deduplicates the same version, so users can see and download different TU versions (e.g. v3, v4) even when v1 is already installed.
- **TU content types `00005000` and `000b0000` treated as equivalent** — installed TUs scanned from the Xbox may have content type `000b0000` (from the file header) while candidates are guessed as `00005000`. `isTUContentType` and `containsTU` now treat both as the same type for matching purposes.

## [2.12.6] — 2026-05-23

### Fixed
- **Xbox FTP content scan now navigates before listing** — `ScanInstalledContent` previously used `conn.List(base)` with an absolute path, but the Xbox FTP server returned the root directory instead of the target folder. It now `ChangeDir`s into the path first, then `List`s the current directory. Same fix applied to `resolveTUName` and `isTUActive`.
- **Non-standard content type `0x9000` recognized as DLC** — some Minerva/No-Intro DLC archives have a file header content type of `0x9000` instead of the standard `0x00000002`. The scan now reads the file header for unknown folder types and classifies `00009000` as DLC. `ContentTypeNames` updated accordingly.
- **Deduplication now matches by `SourceURL`** — `containsDLC` and `containsTU` now match candidates against installed items via `SourceURL` in addition to file name, display name, and content type. This prevents duplicate entries when the installed file's content type differs from the candidate's guessed type.
- **Installed display name preserved after header parsing** — the scan was overwriting the marker-enriched `DisplayName` with a generic content-type label after reading the file header. It now only sets the generic name when no marker metadata is present.
- **Torrent content uploads now use request TitleID** — `queueViaTorrent` was uploading extracted content to the TitleID read from the file header, which could differ from the game the user was browsing (e.g. BioShock Infinite TU uploaded to `5454085D` while user viewed BioShock `545407D8`). It now uploads to `req.TitleID` so the scan on the game's page finds the installed content. The Xbox still reads the correct TitleID from the file header.

## [2.12.5] — 2026-05-23

### Fixed
- **Content discovery now uses the game's actual drive** — `content:discover` and `content:installed` previously always scanned `Hdd1:`, missing DLC/TU installed on other drives (e.g. `Usb0`). The renderer now passes `game.sourceDrive` and the IPC handler forwards it to the backend.
- **Installed DLC/TU no longer shows "Downloaded" after transfer** — `itemQueueState` was returning the stale queue job state ("Ready") even after the Xbox scan marked the item as `installed: true`. Installed items now always display "Installed" / "Active" regardless of queue state.

## [2.12.4] — 2026-05-23

### Added
- **Xbox content markers (.godsend.json)** — after a DLC/TU is downloaded and transferred to the Xbox, the backend now writes a `.godsend.json` marker file into the content directory. The marker stores the source, display name, and file name so `ScanInstalledContent` can recover rich metadata even when the raw Xbox file name differs from the source's advertised name. This fixes cases where installed DLC still appeared as downloadable because the Xbox scan and online discovery used different file names. Multiple sources for the same physical file are tracked in the same marker.

## [2.12.3] — 2026-05-23

### Fixed
- **DLC/TU duplicate detection** — `ScanInstalledContent` now reads actual file names from Xbox FTP listings so deduplication works by `FileName` as intended. `containsDLC`/`containsTU` also fall back to `DisplayName` and `Installed` + `ContentType` + `TitleID` matching.
- **DLC/TU manifest stale after transfer** — `ContentSection` now auto-refreshes the manifest when queue jobs reach `Ready` state.

### Added
- **Per-item delete and move for installed DLC/TU** — installed DLC and Title Update rows now show inline Delete (trash) and Move (drive picker) buttons. Delete removes the content file over FTP; Move renames it to another Xbox drive.

## [2.12.2] — 2026-05-23

### Added
- **Settings: configurable App Data Directory** — new Settings section lets users relocate the entire app-data tree (config.json, logs, aurora-library-cache, runtime/Ready/Temp/Transfer) to any directory. Picking a new path migrates existing data and relaunches the app. Backed by a small marker file in the platform-default location (or next to the .exe in portable Windows builds) so the override is found on the next launch.
- **Portable Windows build is self-contained by default** — when launched via the portable `.exe`, the app stores everything under `<exe-dir>/godsend-data/` instead of `%APPDATA%`, leaving no trace on the host. Override from Settings if you want it elsewhere.

### Fixed
- **DLC/TU queue from library page now works for already-installed titles** — `POST /content/queue` previously required a prior Xbox registration (only created via Browse Store) and returned HTTP 400 for library-page queues; the Electron IPC wrapper masked the error as success so the UI showed a green "queued" toast while no job was created. The backend now derives the Xbox connection from `xbox_ip` / `drive` in the request when there is no prior registration, the IPC wrapper propagates the real HTTP status, and the renderer passes the game's `sourceDrive`.
- **Minerva DLC sources now download via torrent** — Minerva sources expose a torrent-path (`./No-Intro/.../foo.zip`), not an HTTP URL. The queue now routes Minerva content through `Torrent.DownloadViaTorrent` + extract + Xbox-header scan, matching the main pipeline's `ProcessMinervaDigital` flow.

## [2.12.1] — 2026-05-10

### Fixed
- **DLC/TU discovery: removed Xbox CDN, added Minerva + IA search** — the Xbox CDN source was returning inaccurate metadata instead of real downloadable DLC/TU files. Replaced with direct Minerva Archive and Internet Archive cache searches that match by game name and TitleID, returning actual content packages.

## [2.12.0] — 2026-05-10

### Added
- **Library: DLC & Title Update manager** — new section in the game detail view lists installed DLC and Title Updates for the current title, scanned directly from the Xbox `Content/0000000000000000/{TitleID}/` directory over FTP. Also queries Minerva Archive and Internet Archive caches for available content. Installed items show with a green badge; missing items have a Queue button that downloads the content file and FTPs it to the correct content folder. Title Updates support a Make Active toggle (queues the TU for install so it becomes the active update).
- **Title Update information from XboxUnity** — queries XboxUnity `TitleList.php` for the game entry to read the `Updates` count, surfacing how many TUs exist for a title even before scanning.

### Changed
- **DLC/TU discovery: replaced Xbox CDN with Minerva + Internet Archive only** — removed the XboxUnity TitleList-based "Xbox CDN" discovery source from the content manifest because it returned inaccurate metadata (general game info, not actual downloadable DLC/TU files). The backend now searches Minerva Archive and Internet Archive caches directly for entries matching the game name or TitleID, which yields real downloadable content packages.

## [2.11.3] — 2026-05-10

### Added
- **Settings: Export Aurora DBs for debugging** — new **Export Aurora DBs** button in the Xbox connection section. Downloads `content.db` and `settings.db` from the console via FTP into a user-selected folder so users can share them for debugging malformed-database issues.

## [2.11.2] — 2026-05-10

### Added
- **Settings: custom GOD / XEX install paths** — new section in Settings lets users override the default `GOD` and `XEX` install subfolders on the Xbox. Supports typing a path or browsing the console via FTP to pick an existing directory. The chosen paths are saved to config, passed to the backend via `GODSEND_CUSTOM_GOD_PATH` / `GODSEND_CUSTOM_XEX_PATH` env vars, exposed through `/config` to Aurora scripts, and used in both Go FTP transfers and local Aurora installs.

## [2.11.1] — 2026-05-10

### Fixed
- **Library: icon/banner upload wipes the other slot** — updating the Icon (or Banner) in the Aurora Asset Editor previously encoded a single-slot RXEA `.asset` file and overwrote the entire `GL{TitleId}.asset` on the console, causing the other slot (Banner or Icon) to disappear. The upload handler now detects when the target file holds multiple slots (icon+banner in `GL`, screenshots in `SS`), downloads the existing `.asset`, decodes all slots, replaces only the changed slot, and re-encodes the complete multi-slot file via the new `POST /rxea/encode-multi` backend endpoint before uploading. This preserves the unaffected slot(s). The same logic applies to screenshots (`SS`) if that is used in the future.

## [2.11.0] — 2026-04-23

### Added
- **Library: Download Covers button** — new button (download icon) next to the Refresh button in the Xbox Library header. Iterates through all library games, checks which are missing RXEA artwork on the console (cover, background, icon), searches XboxUnity and Xbox CDN for each missing asset type, RXEA-encodes the first result, and uploads it to the console's GameData folder via FTP. Shows a real-time progress bar and a 3-second toast on completion reminding the user to refresh data in Aurora.

### Changed
- **Version** — **2.11.0** (root + Electron `package.json`, backend banner, Aurora script `scriptVersion`).
- **Navigation: Console button always reachable** — the Console and Xbox Library buttons in the nav bar are now separate. The Console button (Terminal icon) is always visible from any non-home page regardless of FTP status, so users can always navigate back. The Xbox Library button (Gamepad icon) is hidden only when FTP is unavailable.

## [2.10.0] — 2026-04-22

### Added
- **Browse: Local Library source** — the Browse & Download page now has a "Local Library" source tab alongside Minerva and Internet Archive. Selecting it scans the Transfer folder for ISOs and displays them in a cover-art grid (covers fetched from XboxUnity/Xbox CDN/Wikipedia). Clicking a game opens the queue dialog with all three install methods (GOD, Content, XEX) and a drive selector, same as online sources.
- **Settings: customisable local storage path** — new "Local storage path" setting lets users choose the root directory for all GODsend data (caches, downloads, temp/ready files). Defaults to the previous automatic location; changing it restarts the backend with the new `GODSEND_HOME`.

### Changed
- **Version** — **2.10.0** (root + Electron `package.json`, backend banner, Aurora script `scriptVersion`).
- **Startup: non-blocking FTP connection** — the app no longer shows a full-screen spinner while probing the Xbox FTP connection on startup. The Home page (with navigation header) renders immediately; FTP connection and Aurora library loading happen in the background. Users can navigate to Settings, Browse, or any other page while the connection check proceeds.
- **README** — added links to both repository mirrors (GitGud + GitHub) and Ko-fi support page at the top of the README. Download links updated for v2.10.0.

## [2.9.2] — 2026-04-16

### Changed
- **Version** — **2.9.2** (root + Electron `package.json`, backend banner, Aurora script `scriptVersion`).

### Fixed
- **Settings: FTP scripts upload "ip, scripts_dir, and remote_path required"** — the `server_port` field was sent as a JSON number but the Go backend expected a string, causing the entire JSON decode to fail. The value is now coerced to a string before posting.
- **Library: stretched covers for games with Import-folder or CDN cover art** — `coverIsBooklet` was set to `true` for any cached `importCover`, but only RXEA-decoded covers (`rxea-gc-*.png`) are actual booklet composites (back+spine+front). Import-folder and CDN covers are flat front images that were incorrectly rendered with booklet UV cropping, producing a distorted/zoomed cover in the grid. The flag now checks the filename pattern so flat covers render via `background-size: cover` and only true RXEA booklets use the 3-face crop.
- **Library: RXEA covers lost after library refresh** — opening a game's detail view decoded RXEA assets from the console but the decoded PNG files were only held in renderer memory and never persisted to the local visual cache. On library refresh the in-memory state was cleared and the disk-only reload found no cached RXEA data, falling back to the online cover. The `xbox:decode-asset` handler now writes decoded PNGs to the visual cache directory and updates `visual-manifest.json`, so subsequent quick (disk-only) refreshes serve the RXEA cover without another FTP round-trip.

## [2.9.1] — 2026-04-16

### Changed
- **Version** — **2.9.1** (root + Electron `package.json`, lockfile roots, backend banner, Aurora script `scriptVersion`).

### Fixed
- **Settings: FTP scripts upload AggregateError** — uploading Aurora scripts to the console from Settings no longer fails with an AggregateError. The connection settings save was restarting the Go backend, and the FTP upload request fired before the backend finished restarting. The save now defers the restart so the upload proceeds against the running backend.
- **ISO tools: title name still truncated when all lookup sources return "..."** — the ISO to GOD, ISO to XEX, and probe-iso handlers now fall back to the cleaned ISO filename (stripping region tags like "(USA)") when every online/embedded title source returns a truncated name (e.g. "Cloudy with a..."). This fixes truncated display names, output folder names, and LIVE CON header titles for affected games.

## [2.9.0] — 2026-04-16

### Changed
- **Overlay navigation** — Settings, Job Queue, Browse & Download, ISO to GOD, ISO to XEX, and FTP Manager now open as overlay panels on top of the current page instead of navigating away. Close with the X button; no back-navigation required.
- **Aurora asset sync: content-hash-based change detection** — full library refresh (`force=true`) now uses SHA-256 content hashes alongside existing size-based fingerprints. On subsequent refreshes, games whose remote file sizes and content hashes are all unchanged are skipped entirely (no FTP downloads, no RXEA decodes, no CDN fetches). Per-file granularity: individual RXEA assets, import images, GameAssetInfo.bin, GameCoverInfo.bin, and CDN/XboxUnity cover images are each hash-checked and skipped independently when unchanged. Cover sync also stores `_binHash` and `_coverHash` to avoid re-downloading GameCoverInfo.bin and cover art. First force refresh after upgrade will be normal speed (populates hashes); subsequent force refreshes of an unchanged library will be near-instant.
- **Version** — **2.9.0** (root + Electron `package.json`, lockfile roots, backend banner, Aurora script `scriptVersion`).

### Fixed
- **Title lookup truncation** — when XboxUnity or the embedded iso2god-rs title list returns a name ending with "..." (e.g. "Cloudy with a..."), the lookup now tries XboxDB and subsequent sources for the full title before falling back to the truncated version. This fixes truncated names in ISO to GOD conversion output folders and display names.

## [2.8.5] — 2026-04-16

### Changed
- **Version** — **2.8.5** (root + Electron `package.json`, lockfile roots, backend banner, Aurora script `scriptVersion`).

### Fixed
- **FTP copy/move streaming progress** — `doCopy` (FTP Manager copy operations) now uses the same streaming progress tracking as `doMoveGame` instead of hardcoded 10/50/100% jumps. Both download and upload phases report smooth per-file progress, transfer speed, and current filename via `ManagerJob.Detail` and `ManagerJob.Speed`.
- **Move-to-drive progress detail in Library UI** — the game move progress display now shows the current phase (e.g. "Downloading default.xex"), transfer speed (e.g. "2.4 MB/s"), and smooth percentage instead of only "Moving… 45%".
- **Job Queue progress bar persisting after completion** — the progress bar and percentage now hide for completed ("Ready") and errored jobs in the Queue page, matching the clean look of finished pipeline jobs. Active FTP jobs also show transfer speed and current file detail inline.

## [2.8.4] — 2026-04-16

### Changed
- **Version** — **2.8.4** (root + Electron `package.json`, backend banner, Aurora script `scriptVersion`).
- **Centralised FTP via Go backend** — all Electron-side FTP operations (19 `basic-ftp` client instantiation points across 7 files) have been moved to the Go backend. The `basic-ftp` npm dependency is fully removed. All FTP now flows through the Go backend's `ftp.Manager`, enabling universal job tracking in one place. Operations affected: FTP Manager (list, upload, delete, mkdir, rename, copy), Xbox ping/test/drives/games/covers, Aurora library sync (DB downloads, drive probing), Aurora visual/cover asset sync, Aurora asset encode/decode/upload/inspect, Aurora script upload, game drive move, and auto-sync after game transfers.
- **Batch FTP endpoint** — new `POST /ftp/batch` Go endpoint executes multiple FTP operations over a single connection. Used by Aurora discovery (7 candidate paths probed in one connection), drive probing, visual asset fingerprinting, bulk asset downloads, and auto-sync uploads. Supported ops: `list`, `size`, `download`, `download_base64`, `upload`, `upload_base64`, `ensure_dir`, `remove`, `remove_dir`, `cd`, `pwd`.
- **Unified Job Queue page** — the Queue page now merges game pipeline jobs (from `/queue`) and FTP Manager jobs (from `/ftp/jobs`) into a single unified view. Each job shows its source (Store vs FTP), state, progress bar, and message. Both job types can be removed from the queue.

### Added
- **Go FTP Manager** (`infrastructure/ftp/manager.go`) — new `Manager` struct providing synchronous utility operations (List, Ping, Mkdir, Delete, Rename, Size, DownloadFile, UploadSingleFile, ListDrives, Test, Batch) and async tracked jobs (Upload, Copy, MoveGame, UploadScripts) with progress reporting via `ManagerJob`.
- **FTP HTTP endpoints** — 17 new routes under `/ftp/*` (`/ftp/ping`, `/ftp/list`, `/ftp/mkdir`, `/ftp/delete`, `/ftp/rename`, `/ftp/size`, `/ftp/download-file`, `/ftp/upload-file`, `/ftp/test`, `/ftp/drives`, `/ftp/batch`, `/ftp/upload`, `/ftp/copy`, `/ftp/move-game`, `/ftp/upload-scripts`, `/ftp/jobs`, `/ftp/jobs/remove`).

### Fixed
- **Move to Drive state lost on navigation** — navigating away from a game's detail page in the Library and back now restores the move job's progress from the Go backend. The `GameDetail` component checks `/ftp/jobs` on mount for an active or recently-completed move job matching the game name.

### Removed
- **`basic-ftp` npm dependency** — fully removed; all FTP operations now go through the Go backend.

## [2.8.3] — 2026-04-15

### Changed
- **Version** — **2.8.3** (root + Electron `package.json`, lockfile roots, backend banner, Aurora script `scriptVersion`).

### Fixed
- **Move to Drive: no progress feedback or logs** — queuing a game drive move from the Library page previously showed "Queued" and then went silent with no log output and no way to track progress. The move IPC handler now logs each step (`[INFO] Move …`) to the app output panel (connect, rename attempt, download, upload, completion/error), and the Library page polls the FTP job status to show real-time progress percentage and final success/error state. FTP timeout increased from 60 s to 120 s for large game transfers.
- **Move to Drive: double-slash in FTP path causes "550 No such directory"** — the `directory` field from Aurora's DB has a leading `/` (e.g. `/content/0000000000000000/…`), and the path builder prepended `/<drive>/`, producing `/<drive>//content/…`. The leading slash is now stripped before constructing the FTP path.

## [2.8.2] — 2026-04-15

### Fixed
- **Cover search selects full cover image** — selecting a cover from the XboxUnity search results now uses the full front+back cover image (`url`) instead of the front-only crop (`front`). Previously, the front-only image was chosen, displayed cropped in the editor, and then stretched to fill the full cover area when saved to the console.
- **Multi-disc games show unique covers per disc** — the Xbox Library now keys cover art and title visuals by `gameDataDir` (e.g. `5454082B_00000001`) instead of `titleId` alone. Previously, multi-disc games sharing the same title ID would display whichever disc's cover was synced last for both entries. Each disc now correctly displays its own cover and visual assets.
- **Settings page blank screen** — added missing `Checkbox` import in `SettingsPage.tsx`; the component used `<Checkbox>` at render time without importing it, causing an unhandled error that blanked the entire page.

### Changed
- **Xbox Library: fingerprint-based asset caching** — Aurora visual asset sync (`syncAuroraTitleVisualAssets`) now collects lightweight FTP SIZE fingerprints for all source files (.asset, .bin, Import directory listing) and stores them in `visual-manifest.json`. On subsequent refreshes, remote sizes are compared to cached fingerprints; if all match for a game, the entire visual sync is skipped. This avoids redundant FTP downloads and RXEA decodes for unchanged games, dramatically speeding up library refreshes when only a few games have new or updated assets.

### Added
- **Store: drive selector fetches from FTP** — the destination drive `<select>` in the Browse / Store queue dialog now fetches the actual drives present on the connected Xbox via FTP on page load (same call as "Fetch drives from Xbox" in Settings) instead of showing a hardcoded static list. Only drives that exist on the console and match valid Xbox drive patterns (`Hdd1`, `Usb0`, `Usb1`, `Usb2`, …) are offered.

### Changed
- **Drive listing restricted to valid Xbox drives** — `xbox:list-drives` (used by Default Xbox drive in Settings, the Library "Move to Drive" panel, and the Browse queue dialog) now returns only directories actually present at the FTP root that match the Xbox drive naming convention (`Hdd\d*` / `Usb\d+`). The previous behaviour of always merging a hardcoded fallback list (`Hdd1:`, `Usb0:`, `Usb1:`, `Usb2:`) regardless of what the console reported has been removed.
- **Store: Content install method renamed** — the "Content" button in the Browse queue dialog install-method selector is now labelled "Content (DLC/Multi-Disc)" to better describe its purpose.

### Removed
- **Xbox Library sources setting removed** — the "Xbox Library sources" section (drive checkboxes in Settings, associated IPC channels `config:get-aurora-library-sources` / `config:set-aurora-library-sources`, and the `auroraLibrarySources` config field) has been removed. All drives are now scanned automatically; game covers are shown in full colour based on whether a source drive was detected, with no manual filtering.

### Changed
- **Electron main process migrated to TypeScript** — all source files under `src/electron-app/` (entry points, app layer, services, infrastructure, IPC handlers, preload) converted from JavaScript to TypeScript. `tsconfig.json` compiles in-place (`commonjs`, no `outDir`); packaged builds exclude `.ts` source files. Type-checks clean with `strict: false`.
- **Electron build cleanup for compiled JS** — packaging scripts now run `clean:compiled-js` after `electron-builder` finishes, removing in-place TypeScript output files (`main.js`, `preload.js`, and generated `.js` mirrors under `app/`, `services/`, `infrastructure/`, and `ipc/`) once they are no longer needed.
- **RXEA encode accepts any image format** — the Go backend's `/rxea/encode` endpoint now accepts JPEG, PNG, and any Go-supported image format (previously PNG-only). Images are decoded generically before DXT5 encoding.

### Added
- **Auto Aurora assets on download** — after a game FTP transfer completes the backend emits a structured event; the Electron app automatically fetches cover, background, banner, and icon for the title from XboxUnity and Xbox Live CDN and uploads them to `Aurora/User/Import/{TitleId}/` on the console so Aurora displays artwork immediately without manual asset management.
- **Auto Xbox Library sync** — the local Aurora library cache (content.db + settings.db) is automatically re-downloaded and updated after every successful game FTP transfer and after every game drive move, keeping the Library page in sync with the console without a manual refresh.
- **FTP Manager: Cut/Copy/Paste** — right-click context menu on files and folders with Cut, Copy, Paste, and Delete actions. Cut uses FTP `RNFR`/`RNTO` (rename/move); Copy downloads to a temp file and re-uploads. Multi-select supported via Ctrl+Click and Shift+Click with a selection toolbar showing count, Select All, Deselect, and bulk Delete.
- **FTP Manager: Clipboard dropdown** — a Clipboard button in the toolbar shows a badge with the number of items in the clipboard and a dropdown listing the cut/copied items with their source directory. The button is highlighted when the clipboard is non-empty and greyed out when empty.
- **Library: Move Game to Drive** — the game details page now includes a "Move to Drive" section that lists available Xbox drives (excluding the current one). Selecting a target drive and clicking Move queues an FTP transfer job visible in the FTP Manager's transfer panel, which moves the entire game directory to the chosen drive. Uses rename (fast) when supported, falling back to download-reupload-delete.
- **FTP rename/copy IPC** — new `tools:ftp-rename` and `tools:ftp-copy` IPC handlers for FTP Manager clipboard operations; new `xbox:move-game` handler for game drive transfers.
- **Library sorting & filtering** — the Xbox Library page now includes a search bar (filters by name, title ID, publisher, or developer), a sort dropdown (Name A-Z/Z-A, Rating, Last played, Most played, Drive, Favorites first), and a filter dropdown (All, Favorites, On-drive, Multi-disc). The header badge updates to show filtered/total count. A "no results" empty state with a clear-filters button is shown when search or filters exclude all games.
- **Toolbox dropdown** — new wrench icon button in the HomePage header bar, between Browse and Restart, with three tools:

### Fixed
- **Library covers fail past ~16 games** — replaced the Three.js WebGL `<Canvas>` per game card in `XboxBoxCover` with pure CSS 3D transforms. Chromium limits concurrent WebGL contexts to ~16; with a large library the oldest contexts were forcibly evicted, causing covers that initially loaded to go blank/broken. CSS 3D has no such limit and is lighter on GPU memory.
- **Homebrew / non-standard title IDs broken** — games with title IDs above `0x7FFFFFFF` (e.g. XeXMenu `C0DE9999`) were stored as negative signed integers in Aurora's SQLite DB. The JS conversion (`Number(titleId).toString(16)`) produced invalid hex like `-3F216667`, breaking FTP asset paths, RXEA file names, Import folder paths, and the upload validation regex (`/^[0-9A-F]{8}$/`). Fixed by using unsigned 32-bit conversion (`>>> 0`) so the title ID is always the correct 8-char hex.
- **Asset search selects thumbnail instead of full image** — when selecting a cover from XboxUnity search results, the pending asset stored only the thumbnail URL for display and lightbox preview. Now the full-resolution image is fetched in the background via `fetchUrlImage` and replaces the thumbnail once loaded, so the lightbox shows the full image and uploads use full resolution.
- **Covers stuck in loading state when no cover exists** — `emitAuroraCoverEvents` now always sends an `xbox-cover` event (with `src: null` when no cover file is cached) so the renderer transitions from the animated-pulse loading state to the "no cover" state instead of loading forever.
- **FTP failure leaves remaining covers in loading state** — when the outer FTP connection error fires during the cover sync loop, events are now emitted for all remaining unprocessed games from the disk cache so they show their cached cover or "no cover" instead of pulsing indefinitely.
- **Library covers flash to empty** — `loadAuroraLibrary()` and the 2-minute poll no longer wipe `covers` / `titleVisuals` state before async re-fetch; cover push events now update incrementally so the grid never shows blank cards. State is only cleared on an explicit force refresh.
- **3D box cover clipped in grid and detail view** — moved the Three.js camera back from z=3.2 to z=3.8 so the full Xbox 360 case geometry (1.5 x 2.0) fits within the viewport with margin instead of being cropped on all edges.
- **Cover slot in asset editor shows only front crop** — the cover slot card used `object-fit: cover` with `right center` position, cropping the image to only show the front portion. Changed to `object-fit: contain` so the full image is visible in the thumbnail and lightbox.
- **Saved cover art not visible on console after upload** — "Save to Console" previously uploaded flat images to `Aurora/User/Import/{titleId}/` which required Aurora to process them on next library scan. Now encodes images as RXEA `.asset` files and uploads directly to `Aurora/Data/GameData/{dir}/`, making artwork immediately visible on the console without a scan. The local visual cache is also invalidated so the next library refresh picks up the new image.

### Changed
- **Version** — **2.8.2** (root + Electron `package.json`, lockfiles, backend banner, Aurora script `scriptVersion`).
- **Go backend DDD refactor** — restructured the Go backend from 20 flat `package main` files into a proper DDD-style package layout with dependency injection. New package structure: `models/` (pure domain types), `app/` (central `App` struct holding all shared state, config, logging), `infrastructure/` (helpers, download, ftp, torrent), `services/` (cache/ia, cache/minerva, cache/rom, local, pipeline), `interfaces/http/` (Deps struct, handlers, router). All services receive `*app.App` via constructor injection; no global mutable state remains in `package main`. `main.go` (~180 lines) is wiring only. All HTTP endpoints, behaviour, and external contracts are unchanged.

## [2.7.5] — 2026-04-14

### Changed
- **Version** — **2.7.5** (root + Electron `package.json`, lockfiles, backend banner); Aurora script **11.2.2**.

### Added
- **Pure-Go RXEA codec** (`src/server/utils/rxea.go`) — bidirectional Aurora `.asset` file converter. Decode: RXEA bytes → `[]image.NRGBA` PNG images. Encode: `image.Image` → RXEA bytes. Implements the full RXEA container (25-slot entry table, 2048-byte aligned data section), Xbox 360 Xenos GPU texture un-tiling (8×8 DXT-block Morton-curve macro-tiles), 8-in-32 endian swap for DXT data, and DXT1/DXT3/DXT5/8888 pixel decompression. DXT5 compression uses bounding-box colour quantisation. Two new Go HTTP endpoints: `POST /rxea/decode` → JSON `{slots:[{slot,width,height,png}]}` and `POST /rxea/encode?slot=N` → raw RXEA bytes.
- **`xbox:decode-asset` IPC** — FTP-downloads `BK/GC/GL/SS{TitleId}.asset` files, posts each to `/rxea/decode`, and returns slot→PNG data-URL map so the renderer can show exactly what textures Aurora is displaying on the console. Used by `syncAuroraTitleVisualAssets` as the second-highest priority source (after User/Import, before CDN fallback).
- **`xbox:encode-asset` IPC** — takes a PNG + slot index, posts to `/rxea/encode`, and FTPs the resulting RXEA bytes to `Data/GameData/{dir}/{PREFIX}{TitleId}.asset` — replacing the asset in-place immediately without requiring an Aurora library rescan.
- **`decodeAsset` / `encodeAsset` renderer APIs** — exposed via `preload.js` as `window.godsendApi.decodeAsset` and `window.godsendApi.encodeAsset`.
- **Game Details: Aurora Asset Editor** — the read-only "Aurora files on Xbox" WIP section is replaced with a full per-slot asset editor. Each slot (Background, Banner, Icon, Cover, Screenshots) shows the currently cached image, a **Search** button that queries XboxUnity by title name and TitleID, and a **File** button that opens a native file picker. Selecting an asset stages it as a pending upload (shown with a blue dot). **Save to Console** uploads all staged images to `Aurora/User/Import/{TitleID}/` via FTP; Aurora processes them on the next library scan.
- **XboxUnity asset search** — new IPC `xbox:search-assets` queries `xboxunity.net/api/Covers/` by TitleID then by name, sorts results by official/rating, and prepends an Xbox CDN high-res cover when a titleid is returned. Exposed as `window.godsendApi.searchAssets`.
- **FTP asset upload to console** — new IPC `xbox:upload-asset-to-console` accepts an image as base64 or a URL (fetched server-side), uploads to `User/Import/{TitleID}/{assetType}.{ext}` via FTP using a `Readable` stream, then bumps the cache fingerprint so the next library load re-syncs. Exposed as `window.godsendApi.uploadAssetToConsole`.
- **Native image file picker** — new IPC `xbox:choose-image-file` opens a dialog filtered to JPEG/PNG/BMP/GIF and returns a data URL for in-app preview. Exposed as `window.godsendApi.chooseAssetImageFile`.

### Fixed
- **Aurora asset sync: all slots showing "—"** — `syncAuroraTitleVisualAssets` now fetches real displayable images via `GameAssetInfo.bin` (Xbox Live Atom XML stored per-title in `Data/GameData/{dir}/`). The XML contains `download.xbox.com` CDN URLs indexed by `<live:relationshipType>` (23=icon, 25=background, 27=banner, 33=cover) and screenshot URLs in `<live:slideShows>`. All URLs are confirmed live (HTTP 200). New `parseGameAssetInfoXml()` helper extracts them via regex.
- **Aurora `.asset` binary files removed from sync** — Aurora's `BK/GC/GL/SS{TitleId}.asset` files use the RXEA GPU-texture format (big-endian DXT-compressed Xenos textures) and are **not decodable** as JPEG/PNG without a platform DXT decompressor. The previous magic-byte scan produced false positives from DXT data. These files are now ignored in favour of CDN images.
- **Aurora asset sync priority order** corrected: `User/Import/{TitleID}/` (highest, user-placed files) → `GameAssetInfo.bin` CDN URLs (Xbox Live images) → `GameCoverInfo.bin` XboxUnity cover (`mediaCover` fallback).
- **Media/ directory no longer scanned per-title** — `Aurora/Media/` contains Aurora's UI system assets (Fonts, Layouts, Scripts, Effects), not game artwork. The per-title Media scan and the shared `mediaDirSnapshot` LIST are removed; this eliminates hundreds of wasted FTP calls per sync session.

### Changed
- **Electron: no visible logs during Aurora library / artwork sync** — Aurora FTP steps now call `addOutputLine`, so lines appear in the Home **Console** output and in `godsend-server-*.log` as `ELECTRON_UI` (start, cache hit, DB download, scan-path probe, artwork progress every 25 titles, per-title warnings, fatal errors). `addOutputLine` also falls back to any open `BrowserWindow` if the tray window ref is missing.
- **Electron: Xbox Library refresh / cover sync appearing stuck** — artwork sync no longer runs `LIST` on the entire Aurora `Media/` folder once per game (which multiplied FTP traffic by library size). The Media directory is listed **once** per `fetchAuroraCovers` session and reused; the main thread also yields every few titles. Scan-path drive probing after a DB download uses a shorter FTP timeout so a bad path cannot stall for minutes per attempt.
- **Electron: Synced artwork stuck on “loads with the library FTP sync…”** — per-title FTP sync errors no longer skip pushing `xbox-title-visuals`; the main process always emits visuals (empty manifest when needed) in a `finally` block, re-reads the cache when opening game detail (`xbox:refresh-title-visuals-cache`), and falls back to any live `BrowserWindow` when pushing IPC if the tray window ref is stale.
- **Electron main process startup** — removed duplicate `net` binding (`require("net")` vs Electron’s `net`); Aurora cache protocol handler now uses `electron.net` explicitly so the packaged app loads `bootstrap.js` without a syntax error.

### Added
- **Electron: Aurora library disk cache** — Xbox Library caches Aurora `content.db` / `settings.db` and a **single primary** cover per title under `%APPDATA%` (per console IP + Aurora root). FTP `SIZE` checks detect DB changes; while unchanged, the UI reads local SQLite and serves the primary image via `godsend-aurora://`. **Refresh** forces a full re-sync; the library page **polls every 2 minutes** for DB changes. **`inspectAuroraGame` IPC** lists each title’s `Data/GameData/…` files (including `.asset`), `Media/{TitleID}*` matches, and a **read-only summary** of `GameCoverInfo.bin` (entry count + flags — no bulk cover downloads). Game detail shows **library DB fields** (scan path, media ID, file/content types, directory) and links to [Aurora Asset Editor](https://github.com/XboxUnity/AuroraAssetEditor) for future in-app editing.
- **Electron: Aurora artwork sync** — After each title’s primary cover, the app pulls **background, banner, icon, screenshots** from `Aurora/User/Import/<TitleID>/` ([ConsoleMods import layout](https://consolemods.org/wiki/Xbox_360:Aurora_Import_Format)) and image files under flat `Media/<TitleID>*` (suffix heuristics: **GC** cover, **BK/BG** background, **BN/BA** banner, **IC/IL/IS** icon, **SS/SC** screenshots). Files are cached under `aurora-library-cache/.../visual/` and surfaced in game detail via **`xbox-title-visuals`** (`godsend-aurora://` URLs). DDS and other non-web formats are stored but only show a “cached” placeholder in the UI.

### Removed
- **Browse `title_id` in cache JSON + `/browse?format=json`** — IA and Minerva cache files no longer store optional `title_id` on entries; `/browse` returns only the pipe-separated title list (optional `source=` unchanged). Removed `npm run enrich:cache-title-ids` and `scripts/enrich-cache-title-ids.mjs`.

### Changed
- **Electron: Xbox Library cover UX** — Removed downloading every `GameCoverInfo` URL and the multi-image gallery; only the best-rated/official primary cover is cached for the grid/detail (alternate entries remain on-console for a future picker / editor).
- **Electron: Browse Library + cover fetch** — Loads browse lists via plain `/browse` text again. Cover resolution: XboxUnity Covers (and CDN when the row has `titleid`), TitleList (+ series-stripped retry), Microsoft Store Display Catalog → legacy Title ID → CDN, then Wikipedia.

---

## [2.7.3] — 2026-04-12

### Fixed
- **Minerva lookup vs browse list** — titles scraped with HTML entities in the filename (e.g. `&#39;` for apostrophes) were shown decoded in the Minerva browse UI but failed `/trigger` with “Not found in Minerva Archive”. The backend now indexes and resolves both encoded and decoded forms, and torrent file matching tolerates the same mismatch.

### Added
- **Browse cache `title_id` + JSON list** — IA and Minerva cache entries may store optional `title_id` (8-char hex). `GET /browse?format=json` returns `[{"name","title_id"},…]` alongside the existing pipe-separated form (default). The Electron Browse Library uses JSON, passes `title_id` into cover fetch to hit the Xbox catalog CDN without an extra TitleList round-trip when the id is known. Script `npm run enrich:cache-title-ids` fills `title_id` using local bulk data first (embedded `iso2god_titles.jsonl`, cached [AdrianCassar gist](https://gist.github.com/AdrianCassar/c0d05a14608168259232b3ed8c77f28c) JSON, cached [XboxDB](https://xboxdb.altervista.org/browse/f) browse scrape), then XboxUnity Covers + TitleList (`cache/title_id_lookup_cache.json` for per-term resume). `--refresh-datasets` re-downloads gist + XboxDB. Cache rebuilds preserve existing `title_id` values when the same title keys are still present.
- **Electron: Aurora library view** — the Xbox Library panel now reads Aurora's `content.db` and `settings.db` directly via FTP instead of scanning FTP directories. Respects Aurora's hidden-game flag (`UserHidden`), surfaces favorites (`UserFavorites`), play counts and last-played dates (`UserRecentGames`), and full metadata (publisher, developer, description, star rating, release date, disc set). Clicking a game card opens a detail view with cover art, full metadata, and footer TitleID/ContentID.
- **Electron: Aurora library sources setting** — new Settings section to select which Xbox drives (Hdd1, Usb0, Usb1, Usb2) count as active library sources; games whose drive is not in the selected set are shown greyed-out in the library grid.
- **Backend: FTP drive-probing for ScanPaths** — drive assignment for each game is determined by probing FTP (`cd /{drive}{Directory}`) per unique `ScanPathId` at library-load time, rather than via the unreliable `ScanPaths.DeviceId → MountedDevices.DeviceId` join (which references stale device configs).
- **Backend: Persistent pending FTP queue** — if the Xbox goes offline mid-transfer (e.g. a game is launched), downloaded and converted files are preserved on disk and the backend retries the FTP transfer indefinitely (30 s → 5 min exponential backoff) until the console is reachable again. Pending jobs survive backend/app restarts and are resumed automatically.
- **Electron: Queue viewer** — main window shows a **Queue** button (visible when jobs are active) that opens a live queue view with per-job status, progress, and remove controls; auto-refreshes every 3 seconds.
- **Electron: Clear local app data** — new Settings section to purge pending FTP jobs, Ready/ and Temp/ directories; warns when active/pending jobs exist and requires confirmation.
- **Electron: Aria2 port settings** — new Settings section to configure the aria2 listen port and DHT port used for Minerva/torrent downloads; lets users open specific firewall rules.
- **Electron: Default Xbox drive** — new Settings section to fetch available storage drives from the Xbox via FTP and set a default destination; when set the Aurora script skips the drive picker on every download.

### Changed
- **Internet Archive HTTP downloads** — Removed the Settings **Parallel download connections** slider and Electron `GODSEND_IA_CONCURRENCY` wiring. Large IA (and EdgeEmu ROM) files now use a download-manager style queue of fixed-size byte ranges with up to 16 parallel range requests by default (pattern inspired by [Gopeed](https://github.com/GopeedLab/gopeed)); optional env `GODSEND_IA_MAX_CONNECTIONS` (1–32) or legacy `GODSEND_IA_CONCURRENCY` for headless tuning. Progress logs no longer show a trailing `Nx` connection count.
- **Electron: Browse cover fetch** — Uses XboxUnity `/api/Covers` metadata (`titleid`) to prefer Microsoft catalog art when available, with TitleList + series-stripped TitleList retries as fallbacks.
- **Aurora script** — Background download prompts and the post-dismissal message now say to run **Aurora's Scan Content** after the FTP transfer finishes so the title shows up (replacing wording that implied it would appear automatically).
- **Aurora: FTP-only transfer mode** — the transfer method prompt (FTP vs HTTP) has been removed; all transfers now go directly via FTP. HTTP packaging is no longer presented as an option.
- **Version** — **2.7.3** (root + Electron `package.json`, lockfiles, backend banner); Aurora script **11.2.1**.

---

## [2.7.1] — 2026-04-11

### Added
- **Electron: React + Vite renderer** — new UI stack for the desktop app (`renderer/main.jsx`, page components, and shadcn-style primitives under `renderer/components/ui/`). Tailwind CSS and PostCSS config; production bundle written to `renderer-dist/`. Dev: `npm run renderer:dev --prefix src/electron-app` with `VITE_DEV_SERVER_URL` loaded by the main window.

### Changed
- **Electron shell** — `index.html` mounts the React app; window loads `renderer-dist` in production or the Vite dev server when configured.
- **Version** — **2.7.1** (root + Electron `package.json`, lockfiles, backend banner); Aurora script **11.1.0** (unchanged).

---

## [2.7.0] — 2026-04-11

### Added
- **Documentation** — `docs/api-reference.md`, `docs/building.md`, `docs/features.md`, and `docs/headless-setup.md`; Aurora and multi-disc guides live under `docs/reference/`.
- **Electron: FTP debugging tools** — collapsible **FTP Debugging Tools** on the Xbox connection settings page: **Test Connection** (login, PWD, root listing with verbose FTP log), **Scan Network Ports** (probes port 21 on a `/24` from a subnet like `192.168.1`), and a clearable debug console. New IPC: `xbox:ftp-test`, `xbox:ftp-scan`, and `godsend-ftp-debug` events (see `preload.js`).

### Changed
- **Backend: Internet Archive parallel chunk retries** — increased chunk retry count and base backoff (`iaChunkRetries` / `iaChunkRetryBase`) for more resilient large downloads.
- **Backend: local Transfer-folder ISO matching** — widened the leaked-title tail pattern (digits, slightly longer tails) and added a **60% prefix** fallback when exactly one ISO basename matches the prefix, for corrupted or truncated Aurora `game` query values.
- **Backend: digital / Minerva digital content discovery** — minimum candidate file size lowered from 1 MiB to **0x368** bytes so small legitimate packages are not skipped.
- **Backend & Aurora: DLC / XBLIG install drive** — FTP staging for DLC and XBLIG now uses the **same user-selected drive** as other platforms (no forced `Hdd1:`); Aurora always shows the drive picker, including for DLC.
- **Aurora: library browser UX** — shorter main-menu labels; browse titles no longer append redundant source suffixes; game list popups run in a loop with **`collectgarbage()`** before each list to reduce memory pressure on-console.
- **README** — table of contents; **Running Without the Desktop App** (headless backend, prebuilt binaries table, env-var configuration); quick-install links target the **v2.7.0** release (per-file GitGud project upload URLs added when assets were published).
- **Version** — **2.7.0** (root + Electron `package.json`, lockfiles, backend banner); Aurora script **11.1.0**.

---

## [2.6.0] — 2026-04-10

### Added
- **Automatic free port when the configured port is busy** — if the backend cannot bind to `GODSEND_PORT` (e.g. default 8080), it tries the next ports until one succeeds. The effective port is logged as `GODSEND_LISTEN_PORT=…`; the Electron app persists that value so the UI and next launch stay aligned.

### Changed
- **Version** — **2.6.0** (root + Electron `package.json`, lockfiles, backend banner); Aurora script **11.0.2**.

---

## [2.5.2] — 2026-04-10

### Fixed
- **aria2c failures now report the actual error** — the torrent download path only logged lines matching the progress regex, so warnings, errors and abort messages were silently dropped and users only saw `aria2c: signal: abort trap`. Non-progress aria2c output is now forwarded to the server log in real time and the last 50 lines are appended to the returned error.

### Changed
- **macOS Minerva torrents: no bundled aria2c; Homebrew bootstrap at backend startup** — the Electron mac app no longer ships `aria2c` / `aria2c-lib`. On launch, the Go backend prepends `/opt/homebrew/bin` and `/usr/local/bin` to `PATH`, and if no working `aria2c` is found it runs the official Homebrew installer with `NONINTERACTIVE=1` / `CI=1`, then `brew install aria2` (also non-interactive). If that fails (e.g. no TTY for `sudo`), it retries with **`SUDO_ASKPASS`**: a small helper uses **osascript** to show the standard graphical password dialog, and the Homebrew installer runs as the **current user** (Homebrew aborts if the install script is run as root). Set `GODSEND_SKIP_ARIA2_BOOTSTRAP=1` to skip automatic install (e.g. IA-only use); set `GODSEND_NO_GUI_ELEVATION=1` to skip the GUI askpass retry (e.g. CI). `scripts/download-aria2.js` now fetches Windows + Linux binaries only; mac builds no longer require dylibbundler or per-arch darwin bundles.
- **Version** — **2.5.2** (root + Electron `package.json`, lockfiles, backend banner).

---

## [2.5.1] — 2026-04-10

### Fixed
- **Backend FTP push now respects configured Aurora credentials** — `connectToXboxFTP` previously hardcoded `xboxftp`/`xboxftp`, so users who changed Aurora's FTP credentials could upload scripts from the Electron app but post-torrent FTP installs failed at login. The Electron settings (`ftpUser`/`ftpPassword`) are now exported as `GODSEND_FTP_USER` / `GODSEND_FTP_PASS` to the backend and used for every FTP login.

### Added
- **"Save connection" button in Xbox FTP settings** — explicitly persists the Xbox IP, FTP username/password, and scripts path, and restarts the backend so post-download FTP installs immediately pick up the new credentials. Saving also happens automatically when uploading Aurora scripts, but the dedicated button makes it possible to update credentials without re-uploading scripts.

### Changed
- **Version** — **2.5.1** (root + Electron `package.json`, lockfile root, backend banner).

---

## [2.5.0] — 2026-04-08

### Fixed
- **Windows desktop/taskbar icon resolution** — fixed the NSIS desktop shortcut to use the installed `GODsend.exe` icon instead of a non-existent `$INSTDIR\\assets\\tray.ico` path, prioritized `icon.*` over `tray.*` for window/taskbar icon lookup, and updated icon sync logic to stop overwriting `icon.ico` when it already exists.
- **Local ISO detection with leaked Aurora title suffixes** — backend local-file matching now tolerates short alphabetic tails accidentally appended to `game` query values (for example `...Disc)in` / `...Disc)our PC`), so exact ISO basenames in the Transfer folder are still resolved.
- **Aurora `game` query sanitization for trigger/register/status** — client-side title cleanup now strips short leaked prompt tails appended after a closing `)` (for example `...Disc)in` / `...Disc)our PC`) before URL encoding, preventing malformed local lookup requests.

### Changed
- **Aurora script deployment now patches `state.lua` directly** — FTP upload now writes the detected PC IP and selected backend port directly into `BRAIN_IP` and `PORT`, and startup uses those values without runtime INI override logic.
- **Documentation refresh for host/port setup** — README now documents `state.lua` as the source of truth (`BRAIN_IP`/`PORT`), the configurable backend port flow in Electron settings, and generic `http://<pc-ip>:<port>` troubleshooting guidance.
- **Version** — **2.5.0** (root + Electron `package.json`, lockfile root, backend banner) and Aurora script **11.0.1**.

---

## [2.4.9] — 2026-04-08

### Changed
- **Electron settings layout** — moved the **Backend server port** section above **Xbox connection** for a more natural setup flow before FTP configuration.
- **Version** — **2.4.9** (root + Electron `package.json`, lockfile root, backend banner) and Aurora script **10.0.3**.

---

## [2.4.8] — 2026-04-08

### Fixed
- **Aurora connection fallback after FTP patching** — script config loading now reads both `godsend_config.ini` and `GODSend.ini`, supports both `[Config] ip/port` and `[Settings] BrainAddress/BrainPort`, and falls back per-field so custom backend ports patched during FTP are used reliably.

### Changed
- **Version** — **2.4.8** (root + Electron `package.json`, lockfile root, backend banner) and Aurora script **10.0.2**.

---

## [2.4.7] — 2026-04-08

### Added
- **Configurable backend port in Electron settings** — added a persisted `serverPort` setting in the desktop app and wired it through IPC/UI so changing the port restarts the backend and updates runtime calls that target the local server.

### Fixed
- **FTP Aurora script patching now includes both host and port** — when using "FTP Aurora Scripts to Xbox", the app now requires a detected local IPv4 and patches both IP and backend port into `GODSend.ini` before upload (`BrainAddress`/`BrainPort` plus legacy `ip`/`port` keys when present).
- **Aurora config load now supports saved port** — `aurora-scripts` now reads `port` from `godsend_config.ini` along with `ip`, so the script can connect to non-8080 backend ports after FTP patching.

### Changed
- **Version** — **2.4.7** (root + Electron `package.json`, lockfile root, backend banner) and Aurora script **10.0.1**.

### Fixed
- **macOS app failed to launch / Linux missing bundled data** — the platform-specific `extraFiles` blocks in `src/electron-app/package.json` were overriding (not merging with) the top-level `extraFiles`, so cache, assets, and Aurora scripts were silently dropped from the mac and linux builds. On macOS the Go backend was also placed under `Contents/` instead of `Contents/MacOS/`, causing `spawn ENOENT` on launch. Fixed by moving shared data into `extraResources` (which lands in `Contents/Resources/` on mac and `<install>/resources/` on win/linux), pointing the mac backend at `MacOS/godsend-backend`, and adding `getBundledResourcesRoot()` (= `process.resourcesPath` when packaged) so cache/assets/aurora-scripts lookups resolve to the correct location across platforms. Resource files must live under `Resources/` on macOS or code-signing rejects the bundle.
- **Linux arch build/run docs + dev binary lookup** — documented Linux `amd64` (`x64`) and `arm64` build/run commands plus distro-specific AppImage runtime dependencies in `readme.md`, added `build:server:linux:amd64` alias, and fixed Electron dev backend lookup to use `dist/godsend-linux-x64` / `dist/godsend-linux-arm64` instead of the old `dist/godsend-linux` path.

---

## [2.4.6] — 2026-04-08

### Fixed
- **Minerva torrent progress stops at 98–99%** — aria2c's inline progress uses bare `\r` (carriage return), which `bufio.ScanLines` does not split on. The `\r`-terminated bytes accumulate until the scanner's 64 KB buffer limit is hit, `Scan()` returns false, the read loop exits early, and no further progress is logged — leaving the Aurora UI showing stale status for the remaining download time. Fixed by running output reading in a goroutine (pipe is always drained), a custom split function treating both `\r` and `\n` as line boundaries, and a 1 MB scanner buffer.

### Changed
- **Version** — **2.4.6** (root + Electron `package.json`, backend banner).

---

## [2.4.5] — 2026-04-07

### Changed
- **Aurora script v10.0.0** — renamed the "Abort" button in the Background/Back modal to "Back" to better reflect that the server keeps running and nothing is cancelled.
- **Version** — **2.4.5** (root + Electron `package.json`, backend banner, Aurora script `10.0.0`).

---

## [2.4.4] — 2026-04-07

### Fixed
- **Minerva torrent exit code 16** — aria2c's working directory is now a short OS temp path (`%TEMP%\gd-dl-*`) instead of the long install-relative path, avoiding Windows MAX_PATH failures on deep torrent subdirectories. File is moved to the job temp dir after download. Added `--file-allocation=none` to skip pre-allocation on large files.
- **aria2c Windows Firewall prompt** — installer now adds `netsh` firewall rules for `aria2c.exe` (inbound + outbound) so Windows does not prompt for network access on first torrent download. Rules are removed on uninstall.
- **Torrent progress not shown in backend terminal** — `logf` was missing from the aria2c progress scanner loop; terminal now shows `TORRENT [game]: x% @ y/s ETA z` every 3 s alongside the Aurora queue updates.

### Changed
- **Version** — **2.4.4** (root + Electron `package.json`, backend banner).

---

## [2.4.3] — 2026-04-07

### Changed
- **Minerva downloads via aria2c** — replaced the `anacrolix/torrent` BitTorrent client with bundled `aria2c` binaries. `scripts/download-aria2.js` fetches aria2c 1.37.0 for Windows (GitHub release), Linux x64, macOS arm64, and macOS x64 (Homebrew GHCR bottles) into `dist/tools/`. The installer bundles the platform binary next to `godsend-backend`. At runtime the backend fetches the collection `.torrent` via Go HTTPS, writes it to a temp file, and shells out to aria2c with `--select-file=<index>` — avoiding aria2c's Windows SSL issues while getting full peer connectivity.
- **`build:server` script** — now runs `download-aria2.js` then builds the Go binary; old `ensure-minerva-torrent-zips.js` / `sync-minerva-torrent-zips-to-dist.js` calls removed.
- **Version** — **2.4.3** (root + Electron `package.json`, backend banner).

### Removed
- **Torrent zip cache** — `cache/minerva_*.zip` files, `scripts/ensure-minerva-torrent-zips.js`, `scripts/fetch-minerva-torrent-zips.js`, `scripts/sync-minerva-torrent-zips-to-dist.js`, and the `jszip` dev dependency are all gone. The collection `.torrent` is fetched fresh on each download.
- **`cmd/torrent-test`** — internal test tool removed now that the flow is validated.

---

## [2.4.2] — 2026-04-07

### Fixed
- **Minerva collection torrent cache** — torrents are stored on disk as zip archives (`minerva_xbox360.zip`, `minerva_xbox.zip`, `minerva_digital_torrent.zip`, `minerva_games_torrent.zip`) with a single inner entry `torrent` to reduce AV false positives on `.torrent` files. `downloadViaTorrent` now unpacks that zip before `metainfo.Load` (previously the bencode parser received raw PK zip bytes and failed). Added the missing `archive/zip` import.
- **Upgrades from 2.4.1** — plain `minerva_*.torrent` files left in `cache/` are migrated into the zip layout on first use instead of re-downloading.

### Changed
- **Aurora script bundle** — `scriptVersion` **9.1.2** (main-menu title shows `GODsend 360 v9.1.2`).
- **Version** — **2.4.2** (root + Electron `package.json`, lockfile roots, backend banner `GODSend Backend Server v2.4.2`, README install links). `AGENTS.md` Minerva torrent notes updated for the zip cache.

---

## [2.4.1] — 2026-04-07

### Fixed
- **Minerva torrent download** — replaced the broken `/rom?name=` per-file approach (which returned HTML, never a `.torrent`) with collection-torrent + selective-file download:
  - Four collection `.torrent` files (`minerva_xbox360.torrent`, `minerva_xbox.torrent`, `minerva_digital.torrent`, `minerva_games.torrent`) are pre-bundled in `cache/` and included in the installer via the existing `extraFiles` glob.
  - At runtime, `downloadViaTorrent` loads the cached collection torrent, locates the requested file by basename (`entry.FileName`), calls `file.Download()` on only that file (all other pieces remain at `PriorityNone`), and monitors per-file byte completion.
  - If a torrent file is absent at runtime (manual install / upgrade), `ensureMinervaTorrent` downloads it from Minerva on demand.
  - Each download runs in its own `Temp/<name>_torrent/` directory; the full tree is removed via `defer os.RemoveAll` after processing, avoiding conflicts between concurrent downloads.
  - Removed dead `fetchTorrentFile`, `MinervaDownloadBase` constant, and stale `torrentURL` / `referer` wiring from the three `processMinerva*` functions.

### Changed
- **Aurora script bundle** — `scriptVersion` **9.1.1** (main-menu title shows `GODsend 360 v9.1.1`).
- **Version** — **2.4.1** (root + Electron `package.json`, lockfile roots, backend banner `GODSend Backend Server v2.4.1`).

---

## [2.4.0] — 2026-04-07

### Fixed
- **Minerva torrent fetch** — `fetchTorrentFile` now sends a `Referer` header pointing to the platform's Minerva browse page; without it the server returned an HTML error page instead of the `.torrent` file, causing `bencode: syntax error (offset: 0): unknown value type '<'`.
- **Minerva HTML entities** — Minerva No-Intro filenames containing `&#39;`, `&amp;`, etc. are now decoded to plain characters before being sent to clients (`decodeMinervaName`), so names like `'Splosion Man` display correctly.

### Changed
- **Separate source browse lists** — Minerva Archive and Internet Archive are now independently browsable.  Selecting any library from the main menu first shows a **"Download Source"** popup (`Minerva Archive` / `Internet Archive`); the chosen source controls both the game list fetched from `/browse` and the `source=` parameter forwarded to `/trigger`.  The previously merged/deduped combined list is retained as a backward-compat fallback when `source` is omitted.
  - `/browse` now accepts `?source=minerva` or `?source=ia` to return each source's list independently.
  - Source selection is scoped to the browse session — no additional prompt appears at download time.
  - Main menu labels updated from `(Minerva | Internet Archive)` to `(Pick Source)`.
  - `source=minerva` on `/trigger` returns `minerva_unavailable` instead of silently falling back to IA when the game is not in Minerva's index.
- **Aurora script bundle** — `scriptVersion` **9.1.0** (main-menu title shows `GODsend 360 v9.1.0`).
- **Version** — **2.4.0** (root + Electron `package.json`, lockfile roots, backend banner `GODSend Backend Server v2.4.0`).

---

## [2.3.1] — 2026-04-07

### Changed
- **Aurora script name** — `scriptTitle` and the main-menu title now use **GODsend 360** (replacing "GODSend Store") to match the project branding.
- **Aurora script bundle** — `scriptVersion` **9.0.0** (main-menu title shows `GODsend 360 v9.0.0`).
- **Version** — **2.3.1** (root + Electron `package.json`, lockfile roots, backend banner `GODSend Backend Server v2.3.1`).

---

## [2.3.0] — 2026-04-07

### Added
- **Minerva Archive source** — Xbox 360 ISOs, OG Xbox ISOs, XBLA, DLC (Addon), XBLIG, and Games are now sourced from [minerva-archive.org](https://minerva-archive.org/browse/) in addition to Internet Archive.  Download priority is: **local Transfer folder → Minerva → Internet Archive**.  The browse list merges Minerva entries first then IA (deduplicated).
  - New `MinervaEntry` / `MinervaPlatformCache` types and a full cache stack (`buildMinervaCache`, `loadMinervaCacheFromDisk`, `saveMinervaCacheToDisk`, `findMinervaEntry`) mirroring the IA cache system.
  - **BitTorrent download** — Minerva's `/rom?name=` endpoint serves `.torrent` files rather than direct downloads.  `downloadViaTorrent` (backed by `github.com/anacrolix/torrent`) fetches the `.torrent` file, then downloads the actual content via BitTorrent.  Progress is reported to the Lua polling loop via the existing `logStatus` mechanism.
  - Three new processing functions: `processMinervaGame` (Redump ISO → GOD pipeline), `processMinervaGenericGame` (mixed archive pipeline), and `processMinervaDigital` (XBLA/DLC/XBLIG content pipeline).
  - `handleCacheRefresh` now rebuilds Minerva caches alongside IA for both `?platform=all` and per-platform requests; `minerva_<platform>` prefix refreshes Minerva only.
- **Pre-scrape script** (`scripts/scrape-minerva-cache.js`) — fetches all Minerva Xbox browse pages once and writes `cache/minerva_<platform>.json` files to the repo root.  Run with `npm run scrape:minerva` before building the installer so bundled caches are shipped day-one.  The existing `extraFiles` config in `electron-builder` already includes `cache/**/*`, so no packaging changes are needed.
- **Lua menu labels updated** — all Xbox/XBLA/DLC/Games menu items now read "(Minerva | Internet Archive)" to reflect the dual-source backend.

### Changed
- **Version** — **2.3.0** (root + Electron `package.json`, lockfile roots, backend banner `GODSend Backend Server v2.3.0`). Aurora script bundle **8.3.0** (`main.lua` / menu title).

---

## [2.2.5] — 2026-04-06

### Fixed
- **Content disc placeholder TitleID (`FFED2000`)** — Many publishers ship Add-On Content Discs whose `default.xex` carries a generic placeholder Title ID (`0xFFED2000`) instead of the parent game's real Title ID. The server now probes the STFS/CON content packages embedded in the disc (`content/0000000000000000/…/00000002/`): each package's STFS header at offset `0x0360` contains the correct parent Title ID. If the probe finds a valid non-placeholder Title ID it is used as the install destination; if the probe returns nothing the server falls back to game-name heuristics and logs a warning. Previously content always installed to the placeholder folder `FFED2000/00000002`, which Aurora/FSD would never associate with the parent game. (`utils.ProbeContentPackageTitleID`, `isContentDiscPlaceholderTitleID`, `guessTitleIDFromMultiDiscName` updated in `main.go` / `utils/iso2god.go`)
- **`guessTitleIDFromMultiDiscName`** — now matches "add-on content" in the game name for Borderlands GOTY, so the name-based fallback also works when the disc is titled "Borderlands - Game of the Year Edition (USA) (Add-On Content Disc)".

### Changed
- **Version** — **2.2.5** (root + Electron `package.json`, backend banner `GODSend Backend Server v2.2.5`). Aurora script bundle **8.2.4** (`main.lua` / menu title; no Lua logic changes).

---

## [2.2.4] — 2026-04-06

### Fixed
- **Electron — FTP Aurora scripts** — Default/hint paths aligned with Aurora’s real layout (`Scripts/Utility`, not `Utilities`). Settings copy explains that **USB** FTP paths often include **`/Usb0/Apps/...`** so uploads are not sent to a different tree than the one Aurora opens. Success text now includes the **exact remote path** used for the upload.

### Changed
- **Version** — **2.2.4** (root + Electron `package.json`, lockfile roots, backend banner `GODSend Backend Server v2.2.4`). Aurora script bundle **8.2.3** (`main.lua` / menu title; no Lua logic changes).

---

## [2.2.3] — 2026-04-06

### Changed
- **Version** — **2.2.3** (root + Electron `package.json`, lockfile roots, backend banner `GODSend Backend Server v2.2.3`). Aurora script bundle **8.2.2** (`main.lua` / menu title).
- **Go layout** — Title ID resolution lives in **`services/title_lookup.go`** (`services.LookupTitleName`); embedded **`data/iso2god_titles.jsonl`** is wired from **`embed_titles.go`** in `main`. Removed root **`title_lookup.go`**. **`services/game_service.go`** import path corrected to **`godsend/models`**.
- **Aurora (v8.2.1)** — **Xbox 360 / Original / Local / Games Archive**: after HTTP/FTP, **every** title gets **GOD / DLC / XEX** (no multi-disc name filter). Optional **[Recommended]** still comes from **`/disc-info`** when the server can probe or hint.
- **Aurora (v8.2.0)** — Library flow: **Transfer method (HTTP/FTP) first**, then **install method**. Multi-disc detection on the server includes Redump-style **`[DVD2]`** and related filename hints for **`/disc-info`**.
- **`/disc-info`** — If there is no ISO in **Transfer**, but the name looks like Disc 2+, returns a **filename-based** recommendation (with optional Borderlands GOTY Title ID guess) instead of 404 so the picker works for IA-only installs.
- **`processGame` (Redump xbox360/xbox)** — Honors **`install_type`**: **GOD**, **content** (`processContentInstallFromISO`), **XEX** (full archive extract + `default.xex` folder, same FTP/HTTP packaging as Games Archive). **`lookupInstallType`** centralizes normalization.
- **Local Transfer + XEX** — **`utils.ExtractXEXFolderFromISO`** walks XDVDFS for **`default.xex`** / **`default.xbe`**, extracts that game root to temp, then same FTP / 7z+manifest path as loose XEX; source **`.iso`** is removed on success like other local jobs.
- **`processGenericGame` (`games`)** — Same **`install_type`** behavior via **`lookupInstallType`**. **`register` / `trigger`** accept only `god` \| `content` \| `xex`.
- **Docs in code** — `iso2god.go` package comment notes alignment with Xbox game-partition / XDVDFS handling as in [XboxDev/extract-xiso](https://github.com/XboxDev/extract-xiso) (extract-xiso is not bundled; all ISO I/O stays in Go).

---

## [2.2.2] — 2026-04-06

### Changed
- **Version** — **2.2.2** (root + Electron `package.json`, `package-lock.json` roots, backend startup banner `GODSend Backend Server v2.2.2`).
- **Docs** — Replaced `docs/godsend-windows-install-guide.pdf` with `docs/legacy/godsend-windows-install-guide.md`; README links to the Markdown guide. `docs/legacy-installers-and-layout.md` moved to `docs/legacy/legacy-installers-and-layout.md` with references updated.
- **Pure-Go ISO→GOD** — LIVE CON header now fills UTF-16 display title at **0x411** and **0x1691** (same layout as iso2god-rs `with_game_title`) when a name is resolved. `RunIso2GodNative` takes an optional `resolveDisplayTitle func(uint32) string` (server passes `iso2GodResolveDisplayTitle`); nil keeps title slots zero. CON template is the vendored **empty_live.bin** from [iso2god-rs `src/god`](https://github.com/iliazeus/iso2god-rs/blob/master/src/god/empty_live.bin) (`utils/data/empty_live.bin`, `go:embed`); finalize clears **0x35B**, **0x35F**, **0x391** and hashes **0x0344..0x0b000** like RS `ConHeaderBuilder::finalize`. Thumbnail length fields at **0x1712** / **0x1716** are left from the template (RS only overwrites them in `with_game_icon`). With the same ISO, title string, and `--trim=none`, **CON SHA-256 matches iso2god-rs v1.8.1** (verified on *Open Season*).
- **Title ID → display name** — `lookupTitleName` order is **XboxUnity** → **XboxDB** (`GET https://xboxdb.altervista.org/api/{title_id}` when the response is JSON) → **embedded** copy of [iso2god-rs `titles.jsonl`](https://github.com/iliazeus/iso2god-rs/blob/master/src/game_list/titles.jsonl) (MIT). Same chain for LIVE CON title, FTP `GOD\…` folder naming, `godsend.ini` `titlename`, and `godFolderName`.
- **Electron build scripts** — invoke `electron-builder` via `node --disable-warning=DEP0190 ./node_modules/electron-builder/cli.js …` so Node’s DEP0190 (`shell: true` + args inside electron-builder) does not spam the build log. Requires Node **18.3+** (same as root `engines`).

### Added
- **`src/server/data/iso2god_titles.jsonl`** — vendored Title ID / name list from iso2god-rs (update by replacing the file from upstream `src/game_list/titles.jsonl`); embedded at build time for offline fallback.
- **Electron — persistent server logs** — daily files under `%APPDATA%\GODsend\logs\` (`godsend-server-YYYY-MM-DD.log`): ISO timestamps, process id, tagged lines (`BACKEND_OUT` / `BACKEND_ERR` / `ELECTRON_UI` / `APP_*`), session banner (app/Electron versions, OS, hostname, primary IPv4, `GODSEND_HOME`, backend exe, effective transfer folder, `GODSEND_*` env with IA secrets redacted), backend lifecycle, plus config/cache/FTP/IA login events from the main process. Home screen **Open logs folder** opens Explorer on the current log file.

### Fixed
- **Pure-Go ISO→GOD** — Output tree now matches [iso2god-rs `file_layout`](https://github.com/iliazeus/iso2god-rs/blob/master/src/god/file_layout.rs): `{TitleID}/00007000/{MediaID}.data/Data*` plus `{TitleID}/00007000/{MediaID}` CON (Original Xbox: `00005000` / `{TitleID}.data`). The previous flat `{TitleID}/Data*` + CON layout did not match what Aurora/FSD expect, so converted games could fail to launch. `detectGodStructure` accepts both the new layout and the old flat layout for existing archives.
- **Local Transfer / FTP** — (1) Aurora sometimes left NUL tails, C0 controls (e.g. `0x08`), or invalid UTF-8 after titles from `Http.Get` / `ShowPopupList`, so the PC could not match the Transfer-folder `.iso` (e.g. `Open Season (USA)` + garbage). Go now normalizes every `game` query via `normalizeClientGameName`; Aurora **8.1.3+** truncates browse bodies at NUL, strips controls from parsed titles, and sanitizes selected names before URL encode. (2) Query `+` vs filename `+` and related encoding: space→`+` ISO fallback on the server; `encodeGameQueryParam` for literal `+` when there are no spaces. (3) **8.1.4** — `httpGet` deep-copies response bodies so titles are not aliased to reused host buffers; strip accidental `…228:8080/browse?platform=local` (or full `http://…`) suffixes in Lua and Go. (4) **8.1.6** — Trailing-dot handling is **Lua-only**: `sanitizeGameNameFromHost` deep-copies strings (`string.sub`), collapses duplicate trailing `.` / fullwidth `．` (Aurora UI often adds an extra `.` after Redump `… (Region).`), and no longer strips a single `).` (that removed the legitimate period before `.iso`). Go `findLocalISO` again uses only exact + space→`+` match (keeps `normalizeLocalBasename` / `EqualFold` for NBSP / fullwidth dot vs ASCII).
- **Aurora 8.1.7 — install / manifest strings** — `IniFile.ReadValue` and the section key could carry NUL tails or control bytes, producing bad **paths and filenames** (GOD folder `titlename`, raw `filename`, `dataurl` / part URLs, XEX `foldername`, etc.). **`sanitizeManifestValue`** (NUL cut, strip `%c`, trim, optional UTF-8 BOM) and **`sanitizeIniTitleName`** (plus trailing-dot collapse) wrap every manifest read; **`titleid` / `mediaid`** are hex-filtered. HTTP **`installGame`** re-sanitizes **`gameName`** before loading `godsend.ini`.
- **Aurora 8.1.8 / local ISO `game` query** — Letter-jump / quick-search can append one ASCII letter after `)`, e.g. `Open Season (USA)q`, so the PC could not match `Open Season (USA).iso`. **`sanitizeGameNameFromHost`** strips repeated `)X` tails (up to 8); **`normalizeClientGameName`** does the same so URL-encoded triggers still resolve.
- **Aurora 8.1.9 — browse list display** — The game picker could still show titles like `Open Season (USA)228:8080/browse?platform=local` even though the server saw a clean name: Lua had stripped the URL for logic, but **`ShowPopupList`** could render from host memory aliased to the next request. **`sanitizeGameNameFromHost`** now removes **`https?://…/browse?platform=…`** (not only `http://`) via `gsub`, and returns a **byte-rebuilt** string (`detachHostString`) so row labels are Lua-owned.

---

## [2.2.1] — 2026-04-06

### Added
- **`scripts/build-go-all.js`** — cross-compiles the Go server for Windows, Linux, and macOS (amd64/arm64) into `dist/`; uses `cwd` + `shell: false` so paths with spaces work; copies darwin/arm64 → `godsend-mac` for Electron/mac defaults.
- **`scripts/build-all.js`** — full pipeline: Go all targets, `sync-assets-icon`, then OS-specific Electron (see Changed).
- **`npm run build:server:all`** (root) — Go-only all-platform binaries.
- **Electron** `build:nsis` script — Windows NSIS without re-running icon sync (used by `build-all.js`).
- Multi-disc compatibility: **Borderlands** and **Borderlands 2** (incl. GOTY) Title IDs **545407E7** / **5454087C** recommend **Content** install for Disc 2 (`docs/multi-disc-compatibility.md`, `discCompatTable` in `main.go`). XboxDB / marketplace Title ID references noted in docs next to Xbox Unity.

### Changed
- **`npm run build`** now runs `node scripts/build-all.js`: all Go targets, then Electron for the **host OS** — **NSIS** on Windows, **AppImage** on Linux, **AppImage** plus **arm64 and x64 DMGs** on macOS. **`npm run build:win`** is unchanged (Windows Go + NSIS only). **`AGENTS.md`** and **`readme.md`** describe the split.
- **macOS DMG** artifact names include **`${arch}`** so arm64 and x64 builds do not overwrite each other.
- Aurora script bundle version **8.1.1** (`main.lua`).

### Fixed
- **AppImage on Windows** — unified build skips Linux AppImage on Windows (electron-builder symlink step needs Developer Mode / admin); build AppImage on Linux or macOS, or run `npm run build:wl` in `src/electron-app` if symlink creation is enabled.
- **`npm run build` on Windows** — `build-all.js` no longer spawns `npm.cmd` with `shell: false` (Node cannot execute `.cmd` that way, so the Electron step exited immediately with code 1). It now runs **`npm-cli.js` via the same `node` binary**; falls back to `npm` on Unix if that path is missing.
- **NSIS / 7-Zip flake** — before Windows NSIS, `build-all.js` removes **`dist/win-unpacked`** and **`dist/*.nsis.7z`** so electron-builder does not archive a half-written or stale tree (fixes intermittent “cannot find GODsend.exe / godsend-backend.exe” from `7za`).

---

## [2.2.0] — 2026-04-06

### Added
- **Multi-disc game support** — Aurora menu now detects disc 2+ games and offers a GOD vs. content-install picker; `/disc-info` endpoint; 40+ game compatibility table (`docs/multi-disc-compatibility.md`).
- **Multi-platform builds** — macOS (DMG, x64 + arm64) and Linux (AppImage, x64) targets added to both root and Electron build scripts; Go server cross-compiled via `GOOS`/`GOARCH`.
- **Configurable FTP scripts destination path** — Settings page now exposes a text input (with reset button) for the remote Xbox path scripts are uploaded to; saved alongside other Xbox connection credentials.
- **Aurora FTP live progress** — per-file upload status streamed to the Electron renderer via IPC (`godsend-ftp-progress` events) so the UI reflects actual progress rather than a static "Starting…" label.
- **Auto PC-IP injection** — Electron app detects the local IPv4 address at upload time and patches it into `GODSend.ini`; no manual PC-IP input required.
- **Configurable FTP credentials** — Xbox FTP username and password are now configurable in Settings (defaulting to `xboxftp`/`xboxftp`).
- **Aurora scripts FTP button** — one-click push of the full `aurora-scripts/` bundle from the Settings page directly to the Xbox.

### Fixed
- **FTP "stuck at Starting"** — temp `GODSend.ini` was written to the aurora-scripts folder (inside `Program Files`, requiring elevation); now written to `os.tmpdir()` which is always writable. Click handler also lacked `try/catch`, leaving the button permanently disabled on any error — fixed.
- **GOD folder structure** — output was incorrectly nested as `{TitleID}/{MediaID}/Data*`; corrected to `{TitleID}/Data*` with the CON header file flat alongside the data partitions.
- **STFS/CON header binary** — removed incorrect `version`/`baseVersion` writes at `0x0358`/`0x035C`; added required `buf[0x03AC] = 0x01` flag in `emptyLIVEHeader`.
- **Lua `goto` not supported in 5.1** — replaced `goto continue_library_loop` with a boolean flag pattern.

### Changed
- **Xbox connection section** moved to second position in the Settings page (immediately below the startup toggle) for faster access.
- **Pure Go ISO tooling** — `iso2god.exe` and `7z.exe` external binaries removed; ISO conversion and archive extraction live in `src/server/utils/` (`package utils`, `iso2god.go`), imported by `main` as `godsend/utils`.
- **`scripts/installation/` removed** — Docker and automated installer scripts removed from the repository; all documentation references updated.
- Go server binary renamed per platform: `godsend.exe` (Windows), `godsend-mac` (macOS), `godsend-linux` (Linux).
- `fileSystem.js` `getGodsendExePath()` is now platform-aware; packaged binary resolves without `.exe` on macOS/Linux.

### Removed
- Noisy backend startup logs (TCP/sendfile details and redundant “native ISO tooling” info line).

---

## [2.1.0] — 2026-04-04

### Added
- Disk-backed library caches — game lists persisted to `cache/` and loaded on startup, eliminating cold-start IA fetch delays.
- XBLA platform — Xbox Live Arcade titles browsable and installable from Internet Archive; user-selectable drive (USB or HDD).
- Cache refresh endpoint (`/cache-refresh?platform=`) and Settings button to manually re-fetch all caches.
- Aurora reference docs (`docs/aurora-reference.md`) covering supported Lua APIs, path rules, and known limits.

---

## [2.0.1] — 2026-04-04

### Fixed
- `extraFiles` paths in `electron-builder` config now resolve correctly from the repository root.

### Changed
- XBLA installs respect the user-selected drive rather than always targeting Hdd1.

---

## [2.0.0] — 2026-04-03

### Added
- Complete rewrite: Go backend (`src/server/`) replacing the previous Python server.
- Electron tray app (`src/electron-app/`) for Windows with IPC-driven settings, process lifecycle management, and Internet Archive login.
- Aurora Lua script bundle (`aurora-scripts/`) with library browser, queue viewer, and install orchestration.
- Internet Archive integration — parallel range-request downloads (1–7 workers, configurable).
- HTTP and FTP transfer modes.
- GOD, XEX, raw, DLC, and ROM install types.
- Retro ROMs via EdgeEmu metadata (62 systems).
