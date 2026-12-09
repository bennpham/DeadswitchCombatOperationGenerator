// The app's game-folder reader (app/main/game.ts), on a fake install built from the fixture map.
// Never touches the real game folder.

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { type Fetch, isGameFolder, isGameInstall, isInside, itchFolderCandidates, loadGame, onlineLauncherUrl, steamLibraryCandidates } from "../app/main/game";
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

/** Fails the test if anything tries the network. */
const noNetwork: Fetch = () => {
  throw new Error("no network in tests");
};

/** The itch.io build: an NW.js folder whose index.html frames the online game, no game files. */
function fakeItchBuild(name: string): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "Deadswitch Combat (64-bit)", main: "index.html", version: "1.0.0" }));
  writeFileSync(join(dir, "index.html"), '<body><iframe allowfullscreen src="https://xwilkinx.com/play/combat/latest/" style="border:none"></iframe></body>');
  return dir;
}

/** The online game, served from memory: url → body (anything else is a 404). */
function fakeOnline(files: Record<string, string>, log: string[] = []): Fetch {
  return async (url) => {
    log.push(url);
    const body = files[url];
    return { ok: body !== undefined, status: body === undefined ? 404 : 200, text: async () => body ?? "" };
  };
}

describe("game folder reader", () => {
  it("reads the version and maps, flags hidden ones and skips unreadable files", async () => {
    const dir = fakeInstall("game");
    expect(isGameInstall(dir)).toBe(true);
    const g = await loadGame(dir, noNetwork);
    expect(g.info.online).toBeUndefined();
    expect(g.info.version).toBe("9.9.9-test");
    expect(g.info.maps.map((m) => [m.id, m.name, m.hidden])).toEqual([
      ["map_a", "Alpha", false],
      ["map_b", "Bravo", true],
    ]);
    // Hidden maps never go in the Random pool.
    expect(g.info.maps.find((m) => m.id === "map_b")!.random).toBe(false);
    expect(g.maps.get("map_a")!.name).toBe("Alpha");
  });

  it("refuses a folder that isn't the game", async () => {
    const dir = join(root, "empty");
    mkdirSync(dir, { recursive: true });
    expect(isGameFolder(dir)).toBe(false);
    await expect(loadGame(dir, noNetwork)).rejects.toThrow(/doesn't look like/);
    // An index.html that frames some other site isn't the game either.
    const other = join(root, "other");
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, "index.html"), '<iframe src="https://example.com/play/combat/latest/"></iframe>');
    expect(onlineLauncherUrl(other)).toBeNull();
    await expect(loadGame(other, noNetwork)).rejects.toThrow(/doesn't look like/);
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

  it("finds itch.io copies by folder name", () => {
    const home = join(root, "home");
    for (const d of ["Applications/deadswitchcombat", "Games/Deadswitch Combat", "Games/other-game", ".config/itch/apps/deadswitch-combat"]) {
      mkdirSync(join(home, d), { recursive: true });
    }
    expect(itchFolderCandidates("linux", home).sort()).toEqual(
      [join(home, ".config/itch/apps/deadswitch-combat"), join(home, "Applications/deadswitchcombat"), join(home, "Games/Deadswitch Combat")].sort(),
    );
  });
});

describe("itch.io build (maps from the online game)", () => {
  const base = "https://xwilkinx.com/play/combat/7.7.7/assets/json/";
  const online = (): Record<string, string> => ({
    "https://xwilkinx.com/data/combat/version.txt": "7.7.7\n",
    [`${base}maps.json`]: JSON.stringify([{ id: "map_a" }, { id: "map_b", bHidden: true }]),
    [`${base}maps/map_a.json`]: JSON.stringify({ ...testMap(), id: "map_a", name: "Alpha" }),
    [`${base}maps/map_b.json`]: JSON.stringify({ ...dropMap(), id: "map_b", name: "Bravo" }),
    // Unlisted in maps.json, like the Steam folder's extras.
    [`${base}maps/map_test.json`]: JSON.stringify({ ...testMap(), id: "map_test", name: "Test" }),
  });

  it("recognises the launcher folder", () => {
    const dir = fakeItchBuild("itch");
    expect(isGameInstall(dir)).toBe(false);
    expect(onlineLauncherUrl(dir)).toBe("https://xwilkinx.com/play/combat/latest/");
    expect(isGameFolder(dir)).toBe(true);
  });

  it("reads the live version and its maps, flags hidden and unlisted ones, skips missing ones", async () => {
    const dir = fakeItchBuild("itch2");
    const log: string[] = [];
    const g = await loadGame(dir, fakeOnline(online(), log));
    expect(g.info.path).toBe(dir);
    expect(g.info.version).toBe("7.7.7");
    expect(g.info.online).toBe(base);
    expect(g.info.maps.map((m) => [m.id, m.name, m.hidden])).toEqual([
      ["map_a", "Alpha", false],
      ["map_b", "Bravo", true],
      ["map_test", "Test", true],
    ]);
    expect(g.info.maps.find((m) => m.id === "map_a")!.random).toBe(true);
    expect(g.maps.get("map_a")!.name).toBe("Alpha");
    // Only the game's own host, only GETs of its JSON.
    for (const url of log) expect(url.startsWith("https://xwilkinx.com/")).toBe(true);
  });

  it("says why when the online game can't be read", async () => {
    const dir = fakeItchBuild("itch3");
    const offline: Fetch = async () => {
      throw new Error("getaddrinfo ENOTFOUND xwilkinx.com");
    };
    await expect(loadGame(dir, offline)).rejects.toThrow(/internet connection/);
    await expect(loadGame(dir, fakeOnline({ "https://xwilkinx.com/data/combat/version.txt": "../../evil" }))).rejects.toThrow(/version/);
    const noList = online();
    delete noList[`${base}maps.json`];
    await expect(loadGame(dir, fakeOnline(noList))).rejects.toThrow(/map list/);
    const broken: Fetch = async (url) => ({ ok: false, status: 503, text: async () => url });
    await expect(loadGame(dir, broken)).rejects.toThrow(/503/);
  });
});
