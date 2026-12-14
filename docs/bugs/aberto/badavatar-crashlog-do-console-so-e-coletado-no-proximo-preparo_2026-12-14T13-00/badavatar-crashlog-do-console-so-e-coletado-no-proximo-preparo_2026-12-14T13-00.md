# O `crashlog.txt` do console so e coletado quando o dispositivo e PREPARADO de novo; ligar o pendrive/HD no PC e abrir "Jogos Instalados" nunca o envia

- **Origem:** achado lateral do pipeline em badavatar-fatal-crash-intercepted-em-jogos-pesados-hd-externo_2026-11-17T22-26 (execução 20261214-1244)

## O que foi visto

- `src/electron-app/infrastructure/consoleCrashArtifacts.ts::collectConsoleCrashArtifacts` (le `crashlog.txt` da raiz e
  `Aurora/Data/Logs` de um dispositivo preparado por este app; so leitura, nunca lanca para o chamador) tem UM unico
  call-site: `src/electron-app/services/fixedBadAvatarPreparationService.ts::reportConsoleCrashArtifacts` (linha ~292),
  chamado dentro de `prepareFixedBadAvatarDevice`. Prova:
  `grep -rn "collectConsoleCrashArtifacts" src/electron-app --include=*.ts` -> so a definicao e esse call-site.
- A tela "Jogos Instalados" (`renderer/components/UsbGamesPage.tsx`, rota `usb-games` em `renderer/App.tsx`) le o
  dispositivo para listar os jogos, mas nao recolhe os registros de falha do console.

Cenario: Chamado `#254` (sessao `268796283584649@lid`, bug
`badavatar-fatal-crash-intercepted-em-jogos-pesados-hd-externo_2026-11-17T22-26`): o cliente teve
`Fatal Crash Intercepted` no GTA V e no Red Dead Redemption com o HD externo; depois ligou o HD no PC com o Companion
aberto e mandou o print da tela "Jogos Instalados" listando os 8 jogos do HD (`[156115]`, 2026-10-27). O `launch.ini`
grava `Dumpfile = Usb:\crashlog.txt`, mas como ele nao preparou o HD de novo, nenhum `badavatar-console-crash` chegou a
telemetria `errors`, e o bug ficou sem causa raiz (bloqueado esperando o cliente achar e mandar o arquivo a mao). O mesmo
buraco ja custou o bug `badavatar-fatal-crash-no-meio-do-jogo-deixa-o-pendrive-ilegivel-e-leva_2026-10-20T13-28`
(tarefa 1 "pedir o crashlog.txt ao cliente" nunca cumprida).

Correcao provavel: chamar a mesma coleta (com dedupe por caminho+mtime para nao reenviar o mesmo dump) quando um
dispositivo preparado e detectado/aberto em "Jogos Instalados". Teste: `node --test` com uma pasta temporaria que
simula o dispositivo preparado com `crashlog.txt`, provando que a abertura da lista dispara um unico reporte.

Por que nao aqui: O bug de origem e o crash no console (so reproduz no Xbox, sem console de teste; veredito `bloqueado`). Esta e uma
lacuna de diagnostico do app, com outro conserto e outro teste; ela destrava o diagnostico deste e de outros crashes,
mas nao corrige o crash, entao nao cabe como task do bug de origem (que seria movido como "corrigido" sem estar).
