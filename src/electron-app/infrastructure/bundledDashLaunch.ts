import { promises as fs } from "fs";
import path from "path";
import { checkedPath, matchesBundle, type BundledStateFile } from "./foreignConsoleState";

/**
 * O instalador do DashLaunch 3.21 veio nos pacotes 1.1 e 1.3 (mesmos bytes nos dois). Ele grava na
 * memória interna do console e exige kernel modificado nela; num Xbox bloqueado/LT, que só roda o
 * BadAvatar em memória, isso pode impedir o console de ligar. A cópia de `Content/` aparecia na
 * Aurora ao lado dos jogos.
 *
 * Não confundir com o DashLaunch em memória: `BadUpdatePayload/default.xex`, `lhelper.xex` e
 * `launch.ini` são o que abre a Aurora e precisam continuar no dispositivo.
 * [[badavatar-pacote-lt-leva-instalador-do-dashlaunch-que-oferece-gravar-patch-na-nand_2026-12-28T16-50]]
 */
export const BUNDLED_DASHLAUNCH_FILES: readonly BundledStateFile[] = [
  {
    path: "apps/dash_launch_v3.21/for_xxbuild.zip",
    sizeBytes: 57911,
    sha256: "38fa854e48998c0894afcb610a1b44006aa6f9119a5efb500ad674311da628d5",
  },
  {
    path: "apps/dash_launch_v3.21/info_launch.ini",
    sizeBytes: 12648,
    sha256: "59ab10ff5e33a68ddc150942b7981774791f60b1dd03c6770269fa090f7b6aab",
  },
  {
    path: "apps/dash_launch_v3.21/Installer/default.xex",
    sizeBytes: 1701888,
    sha256: "7d18d34f17c7765e5cf61cf1c6d7684fefa8f5a9ce5250004541f2fc2f06c845",
  },
  {
    path: "apps/dash_launch_v3.21/launch_sysdll_exports_examples.c",
    sizeBytes: 8932,
    sha256: "d808a71a764d73402d237b9eaad6d377bda00ff285b7c03875f673712bef96cb",
  },
  {
    path: "apps/dash_launch_v3.21/readme.txt",
    sizeBytes: 32856,
    sha256: "69a1f98de896c58a409ac1adaa18480e69fb9a56b8883e3efcced025922028c1",
  },
  {
    path: "apps/dash_launch_v3.21/sample_launch.ini",
    sizeBytes: 173,
    sha256: "382112fa9daaec5db555fd194c6239ff57c993a4d46f5a1dc30cdc9052f536c4",
  },
  {
    path: "apps/dash_launch_v3.21/skin_src.zip",
    sizeBytes: 825475,
    sha256: "5dae5ac1bc4c823dfffe74ba7f66bb5e4560687c88ab51c4abce7636eb23b74f",
  },
  {
    path: "apps/dash_launch_v3.21/templog.py",
    sizeBytes: 3618,
    sha256: "9427285be9b5516f5c2207234e4d91177e44af7ef3e6874682aa4bc0bcedcd70",
  },
  {
    path: "apps/dash_launch_v3.21/XellLaunch/default.xex",
    sizeBytes: 26624,
    sha256: "5809bc7160ebe197c3e7edbd792e5dbdde1389da7b9a820361a895057c7dd258",
  },
  {
    path: "apps/dash_launch_v3.21/XellLaunch/readme.txt",
    sizeBytes: 523,
    sha256: "1cf866873d9e5cd2dba0214b8af96163a244b5abaedbe26a05bc3dafb24b2383",
  },
  {
    path: "Content/0000000000000000/10102001/00007000/DashLaunch 3.21",
    sizeBytes: 3321856,
    sha256: "e7b1f4430e5e2249d3dc7fa205ff1710db5869a04adcc5c257173f7e7d195506",
  },
];

const BADAVATAR_PAYLOAD_EXECUTABLE = "BadUpdatePayload/default.xex";
const DASHLAUNCH_DIRECTORIES = [
  "apps/dash_launch_v3.21/Installer",
  "apps/dash_launch_v3.21/XellLaunch",
  "apps/dash_launch_v3.21",
  "Content/0000000000000000/10102001/00007000",
  "Content/0000000000000000/10102001",
];

/**
 * Apaga do dispositivo as cópias byte a byte do instalador que este aplicativo gravou. Só age em
 * dispositivo com o BadAvatar: em RGH o DashLaunch é ferramenta legítima e o aplicativo nunca o
 * gravou. Um DashLaunch com outro conteúdo é do usuário e fica. Pastas só saem se ficarem vazias.
 */
export async function removeBundledDashLaunch(
  targetRoot: string,
  revalidateTarget: () => Promise<void> = async () => {},
  files: readonly BundledStateFile[] = BUNDLED_DASHLAUNCH_FILES,
): Promise<string[]> {
  if (!path.isAbsolute(targetRoot)) throw new Error("A remoção do DashLaunch exige uma raiz absoluta.");
  const root = path.resolve(targetRoot);
  try {
    await fs.access(path.join(root, ...BADAVATAR_PAYLOAD_EXECUTABLE.split("/")));
  } catch {
    return [];
  }

  const removed: string[] = [];
  for (const file of files) {
    if (!(await matchesBundle(root, file))) continue;
    await revalidateTarget();
    await fs.unlink(await checkedPath(root, file.path));
    removed.push(file.path);
  }
  if (removed.length > 0) {
    for (const directory of DASHLAUNCH_DIRECTORIES) {
      // Pasta com arquivo do usuário (ENOTEMPTY) ou já ausente: fica como está.
      await fs.rmdir(path.join(root, ...directory.split("/"))).catch(() => {});
    }
  }
  return removed;
}
