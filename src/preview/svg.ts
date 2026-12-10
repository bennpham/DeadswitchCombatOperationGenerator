// Debug/preview drawing of a map: collision, floors (green = reachable, red = not),
// ladders, spawns and whatever the generator placed. Pure: returns an SVG string.

import type { DscMap, Rect } from "../core/types";
import type { MapAnalysis } from "../map/analyze";

export type MarkerKind = "enemy" | "boss" | "turret" | "ally" | "hostage" | "weapon" | "ammo" | "crate" | "reinforcement" | "bomb" | "objective";

export interface Marker {
  x: number;
  y: number;
  kind: MarkerKind;
  label?: string;
}

const COLORS: Record<MarkerKind, string> = {
  enemy: "#ff4d4d",
  boss: "#ff00d4",
  turret: "#ff9900",
  ally: "#4da6ff",
  hostage: "#ffffff",
  weapon: "#ffe14d",
  ammo: "#b3ff66",
  crate: "#ffd24d",
  reinforcement: "#ff4d4d",
  bomb: "#ff6a00",
  objective: "#00e5ff",
};

export function renderSvg(
  map: DscMap,
  analysis: MapAnalysis,
  opts: { markers?: Marker[]; playerSpawn?: Rect; targetWidth?: number; title?: string } = {},
): string {
  const W = map.bounds.width;
  const H = map.bounds.height;
  const scale = (opts.targetWidth ?? 2400) / W;
  const sx = (x: number) => ((x + W / 2) * scale).toFixed(1);
  const sy = (y: number) => ((y + H / 2) * scale).toFixed(1);
  const px = (n: number) => Math.max(1, n * scale).toFixed(1);
  const out: string[] = [];
  const w = (W * scale).toFixed(0);
  const h = (H * scale).toFixed(0);
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`);
  out.push(`<rect width="100%" height="100%" fill="#14171c"/>`);

  for (const s of analysis.solids) {
    const pts = s.corners.map((c) => `${sx(c.x)},${sy(c.y)}`).join(" ");
    out.push(`<polygon points="${pts}" fill="${s.platform ? "#3a5d7a" : "#4a4f57"}" stroke="#6b717a" stroke-width="0.5"/>`);
  }
  for (const o of map.objects) {
    if (o.type === "water") {
      const ww = Number(o.width), wh = Number(o.height);
      out.push(`<rect x="${sx(o.position.x - ww / 2)}" y="${sy(o.position.y - wh / 2)}" width="${px(ww)}" height="${px(wh)}" fill="#1d4f8c" opacity="0.6"/>`);
    }
    if (o.type === "ladder") {
      const lh = Number(o.height);
      const color = o.bBotOnly ? "#7a5a3a" : "#c8913d";
      out.push(`<line x1="${sx(o.position.x)}" y1="${sy(o.position.y - lh / 2)}" x2="${sx(o.position.x)}" y2="${sy(o.position.y + lh / 2)}" stroke="${color}" stroke-width="2"${o.bBotOnly ? ' stroke-dasharray="3 2"' : ""}/>`);
    }
  }
  for (const f of analysis.floors) {
    const ok = analysis.reachable.has(f.index);
    out.push(`<line x1="${sx(f.x1)}" y1="${sy(f.y1)}" x2="${sx(f.x2)}" y2="${sy(f.y2)}" stroke="${ok ? "#2ee86b" : "#e8402e"}" stroke-width="2.5"/>`);
  }

  // Trigger zones (ambushes, reinforcement boxes): dashed orange.
  for (const o of map.objects) {
    if (o.isSensor !== true || typeof o.playerCollideTriggerId !== "string") continue;
    const zw = Number(o.width), zh = Number(o.height);
    out.push(`<rect x="${sx(o.position.x - zw / 2)}" y="${sy(o.position.y - zh / 2)}" width="${px(zw)}" height="${px(zh)}" fill="#ff9900" fill-opacity="0.12" stroke="#ff9900" stroke-width="1.5" stroke-dasharray="4 3"/>`);
  }

  map.teamSpawns.forEach((r, i) => {
    const color = i === 0 ? "#2ee86b" : "#e8402e";
    out.push(`<rect x="${sx(r.x - r.width / 2)}" y="${sy(r.y - r.height / 2)}" width="${px(r.width)}" height="${px(r.height)}" fill="none" stroke="${color}" stroke-dasharray="4 3"/>`);
  });
  if (opts.playerSpawn) {
    const r = opts.playerSpawn;
    out.push(`<rect x="${sx(r.x - r.width / 2)}" y="${sy(r.y - r.height / 2)}" width="${px(r.width)}" height="${px(r.height)}" fill="#2ee86b" opacity="0.35"/>`);
  }

  for (const m of opts.markers ?? []) {
    const r = m.kind === "boss" || m.kind === "hostage" || m.kind === "bomb" ? 7 : 5;
    if (m.kind === "objective") {
      // A numbered diamond: a scripted mission's objective, in order.
      const cx = Number(sx(m.x)), cy = Number(sy(m.y));
      out.push(`<polygon points="${cx},${cy - 11} ${cx + 11},${cy} ${cx},${cy + 11} ${cx - 11},${cy}" fill="#00e5ff" fill-opacity="0.25" stroke="#00e5ff" stroke-width="2"/>`);
      if (m.label) out.push(`<text x="${cx}" y="${cy + 4}" fill="#fff" font-size="11" font-weight="bold" text-anchor="middle" font-family="sans-serif">${escapeXml(m.label)}</text>`);
      continue;
    }
    if (m.kind === "reinforcement") {
      // Hollow ring: nothing is there at the start, a wave spawns here later.
      out.push(`<circle cx="${sx(m.x)}" cy="${sy(m.y)}" r="9" fill="none" stroke="${COLORS[m.kind]}" stroke-width="2.5" stroke-dasharray="3 2"/>`);
    } else {
      out.push(`<circle cx="${sx(m.x)}" cy="${sy(m.y)}" r="${r}" fill="${COLORS[m.kind]}" stroke="#000" stroke-width="1"/>`);
    }
    if (m.label) out.push(`<text x="${sx(m.x)}" y="${(Number(sy(m.y)) - 9).toFixed(1)}" fill="#fff" font-size="10" text-anchor="middle" font-family="sans-serif">${escapeXml(m.label)}</text>`);
  }

  const reach = analysis.reachable.size;
  const title = opts.title ?? map.name;
  out.push(`<text x="10" y="22" fill="#fff" font-size="16" font-family="sans-serif">${escapeXml(title)} — floors ${analysis.floors.length}, reachable ${reach}</text>`);
  out.push(`</svg>`);
  return out.join("\n");
}

function escapeXml(s: string): string {
  return s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!);
}
