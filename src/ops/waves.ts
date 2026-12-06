// Shared pieces for triggered enemy spawns (hostage reinforcements, ambushes).

import { FLOOR_OFFSET } from "../catalog/offsets";
import type { EnemyFaction } from "../catalog/factions";
import type { MapObject } from "../core/types";
import type { Spot } from "../map/placement";
import { type BuildContext, round } from "./context";
import { type EnemyRole, soldierFields } from "./enemies";
import { Act, type TriggerAction, sensorZone } from "./triggers";

/** Gap between soldiers coming out of the same spawn point. */
const STAGGER_MS = 900;
/** Sensor box size: about a room wide, a bit taller than a character. */
export const ZONE = { width: 420, height: 260 };

/**
 * Spawn actions for `size` soldiers spread over `spots`, staggered so they don't stack.
 * Records each spot in ctx.spawnPoints so the validator and preview see it.
 */
export function waveActions(
  ctx: BuildContext,
  faction: EnemyFaction,
  spots: readonly Spot[],
  size: number,
  label: string,
  firstDelay: number,
): TriggerAction[] {
  const points = spots.map((spot) => {
    const point = {
      x: round(spot.x),
      y: round(spot.surfaceY - FLOOR_OFFSET.character),
      floorIndex: spot.floor.index,
      offset: FLOOR_OFFSET.character,
      label,
    };
    ctx.spawnPoints.push(point);
    return point;
  });
  const actions: TriggerAction[] = [];
  for (let i = 0; i < size; i++) {
    const point = points[i % points.length]!;
    const role: EnemyRole = ctx.rng.pick(["rifleman", "rifleman", "cqb", "cqb", "heavy"]);
    const fields = {
      ...soldierFields(ctx, faction, role),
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
