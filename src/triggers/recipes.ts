// Trigger recipes: ready-made bits of scripting a user adds with one click (the app's Triggers
// section). Each has a few parameters with defaults, places itself on a reachable floor (or at the
// point picked on the preview), and is built only from the typed builders, so the result passes
// the validator. Each recipe has a probe op in scripts/probe-triggers.ts to playtest.

import { ENEMY_FACTIONS, type EnemyFaction } from "../catalog/factions";
import { IdGen } from "../core/ids";
import type { Rng } from "../core/rng";
import type { Vec2 } from "../core/types";
import { cloneResult, editContext, finish } from "../edit";
import { type GenerateResult, NO_SPAWNS_MODES } from "../generate";
import { nearestReachableSpot } from "../map/pick";
import { Placer, type Spot } from "../map/placement";
import { type BuildContext, depthWeight } from "../ops/context";
import { spawnSafeRadius } from "../ops/enemies";
import { Act, type Trigger, manualTrigger, matchStartTrigger } from "../ops/triggers";
import { ambushSpawnSpots } from "../ops/ambushes";
import { ZONE, addFloorZone, waveActions } from "../ops/waves";
import { RECIPE_PREFIX } from "./view";

/** How far (map px) from a reachable floor a picked point may be. */
export const PICK_RANGE = 600;

export type ParamValue = string | number | boolean;

export interface RecipeParam {
  key: string;
  label: string;
  kind: "text" | "number" | "bool" | "choice";
  default: ParamValue;
  /** For "choice": the values and their labels. */
  choices?: readonly { id: string; label: string }[];
  min?: number;
  max?: number;
  /** Whole numbers only (for "number"). */
  integer?: boolean;
  help?: string;
}

export interface RecipeContext {
  r: GenerateResult;
  /** Shaped like the generator's, so its builders (waves, zones) work unchanged. Objects go straight into the op. */
  ctx: BuildContext;
  rng: Rng;
  /** Where it goes: the picked point, or a spot the recipe chose. */
  spot: Spot;
  /** The id for the recipe's main trigger ("recipe_message_zone_1"); more ids from `nextTriggerId`. */
  triggerId: string;
  nextTriggerId(suffix: string): string;
  values: Record<string, ParamValue>;
}

export interface Recipe {
  id: string;
  label: string;
  /** One line on what it does, for the picker. */
  help: string;
  /** "Basics", "Enemies", ... (the picker groups them). */
  group: string;
  params: readonly RecipeParam[];
  /** It spawns enemies, so it can't go into a mode that doesn't count them (elimination). */
  spawns?: boolean;
  /** Where it places itself when no point is picked (default: a floor on the route, away from the start). */
  autoSpot?(rc: Omit<RecipeContext, "spot">): Spot | null;
  build(rc: RecipeContext): void;
}

// --- Shared parameters -----------------------------------------------------------

/** Who a wave brings: the op's own enemies, or any faction (mixing works, PLAN.md M3). */
const ENEMIES_PARAM: RecipeParam = {
  key: "enemies",
  label: "Enemies",
  kind: "choice",
  default: "own",
  choices: [{ id: "own", label: "The op's enemies" }, ...ENEMY_FACTIONS.map((f) => ({ id: f.id, label: f.label }))],
};

const sizeParam = (fallback: number, max = 12): RecipeParam => ({ key: "size", label: "How many", kind: "number", default: fallback, min: 1, max, integer: true });

/** The faction a wave is drawn from (the op's own when "own"). */
function waveFaction(r: GenerateResult, choice: ParamValue): EnemyFaction {
  const id = choice === "own" ? r.summary.faction : String(choice);
  const f = ENEMY_FACTIONS.find((x) => x.id === id);
  if (!f) throw new Error(`Unknown enemies "${id}"`);
  return f;
}

// --- Recipes ---------------------------------------------------------------------

const messageZone: Recipe = {
  id: "message_zone",
  label: "Message zone",
  help: "When a player walks into the zone, show a message on screen.",
  group: "Basics",
  params: [
    { key: "message", label: "Message", kind: "text", default: "[color=yellow]Movement ahead. Stay sharp.[/color]", help: "BBCode works: [b]bold[/b], [color=red]red[/color]" },
    { key: "once", label: "Only the first time", kind: "bool", default: true },
  ],
  build({ ctx, spot, triggerId, values }) {
    addFloorZone(ctx, triggerId, spot.x, spot.surfaceY);
    ctx.triggers.push(manualTrigger(triggerId, [Act.message(String(values.message))], { once: values.once === true }));
  },
};

const ambushZone: Recipe = {
  id: "ambush_zone",
  label: "Ambush zone",
  help: "When a player walks into the zone, a squad spawns out of sight close by and comes hunting.",
  group: "Enemies",
  spawns: true,
  params: [
    ENEMIES_PARAM,
    sizeParam(3),
    { key: "message", label: "Message", kind: "text", default: "[color=orange]Contact! Ambush![/color]" },
  ],
  build({ r, ctx, spot, triggerId, values }) {
    const spots = ambushSpawnSpots(ctx, { x: spot.x, y: spot.surfaceY }, 2);
    if (spots.length === 0) throw new Error("No room for an ambush squad near there; pick a point with more floor around it");
    addFloorZone(ctx, triggerId, spot.x, spot.surfaceY);
    const faction = waveFaction(r, values.enemies!);
    ctx.triggers.push(
      manualTrigger(triggerId, [Act.message(String(values.message)), ...waveActions(ctx, faction, spots, Number(values.size), "ambush", 300)], { once: true }),
    );
  },
};

const timedWave: Recipe = {
  id: "timed_wave",
  label: "Timed waves",
  help: "Some time after the start, enemies spawn at the spot and come hunting; optionally again and again.",
  group: "Enemies",
  spawns: true,
  params: [
    ENEMIES_PARAM,
    sizeParam(4),
    { key: "first", label: "First after (s)", kind: "number", default: 60, min: 5, max: 3600, integer: true },
    { key: "waves", label: "Waves", kind: "number", default: 1, min: 1, max: 20, integer: true },
    { key: "every", label: "Then every (s)", kind: "number", default: 60, min: 10, max: 600, integer: true, help: "Time between waves, when there's more than one" },
    { key: "message", label: "Message", kind: "text", default: "[color=orange]Enemy reinforcements inbound![/color]" },
  ],
  autoSpot: ({ ctx }) => {
    // Deep in the map, well clear of the start, so the wave has to come to the players.
    const start = { x: ctx.spawn.x, y: ctx.spawn.y };
    return ctx.placer.place({ group: "recipe", awayFrom: [{ point: start, distance: spawnSafeRadius(ctx) * 1.5 }], weight: depthWeight(ctx) }) ?? routeSpot(ctx);
  },
  build({ r, ctx, spot, triggerId, values }) {
    const faction = waveFaction(r, values.enemies!);
    const last = Number(values.first) + (Number(values.waves) - 1) * Number(values.every);
    const limit = r.summary.timeLimit * 60;
    if (last >= limit) throw new Error(`The last wave would come at ${last} s, after the op's ${limit / 60} min time limit`);
    const actions = [];
    for (let w = 0; w < Number(values.waves); w++) {
      const at = (Number(values.first) + w * Number(values.every)) * 1000;
      actions.push(Act.message(String(values.message), at), ...waveActions(ctx, faction, [spot], Number(values.size), "timed wave", at));
    }
    // One spawn point however many waves (waveActions records it per wave).
    ctx.spawnPoints.splice(0, ctx.spawnPoints.length, ...ctx.spawnPoints.filter((p, i, all) => all.findIndex((q) => q.x === p.x && q.y === p.y && q.label === p.label) === i));
    ctx.triggers.push(matchStartTrigger(triggerId, actions));
  },
};

export const RECIPES: readonly Recipe[] = [messageZone, ambushZone, timedWave];

// --- Adding one ------------------------------------------------------------------

/**
 * Add a recipe to the op. `at` is a point picked on the preview (snapped to the nearest reachable
 * floor); without it the recipe places itself. Throws on a bad value or when it doesn't fit.
 */
export function addRecipe(result: GenerateResult, recipeId: string, values: Record<string, ParamValue> = {}, at?: Vec2): GenerateResult {
  const recipe = RECIPES.find((x) => x.id === recipeId);
  if (!recipe) throw new Error(`Unknown recipe "${recipeId}"`);
  const mode = result.envelope.data.gameModeID;
  if (recipe.spawns && NO_SPAWNS_MODES.includes(mode)) {
    throw new Error(`${recipe.label} spawns enemies, which ${mode} doesn't count (killing them would end it sooner)`);
  }
  const r = cloneResult(result);
  const map = r.envelope.data.map;
  map.triggers ??= [];
  const triggers = map.triggers as Trigger[];
  const rng = editContext(r).rng.fork(`recipe-${recipeId}`);
  const spawn = r.envelope.data.player.position;
  const ctx: BuildContext = {
    rng,
    ids: new IdGen(rng.fork("ids"), map.objects.map((o) => o.id)),
    analysis: r.analysis,
    placer: new Placer(r.analysis, rng.fork("placer")),
    spawn,
    mapWidth: map.bounds.width,
    difficulty: r.summary.difficulty,
    playableLength: r.analysis.floors.filter((f) => r.analysis.reachable.has(f.index)).reduce((n, f) => n + (f.x2 - f.x1), 0),
    objects: map.objects,
    placements: r.placements,
    triggers,
    spawnPoints: r.spawnPoints,
  };
  const taken = new Set(triggers.map((t) => t.id));
  const nextTriggerId = (suffix: string) => {
    for (let n = 1; ; n++) {
      const id = `${RECIPE_PREFIX}${suffix}_${n}`;
      if (!taken.has(id)) {
        taken.add(id);
        return id;
      }
    }
  };
  const base = { r, ctx, rng, triggerId: nextTriggerId(recipe.id), nextTriggerId, values: checkValues(recipe, values) };

  let spot: Spot | null;
  if (at) {
    spot = nearestReachableSpot(r.analysis, at, PICK_RANGE);
    if (!spot) throw new Error("The picked point isn't near a floor a player can reach");
  } else {
    spot = recipe.autoSpot ? recipe.autoSpot(base) : routeSpot(ctx);
    if (!spot) throw new Error(`No room for ${recipe.label.toLowerCase()} on this map; pick a point on the preview`);
  }
  recipe.build({ ...base, spot });
  return finish(r);
}

/** A floor on the route: away from the start, further in more likely (like ambush zones). */
export function routeSpot(ctx: BuildContext): Spot | null {
  const start = { x: ctx.spawn.x, y: ctx.spawn.y };
  const opts = { group: "recipe", minFloorLength: ZONE.width, margin: ZONE.width / 2, weight: depthWeight(ctx) };
  return ctx.placer.place({ ...opts, awayFrom: [{ point: start, distance: 1200 }] }) ?? ctx.placer.place(opts);
}

/** The recipe's values with defaults filled in, each checked against its parameter. */
export function checkValues(recipe: Recipe, values: Record<string, ParamValue>): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  for (const p of recipe.params) {
    const v = values[p.key] ?? p.default;
    if (p.kind === "text") {
      if (typeof v !== "string" || v.trim() === "") throw new Error(`${p.label} can't be empty`);
      if (v.length > 500) throw new Error(`${p.label} is too long (500 characters at most)`);
    } else if (p.kind === "bool") {
      if (typeof v !== "boolean") throw new Error(`${p.label} must be on or off`);
    } else if (p.kind === "number") {
      if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${p.label} must be a number`);
      if (p.integer && !Number.isInteger(v)) throw new Error(`${p.label} must be a whole number`);
      if ((p.min !== undefined && v < p.min) || (p.max !== undefined && v > p.max)) throw new Error(`${p.label} must be ${p.min}-${p.max}`);
    } else if (!p.choices?.some((c) => c.id === v)) {
      throw new Error(`${p.label} must be one of: ${p.choices?.map((c) => c.id).join(", ")}`);
    }
    out[p.key] = v;
  }
  for (const key of Object.keys(values)) if (!recipe.params.some((p) => p.key === key)) throw new Error(`${recipe.label} has no "${key}"`);
  return out;
}
