// Links from map objects to triggers (FORMAT.md §3.5): a player uses the object, touches it, it is
// destroyed, or it ticks, and the linked trigger runs. Pure edits, like src/triggers/edit.ts.

import type { MapObject, Vec2 } from "../core/types";
import { cloneResult, finish, triggers } from "../edit";
import type { GenerateResult } from "../generate";
import { LINKS, type LinkKey, type LinkSpec, findEvent } from "./catalog";
import { objectName } from "./view";

/** What a usable object shows when it's made usable by a link (the stock interact objectives' fields). */
const INTERACT_DEFAULTS = { bInteractable: true, interactText: "Use", interactTime: 1 };
const INTERACT_FIELDS = ["bInteractable", "interactText", "interactTime", "uses", "indicator"] as const;

/** How far from a picked point an object can be and still be "the one there" (px). */
export const OBJECT_PICK_RANGE = 250;

/**
 * Link an object to a trigger: when the object is used, touched, destroyed (or every tick), the
 * trigger runs. The trigger must only run when linked (event "Only when linked"), so it doesn't
 * also fire on its own. An object that isn't usable yet is made usable ("Use", 1 s).
 */
export function linkObject(result: GenerateResult, objectId: string, key: LinkKey, triggerId: string): GenerateResult {
  const r = cloneResult(result);
  const o = objectIn(r, objectId);
  const link = linkSpec(key);
  const t = triggers(r).find((x) => x.id === triggerId);
  if (!t) throw new Error(`No trigger "${triggerId}"`);
  if (findEvent(t.event)?.key !== "manual") {
    throw new Error(`${triggerId} runs on its own event; set its When to "Only when linked" first, so it runs only when the object does it`);
  }
  const current = o[key];
  if (current === triggerId) throw new Error(`${objectName(o)} already runs ${triggerId} when ${link.label.toLowerCase()}`);
  if (typeof current === "string" && triggers(r).some((x) => x.id === current)) {
    throw new Error(`${objectName(o)} already runs ${current} for that; unlink it from ${current} first`);
  }
  if (key === "killedTriggerId" && o.bGodMode === true) throw new Error(`${objectName(o)} can't be destroyed (it's indestructible)`);
  if (key === "interactTriggerId" && o.bHostage !== true) {
    for (const [k, v] of Object.entries(INTERACT_DEFAULTS)) if (o[k] === undefined) o[k] = v;
  }
  o[key] = triggerId;
  return finish(r);
}

/** Take a link off an object. A usable object made usable for it stops being usable. */
export function unlinkObject(result: GenerateResult, objectId: string, key: LinkKey): GenerateResult {
  const r = cloneResult(result);
  const o = objectIn(r, objectId);
  linkSpec(key);
  if (o[key] === undefined) throw new Error(`${objectName(o)} has no such link`);
  delete o[key];
  if (key === "interactTriggerId" && o.bHostage !== true && o.type !== "character") for (const k of INTERACT_FIELDS) delete o[k];
  return finish(r);
}

/** The map object nearest a point (within OBJECT_PICK_RANGE), for "the one I clicked". */
export function nearestObject(result: GenerateResult, p: Vec2, range = OBJECT_PICK_RANGE): MapObject | undefined {
  let best: MapObject | undefined;
  let bestD = range;
  for (const o of result.envelope.data.map.objects) {
    if (!o.position || o.type === "light") continue;
    const d = Math.hypot(o.position.x - p.x, o.position.y - p.y);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

function objectIn(r: GenerateResult, id: string): MapObject {
  const o = r.envelope.data.map.objects.find((x) => x.id === id);
  if (!o) throw new Error(`No object "${id}" on the map`);
  return o;
}

function linkSpec(key: string): LinkSpec {
  const spec = LINKS.find((l) => l.key === key);
  if (!spec) throw new Error(`No link "${key}"`);
  return spec;
}
