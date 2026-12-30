---
fecha_por: dono
movido_por: gerador - 2026-12-30 - "publicado/2.12.171 contem o movimento para testado/ e os commits que citam a demanda"
versao_minima: 2.12.171
---
# Bug: quando o Windows nega abrir um programa auxiliar, a lista de pendrives, a ejeção e o botão de preparar param, em vez de seguir sem ele

- **Detectado em:** 2026-12-30 00:05 (revisão da 2.12.170, já publicada)
- **Origem:** leitura dos pontos que abrem programas no Electron, a partir de
  [[badavatar-preparo-para-em-spawn-eperm-quando-o-windows-nega-abrir-o-chkdsk_2026-12-29T11-04]]
- **Errors (serviço):** nenhum destes casos. 16736 e 16737 mostram a condição: o Windows negou o `godsend-backend.exe`
- **Classe:** falha funcional, causa provada com dublês
- **Severidade:** P2. Impede preparar ou ejetar, mas só no computador em que o Windows ou o antivírus nega o programa
- **Complexidade:** alta pelo critério (enumeração de disco); a mudança é pequena, uma proteção por ponto
- **Versões:** lista desde a 2.12.158, ejeção desde a 2.12.164, conferência física desde a 2.12.167, botão desde a 2.12.24 e janelas do Explorer desde a 2.12.67.
  Corrigido na 2.12.171
- **Reincidência:** mesma causa do bug acima, em outros cinco pontos

## Sintoma (previsto, não observado)

| O Windows nega | O que acontece hoje | O que deveria acontecer |
|---|---|---|
| `godsend-backend.exe` | A lista falha com "Não foi possível procurar os pendrives e HDs conectados. Tire e coloque o dispositivo em outra porta USB..." | Usar o PowerShell, o plano B que já existe |
| `godsend-backend.exe` | A ejeção falha com "O Windows ou o antivírus bloqueou o acesso aos arquivos no dispositivo" | Usar o PowerShell |
| `godsend-backend.exe` | A conferência física depois de gravar vira leitura comum, que pode vir do cache | Usar o PowerShell, que lê sem cache |
| `net.exe` | O botão de preparar não libera e a tela diz "A preparação automática ainda não está disponível nesta versão" | Seguir: a tela nem usa a resposta |
| `powershell.exe`, depois de formatar | O preparo do Xbox 360 termina em erro com o pendrive já apagado | Seguir: a etapa só fecha janelas do Explorer |

## Causa raiz

A mesma do bug citado: no Node, `spawn` e `execFile` **lançam** na hora códigos como `EPERM`. Só `EACCES`, `EAGAIN`, `EMFILE`, `ENFILE` e `ENOENT` chegam pelo
evento `error` ou pelo callback. Dentro de um `new Promise`, o lançamento vira rejeição, e quem chama esperava "não deu, use o plano B".

- `windowsUsbDeviceService.ts::runNativeUsbViaGoCli` e `::runNativeUsbEjectViaGoCli`: prometem `null` e `unavailable`. Quem chama não tem `catch` em volta.
- `physicalFlashVerifier.ts::runNativeVerifyViaGoCli`: promete `null`. O `catch` de `verifyCriticalFilesPhysicalReadback` pula o PowerShell.
- `badAvatarUsbService.ts::isRunningAsAdmin`: `net session` sem `catch`. `tools:badavatar-is-admin` rejeita e `BadAvatarUsbPage.tsx` nunca recebe
  `preparationEnabled`. O campo `isAdmin` não é lido em nenhum ponto da tela.
- `fat32Format.ts::formatWindowsFat32`: o último `runCommand` não tem `catch`. O mesmo passo em `ntfsXboxFormat.ts` tem.

O servidor negado atinge os três primeiros de uma vez, porque é o mesmo programa: sem o servidor não há consulta por HTTP, e a segunda via é ele próprio.

## Evidência

- Telemetria, consultada em 2026-12-29: 3.453 erros do app desde 2026-07-09, 7 com `EPERM`. Quatro são o `spawn EPERM` do bug citado. Dois são
  `backend process error EPERM (exeExists=true rootExists=true)` (16736 e 16737, 2.12.150), com `Could not start backend (EPERM): spawn EPERM` no log. O sétimo é
  outro assunto.
- Os dois saíram com 81 s de diferença. Na 2.12.150 a lista ainda ia direto ao PowerShell; com o mesmo bloqueio, a da 2.12.170 falharia.
- Conversas de suporte: 2 clientes citaram "A preparação automática ainda não está disponível nesta versão", os dois com o detalhe "O arquivo da versão ativa do
  BadAvatar não foi encontrado". É outra causa. Com o `net.exe` negado não aparece detalhe nenhum.

Medido com a 2.12.170 e a abertura do programa negada por dublê (`ChildProcess.prototype.spawn` lançando `EPERM`):

| Chamada | Resultado |
|---|---|
| `enumerateSafeWindowsUsbDevices` | rejeita com `spawn EPERM`, sem tentar o PowerShell |
| `safelyEjectWindowsDrive` | rejeita com `spawn EPERM`, sem tentar o PowerShell |
| `verifyCriticalFilesPhysicalReadback` | `method: buffered-fallback`, `bypassedCache: false`, sem tentar o PowerShell |
| `tools:badavatar-is-admin` | rejeita com `spawn EPERM` |
| `readWindowsUsbDiskLayout`, com o PowerShell também negado | `null`, e uma pasta `godsend-ps-*` esquecida no Temp por tentativa |

## Conferido e certo

O app abre programas em 21 pontos (`spawn` e `execFile`, fora dos testes). Todos foram lidos. Além dos cinco acima:

`backendClient.ts::startGodsend`, `::forceKillProcessTree`, `autoUpdateService.ts` (as três formas de trocar o programa têm `try/catch`), `ntfsAclVerifier.ts`,
`xboxOneSeriesUsbService.ts::listUnassignedXboxUsbDisks` e `ntfsXboxFormat.ts` já tratam o lançamento. `diagnoseDrive` e `repairDrive` rejeitam, e é o certo:
são a própria ação que o usuário pediu. O mesmo vale para a janela de permissão da formatação. `listWindowsUsbDrives` e `createBadAvatarUsb`
(`badAvatarUsbService.ts`) não têm quem as chame.

## O que fazer

1. `runNativeUsbViaGoCli`, `runNativeUsbEjectViaGoCli` e `runNativeVerifyViaGoCli`: `.catch` na Promise, com a linha no log e o mesmo valor de "indisponível".
   Testes em `usbNativeWin32Provider`, `usbSafeEject` e `physicalFlashVerifier`.
2. `isRunningAsAdmin`: não conseguir perguntar vale como "não é administrador". Teste em `badAvatarHandlers`, com o serviço de verdade.
3. `formatWindowsFat32`: `.catch` no fechamento das janelas. Teste em `fat32FormatGuard`.
4. `windowsUsbDeviceService.ts::runPowerShell`: apagar a pasta temporária também quando a abertura é negada. Sem isso, o item 1 faria a lista deixar pastas no
   Temp a cada consulta num computador que nega tudo.

- **Descartado:** `try/catch` em volta de cada abertura. O `.catch` cobre o mesmo caso sem mexer no corpo, como nas correções anteriores.
- **Descartado:** tirar `isAdmin` da resposta. Seria menos código, mas muda o contrato do canal por um defeito que uma linha resolve.

## Correção (2026-12-30, 2.12.171)

Os quatro itens de "O que fazer", como planejados. O `AGENTS.md` ganhou a regra geral (diretriz 8), porque é a terceira versão seguida que corrige a mesma causa.

### Verificação

- Seis testes novos. Sem a correção, os seis falham com `spawn EPERM` ou com o resultado errado; com ela, passam.
- Sabotagem: sem a limpeza da pasta temporária, o teste dela acusa as duas pastas esquecidas.
- No Windows real, só com o programa do servidor negado e um HD USB ligado em `E:`: a lista achou o `E:` pelo PowerShell, e a conferência física saiu com
  `method: powershell` e `bypassedCache: true`. Com o `net.exe` negado: `preparationEnabled: true`.
- Dentro do Electron, no mesmo cenário, a lista achou o HD nas 3 vezes, em 4,7 a 7,0 s (o prazo do app para essa via é de 12 s ou mais). Sem negar nada, o teste
  `usb-enumeration-smoke.cjs` passou em 2,1 s, sem abrir o PowerShell.
- Com todos os programas negados: a lista tenta o PowerShell antes de falhar, a ejeção devolve a mensagem de tela em vez do erro cru, e nada sobra no Temp.
- Suíte completa: 776 testes em 89 arquivos. 775 passaram na rodada única. O outro (`autoUpdate`, "diagnóstico em copy-failed") depende de um bloqueio de 20 s
  e falhou com sete partes rodando ao mesmo tempo; sozinho passou 3 de 3.

### O que não foi provado

Nenhum computador que nega o programa foi usado: a negação é simulada. A ejeção não foi feita num dispositivo real, e o instalador da 2.12.171 não foi gerado.

## Critérios para fechar

- [x] Os testes falham antes da correção e passam depois
- [x] Com o programa do servidor negado, a lista acha um HD USB real
- [ ] 2.12.171 publicada
