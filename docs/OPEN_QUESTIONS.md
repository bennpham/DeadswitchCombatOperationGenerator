# Open Questions and In-Game Probes

These are things the files alone could not settle. Most can be answered by building a tiny operation in the editor, exporting it, and diffing the JSON. Save the probe exports to `D:\Users\benng\Downloads\Deadswitch Combat\probes\`.

## Needed before M1

1. **Does an exported file load back through the editor's Load File unchanged?** Round-trip `Warehouse.json` to confirm.
2. ~~**Enemy preset selection in the modern format.**~~ **Answered by `Battleship_test.json`:** editor presets are just bundles of fields written onto the character. There is no `presetId`, and `inventory` and `avatar` are written out in full. See FORMAT.md §5.2.
   - Still open: does a character with **no** `inventory` or **no** `avatar` load, and what does it get?
3. ~~**Minimum valid character.**~~ **Mostly answered:** the editor's generic enemy is `type`, `team:1`, `botSkill`, `avatar`, `inventory`, `id`, `position`, `angle`, `layer`, with no `bBot`. Leaving out `avatar` is still untested.
4. **`gameModeID:"op_elimination"`:** confirmed that it saves with no triggers.
   - **Play `Battleship_test.json` to the end:** does the game declare a win when every enemy is dead, including the turret, the drones, the infestor and the neutral dummy (`team:-1`)?
   - Does it add its own objective text or HUD?
   - Do `op_hostage`, `op_bomb` and `op_assassination` also work without triggers? Try `op_assassination` with the VIP preset.
5. **Friendly units and hostages (not yet placed in any export).** Place one of each friendly or civilian unit the editor offers (ally soldier, hostage, any others) and export. We need to know:
   - Is a hostage a `character` with a flag (like `bVIP`), or its own `type:"hostage"` as in legacy format A?
   - What fields does the editor's ally preset write? Warehouse.json's 8 allies were bare `team:0` Delta soldiers with no `bBot`.
   - Does the `op_hostage` game mode use them without triggers, and where is its rescue zone set?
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

## Needed before M4 and M5

12. **Save one editor "Generate Map" output** (several seeds if possible) as the baseline for procedural geometry.
13. **Movement measurements**, by testing on a test map in the editor:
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
