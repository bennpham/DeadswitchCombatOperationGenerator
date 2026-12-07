// Enemy factions and friendly squads. Avatars are copied from what the in-game editor
// wrote in the user's Battleship_test.json export, so every part id is known to work.
// Zombies and chickens are factions too: their units come from catalog/creatures.ts.

import type { Category } from "./weapons";

export type Avatar = Record<string, string | number>;

/** What a faction's units are: armed soldiers, zombies (characters with a zombieType) or chickens (animals). */
export type FactionKind = "soldiers" | "zombies" | "chickens";

/** On-screen messages when a triggered wave arrives (BBCode). */
export interface WaveMessages {
  hostage: string;
  bomb: string;
  vip: string;
  ambush: string;
}

export interface EnemyFaction {
  id: string;
  label: string;
  kind: FactionKind;
  /** Whether faction "random" may pick it (the humans only). */
  inRandom: boolean;
  /** Plural name of a unit, for the briefing ("soldiers", "zombies"). */
  units: string;
  /** Who you're up against, for the objective text ("Militia forces", "the zombie horde"). */
  forces: string;
  /** Multiplies how many regular units are placed and how big triggered waves are. */
  horde: number;
  /** Briefing names of its heavy unit and its boss ("juggernaut", "alpha juggernaut"). */
  heavy: string;
  boss: string;
  messages: WaveMessages;
  /** Soldiers only (creatures bring their own look). */
  avatar: Avatar;
  /** Weapon pools per category, used by enemy roles. Ids must be in the catalog. Soldiers only. */
  weapons: Partial<Record<Category, readonly string[]>>;
}

const SOLDIER_MESSAGES: WaveMessages = {
  hostage: "[color=red]Hostage secured. Enemy reinforcements inbound![/color]",
  bomb: "[color=red]Bomb planted. Enemy reinforcements inbound, defend it![/color]",
  vip: "[color=red]The VIP is calling for backup![/color]",
  ambush: "[color=orange]Contact! Ambush![/color]",
};

/** The fields every human faction shares. */
function soldiers(id: string, label: string) {
  return { id, label, kind: "soldiers", inRandom: true, units: "soldiers", forces: `${label} forces`, horde: 1, heavy: "juggernaut", boss: "alpha juggernaut", messages: SOLDIER_MESSAGES } as const;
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
    ...soldiers("militia", "Militia"),
    avatar: { ...ENEMY_BASE, torso: "torso0017", legs: "legs_militia" },
    weapons: {
      rifle: ["ak47"],
      smg: ["ak74u", "uzi", "mac10"],
      shotgun: ["m3", "m1897"],
      lmg: ["rpk"],
      dmr: ["dragunov", "sa58"],
      pistol: ["m1911", "g17", "m9"],
      launcher: ["rpg"],
    },
  },
  {
    ...soldiers("spetsnaz", "Spetsnaz"),
    avatar: { ...ENEMY_BASE, torso: "torso0001", vest: "vest9999", legs: "legs_spetsnaz" },
    weapons: {
      rifle: ["an94", "ash12", "ak47"],
      smg: ["asval", "ak74u", "bizon"],
      shotgun: ["spas12", "m1014"],
      lmg: ["pecheneg", "rpk12"],
      dmr: ["dragunov"],
      pistol: ["g17", "m9"],
      launcher: ["rpg"],
    },
  },
  {
    ...soldiers("opfor", "OPFOR"),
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
  // After the humans, so "random" (humans only) picks exactly as before.
  {
    id: "zombies",
    label: "Zombies",
    kind: "zombies",
    inRandom: false,
    units: "zombies",
    forces: "the zombie horde",
    horde: 1.5,
    heavy: "zombie juggernaut",
    boss: "Abomination",
    messages: {
      hostage: "[color=red]Hostage secured. The horde heard that, here they come![/color]",
      bomb: "[color=red]Bomb planted. The noise is drawing the horde, defend it![/color]",
      vip: "[color=red]Patient Zero is screaming for the horde![/color]",
      ambush: "[color=orange]Contact! They're coming out of the walls![/color]",
    },
    avatar: {},
    weapons: {},
  },
  {
    id: "chickens",
    label: "Chickens",
    kind: "chickens",
    inRandom: false,
    units: "chickens",
    forces: "the chicken flock",
    horde: 1.5,
    heavy: "rooster",
    boss: "Big Rooster",
    messages: {
      hostage: "[color=red]Hostage secured. The flock is coming![/color]",
      bomb: "[color=red]Bomb planted. Angry clucking incoming, defend it![/color]",
      vip: "[color=red]The Rooster King calls his flock![/color]",
      ambush: "[color=orange]Contact! Chickens![/color]",
    },
    avatar: {},
    weapons: {},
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
