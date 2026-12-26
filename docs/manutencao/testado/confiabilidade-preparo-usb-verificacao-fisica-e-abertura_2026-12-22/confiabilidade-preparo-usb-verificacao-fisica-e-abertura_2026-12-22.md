---
fecha_por: dono
movido_por: agente - 2026-12-24 - "Movido do backlog a pedido do dono: 3 blocos (A+B+C) implementados e validados localmente na v2.12.167 (Go, builds x64/ia32, test:safety e Electron E2E verdes); aguarda commit e publicacao"
---
# Confiabilidade do preparo USB, verificação física nativa, `Testar Capacidade` real e abertura limpa

- **Estado:** implementado e validado localmente na **`v2.12.167`** (todos os 3 blocos A + B + C concluídos; Go `go test -count=1 ./...` 100% verde, builds `windows/amd64` + `windows/386` verificados com `--verify-windows-usb`, Electron `test:safety` verde, `test:electron-security`, `home-initial-flow-smoke.cjs` e `badavatar-prepare-e2e.cjs` verdes). Aguarda commit/publicação (`build-and-upload.ps1`) e validação em campo.
- **Origem:** investigação do **chamado `#635`** (sessão `72511949672494@lid`, conta `3684`, `Xbox 360 Companion 2.12.165` via `xboxcompanion32.exe`, mensagens `Wpp_proccess` `[250598]`–`[250979]`).
- **Bugs relacionados e achados vinculados:**
  - **Bug do perfil `ABadAvatar` ausente após preparo (bloqueado):** [`badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20`](../../../bugs/bloqueado/badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20/badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20.md) — no chamado `#635`, mesmo já rodando a `v2.12.165` (que contém as correções de flush e ejeção Win32 PnP da `2.12.162`), o preparo terminou `615/615` em 16 min (`~0,8 MB/s`) com `"Pronto!"` + `"Pendrive ejetado com segurança!"`, mas tanto o Xbox 360 (`[250880]`) quanto o PC (`[250889]`, `[250916]`, `[250917]`) mostraram o pendrive vazio (`14,3 GB livre(s) de 14,3 GB`, apenas um arquivo `name`) e **zero** erro foi enviado à telemetria.
  - **Bug real confirmado no código durante a revisão (`fakeDriveProbeService.ts`):** a ferramenta **`Testar Capacidade`** grava apenas 6 arquivos de 2 MB no modo rápido (`14 MB` no total) ou 13 no completo (`28 MB`), sem jamais escrever nos offsets anunciados, e relê usando `fs.readFileSync` (Page Cache em RAM do Windows) — aprovando pendrives falsificados como *"capacidade real confirmada"*.
  - **Bug relacionado de tela branca na abertura (no ar):** [`electron-renderer-tela-branca-travada-na-abertura_2026-12-14T23-29`](../../../bugs/no-ar/electron-renderer-tela-branca-travada-na-abertura_2026-12-14T23-29/electron-renderer-tela-branca-travada-na-abertura_2026-12-14T23-29.md) — no chamado `#635` (`[250655]`, `[250661]`), a janela abriu maximizada em branco com o título `"companion-electron"` antes de carregar (~45 s).
  - **Telemetria `#17675`** (`2026-12-22T02:32:20`, `ElectronApp v2.12.158`): `ENOENT: no such file or directory, rename 'D:\.xbox-downloader\transactions\...next.json' -> '...json'`, sintoma direto do bombardeio de ~1.233 reescritas + `fsync` + `rename` do diário transacional no FAT32 durante o preparo.

---

## Contexto e problema atual (como está no código na `v2.12.166`)

1. **`Testar Capacidade` não detecta pendrive falsificado (`src/electron-app/services/fakeDriveProbeService.ts:157-298`):**
   - Calcula `targetOffsets` (`2%`–`95%`), mas apenas escreve o valor numérico no cabeçalho texto de arquivos sequenciais de `2 MB` (`14 MB` no total) e relê com `fs.readFileSync` (Page Cache em RAM).
   - `getDriveCapacityStats()` ainda spawna `powershell.exe` síncrono (`spawnSync`) para consultar `Get-Volume`.
2. **Verificação física pós-preparo pode cair silenciosamente na RAM e não cobre tudo (`src/electron-app/infrastructure/physicalFlashVerifier.ts:476-515`, `src/electron-app/services/fixedBadAvatarPreparationService.ts:750-771`):**
   - Ainda depende de `powershell.exe` + `Reflection.Emit` (`DefinePInvokeMethod`, timeout fixo `45_000 ms`), diferente da enumeração (`2.12.158`) e da ejeção (`2.12.162`), que já usam Win32 nativo no backend Go.
   - Se o PowerShell falhar ou estourar 45 s (antivírus/AMSI/pendrive lento), cai silenciosamente em `verifyBufferedFallback` (`bypassedCache: false`), sem `FlushFileBuffers`, sem limpeza `+H/+S/+R`, sem telemetria e sem aviso na UI.
   - `selectCriticalBootFiles()` não cobre arquivos de raiz (`UsbdSecPatch.xex`, `lhelper.xex`), o hook (`Aurora/User/Scripts/Content/Filters/XboxCompanionReady.lua`) nem os marcadores (`Aurora/User/ready-to-play-v10.marker`, `.xbox-downloader/ready-to-play-v10.marker`), e não valida `preparo.json` nem o espaço ocupado resultante do volume após o flush.
3. **Diário transacional estressa o pendrive FAT32 (`src/electron-app/infrastructure/simulatedTransactionalWriter.ts:388-510`, `src/electron-app/infrastructure/transactionJournal.ts:266-296`):**
   - Para 615 arquivos (`badavatar-1.3`), chama `persistJournal()` duas vezes por arquivo (~1.233 vezes): cada escrita grava ~95 KB em `.next.json`, chama `handle.sync()`, apaga `.previous.json` e faz 2 `rename` no próprio pendrive (~115 MB extras de JSON + milhares de mutações FAT32).
   - Contribui diretamente para preparos de ~16 minutos em pendrives USB 2.0 baratos e falhas transitórias de `rename` (telemetria `#17675`).
4. **Janela abre branca e com título `"companion-electron"` (`src/electron-app/app/window.ts:380-418`):**
   - `createMainWindow()` chama `mainWindow.maximize(); mainWindow.show();` imediatamente antes de `loadFile()` e sem `title` nem `backgroundColor` escuro (`#1f1f23` em `renderer/index.css:8`), fechando o splash do launcher portátil cedo demais e expondo tela branca em PCs lentos.
5. **Launcher 64-bit em Windows 32-bit e falta de diagnóstico sob demanda (`src/electron-app/build/portable.nsi`, `src/electron-app/renderer/components/BadAvatarUsbPage.tsx`):**
   - Em `portable.nsi`, `!insertmacro check64BitAndSetRegView` (de `common.nsh`) exibe `$(x64WinRequired)` em inglês sem gravar em `launcher-failures.log`.
   - Em casos sem exceção como o `#635`, o suporte fica sem logs do preparo/verificação/ejeção, e o usuário não tem atalho rápido para conferir a pasta do pendrive antes de ejetar nem aviso quando a gravação foi anormalmente lenta (`< 1,5 MB/s`).

---

## Pontos críticos verificados na revisão (invariantes a preservar)

1. **Testes em `%TEMP%` no drive `C:` (`tests/unit/physicalFlashVerifier.test.cjs`):** o verificador Go deve aceitar qualquer diretório explícito para leitura/limpeza de atributos, mas **nunca** abrir handle bruto de volume `\\.\X:` quando `X:` for `SystemDrive` (mesma regra de `physicalFlashVerifier.ts:447-450`). O CLI one-shot precisa respeitar `isNativeUsbCliEnabled()` para manter os testes Node do fallback PowerShell isolados.
2. **Alinhamento real para `FILE_FLAG_NO_BUFFERING` em Go (`amd64` e `386`):** alocar um buffer de 64 KiB explicitamente alinhado em fronteira de 4 KiB (`allocSectorAlignedBuffer`, seguro para o GC e `go vet`, em vez de slice desalinhado), suportando arquivos de 0 bytes e tamanhos não múltiplos de setor (ex.: `launch.ini`) sem emitir leitura extra em offset desalinhado no EOF.
3. **Preservação dos dados do usuário no `Testar Capacidade`:** operar exclusivamente dentro de `.xbox-downloader/capacity-probe/` respeitando `freeBytes - 64 MiB` de margem, com limpeza garantida no `finally`, no cancelamento e no início de `prepareFixedBadAvatarDevice` (antes de `assessWriteCapacity`).
4. **Crash-recovery em `simulatedTransactionalWriter.test.cjs`:** manter retomada nos 6 pontos de injeção de falha (`after-journal-created`, `after-entry-staged`, `after-backup-created`, `after-target-promoted`, `after-entry-committed`, `after-completed`) e `validations >= 8` em planos de 2 arquivos. Persistência imediata continua obrigatória em `backup-created`, transições de estado (`planned → staging → committing → completed`) e no `catch`.
5. **Splash + fallback de `show()` em `window.ts`:** usar `#1f1f23` e revelar no `ready-to-show` com timer de fallback de `4_000 ms` (cancelado em `ready-to-show`/`closed`) para não impedir a abertura nem o diálogo de travamento de `watchRendererHealth` em PCs travados.
6. **Ordem de checagem 32-bit em `portable.nsi`:** `checkArchitecture` deve rodar **antes** de `!insertmacro check64BitAndSetRegView` quando `!ifdef APP_64` e `!ifndef APP_32`, mantendo intacto o hash do template upstream checado por `scripts/portable-launcher-hook.js`.

---

## Plano detalhado (3 blocos independentes)

### Bloco A — Núcleo de confiabilidade física USB (Go + Electron)

#### A1. Verificação física nativa no backend Go + zero fallback silencioso
- **Go Backend:**
  - Criar `src/server/infrastructure/usb/verify.go`, `verify_windows.go`, `verify_other.go`, `verify_test.go`, `verify_windows_test.go`:
    - `VerifyWindowsUSBFiles(req VerifyRequest) VerifyResult`: limpa atributos DOS `ReadOnly|Hidden|System` (com contenção estrita em `rootPath`, sem seguir symlinks/reparse points e nunca na raiz do drive de sistema), chama `FlushFileBuffers` nos arquivos críticos e no volume `\\.\X:` (quando ≠ drive de sistema) ou diretórios via `FILE_FLAG_BACKUP_SEMANTICS` (sem admin), relê cada arquivo com `CreateFileW(FILE_FLAG_NO_BUFFERING)` + buffer alinhado de 4 KiB (64 KiB) calculando SHA-256, e devolve `volumeTotalBytes` e `volumeFreeBytes` (`GetDiskFreeSpaceExW`), além de `bypassedCache`, `volumeFlushed` e `clearedAttributeCount`.
  - Registrar rota `POST /tools/windows-usb-verify` em `src/server/interfaces/http/handlers_tools.go` e `src/server/interfaces/http/router.go`.
  - Adicionar subcomando one-shot `--verify-windows-usb --spec=<arquivo.json>` em `src/server/main.go` (saindo antes de `SetupPaths`/`.godsend.lock`) e testes em `src/server/main_test.go` e `src/server/interfaces/http/handlers_tools_usb_test.go`.
- **Electron:**
  - `src/electron-app/infrastructure/physicalFlashVerifier.ts`:
    - Cadeia no Windows: **Go HTTP (`POST /tools/windows-usb-verify`) → Go CLI (`--verify-windows-usb`, sob `isNativeUsbCliEnabled()`) → PowerShell `verify.ps1` → `verifyBufferedFallback`**.
    - Expandir `selectCriticalBootFiles()` para incluir também `usbdsecpatch.xex`, `lhelper.xex`, `aurora/user/scripts/content/filters/xboxcompanionready.lua` e `aurora/user/ready-to-play-v*.marker` / `.xbox-downloader/ready-to-play-v*.marker`.
  - `src/electron-app/services/fixedBadAvatarPreparationService.ts`:
    - Limpar sobras de `.xbox-downloader/capacity-probe/` antes de `assessWriteCapacity()`.
    - Medir `durationMs` e `averageWriteBytesPerSec` do preparo.
    - Após `writePreparationReceipt` + `flushWindowsUsbVolume`, conferir o espaço ocupado no volume via `statfs` (`assertPostFlushVolumeNotEmpty`): se `formatDrive === true`, `writtenFiles > 0` e o volume continuar com `< 50%` de `plan.totalBytes` ocupado pós-flush, falhar o preparo com mensagem traduzida em português leigo (`preparo.json` permanece diagnóstico best-effort para nunca derrubar preparo já concluído).
    - Quando `bypassedCache === false` ou `volumeFlushed !== true`, reportar à telemetria (`badavatar-verify-fallback`, sem PII) e retornar `verificationWarning` em `FixedPreparationResult`.

#### A2. Reescrita real do `Testar Capacidade` (`fakeDriveProbeService.ts` + `FakeDriveProbeModal.tsx`)
- `src/electron-app/services/fakeDriveProbeService.ts`:
  - Trocar `getDriveCapacityStats()` (`spawnSync(powershell)`) por `fs.promises.statfs(normalizedRoot)` com reserva de margem de `64 MiB`.
  - **Modo Rápido (`fastMode = true`, "Verificação Essencial"):** grava blocos reais de **64 MiB** (cabeçalho determinístico + padrão pseudo-aleatório + `fsync`) até `min(2 GiB, freeBytes - 64 MiB)`.
  - **Modo Completo (`fastMode = false`, "Verificação Completa"):** preenche todo o espaço livre menos `64 MiB` em blocos de **256 MiB** (último bloco múltiplo de 64 KiB, sempre `< 4 GB` do FAT32).
  - **Detecção sem cache:** a cada bloco gravado, valida o Bloco 0 sentinela via leitura `FILE_FLAG_NO_BUFFERING` (reusando o verificador nativo de A1) para abortar imediatamente em *wrap-around*; ao fim da escrita, relê todos os blocos gravados sem cache validando SHA-256 e detecção de leitura zerada.
  - **Métricas e veredito honesto:** calcula `writeSpeedMBps`, `readSpeedMBps`, `testedSizeBytes`, `coverageMode` (`"partial"` vs. `"full"`). No modo parcial (`testedSizeBytes < freeBytes - 128 MiB`), nunca afirma *"capacidade total confirmada"* — informa exatamente quantos GB foram testados (suficiente para o BadAvatar) e recomenda a Verificação Completa para confirmar o disco inteiro. Alerta se a escrita ficar `< 1,5 MB/s`.
  - Limpeza garantida no `finally` e no cancelamento (`AbortSignal`).
- `src/electron-app/renderer/components/FakeDriveProbeModal.tsx`:
  - Atualizar descrições dos dois modos, exibir velocidade (MB/s), progresso em GB reais gravados/verificados e diferenciar visualmente aprovação parcial vs. completa.

---

### Bloco B — Redução de I/O de metadados FAT32 no preparo

#### B1. Batching seguro do diário transacional + retry em `rename` transitório
- `src/electron-app/infrastructure/simulatedTransactionalWriter.ts`:
  - Persistir imediatamente em: criação inicial, transições de fase (`planned → staging → committing → completed`), **`backup-created`** (obrigatório antes de promover o arquivo) e `catch` (best-effort antes de relançar erro).
  - Para transições rotineiras por arquivo (`pending → staged`, `staged → committed`), agrupar `persistJournal()` a cada **25 arquivos** ou **15.000 ms** (o que ocorrer primeiro), com flush obrigatório ao fim de cada fase — caindo de ~1.233 para ~30 escritas de diário no pendrive.
  - Manter `revalidateTarget()` inalterado nos mesmos pontos.
- `src/electron-app/infrastructure/transactionJournal.ts`:
  - Em `writeTransactionJournal`, adicionar retry curto (até 3× com backoff de 100 ms) para `ENOENT`/`EPERM`/`EBUSY` transitórios no `rename` (mitigando travas de antivírus/indexador em `.next.json`, como a telemetria `#17675`).

---

### Bloco C — Abertura limpa, launcher 32-bit e suporte pós-preparo

#### C1. Eliminar tela branca e título `"companion-electron"` na abertura
- `src/electron-app/app/window.ts`:
  - Definir `title: "Xbox 360 Companion"` e `backgroundColor: "#1f1f23"` no `BrowserWindow`.
  - Revelar (`maximize()` + `show()`) em `ready-to-show` com timer de fallback de `4_000 ms` (cancelado em `ready-to-show`/`closed`).
- `src/electron-app/index.html`:
  - Placeholder escuro mínimo (`#1f1f23`, *"Iniciando o Xbox 360 Companion…"*) dentro de `<div id="root">` usando apenas CSS inline compatível com a CSP atual (`style-src 'self' 'unsafe-inline'`, sem `<script>` inline).

#### C2. Mensagem em português no launcher 64-bit em Windows 32-bit
- `src/electron-app/build/portable.nsi`:
  - Adicionar `checkArchitecture` antes de `!insertmacro check64BitAndSetRegView` (quando `!ifdef APP_64` e `!ifndef APP_32`): se não for 64 bits (ou `XBOX360COMPANION_LAUNCHER_FORCE_32BIT=1` para teste), grava `arquitetura-incompativel` em `launcher-failures.log` e mostra mensagem em português indicando baixar `xboxcompanion32.exe`.
- `src/electron-app/services/portableLauncherReport.ts`:
  - Documentar o motivo `arquitetura-incompativel`.

#### C3. Tela pós-preparo + "Abrir pasta do pendrive" + "Enviar diagnóstico ao suporte"
- `src/electron-app/ipc/badAvatarHandlers.ts`, `src/electron-app/preload.ts`, `src/electron-app/renderer/global.d.ts`:
  - Novo canal IPC `tools:send-support-diagnostics` (cooldown de 30 s, usando `reportErrorWithResult` com `allowGetFallback: false` e `skipSessionDedup: true`, enviando tail do log + resumo sem PII do último preparo/ejeção).
- `src/electron-app/renderer/components/BadAvatarUsbPage.tsx`:
  - No cartão `"Pendrive pronto"`: resumo de arquivos conferidos; aviso amigável se `verificationWarning` ou escrita muito lenta (`< 1,5 MB/s` ou `> 8 min`); botão **"Abrir pasta do pendrive"** antes de ejetar (reusando `tools:open-folder`); e botão discreto **"Enviar diagnóstico ao suporte"**.
- `doc-sync`: atualizar `AGENTS.md`, `docs/api-reference.md` e `## [Unreleased]` no `CHANGELOG.md`.

---

## Plano de verificação e testes

1. **Go (`src/server`):**
   - `go test -count=1 ./...` (incluindo `verify_test.go`, `verify_windows_test.go`, `handlers_tools_usb_test.go`, `main_test.go`).
   - Compilação `npm run build:server:win:x64` e `npm run build:server:win:ia32` (paridade ABI 32/64 bits).
2. **Electron unitário (`src/electron-app`):**
   - Novos casos em `physicalFlashVerifier.test.cjs`, `fakeDriveProbeService.test.cjs`, `simulatedTransactionalWriter.test.cjs`, `transactionJournal.test.cjs`, `windowTray.test.cjs`/`rendererHealth.test.cjs`, `portableLauncher.test.cjs` e `badAvatarHandlers.test.cjs`.
   - Suíte completa: `npm run test:safety --prefix src/electron-app`.
3. **Smoke Electron real:**
   - `npm run test:electron-security --prefix src/electron-app` (garantir CSP com splash inline em `index.html` e abertura sem erro).

---

## Decisões tomadas na implementação

1. **Escopo entregue:** os 3 blocos (`A + B + C`) foram implementados juntos na `v2.12.167`, somados às otimizações de I/O do escritor transacional e ao isolamento de varreduras em segundo plano durante o preparo.
2. **Versionamento:** versão elevada para `2.12.167` nos 4 arquivos (`package.json`, `src/electron-app/package.json`, `src/server/main.go`, `aurora-scripts/main.lua`) com registro em `## [Unreleased]` do `CHANGELOG.md`, aguardando commit e publicação.

---

## Correção de 2026-12-23: o `#635` não é perda de gravação

A segunda noite do cliente (2.12.166, `[253055]`–`[253246]`) mostra dois dispositivos: o app preparou `D:` (Generic Flash Disk),
que reteve os arquivos, e o cliente levou `E:` (SanDisk Cruzer Blade). As melhorias acima continuam válidas por si, mas **não
corrigem o `#635`**. Causa e tarefas: [`renderer-preparo-escolhe-primeiro-usb-sem-avisar-que-ha-dois_2026-12-23T11-45`](../../../bugs/testado/renderer-preparo-escolhe-primeiro-usb-sem-avisar-que-ha-dois_2026-12-23T11-45/renderer-preparo-escolhe-primeiro-usb-sem-avisar-que-ha-dois_2026-12-23T11-45.md).
