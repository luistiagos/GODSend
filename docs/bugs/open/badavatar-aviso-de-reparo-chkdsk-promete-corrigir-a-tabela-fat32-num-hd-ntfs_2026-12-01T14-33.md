# Bug: na tela de preparo, o aviso "Sistema de arquivos com inconsistências" oferece o CHKDSK "para corrigir a tabela FAT32" num HD em NTFS, que o Xbox não lê de jeito nenhum

- **Detectado em:** 2026-12-01 14:33 (chamado #473 do painel, sessão `26311540142175@lid`, `XBOX360_AGENT`)
- **Origem:** print do cliente + leitura de `src/electron-app/renderer/components/BadAvatarUsbPage.tsx` (L648 e L681-700)
- **Classe:** UI confusa (dois caminhos oferecidos e só um serve)
- **Severidade:** P3 - Baixo. O cliente travou na escolha (*"Qual dos dois escolho"*) e o agente resolveu certo em 1
  turno. Seguindo o aviso, ele faria um CHKDSK inútil e continuaria com um HD que o Xbox não lê.
- **Complexidade:** baixa (texto e condição na UI)
- **Reincidência:** primeira vez

## Sintoma

Às 16:46 UTC de 2026-11-29, Companion 2.12.134, o cliente manda o print da tela de preparo (modo RGH) com dois
círculos à mão e pergunta *"Qual dos dois escolho"* **[208041]**. A tela mostra, ao mesmo tempo:

- `D:\ - JMicron Generic (465.8 GB)` · **`NTFS`** · `381.4 GB livres` · **`Pronto para uso`**;
- o aviso âmbar *"Sistema de arquivos com inconsistências — Use "Reparar (CHKDSK)" para corrigir a tabela FAT32
  preservando seus jogos, perfil e saves."*, com o botão **Reparar**;
- a opção **Formatar antes** (*"Opcional. Apaga tudo do dispositivo..."*).

O agente respondeu certo: *"Se não tiver nada importante nesse HD, marque Formatar antes. O Xbox 360 precisa de FAT32 e
o seu está em NTFS."* **[208042]**

## Evidência

- `Wpp_proccess` **208041** (descrição do print acima) e **208042** (resposta do agente).
- `BadAvatarUsbPage.tsx` L681: o aviso aparece com `selectedDevice.needsRepair || healthStatus === "Warning" ||
  /Repair|Need|Corrupt/.test(operationalStatus)`, **sem olhar o sistema de arquivos**. Em L686-687 o texto fixo fala
  em "tabela FAT32" e em preservar "jogos, perfil e saves".
- `BadAvatarUsbPage.tsx` L648: o rótulo é `deviceAllowed ? "Pronto para uso" : "Não pode ser usado"`. Ele diz que o
  dispositivo pode ser escolhido, não que já está pronto para o Xbox, mas aparece ao lado de `NTFS`.

## Causa raiz

Lida no código, não medida: o aviso de reparo foi escrito para pendrive FAT32 (BadAvatar). Ele é mostrado para qualquer
volume com sinal de saúde ruim, inclusive NTFS/exFAT, que só têm um caminho: formatar. **Não verificado:** por que o
Windows marcou este volume NTFS como `needsRepair`/`Warning`. Isso não muda o defeito.

## Escopo — o que NÃO é este bug

- O preparo que veio depois (com "Formatar antes") deu certo às 16:51. Não há dano.
- Os preparos que falharam às 22:56/22:58 estão no bug do modal "Formate o disco" (`retest/`, evidência do #473).

## Tarefas propostas

| # | o quê | onde | teste que prova |
|---|---|---|---|
| T1 | Fora de FAT32, não mostrar o aviso de CHKDSK. Mostrar no lugar: *"Este HD está em NTFS/exFAT, que o Xbox 360 não lê. Para usar, marque Formatar antes (apaga tudo)."* | `BadAvatarUsbPage.tsx` L681-700 | teste de componente ou snapshot: dispositivo `fileSystem: "NTFS"` + `needsRepair: true` → sem botão Reparar, com o texto de formatar; `FAT32` + `needsRepair` → aviso atual |
| T2 | Ao lado de NTFS/exFAT, trocar "Pronto para uso" por algo como "Precisa formatar para o Xbox" | `BadAvatarUsbPage.tsx` L648 | mesmo teste |

`renderer-dist` é versionado: depois de mexer no renderer, rodar o `vite build` e commitar os arquivos novos.
