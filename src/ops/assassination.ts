// VIP assassination (gameModeID "op_assassination"): one VIP deep in the map with bodyguards.
// Only ever one: the first VIP to die ends the mission (user playtest, Hollow Tempest with 2).
// Killing the VIP ends the mission with a win; no triggers needed (user playtest,
// thunder_tempest_assasin.json). The first time the VIP is shot he calls in reinforcements
// (the user's idea after Test G); "zone" calls them when a player reaches his post instead.
// Zombies and chickens get a monster VIP instead (Patient Zero, the Rooster King).

import { FLOOR_OFFSET } from "../catalog/offsets";
import { roosterKing, zombieVip } from "../catalog/creatures";
import type { EnemyFaction } from "../catalog/factions";
import { VIP } from "../catalog/presets";
import { type BuildContext, type Difficulty, addAt, depthWeight } from "./context";
import { type EnemyRole, addEnemy, spawnSafeRadius, unitOffset } from "./enemies";
import { type ReinforcementMode, addObjectiveWave } from "./reinforcements";

const BODYGUARDS: Record<Difficulty, number> = { 1: 3, 2: 3, 3: 4, 4: 5, 5: 5 };
/** The preset VIP just punches; the editor lets you give him any melee weapon. */
export const VIP_MELEE = ["none", "none", "katana", "machete", "knife"] as const;
/** Sidearm instead of the preset's p320 (he keeps the flare gun). */
const VIP_SIDEARMS = ["p320", "deagle", "mk23", "fiveseven", "m1911", "g18"] as const;

export interface AssassinationSummary {
  bodyguards: number;
  reinforcements: number;
}

/** The VIP and bodyguards. Returns null if there is no room for the VIP. */
export function buildAssassination(
  ctx: BuildContext,
  faction: EnemyFaction,
  reinforcements: ReinforcementMode = "grab",
): AssassinationSummary | null {
  const { rng, placer } = ctx;
  const spawn = { x: ctx.spawn.x, y: ctx.spawn.y };
  const depth = depthWeight(ctx);

  let spot = null;
  for (const share of [0.45, 0.3, 0.15]) {
    spot = placer.place({
      group: "vip",
      flatOnly: true,
      minFloorLength: 200,
      awayFrom: [{ point: spawn, distance: Math.max(spawnSafeRadius(ctx), ctx.mapWidth * share) }],
      weight: (f) => depth(f) ** 3 * (f.indoor ? 2 : 1),
    });
    if (spot) break;
  }
  if (!spot) return null;
  const vip = addAt(ctx, spot, unitOffset(faction), FLOOR_OFFSET, vipFields(ctx, faction), "boss", "VIP");

  const summary: AssassinationSummary = { bodyguards: 0, reinforcements: 0 };
  for (let i = 0; i < BODYGUARDS[ctx.difficulty]; i++) {
    const guardSpot = placer.place({
      group: "enemy",
      spacing: 110,
      near: { point: { x: vip.position.x, y: spot.surfaceY }, distance: 600 },
      awayFrom: [{ point: spawn, distance: spawnSafeRadius(ctx) }],
    });
    if (!guardSpot) continue;
    const role: EnemyRole = rng.pick(["rifleman", "cqb", "cqb", "heavy"]);
    addEnemy(ctx, faction, guardSpot, role, { hold: rng.chance(0.5), label: "bodyguard" });
    summary.bodyguards++;
  }

  if (reinforcements !== "off") {
    summary.reinforcements = addObjectiveWave(ctx, faction, vip, spot, {
      mode: reinforcements,
      grabEvent: "damaged",
      allObjectives: [],
      message: faction.messages.vip,
      triggerPrefix: "trigger_vip",
    });
  }
  return summary;
}

/** The faction's VIP: the editor preset with a random sidearm and melee, or a monster. */
function vipFields(ctx: BuildContext, faction: EnemyFaction): Record<string, unknown> {
  const { rng } = ctx;
  switch (faction.kind) {
    case "soldiers": {
      const sidearm = rng.pick(VIP_SIDEARMS);
      const inventory = VIP.inventory.map((w) => (w.id === "p320" && sidearm !== "p320" ? { id: sidearm, attachments: {} } : w));
      return { ...VIP, inventory, melee: rng.pick(VIP_MELEE) };
    }
    case "zombies":
      return { ...zombieVip(ctx.difficulty), botSkill: 5, bCanInvestigate: true };
    case "chickens":
      return { ...roosterKing(ctx.difficulty), botSkill: 5 };
  }
}
