// Hand edits to an op's triggers (the app's Triggers section). Like src/edit.ts, every edit
// returns a new GenerateResult and leaves the old one alone, so the app can undo.

import { cloneResult, dropTrigger, finish, pruneSpawnPoints, triggers } from "../edit";
import type { GenerateResult } from "../generate";
import { findAction } from "./catalog";
import { triggerOrigin } from "./view";

/** Fields that link an object to a trigger (FORMAT.md §3.5). */
const LINK_KEYS = ["interactTriggerId", "playerCollideTriggerId", "killedTriggerId", "tickTriggerId"] as const;

/**
 * Take a trigger out, with what only it used: its sensor zones, the links to it, the actions in
 * other triggers that run, enable or disable it, and the spawn points only it spawned at.
 */
export function removeTrigger(result: GenerateResult, id: string): GenerateResult {
  const r = cloneResult(result);
  if (!triggers(r).some((t) => t.id === id)) throw new Error(`No trigger "${id}"`);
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
  // Objects a removed zone was placed as (recipes record their zones and props).
  const ids = new Set(r.envelope.data.map.objects.map((o) => o.id));
  r.placements = r.placements.filter((p) => ids.has(p.id));
  pruneSpawnPoints(r);
  return finish(r);
}
