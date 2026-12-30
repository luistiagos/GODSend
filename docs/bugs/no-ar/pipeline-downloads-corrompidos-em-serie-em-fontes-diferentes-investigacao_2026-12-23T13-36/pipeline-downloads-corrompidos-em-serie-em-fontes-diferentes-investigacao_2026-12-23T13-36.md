---
movido_por: agente - 2026-12-30 - "publicado/2.12.168 contem a correcao (7d17a08d); movido com a autorizacao do dono"
versao_minima: 2.12.168
---
# Bug: downloads chegam corrompidos em série, em fontes e formatos diferentes (investigação)

- **Detectado em:** 2026-12-23 13:36 (UTC-3) (telemetria de produção)
- **Origem:** `xbox-360-companion/pipeline` (extração e conversão) e `electron-main` (preparo)
- **Errors (serviço):** 14100, 14203, 15782, 16189, 16195, 16283, 16287, 16412, 16428, 16573, 16721, 16823, 17163, 17367, 17371, 17379, 17545, 17561, 17567, 17573, 17610, 17634, 17655, 17694, 17702, 17797, 17824, 17871, 17886, 17913 (30 ocorrências)
- **Classe:** inconclusivo
- **Severidade:** P2 - Médio, provisória. Se a causa for o nosso download, atinge qualquer jogo.
- **Complexidade:** alta (sem causa provada).
- **Versões:** 2.12.117 a 2.12.152; a maior parte na 2.12.152, entre 19 e 23/12.
- **Reincidência:** [[backend-pipeline-arquivo-corrompido-reaproveitado-do-cache_2026-09-12T12-24]] tratou o reuso do arquivo ruim. Essa parte
  funciona: o app remove o arquivo e pede novo download.

## Sintoma

A mesma falha aparece em caminhos que não compartilham código de extração:

- RAR: `rardecode: bad file checksum`
- 7z: `lzma2: error reading: writeMatch: distance out of range`
- ZIP: `zip: checksum error`, `flate: corrupt input`, `CRC32 invalido ao extrair ...`
- conversão para GOD: `hash SHT do bloco ... nao confere` (16195, 16283, 17573, 17886)
- preparo do pendrive: `entries[601] mudou de conteúdo depois do staging` (16189, 16573, 16721)

O mesmo jogo falhou de dois jeitos: "Call Of Duty Black Ops 2" deu erro de lzma2 (17367) e, dois dias depois, CRC32 (17545).

## O que foi medido

- Nos logs baixados que trazem erro de integridade e permitem identificar o computador, **todos são da mesma máquina
  (máquina A)**: 6 logs, 5 eventos, com Hugging Face e Internet Archive.
- A máquina A também teve o renderer encerrado por falta de memória (15928) e com 2,1 GB (17194), registrados em
  [[electron-renderer-tela-branca-travada-na-abertura_2026-12-14T23-29]].
- Os erros do pipeline não trazem identificador de máquina. **Não se sabe** quantos dos 30 são dela.

## Hipóteses, nenhuma provada

1. **Memória ou disco com defeito na máquina A.** Explica fontes, formatos e etapas diferentes falhando no mesmo lugar.
2. **Montagem do download em blocos** (várias conexões e retomada) gravando um trecho errado. Não explica os 3 erros de
   staging, que não passam por download.
3. **Arquivo ruim na fonte.** Pouco provável para o conjunto, possível para um título isolado.

## Próximos passos

- Registrar, quando a extração falhar por integridade, o tamanho e o hash do arquivo baixado e se houve retomada; comparar
  com o hash que a fonte publica. Separa a hipótese 1/2 da 3.
- Enviar no erro do pipeline um identificador anônimo de instalação, para saber quantos clientes são.
- Baixar um dos títulos (ex.: "Need For Speed Carbon") nesta máquina com a mesma versão e extrair.

## Critérios para fechar

- [ ] Causa identificada com um caso medido, ou hardware confirmado pelo cliente

## Investigação adicional, Correção e Diagnóstico (2026-12-23, v2.12.167)

### Evidências levantadas nos logs da telemetria

- Além dos 30 IDs originais, mais 3 ocorrências idênticas chegaram na mesma `v2.12.152` entre 23 e 24/12 (`17920`, `17933`, `17971`).
- O log completo do backend anexado aos eventos de crash da **máquina A** (`17316`, `17467`, `17565`) confirma que a sequência `17561`–`17871` corresponde 1-a-1 à fila enfileirada numa única sessão nessa máquina, enquanto `Call of Duty Modern Warfare 2` (6,8 GB RAR via `dynamic HTTP`, `workers=8`, `splits=34`, `slow_cuts=1285`) baixou, extraiu e instalou normalmente na mesma sessão.
- **Prova local independente da rede na máquina A:**
  1. Em 9 jogos distintos (`16195`, `16283`, `17163`, `17367`, `17379`, `17573`, `17694`, `17886`, `17913`), `iso2god` (`writeGODPartWithContext`) calcula o SHA-1 de cada bloco de 4 KiB em memória, grava `SHT` + dados em `DataNNNN` e `ValidateGodStructure` relê imediatamente do disco acusando `hash SHT do bloco K da subparte S nao confere` em blocos aleatórios do meio do arquivo — o que não depende do download nem da ISO de origem.
  2. Em `16189`, `16573` e `16721`, `buildTransactionalWritePlan` acusou `entries[604]`/`entries[601]` (arquivos grandes do pacote BadAvatar já embutido no launcher portátil: 213 MB / 26 MB) mudando de SHA-256 sem nenhuma etapa de download.
  3. O disco `C:` da máquina A leu a apenas 3,6–16,8 MB/s durante `DOWNLOAD VERIFY` (4,79 GB em 22m21s em `17316`) e o renderer sofreu `STATUS_ACCESS_VIOLATION` (`-1073741819`, `17316`).
- **Defeito real de código encontrado durante a investigação (`archive_cache.go`):** `isArchiveIntegrityError` não reconhecia erros do decodificador LZMA2/7z (`sevenzip: read error: lzma2: error reading: writeMatch: distance out of range`, visto em `17367` e `17824`), deixando o `.7z` corrompido preso no cache em modo local sem ser invalidado nem rebaixado.

### Correções e Instrumentação implementadas (`v2.12.167`)

1. **Invalidação de cache `.7z`/LZMA2 e erros de decodificador (`src/server/services/pipeline/archive_cache.go`):**
   - `isArchiveIntegrityError` passa a reconhecer `lzma2:`, `lzma:`, `writematch`, `distance out of range`, `sevenzip: read error`, `rardecode: corrupt`, `rardecode: bad`, `gzip: invalid checksum` e `zlib: invalid checksum`, garantindo que arquivos `.7z`/`.rar`/`.zip` corrompidos sejam sempre removidos do cache antes da próxima tentativa.
2. **Verificação contra o hash publicado pela fonte e diagnóstico estruturado (`src/server/infrastructure/download/ia.go`, `resume.go`, `integrity_diag.go`, `src/server/services/pipeline/fallback.go`, `src/server/app/app.go`):**
   - `probeDownload` e `iaDownloadSingleAttemptWithMeta` capturam o header `X-Linked-ETag` (SHA-256 autoritativo de arquivos LFS do Hugging Face — validado ao vivo em `luistiagos/xblargh` e `luistiagos/xbx`, excluindo `cdn.hf.co` onde o `ETag` é `X-Xet-Hash`) durante o redirect `302` via `captureRedirectSHA256Client` (sem mutar o `http.Client` compartilhado) e o preservam nos marcadores de retomada e conclusão; `reusableCompletedDownload` também recusa cache cujo SHA-256 divirja de `RemoteSHA256`.
   - `finalizeDownload` valida o SHA-256 já calculado contra `RemoteSHA256`: em divergência, realiza uma segunda leitura cancelável (`sha256FileCancellable`, `recheck_sha256` / `read_unstable=sim|nao|cancelado`) para separar falha de transferência de instabilidade local de RAM/disco sem travar o cancelamento da fila, invalida o arquivo imediatamente antes da extração e registra diagnóstico completo.
   - `InspectArchiveIntegrityWithCancel` (chamado em `invalidateDownloadedArchiveOnCorruptExtract` antes de apagar o arquivo, sempre invalidando o arquivo corrompido mesmo se o usuário cancelar durante o diagnóstico) calcula tamanho, SHA-256 e SHA-1 em passagem única cancelável, detecta mutação pós-download (`mutated_after_dl=sim|nao`), compara contra `RemoteSHA256` (com fallback `HEAD` sem redirect para caches legados do Hugging Face) ou consulta `sha1`/`size` publicados pela API `archive.org/metadata/<colecao>/files` (`matches_source=sim|nao|desconhecido`) e registra modo/retomada (`mode`, `resumed`, `workers`, `splits`, `steals`, `retries`, `slow_cuts`) nos logs e na telemetria (`integrity_diag:` em `fallback.go`, inclusive no ramo `haltOnLocalStorageFailure`; `ReleaseGameJob` limpa qualquer buffer residual).
3. **Integridade na gravação e releitura GOD (`src/server/utils/iso2god.go`, `src/server/utils/god_validate.go`, `src/server/infrastructure/helpers/helpers.go`, `src/server/services/pipeline/stage_checkpoint.go`):**
   - `writeGODPartWithContext` passa a checar explicitamente erros de `out.Sync()` e `out.Close()` ao concluir cada `DataNNNN`.
   - `convertGODResilient`, diante de `hash SHT`/`hash MHT` inválido (respeitando `ctx.Err() == nil`), revalida **apenas** a parte `DataNNNN` que falhou (`helpers.RevalidateGodPart` → `utils.ValidateGODPartInContentDir`, ≤ 169 MB em vez de reler até 7 GB) para registrar `instabilidade_leitura_local=sim|nao` na telemetria.
4. **Identificador anônimo de instalação na telemetria (`src/electron-app/services/settingsService.ts`, `src/electron-app/infrastructure/telemetry.ts`, `src/server/app/config.go`, `src/server/infrastructure/telemetry/telemetry.go`, `src/server/main.go`):**
   - Gera e persiste um identificador aleatório anônimo de 16 caracteres hexadecimais (zero PII) em `config.json` (`installId`), repassado ao backend Go via `GODSEND_INSTALL_ID` (com fallback em `GODSEND_HOME/install-id`).
   - Anexado em `screen: "install:<id>"` (Electron e Go) e `install_id=<id>` nos `logs` do backend/pipeline, permitindo correlacionar erros de `electron-main` e `pipeline` da mesma instalação.
5. **Tradução leiga preservada (`src/server/app/user_error.go`, `src/electron-app/infrastructure/userFriendlyError.ts`):**
   - `download corrompido`, `hash SHA-256 divergente` e `lzma2:` são traduzidos para orientação leiga em português sem expor hashes ou termos técnicos na interface.

### Verificação (`v2.12.167`)

- `go vet ./...` e `go test -count=1 . ./app/... ./infrastructure/telemetry/... ./infrastructure/download/... ./infrastructure/helpers/... ./services/pipeline/... ./utils/...`: **PASS** (incluindo `integrity_diag_test.go`, `archive_cache_test.go`, `TestValidateGODPartInContentDirTargetsSinglePart`, teste de estresse paralelo com splits/quedas, fallback `HEAD` para cache legado do Hugging Face, exclusão de `cdn.hf.co`, `TestBuildReportCarriesInstallIDInScreenAndLogs`, `TestFormatErrorForUserDownloadIntegrityMismatch` e `TestLoadOrCreateInstallID`).
- `npm run build:server` (`windows/amd64` + `windows/386`): **PASS**.
- Electron `npm run tsc`, `npm run renderer:typecheck` e `node --test tests/unit/settingsService.test.cjs tests/unit/telemetry.test.cjs tests/unit/userFriendlyError.test.cjs` (**20/20**): **PASS**.
