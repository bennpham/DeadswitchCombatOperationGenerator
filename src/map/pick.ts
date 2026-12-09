// A point the user picks on the preview, snapped to the nearest spot a player can reach.

import type { Vec2 } from "../core/types";
import { type MapAnalysis, yAt } from "./analyze";
import type { Spot } from "./placement";

/** Keep this far from a floor's ends, like the Placer's default margin. */
const MARGIN = 24;

/**
 * The reachable floor spot closest to `p` (map pixels, origin at the centre, y down), or null when
 * no reachable floor is within `maxDistance`.
 */
export function nearestReachableSpot(analysis: MapAnalysis, p: Vec2, maxDistance = Infinity): Spot | null {
  let best: Spot | null = null;
  let bestD = maxDistance;
  for (const floor of analysis.floors) {
    if (!analysis.reachable.has(floor.index) || floor.x2 - floor.x1 < MARGIN * 2 + 8) continue;
    const x = Math.max(floor.x1 + MARGIN, Math.min(floor.x2 - MARGIN, p.x));
    const surfaceY = yAt(floor, x);
    const d = Math.hypot(x - p.x, surfaceY - p.y);
    if (d < bestD) {
      bestD = d;
      best = { floor, x, surfaceY };
    }
  }
  return best;
}
