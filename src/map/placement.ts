// Picks spots on reachable floors with spacing rules.

import type { Rng } from "../core/rng";
import type { Vec2 } from "../core/types";
import { type Floor, type MapAnalysis, yAt } from "./analyze";
import { pointSegmentDistance } from "./geometry";

export interface Spot {
  floor: Floor;
  x: number;
  /** Surface height at x (objects go `offset` px above this). */
  surfaceY: number;
}

export interface PlaceOptions {
  /** Only flat floors (turrets, crates). */
  flatOnly?: boolean;
  /** Floor must be at least this long. */
  minFloorLength?: number;
  /** Keep this far from the floor's ends. */
  margin?: number;
  /** Hard minimum distances from points (e.g. the player spawn). */
  awayFrom?: readonly { point: Vec2; distance: number }[];
  /** Hard maximum distance from a point (e.g. allies near the spawn). */
  near?: { point: Vec2; distance: number };
  /** Minimum distance to other spots in the same group. */
  spacing?: number;
  group: string;
  /** Extra weight multiplier per floor (default 1). */
  weight?: (f: Floor) => number;
  /** Restrict to these floors. */
  floors?: readonly Floor[];
}

/** Everything placed keeps at least this much room from everything else. */
const GLOBAL_SPACING = 40;
const ATTEMPTS = 80;

export class Placer {
  private readonly placed: { p: Vec2; group: string }[] = [];
  readonly reachableFloors: Floor[];

  constructor(
    private readonly analysis: MapAnalysis,
    private readonly rng: Rng,
  ) {
    this.reachableFloors = analysis.floors.filter((f) => analysis.reachable.has(f.index));
  }

  place(opts: PlaceOptions): Spot | null {
    const margin = opts.margin ?? 24;
    const minLen = Math.max(opts.minFloorLength ?? 0, margin * 2 + 8);
    const near = opts.near;
    const pool = (opts.floors ?? this.reachableFloors).filter(
      (f) =>
        this.analysis.reachable.has(f.index) &&
        f.x2 - f.x1 >= minLen &&
        !(opts.flatOnly && f.sloped) &&
        // With `near`, only floors that come within range (otherwise a small target area gets
        // drowned out by the rest of the map and every attempt misses).
        (!near || pointSegmentDistance(near.point, { x: f.x1, y: f.y1 }, { x: f.x2, y: f.y2 }) <= near.distance),
    );
    const weighted = pool
      .map((f) => [f, (f.x2 - f.x1) * (opts.weight?.(f) ?? 1)] as const)
      .filter(([, w]) => w > 0);
    if (weighted.length === 0) return null;

    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const floor = this.rng.weighted(weighted);
      const x = this.rng.float(floor.x1 + margin, floor.x2 - margin);
      const surfaceY = yAt(floor, x);
      const p = { x, y: surfaceY };
      if (opts.awayFrom?.some((a) => dist(a.point, p) < a.distance)) continue;
      if (opts.near && dist(opts.near.point, p) > opts.near.distance) continue;
      const crowded = this.placed.some(
        (o) => dist(o.p, p) < (o.group === opts.group ? Math.max(opts.spacing ?? 0, GLOBAL_SPACING) : GLOBAL_SPACING),
      );
      if (crowded) continue;
      this.placed.push({ p, group: opts.group });
      return { floor, x, surfaceY };
    }
    return null;
  }
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
