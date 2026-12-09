// Finds the Deadswitch Combat install and reads its maps, read-only. The app works from the
// player's own copy of the game, so no game content is ever shipped with it or kept in the repo.
// (scripts/scan-game.mjs does the same reading for the CLI's data/ snapshot.)
//
// Two kinds of install:
// - Steam (and any build with the game's files on disk): assets/json/maps.json and assets/json/maps/.
// - The itch.io build: an NW.js window whose index.html only frames the online game
//   (https://xwilkinx.com/play/combat/...). It has no game files, so the maps are read from the
//   online game the launcher plays, at the version it would load. They are kept in memory only.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve, isAbsolute } from "node:path";
import type { DscMap } from "../../src/core/types";
import { reachableShare } from "../../src/generate";
import type { GameInfo, MapEntry } from "../shared/ipc";

const GAME_DIR_NAME = "Deadswitch Combat";
/** `map: "random"` needs this share of the map reachable on foot (same as the CLI: cli/data.ts). */
const MIN_REACHABLE_SHARE = 0.5;

/** The online game the itch.io launcher frames. Its page reads the live version from VERSION_URL. */
const ONLINE_ROOT = "https://xwilkinx.com/play/combat/";
const VERSION_URL = "https://xwilkinx.com/data/combat/version.txt";
/** Maps the game has but doesn't list in maps.json (the Steam folder holds them too). Missing ones are skipped. */
const UNLISTED_MAP_IDS = ["map_outskirts", "map_island", "map_test"];
const FETCH_TIMEOUT_MS = 20_000;

/** The part of fetch the online reader uses (global fetch and Electron's net.fetch both fit). */
export type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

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

/** Folders an itch.io copy is usually in: the itch app's install folder and the usual places people unzip games. */
export function itchFolderCandidates(platform: NodeJS.Platform = process.platform, home: string = homedir()): string[] {
  const parents =
    platform === "win32"
      ? [join(process.env.APPDATA ?? join(home, "AppData/Roaming"), "itch/apps"), join(home, "Games"), join(home, "Desktop"), join(home, "Downloads")]
      : [
          join(home, ".config/itch/apps"),
          join(home, "Library/Application Support/itch/apps"),
          join(home, "Applications"),
          join(home, "Games"),
          join(home, "games"),
          join(home, "Downloads"),
        ];
  const found: string[] = [];
  for (const parent of parents) {
    let names: string[];
    try {
      names = readdirSync(parent);
    } catch {
      continue;
    }
    for (const name of names) if (/dead\s*-?\s*switch/i.test(name)) found.push(join(parent, name));
  }
  return found;
}

/** The game's files are on disk (the Steam build). */
export function isGameInstall(dir: string): boolean {
  return existsSync(join(dir, "assets", "json", "maps.json")) && existsSync(join(dir, "assets", "json", "maps"));
}

/** The itch.io build: index.html frames the online game. Returns the framed URL, or null. */
export function onlineLauncherUrl(dir: string): string | null {
  const html = safeRead(join(dir, "index.html"));
  if (html === null) return null;
  const m = /<iframe\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i.exec(html);
  return m && m[1]!.startsWith(ONLINE_ROOT) ? m[1]! : null;
}

/** Either kind of install. */
export function isGameFolder(dir: string): boolean {
  return isGameInstall(dir) || onlineLauncherUrl(dir) !== null;
}

/** The install folder, or null when none of the usual places has one. */
export function findGameInstall(): string | null {
  const env = process.env.DSC_GAME_DIR;
  if (env && isGameFolder(env)) return env;
  for (const lib of steamLibraryCandidates()) {
    const dir = join(lib, "steamapps", "common", GAME_DIR_NAME);
    if (isGameInstall(dir)) return dir;
  }
  for (const dir of itchFolderCandidates()) if (isGameFolder(dir)) return dir;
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

/**
 * Read the game's version and every map: from the folder, or for the itch.io build from the
 * online game. Throws with a readable message when it can't.
 */
export async function loadGame(dir: string, fetchFn: Fetch = fetch): Promise<LoadedGame> {
  if (isGameInstall(dir)) return loadFromFolder(dir);
  if (onlineLauncherUrl(dir) !== null) return loadOnline(dir, fetchFn);
  throw new Error(
    `${dir} doesn't look like the Deadswitch Combat folder (no assets/json/maps.json, and no index.html that opens the online game as the itch.io build does).`,
  );
}

function loadFromFolder(dir: string): LoadedGame {
  const json = join(dir, "assets", "json");
  const version = String((readJson(join(dir, "package.json")) as { version?: unknown } | null)?.version ?? "unknown");
  const registry = readJson(join(json, "maps.json"));
  const files = readdirSync(join(json, "maps"))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => readJson(join(json, "maps", f)));
  return buildGame({ path: dir, version }, registry, files, join(json, "maps"));
}

async function loadOnline(dir: string, fetchFn: Fetch): Promise<LoadedGame> {
  const get = async (url: string): Promise<string | null> => {
    let res: Awaited<ReturnType<Fetch>>;
    try {
      res = await fetchFn(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    } catch (err) {
      throw new Error(`Couldn't reach the online game to read its maps (${url}: ${(err as Error).message}). The itch.io build plays online, so this needs an internet connection.`);
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`The online game answered ${res.status} for ${url}.`);
    return res.text();
  };

  const version = (await get(VERSION_URL))?.trim() ?? "";
  if (!/^[\w.+-]+$/.test(version)) throw new Error(`Couldn't read the online game's version from ${VERSION_URL}.`);
  const base = `${ONLINE_ROOT}${version}/assets/json/`;

  const registryText = await get(`${base}maps.json`);
  const registry = registryText === null ? null : parseJson(registryText);
  if (!Array.isArray(registry)) throw new Error(`Couldn't read the map list from ${base}maps.json.`);
  const ids = [...new Set([...registry.map((m: { id?: unknown }) => m?.id), ...UNLISTED_MAP_IDS])].filter(
    (id): id is string => typeof id === "string" && /^[\w-]+$/.test(id),
  );
  const files = await Promise.all(ids.map(async (id) => parseJson((await get(`${base}maps/${id}.json`)) ?? "")));
  return buildGame({ path: dir, version, online: base }, registry, files, `${base}maps/`);
}

/** The map list both readers end with. `where` names the maps' location in the error message. */
function buildGame(info: Omit<GameInfo, "maps">, registry: unknown, files: unknown[], where: string): LoadedGame {
  const listed = new Map((Array.isArray(registry) ? (registry as { id: string; bHidden?: boolean }[]) : []).map((m) => [m?.id, m]));
  const maps = new Map<string, DscMap>();
  const entries: MapEntry[] = [];
  for (const file of files) {
    const map = file as DscMap | null;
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
  if (entries.length === 0) throw new Error(`No maps found in ${where}.`);
  return { info: { ...info, maps: entries }, maps };
}

function readJson(file: string): unknown {
  const text = safeRead(file);
  return text === null ? null : parseJson(text);
}

function parseJson(text: string): unknown {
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
