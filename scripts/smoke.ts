// Generates many operations across every playable stock map and checks each one.
// Usage: npm run smoke [-- <seedsPerMap>]   (default 50)

import { loadMap, loadMapIndex } from "../cli/data";
import { ENEMY_FACTIONS } from "../src/catalog/factions";
import { MISSIONS, generateOperation, reachableShare } from "../src/generate";
import type { Difficulty } from "../src/ops/context";
import { validateOperation } from "../src/validate";

const seeds = Number(process.argv[2] ?? 50);
const maps = loadMapIndex()
  .filter((m) => !m.hidden)
  .map((m) => m.id)
  .filter((id) => reachableShare(loadMap(id)) >= 0.5);

let ops = 0;
let failures = 0;
const t0 = performance.now();
for (const id of maps) {
  const map = loadMap(id);
  const counts: number[] = [];
  for (let seed = 1; seed <= seeds; seed++) {
    const difficulty = (((seed - 1) % 5) + 1) as Difficulty;
    try {
      const mission = MISSIONS[seed % MISSIONS.length]!;
      // Every faction, zombies and chickens included (a different step from the mission's, so all pairs come up).
      const faction = ENEMY_FACTIONS[Math.floor(seed / MISSIONS.length) % ENEMY_FACTIONS.length]!.id;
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
