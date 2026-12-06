import type { Rng } from "../core/rng";

const ADJECTIVES = [
  "Iron", "Silent", "Crimson", "Broken", "Black", "Hollow", "Rapid", "Frozen", "Burning", "Steel",
  "Shadow", "Desert", "Northern", "Savage", "Thunder", "Phantom", "Grim", "Copper", "Night", "Red",
];
const NOUNS = [
  "Viper", "Hammer", "Anvil", "Falcon", "Spear", "Lantern", "Cobra", "Harbor", "Tempest", "Wolf",
  "Gauntlet", "Sabre", "Raven", "Bastion", "Talon", "Rook", "Jackal", "Monsoon", "Javelin", "Bulwark",
];

export function operationName(rng: Rng): string {
  return `Operation ${rng.pick(ADJECTIVES)} ${rng.pick(NOUNS)}`;
}
