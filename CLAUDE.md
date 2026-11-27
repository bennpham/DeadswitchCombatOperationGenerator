# CLAUDE.md

A random operation (co-op mission) generator for Deadswitch Combat, a 2D side-scrolling shooter. Start with `docs/PLAN.md`. The file format is in `docs/FORMAT.md`.

## Rules

- **Never write into the game folder** (`D:\Program Files (x86)\Steam\steamapps\common\Deadswitch Combat`). Read it only, and only from `scripts/scan-game.mjs`. The generated output is a file the user loads in the in-game editor.
- **Emit only the modern format-B envelope** (`{gameVersion,date,type:"operation",data:{...,map:{...,triggers}}}`). Never emit legacy format A.
- **Coordinates:**
  - the origin is the map centre and y points down
  - positions are object centres, in pixels
  - angles are in radians
- **Casing:** `data.gameModeID` and `data.map.gameModeId` are both required and hold the same value.
- **Teams:** enemies are `team:1` with `bBot:true`; players and allies are `team:0`. `player.position` must equal `map.teamSpawns[0]`.
- **IDs:** only emit weapon and item IDs that are in the catalog snapshot (from `skins.json`/`anims.json`).
- **Triggers:** build them through the typed builders in `src/ops/triggers.ts`. Never use raw `eventId` numbers in templates. Trigger enums marked ❓ in FORMAT.md must not be used until they are verified.
- **Determinism:** the generator core is pure and deterministic for a given seed, and does no I/O.
- **Gate:** `npm run typecheck && npm test` must pass, including the invariants listed in docs/PLAN.md under Verification.
