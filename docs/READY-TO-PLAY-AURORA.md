# Fluxo BadAvatar USB pronto para conectar e jogar

## Objetivo

O pendrive preparado pelo Xbox 360 Companion deve chegar ao cliente com três etapas já resolvidas:

1. o BadAvatar ativa o ambiente necessário sem gravar a NAND;
2. o DashLaunch em memória abre `Usb:\Aurora\default.xex` depois que o usuário entra no perfil;
3. o Aurora cadastra e lê automaticamente os jogos gravados pelo Companion em `\games` e `\Content\0000000000000000`.

O usuário não deve precisar localizar `default.xex`, cadastrar caminhos em **Content > Scan Paths** nem iniciar uma varredura manual.

## Sintomas que motivaram a correção

- o exploit terminava, mas o Aurora não abria automaticamente;
- ao abrir `Aurora\default.xex` manualmente, os jogos copiados pelo Companion não apareciam;
- executar novamente a preparação podia informar sucesso sem restaurar um `launch.ini` ou arquivo de configuração apagado.

## Causas encontradas

### Inicialização

O pacote precisava de um `launch.ini` canônico na raiz do dispositivo, com o destino `Usb:\Aurora\default.xex`. A preparação agora sempre gera esse arquivo tanto no modo BadAvatar/LT quanto no modo somente RGH.

O arquivo também define `Dumpfile = Usb:\crashlog.txt` na seção `[Paths]`. O DashLaunch intercepta exceções não tratadas por padrão (`exchandler`, que vale `TRUE` quando ausente) e, sem `Dumpfile`, despeja o texto apenas pela UART — o usuário fica sem nenhum vestígio para reportar. Duas ressalvas do próprio DashLaunch: com mais de um dispositivo USB o arquivo pode cair no primeiro enumerado, e o caminho só é resolvido no boot — no BadAvatar o pendrive já está presente ao ligar.

Isso foi acrescentado a partir de um relato do banner **Fatal Crash Intercepted!** no console. A autoria do texto não está confirmada — tanto o `exchandler` do DashLaunch quanto o manipulador de crash do próprio Aurora poderiam emiti-lo. Ver [`docs/bugs/concluido/2026-09-05-fatal-crash-intercepted-pendrive-preparado/2026-09-05-fatal-crash-intercepted-pendrive-preparado.md`](bugs/concluido/2026-09-05-fatal-crash-intercepted-pendrive-preparado/2026-09-05-fatal-crash-intercepted-pendrive-preparado.md).

### Coleta dos vestígios quando o pendrive volta ao PC

Gravar o `Dumpfile` resolveu metade do problema: o vestígio passou a existir, mas continuava dependendo de
pedir ao usuário que o localizasse e o enviasse, e nenhuma reprodução chegou assim. Desde a 2.12.96 a própria
preparação lê o dispositivo — `collectConsoleCrashArtifacts`, em
`infrastructure/consoleCrashArtifacts.ts` — e recolhe `crashlog.txt` da raiz e o conteúdo de
`Aurora\Data\Logs`. O resultado vai para o log da sessão e, com o reporte de erros ligado, para a telemetria.

A leitura acontece **antes da formatação**, e essa posição é obrigatória: quem marca **Formatar antes**
apagaria o dump antes de ele ser lido. Por isso o manifesto do pacote é carregado antes do passo de formatação —
é ele que distingue um dump do console do usuário de uma das nove cópias que vieram no pacote. Uma cópia ainda
idêntica em tamanho e SHA-256 é contada à parte e não é reportada; um arquivo do pacote que o console alterou —
o `debug.log`, que recebe as linhas do hook a cada boot — deixa de conferir e é recolhido, que é justamente o
artefato citado no item 7 da validação física. O dispositivo é apenas lido; nada é alterado ou apagado.

Como o conteúdo lido sai da máquina pela telemetria, e como a leitura acontece antes da recusa de sistemas de
arquivos que não sejam FAT32, duas portas limitam o que pode ser lido. Nada é lido sem o marcador
`.xbox-downloader\ready-to-play-v<N>.marker` — qualquer versão dele serve, porque quem tem um dump para
entregar preparou o pendrive numa versão anterior e só depois atualizou o aplicativo; e cada pasta do caminho é
conferida antes de ser aberta, de modo que uma junction apontando para fora do dispositivo é recusada em vez de
seguida até o disco local.

### Biblioteca vazia

Copiar jogos para o dispositivo não cria por si só as entradas em `ScanPaths` no banco do Aurora. Os dois formatos usados pelo Companion precisam ser cadastrados com o identificador físico do dispositivo:

| Caminho no Aurora | Profundidade | Conteúdo esperado |
|---|---:|---|
| `\games` | 3 | jogos extraídos/XEX (profundidade 1), multidisco aninhado (2) e XBLA/GOD sob `\games` como o `Street Fighter II' HF` do pacote (3), evitando recursão profunda em pastas sem `default.xex` |
| `\Content\0000000000000000` | 2 | jogos GOD (`<TitleID>\00007000\<MediaID>`) e XBLA/conteúdo (`<TitleID>\000D0000\<arquivo>`), sem entrar nas subpastas `<MediaID>.data\` de nível 3 |

### Hook de boot incorreto

A primeira implementação gerava `Aurora\User\Scripts\Main.lua`, mas os logs do pacote não demonstram que esse arquivo seja executado no boot. Os mesmos logs demonstram a carga automática dos arquivos em `Aurora\User\Scripts\Content\Filters`. Por isso, a automação final usa um arquivo isolado nesse diretório e preserva o `Main.lua` original do pacote.

### Seleção ambígua do dispositivo

Procurar apenas o primeiro drive com `Aurora\default.xex` poderia selecionar um HD interno ou outro USB. O hook agora exige o marcador exclusivo do Companion (aceitando tanto `.xbox-downloader\ready-to-play-v11.marker` quanto a cópia visível `Aurora\User\ready-to-play-v11.marker`) e correlaciona o serial do mount `Game:` com o serial do dispositivo físico. Caso um extrator de celular ou gerenciador de arquivos tenha omitido a pasta oculta `.xbox-downloader\` (e mesmo que ambos os marcadores faltem), o hook usa como fallback seguro o próprio `Aurora\User\Scripts\Content\Filters\XboxCompanionReady.lua` (que só existe em pendrives preparados pelo Companion), priorizando o drive cujo serial bate com `Game:` ou aceitando um único candidato. Com mais de um candidato ambíguo — ou em uma Aurora alheia sem marcador nem hook — não altera o banco.

### Transação concluída sem reparo

O escritor transacional reutilizava imediatamente um diário em estado `completed`. Assim, um arquivo removido depois da primeira preparação não era recriado. Agora todas as entradas do plano concluído são verificadas por tamanho e SHA-256. Se qualquer uma não conferir, somente os três arquivos de diário daquela transação são reinicializados e o plano é executado novamente, reutilizando os arquivos íntegros e reparando os ausentes ou alterados.

## Arquivos gerados no pendrive

- `launch.ini`: configura o Aurora como dashboard padrão do ambiente em memória;
- `.xbox-downloader\ready-to-play-v11.marker`: identifica inequivocamente um dispositivo preparado por esta versão;
- `Aurora\User\ready-to-play-v11.marker`: cópia visível do marcador fora de pasta iniciada por ponto (sobrevive a extratores e gerenciadores de arquivos Android que omitem `.xbox-downloader\`);
- `Aurora\User\Scripts\Content\Filters\XboxCompanionReady.lua`: configura os caminhos de conteúdo, repara `ScanAutoStart` e desativa o carregamento automático do `Nova.xex` (`PluginLoadAtBoot = '0'`) durante o boot do Aurora;
- `apps\Aurora\User\Scripts\Content\Filters\XboxCompanionReady.lua`: o mesmo hook, só no pendrive que já tem essa segunda Aurora (ver "Segunda Aurora nos pendrives antigos");
- `.xbox-downloader\transactions\...`: diários de gravação retomável e verificável.

Dois arquivos a mais podem aparecer no pendrive depois do primeiro boot, e quem os escreve é o console,
não a preparação: `Aurora\User\ready-to-play-v11.restart`, a marca de reinício, e
`Aurora\User\ready-to-play-v11.tuscan`, a marca de tentativa da varredura de Title Updates, ambas
descritas em "Sequência no console". Desde a `v10` eles moram em `Aurora\User\` (pasta que sempre
existe quando o hook roda) para que o reinício único e a proteção de TU funcionem mesmo em pendrives
extraídos pelo celular sem `.xbox-downloader\`. Eles não fazem parte do plano transacional e sua presença não
interfere na verificação nem na próxima preparação.

Para gerar o ZIP atualizado do pacote móvel (`dist/badavatar-1.3.zip`) com `launch.ini`, hook `v11`,
marcador visível e sem estado residual de outro console, execute `npm run build:badavatar:zip`.

Os arquivos originais do payload e os jogos continuam sendo gravados pelo mesmo plano transacional. O staging usa hard links no PC quando o sistema de arquivos permite e recorre à cópia normal quando necessário.

## Instalador do DashLaunch: não faz parte do pacote

Desde a 2.12.168 o pacote não leva o instalador do DashLaunch, porque ele grava na memória interna do console e pode inutilizar um Xbox bloqueado/LT. `infrastructure/bundledDashLaunch.ts::removeBundledDashLaunch` apaga as cópias que versões anteriores gravaram, no preparo bloqueado/LT e quando o pendrive é ligado ao PC. `lhelper.xex` e `launch.ini` não são o instalador: são usados pelo DashLaunch em memória, que abre a Aurora, e precisam ficar.

## FreeStyle: não faz parte do pacote

Desde a 2.12.168 o pacote também não leva o FreeStyle (`apps/FreeStyle/` e o atalho em `Content/`). Era um segundo menu, desnecessário com a Aurora. Pendrives já preparados não são limpos: a pasta pode ter dados do usuário.

## Segunda Aurora nos pendrives antigos

Até a 2.12.177 o pacote levava, além de `Aurora\`, aberta pelo `launch.ini`, outra instalação completa em `apps\Aurora\`, com banco próprio e sem o
hook. Quem chegava a ela pelo gerenciador de arquivos do XeXMenu, onde `apps` aparece antes de `Aurora`, via "0 of 0" e nenhum caminho de
varredura. Ela saiu do pacote na 2.12.178. Pendrives já preparados não são limpos, porque a pasta pode ter capas e configurações do usuário;
desde a `v11`, preparar de novo no modo bloqueado/LT grava o hook também nela (`deviceHasSecondAurora`). As marcas `.restart` e `.tuscan` ficam em
`User\` de cada Aurora, porque falam do banco daquela instalação.

## Arquivos do pacote que não são gravados

O pacote BadAvatar foi capturado de um console real e carrega o estado daquela máquina. `isForeignConsoleStatePath`, em `fixedBadAvatarPreparationService.ts`, retira 27 dos 249 arquivos do plano, entre eles:

- `Aurora/Data/Logs/**`: `debug.log`, `debug.log.last` e nove crash dumps com os respectivos `.callstack`.

A Aurora recria o que precisa no primeiro boot. Os arquivos continuam versionados em `src/electron-app/assets/` — são a evidência citada no fim deste documento —, apenas não vão para o dispositivo. O perfil corrompido em `Content/E0002FF78DFBDE7B/` **é gravado**: ele é o vetor do exploit, não estado residual.

Desde a 2.12.74, preparar novamente um pendrive antigo também retira do local ativo as cópias
que já haviam sido gravadas. A migração compara tamanho e SHA-256 com o manifesto validado
e move somente arquivos idênticos para `.xbox-downloader/quarantine/foreign-console-state-<id>/`,
preservando o caminho original dentro dessa pasta. Arquivos modificados pelo console e logs
novos permanecem no lugar; jogos, perfis e saves não são candidatos à migração. No modo
somente RGH, a migração se limita à pasta `Aurora/`.

A quarentena usa movimentos dentro do mesmo volume e uma pasta exclusiva por execução.
Se a preparação for interrompida, cada arquivo permanece no local original ou na quarentena;
executar novamente continua pelos arquivos restantes sem sobrescrever backups anteriores.
Essa verificação acontece mesmo quando o diário de cópia já está concluído. Falhas de acesso
ou de identificação do dispositivo interrompem a preparação e são informadas ao usuário.

## Sequência no console

1. O console lê o `launch.ini` da raiz e abre `Usb:\Aurora\default.xex`.
2. Durante a carga de Content Filters, o Aurora executa `XboxCompanionReady.lua`.
3. O hook encontra o marcador, identifica o serial físico correspondente ao mount `Game:` e consulta `scanpaths`.
4. Se necessário, insere os dois caminhos (ou atualiza profundidades legadas para `3` em `\games` e `2` em `\Content\0000000000000000`) sem substituir caminhos iguais pertencentes a outros dispositivos. Desde a `v8` faz o mesmo com `\Games` (`depth = 3`) em cada HD interno montado como `HddN:` (`Hdd1:`; nunca `HddX:`, `System:` ou `Flash:`) com serial não vazio, usando o serial do HD como `deviceid`: é a pasta para onde o envio pela rede (FTP) grava os jogos, e a Aurora do pendrive não a varre sem esse cadastro. O caminho é cadastrado mesmo que a pasta ainda não exista, e uma linha manual do cliente (`Hdd1\Games` em **Manage Paths**, em qualquer caixa) só tem a profundidade ajustada, sem segunda linha. Depois verifica `ScanAutoStart` em `SystemSettings`: o padrão do Aurora (`default.xex` 0.7b Rev1655, `0x823b7df8`) já é `"1"`, então o hook só grava `'1'` quando o valor estiver explicitamente em `'0'` (ex.: desmarcado por engano em **Manage Paths**). Desde a `v9`, também desativa o carregamento automático do plugin residente `Aurora\Plugins\Nova.xex` (`PluginLoadAtBoot = '0'` em `SystemSettings`; padrão `"1"` no binário em `0x823b9074`, checado em `0x822c2258` → `0x82388b50`) para evitar conflitos de memória/HUD com jogos pesados (`GTA V`, `Red Dead Redemption`), mantendo o `FtpDll.xex` (`0x8238048c`), capas, scripts Lua e o carregamento manual via **Settings > Modules > Nova** intactos. A comparação de `deviceid` usa o serial normalizado — sem o prefixo `_` e sem caixa —, porque o mesmo pendrive é enumerado como `Usb0:` com o serial físico e como `Game:` com esse serial prefixado. Comparar cru faria a linha já gravada parecer de outro aparelho, e o hook reinseriria o caminho a cada boot.
5. Quando o banco muda, o hook grava `Aurora\User\ready-to-play-v11.restart` no pendrive, confere que o arquivo ficou lá e só então reinicia o Aurora.
6. Na segunda inicialização, os caminhos já existem antes de o Content Manager carregar a biblioteca; nenhuma nova reinicialização é solicitada, e o hook **apaga** a marca de reinício.
7. Em todo boot que não reinicia pelo item 5, o hook olha a varredura de Title Updates (ver abaixo).

O item 5 é o que torna o laço impossível, e não apenas improvável. Se o cadastro se repetir no boot
seguinte — porque a linha não persistiu, porque o `deviceid` divergiu ou por qualquer causa ainda
desconhecida —, o hook encontra a marca do reinício anterior e **desiste de reiniciar**, avisando no
log para conferir **Content > Scan Paths**. O comportamento visível no pior caso passa a ser "os jogos
podem não aparecer sem um reinício manual" em vez de "o console reinicia sozinho toda vez que o
pendrive é inserido". A marca também não é gravada às cegas: se a escrita não sobreviver a uma
releitura, o hook não reinicia, porque o banco do Aurora mora no mesmo dispositivo e um cadastro que
não persiste não seria corrigido por um reinício.

### Varredura de Title Updates interrompida (2.12.121)

Toda Aurora nova nasce com `TUScanAtBoot = "1"` (`SystemSettings`, no `settings.db`): na tela de
carga ela percorre o `\Content\0000000000000000\` do HD interno, copia cada Title Update para
`Game:\Data\TitleUpdates\` no pendrive e só grava `0` quando termina. Num console cheio isso leva
horas, e desligar antes do fim faz recomeçar no boot seguinte (chamado #301). O hook roda antes
dessa etapa e decide assim:

- `TUScanAtBoot` em `0`: apaga a marca de tentativa, se houver;
- em `1` (ou sem linha, que é o padrão) e sem marca: grava `Aurora\User\ready-to-play-v11.tuscan`
  e deixa a varredura correr. Quem termina na primeira tentativa não vê diferença nenhuma;
- em `1` com a marca: a tentativa anterior não terminou. O hook grava `TUScanAtBoot = 0`
  (`INSERT OR REPLACE`), apaga a marca e reinicia uma vez pelo mesmo caminho do item 5, porque o
  valor deste boot já está na memória. Com a marca de reinício presente, só grava o `0`.

Apagar a marca de tentativa antes de reiniciar é o que impede um laço caso o `0` não persista: o boot
seguinte vira uma tentativa nova, não outro reinício. Qualquer falha de `Sql` ou de escrita imprime no
`debug.log` e deixa a varredura como está. **Procurar agora** (Configurações → Conteúdo) continua
funcionando: grava `1` e vira uma tentativa normal. `TUScanAutoStart` não é tocado. Risco não
eliminado sem console: um jogo cuja TU ficou fora da tabela da Aurora pode não aplicá-la pelo lançador
(ver o bug do chamado #301, T2).

O hook não depende de `Content.StartScan()`, pois esse método não faz parte da API documentada usada como referência. A descoberta fica a cargo do fluxo normal de inicialização do Content Manager com os caminhos já persistidos.

## Orientação para um pendrive já preparado

Para atualizar um dispositivo criado por uma versão anterior:

1. conecte o mesmo pendrive ao PC;
2. abra a ferramenta BadAvatar USB do Xbox 360 Companion atualizado;
3. selecione o dispositivo conferindo capacidade e identificação;
4. deixe **Formatar antes** desmarcado para preservar os jogos;
5. execute **Preparar** novamente e aguarde a verificação terminar;
6. ejete com segurança, conecte ao Xbox 360, execute o BadAvatar e entre no perfil.

A nova transação tem escopo de configuração `ready-to-play-v11`, portanto os arquivos de automação são instalados mesmo que uma preparação antiga esteja marcada como concluída. Nas execuções seguintes, qualquer arquivo ausente ou corrompido é reparado.

O escopo subiu de `v3` para `v4` na 2.12.92 porque os bytes do hook mudaram, e o diário transacional
que vive no pendrive recusa um plano com outro `planHash` sob o mesmo `transactionId`. O marcador
gravado passou a ser `.xbox-downloader\ready-to-play-v4.marker`; o `v3` de uma preparação anterior
continua no dispositivo sem uso e pode ser ignorado. Pelo mesmo motivo o escopo subiu para `v5` na
2.12.121 (varredura de Title Updates interrompida), para `v6` (patches `contpatch`/`xblapatch`/`licpatch`
no `launch.ini`), para `v7` (profundidades `3`/`2` e autorreparo de `ScanAutoStart`), para `v8` (`\Games` do HD interno), para `v9` (`PluginLoadAtBoot = '0'` desativando o carregamento automático do `Nova.xex`) e para `v10` (marcador visível e marcas `.restart`/`.tuscan` em `Aurora\User\` + fallback seguro por `XboxCompanionReady.lua` para pendrives sem `.xbox-downloader\`) e para `v11` (hook também na `apps\Aurora` dos pendrives antigos); os marcadores antigos
ficam sem uso do mesmo jeito.

Para remover também o estado original deixado por preparações anteriores à 2.12.68, use a
versão 2.12.74 ou posterior; a migração roda independentemente do diário.
Não restaure os arquivos da quarentena às pastas ativas ao coletar uma nova reprodução.

## Validação automatizada

A implementação possui testes para:

- conteúdo canônico do `launch.ini`;
- local e conteúdo do hook carregável pelo Aurora;
- presença e versão do marcador;
- correlação com o mount `Game:` e ausência de `Usb0:`, `Usb1:` ou outro índice fixo;
- cadastro dos dois scan paths e reinicialização somente após mudança;
- reconhecimento do serial prefixado por `_` como o mesmo dispositivo;
- o hook **executado** em Lua (fengari, 5.3) contra um console falso com SQLite (`sql.js`, `SystemSettings` num banco anexado como `Config`), boot a boot: cadastro repetido não reinicia em laço; profundidades `3`/`2` em pendrive novo e migração de profundidades legadas (`6`/`5`); `ScanAutoStart = '0'` reativado para `'1'` por `UPDATE` com reinício único protegido contra laço (sem tocar bancos virgens nem `TUScanAutoStart`); `PluginLoadAtBoot` gravado em `'0'` em bancos virgens (`INSERT OR REPLACE`) ou atualizado de `'1'` para `'0'` preservando `Id` (`UPDATE`) com reinício único protegido contra laço e degradação segura em erro de SQL; varredura de TU concluída não muda nada; interrompida apaga `TUScanAtBoot` e reinicia uma vez; `0` que não persiste não gera laço; marca de reinício presente grava `0` sem reiniciar; falhas de `Sql.Execute`, `ExecuteFetchRows` nulo e escrita sem efeito não reiniciam nem disparam erro;
- ausência da chamada não documentada `Content.StartScan()`;
- restauração de arquivo removido após uma transação concluída;
- retomada segura nos pontos de interrupção já cobertos pelo escritor transacional;
- coleta dos registros de falha do console, exclusão das cópias do pacote ainda idênticas ao manifesto, recolhimento do arquivo do pacote que o console alterou, corte pelo fim no `debug.log` e pelo começo nos dumps, tetos de tamanho e quantidade, recusa de dispositivo sem marcador e recusa de pasta redirecionada por junction;
- migração de uma preparação antiga mesmo com o novo diário já concluído, preservando jogos;
- preservação de logs e bancos alterados, inclusive quando mantêm o tamanho original;
- retomada da migração após interrupção, quarentenas anteriores e recusa de caminhos com links;
- sintaxe Lua 5.1 do arquivo gerado (`luaparse` em modo 5.1, que recusa `//`, operadores de bit e `goto`, aceitos pelo fengari 5.3); só a sintaxe: função de biblioteca que não existe na 5.1 (`table.unpack`, `utf8.*`, `string.pack`) não é pega por esse teste nem pelo fengari;
- compilação TypeScript, renderer e backend Go.

## Validação física obrigatória antes da publicação

O teste automatizado não substitui o ensaio em um Xbox 360 compatível. Em hardware de laboratório:

1. use FAT32 e firmware/kernel compatíveis com o pacote BadAvatar;
2. grave ao menos um jogo XEX em `\games` e um GOD em `\Content\0000000000000000`;
3. confirme que o login no perfil abre o Aurora sem seleção manual de XEX;
4. aceite a reinicialização única do Aurora no primeiro boot preparado;
5. confirme os dois caminhos do pendrive em **Content > Scan Paths** (e `Hdd1\Games`, se o console tiver HD interno) e a presença dos jogos;
6. reinicie novamente e confirme que não ocorre loop de reinicialização; confirme também que
   `Aurora\User\ready-to-play-v11.restart` **desapareceu** do pendrive — a marca sobreviver a um
   boot em que os caminhos já existiam significa que o hook não chegou ao trecho que a apaga;
7. consulte `Aurora\Data\Logs\debug.log` e procure por `Load Success: XboxCompanionReady.lua` e por uma das mensagens `Xbox 360 Companion:`; `caminhos configurados; reiniciando Aurora.` deve aparecer **uma vez** por preparação, e `caminhos recadastrados sem reiniciar` só deve aparecer se o cadastro não estiver persistindo — nesse caso o laço foi contido, mas a causa continua de pé e o `debug.log` é o artefato a reportar;
   Num console com Title Updates no HD interno, desligue durante *"Escaneando ...\000B0000\..."* no
   primeiro boot sem reinício; no boot seguinte o `debug.log` deve trazer `varredura de Title Updates
   anterior interrompida; TUScanAtBoot apagado; reiniciando Aurora.` uma vez, e a lista de jogos deve abrir
   em seguida; confirme que um jogo com TU no HD interno continua aplicando a TU;
8. teste com outro USB ou Aurora interno conectado para confirmar que nenhum scan path alheio é alterado;
9. apague apenas `launch.ini`, execute a preparação sem formatar e confirme que ele é restaurado sem remover os jogos.
10. em um pendrive de laboratório preparado antes da 2.12.68, atualize sem formatar e confirme
    que os arquivos ainda idênticos ao pacote foram movidos para a quarentena, enquanto os
    logs novos e os bancos modificados continuam no lugar.
11. depois de um boot no console, reconecte o pendrive ao PC e execute a preparação de novo:
    o log da sessão deve trazer a linha `APP_BADAVATAR_CRASH` nomeando o `debug.log` recolhido
    (e o `crashlog.txt`, se a falha tiver ocorrido), e **nenhum** dos nove dumps do pacote.
    Repita com **Formatar antes** marcado e confirme que a linha aparece mesmo assim — ela é
    escrita antes de o dispositivo ser apagado.

O fluxo só deve ser anunciado como validado em hardware depois que esses itens forem registrados. A implementação não grava NAND e não elimina as exigências próprias do exploit, da atualização de avatar e da compatibilidade do console.

## Evidências técnicas consultadas

- `src/electron-app/assets/badavatar-1.1/Aurora/Data/Logs/debug.log`: comprova a montagem física `Usb0:`, o mount de execução `Game:` com o mesmo serial prefixado por `_`, a carga automática de **User Filters** e a inicialização posterior do Content Manager;
- [XboxUnity/AuroraScripts — referência da API](https://github.com/XboxUnity/AuroraScripts): documenta `Aurora.Restart()`, `FileSystem.GetDrives(false)`, `FileSystem.FileExists()`, `Sql.Execute()` e `Sql.ExecuteFetchRows()`;
- [XboxUnity/AuroraScripts — FixClonedDrive](https://github.com/XboxUnity/AuroraScripts/blob/master/UtilityScripts/FixClonedDrive/Main.lua): implementação oficial/comunitária que lê `Id`, `Path` e `DeviceId` de `scanpaths`, usa o serial retornado por `FileSystem.GetDrives(false)` e reinicia o Aurora depois de alterar o banco;
- [XboxUnity/AuroraScripts — filtros](https://github.com/XboxUnity/AuroraScripts/tree/master/Filters): estrutura de scripts de filtro carregada pelo Aurora.
