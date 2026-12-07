// Web UI: `npm run web`, then open the printed address.
//
// A small local server (127.0.0.1 only) that serves the page, the generator bundled for the
// browser, and the map snapshot from `npm run scan`. Generating happens in the browser with the
// same src/ core as the CLI; Download saves the op JSON for the in-game editor's Load File.
// The maps are the game's own files, so they are served from data/ and never shipped in the page.
//
//   PORT=5173 npm run web

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { build } from "esbuild";
import { GAME_VERSION } from "../src/catalog/items.generated";
import { ROOT, hasMapSnapshot, loadMapIndex, randomMapPool } from "./data";

const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT ?? 5173);
const WEB_DIR = path.join(ROOT, "web");
const MAPS_DIR = path.join(ROOT, "data", "maps");

if (!hasMapSnapshot()) {
  console.error("No map snapshot found. Run `npm run scan` first (needs the game installed).");
  process.exit(1);
}

/** Bundled on every request so edits show up on reload; it takes a few tens of ms. */
async function bundle(): Promise<string> {
  const result = await build({
    entryPoints: [path.join(WEB_DIR, "main.ts")],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
    sourcemap: "inline",
    logLevel: "silent",
  });
  return result.outputFiles[0]!.text;
}

function mapList() {
  const pool = new Set(randomMapPool());
  return {
    gameVersion: GAME_VERSION,
    maps: loadMapIndex().map((m) => ({ ...m, random: pool.has(m.id) })),
  };
}

function send(res: http.ServerResponse, status: number, type: string, body: string | Buffer): void {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method !== "GET") return send(res, 405, "text/plain", "Method not allowed");
    const url = new URL(req.url ?? "/", `http://${HOST}`);
    const route = url.pathname;
    if (route === "/" || route === "/index.html") {
      return send(res, 200, "text/html; charset=utf-8", fs.readFileSync(path.join(WEB_DIR, "index.html")));
    }
    if (route === "/app.js") return send(res, 200, "text/javascript; charset=utf-8", await bundle());
    if (route === "/api/maps") return send(res, 200, "application/json", JSON.stringify(mapList()));
    const m = /^\/api\/maps\/([a-z0-9_]+)$/.exec(route);
    if (m) {
      // Only ids from the index: never a path built from arbitrary input.
      const id = m[1]!;
      if (!loadMapIndex().some((x) => x.id === id)) return send(res, 404, "text/plain", `Unknown map ${id}`);
      return send(res, 200, "application/json", fs.readFileSync(path.join(MAPS_DIR, `${id}.json`)));
    }
    send(res, 404, "text/plain", "Not found");
  } catch (err) {
    console.error(err);
    send(res, 500, "text/plain", (err as Error).message);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Deadswitch Combat Operation Generator: http://${HOST}:${PORT}/  (Ctrl+C to stop)`);
});
