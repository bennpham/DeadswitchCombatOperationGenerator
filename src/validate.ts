// Invariants every generated operation must satisfy (docs/PLAN.md, Verification).
// Returns a list of problems; empty means valid.

import type { Envelope, MapObject } from "./core/types";
import { isAnimalType, isZombieType } from "./catalog/creatures";
import { isGroundSafe, isKnownItem } from "./catalog/weapons";
import { type MapAnalysis, yAt } from "./map/analyze";
import type { Placement, SpawnPoint } from "./ops/context";
import { type Trigger, isSpawnAction } from "./ops/triggers";
import { NO_SPAWNS_MODES, SPAWN_TRIGGER_MODES, isValidHealthMult } from "./generate";
import { KNOWN_WEATHER_VALUES } from "./ops/environment";
import { checkTriggers, isBuiltInTrigger } from "./triggers/check";
import { hasWinPath } from "./triggers/mission";

const FIXED_LENGTHS: Record<string, Record<string, number>> = {
  flags: { domination: 3, capture_the_flag: 2, headquarters: 3, frontline: 5 },
  bombs: { destruction: 4, demolition: 3 },
};
const TRIGGER_LINKS = ["interactTriggerId", "playerCollideTriggerId", "killedTriggerId", "tickTriggerId"] as const;

export function validateOperation(
  env: Envelope,
  analysis: MapAnalysis,
  placements: readonly Placement[],
  spawnPoints: readonly SpawnPoint[] = [],
): string[] {
  const errors: string[] = [];
  const err = (msg: string) => errors.push(msg);
  const { data } = env;
  const map = data.map;

  // Envelope shape.
  if (env.type !== "operation") err(`envelope type is "${env.type}"`);
  if (data.gameModeID !== map.gameModeId) err(`gameModeID "${data.gameModeID}" != map.gameModeId "${map.gameModeId}"`);
  if (map.id !== data.id) err(`map.id "${map.id}" != data.id "${data.id}"`);
  if (JSON.stringify(data.player.position) !== JSON.stringify(map.teamSpawns[0])) {
    err("player.position does not equal map.teamSpawns[0]");
  }
  const tl = data.settings.timeLimit;
  if (tl !== undefined && (!Number.isInteger(tl) || (tl as number) < 1 || (tl as number) > 60)) {
    err(`settings.timeLimit must be a whole number of minutes, 1-60 (got ${String(tl)})`);
  }
  for (const [key, lengths] of Object.entries(FIXED_LENGTHS)) {
    const group = map[key] as Record<string, unknown[]> | undefined;
    for (const [sub, n] of Object.entries(lengths)) {
      if (!Array.isArray(group?.[sub]) || group[sub].length !== n) err(`map.${key}.${sub} must have ${n} entries`);
    }
  }

  // Environment fields hold values the game uses.
  if (map.ambientColor !== undefined && !(Number.isInteger(map.ambientColor) && (map.ambientColor as number) >= 0 && (map.ambientColor as number) <= 0xffffff)) {
    err(`map.ambientColor must be an RGB integer (got ${String(map.ambientColor)})`);
  }
  if (map.weather !== undefined && !KNOWN_WEATHER_VALUES.includes(String(map.weather))) err(`unknown map.weather "${String(map.weather)}"`);

  // Unique object ids.
  const seen = new Set<string>();
  for (const o of map.objects) {
    if (seen.has(o.id)) err(`duplicate object id "${o.id}"`);
    seen.add(o.id);
  }

  // Unique trigger ids; links resolve (universal_* are built into the game).
  const triggers = (map.triggers ?? []) as Trigger[];
  const triggerIds = new Set<string>();
  for (const t of triggers) {
    if (triggerIds.has(t.id)) err(`duplicate trigger id "${t.id}"`);
    triggerIds.add(t.id);
  }
  for (const o of map.objects) {
    for (const key of TRIGGER_LINKS) {
      const ref = o[key];
      if (typeof ref === "string" && !isBuiltInTrigger(ref) && !triggerIds.has(ref)) {
        err(`object ${o.id}.${key} -> missing trigger "${ref}"`);
      }
    }
  }

  // Loadout ids.
  const lo = data.player.loadout;
  for (const ref of [lo.primary, lo.secondary, lo.melee]) if (ref && !isKnownItem(ref.id)) err(`loadout: unknown item "${ref.id}"`);
  for (const id of [lo.grenade, lo.equipment]) if (id && !isKnownItem(id)) err(`loadout: unknown item "${id}"`);

  // Generated objects.
  const byId = new Map(map.objects.map((o) => [o.id, o]));
  const halfW = map.bounds.width / 2;
  const halfH = map.bounds.height / 2;
  for (const p of placements) {
    const o = byId.get(p.id);
    if (!o) {
      err(`placement ${p.id} has no object`);
      continue;
    }
    for (const id of itemIds(o)) if (!isKnownItem(id)) err(`${o.type} ${o.id}: unknown item "${id}"`);
    for (const problem of creatureProblems(o)) err(`${o.type} ${o.id}: ${problem}`);
    if (o.type === "weapon" && typeof o.weaponId === "string" && !isGroundSafe(o.weaponId)) {
      err(`weapon ${o.id}: "${o.weaponId}" isn't proven safe on the ground`);
    }

    const floor = analysis.floors[p.floorIndex];
    if (!floor) {
      err(`${o.id}: unknown floor ${p.floorIndex}`);
      continue;
    }
    if (!analysis.reachable.has(floor.index)) err(`${o.type} ${o.id} is on an unreachable floor`);
    const { x, y } = o.position;
    if (x < floor.x1 - 1 || x > floor.x2 + 1) err(`${o.type} ${o.id} x=${x} is off its floor`);
    const expectedY = yAt(floor, x) - p.offset;
    if (Math.abs(y - expectedY) > 1) err(`${o.type} ${o.id} y=${y} expected ${expectedY.toFixed(1)}`);
    if (Math.abs(x) > halfW || Math.abs(y) > halfH) err(`${o.type} ${o.id} is outside the map bounds`);

    if (p.kind === "enemy" || p.kind === "boss" || p.kind === "turret") {
      if (o.team !== 1 || o.bBot !== true) err(`enemy ${o.id} must be team 1 with bBot`);
    }
    if (p.kind === "ally" && o.team !== 0) err(`ally ${o.id} must be team 0`);
    if (p.kind === "hostage") {
      if (o.team !== 0 || o.bHostage !== true) err(`hostage ${o.id} must be team 0 with bHostage`);
      if (!analysis.canReturn.has(floor.index)) err(`hostage ${o.id} can't be carried back to the spawn`);
    }
  }

  // Every trigger enum is known (no ❓), and every link a trigger makes resolves: triggers,
  // objects (watched or acted on), objectives and variables.
  for (const problem of checkTriggers(map).errors) err(problem);

  // Spawned by triggers: known items, enemy team rules, and a position on a reachable floor.
  for (const sp of spawnPoints) {
    const floor = analysis.floors[sp.floorIndex];
    if (!floor || !analysis.reachable.has(floor.index)) err(`spawn point (${sp.x}, ${sp.y}) is not on a reachable floor`);
    else if (Math.abs(sp.y - (yAt(floor, sp.x) - sp.offset)) > 1 || sp.x < floor.x1 - 1 || sp.x > floor.x2 + 1) {
      err(`spawn point (${sp.x}, ${sp.y}) is off its floor`);
    }
  }
  for (const t of triggers) {
    for (const a of t.actions ?? []) {
      if (!isSpawnAction(a)) continue;
      const o = a.gameEvent as unknown as MapObject;
      // Enemies only: a spawned supply crate doesn't change elimination's count.
      if (NO_SPAWNS_MODES.includes(data.gameModeID) && o.team === 1) err(`trigger ${t.id} spawns enemies, but ${data.gameModeID} doesn't count spawned enemies (they would end it sooner)`);
      else if (!SPAWN_TRIGGER_MODES.includes(data.gameModeID)) err(`trigger ${t.id} spawns objects, which ${data.gameModeID} isn't known to support`);
      for (const id of itemIds(o)) if (!isKnownItem(id)) err(`trigger ${t.id} spawns unknown item "${id}"`);
      for (const problem of creatureProblems(o)) err(`trigger ${t.id} spawns ${o.type}: ${problem}`);
      if ((o.type === "character" || o.type === "animal") && o.bBot === true && o.team !== 1) err(`trigger ${t.id} spawns a bot that isn't team 1`);
      const pos = o.position;
      if (!pos || !spawnPoints.some((sp) => sp.x === pos.x && sp.y === pos.y)) {
        err(`trigger ${t.id} spawns at (${pos?.x}, ${pos?.y}), which is not a checked spawn point`);
      }
    }
  }

  if (data.gameModeID === "mission") {
    // Only triggers end a mission: without a win it can't be won.
    if (!hasWinPath(triggers)) err("a scripted mission needs a way to win (a trigger that ends the match with a win)");
  } else if (!map.objects.some((o) => o.team === 1)) err(`${data.gameModeID} needs at least one enemy`);
  if (data.gameModeID === "op_hostage" && !map.objects.some((o) => o.bHostage === true)) {
    err("op_hostage needs at least one hostage");
  }
  if (data.gameModeID === "op_bomb") {
    const bombs = map.objects.filter((o) => o.type === "crate" && o.crateType === "bomb");
    if (bombs.length === 0) err("op_bomb needs at least one bomb target");
    for (const b of bombs) {
      if (b.team !== 1) err(`bomb target ${b.id} must be team 1 (an enemy bomb)`);
      if (typeof b.detonationTime !== "number" || !(b.detonationTime > 0)) err(`bomb target ${b.id} needs a detonationTime above 0`);
    }
  }
  if (data.gameModeID === "op_assassination") {
    // The first VIP to die ends the mission, so more than one is pointless (user playtest).
    const vips = map.objects.filter((o) => o.bVIP === true && o.team === 1).length;
    if (vips !== 1) err(`op_assassination needs exactly one enemy VIP (found ${vips})`);
  }
  const mults = [
    ...map.objects,
    ...triggers.flatMap((t) => (t.actions ?? []).filter(isSpawnAction).map((a) => a.gameEvent as Record<string, unknown>)),
  ];
  for (const o of mults) {
    const m = o.healthMultiplier;
    if (m !== undefined && typeof m !== "string" && !isValidHealthMult(m)) {
      err(`healthMultiplier ${String(m)} must be a number above 0`);
    }
  }
  return errors;
}

/** Zombies and animals must use a type the game has (catalog/creatures.ts). */
function creatureProblems(o: MapObject): string[] {
  const problems: string[] = [];
  if (o.zombieType !== undefined && !isZombieType(o.zombieType)) problems.push(`unknown zombieType "${String(o.zombieType)}"`);
  if (o.type === "animal" && !isAnimalType(o.animalType)) problems.push(`unknown animalType "${String(o.animalType)}"`);
  return problems;
}

/** Weapon/item ids an object references. */
function itemIds(o: MapObject): string[] {
  const ids: string[] = [];
  if (typeof o.weaponId === "string") ids.push(o.weaponId);
  if (Array.isArray(o.inventory)) for (const i of o.inventory as { id: string }[]) ids.push(i.id);
  if (Array.isArray(o.items)) for (const i of o.items as { weaponId?: string }[]) if (i.weaponId) ids.push(i.weaponId);
  for (const key of ["grenade", "equipment"] as const) {
    const v = o[key];
    if (typeof v === "string" && v !== "none") ids.push(v);
  }
  return ids;
}

/** Trigger enums the op uses that are inferred, not yet proven in game (🟡). Not errors: the app shows them. */
export function triggerWarnings(env: Envelope): string[] {
  return checkTriggers(env.data.map).warnings;
}
