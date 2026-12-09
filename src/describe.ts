// Human-readable output for a generated op: the briefing lines, the preview markers and the file
// name. Pure, shared by the CLI and the web UI.

import type { GenerateResult, GenerateSummary } from "./generate";
import type { Trigger } from "./ops/triggers";
import type { Marker } from "./preview/svg";
import { stepViews } from "./triggers/steps";

/** Base file name (no extension) for an op: Operation_Red_Hammer_8101. */
export function operationFileName(s: Pick<GenerateSummary, "name" | "seed">): string {
  return `${s.name.replace(/\s+/g, "_")}_${s.seed}`;
}

/** Title line for the preview image. */
export function previewTitle(s: GenerateSummary): string {
  return `${s.name} — ${s.mapId}, difficulty ${s.difficulty}, seed ${s.seed}`;
}

/** Everything placed at the start plus where trigger waves will appear. */
export function previewMarkers(result: GenerateResult): Marker[] {
  const byId = new Map(result.envelope.data.map.objects.map((o) => [o.id, o]));
  const markers: Marker[] = result.placements.map((p) => {
    const o = byId.get(p.id)!;
    return { x: o.position.x, y: o.position.y, kind: p.kind, ...(p.label ? { label: p.label } : {}) };
  });
  for (const sp of result.spawnPoints) markers.push({ x: sp.x, y: sp.y, kind: "reinforcement", label: sp.label });
  // A scripted mission's objectives with a waypoint, numbered in order.
  for (const step of stepViews((result.envelope.data.map.triggers ?? []) as Trigger[])) {
    const o = step.targetId ? byId.get(step.targetId) : undefined;
    if (o) markers.push({ x: o.position.x, y: o.position.y, kind: "objective", label: String(step.stage) });
  }
  return markers;
}

/** The briefing: one entry per line, continuation lines indented. */
export function summaryLines(s: GenerateSummary): string[] {
  const e = s.enemies;
  // A hand-made mix of families: waves hold more than the faction's own units.
  const n = s.mix ? { ...s.factionNames, units: "units" } : s.factionNames;
  const mode = s.reinforcementMode;
  const lines = [
    `${s.name}  (${s.scriptedFrom ? "scripted mission" : s.mission}, ${s.mapId}, difficulty ${s.difficulty}, seed ${s.seed}, start ${s.side}, ${s.timeLimit} min)`,
  ];
  // A scripted mission's own goal replaces the built-in mode's (its hostages and bombs stay, as props).
  const builtIn = !s.scriptedFrom;
  if (s.scriptedFrom) {
    lines.push("  Mission:  scripted (the editor's Mission mode): only triggers win or lose it");
    lines.push(s.objectives ? `  Goals:    ${s.objectives.map((o, i) => `${i + 1}. ${o}`).join(" → ")} (the last one wins)` : "  Goals:    no objectives yet (a new scripted mission is won when every enemy is dead)");
  }
  if (s.hostages && builtIn) {
    lines.push(`  Rescue:   ${s.hostages.hostages} hostage(s), ${s.hostages.guards} guards. Carry them back to your start point.`);
    if (s.hostages.reinforcements) {
      lines.push(`            Grabbing a hostage calls in reinforcements (${s.hostages.reinforcements} ${n.units} in all, ${mode} trigger).`);
    }
  }
  if (s.mix) lines.push(`  Enemies:  ${s.mix.enemies}`);
  else lines.push(
    `  Enemies:  ${e.soldiers} ${n.units === "soldiers" ? `${s.faction} soldiers` : n.units}` +
      (e.juggernauts ? `, ${e.juggernauts} ${n.heavy}(s)` : "") +
      (e.bosses ? `, ${e.bosses} ${n.boss}` : "") +
      (e.turrets ? `, ${e.turrets} sentry turret(s)` : "") +
      (e.drones ? `, ${e.drones} drone(s)` : ""),
  );
  if (s.sabotage && builtIn) {
    lines.push(`  Sabotage: ${s.sabotage.bombs} bomb target(s), ${s.sabotage.guards} guards. Plant and defend each for ${s.sabotage.defendTime} s.`);
    if (s.sabotage.reinforcements) {
      lines.push(`            Planting calls in reinforcements (${s.sabotage.reinforcements} ${n.units} in all, ${mode} trigger).`);
    }
  }
  if (s.assassination && builtIn) {
    lines.push(`  Target:   the VIP, ${s.assassination.bodyguards} bodyguards. Kill the VIP to win.`);
    if (s.assassination.reinforcements) {
      lines.push(`            Shooting the VIP calls in reinforcements (${s.assassination.reinforcements} ${n.units}, ${mode} trigger).`);
    }
  }
  if (s.health.enemies !== 1 || s.health.allies !== 1) {
    lines.push(`  Health:   enemies x${s.health.enemies}, allies x${s.health.allies}`);
  }
  if (s.ambushes.zones) lines.push(`  Ambushes: ${s.ambushes.zones} trigger zone(s), ${s.ambushes.soldiers} ${n.units} in all`);
  if (s.mix?.waves) lines.push(`  Waves:    ${s.mix.waves} in the reinforcements and ambushes`);
  else if (s.waveJuggernauts) lines.push(`  Waves:    ${s.waveJuggernauts} ${n.heavy}(s) among the reinforcements/ambushers`);
  if (s.environment.time !== "day" || s.environment.weather) {
    lines.push(`  Setting:  ${s.environment.time}, ${s.environment.weather || "clear"} weather`);
  }
  lines.push(`  You:      ${s.role} — ${s.loadout}` + (s.allies ? `  (+${s.allies} allies)` : ""));
  lines.push(
    `  Pickups:  crates [${s.pickups.weaponCrates.join(", ")}], loose [${s.pickups.looseWeapons.join(", ")}], ` +
      `${s.pickups.ammoPacks} ammo packs, ${s.pickups.ammoCrates} ammo crate(s)`,
  );
  if (s.handTriggers) lines.push(`  Scripted: ${s.handTriggers} trigger(s) added by hand (see the Advanced tab)`);
  if (s.edits) lines.push(`  Edited:   ${s.edits} hand edit(s) in the Advanced tab (the seed alone won't remake them)`);
  return lines;
}
