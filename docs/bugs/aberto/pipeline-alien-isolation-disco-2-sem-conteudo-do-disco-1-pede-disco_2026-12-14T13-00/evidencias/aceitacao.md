---
resultado: passou
base: 607200e4370b74e9b29fa4fd9099f1fb9697af2d
---
# Aceitacao de pipeline-alien-isolation-disco-2-sem-conteudo-do-disco-1-pede-disco_2026-12-14T13-00

Execucao 20261215-0214, lote 2, TASK-0045. Ramo principal do lote `607200e4` (TASK-0038 `4bdca834` + TASK-0044
`607200e4`), sem `sync`. Roteiro: `## Roteiro E2E` da demanda (reescrito pela TASK-0044, IA primeiro na prioridade).

Evidencia: `C:\projects\.pg-xbox360\evidencia\20261215-1447-aceitacao-TASK-0045\`. O harness `alien.cjs` usa Playwright
`_electron.launch` sobre o `main.js` da arvore. Ele faz pela UI: Home -> "Abrir catalogo de jogos" -> Configuracoes ->
desmarca "Modo Simplificado" -> botoes ▲ da "Prioridade das Fontes" -> "Baixar Jogos" -> filtro "Alien" -> card -> versao
-> "Entendi e quero baixar assim mesmo" -> "Pasta no PC". O dialogo de pasta foi stubado para uma pasta local vazia, e o
harness acompanha `GET /queue` ate o fim. Para cada passo ficam `<passo>-run.log`, `-backend-log.txt` (trecho do
`%APPDATA%\Electron\logs\godsend-server-2026-12-15.log`), `-queue-final.json`, os prints da janela e as listagens do destino
(`dest-*-files.txt`). Os destinos foram apagados depois de listados, porque somavam 43 GB.

O `userData` do app lancado pelo Playwright e `%APPDATA%\Electron`, e nao `xbox-360-companion-electron`. O `config.json`
de la (`{"lastUpdateCheck": 1797348963656}`) foi copiado para `config-Electron.json.orig` e devolvido no fim. O da pasta
`xbox-360-companion-electron` nao mudou.

## T2, controle positivo: base f295f846 (`lanes\cache-f295f84692d7`)

- Backend em execucao: `C:\projects\.pg-xbox360\lanes\cache-f295f84692d7\dist\godsend-windows-x64.exe` (`base-run.log`).
- Configuracoes pela UI: Modo Simplificado `true` -> desmarcado. Prioridade `Hugging Face, Internet Archive, Minerva` ->
  ▲ no Internet Archive -> `config.json` com `"simpleMode": false, "providerPriority": ["ia","huggingface","minerva"]`.
- Versao `Alien - Isolation (USA) (En,Fr,De,Es,It,Pt,Pl,Ru)` ("Incompleto — falta o disco 1"), com o aviso confirmado,
  para `dest-A-base`.
- Backend (`base-backend-log.txt`): `FALLBACK: Trying provider 'ia'`, depois `IA Download: ... (Disc 2).zip` (6259 MB),
  `MULTI-DISC INCOMPLETO [...]: faltando=[1]` e `FALLBACK SUCCESS: ia`.
- Fila: `Ready` "Gravado no dispositivo! — ATENCAO: faltou o disco 1 deste lancamento, que nao esta em nenhum catalogo
  disponivel. O jogo pode nao iniciar sem ele." (8 min).
- Destino (`base-dest-tree.txt`, `dest-A-base-files.txt`): `Games/Alien - Isolation - 5345085E/00007000/7D5B2F26*` (o GOD
  do Disco 2) e **nenhum** `Content/` (`ls Content`: `No such file or directory`).
- **O sintoma reproduziu:** e o "Pronto" sem o conteudo do Disco 1.

## T2 no ramo principal (lane wt-1, HEAD 607200e4)

- Backend em execucao: `C:\projects\.pg-xbox360\lanes\wt-1\dist\godsend-windows-x64.exe` (build do helper,
  `lane-build.txt`, rc 0; `renderer:build`, `lane-renderer-build.txt`).
- Mesmo caminho e mesma prioridade (`config.json` devolvido ao original antes; a UI refez os dois ajustes), para
  `dest-A-lane`.
- Backend (`lane-backend-log.txt`):
  - `FALLBACK: Trying provider 'ia'`, depois `IA Download: ... (Disc 2).zip` e `MULTI-DISC INCOMPLETO ... faltando=[1]`.
  - `FALLBACK ERROR: ia falhou para Alien - Isolation (USA) (...) (Disc 2): release incompleta: ... exige o conteudo de
    instalacao do Disco 1 em Content/0000000000000000/5345085E/00000002, que nao veio no arquivo baixado nem esta no
    destino (faltam 5345085E00000101, 5345085E00000102, 5345085E00000103, 5345085E00000104) — alternando provedor`.
  - `FALLBACK: Trying provider 'huggingface'`. O HF baixa a ZTM (8688 MB) e registra
    `MULTI-DISC [...]: conteúdo de instalação do Disco 1 gravado neste job (Content/0000000000000000/5345085E/00000002)`.
  - `FALLBACK SUCCESS: huggingface`.
- Fila: `Ready` "Gravado no dispositivo!", **sem** o aviso de disco faltando (29 min).
- Destino (`lane-dest-content.txt`, `dest-A-lane-files.txt`):
  `Content/0000000000000000/5345085E/00000002/5345085E0000010{1,2,3,4}` = 1612718080 / 1665073152 / 2216198144 /
  286470144. O jogo esta como XEX em `Games/Alien - Isolation (USA) (En,Fr, - 5345085E/DEFAULT.XEX`. **Nenhuma** pasta
  `00007000` (o GOD do ISO recusado nao foi gravado).
- **Sinal do sintoma ausente** (nao houve `FALLBACK SUCCESS: ia` sem `Content/`) e **comportamento certo presente**
  (recusa antes da conversao GOD, release com o Disco 1 entregue, os 4 pacotes no destino).

## Regressao direcionada (T3), lane

1. **Disco 1 Redump + companheiro** (`dest-B` nova, IA primeiro; `t31-*`), versao
   `Alien - Isolation (USA, Europe) (En,Fr,De,Es,It,Pt,Pl,Ru)`:
   - Disco 1: `FALLBACK SUCCESS: ia for ... (Disc 1) (Installation Disc)`, `Ready` "Gravado no dispositivo!".
   - `TRIGGER MULTI-DISC: Auto-enqueuing companion disc '... (USA, Europe) ... (Disc 2)'`. O IA casa o ISO `(USA) (Disc 2)`,
     `conteúdo de instalação do Disco 1 conferido no destino`, `FALLBACK SUCCESS: ia`, `Ready` sem aviso (18 min).
   - `t31-dest-content.txt`: os 4 pacotes `5345085E00000101..104`, com os mesmos nomes e tamanhos do T2. O conjunto do
     Redump bate com o medido (a prova 3 do planning, que nao tinha sido lida ate o fim). GOD em `Games/.../00007000`.
     **Passou.**
2. **`(USA) (Disc 2)` de novo na `dest-B`** (`t32-*`): `MULTI-DISC INCOMPLETO ... faltando=[1]` (o catalogo nao tem o
   par da mesma regiao), depois `conteúdo de instalação do Disco 1 conferido no destino` e `FALLBACK SUCCESS: ia`. `Ready`
   "Gravado no dispositivo!" sem aviso (8 min). **Passou.**
3. **Zip PT-BR** (`dest-C` nova; a UI devolveu a ordem padrao com ▲ no Hugging Face: `config.json`
   `["huggingface","ia","minerva"]`; `t33-*`). O card `ALIEN ISOLATION + DUBLAGEM PT BR + DLC` nao tem dialogo de versoes.
   - `FALLBACK: Trying provider 'huggingface'` (10926 MB), `1 payload(s) de disco de instalação encontrados`,
     `conteúdo de instalação do Disco 1 gravado neste job`, `FALLBACK SUCCESS: huggingface`, `Ready` "Gravado no
     dispositivo!" (11 min).
   - `t33-dest-content.txt`: os 4 pacotes com os mesmos tamanhos, mais os 8 DLC `LIVE` com nome de hash e o
     `TUTORIAL.txt`. Jogo em `Games/ALIEN ISOLATION + DUBLAGEM PT B - 5345085E/DEFAULT.XEX`. **Passou.**
4. **Testes do projeto na lane:**
   - `go test -count=1 ./...` em `src/server`: rc 0, todos os pacotes `ok` (`lane-go-test.txt`).
   - `npm --prefix src/electron-app run test:safety`: rc 0, 601 pass / 0 fail (`lane-test-safety.txt`).
   - **Passou.**

**T4 (logs):** nos trechos do backend da lane, a unica linha com `error` e o `FALLBACK ERROR: ia ... release incompleta`
esperado do T2. Nao ha `panic` nem erro novo.

## Fora do alcance

O boot do Alien no console sem pedir disco, com os 4 pacotes no HD, nao foi testado: nao ha console de teste.

Tambem nao rodou o `Error` com "Baixe tambem o Disco 1" pela UI. Ele so aparece quando todas as fontes se esgotam, e o HF
sempre resgata o Disco 2 com a ZTM. A prova dele e de unidade: `TestPlayableAlienDisc2WithoutInstallDiscIsRejected`,
`TestPlayableAlienISORequiresInstallContent` e `TestAlienIncompleteReleaseFallsThroughToTheNextSource`, dentro do
`go test ./...` verde.

## Tentativas descartadas (harness, nao o app)

- `tentativa1/`: a Home de boas-vindas nao tem barra de navegacao, e o botao "Configuracoes" nao foi achado.
- `tentativa2/`: no modo avancado o card se chama "Alien - Isolation", e a regex do card nao casou.
- `tentativa3/`: timeout de `page.screenshot` na Home; o print passou a ser nao fatal.

Nenhuma dessas tentativas chegou a enfileirar. Os `base-99-erro.png`/`base-erro-body.txt` sao de outro timeout de
print, ja depois do `FINAL` da base.
