import { describe, expect, it } from "vitest";
import { hasMapSnapshot, loadMap, loadMapIndex } from "../cli/data";
import { ZOMBIE_TYPES } from "../src/catalog/creatures";
import { ENEMY_FACTIONS } from "../src/catalog/factions";
import { FLOOR_OFFSET } from "../src/catalog/offsets";
import { MISSIONS, generateOperation, reachableShare } from "../src/generate";
import type { Difficulty } from "../src/ops/context";
import { type Trigger, isSpawnAction } from "../src/ops/triggers";
import { summaryLines } from "../src/describe";
import { validateOperation } from "../src/validate";
import { dropMap, testMap } from "./fixtures";

const base = { date: "2026-12-05T00:00:00.000Z", gameVersion: "0.1.21-beta.3" };

describe("generateOperation on the fixture map", () => {
  it("produces a valid op_elimination envelope (no triggers without ambushes)", () => {
    const r = generateOperation({ ...base, map: testMap(), seed: 1, difficulty: 3, side: "left", ambushes: 0 });
    expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
    const d = r.envelope.data;
    expect(r.envelope.type).toBe("operation");
    expect(d.gameModeID).toBe("op_elimination");
    expect(d.map.gameModeId).toBe("op_elimination");
    expect(d.map.id).toBe(d.id);
    expect(d.map.triggers).toBeUndefined();
    expect(d.map.objects.filter((o) => o.team === 1).length).toBeGreaterThan(0);
  });

  it("builds a hostage rescue the way the editor does (op_hostage, no triggers without reinforcements)", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const r = generateOperation({ ...base, map: testMap(), seed, difficulty: 4, mission: "hostage", side: "left", reinforcements: "off", ambushes: 0 });
      expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
      const d = r.envelope.data;
      expect(d.gameModeID).toBe("op_hostage");
      expect(d.map.gameModeId).toBe("op_hostage");
      expect(d.map.triggers).toEqual([]);
      expect(r.spawnPoints).toEqual([]);
      const hostages = d.map.objects.filter((o) => o.bHostage === true);
      expect(hostages.length).toBe(r.summary.hostages!.hostages);
      expect(hostages.length).toBeGreaterThanOrEqual(1);
      expect(r.summary.hostages!.guards).toBeGreaterThan(0);
    }
  });

  it("links each hostage to a one-shot reinforcement trigger when grabbed", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const r = generateOperation({ ...base, map: testMap(), seed, difficulty: 3, mission: "hostage", hostages: 1, side: "left" });
      expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
      const { map } = r.envelope.data;
      const triggers = map.triggers as Trigger[];
      const hostages = map.objects.filter((o) => o.bHostage === true);
      for (const h of hostages.filter((x) => x.interactTriggerId)) {
        const t = triggers.find((x) => x.id === h.interactTriggerId)!;
        expect(t.numExecutions).toBe(1);
        expect(t.event.eventId).toBeNull();
        const spawns = t.actions.filter(isSpawnAction);
        expect(spawns.length).toBeGreaterThanOrEqual(3);
        for (const s of spawns) {
          expect(s.gameEvent).toMatchObject({ type: "character", team: 1, bBot: true, bExplore: true });
          // Off screen: well away from the hostage that called them in.
          const p = s.gameEvent.position as { x: number; y: number };
          expect(Math.hypot(p.x - h.position.x, p.y - h.position.y)).toBeGreaterThanOrEqual(800);
        }
      }
      expect(r.summary.hostages!.reinforcements).toBeGreaterThan(0);
      // Spawns are never validated if the caller forgets the spawn points.
      expect(validateOperation(r.envelope, r.analysis, r.placements).join()).toMatch(/not a checked spawn point/);
    }
  });

  it("zone mode uses a sensor box around the hostage instead of the interact link", () => {
    const r = generateOperation({ ...base, map: testMap(), seed: 5, difficulty: 3, mission: "hostage", side: "left", reinforcements: "zone" });
    expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
    const { map } = r.envelope.data;
    const zones = map.objects.filter((o) => o.isSensor === true);
    expect(zones.length).toBeGreaterThan(0);
    for (const z of zones) expect((map.triggers as Trigger[]).some((t) => t.id === z.playerCollideTriggerId)).toBe(true);
    expect(map.objects.some((o) => o.bHostage === true && o.interactTriggerId)).toBe(false);
  });

  it("ambush zones are one-shot sensor triggers that spawn a squad out of sight", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const r = generateOperation({ ...base, map: testMap(), seed, difficulty: 3, side: "left", ambushes: 1, mission: "hostage", reinforcements: "off" });
      expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
      const { map, player } = r.envelope.data;
      const zones = map.objects.filter((o) => o.isSensor === true && String(o.playerCollideTriggerId).startsWith("trigger_ambush_"));
      expect(zones.length).toBe(r.summary.ambushes.zones);
      for (const z of zones) {
        const t = (map.triggers as Trigger[]).find((x) => x.id === z.playerCollideTriggerId)!;
        expect(t.numExecutions).toBe(1);
        const spawns = t.actions.filter(isSpawnAction);
        expect(spawns.length).toBeGreaterThanOrEqual(2);
        for (const s of spawns) {
          const p = s.gameEvent.position as { x: number; y: number };
          expect(Math.hypot(p.x - z.position.x, p.y - z.position.y)).toBeGreaterThanOrEqual(600);
        }
        // Not at the start.
        expect(Math.abs(z.position.x - player.position.x)).toBeGreaterThan(1000);
      }
    }
  });

  it("waves may bring a juggernaut by difficulty (never at 1), hunting and health-scaled like the rest", () => {
    const juggernautsIn = (difficulty: Difficulty, seed: number, enemyHealth = 1) => {
      const r = generateOperation({ ...base, map: testMap(), seed, difficulty, side: "left", ambushes: 2, mission: "hostage", reinforcements: "grab", enemyHealth });
      expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
      const spawns = ((r.envelope.data.map.triggers ?? []) as Trigger[]).flatMap((t) => t.actions.filter(isSpawnAction).map((a) => a.gameEvent));
      const juggernauts = spawns.filter((g) => g.bJuggernaut === true);
      expect(r.summary.waveJuggernauts).toBe(juggernauts.length);
      return juggernauts;
    };
    for (let seed = 1; seed <= 20; seed++) expect(juggernautsIn(1, seed)).toEqual([]);
    const brutal = Array.from({ length: 20 }, (_, i) => juggernautsIn(5, i + 1, 2)).flat();
    expect(brutal.length).toBeGreaterThan(0);
    for (const j of brutal) {
      expect(j.team).toBe(1);
      expect(j.bExplore).toBe(true);
      expect(j.healthMultiplier).toBe(2);
    }
  });

  it("ambushes: 0 adds none, elimination never gets any, the count is capped by room", () => {
    const none = generateOperation({ ...base, map: testMap(), seed: 3, difficulty: 5, side: "left", ambushes: 0, mission: "hostage" });
    expect(none.summary.ambushes).toEqual({ zones: 0, soldiers: 0 });
    const auto = generateOperation({ ...base, map: testMap(), seed: 3, difficulty: 5, side: "left", mission: "elimination" });
    expect(auto.summary.ambushes).toEqual({ zones: 0, soldiers: 0 });
    expect(auto.envelope.data.map.triggers).toBeUndefined();
    // Spawned enemies don't count toward elimination's tally (user playtest), so a number is ignored there.
    for (const faction of ["militia", "zombies", "chickens"]) {
      const elim = generateOperation({ ...base, map: testMap(), seed: 3, difficulty: 5, side: "left", ambushes: 5, mission: "elimination", faction });
      expect(validateOperation(elim.envelope, elim.analysis, elim.placements, elim.spawnPoints)).toEqual([]);
      expect(elim.summary.ambushes).toEqual({ zones: 0, soldiers: 0 });
      expect(elim.spawnPoints).toEqual([]);
      expect(elim.envelope.data.map.triggers).toBeUndefined();
    }
    const hand = generateOperation({ ...base, map: testMap(), seed: 3, difficulty: 5, side: "left", ambushes: 1, mission: "hostage" });
    hand.envelope.data.gameModeID = hand.envelope.data.map.gameModeId = "op_elimination";
    expect(validateOperation(hand.envelope, hand.analysis, hand.placements, hand.spawnPoints).join("\n")).toMatch(/doesn't count spawned enemies/);
    const many = generateOperation({ ...base, map: testMap(), seed: 3, difficulty: 5, side: "left", ambushes: 5, mission: "hostage" });
    expect(validateOperation(many.envelope, many.analysis, many.placements, many.spawnPoints)).toEqual([]);
    expect(many.summary.ambushes.zones).toBeLessThanOrEqual(5);
  });

  it("builds a VIP assassination the way the editor does (op_assassination, no triggers when off)", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const r = generateOperation({ ...base, map: testMap(), seed, difficulty: 3, mission: "assassination", reinforcements: "off", side: "left" });
      expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
      const d = r.envelope.data;
      expect(d.gameModeID).toBe("op_assassination");
      expect(d.map.gameModeId).toBe("op_assassination");
      expect(d.map.triggers).toEqual([]);
      const vips = d.map.objects.filter((o) => o.bVIP === true);
      expect(vips).toHaveLength(1);
      expect(vips[0]).toMatchObject({ team: 1, bBot: true, health: 500 });
      expect(r.summary.assassination!.bodyguards).toBeGreaterThan(0);
      expect(r.summary.ambushes.zones).toBe(0);
    }
  });

  it("accepts any positive health multiplier, extremes included", () => {
    for (const m of [0.01, 10, 50]) {
      const r = generateOperation({ ...base, map: testMap(), seed: 2, difficulty: 3, side: "left", enemyHealth: m, allyHealth: m });
      expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
    }
  });

  it("scales enemy and ally hit points only when asked", () => {
    const plain = generateOperation({ ...base, map: testMap(), seed: 6, difficulty: 3, mission: "hostage", side: "left" });
    expect(JSON.stringify(plain.envelope)).not.toContain("healthMultiplier");

    const r = generateOperation({ ...base, map: testMap(), seed: 6, difficulty: 3, mission: "hostage", side: "left", enemyHealth: 2, allyHealth: 0.5 });
    expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
    const objs = r.envelope.data.map.objects;
    const allyIds = new Set(r.placements.filter((p) => p.kind === "ally").map((p) => p.id));
    for (const o of objs.filter((x) => x.type === "character" && x.team === 1)) expect(o.healthMultiplier).toBe(2);
    for (const o of objs.filter((x) => allyIds.has(x.id))) expect(o.healthMultiplier).toBe(0.5);
    for (const o of objs.filter((x) => x.bHostage === true)) expect(o.healthMultiplier).toBeUndefined();
    for (const t of (r.envelope.data.map.triggers ?? []) as Trigger[]) {
      for (const a of t.actions.filter(isSpawnAction)) expect(a.gameEvent.healthMultiplier).toBe(2);
    }
  });

  it("builds sabotage the way the editor does (op_bomb, bomb crates on the floor)", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const r = generateOperation({ ...base, map: testMap(), seed, difficulty: 2, mission: "sabotage", bombs: 1, reinforcements: "off", ambushes: 0, side: "left" });
      expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
      const d = r.envelope.data;
      expect(d.gameModeID).toBe("op_bomb");
      expect(d.map.gameModeId).toBe("op_bomb");
      expect(d.map.triggers).toEqual([]);
      const bombs = d.map.objects.filter((o) => o.crateType === "bomb");
      expect(bombs).toHaveLength(1);
      expect(bombs[0]).toMatchObject({ type: "crate", team: 1, interactTeam: 0, detonationTime: 10, bRespawn: false });
      // On a floor at crate height, never in mid-air (the validator checks the exact height).
      expect(r.placements.find((p) => p.id === bombs[0]!.id)!.offset).toBe(28);
    }
  });

  it("planting a bomb calls in a wave, and the defend time scales so it can arrive", () => {
    const r = generateOperation({ ...base, map: testMap(), seed: 3, difficulty: 3, mission: "sabotage", bombs: 1, ambushes: 0, side: "left" });
    expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
    const bomb = r.envelope.data.map.objects.find((o) => o.crateType === "bomb")!;
    expect(bomb.detonationTime).toBe(30);
    const t = (r.envelope.data.map.triggers as Trigger[]).find((x) => x.id === bomb.interactTriggerId)!;
    expect(t.numExecutions).toBe(1);
    expect(t.actions.filter(isSpawnAction).length).toBeGreaterThanOrEqual(3);
    const fixed = generateOperation({ ...base, map: testMap(), seed: 3, difficulty: 3, mission: "sabotage", bombs: 1, defendTime: 7.5, side: "left" });
    expect(fixed.envelope.data.map.objects.find((o) => o.crateType === "bomb")!.detonationTime).toBe(7.5);
  });

  it("time and weather only change the map when asked, using the stock ops' values", () => {
    const plain = generateOperation({ ...base, map: testMap(), seed: 8, difficulty: 2, side: "left" });
    expect(plain.envelope.data.map.ambientColor).toBeUndefined();
    expect(plain.envelope.data.map.weather).toBe(testMap().weather);
    expect(plain.summary.environment.time).toBe("day");

    const night = generateOperation({ ...base, map: testMap(), seed: 8, difficulty: 2, side: "left", time: "dusk", weather: "rain" });
    expect(validateOperation(night.envelope, night.analysis, night.placements, night.spawnPoints)).toEqual([]);
    const m = night.envelope.data.map;
    expect(m.ambientColor).toBe(0xe6b26e);
    expect(m.weather).toBe("rain");
    expect(m.ambience).toBe("amb_rain");
    expect(night.envelope.data.settings.bAllowNightVision).toBe(true);
    expect(night.envelope.data.description).toMatch(/Dusk, rain weather/);

    const dark = generateOperation({ ...base, map: testMap(), seed: 8, difficulty: 2, side: "left", time: "blackout", weather: "clear" });
    expect(dark.envelope.data.map.ambientColor).toBe(0x141414);
    expect(dark.envelope.data.map.weather).toBe("");

    // Random is reproducible from the seed, and doesn't disturb anything else in the op.
    const r1 = generateOperation({ ...base, map: testMap(), seed: 8, difficulty: 2, side: "left", time: "random", weather: "random" });
    const r2 = generateOperation({ ...base, map: testMap(), seed: 8, difficulty: 2, side: "left", time: "random", weather: "random" });
    expect(JSON.stringify(r1.envelope)).toBe(JSON.stringify(r2.envelope));
    expect(r1.envelope.data.map.objects).toEqual(plain.envelope.data.map.objects);

    const bad = structuredClone(night.envelope);
    bad.data.map.weather = "hail";
    expect(validateOperation(bad, night.analysis, night.placements, night.spawnPoints).join()).toMatch(/unknown map.weather/);
  });

  it("shooting the VIP calls in a wave once (object-damaged trigger on his id)", () => {
    const r = generateOperation({ ...base, map: testMap(), seed: 5, difficulty: 3, mission: "assassination", side: "left" });
    expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
    const vip = r.envelope.data.map.objects.find((o) => o.bVIP === true)!;
    const t = (r.envelope.data.map.triggers as Trigger[]).find((x) => x.event.id === vip.id);
    if (r.summary.assassination!.reinforcements > 0) {
      expect(t).toBeDefined();
      expect(t!.numExecutions).toBe(1);
      expect(t!.event.eventId).not.toBeNull();
      expect(vip.interactTriggerId).toBeUndefined();
      expect(t!.actions.filter(isSpawnAction).length).toBe(r.summary.assassination!.reinforcements);
    }
  });

  it("assassination has exactly one VIP (the first VIP killed ends the mission)", () => {
    const r = generateOperation({ ...base, map: testMap(), seed: 4, difficulty: 2, mission: "assassination", side: "left" });
    const bad = structuredClone(r.envelope);
    const vip = bad.data.map.objects.find((o) => o.bVIP === true)!;
    bad.data.map.objects.push({ ...structuredClone(vip), id: "vip2" });
    expect(validateOperation(bad, r.analysis, r.placements, r.spawnPoints).join()).toMatch(/exactly one enemy VIP/);
  });

  it("never puts a hostage below a one-way drop", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const r = generateOperation({ ...base, map: dropMap(), seed, difficulty: 3, mission: "hostage", side: "left" });
      expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
      for (const p of r.placements.filter((x) => x.kind === "hostage")) {
        expect(r.analysis.floors[p.floorIndex]!.shapeId).toBe("high");
      }
    }
  });

  it("sets the time limit: auto scales with enemies, a number is used as-is", () => {
    const auto = generateOperation({ ...base, map: testMap(), seed: 4, difficulty: 3 });
    const t = auto.envelope.data.settings.timeLimit as number;
    expect(t).toBeGreaterThanOrEqual(8);
    expect(t).toBeLessThanOrEqual(30);
    expect(auto.summary.timeLimit).toBe(t);
    const fixed = generateOperation({ ...base, map: testMap(), seed: 4, difficulty: 3, timeLimit: 20 });
    expect(fixed.envelope.data.settings.timeLimit).toBe(20);
    const bad = generateOperation({ ...base, map: testMap(), seed: 4, difficulty: 3, timeLimit: 0 });
    expect(validateOperation(bad.envelope, bad.analysis, bad.placements, bad.spawnPoints).join()).toMatch(/timeLimit/);
  });

  it("is deterministic for a seed and differs between seeds", () => {
    const a = generateOperation({ ...base, map: testMap(), seed: 77, difficulty: 4 });
    const b = generateOperation({ ...base, map: testMap(), seed: 77, difficulty: 4 });
    const c = generateOperation({ ...base, map: testMap(), seed: 78, difficulty: 4 });
    expect(JSON.stringify(a.envelope)).toBe(JSON.stringify(b.envelope));
    expect(JSON.stringify(a.envelope)).not.toBe(JSON.stringify(c.envelope));
  });

  it("does not modify the input map", () => {
    const map = testMap();
    const before = JSON.stringify(map);
    generateOperation({ ...base, map, seed: 3, difficulty: 5 });
    expect(JSON.stringify(map)).toBe(before);
  });

  it("keeps the player spawn equal to teamSpawns[0] on either side", () => {
    for (const side of ["left", "right"] as const) {
      const r = generateOperation({ ...base, map: testMap(), seed: 2, difficulty: 2, side });
      expect(r.envelope.data.player.position).toEqual(r.envelope.data.map.teamSpawns[0]);
    }
  });

  it("places every requested ally next to the spawn", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = generateOperation({ ...base, map: testMap(), seed, difficulty: 1, allies: 4, side: "left" });
      expect(r.summary.allies).toBe(4);
    }
  });

  it("puts nothing on unreachable floors", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = generateOperation({ ...base, map: testMap(), seed, difficulty: 5, side: "left" });
      for (const p of r.placements) expect(r.analysis.reachable.has(p.floorIndex)).toBe(true);
    }
  });
});

describe.skipIf(!hasMapSnapshot())("generateOperation on stock maps (needs `npm run scan`)", () => {
  const ids = hasMapSnapshot() ? loadMapIndex().filter((m) => !m.hidden).map((m) => m.id) : [];
  const playable = ids.filter((id) => reachableShare(loadMap(id)) >= 0.5);

  it("most listed maps are playable on foot", () => {
    expect(playable.length).toBeGreaterThanOrEqual(10);
  });

  it.each(playable)("%s: valid ops across seeds and difficulties", (id) => {
    const map = loadMap(id);
    for (const [seed, difficulty] of [[1, 1], [2, 3], [3, 5]] as [number, Difficulty][]) {
      for (const mission of ["elimination", "hostage", "assassination", "sabotage"] as const) {
        const r = generateOperation({ ...base, map, seed, difficulty, mission });
        expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
        expect(r.summary.enemies.soldiers).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it.each(playable.flatMap((id) => [[id, "zombies"], [id, "chickens"]]))("%s: valid %s ops across seeds and missions", (id, faction) => {
    const map = loadMap(id);
    for (const [seed, difficulty] of [[1, 1], [2, 3], [3, 5]] as [number, Difficulty][]) {
      for (const mission of MISSIONS) {
        const r = generateOperation({ ...base, map, seed, difficulty, mission, faction });
        expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints), mission).toEqual([]);
        expect(r.summary.enemies.soldiers).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it.each(playable)("%s: every hostage of a multi-hostage op calls in its own wave, away from that hostage", (id) => {
    const map = loadMap(id);
    for (const seed of [1, 2, 3]) {
      const r = generateOperation({ ...base, map, seed, difficulty: 3, mission: "hostage", hostages: 2 });
      expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);
      const m = r.envelope.data.map;
      const hostages = m.objects.filter((o) => o.bHostage === true);
      for (const h of hostages) {
        const t = (m.triggers as Trigger[]).find((x) => x.id === h.interactTriggerId);
        expect(t, `hostage ${h.id} has no wave`).toBeDefined();
        for (const s of t!.actions.filter(isSpawnAction)) {
          const p = s.gameEvent.position as { x: number; y: number };
          expect(Math.hypot(p.x - h.position.x, p.y - h.position.y)).toBeGreaterThanOrEqual(800);
        }
      }
    }
  });
});

describe("zombie and chicken factions", () => {
  const spawned = (r: ReturnType<typeof generateOperation>) =>
    ((r.envelope.data.map.triggers ?? []) as Trigger[]).flatMap((t) => t.actions.filter(isSpawnAction).map((a) => a.gameEvent));
  const enemiesOf = (r: ReturnType<typeof generateOperation>) => r.envelope.data.map.objects.filter((o) => o.team === 1);

  it("every faction validates in every mission", () => {
    for (const faction of ENEMY_FACTIONS) {
      for (const mission of MISSIONS) {
        for (const difficulty of [1, 3, 5] as Difficulty[]) {
          const r = generateOperation({ ...base, map: testMap(), seed: difficulty, difficulty, mission, faction: faction.id, side: "left", ambushes: 1 });
          expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints), `${faction.id} ${mission} d${difficulty}`).toEqual([]);
          expect(r.summary.faction).toBe(faction.id);
        }
      }
    }
  });

  it("zombie ops hold only zombies, placed and spawned, and no turrets or drones", () => {
    const types = new Set<string>(ZOMBIE_TYPES.map((t) => t.id));
    for (let seed = 1; seed <= 10; seed++) {
      for (const mission of MISSIONS) {
        const r = generateOperation({ ...base, map: testMap(), seed, difficulty: 5, mission, faction: "zombies", side: "left", ambushes: 2 });
        const units = [...enemiesOf(r).filter((o) => o.type !== "crate"), ...spawned(r)];
        expect(units.length).toBeGreaterThan(0);
        for (const u of units) {
          expect(u.type).toBe("character");
          expect(types.has(String(u.zombieType))).toBe(true);
          expect(u.inventory).toEqual([{ id: "zombie" }]);
          expect(u).toMatchObject({ team: 1, bBot: true });
        }
        expect(r.summary.enemies.turrets + r.summary.enemies.drones).toBe(0);
        if (mission === "assassination") {
          const vip = r.envelope.data.map.objects.find((o) => o.bVIP === true)!;
          expect(vip).toMatchObject({ name: "Patient Zero", zombieType: "zombie_sprinter" });
        }
      }
    }
  });

  it("chicken ops hold only chickens, at the animal offset, placed and spawned", () => {
    for (let seed = 1; seed <= 10; seed++) {
      for (const mission of MISSIONS) {
        const r = generateOperation({ ...base, map: testMap(), seed, difficulty: 4, mission, faction: "chickens", side: "left", ambushes: 2 });
        const units = [...enemiesOf(r).filter((o) => o.type !== "crate"), ...spawned(r)];
        expect(units.length).toBeGreaterThan(0);
        for (const u of units) expect(u).toMatchObject({ type: "animal", animalType: "chicken", team: 1, bBot: true });
        const placedIds = new Set(enemiesOf(r).filter((o) => o.type === "animal").map((o) => o.id));
        for (const p of r.placements.filter((x) => placedIds.has(x.id))) expect(p.offset).toBe(FLOOR_OFFSET.animal);
        for (const sp of r.spawnPoints) expect(sp.offset).toBe(FLOOR_OFFSET.animal);
        if (mission === "assassination") {
          expect(r.envelope.data.map.objects.find((o) => o.bVIP === true)).toMatchObject({ type: "animal", name: "The Rooster King" });
        }
      }
    }
  });

  it("hordes are bigger than a human squad on the same seed", () => {
    const militia = generateOperation({ ...base, map: testMap(), seed: 7, difficulty: 3, faction: "militia", side: "left" });
    const zombies = generateOperation({ ...base, map: testMap(), seed: 7, difficulty: 3, faction: "zombies", side: "left" });
    expect(zombies.summary.enemies.soldiers).toBeGreaterThan(militia.summary.enemies.soldiers);
  });

  it("faction random never picks zombies or chickens", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const r = generateOperation({ ...base, map: testMap(), seed, difficulty: 1, faction: "random", side: "left" });
      expect(["militia", "spetsnaz", "opfor"]).toContain(r.summary.faction);
    }
  });

  it("the validator rejects unknown zombie and animal types", () => {
    const r = generateOperation({ ...base, map: testMap(), seed: 1, difficulty: 3, faction: "zombies", side: "left" });
    const z = r.envelope.data.map.objects.find((o) => o.zombieType)!;
    z.zombieType = "zombie_banana";
    expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints).join("\n")).toMatch(/unknown zombieType "zombie_banana"/);
    const c = generateOperation({ ...base, map: testMap(), seed: 1, difficulty: 3, faction: "chickens", side: "left" });
    c.envelope.data.map.objects.find((o) => o.type === "animal")!.animalType = "cow";
    expect(validateOperation(c.envelope, c.analysis, c.placements, c.spawnPoints).join("\n")).toMatch(/unknown animalType "cow"/);
  });

  it("the briefing names the creatures", () => {
    const r = generateOperation({ ...base, map: testMap(), seed: 3, difficulty: 3, mission: "hostage", faction: "zombies", side: "left" });
    expect(r.envelope.data.description).toContain("held by the zombie horde");
    expect(summaryLines(r.summary).join("\n")).toMatch(/Enemies: {2}\d+ zombies/);
  });
});
