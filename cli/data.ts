// I/O helpers for the CLI and scripts: load the map snapshot written by `npm run scan`,
// write output files and render PNG previews. The generator core never imports this.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DscMap } from "../src/core/types";
import { reachableShare } from "../src/generate";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const MAPS_DIR = path.join(ROOT, "data", "maps");

export interface MapIndexEntry {
  id: string;
  name: string;
  width: number;
  height: number;
  hidden: boolean;
}

export function loadMapIndex(): MapIndexEntry[] {
  const file = path.join(MAPS_DIR, "index.json");
  if (!fs.existsSync(file)) {
    throw new Error("No map snapshot found. Run `npm run scan` first (needs the game installed).");
  }
  return (JSON.parse(fs.readFileSync(file, "utf8")) as { maps: MapIndexEntry[] }).maps;
}

export function loadMap(id: string): DscMap {
  const file = path.join(MAPS_DIR, `${id}.json`);
  if (!fs.existsSync(file)) throw new Error(`Unknown map "${id}". Known: ${loadMapIndex().map((m) => m.id).join(", ")}`);
  return JSON.parse(fs.readFileSync(file, "utf8")) as DscMap;
}

/** `map: "random"` needs at least this share of the map reachable on foot (drops coast/island). */
export const MIN_REACHABLE_SHARE = 0.5;

let randomPool: string[] | null = null;
/** Maps `map: "random"` picks from: listed in game and mostly walkable. Same list for CLI and web. */
export function randomMapPool(): string[] {
  randomPool ??= loadMapIndex()
    .filter((m) => !m.hidden)
    .map((m) => m.id)
    .filter((id) => reachableShare(loadMap(id)) >= MIN_REACHABLE_SHARE);
  return randomPool;
}

export function hasMapSnapshot(): boolean {
  return fs.existsSync(path.join(MAPS_DIR, "index.json"));
}

/** Write an SVG next to a PNG rendering of it (PNG needs @resvg/resvg-js, a dev dependency). */
export async function writePreview(svg: string, basePath: string): Promise<string[]> {
  fs.mkdirSync(path.dirname(basePath), { recursive: true });
  fs.writeFileSync(`${basePath}.svg`, svg);
  const written = [`${basePath}.svg`];
  try {
    const { Resvg } = await import("@resvg/resvg-js");
    const png = new Resvg(svg, { font: { loadSystemFonts: true } }).render().asPng();
    fs.writeFileSync(`${basePath}.png`, png);
    written.push(`${basePath}.png`);
  } catch (err) {
    console.warn(`PNG preview skipped: ${(err as Error).message}`);
  }
  return written;
}
