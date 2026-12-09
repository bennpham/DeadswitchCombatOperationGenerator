import { describe, expect, it } from "vitest";
import { operationFileName, previewMarkers, summaryLines } from "../src/describe";
import { generateOperation } from "../src/generate";
import { OPTION_DEFAULTS, cliCommand, mapForSeed, parseOptions } from "../src/options";
import { validateOperation } from "../src/validate";
import { testMap } from "./fixtures";

const base = { date: "2026-12-05T00:00:00.000Z", gameVersion: "0.1.21-beta.3" };

describe("parseOptions (shared by the CLI and the web UI)", () => {
  it("accepts the defaults", () => {
    const p = parseOptions({});
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.map).toBe("random");
    expect(p.params).toMatchObject({ difficulty: 3, mission: "random", reinforcements: "grab", ambushes: "auto", enemyHealth: 1, allies: 2, timeLimit: "auto" });
    // Empty hostages/bombs = "by difficulty": left out so the generator picks.
    expect("hostages" in p.params).toBe(false);
    expect("bombs" in p.params).toBe(false);
  });

  it("turns text into numbers", () => {
    const p = parseOptions({ difficulty: "5", hostages: "3", bombs: "4", "defend-time": "45", ambushes: "0", "time-limit": "20", allies: "0" });
    expect(p.ok && p.params).toMatchObject({ difficulty: 5, hostages: 3, bombs: 4, defendTime: 45, ambushes: 0, timeLimit: 20, allies: 0 });
  });

  it("names the option behind each error", () => {
    const p = parseOptions({
      difficulty: "7",
      allies: "9",
      hostages: "0",
      bombs: "1.5",
      "defend-time": "0",
      ambushes: "6",
      "enemy-health": "0",
      "ally-health": "abc",
      "time-limit": "0",
      mission: "heist",
      weather: "night",
      map: "../package",
    });
    expect(p.ok).toBe(false);
    if (p.ok) return;
    expect(p.errors.map((e) => e.key).sort()).toEqual(
      ["allies", "ambushes", "bombs", "defend-time", "difficulty", "ally-health", "enemy-health", "hostages", "map", "mission", "time-limit", "weather"].sort(),
    );
  });

  it("reads an empty or capitalised time limit and defend time as auto (the box's placeholder)", () => {
    for (const s of ["", "  ", "Auto", "AUTO"]) {
      const p = parseOptions({ "time-limit": s, "defend-time": s });
      expect(p.ok && p.params).toMatchObject({ timeLimit: "auto", defendTime: "auto" });
    }
  });

  it("takes any health multiplier above 0, no made-up range", () => {
    for (const h of ["0.01", "0.5", "10", "50"]) {
      expect(parseOptions({ "enemy-health": h, "ally-health": h }).ok).toBe(true);
    }
    for (const h of ["0", "-1", "", "x"]) expect(parseOptions({ "enemy-health": h }).ok).toBe(false);
  });
});

describe("cliCommand", () => {
  it("lists only what differs from the defaults", () => {
    expect(cliCommand(OPTION_DEFAULTS, 42)).toBe("npm run gen -- --seed 42");
    expect(cliCommand({ mission: "hostage", hostages: "3", "enemy-health": "2.5" }, 7)).toBe(
      "npm run gen -- --mission hostage --hostages 3 --enemy-health 2.5 --seed 7",
    );
  });

  it("round-trips through parseOptions", () => {
    const options = { mission: "sabotage", bombs: "3", weather: "rain", time: "dusk" };
    const flags = cliCommand(options, 1).split(" --").slice(1, -1);
    const back = Object.fromEntries(flags.map((f) => f.split(" ") as [string, string]));
    expect(parseOptions(back)).toEqual(parseOptions(options));
  });
});

describe("mapForSeed", () => {
  it("is decided by the seed alone", () => {
    const pool = ["a", "b", "c"];
    expect(mapForSeed(pool, 4)).toBe("b");
    expect(mapForSeed(pool, 4)).toBe(mapForSeed(pool, 4));
    expect(mapForSeed(pool, -1)).toBe("c");
    expect(() => mapForSeed([], 1)).toThrow();
  });
});

describe("describe", () => {
  it("summarises an op and marks everything placed plus the wave spawns", () => {
    const p = parseOptions({ mission: "hostage", hostages: "1", side: "left", "enemy-health": "2" });
    if (!p.ok) throw new Error("bad options");
    const r = generateOperation({ ...p.params, ...base, map: testMap(), seed: 3 });
    expect(validateOperation(r.envelope, r.analysis, r.placements, r.spawnPoints)).toEqual([]);

    const lines = summaryLines(r.summary);
    expect(lines[0]).toContain(r.summary.name);
    expect(lines.some((l) => l.includes("Rescue:"))).toBe(true);
    expect(lines.some((l) => l.includes("Health:   enemies x2, allies x1"))).toBe(true);

    const markers = previewMarkers(r);
    expect(markers.length).toBe(r.placements.length + r.spawnPoints.length);
    expect(markers.filter((m) => m.kind === "reinforcement").length).toBe(r.spawnPoints.length);

    expect(operationFileName(r.summary)).toBe(`${r.summary.name.replace(/ /g, "_")}_3`);
    // No respawns, ever.
    expect(r.envelope.data.settings.bDisableRespawns).toBe(true);
  });
});
