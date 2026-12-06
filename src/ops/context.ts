import type { IdGen } from "../core/ids";
import type { Rng } from "../core/rng";
import type { MapObject, Rect } from "../core/types";
import type { FLOOR_OFFSET } from "../catalog/offsets";
import type { MapAnalysis } from "../map/analyze";
import type { Placer, Spot } from "../map/placement";
import type { MarkerKind } from "../preview/svg";

export type Difficulty = 1 | 2 | 3 | 4 | 5;

/** Record of one object the generator placed, used by validation and the preview. */
export interface Placement {
  id: string;
  kind: MarkerKind;
  floorIndex: number;
  /** Distance of the object's centre above the floor surface. */
  offset: number;
  label?: string;
}

export interface BuildContext {
  rng: Rng;
  ids: IdGen;
  analysis: MapAnalysis;
  placer: Placer;
  spawn: Rect;
  difficulty: Difficulty;
  /** Total length (px) of reachable floor: a proxy for how big the playable area is. */
  playableLength: number;
  objects: MapObject[];
  placements: Placement[];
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

export function round(n: number): number {
  return Math.round(n * 100) / 100;
}
