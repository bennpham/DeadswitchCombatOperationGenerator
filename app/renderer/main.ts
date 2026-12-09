// The app window. Reads the form, runs the pure generator from src/, shows the preview and
// briefing, and saves the op JSON. Maps and saving go through window.api (app/preload, app/main).

import { ENEMY_FACTIONS } from "../../src/catalog/factions";
import { GAME_VERSION } from "../../src/catalog/items.generated";
import type { DscMap } from "../../src/core/types";
import { operationFileName, previewMarkers, previewTitle, summaryLines } from "../../src/describe";
import { advancedView, duplicateUnit, editPlayer, editUnit, removeUnit } from "../../src/edit";
import { type GenerateResult, generateOperation } from "../../src/generate";
import { MAX_AMBUSHES } from "../../src/ops/ambushes";
import { OPTION_CHOICES, OPTION_DEFAULTS, type OptionKey, type OptionValues, cliCommand, mapForSeed, parseOptions } from "../../src/options";
import { renderSvg } from "../../src/preview/svg";
import { nearestReachableSpot } from "../../src/map/pick";
import { pasteTriggers, replaceTrigger } from "../../src/triggers/paste";
import { linkObject, nearestObject, placeLinked, unlinkObject } from "../../src/triggers/links";
import { addAction, addTrigger, editAction, editTrigger, moveAction, moveStep, removeAction, removeTrigger } from "../../src/triggers/edit";
import { convertToMission } from "../../src/triggers/mission";
import { addRecipe } from "../../src/triggers/recipes";
import { triggerWarnings, validateOperation } from "../../src/validate";
import type { GameInfo, MapEntry, RendererApi } from "../shared/ipc";
import { renderAdvanced } from "./advanced";

declare global {
  interface Window {
    api: RendererApi;
  }
}
const api = window.api;

const STORAGE_KEY = "dsc-opgen-options";
/** Ids of the form sections the user has opened or closed away from the page's default. */
const SECTIONS_KEY = "dsc-opgen-closed-sections";
const OPTION_KEYS = Object.keys(OPTION_DEFAULTS) as OptionKey[];

const LABELS: Record<string, Record<string, string>> = {
  mission: {
    random: "Random",
    elimination: "Elimination",
    hostage: "Hostage rescue",
    assassination: "Assassination (VIP)",
    sabotage: "Sabotage (plant bombs)",
    mission: "Mission",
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
const field = (key: OptionKey) => form.elements.namedItem(key) as HTMLInputElement | HTMLSelectElement;
const seedInput = $<HTMLInputElement>("seed");

const mapCache = new Map<string, DscMap>();
let game: GameInfo | null = null;
let maps: MapEntry[] = [];
/** The op on screen (hand edits included); null when generating failed. */
let last: { result: GenerateResult; svg: string; options: OptionValues } | null = null;
let lastSaved: string | null = null;
/** The op as generated, before hand edits (Revert goes back to it). */
let original: GenerateResult | null = null;
/** Results before each hand edit, for Undo. */
let undoStack: GenerateResult[] = [];
/** The result last saved as an op file (so Generate only asks when edits would be lost). */
let savedResult: GenerateResult | null = null;
/** A floor point picked on the preview (Advanced tab), where new triggers go. */
let picked: { x: number; y: number } | null = null;
/** How far (map px) from a reachable floor a click on the preview may land. */
const PICK_RANGE = 600;

void start();

async function start(): Promise<void> {
  for (const [key, choices] of Object.entries(OPTION_CHOICES)) fillSelect(key, choices);
  fillSelect("ambushes", ["auto", ...Array.from({ length: MAX_AMBUSHES + 1 }, (_, i) => String(i))]);
  const init = await api.init();
  setGame(init.game);
  writeForm({ ...OPTION_DEFAULTS, ...loadSaved() });
  seedInput.value = String(randomSeed());
  restoreSections();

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
    if (!confirmDiscard()) return;
    seedInput.value = String(randomSeed());
    void run(true);
  });
  $("tab-basic").addEventListener("click", () => showTab("basic"));
  $("tab-advanced").addEventListener("click", () => showTab("advanced"));
  $("undo").addEventListener("click", undo);
  $("revert").addEventListener("click", () => {
    if (original && last && last.result !== original) applyEdit(() => original!, "Reverted to the op as generated");
  });
  preview.addEventListener("click", (e) => pickAt(e));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && picked) setPicked(null);
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !typing && undoStack.length > 0) {
      e.preventDefault();
      undo();
    }
  });
  $("reset").addEventListener("click", () => {
    writeForm(OPTION_DEFAULTS);
    saveOptions();
  });
  $("download").addEventListener("click", () => {
    if (last) void save(`${fileBase(last.result)}.json`, JSON.stringify(last.result.envelope), "json", last.result);
  });
  $("download-svg").addEventListener("click", () => {
    if (last) void save(`${fileBase(last.result)}.svg`, last.svg, "svg");
  });
  $("show-saved").addEventListener("click", () => {
    if (lastSaved) void api.showInFolder(lastSaved);
  });
  $("copy-cli").addEventListener("click", () => {
    if (!last) return;
    const edited = Boolean(last.result.summary.edits);
    void navigator.clipboard
      .writeText(cliCommand(last.options, last.result.summary.seed))
      .then(() => setStatus(edited ? "CLI command copied. It remakes the op as generated, without your hand edits." : "CLI command copied.", "ok"));
  });
  $("pick-game").addEventListener("click", () => {
    void api.pickGameFolder().then((r) => {
      if (!r.ok) return setStatus(r.message, game ? "" : "error");
      setGame(r.game);
      writeForm(readForm());
      void run();
    });
  });
  $<HTMLSelectElement>("zoom").addEventListener("change", applyZoom);
  syncRelevance();
  // Always opens on Basic: the Advanced tab is for after generating.
  showTab("basic");
  try {
    localStorage.removeItem("dsc-opgen-tab"); // remembered by earlier versions
  } catch {
    // Storage off: nothing to clear.
  }
  drawAdvanced();

  if (game) await run();
  else {
    setStatus(
      (init.gameError ?? "Deadswitch Combat wasn't found in the usual Steam or itch.io folders.") +
        '\nClick "Game folder…" (top right) and choose its install folder: steamapps/common/Deadswitch Combat, or the folder you unzipped the itch.io build into. The maps are read from there, read-only (the itch.io build has none on disk, so they are read from the online game it plays).',
      "error",
    );
  }
}

/** Use this install's maps (null = none found yet). */
function setGame(g: GameInfo | null): void {
  game = g;
  maps = g?.maps ?? [];
  mapCache.clear();
  $("game-path").textContent = g ? g.path + (g.online ? " (maps from the online game)" : "") : "Game not found";
  $("game-path").title = g?.online ? `Where the maps are read from (read-only): ${g.online}` : "Where the maps are read from (read-only)";
  // The item list is built into the app; a newer game may have weapons it doesn't know yet.
  $("version").textContent = g ? `game ${g.version}` + (g.version !== GAME_VERSION ? ` · item list from ${GAME_VERSION}` : "") : "";
  fillMaps();
  setBusy(false);
}

async function run(confirmed = false): Promise<void> {
  if (!confirmed && !confirmDiscard()) return;
  const options = activeOptions();
  for (const key of OPTION_KEYS) field(key).closest(".row")?.classList.remove("invalid");
  const parsed = parseOptions(options);
  const seed = Number(seedInput.value);
  const problems: string[] = [];
  if (!parsed.ok) {
    for (const e of parsed.errors) {
      field(e.key).closest(".row")?.classList.add("invalid");
      // Open every section around the field (a sub-section sits inside another).
      for (let d = field(e.key).closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
      problems.push(`${labelOf(e.key)} ${e.message}`);
    }
  }
  if (!/^\s*-?\d+\s*$/.test(seedInput.value) || !Number.isSafeInteger(seed)) problems.push("Seed must be a whole number");
  if (!game) problems.push('Choose the game folder first ("Game folder…", top right)');
  if (!parsed.ok) showTab("basic");
  if (problems.length > 0 || !parsed.ok || !game) return setStatus(problems.join("\n"), "error");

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
      // The installed game's version, as the editor would write it.
      gameVersion: game.version,
    });
    const errors = validateOperation(result.envelope, result.analysis, result.placements, result.spawnPoints);
    undoStack = [];
    savedResult = null;
    picked = null;
    if (errors.length > 0) {
      display(result, options, false);
      last = null;
      original = null;
      setStatus(`Seed ${seed} on ${mapId} failed validation (please report it):\n  ${errors.join("\n  ")}`, "error");
    } else {
      original = result;
      display(result, options, false);
      setStatus(`${result.summary.name} ready.`, "ok");
    }
  } catch (err) {
    last = null;
    original = null;
    undoStack = [];
    setStatus(`Seed ${seed}: ${(err as Error).message}. Try another seed or map.`, "error");
  } finally {
    drawAdvanced();
    setBusy(false);
  }
}

/** Show an op: preview (keeping the view where it was, for edits), briefing and Advanced tab. */
function display(result: GenerateResult, options: OptionValues, keepView: boolean): void {
  const svg = renderSvg(result.envelope.data.map, result.analysis, {
    markers: previewMarkers(result),
    playerSpawn: result.envelope.data.player.position,
    title: previewTitle(result.summary),
  });
  const { scrollLeft, scrollTop } = preview;
  preview.innerHTML = svg;
  drawPicked(result.envelope.data.map.bounds);
  applyZoom();
  if (keepView) {
    preview.scrollLeft = scrollLeft;
    preview.scrollTop = scrollTop;
  } else centerOn(result.envelope.data.map.bounds, result.envelope.data.player.position);
  summary.textContent = summaryLines(result.summary).join("\n");
  last = { result, svg, options };
  drawAdvanced();
  setBusy(false);
}

/**
 * Apply one hand edit (a src/edit.ts call) to the op on screen. The result must still pass the
 * validator, or the edit is dropped and the problem shown.
 */
/** Make a hand edit, validated; true when it went in. */
function applyEdit(change: (r: GenerateResult) => GenerateResult, what: string): boolean {
  if (!last) return false;
  let next: GenerateResult;
  try {
    next = change(last.result);
  } catch (err) {
    drawAdvanced(); // put the controls back to what the op has
    setStatus(`Not changed: ${(err as Error).message}.`, "error");
    return false;
  }
  const errors = validateOperation(next.envelope, next.analysis, next.placements, next.spawnPoints);
  if (errors.length > 0) {
    drawAdvanced();
    setStatus(`Not changed, that would break the op:\n  ${errors.join("\n  ")}`, "error");
    return false;
  }
  undoStack.push(last.result);
  display(next, last.options, true);
  const warnings = triggerWarnings(next.envelope);
  setStatus(warnings.length ? `${what}. Not yet proven in game (playtest it):\n  ${warnings.join("\n  ")}` : `${what}.`, "ok");
  return true;
}

function undo(): void {
  const prev = undoStack.pop();
  if (!prev || !last) return;
  display(prev, last.options, true);
  setStatus("Undone.", "ok");
}

function drawAdvanced(): void {
  const edits = last?.result.summary.edits ?? 0;
  $("edits-badge").textContent = edits ? `● ${edits}` : "";
  $("tab-advanced").title = edits ? `${edits} hand edit(s)` : "What was rolled, unit by unit, to hand-edit";
  renderAdvanced($("advanced"), last ? advancedView(last.result) : null, picked, {
    player: (patch) => applyEdit((r) => editPlayer(r, patch), "Player loadout changed"),
    unit: (ref, patch, what) => applyEdit((r) => editUnit(r, ref, patch), what),
    remove: (ref, what) => applyEdit((r) => removeUnit(r, ref), what),
    duplicate: (ref, what) => applyEdit((r) => duplicateUnit(r, ref), what),
    removeTrigger: (id, what) => applyEdit((r) => removeTrigger(r, id), what),
    clearPick: () => setPicked(null),
    addRecipe: (id, values, what) => applyEdit((r) => addRecipe(r, id, values, picked ?? undefined), what),
    redraw: () => drawAdvanced(),
    moveStep: (id, by, what) => applyEdit((r) => moveStep(r, id, by), what),
    addTrigger: (what) => applyEdit((r) => addTrigger(r), what),
    editTrigger: (id, patch, what) => applyEdit((r) => editTrigger(r, id, patch), what),
    addAction: (id, action, fields, delay, what) => applyEdit((r) => addAction(r, id, action, fields, delay), what),
    editAction: (id, index, patch, what) => applyEdit((r) => editAction(r, id, index, patch), what),
    moveAction: (id, index, by, what) => applyEdit((r) => moveAction(r, id, index, by), what),
    removeAction: (id, index, what) => applyEdit((r) => removeAction(r, id, index), what),
    pasteTriggers: (text, what) => applyEdit((r) => pasteTriggers(r, text).result, what),
    replaceTrigger: (id, text, what) => applyEdit((r) => replaceTrigger(r, id, text), what),
    linkObject: (objectId, key, triggerId, what) => applyEdit((r) => linkObject(r, objectId, key, triggerId), what),
    unlinkObject: (objectId, key, what) => applyEdit((r) => unlinkObject(r, objectId, key), what),
    placeLinked: (triggerId, kind, at, label, what) => applyEdit((r) => placeLinked(r, triggerId, kind, at, label), what),
    nearestObject: (p) => (last ? nearestObject(last.result, p) : undefined),
    status: (text) => setStatus(text, "error"),
    convertToMission: () => applyEdit((r) => convertToMission(r), "Now a scripted mission: it ends only by its triggers (to start with, a win when every enemy is dead)"),
    locate: (p) => {
      if (last) centerOn(last.result.envelope.data.map.bounds, p);
    },
  });
}

function showTab(tab: "basic" | "advanced"): void {
  const advanced = tab === "advanced";
  form.hidden = advanced;
  $("advanced").hidden = !advanced;
  preview.classList.toggle("pick", advanced);
  $("main").classList.toggle("wide", advanced);
  $("tab-basic").classList.toggle("active", !advanced);
  $("tab-advanced").classList.toggle("active", advanced);
}

/** True when there are no unsaved hand edits, or the user agrees to lose them. */
function confirmDiscard(): boolean {
  if (!last?.result.summary.edits || last.result === savedResult) return true;
  return confirm("Generating a new operation discards your hand edits (they aren't saved). Continue?");
}

function fileBase(r: GenerateResult): string {
  return operationFileName(r.summary) + (r.summary.edits ? "_edited" : "");
}

async function save(name: string, text: string, kind: "json" | "svg", result?: GenerateResult): Promise<void> {
  const r = await api.saveFile({ name, text, kind });
  if (!r.ok) return setStatus(r.message, r.message === "Save cancelled." ? "" : "error");
  lastSaved = r.path;
  if (result) savedResult = result;
  $("show-saved").hidden = false;
  setStatus(`Saved ${r.path}` + (kind === "json" ? " · open it with the editor's Load File." : ""), "ok");
}

async function loadMap(id: string): Promise<DscMap> {
  let map = mapCache.get(id);
  if (!map) {
    map = await api.loadMap(id);
    mapCache.set(id, map);
  }
  return map;
}

function fillSelect(key: string, values: readonly string[]): void {
  const select = form.elements.namedItem(key);
  if (!(select instanceof HTMLSelectElement)) return;
  select.replaceChildren(...values.map((v) => new Option(LABELS[key]?.[v] ?? capitalize(v), v)));
}

function fillMaps(): void {
  const select = field("map") as HTMLSelectElement;
  const current = select.value;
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
  select.value = current;
  if (select.value !== current) select.value = "random";
}

function readForm(): OptionValues {
  const out = { ...OPTION_DEFAULTS };
  for (const key of OPTION_KEYS) {
    out[key] = field(key).value.trim();
  }
  return out;
}

function writeForm(v: Partial<OptionValues>): void {
  for (const key of OPTION_KEYS) {
    const value = v[key];
    if (value === undefined) continue;
    const el = field(key);
    el.value = value;
    // A saved value that no longer exists (e.g. a removed map) falls back to the default.
    if (el instanceof HTMLSelectElement && el.value !== value) el.value = OPTION_DEFAULTS[key];
  }
  syncRelevance();
}

/** Hide the options the chosen mission ignores (all show with Random, which never picks Mission). */
function syncRelevance(): void {
  const mission = field("mission").value;
  for (const row of form.querySelectorAll<HTMLElement>(".row[data-for]")) {
    const fits = row.dataset.for!.split(" ").includes(mission);
    row.hidden = !fits && (mission !== "random" || row.dataset.for === "mission");
  }
}

/**
 * The form's options, with hidden ones at their defaults. A hidden option only matters to other
 * missions, so the op is the same; this keeps the CLI command short and a stale value in a
 * hidden field from blocking Generate. The form itself keeps the value for when it shows again.
 */
function activeOptions(): OptionValues {
  const out = readForm();
  for (const key of OPTION_KEYS) {
    if (field(key).closest<HTMLElement>(".row")?.hidden) out[key] = OPTION_DEFAULTS[key];
  }
  return out;
}

/**
 * Remember which form sections the user opened or closed. Stored: the ids whose state differs from
 * the page's default (the `open` attribute), so sections that start closed, like the multipliers,
 * are remembered when opened, and older saves (a list of closed sections) still read the same.
 */
function restoreSections(): void {
  const sections = [...form.querySelectorAll<HTMLDetailsElement>("details.section")];
  const defaults = new Map(sections.map((d) => [d, d.open]));
  let flipped: unknown = [];
  try {
    flipped = JSON.parse(localStorage.getItem(SECTIONS_KEY) ?? "[]");
  } catch {
    // Unreadable: every section at its default.
  }
  for (const d of sections) {
    if (Array.isArray(flipped) && flipped.includes(d.id)) d.open = !defaults.get(d);
    d.addEventListener("toggle", () => {
      try {
        localStorage.setItem(SECTIONS_KEY, JSON.stringify(sections.filter((x) => x.open !== defaults.get(x)).map((x) => x.id)));
      } catch {
        // Storage off: not remembered.
      }
    });
  }
}

function saveOptions(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(readForm()));
  } catch {
    // Storage off: options just aren't remembered.
  }
}

function loadSaved(): Partial<OptionValues> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    if (!saved || typeof saved !== "object") return {};
    const out: Partial<OptionValues> = {};
    for (const key of OPTION_KEYS) {
      const value = (saved as Record<string, unknown>)[key];
      if (typeof value === "string") out[key] = value;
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

/**
 * On the Advanced tab, a click on the preview picks the reachable floor point nearest to it: new
 * triggers (recipes) go there.
 */
function pickAt(e: MouseEvent): void {
  const svg = preview.querySelector("svg");
  if (!last || !svg || $("advanced").hidden) return;
  const { bounds } = last.result.envelope.data.map;
  const box = svg.getBoundingClientRect();
  const k = box.width / bounds.width;
  const p = { x: (e.clientX - box.left) / k - bounds.width / 2, y: (e.clientY - box.top) / k - bounds.height / 2 };
  const spot = nearestReachableSpot(last.result.analysis, p, PICK_RANGE);
  if (!spot) return setStatus("No floor a player can reach near there. Click closer to a green line.", "error");
  setPicked({ x: Math.round(spot.x), y: Math.round(spot.surfaceY) });
  setStatus(`Picked a floor point at (${picked!.x}, ${picked!.y}). New triggers go there; Esc clears it.`, "ok");
}

function setPicked(p: { x: number; y: number } | null): void {
  picked = p;
  if (last) drawPicked(last.result.envelope.data.map.bounds);
  drawAdvanced();
}

/** The picked point as a cross on the preview. */
function drawPicked(bounds: { width: number; height: number }): void {
  const svg = preview.querySelector("svg");
  svg?.querySelector("#picked")?.remove();
  if (!svg || !picked) return;
  const k = Number(svg.getAttribute("width")) / bounds.width;
  const x = (picked.x + bounds.width / 2) * k;
  const y = (picked.y + bounds.height / 2) * k;
  const ns = "http://www.w3.org/2000/svg";
  const g = document.createElementNS(ns, "g");
  g.id = "picked";
  for (const [x1, y1, x2, y2] of [[x - 9, y, x + 9, y], [x, y - 9, x, y + 9]]) {
    const line = document.createElementNS(ns, "line");
    for (const [a, v] of Object.entries({ x1, y1, x2, y2 })) line.setAttribute(a, String(v));
    line.setAttribute("stroke", "#00e5ff");
    line.setAttribute("stroke-width", "2.5");
    g.append(line);
  }
  const ring = document.createElementNS(ns, "circle");
  for (const [a, v] of Object.entries({ cx: x, cy: y, r: 6, fill: "none", stroke: "#00e5ff", "stroke-width": 2 })) ring.setAttribute(a, String(v));
  g.append(ring);
  svg.append(g);
}

/** Scroll the preview so a map point (origin at the map centre) is in the middle of the view. */
function centerOn(bounds: { width: number; height: number }, p: { x: number; y: number }): void {
  const svg = preview.querySelector("svg");
  if (!svg) return;
  const k = svg.getBoundingClientRect().width / bounds.width;
  preview.scrollLeft = (p.x + bounds.width / 2) * k - preview.clientWidth / 2;
  preview.scrollTop = (p.y + bounds.height / 2) * k - preview.clientHeight / 2;
}

function setStatus(text: string, kind: "ok" | "error" | "" = ""): void {
  status.textContent = text;
  status.className = kind;
}

function setBusy(busy: boolean): void {
  for (const id of ["generate", "new"]) $<HTMLButtonElement>(id).disabled = busy || !game;
  for (const id of ["download", "download-svg", "copy-cli"]) $<HTMLButtonElement>(id).disabled = busy || !last;
  $<HTMLButtonElement>("undo").disabled = busy || !last || undoStack.length === 0;
  $<HTMLButtonElement>("revert").disabled = busy || !last || !original || last.result === original;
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
