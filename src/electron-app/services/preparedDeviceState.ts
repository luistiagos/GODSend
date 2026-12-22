import { promises as fs } from "fs";
import path from "path";
import { hasConflictingRootBootEntries } from "../infrastructure/rootBootConflicts";
import { READY_TO_PLAY_MARKER_PATH } from "../infrastructure/readyToPlayConfiguration";
import { hasXeniaDevModeMarker } from "../infrastructure/xeniaPreparationReceipt";
import type { ExploitProfileFile } from "./fixedBadAvatarPreparationService";
import type { PreparedDeviceState } from "./preparedUsbDetection";

// Estes sete indicadores eram a resposta inteira, e nenhum deles é exclusivo de um dispositivo
// preparado para console Bloqueado/LT: `Content/0000000000000000` é criado pelo baixador de jogos
// sozinho, `Aurora`/`launch.ini` também saem de um preparo em modo RGH, e os demais vêm de pacotes
// de terceiros que o usuário já tinha no pendrive. Hoje eles só distinguem "tem algo de Xbox aqui"
// de "está vazio" — quem decide se há desbloqueio é o perfil do exploit.
const XBOX_FOLDER_INDICATORS = [
  "Content/0000000000000000",
  "Aurora",
  "Games",
  "FSD",
  "Freestyle",
  "default.xex",
  "launch.ini",
];

// Qualquer versão do marcador conta: um pendrive preparado numa versão anterior do aplicativo
// continua sendo um pendrive que este aplicativo preparou. Aceita também a cópia visível em
// `Aurora/User/` (gravada desde a v10 para sobreviver a extratores/gerenciadores Android que
// omitem pastas iniciadas por ponto). Mesmo critério de `infrastructure/consoleCrashArtifacts.ts`.
const MARKER_DIRECTORIES = [".xbox-downloader", "Aurora/User"];
const MARKER_PATTERN = /^ready-to-play-v\d+\.marker$/i;

const AURORA_EXECUTABLE = "Aurora/default.xex";
const RGH_BOOT_CONFIGURATION = "launch.ini";
const BADUPDATE_PAYLOAD_EXECUTABLE = "BadUpdatePayload/default.xex";

export interface DetectPreparedDeviceOptions {
  /**
   * Quando `true`, exige também `BadUpdatePayload/default.xex` além do perfil STFS do exploit
   * para classificar o dispositivo como `preparado-bloqueado-lt`. Evita oferecer "pular a
   * preparação" quando só o perfil existe mas a pasta do payload foi apagada ou corrompida.
   */
  requirePayloadDir?: boolean;
  /**
   * Sistema de arquivos do volume (ex.: "FAT32", "NTFS", "exFAT"). O Xbox 360 só lê FAT32:
   * volumes NTFS/exFAT (inclusive preparados para Xbox One / Series) nunca podem ser classificados
   * como preparados para Xbox 360.
   */
  fileSystem?: string;
}

function deviceRoot(driveRoot: string): string {
  const root = String(driveRoot || "").trim();
  if (process.platform === "win32") return root.endsWith("\\") ? root : `${root}\\`;
  return root.endsWith("/") ? root : `${root}/`;
}

function devicePath(root: string, relativePath: string): string {
  return path.join(root, ...relativePath.split("/"));
}

async function exists(root: string, relativePath: string): Promise<boolean> {
  try {
    await fs.lstat(devicePath(root, relativePath));
    return true;
  } catch {
    return false;
  }
}

const STFS_MAGICS = new Set(["CON ", "LIVE", "PIRS"]);
const STFS_HEADER_BYTES = 0x3a0;
const STFS_BLOCK_BYTES = 0x1000;
const STFS_CONTENT_TYPE_PROFILE = 0x00010000;

/**
 * Endereço do fim do último bloco que o cabeçalho STFS declara alocado
 * (`ComputeBackingDataBlockNumber` do STFS: a cada 0xAA blocos de dados, e a cada 0x70E4, há uma
 * tabela de hash de 1 ou 2 blocos). `null` se o cabeçalho não é de um pacote STFS de Perfil com blocos.
 */
function stfsRequiredBytes(header: Buffer): number | null {
  if (header.length < STFS_HEADER_BYTES || !STFS_MAGICS.has(header.toString("latin1", 0, 4))) return null;
  if (header.readUInt32BE(0x344) !== STFS_CONTENT_TYPE_PROFILE) return null;
  const headerSize = header.readUInt32BE(0x340);
  const hashShift = ~header[0x37b] & 1;
  const allocated = header.readUInt32BE(0x395);
  if (allocated === 0) return null;
  const last = allocated - 1;
  let backing = (Math.floor((last + 0xaa) / 0xaa) << hashShift) + last;
  if (last >= 0xaa) backing += Math.floor((last + 0x70e4) / 0x70e4) << hashShift;
  if (last >= 0x70e4) backing += 1 << hashShift;
  const firstBlock = Math.ceil(headerSize / STFS_BLOCK_BYTES) * STFS_BLOCK_BYTES;
  return firstBlock + (backing + 1) * STFS_BLOCK_BYTES;
}

/**
 * O perfil do exploit é um pacote `CON ` que o console regrava ao usar o perfil (GPD do dashboard,
 * títulos jogados), e ele cresce. Por isso o tamanho do manifesto não serve: a conferência é o
 * pacote conter todos os blocos que o próprio cabeçalho declara, o que recusa a cópia truncada em
 * qualquer tamanho. Ver
 * `docs/bugs/open/badavatar-hd-preparado-em-modo-bloqueado-acusado-como-rgh-depois-de-usado-no-console_2026-10-21T17-49.md`.
 *
 * Hash não serve, porque o console reassina o pacote. Quem confere SHA-256 do que foi gravado é o
 * escritor transacional (`simulatedTransactionalWriter.ts::fileMatches`).
 */
async function hasCompleteProfilePackage(root: string, file: ExploitProfileFile): Promise<boolean> {
  try {
    const filePath = devicePath(root, file.path);
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) return false;
    const handle = await fs.open(filePath, "r");
    try {
      const header = Buffer.alloc(STFS_HEADER_BYTES);
      const { bytesRead } = await handle.read(header, 0, STFS_HEADER_BYTES, 0);
      const required = stfsRequiredBytes(header.subarray(0, bytesRead));
      return required !== null && stat.size >= required;
    } finally {
      await handle.close();
    }
  } catch {
    return false;
  }
}

async function listReadyToPlayMarkers(root: string): Promise<string[]> {
  const found: string[] = [];
  for (const directory of MARKER_DIRECTORIES) {
    try {
      const entries = await fs.readdir(devicePath(root, directory), { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isFile() && MARKER_PATTERN.test(entry.name)) {
          found.push(entry.name);
        }
      }
    } catch {
      // Diretório ausente ou ilegível: segue para o próximo local de marcador.
    }
  }
  return found;
}

async function preparedByThisApp(root: string): Promise<boolean> {
  return (await listReadyToPlayMarkers(root)).length > 0;
}

const CURRENT_MARKER_NAME = path.posix.basename(READY_TO_PLAY_MARKER_PATH).toLowerCase();

/**
 * `true` quando o dispositivo tem um marcador `ready-to-play-v<N>` de versão anterior e não tem o
 * atual: o `launch.ini`/hook do Aurora gravado ali é de antes da configuração vigente (ex.: sem
 * `contpatch`/`licpatch`). Não muda o estado de `detectPreparedDeviceState`, em que qualquer versão
 * do marcador conta. Nunca lança: a varredura de dispositivos roda a cada poucos segundos.
 * [[badavatar-pendrive-antigo-nunca-recebe-launch-ini-com-contpatch-e-licpatch_2026-12-14T13-00]]
 */
export async function hasOutdatedReadyToPlayConfiguration(driveRoot: string): Promise<boolean> {
  try {
    const markers = await listReadyToPlayMarkers(deviceRoot(driveRoot));
    return markers.length > 0 && !markers.some((name) => name.toLowerCase() === CURRENT_MARKER_NAME);
  } catch {
    return false;
  }
}

/**
 * Detecta se existe a pasta oculta de sistema "Xbox360" (formato legado de armazenamento
 * que consoles usavam antes de 2015 ou sem armazenamento interno). Se houver dados dentro
 * dela, a dashboard do Xbox 360 ativa o formato antigo e ignora totalmente a pasta Content
 * da raiz FAT32, fazendo com que o perfil ABadAvatar nunca apareça na tela de perfis.
 */
export async function hasLegacyXbox360Container(driveRoot: string): Promise<boolean> {
  const root = deviceRoot(driveRoot);
  if (!root) return false;
  let matchName: string | undefined;
  try {
    const entries = await fs.readdir(root, { withFileTypes: true });
    matchName = entries.find((e) => e.isDirectory() && e.name.toLowerCase() === "xbox360")?.name;
  } catch {
    return false;
  }
  if (!matchName) return false;
  try {
    const subEntries = await fs.readdir(path.join(root, matchName));
    return subEntries.length > 0;
  } catch (err: any) {
    // Se a pasta "Xbox360" existe na raiz mas falhou ao listar (permissão/corrupção),
    // assume conservadoramente que há container legado em vez de tratá-la como ausente.
    return err?.code !== "ENOENT";
  }
}

/**
 * Responde "este dispositivo tem o exploit?" — a pergunta que decide se o `ABadAvatar` vai aparecer
 * na tela de perfis de um console travado ou LT. Ver
 * `docs/bugs/closed/badavatar-usb-service-declara-ja-preparado-sem-conferir-o-perfil-do-exploit_2026-09-23T14-08.md`.
 *
 * `exploitProfile` vem do manifesto ativo (`exploitProfileFiles()`). Lista vazia — manifesto
 * ilegível — nunca produz `preparado-bloqueado-lt`: sem poder conferir, o assistente pergunta o
 * modo do console em vez de convidar a pular a preparação.
 */
export async function detectPreparedDeviceState(
  driveRoot: string,
  exploitProfile: readonly ExploitProfileFile[],
  options: DetectPreparedDeviceOptions = {},
): Promise<PreparedDeviceState> {
  const root = deviceRoot(driveRoot);
  if (!root) return "sem-preparo";

  // Isolamento absoluto com Xbox One / Series (Xenia): um dispositivo preparado para Xbox One/Series
  // (marcador xenia-devmode-v*.marker) ou formatado fora de FAT32 (NTFS/exFAT/RAW) NUNCA pode ser
  // reconhecido como preparado para Xbox 360.
  if (await hasXeniaDevModeMarker(root)) {
    return "sem-preparo";
  }
  const fsUpper = String(options.fileSystem ?? "").trim().toUpperCase();
  if (fsUpper && fsUpper !== "FAT32") {
    return "sem-preparo";
  }

  // Se o pendrive contiver a pasta oculta legada "Xbox360" com dados (formato pré-2015 ou de console
  // sem armazenamento interno), a dashboard original do Xbox 360 prioriza essa pasta e ignora
  // totalmente o Content/ da raiz FAT32. Nesse caso, o exploit ABadAvatar nunca é lido pelo console.
  if (await hasLegacyXbox360Container(root)) {
    return "jogos-apenas";
  }

  // Se houver arquivos conflitantes na raiz (como default.xex solto ou pasta $SystemUpdate),
  // o console pode travar em erro E71 ao iniciar. Rebaixamos o estado para não oferecer
  // "pular a preparação"; ao preparar (mesmo sem formatar), o preparador isola esses itens.
  if (await hasConflictingRootBootEntries(root)) {
    return "jogos-apenas";
  }

  if (exploitProfile.length > 0) {
    const present = await Promise.all(exploitProfile.map((file) => hasCompleteProfilePackage(root, file)));
    const payloadOk = options.requirePayloadDir
      ? await exists(root, BADUPDATE_PAYLOAD_EXECUTABLE)
      : true;
    if (present.every(Boolean) && payloadOk) return "preparado-bloqueado-lt";
  }

  if (await preparedByThisApp(root)) return "preparado-rgh";
  if (await exists(root, AURORA_EXECUTABLE) && await exists(root, RGH_BOOT_CONFIGURATION)) {
    return "preparado-rgh";
  }

  const indicators = await Promise.all(
    XBOX_FOLDER_INDICATORS.map((indicator) => exists(root, indicator)),
  );
  return indicators.some(Boolean) ? "jogos-apenas" : "sem-preparo";
}
