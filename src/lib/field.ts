/**
 * Geometry for the field graphic. Yard lines are ESPN's: yards from the home
 * goal line (0 = home end zone, 100 = away end zone). The away end zone is
 * drawn on the left, the home end zone on the right. Each end zone is 10 yds,
 * so the full drawing is 120 yds wide.
 */

export const END_ZONE_PCT = (10 / 120) * 100;

/** Left offset (0–100%) of a yard line across the whole drawing. */
export function fieldX(yardLine: number): number {
  const y = Math.min(100, Math.max(0, yardLine));
  return ((10 + (100 - y)) / 120) * 100;
}

/** The home offense drives toward yard line 100, the away offense toward 0. */
export function attackDirection(offenseIsHome: boolean): 1 | -1 {
  return offenseIsHome ? 1 : -1;
}

export function firstDownYardLine(
  yardLine: number,
  distance: number,
  offenseIsHome: boolean,
): number {
  const target = yardLine + attackDirection(offenseIsHome) * distance;
  return Math.min(100, Math.max(0, target));
}

/** Where a pass was caught: the end of the play, minus the yards after catch. */
export function catchYardLine(
  endYardLine: number,
  yardsAfterCatch: number,
  offenseIsHome: boolean,
): number {
  const spot = endYardLine - attackDirection(offenseIsHome) * yardsAfterCatch;
  return Math.min(100, Math.max(0, spot));
}

/** The 20 yards in front of the goal the offense is attacking, as [lo, hi]. */
export function redZoneRange(offenseIsHome: boolean): [number, number] {
  return offenseIsHome ? [80, 100] : [0, 20];
}

/** Yard number painted on the field at a 10-yard line: 10, 20 … 50 … 10. */
export function paintedYardNumber(yardLine: number): number {
  return yardLine <= 50 ? yardLine : 100 - yardLine;
}
