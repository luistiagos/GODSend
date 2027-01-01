---
fecha_por: dono
movido_por: agente - 2027-01-01 - "corrigido e testado fora do motor na 2.12.178; falta publicar e confirmar em console"
---
# Bug: a Aurora lista os jogos no primeiro uso e, minutos depois, fica em "0 of 0" sem nenhum caminho de varredura

- **Detectado em:** 2026-12-28 17:15 (chamado #679 do painel, sessão `182029454962895@lid`, conta 3355)
- **Problema:** #114
- **Origem:** conversa de suporte + leitura de `readyToPlayConfiguration.ts::generateAuroraReadyToPlayFilterLua`
- **Classe:** falha funcional. Causa na seção "Análise 2027-01-01"; as hipóteses da passada 1 foram descartadas lá
- **Severidade:** P2. O cliente abre o console e não vê nenhum jogo; há contorno manual, mas ele levou cerca de 30 minutos para chegar a ele
- **Complexidade:** baixa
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

## Análise 2027-01-01 (antes de editar o código)

**Causa: a Aurora não perdeu os caminhos. O pendrive leva duas Auroras, e a segunda nunca recebeu o nosso script.**
`Aurora\` tem o hook; `apps\Aurora\` é outra instalação completa, com banco próprio e vazio. Quem a abre vê "0 of 0" e "no scan paths".
**Limite:** o cliente não mandou print do caminho que abriu às 23:17. É dedução: a única explicação testada que bate com todos os fatos abaixo.

### Linha do tempo corrigida (conversa inteira do #679, `chamado.py conversa 679`, 267 mensagens)
- `[258588]` 23:08 DashLaunch; `[258590]` volta com B para a Aurora certa; `[258596]` 23:10 "Tem vários" (a lista ainda existe).
- `[258602]` 23:12: a tela "Discover only default.xex" **não é da Aurora, é do XeXMenu** (texto em `0x1ab7c` de
  `Content/0000000000000000/C0DE9999/00080000/C0DE99990F586558`). O passo anterior ao sumiço foi o XeXMenu, não o DashLaunch.
- `[258575]`: no XeXMenu, a raiz `Usb0:` lista `apps` **antes** de `Aurora`.
- `[258624]` 23:17 a `[258695]` 23:51: vazia por 34 minutos. Depois do Add, só `\games` e "1 of 1" (`[258707]`, `[258714]`).
- `[258783]` 00:12: religado, o `launch.ini` abre `Usb:\Aurora\default.xex` e volta "DashLaunch, 1 of 6", igual às 23:08.

### Símbolos abertos
- `readyToPlayConfiguration.ts::AURORA_READY_TO_PLAY_FILTER_PATH`: um caminho só, `Aurora/User/Scripts/Content/Filters/`.
- `fixedBadAvatarPreparationService.ts::prepareFixedBadAvatarDevice`: no modo bloqueado/LT copia o manifesto inteiro (com `apps/Aurora`) e
  grava os 4 arquivos gerados; em `isRghOnly` só copia `Aurora/`.
- `scripts/build-badavatar-mobile-zip.js::buildBadAvatarMobileZip`: a mesma lista de 4 gerados, repetida.
- Hook, `configureReadyToPlay`: boot com os caminhos intactos **apaga** a `.restart`. Erro vira só `print` (`pcall`).

### Medições
- Manifesto em `publicado/2.12.166` e no atual: 189 arquivos em `apps/Aurora/` (74.896.491 bytes), nenhum `XboxCompanionReady.lua` lá.
- `default.xex` das duas: mesmo MD5 `20638912...`. `apps/Aurora/Data/Logs/debug.log` linha 16: `Game:` = `\Device\Mass0\apps\Aurora`.
- Hook executado (fengari + sql.js), cada boot repetido até a Aurora parar na tela:

| Cenário | Reinícios | Lista mostrada |
|---|---:|---|
| banco perdido às 23:17 (hipótese 1) | 1 | os dois caminhos |
| hook não acha o pendrive (hipótese 2) | 0 | os caminhos antigos continuam |
| `apps\Aurora` como é hoje, sem hook | 0 | vazia |

### Hipóteses descartadas
- **1, banco perdido com a trava presente:** a abertura das 23:07 (6 itens) já tinha apagado a trava, então o hook reiniciaria e refaria a lista.
- **2, hook falhou ou não achou o pendrive:** isso não apaga caminho já gravado.
- **"Scan Depth: 3 indica que o script rodou de novo":** se tivesse rodado, `\Content\0000000000000000` também estaria na lista. Não estava.
- **Atalho `Aurora` de `Content/C0DE9999/00007000`:** o `config.ini` dele (21 bytes) aponta para `\Aurora\default.xex`, a certa.
- Telemetria da conta 3355: `SELECT ... FROM errors WHERE account_id='3355'` devolveu 0 linhas. Não há log do pendrive.

### Decisão
Gravar o hook também em `apps/Aurora`, com marcas `.restart`/`.tuscan` **próprias**: marca dividida faz uma Aurora apagar ou herdar a da outra.
Retirar `apps/Aurora` do pacote (como o FreeStyle) também resolveria nos pendrives novos, mas não conserta os que já estão na rua e é decisão do dono.

### Tasks
1. `readyToPlayConfiguration.ts`: versão 11 (bytes novos exigem transação nova); gerador aceita a pasta da Aurora; lista única de gerados.
   Teste: `readyToPlayConfiguration.test.cjs` com duas Auroras, bancos separados e o mesmo pendrive.
2. `fixedBadAvatarPreparationService.ts` e `build-badavatar-mobile-zip.js` usam a lista única. Testes: pacote real com e sem `apps/Aurora`
   (modo RGH não pode ganhar a pasta) e `badAvatarMobileZip.test.cjs`.
3. Versão, `CHANGELOG.md`, `READY-TO-PLAY-AURORA.md` e `AGENTS.md`.

## Correção (2027-01-01, 2.12.178)

> A condição de gravar o segundo hook e o zip mudaram com a retirada da pasta; vale a seção "Retirada feita", no fim.

- `readyToPlayConfiguration.ts::generateReadyToPlayFiles`: lista única dos arquivos gerados, com o hook também em `apps/Aurora` quando essa Aurora
  vai para o pendrive. `generateAuroraReadyToPlayFilterLua(pasta)` põe as marcas `.restart`/`.tuscan` na pasta da própria Aurora. Configuração `v11`.
- `prepareFixedBadAvatarDevice` e `buildBadAvatarMobileZip` usam essa lista.
- Pacote real: bloqueado/LT copia 409 arquivos e gera 5 (os dois hooks); somente RGH copia 199 e gera 4, sem `apps/`.
- Testes novos em `readyToPlayConfiguration.test.cjs`: pacote real com hook em toda Aurora, e a segunda Aurora cadastrando sozinha sem mexer nas
  marcas da primeira. Falham sem a correção (sem o hook: 2 falhas; com marcas divididas: 1). `badAvatarMobileZip.test.cjs` confere o zip.
- Suíte do app: 766 de 766, mais `autoUpdate.test.cjs` com 27 de 28. O que falha é "rename-aside troca o .exe mesmo quando o launcher antigo
  demora", e só pelo relógio: com a CPU da máquina entre 79% e 100%, a troca levou 21,6 s e o teste espera menos de ~20 s (`ping -n 20`). Numa
  cópia do teste com `-n 50`, passou inteiro. `autoUpdateService.ts` não importa nada do que mudou aqui. `go vet`, `tsc` e typecheck do renderer: ok.

## Critérios para fechar

- [x] O pacote e o zip do celular levam uma Aurora só
- [x] Pendrive bloqueado/LT que já tem a segunda Aurora recebe o hook nela ao preparar de novo
- [x] Modo somente RGH sem mudança
- [ ] 2.12.178 publicada, e `badavatar-1.3.zip` regerado (`npm run build:badavatar:zip`) e publicado
- [x] Pendrive novo, validado nos arquivos (não há console para teste): sem `apps`, caminhos cadastrados e jogos ao alcance
- [x] Pendrive antigo preparado de novo sem formatar, validado nos arquivos: a segunda Aurora reinicia uma vez e alcança os jogos
- [ ] Depois de publicada: confirmação de um cliente (ex.: #679)

Pendrive já preparado só recebe o hook ao preparar de novo sem formatar. Até lá, o contorno é abrir `Usb0:\Aurora\default.xex` ou religar o console.

## Retirada de `apps/Aurora` do pacote: análise (2027-01-01, aprovada pelo dono)

### Medições (manifesto `badavatar-1.3`, comparação por SHA-256)
- 189 dos 438 arquivos (43,2%), 74.896.491 de 661.749.259 bytes (11,3%). 169 idênticos aos de `Aurora/`, nenhum com conteúdo diferente.
- Só nela: 18 arquivos, todos capturas de tela de 2022 do console doador (33.917.495 bytes), e 2 logs que o preparo já não gravava.
- Ninguém a abre sozinho: `launch.ini` e o atalho `C0DE9999/00007000/Aurora` apontam para `\Aurora\default.xex`. No código, só a correção acima a cita.
- `git ls-files src/electron-app/assets/badavatar-1.3` devolve 0: o pacote não está no git. Apagar não teria volta, então a pasta é movida.

### Símbolos abertos
- `transactionJournal.ts::verifyTransactionJournalAgainstPlan` recusa plano com outra quantidade de arquivos, mas só é chamado com `planHash` igual.
- `simulatedTransactionalWriter.ts` (abertura do diário): com `planHash` diferente, adota, conclui ou recomeça o diário. Plano que varia conforme
  o pendrive não falha, e o escopo da transação não precisa mudar.

### O que muda
- Sem a pasta no pacote, `generateReadyToPlayFiles` deixaria de consertar os pendrives que já a têm. A condição passa a ser "o **pendrive** tem
  `apps/Aurora/default.xex`", só no modo bloqueado/LT.
- Pendrives em uso não são limpos: a pasta pode ter capas e configurações do cliente (mesma regra do FreeStyle).

### Tasks
4. Mover `apps/` para fora do repositório e regerar manifesto e índice. Teste: o pacote tem uma Aurora só; só os 189 saem, nenhum outro muda.
5. Condição pelo pendrive. Teste: com e sem a pasta no pendrive, e modo somente RGH.
6. Zip do celular sem a pasta.

### Retirada feita (2027-01-01, na mesma 2.12.178)
- `apps/` movida, inteira (189 arquivos, 74.896.491 bytes), para `C:\projects\Downloader-XBOX360-retirados\badavatar-1.3\apps`. Para desfazer:
  devolver a pasta e rodar `generateManifest`, atualizando `bundleSha256` em `badavatar-package.json`.
- Pacote: 438 -> 249 arquivos, 661.749.259 -> 586.852.768 bytes, bundle `6eb57ecb`. Comparado ao manifesto anterior: saíram 189, entraram 0, mudaram 0.
- `fixedBadAvatarPreparationService.ts::deviceHasSecondAurora` decide se o hook vai também para `apps/Aurora`.
- Estado alheio excluído do preparo: 29 -> 27 arquivos (os 2 a menos eram logs da pasta retirada).
- Testes: suíte do app 767 de 767. `autoUpdate.test.cjs`: 27 de 28 rodando os sensíveis a carga em separado; o que falta é o mesmo "rename-aside".

## Validação nos arquivos (2027-01-01; não há Xbox 360 disponível para teste)

### O que a Aurora real faz
- `Aurora/default.xex` aberta (chave devkit, compressão basic): scripts em `Game:\User\Scripts\Content\Filters\` e bancos em `Game:\Data\Databases\`
  (`content.db`, com `settings.db` anexado como `Config`). Cada Aurora usa os da própria pasta.
- Esquema real, montado pelo código em `0x823d7520`: `Config.ScanPaths (Id INTEGER PRIMARY KEY AUTOINCREMENT, Path, DeviceId, Depth, ScriptData,
  OptionsFlag, UNIQUE (DeviceId, Path))`. Tem as colunas que o hook usa.
- `debug.log` da segunda Aurora, gravado num console em 2025: `Game:` montado em `\Device\Mass0\apps\Aurora`, com o serial de `Usb0:` prefixado por `_`.
- Os 9 XEX do pacote, os 7 em LZX descomprimidos: nenhum cita a pasta `apps` do pendrive.

### Preparo real sobre pastas, e boot lendo os scripts gravados
Falsos só a enumeração USB, a checagem de saúde do volume, a telemetria e as APIs da Aurora (Lua em fengari, banco em sql.js com o esquema acima).
- **Novo (bloqueado/LT):** 226 arquivos, sem `apps`, uma Aurora; 1º boot cadastra 2 caminhos e reinicia, 2º não reinicia; 7 itens ao alcance da varredura.
- **Antigo (preparado pela 2.12.177, mesmo pacote da 2.12.171 publicada):** antes, segunda Aurora sem hook e sem caminhos (o "0 of 0" do relato).
  Preparado pela 2.12.178 sem formatar: 4 arquivos gravados, nada sumiu, mudou só o hook; bancos, capa, fundo e jogo do cliente intactos. A segunda
  Aurora cadastra 2 caminhos, reinicia uma vez e alcança os jogos; a principal não reinicia de novo.
- **Antigo sem `apps`** (pasta apagada à mão): o preparo seguinte conclui e não a recria.
- **Somente RGH:** nada do que havia mudou, e `apps/Aurora` não é tocada.
- **Zip do celular:** os 226 arquivos são idênticos aos do pendrive novo.

### O que isto não prova
Tempo de boot, desenho da tela e o desbloqueio no aparelho. O preparo foi em pasta NTFS, não num pendrive FAT32; a gravação não mudou nesta versão.
