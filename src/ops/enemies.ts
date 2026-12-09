// Enemy forces: a faction squad spread across the reachable map, plus specials
// (juggernauts, an alpha boss, a sentry turret, drones) that scale with difficulty.
// Zombie and chicken factions fill the same slots with creatures (catalog/creatures.ts):
// the roles pick the zombie type, juggernauts become zombie juggernauts or roosters, and
// there are no turrets or drones.

import {
  ZOMBIE_BOSS_TYPES,
  ZOMBIE_ROLE_TYPES,
  bigRooster,
  chicken,
  rooster,
  zombie,
  zombieBoss,
  zombieJuggernaut,
} from "../catalog/creatures";
import { FLOOR_OFFSET, type OffsetKind } from "../catalog/offsets";
import { ENEMY_FACEWEAR, type EnemyFaction } from "../catalog/factions";
import { ALPHA_JUGGERNAUT, DRONE_RCXD, DRONE_UGV, JUGGERNAUT, SENTRY_TURRET } from "../catalog/presets";
import type { MapObject } from "../core/types";
import { type BuildContext, type Difficulty, addAt, depthWeight, round } from "./context";
import type { Floor } from "../map/analyze";
import type { PlaceOptions, Spot } from "../map/placement";

export type EnemyRole = "rifleman" | "cqb" | "heavy" | "marksman" | "rocketeer";

/** Bot skill range per difficulty (also used for units added by hand, src/edit.ts). */
export const ENEMY_SKILL: Record<Difficulty, [number, number]> = { 1: [1, 2], 2: [2, 2], 3: [2, 3], 4: [3, 4], 5: [4, 5] };
const COUNT_SCALE: Record<Difficulty, number> = { 1: 0.6, 2: 0.8, 3: 1, 4: 1.25, 5: 1.5 };

/** Px of reachable floor per regular enemy at difficulty 3 (Warehouse ~30k px -> ~15 enemies). */
const FLOOR_PER_ENEMY = 2000;

export interface EnemySummary {
  soldiers: number;
  juggernauts: number;
  bosses: number;
  turrets: number;
  drones: number;
}

export function enemyCount(playableLength: number, difficulty: Difficulty): number {
  const base = Math.max(6, Math.min(22, Math.round(playableLength / FLOOR_PER_ENEMY)));
  return Math.max(4, Math.round(base * COUNT_SCALE[difficulty]));
}

/** Enemies keep this far from the player spawn at the start. */
export function spawnSafeRadius(ctx: BuildContext): number {
  return Math.max(900, Math.min(1800, ctx.playableLength * 0.08));
}

type Fields = Record<string, unknown> & { type: string };
/** What building one unit needs (no placement): the build context, or a hand edit (src/edit.ts). */
export type UnitContext = Pick<BuildContext, "rng" | "difficulty">;

/** Which FLOOR_OFFSET a faction's units stand at (chickens are animals, the rest characters). */
export function unitOffset(faction: EnemyFaction): OffsetKind {
  return faction.kind === "chickens" ? "animal" : "character";
}

/** One regular unit of the faction in a role, without id/position/behaviour. */
export function enemyFields(ctx: UnitContext, faction: EnemyFaction, role: EnemyRole): Fields {
  const { rng, difficulty } = ctx;
  switch (faction.kind) {
    case "soldiers":
      return soldierFields(ctx, faction, role);
    case "zombies":
      return { ...zombie(rng.pick(ZOMBIE_ROLE_TYPES[role])), botSkill: rng.int(...ENEMY_SKILL[difficulty]), bCanInvestigate: true };
    case "chickens":
      return { ...(role === "heavy" ? rooster(difficulty) : chicken()), botSkill: rng.int(...ENEMY_SKILL[difficulty]) };
  }
}

/** The faction's heavy unit: a juggernaut, a zombie juggernaut or a rooster. */
export function enemyHeavy(ctx: UnitContext, faction: EnemyFaction): Fields {
  switch (faction.kind) {
    case "soldiers":
      return structuredClone(JUGGERNAUT) as unknown as Fields;
    case "zombies":
      return { ...zombieJuggernaut(), botSkill: 4, bCanInvestigate: true };
    case "chickens":
      return { ...rooster(ctx.difficulty), botSkill: 4 };
  }
}

/** The faction's boss: the alpha juggernaut, the Abomination or the Big Rooster. */
export function enemyBoss(ctx: UnitContext, faction: EnemyFaction): Fields {
  switch (faction.kind) {
    case "soldiers":
      return structuredClone(ALPHA_JUGGERNAUT) as unknown as Fields;
    case "zombies":
      return { ...zombieBoss(ctx.rng.pick(ZOMBIE_BOSS_TYPES)), botSkill: 5, bCanInvestigate: true };
    case "chickens":
      return { ...bigRooster(ctx.difficulty), botSkill: 5 };
  }
}

/** Preview label for a placed unit. */
function unitLabel(fields: Fields, fallback: string): string {
  if (typeof fields.name === "string") return fields.name;
  if (typeof fields.zombieType === "string") return fields.zombieType;
  if (typeof fields.animalType === "string") return fields.animalType;
  return fallback;
}

/** A faction soldier's fields, without id/position/behaviour. */
function soldierFields(ctx: UnitContext, faction: EnemyFaction, role: EnemyRole): Fields {
  const { rng, difficulty } = ctx;
  const fields: Record<string, unknown> & { type: string } = {
    type: "character",
    team: 1,
    bBot: true,
    botSkill: rng.int(...ENEMY_SKILL[difficulty]),
    avatar: { ...faction.avatar, facewear: rng.pick(ENEMY_FACEWEAR) },
    inventory: soldierInventory(ctx, faction, role),
  };
  if (difficulty >= 3 && rng.chance(0.3)) fields.grenade = "frag";
  return fields;
}

/** Place one regular unit of the faction on a spot. */
export function addEnemy(
  ctx: BuildContext,
  faction: EnemyFaction,
  spot: Spot,
  role: EnemyRole,
  opts: { hold?: boolean; label?: string } = {},
): MapObject {
  const { rng } = ctx;
  const fields = enemyFields(ctx, faction, role);
  const offset = unitOffset(faction);
  if (opts.hold ?? (role === "marksman" || rng.chance(0.2))) fields.bHoldPosition = true;
  else if (spot.floor.x2 - spot.floor.x1 >= 500 && rng.chance(0.25)) {
    fields.patrol = patrolRoute(ctx, spot, FLOOR_OFFSET[offset]);
  }
  const label = opts.label ?? (faction.kind === "soldiers" ? role : unitLabel(fields, role));
  return addAt(ctx, spot, offset, FLOOR_OFFSET, fields, "enemy", label);
}

/**
 * The regular squad plus specials. `reserved` soldiers are subtracted from the squad
 * because a mission already placed them (e.g. hostage guards).
 */
export function buildEnemies(ctx: BuildContext, faction: EnemyFaction, reserved = 0): EnemySummary {
  const { rng, difficulty } = ctx;
  const summary: EnemySummary = { soldiers: reserved, juggernauts: 0, bosses: 0, turrets: 0, drones: 0 };
  const away = [{ point: { x: ctx.spawn.x, y: ctx.spawn.y }, distance: spawnSafeRadius(ctx) }];
  const depth = depthWeight(ctx);
  const place = (extra: Partial<PlaceOptions> = {}): Spot | null =>
    ctx.placer.place({ group: "enemy", spacing: 160, awayFrom: away, weight: depth, ...extra });

  // --- Regular soldiers ------------------------------------------------------
  const roles: [EnemyRole, number][] = [
    ["rifleman", 45],
    ["cqb", 20],
    ["heavy", difficulty >= 2 ? 12 : 0],
    ["marksman", 13],
    ["rocketeer", difficulty >= 2 ? 10 : 0],
  ];
  const total = Math.max(0, Math.round(enemyCount(ctx.playableLength, difficulty) * faction.horde) - reserved);
  for (let i = 0; i < total; i++) {
    const role = rng.weighted(roles);
    const spot =
      role === "marksman"
        ? place({ weight: (f) => depth(f) * (f.indoor ? 0.3 : 1) * heightBonus(f, ctx.spawn.y) })
        : place();
    if (!spot) continue;
    addEnemy(ctx, faction, spot, role);
    summary.soldiers++;
  }

  // --- Specials --------------------------------------------------------------
  const juggernauts = ({ 1: 0, 2: 0, 3: 1, 4: rng.int(1, 2), 5: 2 } as const)[difficulty];
  for (let i = 0; i < juggernauts; i++) {
    const spot = place({ flatOnly: true, minFloorLength: 200 });
    if (!spot) continue;
    const heavy = enemyHeavy(ctx, faction);
    addAt(ctx, spot, unitOffset(faction), FLOOR_OFFSET, heavy, "boss", faction.kind === "soldiers" ? "juggernaut" : unitLabel(heavy, faction.heavy));
    summary.juggernauts++;
  }

  if (difficulty === 5 || (difficulty === 4 && rng.chance(0.25))) {
    // The boss waits deep in the map, as far from the spawn as possible.
    const spot = place({ flatOnly: true, minFloorLength: 240, weight: (f) => depth(f) ** 3 });
    if (spot) {
      const boss = enemyBoss(ctx, faction);
      addAt(ctx, spot, unitOffset(faction), FLOOR_OFFSET, boss, "boss", faction.kind === "soldiers" ? "ALPHA" : unitLabel(boss, faction.boss));
      summary.bosses++;
    }
  }

  // Turrets and drones are military hardware: soldiers only.
  if (faction.kind !== "soldiers") return summary;

  const turrets = ({ 1: 0, 2: 0, 3: rng.chance(0.3) ? 1 : 0, 4: rng.chance(0.6) ? 1 : 0, 5: rng.int(1, 2) } as const)[difficulty];
  for (let i = 0; i < turrets; i++) {
    const spot = place({ flatOnly: true, minFloorLength: 160, spacing: 400 });
    if (!spot) continue;
    const obj = addAt(ctx, spot, "mounted_weapon", FLOOR_OFFSET, SENTRY_TURRET, "turret", "sentry");
    // Face the player spawn.
    obj.scale = spot.x > ctx.spawn.x ? -1 : 1;
    summary.turrets++;
  }

  const drones: (typeof DRONE_RCXD | typeof DRONE_UGV)[] = [];
  if (difficulty >= 2 && rng.chance(0.3)) drones.push(DRONE_RCXD);
  if (difficulty >= 3 && rng.chance(0.4)) drones.push(DRONE_UGV);
  for (const drone of drones) {
    const spot = place({ flatOnly: true, minFloorLength: 200 });
    if (!spot) continue;
    addAt(ctx, spot, drone.vehicleType, FLOOR_OFFSET, drone, "turret", drone.vehicleType);
    summary.drones++;
  }

  return summary;
}

function soldierInventory(ctx: UnitContext, faction: EnemyFaction, role: EnemyRole) {
  const { rng } = ctx;
  const pool = (cat: keyof EnemyFaction["weapons"], fallback: keyof EnemyFaction["weapons"] = "rifle") =>
    rng.pick(faction.weapons[cat] ?? faction.weapons[fallback] ?? ["ak47"]);
  const w = (id: string) => ({ id, attachments: {} });
  switch (role) {
    case "rifleman":
      return [w(pool("rifle")), w(pool("pistol"))];
    case "cqb":
      return [w(pool(rng.chance(0.5) ? "smg" : "shotgun")), w(pool("pistol"))];
    case "heavy":
      return [w(pool("lmg")), w(pool("pistol"))];
    case "marksman":
      return [w(pool("dmr")), w(pool("pistol"))];
    case "rocketeer":
      return [w(pool(rng.chance(0.5) ? "rifle" : "smg")), w(pool("launcher"))];
  }
}

/** Two points along the same floor for a back-and-forth patrol. */
function patrolRoute(ctx: BuildContext, spot: Spot, offset: number) {
  const { floor, x } = spot;
  const reach = ctx.rng.float(200, 600);
  const a = Math.max(floor.x1 + 30, x - reach);
  const b = Math.min(floor.x2 - 30, x + reach);
  const y = (px: number) => round(floor.y1 + (floor.x2 === floor.x1 ? 0 : ((px - floor.x1) / (floor.x2 - floor.x1)) * (floor.y2 - floor.y1)) - offset);
  return [
    { x: round(a), y: y(a) },
    { x: round(b), y: y(b) },
  ];
}

/** Marksmen prefer floors higher than the spawn. */
function heightBonus(f: Floor, spawnY: number): number {
  const rise = spawnY - Math.min(f.y1, f.y2);
  return rise > 100 ? 2 : 1;
}
