# Bug: o envio dos scripts da Aurora por FTP diz "pronto" com os arquivos cortados

- **Detectado em:** 2026-12-31 20:31 (UTC-3) (teste local, durante a correção de [[ftp-operacoes-em-lote-dizem-ok-com-arquivo-cortado_2026-12-31T14-00]])
- **Origem:** `src/server/infrastructure/ftp/manager.go::doUploadScripts`, `::uploadDirSimple` e `::uploadPatchedStateLua`
- **Errors (serviço):** nenhum conhecido; a telemetria não foi consultada
- **Classe:** fail
- **Severidade:** P2, a confirmar na triagem: o script do app não abre na Aurora, e enviar de novo resolve
- **Complexidade:** alta pelo critério do `docs/bugs/aberto/README.md` (FTP com o console)
- **Versões:** 2.12.176, ainda não publicada; o trecho já era assim no HEAD `43e0bbe9`
- **Reincidência:** mesma causa de [[ftp-operacoes-em-lote-dizem-ok-com-arquivo-cortado_2026-12-31T14-00]], em outro caminho. Diferente de [[ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40]], em que o envio dá erro

## Sintoma (reproduzido com servidor falso, não visto em cliente)

Três arquivos de 1000 bytes, console que grava metade e responde `226`: o trabalho termina em `Ready`, sem erro, com 500 bytes em cada um (`main.lua`, `state.lua` e um arquivo de subpasta).

## Causa raiz

As três funções só olham o erro do `Stor`. O `226` da Aurora não prova que o arquivo foi gravado inteiro (ver `AGENTS.md`, `ftp/`). `uploadDirSimple` ainda ignora erro de leitura da pasta local.

Pelo código, `content.go::writeContentMarker` também grava o `.godsend.json` sem conferir. **Não medido:** o efeito disso na lista de conteúdo instalado.

## Como reproduzir

`evidencias/scripts_cortados_test.go.txt`, copiado como `src/server/infrastructure/ftp/zz_probe_test.go`: `go test -count=1 -run TestZZScriptsCut ./infrastructure/ftp/ -v`.

## Tarefas propostas

1. Usar `uploadFile` no arquivo solto e em `uploadDirSimple`, e `storeAndConfirm` em `uploadPatchedStateLua`.
2. `uploadDirSimple`: devolver o erro do `filepath.Walk`, como `uploadDirRecursive`.

## Critérios para fechar

- [ ] Script cortado termina em erro nos três caminhos
- [ ] Envio completo continua funcionando
