// generateOperation: stock map + parameters + seed -> editor envelope.
// Pure and deterministic: no I/O, no clock. The caller supplies the date and game version.

import { IdGen } from "./core/ids";
import { Rng } from "./core/rng";
import type { DscMap, Envelope, GameModeId, MapObject, Rect } from "./core/types";
import { isHeavyUnit } from "./catalog/creatures";
import { ENEMY_FACTIONS, type EnemyFaction } from "./catalog/factions";
import { type MapAnalysis, analyzeMap } from "./map/analyze";
import { DEFAULT_MOVEMENT, type Movement } from "./map/movement";
import { Placer } from "./map/placement";
import { buildAllies } from "./ops/allies";
import { type AmbushSummary, buildAmbushes, defaultAmbushCount } from "./ops/ambushes";
import { type AssassinationSummary, buildAssassination } from "./ops/assassination";
import { type EnvironmentSummary, type TimeOfDay, type Weather, applyEnvironment } from "./ops/environment";
import { type SabotageSummary, buildSabotage, defaultBombCount, defaultDefendTime } from "./ops/sabotage";
import type { BuildContext, Difficulty, Placement, SpawnPoint } from "./ops/context";
import { type EnemySummary, buildEnemies } from "./ops/enemies";
import { type HostageSummary, buildHostages, defaultHostageCount } from "./ops/hostages";
import { PLAYER_ROLES, type PlayerRole, describeLoadout, rollLoadout } from "./ops/loadout";
import { operationName } from "./ops/naming";
import { type PickupSummary, buildPickups } from "./ops/pickups";
import type { ReinforcementMode } from "./ops/reinforcements";
import { type Trigger, isSpawnAction } from "./ops/triggers";
import { convertToMission } from "./triggers/mission";

export const MISSIONS = ["elimination", "hostage", "assassination", "sabotage"] as const;
export type Mission = (typeof MISSIONS)[number];
/**
 * The editor's scripted Mission mode, picked by name only (Random never picks it): the op is
 * generated as an elimination, then converted (src/triggers/mission.ts) to start with a win when
 * every enemy is dead. The user builds its objectives in the app's Triggers section.
 */
export const SCRIPTED = "mission";
export type MissionChoice = Mission | typeof SCRIPTED | "random";

const GAME_MODE: Record<Mission, GameModeId> = {
  elimination: "op_elimination",
  hostage: "op_hostage",
  assassination: "op_assassination",
  sabotage: "op_bomb",
};

/**
 * Modes that take spawn triggers (ambushes, reinforcements), all verified in game: hostage (Iron
 * Raven), bomb (Shadow Anvil), elimination (Test F) and assassination (Test G). The earlier
 * elimination crash was a ground sr25 (FORMAT.md §6).
 */
export const SPAWN_TRIGGER_MODES: readonly GameModeId[] = ["op_hostage", "op_bomb", "op_elimination", "op_assassination", "mission"];

/**
 * Modes that must not spawn enemies from triggers. Elimination's tally of enemies left is set at
 * the start, and spawned ones don't add to it: killing them only brings the end sooner (user
 * playtest, 2026-12-07). So no ambushes there (it has no objective to reinforce either).
 */
export const NO_SPAWNS_MODES: readonly GameModeId[] = ["op_elimination"];

/** Modes where ambushes are on by default ("auto"); elsewhere they're opt-in with a number. */
const AUTO_AMBUSH_MODES: readonly GameModeId[] = ["op_hostage", "op_bomb"];

/** A health multiplier can be any positive number (0.01 = one-shot everything, 10 = bullet sponges). */
export function isValidHealthMult(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

export interface GenerateParams {
  /** A stock map (not modified; it is deep-copied). */
  map: DscMap;
  seed: number;
  difficulty: Difficulty;
  /** Mission type, or "random" (default "elimination"). */
  mission?: MissionChoice;
  /** Hostage rescue: how many hostages (default by difficulty). */
  hostages?: number;
  /** Sabotage: how many bomb targets (default by difficulty). */
  bombs?: number;
  /** Sabotage: seconds a planted bomb must be defended ("auto" scales with difficulty). */
  defendTime?: number | "auto";
  /** Hostage rescue / sabotage: enemy wave when a hostage is grabbed or a bomb planted (default "grab"). */
  reinforcements?: ReinforcementMode;
  /**
   * Sensor zones that spawn a squad when a player walks in. "auto" = by difficulty for hostage and
   * sabotage, none for assassination; a number forces that many (0 = none). Never in elimination
   * (see NO_SPAWNS_MODES).
   */
  ambushes?: number | "auto";
  /** Lighting: "day" (the map's own), "dusk", "blackout", or "random". Default "day". */
  time?: TimeOfDay | "random";
  /** Weather: "map" (keep the map's), "clear", "rain", "snow", "desert", "forest", or "random". Default "map". */
  weather?: Weather | "map" | "random";
  /** Multiplies enemy hit points (healthMultiplier on every enemy character). Default 1. */
  enemyHealth?: number;
  /** Multiplies friendly AI hit points (allies, not hostages). Default 1. */
  allyHealth?: number;
  /** Enemy faction id, or "random" (the human factions only). */
  faction?: string;
  /** Player role, or "random". */
  role?: PlayerRole | "random";
  /** Friendly AI squadmates next to the player. */
  allies?: number;
  /** Which end of the map the player starts at. */
  side?: "left" | "right" | "random";
  /**
   * Match length in minutes (settings.timeLimit; the game's default is 5). "auto" scales it
   * with the number of enemies.
   */
  timeLimit?: number | "auto";
  /** ISO timestamp written to the envelope (the core never reads the clock). */
  date: string;
  gameVersion: string;
  movement?: Movement;
}

export interface GenerateSummary {
  name: string;
  mapId: string;
  seed: number;
  difficulty: Difficulty;
  mission: Mission;
  faction: string;
  /** Briefing names for the faction's units, heavy and boss ("zombies", "zombie juggernaut", "Abomination"). */
  factionNames: { units: string; heavy: string; boss: string };
  role: PlayerRole;
  side: "left" | "right";
  loadout: string;
  timeLimit: number;
  enemies: EnemySummary;
  hostages: HostageSummary | null;
  assassination: AssassinationSummary | null;
  sabotage: SabotageSummary | null;
  environment: EnvironmentSummary;
  ambushes: AmbushSummary;
  /** Juggernauts (or the faction's heavies) among the triggered spawns (reinforcements and ambushes). */
  waveJuggernauts: number;
  /** How objective waves are triggered. */
  reinforcementMode: ReinforcementMode;
  /** Hit-point multipliers (1 = normal). */
  health: { enemies: number; allies: number };
  allies: number;
  pickups: PickupSummary;
  reachableFloors: number;
  playableLength: number;
  /** Hand edits made after generating (src/edit.ts, the app's Advanced tab). Absent = none. */
  edits?: number;
  /**
   * Set by hand edits that mix families (soldiers with zombies or chickens): the units counted by
   * kind, for the briefing, since the faction's own names no longer fit them all.
   */
  mix?: { enemies: string; waves: string };
  /** Triggers added by hand (recipes and custom ones, src/triggers). Absent = none. */
  handTriggers?: number;
  /** Converted by hand to a scripted `mission` (src/triggers/mission.ts): the mode it was rolled as. */
  scriptedFrom?: GameModeId;
  /** A scripted mission's objective texts, in order. Absent = none. */
  objectives?: string[];
}

export interface GenerateResult {
  envelope: Envelope;
  analysis: MapAnalysis;
  placements: Placement[];
  /** Where triggers spawn things (reinforcements), for validation and the preview. */
  spawnPoints: SpawnPoint[];
  summary: GenerateSummary;
}

export function generateOperation(params: GenerateParams): GenerateResult {
  if (params.mission !== SCRIPTED) return generateBuiltIn(params as GenerateParams & { mission?: Mission | "random" });
  // Not a hand edit: the op starts as a scripted mission.
  const r = convertToMission(generateBuiltIn({ ...params, mission: "elimination" }));
  delete r.summary.edits;
  return r;
}

function generateBuiltIn(params: GenerateParams & { mission?: Mission | "random" }): GenerateResult {
  const root = new Rng(params.seed);
  const map = structuredClone(params.map);
  const ids = new IdGen(root.fork("ids"), map.objects.map((o) => o.id));

  // Spawn side: swapping the team spawns keeps player.position === teamSpawns[0].
  const sideRng = root.fork("side");
  const side = params.side === "left" || params.side === "right" ? params.side : sideRng.chance(0.5) ? "left" : "right";
  const [left, right] = map.teamSpawns[0].x <= map.teamSpawns[1].x ? map.teamSpawns : [map.teamSpawns[1], map.teamSpawns[0]];
  map.teamSpawns = side === "left" ? [left, right] : [right, left];
  const spawn: Rect = map.teamSpawns[0];

  const analysis = analyzeMap(map, spawn, params.movement ?? DEFAULT_MOVEMENT);
  if (analysis.spawnFloors.length === 0) {
    throw new Error(`${map.id}: no floor found under the player spawn`);
  }
  const playableLength = analysis.floors
    .filter((f) => analysis.reachable.has(f.index))
    .reduce((sum, f) => sum + (f.x2 - f.x1), 0);

  const missionRng = root.fork("mission");
  const mission: Mission =
    params.mission === undefined ? "elimination" : params.mission === "random" ? missionRng.pick(MISSIONS) : params.mission;
  const gameMode = GAME_MODE[mission];
  const faction = pickFaction(root.fork("faction"), params.faction);
  const roleRng = root.fork("role");
  const role: PlayerRole = !params.role || params.role === "random" ? roleRng.pick(PLAYER_ROLES) : params.role;
  const loadout = rollLoadout(root.fork("loadout"), role);

  const added: MapObject[] = [];
  const placements: Placement[] = [];
  const triggers: Trigger[] = [];
  const spawnPoints: SpawnPoint[] = [];
  const placer = new Placer(analysis, root.fork("placer"));
  const ctxFor = (stream: string): BuildContext => ({
    rng: root.fork(stream),
    ids,
    analysis,
    placer,
    spawn,
    mapWidth: map.bounds.width,
    difficulty: params.difficulty,
    playableLength,
    objects: added,
    placements,
    triggers,
    spawnPoints,
  });

  // Allies first (they want spots by the spawn), then mission objects, enemies, pickups.
  const allies = buildAllies(ctxFor("allies"), params.allies ?? 2);
  const hostages =
    mission === "hostage"
      ? buildHostages(
          ctxFor("hostages"),
          faction,
          params.hostages ?? defaultHostageCount(params.difficulty),
          params.reinforcements ?? "grab",
        )
      : null;
  if (hostages && hostages.hostages === 0) throw new Error(`${map.id}: no room for a hostage the player can carry back`);
  const assassination = mission === "assassination" ? buildAssassination(ctxFor("assassination"), faction, params.reinforcements ?? "grab") : null;
  if (mission === "assassination" && !assassination) throw new Error(`${map.id}: no room for the VIP`);
  const reinforcementMode = params.reinforcements ?? "grab";
  const sabotage =
    mission === "sabotage"
      ? buildSabotage(
          ctxFor("sabotage"),
          faction,
          params.bombs ?? defaultBombCount(params.difficulty),
          typeof params.defendTime === "number" ? params.defendTime : defaultDefendTime(params.difficulty, reinforcementMode),
          reinforcementMode,
        )
      : null;
  if (sabotage && sabotage.bombs === 0) throw new Error(`${map.id}: no room for a bomb target`);
  const enemies = buildEnemies(
    ctxFor("enemies"),
    faction,
    (hostages?.guards ?? 0) + (assassination?.bodyguards ?? 0) + (sabotage?.guards ?? 0),
  );
  // Ambush zones keep clear of objectives (they have their own triggers).
  const hostagePoints = added.filter((o) => o.bHostage === true || o.crateType === "bomb").map((o) => o.position);
  // On by default where an objective pins the player (hostages, bombs); opt-in elsewhere; never
  // where spawned enemies would make the mission easier (elimination).
  const ambushCount = NO_SPAWNS_MODES.includes(gameMode)
    ? 0
    : typeof params.ambushes === "number"
      ? params.ambushes
      : AUTO_AMBUSH_MODES.includes(gameMode)
        ? defaultAmbushCount(params.difficulty)
        : 0;
  const ambushes = buildAmbushes(ctxFor("ambushes"), faction, ambushCount, hostagePoints);
  const pickups = buildPickups(ctxFor("pickups"), { scavenger: role === "scavenger" });

  applyHealth(added, triggers, placements, params.enemyHealth ?? 1, params.allyHealth ?? 1);

  const enemyTotal =
    enemies.soldiers + enemies.juggernauts + enemies.bosses + enemies.turrets + enemies.drones +
    (hostages?.reinforcements ?? 0) + (sabotage?.reinforcements ?? 0) + (assassination?.reinforcements ?? 0) + ambushes.soldiers;
  const timeLimit =
    typeof params.timeLimit === "number" ? params.timeLimit : autoTimeLimit(enemyTotal, hostages?.hostages ?? 0, sabotage ? sabotage.bombs * (1.5 + sabotage.defendTime / 60) : 0);

  const opId = ids.operation();
  const name = operationName(root.fork("name"));
  const objective =
    mission === "hostage"
      ? `Rescue ${hostages!.hostages === 1 ? "the hostage" : `${hostages!.hostages} hostages`} held by ${faction.forces} and carry them back to the start.`
      : mission === "sabotage"
        ? `Plant a bomb at ${sabotage!.bombs === 1 ? "the target" : `all ${sabotage!.bombs} targets`} held by ${faction.forces} and defend each until it blows.`
      : mission === "assassination"
        ? `Assassinate the VIP protected by ${faction.forces}.`
        : `Eliminate all ${faction.forces}.`;
  const environment = applyEnvironment(map, root.fork("environment"), params.time, params.weather);
  const conditions = [
    environment.time !== "day" ? environment.time[0]!.toUpperCase() + environment.time.slice(1) : "",
    environment.weather ? `${environment.weather} weather` : "",
  ].filter(Boolean);
  const description =
    `${objective} Difficulty ${params.difficulty}/5.${conditions.length ? ` ${conditions.join(", ")}.` : ""} ` +
    `Generated by Deadswitch Combat Operation Generator (seed ${params.seed}).`;

  map.objects.push(...added);
  map.id = opId; // the editor stamps the op id onto the embedded map
  map.desc = description;
  map.gameModeId = gameMode;
  // The editor writes an empty trigger list once the op has been through its trigger panel;
  // the user's working hostage export had one, so mirror it there.
  if (mission !== "elimination" || triggers.length > 0) map.triggers = [...((map.triggers as Trigger[] | undefined) ?? []), ...triggers];

  const envelope: Envelope = {
    gameVersion: params.gameVersion,
    date: params.date,
    type: "operation",
    data: {
      id: opId,
      name,
      description,
      gameModeID: gameMode,
      musicId: "music_game_operation",
      // No respawns, ever: a player who dies stays dead.
      settings: { bDisableRespawns: true, bAllowNightVision: true, timeLimit },
      player: { position: structuredClone(spawn), loadout },
      map,
    },
  };

  return {
    envelope,
    analysis,
    placements,
    spawnPoints,
    summary: {
      name,
      mapId: params.map.id,
      seed: params.seed,
      difficulty: params.difficulty,
      mission,
      faction: faction.id,
      factionNames: { units: faction.units, heavy: faction.heavy, boss: faction.boss },
      role,
      side,
      loadout: describeLoadout(loadout),
      timeLimit,
      enemies,
      hostages,
      assassination,
      sabotage,
      environment,
      ambushes,
      waveJuggernauts: triggers.reduce((n, t) => n + t.actions.filter((a) => isSpawnAction(a) && isHeavyUnit(a.gameEvent)).length, 0),
      reinforcementMode,
      health: { enemies: params.enemyHealth ?? 1, allies: params.allyHealth ?? 1 },
      allies,
      pickups,
      reachableFloors: analysis.reachable.size,
      playableLength: Math.round(playableLength),
    },
  };
}

export const MIN_TIME_LIMIT = 1;
export const MAX_TIME_LIMIT = 60;

/**
 * About 40 s per enemy, 2 min per hostage to carry back, plus 3 min to get going, plus any
 * other objective minutes (bombs: reaching and defending each); 8-30 min.
 */
export function autoTimeLimit(enemies: number, hostages = 0, objectiveMinutes = 0): number {
  return Math.max(8, Math.min(30, Math.ceil((enemies * 40) / 60 + 3 + hostages * 2 + objectiveMinutes)));
}

/**
 * Scales hit points through healthMultiplier (the field stock op_power_outage uses), so it works
 * on top of each character's own health. Only written when it isn't 1, so default ops don't change.
 */
function applyHealth(objects: MapObject[], triggers: Trigger[], placements: Placement[], enemy: number, ally: number): void {
  const allyIds = new Set(placements.filter((p) => p.kind === "ally").map((p) => p.id));
  const scale = (o: Record<string, unknown>, mult: number) => {
    if (mult !== 1) o.healthMultiplier = mult;
  };
  for (const o of objects) {
    if (o.type !== "character" && o.type !== "animal") continue;
    if (o.team === 1) scale(o, enemy);
    else if (allyIds.has(o.id)) scale(o, ally);
  }
  for (const t of triggers) {
    for (const a of t.actions) {
      const g = a.gameEvent;
      if (isSpawnAction(a) && (g.type === "character" || g.type === "animal") && g.team === 1) scale(g, enemy);
    }
  }
}

function pickFaction(rng: Rng, id: string | undefined): EnemyFaction {
  // Zombies and chickens only when asked for by name (the user's choice).
  if (!id || id === "random") return rng.pick(ENEMY_FACTIONS.filter((f) => f.inRandom));
  const found = ENEMY_FACTIONS.find((f) => f.id === id);
  if (!found) throw new Error(`Unknown faction "${id}". Known: ${ENEMY_FACTIONS.map((f) => f.id).join(", ")}`);
  return found;
}

/** Share of a map's floor length a player can reach from its left spawn. */
export function reachableShare(map: DscMap, movement: Movement = DEFAULT_MOVEMENT): number {
  const a = analyzeMap(map, map.teamSpawns[0], movement);
  const total = a.floors.reduce((s, f) => s + (f.x2 - f.x1), 0);
  const reach = a.floors.filter((f) => a.reachable.has(f.index)).reduce((s, f) => s + (f.x2 - f.x1), 0);
  return total === 0 ? 0 : reach / total;
}
