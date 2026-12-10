// Probe ops for the trigger builder's recipes (docs/PLAN.md, M6). Each is a generated op with
// recipes added through the same src/triggers calls the app uses, so what passes here works from
// the app too. Load each in the in-game editor, play it, and tick off what it prints.
// Usage: npx tsx scripts/probe-triggers.ts [mapId]   (default map_warehouse) -> out/probes/

import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../cli/data";
import { probeMap } from "./probe-map";
import { type GenerateParams, type GenerateResult, generateOperation } from "../src/generate";
import { addAction, addTrigger, editTrigger } from "../src/triggers/edit";
import { convertToMission } from "../src/triggers/mission";
import { placeLinked } from "../src/triggers/links";
import { pasteTriggers } from "../src/triggers/paste";
import { addRecipe } from "../src/triggers/recipes";
import { triggerViews } from "../src/triggers/view";
import { triggerWarnings, validateOperation } from "../src/validate";

const mapId = process.argv[2] ?? "map_warehouse";
const outDir = path.join(ROOT, "out", "probes");
fs.mkdirSync(outDir, { recursive: true });
const { map, gameVersion } = await probeMap(mapId);
const common = { map, seed: 4242, date: new Date().toISOString(), gameVersion, side: "left" } as const;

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
      "It does NOT end before the last enemy dies (a tick check on {teams.1.length || 0} == 0). Passed 2026-12-09.",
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
      "'Objective complete.' shows between steps; 'All objectives complete. Mission accomplished.' at the end. All passed 2026-12-09.",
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
      "'Hold out for 60 s' shows at the start; 2 soldiers come at about 2 s and 32 s. After 60 s the match ends with a win. Passed 2026-12-09.",
      "Replay and let an ally die (shoot it with friendly fire, or let enemies): 'An ally went down.' shows and the match ends with a loss. Passed 2026-12-09.",
    ],
  },
  {
    file: "probe_mission_timer",
    title: "Probe Mission Timer",
    params: { mission: "hostage", faction: "militia", difficulty: 1, allies: 0, ambushes: 0, reinforcements: "off" },
    edit: (r) => addRecipe(addRecipe(convertToMission(r), "obj_reach", { text: "Don't go here: wait for the timer" }), "loss_timer", { minutes: 2 }),
    check: ["Stay at the start. '60 seconds left!' at 1:00, '10 seconds left!' at 1:50, then 'Out of time.' and the match ends with a loss at 2:00. Passed 2026-12-09."],
  },
  {
    // Why the every-enemy-dead win didn't come (2026-12-09): what {teams.1.length} counts, and
    // whether a tick trigger switched on by action 46 runs. Built with the free-form editor.
    file: "probe_mission_all_dead_debug",
    title: "Probe All Dead Debug",
    params: { mission: "mission", faction: "militia", difficulty: 1, ambushes: 0, reinforcements: "off" },
    edit: (r) => {
      // custom_1: after every enemy kill, the count, at once and 1 s later.
      r = addTrigger(r, "objectKilled", { team: "1" });
      r = editTrigger(r, "custom_1", { once: false });
      r = addAction(r, "custom_1", "message", { message: "Kill. teams.1.length now = {teams.1.length}" });
      r = addAction(r, "custom_1", "message", { message: "1 s later: teams.1.length = {teams.1.length}" }, 1000);
      // custom_2: a tick trigger that starts off; custom_3 switches it on at 3 s. It says so once.
      r = addTrigger(r, "tick");
      r = editTrigger(r, "custom_2", { once: false, disabled: true });
      r = addAction(r, "custom_2", "enableTrigger", { id: "custom_2", bDisabled: true });
      r = addAction(r, "custom_2", "message", { message: "[color=lime]A tick trigger switched on by action 46 ran[/color]" });
      r = addTrigger(r);
      r = addAction(r, "custom_3", "enableTrigger", { id: "custom_2", bDisabled: false }, 3000);
      // custom_4: a tick check that is on from the start. The empty team reads undefined (seen
      // 2026-12-09), so it reads {teams.1.length || 0}, as the win recipe now does.
      r = addTrigger(r, "tick");
      r = editTrigger(r, "custom_4", { once: false, conditions: [{ target: "{teams.1.length || 0}", operator: "==", value: "0" }] });
      r = addAction(r, "custom_4", "enableTrigger", { id: "custom_4", bDisabled: true });
      r = addAction(r, "custom_4", "message", { message: "[color=lime]Tick check saw teams.1.length == 0[/color]" });
      return r;
    },
    check: [
      "At about 3 s: 'A tick trigger switched on by action 46 ran' (once). Nothing: enabling a tick trigger doesn't work.",
      "Kill enemies: each kill shows the count twice. After the last one it says undefined (seen 2026-12-09: an empty team has no length).",
      "After the last kill: 'Tick check saw teams.1.length == 0'? Then about 2 s later the mission's own win should come too.",
    ],
  },
  {
    // Built the way the free-form editor and the paste box build triggers (src/triggers/edit.ts, paste.ts).
    file: "probe_trigger_freeform",
    title: "Probe Free-form Triggers",
    params: { mission: "hostage", faction: "militia", difficulty: 1, ambushes: 0, reinforcements: "off" },
    edit: (r) => {
      // custom_1: at match start, set phase = 1 after 3 s.
      r = addTrigger(r);
      r = addAction(r, "custom_1", "setVar", { id: "phase", value: "1" }, 3000);
      // custom_2: when phase becomes 1, a message and a shake.
      r = addTrigger(r, "varSet", { id: "phase", value: "1" });
      r = addAction(r, "custom_2", "message", { message: "[color=lime]Variable event: phase is {vars.phase}[/color]" });
      r = addAction(r, "custom_2", "cameraShake", { duration: "600", intensity: "4" });
      // custom_3: run at 6 s, but only if phase is 2. It shows anyway: Run trigger (41) skips
      // conditions (seen 2026-12-09). Kept to show it.
      r = addTrigger(r, "manual");
      r = editTrigger(r, "custom_3", { conditions: [{ target: "{vars.phase}", operator: "==", value: "2" }] });
      r = addAction(r, "custom_3", "message", { message: "[color=red]Run trigger skipped my condition[/color]" });
      r = addAction(r, "custom_1", "runTrigger", { id: "custom_3" }, 6000);
      // custom_4: a walk-in zone whose trigger has the same false condition: do links check it?
      r = addTrigger(r, "manual");
      r = editTrigger(r, "custom_4", { conditions: [{ target: "{vars.phase}", operator: "==", value: "2" }] });
      r = addAction(r, "custom_4", "message", { message: "[color=red]The zone skipped my condition[/color]" });
      r = placeLinked(r, "custom_4", "zone", ahead(r, 600));
      // A pasted slot-machine-style roll, done with action 41: roll at 8 s, then show the roll.
      const roll = [
        { id: "trigger_roll", event: { eventId: 8 }, numExecutions: 1, actions: [
          { delay: 8000, gameEvent: { eventId: 45, id: "n1", value: "{randomInt:1,6}" } },
          { delay: 8500, gameEvent: { eventId: 41, id: "trigger_show" } },
        ] },
        { id: "trigger_show", event: { eventId: null }, actions: [{ delay: 0, gameEvent: { eventId: 25, type: 3, message: "Rolled a {vars.n1}" } }] },
      ];
      return pasteTriggers(r, JSON.stringify(roll)).result;
    },
    check: [
      "At about 3 s: 'Variable event: phase is 1' in green, with a short camera shake.",
      "At 6 s: a red 'Run trigger skipped my condition' (known: 41 doesn't check conditions).",
      "Walk ahead into the zone after 3 s: NOTHING should show. A red 'The zone skipped my condition' means zone links skip conditions too.",
      "At about 8.5 s: 'Rolled a N' with N from 1 to 6. Replay: N changes.",
    ],
  },
  {
    // Objects placed and linked by hand (src/triggers/links.ts): blow it up, press it, walk in.
    file: "probe_trigger_links",
    title: "Probe Linked Objects",
    // No allies: they press buttons too, before you get there.
    params: { mission: "hostage", faction: "militia", difficulty: 1, allies: 0, ambushes: 0, reinforcements: "off" },
    edit: (r) => {
      // custom_1: a barrel; blowing it up shakes the screen and shows a message.
      r = addTrigger(r, "manual");
      r = addAction(r, "custom_1", "message", { message: "[color=orange]Boom: the barrel's trigger ran.[/color]" });
      r = addAction(r, "custom_1", "cameraShake", { duration: "800", intensity: "6" });
      r = placeLinked(r, "custom_1", "barrel", ahead(r, 700));
      // custom_2: a button; pressing it shows a message, then drops an ammo crate next to it 2 s later.
      r = addTrigger(r, "manual");
      const at = ahead(r, 400);
      r = placeLinked(r, "custom_2", "button", at, "Call supplies");
      r = addAction(r, "custom_2", "message", { message: "Supplies inbound..." });
      r = addAction(r, "custom_2", "createObject", { type: "crate", position: `${at.x + 60}, ${at.y}`, object: '{"crateType":"ammo"}' }, 2000);
      // custom_3: a walk-in zone further on.
      r = addTrigger(r, "manual");
      r = addAction(r, "custom_3", "message", { message: "You walked into the linked zone." });
      return placeLinked(r, "custom_3", "zone", ahead(r, 1100));
    },
    check: [
      "A few steps ahead, a box says 'Call supplies': use it. 'Supplies inbound...' shows, and an ammo crate appears next to it 2 s later.",
      "Go back to the box: it no longer offers to be used (the trigger switched it off). Passed 2026-12-09.",
      "Shoot the explosive barrel further on: it blows up, 'Boom: the barrel's trigger ran.' shows in orange, and the screen shakes.",
      "Walk on: 'You walked into the linked zone.' shows once.",
    ],
  },
  {
    // Does using an object check its trigger's conditions? Zone links do, action 41 doesn't (FORMAT.md §4).
    file: "probe_trigger_interact_conditions",
    title: "Probe Button Conditions",
    // No allies: they press buttons too.
    params: { mission: "hostage", faction: "militia", difficulty: 1, allies: 0, ambushes: 0, reinforcements: "off" },
    edit: (r) => {
      // custom_1: phase = 1 at the start.
      r = addTrigger(r);
      r = addAction(r, "custom_1", "setVar", { id: "phase", value: "1" });
      // custom_2: a button whose trigger needs phase == 2 (false). Runs every time, so the button stays usable.
      r = addTrigger(r, "manual");
      r = editTrigger(r, "custom_2", { once: false, conditions: [{ target: "{vars.phase}", operator: "==", value: "2" }] });
      r = addAction(r, "custom_2", "message", { message: "[color=red]The button skipped my condition[/color]" });
      r = placeLinked(r, "custom_2", "button", ahead(r, 400), "Test A");
      // custom_3: the control, a button whose trigger needs phase == 1 (true).
      r = addTrigger(r, "manual");
      r = editTrigger(r, "custom_3", { once: false, conditions: [{ target: "{vars.phase}", operator: "==", value: "1" }] });
      r = addAction(r, "custom_3", "message", { message: "[color=lime]Button B: my condition held (phase is {vars.phase})[/color]" });
      return placeLinked(r, "custom_3", "button", ahead(r, 800), "Test B");
    },
    check: [
      "A few steps ahead, use the 'Test A' box (a couple of times). NOTHING should show. A red 'The button skipped my condition' means interact links skip conditions, like action 41. Passed 2026-12-09: nothing showed.",
      "Further on, use the 'Test B' box: a green 'Button B: my condition held (phase is 1)' each time. Nothing here means the buttons or the var are broken, so Test A tells us nothing.",
    ],
  },
  {
    // Enums that were 🟡 until this probe passed (2026-12-09): game started, tick, screen flash, fade in.
    file: "probe_trigger_unverified",
    title: "Probe Unverified Triggers",
    params: { mission: "hostage", faction: "militia", difficulty: 1, ambushes: 0, reinforcements: "off" },
    edit: (r) => {
      r = addTrigger(r, "gameStarted");
      r = addAction(r, "custom_1", "setVar", { id: "started", value: "1" });
      r = addTrigger(r);
      r = addAction(r, "custom_2", "message", { message: "Game started set started = {vars.started} (1 means event 7 ran before the start)" }, 1000);
      r = addTrigger(r, "tick");
      r = addAction(r, "custom_3", "message", { message: "Tick event ran (once)" }, 4000);
      r = addAction(r, "custom_3", "screenFlash", { duration: "400" }, 4000);
      r = addTrigger(r);
      r = addAction(r, "custom_4", "fadeIn", { duration: "3000" }, 8000);
      return r;
    },
    check: [
      "At about 1 s: 'Game started set started = 1' (event 7 ✅). '= {vars.started}' or nothing: it didn't run.",
      "At about 4 s (or a tick after): 'Tick event ran (once)' and a white screen flash (event 5 and action 25/16 ✅). Say if the flash was missing.",
      "At 8 s: the screen fades in from black over 3 s (action 25/12 ✅).",
    ],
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
