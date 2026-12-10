// Generates many operations across every playable stock map and checks each one.
// Usage: npm run smoke [-- <seedsPerMap>]   (default 50)
// Maps come from the `npm run scan` snapshot in data/ when there is one, else from the game the
// way the app reads them (app/main/game.ts): for the itch.io build, the online game, in memory only.

import { findGameInstall, loadGame } from "../app/main/game";
import { MIN_REACHABLE_SHARE, hasMapSnapshot, loadMap, loadMapIndex } from "../cli/data";
import { ENEMY_FACTIONS } from "../src/catalog/factions";
import type { DscMap } from "../src/core/types";
import { MISSIONS, SCRIPTED, generateOperation, reachableShare } from "../src/generate";
import type { Difficulty } from "../src/ops/context";
import { validateOperation } from "../src/validate";

const seeds = Number(process.argv[2] ?? 50);
/** The four built-in modes, plus the scripted Mission (only ever picked by hand in the app and CLI). */
const ROTATION = [...MISSIONS, SCRIPTED] as const;

/** Every map listed in game, by id. */
async function listedMaps(): Promise<Map<string, DscMap>> {
  if (hasMapSnapshot()) return new Map(loadMapIndex().filter((m) => !m.hidden).map((m) => [m.id, loadMap(m.id)]));
  const dir = findGameInstall();
  if (!dir) throw new Error("No map snapshot in data/ and no game found. Run `npm run scan`, or set DSC_GAME_DIR to the game's folder (Steam or itch.io).");
  console.log(`No snapshot in data/: reading maps from the game at ${dir}...`);
  const game = await loadGame(dir);
  console.log(`Game ${game.info.version}${game.info.online ? " (online)" : ""}.\n`);
  const listed = new Set(game.info.maps.filter((m) => !m.hidden).map((m) => m.id));
  return new Map([...game.maps].filter(([id]) => listed.has(id)));
}

const all = await listedMaps();
const maps = [...all.keys()].filter((id) => reachableShare(all.get(id)!) >= MIN_REACHABLE_SHARE);

let ops = 0;
let failures = 0;
const t0 = performance.now();
for (const id of maps) {
  const map = all.get(id)!;
  const counts: number[] = [];
  for (let seed = 1; seed <= seeds; seed++) {
    const difficulty = (((seed - 1) % 5) + 1) as Difficulty;
    try {
      const mission = ROTATION[seed % ROTATION.length]!;
      // Every faction, zombies and chickens included (a different step from the mission's, so all pairs come up).
      const faction = ENEMY_FACTIONS[Math.floor(seed / ROTATION.length) % ENEMY_FACTIONS.length]!.id;
      const r = generateOperation({ map, seed, difficulty, mission, faction, date: "2026-01-01T00:00:00.000Z", gameVersion: "smoke" });
      const errors = validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints);
      if (errors.length > 0) {
        failures++;
        console.error(`${id} seed ${seed} (${mission}, ${faction}): ${errors.slice(0, 3).join("; ")}`);
      }
      const e = r.summary.enemies;
      counts.push(e.soldiers + e.juggernauts + e.bosses + e.turrets + e.drones);
    } catch (err) {
      failures++;
      console.error(`${id} seed ${seed}: threw ${(err as Error).message}`);
    }
    ops++;
  }
  const min = Math.min(...counts);
  const max = Math.max(...counts);
  console.log(`${id.padEnd(16)} ${seeds} ops, enemies ${min}-${max}`);
}
console.log(`\n${ops} operations, ${failures} failures, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
process.exitCode = failures > 0 ? 1 : 0;
