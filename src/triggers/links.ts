// Links from map objects to triggers (FORMAT.md §3.5): someone uses the object, touches it, it is
// destroyed, or it ticks, and the linked trigger runs. Pure edits, like src/triggers/edit.ts.

import { FLOOR_OFFSET } from "../catalog/offsets";
import type { MapObject, Vec2 } from "../core/types";
import { nearestReachableSpot } from "../map/pick";
import type { Spot } from "../map/placement";
import { addAt } from "../ops/context";
import { addFloorZone } from "../ops/waves";
import { cloneResult, finish, triggers } from "../edit";
import type { GenerateResult } from "../generate";
import { Act, type Trigger, type TriggerAction } from "../ops/triggers";
import { LINKS, type LinkKey, type LinkSpec, findAction, findEvent } from "./catalog";
import { PICK_RANGE, buildContextFor, routeSpot } from "./recipes";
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
  link(r, objectId, key, triggerId);
  return finish(r);
}

/** linkObject, in place. */
function link(r: GenerateResult, objectId: string, key: LinkKey, triggerId: string): void {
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
  if (key === "interactTriggerId") syncSpent(o, t);
}

/**
 * A usable object linked to a trigger that runs once is switched off by that trigger's first
 * action (Set object properties: bInteractable false), so after it has done its job it no longer
 * offers to be used. Allies press buttons too (seen in game 2026-12-09), and `uses: 1` alone left
 * the box usable. The action shows in the trigger's list. A trigger that runs every time drops it.
 * Hostages keep their own pickup.
 */
export function syncSpent(o: MapObject, t: Trigger): void {
  if (o.bHostage === true || o.type === "character") return;
  const has = t.actions.some((a) => isSwitchOff(a, o.id));
  if (t.numExecutions === 1 && !has) t.actions.unshift(Act.switchOff(o.id));
  if (t.numExecutions !== 1 && has) t.actions = t.actions.filter((a) => !isSwitchOff(a, o.id));
}

/** The action that switches object `id` off (Act.switchOff). */
export function isSwitchOff(a: TriggerAction, id: string): boolean {
  const data = a.gameEvent.data as Record<string, unknown> | undefined;
  return findAction(a.gameEvent)?.key === "setProperties" && a.gameEvent.id === id && data?.bInteractable === false && Object.keys(data).length === 1;
}

export type PlaceKind = "button" | "barrel" | "zone";

export const PLACE_KINDS: readonly { id: PlaceKind; label: string; link: LinkKey }[] = [
  { id: "button", label: "A button to press (runs it when used)", link: "interactTriggerId" },
  { id: "barrel", label: "An explosive barrel (runs it when blown up)", link: "killedTriggerId" },
  { id: "zone", label: "A walk-in zone (runs it when a player walks in)", link: "playerCollideTriggerId" },
];

/**
 * Put a new object on the map, linked to the trigger: a button, an explosive barrel or a walk-in
 * zone. It goes on the floor a player can reach nearest `at` (or somewhere on the route), and goes
 * with the trigger when the trigger is removed. `label` is what a button shows.
 */
export function placeLinked(result: GenerateResult, triggerId: string, kind: PlaceKind, at?: Vec2, label = "Press"): GenerateResult {
  const place = PLACE_KINDS.find((k) => k.id === kind);
  if (!place) throw new Error(`Can't place a "${kind}"`);
  const t = triggers(result).find((x) => x.id === triggerId);
  if (!t) throw new Error(`No trigger "${triggerId}"`);
  if (findEvent(t.event)?.key !== "manual") throw new Error(`${triggerId} runs on its own event; set its When to "Only when linked" first`);
  const text = label.trim();
  if (kind === "button" && (!text || text.length > 40)) throw new Error("A button's label is 1 to 40 characters");
  const r = cloneResult(result);
  const ctx = buildContextFor(r, `place-${kind}-${triggerId}`);
  let spot: Spot | null;
  if (at) {
    spot = nearestReachableSpot(r.analysis, at, PICK_RANGE);
    if (!spot) throw new Error("The picked point isn't near a floor a player can reach");
  } else {
    spot = routeSpot(ctx);
    if (!spot) throw new Error("No room on the route; pick a point on the preview");
  }
  let id: string;
  if (kind === "zone") id = addFloorZone(ctx, triggerId, spot.x, spot.surfaceY).id;
  else {
    const fields =
      kind === "button"
        ? { type: "obstacle", frame: "box_small", bGodMode: true, bRespawn: false, bInteractable: true, interactText: text, interactTime: 1, indicator: { text } }
        : { type: "obstacle", frame: "barrel_explosive", bRespawn: false };
    id = addAt(ctx, spot, "crate", FLOOR_OFFSET, fields, "crate", kind === "button" ? text : "barrel").id;
    const p = r.placements.find((x) => x.id === id)!;
    p.owner = triggerId;
    link(r, id, place.link, triggerId);
  }
  return finish(r);
}

/** Take a link off an object. A usable object made usable for it stops being usable. */
export function unlinkObject(result: GenerateResult, objectId: string, key: LinkKey): GenerateResult {
  const r = cloneResult(result);
  const o = objectIn(r, objectId);
  linkSpec(key);
  if (o[key] === undefined) throw new Error(`${objectName(o)} has no such link`);
  const t = triggers(r).find((x) => x.id === o[key]);
  if (t && key === "interactTriggerId") t.actions = t.actions.filter((a) => !isSwitchOff(a, o.id));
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
