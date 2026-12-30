---
movido_por: agente - 2026-12-30 - "publicado/2.12.168 contem a correcao (7d17a08d); movido com a autorizacao do dono"
versao_minima: 2.12.168
---
# Bug: diskpart responde "O disco especificado não é válido" para um disco que o app acabou de validar (investigação)

- **Detectado em:** 2026-12-23 13:36 (UTC-3) (telemetria de produção)
- **Origem:** `xbox-360-companion/electron-main` (`src/electron-app/infrastructure/fat32Format.ts`)
- **Errors (serviço):** 14637, 16794 (2 ocorrências)
- **Classe:** inconclusivo
- **Severidade:** P3 - Baixo. Duas ocorrências; o preparo para antes de apagar o disco.
- **Complexidade:** alta (formatação de disco).
- **Versões:** 2.12.131 e 2.12.150.
- **Reincidência:** primeira vez.

## Sintoma

Trecho do 16794, preparo com "Formatar antes" em unidade maior que 32 GB:

```
Disco USB validado: 4 (Exbom USB 3.1)
Recriando a tabela de particoes (MBR, particao unica) via diskpart...
O disco especificado não é válido.
Não há um disco selecionado.
Falha ao recriar particao no disco 4 via diskpart.
```

## Causa raiz

Não provada. O script valida o disco por PowerShell e, no caminho acima de 32 GB, manda ao diskpart
`select disk $diskNo`, `clean`, `convert mbr`, ... O diskpart não enxerga o número que o PowerShell acabou de devolver.

Hipóteses:

1. O dispositivo caiu do barramento entre a validação e o diskpart (porta, adaptador ou cabo).
2. A lista de discos do diskpart estava desatualizada: o roteiro não tem `rescan` antes do `select disk`.

## Como reproduzir

Sem reprodução.

## Próximos passos

- Ao falhar no `select disk`, registrar se o disco ainda existe para o Windows (separa a hipótese 1 da 2).
- Se existir, fazer `rescan` e repetir uma vez, revalidando o número de série antes. Nunca repetir com outro número.

## Critérios para fechar

- [ ] Causa identificada, ou nenhum caso novo com o diagnóstico publicado

## Correção e Diagnóstico (2026-12-23, v2.12.167)

- **Diagnóstico e recuperação controlada no script elevado (`src/electron-app/infrastructure/fat32Format.ts`):**
  - Captura a identidade do disco USB logo após a validação inicial (`$script:validatedDiskNo`, `SerialNumber`, `UniqueId`, `FriendlyName` e `Size`, sem nunca gravar o número de série cru no log).
  - `Test-DiskpartSelectDiskFailure` identifica falhas de `select disk` no `diskpart` (PT-BR, EN e ES, tolerando variações de acentuação/codificação).
  - `Diagnose-And-PrepareDiskpartRetry` consulta `Get-Disk -Number $targetDiskNo` assim que `select disk` falha:
    - **Se o disco não existe mais (`discoAindaExiste=nao`, hipótese 1):** registra no log e no erro lançado que o disco sumiu para o Windows (inclusive indicando se o mesmo dispositivo reapareceu em outro número via `reenumerado_em_outro_numero=sim`), e **bloqueia** qualquer repetição — nunca repete com outro número de disco.
    - **Se o disco ainda existe (`discoAindaExiste=sim`, hipótese 2):** registra o estado atual do disco (`BusType`, `OperationalStatus`, `Offline`, `ReadOnly`, `PartitionStyle`, `Size`, `FriendlyName`), valida identidade antes do `rescan` (`Get-ValidatedDiskIdentityProblem`), executa `diskpart rescan` + resumo compacto de `list disk` (sem nome do computador), chama `Update-Disk`, revalida estritamente o **mesmo número de disco**, `BusType=USB`, `!IsBoot`/`!IsSystem`/`!IsOffline`/`!IsReadOnly`, tamanho, `FriendlyName` e `SerialNumber`/`UniqueId` após o `rescan`, e repete os comandos `diskpart` validados estritamente **uma vez** (sem novo `rescan` depois da revalidação, evitando janela TOCTOU antes do `clean`).
  - Em `Invoke-DiskpartRaw`, inicializa `$global:LASTEXITCODE = 1` antes de chamar `diskpart.exe` para impedir herança de código `0` de `mountvol.exe` caso o processo falhe ao iniciar.
  - Em todos os ramos de recriação (`<= 32 GB` e `> 32 GB`), a falha após diagnóstico aborta imediatamente com o resumo `select disk N falhou; discoAindaExiste=...` na mensagem lançada (`readLogTail` ampliado para 2500 caracteres em `formatWindowsFat32` para nunca truncar o diagnóstico na telemetria). Recuperações bem-sucedidas após `rescan` são registradas no `serverLog` via `readDiskpartRescanRecovery`.
- **Tradução leiga garantida (`src/electron-app/infrastructure/badAvatarPrepareError.ts`):**
  - `POWERSHELL_FORMAT_TRACE_PATTERN` e `formatPowerShellFormatError` cobrem as novas mensagens técnicas (`Falha ao recriar particao`, `via diskpart`, `select disk N falhou`, `discoAindaExiste=`) e restringem o match de Acesso Controlado a Pastas a bloqueios reais (`continua barrado`, `nao foi possivel liberar`, `Permitir um aplicativo...`), evitando que a linha benigna de liberação do Defender no log de 2500 caracteres classifique queda de `select disk` como bloqueio de antivírus.

### Verificação (`v2.12.167`)

- `npm --prefix src/electron-app run test:safety` (`tsc` + `renderer:typecheck` + **710/710** testes unitários, incluindo **31/31** em `src/electron-app/tests/unit/fat32FormatGuard.test.cjs` com execução real das funções PowerShell 5.1 em 6 cenários de falha/recuperação/bloqueio e **13/13** em `src/electron-app/tests/unit/badAvatarPrepareError.test.cjs`): **PASS**.
