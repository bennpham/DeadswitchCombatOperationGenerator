// The Advanced tab: what the generator rolled, unit by unit, with controls to change it. Draws
// from advancedView (src/edit.ts) and reports changes through the handlers; main.ts applies them
// with the src/edit.ts functions, validates and redraws.

import type { Loadout, Vec2 } from "../../src/core/types";
import {
  type AdvancedView,
  MELEE_GROUP,
  type PlayerPatch,
  PLAYER_CHOICES,
  ALLY_TYPE_GROUPS,
  ENEMY_TYPE_GROUPS,
  LOOK_GROUPS,
  UNIT_GRENADES,
  UNIT_MELEE,
  type UnitPatch,
  type UnitRef,
  type UnitView,
  WEAPON_GROUPS,
} from "../../src/edit";
import type { ParamValue } from "../../src/triggers/recipes";
import type { ActionPatch, TriggerPatch } from "../../src/triggers/edit";
import type { RawField } from "../../src/triggers/fields";
import type { LinkKey } from "../../src/triggers/catalog";
import type { PlaceKind } from "../../src/triggers/links";
import { triggerSection } from "./triggers";

export interface AdvancedHandlers {
  player(patch: PlayerPatch): void;
  unit(ref: UnitRef, patch: UnitPatch, what: string): void;
  remove(ref: UnitRef, what: string): void;
  duplicate(ref: UnitRef, what: string): void;
  removeTrigger(id: string, what: string): void;
  addRecipe(id: string, values: Record<string, ParamValue>, what: string): void;
  convertToMission(): void;
  moveStep(id: string, by: -1 | 1, what: string): void;
  addTrigger(what: string): void;
  editTrigger(id: string, patch: TriggerPatch, what: string): void;
  addAction(triggerId: string, action: string, fields: Record<string, RawField>, delay: number, what: string): void;
  editAction(triggerId: string, index: number, patch: ActionPatch, what: string): void;
  moveAction(triggerId: string, index: number, by: -1 | 1, what: string): void;
  removeAction(triggerId: string, index: number, what: string): void;
  /** True when the paste went in. */
  pasteTriggers(text: string, what: string): boolean;
  replaceTrigger(id: string, text: string, what: string): void;
  linkObject(objectId: string, key: LinkKey, triggerId: string, what: string): void;
  unlinkObject(objectId: string, key: LinkKey, what: string): void;
  placeLinked(triggerId: string, kind: PlaceKind, at: Vec2 | undefined, label: string, what: string): void;
  /** The object nearest a map point, if one is close. */
  nearestObject(p: Vec2): { id: string } | undefined;
  /** Show a note in the status line (not an edit). */
  status(text: string): void;
  /** Forget the point picked on the preview. */
  clearPick(): void;
  /** Draw the tab again (after a change that isn't an edit, like picking a recipe). */
  redraw(): void;
  /** Scroll the preview to a map point. */
  locate(p: Vec2): void;
}

/** Sections the user closed and unit cards they opened, kept across redraws (by key). */
const closedGroups = new Set<string>();
const openCards = new Set<string>();

/** A plain value, or a labelled group of values (each a value, or a value with its own text). */
type Choice = string | { label: string; ids: readonly (string | { id: string; label: string })[] };

/** The text a type id shows as ("juggernaut" -> "Juggernaut"); enemies and allies share some ids. */
const labelsOf = (groups: typeof ENEMY_TYPE_GROUPS) => new Map(groups.flatMap((g) => g.ids.map((t) => [t.id, t.label] as const)));
const ENEMY_TYPE_LABELS = labelsOf(ENEMY_TYPE_GROUPS);
const ALLY_TYPE_LABELS = labelsOf(ALLY_TYPE_GROUPS);
const LOOK_LABELS = labelsOf(LOOK_GROUPS);
const typeLabel = (u: UnitView, id: string) => (u.kind === "ally" ? ALLY_TYPE_LABELS : ENEMY_TYPE_LABELS).get(id) ?? id;

const KIND_LABEL: Record<UnitView["kind"], string> = {
  soldier: "soldier",
  heavy: "heavy",
  boss: "boss",
  vip: "VIP",
  zombie: "zombie",
  animal: "animal",
  turret: "turret",
  drone: "drone",
  ally: "ally",
};

export function renderAdvanced(root: HTMLElement, view: AdvancedView | null, picked: Vec2 | null, h: AdvancedHandlers): void {
  if (!view) {
    root.replaceChildren(el("p", { class: "hint" }, "Generate an operation first. Its player loadout, enemies, VIP, waves and allies show up here to edit."));
    return;
  }
  root.replaceChildren(
    el(
      "p",
      { class: "hint adv-intro" },
      "Hand-edit what was rolled. Edits change this op only: Save writes them, Generate starts over. ⧉ duplicates a unit next to itself, ✕ removes it. Triggers (at the bottom) are the op's scripting: what happens when.",
    ),
    playerSection(view.player, h),
    ...view.groups.map((g) => {
      const section = group(g.id, `${g.title} (${g.units.length})`, [
        ...(g.note ? [el("p", { class: "hint group-note" }, g.note)] : []),
        ...(g.units.length ? g.units.map((u) => unitCard(u, h)) : [el("p", { class: "hint group-note" }, "None.")]),
      ]);
      return section;
    }),
    triggerSection(view, picked, h),
  );
}

function playerSection(lo: Loadout, h: AdvancedHandlers): HTMLElement {
  const gun = (slot: "primary" | "secondary") =>
    row(slot === "primary" ? "Primary" : "Secondary", select(WEAPON_GROUPS, lo[slot]?.id ?? "", { empty: "(none)" }, (v) => h.player({ [slot]: v || null })));
  return group("player", "Player loadout", [
    gun("primary"),
    gun("secondary"),
    row("Melee", select(PLAYER_CHOICES.melee, lo.melee?.id ?? "", { empty: "(none)" }, (v) => h.player({ melee: v || null }))),
    row("Grenade", select(PLAYER_CHOICES.grenade, lo.grenade ?? "", { empty: "(none)" }, (v) => h.player({ grenade: v || null }))),
    row("Equipment", select(PLAYER_CHOICES.equipment, lo.equipment ?? "", { empty: "(none)" }, (v) => h.player({ equipment: v || null }))),
  ]);
}

function unitCard(u: UnitView, h: AdvancedHandlers): HTMLElement {
  const key = refKey(u.ref);
  const name = `${u.label}${u.kind !== "soldier" && u.label.toLowerCase() !== KIND_LABEL[u.kind].toLowerCase() ? ` (${KIND_LABEL[u.kind]})` : ""}`;
  const facts = [
    u.look !== undefined ? LOOK_LABELS.get(u.look) : "",
    u.weapons?.join(", ") ?? (u.type !== undefined ? typeLabel(u, u.type) : undefined),
    u.botSkill !== null ? `skill ${u.botSkill}` : "",
    u.healthMultiplier !== null && u.healthMultiplier !== 1 ? `health ×${u.healthMultiplier}` : "",
    u.hold ? "holds" : "",
    u.delay !== undefined ? `+${(u.delay / 1000).toFixed(1)} s` : "",
  ].filter(Boolean);

  const card = el("details", { class: "unit" }) as HTMLDetailsElement;
  card.open = openCards.has(key);
  card.addEventListener("toggle", () => {
    if (card.open) {
      openCards.add(key);
      h.locate(u.position);
    } else openCards.delete(key);
  });
  const action = (label: string, title: string, enabled: boolean, run: () => void) => {
    const b = el("button", { type: "button", class: "icon", title }, label) as HTMLButtonElement;
    b.disabled = !enabled;
    b.addEventListener("click", (e) => {
      e.preventDefault(); // don't toggle the card
      e.stopPropagation();
      run();
    });
    return b;
  };
  card.append(
    el(
      "summary",
      {},
      el("span", { class: "unit-name" }, name),
      el("span", { class: "unit-facts" }, facts.join(" · ")),
      el(
        "span",
        { class: "unit-actions" },
        action("⧉", u.ref.at === "spawn" ? "Duplicate: one more from the same spawn point" : "Duplicate: a copy next to it on the same floor", u.duplicable, () =>
          h.duplicate(u.ref, `Duplicated ${u.label}`),
        ),
        action("✕", u.removable ? "Remove" : "The mission needs its VIP", u.removable, () => h.remove(u.ref, `Removed ${u.label}`)),
      ),
    ),
    el("div", { class: "unit-body" }, ...unitFields(u, h)),
  );
  return card;
}

function unitFields(u: UnitView, h: AdvancedHandlers): HTMLElement[] {
  const set = (patch: UnitPatch, what: string) => h.unit(u.ref, patch, `${u.label}: ${what}`);
  const rows: HTMLElement[] = [];
  if (u.type !== undefined) {
    const groups = u.kind === "ally" ? ALLY_TYPE_GROUPS : ENEMY_TYPE_GROUPS;
    const typeSelect = select(groups, u.type, {}, (v) => set({ type: v }, `now a ${typeLabel(u, v)}`));
    typeSelect.title = "A fresh unit of this type in the same place (its loadout and skill are rolled again; health × and hold stay)";
    rows.push(row("Type", typeSelect));
  }
  if (u.look !== undefined) {
    const lookSelect = select(LOOK_GROUPS, u.look, {}, (v) => set({ look: v }, `dressed as ${LOOK_LABELS.get(v) ?? v}`));
    lookSelect.title = "Faction outfit. Weapons stay; a later role change draws this faction's weapons";
    rows.push(row("Look", lookSelect));
  }
  if (u.weapons) {
    const slots = Math.max(2, u.weapons.length);
    for (let i = 0; i < slots; i++) {
      rows.push(
        row(
          i === 0 ? "Weapon 1" : `Weapon ${i + 1}`,
          select(slotChoices(u, i), u.weapons[i] ?? "", i === 0 ? {} : { empty: "(empty)" }, (v) => {
            const weapons = [...u.weapons!];
            weapons[i] = v;
            set({ weapons }, v ? `weapon ${i + 1} → ${v}` : `weapon ${i + 1} emptied`);
          }),
        ),
      );
    }
  }
  if (u.melee !== undefined) rows.push(row("Melee", select(UNIT_MELEE, u.melee, {}, (v) => set({ melee: v }, `melee → ${v}`))));
  if (u.grenade !== null) rows.push(row("Grenade", select(UNIT_GRENADES, u.grenade, {}, (v) => set({ grenade: v }, `grenade → ${v}`))));
  if (u.kind !== "turret" && u.kind !== "drone") {
    rows.push(row("Skill", select(["1", "2", "3", "4", "5"], u.botSkill === null ? "" : String(u.botSkill), u.botSkill === null ? { empty: "(game's)" } : {}, (v) => {
      if (v) set({ botSkill: Number(v) }, `skill → ${v}`);
    })));
  }
  if (u.healthMultiplier !== null) {
    const input = el("input", { inputmode: "decimal", value: String(u.healthMultiplier) }) as HTMLInputElement;
    input.addEventListener("change", () => {
      const n = input.value.trim() === "" ? 1 : Number(input.value);
      set({ healthMultiplier: n }, `health × ${n}`);
    });
    rows.push(row("Health ×", input));
  }
  if (u.hold !== undefined) {
    const box = el("input", { type: "checkbox" }) as HTMLInputElement;
    box.checked = u.hold;
    box.addEventListener("change", () => set({ hold: box.checked }, box.checked ? "holds position" : "moves freely"));
    rows.push(row("Hold position", el("span", { class: "check" }, box)));
  }
  if (rows.length === 0) rows.push(el("p", { class: "hint" }, "Nothing to change on this one; duplicate or remove it."));
  return rows;
}

/**
 * Weapon slot choices: guns by category (alphabetical within each). The category the slot
 * usually holds comes first: the VIP's sidearm, a juggernaut's LMG and launcher.
 */
function slotChoices(u: UnitView, slot: number): Choice[] {
  const first = (label: string): Choice[] => [...WEAPON_GROUPS.filter((g) => g.label === label), ...WEAPON_GROUPS.filter((g) => g.label !== label)];
  if (u.kind === "vip" && slot === 0) return first("pistol");
  if (u.kind === "heavy" && slot === 0) return first("lmg");
  if (u.kind === "heavy" && slot === 1) return first("launcher");
  if (slot >= 2) return [...WEAPON_GROUPS, MELEE_GROUP];
  return [...WEAPON_GROUPS];
}

export function group(id: string, title: string, children: HTMLElement[]): HTMLElement {
  const d = el("details", { class: "section adv-group" }) as HTMLDetailsElement;
  d.open = !closedGroups.has(id);
  d.addEventListener("toggle", () => (d.open ? closedGroups.delete(id) : closedGroups.add(id)));
  d.append(el("summary", {}, title), el("div", { class: "section-body" }, ...children));
  return d;
}

export function row(label: string, control: HTMLElement): HTMLElement {
  return el("div", { class: "row" }, el("label", {}, label), control);
}

/**
 * A select over plain values or labelled groups. The current value is always listed, even when
 * it's outside the choices (a preset's flare gun), so the select shows what the op has.
 */
export function select(choices: readonly Choice[], current: string, opts: { empty?: string }, onChange: (v: string) => void): HTMLSelectElement {
  const s = el("select", {}) as HTMLSelectElement;
  const listed = new Set<string>();
  if (opts.empty !== undefined) {
    s.append(new Option(opts.empty, ""));
    listed.add("");
  }
  for (const c of choices) {
    if (typeof c === "string") {
      if (!listed.has(c)) s.append(new Option(c, c));
      listed.add(c);
      continue;
    }
    const g = el("optgroup", { label: c.label }) as HTMLOptGroupElement;
    for (const item of c.ids) {
      const { id, label } = typeof item === "string" ? { id: item, label: item } : item;
      if (listed.has(id)) continue;
      g.append(new Option(label, id));
      listed.add(id);
    }
    if (g.children.length) s.append(g);
  }
  if (!listed.has(current)) s.prepend(new Option(current, current));
  s.value = current;
  s.addEventListener("change", () => onChange(s.value));
  return s;
}

function refKey(ref: UnitRef): string {
  return ref.at === "object" ? `o:${ref.id}` : `s:${ref.triggerId}:${ref.index}`;
}

export function el(tag: string, attrs: Record<string, string>, ...children: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}
