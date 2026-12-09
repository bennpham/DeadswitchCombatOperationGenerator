// Probe ops for the trigger builder's recipes (docs/PLAN.md, M6). Each is a generated op with
// recipes added through the same src/triggers calls the app uses, so what passes here works from
// the app too. Load each in the in-game editor, play it, and tick off what it prints.
// Usage: npx tsx scripts/probe-triggers.ts [mapId]   (default map_warehouse) -> out/probes/

import fs from "node:fs";
import path from "node:path";
import { ROOT, loadMap } from "../cli/data";
import { GAME_VERSION } from "../src/catalog/items.generated";
import { type GenerateParams, type GenerateResult, generateOperation } from "../src/generate";
import { convertToMission } from "../src/triggers/mission";
import { addRecipe } from "../src/triggers/recipes";
import { triggerViews } from "../src/triggers/view";
import { triggerWarnings, validateOperation } from "../src/validate";

const mapId = process.argv[2] ?? "map_warehouse";
const outDir = path.join(ROOT, "out", "probes");
fs.mkdirSync(outDir, { recursive: true });
const common = { map: loadMap(mapId), seed: 4242, date: new Date().toISOString(), gameVersion: GAME_VERSION, side: "left" } as const;

/** A point `dx` px ahead of the player start (toward the enemy side), for recipes that should be met early. */
const ahead = (r: GenerateResult, dx: number) => {
  const { player, map } = r.envelope.data;
  const dir = player.position.x < map.teamSpawns[1].x ? 1 : -1;
  return { x: player.position.x + dir * dx, y: player.position.y };
};

const probes: { file: string; title: string; check: string[]; params: Partial<GenerateParams>; edit: (r: GenerateResult) => GenerateResult }[] = [
  {
    file: "probe_trigger_message_zone",
    title: "Probe Message Zone",
    params: { mission: "hostage", faction: "militia", ambushes: 0, reinforcements: "off" },
    edit: (r) => {
      const once = addRecipe(r, "message_zone", { message: "[color=yellow]Zone 1: you see this once.[/color]", once: true }, ahead(r, 500));
      return addRecipe(once, "message_zone", { message: "[b]Zone 2[/b]: you see this every time you enter.", once: false }, ahead(r, 1100));
    },
    check: [
      "A few steps ahead, 'Zone 1: you see this once.' shows in yellow, and not again when you walk back in.",
      "Further on, 'Zone 2: you see this every time you enter.' shows (Zone 2 in bold), and again each time you leave and re-enter.",
    ],
  },
  {
    file: "probe_trigger_ambush_zone",
    title: "Probe Ambush Zone",
    params: { mission: "hostage", faction: "militia", ambushes: 0, reinforcements: "off" },
    edit: (r) => {
      const own = addRecipe(r, "ambush_zone", { size: 3 }, ahead(r, 900));
      return addRecipe(own, "ambush_zone", { enemies: "chickens", size: 4, message: "[color=red]Bawk![/color]" }, ahead(r, 1800));
    },
    check: [
      "Walking into the first zone shows 'Contact! Ambush!' and 3 militia soldiers come hunting from out of sight.",
      "Walking into the second zone shows 'Bawk!' in red and 4 chickens come for you.",
      "Neither zone fires a second time.",
    ],
  },
  {
    file: "probe_trigger_timed_wave",
    title: "Probe Timed Waves",
    params: { mission: "sabotage", faction: "militia", ambushes: 0, reinforcements: "off" },
    edit: (r) => addRecipe(r, "timed_wave", { first: 20, waves: 3, every: 30, size: 2 }),
    check: [
      "20 s after the start, 'Enemy reinforcements inbound!' shows and 2 soldiers spawn deep in the map and come for you.",
      "The same again at 50 s and 80 s (3 waves in all).",
      "Match start (event 8) fires in op_bomb, not only in mission mode.",
    ],
  },
  {
    file: "probe_trigger_switch",
    title: "Probe Switches",
    params: { mission: "hostage", faction: "militia", ambushes: 0, reinforcements: "off" },
    edit: (r) => {
      const door = addRecipe(r, "switch", { label: "Door control", effect: "door", message: "[color=yellow]Door unlocked.[/color]" }, ahead(r, 600));
      return addRecipe(door, "switch", { label: "Fuse box", effect: "lights", time: 3, message: "[color=red]Lights out.[/color]" }, ahead(r, 1200));
    },
    check: [
      "A small box labelled 'Door control' sits on the floor ahead (not floating, not sunk). Holding use on it for 2 s shows 'Door unlocked.' and opens the nearest door.",
      "Further on, 'Fuse box' takes 3 s to use, shows 'Lights out.' in red, and the map's lights go dark.",
      "Neither box can be used twice, and shooting them doesn't break them.",
    ],
  },
  {
    file: "probe_trigger_kill_counter",
    title: "Probe Kill Counter",
    params: { mission: "hostage", faction: "militia", ambushes: 0, reinforcements: "off" },
    edit: (r) => {
      const first = addRecipe(r, "kill_counter", { kills: 3, then: "nothing", message: "[color=yellow]3 kills.[/color]" });
      return addRecipe(first, "kill_counter", { kills: 6, then: "wave", size: 3 });
    },
    check: [
      "After your 3rd kill, '3 kills.' shows once (event 24/50 team 1 counts kills; var events fire).",
      "After your 6th kill, 'Reinforcements inbound!' shows and 3 soldiers spawn deep in the map and come for you.",
      "Neither message shows again on later kills.",
    ],
  },
  {
    file: "probe_trigger_shoot",
    title: "Probe Shoot To Trigger",
    params: { mission: "hostage", faction: "militia", ambushes: 0, reinforcements: "off" },
    edit: (r) => {
      const barrel = addRecipe(r, "shoot_trigger", { when: "destroyed", then: "nothing", message: "[color=yellow]Barrel destroyed.[/color]" }, ahead(r, 700));
      return addRecipe(barrel, "shoot_trigger", { target: "enemy", when: "hit", size: 3 }, ahead(r, 1600));
    },
    check: [
      "An explosive barrel stands on the floor a little ahead. Blowing it up shows 'Barrel destroyed.' (24/50 on an object id).",
      "Shooting the enemy nearest the second spot shows 'That woke them up' and 3 soldiers come from out of sight (24/48 on a soldier).",
    ],
  },
  {
    file: "probe_trigger_random_event",
    title: "Probe Random Event",
    params: { mission: "hostage", faction: "militia", ambushes: 0, reinforcements: "off" },
    edit: (r) => {
      const zone = addRecipe(r, "random_event", {}, ahead(r, 700));
      return addRecipe(zone, "random_event", { by: "box", outcome1: "supplies", outcome2: "nothing", outcome3: "none" }, ahead(r, 1400));
    },
    check: [
      "Walking into the first zone shows 'You roll the dice...', then a second later one of: an ambush (3 soldiers), a supply crate on the floor, or 'nothing happens'.",
      "Using the box further on rolls between a supply crate and nothing. Play it a few times: both outcomes come up ({randomInt} into a var, event 45 on its value).",
      "Exactly one outcome happens each time, never two.",
    ],
  },
  {
    file: "probe_mission_all_dead",
    title: "Probe Mission All Dead",
    params: { mission: "elimination", faction: "militia", difficulty: 1, allies: 0 },
    edit: (r) => convertToMission(r),
    check: [
      "The op loads in the editor as Mission mode (not Elimination).",
      "Killing every enemy shows 'Area clear. Mission accomplished.' and about 2 s later the match ends with a win.",
      "It does NOT end before the last enemy dies ({teams.1.length} counts the living, checked 0.5 s after each kill).",
    ],
  },
  {
    file: "probe_mission_objectives",
    title: "Probe Mission Objectives",
    params: { mission: "hostage", faction: "militia", difficulty: 1, allies: 0, ambushes: 0, reinforcements: "off" },
    edit: (r) => {
      let m = convertToMission(r);
      m = addRecipe(m, "obj_reach", { text: "Step 1: reach the marked area" }, ahead(r, 800));
      m = addRecipe(m, "obj_kill", { text: "Step 2: kill 2 hostiles", kills: 2 });
      m = addRecipe(m, "obj_use", { text: "Step 3: download the intel", label: "Laptop", time: 3 }, ahead(r, 400));
      return addRecipe(m, "obj_destroy", { text: "Step 4: blow up the barrel", target: "barrel" }, ahead(r, 1400));
    },
    check: [
      "Only 'Step 1: reach the marked area' shows at the start, with a waypoint. Walking into the area completes it.",
      "Kills made BEFORE step 2 don't count. Step 2 shows progress (0/2) and completes at 2 kills.",
      "Using the Laptop before step 3 does nothing. During step 3, holding use for 3 s completes it.",
      "Blow up the barrel any time (even early): step 4 completes as soon as it's up, and the match ends with a win.",
      "'Objective complete.' shows between steps; 'All objectives complete. Mission accomplished.' at the end.",
    ],
  },
  {
    file: "probe_mission_hold_and_lose",
    title: "Probe Mission Hold And Lose",
    params: { mission: "hostage", faction: "militia", difficulty: 1, allies: 2, ambushes: 0, reinforcements: "off" },
    edit: (r) => {
      let m = convertToMission(r);
      m = addRecipe(m, "obj_hold", { text: "Hold out for 60 s", seconds: 60, size: 2, every: 30 });
      return addRecipe(m, "loss_friendly", { who: "allies", text: "An ally went down" });
    },
    check: [
      "'Hold out for 60 s' shows at the start; 2 soldiers come at about 2 s and 32 s. After 60 s the match ends with a win.",
      "Replay and let an ally die (shoot it with friendly fire, or let enemies): 'An ally went down.' shows and the match ends with a loss.",
    ],
  },
  {
    file: "probe_mission_timer",
    title: "Probe Mission Timer",
    params: { mission: "hostage", faction: "militia", difficulty: 1, allies: 0, ambushes: 0, reinforcements: "off" },
    edit: (r) => addRecipe(addRecipe(convertToMission(r), "obj_reach", { text: "Don't go here: wait for the timer" }), "loss_timer", { minutes: 2 }),
    check: ["Stay at the start. '60 seconds left!' at 1:00, '10 seconds left!' at 1:50, then 'Out of time.' and the match ends with a loss at 2:00."],
  },
];

for (const probe of probes) {
  let r: GenerateResult;
  try {
    r = probe.edit(generateOperation({ ...common, difficulty: 3, ...probe.params }));
  } catch (err) {
    console.error(`${probe.file}: ${(err as Error).message} (try another map)`);
    process.exitCode = 1;
    continue;
  }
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
  for (const t of triggerViews(r).filter((v) => v.origin !== "generated")) {
    console.log(`  ${t.id}: ${t.when} -> ${t.actions.map((a) => a.label).join(", ")}`);
  }
  for (const w of triggerWarnings(r.envelope)) console.log(`  unverified: ${w}`);
  for (const c of probe.check) console.log(`  [ ] ${c}`);
  console.log("");
}
