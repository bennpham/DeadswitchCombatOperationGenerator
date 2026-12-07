// How far above a floor's surface the editor places each kind of object's centre (px).
// Measured as the median over stock maps, stock ops and the user's exports. Characters and
// loose items fall onto the floor anyway; static things (turrets, crates) need it right.

export const FLOOR_OFFSET = {
  character: 75,
  /** Chickens: median over stock op_chicken_slaughter (chickens ~38, 1.5x roosters ~49). */
  animal: 40,
  weapon: 15,
  ammo_pack: 10,
  crate: 28,
  mounted_weapon: 29,
  ugv: 45,
  rcxd: 30,
} as const;

export type OffsetKind = keyof typeof FLOOR_OFFSET;
