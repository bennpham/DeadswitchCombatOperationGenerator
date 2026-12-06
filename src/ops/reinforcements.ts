// Hostage reinforcements: when the player grabs a hostage, a wave of faction soldiers spawns
// out of sight and comes looking. Each hostage gets its own one-shot trigger.
//
// "grab" links the trigger through the hostage's interactTriggerId, which fires on pickup.
// "zone" puts an invisible sensor box around the hostage instead (stock tutorial pattern), so
// the wave comes as soon as a player reaches the hostage. Both confirmed in game.

import type { EnemyFaction } from "../catalog/factions";
import type { MapObject, Vec2 } from "../core/types";
import { type BuildContext, type Difficulty, depthWeight } from "./context";
import { spawnSafeRadius } from "./enemies";
import { Act, manualTrigger } from "./triggers";
import { addFloorZone, waveActions } from "./waves";
import type { Spot } from "../map/placement";

export const REINFORCEMENT_MODES = ["grab", "zone", "off"] as const;
export type ReinforcementMode = (typeof REINFORCEMENT_MODES)[number];

/** Soldiers per hostage grab. */
const WAVE: Record<Difficulty, [number, number]> = { 1: [2, 2], 2: [2, 3], 3: [3, 4], 4: [4, 5], 5: [5, 6] };
/**
 * How far waves spawn from the hostages, tried in order: off screen from every hostage, then
 * (crowded or tiny maps) closer, then only from the hostage that calls them in.
 */
const SPAWN_RULES = [
  { distance: 1600, allHostages: true },
  { distance: 1200, allHostages: true },
  { distance: 800, allHostages: true },
  { distance: 1200, allHostages: false },
  { distance: 800, allHostages: false },
] as const;

/** Adds the trigger (and the zone in "zone" mode). Returns the wave size, 0 if there was no room. */
export function addHostageReinforcements(
  ctx: BuildContext,
  faction: EnemyFaction,
  hostage: MapObject,
  hostageSpot: Spot,
  mode: Exclude<ReinforcementMode, "off">,
  /** Every hostage (surface points); waves stay off screen from all of them. */
  allHostages: readonly Vec2[],
): number {
  const { rng, placer } = ctx;
  const depth = depthWeight(ctx);
  const at = { x: hostage.position.x, y: hostageSpot.surfaceY };

  // One or two spawn points, preferring the far side of the map.
  const spots: Spot[] = [];
  const wanted = ctx.difficulty >= 3 ? 2 : 1;
  for (const { distance, allHostages: avoidAll } of SPAWN_RULES) {
    while (spots.length < wanted) {
      const spot = placer.place({
        group: "reinforcement",
        spacing: 500,
        awayFrom: [
          ...[at, ...(avoidAll ? allHostages : [])].map((point) => ({ point, distance })),
          { point: { x: ctx.spawn.x, y: ctx.spawn.y }, distance: spawnSafeRadius(ctx) },
        ],
        weight: (f) => depth(f) ** 2,
      });
      if (!spot) break;
      spots.push(spot);
    }
    if (spots.length > 0) break;
  }
  if (spots.length === 0) return 0;

  const triggerId = `trigger_hostage_${hostage.id}`;
  const size = rng.int(...WAVE[ctx.difficulty]);
  const actions = [
    Act.message("[color=red]Hostage secured. Enemy reinforcements inbound![/color]"),
    ...waveActions(ctx, faction, spots, size, "reinforcements", 1500),
  ];
  ctx.triggers.push(manualTrigger(triggerId, actions, { once: true }));

  if (mode === "grab") {
    hostage.interactTriggerId = triggerId;
  } else {
    addFloorZone(ctx, triggerId, hostage.position.x, hostageSpot.surfaceY);
  }
  return size;
}
