// Enemy forces: a faction squad spread across the reachable map, plus specials
// (juggernauts, an alpha boss, a sentry turret, drones) that scale with difficulty.

import { FLOOR_OFFSET } from "../catalog/offsets";
import { ENEMY_FACEWEAR, type EnemyFaction } from "../catalog/factions";
import { ALPHA_JUGGERNAUT, DRONE_RCXD, DRONE_UGV, JUGGERNAUT, SENTRY_TURRET } from "../catalog/presets";
import { type BuildContext, type Difficulty, addAt, round } from "./context";
import type { Floor } from "../map/analyze";
import type { Spot } from "../map/placement";

type EnemyRole = "rifleman" | "cqb" | "heavy" | "marksman" | "rocketeer";

const SKILL: Record<Difficulty, [number, number]> = { 1: [1, 2], 2: [2, 2], 3: [2, 3], 4: [3, 4], 5: [4, 5] };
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

export function buildEnemies(ctx: BuildContext, faction: EnemyFaction): EnemySummary {
  const { rng, difficulty } = ctx;
  const summary: EnemySummary = { soldiers: 0, juggernauts: 0, bosses: 0, turrets: 0, drones: 0 };
  const spawnPoint = { x: ctx.spawn.x, y: ctx.spawn.y };
  // Keep enemies out of the player's face at the start.
  const safeRadius = Math.max(900, Math.min(1800, ctx.playableLength * 0.08));
  const away = [{ point: spawnPoint, distance: safeRadius }];
  // Further from the spawn = more likely, so the fight builds as you advance.
  const depth = (f: Floor) => 0.35 + Math.min(1, Math.abs((f.x1 + f.x2) / 2 - ctx.spawn.x) / 4000);

  const skill = () => rng.int(...SKILL[difficulty]);
  const place = (extra: Partial<Parameters<typeof ctx.placer.place>[0]> = {}): Spot | null =>
    ctx.placer.place({ group: "enemy", spacing: 160, awayFrom: away, weight: depth, ...extra });

  // --- Regular soldiers ------------------------------------------------------
  const roles: [EnemyRole, number][] = [
    ["rifleman", 45],
    ["cqb", 20],
    ["heavy", difficulty >= 2 ? 12 : 0],
    ["marksman", 13],
    ["rocketeer", difficulty >= 2 ? 10 : 0],
  ];
  const total = enemyCount(ctx.playableLength, difficulty);
  for (let i = 0; i < total; i++) {
    const role = rng.weighted(roles);
    const spot =
      role === "marksman"
        ? place({ weight: (f) => depth(f) * (f.indoor ? 0.3 : 1) * heightBonus(f, ctx.spawn.y) })
        : place();
    if (!spot) continue;
    const fields: Record<string, unknown> = {
      type: "character",
      team: 1,
      bBot: true,
      botSkill: skill(),
      avatar: { ...faction.avatar, facewear: rng.pick(ENEMY_FACEWEAR) },
      inventory: soldierInventory(ctx, faction, role),
    };
    if (difficulty >= 3 && rng.chance(0.3)) fields.grenade = "frag";
    if (role === "marksman" || rng.chance(0.2)) fields.bHoldPosition = true;
    else if (spot.floor.x2 - spot.floor.x1 >= 500 && rng.chance(0.25)) {
      fields.patrol = patrolRoute(ctx, spot);
    }
    addAt(ctx, spot, "character", FLOOR_OFFSET, fields, "enemy", role);
    summary.soldiers++;
  }

  // --- Specials --------------------------------------------------------------
  const juggernauts = ({ 1: 0, 2: 0, 3: 1, 4: rng.int(1, 2), 5: 2 } as const)[difficulty];
  for (let i = 0; i < juggernauts; i++) {
    const spot = place({ flatOnly: true, minFloorLength: 200 });
    if (!spot) continue;
    addAt(ctx, spot, "character", FLOOR_OFFSET, JUGGERNAUT, "boss", "juggernaut");
    summary.juggernauts++;
  }

  if (difficulty === 5 || (difficulty === 4 && rng.chance(0.25))) {
    // The boss waits deep in the map, as far from the spawn as possible.
    const spot = place({ flatOnly: true, minFloorLength: 240, weight: (f) => depth(f) ** 3 });
    if (spot) {
      addAt(ctx, spot, "character", FLOOR_OFFSET, ALPHA_JUGGERNAUT, "boss", "ALPHA");
      summary.bosses++;
    }
  }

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

function soldierInventory(ctx: BuildContext, faction: EnemyFaction, role: EnemyRole) {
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
function patrolRoute(ctx: BuildContext, spot: Spot) {
  const { floor, x } = spot;
  const reach = ctx.rng.float(200, 600);
  const a = Math.max(floor.x1 + 30, x - reach);
  const b = Math.min(floor.x2 - 30, x + reach);
  const y = (px: number) => round(floor.y1 + (floor.x2 === floor.x1 ? 0 : ((px - floor.x1) / (floor.x2 - floor.x1)) * (floor.y2 - floor.y1)) - FLOOR_OFFSET.character);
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
