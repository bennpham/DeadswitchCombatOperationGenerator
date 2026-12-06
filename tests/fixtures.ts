import type { DscMap, MapObject } from "../src/core/types";

/** A tiny hand-made map with known answers:
 *  - ground (top y=480) from x=-2000 to 2000, split by a tall wall at x=1500
 *  - a one-way platform (top y=295, x 200..800) reachable only by a ladder
 *  - a floating ledge high in the sky (unreachable)
 */
export function testMap(opts: { withLadder?: boolean } = {}): DscMap {
  const objects: MapObject[] = [
    shape("ground", 0, 500, 4000, 40),
    shape("platform", 500, 300, 600, 10, { bPlatform: true }),
    shape("sky", -500, -300, 400, 40),
    shape("wall", 1500, 330, 40, 300),
    { type: "decoration", id: "deco", position: { x: 0, y: 0 }, texture: "hexagons/map", layer: 0 },
  ];
  if (opts.withLadder ?? true) {
    objects.push({ type: "ladder", id: "lad1", position: { x: 230, y: 350 }, height: 260, direction: 1, layer: 2 });
  }
  return {
    id: "map_fixture",
    name: "Fixture",
    desc: "",
    bounds: { width: 4000, height: 2000 },
    layers: [],
    ambience: "amb_generic",
    weather: "",
    minimapScaleRatio: 0.1,
    tacticalCrate: { x: 0, y: 400 },
    teamSpawns: [
      { x: -1600, y: 400, width: 300, height: 120 },
      { x: 1000, y: 400, width: 300, height: 120 },
    ],
    spawns: [],
    flags: {
      domination: [p(-1000), p(0), p(1000)],
      capture_the_flag: [p(-1500), p(1000)],
      headquarters: [p(-1000), p(0), p(1000)],
      frontline: [p(-1500), p(-750), p(0), p(500), p(1000)],
    },
    bombs: {
      destruction: [
        { x: -1200, y: 440, team: 0 },
        { x: -800, y: 440, team: 0 },
        { x: 800, y: 440, team: 1 },
        { x: 1200, y: 440, team: 1 },
      ],
      demolition: [p(-500), p(0), p(500)],
    },
    objects,
  };
}

/** High ledge (top y=280, the spawn) dropping 200 px onto low ground with no way back up. */
export function dropMap(): DscMap {
  const map = testMap({ withLadder: false });
  map.objects = [shape("high", -1000, 300, 2000, 40), shape("low", 1000, 500, 2000, 40)];
  map.teamSpawns = [
    { x: -1600, y: 200, width: 300, height: 120 },
    { x: 1600, y: 400, width: 300, height: 120 },
  ];
  return map;
}

function p(x: number) {
  return { x, y: 440 };
}

function shape(id: string, x: number, y: number, width: number, height: number, extra: Record<string, unknown> = {}): MapObject {
  return { type: "shape", id, position: { x, y }, width, height, texture: "white", bHidden: true, angle: 0, layer: 1, ...extra };
}
