// Sabotage (gameModeID "op_bomb"; the editor calls it "Operation: Sabotage"): bomb targets deep
// in the map, each with guards. The player plants a bomb at each target and defends it until it
// goes off; when every target has blown, the mission is won. No triggers needed (user playtest,
// 2_bombs_Downturn.json). Planting can call in a reinforcement wave, as grabbing a hostage does.

import { FLOOR_OFFSET } from "../catalog/offsets";
import type { EnemyFaction } from "../catalog/factions";
import { BOMB_TARGET } from "../catalog/presets";
import type { MapObject } from "../core/types";
import type { Spot } from "../map/placement";
import { type BuildContext, type Difficulty, addAt, depthWeight } from "./context";
import { type EnemyRole, addSoldier, spawnSafeRadius } from "./enemies";
import { type ReinforcementMode, addObjectiveWave } from "./reinforcements";

export function defaultBombCount(d: Difficulty): number {
  return d >= 4 ? 3 : 2;
}

/**
 * Seconds a planted bomb must be defended. The editor's default is 10; with reinforcements on,
 * the wave needs time to arrive, so it scales with difficulty (20-40 s).
 */
export function defaultDefendTime(d: Difficulty, reinforcements: ReinforcementMode): number {
  return reinforcements === "off" ? BOMB_TARGET.detonationTime : 15 + 5 * d;
}

/** Waves for a planted bomb spawn at most this far away, so they arrive before it goes off. */
const WAVE_MAX_DISTANCE = 1200;

export interface SabotageSummary {
  bombs: number;
  guards: number;
  defendTime: number;
  reinforcements: number;
}

export function buildSabotage(
  ctx: BuildContext,
  faction: EnemyFaction,
  count: number,
  defendTime: number,
  reinforcements: ReinforcementMode,
): SabotageSummary {
  const { rng, placer } = ctx;
  const summary: SabotageSummary = { bombs: 0, guards: 0, defendTime, reinforcements: 0 };
  const spawn = { x: ctx.spawn.x, y: ctx.spawn.y };
  const depth = depthWeight(ctx);
  const guardsEach = ctx.difficulty >= 4 ? 3 : 2;
  const placed: { target: MapObject; spot: Spot }[] = [];

  for (let i = 0; i < count; i++) {
    // Far from the start and from each other; relax on maps that don't allow it.
    let spot = null;
    for (const share of [0.35, 0.2, 0.1]) {
      spot = placer.place({
        group: "bomb",
        spacing: 1500,
        flatOnly: true,
        minFloorLength: 160,
        awayFrom: [{ point: spawn, distance: Math.max(spawnSafeRadius(ctx), ctx.mapWidth * share) }],
        weight: (f) => depth(f) ** 2 * (f.indoor ? 1.5 : 1),
      });
      if (spot) break;
    }
    if (!spot) break;
    const target = addAt(ctx, spot, "crate", FLOOR_OFFSET, { ...BOMB_TARGET, detonationTime: defendTime }, "bomb", "BOMB");
    placed.push({ target, spot });
    summary.bombs++;

    for (let g = 0; g < guardsEach; g++) {
      const guardSpot = placer.place({
        group: "enemy",
        spacing: 110,
        near: { point: { x: target.position.x, y: spot.surfaceY }, distance: 700 },
        awayFrom: [{ point: spawn, distance: spawnSafeRadius(ctx) }],
      });
      if (!guardSpot) continue;
      const role: EnemyRole = rng.pick(["rifleman", "rifleman", "cqb", "heavy", "rocketeer"]);
      addSoldier(ctx, faction, guardSpot, role, { hold: rng.chance(0.6), label: "guard" });
      summary.guards++;
    }
  }

  if (reinforcements !== "off") {
    const all = placed.map((p) => ({ x: p.target.position.x, y: p.spot.surfaceY }));
    for (const { target, spot } of placed) {
      summary.reinforcements += addObjectiveWave(ctx, faction, target, spot, {
        mode: reinforcements,
        allObjectives: all,
        message: "[color=red]Bomb planted. Enemy reinforcements inbound, defend it![/color]",
        triggerPrefix: "trigger_bomb",
        maxDistance: WAVE_MAX_DISTANCE,
      });
    }
  }
  return summary;
}
