import { describe, expect, it } from "vitest";
import { advancedView } from "../src/edit";
import { type GenerateParams, type GenerateResult, generateOperation } from "../src/generate";
import type { Trigger } from "../src/ops/triggers";
import { removeTrigger } from "../src/triggers/edit";
import { triggerViews } from "../src/triggers/view";
import { validateOperation } from "../src/validate";
import { testMap } from "./fixtures";

const base = { date: "2026-12-05T00:00:00.000Z", gameVersion: "0.1.21-beta.3" };
const gen = (p: Partial<GenerateParams> = {}): GenerateResult =>
  generateOperation({ ...base, map: testMap(), seed: 1, difficulty: 3, side: "left", ...p });
const valid = (r: GenerateResult) => expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
const triggersOf = (r: GenerateResult) => (r.envelope.data.map.triggers ?? []) as Trigger[];

describe("trigger view", () => {
  it("describes the generator's triggers in plain words", () => {
    const r = gen({ seed: 2, mission: "hostage", faction: "militia", ambushes: 1 });
    const views = triggerViews(r);
    expect(views.length).toBe(triggersOf(r).length);
    expect(advancedView(r).triggers).toEqual(views);
    const ambush = views.find((v) => v.id.startsWith("trigger_ambush_"))!;
    expect(ambush.origin).toBe("generated");
    expect(ambush.when).toMatch(/^When a player walks into zone /);
    expect(ambush.once).toBe(true);
    expect(ambush.confidence).toBe("verified");
    expect(ambush.position).toBeDefined();
    expect(ambush.actions[0]!.label).toBe("On-screen message");
    expect(ambush.actions.slice(1).every((a) => a.label === "Spawn an object" && a.detail.startsWith("enemy "))).toBe(true);
  });
});

describe("removeTrigger", () => {
  it("takes out the trigger, its zone and its spawn points, and stays valid", () => {
    const r = gen({ seed: 2, mission: "hostage", faction: "militia", ambushes: 2 });
    const ambush = triggersOf(r).find((t) => t.id.startsWith("trigger_ambush_"))!;
    const zone = r.envelope.data.map.objects.find((o) => o.playerCollideTriggerId === ambush.id)!;
    const after = removeTrigger(r, ambush.id);
    valid(after);
    expect(triggersOf(after).some((t) => t.id === ambush.id)).toBe(false);
    expect(after.envelope.data.map.objects.some((o) => o.id === zone.id)).toBe(false);
    expect(after.summary.ambushes.zones).toBe(r.summary.ambushes.zones - 1);
    expect(after.summary.edits).toBe(1);
    // The original is untouched (undo).
    expect(triggersOf(r).some((t) => t.id === ambush.id)).toBe(true);
  });

  it("unlinks a hostage's reinforcements", () => {
    const r = gen({ seed: 2, mission: "hostage", faction: "militia" });
    const t = triggersOf(r).find((x) => x.id.startsWith("trigger_hostage_"))!;
    const after = removeTrigger(r, t.id);
    valid(after);
    expect(after.envelope.data.map.objects.some((o) => o.interactTriggerId === t.id)).toBe(false);
    expect(after.summary.hostages!.reinforcements).toBeLessThan(r.summary.hostages!.reinforcements);
  });

  it("throws on a missing trigger", () => {
    expect(() => removeTrigger(gen(), "nope")).toThrow('No trigger "nope"');
  });
});
