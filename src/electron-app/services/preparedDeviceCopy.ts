import type { PreparedDeviceState, XboxOneSeriesDeviceState } from "./preparedUsbDetection";

/**
 * O texto que o usuário lê sobre o dispositivo dele, um por estado, num só lugar — porque foi o
 * texto que causou o dano: "Já existe um desbloqueio ou pastas de jogos (Aurora, exploit ou
 * Content) neste pendrive ou HD. Você pode pular a preparação" era mostrado para um pendrive onde
 * a preparação nunca tinha rodado, e o cliente descobria horas depois, na frente da TV, sem
 * nenhuma mensagem de erro.
 *
 * Regra que estes textos não podem quebrar: **só `preparado-bloqueado-lt` pode afirmar que existe
 * desbloqueio**, porque só ele foi conferido contra o perfil do exploit do pacote ativo. Ver
 * `docs/bugs/closed/badavatar-usb-service-declara-ja-preparado-sem-conferir-o-perfil-do-exploit_2026-09-23T14-08.md`
 * e o teste `tests/unit/preparedDeviceCopy.test.cjs`.
 */
export const PREPARED_DEVICE_NOTICE: Record<PreparedDeviceState, string> = {
  "sem-preparo": "Nenhum pendrive preparado foi encontrado. Aguarde o Windows mostrar a unidade e verifique novamente.",
  "jogos-apenas": "Encontramos jogos neste pendrive ou HD, mas ele ainda não foi preparado. Escolha o desbloqueio do seu console abaixo e prepare o dispositivo.",
  "preparado-rgh": "Pendrive preparado para console RGH detectado. Se o seu Xbox é RGH, selecione “Xbox Desbloqueado RGH” acima e clique em “Avançar” para ir aos jogos. Se o seu Xbox é travado ou LT, ele não tem o perfil do exploit (ABadAvatar) — prepare de novo escolhendo “Xbox Bloqueado ou LT”.",
  "preparado-bloqueado-lt": "Este pendrive já tem o desbloqueio BadAvatar.",
};

export const PREPARED_DEVICE_TITLE: Record<PreparedDeviceState, string> = {
  "sem-preparo": "Pendrive Xbox 360 detectado!",
  "jogos-apenas": "Pendrive Xbox 360 detectado!",
  "preparado-rgh": "Pendrive preparado para console RGH!",
  "preparado-bloqueado-lt": "Pendrive com o desbloqueio BadAvatar detectado!",
};

export const PREPARED_DEVICE_SUMMARY: Record<PreparedDeviceState, string> = {
  "sem-preparo": "",
  "jogos-apenas": "",
  "preparado-rgh": "Ele carrega a Aurora no boot pelo launch.ini. Não tem o perfil do exploit, então serve somente a consoles com RGH.",
  "preparado-bloqueado-lt": "O perfil ABadAvatar está gravado neste dispositivo, e é ele que abre a Aurora num console travado ou LT.",
};

/** A tela que oferece pular a preparação só existe nestes dois estados (`canSkipPreparation`). */
export const SKIP_SCREEN_TEXT: Record<"preparado-rgh" | "preparado-bloqueado-lt", { title: string; detail: string }> = {
  "preparado-bloqueado-lt": {
    title: "Desbloqueio BadAvatar encontrado!",
    detail: "Este pendrive ou HD já tem o perfil ABadAvatar gravado — é ele que abre a Aurora num console travado ou LT. Você pode pular a preparação e baixar/instalar os jogos diretamente.",
  },
  "preparado-rgh": {
    title: "Pendrive preparado para console RGH encontrado!",
    detail: "Este pendrive ou HD carrega a Aurora no boot do seu console RGH pelo launch.ini. Você pode pular a preparação e baixar/instalar os jogos diretamente.",
  },
};

export const DEVICE_STATE_BADGE: Record<
  PreparedDeviceState,
  { tone: "green" | "amber"; title: string; detail: string } | null
> = {
  "sem-preparo": null,
  "jogos-apenas": {
    tone: "amber",
    title: "Jogos encontrados, mas sem preparação",
    detail: "Este dispositivo tem pastas de jogos, e nada mais: a preparação nunca rodou aqui. Escolha o desbloqueio do seu console e prepare o dispositivo.",
  },
  "preparado-rgh": {
    tone: "amber",
    title: "Preparado somente para console RGH",
    detail: "Tem a Aurora e o launch.ini, mas não tem o perfil do exploit. Se o seu Xbox é travado ou LT, prepare de novo escolhendo “Xbox Bloqueado ou LT”.",
  },
  "preparado-bloqueado-lt": {
    tone: "green",
    title: "Desbloqueio BadAvatar encontrado",
    detail: "O perfil ABadAvatar está gravado neste dispositivo.",
  },
};

/**
 * Pendrive/HD preparado por uma versão anterior do app (`readyToPlayOutdated` da lista de
 * dispositivos): o `launch.ini` antigo não tem `contpatch`/`xblapatch`/`licpatch`, e DLC e Arcade
 * não ativam; o hook anterior à v8 não cadastra o `\Games` do HD interno, para onde vai o envio
 * pela rede; e o hook anterior à v9 deixa o `Nova.xex` carregar no boot (`PluginLoadAtBoot = 1`),
 * podendo provocar fechamento em jogos pesados. O texto resume tudo em linguagem leiga sem afirmar
 * qual vale para este pendrive. Vale para LT e RGH, então não afirma desbloqueio. O conserto é o
 * preparo SEM formatar, que regrava a configuração e não apaga jogos
 * [[badavatar-pendrive-antigo-nunca-recebe-launch-ini-com-contpatch-e-licpatch_2026-12-14T13-00]]
 * [[aurora-jogos-enviados-por-ftp-ao-hdd1-de-lt-nao-aparecem-porque-hdd1-games-nao-e-caminho-de-varredura_2026-12-15T11-40]]
 * [[badavatar-fatal-crash-intercepted-em-jogos-pesados-hd-externo_2026-11-17T22-26]].
 */
export const OUTDATED_CONFIGURATION_NOTICE = {
  title: "A configuração deste pendrive é de uma versão antiga do app",
  detail:
    "Alguns jogos podem não aparecer, fechar sozinhos ou não funcionar no console até atualizar (DLCs, jogos Arcade, jogos pesados e os enviados pela rede para o HD do console). Atualizar leva poucos minutos e não apaga seus jogos: deixe “Formatar antes” desmarcado.",
  action: "Atualizar a configuração do pendrive",
};

/**
 * Requisito de armazenamento interno para o BadAvatar USB (Xbox 360 Bloqueado ou LT):
 * sem Disco Rígido interno, memória interna de 4 GB (Slim/E) ou Unidade de Memória oficial,
 * a atualização 17559 grava os dados de avatar apenas no pendrive configurado pelo console;
 * ao retirá-lo os avatares voltam a ficar cinzas, o BadAvatar exige estar sozinho no boot e
 * reservar espaço no mesmo pendrive cria a pasta `Xbox360\` que esconde o perfil ABadAvatar.
 * Exibido antes do preparo em `HomePage.tsx` (passo unlock) e `BadAvatarUsbPage.tsx`
 * (passos unlock-selection e preparation).
 * [[badavatar-console-sem-memoria-interna-trava-com-dois-pendrives_2026-12-31T14-50]]
 */
export const BADAVATAR_INTERNAL_STORAGE_NOTICE = {
  title: "Verifique antes: exige HD interno, memória interna de 4 GB ou Unidade de Memória oficial",
  detail:
    "Confira no Xbox 360, sem nenhum pendrive plugado, em Configurações > Sistema > Armazenamento: precisa aparecer Disco Rígido ou Unidade de Memória. Sem nenhum armazenamento interno, o console não tem onde guardar a atualização de avatares (17559) dentro do videogame e não é compatível com o BadAvatar USB.",
};

/**
 * Avisos explícitos de console trocado (isolamento total entre Xbox 360 e Xbox One/Series).
 * Nunca confundir um console com o outro — ambos são explicados em linguagem direta para leigos.
 */
export const CROSS_CONSOLE_NOTICE = {
  /** Exibido no fluxo do Xbox 360 quando há um pendrive/HD preparado para Xbox One / Series. */
  xeniaDriveInXbox360Flow: {
    title: "Este pendrive/HD está preparado para o Xbox One / Series (e não para o Xbox 360)",
    detail:
      "Ele está formatado em NTFS para rodar jogos no Xenia (Modo Desenvolvedor do Xbox One / Series). O Xbox 360 só lê pendrives em FAT32. Se quiser usar este mesmo dispositivo no Xbox 360, marque “Formatar antes” na preparação (isso apagará o preparo do Xbox One / Series), ou conecte outro pendrive/HD.",
  },
  /** Exibido no fluxo do Xbox One / Series quando há um pendrive/HD preparado para Xbox 360. */
  xbox360DriveInXeniaFlow: {
    title: "Este pendrive/HD está preparado para o Xbox 360 (e não para o Xbox One / Series)",
    detail:
      "Ele está formatado em FAT32 para o Xbox 360 (Aurora / BadAvatar). Para usar no Xbox One ou Xbox Series (Xenia), você precisa formatá-lo em NTFS e aplicar as permissões do Modo Desenvolvedor abaixo (isso apagará os arquivos do Xbox 360), ou conectar outro pendrive/HD.",
  },
};

/**
 * O Xbox 360 só lê FAT32. Fora dele não há reparo que sirva (o CHKDSK num NTFS deixa um NTFS):
 * o único caminho é formatar. Ver o bug
 * `badavatar-aviso-de-reparo-chkdsk-promete-corrigir-a-tabela-fat32-num-hd-ntfs_2026-12-01T14-33.md`.
 */
export function isXbox360FileSystem(fileSystem?: string): boolean {
  return /^FAT32$/i.test((fileSystem || "").trim());
}

/** `canFormat`: a caixa "Formatar antes" está habilitada; sem ela o aviso não manda marcá-la. */
export function notFat32Notice(fileSystem: string, canFormat: boolean): { title: string; detail: string } {
  return {
    title: "Este pendrive ou HD não está no formato do Xbox 360",
    detail: `Ele está em ${fileSystem.trim()}, e o Xbox 360 só lê FAT32. Reparar não muda o formato: ${
      canFormat
        ? "para usar, marque “Formatar antes” (apaga tudo do dispositivo)."
        : "use outro pendrive ou HD que já esteja em FAT32."
    }`,
  };
}

/** Badges e textos exclusivos do fluxo Xbox One / Xbox Series X|S (Modo Desenvolvedor / Xenia). */
export const XENIA_DEVICE_STATE_BADGE: Record<
  XboxOneSeriesDeviceState,
  { tone: "green" | "amber"; title: string; detail: string } | null
> = {
  "sem-preparo": null,
  "preparado-outro-console": {
    tone: "amber",
    title: CROSS_CONSOLE_NOTICE.xbox360DriveInXeniaFlow.title,
    detail: CROSS_CONSOLE_NOTICE.xbox360DriveInXeniaFlow.detail,
  },
  "ntfs-sem-permissoes": {
    tone: "amber",
    title: "Dispositivo NTFS sem as permissões do Xbox One / Series",
    detail:
      "Este dispositivo já está em NTFS, mas ainda não tem todas as permissões do Modo Desenvolvedor (ou as pastas do Xenia). Você pode corrigir as permissões sem apagar seus jogos, ou formatar do zero.",
  },
  "preparado-xenia": {
    tone: "green",
    title: "Pronto para Xbox One / Series (Xenia)",
    detail:
      "Este dispositivo está em NTFS com as permissões do Modo Desenvolvedor conferidas e as pastas do Xenia prontas.",
  },
};
