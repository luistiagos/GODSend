# Alien: Isolation: o disco jogavel e entregue sem conferir o conteudo de instalacao do Disco 1 e o console "pede disco"

- **Origem:** achado lateral do pipeline em pipeline-gta5-multidisco-termina-pronto-e-nao-inicia-no-console_2026-10-15T15-40 (execução 20261214-1244)

- **Severidade:** P2 - Medio (um titulo; o cliente recebe "Pronto" e o jogo pede o disco no console)
- **Complexidade:** alta (multidisco)

## Sintoma

Cliente do bug de origem (sessao `161091405496378@lid`, 15/10, msg 143512/143514): *"alien isolation nao abre"*,
*"O primeiro ali pede disco"*. Nenhum erro de Alien na telemetria da versao dele (Evidencia 3 do doc de origem).

## O que se sabe (codigo e catalogo, 2026-12-14)

- `src/server/models/compat.go:26`: `{0x5345085E, 1}: {InstallType: "content"}` — o Disco 1 e tratado como disco de
  conteudo quando ele mesmo e baixado.
- `models/compat.go::mandatoryInstallDiscs` (L446) so tem o GTA V (`545408A7`). O Alien saiu dela na correcao
  2.12.102 porque o conjunto de pacotes nao foi verificado; o `AGENTS.md` proibe acrescentar titulo sem o conjunto
  exato. Sem a entrada, `requireInstallContent` nao confere nada e o Disco 2 do Alien vai a "Pronto" com ou sem o
  conteudo do Disco 1 no destino.
- Tabela do Iso2God (r4dius): *"Alien Isolation — Disk 1 — Extract ISO and copy content\0000000000000000\5345085E\00000002
  directory to HDD"*.
- Catalogos empacotados: `cache/minerva_xbox360.json` tem o par `Alien - Isolation (USA, Europe) (...) (Disc 1)
  (Installation Disc)` + `(Disc 2)`, e tambem `Alien - Isolation (USA) (...) (Disc 2)` sem Disco 1 da mesma regiao;
  `cache/xbox360.json` tem o `(USA) (Disc 2)`. Para o `(USA)`, `recordReleaseCompleteness` so avisa que falta o
  Disco 1 (`docs/reference/multi-disc-compatibility.md:46`). HuggingFace: `ALIEN ISOLATION + DUBLAGEM PT BR + DLC
  ( XBOX 360 RGH ).zip` (10,67 GiB) nunca foi inspecionado.

## Cenario

Usuario baixa o Alien: Isolation `(USA) (Disc 2)` (IA) ou o zip PT-BR do HuggingFace para o HD; o Companion termina
"Pronto" e grava so o disco jogavel; no console o jogo pede o disco (sem o `Content/0000000000000000/5345085E/00000002`
do Disco 1 no HD).

## O que falta (antes de qualquer codigo)

1. Medir o conjunto de pacotes do Disco 1 `(USA, Europe) (Installation Disc)`: nomes dos arquivos em
   `content/0000000000000000/5345085E/00000002`, TitleID/tipo/nome STFS (`0x360`, `0x344`, `0x411`) e tamanhos — como
   o T1 do bug de origem fez com o GTA V (ISO do IA exige login; o app tem o login compartilhado).
2. Inspecionar o zip PT-BR do HuggingFace por HTTP Range (traz o conteudo do Disco 1? o `default.xex` e do Alien?).
3. Com o conjunto verificado: voltar o Alien a `mandatoryInstallDiscs` (com `Titles`) e decidir o casamento do
   `(USA) (Disc 2)` com o Disco 1 `(USA, Europe)`.

## Origem / por que nao no bug de origem

Cenario: usuario baixa o Alien: Isolation `(USA) (Disc 2)` ou o zip PT-BR do HuggingFace para o HD; a Fila diz
"Pronto" e o console pede o disco.

Por que nao aqui: o bug de origem (GTA V) corrige a reavaliacao do disco jogavel quando a tarefa do
Disco 1 termina mal; o Alien nem chega a essa regra porque nao esta em `mandatoryInstallDiscs`, e o conserto depende
de medir um conjunto de pacotes que ninguem mediu (download de varios GB com login) — nao e previsivel o bastante
para entrar como variante irma no plano.
