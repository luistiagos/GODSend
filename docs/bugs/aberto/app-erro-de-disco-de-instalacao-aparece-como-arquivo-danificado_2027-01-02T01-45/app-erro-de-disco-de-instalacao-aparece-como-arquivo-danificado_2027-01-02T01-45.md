# Erro de disco de instalacao sem content/ aparece ao cliente como "arquivo baixado veio incompleto ou danificado"

- **Origem:** achado lateral do pipeline em TASK-0078 (execução 20270101-2216)

Visto na Aceitacao TASK-0078 (execucao 20270101-2216), controle positivo na base `4307eb30e0`: o backend registrou
`FALLBACK FAILED [...]: huggingface: jogo nao encontrado no catalogo | ia: disco de instalacao sem o conteudo que a
tabela de compatibilidade espera (TitleID=5451086D disco=1): contentExtract: no content/ dir in ISO; raiz da ISO: ... |
minerva: Minerva torrent failed: Minerva sem fontes ativas ...`, e a Fila mostrou ao cliente
`O arquivo baixado veio incompleto ou danificado e nao pode ser aberto. Clique em tentar novamente para baixar uma copia nova.`
Evidencia: `C:\projects\.pg-xbox360\evidencia\20270102-0116-saints-row-disco-unico\base-backend-log.txt` l. 219-220,
`base-queue-final.json`, `base-07-fila.png`.

Causa provavel (lida, nao testada): `src/server/app/user_error.go`, bloco 6 ("Archive extraction"), casa a substring
`extract:` dentro de `contentExtract:` e devolve a mensagem de arquivo danificado; nenhuma das tres causas reais
(jogo fora do HF, ISO de disco de instalacao sem a arvore content/, Minerva sem seeders) e arquivo danificado.

Cenario: o cliente escolhe uma release cujo disco de instalacao veio sem `content/` (o erro continua de proposito
depois da TASK-0069: Full Package `(Disc 1) (DLC Installer)`, GTA V `(Disc 1) (Install)`, Dragon's Dogma
`(Install Disc)`...). O app baixa a ISO inteira (~7 GB), falha e diz "tente novamente para baixar uma copia nova";
cada nova tentativa baixa tudo de novo e falha igual, sem nunca dizer que falta o disco/conteudo certo.

Por que nao aqui: a demanda da TASK-0078 e o Saints Row de disco unico virar GOD, que passou; a mensagem ao cliente
para o erro que continua de proposito e outro simbolo (`app/user_error.go`) e outro comportamento, e a Aceitacao nao
corrige codigo.
