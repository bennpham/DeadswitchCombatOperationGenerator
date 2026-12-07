// Finds the Deadswitch Combat install and reads its maps, read-only. The app works from the
// player's own copy of the game, so no game content is ever shipped with it or kept in the repo.
// (scripts/scan-game.mjs does the same reading for the CLI's data/ snapshot.)

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve, isAbsolute } from "node:path";
import type { DscMap } from "../../src/core/types";
import { reachableShare } from "../../src/generate";
import type { GameInfo, MapEntry } from "../shared/ipc";

const GAME_DIR_NAME = "Deadswitch Combat";
/** `map: "random"` needs this share of the map reachable on foot (same as the CLI: cli/data.ts). */
const MIN_REACHABLE_SHARE = 0.5;

/** Steam library folders to look in: the usual install places plus every library Steam lists. */
export function steamLibraryCandidates(platform: NodeJS.Platform = process.platform): string[] {
  const roots: string[] = [];
  if (platform === "win32") {
    for (const drive of "CDEFGHIJKLMNOPQRSTUVWXYZ") {
      for (const sub of ["Program Files (x86)/Steam", "Program Files/Steam", "SteamLibrary", "Steam", "Games/Steam", "Games/SteamLibrary"]) {
        roots.push(`${drive}:/${sub}`);
      }
    }
  } else {
    const home = homedir();
    roots.push(
      join(home, ".steam/steam"),
      join(home, ".local/share/Steam"),
      join(home, ".var/app/com.valvesoftware.Steam/.local/share/Steam"),
      join(home, "snap/steam/common/.local/share/Steam"),
      join(home, "Library/Application Support/Steam"),
    );
  }
  for (const root of [...roots]) {
    const vdf = safeRead(join(root, "steamapps", "libraryfolders.vdf"));
    if (vdf === null) continue;
    for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) roots.push(m[1]!.replace(/\\\\/g, "/"));
  }
  return [...new Set(roots)];
}

export function isGameInstall(dir: string): boolean {
  return existsSync(join(dir, "assets", "json", "maps.json")) && existsSync(join(dir, "assets", "json", "maps"));
}

/** The install folder, or null when none of the usual places has one. */
export function findGameInstall(): string | null {
  const env = process.env.DSC_GAME_DIR;
  if (env && isGameInstall(env)) return env;
  for (const lib of steamLibraryCandidates()) {
    const dir = join(lib, "steamapps", "common", GAME_DIR_NAME);
    if (isGameInstall(dir)) return dir;
  }
  return null;
}

/** True when `file` is the game folder or inside it (the app never writes there). */
export function isInside(dir: string, file: string): boolean {
  const rel = relative(resolve(dir), resolve(file));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export interface LoadedGame {
  info: GameInfo;
  maps: Map<string, DscMap>;
}

/** Read the game's version and every map. Throws with a readable message when it can't. */
export function loadGame(dir: string): LoadedGame {
  if (!isGameInstall(dir)) throw new Error(`${dir} doesn't look like the Deadswitch Combat folder (no assets/json/maps.json).`);
  const json = join(dir, "assets", "json");
  const version = String((readJson(join(dir, "package.json")) as { version?: unknown } | null)?.version ?? "unknown");
  const registry = (readJson(join(json, "maps.json")) as { id: string; bHidden?: boolean }[] | null) ?? [];
  const listed = new Map(registry.map((m) => [m.id, m]));

  const maps = new Map<string, DscMap>();
  const entries: MapEntry[] = [];
  for (const file of readdirSync(join(json, "maps")).filter((f) => f.endsWith(".json")).sort()) {
    const map = readJson(join(json, "maps", file)) as DscMap | null;
    if (!map || typeof map.id !== "string" || !map.bounds || !Array.isArray(map.objects)) continue;
    const reg = listed.get(map.id);
    const hidden = !reg || reg.bHidden === true;
    let random = false;
    if (!hidden) {
      try {
        random = reachableShare(map) >= MIN_REACHABLE_SHARE;
      } catch {
        // A map the analyzer can't read stays out of Random (it can still be picked by name).
      }
    }
    maps.set(map.id, map);
    entries.push({ id: map.id, name: String(map.name ?? map.id), width: map.bounds.width, height: map.bounds.height, hidden, random });
  }
  if (entries.length === 0) throw new Error(`No maps found in ${join(json, "maps")}.`);
  return { info: { path: dir, version, maps: entries }, maps };
}

function readJson(file: string): unknown {
  const text = safeRead(file);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function safeRead(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}
