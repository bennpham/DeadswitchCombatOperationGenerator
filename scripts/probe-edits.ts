// Probe ops for what the Advanced tab can make beyond the stock ops (docs/PLAN.md, M3,
// "Advanced tab"): juggernaut and alpha allies, and soldiers, zombies and chickens in one op.
// All passed (user playtest, 2026-12-08); run them again after a game update.
// Each is a generated op changed through the same src/edit.ts calls the app uses, so what passes
// here works from the app too. Load each in the in-game editor and play it.
// Usage: npx tsx scripts/probe-edits.ts [mapId]   (default map_warehouse) -> out/probes/

import fs from "node:fs";
import path from "node:path";
import { ROOT, loadMap } from "../cli/data";
import { GAME_VERSION } from "../src/catalog/items.generated";
import { summaryLines } from "../src/describe";
import { type UnitView, advancedView, editUnit } from "../src/edit";
import { type GenerateParams, type GenerateResult, generateOperation } from "../src/generate";
import { validateOperation } from "../src/validate";

const mapId = process.argv[2] ?? "map_warehouse";
const outDir = path.join(ROOT, "out", "probes");
fs.mkdirSync(outDir, { recursive: true });
const common = { map: loadMap(mapId), seed: 4242, date: new Date().toISOString(), gameVersion: GAME_VERSION, side: "left" } as const;

const group = (r: GenerateResult, id: string): UnitView[] => advancedView(r).groups.find((g) => g.id === id)?.units ?? [];
const waves = (r: GenerateResult): UnitView[][] => advancedView(r).groups.filter((g) => g.id.startsWith("trigger:")).map((g) => g.units);

/** Apply type (and look) changes to units in order; the refs stay valid because nothing is removed. */
function retype(r: GenerateResult, units: UnitView[], changes: { type?: string; look?: string }[]): GenerateResult {
  if (units.length < changes.length) throw new Error(`only ${units.length} units, need ${changes.length}`);
  return changes.reduce((acc, change, i) => editUnit(acc, units[i]!.ref, change), r);
}

const probes: { file: string; title: string; check: string[]; params: Partial<GenerateParams>; edit: (r: GenerateResult) => GenerateResult }[] = [
  {
    file: "probe_ally_juggernauts",
    title: "Probe Ally Juggernauts",
    params: { mission: "elimination", faction: "militia", difficulty: 3, allies: 3 },
    edit: (r) => retype(r, group(r, "allies"), [{ type: "juggernaut" }, { type: "alpha" }, { look: "opfor" }]),
    check: [
      "The op loads with 3 allies by your spawn: a Juggernaut, an Alpha Juggernaut, and an operator dressed as OPFOR.",
      "None of them attack you; all three follow you and shoot the militia.",
      "The juggernaut ally soaks damage (400 hp, armour) and uses its m249/smaw; the alpha its minigun.",
      "The OPFOR-dressed ally is still on your side (only its clothes changed).",
      "Killing every enemy (soldiers, the juggernaut, turret and drone) wins; the ally juggernauts aren't counted as enemies.",
    ],
  },
  {
    file: "probe_mixed_enemies",
    title: "Probe Mixed Enemies",
    params: { mission: "elimination", faction: "militia", difficulty: 3, allies: 0 },
    edit: (r) =>
      retype(r, group(r, "enemies").filter((u) => u.kind === "soldier"), [
        { type: "zombie" },
        { type: "zombie_sprinter" },
        { type: "chicken" },
        { type: "rooster" },
        { look: "gsg9" },
        { look: "spetsnaz" },
      ]),
    check: [
      "Militia soldiers, 2 zombies, a chicken and a rooster share team 1: they don't fight each other, they all come for you.",
      "Two soldiers wear other outfits (GSG9 and Spetsnaz) and still fight as enemies.",
      "The mission is won only once every one of them is dead, zombies and chickens included.",
    ],
  },
  {
    file: "probe_mixed_waves",
    title: "Probe Mixed Waves",
    params: { mission: "hostage", faction: "militia", difficulty: 3, ambushes: 1, reinforcements: "grab", allies: 0 },
    edit: (r) => {
      const [first, second] = waves(r);
      if (!first || !second) throw new Error("need a reinforcement wave and an ambush");
      const e = retype(r, first, [{ type: "chicken" }, { type: "zombie_juggernaut" }]);
      return retype(e, waves(e)[1]!, [{ type: "zombie_sprinter" }, { type: "rooster" }]);
    },
    check: [
      "Grabbing a hostage spawns its wave with a chicken and a zombie juggernaut among the soldiers.",
      "The ambush zone spawns a sprinter zombie and a rooster among its soldiers.",
      "The chickens appear on the floor, not floating or stuck (they spawn at a chicken's height).",
    ],
  },
];

for (const probe of probes) {
  const r = probe.edit(generateOperation({ ...common, difficulty: 3, ...probe.params }));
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
  console.log(summaryLines(r.summary).filter((l) => /Enemies|Ambushes|Waves|Rescue|You/.test(l)).join("\n"));
  for (const c of probe.check) console.log(`  [ ] ${c}`);
  console.log("");
}
