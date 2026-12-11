# Bug: Configurações mostra "Versão Instalada v2.12.39" em qualquer versão: o número está escrito fixo no código desde agosto

Prioridade: P3 — cosmético na tela, mas engana quem diagnostica (cliente e agente de suporte)

- **Detectado em:** 2026-12-10 15:07 UTC (prints do E2E da pasta de armazenamento, rodando o código 2.12.148)
- **Origem:** `src/electron-app/renderer/components/SettingsPage.tsx:791` (bloco "Atualizações do Aplicativo")
- **Errors (serviço):** N/A
- **Classe:** ux
- **Versões:** todas desde 2026-08-18 (`git log -S'v2.12.39' -- SettingsPage.tsx` → `978e128`, mensagem `*`). Continua no código atual (2.12.148).
- **Reincidência:** primeira vez

## Sintoma

Configurações → "Atualizações do Aplicativo" → "Versão Instalada" mostra **v2.12.39**, seja qual for a versão rodando. No print do E2E, com o código 2.12.148, aparece `v2.12.39`.

## Causa raiz

- `SettingsPage.tsx:789-792` renderiza o literal `v2.12.39`, sem ler a versão de lugar nenhum.
- O número não está na lista de versões a atualizar a cada release (`package.json`, `src/electron-app/package.json`, `src/server/main.go`, `aurora-scripts/main.lua`). Por isso parou em 2.12.39.
- O renderer não tem API para ler a versão: `preload.ts` não expõe `app.getVersion()`. A versão real só chega ao renderer em `checkForUpdates()` → `res.currentVersion` (`services/autoUpdateService.ts:174`, `app.getVersion()`), usado na mensagem "Você já está na versão mais recente (v…)" de `SettingsPage.tsx:252`.
- Restos do mesmo número como fallback: `SettingsPage.tsx:252` (`res.currentVersion || "2.12.39"`) e `autoUpdateService.ts:174` (`app.getVersion() || "2.12.39"`).

## Impacto

- Um cliente que lê a versão nessa tela para o suporte informa 2.12.39. O agente pode concluir que ele está desatualizado e mandar baixar de novo, ou descartar um bug que "já foi corrigido".
- `docs/ATUALIZACAO-AUTOMATICA.md:58` descreve essa seção como "exibição da versão instalada", e a documentação acredita no número.
- Não verifiquei se alguma conversa de suporte já foi enganada por ele. Busca sugerida: mensagens de cliente com "2.12.39" depois de 2026-09.

## Como reproduzir

Abrir o app de qualquer versão ≥ 2.12.40 → Configurações → ver "Versão Instalada v2.12.39". Ou `grep -n "v2.12.39" src/electron-app/renderer/components/SettingsPage.tsx`.

## Hipóteses descartadas

- **Efeito de rodar fora do instalador (dev):** descartado. É um literal no JSX, e o build empacotado mostra o mesmo texto.

## Tarefas propostas

1. Expor a versão ao renderer: canal `app:get-version` → `app.getVersion()` (registrar em `app/bootstrap.ts::registerIpcHandlers`, junto dos `godsend:*`) e `getAppVersion` em `preload.ts`. Atualizar `docs/api-reference.md` / `AGENTS.md` conforme `docs/agents/skills/doc-sync.md`, porque é canal IPC novo.
2. `SettingsPage.tsx`: estado `appVersion` carregado no mesmo `useEffect` que carrega os caminhos (perto da linha 158), renderizado em `:791`. Na linha 252, trocar o fallback `"2.12.39"` por esse estado.
3. `autoUpdateService.ts:174`: remover o fallback `|| "2.12.39"`, porque `app.getVersion()` sempre devolve a versão do `package.json`. Se o fallback ficar, usar algo que não pareça versão real.
4. Teste: smoke Electron (como `tests/electron/storage-folder-missing-e2e.cjs`) que abre Configurações e confere que o texto da versão é igual ao `version` de `src/electron-app/package.json`.
