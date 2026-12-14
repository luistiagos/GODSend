---
tipo: implementacao
demandas: [badavatar-bloqueio-por-mais-de-uma-particao-manda-marcar-formatar-antes_2026-12-10T13-37]
depende_de: []
integrado_em: c094c9208fe2e4c89076e35e16cc242e9590fee4
---
# Bloqueio por mais de uma particao: trocar o texto que manda marcar "Formatar antes" (caixa desabilitada) por um caminho que o cliente consegue seguir

Bug: `docs/bugs/aberto/badavatar-bloqueio-por-mais-de-uma-particao-manda-marcar-formatar-antes_2026-12-10T13-37/` (leia a secao
"Planejamento" do doc antes de comecar).

## Objetivo

Com um pendrive/HD que tem mais de uma particao montada, `assessDeviceSafety` devolve `allowed: false` com o codigo
`MULTIPLE_MOUNTED_PARTITIONS`, e a tela BadAvatar USB mostra em vermelho o texto de `BLOCK_REASONS.MULTIPLE_MOUNTED_PARTITIONS`,
que manda **marcar "Formatar antes"**. Essa caixa esta desabilitada justamente porque o dispositivo nao passou na validacao
(`safeFormattingAvailable = formatAvailable && deviceAllowed && hasStableVolumeIdentity`). O cliente do chamado #569 ficou
~17 min sem saida e so destravou excluindo as particoes no Windows.

Decisao do planning (opcao (a) do doc): **so o texto muda**. O bloqueio continua: a politica de seguranca NAO passa a permitir
formatar esse disco (ver "Hipoteses descartadas" no doc).

## O que mudar

- `src/electron-app/renderer/components/BadAvatarUsbPage.tsx::BLOCK_REASONS` (entrada `MULTIPLE_MOUNTED_PARTITIONS`, L73):
  texto novo que
  1. **nao** cita "Formatar antes" (nem manda marcar caixa nenhuma);
  2. diz, em portugues simples, que por seguranca o app nao mexe num disco dividido em mais de uma unidade;
  3. da as duas saidas: usar outro pendrive/HD, **ou** juntar tudo numa unidade so pelo **Gerenciamento de Disco do Windows**
     (excluir os volumes deste pendrive/HD e criar um volume novo), avisando que isso **apaga o que esta nele**, e depois
     clicar em **Atualizar** (o botao que existe na tela);
  4. sem termo tecnico (particao/diskpart/MBR): regra do produto, `AGENTS.md` item 7 / linha ~250.
  Sugestao (o dev pode ajustar o texto, mantendo os 4 pontos): *"Este pendrive ou HD está dividido em mais de uma unidade e,
  por segurança, o app não mexe nele. Use outro pendrive ou HD, ou junte tudo numa unidade só: no Windows, abra o
  Gerenciamento de Disco, exclua as unidades deste pendrive ou HD e crie uma unidade nova (isso apaga tudo o que está nele).
  Depois clique em Atualizar."*
- Nao mexer em `infrastructure/deviceSafetyPolicy.ts` (o `reason` tecnico de la nao aparece quando o codigo tem entrada em
  `BLOCK_REASONS`; ver `blockReason`). Nao mexer no `XboxOneSeriesUsbPage.tsx` (o texto de la ja nao cita "Formatar antes").
- Comentario no codigo cita `[[badavatar-bloqueio-por-mais-de-uma-particao-manda-marcar-formatar-antes_2026-12-10T13-37]]`.
- `CHANGELOG.md` `## [Unreleased]` / `### Fixed` (sem subir versao, regra do manual).

## Teste que prova

`src/electron-app/tests/electron/badavatar-prepare-e2e.cjs`: **cenario 6** novo, no padrao do cenario 5 (driveQueue com um
dispositivo so, `mountBadAvatarPage`, "Xbox Bloqueado ou LT", "Avancar"):
- dispositivo `{ ...swappedToshiba, safety: { allowed: false, codes: ["MULTIPLE_MOUNTED_PARTITIONS"], reasons: ["O disco precisa possuir exatamente uma partição montada para o fluxo automático."] } }`;
- espera "Não pode ser usado";
- o texto vermelho aparece com "Gerenciamento de Disco" (regex) e a pagina NAO contem `Marque “Formatar antes”` nem
  `/Marque .Formatar antes./`;
- a caixa "Formatar antes" continua desabilitada (`page.getByRole("checkbox")` correspondente `isDisabled()` = true): o
  bloqueio de seguranca nao mudou;
- o botao "Preparar pendrive/HD" continua desabilitado.
Atualizar a linha final para "across all 6 scenarios".

Sem o fix (base), o cenario 6 falha na assercao do texto (a pagina mostra `Marque “Formatar antes” para juntar tudo`): e o
controle positivo.

## Plano de teste da task (modo lote: o dev valida sozinho)

- `build` do helper (compila `tsc` + `renderer:typecheck`) verde.
- `node src/electron-app/tests/electron/badavatar-prepare-e2e.cjs` -> "verified across all 6 scenarios", exit 0
  (Electron com `ELECTRON_RUN_AS_NODE` removido do env, como o proprio script ja faz; o `goto` tem 180 s de prazo).
- Regressao: `node --test src/electron-app/tests/unit/*.test.cjs` sem `fail` novo (inclui `deviceSafetyPolicy.test.cjs`,
  que continua exigindo `MULTIPLE_MOUNTED_PARTITIONS` com 2 particoes).

## Correcao (pipeline 20261214-1244, rodada 1)

- `src/electron-app/renderer/components/BadAvatarUsbPage.tsx::BLOCK_REASONS.MULTIPLE_MOUNTED_PARTITIONS`: texto novo, sem
  "Formatar antes" (caixa desabilitada nesse caso); diz que por seguranca o app nao mexe no disco, da as saidas (outro
  pendrive/HD ou Gerenciamento de Disco do Windows: excluir as unidades e criar uma nova, avisando que apaga tudo) e manda
  clicar em Atualizar. Politica de seguranca intacta.
- `src/electron-app/tests/electron/badavatar-prepare-e2e.cjs`: cenario 6 (texto com "Gerenciamento de Disco", sem
  `Marque “Formatar antes”`, checkbox "Formatar antes" e botao "Preparar pendrive/HD" desabilitados).
- `CHANGELOG.md` `[Unreleased]/### Fixed`.

## Validacao

- `python pipeline.py ... build --bug TASK-0016` -> rc 0 (tsc + renderer:typecheck).
- `node src/electron-app/tests/electron/badavatar-prepare-e2e.cjs` -> "E2E BadAvatar prepare flow verified across all 6 scenarios.", exit 0.
- `node --test src/electron-app/tests/unit/*.test.cjs` -> tests 556, pass 556, fail 0.

## Estado

Feito: fix, teste, CHANGELOG, validacao. Falta: `entregar --bug TASK-0016`.
