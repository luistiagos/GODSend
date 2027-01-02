# Envio dos scripts da Aurora: quando o job passa de 60 s, a tela mostra o texto cru em ingles `scripts job N still Processing after 60s`

- **Origem:** achado lateral do pipeline em TASK-0066 (execução 20270101-2216)

Visto na revisao da TASK-0066 (execucao 20270101-2216), fora do escopo dela.

- `src/electron-app/ipc/xboxFtpHandlers.ts::waitForScriptsJob` (l. 196-207): com o job ainda `Queued`/`Processing` depois
  de `SCRIPTS_JOB_TIMEOUT_MS` (60 s), devolve `scripts job ${jobId} still ${job.state} after 60s`. O handler
  `xbox:ftp-scripts` passa esse texto por `fail(raw)`, que devolve `formatErrorForUser(raw, { area: "ftp" })`, e
  `SettingsPage.tsx::handleFtpUpload` (l. 506-510) passa o resultado de novo por `formatErrorForUser` e o poe no status.
- Medido com o `userFriendlyError.js` que o `build` do helper compilou na lane wt-1 (sonda
  `C:\projects\.pg-xbox360\reports\TASK-0066-revisao\scripts\fmt.cjs`):
  `formatErrorForUser("scripts job 7 still Processing after 60s", {area: "ftp"})` = `"scripts job 7 still Processing after 60s"`
  (o texto cru, igual na segunda passada). Para comparar, `upload GODSend.ini: dial tcp 192.0.2.1:1234: i/o timeout` vira
  "Nao foi possivel se conectar ao Xbox 360. Confira se o console esta ligado na Aurora...".
- Quando acontece: o job do backend (`manager.go::doUploadScripts`) leva mais de 60 s. Ex.: rede lenta com os arquivos dos
  scripts e um `SIZE` por arquivo (o bug do arquivo cortado ja registrou esse custo contra o prazo de 60 s), ou uma
  conexao de dados que so desiste pelo prazo do Go (`app.FTPTimeout` = 30 s por tentativa). Nao medido na telemetria
  (esta sessao nao consultou o painel): o texto `still Processing after` seria o `casador` para medir.
- Regra do produto (`AGENTS.md`, item 7): mensagem na tela em portugues simples, com o que fazer, nunca o erro cru.

Cenario: envio dos scripts (Configuracoes -> "Enviar scripts do Aurora por FTP") cujo job ainda esta `Processing` aos 60 s -> o status da tela mostra `scripts job 7 still Processing after 60s`, em ingles e cru, em vez de uma mensagem leiga.
Por que nao aqui: a revisao nao edita codigo (destino A nao existe nela); nao e a causa desta demanda (o `550` do console), e outro sintoma num arquivo fora da reserva (`xboxFtpHandlers.ts`/`userFriendlyError.ts`), entao nao e B; o texto certo para o caso (esperar mais, ou dizer que o console demorou) precisa de decisao de produto.
