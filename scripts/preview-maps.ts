// Renders the floor/reachability analysis of every stock map to out/maps/<id>.svg/.png.
// Usage: npx tsx scripts/preview-maps.ts [mapId...]

import path from "node:path";
import { ROOT, loadMap, loadMapIndex, writePreview } from "../cli/data";
import { analyzeMap } from "../src/map/analyze";
import { renderSvg } from "../src/preview/svg";

const wanted = process.argv.slice(2);
const ids = wanted.length > 0 ? wanted : loadMapIndex().map((m) => m.id);

for (const id of ids) {
  const map = loadMap(id);
  const t = performance.now();
  const analysis = analyzeMap(map, map.teamSpawns[0]);
  const ms = (performance.now() - t).toFixed(0);
  const total = analysis.floors.reduce((s, f) => s + (f.x2 - f.x1), 0);
  const reach = analysis.floors.filter((f) => analysis.reachable.has(f.index)).reduce((s, f) => s + (f.x2 - f.x1), 0);
  console.log(
    `${id.padEnd(16)} floors ${String(analysis.floors.length).padStart(4)}  reachable ${String(analysis.reachable.size).padStart(4)}  ` +
      `length ${((100 * reach) / Math.max(1, total)).toFixed(0).padStart(3)}%  spawnFloors ${analysis.spawnFloors.length}  ${ms} ms`,
  );
  await writePreview(renderSvg(map, analysis), path.join(ROOT, "out", "maps", id));
}
