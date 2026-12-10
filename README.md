# Deadswitch Combat Operation Generator

A random co-op **Operation** generator for [Deadswitch Combat](https://store.steampowered.com/app/3408170/), in the spirit of Door Kickers' random ops. You pick a map, a difficulty, an enemy faction and your role. It writes an operation `.json` that you open with the in-game editor. Random and stitched maps are planned for later.

**Status:** M3 (desktop app) done. It generates four mission types on the stock maps, from a desktop app or the command line:
- "kill every enemy" (`op_elimination`)
- hostage rescue (`op_hostage`)
- VIP assassination (`op_assassination`)
- sabotage: plant and defend bombs (`op_bomb`)

Every op comes with enemies, allies, a starting loadout, weapons and ammo to find, and a match timer.

## Setup

Needs Node.js 20+ and the game installed.

```sh
npm install
npm run scan     # reads the game folder (read-only) and snapshots its maps into data/
```

If the game isn't at `D:\Program Files (x86)\Steam\steamapps\common\Deadswitch Combat`, set `DSC_GAME_DIR` first. The snapshot in `data/` is gitignored, because the maps are the developer's content.

## Desktop app

```sh
npm run dev        # run it from source (hot reload)
npm run dist:win   # build the Windows installer into release/
```

An Electron app with every option below as a form. It finds Deadswitch Combat in your Steam libraries or an itch.io copy (or use **Game folder…** to point at it) and reads the maps from there, read-only, so it needs no `npm run scan` and ships none of the game's files. The itch.io build has no game files on disk (its window opens the online game), so for it the app reads the maps from that online game, at the version it plays; that needs an internet connection, as the game itself does. The form hides options the chosen mission doesn't use, and the seed sits above the preview. **Generate** shows the map preview and the briefing; **Save operation…** writes the `.json` for the editor's Load File (it won't save into the game folder); **New operation** rolls a new seed. **Copy CLI command** gives the matching `npm run gen` command: the same seed and options make the same op in both.

The **Advanced** tab (next to Basic) lists what the op rolled: your loadout, the VIP, every enemy at the start, each ambush and reinforcement wave, and your allies. You can change any unit's type (a soldier role, a juggernaut, a zombie, a chicken…), a soldier's or ally's faction look, weapons, grenade, skill, health × and hold position, or duplicate and remove units. The preview and briefing update as you edit, and **Undo** and **Revert edits** go back. Hand edits belong to that op only: **Save operation…** writes them (as `…_edited.json`), and Generate asks before discarding them.

The Advanced tab's **Triggers** section scripts the op, at three levels:
- **Recipes**: pick one, fill in a field or two, **Add**. It goes where you click on the preview (snapped to a floor a player can reach), or wherever it fits on the route. Message zone, ambush zone, timed waves, a switch that opens a door or kills the lights, a kill counter, shoot-to-trigger, a random event.
- **Scripted missions**: **Make it a scripted mission** switches the op to the editor's Mission mode, where only triggers win or lose. Chain objectives (kill N, reach a zone, use or destroy an object, hold out), reorder them, and add ways to lose (an ally dies, a time limit). Or pick **Mission** in the Basic tab to start from one: the options it doesn't use hide. Random never picks it.
- **Free-form**: every trigger's event, conditions and actions, picked from the known trigger enums with typed fields; **New trigger** starts one from scratch. Link map objects to a trigger (used, touched, destroyed), or place a new button, explosive barrel or walk-in zone for it: press the button or blow up the barrel and the trigger runs. Each trigger's JSON can be copied or edited, and **Paste triggers** takes triggers from another op or map.

Every change is checked before it goes in: links must resolve and every variable read must be set. Enums nobody has proven in game are marked 🟡 *unverified* and listed as warnings. Unknown (❓) ones are refused, with the reason.

## Generate an operation from the command line

```sh
npm run gen                                   # random map, difficulty 3
npm run gen -- --map map_warehouse --difficulty 2 --faction militia --role assault --allies 3
npm run gen -- --count 5                      # five ops, consecutive seeds
npm run gen -- --help
```

| Option | Values | Default |
|---|---|---|
| `--mission` | `elimination` (kill everyone), `hostage` (carry the hostages back to your start), `assassination` (kill the VIP), `sabotage` (plant and defend bombs), `random` | `random` |
| `--hostages` | 1–4 hostages for `hostage` missions | 1, or 2 on difficulty 4–5 |
| `--time` | `day` (the map's own light), `dusk` (warm tint), `blackout` (near pitch black: use night vision), `random`. Maps that are already night (Downturn, Warehouse, Factory, Airport…) stay night | `day` |
| `--weather` | `map` (keep the map's), `clear`, `rain`, `snow`, `desert`, `forest`, `random` | `map` |
| `--bombs` | bomb targets for `sabotage` missions | 2, or 3 on difficulty 4–5 |
| `--defend-time` | seconds a planted bomb must be defended, or `auto` | `auto`: 20–40 s by difficulty (10, the editor default, with reinforcements off) |
| `--reinforcements` | `grab` (enemy wave when you pick a hostage up, plant a bomb, or first hit the VIP), `zone` (wave when you reach it), `off` | `grab` |
| `--ambushes` | `auto` or 0–5 hidden trigger zones; walking into one spawns a squad nearby, out of sight. Not in elimination: spawned enemies don't add to its count of enemies left, so they'd only end it sooner | `auto`: 1–3 by difficulty in hostage and sabotage missions, none in assassination |
| `--map` | `random`, or a map id such as `map_warehouse`, `map_battleship`, `map_siege` | `random` |
| `--enemy-health`, `--ally-health` | hit-point multiplier, any number above 0 (e.g. `0.01`, `0.5` = half, `2` = double, `10`) | 1 |
| `--difficulty` | 1–5 (enemy count, skill, juggernauts, boss, turrets, drones, ammo) | 3 |
| `--faction` | `militia`, `spetsnaz`, `opfor`, `zombies`, `chickens`, `random` (picks one of the three human factions). Zombies and chickens come in hordes (1.5× as many), with no turrets or drones. Zombies: sprinters, spitters, fat and armored zombies, exploders, zombie juggernauts and a boss. Chickens: flamethrower roosters as the heavies. In assassination the VIP is Patient Zero or the Rooster King | `random` |
| `--role` | `assault`, `cqb`, `marksman`, `support`, `demolitions`, `scavenger`, `random` | `random` |
| `--allies` | 0–6 friendly AI squadmates | 2 |
| `--side` | `left`, `right`, `random` (which end you start at) | `random` |
| `--time-limit` | `auto` (about 40 s per enemy + 3 min, 8–30 min) or minutes 1–60 | `auto` |
| `--seed`, `--count` | reproduce an op / make several | random, 1 |

The output goes to `out/`:
- `Operation_<Name>_<seed>.json`: load it in-game with **Editor → Load File**, then play or publish.
- `.png` / `.svg` preview of where everything was placed:
  - green and red lines: floors the player can and can't reach
  - red dots: enemies
  - magenta: juggernauts and the boss
  - orange: turrets and drones
  - white: hostages; dashed red rings: where triggered enemies (reinforcements, ambushers) spawn
  - dashed orange boxes: trigger zones (ambushes)
  - blue: allies
  - yellow: weapons
  - lime: ammo

## Development

```sh
npm run typecheck && npm test   # the gate
npm run smoke                   # 50 seeds x every playable map
npx tsx scripts/preview-maps.ts # floor/reachability previews of every stock map -> out/maps/
```

| Doc | Contents |
|---|---|
| [docs/FORMAT.md](docs/FORMAT.md) | Reverse-engineered operation, map and trigger JSON format |
| [docs/IDEAS.md](docs/IDEAS.md) | Mission types, modifiers, loadouts and pickups, map generation ideas |
| [docs/PLAN.md](docs/PLAN.md) | Architecture, milestones and verification |
| [docs/OPEN_QUESTIONS.md](docs/OPEN_QUESTIONS.md) | In-editor probes and decisions still pending |
