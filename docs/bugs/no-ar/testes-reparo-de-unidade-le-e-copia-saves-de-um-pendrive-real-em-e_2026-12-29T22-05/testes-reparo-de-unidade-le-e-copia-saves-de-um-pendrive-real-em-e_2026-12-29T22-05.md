---
fecha_por: dono
movido_por: gerador - 2026-12-30 - "publicado/2.12.171 contem o movimento para testado/ e os commits que citam a demanda"
versao_minima: 2.12.171
---
# Bug: quatro testes mexem na unidade `E:` ligada ao computador, e um deles copia os saves dela para a pasta do projeto

- **Detectado em:** 2026-12-29 22:05, durante o ajuste da 2.12.170. Os outros três testes foram achados na revisão dela
- **Origem:** `src/electron-app/tests/unit/`: `driveRepairService.test.cjs`, `consoleCrashReportOnConnect.test.cjs` e `usbDriveListCache.test.cjs`
- **Errors (serviço):** N/A
- **Classe:** teste com efeito fora dele. Não afeta clientes
- **Severidade:** P3. Só atinge quem roda a suíte com um pendrive ou HD em `E:` ou `F:`
- **Complexidade:** baixa
- **Reincidência:** primeira vez. Corrigido junto com a 2.12.171

## Sintoma

Com uma unidade ligada em `E:`, rodar a suíte lê o conteúdo dela, copia perfis e saves para `Transfer/usb-recovery/` e pode apagar o instalador do DashLaunch de um
pendrive BadAvatar. Também pode atrapalhar uma formatação em andamento nessa unidade.

## Causa raiz

Cada teste troca por dublê só uma parte do que a função usa, e o resto roda de verdade:

| Teste | O que rodava de verdade |
|---|---|
| `repairDrive: sem prazo...` | `backupUsbUserProfilesAndSaves("E:\\", {})`, que lê e copia os saves |
| `diagnoseDrive: dirty bit ativo...` | `Get-Volume` da unidade `E:` |
| `o passo 2 de fallback do scanner...` | `removeBundledDashLaunch` em `E:` e `F:`, que apaga o instalador do DashLaunch que veio no pacote |
| `listFat32UsbDrives: so reenumera...` | 506 leituras em `E:`, das duas funções que dizem se o dispositivo está preparado |

## Evidência

- `Transfer/usb-recovery/` (fora do git) tem `1970-01-01T00-00-00-000Z-E` e `1970-01-01T00-06-00-000Z-E`, criadas em 2026-11-16 21:27, com 2
  arquivos e cerca de 4 MB cada. A data de 1970 vem do relógio falso do teste, e os 6 minutos são o avanço que ele faz nesse relógio.
- As leituras e chamadas da tabela foram medidas com um gancho no Node que registra e nega todo acesso de `D:` a `Z:`.

As duas pastas de 1970 não foram abertas nem apagadas: têm arquivos de um dispositivo real, e apagar é decisão do dono.

## Correção (2026-12-30)

Dublês para as quatro chamadas da tabela. O que cada teste confere não mudou.

- **Descartado:** trocar a letra por uma que não exista. Em outro computador, qualquer letra pode existir.

### Verificação

- Com o gancho, nos 89 arquivos: nenhuma leitura nem escrita em `D:` a `Z:`. Sobram 21 chamadas ao PowerShell que citam essas letras, em `ntfsXboxFormat.test.cjs` e
  `xboxOneSeriesUsbService.test.cjs`; os comandos de disco delas são dublês.
- Sem o gancho, com um HD USB real em `E:`: a suíte completa não criou nada em `Transfer/usb-recovery/` nem no HD.

## Critérios para fechar

- [x] A suíte roda com uma unidade em `E:` sem ler nem copiar nada dela
