/**
 * Player movement limits used to decide which floors are reachable. These are NOT
 * measured in-game yet (docs/OPEN_QUESTIONS.md, "Movement measurements"). The defaults
 * are deliberately cautious: underestimating only marks more floors unreachable, which
 * never puts an enemy somewhere the player can't get to.
 *
 * Calibration hint: the stock maps' bBotOnly ladders (placed where players can jump but
 * bots can't) are mostly 70-170 px tall including ~40 px of overshoot.
 */
export interface Movement {
  /** Free space a standing character needs above a floor. */
  clearance: number;
  /** Space needed during a jump/mantle onto a ledge (body can be tucked). */
  jumpBody: number;
  /** Highest ledge a player can jump or mantle onto. */
  jumpUp: number;
  /** Widest horizontal gap a player can jump across. */
  jumpGap: number;
  /** How far sideways a player travels while dropping off an edge. */
  dropReach: number;
  /** Floor ends closer than this count as touching (walkable seam). */
  contact: number;
  /** Shortest strip worth calling a floor. */
  minFloor: number;
}

export const DEFAULT_MOVEMENT: Movement = {
  clearance: 110,
  jumpBody: 60,
  jumpUp: 110,
  jumpGap: 220,
  dropReach: 220,
  contact: 26,
  minFloor: 48,
};
