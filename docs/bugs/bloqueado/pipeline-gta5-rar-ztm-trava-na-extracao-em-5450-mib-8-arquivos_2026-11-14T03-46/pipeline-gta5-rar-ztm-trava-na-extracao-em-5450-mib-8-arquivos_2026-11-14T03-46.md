---
fecha_por: dono
motivo: "O .rar real (RAR4 nao solido) extrai a faixa do travamento com o rardecode v2.4.1 do app sem degradar, e dado corrompido falha rapido com erro; resta o disco D: do cliente. Destrava: nova ocorrencia numa versao >= 2.12.131 com o EXTRACT STALL (op/vol/livre) na telemetria, ou o chkdsk/antivirus de D: do cliente."
---
# Bug: extração do `GTA 5` (`Grand.Theft.Auto.5.EUR.X360-ZTM.rar`) congela em `~5,41–5,47 GiB` (`8 arquivos concluídos`) na `v2.12.128`

- **Detectado em:** 2026-11-14 03:46 (Chamado `#371`, `+55 69 9979-3860`, e-mail `weslenamaral76@gmail.com`, máquina `DESKTOP-H1NAROL`, `v2.12.128`)
- **Origem:** `src/server/utils/iso2god.go` (`extractRarFilter`, `drainRAR`, `extractFileAtomically` com `github.com/nwaples/rardecode/v2 v2.4.1`), `src/server/services/pipeline/huggingface.go` (`ProcessHuggingFaceGameWithErr`), `src/server/cache/hf_xbox360.json` (`GTA 5` → `Grand.Theft.Auto.5.EUR.X360-ZTM.rar`)
- **Errors (serviço):** `13720` (`2026-11-12T22:51:59Z`), `13721` (`2026-11-12T23:00:04Z`), `13726` (`2026-11-12T23:45:52Z`) — sessão do mesmo job na máquina `DESKTOP-H1NAROL`; a extração em si não lançou erro capturado pela telemetria
- **Classe:** falha funcional / travamento silencioso de descompressão
- **Severidade:** P1 - Alto — impediu a instalação do `GTA 5` pelo Companion em 4 tentativas seguidas em dois dias; o cliente só conseguiu instalar baixando o mesmo `.rar` no navegador e extraindo pelo WinRAR
- **Complexidade:** alta — pipeline RAR (`rardecode/v2`), gerenciamento de staging em `D:\godsend-temp` e verificação com o pacote real de `14,36 GiB`
- **Versões:** `v2.12.128` (atual em produção)
- **Reincidência:** primeiro relato específico de travamento na extração `.rar` do `GTA 5` ZTM (distinto do problema antigo de layout/Conteúdo do Disco 1 em [[pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console-reincidencia_2026-10-15T15-40]])

## Sintoma

No Chamado `#371`, o cliente conseguiu baixar e instalar outros jogos normalmente pelo Companion (`Call of Duty 4 - Modern Warfare` `6518.9 MB` em `12/11`, `Call of Duty Classic` em `13/11`). Porém, ao tentar instalar o `GTA 5` (`Grand.Theft.Auto.5.EUR.X360-ZTM.rar`, `14700.1 MB`):

1. O download concluiu `100.0%` às `2026-11-12T21:24:18Z` e passou na verificação de integridade às `21:28:01Z` (`DOWNLOAD VERIFY [GTA 5]: concluido em 3m18.189s` em `err_13720_seq0.txt:1058-1059`). `ensureScratchSpace` em `D:\godsend-temp` também passou.
2. Apesar disso, a extração travou/degradou repetidamente sempre na mesma faixa (**`8 arquivos concluídos`, `5413–5468 MiB`**) em **4 execuções** nos dias 12 e 13/11:
   - `[178387]` (`12/11 21:50:10Z`): `Extraindo arquivos: 5448.6 MiB; 8 arquivos concluídos`
   - `[178408]` (`12/11 21:59:12Z`, +9 min): `5458.0 MiB; 8 arquivos concluidos` (apenas `+9.4 MiB` em 9 min ≈ `17.7 KiB/s`)
   - `[178585]` (`12/11 22:41:06Z`, +42 min): `5458.0 MiB; 8 arquivos concluidos` (`+0 MiB` em 42 min)
   - `[178716]` (`12/11 23:34:01Z`, 7 min após retomar): `5413.2 MiB; 8 arquivos concluídos` (não terminou até `13/11 18:44Z`)
   - `[179627]` / `[179640]` (`13/11 20:11Z` → `20:19Z`, após liberar `40 GB` no `C:`): `5468.7 MiB; 8 arquivos concluídos`
   - `[179711]` (`13/11 20:49:09Z`, imagem que abriu o Chamado `#371`, após mover `.exe` para `E:\Companion`): `5465.3 MiB; 8 arquivos concluidos`
3. Quando o cliente fechou o app via **Quit** durante o travamento às `22:48:20Z`, o processo `godsend-backend.exe` (`pid=11072`) permaneceu ativo mais de 3 min depois (`22:51:40Z`), causando `error_id=13719`.
4. Na noite de `13/11` para `14/11`, o cliente baixou manualmente o **mesmo arquivo `Grand.Theft.Auto.5.EUR.X360-ZTM.rar` (14,4 GB)** pelo navegador a partir do Archive.org, extraiu com **WinRAR** direto para `E:\Games` em ~17 min (`[180251]`), copiou `Disc2\content` para `E:\Content` e rodou o GTA 5 no console (`[180436]`).

## Causa raiz (parcialmente isolada; depende de reprodução no `.rar` real)

O que já está confirmado no código e logs:

1. `GTA 5` em `src/server/cache/hf_xbox360.json:4634-4636` aponta para `https://archive.org/download/mx360gcpt3-x360-ztm/Grand.Theft.Auto.5.EUR.X360-ZTM.rar`, extraído por `ProcessHuggingFaceGameWithErr` → `extractArchiveResilient` → `extractRarFilter` → `drainRAR` (`src/server/utils/iso2god.go:1051-1088`) usando `github.com/nwaples/rardecode/v2 v2.4.1`.
2. Em todas as sessões logadas (`13656`, `13720`, `13726`), o diretório de trabalho selecionado por `bestFixedVolume()` (`staging_windows.go:156`) foi `D:\godsend-temp` (inclusive mesmo que o `.exe` fosse movido para `E:\Companion`, porque `E:` é USB/FAT32 e é ignorado).
3. `drainRAR` passa `allowReuse = false` (`iso2god.go:1084`), fazendo cada tentativa reextrair todos os arquivos desde o byte 0, e a extração não emite logs diagnósticos nem detector de stall em `BACKEND_OUT` (ver [[pipeline-extracao-sem-log-diagnostico-nem-detector-de-stall_2026-11-14T03-46]]).

**Hipóteses a isolar na reprodução local com o `Grand.Theft.Auto.5.EUR.X360-ZTM.rar`:**

* **H1 (gargalo/loop ou falha de `rardecode/v2` na entrada ~9 do `.rar` ZTM):** o arquivo possui `sfx/audio_misc.rpf` (`2.76 GB`), `sfx/audio_radio.rpf` (`1.39 GB`), `sfx/audio_music.rpf` (`1.14 GB`) e os 4 pacotes `545408A700000000..3` (`~2.14 GB` cada). Caso seja RAR sólido ou use filtro/dicionário específico (ex.: áudio/VM/PPMd) onde `rardecode/v2` degrada drasticamente ou entra em loop sem progresso por volta de `~5,45 GiB`, isso explicaria por que **todas** as 4 tentativas pararam na mesma marca (`8 arquivos concluídos`) enquanto o WinRAR extraiu o mesmo arquivo em ~17 min.
* **H2 (travamento de escrita/I/O em `D:\godsend-temp`):** após escrever ~5,45 GiB somados aos 14,7 GB do `.rar`, alguma contenção de escrita/antivírus/disco em `D:` pode bloquear `Write`/`Sync` (o que também explicaria `pid=11072` continuar vivo após `kill()`).

## Como reproduzir

1. Baixar `Grand.Theft.Auto.5.EUR.X360-ZTM.rar` (`14.36 GiB`, `https://archive.org/download/mx360gcpt3-x360-ztm/Grand.Theft.Auto.5.EUR.X360-ZTM.rar`) e inspecionar headers RAR (`solid`, método, filtros, ordem real das entradas no `.rar`).
2. Rodar `utils.ExtractArchiveWithProgress` isoladamente medindo tempo/MB/s por entrada e uso de CPU/goroutines vs disco até concluir ou travar por volta de `5,45 GiB; 8 arquivos concluídos`.

## Resolução (vX.Y.Z)

*(Pendente de reprodução com o `.rar` real e implementação das correções de instrumentação/cancelamento)*

Caminhos possíveis após o diagnóstico:
1. Se confirmado gargalo/bug em `rardecode/v2`: corrigir/atualizar ou substituir o caminho de descompressão RAR problemático (ou avaliar empacotamento alternativo do `GTA 5` no catálogo caso seja limitação específica desse `.rar`).
2. Se confirmado problema de I/O/espaço no disco de trabalho durante a extração: garantir diagnóstico e falha rápida antes de congelar a fila.

## Testes Automatizados

*(Pendente — adicionar benchmark/teste de regressão cobrindo o padrão de entrada RAR que causou a degradação ou travamento)*

## Critérios para fechar

- [ ] Reprodução e causa raiz isoladas (`rardecode/v2` vs I/O em `D:`) no `Grand.Theft.Auto.5.EUR.X360-ZTM.rar`
- [ ] Correção implementada permitindo extração completa em tempo compatível (ou falha explícita sem congelar)
- [ ] Teste automatizado cobrindo o caso raiz
- [ ] Validação completa da suíte Go (`go test -count=1 ./...`)

## Planejamento (pipeline 20261214-1244, 2026-12-14)

**Veredito:** bloqueado — zero tasks. O caminho de código suspeito (`rardecode/v2` v2.4.1 no `.rar` real) foi reproduzido nesta máquina e **não trava**. Com dado corrompido ele também não trava: falha rápido, com erro. O que sobra é o ambiente do cliente (leitura/escrita em `D:\godsend-temp` na `DESKTOP-H1NAROL`), que esta máquina não reproduz. Destrava: uma nova ocorrência numa versão `>= 2.12.131`. O detector de travamento já está no ar nessas versões (bug irmão em `no-ar/`) e emite `EXTRACT STALL ... op=<read|write|sync|rar-next> vol=... livre=...` no `BACKEND_OUT` e na telemetria (`Extração parada (...)`). Isso mostra em qual operação o processo parou. Outra saída é o dono/suporte pedir ao cliente o resultado do `chkdsk D: /scan` e se há antivírus de terceiros varrendo `D:\godsend-temp`.
**Complexidade:** alta — pipeline de extração (`src/server/utils/iso2god.go`, `src/server/services/pipeline/`), pelo critério de `docs/bugs/aberto/README.md`.
**Severidade:** medio — atingiu um cliente, numa máquina; o mesmo `.rar` extrai inteiro nesta máquina com o código do app, e o cliente teve contorno (WinRAR).
**Arquivos a alterar (reserva da onda):** nenhum.

### Causa raiz (símbolos abertos: `arquivo::simbolo` — faz X; em erro, Y)

- `src/server/utils/iso2god.go::extractRarFilter` — abre o `.rar` com `rardecode.OpenReader` e chama `drainRAR`; em erro de abertura devolve `open rar: ...`.
- `src/server/utils/iso2god.go::drainRAR` — itera `r.Next()`, checa `progress.cancelled()` entre entradas e grava cada entrada com `extractFileAtomically(..., verifyCRC=false, allowReuse=false, ...)`. O erro do `rardecode` (checksum, huffman) volta direto ao chamador.
- `src/server/utils/iso2god.go::extractFileAtomically` — `io.CopyBuffer` (1 MiB) de `cancelReader` para `extractionProgressWriter`, depois `Sync`, `Close` e `Rename`. Em erro de cópia, fecha e devolve o erro; em cancelamento, apaga o `.xbox-companion-part`.
- `src/server/utils/archive_progress.go::extractionProgressWriter.Write` / `archiveProgress.addBytes` — o `MiB` da fila são **bytes descompactados já escritos**. Então `5413–5468 MiB; 8 arquivos` = entradas 1–8 completas (4148,0 MiB) mais **~1265–1320 MiB dentro da 9ª entrada** (`Disc2\content\0000000000000000\545408A7\00000002\545408A700000002`, 2047,4 MiB).
- `src/server/services/pipeline/extraction_progress.go::startExtractionMonitor` / `runMonitoredExtraction` — **já no ar** (commit `922d42c2`, primeira versão publicada que o contém: 2.12.131): `EXTRACT START/PROGRESS/END` e, após 5 min sem avanço, `EXTRACT STALL` com `op`, arquivo, volume e espaço livre, mais uma telemetria por episódio. Só diagnostica: não aborta.
- `src/server/infrastructure/download/ia.go::finalizeDownload` — o `DOWNLOAD VERIFY` só grava o marcador de conclusão (`markDownloadCompleted`) com o hash do próprio arquivo. **Não** compara com o MD5/SHA1 que o archive.org publica (`md5 859648f167fc9805670bcf8605827fde`, `sha1 0439842b2eddc68a2421ba72c7c0b471b8a3b755`). Um download corrompido passaria; por isso a H3 abaixo foi testada.
- Biblioteca `github.com/nwaples/rardecode/v2@v2.4.1::decodeReader.copyBytes` — corta a cópia LZ que cruza o fim da janela (`wend := min(d.w+length, d.size)`), corrigido na v2.4.2 (`8e8a4901`, `fa6448af`). Só afetaria uma cópia que cruza a janela; na entrada 9 a saída de v2.4.1 e v2.4.6 deu o mesmo tamanho (ver Provas). Não é a causa do travamento.

**O arquivo real** (headers lidos por HTTP Range, 34 entradas): RAR **4** (formato 2.9), `MAIN flags=0x0` (**não sólido**, volume único), entradas `method 0x33` (normal) ou `0x30` (store), dicionário 4 MiB, sem PPMd visível no header. Por não ser sólido, a 9ª entrada decodifica sozinha, sem depender das anteriores, e isso permitiu reproduzi-la isolada. A faixa do travamento cai em ~5,6 GB do `.rar` (offset da entrada 9 = 4.326.203.667 + ~1,28 GB compactados).

### Provas (comando literal -> resultado)

Scripts e logs em `C:\Users\luist\.claude\jobs\009afa78\tmp\` (pasta temporária do job; os números ficam aqui):

1. `python -I rarprobe/walk_rar.py https://archive.org/download/mx360gcpt3-x360-ztm/Grand.Theft.Auto.5.EUR.X360-ZTM.rar` (login com a conta compartilhada, como `app/ia_auth.go::loginArchiveWithSharedCredentials`; sem login o archive.org responde 403/401) -> `RAR4`, `MAIN flags=0x0 solid=False`, `#09 off=4326203667 packed=2121103912 unp=2146807808 method=0x33 dictbits=6 name=...\545408A700000002`, `cumUnp` até a #08 = `4148.0 MiB`.
2. `rarprobe/fetch_entry9.py` -> 1.600.000.000 bytes da 9ª entrada (a partir do header), embrulhados num RAR mínimo (assinatura + main header originais).
3. Programa isolado (`rarrepro/main.go`: `rardecode.NewReader` -> `io.CopyBuffer` para `io.Discard`, taxa a cada 5 s; mede só o decodificador, sem disco), com **v2.4.1 (a do app)** e **v2.4.6**:
   - arquivo íntegro: as duas passam de 1265–1320 MiB **sem cair de taxa** (17–28 MiB/s; limitadas pelo download simultâneo) e terminam iguais: `END ... 1601253509 bytes (1527.1 MiB) err=unexpected EOF` (EOF esperado: o trecho foi cortado de propósito).
   - cópia com 4 MiB zerados em 1,25 GB (tamanho do segmento `IASegmentSize`): v2.4.1 e v2.4.6 -> `END after 1m11s / 1m6s: 1256263808 bytes err=rardecode: invalid huffman code length table`.
   - cópia com 4 MiB aleatórios no mesmo ponto: v2.4.1 e v2.4.6 -> `END after 1m11s: 1251489029 bytes err=rardecode: bad file checksum`.
4. `go list -m -versions github.com/nwaples/rardecode/v2` -> até `v2.4.6` (2026-11-04); a API usada pelo app (`OpenReader`, `List`, `ReadCloser`, `FileHeader.{Name,IsDir,UnPackedSize,UnKnownSize}`) é idêntica na v2.4.6.

### Hipóteses descartadas (e por que)

- **H1 — `rardecode/v2` degrada ou entra em loop na 9ª entrada do `.rar` ZTM:** descartada pela prova 3. A v2.4.1 decodifica a faixa 1265–1320 MiB da entrada 9 do arquivo real em ritmo constante. Trocar de biblioteca ou de versão não mudaria o caso do cliente. (Subir para a v2.4.6 continua sendo higiene válida, pelo `copyBytes`, mas não é deste bug.)
- **H3 — download corrompido (o `DOWNLOAD VERIFY` não confere o MD5 do IA) faz o `rardecode` travar:** descartada pela prova 3. Com 4 MiB zerados ou aleatórios na faixa, as duas versões falham em ~1 min com erro explícito (`invalid huffman code length table` / `bad file checksum`). Esses erros já são classificados como integridade, e o pipeline apaga o arquivo e baixa de novo (CHANGELOG 2.12.94/2.12.97). Isso não é um congelamento.
- **"Enchendo o `C:`":** descartada no bug irmão do detector: a sessão inteira usou `D:\godsend-temp`.
- **Arquivo sólido / PPMd / filtro de áudio:** descartada pelos headers (não sólido, `0x33`, entradas de dados STFS quase incompressíveis: 2121103912/2146807808).

**O que sobra (H2, ambiente do cliente, não reproduzível aqui):** `Read`/`Write` em `D:` parou no nível do SO. Três fatos são compatíveis com isso: a taxa caiu para 17,7 KiB/s e depois para 0; o `godsend-backend.exe` continuou vivo mais de 3 min depois do `kill()` (thread presa em I/O do kernel, que nenhum cancelamento do Go interrompe); e o ponto foi o mesmo nas 4 tentativas, que releram o **mesmo** `.rar` retido em `D:` (a faixa ~5,6 GB do arquivo pode estar sobre setores ruins ou presa por antivírus). O WinRAR funcionou numa **cópia nova** baixada pelo navegador e extraída em `E:`. O que distinguiria leitura de escrita (`op=read` vs `op=write`/`sync`) é exatamente o que o `EXTRACT STALL` (2.12.131+) registra, e a v2.12.128 do cliente não tinha.

### Tarefas

Nenhuma (`destino: bloqueado`). Uma correção de código hoje seria especulativa: não há defeito reproduzível no caminho do app. Abortar o job no stall não liberaria uma thread presa em I/O do kernel, e o bug irmão do cancelamento já trata o lado do Go.

### Plano de teste

- **Offline (sem slot):** feito nesta sessão (Provas 1–3). Para retomar: recriar o RAR mínimo da entrada 9 (offset 4.326.203.667, 1,6 GB) e rodar o programa isolado.
- **T2 reprodução como o usuário:** não aplicável nesta máquina. O caminho do cliente (Catálogo -> `GTA 5` -> Baixar, destino local) extrai aqui, porque o decodificador passa a faixa. O sintoma depende do disco `D:` do cliente.
- **Controle positivo:** não há; o sintoma não reproduz nesta máquina com o código da base.
- **T3:** não aplicável (sem mudança de código).

### Sessões seguintes

- dev: não há.
- teste: não há.
