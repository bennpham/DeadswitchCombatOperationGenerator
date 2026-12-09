// Hand edits to an op's triggers (the app's Triggers section). Like src/edit.ts, every edit
// returns a new GenerateResult and leaves the old one alone, so the app can undo.

import { cloneResult, dropTrigger, finish, pruneSpawnPoints, triggers } from "../edit";
import type { GenerateResult } from "../generate";
import { findAction } from "./catalog";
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
