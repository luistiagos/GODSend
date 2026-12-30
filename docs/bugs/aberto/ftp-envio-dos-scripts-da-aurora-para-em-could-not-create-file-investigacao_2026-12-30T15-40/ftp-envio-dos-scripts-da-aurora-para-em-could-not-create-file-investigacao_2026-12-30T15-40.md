---
casador: {texto: "upload GODSend.ini: 550", componente: "xbox-360-companion/electron-main"}
---

# Bug: enviar os scripts da Aurora por FTP para em `550 "Could not create file"` logo no primeiro arquivo (investigação)

- **Detectado em:** 2026-12-30 15:40 (UTC-3) (telemetria de produção)
- **Origem:** `xbox-360-companion/electron-main` (`src/electron-app/ipc/xboxFtpHandlers.ts`, `xbox:ftp-scripts`) e `src/server/infrastructure/ftp/manager.go::doUploadScripts`
- **Errors (serviço):** 18788, 18848; e 17151 (2.12.152, fechado na triagem anterior como caso avulso). 3 ocorrências
- **Classe:** inconclusivo
- **Severidade:** P3 - Baixo. Três ocorrências; envio de jogos por FTP é outro caminho.
- **Complexidade:** alta pelo critério do `docs/bugs/aberto/README.md` (FTP com o console)
- **Versões:** 2.12.152 e 2.12.166. A 2.12.168 revisou a conexão FTP automática, mas `doUploadScripts` ainda descarta o erro descrito abaixo.
- **Reincidência:** primeira vez como causa própria.

## Sintoma

Login aceito, e o primeiro arquivo da pasta falha:

```
FTP: Connected to <IP>
upload scripts failed path=/Hdd1/Aurora/User/Scripts/Utility/GODSend: upload GODSend.ini: 550 "Could not create file"
```

Os três usam o caminho padrão do app, `/Hdd1/Aurora/...` (`settingsService.ts:191`).

## Causa raiz

**Não provada.** Hipótese principal: a Aurora do cliente não está em `/Hdd1/Aurora` (console sem HD, ou Aurora no pendrive), a pasta não é
criada e o `STOR` falha.

O que está provado é por que o log não responde: `client.go::MkdirAll` (l. 172) ignora o retorno de cada `MakeDir`, e
`doUploadScripts` segue para o envio sem conferir se a pasta existe.

## Tarefas propostas

1. Antes de enviar, conferir se a pasta de destino existe depois do `MkdirAll`; se não, levar ao erro a resposta do `MKD` e a lista de
   unidades da raiz do FTP (sem IP).
2. Se a hipótese se confirmar, procurar a Aurora nas unidades listadas em vez de supor `Hdd1`, e dizer ao cliente onde ela está configurada.

## Critérios para fechar

- [ ] O erro diz se a pasta não existia ou se a escrita foi negada
- [ ] Causa provada com um caso novo
