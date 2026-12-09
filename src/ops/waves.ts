// Shared pieces for triggered enemy spawns (hostage reinforcements, ambushes).

import { FLOOR_OFFSET } from "../catalog/offsets";
import type { EnemyFaction } from "../catalog/factions";
import type { MapObject } from "../core/types";
import type { Spot } from "../map/placement";
import { type BuildContext, type Difficulty, round } from "./context";
import { type EnemyRole, enemyFields, enemyHeavy, unitOffset } from "./enemies";
import { Act, type TriggerAction, sensorZone } from "./triggers";

/** Gap between soldiers coming out of the same spawn point. */
export const STAGGER_MS = 900;
/** Sensor box size: about a room wide, a bit taller than a character. */
export const ZONE = { width: 420, height: 260 };
/** Chance that a wave (one reinforcement wave or one ambush squad) brings a juggernaut (or the faction's heavy). */
export const WAVE_JUGGERNAUT_CHANCE: Record<Difficulty, number> = { 1: 0, 2: 0.05, 3: 0.15, 4: 0.3, 5: 0.5 };

/**
 * Spawn actions for `size` faction units spread over `spots`, staggered so they don't stack.
 * Records each spot in ctx.spawnPoints so the validator and preview see it. By difficulty, the
 * last unit may be the faction's heavy instead (same wave size; being slow, he comes last anyway).
 */
export function waveActions(
  ctx: BuildContext,
  faction: EnemyFaction,
  spots: readonly Spot[],
  size: number,
  label: string,
  firstDelay: number,
): TriggerAction[] {
  const offset = FLOOR_OFFSET[unitOffset(faction)];
  const points = spots.map((spot) => {
    const point = {
      x: round(spot.x),
      y: round(spot.surfaceY - offset),
      floorIndex: spot.floor.index,
      offset,
      label,
    };
    ctx.spawnPoints.push(point);
    return point;
  });
  const chance = WAVE_JUGGERNAUT_CHANCE[ctx.difficulty];
  // No roll at all where the chance is 0, so those seeds don't change.
  const juggernaut = size >= 2 && chance > 0 && ctx.rng.chance(chance);
  const actions: TriggerAction[] = [];
  for (let i = 0; i < size; i++) {
    const point = points[i % points.length]!;
    const fields = {
      ...(juggernaut && i === size - 1
        ? enemyHeavy(ctx, faction)
        : enemyFields(ctx, faction, ctx.rng.pick<EnemyRole>(["rifleman", "rifleman", "cqb", "cqb", "heavy"]))),
      // Same flags the stock escape waves use (op_power_outage): roam and hunt the players.
      bRequireLOS: true,
      bExplore: true,
      bCanInvestigate: true,
      position: { x: point.x, y: point.y },
    };
    actions.push(Act.spawn(fields, firstDelay + Math.floor(i / points.length) * STAGGER_MS));
  }
  return actions;
}

/** An invisible box standing on a floor at x that runs `triggerId` when a player walks in. */
export function addFloorZone(ctx: BuildContext, triggerId: string, x: number, surfaceY: number): MapObject {
  const zone = sensorZone(ctx.ids.object(), triggerId, { x: round(x), y: round(surfaceY - ZONE.height / 2) }, ZONE.width, ZONE.height) as MapObject;
  ctx.objects.push(zone);
  return zone;
}
