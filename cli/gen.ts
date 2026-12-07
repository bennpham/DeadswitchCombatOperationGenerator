// Generate random operations.
//
//   npm run gen -- [--mission elimination|hostage|assassination|sabotage|random]
//                  [--bombs N] [--defend-time auto|seconds]
//                  [--time day|dusk|blackout|random] [--weather map|clear|rain|snow|desert|forest|random] [--hostages N] [--reinforcements grab|zone|off]
//                  [--ambushes auto|0-5] [--enemy-health 1] [--ally-health 1]
//                  [--map map_warehouse|random] [--difficulty 1-5] [--faction militia|spetsnaz|opfor|random]
//                  [--role assault|cqb|marksman|support|demolitions|scavenger|random] [--allies 2]
//                  [--side left|right|random] [--respawns] [--time-limit auto|minutes]
//                  [--seed 123] [--count 1] [--out out] [--no-preview]
//
// Writes out/<Operation_Name>_<seed>.json (open it with the in-game editor's Load File) plus a
// preview .svg/.png showing where everything was placed.

import fs from "node:fs";
import path from "node:path";
import { randomInt } from "node:crypto";
import { parseArgs } from "node:util";
import { GAME_VERSION } from "../src/catalog/items.generated";
import { ENEMY_FACTIONS } from "../src/catalog/factions";
import { MAX_TIME_LIMIT, MIN_TIME_LIMIT, isValidHealthMult, MISSIONS, type Mission, generateOperation, reachableShare } from "../src/generate";
import { MAX_HOSTAGES } from "../src/ops/hostages";
import { MAX_AMBUSHES } from "../src/ops/ambushes";
import { REINFORCEMENT_MODES, type ReinforcementMode } from "../src/ops/reinforcements";
import { TIME_CHOICES, type TimeOfDay, WEATHER_CHOICES, type Weather } from "../src/ops/environment";
import type { Difficulty } from "../src/ops/context";
import { PLAYER_ROLES, type PlayerRole } from "../src/ops/loadout";
import { renderSvg } from "../src/preview/svg";
import { validateOperation } from "../src/validate";
import { ROOT, loadMap, loadMapIndex, writePreview } from "./data";

/** Random picks need at least this share of the map reachable on foot (drops coast/island). */
const MIN_REACHABLE_SHARE = 0.5;

const { values } = parseArgs({
  options: {
    mission: { type: "string", default: "random" },
    hostages: { type: "string" },
    bombs: { type: "string" },
    time: { type: "string", default: "day" },
    weather: { type: "string", default: "map" },
    "defend-time": { type: "string", default: "auto" },
    reinforcements: { type: "string", default: "grab" },
    ambushes: { type: "string", default: "auto" },
    "enemy-health": { type: "string", default: "1" },
    "ally-health": { type: "string", default: "1" },
    map: { type: "string", default: "random" },
    difficulty: { type: "string", default: "3" },
    faction: { type: "string", default: "random" },
    role: { type: "string", default: "random" },
    allies: { type: "string", default: "2" },
    side: { type: "string", default: "random" },
    respawns: { type: "boolean", default: false },
    "time-limit": { type: "string", default: "auto" },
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

const difficulty = Number(values.difficulty);
if (![1, 2, 3, 4, 5].includes(difficulty)) fail("--difficulty must be 1-5");
const allies = Number(values.allies);
if (!Number.isInteger(allies) || allies < 0 || allies > 6) fail("--allies must be 0-6");
if (values.role !== "random" && !PLAYER_ROLES.includes(values.role as PlayerRole)) {
  fail(`--role must be one of: random, ${PLAYER_ROLES.join(", ")}`);
}
if (values.faction !== "random" && !ENEMY_FACTIONS.some((f) => f.id === values.faction)) {
  fail(`--faction must be one of: random, ${ENEMY_FACTIONS.map((f) => f.id).join(", ")}`);
}
if (!["left", "right", "random"].includes(values.side)) fail("--side must be left, right or random");
if (values.mission !== "random" && !MISSIONS.includes(values.mission as Mission)) {
  fail(`--mission must be one of: random, ${MISSIONS.join(", ")}`);
}
const hostages = values.hostages === undefined ? undefined : Number(values.hostages);
if (hostages !== undefined && (!Number.isInteger(hostages) || hostages < 1 || hostages > MAX_HOSTAGES)) {
  fail(`--hostages must be 1-${MAX_HOSTAGES}`);
}
if (!REINFORCEMENT_MODES.includes(values.reinforcements as ReinforcementMode)) {
  fail(`--reinforcements must be one of: ${REINFORCEMENT_MODES.join(", ")}`);
}
const ambushes = values.ambushes === "auto" ? "auto" : Number(values.ambushes);
if (ambushes !== "auto" && (!Number.isInteger(ambushes) || ambushes < 0 || ambushes > MAX_AMBUSHES)) {
  fail(`--ambushes must be "auto" or 0-${MAX_AMBUSHES}`);
}
if (!(TIME_CHOICES as readonly string[]).includes(values.time)) fail(`--time must be one of: ${TIME_CHOICES.join(", ")}`);
if (!(WEATHER_CHOICES as readonly string[]).includes(values.weather)) fail(`--weather must be one of: ${WEATHER_CHOICES.join(", ")}`);
const bombs = values.bombs === undefined ? undefined : Number(values.bombs);
if (bombs !== undefined && (!Number.isInteger(bombs) || bombs < 1)) fail("--bombs must be a whole number, 1 or more");
const defendTime = values["defend-time"] === "auto" ? "auto" : Number(values["defend-time"]);
if (defendTime !== "auto" && !(Number.isFinite(defendTime) && defendTime > 0)) fail('--defend-time must be "auto" or seconds above 0');
const enemyHealth = healthMult("--enemy-health", values["enemy-health"]);
const allyHealth = healthMult("--ally-health", values["ally-health"]);
const timeLimitArg = values["time-limit"];
const timeLimit = timeLimitArg === "auto" ? "auto" : Number(timeLimitArg);
if (timeLimit !== "auto" && (!Number.isInteger(timeLimit) || timeLimit < MIN_TIME_LIMIT || timeLimit > MAX_TIME_LIMIT)) {
  fail(`--time-limit must be "auto" or whole minutes from ${MIN_TIME_LIMIT} to ${MAX_TIME_LIMIT}`);
}
const count = Number(values.count);
if (!Number.isInteger(count) || count < 1) fail("--count must be a positive integer");

const firstSeed = values.seed !== undefined ? Number(values.seed) : randomInt(1, 2 ** 31);
if (!Number.isInteger(firstSeed)) fail("--seed must be an integer");

// Maps eligible for --map random.
let randomPool: string[] | null = null;
function poolForRandom(): string[] {
  randomPool ??= loadMapIndex()
    .filter((m) => !m.hidden)
    .map((m) => m.id)
    .filter((id) => reachableShare(loadMap(id)) >= MIN_REACHABLE_SHARE);
  return randomPool;
}

const outDir = path.resolve(ROOT, values.out);
fs.mkdirSync(outDir, { recursive: true });

for (let i = 0; i < count; i++) {
  const seed = firstSeed + i;
  const pool = values.map === "random" ? poolForRandom() : [values.map];
  // Map choice uses the seed too, so a seed reproduces the whole op.
  const mapId = pool[seed % pool.length]!;
  const result = generateOperation({
    map: loadMap(mapId),
    seed,
    difficulty: difficulty as Difficulty,
    mission: values.mission as Mission | "random",
    ...(hostages !== undefined ? { hostages } : {}),
    reinforcements: values.reinforcements as ReinforcementMode,
    ambushes,
    ...(bombs !== undefined ? { bombs } : {}),
    defendTime,
    time: values.time as TimeOfDay | "random",
    weather: values.weather as Weather | "map" | "random",
    enemyHealth,
    allyHealth,
    faction: values.faction,
    role: values.role as PlayerRole | "random",
    allies,
    side: values.side as "left" | "right" | "random",
    respawns: values.respawns,
    timeLimit,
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
  const base = path.join(outDir, `${s.name.replace(/\s+/g, "_")}_${seed}`);
  fs.writeFileSync(`${base}.json`, JSON.stringify(result.envelope));
  const written = [`${base}.json`];
  if (!values["no-preview"]) {
    const markers = result.placements.map((p) => {
      const o = result.envelope.data.map.objects.find((x) => x.id === p.id)!;
      return { x: o.position.x, y: o.position.y, kind: p.kind, ...(p.label ? { label: p.label } : {}) };
    });
    for (const sp of result.spawnPoints) markers.push({ x: sp.x, y: sp.y, kind: "reinforcement", label: sp.label });
    const svg = renderSvg(result.envelope.data.map, result.analysis, {
      markers,
      playerSpawn: result.envelope.data.player.position,
      title: `${s.name} — ${mapId}, difficulty ${s.difficulty}, seed ${seed}`,
    });
    written.push(...(await writePreview(svg, base)));
  }

  const e = s.enemies;
  console.log(
    [
      `${s.name}  (${s.mission}, ${mapId}, difficulty ${s.difficulty}, seed ${seed}, start ${s.side}, ${s.timeLimit} min)`,
      ...(s.hostages ? [`  Rescue:   ${s.hostages.hostages} hostage(s), ${s.hostages.guards} guards. Carry them back to your start point.` +
        (s.hostages.reinforcements ? `\n            Grabbing a hostage calls in reinforcements (${s.hostages.reinforcements} soldiers in all, ${values.reinforcements} trigger).` : "")] : []),
      `  Enemies:  ${e.soldiers} ${s.faction} soldiers` +
        (e.juggernauts ? `, ${e.juggernauts} juggernaut(s)` : "") +
        (e.bosses ? `, ${e.bosses} alpha juggernaut` : "") +
        (e.turrets ? `, ${e.turrets} sentry turret(s)` : "") +
        (e.drones ? `, ${e.drones} drone(s)` : ""),
      ...(s.sabotage
        ? [
            `  Sabotage: ${s.sabotage.bombs} bomb target(s), ${s.sabotage.guards} guards. Plant and defend each for ${s.sabotage.defendTime} s.` +
              (s.sabotage.reinforcements ? `
            Planting calls in reinforcements (${s.sabotage.reinforcements} soldiers in all, ${values.reinforcements} trigger).` : ""),
          ]
        : []),
      ...(s.assassination ? [`  Target:   the VIP, ${s.assassination.bodyguards} bodyguards. Kill the VIP to win.` +
              (s.assassination.reinforcements ? `
            Shooting the VIP calls in reinforcements (${s.assassination.reinforcements} soldiers, ${values.reinforcements} trigger).` : "")] : []),
      ...(enemyHealth !== 1 || allyHealth !== 1 ? [`  Health:   enemies x${enemyHealth}, allies x${allyHealth}`] : []),
      ...(s.ambushes.zones ? [`  Ambushes: ${s.ambushes.zones} trigger zone(s), ${s.ambushes.soldiers} soldiers in all`] : []),
      ...(s.environment.time !== "day" || values.weather !== "map"
        ? [`  Setting:  ${s.environment.time}, ${s.environment.weather || "clear"} weather`]
        : []),
      `  You:      ${s.role} — ${s.loadout}` + (s.allies ? `  (+${s.allies} allies)` : ""),
      `  Pickups:  crates [${s.pickups.weaponCrates.join(", ")}], loose [${s.pickups.looseWeapons.join(", ")}], ` +
        `${s.pickups.ammoPacks} ammo packs, ${s.pickups.ammoCrates} ammo crate(s)`,
      ...written.map((f) => `  -> ${path.relative(ROOT, f)}`),
    ].join("\n"),
  );
}

function healthMult(flag: string, v: string): number {
  const n = Number(v);
  if (!isValidHealthMult(n)) fail(`${flag} must be a multiplier above 0 (1 = normal, 0.5 = half, 2 = double)`);
  return n;
}

function fail(msg: string): never {
  console.error(msg);
  process.exit(2);
}
