# bugs/aberto

Bugs ativos, sem correcao publicada. Vem de chamados de suporte (skill `triagem-chamados`), da telemetria
de erros (`triagem-bugs-prod`) e de investigacao no codigo. Layout do pipeline global (`.pipeline/projeto.md`):
uma pasta por bug, `docs/bugs/aberto/<id>/<id>.md`; o `<id>` e o nome da pasta e nunca muda. Conteudo do doc
(secoes, severidade P0-P3): [`docs/agents/skills/bug-triage.md`](../../agents/skills/bug-triage.md), secao 3, e o
`## Template de bug` do `.pipeline/projeto.md`.

## Ciclo de pastas (o estado e a pasta)

```
aberto/<id>/        bug aberto
   |  [task de correcao integrada pelo pipeline]
   v
implementado/<id>/  codigo no origin/main, sem prova ponta a ponta
   |  [Aceitacao: prova no app da lane]
   v
testado/<id>/       corrigido e testado aqui; falta versao publicada e/ou prova do cliente
   |  [versao publicada]
   v
no-ar/<id>/         no ar; falta a prova do cliente (ou o dono no console)
   |  [cliente confirmou]
   v
concluido/<id>/     encerrado
```

Fora do ciclo: `bloqueado/` (so reproduz no console, no Android ou em hardware do cliente) e `descartado/`. Quem
move e quem corrigiu (o motor so move o que ele mesmo corrigiu), sempre a pasta inteira com `git mv`. Nunca
apague um doc de bug.

## Criterio de complexidade (obrigatorio em todo bug)

- **Baixa:** texto/mensagem na UI (`preparedDeviceCopy.ts`, componentes do `renderer/`), validacao que ja tem a
  regra pronta em outro lugar e so falta chamar, flag ou default de config, catalogo (`cache/*.json`).
- **Media:** logica nova num handler ou servico Go (`src/server/services/...`, `interfaces/http/...`), canal IPC
  novo (`ipc/<area>Handlers.ts` + `preload.ts` + `renderer/global.d.ts`), tela React com estado novo, empacotamento
  (`electron-builder`, `build-and-upload.ps1`).
- **Alta:** formatacao/preparo de disco (`fat32Format.ts`, `windowsUsbDeviceService.ts`,
  `fixedBadAvatarPreparationService.ts`: perda de dados se errar), pipeline de download/extracao/gravacao e fila
  duravel (`src/server/services/pipeline/`, `app/queue_store.go`), FTP com o console, multidisco, launcher do
  portatil (`build/portable.nsi`), ou mudanca que atravessa backend + IPC + UI.
