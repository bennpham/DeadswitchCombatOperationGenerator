// App settings in Electron's userData folder (settings.json).

import { app } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AppSettings } from "../shared/ipc";

const DEFAULTS: AppSettings = { gamePath: "", saveDir: "" };

function settingsPath(): string {
  return join(app.getPath("userData"), "settings.json");
}

export function loadSettings(): AppSettings {
  try {
    if (existsSync(settingsPath())) {
      const saved = JSON.parse(readFileSync(settingsPath(), "utf8")) as Partial<AppSettings>;
      return {
        gamePath: typeof saved.gamePath === "string" ? saved.gamePath : "",
        saveDir: typeof saved.saveDir === "string" ? saved.saveDir : "",
      };
    }
  } catch {
    // Corrupt settings fall back to the defaults.
  }
  return { ...DEFAULTS };
}

export function saveSettings(settings: AppSettings): void {
  writeFileSync(settingsPath(), JSON.stringify(settings, null, 2));
}
