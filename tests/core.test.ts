import { describe, expect, it } from "vitest";
import { IdGen } from "../src/core/ids";
import { Rng } from "../src/core/rng";
import { bigRooster, rooster, roosterKing } from "../src/catalog/creatures";
import { ALLY_LOOKS, ENEMY_FACTIONS } from "../src/catalog/factions";
import { ALPHA_JUGGERNAUT, JUGGERNAUT, SENTRY_TURRET } from "../src/catalog/presets";
import { CATEGORIES, isKnownItem } from "../src/catalog/weapons";

describe("Rng", () => {
  it("is deterministic per seed", () => {
    const a = new Rng(123);
    const b = new Rng(123);
    expect(Array.from({ length: 20 }, () => a.next())).toEqual(Array.from({ length: 20 }, () => b.next()));
  });

  it("forks independent streams that don't depend on draw order", () => {
    const a = new Rng(5);
    a.next();
    a.next();
    expect(a.fork("x").next()).toBe(new Rng(5).fork("x").next());
    expect(new Rng(5).fork("x").next()).not.toBe(new Rng(5).fork("y").next());
  });

  it("int stays in range", () => {
    const r = new Rng(9);
    for (let i = 0; i < 1000; i++) {
      const n = r.int(2, 4);
      expect(n >= 2 && n <= 4).toBe(true);
    }
  });
});

describe("IdGen", () => {
  it("never repeats or collides with existing ids", () => {
    const ids = new IdGen(new Rng(1), ["aaaa"]);
    const seen = new Set<string>(["aaaa"]);
    for (let i = 0; i < 2000; i++) {
      const id = ids.object();
      expect(id).toMatch(/^[0-9a-z]{4}$/);
      expect(seen.has(id)).toBe(false);
      seen.add(id);
    }
    expect(ids.operation()).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe("catalog", () => {
  it("only uses item ids the game knows", () => {
    const used = new Set<string>([
      ...Object.values(CATEGORIES).flat(),
      ...ENEMY_FACTIONS.flatMap((f) => Object.values(f.weapons).flat() as string[]),
      ...ALLY_LOOKS.flatMap((a) => [...a.primary, ...a.secondary]),
      ...[JUGGERNAUT, ALPHA_JUGGERNAUT].flatMap((p) => [...p.inventory.map((i) => i.id), p.grenade]),
      SENTRY_TURRET.weaponId,
      ...[rooster(3), bigRooster(3), roosterKing(3)].flatMap((p) => (p.inventory as { id: string }[]).map((i) => i.id)),
    ]);
    expect([...used].filter((id) => !isKnownItem(id))).toEqual([]);
  });
});
