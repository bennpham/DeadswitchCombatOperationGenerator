// Hand edits to an op's triggers (the app's Triggers section). Like src/edit.ts, every edit
// returns a new GenerateResult and leaves the old one alone, so the app can undo.

import { cloneResult, dropTrigger, finish, pruneSpawnPoints, triggers } from "../edit";
import type { GenerateResult } from "../generate";
import { findAction } from "./catalog";

/**
 * Take a trigger out, with what only it used: its sensor zones, the links to it, the actions in
 * other triggers that run, enable or disable it, and the spawn points only it spawned at.
 */
export function removeTrigger(result: GenerateResult, id: string): GenerateResult {
  const r = cloneResult(result);
  if (!triggers(r).some((t) => t.id === id)) throw new Error(`No trigger "${id}"`);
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
