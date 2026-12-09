import { describe, expect, it } from "vitest";
import { analyzeMap, yAt } from "../src/map/analyze";
import { nearestReachableSpot } from "../src/map/pick";
import { dropMap, testMap } from "./fixtures";

function floorsOf(withLadder: boolean) {
  const map = testMap({ withLadder });
  const a = analyzeMap(map, map.teamSpawns[0]);
  const byShape = (id: string) => a.floors.filter((f) => f.shapeId === id);
  const reachable = (id: string) => byShape(id).some((f) => a.reachable.has(f.index));
  return { a, byShape, reachable };
}

describe("analyzeMap", () => {
  it("finds the ground under the spawn", () => {
    const { a, byShape } = floorsOf(true);
    expect(a.spawnFloors.length).toBeGreaterThan(0);
    expect(a.spawnFloors.every((i) => a.floors[i]!.shapeId === "ground")).toBe(true);
    expect(byShape("ground")[0]!.y1).toBe(480);
  });

  it("splits the ground at the wall, and the far side is out of reach", () => {
    const { a, byShape } = floorsOf(true);
    const ground = byShape("ground");
    expect(ground.length).toBe(2);
    const [near, far] = [...ground].sort((p, q) => p.x1 - q.x1);
    expect(near!.x2).toBeLessThan(1480);
    expect(far!.x1).toBeGreaterThan(1520);
    expect(a.reachable.has(near!.index)).toBe(true);
    expect(a.reachable.has(far!.index)).toBe(false);
  });

  it("reaches the platform only by its ladder", () => {
    expect(floorsOf(true).reachable("platform")).toBe(true);
    expect(floorsOf(false).reachable("platform")).toBe(false);
  });

  it("never reaches the floating ledge", () => {
    const { byShape, reachable } = floorsOf(true);
    expect(byShape("sky").length).toBe(1);
    expect(reachable("sky")).toBe(false);
  });

  it("ignores the wall's 40px top (too short to stand on)", () => {
    expect(floorsOf(true).byShape("wall").length).toBe(0);
  });

  it("treats drops as one-way: reachable, but no way back", () => {
    const map = dropMap();
    const a = analyzeMap(map, map.teamSpawns[0]);
    const low = a.floors.find((f) => f.shapeId === "low")!;
    const high = a.floors.find((f) => f.shapeId === "high")!;
    expect(a.reachable.has(low.index)).toBe(true);
    expect(a.canReturn.has(low.index)).toBe(false);
    expect(a.canReturn.has(high.index)).toBe(true);
  });
});

describe("nearestReachableSpot", () => {
  it("snaps a point to the closest reachable floor, away from its ends", () => {
    const map = testMap();
    const a = analyzeMap(map, map.teamSpawns[0]);
    const floor = a.floors.find((f) => a.reachable.has(f.index))!;
    const spot = nearestReachableSpot(a, { x: floor.x1 - 500, y: floor.y1 - 10 })!;
    expect(a.reachable.has(spot.floor.index)).toBe(true);
    expect(spot.surfaceY).toBeCloseTo(yAt(spot.floor, spot.x));
    expect(spot.x).toBeGreaterThanOrEqual(spot.floor.x1 + 24);
    expect(nearestReachableSpot(a, { x: 0, y: -100000 }, 50)).toBeNull();
  });
});
