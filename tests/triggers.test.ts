import { describe, expect, it } from "vitest";
import { advancedView } from "../src/edit";
import { type GenerateParams, type GenerateResult, MISSIONS, generateOperation } from "../src/generate";
import { OPTION_CHOICES, OPTION_DEFAULTS, parseOptions } from "../src/options";
import type { Trigger } from "../src/ops/triggers";
import { addAction, addTrigger, customTriggerId, editAction, editTrigger, moveAction, moveStep, removeAction, removeTrigger } from "../src/triggers/edit";
import { previewMarkers, summaryLines } from "../src/describe";
import { convertToMission } from "../src/triggers/mission";
import { type ParamValue, RECIPES, addRecipe } from "../src/triggers/recipes";
import { linkObject, nearestObject, placeLinked, unlinkObject } from "../src/triggers/links";
import { pasteTriggers, replaceTrigger, triggerJson } from "../src/triggers/paste";
import { triggerViews } from "../src/triggers/view";
import { triggerWarnings, validateOperation } from "../src/validate";
import { testMap } from "./fixtures";

const base = { date: "2026-12-05T00:00:00.000Z", gameVersion: "0.1.21-beta.3" };
const gen = (p: Partial<GenerateParams> = {}): GenerateResult =>
  generateOperation({ ...base, map: testMap(), seed: 1, difficulty: 3, side: "left", ...p });
const valid = (r: GenerateResult) => expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
const triggersOf = (r: GenerateResult) => (r.envelope.data.map.triggers ?? []) as Trigger[];

describe("trigger view", () => {
  it("describes the generator's triggers in plain words", () => {
    const r = gen({ seed: 2, mission: "hostage", faction: "militia", ambushes: 1 });
    const views = triggerViews(r);
    expect(views.length).toBe(triggersOf(r).length);
    expect(advancedView(r).triggers).toEqual(views);
    const ambush = views.find((v) => v.id.startsWith("trigger_ambush_"))!;
    expect(ambush.origin).toBe("generated");
    expect(ambush.when).toMatch(/^When a player walks into zone /);
    expect(ambush.once).toBe(true);
    expect(ambush.confidence).toBe("verified");
    expect(ambush.position).toBeDefined();
    expect(ambush.actions[0]!.label).toBe("On-screen message");
    expect(ambush.actions.slice(1).every((a) => a.label === "Spawn an object" && a.detail.startsWith("enemy "))).toBe(true);
  });
});

describe("removeTrigger", () => {
  it("takes out the trigger, its zone and its spawn points, and stays valid", () => {
    const r = gen({ seed: 2, mission: "hostage", faction: "militia", ambushes: 2 });
    const ambush = triggersOf(r).find((t) => t.id.startsWith("trigger_ambush_"))!;
    const zone = r.envelope.data.map.objects.find((o) => o.playerCollideTriggerId === ambush.id)!;
    const after = removeTrigger(r, ambush.id);
    valid(after);
    expect(triggersOf(after).some((t) => t.id === ambush.id)).toBe(false);
    expect(after.envelope.data.map.objects.some((o) => o.id === zone.id)).toBe(false);
    expect(after.summary.ambushes.zones).toBe(r.summary.ambushes.zones - 1);
    expect(after.summary.edits).toBe(1);
    // The original is untouched (undo).
    expect(triggersOf(r).some((t) => t.id === ambush.id)).toBe(true);
  });

  it("unlinks a hostage's reinforcements", () => {
    const r = gen({ seed: 2, mission: "hostage", faction: "militia" });
    const t = triggersOf(r).find((x) => x.id.startsWith("trigger_hostage_"))!;
    const after = removeTrigger(r, t.id);
    valid(after);
    expect(after.envelope.data.map.objects.some((o) => o.interactTriggerId === t.id)).toBe(false);
    expect(after.summary.hostages!.reinforcements).toBeLessThan(r.summary.hostages!.reinforcements);
  });

  it("throws on a missing trigger", () => {
    expect(() => removeTrigger(gen(), "nope")).toThrow('No trigger "nope"');
  });
});

const add = (r: GenerateResult, id: string, values: Record<string, ParamValue> = {}, at?: { x: number; y: number }) => addRecipe(r, id, values, at);

describe("recipes", () => {
  it("every recipe adds valid scripting in every mode it allows, deterministically", () => {
    for (const recipe of RECIPES) {
      for (const mission of ["hostage", "sabotage", "assassination", "elimination", "scripted"] as const) {
        const rolled = gen({ seed: 7, mission: mission === "scripted" ? "hostage" : mission, faction: "militia" });
        const r = mission === "scripted" ? convertToMission(rolled) : rolled;
        if (recipe.missionOnly && mission !== "scripted") {
          expect(() => add(r, recipe.id)).toThrow(/convert the op to a mission first/);
          continue;
        }
        if (recipe.id.startsWith("obj_")) continue; // objective chains: "scripted missions" below
        if (recipe.spawns && mission === "elimination") {
          expect(() => add(r, recipe.id)).toThrow(/doesn't count/);
          continue;
        }
        const after = add(r, recipe.id);
        valid(after);
        expect(triggerWarnings(after.envelope)).toEqual([]);
        expect(JSON.stringify(add(r, recipe.id).envelope)).toBe(JSON.stringify(after.envelope));
        const mine = triggersOf(after).filter((t) => t.id.startsWith(`recipe_${recipe.id}_`));
        expect(mine.length).toBeGreaterThan(0);
        expect(after.summary.handTriggers).toBe((r.summary.handTriggers ?? 0) + triggersOf(after).length - triggersOf(r).length);
        // And it comes out cleanly, all its triggers at once, whichever one is removed.
        const removed = removeTrigger(after, mine[mine.length - 1]!.id);
        expect(triggersOf(removed).length).toBe(triggersOf(r).length);
        valid(removed);
        expect(removed.envelope.data.map.objects.length).toBe(r.envelope.data.map.objects.length);
        expect(removed.summary.handTriggers).toBe(r.summary.handTriggers);
      }
    }
  });

  it("goes where the user picked, snapped to the floor", () => {
    const r = gen({ seed: 2, mission: "hostage" });
    const start = r.envelope.data.player.position;
    const after = add(r, "message_zone", { message: "Hello", once: false }, { x: start.x + 300, y: start.y - 40 });
    valid(after);
    const t = triggersOf(after).find((x) => x.id === "recipe_message_zone_1")!;
    expect(t.numExecutions).toBeUndefined();
    expect(t.actions[0]!.gameEvent.message).toBe("Hello");
    const zone = after.envelope.data.map.objects.find((o) => o.playerCollideTriggerId === t.id)!;
    expect(Math.abs(zone.position.x - (start.x + 300))).toBeLessThan(30);
    expect(() => add(r, "message_zone", {}, { x: 0, y: -100000 })).toThrow(/isn't near a floor/);
  });

  it("numbers repeated recipes and checks values", () => {
    const r = add(add(gen({ mission: "hostage" }), "message_zone"), "message_zone");
    expect(triggersOf(r).filter((t) => t.id.startsWith("recipe_message_zone_")).map((t) => t.id)).toEqual(["recipe_message_zone_1", "recipe_message_zone_2"]);
    expect(() => add(r, "message_zone", { message: " " })).toThrow("Message can't be empty");
    expect(() => add(r, "message_zone", { nope: 1 })).toThrow('has no "nope"');
    expect(() => add(r, "nope")).toThrow('Unknown recipe "nope"');
  });

  it("an ambush zone brings the chosen enemies, as many as asked", () => {
    const r = gen({ seed: 5, mission: "hostage", faction: "militia", ambushes: 0 });
    const after = add(r, "ambush_zone", { enemies: "zombies", size: 5 });
    valid(after);
    const t = triggersOf(after).find((x) => x.id === "recipe_ambush_zone_1")!;
    const spawns = t.actions.filter((a) => a.gameEvent.eventId === 21);
    expect(spawns).toHaveLength(5);
    expect(spawns.every((a) => typeof a.gameEvent.zombieType === "string")).toBe(true);
    expect(after.summary.mix).toBeDefined();
    expect(advancedView(after).groups.find((g) => g.id === "trigger:recipe_ambush_zone_1")?.units).toHaveLength(5);
    expect(() => add(r, "ambush_zone", { size: 0 })).toThrow("How many must be 1-12");
  });

  it("timed waves come at the start plus the given times, from one spawn point", () => {
    const r = gen({ seed: 6, mission: "sabotage", faction: "spetsnaz", ambushes: 0 });
    const after = add(r, "timed_wave", { first: 30, waves: 3, every: 45, size: 2 });
    valid(after);
    const t = triggersOf(after).find((x) => x.id === "recipe_timed_wave_1")!;
    expect(t.event).toEqual({ eventId: 8 });
    expect(t.numExecutions).toBe(1);
    const messages = t.actions.filter((a) => a.gameEvent.eventId === 25).map((a) => a.delay);
    expect(messages).toEqual([30000, 75000, 120000]);
    expect(t.actions.filter((a) => a.gameEvent.eventId === 21)).toHaveLength(6);
    expect(after.spawnPoints.length).toBe(r.spawnPoints.length + 1);
    expect(() => add(r, "timed_wave", { first: 3000, waves: 1 })).toThrow(/time limit/);
  });

  it("a switch is a usable box on the floor that runs its trigger once", () => {
    const r = gen({ seed: 8, mission: "hostage", faction: "militia" });
    const after = add(r, "switch", { label: "Generator", effect: "lights", time: 3 });
    valid(after);
    const box = after.envelope.data.map.objects.find((o) => o.interactTriggerId === "recipe_switch_1")!;
    expect(box).toMatchObject({ type: "obstacle", bInteractable: true, interactText: "Generator", interactTime: 3, uses: 1 });
    expect(after.placements.some((p) => p.id === box.id)).toBe(true);
    const t = triggersOf(after).find((x) => x.id === "recipe_switch_1")!;
    expect(t.actions[0]!.gameEvent).toEqual({ eventId: 23, id: box.id, data: { bInteractable: false } }); // spent once used
    expect(t.actions.filter((a) => a.gameEvent.eventId === 23 && a.gameEvent.query).map((a) => a.gameEvent.query)).toEqual([{ frame: "light" }, { frame: "lightbulb" }]);
    const removed = removeTrigger(after, t.id);
    expect(removed.placements.some((p) => p.id === box.id)).toBe(false);
  });

  it("a kill counter counts enemy kills in a var and fires once at the number", () => {
    const elim = gen({ seed: 9, mission: "elimination", faction: "militia" });
    expect(() => add(elim, "kill_counter")).toThrow(/doesn't count/);
    const after = add(elim, "kill_counter", { kills: 5, then: "nothing" });
    valid(after);
    const ids = triggersOf(after).map((t) => t.id).filter((id) => id.startsWith("recipe_"));
    expect(ids).toEqual(["recipe_kill_counter_1_start", "recipe_kill_counter_1", "recipe_kill_counter_1_reached"]);
    const [start, count, reached] = ids.map((id) => triggersOf(after).find((t) => t.id === id)!);
    expect(start!.actions[0]!.gameEvent).toEqual({ eventId: 45, id: "recipe_kill_counter_1_kills", value: 0 });
    expect(count!.event).toEqual({ eventId: 24, type: 50, team: 1 });
    expect(reached!.event).toEqual({ eventId: 45, id: "recipe_kill_counter_1_kills", value: 5 });
    const second = add(after, "kill_counter", { then: "nothing" });
    expect(triggersOf(second).some((t) => t.id === "recipe_kill_counter_2")).toBe(true);
  });

  it("shoot to trigger watches a new barrel or the nearest enemy", () => {
    const r = gen({ seed: 10, mission: "hostage", faction: "militia", ambushes: 0 });
    const barrel = add(r, "shoot_trigger", { then: "nothing", when: "destroyed" });
    valid(barrel);
    const t = triggersOf(barrel).find((x) => x.id === "recipe_shoot_trigger_1")!;
    const target = barrel.envelope.data.map.objects.find((o) => o.id === t.event.id)!;
    expect(target).toMatchObject({ type: "obstacle", frame: "barrel_explosive" });
    expect(t.event).toMatchObject({ eventId: 24, type: 50 });
    expect(removeTrigger(barrel, t.id).envelope.data.map.objects.some((o) => o.id === target.id)).toBe(false);

    const enemy = r.envelope.data.map.objects.find((o) => r.placements.some((p) => p.id === o.id && p.kind === "enemy"))!;
    const hit = add(r, "shoot_trigger", { target: "enemy", size: 2 }, { x: enemy.position.x, y: enemy.position.y });
    valid(hit);
    const t2 = triggersOf(hit).find((x) => x.id === "recipe_shoot_trigger_1")!;
    expect(t2.event).toMatchObject({ eventId: 24, type: 48 });
    expect(hit.envelope.data.map.objects.find((o) => o.id === t2.event.id)?.team).toBe(1);
    // Removing it leaves the enemy in place.
    expect(removeTrigger(hit, t2.id).envelope.data.map.objects.some((o) => o.id === t2.event.id)).toBe(true);
  });

  it("a random event rolls a var and runs one outcome per number", () => {
    const elim = gen({ seed: 11, mission: "elimination", faction: "militia" });
    const after = add(elim, "random_event", { by: "box", outcome1: "supplies", outcome2: "nothing", outcome3: "none" });
    valid(after);
    const main = triggersOf(after).find((t) => t.id === "recipe_random_event_1")!;
    expect(main.actions[2]!.gameEvent).toEqual({ eventId: 45, id: "recipe_random_event_1_roll", value: "{randomInt:1,2}" });
    const outcomes = triggersOf(after).filter((t) => t.id.startsWith("recipe_random_event_1_outcome"));
    expect(outcomes.map((t) => t.event.value)).toEqual([1, 2]);
    expect(outcomes[0]!.actions[1]!.gameEvent).toMatchObject({ eventId: 21, type: "crate", crateType: "ammo" });
    expect(() => add(elim, "random_event", { outcome2: "none", outcome3: "none", outcome1: "nothing" })).toThrow("at least 2 outcomes");
  });
});

describe("scripted missions", () => {
  it("picking Mission makes a scripted op that starts won when every enemy is dead, with no hand edits", () => {
    const r = gen({ seed: 3, mission: "mission" });
    valid(r);
    expect(r.envelope.data.gameModeID).toBe("mission");
    expect(r.envelope.data.map.gameModeId).toBe("mission");
    expect(r.summary).toMatchObject({ mission: "elimination", scriptedFrom: "op_elimination" });
    expect(r.summary.edits).toBeUndefined();
    expect(triggersOf(r).some((t) => t.id.startsWith("recipe_win_all_dead_"))).toBe(true);
    expect(summaryLines(r.summary)[0]).toContain("(scripted mission, ");
    // The same enemies as the elimination op from that seed.
    const base = gen({ seed: 3, mission: "elimination" });
    expect(r.summary.enemies).toEqual(base.summary.enemies);
    const parsed = parseOptions({ ...OPTION_DEFAULTS, mission: "mission" });
    expect(parsed.ok && parsed.params.mission).toBe("mission");
  });

  it("are never rolled: random picks only the built-in modes", () => {
    expect(MISSIONS as readonly string[]).not.toContain("mission");
    expect(OPTION_CHOICES.mission).toContain("mission"); // picked by name only
    for (let seed = 1; seed <= 40; seed++) {
      const r = gen({ seed, mission: "random" });
      expect(r.envelope.data.gameModeID).not.toBe("mission");
      expect(r.summary.scriptedFrom).toBeUndefined();
    }
  });

  it("converting sets both mode fields and adds a win when every enemy is dead", () => {
    const r = gen({ seed: 12, mission: "sabotage", faction: "militia" });
    const m = convertToMission(r);
    valid(m);
    expect(m.envelope.data.gameModeID).toBe("mission");
    expect(m.envelope.data.map.gameModeId).toBe("mission");
    expect(m.summary.scriptedFrom).toBe("op_bomb");
    // A tick check (conditions hold on tick events, not on run triggers), off until 2 s in, that
    // turns itself off when it wins.
    const check = triggersOf(m).find((t) => t.id === "recipe_win_all_dead_1_check")!;
    expect(check.event).toEqual({ eventId: 5 });
    expect(check.bDisabled).toBe(true);
    expect(check.conditions).toEqual([{ target: "{teams.1.length || 0}", operator: "==", value: 0 }]);
    expect(check.actions.map((a) => a.gameEvent)).toEqual([
      { eventId: 46, id: check.id, bDisabled: true },
      expect.objectContaining({ eventId: 25, type: 3 }),
      expect.objectContaining({ eventId: 9, result: 1, winningTeam: 0 }),
    ]);
    expect(triggersOf(m).find((t) => t.id === "recipe_win_all_dead_1")!.actions[0]).toEqual({ delay: 2000, gameEvent: { eventId: 46, id: check.id, bDisabled: false } });
    expect(triggerWarnings(m.envelope)).toEqual([]);
    expect(() => convertToMission(m)).toThrow("already a scripted mission");
    // Without a win it can't be won: the validator says so.
    const noWin = removeTrigger(m, "recipe_win_all_dead_1");
    expect(validateOperation(noWin.envelope, noWin.analysis, noWin.placements, noWin.spawnPoints)).toContain(
      "a scripted mission needs a way to win (a trigger that ends the match with a win)",
    );
  });

  it("objective steps chain in order and the last one wins", () => {
    const m = convertToMission(gen({ seed: 13, mission: "hostage", faction: "militia", ambushes: 0 }));
    const enemy = m.envelope.data.map.objects.find((o) => m.placements.some((p) => p.id === o.id && p.kind === "enemy"))!;
    let r = add(m, "obj_kill", { kills: 3 });
    r = add(r, "obj_reach");
    r = add(r, "obj_use");
    r = add(r, "obj_destroy", {}, { x: enemy.position.x, y: enemy.position.y });
    valid(r);
    expect(triggerWarnings(r.envelope)).toEqual([]);
    const t = (id: string) => triggersOf(r).find((x) => x.id === id)!;
    // The "every enemy dead" win went when the first objective came.
    expect(triggersOf(r).some((x) => x.id.startsWith("recipe_win_all_dead_"))).toBe(false);
    expect(t("recipe_obj_kill_1_start").event).toEqual({ eventId: 8 });
    expect(t("recipe_obj_kill_1_start").actions[1]!.gameEvent).toMatchObject({ eventId: 15, type: 27, id: "recipe_obj_kill_1", maxProgress: 3, bAutoComplete: true });
    expect(t("recipe_obj_kill_1").conditions).toEqual([{ target: "{vars.mission_stage}", operator: "==", value: 1 }]);
    expect(t("recipe_obj_kill_1_done").actions[1]!.gameEvent).toEqual({ eventId: 41, id: "recipe_obj_reach_1_start" });
    // A zone (or switch) only sets a flag, cleared at the step's start; a tick check guarded by the
    // stage completes it. No conditions on a trigger the game may run without checking them.
    expect(t("recipe_obj_reach_1").conditions).toEqual([]);
    expect(t("recipe_obj_reach_1").actions.map((a) => a.gameEvent)).toEqual([{ eventId: 45, id: "recipe_obj_reach_1_reached", value: 1 }]);
    expect(t("recipe_obj_reach_1_start").actions.map((a) => a.gameEvent)).toContainEqual({ eventId: 45, id: "recipe_obj_reach_1_reached", value: 0 });
    expect(t("recipe_obj_reach_1_check")).toMatchObject({
      event: { eventId: 5 },
      conditions: [
        { target: "{vars.recipe_obj_reach_1_reached}", operator: "==", value: 1 },
        { target: "{vars.mission_stage}", operator: "==", value: 2 },
      ],
    });
    expect(t("recipe_obj_use_1_check").actions.map((a) => a.gameEvent.eventId)).toEqual([46, 15, 23]);
    expect(t("recipe_obj_destroy_1_check").conditions.map((c) => c.value)).toEqual([1, 4]);
    expect(t("recipe_obj_use_1_done").actions[1]!.gameEvent).toEqual({ eventId: 41, id: "recipe_obj_destroy_1_start" });
    expect(t("recipe_obj_destroy_1_done").actions[1]!.gameEvent).toMatchObject({ eventId: 9, result: 1 });
    expect(t("recipe_obj_destroy_1").event).toMatchObject({ eventId: 24, type: 50, id: enemy.id });

    // Out of the middle: the chain closes up around it.
    const noReach = removeTrigger(r, "recipe_obj_reach_1");
    valid(noReach);
    expect(triggersOf(noReach).find((x) => x.id === "recipe_obj_kill_1_done")!.actions[1]!.gameEvent).toEqual({ eventId: 41, id: "recipe_obj_use_1_start" });
    // The first: the next one starts at match start.
    const noKill = removeTrigger(r, "recipe_obj_kill_1_start");
    valid(noKill);
    expect(triggersOf(noKill).find((x) => x.id === "recipe_obj_reach_1_start")!.event).toEqual({ eventId: 8 });
    // The last: the one before wins.
    const noDestroy = removeTrigger(r, "recipe_obj_destroy_1");
    valid(noDestroy);
    expect(triggersOf(noDestroy).find((x) => x.id === "recipe_obj_use_1_done")!.actions[1]!.gameEvent).toMatchObject({ eventId: 9, result: 1 });
  });

  it("hold out completes on a timer, and losses end the match", () => {
    const m = convertToMission(gen({ seed: 14, mission: "hostage", faction: "militia", allies: 2, ambushes: 0 }));
    const r = add(add(add(m, "obj_hold", { seconds: 60, size: 2, every: 20 }), "loss_friendly", { who: "both" }), "loss_timer", { minutes: 5 });
    valid(r);
    const t = (id: string) => triggersOf(r).find((x) => x.id === id)!;
    const start = t("recipe_obj_hold_1_start");
    expect(start.actions.find((a) => a.gameEvent.eventId === 41)).toMatchObject({ delay: 60000, gameEvent: { id: "recipe_obj_hold_1_check" } });
    expect(start.actions.filter((a) => a.gameEvent.eventId === 21)).toHaveLength(6);
    // Allies (2) and the hostage: one loss trigger each.
    const losses = triggersOf(r).filter((x) => x.id.startsWith("recipe_loss_friendly_1"));
    expect(losses).toHaveLength(3);
    expect(losses.every((x) => x.actions[1]!.gameEvent.result === 3)).toBe(true);
    const timer = t("recipe_loss_timer_1");
    expect(timer.actions.map((a) => a.delay)).toEqual([240000, 290000, 300000, 301500]);
    expect(() => add(m, "loss_timer", { minutes: 60 })).toThrow(/shorter than/);
  });

  it("objectives move up and down the chain, and show numbered on the preview", () => {
    const m = convertToMission(gen({ seed: 15, mission: "hostage", faction: "militia", ambushes: 0 }));
    let r = add(add(add(m, "obj_reach", { text: "A" }), "obj_use", { text: "B" }), "obj_kill", { text: "C" });
    expect(advancedView(r).steps.map((s) => s.text)).toEqual(["A", "B", "C"]);
    r = moveStep(r, "recipe_obj_kill_1", -1);
    r = moveStep(r, "recipe_obj_kill_1", -1);
    valid(r);
    expect(advancedView(r).steps.map((s) => s.text)).toEqual(["C", "A", "B"]);
    const brief = summaryLines(r.summary);
    expect(brief).toContain("  Goals:    1. C → 2. A → 3. B (the last one wins)");
    expect(brief.some((l) => l.startsWith("  Rescue:"))).toBe(false);
    const t = (id: string) => triggersOf(r).find((x) => x.id === id)!;
    expect(t("recipe_obj_kill_1_start").event).toEqual({ eventId: 8 });
    expect(t("recipe_obj_reach_1_start").event).toEqual({ eventId: null });
    expect(t("recipe_obj_kill_1").conditions[0]!.value).toBe(1);
    expect(t("recipe_obj_use_1_done").actions[1]!.gameEvent).toMatchObject({ eventId: 9, result: 1 });
    expect(() => moveStep(r, "recipe_obj_kill_1", -1)).toThrow("already the first");
    const objectives = previewMarkers(r).filter((x) => x.kind === "objective");
    expect(objectives.map((x) => x.label)).toEqual(["2", "3"]); // reach and use have waypoints; kill has none
  });
});

describe("free-form trigger editor", () => {
  it("adds an empty custom trigger at match start, then edits its event, flags and conditions", () => {
    const r = gen({ seed: 2, mission: "hostage", faction: "militia" });
    const id = customTriggerId(r);
    expect(id).toBe("custom_1");
    let next = addTrigger(r);
    valid(next);
    let t = triggersOf(next).find((x) => x.id === id)!;
    expect(t).toMatchObject({ event: { eventId: 8 }, numExecutions: 1, actions: [], conditions: [] });
    expect(customTriggerId(next)).toBe("custom_2");

    const hostage = next.envelope.data.map.objects.find((o) => o.bHostage === true)!;
    next = editTrigger(next, id, {
      event: "objectKilled",
      fields: { id: hostage.id, team: "" },
      once: false,
      disabled: true,
      conditions: [{ target: "{teams.0.length}", operator: "==", value: "0" }],
    });
    valid(next);
    t = triggersOf(next).find((x) => x.id === id)!;
    expect(t.event).toEqual({ eventId: 24, type: 50, id: hostage.id });
    expect(t.numExecutions).toBeUndefined();
    expect(t.bDisabled).toBe(true);
    expect(t.conditions).toEqual([{ target: "{teams.0.length}", operator: "==", value: 0 }]);
    expect(triggerViews(next).find((v) => v.id === id)!.origin).toBe("custom");
  });

  it("keeps the fields the new event shares, and refuses what the game wouldn't take", () => {
    expect(() => addTrigger(gen({ seed: 2, mission: "hostage" }), "varSet")).toThrow(/needs Variable/);
    const r = addTrigger(gen({ seed: 2, mission: "hostage" }), "varSet", { id: "score" });
    const set = editTrigger(r, "custom_1", { fields: { value: "{randomInt:1,6}" } });
    expect(triggersOf(set).find((t) => t.id === "custom_1")!.event).toEqual({ eventId: 45, id: "score", value: "{randomInt:1,6}" });
    expect(() => editTrigger(set, "custom_1", { fields: { value: "abc" } })).toThrow(/number or an \{expression\}/);
    expect(() => editTrigger(set, "custom_1", { event: "objectDamaged" })).toThrow(/needs Object/);
    expect(() => editTrigger(set, "custom_1", { event: "unknown3" })).toThrow(/isn't proven/);
    expect(() => editTrigger(set, "custom_1", { conditions: [{ target: "{vars.score}", operator: ">", value: "3" }] })).toThrow(/isn't proven/);
    expect(() => editTrigger(set, "custom_1", { conditions: [{ target: " ", operator: "==", value: "3" }] })).toThrow(/something to test/);
    expect(() => editTrigger(set, "nope", {})).toThrow(/No trigger/);
  });

  it("an inferred event is allowed, and reported as a warning", () => {
    const r = addTrigger(gen({ seed: 2, mission: "hostage" }), "pawnSpawned");
    valid(r);
    expect(triggerWarnings(r.envelope).some((w) => w.includes("custom_1"))).toBe(true);
    expect(triggerViews(r).find((v) => v.id === "custom_1")!.confidence).toBe("inferred");
  });
});

describe("free-form action editor", () => {
  const start = () => addTrigger(gen({ seed: 2, mission: "hostage", faction: "militia" }));
  const actionsOf = (r: GenerateResult, id = "custom_1") => triggersOf(r).find((t) => t.id === id)!.actions;

  it("adds, edits, moves and removes actions, staying valid", () => {
    let r = addAction(start(), "custom_1", "message", { message: "Hello" });
    r = addAction(r, "custom_1", "setVar", { id: "phase", value: "2" }, 1500);
    valid(r);
    expect(actionsOf(r)).toEqual([
      { delay: 0, gameEvent: { eventId: 25, type: 3, message: "Hello" } },
      { delay: 1500, gameEvent: { eventId: 45, id: "phase", value: 2 } },
    ]);
    r = moveAction(r, "custom_1", 1, -1);
    expect(actionsOf(r).map((a) => a.gameEvent.eventId)).toEqual([45, 25]);
    r = editAction(r, "custom_1", 1, { fields: { message: "[color=red]Go[/color]" }, delay: 3000 });
    expect(actionsOf(r)[1]).toEqual({ delay: 3000, gameEvent: { eventId: 25, type: 3, message: "[color=red]Go[/color]" } });
    // Changing what it does keeps fields of the same name and kind (message -> message).
    expect(() => editAction(r, "custom_1", 1, { action: "chatMessage" })).toThrow(/isn't proven/);
    r = removeAction(r, "custom_1", 0);
    valid(r);
    expect(actionsOf(r)).toHaveLength(1);
    const v = triggerViews(r).find((x) => x.id === "custom_1")!.actions[0]!;
    expect(v).toMatchObject({ key: "message", values: { message: "[color=red]Go[/color]" }, delay: 3000 });
    expect(() => moveAction(r, "custom_1", 0, 1)).toThrow(/last action/);
    expect(() => removeAction(r, "custom_1", 5)).toThrow(/no action 6/);
  });

  it("checks links and required fields like the rest of the validator", () => {
    let r = start();
    expect(() => addAction(r, "custom_1", "runTrigger")).toThrow(/needs Trigger/);
    r = addAction(r, "custom_1", "runTrigger", { id: "nowhere" });
    expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints).join()).toMatch(/missing trigger "nowhere"/);
    r = editAction(r, "custom_1", 0, { fields: { id: "custom_1" } });
    valid(r);
    expect(() => editAction(r, "custom_1", 0, { delay: -1 })).toThrow(/0 or more/);
    expect(() => addAction(r, "custom_1", "client20")).toThrow(/isn't proven/);
  });

  it("a hand-made spawn snaps to a reachable floor and becomes a spawn point", () => {
    const r0 = start();
    const near = r0.spawnPoints[0] ?? { x: r0.envelope.data.player.position.x + 300, y: r0.envelope.data.player.position.y };
    const r = addAction(r0, "custom_1", "createObject", { type: "crate", position: `${near.x + 7}, ${near.y - 200}`, object: '{"crateType":"ammo"}' });
    valid(r);
    const g = actionsOf(r)[0]!.gameEvent as unknown as Record<string, unknown> & { position: { x: number; y: number } };
    expect(g).toMatchObject({ eventId: 21, type: "crate", crateType: "ammo" });
    expect(r.spawnPoints.some((sp) => sp.x === g.position.x && sp.y === g.position.y)).toBe(true);
    const v = triggerViews(r).find((x) => x.id === "custom_1")!.actions[0]!;
    expect(v.values).toEqual({ type: "crate", position: g.position, object: { crateType: "ammo" } });
    // Taking it out takes its spawn point too.
    const out = removeAction(r, "custom_1", 0);
    expect(out.spawnPoints.length).toBe(r0.spawnPoints.length);
    expect(() => addAction(r0, "custom_1", "createObject", { type: "crate", position: "999999, 999999" })).toThrow(/No floor/);
    expect(() => addAction(r0, "custom_1", "createObject", { type: "crate", position: "0, 0", object: "[1]" })).toThrow(/JSON object/);
  });
});

describe("trigger JSON and paste-in", () => {
  const errorsOf = (r: GenerateResult) => validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints);
  // The shape of a hand-written slot machine: a linked spin trigger that rolls vars, and checks
  // that chain through an unknown event and action 3 instead of action 41.
  const slot = {
    id: "slot",
    name: "slot",
    triggers: [
      {
        id: "trigger_spin",
        bDisabled: false,
        event: { eventId: null },
        conditions: [],
        actions: [
          { delay: 0, gameEvent: { eventId: 45, id: "n1", value: "{randomInt:1,6}" } },
          { delay: 0, gameEvent: { eventId: 3, slotCheck: true } },
          { delay: 500, gameEvent: { eventId: 41, id: "trigger_check" } },
        ],
      },
      {
        id: "trigger_check",
        bDisabled: false,
        event: { eventId: 3, slotCheck: true },
        conditions: [{ target: "{vars.n1}", operator: "==", value: 6 }],
        actions: [{ delay: 0, gameEvent: { eventId: 25, type: 4, message: "win" } }],
      },
    ],
  };

  it("takes a map's triggers, renaming reserved ids and following their links", () => {
    const r = gen({ seed: 2, mission: "hostage" });
    const { result, ids } = pasteTriggers(r, JSON.stringify(slot));
    expect(ids).toEqual(["pasted_trigger_spin", "pasted_trigger_check"]);
    const spin = triggersOf(result).find((t) => t.id === "pasted_trigger_spin")!;
    expect(spin.actions[2]!.gameEvent).toEqual({ eventId: 41, id: "pasted_trigger_check" });
    // The validator refuses the unknown enums, with reasons.
    const errors = errorsOf(result).join("\n");
    expect(errors).toMatch(/pasted_trigger_spin: action 2 uses 3, which is not a known enum/);
    expect(errors).toMatch(/pasted_trigger_check: event uses 3 "Unknown event 3", which is unverified/);
    expect(errors).toMatch(/pasted_trigger_check: action 1 uses 25\/4 "Chat message \(\?\)", which is unverified/);
  });

  it("the fixed version (run the check with action 41, on-screen message) goes in clean", () => {
    const fixed = structuredClone(slot);
    fixed.triggers[0]!.actions.splice(1, 1);
    fixed.triggers[1]!.event = { eventId: null } as typeof fixed.triggers[1]["event"];
    fixed.triggers[1]!.actions[0]!.gameEvent = { eventId: 25, type: 3, message: "win" };
    const { result } = pasteTriggers(gen({ seed: 2, mission: "hostage" }), JSON.stringify({ data: { map: fixed } }));
    valid(result);
    expect(triggerViews(result).find((v) => v.id === "pasted_trigger_check")!.when).toBe("When trigger pasted_trigger_spin runs it");
  });

  it("takes one trigger or a list; clashing ids get a number", () => {
    let r = addTrigger(gen({ seed: 2, mission: "hostage" }));
    const one = triggerJson(r, "custom_1");
    expect(JSON.parse(one)).toMatchObject({ id: "custom_1", event: { eventId: 8 } });
    r = pasteTriggers(r, one).result;
    r = pasteTriggers(r, `[${one}]`).result;
    expect(triggersOf(r).map((t) => t.id).filter((id) => id.startsWith("custom_1"))).toEqual(["custom_1", "custom_1_2", "custom_1_3"]);
    valid(r);
  });

  it("refuses what isn't triggers, with what's wrong", () => {
    const r = gen({ seed: 2, mission: "hostage" });
    expect(() => pasteTriggers(r, "{nope")).toThrow(/isn't valid JSON/);
    expect(() => pasteTriggers(r, '{"a":1}')).toThrow(/No triggers found/);
    expect(() => pasteTriggers(r, "[]")).toThrow(/No triggers in/);
    expect(() => pasteTriggers(r, '[{"id":"x"}]')).toThrow(/needs an event/);
    expect(() => pasteTriggers(r, '[{"id":"x","event":{"eventId":8},"actions":[{"delay":0}]}]')).toThrow(/action 1 needs a gameEvent/);
  });

  it("replaces one trigger with edited JSON, keeping its id", () => {
    const r = addTrigger(gen({ seed: 2, mission: "hostage" }));
    const edited = { id: "renamed", event: { eventId: 8 }, actions: [{ delay: 0, gameEvent: { eventId: 25, type: 3, message: "Hi" } }] };
    const next = replaceTrigger(r, "custom_1", JSON.stringify(edited));
    valid(next);
    expect(triggersOf(next).find((t) => t.id === "custom_1")).toEqual({ id: "custom_1", bDisabled: false, event: { eventId: 8 }, actions: edited.actions, conditions: [] });
    expect(() => replaceTrigger(r, "custom_1", "[1]")).toThrow(/isn't one trigger/);
  });
});

describe("object links", () => {
  /** A hostage op with a linked-only custom trigger that shows a message. */
  const setup = () => {
    let r = addTrigger(gen({ seed: 2, mission: "hostage", faction: "militia" }), "manual");
    r = addAction(r, "custom_1", "message", { message: "Linked!" });
    return r;
  };
  const crateOf = (r: GenerateResult) => r.envelope.data.map.objects.find((o) => o.type === "crate" && o.bGodMode !== true)!;

  it("links an object so using it runs the trigger, and unlinks it", () => {
    const r = setup();
    const crate = crateOf(r);
    let next = linkObject(r, crate.id, "interactTriggerId", "custom_1");
    valid(next);
    const linked = next.envelope.data.map.objects.find((o) => o.id === crate.id)!;
    expect(linked).toMatchObject({ interactTriggerId: "custom_1", bInteractable: true, interactText: "Use" });
    const view = triggerViews(next).find((v) => v.id === "custom_1")!;
    expect(view.when).toMatch(/^When someone uses /);
    expect(view.links).toEqual([expect.objectContaining({ objectId: crate.id, key: "interactTriggerId", confidence: "verified" })]);
    next = unlinkObject(next, crate.id, "interactTriggerId");
    valid(next);
    const back = next.envelope.data.map.objects.find((o) => o.id === crate.id)!;
    expect(back.interactTriggerId).toBeUndefined();
    expect(back.bInteractable).toBeUndefined();
  });

  it("destroying and touching links work too; tick is unverified", () => {
    const r = setup();
    const crate = crateOf(r);
    let next = linkObject(r, crate.id, "killedTriggerId", "custom_1");
    next = linkObject(next, crate.id, "playerCollideTriggerId", "custom_1");
    valid(next);
    expect(triggerViews(next).find((v) => v.id === "custom_1")!.links.map((l) => l.key).sort()).toEqual(["killedTriggerId", "playerCollideTriggerId"]);
    next = linkObject(next, crate.id, "tickTriggerId", "custom_1");
    valid(next);
    expect(triggerWarnings(next.envelope).some((w) => w.includes(`object ${crate.id}`))).toBe(true);
    // Removing the trigger takes every link off.
    const gone = removeTrigger(next, "custom_1");
    valid(gone);
    const o = gone.envelope.data.map.objects.find((x) => x.id === crate.id)!;
    expect([o.killedTriggerId, o.playerCollideTriggerId, o.tickTriggerId, o.interactTriggerId]).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("refuses links that wouldn't work", () => {
    const r = setup();
    const crate = crateOf(r);
    const started = addTrigger(r); // custom_2, on match start
    expect(() => linkObject(started, crate.id, "interactTriggerId", "custom_2")).toThrow(/Only when linked/);
    expect(() => linkObject(r, "nope", "interactTriggerId", "custom_1")).toThrow(/No object/);
    expect(() => linkObject(r, crate.id, "interactTriggerId", "nope")).toThrow(/No trigger/);
    // A hostage already runs its reinforcements when picked up.
    const hostage = r.envelope.data.map.objects.find((o) => o.bHostage === true && typeof o.interactTriggerId === "string")!;
    expect(() => linkObject(r, hostage.id, "interactTriggerId", "custom_1")).toThrow(/unlink it from/);
    const god = { ...crate, id: "god", bGodMode: true };
    const withGod = structuredClone(r);
    withGod.envelope.data.map.objects.push(god);
    expect(() => linkObject(withGod, "god", "killedTriggerId", "custom_1")).toThrow(/can't be destroyed/);
  });

  it("finds the object nearest a picked point", () => {
    const r = setup();
    const crate = crateOf(r);
    expect(nearestObject(r, { x: crate.position.x + 5, y: crate.position.y - 5 })?.id).toBe(crate.id);
    expect(nearestObject(r, { x: 1e7, y: 1e7 })).toBeUndefined();
  });
});

describe("place and link", () => {
  const setup = (mission: GenerateParams["mission"] = "hostage") => addTrigger(gen({ seed: 2, mission, faction: "militia" }), "manual");

  it("puts a button, a barrel or a zone on the floor, linked, in every built-in mode", () => {
    for (const mission of ["hostage", "elimination", "sabotage", "assassination", "mission"] as const) {
      let r = setup(mission);
      r = placeLinked(r, "custom_1", "button", undefined, "Open sesame");
      r = placeLinked(r, "custom_1", "barrel");
      r = placeLinked(r, "custom_1", "zone");
      valid(r);
      const links = triggerViews(r).find((v) => v.id === "custom_1")!.links;
      expect(links.map((l) => l.key)).toEqual(["interactTriggerId", "killedTriggerId", "playerCollideTriggerId"]);
      const button = r.envelope.data.map.objects.find((o) => o.id === links[0]!.objectId)!;
      expect(button).toMatchObject({ frame: "box_small", bGodMode: true, bInteractable: true, interactText: "Open sesame" });
      expect(r.envelope.data.map.objects.find((o) => o.id === links[1]!.objectId)).toMatchObject({ frame: "barrel_explosive" });
      // Removing the trigger takes all three away.
      const gone = removeTrigger(r, "custom_1");
      valid(gone);
      expect(gone.envelope.data.map.objects.some((o) => links.some((l) => l.objectId === o.id))).toBe(false);
      expect(gone.envelope.data.map.objects.length).toBe(setup(mission).envelope.data.map.objects.length);
    }
  });

  it("goes near the picked point, deterministically, and refuses what wouldn't work", () => {
    const r = setup();
    const at = { x: r.envelope.data.player.position.x + 400, y: r.envelope.data.player.position.y };
    const a = placeLinked(r, "custom_1", "barrel", at);
    expect(a.envelope).toEqual(placeLinked(r, "custom_1", "barrel", at).envelope);
    const barrel = a.envelope.data.map.objects.find((o) => o.killedTriggerId === "custom_1")!;
    expect(Math.abs(barrel.position.x - at.x)).toBeLessThan(600);
    expect(() => placeLinked(addTrigger(r), "custom_2", "button")).toThrow(/Only when linked/);
    expect(() => placeLinked(r, "custom_1", "button", undefined, " ")).toThrow(/1 to 40/);
    expect(() => placeLinked(r, "custom_1", "barrel", { x: 1e7, y: 1e7 })).toThrow(/isn't near a floor/);
    expect(() => placeLinked(r, "nope", "barrel")).toThrow(/No trigger/);
  });
});

describe("one-use buttons", () => {
  const off = (r: GenerateResult, objectId: string) =>
    triggersOf(r).find((t) => t.id === "custom_1")!.actions.filter((a) => a.gameEvent.eventId === 23 && a.gameEvent.id === objectId);

  it("a button for a run-once trigger is switched off by it; every time keeps it on", () => {
    let r = addTrigger(gen({ seed: 2, mission: "hostage", faction: "militia" }), "manual"); // runs once
    r = placeLinked(r, "custom_1", "button", undefined, "Call supplies");
    r = addAction(r, "custom_1", "message", { message: "Supplies inbound" });
    valid(r);
    const button = r.envelope.data.map.objects.find((o) => o.interactTriggerId === "custom_1")!;
    expect(off(r, button.id)).toEqual([{ delay: 0, gameEvent: { eventId: 23, id: button.id, data: { bInteractable: false } } }]);
    expect(triggersOf(r).find((t) => t.id === "custom_1")!.actions[0]!.gameEvent.eventId).toBe(23);
    r = editTrigger(r, "custom_1", { once: false });
    valid(r);
    expect(off(r, button.id)).toEqual([]);
    r = editTrigger(r, "custom_1", { once: true });
    expect(off(r, button.id)).toHaveLength(1);
    // Linking an existing object does the same; unlinking takes it off.
    const crate = r.envelope.data.map.objects.find((o) => o.type === "crate" && o.bGodMode !== true && o.interactTriggerId === undefined)!;
    r = linkObject(r, crate.id, "interactTriggerId", "custom_1");
    expect(off(r, crate.id)).toHaveLength(1);
    r = unlinkObject(r, crate.id, "interactTriggerId");
    valid(r);
    expect(off(r, crate.id)).toEqual([]);
  });

  it("the switch and random event recipes switch their box off when used", () => {
    for (const [id, values] of [["switch", { effect: "none" }], ["random_event", { by: "box" }]] as const) {
      const r = addRecipe(gen({ seed: 2, mission: "hostage", faction: "militia" }), id, values as Record<string, ParamValue>);
      const box = r.envelope.data.map.objects.find((o) => o.frame === "box_small" && typeof o.interactTriggerId === "string" && o.interactTriggerId.startsWith(`recipe_${id}_`))!;
      const t = triggersOf(r).find((x) => x.id === box.interactTriggerId)!;
      expect(t.actions[0]!.gameEvent).toEqual({ eventId: 23, id: box.id, data: { bInteractable: false } });
    }
  });
});
