# Aceitação em lote roda o backend Go antigo da lane: o `npm start` não recompila o `dist/godsend-windows-x64.exe`

- **Origem:** achado lateral do pipeline em TASK-0077 (execução 20270101-2216)

Visto na Aceitação TASK-0077 (execução 20270101-2216, lane `wt-4`, 2027-01-02).

- O manual (`.pipeline/projeto.md`, seção Teste (E2E)) manda provar o ramo principal com `npm start` na lane. O `npm start`
  é `renderer:build` + `tsc` + `electron .`: não recompila o backend. O backend é `<lane>/dist/godsend-windows-x64.exe`.
- Na lane da Aceitação, o `dist/godsend-windows-x64.exe` era de 2027-01-02 00:18:10 (`ls -la --time-style=full-iso`). O
  commit da TASK-0066, que muda o backend (`manager.go::doUploadScripts`), é de 00:39:32 (`git log -1 --format=%ci 0b5f268c12`).
  O app rodou com o backend de antes da task.
- Efeito medido: com o falso no cenário A, a primeira rodada do T2 deu a frase de rede e o erro sem `[destino: ...]`, o
  mesmo do controle positivo. O log do falso mostrou o envio sem `LIST` e sem `CWD` depois do `550` (evidência em
  `C:\projects\.pg-xbox360\evidencia\20270102-0116-aceitacao-TASK-0077\lane\invalido-backend-antigo\`). Depois de
  `build --bug TASK-0077` do helper (o exe ficou com 02:56:58), o mesmo roteiro passou.

Cenario: a Aceitação em lote de uma demanda com mudança no backend Go roda `npm start` na lane. Se o `dist/` da lane for
anterior à integração das tasks, o sintoma aparece "com o fix" e a Aceitação reprova por engano. O motor então cria uma
correção para um código que já está certo.

Por que nao aqui: não é desta demanda: o defeito está no manual/adaptador do pipeline (como o build chega à lane da
Aceitação), não no envio dos scripts. Nesta Aceitação foi contornado com o `build` do helper antes do T2.

Correção provável: no manual, seção Teste (E2E), o passo da lane rodar `python <helper> build --bug TASK-NNNN` antes do
`npm start` (ou conferir a data do `dist/godsend-windows-x64.exe` contra o último commit que toca `src/server`); ou o motor
compilar a lane da Aceitação como compila a `cache-<sha>` do controle positivo.
