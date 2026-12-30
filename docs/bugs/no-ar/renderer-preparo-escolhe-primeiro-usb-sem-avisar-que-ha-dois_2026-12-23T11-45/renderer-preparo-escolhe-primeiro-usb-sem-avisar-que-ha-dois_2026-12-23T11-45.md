---
fecha_por: dono
movido_por: agente - 2026-12-30 - "publicado/2.12.168 contem a correcao (7d17a08d); movido com a autorizacao do dono"
versao_minima: 2.12.168
---
# Bug: com dois dispositivos USB no PC, a tela de preparo escolhe sozinha o primeiro permitido e não avisa; o cliente prepara um e leva o outro ao Xbox

- **Detectado em:** 2026-12-23 11:45 (UTC-3) (chamado #635 do painel, sessão `72511949672494@lid`, `XBOX360_AGENT`)
- **Origem:** conversa de suporte + leitura de `src/electron-app/renderer/components/BadAvatarUsbPage.tsx::refreshDrives` e do bloco "Dispositivo conectado", e de `src/server/infrastructure/usb/usb_windows.go::probeWindowsDrive`
- **Telemetria:** conta 3684, nenhum erro (`chamado.py memoria 635`: `sem_erros itens=0`). Esperado: para o app os dois preparos deram certo.
- **Classe:** falha funcional / diagnóstico
- **Severidade:** P1 - Alto. Dois preparos completos (~16 min cada) em duas noites, Xbox nunca ativado, cliente pediu atendimento humano.
- **Complexidade:** baixa (seleção e texto na tela React; os dados já chegam ao renderer)
- **Versões:** 2.12.165 (`[250639]`) e 2.12.166 (`[253038]`). O código da árvore 2.12.167 (não publicada) mantém o comportamento.
- **Problema:** #88
- **Reincidência:** primeira vez como causa própria. Não é [[badavatar-lista-de-dispositivos-mostra-so-o-pendrive-e-omite-o-hd-externo_2026-10-09T00-00]] (lá faltava item na lista).

## Sintoma, na ordem que o cliente viveu

1. Preparou o "pendrive de 14 GB" com "Formatar antes": "Pronto!" e "Pendrive ejetado com segurança!" (`[250776]`, `[250903]`).
2. Xbox sem `ABadAvatar`, dispositivo USB vazio (`[250871]`, `[250880]`). No PC, `E:` vazia, só com um arquivo `name` (`[250889]`, `[250916]`).
3. Na noite seguinte, 2.12.166: mesma sequência, com os arquivos conferidos em `D:` antes de ejetar (`[253098]`) e `E:` vazia depois (`[253176]`).

## Evidência: são dois dispositivos

Horários em UTC. As fotos não ficam guardadas; a fonte é a descrição automática gravada em `Wpp_proccess`.

| ids | `D:` (o que o app preparou) | `E:` (o que o cliente carrega) |
|---|---|---|
| `[250709]`, `[253055]` / `[253246]` | "Generic Flash Disk", 14.6 GB | Avast: "SanDisk Cruzer Blade USB Device" |
| `[250889]`, `[250917]` | ausente (já ejetada) | 14,3 GB livres de 14,3 GB |
| `[253055]` | antes do 2º preparo ainda tinha "Desbloqueio BadAvatar encontrado": **reteve** o 1º preparo | - |
| `[253098]` | `BADAVATAR (D:)` com todas as pastas | aparece **ao mesmo tempo** no menu lateral |
| `[250916]`, `[253176]` | formatada nas duas noites | o arquivo `name` **sobreviveu às duas formatações** |
| `[253234]`, `[253240]` | ausente (ejetada) | some e volta quando o cliente tira e põe o pendrive dele |

`Generic` / `Flash Disk` são os campos Vendor/Product do próprio dispositivo (`probeWindowsDrive`), não um texto genérico
do app: os textos de reserva são "Dispositivo USB removivel" e "Disco USB externo".

O cliente afirma ter um pendrive só (`[253166]`, `[253269]`). Coerente com `D:` ser algo esquecido no PC (porta traseira,
hub, leitor): depois do "Ejetar" ele some do Windows mesmo continuando plugado. **Falta identificar fisicamente o `D:`.**

## Causa raiz

`refreshDrives` escolhe `nextDrives.find((drive) => drive.safety?.allowed)`, o primeiro permitido, sem ação do usuário.
O `<select>` fechado mostra só esse item e nada na tela diz que há outros. Igual no `HEAD` (2.12.166, linhas 173-174) e na
árvore de trabalho (linhas 183-189). Com "Formatar antes", o app também pode **apagar** o dispositivo que o cliente não
percebeu estar selecionado.

Não provado: que `E:` estava na lista do app na hora do preparo (não há log do cliente nem print do menu aberto).

## Escopo: o que NÃO é este bug

- Perda de gravação, cache do Windows ou pendrive falso: `D:` reteve os arquivos de uma noite para a outra. A hipótese do
  backlog `confiabilidade-preparo-usb-verificacao-fisica-e-abertura_2026-12-22.md` não explica o #635, e a 2.12.167 não o corrige.
- [[badavatar-perfil-do-exploit-nao-aparece-na-tela-de-perfis_2026-09-23T15-20]]: aqui o perfil não apareceu porque o Xbox recebeu outro pendrive.

## Tarefas propostas

1. `BadAvatarUsbPage.tsx`: com mais de um dispositivo permitido, não pré-selecionar; exigir a escolha e mostrar nome, tamanho e rótulo de todos.
   Teste: dois permitidos, seleção vazia e preparo bloqueado; um permitido, comportamento atual.
2. Na mesma tela, na conclusão: dizer o nome do dispositivo preparado e, se houver outro USB, avisar qual levar ao Xbox.
3. Conferir `XboxOneSeriesUsbPage.tsx`, que tem fluxo parecido (não aberto nesta triagem).

## Correção (2026-12-23, v2.12.167)

- **Lógica compartilhada (`src/electron-app/infrastructure/usbPreparationSelection.ts`):**
  - `resolveUsbDriveSelection`: com mais de 1 dispositivo permitido/elegível, não pré-seleciona (`selectedKey = ""`) e limpa pré-seleção automática caso um 2º dispositivo permitido apareça em um refresh posterior; preserva apenas seleções manuais cujo item continue presente; com exatamente 1 permitido (ou 0 permitidos e 1 bloqueado), mantém o comportamento atual.
  - `describeUsbDevice`, `createPreparedUsbSnapshot` e `collectOtherUsbSummaries`: formatam letra/raiz, fabricante + modelo (sem duplicar prefixo), tamanho e rótulo de volume, e calculam com segurança os demais dispositivos USB conectados excluindo o preparado (inclusive quando um disco sem letra no Xenia ganha letra após a formatação).
- **T1 + T2 (`src/electron-app/renderer/components/BadAvatarUsbPage.tsx`):**
  - Com 2+ dispositivos permitidos, exibe alerta âmbar e lista aberta (`role="radiogroup"`) mostrando letra, nome, tamanho, rótulo (`Sem rótulo` quando vazio), sistema de arquivos, espaço livre e status de todos os dispositivos; mantém `"Preparar pendrive/HD"` e `"Formatar antes"` bloqueados até o usuário clicar no dispositivo desejado. Com 1 permitido, preserva a pré-seleção automática e o fluxo atual.
  - Na conclusão do preparo, salva snapshot do dispositivo preparado (atualizado após o refresh pós-preparo para refletir novo rótulo pós-formatação), destaca **"Dispositivo preparado: …"** e, quando há outro dispositivo USB no PC, exibe alerta âmbar orientando levar ao Xbox 360 apenas o dispositivo preparado e não confundir com o outro — informação preservada mesmo depois de clicar em **Ejetar pendrive com segurança**.
- **T3 (`src/electron-app/renderer/components/XboxOneSeriesUsbPage.tsx`):**
  - Confirmado o mesmo problema em `refreshDevices` (agravado por `"Formatar em NTFS"` vir marcado por padrão). Aplicada a mesma proteção contando volumes montados permitidos (`safety.allowed === true`) + discos sem letra graváveis (`!isReadOnly`), corrigido `formatRequired` quando não há seleção, adicionada lista aberta com nome/tamanho/rótulo de todos os dispositivos e resumo + aviso de outro USB na conclusão e após a ejeção.

### Verificação (`v2.12.167`)

- `npm --prefix src/electron-app run test:safety` (`tsc` + `renderer:typecheck` + **705/705** testes unitários, incluindo **10/10** em `src/electron-app/tests/unit/usbPreparationSelection.test.cjs`): **PASS**.
- `npm --prefix src/electron-app run renderer:build` (`tsc --noEmit -p renderer/tsconfig.json` + `vite build`): **PASS**.
- `node src/electron-app/tests/electron/badavatar-prepare-e2e.cjs` (Electron 42 real, **8/8** cenários, cobrindo 2 permitidos em `BadAvatarUsbPage` com seleção vazia/preparo bloqueado, seleção de `E:\`, conclusão com nome + aviso sobre `D:\`, ejeção mantendo aviso, e `XboxOneSeriesUsbPage` com 2 permitidos e com 1 permitido; `pageErrors=0`): **PASS**.
