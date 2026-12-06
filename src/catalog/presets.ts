// Editor character/object presets, copied field-for-field from the user's
// Battleship_test.json export (see docs/FORMAT.md §5.2). Position and id are added later.

/** "Juggernaut" preset: armoured, slow, LMG + launcher. */
export const JUGGERNAUT = {
  type: "character",
  team: 1,
  bBot: true,
  name: "Juggernaut",
  nameFontSize: 14,
  material: 4,
  headshotMaterial: 1,
  headshotDamageMultiplier: 1.5,
  health: 400,
  stunMultiplier: 0.5,
  flashMultiplier: 0.5,
  botSkill: 4,
  damageModifiers: { "2": 0.25, "3": 0.2, "4": 0.25, "5": 0.2 },
  speedMultiplier: 0.6,
  avatar: {
    torso: "torso0018",
    legs: "legs_juggernaut",
    vest: "vest0004",
    backpack: "backpack0000",
    facewear: "facewear0000",
    headgear: "headgear0007",
    headset: "headset0000",
    hands: "hand_grey",
  },
  inventory: [{ id: "m249", attachments: {} }, { id: "smaw", attachments: {} }],
  grenade: "frag",
  bJuggernaut: true,
} as const;

/** "Alpha Juggernaut" preset: the boss. Fast, minigun, very tough. */
export const ALPHA_JUGGERNAUT = {
  type: "character",
  team: 1,
  bBot: true,
  name: "Alpha Juggernaut",
  nameFontSize: 16,
  material: 4,
  health: 500,
  botSkill: 5,
  speedMultiplier: 1.5,
  stunMultiplier: 0.1,
  flashMultiplier: 0.1,
  bDisableDroppedWeapons: true,
  bDisableInventory: true,
  damageModifiers: { "2": 0.1, "3": 0.1, "4": 0.1, "5": 0.1 },
  avatarScale: 1.2,
  avatar: {
    armScale: 1.2,
    headScale: 1.1,
    torso: "torso0018",
    legs: "legs_juggernaut",
    vest: "vest0004",
    backpack: "backpack0000",
    facewear: "facewear0000",
    headgear: "headgear0033",
    headset: "headset0001",
    hands: "hand_mechanix",
    eyewear: "eyewear0002",
  },
  inventory: [{ id: "minigun", attachments: {} }, { id: "rpg", attachments: {} }, { id: "machete", attachments: {} }],
  grenade: "frag",
  reward: 1000,
  bJuggernaut: true,
} as const;

/**
 * "Hostage" preset. In op_hostage mode the player interacts to pick them up and carries them
 * back to the player spawn, which is the rescue zone (user playtest, Operation_thunder_tempest_rescue.json).
 */
export const HOSTAGE = {
  type: "character",
  team: 0,
  bBot: true,
  bHostage: true,
  bDisableCover: true,
  bDisableInteraction: true,
  bDisableParachute: true,
  bIgnoreCommands: true,
  bInteractable: true,
  bLimitInteractions: true,
  interactTeam: 0,
  damageMultiplier: 0,
  botSkill: 2,
  avatar: { torso: "torso0002", hands: "hand_none", legs: "legs_jeans", hairColor: 9538438, eyeColor: 9336344 },
  inventory: [{ id: "none" }],
  priority: 10,
} as const;

/** Hair colours seen on editor-placed hostages. */
export const HOSTAGE_HAIR_COLORS = [9538438, 1315860, 3944484, 14270597] as const;

/** Enemy minigun sentry turret. */
export const SENTRY_TURRET = {
  type: "mounted_weapon",
  weaponId: "minigun",
  supportId: "sentry",
  team: 1,
  bBot: true,
  bUnlimitedAmmo: true,
  bRespawn: false,
  scale: 1,
} as const;

/** Enemy drones. enemyConfig.distance is engagement range in px. */
export const DRONE_UGV = {
  type: "car",
  vehicleType: "ugv",
  bBot: true,
  team: 1,
  enemyConfig: { distance: 2000, bRequireLOS: true },
  bRespawn: false,
  scale: 1,
} as const;

export const DRONE_RCXD = {
  type: "car",
  vehicleType: "rcxd",
  bBot: true,
  team: 1,
  enemyConfig: { distance: 1000, bRequireLOS: true },
  bRespawn: false,
  scale: 1,
} as const;

/**
 * "VIP" preset: the target in op_assassination. Killing it ends the mission with a win (user
 * playtest, thunder_tempest_assasin.json). Copied from Battleship_test.json.
 */
export const VIP = {
  type: "character",
  team: 1,
  bBot: true,
  bVIP: true,
  health: 500,
  bDisableInventory: true,
  botSkill: 3,
  avatar: {
    hair: "hair0000",
    torso: "torso0029",
    hands: "hand_tac",
    legs: "legs_jeans",
    vest: "vest0000",
    hairColor: 14270597,
    eyeColor: 1403335,
  },
  inventory: [{ id: "p320", attachments: { barrel: "barrel0009", mag: "mag0001" } }, { id: "flare_gun" }],
  melee: "none",
  grenade: "smoke",
  equipment: "kevlar",
} as const;

/**
 * Sabotage target ("enemy bomb"): a bomb crate for op_bomb. A player plants a bomb at it, then
 * defends it for detonationTime seconds until it goes off; the mission is won when every
 * target has blown (user playtest, 2_bombs_Downturn.json). Copied from that export.
 */
export const BOMB_TARGET = {
  type: "crate",
  crateType: "bomb",
  team: 1,
  interactTeam: 0,
  detonationTime: 10,
  bRespawn: false,
} as const;
