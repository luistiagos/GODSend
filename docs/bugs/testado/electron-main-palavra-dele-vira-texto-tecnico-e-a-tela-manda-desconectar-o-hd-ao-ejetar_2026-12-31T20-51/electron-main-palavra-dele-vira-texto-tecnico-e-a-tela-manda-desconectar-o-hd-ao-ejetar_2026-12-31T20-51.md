---
fecha_por: dono
movido_por: agente - 2027-01-01 - "corrigido e testado fora do motor na 2.12.177; falta publicar"
---

# Bug: a palavra "dele" é tratada como texto técnico, e a falha ao ejetar passa a mandar desconectar o HD

- **Detectado em:** 2026-12-31 20:51 (UTC-3) (suíte do app, durante a correção de [[ftp-operacoes-em-lote-dizem-ok-com-arquivo-cortado_2026-12-31T14-00]])
- **Origem:** `src/electron-app/infrastructure/userFriendlyError.ts::TECHNICAL_LEAK_PATTERN`
- **Errors (serviço):** nenhum; a versão ainda não foi publicada
- **Classe:** ux
- **Severidade:** P1, a confirmar na triagem: a tela manda tirar o disco com a gravação ainda terminando. **Corrigir antes de publicar a 2.12.174 ou qualquer versão seguinte**
- **Complexidade:** baixa pelo critério do `docs/bugs/aberto/README.md` (texto na tela)
- **Versões:** entrou na 2.12.174, sem commit. O HEAD `43e0bbe9` (2.12.171) não tem o defeito. Corrigido na 2.12.177
- **Reincidência:** primeira vez. Regressão do item 4 da correção de [[ftp-backup-de-saves-e-envio-de-arquivos-dizem-pronto-com-copia-cortada_2026-12-31T12-06]]

## Sintoma

Três testes de `usbSafeEject.test.cjs` falham com "vazamento tecnico". Na tela, ao ejetar com a gravação terminando:

| | Mensagem |
|---|---|
| Certa | "O Windows ainda está finalizando a gravação no dispositivo (E:). Aguarde alguns segundos, feche pastas abertas dele e tente ejetar novamente." |
| Hoje | "Não foi possível concluir a verificação do seu pendrive ou HD (E:). Feche todas as pastas abertas dele, desconecte e conecte em outra porta USB e tente novamente." |

## Causa raiz

A 2.12.174 acrescentou `\b(?:RETR|STOR|CWD|PASV|EPSV|RNFR|RNTO|DELE|MKD|RMD)\s+` ao padrão, que é montado com a opção `i` (ignora maiúsculas). `DELE` casa com "dele ". Os outros comandos da lista não são palavras em português.

`formatErrorForUser` troca pelo texto genérico qualquer mensagem que case. `tools:drive-eject` (`driveMaintenanceHandlers.ts`) passa por ela.

## Como reproduzir

`npm run tsc` e `node --test tests/unit/usbSafeEject.test.cjs`, em `src/electron-app`.

## Tarefas propostas

1. Tirar `DELE` da lista, ou exigir o caminho depois dele (`DELE\s+/`). Sem `DELE`, a mensagem acima volta a sair certa (medido).
2. Acrescentar em `userFriendlyError.test.cjs` uma mensagem em português com "dele".

## Correção (2027-01-01, 2.12.177)

`DELE` saiu da lista e virou um padrão próprio que exige `/` depois do espaço. Testes em `userFriendlyError.test.cjs`: a mensagem de ejeção com "dele" chega intacta (falhava antes) e `DELE /Hdd1/...` continua escondido. `usbSafeEject.test.cjs`: 8 de 8.

## Critérios para fechar

- [x] `usbSafeEject.test.cjs` passa inteiro
- [x] Resposta crua de protocolo FTP continua sem aparecer na tela
- [ ] 2.12.177 publicada
