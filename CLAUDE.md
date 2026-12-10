# CLAUDE.md

A random operation (co-op mission) generator for Deadswitch Combat, a 2D side-scrolling shooter. Start with `docs/PLAN.md`. The file format is in `docs/FORMAT.md`.

## Commands

- `npm run scan`: snapshot the game's maps into `data/` and regenerate `src/catalog/items.generated.ts`. Run it once after cloning, and after a game update.
- `node scripts/scan-game.mjs --report [ids]`: where the game mentions each item id (skins, anims, game code, stock ops). Writes nothing.
- `node scripts/scan-game.mjs --fields key1 key2`: every value those keys take in the stock ops, and where. Writes nothing.
- `npm run gen -- --help`: generate operations into `out/`.
- `npm run dev`: the Electron app with hot reload. `npm run build` (typecheck + bundle into `dist/`), `npm run dist:win` (installer into `release/`). Options and their checks live in `src/options.ts`, shared with the CLI: add a new option there, then to `cli/gen.ts` and `app/renderer/index.html`.
- `npm run typecheck && npm test`: the gate. `npm run smoke`: 50 seeds × every playable map, the four modes plus the scripted Mission.
- `npx tsx scripts/probe-factions.ts [mapId]`: probe ops in `out/probes/` that check the zombie and chicken features no stock op proves (every zombie type, monster VIPs, animals spawned by triggers). All passed on 2026-12-07; rerun after a game update. Each prints what to check in game.
- `npx tsx scripts/probe-edits.ts [mapId]`: probe ops in `out/probes/` for what the app's Advanced tab can make beyond the stock ops (juggernaut and alpha allies; soldiers, zombies and chickens mixed in one op, at the start and in waves). Built through `src/edit.ts`. All passed on 2026-12-08; rerun after a game update. Each prints what to check in game.
- `npx tsx scripts/probe-triggers.ts [mapId]`: probe ops in `out/probes/` for the Advanced tab's trigger builder: one per recipe, the scripted-mission chain, the free-form editor and paste-in, linked objects (a button, a barrel to blow up, a zone), and the 🟡 enums asked for most (tick, game started, screen flash, fade in). Built through `src/triggers/*`. All passed on 2026-12-09; rerun after a game update. Each prints what to check in game.
- The probe scripts and `npm run smoke` read their maps from `data/` when there's a snapshot, else from the game the way the app does (`scripts/probe-map.ts` through `app/main/game.ts`): the itch.io build, which has no map files, gets its maps from the online game, in memory only.
- `npx tsx scripts/preview-maps.ts [mapId]`: floor/reachability previews to `out/maps/`. Look at the PNG when changing `src/map/`.

## Rules

- **Never write into the game folder** (`D:\Program Files (x86)\Steam\steamapps\common\Deadswitch Combat`). Read it only, and only from `scripts/scan-game.mjs` (CLI snapshot) and `app/main/game.ts` (the app reads the player's own install at run time). The itch.io build (e.g. `~/Applications/deadswitchcombat`) has no game files: `app/main/game.ts` reads its maps from the online game it frames, in memory only. Tests never touch it. The generated output is a file the user loads in the in-game editor.
- **Never commit game content.** The repo is public. `data/` (map snapshots) and `out/` (generated ops) are gitignored. Only the item-id list is committed. The user's own exports in `D:\Users\benng\Downloads\Deadswitch Combat\` contain their in-game name, so don't copy them into the repo as fixtures either.
- **Layering:** `src/` is the pure generator core: no I/O, no clock, deterministic for a given seed. `cli/` and `scripts/` do the file I/O. `app/` is the Electron app: `app/main` (game folder, settings, saving), `app/preload` (window.api), `app/renderer` (the window: runs the src/ core). The Advanced tab's hand edits go through `src/edit.ts` and are validated after each one. The packaged app ships no game content.
- **Emit only the modern format-B envelope** (`{gameVersion,date,type:"operation",data:{...,map:{...}}}`). Never emit legacy format A.
- **Coordinates:**
  - the origin is the map centre and y points down
  - positions are object centres, in pixels
  - angles are in radians
- **Casing:** `data.gameModeID` and `data.map.gameModeId` are both required and hold the same value. `map.id` is the op id, as the editor writes it.
- **Teams:** enemies are `team:1` with `bBot:true`; players and allies are `team:0`. `player.position` must equal `map.teamSpawns[0]`.
- **Placement:** everything goes through `Placer` onto a *reachable* floor, at the offset from `src/catalog/offsets.ts`. The validator checks this.
- **IDs:** only emit weapon and item IDs that are in the catalog (`isKnownItem`).
- **Triggers** (M2+): build them through typed builders in `src/ops/triggers.ts`, whose numbers come from the catalogue in `src/triggers/catalog.ts` (M6). Never use raw `eventId` numbers in templates or recipes.
  - The generator's own templates use only ✅ enums.
  - The app's trigger builder (Advanced tab: recipes, scripted missions, free-form editor) may also use 🟡 enums, marked "unverified" in the UI and reported by `triggerWarnings` (src/validate.ts).
  - Enums marked ❓ in FORMAT.md are never emitted, by anything, until they are verified. The validator rejects them.
  - `gameModeID:"mission"` comes only when the user asks for it: they pick **Mission** (`--mission mission`), or they convert an op in the trigger builder. Both go through `convertToMission` (src/triggers/mission.ts). `random` never picks it. A mission op must have a win path.
- **Gate:** `npm run typecheck && npm test` must pass, including the invariants listed in docs/PLAN.md under Verification.
