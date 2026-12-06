// Hostage rescue (gameModeID "op_hostage"): hostages deep in the map, each with a few
// guards. The player picks a hostage up and carries them back to the player spawn, which
// is the rescue zone. No triggers needed (user playtest, docs/FORMAT.md).

import { FLOOR_OFFSET } from "../catalog/offsets";
import type { EnemyFaction } from "../catalog/factions";
import { HOSTAGE, HOSTAGE_HAIR_COLORS } from "../catalog/presets";
import type { MapObject } from "../core/types";
import type { Spot } from "../map/placement";
import { type BuildContext, type Difficulty, addAt, depthWeight } from "./context";
import { type EnemyRole, addSoldier, spawnSafeRadius } from "./enemies";
import { type ReinforcementMode, addObjectiveWave } from "./reinforcements";

export const MAX_HOSTAGES = 4;

export function defaultHostageCount(d: Difficulty): number {
  return d >= 4 ? 2 : 1;
}

export interface HostageSummary {
  hostages: number;
  guards: number;
  /** Soldiers that spawn when hostages are grabbed (all waves together). */
  reinforcements: number;
}

export function buildHostages(
  ctx: BuildContext,
  faction: EnemyFaction,
  count: number,
  reinforcements: ReinforcementMode = "grab",
): HostageSummary {
  const { rng, analysis, placer } = ctx;
  const summary: HostageSummary = { hostages: 0, guards: 0, reinforcements: 0 };
  const spawn = { x: ctx.spawn.x, y: ctx.spawn.y };
  const depth = depthWeight(ctx);
  // You have to carry them back, so the floor must lead back to the spawn as well.
  const floors = placer.reachableFloors.filter((f) => analysis.canReturn.has(f.index));
  const guardsEach = ctx.difficulty >= 4 ? 3 : 2;
  const placed: { hostage: MapObject; spot: Spot }[] = [];

  for (let i = 0; i < count; i++) {
    // Try far away first, then accept closer spots on maps that don't allow it.
    let spot = null;
    for (const share of [0.45, 0.3, 0.15]) {
      spot = placer.place({
        group: "hostage",
        spacing: 1200,
        flatOnly: true,
        minFloorLength: 160,
        floors,
        awayFrom: [{ point: spawn, distance: Math.max(spawnSafeRadius(ctx), ctx.mapWidth * share) }],
        weight: (f) => depth(f) ** 3 * (f.indoor ? 2 : 1),
      });
      if (spot) break;
    }
    if (!spot) break;
    const hostage = addAt(
      ctx,
      spot,
      "character",
      FLOOR_OFFSET,
      { ...HOSTAGE, avatar: { ...HOSTAGE.avatar, hairColor: rng.pick(HOSTAGE_HAIR_COLORS) } },
      "hostage",
      "HOSTAGE",
    );
    summary.hostages++;
    placed.push({ hostage, spot });

    // Guards stand close to the hostage.
    for (let g = 0; g < guardsEach; g++) {
      const guardSpot = placer.place({
        group: "enemy",
        spacing: 110,
        near: { point: { x: hostage.position.x, y: spot.surfaceY }, distance: 700 },
        awayFrom: [{ point: spawn, distance: spawnSafeRadius(ctx) }],
      });
      if (!guardSpot) continue;
      const role: EnemyRole = rng.pick(["rifleman", "rifleman", "cqb", "heavy"]);
      addSoldier(ctx, faction, guardSpot, role, { hold: rng.chance(0.6), label: "guard" });
      summary.guards++;
    }
  }

  // After all hostages are down, so no wave spawns on top of another hostage.
  if (reinforcements !== "off") {
    const all = placed.map((p) => ({ x: p.hostage.position.x, y: p.spot.surfaceY }));
    for (const { hostage, spot } of placed) {
      summary.reinforcements += addObjectiveWave(ctx, faction, hostage, spot, {
        mode: reinforcements,
        allObjectives: all,
        message: "[color=red]Hostage secured. Enemy reinforcements inbound![/color]",
        triggerPrefix: "trigger_hostage",
      });
    }
  }
  return summary;
}
