# Deadswitch Combat Operation Generator

A random co-op **Operation** generator for [Deadswitch Combat](https://store.steampowered.com/app/3408170/), in the spirit of Door Kickers' random ops. You pick a map, a mission type, an enemy faction, a difficulty and some modifiers. It writes an operation `.json` that you open with the in-game editor. Random and stitched maps are planned for later.

**Status:** design phase. Nothing is runnable yet.

| Doc | Contents |
|---|---|
| [docs/FORMAT.md](docs/FORMAT.md) | Reverse-engineered operation, map and trigger JSON format |
| [docs/IDEAS.md](docs/IDEAS.md) | Mission types, modifiers, loadouts and pickups, map generation ideas |
| [docs/PLAN.md](docs/PLAN.md) | Architecture, milestones and verification |
| [docs/OPEN_QUESTIONS.md](docs/OPEN_QUESTIONS.md) | In-editor probes and decisions still pending |

**Stack:** TypeScript, with a Node CLI and a single-file HTML UI.

**Output:** a JSON file loaded through the in-game editor. The game folder is never modified.
