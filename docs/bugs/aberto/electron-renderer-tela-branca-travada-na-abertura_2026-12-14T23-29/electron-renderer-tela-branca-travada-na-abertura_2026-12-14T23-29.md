---
fecha_por: dono
---

# Bug: a janela do app abre branca e trava logo depois de iniciar (2.12.151, Windows 10) - passada 1, causa não provada

- **Detectado em:** 2026-12-14 23:29 (UTC-3)
- **Origem:** conversa de WhatsApp (`Wpp_proccess` 239532 a 240709, sem chamado no painel) + telemetria `16836`
- **Classe:** falha funcional / diagnóstico
- **Severidade:** P2 - um cliente sem conseguir usar o app; uma única ocorrência registrada na 2.12.151
- **Complexidade:** desconhecida (sem causa)
- **Versão:** 2.12.151 portátil x64, Windows 10 `10.0.19045`, host `DESKTOP-GT5ABFU`
- **Reincidência:** defeito diferente de [[electron-main-janela-branca-ao-reabrir-com-o-app-ja-aberto-sem-telemetria_2026-10-07T21-48]]. Aquele fix registra queda e travamento do renderer e recarrega na queda; aqui o registro funcionou e o caso é travamento na primeira abertura.

## Sintoma, na ordem que o cliente viveu (UTC-3)

1. 22:37 [240349]: *"o site fala que o app foi descontinuado e so abre o app oficial"* (é o Xbox Console Companion da Microsoft, ver o doc do DSG abaixo).
2. 23:11 [240580]: recebe `https://versions.digitalstoregames.com/xboxcompanion.exe`.
3. 23:34 [240663]: foto da janela "Xbox 360 Companion" inteira branca: *"Depois da barra de progresso fica apenas essa tela branca"*.
4. 23:38 [240681]: foto do app da Microsoft; no canto, notificação cortada *"…abamos de impedir uma ameaça"* com botão *"Ver detalhes"* (antivírus, fabricante não identificado).
5. 23:47 [240709], áudio: *"antes de aparecer essa imagem aí, última, fica aquela tela branca. Quando eu fecho a tela branca (...) volta para essa aí"*.

## Evidência

- Telemetria `16836`, 2026-12-15T02:29:43Z: `renderer unresponsive`, `window.ts`, `ElectronApp v2.12.151`, sem conta. A ligação com o cliente é por horário, versão e Windows 10; não há identificador que prove.
- Log anexo: `app ready` 02:29:20Z, backend escutando em `127.0.0.1:8080` às 02:29:29Z, `APP_RENDERER unresponsive` às 02:29:42Z. Portátil executado de `Downloads`.
- `SELECT ... FROM errors WHERE project LIKE 'xbox-360-companion%' AND user_agent LIKE '%2.12.151%'` -> 1 linha (a `16836`), consultado às ~23:45.
- `window.ts:156-160`: o X chama `preventDefault()` + `hide()`; o processo continua. `electronTray.ts:35-36`: itens "Abrir" e "Sair". Reabrir o arquivo devolve a mesma instância travada.

## Hipóteses - nenhuma verificada

1. Antivírus interferindo no processo do renderer (o aviso das 23:38).
2. PC lento: renderer preso na carga inicial.
3. GPU/composição. Não há evento `gpu process gone` deste host.

## Descartado

- **Pacote publicado sem os arquivos da interface:** `asar.listPackage` de `dist/win-unpacked` e `dist/win-ia32-unpacked` (2.12.151) tem os 4 arquivos que o `index.html` referencia; o sha256 do portátil x64 local é igual ao do `version.json` publicado.
- **Backend caído:** o log mostra o servidor no ar antes do travamento.

## Tarefas propostas

| # | task | prova |
|---|---|---|
| T1 | obter o *"Ver detalhes"* do antivírus e saber se reiniciar o PC resolve | foto do cliente; nova telemetria do host |
| T2 | se repetir sem antivírus envolvido, registrar no log em que ponto o renderer para (carga, montagem, primeira consulta) | linha no log de um caso reproduzido |

## Cruzado

`digitalstoregamesproject`: `docs/modules/chatbot-whatsapp/areas/prompt-kb/bugs/2026-12-14-agente-xbox360-nao-reconhece-o-xbox-console-companion-da-microsoft.md`
