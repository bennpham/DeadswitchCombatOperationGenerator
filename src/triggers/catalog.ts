// Every trigger enum we know (docs/FORMAT.md §4): events, actions, condition operators. The game
// names none of them; the numbers come from matching usage across the stock and user ops. This is
// the one place trigger numbers live: builders, recipes, the validator and the app's editor read them
// from here. tests/catalog.test.ts keeps it in step with the FORMAT.md tables.

/** How sure we are of an enum: FORMAT.md's ✅ (seen and consistent), 🟡 (inferred), ❓ (a guess). */
export type Confidence = "verified" | "inferred" | "unknown";

export const CONFIDENCE_MARK: Record<Confidence, string> = { verified: "✅", inferred: "🟡", unknown: "❓" };

/** What a field holds, so the editor can offer the right control and the validator can check links. */
export type FieldKind =
  | "text" // free text; may hold {expressions} and BBCode
  | "number"
  | "bool"
  | "expr" // a number or an {expression}
  | "objectId" // an object in map.objects (or {event.id})
  | "triggerId"
  | "varId"
  | "objectiveId"
  | "team"
  | "position" // {x,y}
  | "object" // the rest of an object definition (action 21)
  | "json"; // anything else, edited as JSON

export interface FieldSpec {
  key: string;
  kind: FieldKind;
  label: string;
  optional?: boolean;
}

export interface EnumSpec {
  /** Stable name used in code ("objectKilled"). */
  key: string;
  eventId: number | null;
  /** The sub-type, for events and actions that have one (24/50, 25/3). */
  type?: number;
  label: string;
  confidence: Confidence;
  fields: readonly FieldSpec[];
}

const f = (key: string, kind: FieldKind, label: string, optional = false): FieldSpec => ({ key, kind, label, ...(optional ? { optional } : {}) });

// --- Events (what fires a trigger) -------------------------------------------------

export const EVENTS = {
  manual: { eventId: null, label: "Only when linked (zone, interact, Run trigger)", confidence: "verified", fields: [] },
  unknown3: { eventId: 3, label: "Unknown event 3", confidence: "unknown", fields: [] },
  init: { eventId: 4, label: "Init, before the start", confidence: "verified", fields: [] },
  tick: { eventId: 5, label: "Every tick (about 1 s)", confidence: "verified", fields: [] },
  gameStarted: { eventId: 7, label: "Game started, before players spawn", confidence: "verified", fields: [] },
  matchStart: { eventId: 8, label: "Match start (players spawned)", confidence: "verified", fields: [] },
  objectiveCompleted: {
    eventId: 15,
    type: 28,
    label: "Objective completed",
    confidence: "verified",
    fields: [f("id", "objectiveId", "Objective"), f("bComplete", "bool", "Completed")],
  },
  pawnSpawned: { eventId: 19, type: 23, label: "Player pawn spawned", confidence: "inferred", fields: [] },
  objectCreated: { eventId: 21, label: "Object created", confidence: "inferred", fields: [f("id", "objectId", "Object")] },
  objectDamaged: { eventId: 24, type: 48, label: "Object damaged", confidence: "verified", fields: [f("id", "objectId", "Object")] },
  objectKilled: {
    eventId: 24,
    type: 50,
    label: "Object or pawn killed",
    confidence: "verified",
    fields: [f("id", "objectId", "Object", true), f("team", "team", "Team", true)],
  },
  collision: {
    eventId: 24,
    type: 58,
    label: "Two objects collide",
    confidence: "verified",
    fields: [f("id", "objectId", "Object"), f("otherId", "objectId", "Other object")],
  },
  usesUsedUp: { eventId: 24, type: 64, label: "Interactable used up", confidence: "verified", fields: [f("id", "objectId", "Object")] },
  repaired: {
    eventId: 24,
    type: 77,
    label: "Object repaired",
    confidence: "verified",
    fields: [f("id", "objectId", "Object"), f("healthPercent", "expr", "Health %")],
  },
  doorOpened: { eventId: 24, type: 89, label: "Door opened", confidence: "verified", fields: [f("id", "objectId", "Door")] },
  moveFinished: { eventId: 24, type: 106, label: "Move finished", confidence: "inferred", fields: [f("id", "objectId", "Object")] },
  ladderClimbed: { eventId: 24, type: 119, label: "Ladder climbed", confidence: "inferred", fields: [] },
  destinationReached: {
    eventId: 24,
    type: 123,
    label: "Destination reached",
    confidence: "verified",
    fields: [f("id", "objectId", "Vehicle or bot")],
  },
  varSet: {
    eventId: 45,
    label: "Variable set",
    confidence: "verified",
    fields: [f("id", "varId", "Variable"), f("value", "expr", "Value", true)],
  },
} as const satisfies Record<string, Omit<EnumSpec, "key">>;

// --- Actions (actions[].gameEvent) ---------------------------------------------------

export const ACTIONS = {
  endMatch: {
    eventId: 9,
    label: "End the match",
    confidence: "verified",
    fields: [
      f("result", "number", "Result (1 win, 3 loss)"),
      f("condition", "number", "Condition (5 done, 4 failed, 17 ally killed)", true),
      f("winningTeam", "team", "Winning team", true),
      f("conditionText", "text", "Text", true),
    ],
  },
  addObjective: {
    eventId: 15,
    type: 27,
    label: "Add an objective",
    confidence: "verified",
    fields: [
      f("id", "objectiveId", "Objective id"),
      f("text", "text", "Text"),
      f("targetId", "objectId", "Waypoint", true),
      f("progress", "expr", "Progress", true),
      f("maxProgress", "expr", "Max progress", true),
      f("bAutoComplete", "bool", "Complete at max", true),
      f("bAutoRemove", "bool", "Remove when done", true),
    ],
  },
  updateObjective: {
    eventId: 15,
    type: 28,
    label: "Update or complete an objective",
    confidence: "verified",
    fields: [f("id", "objectiveId", "Objective"), f("progress", "expr", "Progress", true), f("bComplete", "bool", "Complete", true)],
  },
  setRespawn: { eventId: 15, type: 30, label: "Set the player respawn point", confidence: "verified", fields: [f("respawnConfig", "json", "Respawn config")] },
  createObject: { eventId: 21, label: "Spawn an object", confidence: "verified", fields: [f("type", "text", "Type"), f("position", "position", "Position"), f("object", "object", "Object")] },
  removeObject: { eventId: 22, label: "Remove an object", confidence: "verified", fields: [f("id", "objectId", "Object")] },
  setProperties: {
    eventId: 23,
    label: "Set object properties",
    confidence: "verified",
    fields: [f("id", "objectId", "Object", true), f("query", "json", "Query", true), f("data", "json", "Properties")],
  },
  botSwitchWeapon: {
    eventId: 24,
    type: 3,
    label: "Bot switches weapon slot",
    confidence: "inferred",
    fields: [f("id", "objectId", "Bot"), f("index", "number", "Slot"), f("bForce", "bool", "Force", true)],
  },
  botStop: { eventId: 24, type: 20, label: "Bot stops", confidence: "unknown", fields: [f("id", "objectId", "Bot")] },
  enterVehicle: {
    eventId: 24,
    type: 26,
    label: "Bot enters a vehicle",
    confidence: "verified",
    fields: [f("id", "objectId", "Bot"), f("vehicleId", "objectId", "Vehicle")],
  },
  openDoor: { eventId: 24, type: 89, label: "Open a door", confidence: "verified", fields: [f("id", "objectId", "Door")] },
  pawnCommand92: { eventId: 24, type: 92, label: "Unknown pawn command", confidence: "unknown", fields: [] },
  playSound: {
    eventId: 24,
    type: 105,
    label: "Play a sound at an object",
    confidence: "verified",
    fields: [f("id", "objectId", "Object"), f("key", "text", "Sound"), f("rate", "number", "Rate", true), f("volume", "number", "Volume", true)],
  },
  teleport: {
    eventId: 24,
    type: 106,
    label: "Teleport or move an object",
    confidence: "verified",
    fields: [f("id", "objectId", "Object"), f("position", "position", "Position")],
  },
  setVelocity: {
    eventId: 24,
    type: 118,
    label: "Set velocity",
    confidence: "verified",
    fields: [f("id", "objectId", "Object"), f("velocity", "position", "Velocity")],
  },
  setDestination: {
    eventId: 24,
    type: 124,
    label: "Send a heli or bot somewhere",
    confidence: "verified",
    fields: [f("id", "objectId", "Heli or bot"), f("position", "position", "Destination")],
  },
  voiceLine: {
    eventId: 24,
    type: 130,
    label: "Character voice line",
    confidence: "verified",
    fields: [f("id", "objectId", "Character"), f("key", "text", "Line")],
  },
  cameraFollow: {
    eventId: 25,
    type: 1,
    label: "Camera follows an object",
    confidence: "verified",
    fields: [f("id", "objectId", "Object"), f("playerId", "expr", "Player", true), f("cameraZoom", "number", "Zoom", true)],
  },
  message: {
    eventId: 25,
    type: 3,
    label: "On-screen message",
    confidence: "verified",
    fields: [f("message", "text", "Message"), f("icon", "json", "Icon", true), f("playerId", "expr", "Only to player", true)],
  },
  chatMessage: { eventId: 25, type: 4, label: "Chat message (?)", confidence: "unknown", fields: [f("message", "text", "Message")] },
  putInVehicle: {
    eventId: 25,
    type: 5,
    label: "Put a player into a vehicle",
    confidence: "inferred",
    fields: [f("playerId", "expr", "Player"), f("id", "objectId", "Vehicle")],
  },
  cameraZoom: { eventId: 25, type: 8, label: "Camera zoom", confidence: "verified", fields: [f("value", "number", "Zoom")] },
  cameraReset: { eventId: 25, type: 9, label: "Reset the camera", confidence: "verified", fields: [] },
  uiSound: {
    eventId: 25,
    type: 10,
    label: "Play a UI sound",
    confidence: "verified",
    fields: [f("key", "text", "Sound"), f("rate", "number", "Rate", true), f("volume", "number", "Volume", true)],
  },
  music: { eventId: 25, type: 11, label: "Change the music", confidence: "verified", fields: [f("key", "text", "Music")] },
  fadeIn: { eventId: 25, type: 12, label: "Fade in", confidence: "verified", fields: [f("duration", "number", "Duration (ms)")] },
  announcer: { eventId: 25, type: 14, label: "Announcer line", confidence: "inferred", fields: [f("key", "text", "Line")] },
  cameraShake: {
    eventId: 25,
    type: 15,
    label: "Camera shake",
    confidence: "verified",
    fields: [f("duration", "number", "Duration (ms)"), f("intensity", "number", "Intensity"), f("bForce", "bool", "Force", true)],
  },
  screenFlash: {
    eventId: 25,
    type: 16,
    label: "Screen flash",
    confidence: "verified",
    fields: [f("duration", "number", "Duration (ms)"), f("bForce", "bool", "Force", true)],
  },
  client20: { eventId: 25, type: 20, label: "Unknown client event 20", confidence: "unknown", fields: [] },
  client25: { eventId: 25, type: 25, label: "Unknown client event 25", confidence: "unknown", fields: [] },
  screenFilter: {
    eventId: 35,
    label: "Screen filter",
    confidence: "inferred",
    fields: [f("value", "expr", "Filter (0 clears)"), f("alpha", "number", "Alpha", true)],
  },
  weather: {
    eventId: 38,
    label: "Set the weather",
    confidence: "verified",
    fields: [f("value", "text", "Weather (rain, snow)"), f("intensity", "number", "Intensity", true)],
  },
  runTrigger: { eventId: 41, label: "Run a trigger (skips its conditions)", confidence: "verified", fields: [f("id", "triggerId", "Trigger")] },
  cinematic: { eventId: 42, label: "Cinematic or dialog", confidence: "verified", fields: [f("cinematic", "json", "Cinematic")] },
  spawnPlayers: { eventId: 44, label: "Spawn the players", confidence: "inferred", fields: [] },
  setVar: { eventId: 45, label: "Set a variable", confidence: "verified", fields: [f("id", "varId", "Variable"), f("value", "expr", "Value")] },
  enableTrigger: {
    eventId: 46,
    label: "Enable or disable a trigger",
    confidence: "verified",
    fields: [f("id", "triggerId", "Trigger"), f("bDisabled", "bool", "Disabled")],
  },
} as const satisfies Record<string, Omit<EnumSpec, "key">>;

export type EventKey = keyof typeof EVENTS;
export type ActionKey = keyof typeof ACTIONS;

/** Condition operators. `==`, `!=`, `<=` and `===` are seen; the others are a guess. */
export const OPERATORS: readonly { op: string; confidence: Confidence }[] = [
  { op: "==", confidence: "verified" },
  { op: "!=", confidence: "verified" },
  { op: "<=", confidence: "verified" },
  { op: "===", confidence: "verified" },
  { op: "<", confidence: "unknown" },
  { op: ">", confidence: "unknown" },
  { op: ">=", confidence: "unknown" },
];

const withKeys = <T extends Record<string, Omit<EnumSpec, "key">>>(table: T): EnumSpec[] =>
  Object.entries(table).map(([key, spec]) => ({ key, ...spec }));

export const EVENT_LIST: readonly EnumSpec[] = withKeys(EVENTS);
export const ACTION_LIST: readonly EnumSpec[] = withKeys(ACTIONS);

/** Event and action sub-types live in `type`, but only for these ids (21's `type` is an object type). */
const SUBTYPED_EVENTS = new Set([15, 19, 24]);
const SUBTYPED_ACTIONS = new Set([15, 24, 25]);

/** The catalogue entry for a trigger's event, or undefined for one we have never seen. */
export function findEvent(event: { eventId: unknown; type?: unknown }): EnumSpec | undefined {
  return find(EVENT_LIST, SUBTYPED_EVENTS, event);
}

/** The catalogue entry for an action's gameEvent, or undefined for one we have never seen. */
export function findAction(gameEvent: { eventId: unknown; type?: unknown }): EnumSpec | undefined {
  return find(ACTION_LIST, SUBTYPED_ACTIONS, gameEvent);
}

function find(list: readonly EnumSpec[], subtyped: Set<number>, e: { eventId: unknown; type?: unknown }): EnumSpec | undefined {
  const id = e.eventId ?? null;
  const hasType = typeof id === "number" && subtyped.has(id);
  return list.find((s) => s.eventId === id && (!hasType || s.type === e.type));
}

/** How sure we are of an event or action; anything not in the catalogue is "unknown". */
export function confidenceOf(spec: EnumSpec | undefined): Confidence {
  return spec?.confidence ?? "unknown";
}

/** The `{eventId, type?}` head of an event or action, from its catalogue entry. */
export function head(spec: { eventId: number | null; type?: number }): { eventId: number | null; type?: number } {
  return spec.type === undefined ? { eventId: spec.eventId } : { eventId: spec.eventId, type: spec.type };
}

// --- Object links (FORMAT.md §3.5): fields on a map object that run a trigger ---------

export type LinkKey = "interactTriggerId" | "playerCollideTriggerId" | "killedTriggerId" | "tickTriggerId";

export interface LinkSpec {
  key: LinkKey;
  /** "someone uses", completing "When ... <object>". */
  verb: string;
  /** For pickers: "Used (interact)". */
  label: string;
  confidence: Confidence;
}

export const LINKS: readonly LinkSpec[] = [
  { key: "interactTriggerId", verb: "someone uses", label: "Used (by a player, or an ally)", confidence: "verified" },
  { key: "playerCollideTriggerId", verb: "a player walks into", label: "Touched by a player", confidence: "verified" },
  { key: "killedTriggerId", verb: "someone destroys", label: "Destroyed", confidence: "verified" },
  // FORMAT.md: "usually set at runtime through action 23"; set from the start it's untested.
  { key: "tickTriggerId", verb: "every tick of", label: "Every tick (about 1 s)", confidence: "inferred" },
];

export const LINK_KEYS: readonly LinkKey[] = LINKS.map((l) => l.key);
