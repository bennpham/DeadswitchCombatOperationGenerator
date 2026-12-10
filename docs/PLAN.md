# Plan: Deadswitch Combat Random Operation Generator

## Goal

Generate random co-op Operations for Deadswitch Combat, in the spirit of the Door Kickers random ops generator. Random maps are a later stretch goal.

The output is a `.json` file in the modern editor format (see [FORMAT.md](FORMAT.md) §1.1). The user loads it with the in-game editor's Load File. **We never write into the game folder.**

## Stack decision: TypeScript, with a Node CLI and an Electron app

The JSON itself is simple. Three parts justify a typed codebase with a visual preview:
1. **Placement.** Spawns, enemies and pickups must sit on real floors. That means extracting walkable segments from hundreds of collision rectangles, and you debug it by looking at it.
2. **Trigger composition.** Objectives compile into numeric-enum triggers with `{template}` expressions and cross-references between triggers, objects, objectives and vars. Typed builders with named enums keep this sane.
3. **Random geometry** (M4 and M5) needs a canvas preview.

The pattern follows `Arma3OpGenerators`:
- a pure generator core
- a build script that snapshots game data into generated catalog files
- a smoke test
- a single HTML page for the UI (here inside Electron, because the maps can't ship in the page: see M3)

It borrows seeded split RNG streams and validation invariants from `HammerwatchAERogueLikeDungeonGenerator`. Electron, like the Hammerwatch generators, so the app can read the player's own game install (M3).

## Layout

```
src/
  core/        rng.ts (seeded, split streams per subsystem), ids.ts (unique 4-char ids), types.ts
  catalog/     weapons.generated.ts, maps.generated.ts (snapshots from scripts/scan-game.mjs)
               weapons.curated.ts (category/tier/role tables, hand-tuned)
               factions.ts, avatars.ts, attachments.ts
  map/         loadStockMap.ts     deep-copy a stock map
               floors.ts           walkable segments from shapes (top edges, platforms, ladders)
               zones.ts            indoor/outdoor (layer-7 wall), height levels, rooms
               placement.ts        sample points on floors with spacing and exclusion rules
  ops/         triggers.ts         typed builders: Ev.Killed({team:1}), Act.EndMatch(win), Act.AddObjective(...)
               objectives/         elimination.ts, hostage.ts, vip.ts, sabotage.ts, intel.ts, defend.ts, survival.ts
               modifiers.ts        night, weather, FOW, time limit, reinforcements...
               loadout.ts, enemies.ts, pickups.ts
  validate.ts  invariants (see Verification)
  generate.ts  generateOperation(params, seed) → envelope object  (pure, no I/O)
  edit.ts      hand edits to a generated op (the app's Advanced tab): view, edit, retype, remove, duplicate
cli/gen.ts     npx tsx cli/gen.ts --map map_warehouse --mission hostage --difficulty 3 --seed 123 --out out/
app/main/      Electron main: finds the install (Steam libraries, itch.io folders), reads its maps (read-only), settings, Save As
app/preload/   window.api over IPC (sandboxed)
app/renderer/  index.html + main.ts: params form, Generate, SVG preview, briefing, save; advanced.ts: the Advanced tab
scripts/       scan-game.mjs (reads the game folder → catalog/*.generated.ts), smoke.mjs
tests/         vitest
docs/          FORMAT.md, IDEAS.md, PLAN.md, OPEN_QUESTIONS.md
```

The game path is configurable through the `DSC_GAME_DIR` environment variable, defaulting to `D:\Program Files (x86)\Steam\steamapps\common\Deadswitch Combat`. Only `scripts/scan-game.mjs` (the CLI's `data/` snapshot) and the app's `app/main/game.ts` (at run time, from the player's install) read it. The generator core never does file access.

## Generator flow

1. **Map.** Choose a stock map (M1), stitched chunks (M4) or a procedural map (M5). Deep-copy it.
2. **Analyse.** Extract floors, then classify them into zones and height levels.
3. **Mission.** Pick a template. It chooses the objective sites, such as far from spawn or indoors.
4. **Place.**
   - player spawn (`player.position = teamSpawns[0]`)
   - objective objects
   - enemies: guards, patrols, roamers and snipers
   - pickups and cover
5. **Kit.**
   - player loadout by role
   - enemy kits by faction and difficulty
   - crate contents
6. **Script.** The template and modifiers emit triggers through the typed builders.
7. **Validate.** Check every invariant. Fail loudly with the seed.
8. **Emit.**
   - envelope with `gameVersion` and `date`
   - `type:"operation"`, with a built-in `gameModeID` (`op_elimination`, `op_hostage`, `op_assassination`, `op_bomb`), never `mission` (see M2)
   - the seed and parameters recorded in `description`

## Milestones

### M0: Discovery and docs (done)
FORMAT.md, IDEAS.md, PLAN.md and OPEN_QUESTIONS.md.

### M1: Minimum playable operation (done; verified in game 2026-12-05)

The user played "Operation Thunder Tempest" (map_downturn, difficulty 2, seed 620064315): it loaded, everything was placed correctly, the weapon crates gave weapons, and the win fired when all enemies were dead. Follow-up: ops ran the default 5 minutes, so `--time-limit` was added (writes `settings.timeLimit`, auto-scaled by enemy count). Confirmed in game: a 15-minute op showed a 15:00 timer.

What was built, and where it differs from the sketch above:
- **Analysis** is `src/map/analyze.ts`: floors are the top edges of collision shapes, including sloped ones (Battleship's deck is rotated shapes), trimmed wherever there is less than 110 px of headroom. Floors are linked by walkable seams, jumps (110 px up, 220 px across), drops and ladders, and a breadth-first search from the spawn marks what's reachable.
- **Map pool:** 12 of the 13 listed maps are at least 50% reachable on foot and form the random pool. Coast and island are separate islands that need vehicles; they can still be picked with `--map`.
- **Counts:** about one enemy per 2000 px of reachable floor (6–22), times 0.6–1.5 by difficulty.
- Previews come from `src/preview/svg.ts` (SVG, rendered to PNG by `@resvg/resvg-js`).

The original M1 sketch:
- Scaffold: `package.json`, `tsconfig`, vitest, tsx.
- `scan-game.mjs` writes the weapon ID list and the stock maps' metadata and objects.
- Load map_warehouse and extract floors.
- Place the player spawn, 8–15 enemies (`team:1`, `bBot`, faction kits), 2–4 pickups and 1 weapon crate.
- Use `gameModeID:"op_elimination"`, which the game ends by itself once every enemy is dead. **M1 needs no triggers.** The user's `Battleship_test.json` export is the reference.
- Enemy kits copy the editor's presets (generic, VIP, Juggernaut, Alpha Juggernaut, zombie; see FORMAT.md §5.2), plus turrets and drones.
- Triggers came in M2, as additions to the built-in modes (reinforcements, ambushes, VIP backup), not as `mission` mode templates.
- **Done when:** a generated op loads in the editor and plays to a win. (Golden-file tests against stock ops were dropped: tests may not read the game folder, and the user's exports can't be committed. Generated output is compared to the export's structure by hand instead.)

### M2: Mission templates and modifiers (in progress)

Done so far:
- **Hostage rescue** (`src/ops/hostages.ts`, `--mission hostage`):
  - uses the game's own `op_hostage` mode, so no triggers
  - hostages sit deep in the map, preferring indoor spots, each with 2–3 guards
  - they only go on floors the player can carry them back from: `MapAnalysis.canReturn`, because drops are one-way
  - **reinforcements** (`src/ops/reinforcements.ts`, the first triggers, through the typed builders in `src/ops/triggers.ts`): grabbing a hostage runs a one-shot trigger that shows a message and spawns a wave of 2–6 faction soldiers at one or two points off screen from every hostage. Spawn points are checked like placements (`GenerateResult.spawnPoints`). Verified in game (Northern Bulwark, 3 hostages): grabbing a hostage shows the message and spawns the wave, and every hostage has to be brought back to win. `--reinforcements zone` (a sensor box around the hostage, so the wave comes on arrival) was verified in game too.
- **Ambushes** (`src/ops/ambushes.ts`, `--ambushes auto|0-5`, hostage missions only): sensor zones on the route, kept 1400+ px from the start and 900+ px from hostages. Walking in spawns a 2–5 soldier squad 900–1500 px away (out of sight, close enough to hit fast). Auto gives 1–3 by difficulty; small maps fit fewer because zones stay 2000 px apart. Triggered soldiers count toward the auto time limit. Red Hammer (Battleship, hostage, difficulty 3, 2 ambushes) loaded and played: "hard, so close" (2026-12-06). Silent Bulwark (Downturn, elimination, 3 ambushes) failed to load: elimination has a fixed enemy count and doesn't take spawn triggers (FORMAT.md §6). **Decision:** elimination gets no ambushes or other spawn triggers; hostage missions get both ambushes and reinforcements, each with its own option.
- **VIP assassination** (`src/ops/assassination.ts`, `--mission assassination`): the game's `op_assassination` mode, no triggers. The editor's VIP preset (random melee and sidearm) deep in the map, preferring indoor spots, with 3–5 bodyguards. Verified in game: the user's own export, then generated Desert Spear and Iron Gauntlet (2026-12-06). No ambushes or reinforcements by design, like elimination.
- **HP options** (`--enemy-health`, `--ally-health`, any number above 0, default 1): `healthMultiplier` on enemy characters (including triggered spawns) and allies, never hostages. Only written when not 1. Verified in game (Iron Gauntlet, enemies ×2, allies ×3), which also loaded `ammo_box` player equipment fine.
- **One VIP only:** with 2 VIPs (Hollow Tempest), the first one killed ended the mission (user playtest 2026-12-06), so there is no `--vips` option and the validator requires exactly one.
- **Time and weather** (`src/ops/environment.ts`, `--time day|dusk|night|blackout|random`, `--weather map|clear|rain|snow|desert|forest|random`, defaults change nothing): plain map fields (`ambientColor` from the stock ops' four values, `weather` plus a matching `ambience`), so no triggers and safe in every mode. Night vision is always allowed. Weather verified (rain on Estate). Blackout verified: very dark, night vision needed (Test E). **No night option:** a dim `ambientColor`, the stock night sky + moon in `layers`, and `settings.filterType:"night"` all left Estate looking like day, so `--time` is `day|dusk|blackout`. Maps that are night already stay night. Dusk awaits a look.
- **Ambushes in every mode:** elimination (Test F) and assassination (Test G) load and play with them, so `--ambushes N` works everywhere; `auto` is on only for hostage and sabotage. In elimination, ambushers spawned, the mission ended after the starting soldiers died, and the RC car didn't count.
- **Juggernauts in waves** (`WAVE_JUGGERNAUT_CHANCE` in `src/ops/waves.ts`): each reinforcement wave and ambush squad rolls once (difficulty 1–5: 0, 5, 15, 30, 50%). On a hit, its last soldier is the editor's Juggernaut preset, with the same hunt flags and health multiplier as the rest. The wave keeps its size. The briefing counts them. Spawning a juggernaut by trigger is not yet seen in game.
- **VIP calls for backup:** the first time he's damaged (event 24/48 on his id), a wave spawns (the user's idea). Verified: Hollow Spear 9101 (2026-12-06).
- **Ground weapons** come only from items proven on the ground (FORMAT.md §6), after the `sr25` crash.
- `--mission random` (the CLI default) picks between elimination, hostage rescue, assassination and sabotage.

- **Sabotage** (`src/ops/sabotage.ts`, `--mission sabotage`, `--bombs`, `--defend-time`): `op_bomb` (mode verified with the user's export). 2–3 bomb crates deep in the map, 1500 px apart, each with guards. Planting calls in a wave (`addObjectiveWave`, shared with hostages, spawning at most 1200 px away so it arrives in time), plus ambushes. With reinforcements on, the defend time scales 20–40 s by difficulty so the wave matters; otherwise the editor's 10 s. Verified in game: Shadow Anvil (waves on plant, 2 ambushes, 25 s defend) played perfectly (2026-12-06). The no-trigger variant needs no separate test: it matches the user's own 2-bomb export, and Shadow Anvil already covered generated bomb placement.

Background: There is no defusal mode. How it plays (user playtest 2026-12-06): the player **plants a bomb** at each target, then **defends** it (a "DEFEND" marker with a countdown ring) until it goes off; the HUD counts "N bombs remaining". When the last bomb has gone off, the mission is won. The user wants both ambushes and plant-triggered reinforcements here. Legacy ops show `numBombs` and `crate_bomb` objects, and the editor asks for at least one "enemy bomb"; a user editor export will show the modern fields. Ambushes fit this mode well (the player is pinned while defending), either as zones on the approach or as a wave when a bomb is planted (the target's `interactTriggerId`, as with hostages). First check that `op_bomb` loads with spawn triggers at all (elimination doesn't), with one test op with and one without.

The original M2 sketch:
- Missions: Hostage, VIP Assassination, VIP Escort, Sabotage, Intel + Exfil, Defend, Survival.
- Modifiers: night, weather, FOW, time limit, reinforcements, scavenger.
- Difficulty expressions (`{game.difficulty}`) on health, count and quota.
- Every stock map gets a suitability profile: size, indoor ratio, verticality.

**Decision (2026-12-07): no `mission` mode** (for the generator; revised 2026-12-09, see M6: the user can build one by hand in the app). The editor's "Mission" has no goal of its own: every win, loss and objective is a trigger (FORMAT.md §1.1). That's too many variables to generate well. The generator sticks to the four built-in modes, and the sketch's VIP Escort, Intel + Exfil, Defend and Survival are dropped. Players who want a scripted mission build it in the editor and load it themselves.

### M3: Desktop app ✅
Done (2026-12-07). First a local web page (`npm run web`), then turned into an Electron app like the Hammerwatch generators (electron-vite + electron-builder).
- **Why not one HTML file:** the generator needs the stock maps, and those are the developer's content, so they can't be committed or baked into a page in a public repo. The app reads them from the player's own install at start-up (`app/main/game.ts`: `DSC_GAME_DIR`, then the usual Steam folders and every library in `libraryfolders.vdf`, then itch.io folders, else the **Game folder…** dialog; remembered in userData `settings.json`). The itch.io build (Linux checked 2026-12-09) is an NW.js window whose `index.html` frames `https://xwilkinx.com/play/combat/latest/`, which loads the version in `https://xwilkinx.com/data/combat/version.txt`; it has no game files on disk. For it the app reads `maps.json` and `maps/<id>.json` (plus the unlisted outskirts/island/test) from `https://xwilkinx.com/play/combat/<version>/assets/json/`, in memory only. `latest/` is a stale copy (no Coast or Island), so the version file is followed as the launcher does. The packaged app holds only `dist/` (checked with `asar list`). A game update needs no rescan, except that the item-id list is built in (`items.generated.ts`); the header shows when it's from an older game version.
- **Security:** `contextIsolation`, no `nodeIntegration`, sandboxed CJS preload, a CSP, no navigation. IPC only serves map ids from the loaded index and only reveals files the app saved. Save As refuses paths inside the game folder.
- **Generation runs in the window** with the same pure `src/` core; the op's `gameVersion` is the installed game's. The options, defaults and checks live in `src/options.ts` (`parseOptions`, `cliCommand`, `mapForSeed`), and the briefing and preview markers live in `src/describe.ts`. Both are shared with `cli/gen.ts`, so a seed plus options gives the same op in both. The page prints the matching CLI command.
- Preview: the CLI's SVG inline, centred on the player's start, with zoom (fit, 100%, 200%) and a legend. Saves: the op `.json` and the preview `.svg` through Save As (last folder remembered, default Downloads), then **Show in folder**. Options are remembered in localStorage.
- `app/renderer/tsconfig.json` type-checks the window code with DOM types (part of `npm run typecheck`). Checked by driving the built and the packaged app over the DevTools protocol: it finds the install, generates, has no Node in the window, and refuses unknown map ids; the CLI command reproduces the same op. `tests/game.test.ts` covers the folder reader on a fake install.
- **Advanced tab** (2026-12-08): what the op rolled, unit by unit, to hand-edit. It covers the player loadout, the VIP, enemies at the start, each ambush and reinforcement wave, and the allies. Each unit can change type, weapons, grenade, skill, health × and hold position, and can be duplicated or removed. The type list covers soldier roles, juggernaut, alpha, the zombie types, the zombie juggernaut, the Abomination, chicken, rooster and big rooster for enemies; operator, juggernaut and alpha for allies. The core is `src/edit.ts` (pure): each edit returns a new result, so the app has Undo and Revert. The validator runs after each edit and rejects one that breaks an invariant.
  - Nothing moves. A duplicate goes onto the original's floor at the same offset, or into the same trigger spawn point. A type change to a chicken (or back) moves the unit to the new type's height, with a new placement offset or spawn point.
  - Edits change that op only. Save writes it as `…_edited.json`, Generate asks before throwing the edits away, the briefing counts them, and the CLI command remakes the op without them.
  - Choices stay with what's proven: weapons from the catalog (alphabetical by category), enemy grenades frag/molotov/smoke (seen on characters), and the VIP's melee from the generator's own list.
  - **Briefing:** when edits mix families (soldiers with zombies or chickens), the Enemies and Waves lines count each kind (`summary.mix`); an unedited op briefs as before.
  - **Looks:** soldiers and operator allies can wear any faction's or squad's outfit (enemy factions Militia, Spetsnaz, OPFOR; ally factions Delta, GSG9, GIGN; all editor-written avatars). Only the clothes change; a later soldier role change keeps the look and draws that faction's weapons.
  - **Verified in game** (user playtest, 2026-12-08, `scripts/probe-edits.ts`): juggernaut and alpha *allies* (the enemy presets on team 0) load and fight on the player's side. Soldiers, zombies and chickens mixed in one op load and all come for the player, both placed at the start and spawned by triggers. Soldiers dressed in another faction's look load and fight as enemies; the outfits weren't told apart by eye in play.
- Not done (ideas): per-layer toggles in the preview, "re-roll part" buttons.

### Custom and Workshop maps (planned, researched 2026-12-07)
Generate ops on maps the player didn't get with the game: Workshop maps the game syncs into `GAME\Workshop\*.json` (FORMAT.md §7.1), and map files the player saved from the editor. The core already takes any `DscMap`. An in-memory probe (40 seeds × every mission, validated) gave:

| File | Reachable share | Result |
|---|---|---|
| Holdout (Workshop map) | 0.24 | 40/40 valid, 4–10 enemies |
| farm (Workshop map) | 0.43 | 18/40: too small for a VIP, bomb targets or a carry-back hostage; elimination sometimes placed 0 enemies |
| Warehouse Resistance (Workshop op's map) | 1.00 | 40/40 valid, but the op's own 7 characters stayed in |
| Chicken Slaughter (Workshop op's map) | 0.94 | 40/40 valid, but its 25 animals and 3 triggers stayed in |
| Claustrophobia (Workshop op's map) | 0.95 | 0/40: duplicate object ids in the source, and triggers that reference a missing `player` |

**Decisions (2026-12-07):**
- **Workshop maps join the map rotation** (the map list and Random) when the player has the Steam version, since only that version syncs Workshop items into `GAME\Workshop`. The standalone build from itch.io (https://wilkingames.itch.io/deadswitch-combat, Windows and Linux) has no Workshop, so it gets the stock maps only. When `GAME\Workshop` is missing or empty, the tool shows no Workshop maps and no error.
- **Anyone can make new maps:** a map saved from the editor or published to the Workshop works with the generator, with no work from us per map.

What it needs:
- **Read:** `GAME\Workshop` in `app/main/game.ts` and `scripts/scan-game.mjs` only (CLAUDE.md), plus an "Open map file…" button / `--map-file` for any other file.
- **Normalise:** accept `type:"map"` and the `data.map` of an op. Drop its characters, animals, triggers and `gameModeId`, and re-id duplicates.
- **Drop `author` and `publishedFileID`.** `generateOperation` clones the map as is, so they would reach the op (OPEN_QUESTIONS.md 23).
- **Fail cleanly** when nothing fits (elimination with 0 enemies is invalid today). Random keeps the `reachableShare` ≥ 0.5 gate, which today would leave **both** Workshop maps out of the rotation (farm 0.43, Holdout 0.24). Look at Holdout's preview first: 0.24 may just be the cautious movement guesses. They can still be picked by name.
- **Find itch.io installs:** done (2026-12-09). `findGameInstall` also looks in the itch app's folder and in `~/Applications`, `~/Games` and `~/Downloads` for a folder named like Deadswitch; the itch.io build's maps come from the online game (see the app section above).
- **Content:** never copy Workshop files into the repo, like `data/`. The op embeds the whole map, so it plays without the map subscribed. Credit the map's author when publishing it.

### M6: Trigger builder (done 2026-12-09, branch `feature/trigger-builder`; every probe passed in game 2026-12-09)
Feedback from an editor user (Discord, 2026-12-09): "give it the ability to build and create triggers". Their slot-machine map (9 triggers, vars, `{randomInt}` reels, chained checks; not copied into the repo) shows what people want to script, and also how easy it is to get wrong: its check triggers chain through an unknown event 3, so they probably never fire.

Goal: ambitious for mission makers, a low barrier for everyone else. Three levels, all in the Advanced tab, all hand edits through pure `src/triggers/*` functions, validated after each one (undo as today):
1. **Recipes** (low barrier): pick one, the defaults are filled in, it places itself on a reachable floor (or where the user clicks on the preview). Message zone, ambush zone, timed wave, interact switch, kill counter, shoot-to-trigger, random event.
2. **Scripted missions** (mission makers): convert the op to `mission` and chain objective steps (kill N, reach a zone, use or destroy an object, evac) with win and loss conditions.
3. **Free-form editor** (power users): every trigger's event, conditions and actions, edited through a typed catalogue of the known enums (`src/triggers/catalog.ts`), plus a JSON view and paste-in that rejects what breaks the rules.

**Decisions (2026-12-09):**
- ✅ enums are offered freely; 🟡 ones carry an "unverified" mark and a warning; ❓ ones are never emitted (the validator rejects them).
- `mission` mode is allowed again, but only when the user asks for it: they pick **Mission** (the op is generated as an elimination, then converted), or they convert an op in the Triggers section. Random stays on the four built-in modes.
- One feature per commit, in one PR. Each recipe gets a probe op in `scripts/probe-triggers.ts` for a playtest.

**Built:** `src/triggers/catalog.ts` (every enum, with confidence and typed fields), `check.ts` (enum and link checks for the validator, 🟡 as warnings), `view.ts` (plain words), `recipes.ts` and `steps.ts` (recipes and the objective chain), `mission.ts`, `edit.ts` (remove, move a step, free-form trigger and action edits), `fields.ts`, `paste.ts` (JSON view, edit, paste-in). The app's Triggers section is `app/renderer/triggers.ts`.

**Playtested (2026-12-09):** every probe in `scripts/probe-triggers.ts` passed: the seven recipes, the scripted mission chain with its wins and losses, the free-form editor, object links, and the tick, game started, screen flash and fade in enums (now ✅). Two findings changed the design: action 41 skips the run trigger's conditions (missions gate steps with tick checks instead), and `{teams.1.length}` reads `undefined` once the team is empty (test `{teams.1.length || 0}`). Zone and interact links do check their trigger's conditions (probe_trigger_interact_conditions).

**Object links (2026-12-09):** a trigger's card links map objects to it (`interactTriggerId`, `playerCollideTriggerId`, `killedTriggerId`, `tickTriggerId` 🟡), or places a new button, explosive barrel or walk-in zone already linked (`src/triggers/links.ts`). Probe: `probe_trigger_links`.

### M4: Stitched maps
- Chunk catalog (art strip, edge heights, contents), assembled within the same map family.
- Mirroring, clipping shapes at strip edges, re-generating IDs.
- PvP anchors (`flags`, `bombs`) regenerated so they still validate.

### M5: Procedural maps
- Study and diff the editor's "Generate Map" output.
- Visible textured geometry built from blocks, plus props, lights and backgrounds per theme.
- Movement constraints from measured values.

## Verification

**Automated:** `npm run typecheck && npm test`. The tests check these invariants:
- Object IDs and trigger IDs are unique.
- Every cross-reference resolves: `interactTriggerId`, `playerCollideTriggerId`, `killedTriggerId`, action 41/46 IDs, `targetId` and action 22/23/24 object IDs, objective IDs from 15/27 to 15/28, and every var read with `{vars.X}` is set somewhere.
- `player.position` deep-equals `map.teamSpawns[0]`.
- Every placed actor and pickup sits on an extracted floor segment, within tolerance, and inside `bounds`.
- Every `weaponId` and inventory `id` is in the catalog snapshot.
- Every mission template has at least one win path and the expected loss paths.
- The required map top-level keys are present, with `flags` and `bombs` at their fixed array lengths.
- Golden test: stock format-B ops parse through our types without loss.

**Smoke:** `node scripts/smoke.mjs` generates 50 seeds × every mission × several maps with zero validation errors.

**Manual, per milestone:**
1. Load the output in the in-game editor and check that it opens.
2. Play it:
   - the objective text and waypoint appear
   - enemies engage
   - pickups are reachable
   - the win fires
   - each loss path fires: kill the hostage, let the timer run out, and so on.
