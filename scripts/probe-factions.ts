// Probe ops for the zombie and chicken factions: load each one in the in-game editor and play it
// to check what the stock ops don't prove (docs/OPEN_QUESTIONS.md, "Zombie and chicken probes").
// All passed (user playtest, 2026-12-07); run them again after a game update.
// Usage: npx tsx scripts/probe-factions.ts [mapId]   (default map_warehouse) -> out/probes/

import fs from "node:fs";
import path from "node:path";
import { ROOT, loadMap } from "../cli/data";
import { ZOMBIE_TYPES, zombie } from "../src/catalog/creatures";
import { GAME_VERSION } from "../src/catalog/items.generated";
import { summaryLines } from "../src/describe";
import { type GenerateParams, type GenerateResult, generateOperation } from "../src/generate";
import { validateOperation } from "../src/validate";

const mapId = process.argv[2] ?? "map_warehouse";
const outDir = path.join(ROOT, "out", "probes");
fs.mkdirSync(outDir, { recursive: true });
const common = { map: loadMap(mapId), seed: 4242, date: new Date().toISOString(), gameVersion: GAME_VERSION, side: "left" } as const;

/** Every zombie type once, each named after its type so you can tell them apart in game. */
function oneOfEachZombie(r: GenerateResult): void {
  const zombies = r.envelope.data.map.objects.filter((o) => o.team === 1 && typeof o.zombieType === "string");
  if (zombies.length < ZOMBIE_TYPES.length) throw new Error(`only ${zombies.length} zombies placed, need ${ZOMBIE_TYPES.length}`);
  ZOMBIE_TYPES.forEach((t, i) => {
    const o = zombies[i]!;
    for (const key of ["avatar", "name", "nameFontSize", "avatarScale"]) delete o[key];
    Object.assign(o, zombie(t.id), { name: t.verified ? t.id : `${t.id} (?)`, nameFontSize: 14 });
  });
}

const probes: { file: string; title: string; check: string[]; params: Partial<GenerateParams>; tweak?: (r: GenerateResult) => void }[] = [
  {
    file: "probe_zombie_types",
    title: "Probe Zombie Types",
    params: { mission: "elimination", faction: "zombies", difficulty: 3, ambushes: 1 },
    tweak: oneOfEachZombie,
    check: [
      "The op loads (an unknown zombieType could break loading, as a ground sr25 did).",
      "Each named zombie looks and fights like its type; names ending in (?) are the unproven types.",
      "The ambush spawns zombies when you walk into its zone.",
    ],
  },
  {
    file: "probe_zombie_vip",
    title: "Probe Zombie VIP",
    params: { mission: "assassination", faction: "zombies", difficulty: 3 },
    check: [
      "Killing Patient Zero (a zombie with bVIP) wins the mission.",
      "Shooting him the first time spawns a wave of zombies.",
    ],
  },
  {
    file: "probe_chicken_hostage",
    title: "Probe Chicken Hostage",
    params: { mission: "hostage", faction: "chickens", difficulty: 3, ambushes: 1 },
    check: [
      "Chickens (animals with bBot) attack; roosters use their flamethrowers.",
      "Grabbing the hostage spawns a wave of chickens (animals spawned by a trigger).",
      "The ambush spawns chickens too.",
    ],
  },
  {
    file: "probe_chicken_vip",
    title: "Probe Chicken VIP",
    params: { mission: "assassination", faction: "chickens", difficulty: 2, enemyHealth: 0.5 },
    check: [
      "Killing the Rooster King (an animal with bVIP) wins the mission.",
      "enemy-health 0.5: chickens and roosters die about twice as fast (healthMultiplier on animals).",
    ],
  },
];

for (const probe of probes) {
  const r = generateOperation({ ...common, difficulty: 3, ...probe.params });
  probe.tweak?.(r);
  r.envelope.data.name = probe.title;
  const errors = validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints);
  if (errors.length > 0) {
    console.error(`${probe.file}: ${errors.join("; ")}`);
    process.exitCode = 1;
    continue;
  }
  const file = path.join(outDir, `${probe.file}.json`);
  fs.writeFileSync(file, JSON.stringify(r.envelope));
  console.log(`${probe.title}  -> ${path.relative(ROOT, file)}`);
  console.log(summaryLines(r.summary).slice(1, 4).join("\n"));
  for (const c of probe.check) console.log(`  [ ] ${c}`);
  console.log("");
}
