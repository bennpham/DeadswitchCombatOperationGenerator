// Browser side of the web UI (cli/web.ts serves it bundled as /app.js). Reads the form, runs the
// pure generator from src/, shows the preview and briefing, and downloads the op JSON.

import { ENEMY_FACTIONS } from "../src/catalog/factions";
import { GAME_VERSION } from "../src/catalog/items.generated";
import type { DscMap } from "../src/core/types";
import { operationFileName, previewMarkers, previewTitle, summaryLines } from "../src/describe";
import { type GenerateResult, generateOperation } from "../src/generate";
import { MAX_AMBUSHES } from "../src/ops/ambushes";
import { OPTION_CHOICES, OPTION_DEFAULTS, type OptionKey, type OptionValues, cliCommand, mapForSeed, parseOptions } from "../src/options";
import { renderSvg } from "../src/preview/svg";
import { validateOperation } from "../src/validate";

interface MapEntry {
  id: string;
  name: string;
  hidden: boolean;
  /** In the pool "Random" picks from. */
  random: boolean;
}

const STORAGE_KEY = "dsc-opgen-options";
const OPTION_KEYS = Object.keys(OPTION_DEFAULTS) as OptionKey[];

const LABELS: Record<string, Record<string, string>> = {
  mission: {
    random: "Random",
    elimination: "Elimination",
    hostage: "Hostage rescue",
    assassination: "Assassination (VIP)",
    sabotage: "Sabotage (plant bombs)",
  },
  difficulty: { "1": "1 – Easy", "2": "2", "3": "3 – Normal", "4": "4", "5": "5 – Brutal" },
  faction: { random: "Random", ...Object.fromEntries(ENEMY_FACTIONS.map((f) => [f.id, f.label])) },
  side: { random: "Random", left: "Left", right: "Right" },
  reinforcements: {
    grab: "On objective",
    zone: "Zone at objective",
    off: "Off",
  },
  ambushes: { auto: "Auto", "0": "None" },
  time: { day: "Day (map's own)", dusk: "Dusk", blackout: "Blackout (bring NVG)", random: "Random" },
  weather: { map: "Map's own", random: "Random" },
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>("form");
const status = $("status");
const preview = $("preview");
const summary = $("summary");
const cli = $("cli");
const field = (key: OptionKey) => form.elements.namedItem(key) as HTMLInputElement | HTMLSelectElement;
const seedInput = $<HTMLInputElement>("seed");

const mapCache = new Map<string, DscMap>();
let maps: MapEntry[] = [];
let last: { result: GenerateResult; svg: string; options: OptionValues } | null = null;

void start();

async function start(): Promise<void> {
  const index = (await fetchJson("/api/maps")) as { gameVersion: string; maps: MapEntry[] };
  maps = index.maps;
  $("version").textContent = `game ${index.gameVersion}` + (index.gameVersion !== GAME_VERSION ? ` (catalog from ${GAME_VERSION}: run npm run scan)` : "");

  for (const [key, choices] of Object.entries(OPTION_CHOICES)) fillSelect(key, choices);
  fillSelect("ambushes", ["auto", ...Array.from({ length: MAX_AMBUSHES + 1 }, (_, i) => String(i))]);
  fillMaps();
  writeForm({ ...OPTION_DEFAULTS, ...loadSaved() });
  seedInput.value = String(randomSeed());

  form.addEventListener("input", () => {
    syncRelevance();
    saveOptions();
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void run();
  });
  $("reroll").addEventListener("click", () => {
    seedInput.value = String(randomSeed());
  });
  $("new").addEventListener("click", () => {
    seedInput.value = String(randomSeed());
    void run();
  });
  $("reset").addEventListener("click", () => {
    writeForm(OPTION_DEFAULTS);
    saveOptions();
  });
  $("download").addEventListener("click", () => {
    if (last) download(`${operationFileName(last.result.summary)}.json`, JSON.stringify(last.result.envelope), "application/json");
  });
  $("download-svg").addEventListener("click", () => {
    if (last) download(`${operationFileName(last.result.summary)}.svg`, last.svg, "image/svg+xml");
  });
  $("copy-cli").addEventListener("click", () => {
    if (last) void navigator.clipboard.writeText(cliCommand(last.options, last.result.summary.seed)).then(() => setStatus("CLI command copied.", "ok"));
  });
  $<HTMLSelectElement>("zoom").addEventListener("change", applyZoom);
  syncRelevance();
  await run();
}

async function run(): Promise<void> {
  const options = readForm();
  for (const key of OPTION_KEYS) field(key).closest(".row")?.classList.remove("invalid");
  const parsed = parseOptions(options);
  const seed = Number(seedInput.value);
  const problems: string[] = [];
  if (!parsed.ok) {
    for (const e of parsed.errors) {
      field(e.key).closest(".row")?.classList.add("invalid");
      problems.push(`${labelOf(e.key)} ${e.message}`);
    }
  }
  if (!/^\s*-?\d+\s*$/.test(seedInput.value) || !Number.isSafeInteger(seed)) problems.push("Seed must be a whole number");
  if (problems.length > 0 || !parsed.ok) return setStatus(problems.join("\n"), "error");

  setBusy(true);
  setStatus("Generating…");
  // Let the status paint before the (synchronous) generator runs.
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  try {
    const pool = maps.filter((m) => m.random).map((m) => m.id);
    const mapId = parsed.map === "random" ? mapForSeed(pool, seed) : parsed.map;
    const result = generateOperation({
      ...parsed.params,
      map: await loadMap(mapId),
      seed,
      date: new Date().toISOString(),
      gameVersion: GAME_VERSION,
    });
    const errors = validateOperation(result.envelope, result.analysis, result.placements, result.spawnPoints);
    const svg = renderSvg(result.envelope.data.map, result.analysis, {
      markers: previewMarkers(result),
      playerSpawn: result.envelope.data.player.position,
      title: previewTitle(result.summary),
    });
    preview.innerHTML = svg;
    applyZoom();
    summary.textContent = summaryLines(result.summary).join("\n");
    cli.textContent = cliCommand(options, seed);
    if (errors.length > 0) {
      last = null;
      setStatus(`Seed ${seed} on ${mapId} failed validation (please report it):\n  ${errors.join("\n  ")}`, "error");
    } else {
      last = { result, svg, options };
      setStatus(`${result.summary.name} ready.`, "ok");
    }
  } catch (err) {
    last = null;
    setStatus(`Seed ${seed}: ${(err as Error).message}. Try another seed or map.`, "error");
  } finally {
    setBusy(false);
  }
}

async function loadMap(id: string): Promise<DscMap> {
  let map = mapCache.get(id);
  if (!map) {
    map = (await fetchJson(`/api/maps/${encodeURIComponent(id)}`)) as DscMap;
    mapCache.set(id, map);
  }
  return map;
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status} ${await res.text()}`);
  return res.json();
}

function fillSelect(key: string, values: readonly string[]): void {
  const select = form.elements.namedItem(key);
  if (!(select instanceof HTMLSelectElement)) return;
  select.replaceChildren(...values.map((v) => new Option(LABELS[key]?.[v] ?? capitalize(v), v)));
}

function fillMaps(): void {
  const select = field("map") as HTMLSelectElement;
  const listed = maps.filter((m) => !m.hidden);
  const hidden = maps.filter((m) => m.hidden);
  const option = (m: MapEntry) => new Option(`${m.name}${m.random ? "" : " (not in Random)"}`, m.id);
  const group = (label: string, list: MapEntry[]) => {
    const g = document.createElement("optgroup");
    g.label = label;
    g.append(...list.map(option));
    return g;
  };
  select.replaceChildren(new Option("Random (seed picks)", "random"), group("Maps", listed), ...(hidden.length ? [group("Hidden in game", hidden)] : []));
}

function readForm(): OptionValues {
  const out = { ...OPTION_DEFAULTS };
  for (const key of OPTION_KEYS) {
    const el = field(key);
    if (key === "respawns") out.respawns = (el as HTMLInputElement).checked;
    else (out as Record<string, unknown>)[key] = el.value.trim();
  }
  return out;
}

function writeForm(v: Partial<OptionValues>): void {
  for (const key of OPTION_KEYS) {
    const value = v[key];
    if (value === undefined) continue;
    const el = field(key);
    if (key === "respawns") (el as HTMLInputElement).checked = value === true;
    else {
      el.value = String(value);
      // A saved value that no longer exists (e.g. a removed map) falls back to the default.
      if (el instanceof HTMLSelectElement && el.value !== value) el.value = String(OPTION_DEFAULTS[key]);
    }
  }
  syncRelevance();
}

/** Dim the options the chosen mission ignores (all stay usable with Random). */
function syncRelevance(): void {
  const mission = field("mission").value;
  for (const row of form.querySelectorAll<HTMLElement>(".row[data-for]")) {
    const forMissions = row.dataset.for!.split(" ");
    row.classList.toggle("off", mission !== "random" && !forMissions.includes(mission));
  }
}

function saveOptions(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(readForm()));
  } catch {
    // Storage off (private mode): options just aren't remembered.
  }
}

function loadSaved(): Partial<OptionValues> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    if (!saved || typeof saved !== "object") return {};
    const out: Partial<OptionValues> = {};
    for (const key of OPTION_KEYS) {
      const value = (saved as Record<string, unknown>)[key];
      if (typeof value === typeof OPTION_DEFAULTS[key]) (out as Record<string, unknown>)[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

function applyZoom(): void {
  const zoom = $<HTMLSelectElement>("zoom").value;
  preview.classList.toggle("fit", zoom === "fit");
  const svg = preview.querySelector("svg");
  if (!svg) return;
  if (zoom === "fit") {
    svg.style.width = "";
    svg.style.height = "";
  } else {
    const w = Number(svg.getAttribute("width"));
    const h = Number(svg.getAttribute("height"));
    svg.style.width = `${w * Number(zoom)}px`;
    svg.style.height = `${h * Number(zoom)}px`;
  }
}

function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function setStatus(text: string, kind: "ok" | "error" | "" = ""): void {
  status.textContent = text;
  status.className = kind;
}

function setBusy(busy: boolean): void {
  for (const id of ["generate", "new"]) $<HTMLButtonElement>(id).disabled = busy;
  for (const id of ["download", "download-svg", "copy-cli"]) $<HTMLButtonElement>(id).disabled = busy || !last;
}

function labelOf(key: OptionKey): string {
  return form.querySelector(`label[for="${key}"]`)?.textContent ?? key;
}

function randomSeed(): number {
  return 1 + Math.floor(Math.random() * (2 ** 31 - 1));
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
