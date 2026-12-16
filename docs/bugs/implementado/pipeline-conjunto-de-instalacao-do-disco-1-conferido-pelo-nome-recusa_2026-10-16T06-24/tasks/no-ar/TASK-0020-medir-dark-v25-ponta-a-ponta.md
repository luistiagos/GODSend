---
tipo: analise
demandas: [pipeline-conjunto-de-instalacao-do-disco-1-conferido-pelo-nome-recusa_2026-10-16T06-24]
depende_de: []
integrado_em: 0069be394d3bf6bd7c9ae338d3c0e675f66b7326
---
# Medir a GTA V MOD DARK V25 de ponta a ponta no origin/main (com o T2b de ebad21d) e registrar no doc do bug

## Objetivo

O conserto do bug (T2b) ja esta no `origin/main` desde `ebad21d` (2.12.150): `pipeline/companion_content.go::nameInstallSet`
chama `helpers/multi_disc.go::NameInstallSet`, que renomeia no scratch de extracao os 4 PIRS do Disco 1 que a DARK traz com
nome de hash de 42 digitos para `545408A70000000[0-3]`, escolhidos pelo cabecalho (magia, TitleID `545408A7`, tipo `0x2` e
nome STFS `gtav - partN` em `0x411`). O teste unitario existe (`services/pipeline/install_set_names_test.go`, com mutacao
feita na sessao do fix). **Falta a medicao de ponta a ponta com o arquivo real** (16,61 GiB do HuggingFace). Esta task e so
isso: medir e registrar. **Nao muda codigo.** Se a medicao falhar, registre a falha com o log e a classificacao; o conserto
vira outra task/bug (nao corrija aqui).

## Receita (a mesma da Definitive em 13/12, doc `pipeline-xex-com-default-xex-na-raiz-do-arquivo-nao-ve-o-content-ao-lado_2026-10-16T06-24`, secao "Medicao de ponta a ponta")

1. Rode o `build` do helper na sua lane (em background) e use o `dist/godsend-windows-x64.exe` DA LANE. Confira que o
   `src/server` da lane contem `ebad21d` (`git merge-base --is-ancestor ebad21d HEAD`).
2. Backend isolado (nao toca o slot de teste, o `userData` do Electron nem a porta 8080): `GODSEND_HOME=<scratch novo>`,
   `GODSEND_PORT=18433` (ou outra livre), `GODSEND_BIND_HOST=127.0.0.1`, `GODSEND_ERROR_REPORTING=0`; `cache/` de catalogo =
   copia do `cache/` da lane. Rode em background; feche so o PID que voce abriu.
3. Destino = pasta local **vazia** (fora de qualquer disco removivel; ha ~640 GB livres em C:). Nada de pendrive.
4. As chamadas que o Electron faz: `/register?...&mode=local&install_type=god&local_root=<pasta>` e
   `/trigger?...&source=huggingface&priority=huggingface,ia,minerva` com o jogo `GTA V MOD DARK V25 ( XBOX 360 RGH _ XPLOIT )`
   (confira o nome exato no catalogo `cache/` / `api/rom/list?system=xbox360rgh`). Acompanhe por `/status` e pelo log do
   backend. Sao ~16,6 GiB de download + extracao (~20-30 min): espere pela notificacao, sem `sleep` em primeiro plano.
5. Se a DARK nao estiver mais no catalogo, registre isso (com a prova da listagem) e encerre a task: o caso nao existe mais.

## Sinais (o que conta como verde)

- Log: `MULTI-DISC [...]: pacote do disco de instalação renomeado pelo cabeçalho: <hash> -> 545408A70000000N` (4 linhas) e
  `conteúdo de instalação do Disco 1 gravado neste job`; nenhum `release incompleta` nem `disco de instalação ... ignorado`.
- `/status` do jogo: `Ready` (`Gravado no dispositivo!`).
- Destino: `Content/0000000000000000/545408A7/00000002/` com `545408A70000000[0-3]` (2.146.643.968 / 2.147.262.464 /
  2.146.807.808 / 1.817.518.080 bytes; cabecalho `PIRS 545408A7 0x2 "gtav - part0..3"`), **as 12 DLC `LIVE`** da mesma pasta
  com os nomes de hash, nenhum PIRS com nome de hash sobrando, e o GOD jogavel em `Content/0000000000000000/545408A7/00007000/`.
- Controle negativo: nao repetir o download na base. O sintoma sem o fix ja esta provado pela mutacao do teste unitario
  (o teste reprova com `release incompleta: GTA V MOD DARK V25 exige ... (faltam 545408A700000000, ..., 545408A700000003)`).

## Registro

No doc do bug, secao nova `## Medicao de ponta a ponta da DARK V25 (<data>)`: sha do backend, tempos (download, extracao,
gravacao), linhas de log acima, listagem do destino com tamanhos e cabecalho, `/status` final; e o que falta (boot no console,
acao do dono). Evidencia (log do backend, listagem) em `C:\projects\.pg-xbox360\evidencia\<AAAAMMDD-HHMM>-<slug>\`. Apague o
scratch (`GODSEND_HOME`, destino) no fim: sao ~35 GB.

## Registro

Medido em 2026-12-14 (lane wt-4, `6c6e5a8c`, v2.12.150 com `ebad21d`): **verde**. DARK V25 pelo HuggingFace num destino local
vazio → `/status` `Ready — Gravado no dispositivo!` em ~19m50s (download 8m51s, verificação 37s, extração 5m15s, gravação ~4m45s).
Log com as 4 linhas `renomeado pelo cabeçalho: <hash> -> 545408A70000000N` e `conteúdo de instalação do Disco 1 gravado neste job`;
nenhum `release incompleta`/`ignorado`. Destino: `545408A70000000[0-3]` = `PIRS 545408A7 0x2 "gtav - part0..3"` com os tamanhos
esperados, 13 DLC `LIVE` (não 12: T4 contou uma a menos) com nome de hash, TU em `000B0000`, GOD em
`Games/GTA V - 545408A7/00007000/` (layout do gravador local de GOD, não `Content/.../00007000` como a receita dizia).
Detalhes na seção "Medição de ponta a ponta da DARK V25 (2026-12-14, TASK-0020)" do doc do bug; evidência em
`C:\projects\.pg-xbox360\evidencia\20261214-1435-TASK-0020-medir-dark-v25-ponta-a-ponta\`. Scratch apagado; backend encerrado.
Falta (dono): publicar a 2.12.150 e o boot no console.

## Observacoes

- T3 geral do doc (payload com conjunto de fato incompleto + DLC: as DLC da pasta sao descartadas junto,
  `companion_content.go::installCompanionDiscContent`, `continue` da L236) nao entra: nao ha release conhecida com esse
  formato (a DARK era o unico caso, resolvido pelo T2b; a PT-BR saiu do catalogo em `2d58c66`), e o descarte e de proposito
  (gravar o conjunto incompleto sobrescreveria uma instalacao completa no destino). Se aparecer uma release assim, vira bug.
