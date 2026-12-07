// Guns and ammo lying around the map: weapon crates, loose weapons, ammo packs, ammo crates.

import { FLOOR_OFFSET } from "../catalog/offsets";
import { DMRS, EXOTICS, LAUNCHERS, LMGS, RIFLES, SHOTGUNS, SMGS, SNIPERS, isGroundSafe } from "../catalog/weapons";
import { type BuildContext, addAt } from "./context";

export interface PickupSummary {
  weaponCrates: string[];
  looseWeapons: string[];
  ammoPacks: number;
  ammoCrates: number;
}

export function buildPickups(ctx: BuildContext, opts: { scavenger: boolean }): PickupSummary {
  const { rng, difficulty } = ctx;
  const summary: PickupSummary = { weaponCrates: [], looseWeapons: [], ammoPacks: 0, ammoCrates: 0 };
  const spawn = { x: ctx.spawn.x, y: ctx.spawn.y };
  const big = ctx.playableLength > 15_000;

  // Weapon crates: the good stuff, a little way into the map.
  const crateCount = 1 + (big ? 1 : 0) + (difficulty >= 4 ? 1 : 0) + (opts.scavenger ? 1 : 0);
  const crateTable: [readonly string[], number][] = [
    [LAUNCHERS, 25],
    [LMGS, 20],
    [SNIPERS, 15],
    [SHOTGUNS, 15],
    [RIFLES, 20],
    [EXOTICS, difficulty >= 4 ? 10 : 4],
  ];
  for (let i = 0; i < crateCount; i++) {
    const spot = ctx.placer.place({
      group: "crate",
      spacing: 1200,
      flatOnly: true,
      minFloorLength: 120,
      awayFrom: [{ point: spawn, distance: 600 }],
    });
    if (!spot) continue;
    const weaponId = rng.pick(rng.weighted(crateTable));
    addAt(
      ctx,
      spot,
      "crate",
      FLOOR_OFFSET,
      { type: "crate", crateType: "weapon", items: [{ type: "weapon", weaponId, attachments: {} }], bRespawn: false },
      "crate",
      weaponId,
    );
    summary.weaponCrates.push(weaponId);
  }

  // Loose weapons ("found" guns). Bots are told to leave them for the players.
  const looseCount = rng.int(2, 4) + (opts.scavenger ? 4 : 0);
  const looseTable = (
    [
      [RIFLES, 30],
      [SMGS, 25],
      [SHOTGUNS, 20],
      [DMRS, 10],
      [LAUNCHERS, 8],
      [["frag", "flashbang"], 7],
    ] as [readonly string[], number][]
  )
    .map(([ids, w]) => [ids.filter(isGroundSafe), w] as [string[], number])
    .filter(([ids]) => ids.length > 0);
  for (let i = 0; i < looseCount; i++) {
    // Scavenger needs something close to the start.
    const spot = ctx.placer.place({
      group: "weapon",
      spacing: 500,
      weight: (f) => (f.indoor ? 1.5 : 1),
      ...(opts.scavenger && i === 0 ? { near: { point: spawn, distance: 1500 } } : {}),
    });
    if (!spot) continue;
    const weaponId = rng.pick(rng.weighted(looseTable));
    addAt(
      ctx,
      spot,
      "weapon",
      FLOOR_OFFSET,
      { type: "weapon", weaponId, destroyTime: 0, bDisableBotInteraction: true },
      "weapon",
      weaponId,
    );
    summary.looseWeapons.push(weaponId);
  }

  // Ammo packs spread along the map; fewer on hard difficulties.
  const ammoScale = { 1: 1.4, 2: 1.2, 3: 1, 4: 0.8, 5: 0.6 }[difficulty];
  const packs = Math.max(2, Math.min(14, Math.round((ctx.playableLength / 2500) * ammoScale)));
  for (let i = 0; i < packs; i++) {
    const spot = ctx.placer.place({ group: "ammo", spacing: 900 });
    if (!spot) continue;
    addAt(ctx, spot, "ammo_pack", FLOOR_OFFSET, { type: "ammo_pack", amount: 1, destroyTimer: null }, "ammo");
    summary.ammoPacks++;
  }

  // One or two ammo crates (infinite resupply), mid-map.
  const ammoCrates = big ? 2 : 1;
  for (let i = 0; i < ammoCrates; i++) {
    const spot = ctx.placer.place({
      group: "ammo_crate",
      spacing: 2500,
      flatOnly: true,
      minFloorLength: 120,
      awayFrom: [{ point: spawn, distance: 1000 }],
    });
    if (!spot) continue;
    addAt(ctx, spot, "crate", FLOOR_OFFSET, { type: "crate", crateType: "ammo", bRespawn: false }, "ammo", "ammo crate");
    summary.ammoCrates++;
  }

  return summary;
}
