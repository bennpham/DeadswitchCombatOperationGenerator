// Player starting loadout by role.

import type { Rng } from "../core/rng";
import type { Loadout, WeaponRef } from "../core/types";
import {
  DMRS,
  LAUNCHERS,
  LMGS,
  MELEE,
  PISTOLS,
  RIFLES,
  SHOTGUNS,
  SMGS,
  SNIPERS,
} from "../catalog/weapons";

export const PLAYER_ROLES = ["assault", "cqb", "marksman", "support", "demolitions", "scavenger"] as const;
export type PlayerRole = (typeof PLAYER_ROLES)[number];

const weapon = (id: string): WeaponRef => ({ id, attachments: {} });

export function rollLoadout(rng: Rng, role: PlayerRole): Loadout {
  const melee = weapon(rng.pick(MELEE));
  switch (role) {
    case "assault":
      return {
        primary: weapon(rng.pick(RIFLES)),
        secondary: weapon(rng.pick(PISTOLS)),
        melee,
        grenade: rng.pick(["frag", "flashbang"]),
        equipment: "stim",
      };
    case "cqb":
      return {
        primary: weapon(rng.pick(rng.chance(0.6) ? SMGS : SHOTGUNS)),
        secondary: weapon(rng.pick(PISTOLS)),
        melee,
        grenade: "flashbang",
        equipment: rng.pick(["stim", "adrenaline"]),
      };
    case "marksman":
      return {
        primary: weapon(rng.pick(rng.chance(0.5) ? DMRS : SNIPERS)),
        secondary: weapon(rng.pick(rng.chance(0.5) ? SMGS : PISTOLS)),
        melee,
        grenade: rng.pick(["smoke", "frag"]),
        equipment: "stim",
      };
    case "support":
      return {
        primary: weapon(rng.pick(LMGS)),
        secondary: weapon(rng.pick(PISTOLS)),
        melee,
        grenade: "frag",
        equipment: "ammo_box",
      };
    case "demolitions":
      return {
        primary: weapon(rng.pick(rng.chance(0.5) ? RIFLES : SMGS)),
        secondary: weapon(rng.pick(LAUNCHERS)),
        melee,
        grenade: "semtex",
        equipment: "ammo_box",
      };
    case "scavenger":
      // Start light; the map is seeded with extra weapons to find.
      return {
        primary: null,
        secondary: weapon(rng.pick(PISTOLS)),
        melee: weapon("knife"),
        grenade: null,
        equipment: null,
      };
  }
}

export function describeLoadout(l: Loadout): string {
  const parts = [l.primary?.id, l.secondary?.id, l.melee?.id, l.grenade, l.equipment].filter(Boolean);
  return parts.join(", ");
}
