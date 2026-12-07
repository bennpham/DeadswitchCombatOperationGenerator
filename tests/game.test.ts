// The app's game-folder reader (app/main/game.ts), on a fake install built from the fixture map.
// Never touches the real game folder.

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { isGameInstall, isInside, loadGame, steamLibraryCandidates } from "../app/main/game";
import { dropMap, testMap } from "./fixtures";

const root = mkdtempSync(join(tmpdir(), "dsc-opgen-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function fakeInstall(name: string): string {
  const dir = join(root, name);
  const json = join(dir, "assets", "json");
  mkdirSync(join(json, "maps"), { recursive: true });
  writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "9.9.9-test" }));
  const a = { ...testMap(), id: "map_a", name: "Alpha" };
  const b = { ...dropMap(), id: "map_b", name: "Bravo" };
  writeFileSync(join(json, "maps", "map_a.json"), JSON.stringify(a));
  writeFileSync(join(json, "maps", "map_b.json"), JSON.stringify(b));
  writeFileSync(join(json, "maps", "broken.json"), "{ not json");
  // map_b is flagged hidden, as the game does for city/outskirts/range/island.
  writeFileSync(join(json, "maps.json"), JSON.stringify([{ id: "map_a" }, { id: "map_b", bHidden: true }]));
  return dir;
}

describe("game folder reader", () => {
  it("reads the version and maps, flags hidden ones and skips unreadable files", () => {
    const dir = fakeInstall("game");
    expect(isGameInstall(dir)).toBe(true);
    const g = loadGame(dir);
    expect(g.info.version).toBe("9.9.9-test");
    expect(g.info.maps.map((m) => [m.id, m.name, m.hidden])).toEqual([
      ["map_a", "Alpha", false],
      ["map_b", "Bravo", true],
    ]);
    // Hidden maps never go in the Random pool.
    expect(g.info.maps.find((m) => m.id === "map_b")!.random).toBe(false);
    expect(g.maps.get("map_a")!.name).toBe("Alpha");
  });

  it("refuses a folder that isn't the game", () => {
    const dir = join(root, "empty");
    mkdirSync(dir, { recursive: true });
    expect(isGameInstall(dir)).toBe(false);
    expect(() => loadGame(dir)).toThrow(/doesn't look like/);
  });

  it("knows what is inside the game folder (saving there is refused)", () => {
    const game = join(root, "Deadswitch Combat");
    expect(isInside(game, join(game, "assets", "op.json"))).toBe(true);
    expect(isInside(game, game)).toBe(true);
    expect(isInside(game, join(root, "Downloads", "op.json"))).toBe(false);
    expect(isInside(game, join(root, "Deadswitch Combat 2", "op.json"))).toBe(false);
    expect(isInside(game, join(game, "..", "op.json"))).toBe(false);
  });

  it("looks in the usual Steam places", () => {
    const libs = steamLibraryCandidates("win32");
    expect(libs).toContain("C:/Program Files (x86)/Steam");
    expect(libs).toContain("D:/Program Files (x86)/Steam");
  });
});
