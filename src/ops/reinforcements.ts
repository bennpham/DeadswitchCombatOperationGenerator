// Objective reinforcements: when the player uses an objective (picks up a hostage, plants a
// bomb), a wave of faction units spawns out of sight and comes looking. Each objective gets
// its own one-shot trigger.
//
// "grab" links the trigger through the objective's interactTriggerId, which fires when it's
// used (hostage pickup confirmed in game). "zone" puts an invisible sensor box around it
// instead (stock tutorial pattern), so the wave comes as soon as a player gets there. Both
// confirmed in game with hostages.

import type { EnemyFaction } from "../catalog/factions";
import type { MapObject, Vec2 } from "../core/types";
import { type BuildContext, type Difficulty, depthWeight } from "./context";
import { spawnSafeRadius } from "./enemies";
import { Act, manualTrigger, onDamagedTrigger } from "./triggers";
import { addFloorZone, waveActions } from "./waves";
import type { Spot } from "../map/placement";

export const REINFORCEMENT_MODES = ["grab", "zone", "off"] as const;
export type ReinforcementMode = (typeof REINFORCEMENT_MODES)[number];

/** Units per wave (times the faction's horde factor). */
const WAVE: Record<Difficulty, [number, number]> = { 1: [2, 2], 2: [2, 3], 3: [3, 4], 4: [4, 5], 5: [5, 6] };
/**
 * How far waves spawn from the objectives, tried in order: out of sight of every objective,
 * then (crowded or tiny maps) closer, then only away from the one that calls them in.
 */
const SPAWN_RULES = [
  { distance: 1600, allObjectives: true },
  { distance: 1200, allObjectives: true },
  { distance: 800, allObjectives: true },
  { distance: 1200, allObjectives: false },
  { distance: 800, allObjectives: false },
] as const;

export interface WaveOptions {
  mode: Exclude<ReinforcementMode, "off">;
  /** Every objective of this kind (surface points); waves stay out of sight of all of them. */
  allObjectives: readonly Vec2[];
  /** On-screen message when the wave is called in. */
  message: string;
  /** Trigger id prefix, e.g. "trigger_hostage". */
  triggerPrefix: string;
  /**
   * What "grab" means for this objective: "interact" (picking up a hostage, planting a bomb) or
   * "damaged" (the VIP is shot). Default "interact".
   */
  grabEvent?: "interact" | "damaged";
  /** Skip the farthest spawn rules (e.g. bombs: the wave has to arrive before it goes off). */
  maxDistance?: number;
}

/** Adds the trigger (and the zone in "zone" mode). Returns the wave size, 0 if there was no room. */
export function addObjectiveWave(
  ctx: BuildContext,
  faction: EnemyFaction,
  objective: MapObject,
  objectiveSpot: Spot,
  opts: WaveOptions,
): number {
  const { rng, placer } = ctx;
  const depth = depthWeight(ctx);
  const at = { x: objective.position.x, y: objectiveSpot.surfaceY };

  // One or two spawn points, preferring the far side of the map.
  const spots: Spot[] = [];
  const wanted = ctx.difficulty >= 3 ? 2 : 1;
  const rules = SPAWN_RULES.filter((r) => r.distance <= (opts.maxDistance ?? Infinity));
  for (const { distance, allObjectives: avoidAll } of rules) {
    while (spots.length < wanted) {
      const spot = placer.place({
        group: "reinforcement",
        spacing: 500,
        awayFrom: [
          ...[at, ...(avoidAll ? opts.allObjectives : [])].map((point) => ({ point, distance })),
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

  const triggerId = `${opts.triggerPrefix}_${objective.id}`;
  const size = Math.round(rng.int(...WAVE[ctx.difficulty]) * faction.horde);
  const actions = [Act.message(opts.message), ...waveActions(ctx, faction, spots, size, "reinforcements", 1500)];
  if (opts.mode === "grab" && opts.grabEvent === "damaged") {
    ctx.triggers.push(onDamagedTrigger(triggerId, objective.id, actions));
  } else if (opts.mode === "grab") {
    ctx.triggers.push(manualTrigger(triggerId, actions, { once: true }));
    objective.interactTriggerId = triggerId;
  } else {
    ctx.triggers.push(manualTrigger(triggerId, actions, { once: true }));
    addFloorZone(ctx, triggerId, objective.position.x, objectiveSpot.surfaceY);
  }
  return size;
}
