---
tipo: prova
demandas: [pipeline-disc-layout-forca-content-em-disco-jogavel-mgsv-disc-2_2026-11-17T22-26]
depende_de: [TASK-0021]
integrado_em: 18239166caaca6c8993a958268ac133d1c950d68
---
# Aceitação de pipeline-disc-layout-forca-content-em-disco-jogavel-mgsv-disc-2_2026-11-17T22-26

Criada pelo motor do pipeline (execução 20261214-1244) quando a última task da demanda integrou (TASK-0021). Roda no ramo principal, com tudo integrado: o sintoma do doc da demanda não pode reproduzir pelo caminho do usuário. O resultado vai em `evidencias/aceitacao.md` da demanda (`resultado: passou` ou `reprovou`, `base: <sha testado>`); reprovada, o motor cria a task de correção na mesma demanda.

## Resultado (2026-12-14, lote 1)

**Passou.** Base testada `06e6c4f4`. Detalhes em `../../evidencias/aceitacao.md`; evidência bruta em
`C:\projects\.pg-xbox360\evidencia\20261214-aceitacao-TASK-0028\`.

- Controle positivo (base `3f8c9e0e12`, `lanes\cache-3f8c9e0e1275`): MGSV Disc 2 pelo Catálogo (GOD, pasta local)
  falha com `disco de instalacao sem o conteudo que a tabela de compatibilidade espera (TitleID=4B4E085E disco=1) ...
  raiz da ISO: master/, ... Default.xex ..., mgo_x360.xex ...`. Tarefa em `Error`, nada gravado.
- Lane (ramo principal): `DISC LAYOUT [... (Disc 2)]: TitleID=4B4E085E XEX declara disco=1, nome diz disco=2, a ISO
  nao tem content/ -> god`. Disc 1 e Disc 2 terminam `Ready`, com o GOD `00007000\1395B6F2` + `.data\` no destino e o
  content do Disc 1 em `00000002`.
- T3: `go test ./...` rc 0 (12 `ok`); `test:safety` 557/0. T4: sem erro novo.

## Observacoes

- O `dist\godsend-windows-x64.exe` da lane da Aceitação era de 14:18 e não tinha as tasks integradas depois
  (TASK-0022/0023). O `npm start` não recompila o backend, então foi preciso rodar o `build` do helper antes da T2.
  Sem essa conferência, a Aceitação provaria um backend diferente do ramo principal.
- Na base, a Fila mostrou ao usuário `O arquivo baixado veio incompleto ou danificado ... tentar novamente` para o erro
  de classificação do disco: o texto manda baixar de novo, o que não resolve. Não conferi como esse texto sai no ramo
  principal para um disco de instalação de verdade sem `content/` (GTA V Disco 1), então fica como hipótese.
- O roteiro esperava o GOD em `Content/0000000000000000/4B4E085E/00007000/`; o destino "Pasta no PC" grava em
  `Games\<TÍTULO> - <TitleID>\00007000\`. É o layout normal da pasta local, não é defeito.
