import { Tray, Menu, nativeImage, BrowserWindow } from "electron";
import fs from "fs";
import { getIconCandidates } from "./fileSystem";

export interface TrayOptions {
  onQuit: () => void;
}

let activeTray: Tray | null = null;

export function createTray(mainWindow: BrowserWindow, { onQuit }: TrayOptions): Tray {
  let trayIcon = nativeImage.createEmpty();
  for (const iconPath of getIconCandidates()) {
    if (!fs.existsSync(iconPath)) continue;
    const candidate = nativeImage.createFromPath(iconPath);
    if (!candidate.isEmpty()) {
      trayIcon = candidate.resize({ width: 16, height: 16 });
      break;
    }
  }

  const tray = new Tray(trayIcon);
  tray.setToolTip("GODsend");

  const open = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  };
  tray.on("double-click", open);
  tray.on("balloon-click", open);

  const menu = Menu.buildFromTemplate([
    { label: "Abrir", click: open },
    { label: "Sair", click: onQuit },
  ]);
  tray.setContextMenu(menu);

  activeTray = tray;
  return tray;
}

/** Show a notification balloon from the tray icon (no-op before the tray exists). */
export function showTrayBalloon(title: string, content: string): void {
  if (!activeTray || activeTray.isDestroyed()) return;
  activeTray.displayBalloon({ title, content });
}
