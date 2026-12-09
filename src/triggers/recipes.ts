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
import { FLOOR_OFFSET } from "../catalog/offsets";
import { type BuildContext, addAt, depthWeight } from "../ops/context";
import { spawnSafeRadius } from "../ops/enemies";
import {
  Act,
  type Trigger,
  type TriggerAction,
  manualTrigger,
  matchStartTrigger,
  onDamagedTrigger,
  onKilledTrigger,
  onTeamKilledTrigger,
  onVarTrigger,
  tickTrigger,
} from "../ops/triggers";
import { ACTIONS, head } from "./catalog";
import { ambushSpawnSpots } from "../ops/ambushes";
import { ZONE, addFloorZone, waveActions } from "../ops/waves";
import { addStep, completeObjective, flagCheck } from "./steps";
import { RECIPE_PREFIX, recipeGroup } from "./view";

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
  /** The id for the recipe's main trigger ("recipe_kill_counter_1"). */
  triggerId: string;
  /** An id for one of its other triggers ("recipe_kill_counter_1_start"); they go together (recipeGroup). */
  sub(suffix: string): string;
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
  /** It spawns enemies (with these values), so it can't go into a mode that doesn't count them (elimination). */
  spawns?: boolean | ((values: Record<string, ParamValue>) => boolean);
  /** Only for scripted missions (the op must be converted first). */
  missionOnly?: boolean;
  /** It needs no spot on the map (default: it does). */
  noSpot?: boolean;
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
  autoSpot: deepSpot,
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
    dedupeSpawnPoints(ctx);
    ctx.triggers.push(matchStartTrigger(triggerId, actions));
  },
};

/** How far (px) from the switch a door may be and still count as "the nearest door". */
const DOOR_RANGE = 2500;

const interactSwitch: Recipe = {
  id: "switch",
  label: "Switch (use an object)",
  help: "Places a box players can use (hold the use key). Using it shows a message and can open the nearest door or cut the lights.",
  group: "Basics",
  params: [
    { key: "label", label: "Label", kind: "text", default: "Power switch", help: "Shown over the object and in the use prompt" },
    {
      key: "effect",
      label: "Also",
      kind: "choice",
      default: "none",
      choices: [
        { id: "none", label: "Nothing else" },
        { id: "door", label: "Open the nearest door" },
        { id: "lights", label: "Cut the lights" },
      ],
    },
    { key: "time", label: "Hold for (s)", kind: "number", default: 2, min: 0, max: 30 },
    { key: "message", label: "Message", kind: "text", default: "[color=yellow]Switch thrown.[/color]" },
  ],
  build({ r, ctx, spot, triggerId, values }) {
    const label = String(values.label);
    const box = addAt(
      ctx,
      spot,
      "crate",
      FLOOR_OFFSET,
      {
        type: "obstacle",
        frame: "box_small",
        bGodMode: true,
        bRespawn: false,
        // The interact fields of the stock interact objectives (FORMAT.md §3.5).
        bInteractable: true,
        interactText: label,
        interactTime: Number(values.time),
        uses: 1,
        interactTriggerId: triggerId,
        indicator: { text: label },
      },
      "crate",
      label,
    );
    own(ctx, box.id, triggerId);
    const actions: TriggerAction[] = [Act.switchOff(box.id), Act.message(String(values.message))];
    if (values.effect === "door") {
      const doors = r.envelope.data.map.objects
        .filter((o) => o.type === "door")
        .map((o) => ({ o, d: Math.hypot(o.position.x - box.position.x, o.position.y - box.position.y) }))
        .filter(({ d }) => d <= DOOR_RANGE)
        .sort((a, b) => a.d - b.d);
      if (!doors[0]) throw new Error(`No door within ${DOOR_RANGE} px of there`);
      actions.push({ delay: 0, gameEvent: { ...head(ACTIONS.openDoor), id: doors[0].o.id } as TriggerAction["gameEvent"] });
    }
    if (values.effect === "lights") {
      // Every light and light bulb off, as op_power_outage's outage does.
      for (const frame of ["light", "lightbulb"]) {
        actions.push({ delay: 0, gameEvent: { ...head(ACTIONS.setProperties), query: { frame }, data: { intensity: 0 } } as TriggerAction["gameEvent"] });
      }
    }
    ctx.triggers.push(manualTrigger(triggerId, actions, { once: true }));
  },
};

/** Deep in the map, well clear of the start, so a wave there has to come to the players. */
function deepSpot({ ctx }: Pick<RecipeContext, "ctx">): Spot | null {
  const start = { x: ctx.spawn.x, y: ctx.spawn.y };
  return ctx.placer.place({ group: "recipe", awayFrom: [{ point: start, distance: spawnSafeRadius(ctx) * 1.5 }], weight: depthWeight(ctx) }) ?? routeSpot(ctx);
}

const killCounter: Recipe = {
  id: "kill_counter",
  label: "Kill counter",
  help: "Counts enemy kills. At the number, show a message, and optionally call in a wave at the spot.",
  group: "Enemies",
  spawns: (v) => v.then === "wave",
  params: [
    { key: "kills", label: "Kills", kind: "number", default: 10, min: 1, max: 500, integer: true },
    { key: "message", label: "Message", kind: "text", default: "[color=orange]They noticed their losses. Reinforcements inbound![/color]" },
    { key: "then", label: "Then", kind: "choice", default: "wave", choices: [{ id: "wave", label: "Call in a wave" }, { id: "nothing", label: "Nothing else" }] },
    ENEMIES_PARAM,
    sizeParam(4),
  ],
  autoSpot: deepSpot,
  build({ r, ctx, spot, triggerId, sub, values }) {
    // The proven kill-counter pattern (FORMAT.md §4.4): a var set at the start, +1 per kill, and a
    // trigger on the var reaching the number.
    const kills = `${triggerId}_kills`;
    const actions: TriggerAction[] = [Act.message(String(values.message))];
    if (values.then === "wave") actions.push(...waveActions(ctx, waveFaction(r, values.enemies!), [spot], Number(values.size), "kill counter", 0));
    ctx.triggers.push(
      matchStartTrigger(sub("start"), [Act.setVar(kills, 0)]),
      onTeamKilledTrigger(triggerId, 1, [Act.setVar(kills, `{vars.${kills} + 1}`)]),
      onVarTrigger(sub("reached"), kills, Number(values.kills), actions, { once: true }),
    );
  },
};

/** Mark a placed object as the recipe's, so it goes when the recipe is removed. */
function own(ctx: BuildContext, objectId: string, triggerId: string): void {
  const p = ctx.placements.find((x) => x.id === objectId);
  if (p) p.owner = triggerId;
}

/** How far (px) from the spot an enemy may stand to be the target. */
const TARGET_RANGE = 1500;

/** An explosive barrel on the spot, owned by the recipe. */
function placeBarrel(ctx: BuildContext, spot: Spot, owner: string): string {
  const barrel = addAt(ctx, spot, "crate", FLOOR_OFFSET, { type: "obstacle", frame: "barrel_explosive", bRespawn: false }, "crate", "barrel");
  own(ctx, barrel.id, owner);
  return barrel.id;
}

/** The enemy placed at the start nearest the spot (within TARGET_RANGE). */
function nearestEnemy(r: GenerateResult, spot: Spot) {
  const map = r.envelope.data.map;
  const enemies = r.placements
    .filter((p) => p.kind === "enemy" || p.kind === "boss")
    .map((p) => map.objects.find((o) => o.id === p.id))
    .filter((o) => o !== undefined && o.team === 1)
    .map((o) => ({ o: o!, d: Math.hypot(o!.position.x - spot.x, o!.position.y - spot.surfaceY) }))
    .filter(({ d }) => d <= TARGET_RANGE)
    .sort((a, b) => a.d - b.d);
  if (!enemies[0]) throw new Error(`No enemy within ${TARGET_RANGE} px of there; pick a point next to one`);
  return enemies[0].o;
}

const shootTrigger: Recipe = {
  id: "shoot_trigger",
  label: "Shoot to trigger",
  help: "When a target is first hit, or destroyed, show a message and optionally call in a wave. The target is an explosive barrel placed at the spot, or the enemy nearest to it.",
  group: "Enemies",
  spawns: (v) => v.then === "wave",
  params: [
    { key: "target", label: "Target", kind: "choice", default: "barrel", choices: [{ id: "barrel", label: "A new explosive barrel" }, { id: "enemy", label: "The nearest enemy" }] },
    { key: "when", label: "When it is", kind: "choice", default: "hit", choices: [{ id: "hit", label: "First hit" }, { id: "destroyed", label: "Destroyed or killed" }] },
    { key: "message", label: "Message", kind: "text", default: "[color=orange]That woke them up. Here they come![/color]" },
    { key: "then", label: "Then", kind: "choice", default: "wave", choices: [{ id: "wave", label: "Call in a wave" }, { id: "nothing", label: "Nothing else" }] },
    ENEMIES_PARAM,
    sizeParam(4),
  ],
  build({ r, ctx, spot, triggerId, values }) {
    const targetId = values.target === "barrel" ? placeBarrel(ctx, spot, triggerId) : nearestEnemy(r, spot).id;
    const actions: TriggerAction[] = [Act.message(String(values.message))];
    if (values.then === "wave") {
      // The wave comes from out of sight around the target, like an ambush.
      const spots = ambushSpawnSpots(ctx, { x: spot.x, y: spot.surfaceY }, 2);
      if (spots.length === 0) throw new Error("No room for a wave near there; pick a point with more floor around it");
      actions.push(...waveActions(ctx, waveFaction(r, values.enemies!), spots, Number(values.size), "shoot trigger", 300));
    }
    ctx.triggers.push(values.when === "hit" ? onDamagedTrigger(triggerId, targetId, actions) : onKilledTrigger(triggerId, targetId, actions));
  },
};

type Outcome = "none" | "nothing" | "ambush" | "supplies";
const OUTCOMES: readonly { id: Outcome; label: string }[] = [
  { id: "none", label: "(not used)" },
  { id: "nothing", label: "Nothing happens" },
  { id: "ambush", label: "Ambush" },
  { id: "supplies", label: "Supply crate" },
];
const OUTCOME_MESSAGE: Record<Exclude<Outcome, "none">, string> = {
  nothing: "[color=gray]...nothing happens.[/color]",
  ambush: "[color=orange]Bad luck: ambush![/color]",
  supplies: "[color=lime]Lucky: a supply crate dropped nearby![/color]",
};
const outcomeParam = (n: number, fallback: Outcome): RecipeParam => ({ key: `outcome${n}`, label: `Outcome ${n}`, kind: "choice", default: fallback, choices: OUTCOMES });
const outcomesOf = (v: Record<string, ParamValue>) => [1, 2, 3, 4].map((n) => v[`outcome${n}`] as Outcome).filter((o) => o !== "none");

const randomEvent: Recipe = {
  id: "random_event",
  label: "Random event",
  help: "Walking into the zone (or using a box) rolls the dice: one of the outcomes happens, each as likely as the others.",
  group: "Basics",
  spawns: (v) => outcomesOf(v).includes("ambush"),
  params: [
    { key: "by", label: "Rolled by", kind: "choice", default: "zone", choices: [{ id: "zone", label: "Walking into a zone" }, { id: "box", label: "Using a box" }] },
    { key: "message", label: "Message", kind: "text", default: "[color=yellow]You roll the dice...[/color]" },
    outcomeParam(1, "ambush"),
    outcomeParam(2, "supplies"),
    outcomeParam(3, "nothing"),
    outcomeParam(4, "none"),
    ENEMIES_PARAM,
    sizeParam(3),
  ],
  build({ r, ctx, spot, triggerId, sub, values }) {
    const outcomes = outcomesOf(values);
    if (outcomes.length < 2) throw new Error("A random event needs at least 2 outcomes");
    if (values.by === "zone") addFloorZone(ctx, triggerId, spot.x, spot.surfaceY);
    else {
      const box = addAt(ctx, spot, "crate", FLOOR_OFFSET, { type: "obstacle", frame: "box_small", bGodMode: true, bRespawn: false, bInteractable: true, interactText: "Try your luck", interactTime: 1, uses: 1, interactTriggerId: triggerId, indicator: { text: "?" } }, "crate", "random event");
      own(ctx, box.id, triggerId);
    }
    // Roll into a var; each outcome is a one-shot trigger on the var taking its number (event 45),
    // so no condition operators are needed.
    const roll = `${triggerId}_roll`;
    const off = values.by === "zone" ? [] : [Act.switchOff(ctx.objects.find((o) => o.interactTriggerId === triggerId)!.id)];
    ctx.triggers.push(manualTrigger(triggerId, [...off, Act.message(String(values.message)), Act.setVar(roll, `{randomInt:1,${outcomes.length}}`, 1000)], { once: true }));
    outcomes.forEach((outcome, i) => {
      const actions: TriggerAction[] = [Act.message(OUTCOME_MESSAGE[outcome])];
      if (outcome === "ambush") {
        const spots = ambushSpawnSpots(ctx, { x: spot.x, y: spot.surfaceY }, 2);
        if (spots.length === 0) throw new Error("No room for an ambush near there; pick a point with more floor around it");
        actions.push(...waveActions(ctx, waveFaction(r, values.enemies!), spots, Number(values.size), "random event", 300));
      }
      if (outcome === "supplies") actions.push(spawnAt(ctx, spot, "crate", { type: "crate", crateType: "ammo" }, "supplies"));
      ctx.triggers.push(onVarTrigger(sub(`outcome${i + 1}`), roll, i + 1, actions, { once: true }));
    });
  },
};

/** A spawn action for a (non-enemy) object standing on the spot, with its checked spawn point. */
function spawnAt(ctx: BuildContext, spot: Spot, stand: keyof typeof FLOOR_OFFSET, fields: Record<string, unknown> & { type: string }, label: string): TriggerAction {
  const offset = FLOOR_OFFSET[stand];
  const point = { x: Math.round(spot.x), y: Math.round(spot.surfaceY - offset), floorIndex: spot.floor.index, offset, label };
  ctx.spawnPoints.push(point);
  return Act.spawn({ ...fields, position: { x: point.x, y: point.y } });
}

// --- Scripted missions (src/triggers/mission.ts) ----------------------------------

const winAllDead: Recipe = {
  id: "win_all_dead",
  label: "Win: every enemy dead",
  help: "The players win once no enemy is left alive (spawned ones included). Added when an op becomes a scripted mission.",
  group: "Mission",
  missionOnly: true,
  noSpot: true,
  params: [{ key: "message", label: "Message", kind: "text", default: "[color=lime]Area clear. Mission accomplished.[/color]" }],
  build({ ctx, triggerId, sub, values }) {
    // A tick check (conditions hold on tick events, not on a run trigger: FORMAT.md §4), switched
    // on 2 s after the start so it never looks before the enemies are in; it switches itself off.
    const check = sub("check");
    ctx.triggers.push(
      matchStartTrigger(triggerId, [Act.enable(check, true, 2000)]),
      tickTrigger(
        check,
        [Act.enable(check, false), Act.message(String(values.message)), Act.endMatch("win", "All enemies eliminated", 2000)],
        // An empty team reads undefined, not 0 (seen 2026-12-09): `|| 0` makes it 0.
        [{ target: "{teams.1.length || 0}", operator: "==", value: 0 }],
        { disabled: true },
      ),
    );
  },
};

const STEP_HELP = "Objectives run in the order you add them; finishing the last one wins. Adding the first replaces the 'every enemy dead' win.";

const objKill: Recipe = {
  id: "obj_kill",
  label: "Objective: kill N enemies",
  help: `Counts enemy kills while this objective is up; the HUD shows the progress. ${STEP_HELP}`,
  group: "Mission",
  missionOnly: true,
  noSpot: true,
  params: [
    { key: "text", label: "Objective text", kind: "text", default: "Eliminate the hostiles" },
    { key: "kills", label: "Kills", kind: "number", default: 10, min: 1, max: 500, integer: true },
  ],
  build({ ctx, triggerId, values }) {
    const kills = `${triggerId}_kills`;
    addStep(ctx, {
      id: triggerId,
      text: String(values.text),
      maxProgress: Number(values.kills),
      onStart: [Act.setVar(kills, 0)],
      // The proven kill-counter pattern (FORMAT.md §4.4): +1 per kill, progress shown, auto-complete.
      mechanics: [onTeamKilledTrigger(triggerId, 1, [Act.setVar(kills, `{vars.${kills} + 1}`), progressAction(triggerId, `{vars.${kills}}`)])],
    });
  },
};

function progressAction(objectiveId: string, progress: string): TriggerAction {
  return { delay: 0, gameEvent: { ...head(ACTIONS.updateObjective), id: objectiveId, progress } as TriggerAction["gameEvent"] };
}

const objReach: Recipe = {
  id: "obj_reach",
  label: "Objective: reach a place",
  help: `A waypoint to a zone on the floor; a player walking in while it's up completes it. ${STEP_HELP}`,
  group: "Mission",
  missionOnly: true,
  params: [{ key: "text", label: "Objective text", kind: "text", default: "Reach the marked area" }],
  build({ ctx, spot, triggerId, values }) {
    const zone = addFloorZone(ctx, triggerId, spot.x, spot.surfaceY);
    // The zone sets a flag every time someone walks in; the flag is cleared when the step starts,
    // so walking in only counts while the objective is up.
    const reached = `${triggerId}_reached`;
    addStep(ctx, {
      id: triggerId,
      text: String(values.text),
      targetId: zone.id,
      onStart: [Act.setVar(reached, 0)],
      mechanics: [manualTrigger(triggerId, [Act.setVar(reached, 1)]), flagCheck(triggerId, reached)],
    });
  },
};

const objUse: Recipe = {
  id: "obj_use",
  label: "Objective: use an object",
  help: `A box with a waypoint; holding use on it completes the objective. ${STEP_HELP}`,
  group: "Mission",
  missionOnly: true,
  params: [
    { key: "text", label: "Objective text", kind: "text", default: "Download the intel" },
    { key: "label", label: "Object label", kind: "text", default: "Laptop" },
    { key: "time", label: "Hold for (s)", kind: "number", default: 5, min: 0, max: 60 },
  ],
  build({ ctx, spot, triggerId, values }) {
    const label = String(values.label);
    // No `uses` limit: a use before it's this step's turn doesn't count, and must not spend it. The
    // box sets a flag (cleared when the step starts); the tick check completes it and switches it off.
    const used = `${triggerId}_used`;
    const box = addAt(ctx, spot, "crate", FLOOR_OFFSET, { type: "obstacle", frame: "box_small", bGodMode: true, bRespawn: false, bInteractable: true, interactText: label, interactTime: Number(values.time), interactTriggerId: triggerId, indicator: { text: label } }, "crate", label);
    own(ctx, box.id, triggerId);
    addStep(ctx, {
      id: triggerId,
      text: String(values.text),
      targetId: box.id,
      onStart: [Act.setVar(used, 0)],
      mechanics: [manualTrigger(triggerId, [Act.setVar(used, 1)]), flagCheck(triggerId, used, [Act.switchOff(box.id)])],
    });
  },
};

const objDestroy: Recipe = {
  id: "obj_destroy",
  label: "Objective: destroy or kill a target",
  help: `A waypoint to a target: a new explosive barrel at the spot, or the enemy nearest to it. Destroying it completes the objective, even if it went before its turn. ${STEP_HELP}`,
  group: "Mission",
  missionOnly: true,
  params: [
    { key: "text", label: "Objective text", kind: "text", default: "Take out the target" },
    { key: "target", label: "Target", kind: "choice", default: "enemy", choices: [{ id: "enemy", label: "The nearest enemy" }, { id: "barrel", label: "A new explosive barrel" }] },
  ],
  build({ r, ctx, spot, triggerId, sub, values }) {
    const targetId = values.target === "barrel" ? placeBarrel(ctx, spot, triggerId) : nearestEnemy(r, spot).id;
    // Its death sets a flag whenever it happens (before its turn too); the tick check completes the
    // objective once it's both this step's turn and done.
    const dead = `${triggerId}_dead`;
    addStep(ctx, { id: triggerId, text: String(values.text), targetId, mechanics: [flagCheck(triggerId, dead)] });
    ctx.triggers.push(onKilledTrigger(triggerId, targetId, [Act.setVar(dead, 1)]));
  },
};

const objHold: Recipe = {
  id: "obj_hold",
  label: "Objective: hold out",
  help: `Survive for a time once this objective is up, optionally against waves coming from the spot. ${STEP_HELP}`,
  group: "Mission",
  missionOnly: true,
  spawns: (v) => Number(v.size) > 0,
  params: [
    { key: "text", label: "Objective text", kind: "text", default: "Hold out until extraction" },
    { key: "seconds", label: "For (s)", kind: "number", default: 90, min: 10, max: 1800, integer: true },
    { key: "size", label: "Wave size (0 = none)", kind: "number", default: 3, min: 0, max: 12, integer: true },
    { key: "every", label: "A wave every (s)", kind: "number", default: 30, min: 10, max: 600, integer: true },
    ENEMIES_PARAM,
  ],
  autoSpot: deepSpot,
  build({ r, ctx, spot, triggerId, sub, values }) {
    const seconds = Number(values.seconds);
    const check = sub("check");
    const onStart: TriggerAction[] = [Act.run(check, seconds * 1000)];
    if (Number(values.size) > 0) {
      const faction = waveFaction(r, values.enemies!);
      for (let at = 0; at < seconds; at += Number(values.every)) {
        onStart.push(...waveActions(ctx, faction, [spot], Number(values.size), "hold-out wave", at * 1000 + 2000));
      }
      dedupeSpawnPoints(ctx);
    }
    addStep(ctx, { id: triggerId, text: String(values.text), onStart, mechanics: [manualTrigger(check, [completeObjective(triggerId)])] });
  },
};

/** Fail when one of these friendlies dies. */
const lossFriendly: Recipe = {
  id: "loss_friendly",
  label: "Lose: if a friendly dies",
  help: "The mission fails the moment one of the allies (or hostages) is killed.",
  group: "Mission",
  missionOnly: true,
  noSpot: true,
  params: [
    { key: "who", label: "Who", kind: "choice", default: "allies", choices: [{ id: "allies", label: "Any ally" }, { id: "hostages", label: "Any hostage" }, { id: "both", label: "Any ally or hostage" }] },
    { key: "text", label: "Failure text", kind: "text", default: "A friendly was killed" },
  ],
  build({ r, ctx, triggerId, sub, values }) {
    const map = r.envelope.data.map;
    const who = values.who;
    const ids = r.placements
      .filter((p) => ((who === "allies" || who === "both") && p.kind === "ally") || ((who === "hostages" || who === "both") && p.kind === "hostage"))
      .map((p) => p.id)
      .filter((id) => map.objects.some((o) => o.id === id));
    if (ids.length === 0) throw new Error(`This op has no ${who === "both" ? "allies or hostages" : who}`);
    // One trigger per friendly (24/50 on its id, proven); the first is the group's main one.
    ids.forEach((id, i) => {
      ctx.triggers.push(onKilledTrigger(i === 0 ? triggerId : sub(`${i + 1}`), id, [Act.message(`[color=red]${String(values.text)}.[/color]`), Act.endMatch("loss", String(values.text), 1500)]));
    });
  },
};

const lossTimer: Recipe = {
  id: "loss_timer",
  label: "Lose: when time runs out",
  help: "The mission fails after this long, with warnings a minute and ten seconds before. Shorter than the op's time limit.",
  group: "Mission",
  missionOnly: true,
  noSpot: true,
  params: [
    { key: "minutes", label: "Minutes", kind: "number", default: 10, min: 1, max: 60, integer: true },
    { key: "text", label: "Failure text", kind: "text", default: "Out of time" },
  ],
  build({ r, ctx, triggerId, values }) {
    const ms = Number(values.minutes) * 60_000;
    if (ms >= r.summary.timeLimit * 60_000) throw new Error(`Make it shorter than the op's ${r.summary.timeLimit} min time limit`);
    const warnings = [60_000, 10_000].filter((w) => w < ms).map((w) => Act.message(`[color=orange]${w / 1000} seconds left![/color]`, ms - w));
    ctx.triggers.push(matchStartTrigger(triggerId, [...warnings, Act.message(`[color=red]${String(values.text)}.[/color]`, ms), Act.endMatch("loss", String(values.text), ms + 1500)]));
  },
};

/** One spawn point per place, however many waves spawn there (waveActions records one per call). */
function dedupeSpawnPoints(ctx: BuildContext): void {
  const seen = new Set<string>();
  const unique = ctx.spawnPoints.filter((p) => {
    const key = `${p.x},${p.y},${p.offset}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  ctx.spawnPoints.splice(0, ctx.spawnPoints.length, ...unique);
}

export const RECIPES: readonly Recipe[] = [
  messageZone,
  ambushZone,
  timedWave,
  interactSwitch,
  killCounter,
  shootTrigger,
  randomEvent,
  winAllDead,
  objKill,
  objReach,
  objUse,
  objDestroy,
  objHold,
  lossFriendly,
  lossTimer,
];

// --- Adding one ------------------------------------------------------------------

/**
 * Add a recipe to the op. `at` is a point picked on the preview (snapped to the nearest reachable
 * floor); without it the recipe places itself. Throws on a bad value or when it doesn't fit.
 */
export function addRecipe(result: GenerateResult, recipeId: string, values: Record<string, ParamValue> = {}, at?: Vec2): GenerateResult {
  const recipe = RECIPES.find((x) => x.id === recipeId);
  if (!recipe) throw new Error(`Unknown recipe "${recipeId}"`);
  const checked = checkValues(recipe, values);
  const mode = result.envelope.data.gameModeID;
  if (recipe.missionOnly && mode !== "mission") throw new Error(`${recipe.label} is for scripted missions: convert the op to a mission first`);
  const spawns = typeof recipe.spawns === "function" ? recipe.spawns(checked) : recipe.spawns === true;
  if (spawns && NO_SPAWNS_MODES.includes(mode)) {
    throw new Error(`${recipe.label} spawns enemies, which ${mode} doesn't count (killing them would end it sooner)`);
  }
  const r = cloneResult(result);
  const ctx = buildContextFor(r, `recipe-${recipeId}`);
  const { rng } = ctx;
  const triggers = ctx.triggers;
  const spawn = r.envelope.data.player.position;
  const taken = new Set(triggers.map((t) => t.id));
  let n = 1;
  while (taken.has(`${RECIPE_PREFIX}${recipe.id}_${n}`) || triggers.some((t) => recipeGroup(t.id) === `${RECIPE_PREFIX}${recipe.id}_${n}`)) n++;
  const triggerId = `${RECIPE_PREFIX}${recipe.id}_${n}`;
  const base = { r, ctx, rng, triggerId, sub: (suffix: string) => `${triggerId}_${suffix}`, values: checked };

  let spot: Spot | null;
  if (recipe.noSpot) spot = { floor: r.analysis.floors[r.analysis.spawnFloors[0]!]!, x: spawn.x, surfaceY: spawn.y };
  else if (at) {
    spot = nearestReachableSpot(r.analysis, at, PICK_RANGE);
    if (!spot) throw new Error("The picked point isn't near a floor a player can reach");
  } else {
    spot = recipe.autoSpot ? recipe.autoSpot(base) : routeSpot(ctx);
    if (!spot) throw new Error(`No room for ${recipe.label.toLowerCase()} on this map; pick a point on the preview`);
  }
  recipe.build({ ...base, spot });
  return finish(r);
}

/**
 * A BuildContext that adds straight into `r` (a copy the caller owns): its objects, placements,
 * triggers and spawn points. The rng stream is named, so the same edit on the same op rolls the same.
 */
export function buildContextFor(r: GenerateResult, stream: string): BuildContext {
  const map = r.envelope.data.map;
  map.triggers ??= [];
  const rng = editContext(r).rng.fork(stream);
  const spawn = r.envelope.data.player.position;
  return {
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
    triggers: map.triggers as Trigger[],
    spawnPoints: r.spawnPoints,
  };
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
