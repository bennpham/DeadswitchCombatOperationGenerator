// Objective steps of a scripted mission (recipes in the "Mission" group). Steps run in the order
// they were added: each shows an objective (15/27), and when it completes (15/28) the next one
// starts; the last one wins the match. A stage variable says which step is current, so a step's
// zone, switch or target only counts while it is its turn (conditions use only `==`, proven).
//
// A step's triggers (one recipe group, "recipe_obj_reach_2"):
//   <S>_start   adds the objective and sets the stage (step 1 at match start, later ones run by the step before)
//   <S>         the step's own mechanics (a kill, a zone, a switch...)
//   <S>_check   for zones, switches and targets: a tick trigger that completes the objective once
//               its flag is set and it's this step's turn
//   <S>_done    on the objective completing: run the next step's start, or win
//
// The stage guard goes only on triggers fired by their own event (a kill, a tick): the game checks
// conditions there, but not on a trigger run by action 41, and maybe not on one a zone or switch
// runs (FORMAT.md §4). So a zone or switch only sets a flag, and the tick check reads it.

import type { BuildContext } from "../ops/context";
import { Act, type Trigger, type TriggerAction, manualTrigger, matchStartTrigger, tickTrigger } from "../ops/triggers";
import { ACTIONS, EVENTS, findAction, findEvent, head } from "./catalog";
import { recipeGroup } from "./view";

/** The variable holding the current step's number. */
export const STAGE_VAR = "mission_stage";
/** Objective step recipes' ids start with this. */
export const STEP_PREFIX = "recipe_obj_";

export interface StepSpec {
  /** The step's group id (its main trigger id), also the objective's id. */
  id: string;
  text: string;
  /** A waypoint on the objective. */
  targetId?: string;
  /** For counted objectives: the objective completes itself at this progress. */
  maxProgress?: number;
  /** Extra actions when the step starts (reset a counter, arm a target). */
  onStart?: TriggerAction[];
  /** The step's mechanics. Those fired by their own event get the stage condition added. */
  mechanics: Trigger[];
}

/** Steps already in the op, in order: their group ids and stage numbers. */
export function stepsOf(triggers: readonly Trigger[]): { id: string; stage: number }[] {
  return triggers
    .filter((t) => t.id.startsWith(STEP_PREFIX) && t.id.endsWith("_start"))
    .map((t) => ({
      id: recipeGroup(t.id)!,
      stage: Number(t.actions.find((a) => findAction(a.gameEvent)?.key === "setVar" && a.gameEvent.id === STAGE_VAR)?.gameEvent.value),
    }))
    .sort((a, b) => a.stage - b.stage);
}

/** The condition that guards a step's mechanics. */
export const atStage = (stage: number) => ({ target: `{vars.${STAGE_VAR}}`, operator: "==", value: stage });

/**
 * The tick check that completes step `id`'s objective once `{vars.flag} == 1` (and, added by
 * addStep, once it's the step's turn); it turns itself off so it runs once. `extra` runs with it.
 */
export function flagCheck(id: string, flag: string, extra: TriggerAction[] = []): Trigger {
  const check = `${id}_check`;
  return tickTrigger(check, [Act.enable(check, false), completeObjective(id), ...extra], [{ target: `{vars.${flag}}`, operator: "==", value: 1 }]);
}

/** The action that completes a step's objective. */
export function completeObjective(id: string, delay = 0): TriggerAction {
  return { delay, gameEvent: { ...head(ACTIONS.updateObjective), id, bComplete: true } as TriggerAction["gameEvent"] };
}

/** What the final step's completion does: win. */
const winActions = (): TriggerAction[] => [
  Act.message("[color=lime]All objectives complete. Mission accomplished.[/color]"),
  Act.endMatch("win", "All objectives completed", 2000),
];

/** Add a step after the last one (or as the first, at match start). Changes ctx.triggers in place. */
export function addStep(ctx: BuildContext, step: StepSpec): void {
  const steps = stepsOf(ctx.triggers);
  const stage = (steps[steps.length - 1]?.stage ?? 0) + 1;
  const startId = `${step.id}_start`;
  const objective = {
    ...head(ACTIONS.addObjective),
    id: step.id,
    text: step.text,
    ...(step.targetId ? { targetId: step.targetId } : {}),
    ...(step.maxProgress !== undefined ? { progress: 0, maxProgress: step.maxProgress, bAutoComplete: true } : {}),
  } as TriggerAction["gameEvent"];
  const startActions: TriggerAction[] = [Act.setVar(STAGE_VAR, stage), { delay: 0, gameEvent: objective }, ...(step.onStart ?? [])];

  if (stage === 1) {
    ctx.triggers.push(matchStartTrigger(startId, startActions));
    // The objectives are now how the mission is won: an earlier "every enemy dead" win goes.
    for (let i = ctx.triggers.length - 1; i >= 0; i--) {
      if (recipeGroup(ctx.triggers[i]!.id)?.startsWith("recipe_win_all_dead_")) ctx.triggers.splice(i, 1);
    }
  } else {
    ctx.triggers.push(manualTrigger(startId, startActions, { once: true }));
    // The step before now leads here instead of winning.
    const prevDone = ctx.triggers.find((t) => t.id === `${steps[steps.length - 1]!.id}_done`)!;
    prevDone.actions = [Act.message("[color=lime]Objective complete.[/color]"), Act.run(startId, 1500)];
  }
  for (const m of step.mechanics) {
    if (findEvent(m.event)?.key !== "manual") m.conditions = [...m.conditions, atStage(stage)];
    ctx.triggers.push(m);
  }
  ctx.triggers.push({
    id: `${step.id}_done`,
    bDisabled: false,
    numExecutions: 1,
    event: { ...head(EVENTS.objectiveCompleted), id: step.id, bComplete: true },
    actions: winActions(),
    conditions: [],
  });
}

/**
 * Chain the steps in this order: the first starts at match start, each one's completion starts
 * the next, the last one's wins; each step's stage number and guards follow its place.
 */
export function relinkSteps(triggers: Trigger[], order: readonly string[]): void {
  const byId = new Map(triggers.map((t) => [t.id, t]));
  order.forEach((id, i) => {
    const stage = i + 1;
    const start = byId.get(`${id}_start`)!;
    if (i === 0) {
      start.event = head(EVENTS.matchStart);
    } else {
      start.event = head(EVENTS.manual);
    }
    start.numExecutions = 1;
    for (const a of start.actions) if (findAction(a.gameEvent)?.key === "setVar" && a.gameEvent.id === STAGE_VAR) a.gameEvent.value = stage;
    for (const t of triggers) {
      if (recipeGroup(t.id) !== id) continue;
      for (const c of t.conditions) if (c.target === `{vars.${STAGE_VAR}}`) c.value = stage;
    }
    const next = order[i + 1];
    byId.get(`${id}_done`)!.actions = next ? [Act.message("[color=lime]Objective complete.[/color]"), Act.run(`${next}_start`, 1500)] : winActions();
  });
}

/** Take a step out of the chain (before its triggers are removed): the rest close up around it. */
export function unlinkStep(triggers: Trigger[], groupId: string): void {
  const order = stepsOf(triggers).map((s) => s.id);
  if (!order.includes(groupId)) return;
  relinkSteps(triggers, order.filter((id) => id !== groupId));
}

/** The steps in order with their objective text and waypoint, for the app's objective list and the preview. */
export function stepViews(triggers: readonly Trigger[]): { id: string; stage: number; text: string; targetId?: string }[] {
  return stepsOf(triggers).map((s) => {
    const add = triggers.find((t) => t.id === `${s.id}_start`)?.actions.find((a) => findAction(a.gameEvent)?.key === "addObjective")?.gameEvent;
    return { ...s, text: String(add?.text ?? s.id), ...(typeof add?.targetId === "string" ? { targetId: add.targetId } : {}) };
  });
}
