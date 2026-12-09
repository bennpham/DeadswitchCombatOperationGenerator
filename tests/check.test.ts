import { describe, expect, it } from "vitest";
import { MISSIONS, type GenerateParams, type GenerateResult, generateOperation } from "../src/generate";
import type { Trigger } from "../src/ops/triggers";
import { checkTriggers, varsRead } from "../src/triggers/check";
import { triggerWarnings, validateOperation } from "../src/validate";
import { testMap } from "./fixtures";

const base = { date: "2026-12-05T00:00:00.000Z", gameVersion: "0.1.21-beta.3" };
const gen = (p: Partial<GenerateParams> = {}): GenerateResult =>
  generateOperation({ ...base, map: testMap(), seed: 1, difficulty: 3, side: "left", ...p });

/** A generated op with some hand-written triggers added. */
function withTriggers(...triggers: Trigger[]): GenerateResult {
  const r = gen({ mission: "hostage", faction: "militia" });
  r.envelope.data.map.triggers = [...(r.envelope.data.map.triggers ?? []), ...triggers];
  return r;
}
const errorsOf = (r: GenerateResult) => validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints);
const trig = (id: string, event: Trigger["event"], actions: Trigger["actions"], conditions: Trigger["conditions"] = []): Trigger => ({
  id,
  bDisabled: false,
  event,
  conditions,
  actions,
});

describe("trigger checks", () => {
  it("generated ops use only proven enums and resolve every link", () => {
    for (const mission of MISSIONS) {
      for (const seed of [1, 2, 3, 4, 5]) {
        const r = gen({ mission, seed, ambushes: mission === "elimination" ? 0 : 2 });
        expect(checkTriggers(r.envelope.data.map)).toEqual({ errors: [], warnings: [] });
        expect(triggerWarnings(r.envelope)).toEqual([]);
      }
    }
  });

  it("rejects unknown enums, like a chain through event 3", () => {
    const r = withTriggers(
      trig("spin", { eventId: null }, [
        { delay: 0, gameEvent: { eventId: 45, id: "n1", value: "{randomInt:1,6}" } },
        { delay: 100, gameEvent: { eventId: 3, slotCheck: true } },
      ]),
      trig("check", { eventId: 3, slotCheck: true }, [{ delay: 0, gameEvent: { eventId: 25, type: 4, message: "win" } }], [
        { target: "{vars.n1}", operator: "==", value: 6 },
      ]),
    );
    const errors = errorsOf(r);
    expect(errors).toContain("trigger spin: action 2 uses 3, which is not a known enum (❓)");
    expect(errors).toContain('trigger check: event uses 3 "Unknown event 3", which is unverified (❓)');
    expect(errors).toContain('trigger check: action 1 uses 25/4 "Chat message (?)", which is unverified (❓)');
  });

  it("allows inferred enums with a warning", () => {
    const r = withTriggers(trig("spawned", { eventId: 19, type: 23 }, [{ delay: 0, gameEvent: { eventId: 25, type: 14, key: "go" } }]));
    expect(errorsOf(r)).toEqual([]);
    expect(triggerWarnings(r.envelope)).toHaveLength(2);
  });

  it("rejects links that go nowhere", () => {
    const r = withTriggers(
      trig("a", { eventId: 8 }, [
        { delay: 0, gameEvent: { eventId: 41, id: "nope" } },
        { delay: 0, gameEvent: { eventId: 22, id: "ghost" } },
        { delay: 0, gameEvent: { eventId: 15, type: 28, id: "obj_x", bComplete: true } },
        { delay: 0, gameEvent: { eventId: 25, type: 3, message: "{vars.unset}" } },
        { delay: 0, gameEvent: { eventId: 22, id: "{event.id}" } },
      ]),
    );
    expect(errorsOf(r)).toEqual([
      'trigger a: action 1 -> missing trigger "nope"',
      'trigger a: action 2 -> missing object "ghost"',
      'trigger a: action 3 -> objective "obj_x" that no trigger adds',
      "{vars.unset} is read, but no trigger sets it",
    ]);
  });

  it("accepts a proven kill-counter chain", () => {
    const r = withTriggers(
      trig("start", { eventId: 8 }, [
        { delay: 0, gameEvent: { eventId: 45, id: "kills", value: "0" } },
        { delay: 0, gameEvent: { eventId: 15, type: 27, id: "obj_1", text: "Kill 5", maxProgress: 5, bAutoComplete: true } },
      ]),
      trig("kill", { eventId: 24, type: 50, team: 1 }, [
        { delay: 0, gameEvent: { eventId: 45, id: "kills", value: "{vars.kills + 1}" } },
        { delay: 0, gameEvent: { eventId: 15, type: 28, id: "obj_1", progress: "{vars.kills}" } },
      ]),
      trig("done", { eventId: 15, type: 28, id: "obj_1", bComplete: true }, [{ delay: 0, gameEvent: { eventId: 41, id: "start" } }]),
    );
    expect(errorsOf(r)).toEqual([]);
  });

  it("reads var names out of nested strings", () => {
    expect([...varsRead([{ a: ["x {vars.one + vars.two_2}"], b: { c: "{vars.three || 0}" } }])]).toEqual(["one", "two_2", "three"]);
  });
});
