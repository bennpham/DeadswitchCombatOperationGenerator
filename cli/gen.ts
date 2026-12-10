// Generate random operations.
//
//   npm run gen -- [--mission elimination|hostage|assassination|sabotage|mission|random]
//                  (mission: the editor's scripted Mission mode, won when every enemy is dead
//                  until objectives are added in the app; random never picks it)
//                  [--bombs N] [--defend-time auto|seconds]
//                  [--time day|dusk|blackout|random] [--weather map|clear|rain|snow|desert|forest|random] [--hostages N] [--reinforcements grab|zone|off]
//                  [--ambushes auto|0-5] [--enemy-health 1] [--ally-health 1]
//                  [--map map_warehouse|random] [--difficulty 1-5] [--faction militia|spetsnaz|opfor|zombies|chickens|random]
//                  [--role assault|cqb|marksman|support|demolitions|scavenger|random] [--allies 2]
//                  [--side left|right|random] [--time-limit auto|minutes]
//                  [--seed 123] [--count 1] [--out out] [--no-preview]
//
// Writes out/<Operation_Name>_<seed>.json (open it with the in-game editor's Load File) plus a
// preview .svg/.png showing where everything was placed. `npm run web` does the same in a browser.

import fs from "node:fs";
import path from "node:path";
import { randomInt } from "node:crypto";
import { parseArgs } from "node:util";
import { GAME_VERSION } from "../src/catalog/items.generated";
import { operationFileName, previewMarkers, previewTitle, summaryLines } from "../src/describe";
import { generateOperation } from "../src/generate";
import { OPTION_DEFAULTS, type OptionValues, mapForSeed, parseOptions } from "../src/options";
import { renderSvg } from "../src/preview/svg";
import { validateOperation } from "../src/validate";
import { ROOT, loadMap, randomMapPool, writePreview } from "./data";

const D = OPTION_DEFAULTS;
const { values } = parseArgs({
  options: {
    mission: { type: "string", default: D.mission },
    hostages: { type: "string", default: D.hostages },
    bombs: { type: "string", default: D.bombs },
    time: { type: "string", default: D.time },
    weather: { type: "string", default: D.weather },
    "defend-time": { type: "string", default: D["defend-time"] },
    reinforcements: { type: "string", default: D.reinforcements },
    ambushes: { type: "string", default: D.ambushes },
    "enemy-health": { type: "string", default: D["enemy-health"] },
    "ally-health": { type: "string", default: D["ally-health"] },
    map: { type: "string", default: D.map },
    difficulty: { type: "string", default: D.difficulty },
    faction: { type: "string", default: D.faction },
    role: { type: "string", default: D.role },
    allies: { type: "string", default: D.allies },
    side: { type: "string", default: D.side },
    "time-limit": { type: "string", default: D["time-limit"] },
    seed: { type: "string" },
    count: { type: "string", default: "1" },
    out: { type: "string", default: "out" },
    "no-preview": { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (values.help) {
  const src = fs.readFileSync(new URL(import.meta.url), "utf8");
  console.log(src.split("\n").filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n"));
  process.exit(0);
}

const options: OptionValues = {
  mission: values.mission,
  map: values.map,
  difficulty: values.difficulty,
  faction: values.faction,
  role: values.role,
  allies: values.allies,
  side: values.side,
  hostages: values.hostages,
  bombs: values.bombs,
  "defend-time": values["defend-time"],
  reinforcements: values.reinforcements,
  ambushes: values.ambushes,
  "enemy-health": values["enemy-health"],
  "ally-health": values["ally-health"],
  time: values.time,
  weather: values.weather,
  "time-limit": values["time-limit"],
};
const parsed = parseOptions(options);
if (!parsed.ok) fail(parsed.errors.map((e) => `--${e.key} ${e.message}`).join("\n"));

const count = Number(values.count);
if (!Number.isInteger(count) || count < 1) fail("--count must be a positive integer");
const firstSeed = values.seed !== undefined ? Number(values.seed) : randomInt(1, 2 ** 31);
if (!Number.isInteger(firstSeed)) fail("--seed must be an integer");

const outDir = path.resolve(ROOT, values.out);
fs.mkdirSync(outDir, { recursive: true });

for (let i = 0; i < count; i++) {
  const seed = firstSeed + i;
  // Map choice uses the seed too, so a seed reproduces the whole op.
  const mapId = parsed.map === "random" ? mapForSeed(randomMapPool(), seed) : parsed.map;
  const result = generateOperation({
    ...parsed.params,
    map: loadMap(mapId),
    seed,
    date: new Date().toISOString(),
    gameVersion: GAME_VERSION,
  });

  const errors = validateOperation(result.envelope, result.analysis, result.placements, result.spawnPoints);
  if (errors.length > 0) {
    console.error(`Seed ${seed} on ${mapId} failed validation:\n  ${errors.join("\n  ")}`);
    process.exitCode = 1;
    continue;
  }

  const s = result.summary;
  const base = path.join(outDir, operationFileName(s));
  fs.writeFileSync(`${base}.json`, JSON.stringify(result.envelope));
  const written = [`${base}.json`];
  if (!values["no-preview"]) {
    const svg = renderSvg(result.envelope.data.map, result.analysis, {
      markers: previewMarkers(result),
      playerSpawn: result.envelope.data.player.position,
      title: previewTitle(s),
    });
    written.push(...(await writePreview(svg, base)));
  }
  console.log([...summaryLines(s), ...written.map((f) => `  -> ${path.relative(ROOT, f)}`)].join("\n"));
}

function fail(msg: string): never {
  console.error(msg);
  process.exit(2);
}
