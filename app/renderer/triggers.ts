// The Advanced tab's Triggers section: the op's scripting in plain words. Each trigger shows when
// it fires, its conditions and its actions; enums not yet proven in game carry a mark.

import type { Vec2 } from "../../src/core/types";
import { CONFIDENCE_MARK, type Confidence } from "../../src/triggers/catalog";
import type { TriggerView } from "../../src/triggers/view";
import { type AdvancedHandlers, el, group } from "./advanced";

const ORIGIN_LABEL: Record<TriggerView["origin"], string> = { generated: "generated", recipe: "recipe", custom: "custom" };

const CONFIDENCE_TITLE: Record<Confidence, string> = {
  verified: "Proven in game",
  inferred: "Unverified: inferred from stock ops, not yet proven in game",
  unknown: "Unknown to the generator: the validator rejects it",
};

/** Sections whose trigger cards the user opened, kept across redraws. */
const openCards = new Set<string>();

export function triggerSection(views: readonly TriggerView[], picked: Vec2 | null, h: AdvancedHandlers): HTMLElement {
  const children: HTMLElement[] = [
    el("p", { class: "hint group-note" }, "What happens when. ✕ removes a trigger with its zone and the links to it."),
    placeLine(picked, h),
  ];
  if (views.length === 0) children.push(el("p", { class: "hint group-note" }, "None."));
  for (const t of views) children.push(triggerCard(t, h));
  return group("triggers", `Triggers (${views.length})`, children);
}

/** Where new triggers go: the point picked on the preview, or wherever they place themselves. */
function placeLine(picked: Vec2 | null, h: AdvancedHandlers): HTMLElement {
  if (!picked) return el("p", { class: "hint group-note" }, "Click the preview to pick where new triggers go; otherwise they place themselves on the route.");
  const clear = el("button", { type: "button", class: "icon", title: "Forget the picked point (Esc)" }, "clear") as HTMLButtonElement;
  clear.addEventListener("click", () => h.clearPick());
  return el("p", { class: "hint group-note" }, `New triggers go at the picked point (${picked.x}, ${picked.y}). `, clear);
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
  const remove = el("button", { type: "button", class: "icon", title: "Remove this trigger" }, "✕") as HTMLButtonElement;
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
