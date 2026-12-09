// Ambushes: an invisible sensor zone on a floor the player will cross. Walking into it spawns
// a squad close by but out of sight, which comes hunting. Uses the sensor-zone trigger that was
// confirmed in game with hostage reinforcements (--reinforcements zone).

import type { EnemyFaction } from "../catalog/factions";
import type { Vec2 } from "../core/types";
import type { Spot } from "../map/placement";
import { type BuildContext, type Difficulty, depthWeight } from "./context";
import { spawnSafeRadius } from "./enemies";
import { Act, manualTrigger } from "./triggers";
import { ZONE, addFloorZone, waveActions } from "./waves";

export const MAX_AMBUSHES = 5;

export function defaultAmbushCount(d: Difficulty): number {
  return ({ 1: 1, 2: 1, 3: 2, 4: 2, 5: 3 } as const)[d];
}

/** Units per ambush (times the faction's horde factor). */
const SQUAD: Record<Difficulty, [number, number]> = { 1: [2, 2], 2: [2, 3], 3: [3, 3], 4: [3, 4], 5: [4, 5] };
/** Ambushers spawn this far from the zone: close enough to hit fast, far enough to be unseen. */
const RINGS = [
  { min: 900, max: 1500 },
  { min: 700, max: 1900 },
] as const;
/** Zones keep clear of the start and of hostages (those have their own triggers). */
const CLEAR_OF_HOSTAGE = 900;

export interface AmbushSummary {
  zones: number;
  soldiers: number;
}

export function buildAmbushes(ctx: BuildContext, faction: EnemyFaction, count: number, hostages: readonly Vec2[] = []): AmbushSummary {
  const { rng, placer } = ctx;
  const summary: AmbushSummary = { zones: 0, soldiers: 0 };
  const spawn = { x: ctx.spawn.x, y: ctx.spawn.y };
  const depth = depthWeight(ctx);

  for (let i = 0; i < count; i++) {
    const zoneSpot = placer.place({
      group: "ambush",
      spacing: 2000,
      flatOnly: true,
      minFloorLength: ZONE.width,
      margin: ZONE.width / 2,
      awayFrom: [
        { point: spawn, distance: Math.max(1400, spawnSafeRadius(ctx)) },
        ...hostages.map((point) => ({ point, distance: CLEAR_OF_HOSTAGE })),
      ],
      weight: depth,
    });
    if (!zoneSpot) break;
    const at = { x: zoneSpot.x, y: zoneSpot.surfaceY };

    const spots = ambushSpawnSpots(ctx, at, ctx.difficulty >= 3 ? 2 : 1);
    if (spots.length === 0) continue;

    const zone = addFloorZone(ctx, "", zoneSpot.x, zoneSpot.surfaceY);
    const triggerId = `trigger_ambush_${zone.id}`;
    zone.playerCollideTriggerId = triggerId;
    const size = Math.round(rng.int(...SQUAD[ctx.difficulty]) * faction.horde);
    ctx.triggers.push(
      manualTrigger(
        triggerId,
        [Act.message(faction.messages.ambush), ...waveActions(ctx, faction, spots, size, "ambush", 300)],
        { once: true },
      ),
    );
    summary.zones++;
    summary.soldiers += size;
  }
  return summary;
}

/**
 * Where an ambush squad comes from: up to `wanted` spots 900-1500 px from the zone (700-1900 if
 * none fit), out of sight but close enough to hit fast, and clear of the player start.
 */
export function ambushSpawnSpots(ctx: BuildContext, at: Vec2, wanted: number): Spot[] {
  const spawn = { x: ctx.spawn.x, y: ctx.spawn.y };
  const spots: Spot[] = [];
  for (const ring of RINGS) {
    while (spots.length < wanted) {
      const spot = ctx.placer.place({
        group: "ambush-spawn",
        spacing: 500,
        near: { point: at, distance: ring.max },
        awayFrom: [
          { point: at, distance: ring.min },
          { point: spawn, distance: spawnSafeRadius(ctx) },
        ],
      });
      if (!spot) break;
      spots.push(spot);
    }
    if (spots.length > 0) break;
  }
  return spots;
}
