// Types for the modern ("format B") editor envelope. See docs/FORMAT.md.
// Map objects keep an index signature: stock maps carry many fields we pass through untouched.

export interface Vec2 {
  x: number;
  y: number;
}

/** Centre-based rectangle (Phaser convention), used for spawn areas. */
export interface Rect extends Vec2 {
  width: number;
  height: number;
}

export interface MapObject {
  type: string;
  id: string;
  position: Vec2;
  angle?: number;
  layer?: number;
  scale?: number;
  [key: string]: unknown;
}

export interface ShapeObject extends MapObject {
  type: "shape";
  width: number;
  height: number;
  texture?: string;
  bHidden?: boolean;
  bPlatform?: boolean;
  isSensor?: boolean;
  bDisableCollisions?: boolean;
  material?: number;
}

export interface LadderObject extends MapObject {
  type: "ladder";
  height: number;
  bBotOnly?: boolean;
}

export interface DscMap {
  id: string;
  name: string;
  desc?: string;
  bounds: { width: number; height: number };
  layers: string[];
  ambience?: string;
  weather?: string;
  ambientColor?: number;
  minimapScaleRatio?: number;
  tacticalCrate: Vec2;
  teamSpawns: [Rect, Rect];
  spawns: unknown[];
  flags: Record<string, Vec2[]>;
  bombs: Record<string, unknown[]>;
  objects: MapObject[];
  triggers?: unknown[];
  gameModeId?: string;
  [key: string]: unknown;
}

export interface WeaponRef {
  id: string;
  attachments: Record<string, string>;
}

export interface Loadout {
  primary: WeaponRef | null;
  secondary: WeaponRef | null;
  melee: WeaponRef | null;
  grenade: string | null;
  equipment: string | null;
}

export type GameModeId = "op_elimination" | "op_hostage" | "op_assassination" | "op_bomb" | "mission";

export interface OperationData {
  id: string;
  name: string;
  description: string;
  gameModeID: GameModeId;
  musicId: string;
  settings: Record<string, unknown>;
  player: { position: Rect; loadout: Loadout };
  map: DscMap;
}

export interface Envelope {
  gameVersion: string;
  date: string;
  type: "operation";
  data: OperationData;
}
