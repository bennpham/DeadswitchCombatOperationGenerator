// An action's field values as the editor shows them. Pure; shared by the view and the edits.

import type { EnumSpec } from "./catalog";

/**
 * The values an action's fields show: each field's own value, and for a spawn's "object" field
 * the rest of the spawned object (everything but its type and position).
 */
export function actionValues(spec: EnumSpec, gameEvent: Record<string, unknown>): Record<string, unknown> {
  const own = new Set(spec.fields.filter((f) => f.kind !== "object").map((f) => f.key));
  const values: Record<string, unknown> = {};
  for (const f of spec.fields) {
    if (f.kind === "object") values[f.key] = Object.fromEntries(Object.entries(gameEvent).filter(([k]) => k !== "eventId" && !own.has(k)));
    else if (gameEvent[f.key] !== undefined) values[f.key] = gameEvent[f.key];
  }
  return values;
}
