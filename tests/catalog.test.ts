import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACTION_LIST, CONFIDENCE_MARK, EVENT_LIST, type EnumSpec, findAction, findEvent } from "../src/triggers/catalog";

/** Rows of a FORMAT.md §4 table: eventId, sub-types, confidence mark. */
function tableRows(heading: string): { eventId: number | null; types: (number | undefined)[]; mark: string }[] {
  const doc = readFileSync(new URL("../docs/FORMAT.md", import.meta.url), "utf8");
  const start = doc.indexOf(heading);
  const body = doc.slice(start + heading.length, doc.indexOf("\n###", start + heading.length));
  return body
    .split("\n")
    .filter((l) => /^\| *(\*\*)?(null|\d+)/.test(l))
    .map((l) => {
      const cells = l.split("|").map((c) => c.trim().replace(/\*\*/g, ""));
      const id = cells[1]!;
      const types = cells[2] ? cells[2].split("/").map((t) => Number(t.trim())) : [undefined];
      return { eventId: id === "null" ? null : Number(id), types, mark: cells[cells.length - 2]! };
    });
}

function expectInSync(heading: string, list: readonly EnumSpec[], find: (e: { eventId: unknown; type?: unknown }) => EnumSpec | undefined) {
  const rows = tableRows(heading);
  expect(rows.length).toBeGreaterThan(10);
  const seen = new Set<EnumSpec>();
  for (const row of rows) {
    for (const type of row.types) {
      const spec = find({ eventId: row.eventId, type });
      expect(spec, `${row.eventId}/${type} in the catalogue`).toBeDefined();
      expect(CONFIDENCE_MARK[spec!.confidence], `${row.eventId}/${type} confidence`).toBe(row.mark);
      seen.add(spec!);
    }
  }
  // And nothing in the catalogue that the docs don't list.
  expect(list.filter((s) => !seen.has(s)).map((s) => s.key)).toEqual([]);
}

describe("trigger catalogue", () => {
  it("matches FORMAT.md §4.1 events", () => expectInSync("### 4.1 Events", EVENT_LIST, findEvent));
  it("matches FORMAT.md §4.2 actions", () => expectInSync("### 4.2 Actions", ACTION_LIST, findAction));

  it("has unique keys and heads", () => {
    for (const list of [EVENT_LIST, ACTION_LIST]) {
      const heads = list.map((s) => `${s.eventId}/${s.type ?? ""}`);
      expect(new Set(heads).size).toBe(heads.length);
    }
  });

  it("finds an action 21 spawn by its id alone (its `type` is the object type)", () => {
    expect(findAction({ eventId: 21, type: "character" })?.key).toBe("createObject");
    expect(findEvent({ eventId: 24, type: 999 })).toBeUndefined();
    expect(findEvent({ eventId: null })?.key).toBe("manual");
  });
});
