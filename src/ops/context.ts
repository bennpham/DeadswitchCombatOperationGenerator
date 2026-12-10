import type { IdGen } from "../core/ids";
import type { Rng } from "../core/rng";
import type { MapObject, Rect } from "../core/types";
import type { FLOOR_OFFSET } from "../catalog/offsets";
import type { Floor, MapAnalysis } from "../map/analyze";
import type { Placer, Spot } from "../map/placement";
import type { MarkerKind } from "../preview/svg";
import type { Trigger } from "./triggers";

export type Difficulty = 1 | 2 | 3 | 4 | 5;

/** Record of one object the generator placed, used by validation and the preview. */
export interface Placement {
  id: string;
  kind: MarkerKind;
  floorIndex: number;
  /** Distance of the object's centre above the floor surface. */
  offset: number;
  label?: string;
  /** Made by a hand-added recipe (its main trigger id): it goes when the recipe is removed. */
  owner?: string;
}

/** A position a trigger spawns something at (not a map object), for validation and preview. */
export interface SpawnPoint {
  x: number;
  y: number;
  floorIndex: number;
  offset: number;
  label: string;
}

export interface BuildContext {
  rng: Rng;
  ids: IdGen;
  analysis: MapAnalysis;
  placer: Placer;
  spawn: Rect;
  mapWidth: number;
  difficulty: Difficulty;
  /** Total length (px) of reachable floor: a proxy for how big the playable area is. */
  playableLength: number;
  objects: MapObject[];
  placements: Placement[];
  triggers: Trigger[];
  spawnPoints: SpawnPoint[];
}

/** Put a prepared object on a spot and record it. */
export function addAt(
  ctx: BuildContext,
  spot: Spot,
  offsetKind: keyof typeof FLOOR_OFFSET,
  offsets: typeof FLOOR_OFFSET,
  fields: Record<string, unknown>,
  kind: MarkerKind,
  label?: string,
): MapObject {
  const offset = offsets[offsetKind];
  const id = ctx.ids.object();
  const obj: MapObject = {
    ...structuredClone(fields),
    type: String(fields.type),
    id,
    position: { x: round(spot.x), y: round(spot.surfaceY - offset) },
    angle: 0,
    layer: 2,
  };
  ctx.objects.push(obj);
  ctx.placements.push({ id, kind, floorIndex: spot.floor.index, offset, ...(label ? { label } : {}) });
  return obj;
}

/**
 * Placement weight that grows with distance from the player spawn (0.35 next to it, 1.35
 * from 4000 px away), so the fight builds as you advance.
 */
export function depthWeight(ctx: BuildContext): (f: Floor) => number {
  return (f) => 0.35 + Math.min(1, Math.abs((f.x1 + f.x2) / 2 - ctx.spawn.x) / 4000);
}

export function round(n: number): number {
  return Math.round(n * 100) / 100;
}
