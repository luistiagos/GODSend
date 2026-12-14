---
tipo: implementacao
demandas: [badavatar-ajuda-17559-manda-formatar-pendrive-sem-avisar-que-apaga-os_2026-11-22T16-45]
depende_de: []
integrado_em: d0d86bcdfb271ee9fd00bb42a0a46ed7c17b7387
---
# Ajuda dos avatares cinzas: o passo "Prepare o pendrive" avisa para usar outro pendrive e o limite de 32 GB do Windows

## Objetivo

Na tela de preparo do BadAvatar (Xbox Bloqueado ou LT), o `<details>` "Como corrigir os avatares cinzas (instalar
dados de avatar/Kinect)?" manda, no passo 3, *"Formate um pendrive em FAT32 e extraia o ZIP direto na raiz dele"*.
Um cliente formatou o único pendrive (o do BadAvatar, 128 GB, com 12 jogos) e perdeu tudo; o Windows nem ofereceu
FAT32 nesse tamanho. Ver o doc do bug (Sintoma, Planejamento).

## O que mudar

`src/electron-app/renderer/components/BadAvatarUsbPage.tsx::BadAvatarUsbPage`, `<li>` que começa com
`<strong>Prepare o pendrive:</strong>` (linha ~860, dentro do `<details>` das linhas ~837-867). O novo texto, em
português simples para o leigo (`AGENTS.md`, item 7), tem de dizer:

1. Use **outro pendrive**, não o que você preparou para o BadAvatar: formatar **apaga tudo** dele, inclusive os jogos
   baixados e os arquivos do BadAvatar.
2. O Windows só formata em **FAT32** pendrives de **até 32 GB** (Explorador de Arquivos > botão direito no pendrive >
   Formatar > Sistema de arquivos: FAT32). Acima disso ele só oferece exFAT ou NTFS, que o Xbox 360 não lê (mostra
   "Não Formatado"): use um pendrive de até 32 GB.
3. Se você só tem o pendrive do BadAvatar, não o formate antes de copiar para o computador o que quer guardar.
4. Mantém o que já existe: extrair o ZIP direto na raiz; `$SystemUpdate` na raiz (ex.: `E:\$SystemUpdate`), não
   dentro de `SystemUpdate_17559_USB`; manter o nome com um cifrão.

Pode quebrar em dois `<li>`/parágrafos se ficar mais legível; destaque o aviso de perda de dados (ex.: `<strong>`).
**Não** escreva que dá para copiar o `$SystemUpdate` no pendrive do BadAvatar sem formatar, nem que dá para formatar
o segundo pendrive pelo "Formatar antes" do Companion ou pelo Xbox: nada disso foi provado (doc, Hipóteses
descartadas). Comentário no código cita `[[badavatar-ajuda-17559-manda-formatar-pendrive-sem-avisar-que-apaga-os_2026-11-22T16-45]]`.

Arrastes no mesmo commit:
- `docs/features.md` linha ~156 ("Grey avatars on a stock/LT console"): acrescentar que o passo avisa para usar outro
  pendrive (formatar o do BadAvatar apaga os jogos) e o limite de FAT32 ≤ 32 GB do Windows (doc-sync).
- `CHANGELOG.md`, `## [Unreleased]` > `### Fixed` (não reservado: `merge=union`), com o porquê e o link do doc do bug.

## Teste que prova

Novo `src/electron-app/tests/unit/badAvatarGreyAvatarHelp.test.cjs` (padrão de `tests/unit/confirmDialog.test.cjs`:
`fs.readFileSync` do `.tsx` + regex). Isolar o trecho do `<details>` dos avatares cinzas (do `summary` "Como corrigir
os avatares cinzas" até o `</details>` seguinte) e afirmar que ele:
- contém "outro pendrive";
- avisa que apaga (regex `/apaga/i`) os jogos (`/jogos/`);
- cita "32 GB";
- ainda contém `$SystemUpdate` e "raiz";
- não contém mais a frase solta "Formate um pendrive em".
Vermelho na base, verde com o fix.

## Plano de teste da task

- Offline: `node --test src/electron-app/tests/unit/badAvatarGreyAvatarHelp.test.cjs` verde;
  `npm --prefix src/electron-app run test:safety` sem `fail` novo (inclui `renderer:typecheck`); build do helper verde.
- E2E (Aceitação): roteiro do doc da demanda (tela de preparo, Xbox Bloqueado ou LT, abrir o `<details>` dos avatares
  cinzas, ler o passo 3).

## Correcao (pipeline 20261214-1244, rodada 1)

- `src/electron-app/renderer/components/BadAvatarUsbPage.tsx::BadAvatarUsbPage`, `<li>` "Prepare o pendrive" do
  `<details>` "Como corrigir os avatares cinzas": troca "Formate um pendrive em FAT32 e extraia..." por tres partes
  (separadas por `<br />`): (1) use **outro pendrive**, nao o do BadAvatar; **formatar apaga tudo** (jogos baixados e
  arquivos do BadAvatar); se so tem o do BadAvatar, nao formate antes de copiar para o computador o que quer guardar;
  (2) o Windows so formata **FAT32** ate **32 GB** (caminho no Explorador); acima so exFAT/NTFS, que o Xbox mostra
  como "Nao Formatado": use um de ate 32 GB; (3) depois extraia o ZIP na raiz, `$SystemUpdate` na raiz, um cifrao
  (texto anterior mantido). Comentario JSX cita `[[badavatar-ajuda-17559-...]]`. Nada sobre usar o pendrive do
  BadAvatar sem formatar, "Formatar antes" do Companion ou formatar pelo Xbox (Hipoteses descartadas).
- Teste novo `src/electron-app/tests/unit/badAvatarGreyAvatarHelp.test.cjs` (isola o trecho do summary ate o
  `</details>` seguinte; 4 asserções do plano).
- `docs/features.md` ("Grey avatars on a stock/LT console") e `CHANGELOG.md` (`[Unreleased]` > `### Fixed`).
- Commit: `15cb2902`. Plano de teste da task inalterado.

## Validacao

- `node --test src/electron-app/tests/unit/badAvatarGreyAvatarHelp.test.cjs` -> com o fix: 4 pass / 0 fail.
  Na base (`f20bd542`, componente via `git show` numa pasta temporaria, mesmo teste): 1 pass / 3 fail (outro
  pendrive+apaga+jogos, 32 GB, "Formate um pendrive em"; o de `$SystemUpdate`/raiz passa nos dois, e regressao).
- `python <helper> build --bug TASK-0017` -> rc 0 (3 binarios Go verificados, `tsc`, `renderer:typecheck`).
- `npm --prefix src/electron-app run test:safety` -> rc 0, 556 tests / 556 pass / 0 fail. (Rodado antes do build,
  com `dist/` so com `tools/`: 1 fail em `verify-go-binaries expand('windows-all')`, que precisa dos binarios em
  `dist/`; ambiente, sumiu depois do build.)

## Estado

- Feito: fix, teste, features.md, CHANGELOG (`15cb2902`); validacao verde.
- Falta: `entregar --bug TASK-0017`.
