// Hostage reinforcements: when the player grabs a hostage, a wave of faction soldiers spawns
// out of sight and comes looking. Each hostage gets its own one-shot trigger.
//
// "grab" links the trigger through the hostage's interactTriggerId (crates do the same in
// stock ops and still hand out their weapon). "zone" puts an invisible sensor box around the
// hostage instead (stock tutorial pattern), in case interacting with a hostage doesn't fire it.

import { FLOOR_OFFSET } from "../catalog/offsets";
import type { EnemyFaction } from "../catalog/factions";
import type { MapObject, Vec2 } from "../core/types";
import { type BuildContext, type Difficulty, depthWeight, round } from "./context";
import { type EnemyRole, soldierFields, spawnSafeRadius } from "./enemies";
import { Act, type TriggerAction, manualTrigger, sensorZone } from "./triggers";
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
/** Gap between soldiers coming out of the same spawn point. */
const STAGGER_MS = 900;
const ZONE = { width: 420, height: 260 };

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
  const actions: TriggerAction[] = [Act.message("[color=red]Hostage secured. Enemy reinforcements inbound![/color]")];
  for (const spot of spots) {
    ctx.spawnPoints.push({
      x: round(spot.x),
      y: round(spot.surfaceY - FLOOR_OFFSET.character),
      floorIndex: spot.floor.index,
      offset: FLOOR_OFFSET.character,
      label: "reinforcements",
    });
  }
  for (let i = 0; i < size; i++) {
    const point = ctx.spawnPoints[ctx.spawnPoints.length - spots.length + (i % spots.length)]!;
    const role: EnemyRole = rng.pick(["rifleman", "rifleman", "cqb", "cqb", "heavy"]);
    const fields = {
      ...soldierFields(ctx, faction, role),
      // Same flags the stock escape waves use (op_power_outage): roam and hunt the players.
      bRequireLOS: true,
      bExplore: true,
      bCanInvestigate: true,
      position: { x: point.x, y: point.y },
    };
    actions.push(Act.spawn(fields, 1500 + Math.floor(i / spots.length) * STAGGER_MS));
  }
  ctx.triggers.push(manualTrigger(triggerId, actions, { once: true }));

  if (mode === "grab") {
    hostage.interactTriggerId = triggerId;
  } else {
    const zone = sensorZone(ctx.ids.object(), triggerId, { x: hostage.position.x, y: round(hostageSpot.surfaceY - ZONE.height / 2) }, ZONE.width, ZONE.height);
    ctx.objects.push(zone as MapObject);
  }
  return size;
}
