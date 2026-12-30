---
casador: {texto: "(TitleID=5451086D disco=1)", componente: "xbox-360-companion/pipeline"}
---

# Bug: Saints Row The Third (edição comum, um disco) baixa inteiro e é recusado como se fosse disco de instalação

- **Detectado em:** 2026-12-30 15:40 (UTC-3) (telemetria de produção)
- **Origem:** `xbox-360-companion/pipeline` (`src/server/services/pipeline/disc_layout.go::resolveISOInstallType`, `src/server/models/compat.go::DiscCompatTable`)
- **Errors (serviço):** 17947, 18899 (Saints Row The Third, agora); 16043, 16051 (o mesmo jogo, 2.12.143) e 16045 (Saints Row IV Japão, 2.12.143). 5 ocorrências
- **Classe:** falha funcional
- **Severidade:** P2 - Médio. O jogo é oferecido no catálogo, baixa inteiro e nunca instala por essa fonte.
- **Complexidade:** alta pelo critério do `docs/bugs/aberto/README.md` (multidisco)
- **Versões:** 2.12.143, 2.12.166 e 2.12.168. O código citado é o do HEAD `aed1d591`.
- **Reincidência:** mesma mensagem de [[pipeline-disc-layout-forca-content-em-disco-jogavel-mgsv-disc-2_2026-11-17T22-26]], outro caso: lá o
  nome do jogo trazia o número do disco e a correção depende disso; aqui o nome não traz número nenhum.

A triagem de 2026-12-23 fechou 16043, 16045 e 16051 como "release sem o outro disco, recusa por design". Estava errado: a lista da raiz
do disco traz o executável do jogo e nenhum `content/`. Foram reabertos no painel.

## Sintoma

```
ia: disco de instalacao sem o conteudo que a tabela de compatibilidade espera (TitleID=5451086D disco=1):
contentExtract: no content/ dir in ISO; raiz da ISO: cache/, AvatarAssetPack (13799424 B), $SystemUpdate/, AvatarAwards (610304 B),
nxeart (729088 B), default.xex (15880192 B), videos/
```

Título no catálogo: "Saints Row - The Third (USA, Europe)", sem "(Disc N)". No 18899 as outras fontes também falharam (Hugging Face não
tem o jogo; Minerva sem semeadores), e o cliente ficou sem o jogo.

## Causa raiz

- `compat.go:50` marca `{5451086D, disco 1}` como `content`. A nota da linha diz que ela vale para a **Full Package**. A edição comum
  tem o mesmo TitleID e o executável também declara disco 1. `compat.go:51` faz o mesmo com `4B4D07F6` (Saints Row IV, National Treasure).
- `disc_layout.go::resolveISOInstallType` resolve `content` pela tabela e então confere a ISO. Sem `content/`, o jogo só é salvo como
  GOD se o **nome** trouxer um número de disco diferente do declarado. Com `nameDisc == 0`, cai no erro da l. 72.

O próprio `docs/reference/multi-disc-compatibility.md` diz que a tabela é só uma dica antes do download e que a estrutura da ISO decide.

**Não medido:** a ISO não foi baixada; a conclusão de que é jogável vem da lista da raiz (`default.xex` de 15,1 MiB, `cache/`,
`videos/`). O 16045 (Saints Row IV) tem a mesma estrutura, com `default.xex` de 17,6 MiB.

## Como reproduzir

ISO de teste com `default.xex` válido (TitleID `5451086D`, disco 1), sem `content/`, e nome "Saints Row - The Third (USA, Europe)":
`resolveISOInstallType` devolve o erro. Os geradores de ISO estão em `disc_layout_test.go`.

## Tarefas propostas

1. `resolveISOInstallType`: quando só a tabela disse `content`, a ISO não tem `content/`, o executável é válido e o nome não traz número
   de disco, resolver `god`. Teste com os dois TitleIDs.
2. Manter o erro para discos de instalação de verdade: nome com "(Disc 1)" ou "(Install)" e sem `content/` (MGSV e GTA V). Os testes atuais cobrem o MGSV.

## Critérios para fechar

- [ ] A edição comum de Saints Row The Third vira GOD e abre no console
- [ ] Full Package, MGSV Disc 1 e GTA V Disc 1 seguem como hoje
