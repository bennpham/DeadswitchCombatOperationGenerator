// Every trigger of an op in plain words, for the app's Triggers section: when it fires, on what
// conditions, what it does, and what links to it. Pure.

import type { MapObject, Vec2 } from "../core/types";
import { type GenerateResult } from "../generate";
import { type Trigger, type TriggerAction } from "../ops/triggers";
import { type Confidence, type EnumSpec, LINKS, type LinkKey, findAction, findEvent } from "./catalog";
import { actionValues } from "./values";
import { conditionInput } from "./fields";

export type TriggerOrigin = "generated" | "recipe" | "custom";

export interface ActionView {
  index: number;
  label: string;
  detail: string;
  delay: number;
  confidence: Confidence;
  /** For the free-form editor: the action's catalogue key (none when unknown) and its field values. */
  key?: string;
  values: Record<string, unknown>;
}

export interface TriggerView {
  id: string;
  origin: TriggerOrigin;
  /** "When a player walks into zone 3fk2", "Match start". */
  when: string;
  conditions: string[];
  actions: ActionView[];
  once: boolean;
  disabled: boolean;
  /** The least proven enum it uses. */
  confidence: Confidence;
  /** Where to look on the map: its zone or watched object. */
  position?: Vec2;
  /** For the free-form editor: the event's catalogue key (none when unknown) and its fields. */
  eventKey?: string;
  eventValues: Record<string, unknown>;
  /** The conditions as their editor boxes show them. */
  conditionInputs: { target: string; operator: string; value: string }[];
  /** The trigger as the game's editor writes it. */
  json: string;
  /** The objects that run it (used, touched, destroyed, ticking). */
  links: { objectId: string; name: string; key: LinkKey; label: string; confidence: Confidence; position: Vec2 }[];
}

/** Ids a trigger field can point at, for the editor's pickers. */
export interface TriggerRefs {
  objects: { id: string; label: string }[];
  triggers: string[];
  vars: string[];
  objectives: string[];
}

/** Recipe triggers carry this prefix (src/triggers/recipes.ts); the generator's start with "trigger_". */
export const RECIPE_PREFIX = "recipe_";

/**
 * The main trigger id of the recipe a trigger belongs to ("recipe_kill_counter_1" for
 * "recipe_kill_counter_1_start"), or undefined when it isn't a recipe's. A recipe's triggers go together.
 */
export function recipeGroup(id: string): string | undefined {
  return /^(recipe_.+?_\d+)(?:_|$)/.exec(id)?.[1];
}

export function triggerOrigin(id: string): TriggerOrigin {
  if (id.startsWith("trigger_")) return "generated";
  if (id.startsWith(RECIPE_PREFIX)) return "recipe";
  return "custom";
}


export function triggerViews(result: GenerateResult): TriggerView[] {
  const map = result.envelope.data.map;
  const triggers = (map.triggers ?? []) as Trigger[];
  return triggers.map((t) => {
    const ev = findEvent(t.event);
    const actions = (t.actions ?? []).map((a, index) => actionView(a, index));
    const ranks: Confidence[] = [ev?.confidence ?? "unknown", ...actions.map((a) => a.confidence)];
    let when: string;
    let position: Vec2 | undefined;
    if (ev?.key === "manual") {
      const linked = map.objects.flatMap((o) => LINKS.filter((l) => o[l.key] === t.id).map(({ verb }) => ({ o, verb })));
      const runBy = triggers.filter((x) => (x.actions ?? []).some((a) => findAction(a.gameEvent)?.key === "runTrigger" && a.gameEvent.id === t.id));
      const parts = [
        ...linked.map(({ o, verb }) => `${verb} ${objectName(o)}`),
        ...runBy.map((x) => `trigger ${x.id} runs it`),
      ];
      when = parts.length ? `When ${parts.join(", or ")}` : "Never (nothing links to it)";
      position = linked[0]?.o.position;
    } else {
      when = ev ? `${ev.label}${fieldText(ev, t.event)}` : `Unknown event ${String(t.event.eventId)}`;
      const watched = typeof t.event.id === "string" ? map.objects.find((o) => o.id === t.event.id) : undefined;
      position = watched?.position;
    }
    return {
      id: t.id,
      origin: triggerOrigin(t.id),
      when,
      conditions: (t.conditions ?? []).map((c) => `${c.target} ${c.operator} ${JSON.stringify(c.value)}`),
      actions,
      once: t.numExecutions === 1,
      disabled: t.bDisabled === true,
      confidence: ranks.includes("unknown") ? "unknown" : ranks.includes("inferred") ? "inferred" : "verified",
      ...(position ? { position: { x: position.x, y: position.y } } : {}),
      ...(ev ? { eventKey: ev.key } : {}),
      eventValues: Object.fromEntries(Object.entries(t.event).filter(([k]) => k !== "eventId" && k !== "type")),
      conditionInputs: (t.conditions ?? []).map((c) => ({ target: c.target, operator: c.operator, value: conditionInput(c.value) })),
      json: JSON.stringify(t, null, 2),
      links: map.objects.flatMap((o) =>
        LINKS.filter((l) => o[l.key] === t.id).map((l) => ({
          objectId: o.id,
          name: objectName(o),
          key: l.key,
          label: l.label,
          confidence: l.confidence,
          position: { x: o.position.x, y: o.position.y },
        })),
      ),
    };
  });
}

export function triggerRefs(result: GenerateResult): TriggerRefs {
  const map = result.envelope.data.map;
  const triggers = (map.triggers ?? []) as Trigger[];
  const vars = new Set<string>();
  const objectives = new Set<string>();
  const spawned: { id: string; label: string }[] = [];
  for (const t of triggers) {
    for (const a of t.actions ?? []) {
      const key = findAction(a.gameEvent)?.key;
      const id = a.gameEvent.id;
      if (typeof id !== "string") continue;
      if (key === "setVar") vars.add(id);
      if (key === "addObjective") objectives.add(id);
      if (key === "createObject") spawned.push({ id, label: `${id} (spawned by ${t.id})` });
    }
  }
  return {
    objects: [...map.objects.map((o) => ({ id: o.id, label: objectName(o) })), ...spawned],
    triggers: triggers.map((t) => t.id),
    vars: [...vars].sort(),
    objectives: [...objectives].sort(),
  };
}

function actionView(a: TriggerAction, index: number): ActionView {
  const spec = findAction(a.gameEvent);
  const g = a.gameEvent;
  let detail: string;
  if (spec?.key === "createObject") {
    const what = [g.name, g.zombieType, g.animalType, g.vehicleType, g.frame].find((v) => typeof v === "string");
    const team = g.team === 1 ? "enemy " : g.team === 0 ? "friendly " : "";
    detail = `${team}${String(g.type)}${what ? ` (${String(what)})` : ""}`;
  } else if (spec?.key === "setVar") detail = `${String(g.id)} = ${String(g.value)}`;
  else if (spec?.key === "message") detail = `"${String(g.message)}"`;
  else detail = spec ? fieldText(spec, g).replace(/^: /, "") : JSON.stringify(g);
  return {
    index,
    label: spec?.label ?? `Unknown action ${String(g.eventId)}`,
    detail,
    delay: a.delay,
    confidence: spec?.confidence ?? "unknown",
    ...(spec ? { key: spec.key } : {}),
    values: spec ? actionValues(spec, g) : Object.fromEntries(Object.entries(g).filter(([k]) => k !== "eventId")),
  };
}

/** ": Team 1, Object 4fk2" from the fields an event or action sets. */
function fieldText(spec: EnumSpec, values: Record<string, unknown>): string {
  const parts = spec.fields
    .filter((f) => values[f.key] !== undefined && f.kind !== "object")
    .map((f) => `${f.label} ${typeof values[f.key] === "object" ? JSON.stringify(values[f.key]) : String(values[f.key])}`);
  return parts.length ? `: ${parts.join(", ")}` : "";
}

export function objectName(o: MapObject): string {
  if (o.isSensor === true && o.type === "shape") return `zone ${o.id}`;
  if (o.bHostage === true) return `hostage ${o.id}`;
  if (o.type === "crate") return `${String(o.crateType ?? "")} crate ${o.id}`.trim();
  if (typeof o.frame === "string") return `${o.frame.replace(/_/g, " ")} ${o.id}`;
  return `${o.type} ${o.id}`;
}
