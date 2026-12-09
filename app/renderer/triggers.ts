// The Advanced tab's Triggers section: the op's scripting in plain words. Each trigger shows when
// it fires, its conditions and its actions; enums not yet proven in game carry a mark.

import type { GameModeId, Vec2 } from "../../src/core/types";
import { CONFIDENCE_MARK, type Confidence } from "../../src/triggers/catalog";
import { type ParamValue, RECIPES, type Recipe, type RecipeParam } from "../../src/triggers/recipes";
import type { TriggerView } from "../../src/triggers/view";
import { type AdvancedHandlers, el, group, row, select } from "./advanced";

const ORIGIN_LABEL: Record<TriggerView["origin"], string> = { generated: "generated", recipe: "recipe", custom: "custom" };

const CONFIDENCE_TITLE: Record<Confidence, string> = {
  verified: "Proven in game",
  inferred: "Unverified: inferred from stock ops, not yet proven in game",
  unknown: "Unknown to the generator: the validator rejects it",
};

/** Trigger cards the user opened, kept across redraws. */
const openCards = new Set<string>();
/** The recipe picked in the Add box, and the values typed for each recipe, kept across redraws. */
let recipeId = RECIPES[0]!.id;
const recipeValues = new Map<string, Record<string, ParamValue>>();

export function triggerSection(views: readonly TriggerView[], mode: GameModeId, picked: Vec2 | null, h: AdvancedHandlers): HTMLElement {
  const children: HTMLElement[] = [
    el("p", { class: "hint group-note" }, "What happens when. ✕ removes a trigger with its zone and the links to it."),
    modeLine(mode, h),
    addBox(mode, picked, h),
  ];
  if (views.length === 0) children.push(el("p", { class: "hint group-note" }, "None."));
  for (const t of views) children.push(triggerCard(t, h));
  return group("triggers", `Triggers (${views.length})`, children);
}

/** The op's mode, and the way to make it a scripted mission. */
function modeLine(mode: GameModeId, h: AdvancedHandlers): HTMLElement {
  if (mode === "mission") {
    return el("p", { class: "hint group-note" }, "Scripted mission: only triggers win or lose it. Build its objectives with the Mission recipes.");
  }
  const convert = el("button", { type: "button", class: "icon", title: "Switch to the editor's Mission mode: the built-in goal no longer ends it, only triggers do. Starts with a win when every enemy is dead. Undo turns it back." }, "Make it a scripted mission") as HTMLButtonElement;
  convert.addEventListener("click", () => h.convertToMission());
  return el("p", { class: "hint group-note" }, `Game mode: ${mode} (the game's own goal). `, convert);
}

/** Pick a recipe, fill in its few fields, add it (at the picked point, or wherever it fits). */
function addBox(mode: GameModeId, picked: Vec2 | null, h: AdvancedHandlers): HTMLElement {
  const offered = RECIPES.filter((x) => mode === "mission" || !x.missionOnly);
  const recipe = offered.find((x) => x.id === recipeId) ?? offered[0]!;
  const values = recipeValues.get(recipe.id) ?? {};
  recipeValues.set(recipe.id, values);

  const groups = [...new Set(offered.map((x) => x.group))].map((g) => ({
    label: g,
    ids: offered.filter((x) => x.group === g).map((x) => ({ id: x.id, label: x.label })),
  }));
  const picker = select(groups, recipe.id, {}, (v) => {
    recipeId = v;
    h.redraw();
  });
  const add = el("button", { type: "button" }, "Add") as HTMLButtonElement;
  add.addEventListener("click", () => h.addRecipe(recipe.id, { ...values }, `Added ${recipe.label.toLowerCase()}`));
  const where = recipe.noSpot
    ? el("span", {}, "")
    : picked
    ? el("span", {}, `at the picked point (${picked.x}, ${picked.y}) `, clearButton(h))
    : el("span", {}, "where it fits on the route (or click the preview to pick a point)");

  const box = el("div", { class: "recipe-box" },
    row("Recipe", picker),
    el("p", { class: "hint group-note" }, recipe.help),
    ...recipe.params.map((p) => paramRow(recipe, p, values)),
    el("div", { class: "recipe-add" }, add, el("span", { class: "hint" }, " ", where)),
  );
  return box;
}

function clearButton(h: AdvancedHandlers): HTMLElement {
  const clear = el("button", { type: "button", class: "icon", title: "Forget the picked point (Esc)" }, "clear") as HTMLButtonElement;
  clear.addEventListener("click", () => h.clearPick());
  return clear;
}

/** One field of a recipe; changes are kept in `values` (not applied until Add). */
function paramRow(recipe: Recipe, p: RecipeParam, values: Record<string, ParamValue>): HTMLElement {
  const current = values[p.key] ?? p.default;
  let control: HTMLElement;
  if (p.kind === "bool") {
    const box = el("input", { type: "checkbox" }) as HTMLInputElement;
    box.checked = current === true;
    box.addEventListener("change", () => (values[p.key] = box.checked));
    control = el("span", { class: "check" }, box);
  } else if (p.kind === "choice") {
    control = select([{ label: p.label, ids: p.choices! }], String(current), {}, (v) => (values[p.key] = v));
  } else {
    const input = el("input", { value: String(current), ...(p.kind === "number" ? { inputmode: "decimal" } : { class: "wide" }) }) as HTMLInputElement;
    input.addEventListener("change", () => {
      if (p.kind === "number") values[p.key] = input.value.trim() === "" ? p.default : Number(input.value);
      else values[p.key] = input.value;
    });
    control = input;
  }
  if (p.help) control.title = p.help;
  return row(p.label, control);
}

function triggerCard(t: TriggerView, h: AdvancedHandlers): HTMLElement {
  const card = el("details", { class: "unit" }) as HTMLDetailsElement;
  card.open = openCards.has(t.id);
  card.addEventListener("toggle", () => {
    if (card.open) {
      openCards.add(t.id);
      if (t.position) h.locate(t.position);
    } else openCards.delete(t.id);
  });
  const remove = el("button", { type: "button", class: "icon", title: "Remove this trigger (a recipe's triggers go together)" }, "✕") as HTMLButtonElement;
  remove.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    h.removeTrigger(t.id, `Removed trigger ${t.id}`);
  });
  const flags = [t.once ? "once" : "every time", t.disabled ? "disabled" : ""].filter(Boolean).join(", ");
  card.append(
    el(
      "summary",
      {},
      el("span", { class: "unit-name" }, t.id),
      el("span", { class: "unit-facts" }, t.when),
      ...badge(t.confidence),
      el("span", { class: "badge", title: "Where it came from" }, ORIGIN_LABEL[t.origin]),
      el("span", { class: "unit-actions" }, remove),
    ),
    el(
      "div",
      { class: "unit-body" },
      el("p", { class: "trigger-label" }, `When: ${t.when} (${flags})`),
      ...(t.conditions.length
        ? [el("p", { class: "trigger-label" }, "Only if:"), el("ul", { class: "trigger-list" }, ...t.conditions.map((c) => el("li", {}, c)))]
        : []),
      el("p", { class: "trigger-label" }, t.actions.length ? "Do:" : "Do: nothing"),
      el(
        "ol",
        { class: "trigger-list" },
        ...t.actions.map((a) =>
          el("li", {}, `${a.delay ? `+${(a.delay / 1000).toFixed(1)} s ` : ""}${a.label}${a.detail ? `: ${a.detail}` : ""} `, ...badge(a.confidence)),
        ),
      ),
    ),
  );
  return card;
}

/** A mark for anything not proven in game (nothing for proven enums). */
function badge(c: Confidence): HTMLElement[] {
  if (c === "verified") return [];
  return [el("span", { class: `badge ${c}`, title: CONFIDENCE_TITLE[c] }, `${CONFIDENCE_MARK[c]} ${c === "inferred" ? "unverified" : "unknown"}`)];
}
