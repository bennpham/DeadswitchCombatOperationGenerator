# Ideas: Random Operation Generator

This is a brainstorm of what the generator could produce, modelled on Door Kickers' random ops: pick a map, a mission type, a faction, a difficulty and a few modifiers, then click Generate. Each idea is labelled with the game feature it relies on. See [FORMAT.md](FORMAT.md) for those features.

## 1. Generator inputs

| Input | Options |
|---|---|
| Map | Any stock map, "random", **stitched** (M4) or **procedural** (M5) |
| Mission type | See §2. "Random" picks one weighted by map suitability |
| Enemy faction | rus, usmc, gign, gsg9, opfor, militia, zombies, infestors, or a mix |
| Difficulty | Sets enemy count, `botSkill`, enemy kit tier and pickup scarcity. Separately, the generated op scales with the in-game difficulty via `{game.difficulty}` expressions |
| Squad size hint | Used for defaults, such as hostage count. `{game.players.length}` also adjusts things at runtime |
| Loadout mode | Random role, a chosen role, a fully custom loadout, or "scavenger" (start with only a pistol, find everything else) |
| Modifiers | See §3 |
| Seed | Reproducible output, shown in the op description |

## 2. Mission types

Each mission type is a template module that emits **objects + triggers + objective text**.

| Mission | Win | Loss | Built from |
|---|---|---|---|
| **Elimination** | Kill all enemies | All players dead | Kill-counter pattern, `maxProgress:{teams.1.length}`. Could also simply use `gameModeID:"op_elimination"` |
| **Hostage Rescue** | Escort every hostage to the evac zone | Any hostage killed | Team-0 bots with `bHoldPosition` and `bIgnoreEnemies`, a sensor evac zone, `24/50 id:hostage_N` → loss |
| **VIP Assassination** | Kill the VIP | VIP escapes on a timer (optional) | Named team-1 character with `health` buffed and escorts. Optional `24/124` move-to-exit, and `24/123` destination reached → loss |
| **VIP Escort / Protect** | The VIP reaches evac | VIP killed | Team-0 named character, `24/50` → loss, collide with the evac zone → win |
| **Sabotage / Demolition** | Plant charges on N targets | Timer runs out (optional) | Interactable obstacles (`uses:1`, `interactTime`), objective progress |
| **Bomb Defusal** | Defuse N bombs before the timer ends | Timer expires, then an explosion | Interactables, plus a delayed `21 type:"explosion"` and `9 result:3` |
| **Intel Grab + Exfil** | Grab the intel, then reach the exfil zone | All players dead | An interact trigger reveals the evac zone (`23 bDisabled:false`) and adds objective 2 |
| **Data Download / Hold** | Defend a terminal for N seconds | Terminal destroyed | Interactable starts a timer var, waves spawn, a `bRepairable` terminal with `24/77` |
| **Defend / Hold Out** | Survive N waves | All players dead | Batches of action `21` or `spawner` toggles, chained delays |
| **Zombie / Infestor Survival** | Survive or kill a quota | All players dead | `zombieType` and `spawner` with `objectType:"infestor"`, same as `op_power_outage` and `op_infestor_training` |
| **Raid (multi-stage)** | Complete 2–3 chained objectives | Depends on the stages | Composed of the templates above: objective 1 complete → add objective 2, and so on |
| **Recon / Stealth** | Reach N waypoints without raising the alarm | Alarm raised (optional), or reinforcements arrive instead of a loss | Collide triggers on sensor zones. "Alarm" is a var set by `24/48` on any enemy, which triggers reinforcements |

**Decided against (2026-12-07):** the scripted rows (escort, intel, data download, defend, survival, raid, recon) would need `gameModeID:"mission"`, where every win and loss is a trigger (FORMAT.md §1.1). That's too many variables, so the generator only makes Elimination, Hostage Rescue, VIP Assassination and Sabotage on the built-in modes. Players hand-build scripted missions in the editor. The table is kept for reference.

## 3. Modifiers

- **Night:** dark `ambientColor` plus `bAllowNightVision`. Enemies with lights?
- **Weather:** action `38` rain or snow, and the map's `weather`/`ambience`.
- **Fog of war:** `bFOW`. **No minimap:** `bHideMinimap`.
- **Hardcore:** `bDisableRespawns`, `bSelfDamage`, and no dropped weapons (`bDisableDroppedWeapons`).
- **Time limit:** a delayed loss trigger with a countdown message.
- **Reinforcements:** when the alarm var flips, spawn a wave at the map edge, or fly in a heli with `24/124`.
- **Armoured enemies:** `bJuggernaut`, a mix of `*_heavy` presets, and `damageModifiers`.
- **Snipers:** a few `bHoldPosition` + `bRequireLOS` marksmen on high platforms.
- **Booby traps:** enemy `claymore` or `betty` equipment objects near objectives (verify first).
- **Enemy vehicles:** a mounted M2 at a chokepoint, an enemy heli (`cobra`, `bBot`, `team:1`), or a tank on open maps.
- **Support drop:** a `support` crate with `airstrike` or `ugv` as a mid-mission reward.
- **Scavenger:** the player starts with only a pistol and melee; weapon crates and loose weapons are spread around.
- **Chickens:** because `op_chicken_slaughter` exists.

## 4. Starting guns and guns around the map

### Player loadout roles

The tables are curated, because there is no stats file. The user can tune them.

| Role | Primary pool | Secondary | Grenade | Equipment |
|---|---|---|---|---|
| Assault | m16a4, m4a1, ak47, acr, scarh, aug, famas, g36c, tar21 | pistol | frag / flashbang | stim |
| CQB | mp5, mp7, p90, ump45, vector, mpx_ch, m1014, spas12 | pistol / machine pistol | flashbang | stim |
| Marksman | m40a5, spr208, dsr1, l115a3, g3sg1, rsass, hk417, recon308 | smg / pistol | smoke | stim |
| Support | m249, m240, rpk, pecheneg, m60e4 | pistol | frag | ammo_box |
| Breacher | aa12, saiga12, m1014, spas12, dp12 | pistol / shorty | flashbang / semtex | c4? / blowtorch |
| Demolitions | rifle or smg | rpg / smaw / m320 / mgl | semtex | c4 |

- **Attachments:** each slot has an allow-list with weights, for example a higher chance of an optic on rifles and a suppressor on SMGs for stealth missions. Which IDs fit which weapon is ❓; start by copying combinations seen in stock files.
- **Melee:** knife, machete, hatchet or crowbar. Silly loadouts are optional.
- **Locks:** the user can fix any slot and randomise the rest.

### Pickups in the world

- **Weapon crates** (`crateType:"weapon"`) at points of interest: rooms, rooftops, dead ends. The contents depend on mission type; for example a launcher crate when enemy vehicles exist.
- **Loose weapons** (`type:"weapon"`) as "found" guns in rooms or next to enemy positions (story flavour).
- **Ammo:** an `ammo_pack` every N pixels of path, an ammo crate near the defend point, and loot boxes (`obstacle` + `items`).
- **Rare power pickups:** a `support` crate, an exotic weapon (railgun, minigun, annihilator) on Insane only.
- **Mounted weapons:** M2s at chokepoints for either side.
- **Scarcity rules:** difficulty sets the pickup budget, and the generator spends it across zones.

### Enemy kits

- The faction pools the weapons. For example, rus gets ak47, ak74u, rpk, dragunov and rpg; usmc gets m16a4, m4a1, m249, m40a5 and smaw.
- Roles within a squad: rifleman, heavy (lmg/shotgun), sniper (on high ground, `bHoldPosition`), rocketier, and commander (the VIP).
- Higher difficulty means better attachments, more heavies and higher `botSkill`.

## 5. Placement ideas

- Extract **floor segments** from the shapes: the top edges of unrotated non-sensor shapes, plus `bPlatform` tops. Classify each as indoor (inside a layer-7 `wall`) or outdoor, and record its height level.
- The **player spawn** is at one end, or at a parachute drop or heli insertion for flavour.
- The **objective location** is far from the spawn, preferably indoors for intel and hostages.
- **Enemy distribution:**
  - guards cluster near the objective
  - patrols use 2–3 point routes along the same floor segment
  - a few roamers have `bExplore`
  - snipers sit on the highest outdoor platforms
- **Spacing:** keep a minimum distance from the player spawn, so nobody is spawn-killed.
- **Doors** are good choke points for traps and mounted guns.

## 6. Random maps

### Stitching (M4)

- Cut stock maps into chunks along their art strips: warehouse 2×3000, airport 3×3333, battleship 5×3500.
- For each chunk, record its left and right edge floor heights and copy all objects whose centre falls inside the strip.
- Build new maps by joining chunks from the **same map family**, so the art matches, in a new order or mirrored (`scale:-1`).
  - "Mirrored warehouse" and "riverside reversed" are cheap variants.
- The engine's own `MergeMaps` proves the concept.
- Watch out for:
  - long shapes that cross strip edges (clip or split them)
  - edge floor heights that must line up
  - re-generating every ID

### Procedural (M5)

- Visible textured shapes, like the Workshop "farm" map:
  - `ground/street` or `ground/dirt` for terrain
  - `textures/bricks` for building shells
  - `ground/platform` for floors
- Building blocks:
  - single-storey room
  - multi-storey building (floor stack + ladders)
  - bunker
  - rooftop
  - open field with sandbags
  - bridge over water
- Layout:
  - a 1-D sequence along x, since a side-scroller is mostly linear
  - plus vertical stacks
  - plus optional basements (`wall` indoor zone below ground)
- Decorate with obstacles (boxes, barrels, sandbags), lights inside buildings and `atlas_objects` decorations.
- Choose a sky and background `layers` per theme: city, desert, snow, forest, night.
- **Playability constraints** come from measured movement values (jump height, gap width, ladder overshoot); see OPEN_QUESTIONS.
- First, study the editor's built-in "Generate Map" output.

## 7. Nice-to-haves

- **Campaign mode:** generate 3–5 linked ops with an escalating difficulty and a shared narrative (faction, codename).
- **Briefing text:** fill the description from templates, for example "Operation {codename}: {faction} forces have seized {location}…".
- **Intro:** an `8` start trigger with a `25/3` HQ message and an optional short cinematic.
- **"Re-roll this part" in the UI:** keep the map and re-roll enemies, or keep everything and re-roll the loadout.
- **Export history:** the seed and parameters stored in the op's `description`, so any op can be reproduced.
