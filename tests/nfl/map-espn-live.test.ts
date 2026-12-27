import { describe, expect, it } from "vitest";
import { mapEspnGameSummary, mapEspnLiveScoreboard } from "@/nfl/map-espn-live";

const team = (id: string, abbr: string, color: string) => ({
  id,
  abbreviation: abbr,
  shortDisplayName: abbr,
  color,
});

const liveEvent = {
  id: "401873115",
  date: "2026-12-13T18:00Z",
  competitions: [
    {
      status: {
        displayClock: "12:38",
        period: 4,
        type: { state: "in", completed: false, shortDetail: "12:38 - 4th" },
      },
      competitors: [
        {
          homeAway: "home",
          score: "42",
          team: team("29", "CAR", "0085ca"),
          linescores: [
            { value: 7 },
            { value: 14 },
            { value: 14 },
            { value: 7 },
          ],
          records: [{ type: "total", summary: "9-4" }],
        },
        { homeAway: "away", score: "28", team: team("18", "NO", "d3bc8d") },
      ],
      leaders: [
        {
          name: "passingYards",
          leaders: [
            {
              displayValue: "22/28, 314 YDS, 2 TD",
              athlete: { shortName: "S. Rattler" },
              team: { id: "18" },
            },
          ],
        },
        {
          name: "somethingElse",
          leaders: [{ displayValue: "x", athlete: { shortName: "y" } }],
        },
      ],
      situation: {
        down: 2,
        distance: 5,
        yardLine: 5,
        shortDownDistanceText: "2nd & Goal",
        possessionText: "CAR 5",
        possession: "18",
        isRedZone: true,
        homeTimeouts: 2,
        awayTimeouts: 3,
        lastPlay: {
          id: "p1",
          type: { text: "Pass Reception" },
          text: "S.Rattler pass short right to D.Vele to CAR 5 for 3 yards.",
          statYardage: 3,
          start: { yardLine: 8, team: { id: "18" } },
          end: { yardLine: 5, team: { id: "18" } },
          drive: {
            description: "4 plays, 51 yards, 2:12",
            start: { yardLine: 56 },
          },
          probability: { homeWinPercentage: 0.97 },
        },
      },
    },
  ],
};

describe("mapEspnLiveScoreboard", () => {
  it("maps a live game with situation and last play", () => {
    const board = mapEspnLiveScoreboard({
      week: { number: 15 },
      season: { type: 2 },
      events: [liveEvent],
    });
    expect(board.week).toBe(15);
    expect(board.seasonType).toBe(2);
    const g = board.games[0];
    expect(g).toMatchObject({
      id: "401873115",
      status: "in_progress",
      statusText: "12:38 - 4th",
      period: 4,
      clock: "12:38",
      home: { abbr: "CAR", score: 42, timeouts: 2, color: "0085ca" },
      away: { abbr: "NO", score: 28, timeouts: 3 },
      situation: {
        down: 2,
        distance: 5,
        yardLine: 5,
        downDistanceText: "2nd & Goal",
        ballOnText: "CAR 5",
        possessionTeamId: "18",
        isRedZone: true,
      },
    });
    expect(g.home).toMatchObject({ linescores: [7, 14, 14, 7], record: "9-4" });
    expect(g.situation).toMatchObject({
      lastPlayInDrive: true,
      driveStartYardLine: 56,
      driveDescription: "4 plays, 51 yards, 2:12",
    });
    expect(g.homeWinProbability).toBe(0.97);
    expect(g.leaders).toEqual([
      {
        category: "PASS",
        teamId: "18",
        name: "S. Rattler",
        line: "22/28, 314 YDS, 2 TD",
      },
    ]);
    expect(g.lastPlay).toMatchObject({
      id: "p1",
      teamId: "18",
      startYardLine: 8,
      endYardLine: 5,
      yards: 3,
      yardsAfterCatch: null,
    });
  });

  it("hides scores and situation before kickoff and skips malformed events", () => {
    const board = mapEspnLiveScoreboard({
      events: [
        {
          id: "2",
          date: "2026-12-13T21:25Z",
          competitions: [
            {
              status: { type: { state: "pre" } },
              competitors: [
                {
                  homeAway: "home",
                  score: "0",
                  team: team("25", "SF", "aa0000"),
                },
                {
                  homeAway: "away",
                  score: "0",
                  team: team("14", "LAR", "003594"),
                },
              ],
            },
          ],
        },
        { id: "3", competitions: [] },
        "garbage",
      ],
    });
    expect(board.games).toHaveLength(1);
    expect(board.games[0]).toMatchObject({
      status: "scheduled",
      situation: null,
      lastPlay: null,
      home: { score: null },
      away: { score: null },
    });
  });

  it("drops down, distance and red zone between snaps (down -1)", () => {
    const ev = structuredClone(liveEvent);
    Object.assign(ev.competitions[0].situation, {
      down: -1,
      distance: 0,
      yardLine: 65,
    });
    const g = mapEspnLiveScoreboard({ events: [ev] }).games[0];
    expect(g.situation).toMatchObject({
      down: null,
      distance: null,
      downDistanceText: null,
      isRedZone: false,
      yardLine: 65,
    });
  });

  it("starts the drive over when possession changes", () => {
    const ev = structuredClone(liveEvent);
    const sit = ev.competitions[0].situation;
    // NO punted; CAR now has the ball, but the last play is still NO's punt.
    Object.assign(sit, { possession: "29", yardLine: 20 });
    sit.lastPlay.start = { yardLine: 60, team: { id: "18" } };
    sit.lastPlay.end = { yardLine: 20, team: { id: "29" } };
    const g = mapEspnLiveScoreboard({ events: [ev] }).games[0];
    expect(g.situation).toMatchObject({
      possessionTeamId: "29",
      lastPlayInDrive: false,
      driveStartYardLine: null,
      driveDescription: null,
    });
  });

  it("treats a turnover on the last play as a new drive", () => {
    const ev = structuredClone(liveEvent);
    const sit = ev.competitions[0].situation;
    sit.lastPlay.end = { yardLine: 5, team: { id: "29" } };
    const g = mapEspnLiveScoreboard({ events: [ev] }).games[0];
    expect(g.situation?.lastPlayInDrive).toBe(false);
  });

  it("ignores out-of-range yard lines", () => {
    const ev = structuredClone(liveEvent);
    ev.competitions[0].situation.yardLine = -1;
    const g = mapEspnLiveScoreboard({ events: [ev] }).games[0];
    expect(g.situation?.yardLine).toBeNull();
  });
});

describe("mapEspnGameSummary", () => {
  const play = (id: string, extra: object = {}) => ({
    id,
    text: `play ${id}`,
    period: { number: 1 },
    clock: { displayValue: "10:00" },
    start: { yardLine: 75, downDistanceText: "1st & 10 at NO 25" },
    end: { yardLine: 70 },
    ...extra,
  });

  it("orders previous drives newest first and drops the duplicated current drive", () => {
    const detail = mapEspnGameSummary("1", {
      drives: {
        current: { id: "d3", team: { id: "18" }, plays: [play("p5")] },
        previous: [
          {
            id: "d1",
            team: { id: "29" },
            displayResult: "Touchdown",
            isScore: true,
            plays: [
              play("p1", { scoringPlay: true, homeScore: 7, awayScore: 0 }),
            ],
          },
          {
            id: "d2",
            team: { id: "18" },
            displayResult: "Interception",
            plays: [play("p2", { isTurnover: true })],
          },
          { id: "d3", team: { id: "18" }, plays: [play("p5")] },
        ],
      },
    });
    expect(detail.currentDrive?.id).toBe("d3");
    expect(detail.previousDrives.map((d) => d.id)).toEqual(["d2", "d1"]);
    expect(detail.previousDrives[1]).toMatchObject({
      result: "Touchdown",
      isScore: true,
    });
    expect(detail.previousDrives[1].plays[0]).toMatchObject({
      scoringPlay: true,
      homeScore: 7,
      period: 1,
      clock: "10:00",
      startDownDistanceText: "1st & 10 at NO 25",
    });
    expect(detail.previousDrives[0].plays[0].isTurnover).toBe(true);
  });

  it("maps the box score and selected team stats", () => {
    const detail = mapEspnGameSummary("1", {
      boxscore: {
        players: [
          {
            team: { id: "18" },
            statistics: [
              {
                name: "passing",
                labels: ["C/ATT", "YDS"],
                athletes: [
                  {
                    athlete: { displayName: "Spencer Rattler" },
                    stats: ["22/28", "314"],
                  },
                ],
              },
              {
                name: "punting",
                labels: ["NO"],
                athletes: [{ athlete: { displayName: "P" }, stats: ["1"] }],
              },
              { name: "rushing", labels: ["CAR"], athletes: [] },
            ],
          },
        ],
        teams: [
          {
            team: { id: "18" },
            statistics: [
              { label: "Possession", displayValue: "31:02" },
              { label: "Total Yards", displayValue: "402" },
              { label: "Total Yards", displayValue: "dup" },
              { label: "Yards per Play", displayValue: "6.1" },
            ],
          },
        ],
      },
    });
    expect(detail.box).toEqual([
      {
        teamId: "18",
        categories: [
          {
            name: "passing",
            label: "Passing",
            labels: ["C/ATT", "YDS"],
            athletes: [{ name: "Spencer Rattler", stats: ["22/28", "314"] }],
          },
        ],
        stats: [
          { label: "Total Yards", value: "402" },
          { label: "Possession", value: "31:02" },
        ],
      },
    ]);
  });

  it("keeps yards after catch on receptions, but not on nullified plays", () => {
    const detail = mapEspnGameSummary("1", {
      drives: {
        previous: [
          {
            id: "d1",
            team: { id: "18" },
            plays: [
              play("p1", {
                type: { text: "Pass Reception" },
                statYardage: 9,
                yardsAfterCatch: 6,
              }),
              play("p2", { type: { text: "Rush" }, statYardage: 4 }),
              play("p3", {
                type: { text: "Penalty" },
                isPenalty: true,
                statYardage: 37,
                yardsAfterCatch: 12,
              }),
            ],
          },
        ],
      },
    });
    const plays = detail.previousDrives[0].plays;
    expect(plays.map((p) => p.yardsAfterCatch)).toEqual([6, null, null]);
  });

  it("totals each team's yards after catch next to passing yards", () => {
    const catchBy = (id: string, teamId: string, yac: number) =>
      play(id, {
        type: { text: "Pass Reception" },
        start: { yardLine: 50, team: { id: teamId } },
        yardsAfterCatch: yac,
      });
    const teamStats = (teamId: string) => ({
      team: { id: teamId },
      statistics: [
        { label: "Total Yards", displayValue: "300" },
        { label: "Passing", displayValue: "200" },
        { label: "Rushing", displayValue: "100" },
      ],
    });
    const detail = mapEspnGameSummary("1", {
      boxscore: { teams: [teamStats("18"), teamStats("29")] },
      drives: {
        current: { id: "d3", team: { id: "18" }, plays: [catchBy("p3", "18", 4)] },
        previous: [
          { id: "d1", team: { id: "18" }, plays: [catchBy("p1", "18", 7)] },
          { id: "d2", team: { id: "29" }, plays: [play("p2")] },
          { id: "d3", team: { id: "18" }, plays: [catchBy("p3", "18", 4)] },
        ],
      },
    });
    const stats = (teamId: string) =>
      detail.box.find((b) => b.teamId === teamId)!.stats.map((s) => s.label);
    expect(stats("18")).toEqual([
      "Total Yards",
      "Passing",
      "Yards After Catch",
      "Rushing",
    ]);
    const yac = (teamId: string) =>
      detail.box
        .find((b) => b.teamId === teamId)!
        .stats.find((s) => s.label === "Yards After Catch")?.value;
    expect(yac("18")).toBe("11");
    expect(yac("29")).toBe("0");
  });

  it("handles a game with no drives", () => {
    expect(mapEspnGameSummary("1", {})).toEqual({
      id: "1",
      currentDrive: null,
      previousDrives: [],
      box: [],
    });
  });
});
