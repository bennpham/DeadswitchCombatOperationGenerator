# Deadswitch Combat: Operation and Map JSON Format

This is a reverse-engineered reference, built from game version `0.1.21-beta.3` (`package.json` in the game folder). It was not written by the developer.

**Sources:**
- `GAME = D:\Program Files (x86)\Steam\steamapps\common\Deadswitch Combat`
- `GAME\assets\json\maps\*.json`: 18 stock maps
- `GAME\assets\json\operations\*.json`: 75 stock operations
- `GAME\Workshop\*.json`: 3 user operations and 2 user maps
- `D:\Users\benng\Downloads\Deadswitch Combat\Warehouse.json`: an editor export by the user (`mission` mode, 8 allies, no triggers)
- `D:\Users\benng\Downloads\Deadswitch Combat\Battleship_test.json`: an editor export by the user (`op_elimination`, custom loadout, one of each enemy preset, turret, drones, infestor, 3 allies, a hostage, an empty tank; game version `0.1.21-beta.3`)
- `GAME\bundle.bin`: the compiled NW.js snapshot. It is not readable as source, so it was only scanned for strings.

**Confidence markers:** ✅ seen and consistent across files · 🟡 inferred from usage · ❓ guess, verify in the editor (see [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md)).

---

## 1. The three operation formats

| Format | Files | Status |
|---|---|---|
| **B: Modern editor envelope** | `op_tutorial`, `op_power_outage`, `op_demon_slayer`, `op_chicken_slaughter`, `op_infestor_training`, all Workshop ops, and the user's `Warehouse.json` | **This is what we generate.** It embeds the full map and supports triggers. |
| A: Legacy "Deadswitch 3" | The other ~64 `op_*.json` files, such as `op_riverside_duo` and `op_custom_campaign_00` | Do not generate it. It uses a different coordinate space, has no scripting, and contains obsolete weapon IDs. The game converts it internally, but the editor rejects it. It is still useful for scenario ideas. |
| C: Stub | `op_test.json` | `{player.loadout, mapID}`. It is not registered in `operations.json`. Ignore it. |

### 1.1 Format B envelope ✅

```json
{
  "gameVersion": "0.1.21-beta.2",
  "date": "2026-11-26T06:00:44.145Z",
  "type": "operation",
  "data": {
    "id": "e8d8468d",
    "name": "Warehouse",
    "description": "Player658's custom map",
    "gameModeID": "mission",
    "musicId": "music_game_operation",
    "settings": { "bDisableRespawns": true, "bAllowNightVision": true },
    "player": { "position": {...}, "loadout": {...} },
    "map": { ...full map object + "triggers": [...] ... }
  }
}
```

- The editor writes `gameVersion` and `date`. Workshop files leave them out, so `{"type":"operation","data":{...}}` also loads.
- A map-only save uses `{"type":"map","data":{<map>}}`.
- **Casing quirk:** the field is `data.gameModeID` (capital **ID**) but `data.map.gameModeId` (lowercase **Id**). Set both to the same value.
- `id`: the editor uses 8 hex characters, such as `e8d8468d`. Stock ops use `op_*`.
- `name` and `description`: either a literal string or a `STR_*` localization key.

**Fields of `data`:**

| Field | Type | Values seen |
|---|---|---|
| `gameModeID` | string | `mission` (scripted: win and loss come **only** from triggers), `op_elimination` (built-in "kill every enemy" mode that needs **no triggers** ✅, played to a win), or `op_hostage` (built-in hostage rescue, also **no triggers** ✅; see below). `op_assassination` (built-in VIP kill, **no triggers** ✅). `op_bomb` (the editor's "Operation: Sabotage", built-in plant-and-defend, **no triggers** ✅). |

**`op_bomb`** ✅ (editor: "Operation: Sabotage — Destroy the targets"; user playtest, `2_bombs_Downturn.json`): set both game-mode fields to `op_bomb` and place one or more enemy bomb targets:
```json
{"type":"crate","crateType":"bomb","team":1,"interactTeam":0,"detonationTime":10,"bRespawn":false}
```
The player plants a bomb at a target, then defends it (a "DEFEND" marker with a countdown ring) for `detonationTime` seconds until it goes off. The HUD counts "N bombs remaining", and **every** target must blow to win. There is no bomb-count field; the mode counts the crates. The editor wrote `"triggers": []`. Targets sit on the floor like any crate (28 px). The export's were dropped mid-air and fell, but the generator places them on the floor. ✅ Spawn triggers work in this mode: generated Shadow Anvil (plant-triggered reinforcements through the crate's `interactTriggerId`, plus 2 ambush zones) loaded and played perfectly (2026-12-06).

**`op_assassination`** ✅ (user playtest, `thunder_tempest_assasin.json`): set both game-mode fields to `op_assassination` and place an enemy with `bVIP:true` (§5.2). Killing the VIP ends the mission. The editor wrote `"triggers": []`. Spawn triggers work here (Test G: Desert Spear with 2 ambushes). The VIP may come to you. The generator calls in a wave the first time the VIP is damaged (event `24/48` on his id) ✅: the message showed and the wave came (Hollow Spear 9101, 2026-12-06).

**`op_hostage`** ✅ (user playtest, `Operation_thunder_tempest_rescue.json`): change both game-mode fields to `op_hostage` and place one or more `bHostage` characters (§5.2). There is no rescue-zone object: the player interacts with the hostage to **pick them up**, carries them **back to the player start point**, and the mission is accomplished. The editor also wrote `"triggers": []`. Not yet known: whether every enemy must also die (apparently not), what happens if a hostage dies, and whether several hostages all have to be brought back.

**`mission`** (editor: "Mission — Complete the objectives to win", `STR_MODE_MISSION`) ✅: the mode has **no goal of its own**. The match ends only when a trigger runs action `9` (§4.2): `result:1` wins, `result:3` loses. Objectives are added with `15/27` and completed with `15/28`, and they show in the HUD. A mission is therefore defined entirely by its triggers, so it can be any kind of mission. Only 4 stock ops use it, all format B and all hand-scripted:
- `op_tutorial`: a chain of 4 objectives (use the weapon crate, kill 13, reach the heli, fly it to the evac zone). Win: the heli collides with the evac zone (`24/58`). Loss: the heli is destroyed (`24/50`).
- `op_power_outage`: repair the target (interact, then `24/77`) → var `power` → doors open → a zombie wave from `21` spawns → kill 6 (kill counter) → evac zone, with `numEvacsRemaining` set to the player count → win when it reaches 0.
- `op_demon_slayer`: `bDisableSpawn` with a heli intro (events 7 and `24/123`, then `15/30` + `44`). The HQ interactable plays a cinematic briefing. Shooting the barrel starts a boss whose event-5 tick spawns minions. When team 1 is empty, the player reports to HQ, and a cinematic step's `triggerId` runs the manual `trigger_win`.
- `op_infestor_training`: elevator → use the radio → kill `{game.difficulty * 50}` infestors (the quota scales with difficulty) → win. Losses: an ally dies (`24/50 team:0` with the condition `{objects.{event.id}.type} == 4`), or the player enters a fail zone.

The DS3 campaign does **not** use this mode (§8.1). **The generator never emits `mission`** (decision 2026-12-07, PLAN.md M2): it is too open-ended to generate well, so players who want a scripted mission make it by hand in the editor. Still unknown ❓: what happens in a `mission` with no ending trigger when the time limit runs out, or when every player dies with respawns off (see OPEN_QUESTIONS.md).
| `musicId` | string | `music_game_operation`, `music_game_battlezone`, `music_game_battlezone_2`, `music_game_3`, `music_game_campaign`, `music_game_round`, `music_game_start_2`, `music_game_survival_boss` |
| `packId` | string? | `pack1`, `pack2`, `campaign`, `premium` (stock only) |
| `settings` | object | See §1.2 |
| `player` | object | See §5 |
| `map` | object | See §2 |

### 1.2 `settings` ✅

Every key is optional.

| Key | Type | Notes |
|---|---|---|
| `bDisableRespawns` | bool | Typical for co-op ops |
| `bAllowNightVision` | bool | Pair with a dark `ambientColor`. In a blackout (0x141414) the player needs it (Test E, 2026-12-06) |
| `filterType` | string | Legacy ops use `"night"` (28 ops) and `"chaos"` under `gameData.settings`. In a modern op's `settings`, `"night"` changed nothing (Test H, 2026-12-06) |
| `preGameTimer` | int (s) | 0 or 3 seen |
| `bHideMinimap` | bool | |
| `bDisableDroppedWeapons` | bool | Dead enemies drop nothing |
| `bSelfDamage` | bool | |
| `bDisableSpawn` | bool | Players are not auto-spawned. Use action `15/30` and then action `44` (see `op_demon_slayer`) |
| `bFOW` | bool | Fog of war |
| `timeLimit` | int (minutes) | Match length ✅. Without it ops run 5 minutes. `timeLimit: 15` gave a 15:00 timer in game (user playtest, `Operation_Thunder_Tempest_15min.json`). Whether 0 means "no limit" is untested |
| `bDisableMapKey`, `bFriendlyFire` | bool | Found in the bundle only 🟡 |

---

## 2. Map object

The same structure appears in three places:
- as a bare object in `assets/json/maps/map_*.json`
- as `data` in a `type:"map"` envelope
- as `data.map` inside an operation

### 2.1 Top-level keys ✅

| Key | Type | Notes |
|---|---|---|
| `id` | string | `map_warehouse` in stock files. Stock ops keep the base map's ID, but **editor exports overwrite it with the op's own ID** (`data.map.id == data.id`, e.g. `527da6b5`) ✅. Either works; the generator should copy the editor and use the op ID |
| `name`, `desc` | string | |
| `bounds` | `{width,height}` | For example `6000×3500`. **The origin is the map centre**, so x runs from −w/2 to +w/2 |
| `layers` | string[] | Background parallax images from `assets/images/game/bg/`, back to front. `[]` is allowed |
| `ambience` | string | `amb_city`, `amb_combat`, `amb_forest`, `amb_generic`, `amb_jungle`, `amb_rain`, `amb_wind` |
| `weather` | string | `""`, `forest`, `snow`, `rain`, `desert`. Every stock map sets one (e.g. downturn and warehouse `rain`, factory and outpost `snow`). The generator's `--weather` overrides it with a matching `ambience` ✅ (rain showed on sunny Estate, Red Hammer 8101) |
| `ambientColor` | int RGB | Tints the scene; **it does not turn a day map into night.** 0x666666 on Estate still looked like day, and so did adding the stock night sky + moon to `layers` and `settings.filterType:"night"` (Red Hammer 8101, Test H). The stock night maps are night by their art. 0x141414 is properly dark, night vision needed (Test E) ✅. Unset on every stock map (normal light). Stock ops use `14540253` (0xDDDDDD, chicken_slaughter), `15118958` (0xE6B26E, warm, infestor_training), `6710886` (0x666666, dim, demon_slayer and tutorial) and `1315860` (0x141414, near black, power_outage). The generator's `--time` uses these as dusk/night/blackout 🟡 (awaiting a playtest) |
| `minimapScaleRatio` | number | 0.05 is typical; 0.03 on 20000-wide maps |
| `tacticalCrate` | `{x,y}` | |
| `teamSpawns` | `[{x,y,width,height}]×2` | Index 0 is team 0, the players. **In ops, `teamSpawns[0]` must equal `player.position`** |
| `spawns` | array | Always `[]` |
| `flags` | object | `domination[3]`, `capture_the_flag[2]`, `headquarters[3]`, `frontline[5]`, each a list of `{x,y}`. These are PvP anchors; always emit them |
| `bombs` | object | `destruction[4]` as `{x,y,team}` (2 per team) and `demolition[3]` as `{x,y}`. Always emit them |
| `objects` | array | See §3 |
| `triggers` | array | Ops only. See §4 |
| `gameModeId` | string | Ops only. The same value as `data.gameModeID` |
| `parachuteZone` | `{x,y,width,height}` | Workshop only |
| `author`, `publishedFileID` | string | Workshop only: the uploader and the item's own Workshop id. Workshop **ops** carry them in `data.map` too. An op built on someone else's map must drop them, or it would claim their item 🟡 (§7.1) |

### 2.2 Coordinates ✅

- Units are **pixels**. The art is drawn at 1:1.
- The origin is the **map centre**. **y points down**, so floors have a larger y and the sky is negative y.
- Every `position` is the **centre** of its object. This is Phaser's default.
- `angle` is in **radians**, clockwise because y points down. `scale:-1` mirrors horizontally.
- Values are free floats with noise such as `473.00000000000006`. There is no grid.

### 2.3 Layers 🟡

| Layer | Contents |
|---|---|
| 0 | Background art strips and decorations |
| 1 | Terrain `shape`s and doors |
| 2 | Ladders, windows, items, vehicles, characters, small obstacles |
| 5 | Lights, water, mid-ground effects |
| 6 | Foreground: sandbags and foliage drawn in front of players |
| 7 | `wall`, the indoor-zone marker |

### 2.4 How the stock maps are built ✅

The stock maps are **invisible collision rectangles laid over hand-painted art**:
- The art is a few large `decoration` strips cut into vertical slices: `warehouse/map_01` and `map_02`, 3000 wide each; airport has 3×3333; battleship 5×3500.
- The collision is about 1,100 `shape`s with `texture:"white"` and `bHidden:true`.

Workshop maps such as `Workshop\428843b8.json` ("farm") instead use **visible textured shapes**: `ground/street` with `padding:20`.

---

## 3. Object types (`map.objects[]`)

**Common fields:**
- `type`
- `id`: 4 characters of base 36, such as `"0rg4"`. It should be unique per file. Readable IDs such as `"heli"` and `"evac_zone"` are fine for objects that scripts refer to.
- `position{x,y}`, `angle`, `layer`, `scale`

Fields at their default value are often left out.

### 3.1 Geometry

**`shape`** ✅ terrain, walls, floors and ramps. It is a rotated rectangle.
```json
{"type":"shape","width":3140,"height":80,"texture":"white","padding":0,"id":"8sk5","position":{"x":6,"y":1115},
 "bHidden":true,"bPlatform":false,"scale":1,"angle":0,"layer":1,"bExcludeFromNodeGeneration":false,"bDisableMantle":true}
```

| Field | Meaning |
|---|---|
| `texture` | `white` (invisible collision), `ground/platform`, `ground/street`, `ground/street2`, `ground/dirt`, `textures/bricks`, `textures/bricks2`, `textures/rocks`, `textures/water`, `destroyed/garage` |
| `padding` | 0, 5 or 20. Edge size for drawing visible textures 🟡 |
| `bPlatform` | A one-way platform you can jump up through or drop down through. Usually a thin strip 10–32 tall ✅ |
| `bExcludeFromNodeGeneration` | Keeps the surface out of the bots' path graph ✅ |
| `bDisableMantle` | Players and bots cannot grab this ledge ✅ |
| `bDisableSpawnPoints` | No spawn points on this surface 🟡 |
| `bDisableCollisions` | The shape is visual only 🟡 |
| `bBlockProjectiles`, `bulletPenetrationFactor` | Bullet interaction 🟡 |
| `isSensor`, `isStatic` | Matter.js flags. A sensor detects overlap but does not collide |
| `chamferRadius` | Rounded corners |
| `material` | 0 (default), 3 (wood), 4 (metal), 5 (water). 2 is unknown ❓ |
| `health` + `damageModifiers{"2":0.01,...}` | Destructible terrain. Rare: only in outskirts |
| `bInteractable`, `interactTriggerId`, `gameModeIds`, `respawnConditions` | Battlezone "build fort" zones |

**Ramps and stairs** are simply rotated hidden shapes, at angles of roughly ±0.04 to ±0.47 rad.

**`ladder`** ✅. `position` is its centre, and it runs `height` tall. Stock ladders are hidden because they are painted into the art. `bBotOnly` ladders are hidden helpers that give bots a path. A ladder overshoots the platform top by about 35–40 px (map_test).
```json
{"type":"ladder","bHidden":true,"height":353,"id":"d08b","position":{"x":-1327,"y":824},"layer":2,"direction":1,"bBotOnly":false,"bPlayerOnly":false}
```

**`door`** ✅. `style` is one of: `warehouse`, `garage`, `industrial`, `industrial_2`, `wood`, `emergency`, or `airplane` (in the sprite sheet). Height is 115–200.
```json
{"type":"door","height":140,"style":"industrial_2","bRespawn":true,"id":"4tln","position":{"x":-2471,"y":719},"angle":0,"layer":1,"autoCloseTime":5}
```

**`window`** ✅ is breakable glass: `{"type":"window","width":4,"height":129,...,"layer":2}`.

**`wall`** 🟡 sits on layer 7 and is a plain rectangle. It marks **indoor zones** (indoor audio reverb) and is not solid collision.

**`water`** ✅ `{"type":"water","width":1439,"height":478,"layer":5,"bHidden":true,"damage":50}`. It is paired with a visible `shape` that has `texture:"textures/water"`, `isSensor`, `material:5` and `alpha:0.5`.

### 3.2 Decoration and lighting

**`decoration`** ✅
```json
{"type":"decoration","texture":"riverside/map_01","id":"0rg4","position":{"x":-1500,"y":0},"scale":1,"angle":0,"layer":0,"bDisplayOnMinimap":true}
```

Optional fields:
- `scrollFactorX` and `scrollFactorY`: per-decoration parallax
- `tween{yoyo,repeat,duration,scaleX,angle,ease}`: for example, trees that sway
- `emitter`, `animationKey` (`grass`, `campfire`, `water`)
- `bTile` with `width`
- `tint`, `alpha`, `blendMode`, `originY`

**Textures:**
- Per-map art: `<map>/map_0N` and props such as `riverside/tree_1`, `warehouse/boxes_1`, `downturn/dumpster`, `destroyed/house1`, `war/debris`.
- Atlases: `atlas_objects#<frame>` (212 frames in `assets/images/game/atlas_objects.json`).

**Lights** are obstacles: `{"type":"obstacle","frame":"light","layer":5,"color":16777164,"intensity":1,"radius":800}`. A `lightbulb` with `health:1` can be shot out.

### 3.3 Props, cover and vehicles

| type | Key field | Values |
|---|---|---|
| `obstacle` | `frame` | `sandbags`, `sandbags_2`, `sandbags_4`, `sandbags_5`, `box_small`, `box_small_2`, `box_large`, `barrel`, `barrel_oil`, `barrel_explosive`, `light`, `lightbulb`, `fortification_1`, `fortification_2`, `bastion_1`, `bastion_2`, `bastion_3`, `circle` (used as a sensor zone in ops) |
| `obstacle` options | | `bRespawn`, `health`, `bGodMode`, `items:[...]` (dropped when destroyed), `isSensor`, `bDisabled`, interact fields (§3.5) |
| `mounted_weapon` | `weaponId` | `m2`, `bgm71`, `sam` (with `supportId:"sentry_sam"`), `minigun` (with `supportId:"sentry"`, an enemy auto-turret ✅), `team`, `bBot`, `bUnlimitedAmmo`, `bRespawn` |
| `infestor` | `infestorType` | `infestor`, with `team:1`. A standalone infestor enemy, not a `spawner` ✅ |
| `car` (drones) | `vehicleType` | `ugv`, `rcxd`, with `bBot:true`, `team:1` and `enemyConfig{distance, bRequireLOS}` (engagement range in px) ✅ |
| `helicopter` | `vehicleType` | `mh6`, `cobra`, `kiowa`, `harrier`, `blackhawk`. The bundle also has `osprey`, `pavelow`, `reaper` and `dragonfire` |
| `car` | `vehicleType` | `growler`, `mrap`, `lav25`, `quad` |
| `tank` | `vehicleType` | `abrams`, `t90`. An editor-placed tank has **no `team` and no crew**: `{"type":"tank","vehicleType":"abrams","bRespawn":false}`. In play, a friendly bot climbed in and fought with it, so **AI bots take empty vehicles on their own** ✅ (user playtest of `Battleship_test.json`) |
| Vehicle options | | `bBot`, `team`, `bGodMode`, `bDisabled`, `bHideHealthBar`, `bUseSimplePathfinding`, `destination`, `seats`, `interactTriggerId`, `enemyConfig{bIgnoreEnemies}` |
| `animal` | `animalType` | `chicken` (the only animal in the game). Enemy chickens in stock `op_chicken_slaughter` (`op_elimination`): `team:1`, `botSkill:3`, `speedMultiplier:0.8`, `bDisableSprint`, `bRequireLOS`, `bCanInvestigate`. Its "Rooster" adds `size:1.5`, `health:"{game.difficulty * 750}"`, `name`, `nameFontSize:20`, `tint:11751472`, `speedMultiplier:0.5` and `inventory:[{"id":"flamethrower"}]` (chickens can hold weapons) ✅. They stand about 40 px above the floor (roosters about 49) |
| `spawner` | `objectType` | `infestor` and others, with `infestorType`, `team`, `numObjects`, `numTotalObjects`, `respawnTime` (s), `health`, `botSkill`, `bDisableSpawns` |

### 3.4 Pickups ("guns lying around") ✅

```json
{"type":"weapon","weaponId":"rpg","id":"81eu","position":{"x":-3017,"y":17},"angle":0,"layer":2,"destroyTime":0}
{"type":"equipment","weaponId":"ammo_box","id":"sh9q","position":{...},"layer":2}
{"type":"ammo_pack","amount":1,"id":"r7tl","position":{...},"layer":2,"destroyTimer":null}
{"type":"crate","crateType":"weapon","items":[{"type":"weapon","weaponId":"foxtrot","attachments":{"optic":"optic0021"}}],"id":"crate_weapon","interactTriggerId":"trigger_crate"}
{"type":"crate","crateType":"support","supportId":"ugv","uses":1}
{"type":"crate","crateType":"ammo"}
{"type":"obstacle","frame":"box_small","items":[{"type":"ammo_pack"}]}
{"type":"obstacle","frame":"box_small","items":[{"type":"weapon","weaponId":"stun"}]}
```

- `crateType` is one of `weapon`, `ammo` or `support`.
- `supportId` is one of `airstrike`, `ugv` or `sentry_sam`.
- Using `type:"equipment"` with `weaponId` set to `claymore`, `betty` or `trophy` and `team:1` should produce enemy traps 🟡. Legacy ops did this; it is not yet confirmed in format B.

### 3.5 Interactables and links to triggers ✅

Any obstacle or shape can become an interactable. These fields can be set from the start, or later through action `23`:
- `bInteractable`
- `interactText`
- `interactTime` (s)
- `uses`
- `interactTriggerId`
- `bRepairable`, `maxHealth`
- `indicator{text,fontSize,icon}`
- `bGodMode`
- `isSensor`

**Fields that link an object to a trigger:**
- `interactTriggerId`: fires when the object is used. On a `bHostage` character it fires when a player picks the hostage up (confirmed in game).
- `playerCollideTriggerId`: fires when a player touches it. Used for evac zones.
- `killedTriggerId`: fires when the object is destroyed.
- `tickTriggerId`: fires on every tick. Usually set at runtime through action 23.

Seen in game (probe_trigger_links, 2026-12-09):
- `interactTriggerId` on a placed `box_small` obstacle (`bInteractable`, `interactText`) runs the trigger when used ✅. **Allied bots use interactables too**: an ally pressed the button before the player got there.
- `uses: 1` did **not** stop the box being used again (its run-once trigger just didn't run). So a button for a run-once trigger is switched off by that trigger's first action, `23` with `data:{bInteractable:false}` (the app adds it). After one use the prompt is gone ✅.
- `killedTriggerId` on a placed `barrel_explosive` runs the trigger when the barrel is blown up ✅.
- `playerCollideTriggerId` on a walk-in sensor zone runs its run-once trigger once ✅.

---

## 4. Triggers (`map.triggers[]`, format B only)

```json
{"id":"trigger_zombie_killed","bDisabled":false,"numExecutions":1,
 "event":{"eventId":24,"type":50,"team":1},
 "conditions":[{"target":"{vars.power}","operator":"!=","value":1}],
 "actions":[{"delay":0,"gameEvent":{"eventId":45,"id":"kills","value":"{vars.kills + 1}"}}]}
```

- `numExecutions:1` means the trigger fires once. If it is missing or null, the trigger fires every time.
- `conditions` are ANDed together. Operators: `==`, `!=`, `<=`, `===`. Presumably `<`, `>` and `>=` also work ❓.
- **Conditions are checked when the trigger's own event fires it** (a kill, a tick, a var set: the stock patterns). **Action 41 skips them** (2026-12-09). A zone link (`playerCollideTriggerId`) does check them: a zone's trigger with a false condition stayed quiet (probe_trigger_freeform, 2026-12-09). So does an interact link (`interactTriggerId`): a button whose trigger had a false condition did nothing, while a control button with a true condition ran (probe_trigger_interact_conditions, 2026-12-09). The mission steps still gate buttons and zones with a var checked on a tick trigger, which works either way.
- `delay` is in **milliseconds**.
- `"event":{"eventId":null}` makes a **manual trigger**. It runs only when something references it: a link field (§3.5), action 41, or a cinematic step.
- Built-in global triggers can be referenced without defining them, for example `universal_create_fort`.
- The game tolerates dangling references, but the generator must not produce them.

The numbers are the game's `GameEvent` enum. Their names are not in the files; the names below come from matching usage across files.

### 4.1 Events (what fires the trigger)

| eventId | type | Extra keys | Meaning | Conf. |
|---|---|---|---|---|
| null | | | Manual trigger: runs only when referenced | ✅ |
| 3 | | | Unknown. A community map (slot machine, 2026-12-09) uses `{eventId:3,slotCheck:true}` as both an event and an action to chain triggers; no stock op does, so it probably never fires. Use action 41 to run a trigger | ❓ |
| 4 | | | Init, before start. Sets vars and weather | ✅ |
| 5 | | | Periodic tick (~1 s). Gate it with conditions. Ran in game (probe_trigger_unverified, 2026-12-09) | ✅ |
| 7 | | | Game started, before players spawn (used for `bDisableSpawn` intros). A var it set was read at match start (2026-12-09) | ✅ |
| 8 | | | Match start: players spawned. `trigger_start` | ✅ |
| 15 | 28 | `id`, `bComplete:true` | Objective `id` completed | ✅ |
| 19 | 23 | | Player pawn spawned (`{event.id}` is the pawn) | 🟡 |
| 21 | | `id` | Object created | 🟡 |
| 24 | 48 | `id` | Object damaged | ✅ |
| 24 | 50 | `id` **or** `team` | Object or pawn killed | ✅ |
| 24 | 58 | `id`, `otherId` | Collision between two objects | ✅ |
| 24 | 64 | `id` | An interactable has used up its `uses` | ✅ |
| 24 | 77 | `id`, `healthPercent` | Object repaired to a given percent | ✅ |
| 24 | 89 | `id` | Door opened | ✅ |
| 24 | 106 | `id` | Move to position finished | 🟡 |
| 24 | 119 | | Ladder climbed | 🟡 |
| 24 | 123 | `id` | Destination reached (vehicle or bot) | ✅ |
| 45 | | `id`, `value?` | Variable set: to `value`, or set at all if `value` is omitted | ✅ |

### 4.2 Actions (`actions[].gameEvent`)

| eventId | type | Keys | Meaning | Conf. |
|---|---|---|---|---|
| **9** | | `result`, `condition`, `winningTeam`, `conditionText` | **End the match.** `result` 1 = win, 3 = loss. `condition` 5 = objective completed, 4 = objective failed, 17 = ally or VIP killed | ✅ |
| **15** | 27 | `id`, `text`, `targetId`, `progress`, `maxProgress`, `bAutoComplete`, `bAutoRemove` | **Add an objective.** `targetId` shows a waypoint | ✅ |
| **15** | 28 | `id`, `progress`, `bComplete` | **Update or complete an objective** | ✅ |
| 15 | 30 | `respawnConfig{spawnPosition}` | Set the player respawn point | ✅ |
| **21** | | `type` + a full object definition | **Spawn an object.** `type` is any object type, or `"explosion"` with `damage`, `radius`, `team`, `weaponId` | ✅ |
| 22 | | `id` | Remove an object. Also used on a player pawn for evac | ✅ |
| 23 | | `id` or `query{frame}`, `data{...}` | Set properties on objects, such as `bDisabled`, `bInteractable`, `intensity`, `color`, `tickTriggerId` or `bDisableSpawns` | ✅ |
| 24 | 3 | `id`, `index`, `bForce` | Bot switches weapon slot | 🟡 |
| 24 | 20 | `id` | Bot stops or clears its destination | ❓ |
| 24 | 26 | `id`, `vehicleId` | Bot enters a vehicle or turret | ✅ |
| 24 | 89 | `id` | Open a door | ✅ |
| 24 | 92 | `id`, `value`, `delay` | Unknown pawn command | ❓ |
| 24 | 105 | `id`, `key`, `rate`, `volume` | Play a sound at an object | ✅ |
| 24 | 106 | `id`, `position` | Teleport or move an object | ✅ |
| 24 | 118 | `id`, `velocity{x,y}` | Set velocity | ✅ |
| 24 | 124 | `id`, `position` | Set a destination: a heli or bot moves there | ✅ |
| 24 | 130 | `id`, `key` | Character voice line | ✅ |
| 25 | 1 | `id`, `playerId?`, `cameraZoom` | Camera follows an object | ✅ |
| **25** | 3 | `message` or `messageConfig{id}`, `icon`, `playerId?` | **On-screen message.** BBCode such as `[color=yellow]..[/color]` and `[b]` works | ✅ |
| 25 | 4 | `message`, `bbCode` | A message, maybe to the chat. Only in a community map (slot machine, 2026-12-09), whose author says the results show in chat | ❓ |
| 25 | 5 | `playerId`, `id` | Put a player into a vehicle | 🟡 |
| 25 | 8 / 9 | `value` / none | Camera zoom / reset camera | ✅ |
| 25 | 10 | `key`, `rate`, `volume` | Play a UI sound | ✅ |
| 25 | 11 | `key` | Change the music | ✅ |
| 25 | 12 | `duration` | Fade in (seen 2026-12-09) | ✅ |
| 25 | 14 | `key` | Announcer line | 🟡 |
| 25 | 15 | `duration`, `intensity`, `bForce` | Camera shake | ✅ |
| 25 | 16 | `duration`, `bForce` | Screen flash, white (seen 2026-12-09) | ✅ |
| 25 | 20 / 25 | | Unknown | ❓ |
| 35 | | `value`, `alpha` | Screen filter (0 clears it) | 🟡 |
| 38 | | `value` (`rain`, `snow`), `intensity` | Set the weather | ✅ |
| 41 | | `id` | Run a trigger. **Its conditions are not checked**: a run trigger with a false condition ran anyway (probe_trigger_freeform, 2026-12-09) | ✅ |
| 42 | | `cinematic{bResetCameraStart,bResetCameraEnd,actions[]}` | Cinematic or dialog sequence | ✅ |
| 44 | | | Spawn the players (after `15/30` when `bDisableSpawn` is on) | 🟡 |
| **45** | | `id`, `value` | **Set a variable** | ✅ |
| 46 | | `id`, `bDisabled` | Enable or disable a trigger | ✅ |

A cinematic step looks like this. `time` is in ms.
```json
{"cameraFollowId":"hq","cameraPanId":"barrel","cameraZoom":1.5,"triggerId":"trigger_barrel","time":3000,
 "dialog":{"name":"HQ","text":"...","soundKey":"/character/vox/...","targetId":"soldier","icon":{"texture":"atlas_callsigns","frame":"callsign0034"}}}
```

### 4.3 Expressions ✅

Any string value can contain `{...}` expressions, which can be nested and support arithmetic and `||` defaults:
- `{game.difficulty}` and `{game.players.length}`
- `{vars.kills + 1}`
- `{teams.1.length}`: the living members of team 1. **Once the team is empty it reads `undefined`, not 0** (2026-12-09), so test `{teams.1.length || 0} == 0`. ✅ A tick trigger with that condition, off at the start and switched on by `46 bDisabled:false`, ended probe_mission_all_dead with a win once every enemy was dead (2026-12-09)
- `{objects.evac_zone.x - 60}`, `{objects.heli.position}`, `{objects.{event.id}.type}`
- `{event.id}`, `{event.playerId}`, `{event.pawnId}`, `{event.position.x || 0}`
- `{players.{event.pawnId}.name}`
- `{randomInt:3000,5000}`: a whole number in the range, rolled each time the string is read. A community map rolls slot-machine reels with `{randomInt:1,6}` into vars (action 45), then compares them. ✅ Rolled into a var by action 45, it picked one outcome of the random event recipe (2026-12-09)
- `{{getByProperty:structureId,{object.id}}.length}`

Expressions can be embedded in text, for example `"Kill {game.difficulty * 50} Infestors"`. Stock ops scale `health`, `botSkill`, `maxProgress` and `uses` by difficulty this way.

### 4.4 Proven patterns (copy these)

The app's trigger builder (PLAN.md, M6) builds these from recipes. It offers ✅ enums freely and 🟡 ones with an "unverified" mark, and never ❓ ones. A recipe built only from ✅ enums can still be new as a whole; each recipe has a probe op (`scripts/probe-triggers.ts`) to playtest.

**Kill counter (Elimination)**, from `op_power_outage`:
```
trigger_start     event 8   → 45 kills=0; 15/27 obj_1 text maxProgress:N bAutoComplete
trigger_kill      event 24/50 team:1 → 45 kills={vars.kills + 1}; 15/28 obj_1 progress={vars.kills}
trigger_win       event 15/28 id:obj_1 bComplete → 9 result:1 condition:5 winningTeam:0
```

**Objective chain (scripted mission)** ✅, from the app's Mission recipes (`src/triggers/steps.ts`); probe_mission_objectives passed in game 2026-12-09 (reach a zone, kill 2, use a box, destroy a barrel early, then the win):
```
S_start    (step 1: event 8; later: manual, run by the previous S_done) → 45 mission_stage=k; 15/27 S; reset S's flag to 0
S          the mechanic: a zone or box sets the flag (45 S_flag=1, no conditions); a kill counter is
           event 24/50 team:1 with the condition {vars.mission_stage} == k
S_check    event 5 (tick), conditions {vars.S_flag} == 1 and {vars.mission_stage} == k
           → 46 S_check off; 15/28 S bComplete (and 23 switch a box off)
S_done     event 15/28 id:S bComplete → message; 41 next S_start (1.5 s), or 9 win on the last step
```
Conditions go only on triggers fired by their own event (24/50, a tick): action 41 skips them. A destroy target's flag is never reset, so destroying it early counts once its step is up.

**Fail when the VIP dies:** `event 24/50 id:"vip"` → `9 result:3 condition:17 conditionText:"..."`.

**Scripted mission wins and losses** ✅ (app recipes, playtested 2026-12-09):
- Hold out: the step's start runs its check with action 41 after N s (no conditions needed), with waves of `21` spawns on delays → objective complete → win (probe_mission_hold_and_lose).
- Lose if an ally dies: one `event 24/50 id:<ally>` trigger per ally → `9 result:3 condition:4` (probe_mission_hold_and_lose).
- Lose on a time limit: delayed messages at 1 min and 10 s left, then a delayed `9 result:3` (probe_mission_timer).

**App recipes** ✅ (`src/triggers/recipes.ts`; every recipe probe passed in game, 2026-12-09):
- Message zone: a walk-in zone → `25/3`. Run once shows once; "every time" shows on each entry (probe_trigger_message_zone).
- Ambush zone: a zone → message + a wave of `21` soldiers or chickens, once (probe_trigger_ambush_zone).
- Timed waves: one event 8 trigger whose message and `21` spawns are delayed to each wave's time (probe_trigger_timed_wave).
- Switch: a box with `interactTriggerId` → `24/89` opens the nearest door, or `23` turns the lights off; the box's first action switches it off, so it can't be used twice (probe_trigger_switch).
- Kill counter: event 8 sets a var to 0, `24/50 team:1` adds 1, and a run-once `event 45 id:<var> value:N` trigger shows a message and calls a wave (probe_trigger_kill_counter: one at 3 kills, one at 6).
- Shoot to trigger: `killedTriggerId` on a barrel, `24/48 id` on an enemy → message + wave (probe_trigger_shoot).
- Random event: a zone or box sets a var to `{randomInt:1,N}`; each outcome is a run-once `event 45 id:<var> value:k` trigger, so exactly one runs (probe_trigger_random_event).

**Evac:**
- Use an obstacle `frame:"circle"`, with `isSensor`, `bDisabled:true` and `playerCollideTriggerId:"trigger_evac"`.
- When the objective is complete, run `23 data:{bDisabled:false}`. Optionally also fly in a heli with `24/124`.
- On collide, run `22` on the player and decrement `numEvacsRemaining`. On `event 45 numEvacsRemaining=0`, end with a win.

**Interact objective:** an obstacle with `bInteractable`, `interactTime`, `uses:1` and `interactTriggerId`. Its trigger runs `15/28 bComplete`.

**Waves:** a batch of action `21` character spawns with staggered `delay`. Alternatively, toggle a `spawner` with `23 data:{bDisableSpawns:false}`. The spawned object's fields go inline in `gameEvent` next to `eventId`, with no `id` needed. From `op_power_outage` `trigger_escape`:
```json
{"delay":0,"gameEvent":{"eventId":21,"type":"character","bBot":true,"bRequireLOS":true,"bExplore":true,"team":1,
 "botSkill":"{game.difficulty + 1}","zombieType":"zombie_armored","healthMultiplier":"{game.difficulty}",
 "bCanInvestigate":true,"position":{"x":-1315,"y":1000}}}
```
`position` is in the same map pixels as every object (§2.2): origin at the map centre, y down, the character's centre. A character standing on a floor whose top is at `y` goes at `y - 75`.

**Sensor zone** (fires when a player walks in), from `op_tutorial` `shape_aim`:
```json
{"type":"shape","width":519,"height":221,"texture":"water","bHidden":true,"id":"shape_aim","position":{"x":0,"y":0},
 "bPlatform":true,"bExcludeFromNodeGeneration":true,"angle":0,"layer":1,"playerCollideTriggerId":"trigger_tutorial_aim","isSensor":true}
```
Its trigger has `numExecutions:1` and `event:{eventId:null}` (manual). ✅ Confirmed in game with a generated op (Iron Raven): walking into the zone ran the trigger. Stock triggers often end with action `22 id:"{event.id}"` to remove the zone.

**Hostage reinforcements** ✅ (generator, `src/ops/reinforcements.ts`; playtested 2026-12-05 in Northern Bulwark: the message showed and the wave spawned): each hostage gets `interactTriggerId:"trigger_hostage_<id>"` → a manual `numExecutions:1` trigger with a `25/3` message and a wave of `21` faction soldiers spawned off screen. Picking up a hostage fires its `interactTriggerId`, the same way using a crate does. `--reinforcements zone` uses a sensor zone around the hostage instead (also confirmed).

**Spawns don't count in `op_elimination`** ✅: the count of enemies left is fixed at the start, and enemies spawned by triggers don't add to it, so killing them only ends the mission sooner (user playtest, 2026-12-07). The generator never spawns enemies from triggers in elimination (`NO_SPAWNS_MODES`; the validator checks it). Spawning other things (a recipe's supply crate) is fine.

**Ambush** (generator, `src/ops/ambushes.ts`; hostage, sabotage and assassination only): a sensor zone on a floor the player crosses, linked to a one-shot manual trigger with a `25/3` "Contact! Ambush!" message and a squad of `21` spawns 900–1500 px from the zone.

**Timer:** chain `delay` values, or use an event-5 tick with conditions on a var.

---

## 5. Characters and the player

### 5.1 Player ✅

```json
"player":{"position":{"x":-2566,"y":556,"width":600,"height":166},
 "loadout":{"primary":{"id":"mp5","attachments":{"skin":"base0002","optic":"optic0004","muzzle":"muzzle0000","mag":"mag0000","barrel":"barrel0000"}},
  "secondary":{"id":"usp45","attachments":{}},"grenade":"flashbang","equipment":"stim","melee":{"id":"knife","attachments":{}}}}
```

- `position` is a spawn **rectangle**, centre-based, and must equal `map.teamSpawns[0]`.
- Any loadout slot can be `null`. Any weapon can go in primary or secondary, for example `aa12` or the `mgl` grenade launcher as a secondary ✅.
- Attachment keys can be left out. `Battleship_test.json` omits `skin` entirely.
- **For launchers, the `mag` slot holds the ammo type**, for example `"mag":"ammo_launcher_napalm"` on an `mgl` ✅. Other `ammo_launcher_*` values are ❓.
- **Attachment slots:** `skin` (`base0000…`), `optic` (`optic0000…0054+`), `muzzle` (`muzzle0000…`), `mag` (`mag0000…`, `mag_akimbo`), `barrel` (`barrel0000…0057+`). Melee can also take `bLight`. `…0000` probably means none or stock 🟡.
- **Grenades seen:** `flashbang`, `semtex`, `molotov`, `frag`.
- **Equipment seen:** `stim`, `adrenaline`, `ammo_box`, `blowtorch`.

### 5.2 Character object ✅

```json
{"type":"character","id":"farmer","team":0,"bBot":true,"name":"Farmer Jenkins","botSkill":2,
 "avatar":{"torso":"torso0019","legs":"legs_militia","hands":"hand_none","headgear":"headgear0052"},
 "inventory":[{"id":"baseball_bat","attachments":{"skin":"base0003"}}],
 "position":{"x":-2722,"y":220},"angle":0,"layer":2,"bHoldPosition":true,"bIgnoreEnemies":true,"damageMultiplier":0.1}
```

- **Teams:** `team` is 0 for players and allies, 1 for enemies, and `-1` for neutral (the training dummy). All characters in the user's Warehouse.json are `team:0`, so they are allies.
- **`bBot` is optional for enemies.** The generic enemies the editor places carry only `team:1`, with no `bBot` ✅. The generator sets `bBot:true` anyway, since stock ops do.

**Minimum enemy, as the editor writes it** (`Battleship_test.json`) ✅:
```json
{"type":"character","team":1,"botSkill":2,"id":"ou7m","position":{"x":645,"y":455},"angle":0,"layer":2,
 "inventory":[{"id":"ak47","attachments":{}},{"id":"m1911","attachments":{}}],
 "avatar":{"face":"face0000","hair":"hair0000","beard":"beard9999","hairColor":3944484,"facewear":"facewear0002","eyewear":"eyewear9999",
           "headset":"headset9999","headgear":"headgear9999","torso":"torso0001","vest":"vest9999","backpack":"backpack9999","hands":"hand_tac","legs":"legs_spetsnaz"}}
```

**The editor's character presets are just bundles of fields.** There is no `presetId` in the output ✅. What each preset writes:

| Preset | Fields it sets |
|---|---|
| Generic enemy | `team:1`, `botSkill:2`, `avatar` (opfor, militia or spetsnaz look), 2-weapon `inventory` |
| VIP ✅ | `team:1`, `bVIP:true`, `bBot:true`, `health:500`, `botSkill:3`, `bDisableInventory:true`, `melee:"none"` (he punches), `grenade:"smoke"`, `equipment:"kevlar"`, p320 + `flare_gun`. The target in `op_assassination`: killing him ends the mission with a win. With several VIPs, the **first** one killed ends it (Hollow Tempest, 2026-12-06) (user playtest, `thunder_tempest_assasin.json`, 2026-12-06). Loadout and `health` can be changed freely in the editor (the user gave him a katana). |
| Juggernaut | `name`, `nameFontSize`, `bJuggernaut`, `material:4`, `headshotMaterial:1`, `headshotDamageMultiplier:1.5`, `health:400`, `botSkill:4`, `speedMultiplier:0.6`, `stunMultiplier`/`flashMultiplier:0.5`, `damageModifiers{"2":0.25,"3":0.2,"4":0.25,"5":0.2}`, m249 + smaw + frag |
| Alpha Juggernaut | As Juggernaut, plus `health:500`, `botSkill:5`, `speedMultiplier:1.5`, `damageModifiers` all 0.1, `avatarScale:1.2`, `avatar.armScale`/`headScale`, `reward:1000`, `bDisableDroppedWeapons`, minigun + rpg + machete |
| Zombie | `zombieType:"zombie"`, `inventory:[{"id":"zombie"}]`, zombie avatar (`hand_zombie`) |
| Training dummy | `team:-1`, `bBot:false`, `bRobot:true`, `material:4`, `inventory:[{"id":"none"}]`, `hand_dummy`/`legs_dummy` |
| Ally soldier | Same shape as the generic enemy but `team:0`, with no `bBot`. The faction look comes from the avatar: Delta (`delta_sleeve`, `hand_delta`, `legs_delta`), GSG9 (`gsg9_sleeves`, `legs_gsg9`), GIGN (`gign_sleeves`, `legs_gign`). `botSkill` 4–5 seen |
| Hostage | `bHostage:true`, `team:0`, `bBot:true`, `bInteractable:true`, `interactTeam:0`, `bLimitInteractions`, `bDisableCover`, `bDisableInteraction`, `bDisableParachute`, `bIgnoreCommands`, `damageMultiplier:0`, `botSkill:5`, `priority:10`, `inventory:[{"id":"none"}]`, civilian avatar (`legs_jeans`, `hand_none`). So a hostage is a **character with a flag**, not the legacy `type:"hostage"` ✅ |

New character fields from this export: `bVIP`, `bDisableInventory`, `bDisableDroppedWeapons`, `bRobot`, `avatarScale`, `avatar.armScale`, `avatar.headScale`, and `melee` as a string (`"none"`).
- **Identity:** `name`, `nameFontSize`, `avatar{}`, `presetId` (an int; 11, 12, 14 and 15 seen for zombies), `zombieType`.
- **Combat:**
  - `botSkill` (1–5; Easy, Normal, Hard, Insane, God; an expression is allowed)
  - `health`, `damageMultiplier`, `damageModifiers{dmgType:mult}`. Only presets set `health` (VIP 500, Juggernaut 400); ordinary soldiers use the game default. The editor lets you change any character's HP and loadout.
  - `healthMultiplier` ✅: multiplies hit points. Stock `op_power_outage` sets it on spawned zombies (`"{game.difficulty}"`). It works on placed characters too: generated Iron Gauntlet (enemies ×2, allies ×3) played as expected (2026-12-06).
  - `headshotDamageMultiplier`, `stunMultiplier`, `flashMultiplier`, `speedMultiplier`
  - `bUnlimitedAmmo`, `bDropWeapon`, `bJuggernaut`, `material`, `reward`
- **Loadout:** `inventory[{id,attachments}]`, `grenade`, `equipment`.
- **AI flags:** `bHoldPosition`, `bRequireLOS`, `bCanInvestigate`, `bExplore`, `bIdle`, `bIgnoreEnemies`, `bIgnoreCommands`, `bCanBeTargeted`, `bDisableCover`, `bDisableCrouch`, `bDisableInteraction`, `bLimitInteractions`, `bDisableParachute`, `voxRate`.
- **Patrol:** `patrol:[{x,y},...]`.
- **Avatar slots:** `face`, `hair`, `beard`, `hairColor`, `eyeColor`, `facewear`, `eyewear`, `headset`, `headgear`, `torso`, `torsoColor`, `vest`, `backpack`, `hands`, `legs`.
  - Values follow a `slotNNNN` pattern, and `9999` means none.
  - Named values appear too: `delta_sleeve`, `hand_delta`, `hand_tac`, `hand_zombie`, `hand_none`, `hand_grey`, `hand_mechanix`, `hand_dummy`, `legs_delta`, `legs_opfor`, `legs_militia`, `legs_spetsnaz`, `legs_jeans`, `legs_juggernaut`, `legs_ghillie`, `legs_dummy`.
  - Any avatar slot can be left out (the VIP and zombies set only a few).

### 5.3 Preset, faction and enemy IDs (from the bundle and legacy ops)

- **Faction presets:**
  - `{rus,usmc,gign,gsg9,opfor,militia}_{generic,heavy,sniper,kevlar,para,recon,rocketier,commander,elite,tactical}`
  - also `un_generic` and `juggernaut`
  - Not every combination exists. The confirmed ones are listed in the legacy files. How format B selects a preset (`presetId` int or string) is ❓.
- **Zombies:** `zombie_generic`, `zombie_armored`, `zombie_fat`, `zombie_exploder`, `zombie_spitter`, `zombie_sprinter`, `zombie_juggernaut`, and `_boss` variants of exploder, spitter and sprinter.
  - In format B, `zombieType` takes these values. ✅ means proven: `zombie` (the editor preset), plus `zombie_armored`, `zombie_fat` and `zombie_spitter` (spawned by triggers in `op_power_outage`, with no avatar or inventory) and `zombie_sprinter` (`op_demon_slayer`, with `inventory:[{"id":"zombie"}]`). The others (`zombie_generic`, `zombie_exploder`, `zombie_juggernaut`, `zombie_{exploder,spitter,sprinter}_boss`) come from the bundle and the legacy ops, and are ✅ too: one of each loaded and fought, and killing them all won `op_elimination` (user playtest of `probe_zombie_types`, 2026-12-07). `scripts/probe-factions.ts` makes that op.
  - `op_demon_slayer`'s DEMON is a proven boss pattern: `zombie_sprinter` with `health`, `avatarScale:1.2`, `avatarConfig{headScale,handScale}`, `name`, `bRegenHealth`.

**Zombie and chicken factions (generator, `src/catalog/creatures.ts`).** `--faction zombies` / `chickens` fill the usual enemy slots with creatures. Zombie types follow the roles: rifleman → `zombie`/`zombie_generic`, cqb → sprinter, heavy → armored/fat, marksman → spitter, rocketeer → exploder. Juggernauts become `zombie_juggernaut` and the boss is a `*_boss` "Abomination". Chickens are plain chickens, with Roosters as the heavies and a "Big Rooster" boss. They come in hordes (1.5×), with no turrets or drones. Every enemy gets `bBot:true`, chickens included (the stock chickens have none). The assassination target is a monster with `bVIP`: "Patient Zero" (a DEMON-style sprinter) or "The Rooster King". ✅ Killing either wins `op_assassination`. Triggers can spawn animals (hostage reinforcements and ambushes), `bBot` is harmless on them, and `healthMultiplier` works on them (user playtests of the four probe ops, 2026-12-07).
- **Infestors:** `infestor`, `infestor_ranged`, `infestor_king`.
- **Spawner IDs (legacy):** `SPAWNER_ZOMBIE`, `SPAWNER_INFESTOR`, `SPAWNER_JUGGERNAUT`, `SPAWNER_RUS`, `SPAWNER_GIGN`, `SPAWNER_USMC`, `SPAWNER_GSG9`, `SPAWNER_OPFOR`, `SPAWNER_RANDOM`.

---

## 6. Weapon and item catalog

There is **no weapon stats JSON**. Stats are compiled into `bundle.bin`.

**Lists of valid IDs:**
- `GAME\assets\json\skins.json`: 164 keys. This is the authoritative list of current IDs.
- `GAME\assets\json\anims.json`: about 216 IDs, including ones with no skin such as `ak104`, `ar57`, `galil`, `garand`, `m14`, `mosin`, `mossberg590`, `r870`, `vss`, `scarl`, `hk416`, `honeybadger` and `saiga12`. Most of those never appear in the game code (unreleased).

The generator's catalog is `skins.json` keys only (`npm run scan`): an item without a skin may not be drawable as a pickup. Bots *holding* a `saiga12` loaded fine. `node scripts/scan-game.mjs --report [ids]` shows where the game mentions each ID.

⚠️ **`sr25` on the ground = load error** ✅. Two ops failed with `TypeError: Cannot read properties of null (reading 'data') at i.createObject`: Silent Bulwark (elimination with ambushes) and Phantom Lantern 8202 (hostage). The only new item they shared was an `sr25` lying on the ground, and both loaded once it was swapped out (Tests E and F, 2026-12-06). So **spawn triggers work in `op_elimination` too**; the earlier guess that they didn't was wrong. The generator excludes `sr25` (`BROKEN_ITEMS`), and loose ground weapons come only from items proven on the ground: the stock ops' ground `weapon` objects (`GAME_GROUND_ITEM_IDS`, from `npm run scan`) plus playtested ones (`PLAYTEST_GROUND_OK`). The validator enforces both.

The categories below come from the order of the bundle's weapon table plus display names. Borderline entries are 🟡.

| Category | IDs |
|---|---|
| Pistol | m9, g17, usp45, fiveseven, p320, m1911, hs45, mk23, deagle, magnum, gyrojet, arbalest |
| Machine pistol | g18, m93r, tec9, fmg9, skorpion, micro_uzi |
| SMG | mp5, uzi, mp7, ak74u, p90, ump45, asval, bizon, tvr, thompson, pkr, mpx_ch, mac10, xmp, xrsmg, vector |
| Rifle | m16a4, m4a1, ak47, tar21, acr, famas, g36c, aug, scarh, foxtrot, ash12, g11, oicw, an94, mpt2, vaznev |
| DMR | g3sg1, recon308, rsass, dragunov, hk417, sr25, ebr14, sa58, xm7, sg550, mk20, mk13, interceptor, gravestone, retrieval_code |
| Shotgun | m1014, m3, dbv12, aa12, spas12, shorty, uts15, saiga12 (no skin, see above), scar12, dp12, bosg, m1897 |
| LMG | m249, aughbar, m60e4, rpk, pecheneg, rapph, m240, mg36, rpk12, l86a1, mg3, stoner |
| Sniper | m40a5, spr208, r700, dsr1, l115a3, spx80, m82, w2000, ax50, signal50, intervention, kuvalda, cold_front, cbrps |
| Launcher | m320, m203, rpg, mgl, smaw, crossbow, xm25, matador, javelin, paw20, m202, nlaw, thumper |
| Exotic | railgun, rrcs, annihilator, abyssal, heliocor, gatling, minigun, flamethrower, riot_shield |
| Mounted/vehicle | m2, bgm71, mortar, m242, sam, m256, d81, zuni |
| Tactical | taser, flare_gun |
| Grenade | frag, semtex, molotov, flashbang, stun, smoke, napalm |
| Equipment | stim, adrenaline, ammo_box, claymore, betty, c4, throwing_knife, deployable_cover, rcxd, beacon, jammer, trophy, nvg, kevlar, blowtorch |
| Melee | knife, machete, hatchet, baseball_bat, shovel, crowbar, katana, sledgehammer, pickaxe, fire_axe, spear, sword |

- **Calibres in the bundle:** 9mm, 45acp, 556mm, 545mm, 57mm, 762mm, 762mm_39, 762mm_54, 308, 300, 338, 408, 50cal, 50bmg, 12g, 40mm, rocket, arrow, flare, railgun, and others.
- **Do not use legacy-only IDs in format B:** `evo3`, `pdr`, `striker`, `ksg`, `msr`, `mg42`, `par4`, `melee_katana`, `m40a3`. The rule: if an ID is not in `skins.json`, don't emit it.
- `zombie` is used as an inventory ID for zombies but is not in the catalog.

---

## 7. Other game files

| File | Contents |
|---|---|
| `assets/json/maps.json` | Map registry `{id, name:"STR_MAP_*", images[], bHidden?}`. city, outskirts, range and island are hidden; map_test is not listed |
| `assets/json/operations.json` | Array of the operation IDs shown in the Operations menu |
| `assets/json/localization.json` | `STR_*` keys × 11 languages, including the editor labels (`STR_EDIT_TRIGGER`, `STR_CONDITION_*`, …) |
| `assets/json/sprites.json` | PhysicsEditor polygon hulls for vehicles |
| `assets/images/game/atlas_objects.json` | 212 object and decoration frames |
| `assets/images/game/objects/<map>/map_0N.png` | Map art strips, with `_normal.png` normal maps |
| `assets/images/game/bg/` | Background parallax layers |

**Editor features found in the bundle:**
- **"Generate Map"** (`STR_GENERATE_MAP`): the editor's own procedural map generator.
- **`MergeMaps`:** stitches whole maps together. Battlezone is built from island, battleship and coast.
- **Validation:** "You need to add at least 1 enemy / hostage / enemy bomb / enemy VIP for this Operation", depending on the `op_*` mode.
- **Help link:** `https://deadswitchcombat.com/editor`.

### 7.1 Workshop items and other user files ✅

Workshop exists only in the **Steam version** (app id `3408170`). The standalone build from itch.io (https://wilkingames.itch.io/deadswitch-combat, Windows and Linux) has no Workshop folder. Steam's usual `steamapps/workshop/content/3408170` folder does **not** exist. The game syncs subscribed items itself, through greenworks `ugcSynchronizeItems` (the bundle holds a `\Workshop` path), into **`GAME\Workshop\*.json`**:
- Sync needs Steam Cloud ("You must enable Steam Cloud to access the Workshop"). Items show up only after the game has run under Steam.
- Deleting an item in game removes the local copy ("You can download it again later").
- File names are whatever the uploader saved, for example `428843b8.json` or `ad5cf9a6_Warehouse Resistance.json`. Read the envelope, not the name.
- **Maps** are `{"type":"map","data":{<map>}}` with `author` and `publishedFileID`, the same structure as a stock map (§2). Examples: "farm" (5000×2000, visible textured shapes and crates) and "Holdout" (7000×3500).
- **Ops** are format-B envelopes without `gameVersion`/`date` (§1.1). They include full maps, and some are re-uploads of a stock map with the original op's characters and triggers still inside.

Other places checked (2026-12-07):
- `GAME\SavesDir` holds only `steam_autocloud.vdf`.
- The NW.js profile `%LOCALAPPDATA%\Deadswitch Combat (64-bit)` keeps stats and settings in Local Storage, with no editor maps.
- The editor's **Save File…** writes wherever the player picks (the user's go to Downloads).

**Using these maps in the generator** (in-memory probe, 40 seeds × every mission, nothing written): the core already accepts any map. Holdout gave 40/40 valid ops. farm gave 18/40, since it is too small for a VIP, bomb targets or a carry-back hostage. Maps taken from ops keep that op's characters, animals and triggers, and one (Claustrophobia) has duplicate object ids and triggers that reference a missing `player`, so it failed every time. What real support needs is listed in PLAN.md ("Custom and Workshop maps").

---

## 8. Legacy format A (reference only)

Use this format for scenario ideas only, and never emit it.

```json
{"id":"op_riverside_duo","info":{"name":"STR_OP_DYNAMIC_DUO","desc":"..."},"rewards":[{"type":"xp","value":1000}],
 "gameData":{"gameModeId":"op_elimination","mapId":"map_riverside","settings":{"bAllowRespawns":false,"timeLimit":5,"filterType":"night"}},
 "data":{"player":{"position":[300,1250],"inventory":[{"id":"fal","mods":{"barrel":"barrel_m203"}}],"equipment":"frag"},
         "objects":[{"type":"crate_ammo","position":[1200,1170]}],
         "enemies":[{"type":"character","preset":"juggernaut","inventory":[{"id":"m249"}],"ai":{"patrolPoints":[[..],[..]]}}]}}
```

- Modes: `op_elimination` (46 files), `op_bomb` (11, with `numBombs` and `crate_bomb` objects), `op_hostage` (8, with `numHostages`, `rescueZone` and `bSpawnHostageHeli`).
- Campaigns chain ops with `nextId` and `requiredId`.
- `bFailIfKilled` on an ally creates an escort fail condition.
- Positions are `[x,y]` arrays in a positive-only space that is **not** the modern centred space. They cannot be reused.

### 8.1 The DS3 campaign ✅

The menu's "DS3 Campaign" (`STR_CAMPAIGN`) is `op_custom_campaign_00` to `_19` (`packId:"campaign"`). **None of it uses `mission` mode.** These are legacy ops on the built-in modes: 13 `op_elimination`, 3 `op_hostage` (02, 03, 12) and 4 `op_bomb` (11, 16, 18, 19).
- **Chain:** `nextId` → the next op, and `requiredId` → the previous one. `requiredLevel:1`, `rewards:[]`, `music_game_round`, `timeLimit:5`, no respawns, dropped weapons on. Some are night (`filterType:"night"`).
- **Story:** positional **`info` cards** in `data.objects`: `{"type":"info","messageData":{"message","icon","atlas":"atlas_cards","size","bRemove"},"position"}`, 3–11 per op. They pop up as the player passes, with no triggers. The icons are speaker portraits (`wilkin`, `hero_moussa`, `hero_peacekeeper`, `hero_eric`, `hero_aetic`, …).
- **Named heroes:** characters with no `preset` but a `heroId` (such as `HERO_MOUSSA`), `style`, `health` and `ai{patrolPoints,bStayPatrol,bCamp,bCampUntilLOS,bCanInvestigate}`. 17 are `team:0` allies, and `bFailIfKilled:true` (11 times) makes them escorts. 9 are `team:2`, a third party.
- **Spawners:** `{"type":"spawner","spawnerId":"SPAWNER_ZOMBIE|SPAWNER_INFESTOR|SPAWNER_JUGGERNAUT|SPAWNER_RUS|SPAWNER_GIGN","team"}`, on teams 0, 1 and 2 (ops 04, 16, 19).
- **Hostage ops** set `numHostages`, `rescueZone:[x,y]` and `bSpawnHostageHeli:false` in `gameData.settings`.
- **Pickups:** `droppedWeapon`, `crate_ammo`, `crate_item`, `crate_perk`, `crate_killstreak` and `crate_bomb` objects.

Modern equivalents, for campaign-style generated ops: a sensor zone with a `25/3` message for an `info` card (whether `icon` takes the `atlas_cards` portraits is ❓); action `42` cinematics with `dialog.icon` for conversations; and, for escorts, a `24/50` loss trigger (proven in `op_infestor_training`) or `bFailIfKilled` (unproven in format B ❓). No format-B op uses `nextId`, so a generated "campaign" would be separate files ❓.
