---
fecha_por: dono
---
# Bug: na 2.12.149, o preparo com "Formatar antes" num HD de 500 GB formata em FAT32 e para em 22% com `ENOENT: scandir 'D:\'`, e a tela diz que o dispositivo "desconectou ou falhou"

- **Detectado em:** 2026-12-13 13:50 (chamado #585 do painel, sessão `182205548634238@lid`, `XBOX360_AGENT`)
- **Origem:** conversa de suporte + telemetria (erros 16427, 16499, 16540). Nenhum código aberto ainda.
- **Classe:** falha funcional (o preparo não termina)
- **Severidade:** P1 provisório. O cliente do #585 diz ter tentado *"umas 10 vezes"* e segue sem preparo; a mesma linha
  aparece em pelo menos dois outros aparelhos na 2.12.149 no mesmo dia.
- **Complexidade:** média a alta (causa não provada; envolve estado do volume logo após a formatação, só reproduz em hardware)
- **Reincidência:** defeito diferente de [[badavatar-modal-formate-o-disco-do-windows-no-preparo-acima-de-32gb_2026-11-28T23-20]]
  (ver Escopo).
- **Problema:** #58 (chamado #585)

## Sintoma, na ordem que o cliente viveu

- App **Xbox 360 Companion 2.12.149** (print `[235107]`), HD externo `D:\ — Mass Storage Device (465.8 GB)`.
- *"Já tentei transferir para o Hd umas 10 vezes mas não vai"* `[235064]`.
- Com "Formatar antes" marcada, a formatação termina (print `[235236]`: `FAT32 / 465.6 GB livres`), e o preparo para:
  *"A formatação já apagou o seu pendrive ou HD (D:), mas o preparo parou antes de terminar ... Não foi possível gravar
  no seu pendrive ou HD (D:) porque ele desconectou ou falhou no meio da cópia"* `[235237]`, `[235240]`. Cliente:
  *"Travou de novo"* `[235237]`.
- 2026-12-13 12:48 UTC, ainda sem solução: *"Conseguiram uma solução para a transferência para o Hd que está dando
  problema?"* `[236213]`.

## Evidência

- **Conta do cliente (2151):** sem erros na telemetria; não há log do aparelho dele.
- **Mesma assinatura em outros aparelhos, todos na 2.12.149** (relação com o #585 não provada):
  - `16427` (2026-12-12 20:20:48 UTC): `falha no preparo: modo=badavatar; formatar=true; unidade=D:\; fase=Verificando
    arquivos conflitantes na raiz do dispositivo… (22%); ENOENT: no such file or directory, scandir 'D:\'`. 0,3 s antes,
    `enumeracao fisica encontrou 1 unidade(s): D:\`, e antes `layout do disco: MBR ... tipo 12 ... FAT32, 500105740288
    bytes -> o Xbox 360 le`.
  - `16499` (2026-12-13 06:03:56 UTC): mesma linha, `unidade=D:\`, 22%.
  - `16540` (2026-12-13 15:08:41 UTC): mesma fase, `unidade=G:\`, depois de uma formatação cancelada por falta de
    elevação; pode ser outro caso.
- Mesma assinatura que o preparo 3 do chamado #473 (telemetria 15145, Companion 2.12.134), que na época foi anexado
  como evidência do bug do modal.

## Hipóteses — nenhuma verificada

1. Depois da formatação, o volume é desmontado e remontado (Windows/`ShellHWDetection` religado no `finally` do fix
   `dbade1f`, ou o próprio `fat32format`). A enumeração vê `D:\` e o `scandir` chega antes de o sistema de arquivos estar
   montado. Medir: o instante do `Resume-ShellHardwareDetection` contra o do `scandir` no log `APP_BADAVATAR` completo.
2. Um processo de fora (o diálogo do Windows, um antivírus, o Explorer) toma o volume no meio. Medir: o estado do volume
   (`Get-Volume`) no instante do erro.
3. Problema do HD ou do cabo/USB do cliente. Contra: 2 a 3 aparelhos com a mesma fase e a mesma porcentagem no mesmo dia.

O que falta: o log `APP_BADAVATAR` completo de uma falha real (de preferência do cliente do #585) e a reprodução num HD
> 32 GB com "Formatar antes".

## Escopo — o que NÃO é este bug

- Não é o modal "Formate o disco" desfazendo o FAT32: no #585 o volume ficou em FAT32 (`[235236]`), que é o que o fix
  `dbade1f` (2.12.138) promete. Por isso aquele doc não foi reaberto (a condição de reabertura dele é `lstat UNKNOWN` com o
  volume **fora** de FAT32).
- Não é o lado do agente: ele escalou corretamente depois do erro na 2.12.149 (`[235239]`, `[235242]`).

## Tarefas propostas / Próximos passos

- T1: obter o log `APP_BADAVATAR` de uma falha com a assinatura acima e provar a causa (hipóteses 1 e 2).
- T2: corrigir conforme a causa (ex.: esperar o volume ficar montado e legível antes do `scandir`, com nova tentativa).
- T3: a mensagem *"desconectou ou falhou no meio da cópia"* é imprecisa quando o HD continua listado; trocar pelo que a causa provar.
- T4: reproduzir num HD > 32 GB real com "Formatar antes" na versão corrigida, sem a falha a 22%.
