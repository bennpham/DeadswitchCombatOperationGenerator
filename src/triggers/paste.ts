// Triggers as JSON: pasted in from another op or map (the editor's export, a whole op file, or just
// its triggers), or one trigger's JSON edited by hand. Pure. Pasted triggers are checked for shape
// here; the validator then checks their enums and links like any other edit, so a paste that
// uses ❓ enums or points at objects this map lacks is refused with the reasons.

import { cloneResult, finish, triggers } from "../edit";
import type { GenerateResult } from "../generate";
import type { Trigger, TriggerAction } from "../ops/triggers";
import { findAction } from "./catalog";
import { snapSpawn } from "./edit";

/** Ids that say where a trigger came from (src/triggers/view.ts): a pasted one can't claim them. */
const RESERVED = ["trigger_", "recipe_"];

/**
 * Add the triggers in `text`: one trigger, a list of them, a map ({triggers: [...]}), or a whole op
 * file. Ids that clash with the op's, or that start like the generator's or a recipe's, are
 * renamed (pasted_<id>, then <id>_2 ...), and the pasted triggers' links to each other follow.
 * Returns the new op and the ids as added.
 */
export function pasteTriggers(result: GenerateResult, text: string): { result: GenerateResult; ids: string[] } {
  const pasted = triggersIn(parse(text));
  if (pasted.length === 0) throw new Error("No triggers in what was pasted");
  const r = cloneResult(result);
  const taken = new Set(triggers(r).map((t) => t.id));
  const renamed = new Map<string, string>();
  for (const t of pasted) {
    let id = RESERVED.some((p) => t.id.startsWith(p)) ? `pasted_${t.id}` : t.id;
    if (taken.has(id) || renamed.has(t.id)) {
      let n = 2;
      while (taken.has(`${id}_${n}`)) n++;
      id = `${id}_${n}`;
    }
    taken.add(id);
    renamed.set(t.id, id);
  }
  for (const t of pasted) {
    t.id = renamed.get(t.id)!;
    for (const a of t.actions) relink(a, renamed);
    for (const a of t.actions) if (findAction(a.gameEvent)?.key === "createObject") snapSpawn(r, a);
  }
  const map = r.envelope.data.map;
  map.triggers = [...(map.triggers ?? []), ...pasted];
  return { result: finish(r), ids: pasted.map((t) => t.id) };
}

/** Put this JSON in place of trigger `id` (which keeps its id, and its place in the list). */
export function replaceTrigger(result: GenerateResult, id: string, text: string): GenerateResult {
  const r = cloneResult(result);
  const list = triggers(r);
  const i = list.findIndex((t) => t.id === id);
  if (i < 0) throw new Error(`No trigger "${id}"`);
  const value = parse(text);
  if (Array.isArray(value) || typeof value !== "object" || value === null) throw new Error("That isn't one trigger: it should be a JSON object");
  const t = asTrigger({ ...(value as object), id }, 0);
  for (const a of t.actions) if (findAction(a.gameEvent)?.key === "createObject") snapSpawn(r, a);
  list[i] = t;
  return finish(r);
}

/** A trigger as JSON, as the game's editor writes it. */
export function triggerJson(result: GenerateResult, id: string): string {
  const t = triggers(result).find((x) => x.id === id);
  if (!t) throw new Error(`No trigger "${id}"`);
  return JSON.stringify(t, null, 2);
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`That isn't valid JSON (${(err as Error).message})`);
  }
}

/** The triggers in a pasted value: an op file, a map, a list, or one trigger. */
function triggersIn(value: unknown): Trigger[] {
  const v = value as Record<string, unknown> | null;
  let list: unknown;
  if (Array.isArray(value)) list = value;
  else if (v && typeof v === "object") {
    const data = v.data as Record<string, unknown> | undefined;
    const map = (data?.map ?? v.map ?? v) as Record<string, unknown>;
    list = Array.isArray(map.triggers) ? map.triggers : "event" in v ? [v] : undefined;
  }
  if (!Array.isArray(list)) throw new Error("No triggers found: paste a trigger, a list of them, or a map or op file");
  return list.map((x, i) => asTrigger(x, i));
}

/** Check one trigger's shape and fill in what the editor always writes. */
function asTrigger(x: unknown, i: number): Trigger {
  const where = `Trigger ${i + 1}`;
  if (!x || typeof x !== "object" || Array.isArray(x)) throw new Error(`${where} isn't an object`);
  const t = structuredClone(x) as Record<string, unknown>;
  if (typeof t.id !== "string" || !t.id.trim()) throw new Error(`${where} has no id`);
  const name = `Trigger "${t.id}"`;
  const event = t.event as Record<string, unknown> | undefined;
  if (!event || typeof event !== "object" || !(event.eventId === null || typeof event.eventId === "number")) {
    throw new Error(`${name} needs an event with an eventId (a number, or null for a linked trigger)`);
  }
  const actions = t.actions ?? [];
  if (!Array.isArray(actions)) throw new Error(`${name}: actions should be a list`);
  actions.forEach((a: unknown, j) => {
    const g = (a as TriggerAction | null)?.gameEvent;
    if (!g || typeof g !== "object" || typeof g.eventId !== "number") throw new Error(`${name}: action ${j + 1} needs a gameEvent with an eventId`);
    if (typeof (a as TriggerAction).delay !== "number") (a as TriggerAction).delay = 0;
  });
  const conditions = t.conditions ?? [];
  if (!Array.isArray(conditions)) throw new Error(`${name}: conditions should be a list`);
  conditions.forEach((c: unknown, j) => {
    const cc = c as Record<string, unknown> | null;
    if (!cc || typeof cc.target !== "string" || typeof cc.operator !== "string") throw new Error(`${name}: condition ${j + 1} needs a target and an operator`);
  });
  if (t.numExecutions !== undefined && typeof t.numExecutions !== "number") throw new Error(`${name}: numExecutions should be a number`);
  return { ...t, id: t.id, bDisabled: t.bDisabled === true, event: event as Trigger["event"], actions: actions as TriggerAction[], conditions: conditions as Trigger["conditions"] };
}

/** Point a pasted action's trigger links at the renamed triggers. */
function relink(a: TriggerAction, renamed: ReadonlyMap<string, string>): void {
  const spec = findAction(a.gameEvent);
  for (const f of spec?.fields ?? []) {
    const v = a.gameEvent[f.key];
    if (f.kind === "triggerId" && typeof v === "string" && renamed.has(v)) a.gameEvent[f.key] = renamed.get(v);
  }
}
