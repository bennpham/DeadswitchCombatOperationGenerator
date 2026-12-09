// What the main process and the window say to each other (app/preload exposes it as window.api).

import type { DscMap } from "../../src/core/types";

export interface AppSettings {
  /** Deadswitch Combat install folder (Steam: has assets/json/maps.json; or the itch.io build). "" = look in the usual places. */
  gamePath: string;
  /** Folder the last op was saved to ("" = Downloads). */
  saveDir: string;
}

export interface MapEntry {
  id: string;
  name: string;
  width: number;
  height: number;
  /** Not listed in the game's map menu (city, outskirts, range, island, test). */
  hidden: boolean;
  /** In the pool "Random" picks from: listed and mostly walkable. */
  random: boolean;
}

export interface GameInfo {
  path: string;
  /** The installed game's version (written into each op). */
  version: string;
  /** The itch.io build has no game files: the URL its maps were read from (the online game it plays). */
  online?: string;
  maps: MapEntry[];
}

export interface InitialState {
  settings: AppSettings;
  /** null when no install was found: the window asks for the folder. */
  game: GameInfo | null;
  /** Why the game couldn't be read, when it couldn't. */
  gameError?: string;
}

export type PickGameResult = { ok: true; game: GameInfo } | { ok: false; message: string };

export interface SaveRequest {
  /** Suggested file name, e.g. Operation_Red_Hammer_8101.json */
  name: string;
  text: string;
  kind: "json" | "svg";
}

export type SaveResult = { ok: true; path: string } | { ok: false; message: string };

export interface RendererApi {
  init(): Promise<InitialState>;
  /** Ask for the game folder; remembers it when it holds the game. */
  pickGameFolder(): Promise<PickGameResult>;
  /** A map from the game's files (only ids from GameInfo.maps). */
  loadMap(id: string): Promise<DscMap>;
  /** Save As dialog, then write the file. Never into the game folder. */
  saveFile(req: SaveRequest): Promise<SaveResult>;
  /** Show a file this app saved in Explorer / Finder. */
  showInFolder(path: string): Promise<void>;
}
