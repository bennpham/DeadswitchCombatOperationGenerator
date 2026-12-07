// Curated weapon tables. The game has no stats file (stats are compiled into bundle.bin),
// so categories and roles are hand-picked. Every id here must exist in GAME_ITEM_IDS
// (checked by tests/catalog.test.ts). Tune freely.

import { GAME_GROUND_ITEM_IDS, GAME_ITEM_IDS } from "./items.generated";

export const PISTOLS = ["m9", "g17", "usp45", "fiveseven", "p320", "m1911", "hs45", "mk23", "deagle"] as const;
export const SMGS = ["mp5", "uzi", "mp7", "ak74u", "p90", "ump45", "asval", "bizon", "vector", "mpx_ch", "mac10"] as const;
export const RIFLES = ["m16a4", "m4a1", "ak47", "tar21", "acr", "famas", "g36c", "aug", "scarh", "an94", "ash12"] as const;
export const DMRS = ["g3sg1", "recon308", "dragunov", "hk417", "ebr14", "sa58", "sg550", "mk20"] as const;
export const SHOTGUNS = ["m1014", "m3", "aa12", "spas12", "dp12", "m1897", "uts15"] as const;
export const LMGS = ["m249", "m60e4", "rpk", "pecheneg", "m240", "mg36", "rpk12", "l86a1", "mg3"] as const;
export const SNIPERS = ["m40a5", "spr208", "dsr1", "l115a3", "m82", "w2000", "ax50", "intervention"] as const;
export const LAUNCHERS = ["rpg", "smaw", "mgl", "m320", "xm25"] as const;
/** Rare "power weapon" finds. */
export const EXOTICS = ["railgun", "minigun", "annihilator", "flamethrower"] as const;

export const GRENADES = ["frag", "flashbang", "semtex", "molotov", "stun", "smoke"] as const;
export const PLAYER_EQUIPMENT = ["stim", "adrenaline", "ammo_box"] as const;
export const MELEE = ["knife", "machete", "hatchet", "crowbar", "baseball_bat", "katana", "fire_axe"] as const;

export const CATEGORIES = {
  pistol: PISTOLS,
  smg: SMGS,
  rifle: RIFLES,
  dmr: DMRS,
  shotgun: SHOTGUNS,
  lmg: LMGS,
  sniper: SNIPERS,
  launcher: LAUNCHERS,
  exotic: EXOTICS,
  grenade: GRENADES,
  equipment: PLAYER_EQUIPMENT,
  melee: MELEE,
} as const;

export type Category = keyof typeof CATEGORIES;

/** Ids the game accepts in an inventory that are not weapons (zombie hands, empty slot). */
export const SPECIAL_INVENTORY_IDS = ["none", "zombie"] as const;

/**
 * In the game's lists but crash an op on load. sr25: the one new item shared by both ops that
 * failed with "Cannot read properties of null (reading 'data') at createObject" (Silent Bulwark,
 * Phantom Lantern 8202), lying on the ground in both. Never placed on the ground in a stock op.
 */
export const BROKEN_ITEMS = ["sr25"] as const;

const KNOWN = new Set<string>([...GAME_ITEM_IDS, ...SPECIAL_INVENTORY_IDS]);
for (const id of BROKEN_ITEMS) KNOWN.delete(id);

/**
 * Lying on the ground in generated ops that loaded and played (user playtests through
 * 2026-12-06), on top of what the stock ops put on the ground (GAME_GROUND_ITEM_IDS).
 */
export const PLAYTEST_GROUND_OK = [
  "aa12", "acr", "an94", "ash12", "asval", "aug", "bizon", "dp12", "dragunov", "ebr14", "famas", "flashbang",
  "frag", "g36c", "m1014", "m3", "m320", "mgl", "mp7", "p90", "scarh", "tar21", "ump45", "uts15", "xm25",
] as const;

const GROUND_OK = new Set<string>([...GAME_GROUND_ITEM_IDS, ...PLAYTEST_GROUND_OK]);

/**
 * Whether an item may lie on the ground as a "weapon" object. A ground sr25 crashed ops on load,
 * so loose weapons stick to items proven there. (Crate contents aren't created at load.)
 */
export function isGroundSafe(id: string): boolean {
  return GROUND_OK.has(id) && isKnownItem(id);
}

export function isKnownItem(id: string): boolean {
  return KNOWN.has(id);
}
