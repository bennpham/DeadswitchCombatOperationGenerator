// Turns a map's collision rectangles into walkable surfaces and works out which ones a
// player can reach from the spawn. Everything the generator places goes on a reachable
// surface, so an elimination op can always be finished.

import type { DscMap, LadderObject, MapObject, Rect, ShapeObject, Vec2 } from "../core/types";
import {
  type Box,
  type Solid,
  boxesOverlap,
  isAxisAligned,
  isCollisionShape,
  isShape,
  pointSegmentDistance,
  quadIntersectsBox,
  toSolid,
  topEdge,
} from "./geometry";
import { DEFAULT_MOVEMENT, type Movement } from "./movement";

/**
 * A strip a character can stand on, from (x1, y1) to (x2, y2). Flat floors have
 * y1 === y2; sloped ones come from rotated shapes (ramps, ship decks).
 */
export interface Floor {
  index: number;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  sloped: boolean;
  platform: boolean;
  shapeId: string;
  /** Inside an indoor zone (a layer-7 `wall` rectangle). */
  indoor: boolean;
}

export interface MapAnalysis {
  floors: Floor[];
  solids: Solid[];
  /** Floor indexes a player can reach from the spawn. */
  reachable: Set<number>;
  /**
   * Floor indexes a player can get BACK to the spawn from. Drops are one-way, so this can
   * be smaller than `reachable`. Hostages must sit on floors in both sets.
   */
  canReturn: Set<number>;
  /** Floor indexes under the player spawn. */
  spawnFloors: number[];
  movement: Movement;
}

/** Surface height at x (clamped to the floor's ends). */
export function yAt(f: Floor, x: number): number {
  if (!f.sloped || f.x2 === f.x1) return f.y1;
  const t = Math.max(0, Math.min(1, (x - f.x1) / (f.x2 - f.x1)));
  return f.y1 + t * (f.y2 - f.y1);
}

const SAMPLE_STEP = 8;
const HALF_BODY = 12;
/** Steeper than this (radians) is a wall, not something you walk up. */
const MAX_SLOPE = 0.8;
const LADDER_REACH_X = 80;

interface BlockOpts {
  ignorePlatforms?: boolean;
  ignore?: ReadonlySet<string>;
}

class SolidIndex {
  constructor(readonly solids: Solid[]) {}

  blocked(box: Box, opts: BlockOpts = {}): boolean {
    for (const s of this.solids) {
      if (opts.ignorePlatforms && s.platform) continue;
      if (opts.ignore?.has(s.id)) continue;
      if (!boxesOverlap(s.aabb, box)) continue;
      if (quadIntersectsBox(s.corners, box)) return true;
    }
    return false;
  }
}

function rectContains(o: MapObject, p: Vec2): boolean {
  const w = Number(o.width ?? 0);
  const h = Number(o.height ?? 0);
  return Math.abs(p.x - o.position.x) <= w / 2 && Math.abs(p.y - o.position.y) <= h / 2;
}

function extractFloors(
  map: DscMap,
  shapes: ShapeObject[],
  solids: Solid[],
  index: SolidIndex,
  waters: MapObject[],
  indoorZones: MapObject[],
  mv: Movement,
): Floor[] {
  const halfW = map.bounds.width / 2;
  const floors: Floor[] = [];
  shapes.forEach((s, i) => {
    const solid = solids[i]!;
    let a: Vec2;
    let b: Vec2;
    if (isAxisAligned(s)) {
      a = { x: solid.aabb.x1, y: solid.aabb.y1 };
      b = { x: solid.aabb.x2, y: solid.aabb.y1 };
    } else {
      [a, b] = topEdge(solid.corners);
      if (Math.abs(Math.atan2(b.y - a.y, b.x - a.x)) > MAX_SLOPE) return;
    }
    const surfaceY = (x: number) => (b.x === a.x ? a.y : a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y));
    const sloped = Math.abs(b.y - a.y) > 1;
    const self = new Set([s.id]);
    const x1 = Math.max(a.x, -halfW + HALF_BODY);
    const x2 = Math.min(b.x, halfW - HALF_BODY);
    // On a slope the surface rises within the body's width, so lift the test box a bit.
    const lift = sloped ? Math.abs((b.y - a.y) / (b.x - a.x)) * HALF_BODY + 2 : 2;

    let runStart: number | null = null;
    let runEnd = 0;
    const flush = () => {
      if (runStart !== null && runEnd - runStart >= mv.minFloor) {
        const mid = (runStart + runEnd) / 2;
        floors.push({
          index: floors.length,
          x1: runStart,
          x2: runEnd,
          y1: surfaceY(runStart),
          y2: surfaceY(runEnd),
          sloped,
          platform: solid.platform,
          shapeId: s.id,
          indoor: indoorZones.some((z) => rectContains(z, { x: mid, y: surfaceY(mid) - 10 })),
        });
      }
      runStart = null;
    };

    for (let x = x1 + SAMPLE_STEP / 2; x <= x2; x += SAMPLE_STEP) {
      const top = surfaceY(x);
      const box: Box = { x1: x - HALF_BODY, x2: x + HALF_BODY, y1: top - mv.clearance, y2: top - lift };
      const underwater = waters.some((w) => rectContains(w, { x, y: top - 10 }));
      if (!underwater && !index.blocked(box, { ignorePlatforms: true, ignore: self })) {
        if (runStart === null) runStart = Math.max(x1, x - SAMPLE_STEP / 2);
        runEnd = Math.min(x2, x + SAMPLE_STEP / 2);
      } else {
        flush();
      }
    }
    flush();
  });
  return floors;
}

/** Directed reachability graph over floors. */
function buildGraph(floors: Floor[], ladders: LadderObject[], index: SolidIndex, mv: Movement): number[][] {
  const edges: Set<number>[] = floors.map(() => new Set());
  const link = (from: number, to: number) => {
    if (from !== to) edges[from]!.add(to);
  };
  const ends = (f: Floor): [Vec2, Vec2] => [
    { x: f.x1, y: f.y1 },
    { x: f.x2, y: f.y2 },
  ];

  for (const A of floors) {
    const [a1, a2] = ends(A);
    for (const B of floors) {
      if (A === B) continue;
      const [b1, b2] = ends(B);
      // 1. Walkable seam: an end of A touches B's surface.
      if (pointSegmentDistance(a1, b1, b2) <= mv.contact || pointSegmentDistance(a2, b1, b2) <= mv.contact) {
        link(A.index, B.index);
        link(B.index, A.index);
        continue;
      }
      // 2. Jump up onto B. 3. Drop down onto B.
      if (canJumpUp(A, B, index, mv) || canDrop(A, B, index, mv)) link(A.index, B.index);
    }
  }

  // 4. Ladders connect every floor along their length, both ways.
  for (const l of ladders) {
    if (l.bBotOnly) continue;
    const top = l.position.y - l.height / 2;
    const bottom = l.position.y + l.height / 2;
    const lx = l.position.x;
    const touching = floors.filter((f) => {
      if (lx < f.x1 - LADDER_REACH_X || lx > f.x2 + LADDER_REACH_X) return false;
      const y = yAt(f, lx);
      return y >= top - 60 && y <= bottom + mv.jumpUp;
    });
    for (const f of touching) for (const g of touching) link(f.index, g.index);
  }

  return edges.map((s) => [...s]);
}

function canJumpUp(A: Floor, B: Floor, index: SolidIndex, mv: Movement): boolean {
  const ignoreA = new Set([A.shapeId]);
  const ignoreAB = new Set([A.shapeId, B.shapeId]);
  const attempts: { takeoff: number; landing: number }[] = [];
  // Approach B from its left and right ends.
  attempts.push({ takeoff: clamp(B.x1 - 16, A.x1 + 4, A.x2 - 4), landing: B.x1 + 16 });
  attempts.push({ takeoff: clamp(B.x2 + 16, A.x1 + 4, A.x2 - 4), landing: B.x2 - 16 });
  // Straight up through a one-way platform.
  const ox1 = Math.max(A.x1, B.x1);
  const ox2 = Math.min(A.x2, B.x2);
  if (B.platform && ox2 - ox1 >= 24) attempts.push({ takeoff: (ox1 + ox2) / 2, landing: (ox1 + ox2) / 2 });

  for (const { takeoff, landing } of attempts) {
    if (landing < B.x1 || landing > B.x2) continue;
    if (Math.abs(landing - takeoff) > mv.jumpGap) continue;
    const fromY = yAt(A, takeoff);
    const toY = yAt(B, landing);
    const dy = fromY - toY;
    if (dy <= 0 || dy > mv.jumpUp) continue;
    // Rising column: B is NOT ignored, so you can't jump up through a solid ledge from beneath.
    const rise: Box = { x1: takeoff - HALF_BODY, x2: takeoff + HALF_BODY, y1: toY - mv.jumpBody, y2: fromY - 8 };
    const across: Box = {
      x1: Math.min(takeoff, landing) - HALF_BODY,
      x2: Math.max(takeoff, landing) + HALF_BODY,
      y1: toY - mv.jumpBody,
      y2: toY - 8,
    };
    if (
      !index.blocked(rise, { ignorePlatforms: true, ignore: ignoreA }) &&
      !index.blocked(across, { ignorePlatforms: true, ignore: ignoreAB })
    ) {
      return true;
    }
  }
  return false;
}

function canDrop(A: Floor, B: Floor, index: SolidIndex, mv: Movement): boolean {
  const ignore = new Set([A.shapeId, B.shapeId]);
  // Drop through a one-way platform onto something below it.
  if (A.platform) {
    const ox1 = Math.max(A.x1, B.x1);
    const ox2 = Math.min(A.x2, B.x2);
    if (ox2 - ox1 >= 24) {
      const x = (ox1 + ox2) / 2;
      const from = yAt(A, x);
      const to = yAt(B, x);
      if (to > from + 4) {
        const column: Box = { x1: x - HALF_BODY, x2: x + HALF_BODY, y1: from + 2, y2: to - 8 };
        if (!index.blocked(column, { ignorePlatforms: true, ignore })) return true;
      }
    }
  }
  // Walk off either end of A and fall onto B.
  for (const dir of [1, -1] as const) {
    const edge = dir === 1 ? A.x2 : A.x1;
    const fromY = dir === 1 ? A.y2 : A.y1;
    const out = edge + dir * 16;
    const landing = dir === 1 ? Math.max(B.x1 + 8, out) : Math.min(B.x2 - 8, out);
    if (landing < B.x1 || landing > B.x2) continue;
    if (Math.abs(landing - edge) > mv.dropReach) continue;
    const toY = yAt(B, landing);
    if (toY <= fromY + 4) continue;
    const step: Box = {
      x1: Math.min(edge, landing) - HALF_BODY,
      x2: Math.max(edge, landing) + HALF_BODY,
      y1: fromY - mv.jumpBody,
      y2: fromY - 8,
    };
    const fall: Box = { x1: landing - HALF_BODY, x2: landing + HALF_BODY, y1: fromY - mv.jumpBody, y2: toY - 8 };
    if (!index.blocked(step, { ignorePlatforms: true, ignore }) && !index.blocked(fall, { ignorePlatforms: true, ignore })) {
      return true;
    }
  }
  return false;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Floors directly under a spawn rectangle (the closest surfaces below its top). */
export function floorsUnder(rect: Rect, floors: Floor[]): number[] {
  const left = rect.x - rect.width / 2;
  const right = rect.x + rect.width / 2;
  const top = rect.y - rect.height / 2 - 20;
  const candidates = floors.filter((f) => f.x2 > left && f.x1 < right && yAt(f, clamp(rect.x, f.x1, f.x2)) >= top);
  if (candidates.length === 0) return [];
  const nearest = Math.min(...candidates.map((f) => yAt(f, clamp(rect.x, f.x1, f.x2))));
  return candidates.filter((f) => yAt(f, clamp(rect.x, f.x1, f.x2)) - nearest <= 60).map((f) => f.index);
}

export function analyzeMap(map: DscMap, spawn: Rect, mv: Movement = DEFAULT_MOVEMENT): MapAnalysis {
  const shapes = map.objects.filter(isShape).filter(isCollisionShape);
  const solids = shapes.map(toSolid);
  const index = new SolidIndex(solids);
  const waters = map.objects.filter((o) => o.type === "water");
  const indoorZones = map.objects.filter((o) => o.type === "wall");
  const ladders = map.objects.filter((o): o is LadderObject => o.type === "ladder");

  const floors = extractFloors(map, shapes, solids, index, waters, indoorZones, mv);
  const graph = buildGraph(floors, ladders, index, mv);

  const spawnFloors = floorsUnder(spawn, floors);
  const reachable = search(spawnFloors, graph);
  const reverse: number[][] = floors.map(() => []);
  graph.forEach((targets, from) => {
    for (const to of targets) reverse[to]!.push(from);
  });
  const canReturn = search(spawnFloors, reverse);
  return { floors, solids, reachable, canReturn, spawnFloors, movement: mv };
}

/** Breadth-first search: every node reachable from `start`. */
function search(start: readonly number[], graph: readonly (readonly number[])[]): Set<number> {
  const seen = new Set<number>(start);
  const queue = [...start];
  while (queue.length > 0) {
    const n = queue.shift()!;
    for (const m of graph[n] ?? []) {
      if (!seen.has(m)) {
        seen.add(m);
        queue.push(m);
      }
    }
  }
  return seen;
}
