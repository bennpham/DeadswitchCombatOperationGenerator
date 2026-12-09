// User-facing generator options as text (CLI flags, web form fields), their defaults, and the
// checks that turn them into GenerateParams. Shared by cli/gen.ts and the web UI so both accept
// exactly the same values. Keys are the CLI flag names.

import { ENEMY_FACTIONS } from "./catalog/factions";
import { MAX_TIME_LIMIT, MIN_TIME_LIMIT, MISSIONS, type GenerateParams, type MissionChoice, SCRIPTED, isValidHealthMult } from "./generate";
import { MAX_AMBUSHES } from "./ops/ambushes";
import type { Difficulty } from "./ops/context";
import { TIME_CHOICES, type TimeOfDay, WEATHER_CHOICES, type Weather } from "./ops/environment";
import { MAX_HOSTAGES } from "./ops/hostages";
import { PLAYER_ROLES, type PlayerRole } from "./ops/loadout";
import { REINFORCEMENT_MODES, type ReinforcementMode } from "./ops/reinforcements";

export const MAX_ALLIES = 6;

/** Every option as text. "" for hostages/bombs means "by difficulty". */
export interface OptionValues {
  mission: string;
  map: string;
  difficulty: string;
  faction: string;
  role: string;
  allies: string;
  side: string;
  hostages: string;
  bombs: string;
  "defend-time": string;
  reinforcements: string;
  ambushes: string;
  "enemy-health": string;
  "ally-health": string;
  time: string;
  weather: string;
  "time-limit": string;
}
export type OptionKey = keyof OptionValues;

export const OPTION_DEFAULTS: Readonly<OptionValues> = {
  mission: "random",
  map: "random",
  difficulty: "3",
  faction: "random",
  role: "random",
  allies: "2",
  side: "random",
  hostages: "",
  bombs: "",
  "defend-time": "auto",
  reinforcements: "grab",
  ambushes: "auto",
  "enemy-health": "1",
  "ally-health": "1",
  time: "day",
  weather: "map",
  "time-limit": "auto",
};

/** Choices for the options that take a fixed set (first entry = the default where it matters). */
export const OPTION_CHOICES = {
  mission: ["random", ...MISSIONS, SCRIPTED],
  difficulty: ["1", "2", "3", "4", "5"],
  faction: ["random", ...ENEMY_FACTIONS.map((f) => f.id)],
  role: ["random", ...PLAYER_ROLES],
  side: ["random", "left", "right"],
  reinforcements: [...REINFORCEMENT_MODES],
  time: [...TIME_CHOICES],
  weather: [...WEATHER_CHOICES],
} as const satisfies Partial<Record<OptionKey, readonly string[]>>;

/** Everything GenerateParams needs except the map, seed, date and game version. */
export type OptionParams = Omit<GenerateParams, "map" | "seed" | "date" | "gameVersion">;

export interface OptionError {
  key: OptionKey;
  message: string;
}

export type ParsedOptions = { ok: true; map: string; params: OptionParams } | { ok: false; errors: OptionError[] };

/** Check the options and turn them into generator params. Missing keys take the defaults. */
export function parseOptions(input: Partial<OptionValues>): ParsedOptions {
  const v: OptionValues = { ...OPTION_DEFAULTS, ...input };
  const errors: OptionError[] = [];
  const bad = (key: OptionKey, message: string) => errors.push({ key, message });
  const oneOf = (key: keyof typeof OPTION_CHOICES) => {
    const choices: readonly string[] = OPTION_CHOICES[key];
    if (!choices.includes(v[key])) bad(key, `must be one of: ${choices.join(", ")}`);
  };
  for (const key of Object.keys(OPTION_CHOICES) as (keyof typeof OPTION_CHOICES)[]) oneOf(key);

  const allies = Number(v.allies);
  if (!isWhole(v.allies) || allies < 0 || allies > MAX_ALLIES) bad("allies", `must be 0-${MAX_ALLIES}`);

  const hostages = v.hostages.trim() === "" ? undefined : Number(v.hostages);
  if (hostages !== undefined && (!isWhole(v.hostages) || hostages < 1 || hostages > MAX_HOSTAGES)) {
    bad("hostages", `must be 1-${MAX_HOSTAGES} (or empty for the difficulty default)`);
  }
  const bombs = v.bombs.trim() === "" ? undefined : Number(v.bombs);
  if (bombs !== undefined && (!isWhole(v.bombs) || bombs < 1)) bad("bombs", "must be a whole number, 1 or more (or empty for the difficulty default)");

  // An empty box shows the "auto" placeholder, so empty (or "Auto") means auto.
  const isAuto = (s: string) => s.trim() === "" || s.trim().toLowerCase() === "auto";
  const defendTime = isAuto(v["defend-time"]) ? "auto" : Number(v["defend-time"]);
  if (defendTime !== "auto" && !(Number.isFinite(defendTime) && defendTime > 0)) {
    bad("defend-time", 'must be "auto" or seconds above 0');
  }

  const ambushes = v.ambushes === "auto" ? "auto" : Number(v.ambushes);
  if (ambushes !== "auto" && (!isWhole(v.ambushes) || ambushes < 0 || ambushes > MAX_AMBUSHES)) {
    bad("ambushes", `must be "auto" or 0-${MAX_AMBUSHES}`);
  }

  const health = (key: "enemy-health" | "ally-health"): number => {
    const n = v[key].trim() === "" ? NaN : Number(v[key]);
    if (!isValidHealthMult(n)) bad(key, "must be a multiplier above 0 (1 = normal, 0.5 = half, 2 = double)");
    return n;
  };
  const enemyHealth = health("enemy-health");
  const allyHealth = health("ally-health");

  const timeLimit = isAuto(v["time-limit"]) ? "auto" : Number(v["time-limit"]);
  if (timeLimit !== "auto" && (!isWhole(v["time-limit"]) || timeLimit < MIN_TIME_LIMIT || timeLimit > MAX_TIME_LIMIT)) {
    bad("time-limit", `must be "auto" or whole minutes from ${MIN_TIME_LIMIT} to ${MAX_TIME_LIMIT}`);
  }

  if (!/^[a-z0-9_]+$/.test(v.map)) bad("map", 'must be a map id or "random"');

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    map: v.map,
    params: {
      difficulty: Number(v.difficulty) as Difficulty,
      mission: v.mission as MissionChoice,
      ...(hostages !== undefined ? { hostages } : {}),
      ...(bombs !== undefined ? { bombs } : {}),
      defendTime,
      reinforcements: v.reinforcements as ReinforcementMode,
      ambushes,
      time: v.time as TimeOfDay | "random",
      weather: v.weather as Weather | "map" | "random",
      enemyHealth,
      allyHealth,
      faction: v.faction,
      role: v.role as PlayerRole | "random",
      allies,
      side: v.side as "left" | "right" | "random",
      timeLimit,
    },
  };
}

/** The `npm run gen` command that makes the same op (only the options that differ from the defaults). */
export function cliCommand(input: Partial<OptionValues>, seed: number): string {
  const v: OptionValues = { ...OPTION_DEFAULTS, ...input };
  const parts = ["npm run gen --"];
  for (const key of Object.keys(OPTION_DEFAULTS) as OptionKey[]) {
    const value = v[key];
    if (value === OPTION_DEFAULTS[key]) continue;
    if (value.trim() !== "") parts.push(`--${key} ${/^[\w.-]+$/.test(value) ? value : JSON.stringify(value)}`);
  }
  parts.push(`--seed ${seed}`);
  return parts.join(" ");
}

/** Maps that `map: "random"` may pick, and the pick itself: the seed decides, so a seed reproduces the op. */
export function mapForSeed(pool: readonly string[], seed: number): string {
  if (pool.length === 0) throw new Error("No maps to pick from");
  return pool[((seed % pool.length) + pool.length) % pool.length]!;
}

function isWhole(s: string): boolean {
  return /^\s*-?\d+\s*$/.test(s);
}
