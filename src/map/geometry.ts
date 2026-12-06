import type { MapObject, ShapeObject, Vec2 } from "../core/types";

/** Axis-aligned box, y pointing down (y1 < y2 means y1 is higher on screen). */
export interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** A collision shape reduced to what the analysis needs. */
export interface Solid {
  id: string;
  corners: [Vec2, Vec2, Vec2, Vec2];
  aabb: Box;
  platform: boolean;
}

export function isShape(o: MapObject): o is ShapeObject {
  return o.type === "shape";
}

/** True if the shape is something you can stand on / bump into. */
export function isCollisionShape(s: ShapeObject): boolean {
  if (s.isSensor || s.bDisableCollisions) return false;
  if (s.material === 5) return false; // water
  if (typeof s.texture === "string" && s.texture.includes("water")) return false;
  return s.width > 0 && s.height > 0;
}

export function shapeCorners(s: ShapeObject): [Vec2, Vec2, Vec2, Vec2] {
  const scale = Math.abs(s.scale ?? 1);
  const hw = (s.width * scale) / 2;
  const hh = (s.height * scale) / 2;
  const a = s.angle ?? 0;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const { x, y } = s.position;
  const rot = (dx: number, dy: number): Vec2 => ({ x: x + dx * cos - dy * sin, y: y + dx * sin + dy * cos });
  return [rot(-hw, -hh), rot(hw, -hh), rot(hw, hh), rot(-hw, hh)];
}

export function aabbOf(points: readonly Vec2[]): Box {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of points) {
    x1 = Math.min(x1, p.x);
    y1 = Math.min(y1, p.y);
    x2 = Math.max(x2, p.x);
    y2 = Math.max(y2, p.y);
  }
  return { x1, y1, x2, y2 };
}

export function toSolid(s: ShapeObject): Solid {
  const corners = shapeCorners(s);
  return { id: s.id, corners, aabb: aabbOf(corners), platform: s.bPlatform === true };
}

/** Is the shape's rotation a multiple of 90 degrees (so its AABB is exact)? */
export function isAxisAligned(s: ShapeObject, tolerance = 0.02): boolean {
  const a = Math.abs(s.angle ?? 0) % (Math.PI / 2);
  return a < tolerance || Math.PI / 2 - a < tolerance;
}

export function boxesOverlap(a: Box, b: Box): boolean {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

/** Separating-axis test between a convex quad and an axis-aligned box. */
export function quadIntersectsBox(quad: readonly Vec2[], box: Box): boolean {
  const boxPts: Vec2[] = [
    { x: box.x1, y: box.y1 },
    { x: box.x2, y: box.y1 },
    { x: box.x2, y: box.y2 },
    { x: box.x1, y: box.y2 },
  ];
  const axes: Vec2[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }];
  for (let i = 0; i < 2; i++) {
    const p = quad[i]!;
    const q = quad[i + 1]!;
    axes.push({ x: -(q.y - p.y), y: q.x - p.x });
  }
  for (const axis of axes) {
    let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
    for (const p of quad) {
      const d = p.x * axis.x + p.y * axis.y;
      minA = Math.min(minA, d);
      maxA = Math.max(maxA, d);
    }
    for (const p of boxPts) {
      const d = p.x * axis.x + p.y * axis.y;
      minB = Math.min(minB, d);
      maxB = Math.max(maxB, d);
    }
    if (maxA <= minB || maxB <= minA) return false;
  }
  return true;
}

export function pointSegmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * The walkable top edge of a rotated shape: the edge whose outward normal points most
 * upward. Returned left-to-right. Used for ramps.
 */
export function topEdge(corners: readonly Vec2[]): [Vec2, Vec2] {
  const cx = corners.reduce((s, p) => s + p.x, 0) / corners.length;
  const cy = corners.reduce((s, p) => s + p.y, 0) / corners.length;
  let best: [Vec2, Vec2] | null = null;
  let bestUp = Infinity;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % corners.length]!;
    const midY = (a.y + b.y) / 2 - cy;
    const midX = (a.x + b.x) / 2 - cx;
    // Normalised vertical component of the edge midpoint direction ~ outward normal.
    const up = midY / Math.hypot(midX, midY);
    if (up < bestUp) {
      bestUp = up;
      best = [a, b];
    }
  }
  const [a, b] = best!;
  return a.x <= b.x ? [a, b] : [b, a];
}
