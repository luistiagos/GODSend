# A Fila diz "o download já concluído é reaproveitado" quando a conversão GOD falha no disco ou na memória do PC, mas no modo FTP (e sem destino) o arquivo baixado e a ISO já foram apagados

- **Origem:** achado lateral do pipeline em TASK-0065 (execução 20270101-2216)

Visto na revisão da TASK-0065 (pipeline 20270101-2216), por leitura do código na lane `wt-2` (HEAD `e2e877b9`), sem sonda:

- `src/server/services/pipeline/fallback.go::localStagingMessage`: as três frases de `ErrLocalStaging` terminam em
  "o download já concluído é reaproveitado" (espaço do `ensureScratchSpace`, disco cheio e, desde a TASK-0065,
  `systemResourcesMessage`, falta de memória).
- `src/server/services/pipeline/pipeline.go::processGameEntryWithErr` (IA, ISO): fora do modo `local`, o arquivo baixado é
  apagado logo depois da extração da ISO (l. 384, `if xboxConn == nil || xboxConn.Mode != "local" { os.Remove(archivePath) }`),
  e a ISO é apagada quando a conversão GOD falha (l. 430-431, o mesmo `if` antes de `return fmt.Errorf("GOD convert failed: %w", err)`).
  Só no modo `local` o arquivo fica (`resolveLocalSourceArchive`, l. 254) e a ISO é preservada.
- `fallback.go::haltOnLocalStorageFailure` não limpa nada e põe a frase na Fila; em "tentar novamente" a cadeia recomeça e
  `DownloadWithProgress` não acha o arquivo em `TempDir`: baixa tudo de novo.

Cenario: jogo ISO do Internet Archive no modo FTP (ou sem destino, Pronto para instalar); a conversão GOD falha por falta de
memória (Win32 1450) ou disco cheio -> a Fila diz "o download já concluído é reaproveitado", o cliente fecha programas e
clica em tentar novamente, e o app baixa o jogo inteiro (vários GB) do zero.

Não medido: os caminhos do HuggingFace e do Minerva (podem guardar a fonte de outro jeito) e quantos clientes usam FTP.
Conserto a decidir: tirar a promessa da frase, ou dizê-la só quando a fonte foi mantida (modo `local`); a mesma frase vale
para disco cheio, que é de outra demanda
([[pipeline-extracao-enche-o-disco-do-pc-no-meio-sem-conferir-espaco-antes_2026-10-20T01-45]]).

Por que nao aqui: a revisão não edita código; a frase da TASK-0065 foi ditada pelo plano e repete a do disco cheio, de outra
demanda (já no ar), e mudar o texto é decisão de produto sobre as três frases juntas (B exige mesma demanda e conserto sem
decisão).
