// Hand edits to a generated operation (the app's Advanced tab): what was rolled, unit by unit,
// and pure functions that change it. Every edit returns a new GenerateResult and leaves the old
// one alone (so the app can undo). Nothing is ever moved: a duplicate goes onto the original's
// floor at the same offset, or into the same trigger spawn point, so the validator still holds.

import {
  ABOMINATION_NAME,
  BIG_ROOSTER_NAME,
  ROOSTER_NAME,
  ZOMBIE_BOSS_TYPES,
  ZOMBIE_TYPES,
  chicken,
  isHeavyUnit,
  rooster,
  zombie,
  zombieBoss,
} from "./catalog/creatures";
import { ALLY_LOOKS, type Avatar, ENEMY_FACEWEAR, ENEMY_FACTIONS, type EnemyFaction } from "./catalog/factions";
import { FLOOR_OFFSET } from "./catalog/offsets";
import { ALPHA_JUGGERNAUT, JUGGERNAUT } from "./catalog/presets";
import { CATEGORIES, DMRS, GRENADES, LAUNCHERS, LMGS, MELEE, PLAYER_EQUIPMENT, SHOTGUNS, SMGS, isKnownItem } from "./catalog/weapons";
import { IdGen } from "./core/ids";
import { Rng } from "./core/rng";
import type { GameModeId, Loadout, MapObject, Vec2, WeaponRef } from "./core/types";
import { type GenerateResult, type GenerateSummary, isValidHealthMult } from "./generate";
import { yAt } from "./map/analyze";
import { VIP_MELEE } from "./ops/assassination";
import { round } from "./ops/context";
import { type EnemyRole, ENEMY_SKILL, type UnitContext, enemyBoss, enemyFields, enemyHeavy } from "./ops/enemies";
import { describeLoadout } from "./ops/loadout";
import { type Trigger, isSpawnAction } from "./ops/triggers";
import { STAGGER_MS } from "./ops/waves";
import { LINK_KEYS } from "./triggers/catalog";
import { stepViews } from "./triggers/steps";
import { type TriggerRefs, type TriggerView, triggerOrigin, triggerRefs, triggerViews } from "./triggers/view";

// --- Choices -------------------------------------------------------------------

/** Guns a unit may carry, by category, alphabetical within each (every id is in the catalog). */
export const WEAPON_GROUPS: readonly { label: string; ids: readonly string[] }[] = (
  ["pistol", "smg", "rifle", "dmr", "shotgun", "lmg", "sniper", "launcher", "exotic"] as const
).map((c) => ({ label: c, ids: alphabetical(CATEGORIES[c].filter(isKnownItem)) }));

/** Melee weapons, alphabetical (for an inventory's melee slot). */
export const MELEE_GROUP = { label: "melee", ids: alphabetical(MELEE.filter(isKnownItem)) } as const;

/** "m4a1" before "m16a4" before "m249": digit runs compare as numbers. */
function alphabetical(ids: readonly string[]): string[] {
  return [...ids].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}

/**
 * Grenades for enemies and allies: only what characters already carry in generated or stock ops
 * (frag: generator and juggernaut preset; smoke: VIP preset; molotov: a stock op's object).
 */
export const UNIT_GRENADES = ["none", "frag", "molotov", "smoke"] as const;

/** The VIP's melee choices (the ones the generator rolls). */
export const UNIT_MELEE: readonly string[] = [...new Set(VIP_MELEE)];

/** Regular zombie types a zombie can be switched to (not the juggernaut or boss types). */
export const REGULAR_ZOMBIE_TYPES: readonly string[] = ZOMBIE_TYPES.map((t) => t.id).filter(
  (id) => id !== "zombie_juggernaut" && !(ZOMBIE_BOSS_TYPES as readonly string[]).includes(id),
);

/** The player's loadout choices for the non-gun slots ("" = empty). */
export const PLAYER_CHOICES = { melee: MELEE_GROUP.ids, grenade: GRENADES, equipment: PLAYER_EQUIPMENT } as const;

/** A unit type a unit can be switched to. */
export interface TypeChoice {
  id: string;
  label: string;
}

const SOLDIER_ROLES: readonly (readonly [EnemyRole, string])[] = [
  ["rifleman", "Rifleman"],
  ["cqb", "CQB (SMG or shotgun)"],
  ["heavy", "Heavy (LMG)"],
  ["marksman", "Marksman (DMR)"],
  ["rocketeer", "Rocketeer (launcher)"],
];
const zombieLabel = (t: string) => (t === "zombie" ? "Zombie" : `${capitalize(t.replace(/^zombie_/, ""))} zombie`);
const ABOMINATION = "abomination:";

/**
 * Types an enemy can be switched to, by family. Soldiers wear the op's faction (or militia's in a
 * zombie or chicken op). Mixing families in one op works, at the start and in trigger waves: all
 * team 1, they leave each other alone (user playtest, probe_mixed_enemies and probe_mixed_waves, 2026-12-08).
 */
export const ENEMY_TYPE_GROUPS: readonly { label: string; ids: readonly TypeChoice[] }[] = [
  {
    label: "Soldiers",
    ids: [
      ...SOLDIER_ROLES.map(([id, label]) => ({ id, label })),
      { id: "juggernaut", label: "Juggernaut" },
      { id: "alpha", label: "Alpha Juggernaut (boss)" },
    ],
  },
  {
    label: "Zombies",
    ids: [
      ...REGULAR_ZOMBIE_TYPES.map((t) => ({ id: t, label: zombieLabel(t) })),
      { id: "zombie_juggernaut", label: "Zombie juggernaut" },
      ...ZOMBIE_BOSS_TYPES.map((t) => ({ id: ABOMINATION + t, label: `Abomination (${t.replace(/^zombie_|_boss$/g, "")}, boss)` })),
    ],
  },
  {
    label: "Chickens",
    ids: [
      { id: "chicken", label: "Chicken" },
      { id: "rooster", label: "Rooster" },
      { id: "big_rooster", label: "Big Rooster (boss)" },
    ],
  },
];

/**
 * Types an ally can be switched to. Juggernaut allies are the enemy presets on team 0: they load,
 * fight on the player's side and don't count as enemies (user playtest, probe_ally_juggernauts, 2026-12-08).
 */
export const ALLY_TYPE_GROUPS: readonly { label: string; ids: readonly TypeChoice[] }[] = [
  {
    label: "Allies",
    ids: [
      { id: "operator", label: "Operator (squad look)" },
      { id: "juggernaut", label: "Juggernaut" },
      { id: "alpha", label: "Alpha Juggernaut" },
    ],
  },
];

const typeIds = (groups: readonly { ids: readonly TypeChoice[] }[]) => new Set(groups.flatMap((g) => g.ids.map((t) => t.id)));
const ENEMY_TYPE_IDS = typeIds(ENEMY_TYPE_GROUPS);
const ALLY_TYPE_IDS = typeIds(ALLY_TYPE_GROUPS);

/**
 * Outfits a soldier or an operator ally can wear: the enemy factions' and the friendly squads'.
 * Every avatar here was written by the in-game editor (catalog/factions.ts), so any unit can wear
 * any of them. The look is clothes only; a soldier role change then draws weapons from that
 * faction's pools (a squad look keeps the op's).
 */
export const LOOK_GROUPS: readonly { label: string; ids: readonly TypeChoice[] }[] = [
  { label: "Enemy factions", ids: ENEMY_FACTIONS.filter((f) => f.kind === "soldiers").map((f) => ({ id: f.id, label: f.label })) },
  { label: "Ally Faction", ids: ALLY_LOOKS.map((l) => ({ id: l.id, label: l.id.toUpperCase().replace("DELTA", "Delta") })) },
];
const LOOK_IDS = typeIds(LOOK_GROUPS);

/** Which look (LOOK_GROUPS id) an avatar is, by its torso and legs; undefined for anything else (presets, zombies). */
export function lookOf(avatar: unknown): string | undefined {
  if (!avatar || typeof avatar !== "object") return undefined;
  const a = avatar as Avatar;
  const same = (b: Avatar) => a.torso === b.torso && a.legs === b.legs;
  return (
    ENEMY_FACTIONS.find((f) => f.kind === "soldiers" && same(f.avatar))?.id ?? ALLY_LOOKS.find((l) => same(l.avatar))?.id
  );
}

/** The avatar for a look. Enemy faction looks get a face covering, kept from the old avatar when it had one. */
function lookAvatar(lookId: string, old: unknown, rng: Rng): Avatar {
  const faction = ENEMY_FACTIONS.find((f) => f.id === lookId && f.kind === "soldiers");
  if (faction) {
    const had = (old as Avatar | undefined)?.facewear;
    const facewear = (ENEMY_FACEWEAR as readonly unknown[]).includes(had) ? had! : rng.pick(ENEMY_FACEWEAR);
    return { ...faction.avatar, facewear };
  }
  const squad = ALLY_LOOKS.find((l) => l.id === lookId);
  if (!squad) throw new Error(`Unknown look "${lookId}"`);
  return structuredClone(squad.avatar);
}

/** Units that wear a look: soldiers (any role) and operator allies. */
const wearsLook = (o: Record<string, unknown>) =>
  o.type === "character" && o.zombieType === undefined && o.bVIP !== true && o.bJuggernaut !== true && o.name === undefined && lookOf(o.avatar) !== undefined;

// --- View ----------------------------------------------------------------------

/** A unit placed on the map at the start, or one spawned by a trigger action. */
export type UnitRef = { at: "object"; id: string } | { at: "spawn"; triggerId: string; index: number };

export type UnitKind = "soldier" | "heavy" | "boss" | "vip" | "zombie" | "animal" | "turret" | "drone" | "ally";

export interface UnitView {
  ref: UnitRef;
  label: string;
  kind: UnitKind;
  position: Vec2;
  /** Inventory ids, or null where they aren't editable (zombies, animals, turrets, drones). */
  weapons: string[] | null;
  /** Grenade ("none" when it carries none), or null where it doesn't apply. */
  grenade: string | null;
  /** Only for units that carry a melee field (the VIP). */
  melee?: string;
  botSkill: number | null;
  /** 1 when unset. Null where it doesn't apply (turrets, drones). */
  healthMultiplier: number | null;
  /** Start units that move: whether they hold their spot. */
  hold?: boolean;
  /** Its type (an id from ENEMY_TYPE_GROUPS or ALLY_TYPE_GROUPS); absent where it can't change (VIP, turrets, drones). */
  type?: string;
  /** Its outfit (a LOOK_GROUPS id), for soldiers and operator allies. */
  look?: string;
  /** Trigger spawns: ms after the trigger fires. */
  delay?: number;
  removable: boolean;
  duplicable: boolean;
}

export interface GroupView {
  id: string;
  title: string;
  /** One line on what the group is (e.g. how the wave is triggered). */
  note?: string;
  units: UnitView[];
}

export interface AdvancedView {
  player: Loadout;
  groups: GroupView[];
  /** Every trigger in plain words (the Triggers section). */
  triggers: TriggerView[];
  /** What trigger fields can point at (objects, triggers, variables, objectives). */
  refs: TriggerRefs;
  /** The game mode ("mission" once converted to a scripted mission). */
  mode: GameModeId;
  /** A scripted mission's objective steps, in order. */
  steps: { id: string; stage: number; text: string; position?: Vec2 }[];
}

export function advancedView(result: GenerateResult): AdvancedView {
  const { map, player } = result.envelope.data;
  const byId = new Map(map.objects.map((o) => [o.id, o]));
  const groups: GroupView[] = [];

  const vip: UnitView[] = [];
  const enemies: UnitView[] = [];
  const allies: UnitView[] = [];
  for (const p of result.placements) {
    const o = byId.get(p.id);
    if (!o) continue;
    if (p.kind === "ally") allies.push(unitView({ at: "object", id: o.id }, o, p.label ?? "ally", true));
    else if (p.kind === "enemy" || p.kind === "boss" || p.kind === "turret") {
      const view = unitView({ at: "object", id: o.id }, o, p.label ?? o.type, true);
      (view.kind === "vip" ? vip : enemies).push(view);
    }
  }
  if (vip.length) groups.push({ id: "vip", title: "VIP", note: "Kill him to win.", units: vip });
  groups.push({ id: "enemies", title: "Enemies at start", units: enemies });

  const counters: Record<string, number> = {};
  for (const t of triggers(result)) {
    const units = t.actions.flatMap((a, index) =>
      isSpawnAction(a) ? [unitView({ at: "spawn", triggerId: t.id, index }, a.gameEvent as unknown as MapObject, spawnLabel(a.gameEvent), false, a.delay)] : [],
    );
    if (units.length === 0) continue;
    const kind = waveKind(t.id);
    const n = (counters[kind] = (counters[kind] ?? 0) + 1);
    groups.push({ id: `trigger:${t.id}`, title: WAVE_TITLES[kind](n), note: waveNote(kind, t), units });
  }
  if (allies.length) groups.push({ id: "allies", title: "Allies", units: allies });
  const steps = stepViews(triggers(result)).map(({ id, stage, text, targetId }) => {
    const at = targetId ? byId.get(targetId)?.position : undefined;
    return { id, stage, text, ...(at ? { position: { x: at.x, y: at.y } } : {}) };
  });
  return { player: structuredClone(player.loadout), groups, triggers: triggerViews(result), refs: triggerRefs(result), mode: result.envelope.data.gameModeID, steps };
}

type WaveKind = "ambush" | "hostage" | "bomb" | "vip" | "other";

const WAVE_TITLES: Record<WaveKind, (n: number) => string> = {
  ambush: (n) => `Ambush ${n}`,
  hostage: (n) => `Reinforcements: hostage ${n}`,
  bomb: (n) => `Reinforcements: bomb ${n}`,
  vip: () => "Reinforcements: VIP",
  other: (n) => `Trigger wave ${n}`,
};

function waveKind(triggerId: string): WaveKind {
  if (triggerId.startsWith("trigger_ambush_")) return "ambush";
  if (triggerId.startsWith("trigger_hostage_")) return "hostage";
  if (triggerId.startsWith("trigger_bomb_")) return "bomb";
  if (triggerId.startsWith("trigger_vip_")) return "vip";
  return "other";
}

function waveNote(kind: WaveKind, t: Trigger): string | undefined {
  if (kind === "ambush") return "Spawns when a player walks into its zone.";
  if (kind === "vip") return t.event.eventId === null ? "Spawns when a player reaches the VIP." : "Spawns when the VIP is first shot.";
  if (kind === "hostage" || kind === "bomb") return "Spawns when the objective is used or reached.";
  if (t.id.startsWith("recipe_")) return "Added by hand: see Triggers for when it spawns.";
  return undefined;
}

function unitView(ref: UnitRef, o: MapObject, label: string, atStart: boolean, delay?: number): UnitView {
  const kind = unitKind(o);
  const character = o.type === "character";
  const armed = character && o.zombieType === undefined && Array.isArray(o.inventory);
  const machine = kind === "turret" || kind === "drone";
  return {
    ref,
    label,
    kind,
    position: { x: o.position.x, y: o.position.y },
    weapons: armed ? (o.inventory as { id: string }[]).map((w) => w.id) : null,
    grenade: armed ? (typeof o.grenade === "string" ? o.grenade : "none") : null,
    ...(typeof o.melee === "string" ? { melee: o.melee } : {}),
    // A stock-style expression ("{game.difficulty}") shows as unset; setting one replaces it.
    botSkill: machine ? null : typeof o.botSkill === "number" ? o.botSkill : null,
    healthMultiplier: machine ? null : typeof o.healthMultiplier === "number" ? o.healthMultiplier : 1,
    ...(atStart && !machine && kind !== "vip" && kind !== "ally" ? { hold: o.bHoldPosition === true } : {}),
    ...(kind === "vip" || machine ? {} : { type: typeOf(o) }),
    ...(wearsLook(o) ? { look: lookOf(o.avatar)! } : {}),
    ...(delay !== undefined ? { delay } : {}),
    removable: kind !== "vip",
    duplicable: kind !== "vip",
  };
}

export function unitKind(o: Record<string, unknown>): UnitKind {
  if (o.type === "mounted_weapon") return "turret";
  if (o.type === "car") return "drone";
  if (o.bVIP === true) return "vip";
  if (o.team === 0) return "ally";
  if (isBossUnit(o)) return "boss";
  if (isHeavyUnit(o)) return "heavy";
  if (o.zombieType !== undefined) return "zombie";
  if (o.type === "animal") return "animal";
  return "soldier";
}

/** The faction boss: the alpha juggernaut, the Abomination or the Big Rooster. */
function isBossUnit(o: Record<string, unknown>): boolean {
  return o.name === ALPHA_JUGGERNAUT.name || o.name === ABOMINATION_NAME || o.name === BIG_ROOSTER_NAME;
}

function spawnLabel(g: Record<string, unknown>): string {
  if (typeof g.name === "string") return g.name;
  if (typeof g.zombieType === "string") return g.zombieType;
  if (typeof g.animalType === "string") return g.animalType;
  return "soldier";
}

// --- Edits ---------------------------------------------------------------------

export interface PlayerPatch {
  primary?: string | null;
  secondary?: string | null;
  melee?: string | null;
  grenade?: string | null;
  equipment?: string | null;
}

/** Change the player's loadout. null (or "") empties a slot. */
export function editPlayer(result: GenerateResult, patch: PlayerPatch): GenerateResult {
  const r = cloneResult(result);
  const lo = r.envelope.data.player.loadout;
  const ref = (id: string | null | undefined, old: WeaponRef | null): WeaponRef | null => {
    if (!id) return null;
    if (old?.id === id) return old;
    known(id);
    return { id, attachments: {} };
  };
  if (patch.primary !== undefined) lo.primary = ref(patch.primary, lo.primary);
  if (patch.secondary !== undefined) lo.secondary = ref(patch.secondary, lo.secondary);
  if (patch.melee !== undefined) lo.melee = ref(patch.melee, lo.melee);
  for (const key of ["grenade", "equipment"] as const) {
    const v = patch[key];
    if (v === undefined) continue;
    if (v) known(v);
    lo[key] = v || null;
  }
  return finish(r);
}

export interface UnitPatch {
  /** Inventory ids in order; "" drops a slot. The first must be a weapon. */
  weapons?: string[];
  grenade?: string;
  melee?: string;
  botSkill?: number;
  healthMultiplier?: number;
  hold?: boolean;
  /** Switch to another type (ENEMY_TYPE_GROUPS / ALLY_TYPE_GROUPS): a fresh unit of that type in the same place. */
  type?: string;
  /** Another outfit (LOOK_GROUPS), for soldiers and operator allies. */
  look?: string;
}

/** Change one unit's loadout or stats. Throws on a value the unit can't take. */
export function editUnit(result: GenerateResult, ref: UnitRef, patch: UnitPatch): GenerateResult {
  const r = cloneResult(result);
  const o = locate(r, ref);
  // The type first: the other changes apply to the new unit.
  if (patch.type !== undefined) changeType(r, ref, o, patch.type);
  const view = unitView(ref, o as MapObject, "", ref.at === "object");

  if (patch.look !== undefined && patch.look !== view.look) {
    if (view.look === undefined) throw new Error("Only soldiers and operator allies have a faction look");
    if (!LOOK_IDS.has(patch.look)) throw new Error(`Unknown look "${patch.look}"`);
    o.avatar = lookAvatar(patch.look, o.avatar, editContext(r).rng);
    // An ally's marker is labelled with its squad look (and buildAlly finds the squad by it).
    const p = ref.at === "object" ? r.placements.find((x) => x.id === ref.id) : undefined;
    if (p && view.kind === "ally") p.label = patch.look;
  }

  if (patch.weapons !== undefined) {
    if (!view.weapons) throw new Error("This unit's weapons can't be changed");
    const ids = patch.weapons.filter((id) => id !== "");
    if (ids.length === 0) throw new Error("A unit needs at least one weapon");
    const old = o.inventory as { id: string }[];
    o.inventory = ids.map((id, i) => {
      if (old[i]?.id === id) return old[i];
      known(id);
      if (id === "zombie" || id === "none") throw new Error(`"${id}" isn't a weapon`);
      return { id, attachments: {} };
    });
  }
  if (patch.grenade !== undefined) {
    if (view.grenade === null) throw new Error("This unit doesn't carry grenades");
    if (patch.grenade !== view.grenade && !(UNIT_GRENADES as readonly string[]).includes(patch.grenade)) {
      throw new Error(`Grenade must be one of: ${UNIT_GRENADES.join(", ")}`);
    }
    if (patch.grenade === "none") delete o.grenade;
    else o.grenade = patch.grenade;
  }
  if (patch.melee !== undefined) {
    if (view.melee === undefined) throw new Error("This unit has no melee slot");
    if (patch.melee !== view.melee && !UNIT_MELEE.includes(patch.melee)) throw new Error(`Melee must be one of: ${UNIT_MELEE.join(", ")}`);
    o.melee = patch.melee;
  }
  if (patch.botSkill !== undefined) {
    if (view.kind === "turret" || view.kind === "drone") throw new Error("Turrets and drones have no skill setting");
    if (!Number.isInteger(patch.botSkill) || patch.botSkill < 1 || patch.botSkill > 5) throw new Error("Skill must be 1-5");
    o.botSkill = patch.botSkill;
  }
  if (patch.healthMultiplier !== undefined) {
    if (view.healthMultiplier === null) throw new Error("This unit has no health multiplier");
    if (!isValidHealthMult(patch.healthMultiplier)) throw new Error("Health × must be a number above 0");
    // Same as applyHealth (generate.ts): only written when it isn't 1.
    if (patch.healthMultiplier === 1) delete o.healthMultiplier;
    else o.healthMultiplier = patch.healthMultiplier;
  }
  if (patch.hold !== undefined) {
    if (view.hold === undefined) throw new Error("This unit can't hold position");
    if (patch.hold) {
      o.bHoldPosition = true;
      delete o.patrol;
    } else delete o.bHoldPosition;
  }
  return finish(r);
}

/** Fields that survive a type change: where it is and how it behaves, not what it is. */
const KEEP_AT_START = ["id", "position", "angle", "layer", "healthMultiplier", "bHoldPosition", "patrol"] as const;
const KEEP_IN_WAVE = ["eventId", "position", "healthMultiplier", "bRequireLOS", "bExplore", "bCanInvestigate"] as const;
/** Labels a mission gives its regular units; they stay when the unit stays regular. */
const MISSION_LABELS = ["guard", "bodyguard"];

/**
 * Replace a unit with a fresh one of another type in the same place. A chicken stands lower than
 * a character, so its height (and a start unit's placement offset, or a wave's spawn point) follows.
 */
function changeType(r: GenerateResult, ref: UnitRef, o: Record<string, unknown> & { position: Vec2 }, typeId: string): void {
  const current = unitView(ref, o as MapObject, "", ref.at === "object");
  if (current.type === undefined) throw new Error("This unit's type can't be changed");
  if (typeId === current.type) return;
  const ally = current.kind === "ally";
  if (!(ally ? ALLY_TYPE_IDS : ENEMY_TYPE_IDS).has(typeId)) throw new Error(`Unknown ${ally ? "ally" : "enemy"} type "${typeId}"`);
  // A soldier or operator keeps its outfit through a role change (and draws that faction's weapons).
  const look = wearsLook(o) ? lookOf(o.avatar) : undefined;
  const built = ally ? buildAlly(r, typeId) : buildEnemy(r, typeId, look);
  if (look && wearsLook(built.fields)) {
    built.fields.avatar = lookAvatar(look, o.avatar, editContext(r).rng);
    if (ally) built.label = look;
  }

  const keep: Record<string, unknown> = {};
  for (const k of ref.at === "object" ? KEEP_AT_START : KEEP_IN_WAVE) if (k in o) keep[k] = o[k];
  for (const k of Object.keys(o)) delete o[k];
  Object.assign(o, built.fields, keep);
  const offset = FLOOR_OFFSET[built.stand];

  if (ref.at === "object") {
    const p = r.placements.find((x) => x.id === ref.id)!;
    const floor = r.analysis.floors[p.floorIndex]!;
    if (p.offset !== offset) {
      o.position = { x: o.position.x, y: round(yAt(floor, o.position.x) - offset) };
      if (Array.isArray(o.patrol)) o.patrol = (o.patrol as Vec2[]).map((pt) => ({ x: pt.x, y: round(yAt(floor, pt.x) - offset) }));
      p.offset = offset;
    }
    if (!ally) p.kind = built.boss ? "boss" : "enemy";
    p.label = !built.boss && p.label && MISSION_LABELS.includes(p.label) ? p.label : built.label;
    return;
  }
  const sp = r.spawnPoints.find((x) => samePoint(x, o.position));
  if (!sp) throw new Error("This unit's spawn point is unknown");
  if (sp.offset !== offset) {
    // The same spot on the floor, at the new type's height (a checked spawn point of its own).
    const point = { ...sp, y: round(sp.y + sp.offset - offset), offset };
    if (!r.spawnPoints.some((x) => samePoint(x, point))) r.spawnPoints.push(point);
    o.position = { x: point.x, y: point.y };
  }
}

interface BuiltUnit {
  fields: Record<string, unknown>;
  /** Which FLOOR_OFFSET it stands at. */
  stand: "character" | "animal";
  /** The faction's heavy or boss (a "boss" marker at the start). */
  boss: boolean;
  label: string;
}

function buildEnemy(r: GenerateResult, typeId: string, look?: string): BuiltUnit {
  const ctx = editContext(r);
  const soldiers = factionFor(r, "soldiers");
  const role = SOLDIER_ROLES.find(([id]) => id === typeId)?.[0];
  if (role) {
    // Weapons from the faction the soldier dresses as (the op's for a squad look).
    const pools = ENEMY_FACTIONS.find((f) => f.id === look && f.kind === "soldiers") ?? soldiers;
    return { fields: enemyFields(ctx, pools, role), stand: "character", boss: false, label: role };
  }
  if (typeId === "juggernaut") return { fields: enemyHeavy(ctx, soldiers), stand: "character", boss: true, label: "juggernaut" };
  if (typeId === "alpha") return { fields: enemyBoss(ctx, soldiers), stand: "character", boss: true, label: "ALPHA" };
  if (typeId === "zombie_juggernaut") {
    return { fields: enemyHeavy(ctx, factionFor(r, "zombies")), stand: "character", boss: true, label: "Zombie Juggernaut" };
  }
  if (typeId.startsWith(ABOMINATION)) {
    const t = typeId.slice(ABOMINATION.length) as (typeof ZOMBIE_BOSS_TYPES)[number];
    return { fields: { ...zombieBoss(t), botSkill: 5, bCanInvestigate: true }, stand: "character", boss: true, label: ABOMINATION_NAME };
  }
  const skill = () => ctx.rng.int(...ENEMY_SKILL[ctx.difficulty]);
  if (REGULAR_ZOMBIE_TYPES.includes(typeId)) {
    return { fields: { ...zombie(typeId as (typeof ZOMBIE_TYPES)[number]["id"]), botSkill: skill(), bCanInvestigate: true }, stand: "character", boss: false, label: typeId };
  }
  if (typeId === "chicken") return { fields: { ...chicken(), botSkill: skill() }, stand: "animal", boss: false, label: "chicken" };
  if (typeId === "rooster") return { fields: { ...rooster(ctx.difficulty), botSkill: 4 }, stand: "animal", boss: true, label: ROOSTER_NAME };
  if (typeId === "big_rooster") return { fields: enemyBoss(ctx, factionFor(r, "chickens")), stand: "animal", boss: true, label: BIG_ROOSTER_NAME };
  throw new Error(`Unknown enemy type "${typeId}"`);
}

function buildAlly(r: GenerateResult, typeId: string): BuiltUnit {
  if (typeId === "juggernaut") return { fields: { ...structuredClone(JUGGERNAUT), team: 0 }, stand: "character", boss: false, label: "juggernaut" };
  if (typeId === "alpha") {
    const { reward: _reward, ...alpha } = structuredClone(ALPHA_JUGGERNAUT);
    return { fields: { ...alpha, team: 0 }, stand: "character", boss: false, label: "ALPHA" };
  }
  // The squad's look (from another ally), as buildAllies (ops/allies.ts) makes them.
  const { rng } = editContext(r);
  const labels = new Set(r.placements.filter((p) => p.kind === "ally").map((p) => p.label));
  const look = ALLY_LOOKS.find((l) => labels.has(l.id)) ?? rng.pick(ALLY_LOOKS);
  return {
    fields: {
      type: "character",
      team: 0,
      bBot: true,
      botSkill: 4,
      avatar: structuredClone(look.avatar),
      inventory: [
        { id: rng.pick(look.primary), attachments: {} },
        { id: rng.pick(look.secondary), attachments: {} },
      ],
    },
    stand: "character",
    boss: false,
    label: look.id,
  };
}

/** The op's faction when it is of this kind, else the first of that kind (soldiers in a zombie op wear militia's look). */
function factionFor(r: GenerateResult, kind: EnemyFaction["kind"]): EnemyFaction {
  const own = ENEMY_FACTIONS.find((f) => f.id === r.summary.faction);
  return own?.kind === kind ? own : ENEMY_FACTIONS.find((f) => f.kind === kind)!;
}

/** Deterministic randomness for an edit: the seed and how many edits came before. */
export function editContext(r: GenerateResult): UnitContext {
  return { rng: new Rng(r.summary.seed).fork(`edit-${r.summary.edits ?? 0}`), difficulty: r.summary.difficulty };
}

/** The type id of a unit (ENEMY_TYPE_GROUPS / ALLY_TYPE_GROUPS). */
export function typeOf(o: Record<string, unknown>): string {
  if (o.team === 0) return o.name === ALPHA_JUGGERNAUT.name ? "alpha" : o.bJuggernaut === true ? "juggernaut" : "operator";
  if (o.name === ALPHA_JUGGERNAUT.name) return "alpha";
  if (o.bJuggernaut === true) return "juggernaut";
  if (typeof o.zombieType === "string") return o.name === ABOMINATION_NAME ? ABOMINATION + o.zombieType : o.zombieType;
  if (o.type === "animal") return o.name === BIG_ROOSTER_NAME ? "big_rooster" : o.name === ROOSTER_NAME ? "rooster" : "chicken";
  return soldierRole(o.inventory);
}

/** A soldier's role, read off its weapons (the generator doesn't store it). */
function soldierRole(inventory: unknown): EnemyRole {
  const ids = Array.isArray(inventory) ? (inventory as { id: string }[]).map((w) => w.id) : [];
  const has = (list: readonly string[], i: number) => ids[i] !== undefined && list.includes(ids[i]!);
  if (has(LAUNCHERS, 1)) return "rocketeer";
  if (has(LMGS, 0)) return "heavy";
  if (has(DMRS, 0)) return "marksman";
  if (has(SMGS, 0) || has(SHOTGUNS, 0)) return "cqb";
  return "rifleman";
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Take a unit out. The VIP stays (the mission needs exactly one). */
export function removeUnit(result: GenerateResult, ref: UnitRef): GenerateResult {
  const r = cloneResult(result);
  const o = locate(r, ref);
  if (unitKind(o) === "vip") throw new Error("The VIP can't be removed: the mission needs one");
  const map = r.envelope.data.map;
  if (ref.at === "object") {
    map.objects = map.objects.filter((x) => x.id !== ref.id);
    r.placements = r.placements.filter((p) => p.id !== ref.id);
  } else {
    const t = trigger(r, ref.triggerId);
    t.actions.splice(ref.index, 1);
    if (!t.actions.some(isSpawnAction)) dropTrigger(r, t.id);
  }
  pruneSpawnPoints(r);
  return finish(r);
}

/** Add a copy of a unit: next to it on the same floor, or from the same trigger spawn point. */
export function duplicateUnit(result: GenerateResult, ref: UnitRef): GenerateResult {
  const r = cloneResult(result);
  const o = locate(r, ref);
  if (unitKind(o) === "vip") throw new Error("There can only be one VIP");
  const map = r.envelope.data.map;
  if (ref.at === "spawn") {
    const t = trigger(r, ref.triggerId);
    const action = t.actions[ref.index]!;
    const pos = (action.gameEvent as unknown as MapObject).position;
    const sameSpot = t.actions.filter((a) => isSpawnAction(a) && samePoint((a.gameEvent as unknown as MapObject).position, pos));
    const delay = Math.max(...sameSpot.map((a) => a.delay)) + STAGGER_MS;
    t.actions.push({ ...structuredClone(action), delay });
    return finish(r);
  }

  const p = r.placements.find((x) => x.id === ref.id);
  const floor = p && r.analysis.floors[p.floorIndex];
  if (!p || !floor) throw new Error("This unit isn't one the generator placed");
  const x = besideOn(floor, o.position.x, r.placements.map((q) => (q.floorIndex === floor.index ? map.objects.find((m) => m.id === q.id)?.position.x : undefined)));
  const ids = new IdGen(new Rng(r.summary.seed).fork(`edit-${r.summary.edits ?? 0}`), [...map.objects.map((m) => m.id)]);
  const copy: MapObject = { ...structuredClone(o as MapObject), id: ids.object(), position: { x: round(x), y: round(yAt(floor, x) - p.offset) } };
  if (Array.isArray(copy.patrol)) {
    // Same back-and-forth, shifted with the unit and kept on its floor.
    const dx = x - o.position.x;
    copy.patrol = (copy.patrol as Vec2[]).map((pt) => {
      const px = Math.max(floor.x1 + 30, Math.min(floor.x2 - 30, pt.x + dx));
      return { x: round(px), y: round(yAt(floor, px) - p.offset) };
    });
  }
  map.objects.splice(map.objects.indexOf(o as MapObject) + 1, 0, copy);
  r.placements.splice(r.placements.indexOf(p) + 1, 0, { ...p, id: copy.id });
  return finish(r);
}

/** The first free x beside `x` on the floor (80 px steps), else `x` itself on a crowded floor. */
function besideOn(floor: { x1: number; x2: number }, x: number, others: (number | undefined)[]): number {
  const taken = others.filter((v): v is number => v !== undefined);
  for (const step of [80, -80, 160, -160, 240, -240, 320, -320]) {
    const c = x + step;
    if (c < floor.x1 + 20 || c > floor.x2 - 20) continue;
    if (taken.every((t) => Math.abs(t - c) >= 40)) return c;
  }
  for (const step of [80, -80]) {
    const c = x + step;
    if (c >= floor.x1 + 20 && c <= floor.x2 - 20) return c;
  }
  return x;
}

// --- Summary -------------------------------------------------------------------

/** The briefing counts, recounted from the op itself (after units are removed or added). */
export function recountSummary(result: GenerateResult): GenerateSummary {
  const s = structuredClone(result.summary);
  const { map, player } = result.envelope.data;
  const byId = new Map(map.objects.map((o) => [o.id, o]));
  const placed = result.placements.flatMap((p) => {
    const o = byId.get(p.id);
    return o ? [{ p, o }] : [];
  });
  const count = (f: (x: (typeof placed)[number]) => boolean) => placed.filter(f).length;

  s.enemies = {
    soldiers: count(({ p }) => p.kind === "enemy"),
    juggernauts: count(({ p, o }) => p.kind === "boss" && unitKind(o) === "heavy"),
    bosses: count(({ p, o }) => p.kind === "boss" && unitKind(o) === "boss"),
    turrets: count(({ p, o }) => p.kind === "turret" && o.type === "mounted_weapon"),
    drones: count(({ p, o }) => p.kind === "turret" && o.type === "car"),
  };
  s.allies = count(({ p }) => p.kind === "ally");
  const guards = count(({ p }) => p.kind === "enemy" && p.label === "guard");

  const spawned = (kind: WaveKind) =>
    triggers(result)
      .filter((t) => waveKind(t.id) === kind)
      .reduce((n, t) => n + t.actions.filter(isSpawnAction).length, 0);
  if (s.hostages) s.hostages = { ...s.hostages, guards, reinforcements: spawned("hostage") };
  if (s.sabotage) s.sabotage = { ...s.sabotage, guards, reinforcements: spawned("bomb") };
  if (s.assassination) {
    s.assassination = { bodyguards: count(({ p }) => p.label === "bodyguard"), reinforcements: spawned("vip") };
  }
  s.ambushes = { zones: triggers(result).filter((t) => waveKind(t.id) === "ambush").length, soldiers: spawned("ambush") };
  s.waveJuggernauts = triggers(result).reduce((n, t) => n + t.actions.filter((a) => isSpawnAction(a) && isHeavyUnit(a.gameEvent)).length, 0);
  s.loadout = describeLoadout(player.loadout);
  const hand = triggers(result).filter((t) => triggerOrigin(t.id) !== "generated").length;
  if (hand) s.handTriggers = hand;
  else delete s.handTriggers;
  const objectives = stepViews(triggers(result)).map((x) => x.text);
  if (objectives.length) s.objectives = objectives;
  else delete s.objectives;

  // A hand-made mix of families (soldiers with zombies or chickens) gets its own briefing count,
  // since the faction's names ("militia soldiers") no longer fit every unit.
  const own = result.summary.faction;
  const start = placed.filter(({ p, o }) => (p.kind === "enemy" || p.kind === "boss" || p.kind === "turret") && unitKind(o) !== "vip").map(({ o }) => o);
  const spawns = triggers(result).flatMap((t) => t.actions.filter(isSpawnAction).map((a) => a.gameEvent as Record<string, unknown>));
  const ownFamily = FAMILY_NAMES[ENEMY_FACTIONS.find((f) => f.id === own)?.kind ?? "soldiers"];
  if ([...start, ...spawns].some((o) => !ownFamily.includes(briefingName(o)))) {
    s.mix = { enemies: tally(start, own), waves: tally(spawns, own) };
  } else delete s.mix;
  return s;
}

/** What the briefing calls each kind of unit, in the order it lists them. */
const BRIEFING_ORDER = [
  "soldier", "juggernaut", "alpha juggernaut",
  "zombie", "zombie juggernaut", "Abomination",
  "chicken", "rooster", "Big Rooster",
  "sentry turret", "drone",
] as const;
type BriefingName = (typeof BRIEFING_ORDER)[number];

/** The names each faction's own units go by (anything else makes the op a mix). */
const FAMILY_NAMES: Record<EnemyFaction["kind"], readonly BriefingName[]> = {
  soldiers: ["soldier", "juggernaut", "alpha juggernaut", "sentry turret", "drone"],
  zombies: ["zombie", "zombie juggernaut", "Abomination"],
  chickens: ["chicken", "rooster", "Big Rooster"],
};

function briefingName(o: Record<string, unknown>): BriefingName {
  if (o.type === "mounted_weapon") return "sentry turret";
  if (o.type === "car") return "drone";
  if (o.name === ALPHA_JUGGERNAUT.name) return "alpha juggernaut";
  if (o.bJuggernaut === true) return "juggernaut";
  if (o.name === ABOMINATION_NAME) return "Abomination";
  if (o.zombieType === "zombie_juggernaut") return "zombie juggernaut";
  if (o.zombieType !== undefined) return "zombie";
  if (o.name === BIG_ROOSTER_NAME) return "Big Rooster";
  if (o.name === ROOSTER_NAME) return "rooster";
  if (o.type === "animal") return "chicken";
  return "soldier";
}

/** "9 militia soldiers, 2 zombies, 1 rooster" ("" for none). Soldiers carry the op's faction name when it has one. */
function tally(units: Record<string, unknown>[], factionId: string): string {
  const counts = new Map<BriefingName, number>();
  for (const o of units) counts.set(briefingName(o), (counts.get(briefingName(o)) ?? 0) + 1);
  const faction = ENEMY_FACTIONS.find((f) => f.id === factionId && f.kind === "soldiers");
  return BRIEFING_ORDER.filter((n) => counts.has(n))
    .map((n) => {
      const c = counts.get(n)!;
      const name = n === "soldier" && faction ? `${faction.id} soldier` : n;
      return `${c} ${name}${c === 1 ? "" : "s"}`;
    })
    .join(", ");
}

// --- Helpers -------------------------------------------------------------------

export function cloneResult(r: GenerateResult): GenerateResult {
  // The map analysis is never changed by an edit, so it is shared.
  return {
    ...r,
    envelope: structuredClone(r.envelope),
    placements: structuredClone(r.placements),
    spawnPoints: structuredClone(r.spawnPoints),
    summary: structuredClone(r.summary),
  };
}

export function finish(r: GenerateResult): GenerateResult {
  r.summary = { ...recountSummary(r), edits: (r.summary.edits ?? 0) + 1 };
  return r;
}

export function triggers(r: GenerateResult): Trigger[] {
  return (r.envelope.data.map.triggers ?? []) as Trigger[];
}

function trigger(r: GenerateResult, id: string): Trigger {
  const t = triggers(r).find((x) => x.id === id);
  if (!t) throw new Error(`No trigger "${id}"`);
  return t;
}

/** The fields of the unit a ref points at (in `r`, so changes land in it). */
function locate(r: GenerateResult, ref: UnitRef): Record<string, unknown> & { position: Vec2 } {
  if (ref.at === "object") {
    const o = r.envelope.data.map.objects.find((x) => x.id === ref.id);
    if (!o || !r.placements.some((p) => p.id === ref.id)) throw new Error(`No generated unit "${ref.id}"`);
    return o;
  }
  const a = trigger(r, ref.triggerId).actions[ref.index];
  if (!a || !isSpawnAction(a)) throw new Error(`Trigger ${ref.triggerId} has no unit at ${ref.index}`);
  return a.gameEvent as unknown as Record<string, unknown> & { position: Vec2 };
}

/** Remove a trigger and everything that links to it (its sensor zone, an objective's link). */
export function dropTrigger(r: GenerateResult, id: string): void {
  const map = r.envelope.data.map;
  map.triggers = triggers(r).filter((t) => t.id !== id);
  map.objects = map.objects.filter((o) => !(o.isSensor === true && o.playerCollideTriggerId === id));
  for (const o of map.objects) {
    for (const key of LINK_KEYS) if (o[key] === id) delete o[key];
  }
}

/** Keep only the spawn points a trigger still spawns at (the preview draws them). */
export function pruneSpawnPoints(r: GenerateResult): void {
  const used = triggers(r).flatMap((t) => t.actions.filter(isSpawnAction).map((a) => (a.gameEvent as unknown as MapObject).position));
  r.spawnPoints = r.spawnPoints.filter((sp) => used.some((u) => samePoint(u, sp)));
}

export function samePoint(a: Vec2 | undefined, b: Vec2 | undefined): boolean {
  return !!a && !!b && a.x === b.x && a.y === b.y;
}

function known(id: string): void {
  if (!isKnownItem(id)) throw new Error(`Unknown item "${id}"`);
}
