// The Advanced tab's Triggers section: the op's scripting in plain words. Each trigger shows when
// it fires, its conditions and its actions; enums not yet proven in game carry a mark.

import type { GameModeId, Vec2 } from "../../src/core/types";
import { ACTION_LIST, CONFIDENCE_MARK, type Confidence, EVENT_LIST, type EnumSpec, type FieldSpec, LINKS, type LinkKey, OPERATORS } from "../../src/triggers/catalog";
import type { ActionPatch, ConditionInput, TriggerPatch } from "../../src/triggers/edit";
import { PLACE_KINDS, type PlaceKind } from "../../src/triggers/links";
import { type RawField, fieldInput } from "../../src/triggers/fields";
import { type ParamValue, RECIPES, type Recipe, type RecipeParam } from "../../src/triggers/recipes";
import type { AdvancedView } from "../../src/edit";
import type { ActionView, TriggerRefs, TriggerView } from "../../src/triggers/view";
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

/** What the user typed in a trigger's editor and hasn't applied yet, while the trigger stays as it was. */
interface Draft {
  base: string;
  event: string;
  fields: Record<string, RawField>;
  conditions: ConditionInput[];
}
const drafts = new Map<string, Draft>();

/** An action being changed (key "trigger#index") or added (key "trigger+"), until Apply or Add. */
interface ActionDraft {
  base: string;
  action: string;
  fields: Record<string, RawField>;
  /** Seconds, as typed. */
  wait: string;
}
const actionDrafts = new Map<string, ActionDraft>();
/** Actions whose fields are open for editing. */
const openActions = new Set<string>();
/** What's in the paste box, and triggers whose JSON is open (with what was typed in it). */
let pasteText = "";
/** The object and link kind typed in each trigger's link box. */
const linkDrafts = new Map<string, { objectId: string; key: LinkKey; place: PlaceKind; label: string }>();
const openJson = new Map<string, { base: string; text: string }>();

export function triggerSection(view: AdvancedView, picked: Vec2 | null, h: AdvancedHandlers): HTMLElement {
  const { triggers: views, mode } = view;
  const children: HTMLElement[] = [
    el("p", { class: "hint group-note" }, "What happens when. ✕ removes a trigger with its zone and the links to it."),
    modeLine(mode, h),
    ...(mode === "mission" ? [objectiveList(view.steps, h)] : []),
    addBox(mode, picked, h),
    newTriggerLine(views, h),
    pasteBox(h),
    datalists(view.refs),
  ];
  if (views.length === 0) children.push(el("p", { class: "hint group-note" }, "None."));
  for (const t of views) children.push(triggerCard(t, picked, h));
  return group("triggers", `Triggers (${views.length})`, children);
}

/** The op's mode, and the way to make it a scripted mission. */
function modeLine(mode: GameModeId, h: AdvancedHandlers): HTMLElement {
  if (mode === "mission") {
    return el("p", { class: "hint group-note" }, "Scripted mission: only triggers win or lose it. Build its objectives with the Mission recipes.");
  }
  const convert = el("button", { type: "button", class: "icon", title: "Switch to the editor's Mission mode: the built-in goal no longer ends it, only triggers do. Starts with a win when every enemy is dead. Undo turns it back." }, "Make it a scripted mission") as HTMLButtonElement;
  convert.addEventListener("click", () => h.convertToMission());
  return el("p", { class: "hint group-note mode-line" }, `Game mode: ${mode} (the game's own goal). `, convert);
}

/** A scripted mission's objectives in order, to move or remove. */
function objectiveList(steps: AdvancedView["steps"], h: AdvancedHandlers): HTMLElement {
  if (steps.length === 0) {
    return el("p", { class: "hint group-note" }, "No objectives yet: the mission is won when every enemy is dead. Add objectives with the Mission recipes below.");
  }
  const button = (label: string, title: string, enabled: boolean, run: () => void) => {
    const b = el("button", { type: "button", class: "icon", title }, label) as HTMLButtonElement;
    b.disabled = !enabled;
    b.addEventListener("click", run);
    return b;
  };
  return el(
    "div",
    { class: "recipe-box" },
    el("p", { class: "trigger-label" }, "Objectives, in order (the last one wins):"),
    el(
      "ol",
      { class: "trigger-list objectives" },
      ...steps.map((s, i) =>
        el(
          "li",
          {},
          objectiveText(s, h),
          button("↑", "Earlier", i > 0, () => h.moveStep(s.id, -1, `Moved "${s.text}" earlier`)),
          button("↓", "Later", i < steps.length - 1, () => h.moveStep(s.id, 1, `Moved "${s.text}" later`)),
          button("✕", "Remove this objective", true, () => h.removeTrigger(s.id, `Removed objective "${s.text}"`)),
        ),
      ),
    ),
  );
}

function objectiveText(s: AdvancedView["steps"][number], h: AdvancedHandlers): HTMLElement {
  const text = el("span", { class: "objective-text", title: s.position ? "Show it on the preview" : "" }, s.text);
  if (s.position) {
    text.style.cursor = "pointer";
    text.addEventListener("click", () => h.locate(s.position!));
  }
  return text;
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

  const box = el("div", { class: "recipe-box add-section" },
    el("p", { class: "box-title" }, "Add from a recipe"),
    row("Recipe", picker),
    el("p", { class: "hint group-note" }, recipe.help),
    ...recipe.params.map((p) => paramRow(recipe, p, values)),
    el("div", { class: "recipe-add" }, add, el("span", { class: "hint" }, " ", where)),
  );
  return box;
}

/** Start a trigger from scratch (for those who know the editor's triggers). */
function newTriggerLine(views: TriggerView[], h: AdvancedHandlers): HTMLElement {
  const add = el("button", { type: "button", class: "icon", title: "A trigger of your own: runs once at match start until you change it" }, "New trigger") as HTMLButtonElement;
  add.addEventListener("click", () => {
    const taken = new Set(views.map((v) => v.id));
    let n = 1;
    while (taken.has(`custom_${n}`)) n++;
    openCards.add(`custom_${n}`);
    h.addTrigger(`Added trigger custom_${n}`);
  });
  return el("p", { class: "hint group-note add-section" }, add, " Or write one by hand: pick its event and conditions in its card.");
}

/** Paste triggers from another op or map: checked, and refused with the reasons if they'd break it. */
function pasteBox(h: AdvancedHandlers): HTMLElement {
  const area = el("textarea", { rows: "3", class: "json", placeholder: "Paste triggers as JSON: one, a list, or a whole map or op file", spellcheck: "false" }) as HTMLTextAreaElement;
  area.value = pasteText;
  area.addEventListener("input", () => (pasteText = area.value));
  const add = el("button", { type: "button" }, "Add pasted triggers") as HTMLButtonElement;
  add.addEventListener("click", () => {
    const text = pasteText;
    if (h.pasteTriggers(text, "Added the pasted triggers")) {
      pasteText = "";
      h.redraw();
    }
  });
  const clear = el("button", { type: "button", class: "icon" }, "clear") as HTMLButtonElement;
  clear.addEventListener("click", () => {
    pasteText = "";
    h.redraw();
  });
  const box = el("details", { class: "recipe-box add-section" }) as HTMLDetailsElement;
  box.open = pasteText !== "";
  box.append(
    el("summary", { class: "trigger-label" }, "Paste triggers"),
    el("p", { class: "hint group-note" }, "Ids starting trigger_ or recipe_ become pasted_..., and clashing ids get a number; their links to each other follow. Objects they point at (zones, switches) must already be on this map. Unknown (❓) events and actions are refused with the reasons."),
    area,
    el("div", { class: "recipe-add" }, add, clear),
  );
  return box;
}

/** Suggestions for id fields: the op's objects, triggers, variables and objectives. */
function datalists(refs: TriggerRefs): HTMLElement {
  const list = (id: string, items: readonly (string | { id: string; label: string })[]) =>
    el("datalist", { id }, ...items.map((x) => (typeof x === "string" ? new Option(x, x) : new Option(x.label, x.id))));
  return el(
    "div",
    { hidden: "" },
    list("dl-objectId", refs.objects),
    list("dl-triggerId", refs.triggers),
    list("dl-varId", refs.vars),
    list("dl-objectiveId", refs.objectives),
  );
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

function triggerCard(t: TriggerView, picked: Vec2 | null, h: AdvancedHandlers): HTMLElement {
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
  const flags = [t.once ? "once" : "repeat", t.disabled ? "disabled" : ""].filter(Boolean).join(", ");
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
      linkBox(t, picked, h),
      el("p", { class: "trigger-label" }, t.actions.length ? "Do (in order; each waits its delay from when the trigger fires):" : "Do: nothing yet"),
      el("ol", { class: "trigger-list actions" }, ...t.actions.map((a) => actionItem(t, a, picked, h))),
      addActionBox(t, picked, h),
      triggerEditor(t, h),
      jsonBox(t, h),
    ),
  );
  return card;
}

/** The free-form editor: event, its fields, conditions (applied together), how often, on or off. */
function triggerEditor(t: TriggerView, h: AdvancedHandlers): HTMLElement {
  const base = JSON.stringify([t.eventKey, t.eventValues, t.conditionInputs]);
  let draft = drafts.get(t.id);
  if (!draft || draft.base !== base) {
    draft = { base, event: t.eventKey ?? "", fields: {}, conditions: t.conditionInputs.map((c) => ({ ...c })) };
    drafts.set(t.id, draft);
  }
  const d = draft;
  const spec = EVENT_LIST.find((e) => e.key === d.event);

  const usable = EVENT_LIST.filter((e) => e.confidence !== "unknown");
  const eventPicker = select(
    [
      { label: "Proven in game", ids: byLabel(usable.filter((e) => e.confidence === "verified")).map((e) => ({ id: e.key, label: e.label })) },
      { label: "Unverified (playtest it)", ids: byLabel(usable.filter((e) => e.confidence === "inferred")).map((e) => ({ id: e.key, label: `${e.label} 🟡` })) },
    ],
    d.event,
    t.eventKey ? {} : { empty: "Unknown event: pick one" },
    (v) => {
      d.event = v;
      d.fields = {};
      h.redraw();
    },
  );

  const once = select([{ label: "Runs", ids: [{ id: "once", label: "Once" }, { id: "always", label: "Repeat" }] }], t.once ? "once" : "always", {}, (v) =>
    h.editTrigger(t.id, { once: v === "once" }, `${t.id} now runs ${v === "once" ? "once" : "on repeat"}`),
  );
  const off = el("input", { type: "checkbox" }) as HTMLInputElement;
  off.checked = t.disabled;
  off.title = "A disabled trigger does nothing until an Enable action turns it on";
  off.addEventListener("change", () => h.editTrigger(t.id, { disabled: off.checked }, `${t.id} ${off.checked ? "disabled" : "enabled"}`));

  const apply = el("button", { type: "button" }, "Apply") as HTMLButtonElement;
  apply.addEventListener("click", () => {
    const patch: TriggerPatch = { conditions: d.conditions.map((c) => ({ ...c })) };
    if (d.event) {
      patch.event = d.event;
      patch.fields = { ...d.fields };
    }
    h.editTrigger(t.id, patch, `Changed trigger ${t.id}`);
  });
  const reset = el("button", { type: "button", class: "icon", title: "Forget what you typed" }, "reset") as HTMLButtonElement;
  reset.addEventListener("click", () => {
    drafts.delete(t.id);
    h.redraw();
  });

  const note =
    t.origin === "custom"
      ? []
      : [el("p", { class: "hint group-note" }, t.origin === "recipe" ? "Made by a recipe: changes here are yours to keep working (moving an objective rewrites its step)." : "Made by the generator: changes here are yours to keep working.")];
  return el(
    "div",
    { class: "trigger-editor" },
    el("p", { class: "trigger-label" }, "Edit"),
    ...note,
    row("Runs", once),
    row("Disabled", el("span", { class: "check" }, off)),
    row("When", eventPicker),
    ...(spec ? spec.fields.map((f) => fieldRow(f, d.fields, t.eventKey === spec.key ? t.eventValues[f.key] : undefined)) : []),
    conditionRows(d, h),
    el("div", { class: "recipe-add" }, apply, reset, el("span", { class: "hint" }, " the event and conditions together")),
  );
}

/** One action: what it does, buttons to edit, move or remove it, and its fields when editing. */
function actionItem(t: TriggerView, a: ActionView, picked: Vec2 | null, h: AdvancedHandlers): HTMLElement {
  const key = `${t.id}#${a.index}`;
  const button = (label: string, title: string, enabled: boolean, run: () => void) => {
    const b = el("button", { type: "button", class: "icon", title }, label) as HTMLButtonElement;
    b.disabled = !enabled;
    b.addEventListener("click", run);
    return b;
  };
  const last = t.actions.length - 1;
  const text = `${a.delay ? `+${(a.delay / 1000).toFixed(1)} s ` : ""}${a.label}${a.detail ? `: ${a.detail}` : ""} `;
  const line = el(
    "div",
    { class: "action-line" },
    el("span", { class: "action-text" }, text, ...badge(a.confidence)),
    button(openActions.has(key) ? "close" : "edit", "Change what it does, its fields or its delay", true, () => {
      if (openActions.has(key)) openActions.delete(key);
      else openActions.add(key);
      h.redraw();
    }),
    button("↑", "Earlier", a.index > 0, () => h.moveAction(t.id, a.index, -1, `Moved ${t.id}'s action ${a.index + 1} earlier`)),
    button("↓", "Later", a.index < last, () => h.moveAction(t.id, a.index, 1, `Moved ${t.id}'s action ${a.index + 1} later`)),
    button("✕", "Remove this action", true, () => {
      openActions.delete(key);
      h.removeAction(t.id, a.index, `Removed ${t.id}'s action ${a.index + 1} (${a.label.toLowerCase()})`);
    }),
  );
  if (!openActions.has(key)) return el("li", {}, line);

  const base = JSON.stringify([a.key, a.values, a.delay]);
  const d = actionDraft(key, base, a.key ?? "", String(a.delay / 1000));
  const apply = el("button", { type: "button" }, "Apply") as HTMLButtonElement;
  apply.addEventListener("click", () => {
    const patch: ActionPatch = { fields: { ...d.fields }, delay: Number(d.wait) * 1000 };
    if (d.action && d.action !== a.key) patch.action = d.action;
    if (!Number.isFinite(patch.delay!)) return h.redraw();
    h.editAction(t.id, a.index, patch, `Changed ${t.id}'s action ${a.index + 1}`);
  });
  return el(
    "li",
    {},
    line,
    el("div", { class: "action-form" }, ...actionFields(d, d.action === a.key ? a.values : {}, picked, h), el("div", { class: "recipe-add" }, apply)),
  );
}

/** Add an action at the end of a trigger's list. */
function addActionBox(t: TriggerView, picked: Vec2 | null, h: AdvancedHandlers): HTMLElement {
  const key = `${t.id}+`;
  const d = actionDraft(key, "", "message", "0");
  const add = el("button", { type: "button" }, "Add action") as HTMLButtonElement;
  add.addEventListener("click", () => {
    const delay = Number(d.wait) * 1000;
    if (!Number.isFinite(delay)) return;
    actionDrafts.delete(key);
    h.addAction(t.id, d.action, { ...d.fields }, delay, `Added ${ACTION_LIST.find((x) => x.key === d.action)?.label.toLowerCase() ?? "an action"} to ${t.id}`);
  });
  return el("div", { class: "recipe-box action-form" }, el("p", { class: "trigger-label" }, "Add an action:"), ...actionFields(d, {}, picked, h), el("div", { class: "recipe-add" }, add));
}

function actionDraft(key: string, base: string, action: string, wait: string): ActionDraft {
  let d = actionDrafts.get(key);
  if (!d || d.base !== base) {
    d = { base, action, fields: {}, wait };
    actionDrafts.set(key, d);
  }
  return d;
}

/** The action picker, its fields and its delay. */
function actionFields(d: ActionDraft, current: Record<string, unknown>, picked: Vec2 | null, h: AdvancedHandlers): HTMLElement[] {
  const usable = ACTION_LIST.filter((x) => x.confidence !== "unknown");
  const picker = select(
    [
      { label: "Proven in game", ids: byLabel(usable.filter((x) => x.confidence === "verified")).map((x) => ({ id: x.key, label: x.label })) },
      { label: "Unverified (playtest it)", ids: byLabel(usable.filter((x) => x.confidence === "inferred")).map((x) => ({ id: x.key, label: `${x.label} 🟡` })) },
    ],
    d.action,
    d.action ? {} : { empty: "Unknown action: pick one" },
    (v) => {
      d.action = v;
      d.fields = {};
      h.redraw();
    },
  );
  const spec: EnumSpec | undefined = ACTION_LIST.find((x) => x.key === d.action);
  const wait = el("input", { value: d.wait, inputmode: "decimal", title: "Seconds after the trigger fires" }) as HTMLInputElement;
  wait.addEventListener("change", () => (d.wait = wait.value.trim() || "0"));
  return [
    row("Action", picker),
    ...(spec?.key === "createObject" ? [el("p", { class: "hint group-note" }, "Spawns land on the nearest floor a player can reach. Soldiers spawned here show in the unit lists above, to edit like the rest.")] : []),
    ...(spec ? spec.fields.map((f) => fieldRow(f, d.fields, current[f.key], picked, h)) : []),
    row("Wait (s)", wait),
  ];
}

/** The objects that run this trigger, and a way to link another (typed, or the one at the picked point). */
function linkBox(t: TriggerView, picked: Vec2 | null, h: AdvancedHandlers): HTMLElement {
  const d = linkDrafts.get(t.id) ?? { objectId: "", key: "interactTriggerId" as LinkKey, place: "button" as PlaceKind, label: "Press" };
  linkDrafts.set(t.id, d);
  const items = t.links.map((l) => {
    const name = el("span", { class: "objective-text", title: "Show it on the preview" }, `${l.label}: ${l.name} `, ...badge(l.confidence));
    name.style.cursor = "pointer";
    name.addEventListener("click", () => h.locate(l.position));
    const un = el("button", { type: "button", class: "icon", title: "Unlink: the object no longer runs this trigger" }, "✕") as HTMLButtonElement;
    un.addEventListener("click", () => h.unlinkObject(l.objectId, l.key, `Unlinked ${l.name} from ${t.id}`));
    return el("li", {}, name, un);
  });
  const object = el("input", { class: "wide", value: d.objectId, list: "dl-objectId", placeholder: "object id" }) as HTMLInputElement;
  object.addEventListener("change", () => (d.objectId = object.value.trim()));
  const near = el("button", { type: "button", class: "icon", title: picked ? "The object nearest the point picked on the preview" : "Click the preview near an object first" }, "picked") as HTMLButtonElement;
  near.disabled = !picked;
  near.addEventListener("click", () => {
    const o = h.nearestObject(picked!);
    if (!o) return h.status("No object near the picked point: click closer to one.");
    d.objectId = o.id;
    h.redraw();
  });
  const kind = select([{ label: "Runs it when", ids: LINKS.map((l) => ({ id: l.key, label: l.confidence === "verified" ? l.label : `${l.label} 🟡` })) }], d.key, {}, (v) => (d.key = v as LinkKey));
  const link = el("button", { type: "button" }, "Link") as HTMLButtonElement;
  link.addEventListener("click", () => {
    if (!d.objectId) return h.status("Type an object id, or pick one on the preview first.");
    h.linkObject(d.objectId, d.key, t.id, `Linked ${d.objectId} to ${t.id}`);
  });
  const manual = t.eventKey === "manual";

  // Or a new object, made for it.
  const what = select([{ label: "Place", ids: PLACE_KINDS.map((k) => ({ id: k.id, label: k.label })) }], d.place, {}, (v) => {
    d.place = v as PlaceKind;
    h.redraw();
  });
  const label = el("input", { class: "wide", value: d.label, maxlength: "40", title: "What the button says" }) as HTMLInputElement;
  label.addEventListener("change", () => (d.label = label.value));
  const place = el("button", { type: "button" }, "Place") as HTMLButtonElement;
  place.addEventListener("click", () =>
    h.placeLinked(t.id, d.place, picked ?? undefined, d.label, `Placed ${d.place === "zone" ? "a zone" : `a ${d.place}`} for ${t.id}`),
  );
  return el(
    "div",
    { class: "recipe-box" },
    el("p", { class: "trigger-label" }, t.links.length ? "Run by objects:" : "Run by objects: none"),
    ...(items.length ? [el("ul", { class: "trigger-list objectives" }, ...items)] : []),
    ...(manual ? [] : [el("p", { class: "hint group-note" }, 'To link objects, set When (below) to "Only when linked" first.')]),
    row("Object", el("span", { class: "field-with" }, object, near)),
    row("Runs it when", kind),
    el("div", { class: "recipe-add" }, link),
    el("p", { class: "trigger-label" }, "Or place a new one:"),
    row("New", what),
    ...(d.place === "button" ? [row("Button says", label)] : []),
    el("div", { class: "recipe-add" }, place, el("span", { class: "hint" }, picked ? ` at the picked point (${picked.x}, ${picked.y})` : " on the route (or click the preview to pick a point)")),
  );
}

/** The trigger as JSON: to copy, or to edit by hand and put back. */
function jsonBox(t: TriggerView, h: AdvancedHandlers): HTMLElement {
  const box = el("details", { class: "trigger-json" }) as HTMLDetailsElement;
  let state = openJson.get(t.id);
  if (state && state.base !== t.json) state = undefined;
  box.open = !!state;
  box.addEventListener("toggle", () => {
    if (box.open) openJson.set(t.id, openJson.get(t.id) ?? { base: t.json, text: t.json });
    else openJson.delete(t.id);
  });
  const area = el("textarea", { rows: "10", class: "json", spellcheck: "false" }) as HTMLTextAreaElement;
  area.value = state?.text ?? t.json;
  area.addEventListener("input", () => openJson.set(t.id, { base: t.json, text: area.value }));
  const apply = el("button", { type: "button" }, "Apply JSON") as HTMLButtonElement;
  apply.addEventListener("click", () => h.replaceTrigger(t.id, area.value, `Replaced ${t.id} with the edited JSON`));
  const copy = el("button", { type: "button", class: "icon", title: "Copy this trigger's JSON" }, "copy") as HTMLButtonElement;
  copy.addEventListener("click", () => void navigator.clipboard.writeText(t.json).then(() => (copy.textContent = "copied")));
  box.append(el("summary", { class: "trigger-label" }, "JSON"), area, el("div", { class: "recipe-add" }, apply, copy, el("span", { class: "hint" }, " its id stays")));
  return box;
}

/** One typed field; what's typed lands in `values` (keyed by field) until Apply. */
function fieldRow(f: FieldSpec, values: Record<string, RawField>, current: unknown, picked: Vec2 | null = null, h?: AdvancedHandlers): HTMLElement {
  const shown = values[f.key] ?? fieldInput(f, current);
  const label = f.optional ? `${f.label} (optional)` : f.label;
  if (f.kind === "bool") {
    const box = el("input", { type: "checkbox" }) as HTMLInputElement;
    box.checked = shown === true;
    box.addEventListener("change", () => (values[f.key] = box.checked));
    return row(label, el("span", { class: "check" }, box));
  }
  if (f.kind === "team") {
    const teams = [{ label: "Team", ids: [{ id: "0", label: "players and allies (0)" }, { id: "1", label: "enemies (1)" }] }];
    return row(label, select(teams, String(shown), f.optional ? { empty: "any" } : {}, (v) => (values[f.key] = v)));
  }
  const input = el("input", { class: "wide", value: String(shown), placeholder: PLACEHOLDER[f.kind] ?? "" }) as HTMLInputElement;
  if (LISTS.has(f.kind)) input.setAttribute("list", `dl-${f.kind}`);
  input.addEventListener("change", () => (values[f.key] = input.value));
  if (f.kind === "position" && h) {
    const use = el("button", { type: "button", class: "icon", title: picked ? "Use the point picked on the preview" : "Click the preview to pick a point first" }, "picked") as HTMLButtonElement;
    use.disabled = !picked;
    use.addEventListener("click", () => {
      values[f.key] = `${picked!.x}, ${picked!.y}`;
      h.redraw();
    });
    return row(label, el("span", { class: "field-with" }, input, use));
  }
  return row(label, input);
}

const LISTS = new Set(["objectId", "triggerId", "varId", "objectiveId"]);
const PLACEHOLDER: Partial<Record<FieldSpec["kind"], string>> = {
  expr: "5 or {vars.name}",
  position: "x, y",
  json: "JSON",
  object: "JSON",
  number: "0",
};

/** The conditions: all must hold for the actions to run. */
function conditionRows(d: Draft, h: AdvancedHandlers): HTMLElement {
  const ops = OPERATORS.filter((o) => o.confidence !== "unknown").map((o) => o.op);
  const add = el("button", { type: "button", class: "icon", title: "Another test; all must hold" }, "+ condition") as HTMLButtonElement;
  add.addEventListener("click", () => {
    d.conditions.push({ target: "", operator: "==", value: "" });
    h.redraw();
  });
  return el(
    "div",
    {},
    el("p", { class: "trigger-label" }, "Only if (all hold):"),
    ...d.conditions.map((c, i) => {
      const target = el("input", { class: "wide", value: c.target, placeholder: "{vars.kills}", title: "Usually an {expression}: {vars.name}, {teams.1.length}, {event.id}" }) as HTMLInputElement;
      target.addEventListener("change", () => (c.target = target.value));
      const value = el("input", { value: c.value, placeholder: "0", title: "A number, true or false, or text" }) as HTMLInputElement;
      value.addEventListener("change", () => (c.value = value.value));
      const remove = el("button", { type: "button", class: "icon", title: "Remove this condition" }, "✕") as HTMLButtonElement;
      remove.addEventListener("click", () => {
        d.conditions.splice(i, 1);
        h.redraw();
      });
      return el("div", { class: "condition" }, target, select([{ label: "Operator", ids: ops }], c.operator, {}, (v) => (c.operator = v)), value, remove);
    }),
    add,
  );
}

/** Catalogue entries in alphabetical order of their labels, for a dropdown. */
function byLabel<T extends { label: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => a.label.localeCompare(b.label));
}

/** A mark for anything not proven in game (nothing for proven enums). */
function badge(c: Confidence): HTMLElement[] {
  if (c === "verified") return [];
  return [el("span", { class: `badge ${c}`, title: CONFIDENCE_TITLE[c] }, `${CONFIDENCE_MARK[c]} ${c === "inferred" ? "unverified" : "unknown"}`)];
}
