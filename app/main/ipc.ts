// IPC handlers: game folder, maps, and saving. Generation itself runs in the window (pure src/ core).

import { type BrowserWindow, app, dialog, ipcMain, net, shell } from "electron";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { AppSettings, InitialState, PickGameResult, SaveRequest, SaveResult } from "../shared/ipc";
import { type LoadedGame, findGameInstall, isInside, loadGame } from "./game";
import { loadSettings, saveSettings } from "./settings";

let settings: AppSettings;
let game: LoadedGame | null = null;
/** Files this app wrote, the only ones "Show in folder" will reveal. */
const saved = new Set<string>();

export function registerIpcHandlers(getWindow: () => BrowserWindow | null): void {
  settings = loadSettings();

  ipcMain.handle("app:init", async (): Promise<InitialState> => {
    const path = settings.gamePath && existsSync(settings.gamePath) ? settings.gamePath : findGameInstall();
    if (!path) return { settings, game: null };
    try {
      game = await loadGame(path, net.fetch);
      return { settings, game: game.info };
    } catch (err) {
      game = null;
      return { settings, game: null, gameError: (err as Error).message };
    }
  });

  ipcMain.handle("game:pick", async (): Promise<PickGameResult> => {
    const window = getWindow();
    if (!window) return { ok: false, message: "No window." };
    const picked = await dialog.showOpenDialog(window, {
      title: "Choose the Deadswitch Combat folder (steamapps/common/Deadswitch Combat, or the itch.io game folder)",
      properties: ["openDirectory"],
      ...(game ? { defaultPath: game.info.path } : {}),
    });
    if (picked.canceled || picked.filePaths.length === 0) return { ok: false, message: "No folder chosen." };
    try {
      const loaded = await loadGame(picked.filePaths[0]!, net.fetch);
      game = loaded;
      settings = { ...settings, gamePath: loaded.info.path };
      saveSettings(settings);
      return { ok: true, game: loaded.info };
    } catch (err) {
      return { ok: false, message: (err as Error).message };
    }
  });

  ipcMain.handle("map:load", (_e, id: unknown) => {
    const map = typeof id === "string" ? game?.maps.get(id) : undefined;
    if (!map) throw new Error(`Unknown map ${String(id)}`);
    return map;
  });

  ipcMain.handle("file:save", async (_e, req: SaveRequest): Promise<SaveResult> => {
    const window = getWindow();
    if (!window) return { ok: false, message: "No window." };
    if (typeof req?.name !== "string" || typeof req.text !== "string" || (req.kind !== "json" && req.kind !== "svg")) {
      return { ok: false, message: "Bad save request." };
    }
    const name = req.name.replace(/[\\/:*?"<>|]/g, "_");
    const dir = settings.saveDir && existsSync(settings.saveDir) ? settings.saveDir : app.getPath("downloads");
    const picked = await dialog.showSaveDialog(window, {
      title: req.kind === "json" ? "Save operation" : "Save preview",
      defaultPath: join(dir, name),
      filters: req.kind === "json" ? [{ name: "Operation", extensions: ["json"] }] : [{ name: "SVG image", extensions: ["svg"] }],
    });
    if (picked.canceled || !picked.filePath) return { ok: false, message: "Save cancelled." };
    if (game && isInside(game.info.path, picked.filePath)) {
      return { ok: false, message: "Not saved: that's inside the game folder. Save it somewhere else (e.g. Downloads) and open it with the editor's Load File." };
    }
    await writeFile(picked.filePath, req.text, "utf8");
    saved.add(picked.filePath);
    settings = { ...settings, saveDir: dirname(picked.filePath) };
    saveSettings(settings);
    return { ok: true, path: picked.filePath };
  });

  ipcMain.handle("file:show", (_e, path: unknown) => {
    if (typeof path === "string" && saved.has(path)) shell.showItemInFolder(path);
  });
}
