// Hand edits to an op's triggers (the app's Triggers section). Like src/edit.ts, every edit
// returns a new GenerateResult and leaves the old one alone, so the app can undo.

import { cloneResult, dropTrigger, finish, pruneSpawnPoints, triggers } from "../edit";
import type { GenerateResult } from "../generate";
import { FLOOR_OFFSET } from "../catalog/offsets";
import type { Vec2 } from "../core/types";
import { nearestReachableSpot } from "../map/pick";
import type { Trigger, TriggerAction } from "../ops/triggers";
import { ACTION_LIST, type EnumSpec, EVENT_LIST, LINK_KEYS, OPERATORS, findAction, findEvent, head } from "./catalog";
import { type RawField, parseConditionValue, parseField } from "./fields";
import { actionValues } from "./values";
import { syncSpent } from "./links";
import { STEP_PREFIX, relinkSteps, stepsOf, unlinkStep } from "./steps";
import { recipeGroup, triggerOrigin } from "./view";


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
  // And the objects placed for it (a shoot-to-trigger barrel, a button placed and linked by hand).
  const owners = new Set([...ids, ...(group ? [group] : [])]);
  const owned = new Set(r.placements.filter((p) => p.owner !== undefined && owners.has(p.owner)).map((p) => p.id));
  r.envelope.data.map.objects = r.envelope.data.map.objects.filter((o) => !owned.has(o.id));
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
  /** What to test, usually an {expression}: "{vars.kills}", "{teams.1.length || 0}". */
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
    // Its buttons follow: used up after one use, or usable every time.
    for (const o of r.envelope.data.map.objects) if (o.interactTriggerId === id) syncSpent(o, t);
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

// --- Actions ---------------------------------------------------------------------

/** Spawns snap to a reachable floor this close to the position typed (like a picked recipe point). */
const SPAWN_SNAP = 600;

export interface ActionPatch {
  /** A new action, by its catalogue key. Fields of the same name and kind are kept. */
  action?: string;
  /** Fields to set; an optional one left empty is taken out. */
  fields?: Record<string, RawField>;
  /** Wait this long after the trigger fires (ms). */
  delay?: number;
}

/** Add an action at the end of a trigger's list (or at `index`). */
export function addAction(result: GenerateResult, triggerId: string, actionKey: string, fields: Record<string, RawField> = {}, delay = 0, index?: number): GenerateResult {
  const r = cloneResult(result);
  const t = triggerIn(r, triggerId);
  const a: TriggerAction = { delay: 0, gameEvent: head(usableAction(actionKey)) as TriggerAction["gameEvent"] };
  const at = index ?? t.actions.length;
  if (at < 0 || at > t.actions.length) throw new Error(`Trigger ${triggerId} has no place ${at + 1}`);
  t.actions.splice(at, 0, a);
  setAction(r, t, at, { fields, delay });
  return finish(r);
}

/** Change one action: its kind, its fields, or its delay. */
export function editAction(result: GenerateResult, triggerId: string, index: number, patch: ActionPatch): GenerateResult {
  const r = cloneResult(result);
  const t = triggerIn(r, triggerId);
  setAction(r, t, index, patch);
  return finish(r);
}

export function removeAction(result: GenerateResult, triggerId: string, index: number): GenerateResult {
  const r = cloneResult(result);
  const t = triggerIn(r, triggerId);
  actionAt(t, index);
  t.actions.splice(index, 1);
  pruneSpawnPoints(r);
  return finish(r);
}

/** Move an action one place earlier (-1) or later (+1). Delays still count from when the trigger fires. */
export function moveAction(result: GenerateResult, triggerId: string, index: number, by: -1 | 1): GenerateResult {
  const r = cloneResult(result);
  const t = triggerIn(r, triggerId);
  actionAt(t, index);
  const j = index + by;
  if (j < 0 || j >= t.actions.length) throw new Error(by < 0 ? "It's already the first action" : "It's already the last action");
  [t.actions[index], t.actions[j]] = [t.actions[j]!, t.actions[index]!];
  return finish(r);
}

function setAction(r: GenerateResult, t: Trigger, index: number, patch: ActionPatch): void {
  const a = actionAt(t, index);
  const what = `Action ${index + 1}`;
  if (patch.action !== undefined) {
    const spec = usableAction(patch.action);
    const oldSpec = findAction(a.gameEvent);
    const old = oldSpec ? actionValues(oldSpec, a.gameEvent) : {};
    const kept = spec.fields.filter((f) => old[f.key] !== undefined && oldSpec!.fields.some((o) => o.key === f.key && o.kind === f.kind));
    a.gameEvent = head(spec) as TriggerAction["gameEvent"];
    for (const f of kept) writeField(a, f, old[f.key]);
  }
  if (patch.delay !== undefined) {
    if (!Number.isFinite(patch.delay) || patch.delay < 0) throw new Error(`${what}: the delay is 0 or more`);
    a.delay = Math.round(patch.delay);
  }
  const spec = findAction(a.gameEvent);
  if (patch.fields && Object.keys(patch.fields).length) {
    if (!spec) throw new Error(`${what} is unknown: pick what it does first`);
    for (const [key, raw] of Object.entries(patch.fields)) {
      const field = spec.fields.find((f) => f.key === key);
      if (!field) throw new Error(`"${spec.label}" has no field "${key}"`);
      writeField(a, field, parseField(field, raw));
    }
  }
  if (spec) {
    const missing = spec.fields.filter((f) => !f.optional && f.kind !== "bool" && f.kind !== "object" && actionValues(spec, a.gameEvent)[f.key] === undefined);
    if (missing.length) throw new Error(`"${spec.label}" needs ${missing.map((f) => f.label).join(", ")}`);
  }
  if (spec?.key === "createObject") snapSpawn(r, a);
  pruneSpawnPoints(r);
}

/** Set one field on an action; a spawn's "object" replaces everything but its type and position. */
function writeField(a: TriggerAction, field: EnumSpec["fields"][number], value: unknown): void {
  const g = a.gameEvent as Record<string, unknown>;
  if (field.kind !== "object") {
    if (value === undefined) delete g[field.key];
    else g[field.key] = value;
    return;
  }
  if (value === undefined) value = {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`"${field.label}" is a JSON object: {"team":1, ...}`);
  for (const k of Object.keys(g)) if (k !== "eventId" && k !== "type" && k !== "position") delete g[k];
  for (const [k, v] of Object.entries(value)) if (k !== "eventId" && k !== "type" && k !== "position") g[k] = v;
}

/**
 * A spawn lands on a checked spawn point (the validator's rule): the reachable floor nearest the
 * position typed, at the height the editor gives that kind of object.
 */
export function snapSpawn(r: GenerateResult, a: TriggerAction): void {
  const g = a.gameEvent as Record<string, unknown> & { position?: Vec2 };
  const p = g.position;
  if (!p) return;
  if (r.spawnPoints.some((sp) => sp.x === p.x && sp.y === p.y)) return;
  const spot = nearestReachableSpot(r.analysis, p, SPAWN_SNAP);
  if (!spot) throw new Error(`No floor a player can reach within ${SPAWN_SNAP} px of (${p.x}, ${p.y})`);
  const offset = (FLOOR_OFFSET as Record<string, number>)[String(g.type)] ?? FLOOR_OFFSET.character;
  const point = { x: Math.round(spot.x), y: Math.round(spot.surfaceY - offset), floorIndex: spot.floor.index, offset, label: `spawn (${String(g.type)})` };
  g.position = { x: point.x, y: point.y };
  if (!r.spawnPoints.some((sp) => sp.x === point.x && sp.y === point.y)) r.spawnPoints.push(point);
}

/** An action the editor may add: known, and not ❓ (the validator rejects those). */
function usableAction(key: string): EnumSpec {
  const spec = ACTION_LIST.find((x) => x.key === key);
  if (!spec) throw new Error(`No action "${key}"`);
  if (spec.confidence === "unknown") throw new Error(`"${spec.label}" isn't proven to exist, so it can't be used yet`);
  return spec;
}

function triggerIn(r: GenerateResult, id: string): Trigger {
  const t = triggers(r).find((x) => x.id === id);
  if (!t) throw new Error(`No trigger "${id}"`);
  t.actions ??= [];
  return t;
}

function actionAt(t: Trigger, index: number): TriggerAction {
  const a = t.actions[index];
  if (!a) throw new Error(`Trigger ${t.id} has no action ${index + 1}`);
  return a;
}
