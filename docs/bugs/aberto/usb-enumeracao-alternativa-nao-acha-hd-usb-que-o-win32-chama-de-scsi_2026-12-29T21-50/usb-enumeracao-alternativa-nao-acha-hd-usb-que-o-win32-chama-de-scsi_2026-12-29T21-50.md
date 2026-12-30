---
fecha_por: dono
---
# Bug: sem o Go e sem o `Get-Partition`, a busca por dispositivos não acha HD USB que o Win32 chama de "SCSI"

- **Detectado em:** 2026-12-29 (medição da correção de [[xbox-one-series-oferece-disco-montado-como-sem-letra-e-deixa-formatar_2026-12-29T18-06]])
- **Origem:** `src/electron-app/infrastructure/windowsUsbDeviceService.ts::ENUMERATE_USB_SCRIPT`, último recurso por `Win32_DiskDrive`
- **Errors (serviço):** N/A. Nenhum caso conhecido; não procurei na telemetria
- **Classe:** falha funcional
- **Severidade:** P3. Exige duas falhas juntas: o Go indisponível (HTTP e linha de comando) e o Storage Management sem devolver a partição
- **Complexidade:** alta pelo critério (enumeração de disco); a mudança é pequena

## Sintoma (previsto)

O HD USB está montado e o app diz que não há dispositivo.

## Causa raiz

O último recurso filtra `InterfaceType -eq 'USB'`. Há HD USB que aparece como `SCSI` nesse campo.

## Medição (2026-12-29, HD USB real, só leitura)

- `Get-Disk -Number 2`: `BusType` = `USB`. `Win32_DiskDrive` com `Index` 2: `InterfaceType` = `SCSI`.
- `ENUMERATE_USB_SCRIPT` normal: acha `E:`. Com o `Get-Partition` trocado por um que não devolve nada: `[]`.

**Hipótese, não medida:** o adaptador usa o protocolo UASP, e o Windows o apresenta como SCSI.

## Tarefas propostas

1. Identificar o USB por outro campo no último recurso e **não** aceitar disco interno por engano: aqui os dois NVMe internos também aparecem como `SCSI`.
   Teste com os três discos acima.

## Critérios para fechar

- [ ] O HD USB com `InterfaceType` = `SCSI` aparece na lista pelo último recurso
- [ ] Os discos internos continuam fora dela
