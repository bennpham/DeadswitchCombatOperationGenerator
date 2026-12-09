// Trigger checks that need the catalogue: every enum is known (❓ ones are errors, 🟡 ones
// warnings), and every link resolves (trigger, object, objective and variable ids). Pure; the
// validator (src/validate.ts) reports the errors, the app shows the warnings.

import type { DscMap, MapObject } from "../core/types";
import type { Trigger } from "../ops/triggers";
import { CONFIDENCE_MARK, type EnumSpec, LINKS, OPERATORS, findAction, findEvent } from "./catalog";

export interface TriggerProblems {
  errors: string[];
  warnings: string[];
}

/** Trigger ids the game has built in (battlezone's fort zones and the like). */
export const isBuiltInTrigger = (id: string) => id.startsWith("universal_");

/** A value worked out at run time ("{event.id}", "{vars.target}"), so it can't be checked here. */
const isExpression = (v: unknown) => typeof v === "string" && v.includes("{");

export function checkTriggers(map: DscMap): TriggerProblems {
  const errors: string[] = [];
  const warnings: string[] = [];
  const triggers = (map.triggers ?? []) as Trigger[];
  const triggerIds = new Set(triggers.map((t) => t.id));

  // Objects that exist at some point: on the map, or spawned by an action with an id.
  const objectIds = new Set(map.objects.map((o) => o.id));
  for (const t of triggers) {
    for (const a of t.actions ?? []) {
      if (findAction(a.gameEvent)?.key === "createObject" && typeof a.gameEvent.id === "string") objectIds.add(a.gameEvent.id);
    }
  }
  const objectives = new Set<string>();
  const varsSet = new Set<string>();
  for (const t of triggers) {
    for (const a of t.actions ?? []) {
      const key = findAction(a.gameEvent)?.key;
      if (key === "addObjective" && typeof a.gameEvent.id === "string") objectives.add(a.gameEvent.id);
      if (key === "setVar" && typeof a.gameEvent.id === "string") varsSet.add(a.gameEvent.id);
    }
  }

  const sure = (what: string, spec: EnumSpec | undefined, head: { eventId: unknown; type?: unknown }) => {
    const name = typeof head.type === "number" ? `${String(head.eventId)}/${head.type}` : String(head.eventId);
    if (!spec) errors.push(`${what} uses ${name}, which is not a known enum (❓)`);
    else if (spec.confidence === "unknown") errors.push(`${what} uses ${name} "${spec.label}", which is unverified (❓)`);
    else if (spec.confidence === "inferred") warnings.push(`${what} uses ${name} "${spec.label}", which is inferred, not yet proven in game (${CONFIDENCE_MARK.inferred})`);
  };
  const linksIn = (what: string, spec: EnumSpec | undefined, fields: Record<string, unknown>) => {
    for (const field of spec?.fields ?? []) {
      const v = fields[field.key];
      if (v === undefined || v === null || isExpression(v)) continue;
      if (field.kind === "triggerId" && (typeof v !== "string" || (!triggerIds.has(v) && !isBuiltInTrigger(v)))) {
        errors.push(`${what} -> missing trigger "${String(v)}"`);
      }
      if (field.kind === "objectId" && (typeof v !== "string" || !objectIds.has(v))) errors.push(`${what} -> missing object "${String(v)}"`);
      if (field.kind === "objectiveId" && spec?.key !== "addObjective" && (typeof v !== "string" || !objectives.has(v))) {
        errors.push(`${what} -> objective "${String(v)}" that no trigger adds`);
      }
    }
  };

  // Triggers some action 41 runs.
  const runBy = new Set(triggers.flatMap((t) => (t.actions ?? []).filter((a) => findAction(a.gameEvent)?.key === "runTrigger").map((a) => String(a.gameEvent.id))));

  for (const t of triggers) {
    const ev = findEvent(t.event);
    sure(`trigger ${t.id}: event`, ev, t.event);
    linksIn(`trigger ${t.id}: event`, ev, t.event);
    if ((t.conditions ?? []).length > 0) {
      // Run trigger (41) skips conditions (seen in game); a zone link checks them; a use link is untested.
      if (runBy.has(t.id)) warnings.push(`trigger ${t.id}: Run trigger (41) runs it without checking its conditions (seen in game). Gate it with a tick trigger instead`);
      else if (map.objects.some((o) => o.interactTriggerId === t.id)) warnings.push(`trigger ${t.id}: whether using an object checks its conditions is untested; a tick trigger checks them for sure`);
    }
    for (const c of t.conditions ?? []) {
      const op = OPERATORS.find((o) => o.op === c.operator);
      if (!op || op.confidence === "unknown") errors.push(`trigger ${t.id}: condition operator "${c.operator}" is unverified (❓)`);
    }
    (t.actions ?? []).forEach((a, i) => {
      const what = `trigger ${t.id}: action ${i + 1}`;
      if (typeof a.delay !== "number" || !(a.delay >= 0)) errors.push(`${what}: delay must be a number of ms, 0 or more`);
      const spec = findAction(a.gameEvent);
      sure(what, spec, a.gameEvent);
      linksIn(what, spec, a.gameEvent);
    });
  }

  // Object links that aren't proven (a tick link set from the start).
  for (const o of map.objects) {
    for (const l of LINKS) {
      if (l.confidence === "inferred" && typeof o[l.key] === "string") {
        warnings.push(`object ${o.id}: "${l.label}" link to ${String(o[l.key])} is inferred, not yet proven in game (${CONFIDENCE_MARK.inferred})`);
      }
    }
  }

  // Every variable read is set somewhere (by action 45).
  for (const name of varsRead([...triggers, ...map.objects])) {
    if (!varsSet.has(name)) errors.push(`{vars.${name}} is read, but no trigger sets it`);
  }
  return { errors, warnings };
}

/** Names read through {vars.NAME} anywhere in these values. */
export function varsRead(values: readonly (Trigger | MapObject | unknown)[]): Set<string> {
  const names = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === "string") for (const m of v.matchAll(/vars\.([A-Za-z_]\w*)/g)) names.add(m[1]!);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  values.forEach(walk);
  return names;
}
