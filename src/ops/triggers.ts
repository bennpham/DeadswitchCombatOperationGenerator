// Typed builders for map.triggers. Templates use these, never raw eventId numbers.
// The numbers come from src/triggers/catalog.ts; the generator's templates use only ✅ ones.

import { ACTIONS, EVENTS, head } from "../triggers/catalog";

export interface TriggerAction {
  delay: number;
  gameEvent: { eventId: number; [key: string]: unknown };
}

export interface Trigger {
  id: string;
  bDisabled: boolean;
  numExecutions?: number;
  event: { eventId: number | null; [key: string]: unknown };
  actions: TriggerAction[];
  conditions: { target: string; operator: string; value: unknown }[];
}

/** A trigger that only runs when something links to it (e.g. an object's interactTriggerId). */
export function manualTrigger(id: string, actions: TriggerAction[], opts: { once?: boolean; conditions?: Trigger["conditions"] } = {}): Trigger {
  return {
    id,
    bDisabled: false,
    ...(opts.once ? { numExecutions: 1 } : {}),
    event: { eventId: EVENTS.manual.eventId },
    actions,
    conditions: opts.conditions ?? [],
  };
}

/**
 * A trigger the game runs every tick (about 1 s) while its conditions hold: the proven way to gate
 * on a variable (FORMAT.md §4.4, Timer). Conditions are checked here, unlike on a trigger run by
 * action 41. `disabled` keeps it off until an Enable action (46) turns it on.
 */
export function tickTrigger(id: string, actions: TriggerAction[], conditions: Trigger["conditions"], opts: { disabled?: boolean } = {}): Trigger {
  return { id, bDisabled: opts.disabled === true, event: head(EVENTS.tick), actions, conditions };
}

/** A trigger that runs once, when the match starts and the players have spawned. */
export function matchStartTrigger(id: string, actions: TriggerAction[]): Trigger {
  return { id, bDisabled: false, numExecutions: 1, event: head(EVENTS.matchStart), actions, conditions: [] };
}

/** A trigger that runs each time something on `team` is killed (24/50 with a team). */
export function onTeamKilledTrigger(id: string, team: number, actions: TriggerAction[]): Trigger {
  return { id, bDisabled: false, event: { ...head(EVENTS.objectKilled), team }, actions, conditions: [] };
}

/** A trigger that runs when variable `name` is set to `value` (event 45). */
export function onVarTrigger(id: string, name: string, value: number | string, actions: TriggerAction[], opts: { once?: boolean } = {}): Trigger {
  return { id, bDisabled: false, ...(opts.once ? { numExecutions: 1 } : {}), event: { ...head(EVENTS.varSet), id: name, value }, actions, conditions: [] };
}

/** A trigger that runs when the object with this id is killed or destroyed (24/50 with an id). */
export function onKilledTrigger(id: string, objectId: string, actions: TriggerAction[]): Trigger {
  return { id, bDisabled: false, numExecutions: 1, event: { ...head(EVENTS.objectKilled), id: objectId }, actions, conditions: [] };
}

/** A trigger that runs the first time the object with this id takes damage. */
export function onDamagedTrigger(id: string, objectId: string, actions: TriggerAction[]): Trigger {
  return {
    id,
    bDisabled: false,
    numExecutions: 1,
    event: { ...head(EVENTS.objectDamaged), id: objectId },
    actions,
    conditions: [],
  };
}

export const Act = {
  /** Spawn an object; `fields` is a full object definition (type, team, position, ...). */
  spawn(fields: Record<string, unknown> & { type: string }, delay = 0): TriggerAction {
    return { delay, gameEvent: { eventId: ACTIONS.createObject.eventId, ...fields } };
  },
  /** Set variable `name` to `value` (a number or an {expression}). */
  setVar(name: string, value: number | string, delay = 0): TriggerAction {
    return { delay, gameEvent: { eventId: ACTIONS.setVar.eventId, id: name, value } };
  },
  /** Run another trigger. The game doesn't check its conditions (FORMAT.md §4): gate with a tick trigger instead. */
  run(triggerId: string, delay = 0): TriggerAction {
    return { delay, gameEvent: { eventId: ACTIONS.runTrigger.eventId, id: triggerId } };
  },
  /** End the match: a win for the players (team 0) or a loss. */
  endMatch(outcome: "win" | "loss", text?: string, delay = 0): TriggerAction {
    // FORMAT.md §4.2: result 1 win / 3 loss; condition 5 objective completed / 4 objective failed.
    const g = outcome === "win" ? { result: 1, condition: 5, winningTeam: 0 } : { result: 3, condition: 4, winningTeam: 1 };
    return { delay, gameEvent: { eventId: ACTIONS.endMatch.eventId, ...g, ...(text ? { conditionText: text } : {}) } };
  },
  /** Turn a trigger on or off (46). A tick check turns itself off once it has done its job. */
  enable(triggerId: string, on: boolean, delay = 0): TriggerAction {
    return { delay, gameEvent: { eventId: ACTIONS.enableTrigger.eventId, id: triggerId, bDisabled: !on } };
  },
  /**
   * Make a usable object unusable (action 23, bInteractable false): a button whose trigger has done
   * its one run. `uses: 1` alone doesn't stop a box being used again (seen in game 2026-12-09).
   */
  switchOff(objectId: string, delay = 0): TriggerAction {
    return { delay, gameEvent: { eventId: ACTIONS.setProperties.eventId, id: objectId, data: { bInteractable: false } } };
  },
  /** On-screen message to everyone. BBCode like [color=yellow]..[/color] works. */
  message(text: string, delay = 0): TriggerAction {
    return { delay, gameEvent: { eventId: ACTIONS.message.eventId, type: ACTIONS.message.type, message: text } };
  },
};

/** True for an action that spawns an object (so the validator can check what it spawns). */
export function isSpawnAction(a: TriggerAction): boolean {
  return a.gameEvent.eventId === ACTIONS.createObject.eventId;
}

/**
 * An invisible box that runs `triggerId` when a player walks into it. Copied from the stock
 * tutorial's sensor zones (op_tutorial `shape_aim`).
 */
export function sensorZone(
  id: string,
  triggerId: string,
  center: { x: number; y: number },
  width: number,
  height: number,
): Record<string, unknown> & { type: string; id: string; position: { x: number; y: number } } {
  return {
    type: "shape",
    width,
    height,
    texture: "water",
    bHidden: true,
    id,
    position: { x: center.x, y: center.y },
    bPlatform: true,
    bExcludeFromNodeGeneration: true,
    angle: 0,
    layer: 1,
    playerCollideTriggerId: triggerId,
    isSensor: true,
  };
}
