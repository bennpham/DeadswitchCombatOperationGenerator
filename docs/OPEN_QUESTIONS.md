# Open Questions and In-Game Probes

These are things the files alone could not settle. Most can be answered by building a tiny operation in the editor, exporting it, and diffing the JSON. Save the probe exports to `D:\Users\benng\Downloads\Deadswitch Combat\probes\`.

## Time limit

0. ~~**Does `settings.timeLimit` (minutes) set the match timer?**~~ **Yes**, confirmed in game with a 15-minute op. Still open: is there a "no limit" value (0? -1?)?

## Needed before M1

1. **Does an exported file load back through the editor's Load File unchanged?** Round-trip `Warehouse.json` to confirm.
2. ~~**Enemy preset selection in the modern format.**~~ **Answered by `Battleship_test.json`:** editor presets are just bundles of fields written onto the character. There is no `presetId`, and `inventory` and `avatar` are written out in full. See FORMAT.md §5.2.
   - Still open: does a character with **no** `inventory` or **no** `avatar` load, and what does it get?
3. ~~**Minimum valid character.**~~ **Mostly answered:** the editor's generic enemy is `type`, `team:1`, `botSkill`, `avatar`, `inventory`, `id`, `position`, `angle`, `layer`, with no `bBot`. Leaving out `avatar` is still untested.
4. **`gameModeID:"op_elimination"`:** confirmed that it saves with no triggers.
   - **Play `Battleship_test.json` to the end:** does the game declare a win when every enemy is dead, including the turret, the drones, the infestor and the neutral dummy (`team:-1`)?
   - Does it add its own objective text or HUD?
   - Do `op_hostage`, `op_bomb` and `op_assassination` also work without triggers? Try `op_assassination` with the VIP preset.
4b. **Hostage rescue details.** `op_hostage` works without triggers: pick the hostage up and carry them to the start point (confirmed). Still to check with a generated hostage op:
   - ~~With 2+ hostages, must all of them be brought back?~~ **Yes** (user playtest, 2026-12-05).
   - Does a hostage dying fail the mission?
   - Can you climb ladders and jump while carrying a hostage? The generator assumes yes.
   - ~~Does picking up a hostage fire its `interactTriggerId`?~~ **Yes**: in Northern Bulwark the message showed and the extra soldiers spawned (2026-12-05). `--reinforcements zone` (sensor box) also works: in Iron Raven the wave came when the player walked up to the hostage (2026-12-05).
   - ~~Can `op_elimination` take spawn triggers (ambushes)?~~ **No**: Silent Bulwark failed to load with them, while hostage ops with the same triggers (Red Hammer) load and play. Elimination stays trigger-free (FORMAT.md §6).
4c. ~~**Unfinished trigger in `Operation_thunder_tempest_hostage_rein.json`** (event 19/11, condition `{game.state} == 3`).~~ Dropped: it was a half-built reinforcement attempt and the user doesn't know what the editor labels meant. The generator does reinforcements with manual triggers instead. Event 19/11 and `game.state` stay undecoded and unused.
5. ~~**Friendly units and hostages.**~~ **Mostly answered by the second `Battleship_test.json` export:** a hostage is a `character` with `bHostage:true`; allies are plain `team:0` characters with a faction avatar; empty vehicles get crewed by bots on their own. See FORMAT.md §3.3 and §5.2.
   - In `op_elimination` a hostage just stands still and does nothing (user playtest), so **the generator should not place hostages in elimination ops**. They only belong in `op_hostage` or in a scripted `mission` with rescue triggers.
   - Still open: does `op_hostage` use `bHostage` characters without triggers (do they follow you once interacted with?), and where is its rescue zone set? Look in the operation settings with the game mode set to `op_hostage`.
   - The user can't easily clear a full `op_elimination` map solo, so "the game ends when every enemy is dead" is accepted from the game-mode setting rather than playtested. Still worth checking whether turrets, drones and the `team:-1` dummy count.
6. **Attachments:**
   - Are attachment IDs global (any `optic00NN` on any gun) or per weapon?
   - Does an invalid combination crash, or is it ignored?

## Needed before M2

7. **Low-confidence trigger enums:** add each of these in the trigger editor, export, and note the label shown in the UI:
   - actions 24/20, 24/92, 25/20, 25/25, 35, 44
   - events 5, 7, 19/23, 24/106, 24/119
8. **Condition operators:** are `<`, `>` and `>=` supported, or only the ones seen so far (`==`, `!=`, `<=`, `===`)?
9. **Enemy traps:** does `{"type":"equipment","weaponId":"claymore","team":1}` work in the modern format?
10. **Hostage behaviour:**
   - Can a team-0 bot be told to follow a player?
   - Does action 24/26 or 24/124 work for walking a hostage to a point?
   - Is there a built-in follow?
11. **`numExecutions` semantics** when the field is missing: is it truly unlimited?

## Mission mode and campaign-style ops

See FORMAT.md §1.1 (`mission`) and §8.1 (the DS3 campaign). **Not needed by the generator:** it doesn't emit `mission` ops (PLAN.md M2, decision 2026-12-07). Kept for anyone hand-building missions.

19. **`mission` with no ending trigger:** what happens when the time limit runs out, and when every player dies with respawns off? Is it a loss, a draw, or does the match hang? The user's own `Warehouse.json` (`mission`, no triggers) is a ready test case. This decides which loss triggers a generated mission must add itself.
20. **Card portraits:** does action `25/3` take the campaign's `atlas_cards` icons (`wilkin`, `hero_moussa`, …) in `icon`?
21. **`bFailIfKilled` in format B:** does it fail the mission when the ally dies, as in the legacy campaign, or is a `24/50` loss trigger needed?
22. **`nextId` in format B:** can a modern op chain to the next one, or is a campaign just separate files?

## Workshop maps

23. **`publishedFileID` carried over:** if an op keeps a Workshop map's `author` and `publishedFileID` (FORMAT.md §2.1), does "Publish to Workshop" try to update that item? The generator should drop both either way.

## Zombie and chicken probes

All answered by the probe ops from `npx tsx scripts/probe-factions.ts` (user playtest, 2026-12-07). Run them again after a game update.

16. ~~**Unproven zombie types.**~~ **All load and fight** in format B (`probe_zombie_types`), and killing every zombie wins `op_elimination`.
17. ~~**Monster VIPs.**~~ **Yes**: killing Patient Zero (`probe_zombie_vip`) or the Rooster King (`probe_chicken_vip`) wins `op_assassination`.
18. ~~**Animals.**~~ **Yes** to all: triggers spawn them (`probe_chicken_hostage`), `bBot` is harmless, and `healthMultiplier` works on them.

## Needed before M4 and M5

12. **Save one editor "Generate Map" output** (several seeds if possible) as the baseline for procedural geometry.
13. **Movement measurements**, by testing on a test map in the editor. The current guesses are in `src/map/movement.ts`: 110 px headroom (Battleship has a 129 px walkway players use), 110 px jump up, 220 px gap. They're cautious on purpose, since guessing low only hides floors.
    Measure these:
    - maximum jump height
    - maximum jump gap
    - mantle reach
    - crouch height
    - step-up height on ramps
    - how far a ladder must extend past its platform
14. **`material` values** 0 and 2, and whether texture shapes need `padding`.
15. **The meaning of `wall`:** confirm that it only marks an indoor zone and has no collision.

## Decisions for the user

- **Weapon tiers:** there is no stats file. Are you happy for me to draft a curated tier and role table (see IDEAS.md §4) for you to tune?
- **Avatar variety:** sample avatar parts from IDs seen in existing files (safe), or scan `assets/images/character/atlas_char_*` for every ID?
- **Naming:** operation codename and briefing style: military ("Operation Iron Viper") or something else?
