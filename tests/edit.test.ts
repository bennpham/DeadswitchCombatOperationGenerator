import { describe, expect, it } from "vitest";
import { summaryLines } from "../src/describe";
import {
  type UnitRef,
  type UnitView,
  ALLY_TYPE_GROUPS,
  ENEMY_TYPE_GROUPS,
  REGULAR_ZOMBIE_TYPES,
  advancedView,
  duplicateUnit,
  editPlayer,
  editUnit,
  recountSummary,
  removeUnit,
} from "../src/edit";
import { MISSIONS, type GenerateParams, type GenerateResult, generateOperation } from "../src/generate";
import { FLOOR_OFFSET } from "../src/catalog/offsets";
import { yAt } from "../src/map/analyze";
import type { Difficulty } from "../src/ops/context";
import { type Trigger, isSpawnAction } from "../src/ops/triggers";
import { validateOperation } from "../src/validate";
import { testMap } from "./fixtures";

const base = { date: "2026-12-05T00:00:00.000Z", gameVersion: "0.1.21-beta.3" };

function gen(p: Partial<GenerateParams> = {}): GenerateResult {
  return generateOperation({ ...base, map: testMap(), seed: 1, difficulty: 3, side: "left", ...p });
}
const valid = (r: GenerateResult) => expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
const units = (r: GenerateResult, groupId: string): UnitView[] => advancedView(r).groups.find((g) => g.id === groupId)?.units ?? [];
const waveGroups = (r: GenerateResult) => advancedView(r).groups.filter((g) => g.id.startsWith("trigger:"));
const triggers = (r: GenerateResult) => (r.envelope.data.map.triggers ?? []) as Trigger[];
const objectOf = (r: GenerateResult, ref: UnitRef) => {
  if (ref.at !== "object") throw new Error("not an object ref");
  return r.envelope.data.map.objects.find((o) => o.id === ref.id)!;
};

const FACTIONS = ["militia", "zombies", "chickens"] as const;
const refId = (u: UnitView) => (u.ref.at === "object" ? u.ref.id : "");

describe("advancedView and recountSummary", () => {
  it("the recount agrees with the generator on fresh ops", () => {
    for (const mission of MISSIONS) {
      for (const faction of FACTIONS) {
        for (const difficulty of [1, 3, 5] as Difficulty[]) {
          const r = gen({ seed: difficulty * 7, difficulty, mission, faction, ambushes: mission === "elimination" ? 0 : 2 });
          expect(recountSummary(r)).toEqual(r.summary);
        }
      }
    }
  });

  it("lists every generated unit once, in the groups the user expects", () => {
    const r = gen({ seed: 4, difficulty: 5, mission: "assassination", faction: "militia", ambushes: 2 });
    const view = advancedView(r);
    expect(view.player).toEqual(r.envelope.data.player.loadout);
    const vip = units(r, "vip");
    expect(vip.length).toBe(1);
    expect(vip[0]!.removable).toBe(false);
    const listed = view.groups.filter((g) => !g.id.startsWith("trigger:")).flatMap((g) => g.units);
    const kinds = new Set(["enemy", "boss", "turret", "ally"]);
    expect(listed.length).toBe(r.placements.filter((p) => kinds.has(p.kind)).length);
    const spawned = triggers(r).reduce((n, t) => n + t.actions.filter(isSpawnAction).length, 0);
    expect(waveGroups(r).reduce((n, g) => n + g.units.length, 0)).toBe(spawned);
    expect(waveGroups(r).some((g) => g.title.startsWith("Ambush"))).toBe(true);
  });
});

describe("edits", () => {
  it("changes a soldier's loadout and stats without touching the original", () => {
    const r = gen({ seed: 2, mission: "hostage", faction: "militia", ambushes: 1 });
    const before = JSON.stringify(r.envelope);
    const soldier = units(r, "enemies").find((u) => u.kind === "soldier")!;
    const e = editUnit(r, soldier.ref, { weapons: ["m4a1", "deagle"], grenade: "smoke", botSkill: 5, healthMultiplier: 2.5, hold: true });
    valid(e);
    expect(JSON.stringify(r.envelope)).toBe(before);
    const o = objectOf(e, soldier.ref);
    expect((o.inventory as { id: string }[]).map((w) => w.id)).toEqual(["m4a1", "deagle"]);
    expect(o.grenade).toBe("smoke");
    expect(o.botSkill).toBe(5);
    expect(o.healthMultiplier).toBe(2.5);
    expect(o.bHoldPosition).toBe(true);
    expect(o.patrol).toBeUndefined();
    expect(e.summary.edits).toBe(1);
    expect(summaryLines(e.summary).some((l) => l.includes("hand edit"))).toBe(true);

    const back = editUnit(e, soldier.ref, { grenade: "none", healthMultiplier: 1, weapons: ["m4a1", ""] });
    const o2 = objectOf(back, soldier.ref);
    expect(o2.grenade).toBeUndefined();
    expect(o2.healthMultiplier).toBeUndefined();
    expect(o2.inventory).toEqual([{ id: "m4a1", attachments: {} }]);
    expect(back.summary.edits).toBe(2);
  });

  it("rejects values a unit can't take", () => {
    const r = gen({ seed: 3, mission: "assassination", faction: "militia" });
    const soldier = units(r, "enemies").find((u) => u.kind === "soldier")!;
    expect(() => editUnit(r, soldier.ref, { weapons: ["not_a_gun"] })).toThrow(/Unknown item/);
    expect(() => editUnit(r, soldier.ref, { weapons: [""] })).toThrow(/at least one/);
    expect(() => editUnit(r, soldier.ref, { grenade: "semtex" })).toThrow(/Grenade/);
    expect(() => editUnit(r, soldier.ref, { botSkill: 9 })).toThrow(/Skill/);
    expect(() => editUnit(r, soldier.ref, { healthMultiplier: 0 })).toThrow(/Health/);
    const vip = units(r, "vip")[0]!;
    expect(() => removeUnit(r, vip.ref)).toThrow(/VIP/);
    expect(() => duplicateUnit(r, vip.ref)).toThrow(/VIP/);
  });

  it("edits the VIP's sidearm and melee, keeping the flare gun", () => {
    const r = gen({ seed: 5, mission: "assassination", faction: "militia" });
    const vip = units(r, "vip")[0]!;
    expect(vip.melee).toBeDefined();
    const e = editUnit(r, vip.ref, { weapons: ["g17", "flare_gun"], melee: "katana" });
    valid(e);
    const o = objectOf(e, vip.ref);
    expect((o.inventory as { id: string }[]).map((w) => w.id)).toEqual(["g17", "flare_gun"]);
    expect(o.melee).toBe("katana");
  });

  it("switches a zombie's type and keeps its place and behaviour", () => {
    const r = gen({ seed: 6, mission: "hostage", faction: "zombies", ambushes: 1 });
    const z = units(r, "enemies").find((u) => u.kind === "zombie")!;
    const target = REGULAR_ZOMBIE_TYPES.find((t) => t !== z.type)!;
    const e = editUnit(r, z.ref, { type: target, botSkill: 1 });
    valid(e);
    const o = objectOf(e, z.ref);
    expect(o.zombieType).toBe(target);
    expect(o.position).toEqual(z.position);
    expect(o.botSkill).toBe(1);
    expect(() => editUnit(r, z.ref, { weapons: ["m4a1"] })).toThrow();
    expect(() => editUnit(r, z.ref, { type: "not_a_type" })).toThrow(/Unknown enemy type/);
  });

  it("edits the player's loadout and the briefing follows", () => {
    const r = gen({ seed: 7, role: "assault" });
    const e = editPlayer(r, { primary: "m249", secondary: null, grenade: "molotov", equipment: "" });
    valid(e);
    const lo = e.envelope.data.player.loadout;
    expect(lo.primary).toEqual({ id: "m249", attachments: {} });
    expect(lo.secondary).toBeNull();
    expect(lo.grenade).toBe("molotov");
    expect(lo.equipment).toBeNull();
    expect(e.summary.loadout.startsWith("m249")).toBe(true);
    expect(() => editPlayer(r, { primary: "nope" })).toThrow(/Unknown item/);
  });
});

describe("unit types", () => {
  const enemyTypes = new Set(ENEMY_TYPE_GROUPS.flatMap((g) => g.ids.map((t) => t.id)));
  const allyTypes = new Set(ALLY_TYPE_GROUPS.flatMap((g) => g.ids.map((t) => t.id)));

  it("every generated unit reads as one of the listed types", () => {
    for (const faction of FACTIONS) {
      for (const mission of MISSIONS) {
        const r = gen({ seed: 21, difficulty: 5, mission, faction, ambushes: mission === "elimination" ? 0 : 2 });
        for (const u of advancedView(r).groups.flatMap((g) => g.units)) {
          if (u.type === undefined) expect(["vip", "turret", "drone"]).toContain(u.kind);
          else expect(u.kind === "ally" ? allyTypes : enemyTypes).toContain(u.type);
        }
      }
    }
  });

  it("turns a soldier into a juggernaut, a boss, a zombie or a chicken in the same spot", () => {
    const r = gen({ seed: 22, difficulty: 3, mission: "hostage", faction: "militia", ambushes: 1 });
    const soldier = units(r, "enemies").find((u) => u.kind === "soldier")!;
    const id = (soldier.ref as { id: string }).id;
    const placement = (x: GenerateResult) => x.placements.find((p) => p.id === id)!;

    const jug = editUnit(r, soldier.ref, { type: "juggernaut" });
    valid(jug);
    expect(objectOf(jug, soldier.ref).bJuggernaut).toBe(true);
    expect(placement(jug).kind).toBe("boss");
    expect(jug.summary.enemies.juggernauts).toBe(r.summary.enemies.juggernauts + 1);
    expect(jug.summary.enemies.soldiers).toBe(r.summary.enemies.soldiers - 1);
    expect(units(jug, "enemies").find((u) => refId(u) === id)!.type).toBe("juggernaut");

    for (const type of ["alpha", "zombie_sprinter", "zombie_juggernaut", "abomination:zombie_spitter_boss", "rooster", "big_rooster"]) {
      const e = editUnit(r, soldier.ref, { type });
      valid(e);
      expect(units(e, "enemies").find((u) => refId(u) === id)!.type).toBe(type);
    }

    // A chicken stands lower: same x, new height, new placement offset.
    const hen = editUnit(r, soldier.ref, { type: "chicken" });
    valid(hen);
    const o = objectOf(hen, soldier.ref);
    expect(o.type).toBe("animal");
    expect(o.position.x).toBe(soldier.position.x);
    expect(placement(hen).offset).toBe(FLOOR_OFFSET.animal);
    // And back to a soldier role.
    const back = editUnit(hen, soldier.ref, { type: "marksman" });
    valid(back);
    expect(placement(back).offset).toBe(FLOOR_OFFSET.character);
    expect(objectOf(back, soldier.ref).position).toEqual(soldier.position);
  });

  it("switches wave units, adding a spawn point at a chicken's height", () => {
    const r = gen({ seed: 23, difficulty: 3, mission: "hostage", faction: "militia", ambushes: 1 });
    const unit = waveGroups(r)[0]!.units[0]!;
    const hen = editUnit(r, unit.ref, { type: "chicken" });
    valid(hen);
    expect(hen.spawnPoints.length).toBe(r.spawnPoints.length + 1);
    const jug = editUnit(r, unit.ref, { type: "zombie_juggernaut" });
    valid(jug);
    expect(jug.summary.waveJuggernauts).toBe(r.summary.waveJuggernauts + 1);
    const g = (jug.envelope.data.map.triggers as Trigger[]).flatMap((t) => t.actions).filter(isSpawnAction).find((a) => a.gameEvent.zombieType === "zombie_juggernaut")!;
    expect(g.gameEvent.bExplore).toBe(true);
  });

  it("turns allies into juggernauts and back into the squad's look", () => {
    const r = gen({ seed: 24, allies: 2 });
    const ally = units(r, "allies")[0]!;
    const jug = editUnit(r, ally.ref, { type: "juggernaut" });
    valid(jug);
    expect(objectOf(jug, ally.ref).team).toBe(0);
    expect(objectOf(jug, ally.ref).bJuggernaut).toBe(true);
    expect(jug.summary.allies).toBe(r.summary.allies);
    const alpha = editUnit(r, ally.ref, { type: "alpha" });
    valid(alpha);
    expect(objectOf(alpha, ally.ref).reward).toBeUndefined();
    const back = editUnit(jug, ally.ref, { type: "operator" });
    valid(back);
    expect(units(back, "allies")[0]!.label).toBe(ally.label);
    expect(() => editUnit(r, ally.ref, { type: "chicken" })).toThrow(/Unknown ally type/);
  });
});

describe("faction looks", () => {
  it("soldiers wear the op's faction and allies their squad", () => {
    for (const faction of ["militia", "spetsnaz", "opfor"]) {
      const r = gen({ seed: 31, difficulty: 4, mission: "hostage", faction, ambushes: 1, allies: 2 });
      for (const u of advancedView(r).groups.flatMap((g) => g.units)) {
        if (u.kind === "soldier") expect(u.look).toBe(faction);
        else if (u.kind === "ally") expect(u.look).toBe(u.label);
        else expect(u.look).toBeUndefined();
      }
    }
  });

  it("dresses an enemy as another faction or a squad, and an ally as an enemy faction", () => {
    const r = gen({ seed: 32, mission: "hostage", faction: "militia", ambushes: 1, allies: 2 });
    const soldier = units(r, "enemies").find((u) => u.kind === "soldier")!;
    const spetsnaz = editUnit(r, soldier.ref, { look: "spetsnaz" });
    valid(spetsnaz);
    const avatar = objectOf(spetsnaz, soldier.ref).avatar as Record<string, unknown>;
    expect(avatar.legs).toBe("legs_spetsnaz");
    expect(avatar.facewear).toBe((objectOf(r, soldier.ref).avatar as Record<string, unknown>).facewear);
    expect(units(editUnit(r, soldier.ref, { look: "gign" }), "enemies").find((u) => refId(u) === refId(soldier))!.look).toBe("gign");

    // A role change keeps the look and draws that faction's weapons.
    const marksman = editUnit(spetsnaz, soldier.ref, { type: "marksman" });
    valid(marksman);
    const m = units(marksman, "enemies").find((u) => refId(u) === refId(soldier))!;
    expect(m.look).toBe("spetsnaz");
    expect(m.weapons![0]).toBe("dragunov"); // Spetsnaz's only DMR

    const ally = units(r, "allies")[0]!;
    const opfor = editUnit(r, ally.ref, { look: "opfor" });
    valid(opfor);
    expect(units(opfor, "allies")[0]!.look).toBe("opfor");
    expect(opfor.placements.find((p) => p.id === refId(ally))!.label).toBe("opfor");
    expect(objectOf(opfor, ally.ref).team).toBe(0);

    const zombie = gen({ seed: 33, faction: "zombies" });
    const z = units(zombie, "enemies").find((u) => u.kind === "zombie")!;
    expect(z.look).toBeUndefined();
    expect(() => editUnit(zombie, z.ref, { look: "militia" })).toThrow(/faction look/);
    expect(() => editUnit(r, soldier.ref, { look: "pirates" })).toThrow(/Unknown look/);
  });
});

describe("briefing", () => {
  it("counts a hand-made mix of families by kind, and only then", () => {
    const r = gen({ seed: 41, difficulty: 3, mission: "hostage", faction: "militia", ambushes: 1, reinforcements: "grab" });
    expect(r.summary.mix).toBeUndefined();
    const soldiers = units(r, "enemies").filter((u) => u.kind === "soldier");
    // A role change within the family isn't a mix.
    expect(editUnit(r, soldiers[0]!.ref, { type: "marksman" }).summary.mix).toBeUndefined();

    let e = editUnit(r, soldiers[0]!.ref, { type: "zombie_sprinter" });
    e = editUnit(e, soldiers[1]!.ref, { type: "chicken" });
    e = editUnit(e, waveGroups(e)[0]!.units[0]!.ref, { type: "rooster" });
    valid(e);
    const lines = summaryLines(e.summary);
    const enemies = lines.find((l) => l.includes("Enemies:"))!;
    expect(enemies).toContain(`${e.summary.enemies.soldiers - 2} militia soldiers`);
    expect(enemies).toContain("1 zombie");
    expect(enemies).toContain("1 chicken");
    expect(lines.find((l) => l.includes("Waves:"))).toContain("1 rooster");
    expect(lines.some((l) => l.includes("units in all"))).toBe(true);
  });
});

describe("remove and duplicate", () => {
  it("removing a start enemy drops its object and placement and recounts", () => {
    for (const faction of FACTIONS) {
      const r = gen({ seed: 8, difficulty: 4, faction });
      const unit = units(r, "enemies").find((u) => u.kind !== "turret" && u.kind !== "drone")!;
      const e = removeUnit(r, unit.ref);
      valid(e);
      expect(e.placements.some((p) => p.id === (unit.ref as { id: string }).id)).toBe(false);
      expect(e.envelope.data.map.objects.length).toBe(r.envelope.data.map.objects.length - 1);
      const total = (x: GenerateResult) => Object.values(x.summary.enemies).reduce((a, b) => a + b, 0);
      expect(total(e)).toBe(total(r) - 1);
    }
  });

  it("removing every unit of an ambush removes its trigger and zone", () => {
    const r = gen({ seed: 9, difficulty: 3, mission: "hostage", faction: "militia", ambushes: 1, reinforcements: "off" });
    const group = waveGroups(r).find((g) => g.title.startsWith("Ambush"))!;
    const triggerId = group.id.slice("trigger:".length);
    let e = r;
    // Remove from the back so the indexes stay right.
    for (const u of [...group.units].reverse()) e = removeUnit(e, u.ref);
    valid(e);
    expect(triggers(e).some((t) => t.id === triggerId)).toBe(false);
    expect(e.envelope.data.map.objects.some((o) => o.playerCollideTriggerId === triggerId)).toBe(false);
    expect(e.summary.ambushes).toEqual({ zones: 0, soldiers: 0 });
    expect(e.spawnPoints.length).toBeLessThan(r.spawnPoints.length);
  });

  it("removing the last reinforcement unit unlinks the objective", () => {
    const r = gen({ seed: 10, mission: "hostage", faction: "militia", reinforcements: "grab", ambushes: 0 });
    const group = waveGroups(r)[0]!;
    const triggerId = group.id.slice("trigger:".length);
    let e = r;
    for (const u of [...group.units].reverse()) e = removeUnit(e, u.ref);
    valid(e);
    expect(e.envelope.data.map.objects.some((o) => o.interactTriggerId === triggerId)).toBe(false);
  });

  it("duplicates a start unit on the same floor at the same offset", () => {
    for (const faction of FACTIONS) {
      const r = gen({ seed: 11, difficulty: 5, faction });
      for (const unit of units(r, "enemies").slice(0, 4)) {
        const e = duplicateUnit(r, unit.ref);
        valid(e);
        const p = r.placements.find((x) => x.id === (unit.ref as { id: string }).id)!;
        const copyP = e.placements[e.placements.indexOf(e.placements.find((x) => x.id === p.id)!) + 1]!;
        expect(copyP.id).not.toBe(p.id);
        expect(copyP.floorIndex).toBe(p.floorIndex);
        const copy = e.envelope.data.map.objects.find((o) => o.id === copyP.id)!;
        const floor = e.analysis.floors[p.floorIndex]!;
        expect(Math.abs(copy.position.y - (yAt(floor, copy.position.x) - p.offset))).toBeLessThanOrEqual(1);
        expect(recountSummary(e)).toEqual({ ...e.summary });
      }
    }
  });

  it("duplicates a wave unit at the same spawn point, later", () => {
    const r = gen({ seed: 12, mission: "sabotage", faction: "militia", ambushes: 1 });
    const group = waveGroups(r)[0]!;
    const unit = group.units[0]!;
    const e = duplicateUnit(r, unit.ref);
    valid(e);
    const t = triggers(e).find((x) => `trigger:${x.id}` === group.id)!;
    const added = t.actions[t.actions.length - 1]!;
    expect(added.gameEvent.position).toEqual(unit.position);
    expect(added.delay).toBeGreaterThan(unit.delay!);
    expect(t.actions.filter(isSpawnAction).length).toBe(group.units.length + 1);
  });

  it("the same edits make the same op", () => {
    const run = () => {
      const r = gen({ seed: 13, difficulty: 4, mission: "hostage", faction: "militia", ambushes: 2 });
      const [a, b] = units(r, "enemies");
      let e = duplicateUnit(r, a!.ref);
      e = duplicateUnit(e, b!.ref);
      e = editUnit(e, a!.ref, { weapons: ["ak47"] });
      return JSON.stringify(e.envelope);
    };
    expect(run()).toBe(run());
  });
});
