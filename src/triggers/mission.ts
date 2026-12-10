// Scripted missions (the app's Triggers section): turn a generated op into the editor's
// `mission` mode, where only triggers win or lose it (FORMAT.md §1.1). The generator never rolls
// this mode itself; the user converts an op by hand and builds its objectives from recipes.

import { cloneResult, finish } from "../edit";
import type { GenerateResult } from "../generate";
import type { Trigger } from "../ops/triggers";
import { findAction } from "./catalog";
import { addRecipe } from "./recipes";

/** The op as a scripted mission, with a first win path (every enemy dead) so it can still end. */
export function convertToMission(result: GenerateResult): GenerateResult {
  const mode = result.envelope.data.gameModeID;
  if (mode === "mission") throw new Error("This op is already a scripted mission");
  const r = cloneResult(result);
  r.envelope.data.gameModeID = "mission";
  r.envelope.data.map.gameModeId = "mission";
  r.summary.scriptedFrom = mode;
  return addRecipe(finish(r), "win_all_dead");
}

/** True when the op has a way to be won: an action that ends the match with a win. */
export function hasWinPath(triggers: readonly Trigger[]): boolean {
  return triggers.some((t) => (t.actions ?? []).some((a) => findAction(a.gameEvent)?.key === "endMatch" && a.gameEvent.result === 1));
}
