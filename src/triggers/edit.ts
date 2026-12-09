// Hand edits to an op's triggers (the app's Triggers section). Like src/edit.ts, every edit
// returns a new GenerateResult and leaves the old one alone, so the app can undo.

import { cloneResult, dropTrigger, finish, pruneSpawnPoints, triggers } from "../edit";
import type { GenerateResult } from "../generate";
import type { Trigger } from "../ops/triggers";
import { EVENT_LIST, OPERATORS, findAction, findEvent, head } from "./catalog";
import { type RawField, parseConditionValue, parseField } from "./fields";
import { STEP_PREFIX, relinkSteps, stepsOf, unlinkStep } from "./steps";
import { recipeGroup, triggerOrigin } from "./view";

/** Fields that link an object to a trigger (FORMAT.md §3.5). */
const LINK_KEYS = ["interactTriggerId", "playerCollideTriggerId", "killedTriggerId", "tickTriggerId"] as const;

/**
 * Take a trigger out, with what only it used: its sensor zones, the links to it, the actions in
 * other triggers that run, enable or disable it, and the spawn points only it spawned at.
 */
export function removeTrigger(result: GenerateResult, id: string): GenerateResult {
  let r = cloneResult(result);
  if (!triggers(r).some((t) => t.id === id)) throw new Error(`No trigger "${id}"`);
  // A recipe's triggers (a kill counter's start, count and goal) go together.
  const group = recipeGroup(id);
  const ids = group ? triggers(r).filter((t) => recipeGroup(t.id) === group).map((t) => t.id) : [id];
  // An objective step leaves the chain joined up around it.
  if (group?.startsWith(STEP_PREFIX)) unlinkStep(triggers(r), group);
  for (const x of ids) r = dropOne(r, x);
  // And the objects it placed (a shoot-to-trigger barrel).
  if (group) {
    const owned = new Set(r.placements.filter((p) => p.owner === group).map((p) => p.id));
    r.envelope.data.map.objects = r.envelope.data.map.objects.filter((o) => !owned.has(o.id));
  }
  // Objects a removed trigger owned (a recipe's switch box) leave the placements too.
  const left = new Set(r.envelope.data.map.objects.map((o) => o.id));
  r.placements = r.placements.filter((p) => left.has(p.id));
  pruneSpawnPoints(r);
  return finish(r);
}

/** Take one trigger out of `r` (in place), with its zones, links, and the actions that run it. */
function dropOne(r: GenerateResult, id: string): GenerateResult {
  // A recipe made its linked objects (switch boxes, zones) for itself: they go with it. The
  // generator's (hostages, bomb targets) stay, just unlinked.
  if (triggerOrigin(id) === "recipe") {
    const map = r.envelope.data.map;
    map.objects = map.objects.filter((o) => !LINK_KEYS.some((k) => o[k] === id));
  }
  dropTrigger(r, id);
  for (const t of triggers(r)) {
    t.actions = t.actions.filter((a) => {
      const key = findAction(a.gameEvent)?.key;
      return !((key === "runTrigger" || key === "enableTrigger") && a.gameEvent.id === id);
    });
  }
  return r;
}

/** Move an objective step one place earlier (-1) or later (+1) in the mission's chain. */
export function moveStep(result: GenerateResult, stepId: string, by: -1 | 1): GenerateResult {
  const r = cloneResult(result);
  const order = stepsOf(triggers(r)).map((s) => s.id);
  const i = order.indexOf(stepId);
  if (i < 0) throw new Error(`No objective step "${stepId}"`);
  const j = i + by;
  if (j < 0 || j >= order.length) throw new Error(by < 0 ? "It's already the first objective" : "It's already the last objective");
  [order[i], order[j]] = [order[j]!, order[i]!];
  relinkSteps(triggers(r), order);
  return finish(r);
}

/** Hand-made triggers are named custom_1, custom_2, ... (not "trigger_" or "recipe_"). */
export function customTriggerId(result: GenerateResult): string {
  const taken = new Set(triggers(result).map((t) => t.id));
  let n = 1;
  while (taken.has(`custom_${n}`)) n++;
  return `custom_${n}`;
}

/**
 * A new trigger with no actions yet (named by customTriggerId), run once, on this event (match
 * start unless told) with these event fields.
 */
export function addTrigger(result: GenerateResult, eventKey = "matchStart", fields: Record<string, RawField> = {}): GenerateResult {
  const r = cloneResult(result);
  const t: Trigger = { id: customTriggerId(r), bDisabled: false, numExecutions: 1, event: head(usableEvent(eventKey)), actions: [], conditions: [] };
  const map = r.envelope.data.map;
  map.triggers = [...(map.triggers ?? []), t];
  return editTrigger(r, t.id, { fields }, false);
}

export interface ConditionInput {
  /** What to test, usually an {expression}: "{vars.kills}", "{teams.1.length}". */
  target: string;
  operator: string;
  /** Typed as text: 0, true and "5" are read as JSON, anything else stays text. */
  value: string;
}

export interface TriggerPatch {
  /** A new event, by its catalogue key. Fields of the same name and kind are kept. */
  event?: string;
  /** Event fields to set; an optional one left empty is taken out. */
  fields?: Record<string, RawField>;
  /** Run only the first time (numExecutions 1), or every time. */
  once?: boolean;
  disabled?: boolean;
  /** The whole list of conditions (all must hold). */
  conditions?: ConditionInput[];
}

/** Change a trigger's event, its fields, its conditions, how often it runs, or switch it off. */
export function editTrigger(result: GenerateResult, id: string, patch: TriggerPatch, copy = true): GenerateResult {
  const r = copy ? cloneResult(result) : result;
  const t = triggers(r).find((x) => x.id === id);
  if (!t) throw new Error(`No trigger "${id}"`);
  if (patch.event !== undefined) {
    const spec = usableEvent(patch.event);
    // Kept: a field of the same name and kind (an object id stays; a variable name isn't an object).
    const old = findEvent(t.event)?.fields ?? [];
    const same = spec.fields.filter((f) => t.event[f.key] !== undefined && old.some((o) => o.key === f.key && o.kind === f.kind));
    const kept = Object.fromEntries(same.map((f) => [f.key, t.event[f.key]]));
    t.event = { ...head(spec), ...kept };
  }
  if (patch.fields) {
    const spec = findEvent(t.event);
    if (!spec) throw new Error(`Trigger ${id} has an unknown event: pick one first`);
    for (const [key, raw] of Object.entries(patch.fields)) {
      const field = spec.fields.find((f) => f.key === key);
      if (!field) throw new Error(`"${spec.label}" has no field "${key}"`);
      const value = parseField(field, raw);
      if (value === undefined) delete t.event[key];
      else t.event[key] = value;
    }
  }
  if (patch.once !== undefined) {
    if (patch.once) t.numExecutions = 1;
    else delete t.numExecutions;
  }
  if (patch.disabled !== undefined) t.bDisabled = patch.disabled;
  if (patch.conditions) t.conditions = patch.conditions.map(parseCondition);
  requireFields(t);
  return finish(r);
}

/** An event the editor may set: known, and not ❓ (the validator rejects those). */
function usableEvent(key: string) {
  const spec = EVENT_LIST.find((e) => e.key === key);
  if (!spec) throw new Error(`No event "${key}"`);
  if (spec.confidence === "unknown") throw new Error(`"${spec.label}" isn't proven to exist, so it can't be used yet`);
  return spec;
}

function parseCondition(c: ConditionInput, i: number): Trigger["conditions"][number] {
  const target = c.target.trim();
  if (!target) throw new Error(`Condition ${i + 1} needs something to test`);
  const op = OPERATORS.find((o) => o.op === c.operator);
  if (!op) throw new Error(`Condition ${i + 1}: no operator "${c.operator}"`);
  if (op.confidence === "unknown") throw new Error(`Condition ${i + 1}: "${c.operator}" isn't proven to work in game`);
  return { target, operator: op.op, value: parseConditionValue(c.value) };
}

/** Every field the trigger's event needs is set. */
function requireFields(t: Trigger): void {
  const spec = findEvent(t.event);
  const missing = (spec?.fields ?? []).filter((f) => !f.optional && f.kind !== "bool" && t.event[f.key] === undefined);
  if (missing.length) throw new Error(`"${spec!.label}" needs ${missing.map((f) => f.label).join(", ")}`);
}
