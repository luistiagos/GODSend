# O item de fila versionado no repo faz todo app dev de lane retomar um download de 15 GB do GTA 5 com destino E:\

- **Origem:** achado lateral do pipeline em TASK-0076 (execução 20270101-2216)

Esperado: o `npm start` de uma lane ou da cache do controle positivo abre o app com a fila vazia. O teste E2E só mexe no que o roteiro dele manda.

Observado (Aceitação TASK-0076, 2027-01-02): `pending_queue/e63712d1d9c4e8b1557b6086.json` está no git desde o commit `7d17a08d` (2026-12-26, mensagem `*`). `git ls-files pending_queue .godsend.lock` lista os dois. O item é `{"game":"GTA 5","state":"Processing",...,"connection":{"local_root":"E:\\","mode":"local",...}}`. Em todo `npm start`, o app retoma esse job, e quem roda o E2E não pediu nada disso:
- na cache `cache-4307eb30e049`, o app baixou os 15.414.198.016 bytes do `.source_hf.rar` para `Ready\GTA 5` em ~11 min (01:42-01:53) e marcou o download `complete`;
- na lane `wt-3`, baixou 71% (log do backend: `Download [GTA 5]: 71.2% (10470.9/14700.1 MB)`).

O destino do job é `E:\`, e hoje o `E:` desta máquina é o pendrive de teste (`USB DISK 2.0`, serial `247700023090`, rótulo `BADAVATAR`). Nesta rodada nada foi gravado no `E:`: nenhum arquivo com escrita nas últimas 3 h, e o app foi fechado antes da extração. Mas um E2E que deixasse o app aberto até o fim do download gravaria no pendrive sem o lock `C:\projects\.pendrive-teste-247700023090.lock`, o que o manual proíbe. Além disso, o download gasta ~15 GB de disco e de banda a cada launch.

Evidência: `C:\projects\.pg-xbox360\evidencia\20270102-0114-aceitacao-TASK-0076\` (`fila-afastada\` tem o item; logs do app dev em `%APPDATA%\xbox-360-companion-electron\logs\godsend-server-2027-01-02.log`).

Cenario: criar uma lane nova a partir de `origin/main` e rodar `npm start` nela (ou na cache do `deploy --at-base`): em segundos a Fila mostra "1" e o log do backend começa o `Download [GTA 5]`, gravando `Ready\GTA 5\.source_hf.rar` na árvore. O job é de destino local `E:\`. **Não medido:** o que ele grava no `E:` depois do download, porque fechei o app antes.

Conserto provável: `git rm --cached pending_queue/e63712d1d9c4e8b1557b6086.json .godsend.lock` e acrescentar `pending_queue/`, `pending_ftp/` e `.godsend.lock` ao `.gitignore`. O manual (`projeto.md`, "Modo dev") já diz que esses arquivos estão versionados por engano. O helper os trata como `gerados`, mas não impede que o job rode.

Por que nao aqui: não é desta demanda (envio dos scripts por FTP), e a Aceitação não muda código nem arquivos fora de `docs/`. Nesta rodada, a Aceitação afastou o item antes dos launches seguintes e o devolveu com `git checkout` no fim.
