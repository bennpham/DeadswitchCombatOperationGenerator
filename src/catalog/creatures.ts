// Zombie and chicken units for the "zombies" and "chickens" factions (docs/FORMAT.md §5.2, §5.3).
// Position, id, botSkill and behaviour are added by src/ops/enemies.ts.
//
// Zombies are characters with a zombieType. "zombie" (the editor's Zombie preset) and four types
// are proven by stock ops (op_power_outage, op_demon_slayer); the rest come from the game bundle
// and the legacy ops and were proven by the probe ops (user playtest, 2026-12-07). After a game
// update, scripts/probe-factions.ts makes an op with one of each to check them again.
//
// Chickens are `type:"animal"` objects, copied from stock op_chicken_slaughter (team 1, they
// attack). Its "Rooster" is a big, tough chicken with a flamethrower.

export const ZOMBIE_TYPES = [
  { id: "zombie", verified: true },
  { id: "zombie_armored", verified: true },
  { id: "zombie_fat", verified: true },
  { id: "zombie_spitter", verified: true },
  { id: "zombie_sprinter", verified: true },
  { id: "zombie_generic", verified: true },
  { id: "zombie_exploder", verified: true },
  { id: "zombie_juggernaut", verified: true },
  { id: "zombie_exploder_boss", verified: true },
  { id: "zombie_spitter_boss", verified: true },
  { id: "zombie_sprinter_boss", verified: true },
] as const;
export type ZombieType = (typeof ZOMBIE_TYPES)[number]["id"];

export function isZombieType(id: unknown): id is ZombieType {
  return ZOMBIE_TYPES.some((t) => t.id === id);
}

/** Zombie types per enemy role (the roles keep their weights, so the mix scales with difficulty). */
export const ZOMBIE_ROLE_TYPES = {
  rifleman: ["zombie", "zombie_generic"],
  cqb: ["zombie_sprinter"],
  heavy: ["zombie_armored", "zombie_fat"],
  marksman: ["zombie_spitter"],
  rocketeer: ["zombie_exploder"],
} as const satisfies Record<string, readonly ZombieType[]>;

export const ZOMBIE_BOSS_TYPES = ["zombie_exploder_boss", "zombie_spitter_boss", "zombie_sprinter_boss"] as const satisfies readonly ZombieType[];

/** The editor's Zombie preset look (Battleship_test.json). Typed zombies get theirs from the type. */
const ZOMBIE_AVATAR = { torsoColor: 16777215, face: "face0010", torso: "torso0004", hands: "hand_zombie", legs: "legs_militia" } as const;

/** A zombie of one type: what the editor preset and the stock spawns write. */
export function zombie(type: ZombieType): Record<string, unknown> & { type: string } {
  return {
    type: "character",
    team: 1,
    bBot: true,
    zombieType: type,
    inventory: [{ id: "zombie" }],
    ...(type === "zombie" ? { avatar: { ...ZOMBIE_AVATAR } } : {}),
  };
}

/** The zombie faction's juggernaut. Its hit points are the type's own. */
export function zombieJuggernaut(): Record<string, unknown> & { type: string } {
  return { ...zombie("zombie_juggernaut"), name: "Zombie Juggernaut", nameFontSize: 14 };
}

/** Names of the zombie and chicken bosses (the soldiers' is ALPHA_JUGGERNAUT.name, catalog/presets.ts). */
export const ABOMINATION_NAME = "Abomination";
export const BIG_ROOSTER_NAME = "Big Rooster";

/** The zombie faction's boss, deep in the map. */
export function zombieBoss(type: ZombieType): Record<string, unknown> & { type: string } {
  return { ...zombie(type), name: ABOMINATION_NAME, nameFontSize: 16, avatarScale: 1.2 };
}

/**
 * The zombie assassination target. Built like stock op_demon_slayer's DEMON (a proven big
 * sprinter) with the VIP flag. Killing him wins (user playtest, probe_zombie_vip, 2026-12-07).
 */
export function zombieVip(difficulty: number): Record<string, unknown> & { type: string } {
  return {
    ...zombie("zombie_sprinter"),
    bVIP: true,
    name: "Patient Zero",
    nameFontSize: 20,
    health: 400 * difficulty,
    avatarScale: 1.2,
    avatarConfig: { headScale: 2, handScale: 1.5 },
    speedMultiplier: 0.8,
    bDisableInteraction: true,
    bDisableCover: true,
  };
}

export const ANIMAL_TYPES = ["chicken"] as const;

export function isAnimalType(id: unknown): boolean {
  return (ANIMAL_TYPES as readonly unknown[]).includes(id);
}

/** A stock op_chicken_slaughter chicken, plus bBot (every generated enemy has it). */
export function chicken(): Record<string, unknown> & { type: string } {
  return {
    type: "animal",
    animalType: "chicken",
    team: 1,
    bBot: true,
    bIgnoreEnemies: false,
    bRequireLOS: true,
    speedMultiplier: 0.8,
    bDisableSprint: true,
    bCanInvestigate: true,
  };
}

export const ROOSTER_NAME = "Rooster";
const ROOSTER_TINT = 11751472;

/** The stock Rooster: 1.5x size, the stock "{game.difficulty * 750}" hit points, a flamethrower. */
export function rooster(difficulty: number): Record<string, unknown> & { type: string } {
  return {
    ...chicken(),
    size: 1.5,
    health: 750 * difficulty,
    name: ROOSTER_NAME,
    nameFontSize: 20,
    tint: ROOSTER_TINT,
    bHideHealthBar: false,
    speedMultiplier: 0.5,
    inventory: [{ id: "flamethrower", attachments: {} }],
  };
}

/** The chicken faction's boss. */
export function bigRooster(difficulty: number): Record<string, unknown> & { type: string } {
  return { ...rooster(difficulty), size: 2, health: 1500 * difficulty, name: BIG_ROOSTER_NAME };
}

/** The chicken assassination target. Killing him wins (user playtest, probe_chicken_vip, 2026-12-07). */
export function roosterKing(difficulty: number): Record<string, unknown> & { type: string } {
  return { ...rooster(difficulty), size: 2, health: 1000 * difficulty, name: "The Rooster King", bVIP: true };
}

/** Whether a spawned unit is its faction's heavy (juggernaut, zombie juggernaut, rooster). */
export function isHeavyUnit(fields: Record<string, unknown>): boolean {
  return fields.bJuggernaut === true || fields.zombieType === "zombie_juggernaut" || fields.name === ROOSTER_NAME;
}
