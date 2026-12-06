// Friendly AI squadmates that start next to the player.

import { ALLY_LOOKS } from "../catalog/factions";
import { FLOOR_OFFSET } from "../catalog/offsets";
import { type BuildContext, addAt } from "./context";

export function buildAllies(ctx: BuildContext, count: number): number {
  const { rng } = ctx;
  const look = rng.pick(ALLY_LOOKS);
  const near = { point: { x: ctx.spawn.x, y: ctx.spawn.y }, distance: Math.max(600, ctx.spawn.width) };
  let placed = 0;
  for (let i = 0; i < count; i++) {
    const spot = ctx.placer.place({ group: "ally", spacing: 60, near, margin: 20 });
    if (!spot) break;
    addAt(
      ctx,
      spot,
      "character",
      FLOOR_OFFSET,
      {
        type: "character",
        team: 0,
        bBot: true,
        botSkill: 4,
        avatar: look.avatar,
        inventory: [
          { id: rng.pick(look.primary), attachments: {} },
          { id: rng.pick(look.secondary), attachments: {} },
        ],
      },
      "ally",
      look.id,
    );
    placed++;
  }
  return placed;
}
