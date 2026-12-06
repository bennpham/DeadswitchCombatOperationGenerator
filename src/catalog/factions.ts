// Enemy factions and friendly squads. Avatars are copied from what the in-game editor
// wrote in the user's Battleship_test.json export, so every part id is known to work.

import type { Category } from "./weapons";

export type Avatar = Record<string, string | number>;

export interface EnemyFaction {
  id: string;
  label: string;
  avatar: Avatar;
  /** Weapon pools per category, used by enemy roles. Ids must be in the catalog. */
  weapons: Partial<Record<Category, readonly string[]>>;
}

const ENEMY_BASE: Avatar = {
  face: "face0000",
  hair: "hair0000",
  beard: "beard9999",
  hairColor: 3944484,
  eyewear: "eyewear9999",
  headset: "headset9999",
  headgear: "headgear9999",
  backpack: "backpack9999",
  hands: "hand_tac",
};

/** Face coverings seen on editor-placed enemies; picked at random for variety. */
export const ENEMY_FACEWEAR = ["facewear0002", "facewear0003", "facewear0006"] as const;

export const ENEMY_FACTIONS: readonly EnemyFaction[] = [
  {
    id: "militia",
    label: "Militia",
    avatar: { ...ENEMY_BASE, torso: "torso0017", legs: "legs_militia" },
    weapons: {
      rifle: ["ak47"],
      smg: ["ak74u", "uzi", "mac10"],
      shotgun: ["m3", "saiga12", "m1897"],
      lmg: ["rpk"],
      dmr: ["dragunov", "sa58"],
      pistol: ["m1911", "g17", "m9"],
      launcher: ["rpg"],
    },
  },
  {
    id: "spetsnaz",
    label: "Spetsnaz",
    avatar: { ...ENEMY_BASE, torso: "torso0001", vest: "vest9999", legs: "legs_spetsnaz" },
    weapons: {
      rifle: ["an94", "ash12", "ak47"],
      smg: ["asval", "ak74u", "bizon"],
      shotgun: ["saiga12"],
      lmg: ["pecheneg", "rpk12"],
      dmr: ["dragunov"],
      pistol: ["g17", "m9"],
      launcher: ["rpg"],
    },
  },
  {
    id: "opfor",
    label: "OPFOR",
    avatar: { ...ENEMY_BASE, torso: "torso0016", vest: "vest9999", legs: "legs_opfor" },
    weapons: {
      rifle: ["ak47", "famas", "g36c"],
      smg: ["ump45", "mp5", "uzi"],
      shotgun: ["m1014", "m3"],
      lmg: ["m249", "rpk"],
      dmr: ["g3sg1", "sa58"],
      pistol: ["m9", "m1911"],
      launcher: ["smaw", "rpg"],
    },
  },
];

export interface AllyLook {
  id: string;
  avatar: Avatar;
  primary: readonly string[];
  secondary: readonly string[];
}

const ALLY_BASE: Avatar = {
  face: "face0000",
  hair: "hair0000",
  beard: "beard9999",
  hairColor: 3944484,
  eyewear: "eyewear9999",
  headset: "headset9999",
  backpack: "backpack9999",
};

export const ALLY_LOOKS: readonly AllyLook[] = [
  {
    id: "delta",
    avatar: { ...ALLY_BASE, facewear: "facewear9999", headgear: "headgear0038", torso: "delta_sleeve", vest: "vest0007", hands: "hand_delta", legs: "legs_delta" },
    primary: ["m16a4", "m4a1", "scarh"],
    secondary: ["m9"],
  },
  {
    id: "gsg9",
    avatar: { ...ALLY_BASE, facewear: "facewear0000", headgear: "headgear9999", torso: "gsg9_sleeves", vest: "vest0000", hands: "hand_tac", legs: "legs_gsg9" },
    primary: ["mp7", "mp5", "g36c"],
    secondary: ["m9", "usp45"],
  },
  {
    id: "gign",
    avatar: { ...ALLY_BASE, facewear: "facewear0000", headgear: "headgear0008", torso: "gign_sleeves", vest: "vest9999", hands: "hand_grey", legs: "legs_gign" },
    primary: ["famas", "aug"],
    secondary: ["usp45"],
  },
];
