// Typed builders for map.triggers. Templates use these, never raw eventId numbers.
// Only enums marked ✅ in docs/FORMAT.md §4 belong here.

/** Trigger events (what fires a trigger). */
const EVENT = {
  /** Fired only through a link: interactTriggerId, playerCollideTriggerId, action RunTrigger. */
  manual: null,
  /** Something happened to an object; the sub-type says what (OBJECT_EVENT). */
  object: 24,
} as const;

/** Sub-types of EVENT.object (FORMAT.md §4.1). */
const OBJECT_EVENT = {
  damaged: 48,
} as const;

/** Trigger actions (gameEvent.eventId). */
const ACTION = {
  createObject: 21,
  clientEvent: 25,
} as const;

/** clientEvent sub-types. */
const CLIENT = {
  displayMessage: 3,
} as const;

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
export function manualTrigger(id: string, actions: TriggerAction[], opts: { once?: boolean } = {}): Trigger {
  return {
    id,
    bDisabled: false,
    ...(opts.once ? { numExecutions: 1 } : {}),
    event: { eventId: EVENT.manual },
    actions,
    conditions: [],
  };
}

/** A trigger that runs the first time the object with this id takes damage. */
export function onDamagedTrigger(id: string, objectId: string, actions: TriggerAction[]): Trigger {
  return {
    id,
    bDisabled: false,
    numExecutions: 1,
    event: { eventId: EVENT.object, type: OBJECT_EVENT.damaged, id: objectId },
    actions,
    conditions: [],
  };
}

export const Act = {
  /** Spawn an object; `fields` is a full object definition (type, team, position, ...). */
  spawn(fields: Record<string, unknown> & { type: string }, delay = 0): TriggerAction {
    return { delay, gameEvent: { eventId: ACTION.createObject, ...fields } };
  },
  /** On-screen message to everyone. BBCode like [color=yellow]..[/color] works. */
  message(text: string, delay = 0): TriggerAction {
    return { delay, gameEvent: { eventId: ACTION.clientEvent, type: CLIENT.displayMessage, message: text } };
  },
};

/** True for an action that spawns an object (so the validator can check what it spawns). */
export function isSpawnAction(a: TriggerAction): boolean {
  return a.gameEvent.eventId === ACTION.createObject;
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
