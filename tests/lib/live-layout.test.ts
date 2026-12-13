import { describe, expect, it } from "vitest";
import {
  EMPTY_LAYOUT,
  arrangeGames,
  fitScale,
  moveGame,
  parseLayout,
  pruneLayout,
} from "@/lib/live-layout";
import { fieldX, firstDownYardLine, redZoneRange } from "@/lib/field";

const g = (id: string, status: string, kickoffAt: string) => ({
  id,
  status,
  kickoffAt,
});
const games = [
  g("final", "final", "2026-12-13T18:00Z"),
  g("late", "scheduled", "2026-12-13T21:25Z"),
  g("live", "in_progress", "2026-12-13T18:00Z"),
  g("early", "scheduled", "2026-12-13T20:05Z"),
];

describe("arrangeGames", () => {
  it("defaults to live, then upcoming by kickoff, then final", () => {
    const { visible } = arrangeGames(games, EMPTY_LAYOUT);
    expect(visible.map((x) => x.id)).toEqual([
      "live",
      "early",
      "late",
      "final",
    ]);
  });

  it("puts saved order first and splits out hidden games", () => {
    const { visible, hidden } = arrangeGames(games, {
      order: ["final", "late"],
      hidden: ["early"],
      expanded: [],
    });
    expect(visible.map((x) => x.id)).toEqual(["final", "late", "live"]);
    expect(hidden.map((x) => x.id)).toEqual(["early"]);
  });
});

describe("moveGame", () => {
  it("moves a game and saves the full visible order", () => {
    const next = moveGame(EMPTY_LAYOUT, ["a", "b", "c"], "c", 0);
    expect(next.order).toEqual(["c", "a", "b"]);
  });

  it("clamps the target and ignores no-op moves", () => {
    expect(moveGame(EMPTY_LAYOUT, ["a", "b"], "a", 9).order).toEqual([
      "b",
      "a",
    ]);
    expect(moveGame(EMPTY_LAYOUT, ["a", "b"], "a", 0)).toBe(EMPTY_LAYOUT);
    expect(moveGame(EMPTY_LAYOUT, ["a", "b"], "zzz", 0)).toBe(EMPTY_LAYOUT);
  });
});

describe("layout persistence", () => {
  it("prunes ids not on the scoreboard", () => {
    expect(
      pruneLayout({ order: ["a", "old"], hidden: ["old"], expanded: ["a"] }, [
        "a",
        "b",
      ]),
    ).toEqual({ order: ["a"], hidden: [], expanded: ["a"] });
  });

  it("parses stored JSON defensively", () => {
    expect(parseLayout(null)).toEqual(EMPTY_LAYOUT);
    expect(parseLayout("not json")).toEqual(EMPTY_LAYOUT);
    expect(parseLayout('{"order":["a",3],"hidden":"x"}')).toEqual({
      order: ["a"],
      hidden: [],
      expanded: [],
    });
  });
});

describe("field geometry", () => {
  it("places the away end zone left and the home end zone right", () => {
    expect(fieldX(100)).toBeCloseTo((10 / 120) * 100);
    expect(fieldX(0)).toBeCloseTo((110 / 120) * 100);
    expect(fieldX(50)).toBeCloseTo(50);
  });

  it("puts the first-down line in the offense's direction, capped at the goal", () => {
    expect(firstDownYardLine(30, 10, true)).toBe(40);
    expect(firstDownYardLine(30, 10, false)).toBe(20);
    expect(firstDownYardLine(5, 5, false)).toBe(0);
    expect(firstDownYardLine(97, 10, true)).toBe(100);
  });

  it("puts the red zone in front of the goal being attacked", () => {
    expect(redZoneRange(true)).toEqual([80, 100]);
    expect(redZoneRange(false)).toEqual([0, 20]);
  });
});

describe("fitScale", () => {
  const base = { gap: 10, baseW: 300, baseH: 200, min: 0.5, max: 2 };

  it("picks the column count that allows the biggest cards", () => {
    // 4 cards in 1210×410: 2×2 gives (600/300=2, 200/200=1) → 1; 4×1 gives (295/300) → 0.98.
    expect(fitScale({ ...base, count: 4, width: 1210, height: 410 })).toBe(1);
  });

  it("grows a single card up to the max and never below the min", () => {
    expect(fitScale({ ...base, count: 1, width: 5000, height: 5000 })).toBe(2);
    expect(fitScale({ ...base, count: 50, width: 300, height: 300 })).toBe(0.5);
  });

  it("returns 1 when there is nothing to measure", () => {
    expect(fitScale({ ...base, count: 0, width: 100, height: 100 })).toBe(1);
  });
});
