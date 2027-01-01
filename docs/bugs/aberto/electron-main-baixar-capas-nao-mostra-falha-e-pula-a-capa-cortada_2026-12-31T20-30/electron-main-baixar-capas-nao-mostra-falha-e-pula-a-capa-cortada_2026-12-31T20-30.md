# Bug: "Baixar capas" não mostra que falhou e, depois, pula a capa que ficou cortada no console

- **Detectado em:** 2026-12-31 20:30 (UTC-3) (teste local, durante a correção de [[ftp-operacoes-em-lote-dizem-ok-com-arquivo-cortado_2026-12-31T14-00]])
- **Origem:** `src/electron-app/ipc/auroraAssetHandlers.ts` (`xbox:download-all-covers`) e `src/electron-app/renderer/components/LibraryPage.tsx::handleDownloadCovers`
- **Errors (serviço):** nenhum conhecido; a telemetria não foi consultada
- **Classe:** fail
- **Severidade:** P2, a confirmar na triagem: capa quebrada na Aurora, sem perda de jogo nem de save
- **Complexidade:** alta pelo critério do `docs/bugs/aberto/README.md` (FTP com o console)
- **Versões:** 2.12.176, ainda não publicada; o trecho já era assim no HEAD `43e0bbe9`
- **Reincidência:** primeira vez. Busca em `docs/` por `download-all-covers` e `downloadAllCovers` sem outro registro

## Sintoma (reproduzido com console simulado, não visto em cliente)

Com o disco do console cheio, as capas chegam cortadas. A tela termina com "Atualize os dados no Aurora para as mudanças aparecerem", como se tivesse dado certo. Repetir não conserta.

## Causa raiz

- O handler conta jogo com envio recusado em `skipped`, não em `errors`.
- `handleDownloadCovers` ignora `uploaded`, `skipped` e `errors` e mostra sempre a mesma mensagem.
- O arquivo cortado fica no console com tamanho maior que zero. Na próxima vez, `hasCover` só olha `size > 0` e pula o jogo.

## Como reproduzir

`node evidencias/baixar_capas.cjs.txt src/electron-app` (renomear para `.cjs`; exige `npm run tsc` antes). Um jogo sem imagens, console que guarda só metade:

| Rodada | Resposta para a tela | Envios tentados |
|---|---|---|
| 1ª | `uploaded: 0, skipped: 1, errors: 0` | 3, todos recusados |
| 2ª | `uploaded: 0, skipped: 1, errors: 0` | 0 |

## Tarefas propostas

1. Contar envio recusado em `errors` e mostrar na tela quantas capas faltaram.
2. Fazer a repetição consertar a capa cortada. Cuidado: apagar o arquivo recusado só é seguro quando o `size` anterior respondeu 550; com a conexão instável, a capa podia existir.

## Critérios para fechar

- [ ] A tela diz quantas capas falharam
- [ ] Repetir envia de novo a capa que ficou cortada
