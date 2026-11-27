# Open Questions and In-Game Probes

These are things the files alone could not settle. Most can be answered by building a tiny operation in the editor, exporting it, and diffing the JSON. Save the probe exports to `D:\Users\benng\Downloads\Deadswitch Combat\probes\`.

## Needed before M1

1. **Does an exported file load back through the editor's Load File unchanged?** Round-trip `Warehouse.json` to confirm.
2. **Enemy preset selection in the modern format:**
   - Place one enemy from each faction preset in the editor and export.
   - Is it `presetId` (an int) plus an `avatar`, or a string?
   - Does `inventory` come from the preset if we leave it out?
3. **Minimum valid character:** which fields can be left out, such as `avatar`? Place a bare enemy and export.
4. **`gameModeID:"op_elimination"` vs `"mission"` with a kill counter:**
   - Which feels better?
   - Does `op_elimination` add its own objective text or HUD?
5. **Attachments:**
   - Are attachment IDs global (any `optic00NN` on any gun) or per weapon?
   - Does an invalid combination crash, or is it ignored?

## Needed before M2

6. **Low-confidence trigger enums:** add each of these in the trigger editor, export, and note the label shown in the UI:
   - actions 24/20, 24/92, 25/20, 25/25, 35, 44
   - events 5, 7, 19/23, 24/106, 24/119
7. **Condition operators:** are `<`, `>` and `>=` supported, or only the ones seen so far (`==`, `!=`, `<=`, `===`)?
8. **Enemy traps:** does `{"type":"equipment","weaponId":"claymore","team":1}` work in the modern format?
9. **Hostage behaviour:**
   - Can a team-0 bot be told to follow a player?
   - Does action 24/26 or 24/124 work for walking a hostage to a point?
   - Is there a built-in follow?
10. **`numExecutions` semantics** when the field is missing: is it truly unlimited?

## Needed before M4 and M5

11. **Save one editor "Generate Map" output** (several seeds if possible) as the baseline for procedural geometry.
12. **Movement measurements**, by testing on a test map in the editor:
    - maximum jump height
    - maximum jump gap
    - mantle reach
    - crouch height
    - step-up height on ramps
    - how far a ladder must extend past its platform
13. **`material` values** 0 and 2, and whether texture shapes need `padding`.
14. **The meaning of `wall`:** confirm that it only marks an indoor zone and has no collision.

## Decisions for the user

- **Weapon tiers:** there is no stats file. Are you happy for me to draft a curated tier and role table (see IDEAS.md §4) for you to tune?
- **Avatar variety:** sample avatar parts from IDs seen in existing files (safe), or scan `assets/images/character/atlas_char_*` for every ID?
- **Naming:** operation codename and briefing style: military ("Operation Iron Viper") or something else?
