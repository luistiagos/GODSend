# Release com marcador "(Disque N)" (frances) nao e reconhecida como multidisco: o Disco 2 nao e enfileirado junto e nao ha aviso de release incompleta

- **Origem:** achado lateral do pipeline em pipeline-xex-com-dois-discos-jogaveis-no-mesmo-arquivo-grava-so-o-disco-1_2026-10-29T18-19 (execução 20261214-1244)

Prioridade: P2 — o cliente instala so o Disco 1 de uma release francesa/canadense e o console pede o Disco 2.

- **Detectado em:** 2026-10-29 (registrado no bug `pipeline-xex-com-dois-discos-jogaveis-no-mesmo-arquivo-grava-so-o-disco-1_2026-10-29T18-19`, secao "Achado fora do escopo"); confirmado no codigo em 2026-12-14 (codigo da 2.12.150, `3f8c9e0e`).
- **Origem:** `src/server/models/compat.go::ExtractDiscInfo` — `discTagPattern` (L67) e `discTrailingPattern` reconhecem so `disco|disc|disk|dvd|cd`.
- **Classe:** fail (release multidisco entregue pela metade, sem aviso)
- **Complexidade:** media (regex + testes em `models`; consumidores do multidisco: `models.FindCompanionDiscs`, `interfaces/http/handlers.go::enqueueCompanions`, `recordReleaseCompleteness`)

## Sintoma

No catalogo (cache IA/Minerva, `src/server/cache/xbox360.json` e `minerva_xbox360.json`) ha releases nomeadas com o marcador frances:

```
Mass Effect 2 (Canada) (Disque 1) / (Disque 2)
Fallout ... New Vegas - Ultimate Edition (France) (Disque 2)
The Elder Scrolls V - Skyrim - Legendary Edition (France) (Disque 2)
... (Disque 1) (8 nomes distintos com "(Disque N)" nos dois caches)
```

Esses pares aparecem como jogos soltos: escolher o Disco 1 nao enfileira o Disco 2 e nao aparece o aviso de release incompleta.

## Evidencia (codigo)

`compat.go` L67:
`discTagPattern = (?i)\s*[\(\[]\s*(?:disco|disc|disk|dvd|cd)\s*([0-9]+)...`
`discTrailingPattern = (?i)\s+[-_]?\s*\b(?:disco|disc|disk|dvd|cd)\s*([0-9]+)\b`

Nenhum dos dois casa `(Disque 2)`. `ExtractDiscInfo("Mass Effect 2 (Canada) (Disque 2)")` sai com `IsMultiDisc == false`, `DiscNumber == 0`, entao `FindCompanionDiscs` nao acha companheiro e `recordReleaseCompleteness` retorna cedo. (`discSubtitlePattern` ja conhece `disque de jeu`, mas so como subtitulo.)

## Como reproduzir

1. Teste de unidade: `models.ExtractDiscInfo("Mass Effect 2 (Canada) (Disque 2)")` -> esperado `DiscNumber 2, IsMultiDisc true, ReleaseTitle "Mass Effect 2 (Canada)"`; hoje `IsMultiDisc false`.
2. No app: Catalogo, buscar "Mass Effect 2 (Canada) (Disque 1)", instalar com destino local -> a fila recebe so o Disco 1 (sem o Disco 2 nem aviso).

## Resolucao sugerida

Incluir `disque` nas alternativas de `discTagPattern` e `discTrailingPattern` (cuidando para nao casar `disque de jeu` como numero), com teste de tabela em `models` e conferencia de que `FindCompanionDiscs` agrupa o par do Mass Effect 2 (Canada).

Cenario: Cliente escolhe "Mass Effect 2 (Canada) (Disque 1)" no catalogo; o app grava so o Disco 1, termina "pronto" e o console pede o Disco 2.

Por que nao aqui: O bug de origem e de layout do arquivo (dois discos jogaveis no mesmo RAR, `helpers.FindXEXFolder`), ja corrigido na 2.12.119/120; este e outra causa (parse do nome do catalogo em `models/compat.go`), com outro conserto e outro teste.
