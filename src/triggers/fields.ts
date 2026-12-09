// Typed trigger fields as the free-form editor edits them: text in a box, turned into what the
// game reads (a number, a {expression}, a position) by the field's kind in the catalogue. Pure.

import type { FieldSpec } from "./catalog";

/** What a control gives back: a checkbox a boolean, anything else its text. */
export type RawField = string | boolean;

/**
 * The value the game reads for this text, or undefined to leave the field out (an optional
 * field left empty). Throws with a message the user can act on.
 */
export function parseField(field: FieldSpec, raw: RawField): unknown {
  if (field.kind === "bool") {
    if (typeof raw === "boolean") return raw;
    if (raw === "true" || raw === "false") return raw === "true";
    throw new Error(`"${field.label}" is yes or no`);
  }
  const text = String(raw).trim();
  if (text === "") {
    if (field.optional) return undefined;
    throw new Error(`"${field.label}" is needed`);
  }
  switch (field.kind) {
    case "number":
    case "team": {
      const n = Number(text);
      if (!Number.isFinite(n)) throw new Error(`"${field.label}" needs a number`);
      return n;
    }
    case "expr": {
      // A plain number stays a number; anything else is an expression the game works out.
      const n = Number(text);
      if (Number.isFinite(n)) return n;
      if (!text.includes("{")) throw new Error(`"${field.label}" needs a number or an {expression}`);
      return text;
    }
    case "position": {
      const m = /^\(?\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*\)?$/.exec(text);
      if (!m) throw new Error(`"${field.label}" needs x, y`);
      return { x: Number(m[1]), y: Number(m[2]) };
    }
    case "json":
    case "object":
      try {
        return JSON.parse(text);
      } catch {
        throw new Error(`"${field.label}" isn't valid JSON`);
      }
    default:
      return text; // text and ids
  }
}

/** The text a field's value shows as in its box ("" when it's not set). */
export function fieldInput(field: FieldSpec, value: unknown): RawField {
  if (field.kind === "bool") return value === true;
  if (value === undefined || value === null) return "";
  if (field.kind === "position" && typeof value === "object") {
    const p = value as { x?: unknown; y?: unknown };
    return `${String(p.x)}, ${String(p.y)}`;
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** A condition's value from its box: JSON when it parses (0, true, "5"), else the text as is. */
export function parseConditionValue(raw: string): unknown {
  const text = raw.trim();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function conditionInput(value: unknown): string {
  return typeof value === "string" && !/^(true|false|null|-?\d)/.test(value) ? value : JSON.stringify(value);
}
