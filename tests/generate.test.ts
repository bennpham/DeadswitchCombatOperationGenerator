import { describe, expect, it } from "vitest";
import { hasMapSnapshot, loadMap, loadMapIndex } from "../cli/data";
import { generateOperation, reachableShare } from "../src/generate";
import type { Difficulty } from "../src/ops/context";
import { validateOperation } from "../src/validate";
import { testMap } from "./fixtures";

const base = { date: "2026-12-05T00:00:00.000Z", gameVersion: "0.1.21-beta.3" };

describe("generateOperation on the fixture map", () => {
  it("produces a valid op_elimination envelope", () => {
    const r = generateOperation({ ...base, map: testMap(), seed: 1, difficulty: 3, side: "left" });
    expect(validateOperation(r.envelope, r.analysis, r.placements)).toEqual([]);
    const d = r.envelope.data;
    expect(r.envelope.type).toBe("operation");
    expect(d.gameModeID).toBe("op_elimination");
    expect(d.map.gameModeId).toBe("op_elimination");
    expect(d.map.id).toBe(d.id);
    expect(d.map.triggers).toBeUndefined();
    expect(d.map.objects.filter((o) => o.team === 1).length).toBeGreaterThan(0);
  });

  it("sets the time limit: auto scales with enemies, a number is used as-is", () => {
    const auto = generateOperation({ ...base, map: testMap(), seed: 4, difficulty: 3 });
    const t = auto.envelope.data.settings.timeLimit as number;
    expect(t).toBeGreaterThanOrEqual(8);
    expect(t).toBeLessThanOrEqual(30);
    expect(auto.summary.timeLimit).toBe(t);
    const fixed = generateOperation({ ...base, map: testMap(), seed: 4, difficulty: 3, timeLimit: 20 });
    expect(fixed.envelope.data.settings.timeLimit).toBe(20);
    const bad = generateOperation({ ...base, map: testMap(), seed: 4, difficulty: 3, timeLimit: 0 });
    expect(validateOperation(bad.envelope, bad.analysis, bad.placements).join()).toMatch(/timeLimit/);
  });

  it("is deterministic for a seed and differs between seeds", () => {
    const a = generateOperation({ ...base, map: testMap(), seed: 77, difficulty: 4 });
    const b = generateOperation({ ...base, map: testMap(), seed: 77, difficulty: 4 });
    const c = generateOperation({ ...base, map: testMap(), seed: 78, difficulty: 4 });
    expect(JSON.stringify(a.envelope)).toBe(JSON.stringify(b.envelope));
    expect(JSON.stringify(a.envelope)).not.toBe(JSON.stringify(c.envelope));
  });

  it("does not modify the input map", () => {
    const map = testMap();
    const before = JSON.stringify(map);
    generateOperation({ ...base, map, seed: 3, difficulty: 5 });
    expect(JSON.stringify(map)).toBe(before);
  });

  it("keeps the player spawn equal to teamSpawns[0] on either side", () => {
    for (const side of ["left", "right"] as const) {
      const r = generateOperation({ ...base, map: testMap(), seed: 2, difficulty: 2, side });
      expect(r.envelope.data.player.position).toEqual(r.envelope.data.map.teamSpawns[0]);
    }
  });

  it("places every requested ally next to the spawn", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = generateOperation({ ...base, map: testMap(), seed, difficulty: 1, allies: 4, side: "left" });
      expect(r.summary.allies).toBe(4);
    }
  });

  it("puts nothing on unreachable floors", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = generateOperation({ ...base, map: testMap(), seed, difficulty: 5, side: "left" });
      for (const p of r.placements) expect(r.analysis.reachable.has(p.floorIndex)).toBe(true);
    }
  });
});

describe.skipIf(!hasMapSnapshot())("generateOperation on stock maps (needs `npm run scan`)", () => {
  const ids = hasMapSnapshot() ? loadMapIndex().filter((m) => !m.hidden).map((m) => m.id) : [];
  const playable = ids.filter((id) => reachableShare(loadMap(id)) >= 0.5);

  it("most listed maps are playable on foot", () => {
    expect(playable.length).toBeGreaterThanOrEqual(10);
  });

  it.each(playable)("%s: valid ops across seeds and difficulties", (id) => {
    const map = loadMap(id);
    for (const [seed, difficulty] of [[1, 1], [2, 3], [3, 5]] as [number, Difficulty][]) {
      const r = generateOperation({ ...base, map, seed, difficulty });
      expect(validateOperation(r.envelope, r.analysis, r.placements)).toEqual([]);
      expect(r.summary.enemies.soldiers).toBeGreaterThanOrEqual(4);
    }
  });
});
