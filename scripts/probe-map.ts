// The map a probe script builds on: from the `npm run scan` snapshot in data/ when there is one,
// else read from the game the way the app reads it (app/main/game.ts): a Steam folder, or for the
// itch.io build (no map files on disk) the online game it plays, in memory only. Nothing is
// written anywhere but out/probes/.

import fs from "node:fs";
import path from "node:path";
import { findGameInstall, loadGame } from "../app/main/game";
import { MAPS_DIR, loadMap } from "../cli/data";
import { GAME_VERSION } from "../src/catalog/items.generated";
import type { DscMap } from "../src/core/types";

export async function probeMap(id: string): Promise<{ map: DscMap; gameVersion: string }> {
  if (fs.existsSync(path.join(MAPS_DIR, `${id}.json`))) return { map: loadMap(id), gameVersion: GAME_VERSION };
  const dir = findGameInstall();
  if (!dir) {
    throw new Error("No map snapshot in data/ and no game found. Run `npm run scan`, or set DSC_GAME_DIR to the game's folder (Steam or itch.io).");
  }
  console.log(`No snapshot in data/: reading maps from the game at ${dir}...`);
  const game = await loadGame(dir);
  const map = game.maps.get(id);
  if (!map) throw new Error(`Unknown map "${id}". Known: ${[...game.maps.keys()].sort().join(", ")}`);
  console.log(`Game ${game.info.version}${game.info.online ? " (online)" : ""}, map ${id}.\n`);
  return { map, gameVersion: game.info.version };
}
