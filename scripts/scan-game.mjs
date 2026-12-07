// Reads the Deadswitch Combat install (read-only) and writes:
//   src/catalog/items.generated.ts  - every weapon/item id the game knows (committed)
//   data/maps/<id>.json             - copies of the stock maps (gitignored: developer content)
//   data/maps/index.json            - map list with names and bounds (gitignored)
//
// This is the only file allowed to read the game folder. It never writes there.
// Game folder: $DSC_GAME_DIR, or the default Steam path below.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GAME_DIR =
  process.env.DSC_GAME_DIR ?? "D:\\Program Files (x86)\\Steam\\steamapps\\common\\Deadswitch Combat";
const JSON_DIR = path.join(GAME_DIR, "assets", "json");

if (!fs.existsSync(JSON_DIR)) {
  console.error(`Game data not found at ${JSON_DIR}. Set DSC_GAME_DIR to the game's install folder.`);
  process.exit(1);
}

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const gameVersion = readJson(path.join(GAME_DIR, "package.json")).version;

// --- Item ids -------------------------------------------------------------
// skins.json: { weaponId: [skinIds] } plus a non-weapon "attachments" key. Only these ids count:
// an item without a skin can't be drawn. anims.json also lists ~50 ids with no skin (most never
// appear in the game code: unreleased weapons). Bots can hold some of them (saiga12), but a
// pickup needs a skin to be drawn, so they are left out.
const NOT_ITEMS = new Set(["attachments", "laser_top", "none", "zombie"]);
const skins = readJson(path.join(JSON_DIR, "skins.json"));
const anims = readJson(path.join(JSON_DIR, "anims.json"));
const ids = new Set(Object.keys(skins));
for (const id of NOT_ITEMS) ids.delete(id);
const sorted = [...ids].sort();

// --- Report mode: `node scripts/scan-game.mjs --report id1 id2 ...` -------------------
// Shows where the game mentions each item id, to tell real weapons from leftovers. Writes nothing.
if (process.argv[2] === "--report") {
  const bundlePath = findFile(GAME_DIR, "bundle.bin", 4);
  const bundle = bundlePath ? fs.readFileSync(bundlePath, "latin1") : "";
  const opsDir = path.join(JSON_DIR, "operations");
  const ops = fs.readdirSync(opsDir).filter((x) => x.endsWith(".json")).map((x) => fs.readFileSync(path.join(opsDir, x), "utf8"));
  const animIds = new Set(anims.map((x) => x.id));
  // No ids given: report the ones missing from skins.json (the risky ones).
  const wanted = process.argv.slice(3).length ? process.argv.slice(3) : sorted.filter((id) => !(id in skins));
  console.log(`bundle: ${bundlePath ?? "not found"}`);
  console.log("id".padEnd(16), "skins (count, first)".padEnd(48), "anims bundle stockOps keys");
  for (const id of wanted) {
    const quoted = (bundle.match(new RegExp(`[^a-z0-9_]${id}[^a-z0-9_]`, "g")) ?? []).length;
    const inOps = ops.filter((o) => o.includes(`"${id}"`)).length;
    // The JSON keys the id appears under in stock ops (weaponId = lying on the ground, id = inventory).
    const keys = new Set(ops.flatMap((o) => [...o.matchAll(new RegExp(`"([A-Za-z_]+)":[ ]*"${id}"`, "g"))].map((m) => m[1])));
    console.log(id.padEnd(16), (id in skins ? `${String((skins[id] ?? []).length).padStart(2)} ${JSON.stringify(skins[id]).slice(0, 40)}` : "false").padEnd(48), String(animIds.has(id)).padEnd(5), String(quoted).padEnd(6), String(inOps).padEnd(8), [...keys].join(","));
  }
  process.exit(0);
}

// --- Field mode: `node scripts/scan-game.mjs --fields key1 key2 ...` -------------------------
// Distinct values of the given keys anywhere in the stock ops, with the ops that use them.
// For picking values the game itself uses (e.g. ambientColor for night). Writes nothing.
if (process.argv[2] === "--fields") {
  const opsDir = path.join(JSON_DIR, "operations");
  const keys = new Set(process.argv.slice(3));
  const seen = new Map();
  // Where each value sits (e.g. data.map.ambientColor), with array indexes collapsed to [].
  const where = new Map();
  const walk = (v, op, at) => {
    if (Array.isArray(v)) v.forEach((x) => walk(x, op, `${at}[]`));
    else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        if (keys.has(k) && (typeof x !== "object" || x === null || Array.isArray(x))) {
          const id = `${k} = ${JSON.stringify(x)}`;
          if (!seen.has(id)) seen.set(id, new Set());
          seen.get(id).add(op);
          if (!where.has(id)) where.set(id, new Set());
          where.get(id).add(`${at}.${k}`.replace(/^./, ""));
        }
        walk(x, op, `${at}.${k}`);
      }
    }
  };
  for (const file of fs.readdirSync(opsDir).filter((x) => x.endsWith(".json")).sort()) {
    walk(readJson(path.join(opsDir, file)), file.replace(/.json$/, ""), "");
  }
  for (const [id, ops] of [...seen].sort()) console.log(`${id}  (${ops.size}: ${[...ops].slice(0, 4).join(", ")}${ops.size > 4 ? ", ..." : ""})  at ${[...where.get(id)].join(" | ")}`);
  process.exit(0);
}

function findFile(dir, name, depth) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isFile() && entry.name === name) return p;
    if (entry.isDirectory() && depth > 0) {
      const found = findFile(p, name, depth - 1);
      if (found) return found;
    }
  }
  return null;
}

// Items the stock ops place on the ground (type "weapon" objects). An item that crashes as a
// ground pickup (sr25) is never among them, so loose weapons are limited to these plus the ones
// proven in playtests (src/catalog/weapons.ts).
const groundIds = new Set();
const findGround = (v) => {
  if (Array.isArray(v)) v.forEach(findGround);
  else if (v && typeof v === "object") {
    if (v.type === "weapon" && typeof v.weaponId === "string" && ids.has(v.weaponId)) groundIds.add(v.weaponId);
    Object.values(v).forEach(findGround);
  }
};
const stockOpsDir = path.join(JSON_DIR, "operations");
for (const file of fs.readdirSync(stockOpsDir).filter((x) => x.endsWith(".json"))) findGround(readJson(path.join(stockOpsDir, file)));

const itemsTs = `// GENERATED by scripts/scan-game.mjs from skins.json (game ${gameVersion}). Do not edit.
export const GAME_VERSION = ${JSON.stringify(gameVersion)};

export const GAME_ITEM_IDS: readonly string[] = ${JSON.stringify(sorted, null, 2)};

/** Items the stock ops place on the ground as "weapon" objects. */
export const GAME_GROUND_ITEM_IDS: readonly string[] = ${JSON.stringify([...groundIds].sort(), null, 2)};
`;
fs.writeFileSync(path.join(ROOT, "src", "catalog", "items.generated.ts"), itemsTs);

// --- Maps -----------------------------------------------------------------
const registry = readJson(path.join(JSON_DIR, "maps.json"));
const listed = new Map(registry.map((m) => [m.id, m]));
const outDir = path.join(ROOT, "data", "maps");
fs.mkdirSync(outDir, { recursive: true });

const index = [];
for (const file of fs.readdirSync(path.join(JSON_DIR, "maps")).sort()) {
  if (!file.endsWith(".json")) continue;
  const map = readJson(path.join(JSON_DIR, "maps", file));
  const reg = listed.get(map.id);
  fs.writeFileSync(path.join(outDir, `${map.id}.json`), JSON.stringify(map));
  index.push({
    id: map.id,
    name: map.name,
    width: map.bounds.width,
    height: map.bounds.height,
    // Not in maps.json at all (map_test) or flagged hidden (city, outskirts, range, island).
    hidden: !reg || reg.bHidden === true,
  });
}
fs.writeFileSync(path.join(outDir, "index.json"), JSON.stringify({ gameVersion, maps: index }, null, 2));

console.log(`Game ${gameVersion}: ${sorted.length} item ids, ${index.length} maps -> data/maps/`);
